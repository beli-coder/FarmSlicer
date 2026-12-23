//! Several MP4 files as one, without touching their media data.
//!
//! Printers cut a print's recording into pieces, each a complete MP4 whose
//! index (`moov`) comes after its media data. [`join`] takes the pieces'
//! indexes and writes one for all of them, for a file laid out as
//!
//! ```text
//! ftyp | moov | mdat header | media data of piece 1 | of piece 2 | ...
//! ```
//!
//! Only the part up to the first media data is made here; the media data is
//! the pieces' own bytes, so any range of the joined file can be read from
//! the pieces it falls in. With the index in front, a player can start (and
//! seek) without reading to the end.
//!
//! One video track is kept (printers record no sound).

use std::borrow::Borrow;

/// One piece: its index and where its media data lies in its file.
pub struct Piece {
    /// The `moov` box, header included.
    pub moov: Vec<u8>,
    /// The `mdat` payload: offset in the file, and length.
    pub data_offset: u64,
    pub data_len: u64,
    /// When it ended, Unix seconds.
    pub finished: i64,
}

pub struct Joined {
    /// Everything before the first media data.
    pub head: Vec<u8>,
    pub seconds: f64,
}

type Result<T> = std::result::Result<T, String>;

// -- Reading -----------------------------------------------------------------

/// A box's type, header length and whole length, from its first bytes
/// (16 are enough). `None`: not enough bytes, or nonsense. A length of 0
/// ("to the end of the file") is one whose writer never finished.
pub fn box_header(bytes: &[u8]) -> Option<([u8; 4], u64, u64)> {
    let short = u32::from_be_bytes(bytes.get(..4)?.try_into().ok()?);
    let kind: [u8; 4] = bytes.get(4..8)?.try_into().ok()?;
    let (header, len) = match short {
        1 => (16, u64::from_be_bytes(bytes.get(8..16)?.try_into().ok()?)),
        n => (8, u64::from(n)),
    };
    (len >= header).then_some((kind, header, len))
}

/// The boxes inside `bytes`, in order: type and payload.
fn boxes(mut bytes: &[u8]) -> Vec<([u8; 4], &[u8])> {
    let mut out = Vec::new();
    while let Some((kind, header, len)) = box_header(bytes) {
        let Some(whole) = usize::try_from(len).ok().and_then(|n| bytes.get(..n)) else { break };
        out.push((kind, &whole[header as usize..]));
        bytes = &bytes[whole.len()..];
    }
    out
}

fn find<'a>(bytes: &'a [u8], kind: &[u8; 4]) -> Option<&'a [u8]> {
    boxes(bytes).into_iter().find(|(k, _)| k == kind).map(|(_, b)| b)
}

fn need<'a>(bytes: &'a [u8], kind: &[u8; 4]) -> Result<&'a [u8]> {
    find(bytes, kind).ok_or_else(|| format!("no {} box", String::from_utf8_lossy(kind)))
}

fn u32_at(bytes: &[u8], at: usize) -> Result<u32> {
    let b = bytes.get(at..at + 4).ok_or("a box is cut short")?;
    Ok(u32::from_be_bytes(b.try_into().unwrap()))
}

/// A table of `N` 32-bit numbers per row: the row count is at `at`, the
/// rows follow it.
fn table<const N: usize>(bytes: &[u8], at: usize) -> Result<Vec<[u32; N]>> {
    let rows = u32_at(bytes, at)? as usize;
    let body = bytes.get(at + 4..).unwrap_or_default();
    // Before anything is allocated for them.
    if body.len() / (4 * N) < rows {
        return Err("a table is cut short".into());
    }
    Ok(body
        .chunks_exact(4 * N)
        .take(rows)
        .map(|row| std::array::from_fn(|i| u32::from_be_bytes(row[4 * i..4 * i + 4].try_into().unwrap())))
        .collect())
}

/// What one piece's video track says.
struct Track {
    timescale: u32,
    /// `tkhd` from its matrix on: the matrix, width and height.
    shape: Vec<u8>,
    /// Sample descriptions (codec setup), whole boxes.
    descriptions: Vec<Vec<u8>>,
    /// Runs of (samples, duration).
    durations: Vec<[u32; 2]>,
    /// Runs of (samples, presentation offset), when frames are reordered.
    offsets: Option<(u8, Vec<[u32; 2]>)>,
    /// Key frames by number (1-based); `None` = every frame is one.
    keys: Option<Vec<u32>>,
    sizes: Vec<u32>,
    /// Runs of (first chunk, samples per chunk, description).
    chunk_runs: Vec<[u32; 3]>,
    chunks: Vec<u64>,
}

fn read_track(moov: &[u8]) -> Result<Track> {
    let (kind, header, _) = box_header(moov).ok_or("no index")?;
    if &kind != b"moov" {
        return Err("no index".into());
    }
    let is_video = |trak: &&[u8]| {
        find(trak, b"mdia").and_then(|m| find(m, b"hdlr")).and_then(|h| h.get(8..12)) == Some(&b"vide"[..])
    };
    let trak = boxes(&moov[header as usize..])
        .into_iter()
        .filter(|(k, _)| k == b"trak")
        .map(|(_, b)| b)
        .find(is_video)
        .ok_or("no video track")?;
    let tkhd = need(trak, b"tkhd")?;
    let mdia = need(trak, b"mdia")?;
    let mdhd = need(mdia, b"mdhd")?;
    let stbl = need(need(mdia, b"minf")?, b"stbl")?;

    // Version 1 has 64-bit times before these fields.
    let wide = |b: &[u8]| b.first() == Some(&1);
    let shape_at = if wide(tkhd) { 52 } else { 40 };
    let shape = tkhd.get(shape_at..shape_at + 44).ok_or("a box is cut short")?.to_vec();
    let timescale = u32_at(mdhd, if wide(mdhd) { 20 } else { 12 })?;
    if timescale == 0 {
        return Err("no time scale".into());
    }

    let stsd = need(stbl, b"stsd")?;
    let descriptions: Vec<Vec<u8>> = boxes(stsd.get(8..).unwrap_or_default())
        .into_iter()
        .map(|(kind, body)| boxed(&kind, body))
        .collect();
    let stsz = need(stbl, b"stsz")?;
    let sizes = match u32_at(stsz, 4)? {
        0 => table::<1>(stsz, 8)?.into_iter().map(|[n]| n).collect(),
        _ => return Err("frames of one fixed size".into()),
    };
    let offsets = match find(stbl, b"ctts") {
        Some(b) => Some((b.first().copied().unwrap_or(0), table(b, 4)?)),
        None => None,
    };
    let keys = match find(stbl, b"stss") {
        Some(b) => Some(table::<1>(b, 4)?.into_iter().map(|[n]| n).collect()),
        None => None,
    };
    let chunks = match find(stbl, b"stco") {
        Some(b) => table::<1>(b, 4)?.into_iter().map(|[n]| u64::from(n)).collect(),
        None => {
            let pairs = table::<2>(need(stbl, b"co64")?, 4)?;
            pairs.into_iter().map(|[hi, lo]| u64::from(hi) << 32 | u64::from(lo)).collect()
        }
    };
    Ok(Track {
        timescale,
        shape,
        descriptions,
        durations: table(need(stbl, b"stts")?, 4)?,
        offsets,
        keys,
        sizes,
        chunk_runs: table(need(stbl, b"stsc")?, 4)?,
        chunks,
    })
}

// -- Writing -----------------------------------------------------------------

fn boxed(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(body.len() + 8);
    out.extend_from_slice(&(body.len() as u32 + 8).to_be_bytes());
    out.extend_from_slice(kind);
    out.extend_from_slice(body);
    out
}

/// A box holding other boxes.
fn parent(kind: &[u8; 4], children: &[Vec<u8>]) -> Vec<u8> {
    boxed(kind, &children.concat())
}

/// A box with a version and flags.
fn full(kind: &[u8; 4], version: u8, flags: u32, body: &[u8]) -> Vec<u8> {
    let mut all = (u32::from(version) << 24 | flags).to_be_bytes().to_vec();
    all.extend_from_slice(body);
    boxed(kind, &all)
}

fn write_table<const N: usize>(kind: &[u8; 4], version: u8, rows: &[[u32; N]]) -> Vec<u8> {
    let mut body = Vec::with_capacity(4 + rows.len() * 4 * N);
    body.extend_from_slice(&(rows.len() as u32).to_be_bytes());
    body.extend(rows.iter().flatten().flat_map(|n| n.to_be_bytes()));
    full(kind, version, 0, &body)
}

/// Concatenate big-endian fields.
macro_rules! fields {
    ($($v:expr),* $(,)?) => {{
        let mut b: Vec<u8> = Vec::new();
        $(b.extend_from_slice(&$v.to_be_bytes());)*
        b
    }};
}

const UNIT_MATRIX: [u32; 9] = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x4000_0000];

/// The joined track's tables, chunk offsets counted from the start of the
/// first media data.
#[derive(Default)]
struct Tables {
    descriptions: Vec<Vec<u8>>,
    durations: Vec<[u32; 2]>,
    offsets: Vec<[u32; 2]>,
    offsets_version: u8,
    keys: Vec<u32>,
    sizes: Vec<[u32; 1]>,
    chunk_runs: Vec<[u32; 3]>,
    chunks: Vec<u64>,
}

/// Hold the last frame for `extra` more.
fn hold_last(durations: &mut Vec<[u32; 2]>, extra: u64) {
    let Some(run) = durations.last_mut().filter(|run| extra > 0 && run[0] > 0) else { return };
    let longer = u32::try_from(u64::from(run[1]) + extra).unwrap_or(u32::MAX);
    run[0] -= 1;
    if run[0] == 0 {
        durations.pop();
    }
    durations.push([1, longer]);
}

/// One index for all the pieces, in the order given. Printers miss a few
/// seconds between two pieces: a piece's last frame stays up until the next
/// piece began, so the video keeps real time.
pub fn join<P: Borrow<Piece>>(pieces: &[P]) -> Result<Joined> {
    let tracks = pieces.iter().map(|p| read_track(&p.borrow().moov)).collect::<Result<Vec<_>>>()?;
    let first = tracks.first().ok_or("nothing to join")?;
    let (timescale, shape) = (first.timescale, first.shape.clone());
    let reordered = tracks.iter().any(|t| t.offsets.is_some());
    let all_keys = tracks.iter().all(|t| t.keys.is_none());

    let mut t = Tables::default();
    let mut data_start = 0u64;
    // How long the video is so far, and when its first piece began.
    let mut length = 0u64;
    let mut origin = None;
    for (piece, track) in pieces.iter().map(P::borrow).zip(tracks) {
        if track.timescale != timescale {
            return Err("the pieces use different time scales".into());
        }
        let samples_before = t.sizes.len() as u32;
        let chunks_before = t.chunks.len() as u32;
        let samples = track.sizes.len() as u32;

        // Usually every piece was encoded with the same setup.
        let descriptions: Vec<u32> = track
            .descriptions
            .into_iter()
            .map(|d| {
                let at = t.descriptions.iter().position(|known| *known == d).unwrap_or_else(|| {
                    t.descriptions.push(d);
                    t.descriptions.len() - 1
                });
                at as u32 + 1
            })
            .collect();
        for [chunk, per_chunk, description] in track.chunk_runs {
            let description = (description as usize).checked_sub(1).and_then(|i| descriptions.get(i));
            let description = *description.ok_or("a frame without a codec setup")?;
            t.chunk_runs.push([chunk + chunks_before, per_chunk, description]);
        }
        for offset in track.chunks {
            let inside = offset.checked_sub(piece.data_offset).filter(|o| *o < piece.data_len);
            t.chunks.push(data_start + inside.ok_or("frames outside the media data")?);
        }
        if !all_keys {
            let keys = track.keys.unwrap_or_else(|| (1..=samples).collect());
            t.keys.extend(keys.into_iter().map(|n| n + samples_before));
        }
        if reordered {
            let (version, runs) = track.offsets.unwrap_or((0, vec![[samples, 0]]));
            t.offsets_version = t.offsets_version.max(version);
            t.offsets.extend(runs);
        }
        let took: u64 = track.durations.iter().map(|[n, d]| u64::from(*n) * u64::from(*d)).sum();
        let began = piece.finished * i64::from(timescale) - took as i64;
        let due = u64::try_from(began - *origin.get_or_insert(began)).unwrap_or(0);
        let missed = due.saturating_sub(length);
        hold_last(&mut t.durations, missed);
        length += missed + took;
        t.durations.extend(track.durations);
        t.sizes.extend(track.sizes.into_iter().map(|n| [n]));
        data_start += piece.data_len;
    }

    let duration: u64 = t.durations.iter().map(|[n, d]| u64::from(*n) * u64::from(*d)).sum();
    let mut ftyp = b"isom".to_vec();
    ftyp.extend_from_slice(&0x200u32.to_be_bytes());
    ftyp.extend_from_slice(b"isomiso2avc1mp41");
    let mut head = boxed(b"ftyp", &ftyp);
    // The index holds absolute offsets, which depend on its own length
    // (the same whatever they are).
    let before_data = |moov: &[u8]| (ftyp.len() + 8 + moov.len() + 16) as u64;
    let start = before_data(&write_moov(&t, timescale, duration, &shape, 0));
    head.extend_from_slice(&write_moov(&t, timescale, duration, &shape, start));
    head.extend_from_slice(&1u32.to_be_bytes());
    head.extend_from_slice(b"mdat");
    head.extend_from_slice(&(data_start + 16).to_be_bytes());
    debug_assert_eq!(head.len() as u64, start);
    Ok(Joined { head, seconds: duration as f64 / f64::from(timescale) })
}

fn write_moov(t: &Tables, timescale: u32, duration: u64, shape: &[u8], data_start: u64) -> Vec<u8> {
    let mut mvhd = fields![0u64, 0u64, timescale, duration, 0x10000u32, 0x0100u16, 0u16, 0u64];
    mvhd.extend(UNIT_MATRIX.iter().flat_map(|n| n.to_be_bytes()));
    mvhd.extend_from_slice(&[0; 24]);
    mvhd.extend_from_slice(&2u32.to_be_bytes()); // the next track's id
    // Times, track 1, duration; layer, group, volume.
    let mut tkhd = fields![0u64, 0u64, 1u32, 0u32, duration, 0u64, 0u64];
    tkhd.extend_from_slice(shape);
    let mdhd = fields![0u64, 0u64, timescale, duration, 0x55c4u16 /* undetermined language */, 0u16];
    let mut hdlr = 0u32.to_be_bytes().to_vec();
    hdlr.extend_from_slice(b"vide");
    hdlr.extend_from_slice(&[0; 12]);
    hdlr.extend_from_slice(b"Video\0");
    let mut dref = 1u32.to_be_bytes().to_vec();
    dref.extend(full(b"url ", 0, 1, &[]));

    let mut stsd = (t.descriptions.len() as u32).to_be_bytes().to_vec();
    stsd.extend(t.descriptions.concat());
    let mut stsz = 0u32.to_be_bytes().to_vec();
    stsz.extend_from_slice(&(t.sizes.len() as u32).to_be_bytes());
    stsz.extend(t.sizes.iter().flatten().flat_map(|n| n.to_be_bytes()));
    let chunks: Vec<[u32; 2]> = t
        .chunks
        .iter()
        .map(|o| o + data_start)
        .map(|o| [(o >> 32) as u32, o as u32])
        .collect();
    let mut stbl = vec![full(b"stsd", 0, 0, &stsd), write_table(b"stts", 0, &t.durations)];
    if !t.offsets.is_empty() {
        stbl.push(write_table(b"ctts", t.offsets_version, &t.offsets));
    }
    if !t.keys.is_empty() {
        stbl.push(write_table(b"stss", 0, &t.keys.iter().map(|n| [*n]).collect::<Vec<_>>()));
    }
    stbl.push(write_table(b"stsc", 0, &t.chunk_runs));
    stbl.push(full(b"stsz", 0, 0, &stsz));
    stbl.push(write_table(b"co64", 0, &chunks));

    let minf = parent(
        b"minf",
        &[
            full(b"vmhd", 0, 1, &[0; 8]),
            parent(b"dinf", &[full(b"dref", 0, 0, &dref)]),
            parent(b"stbl", &stbl),
        ],
    );
    let mdia = parent(b"mdia", &[full(b"mdhd", 1, 0, &mdhd), full(b"hdlr", 0, 0, &hdlr), minf]);
    parent(
        b"moov",
        &[full(b"mvhd", 1, 0, &mvhd), parent(b"trak", &[full(b"tkhd", 1, 3, &tkhd), mdia])],
    )
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// A small recording as a printer writes it (`ftyp free mdat moov`):
    /// `frames` frames in chunks of two, frame k filled with `fill + k`.
    /// Not decodable: the codec setup is a stand-in.
    pub fn recording(frames: u8, fill: u8) -> Vec<u8> {
        let mut file = boxed(b"ftyp", b"isom\0\0\x02\0isomiso2avc1mp41");
        file.extend(boxed(b"free", &[]));
        let mut media = Vec::new();
        let (mut sizes, mut chunks) = (Vec::new(), Vec::new());
        for k in 0..frames {
            if k % 2 == 0 {
                chunks.push([(file.len() + 8 + media.len()) as u32]);
            }
            let size = 10 + usize::from(k);
            media.extend(vec![fill + k; size]);
            sizes.extend((size as u32).to_be_bytes());
        }
        file.extend(boxed(b"mdat", &media));

        let mut stsz = fields![0u32, u32::from(frames)];
        stsz.extend(sizes);
        let mut stsd = 1u32.to_be_bytes().to_vec();
        stsd.extend(boxed(b"avc1", b"codec setup"));
        let mut runs = vec![[1, 2, 1]];
        if frames % 2 == 1 {
            runs.push([chunks.len() as u32, 1, 1]);
        }
        let stbl = parent(
            b"stbl",
            &[
                full(b"stsd", 0, 0, &stsd),
                write_table(b"stts", 0, &[[u32::from(frames), 3000]]),
                write_table(b"stss", 0, &[[1]]),
                write_table(b"stsc", 0, &runs),
                full(b"stsz", 0, 0, &stsz),
                write_table(b"stco", 0, &chunks),
            ],
        );
        let mut hdlr = 0u32.to_be_bytes().to_vec();
        hdlr.extend_from_slice(b"vide");
        hdlr.extend_from_slice(&[0; 13]);
        let mut tkhd = vec![0; 36];
        tkhd.extend(UNIT_MATRIX.iter().flat_map(|n| n.to_be_bytes()));
        tkhd.extend(fields![1920u32 << 16, 1080u32 << 16]);
        let mdia = parent(
            b"mdia",
            &[
                full(b"mdhd", 0, 0, &fields![0u32, 0u32, 90_000u32, 3000 * u32::from(frames), 0u32]),
                full(b"hdlr", 0, 0, &hdlr),
                parent(b"minf", &[stbl]),
            ],
        );
        file.extend(parent(b"moov", &[parent(b"trak", &[full(b"tkhd", 0, 3, &tkhd), mdia])]));
        file
    }

    /// Split a recording into what [`join`] takes and its media data.
    fn piece(file: &[u8]) -> (Piece, &[u8]) {
        let mut at = 0usize;
        let mut data = (0, 0);
        loop {
            let (kind, header, len) = box_header(&file[at..]).unwrap();
            match &kind {
                b"mdat" => data = (at + header as usize, (len - header) as usize),
                b"moov" => break,
                _ => {}
            }
            at += len as usize;
        }
        (
            Piece { moov: file[at..].to_vec(), data_offset: data.0 as u64, data_len: data.1 as u64, finished: 0 },
            &file[data.0..data.0 + data.1],
        )
    }

    /// Every frame's bytes, read through the file's own index.
    pub fn frames(file: &[u8]) -> Vec<Vec<u8>> {
        let mut at = 0usize;
        loop {
            let (kind, _, len) = box_header(&file[at..]).unwrap();
            if &kind == b"moov" {
                break;
            }
            at += len as usize;
        }
        let t = read_track(&file[at..]).unwrap();
        let mut out = Vec::new();
        for (i, start) in t.chunks.iter().enumerate() {
            let run = t.chunk_runs.iter().rev().find(|r| r[0] as usize <= i + 1).unwrap();
            let mut from = *start as usize;
            for _ in 0..run[1] {
                let size = t.sizes[out.len()] as usize;
                out.push(file[from..from + size].to_vec());
                from += size;
            }
        }
        assert_eq!(out.len(), t.sizes.len());
        out
    }

    #[test]
    fn joined_frames_are_the_pieces_frames() {
        let files = [recording(5, 0), recording(4, 50), recording(3, 100)];
        let (pieces, data): (Vec<_>, Vec<_>) = files.iter().map(|f| piece(f)).unzip();
        let joined = join(&pieces).unwrap();
        let mut whole = joined.head;
        whole.extend(data.concat());
        let expected: Vec<Vec<u8>> = files.iter().flat_map(|f| frames(f)).collect();
        assert_eq!(frames(&whole), expected);
        assert!((joined.seconds - 12.0 * 3000.0 / 90_000.0).abs() < 1e-9);

        // The index comes first, and the media data box spans to the end.
        let kinds: Vec<[u8; 4]> = boxes(&whole).into_iter().map(|(k, _)| k).collect();
        assert_eq!(kinds, [*b"ftyp", *b"moov", *b"mdat"]);
        let (_, _, ftyp_len) = box_header(&whole).unwrap();
        let t = read_track(&whole[ftyp_len as usize..]).unwrap();
        assert_eq!(t.keys, Some(vec![1, 6, 10]), "each piece starts with a key frame");
        assert_eq!(t.descriptions.len(), 1, "one codec setup for all");
    }

    #[test]
    fn missed_seconds_are_held() {
        // 1, 2 and 1 s of video, ending at 101, 108 and 108.
        let files = [recording(30, 0), recording(60, 0), recording(30, 0)];
        let mut pieces: Vec<Piece> = files.iter().map(|f| piece(f).0).collect();
        for (p, finished) in pieces.iter_mut().zip([101, 108, 108]) {
            p.finished = finished;
        }
        let joined = join(&pieces).unwrap();
        let (_, _, ftyp_len) = box_header(&joined.head).unwrap();
        let t = read_track(&joined.head[ftyp_len as usize..]).unwrap();
        // The second began 5 s after the first ended; the third's time says
        // it began before the second ended, so it just follows.
        assert_eq!(t.durations, [[29, 3000], [1, 3000 + 5 * 90_000], [60, 3000], [30, 3000]]);
        assert!((joined.seconds - 9.0).abs() < 1e-9);
    }

    #[test]
    fn broken_indexes_are_refused() {
        assert!(join::<Piece>(&[]).is_err());
        let file = recording(4, 0);
        let (good, _) = piece(&file);
        let mut cut = good.moov.clone();
        cut.truncate(cut.len() - 4);
        assert!(join(&[Piece { moov: cut, ..good }]).is_err());
        let (good, _) = piece(&file);
        assert!(join(&[Piece { data_offset: 1 << 40, ..good }]).is_err(), "frames outside the data");
        // A table that claims more rows than it has.
        assert!(table::<3>(&[0xff; 32], 0).is_err());
    }

    /// Real recordings, each with the Unix second it ended:
    /// `FARMSLICER_MP4_PIECES=a.mp4@1000,b.mp4@1300
    /// FARMSLICER_MP4_OUT=joined.mp4 cargo test -- --ignored join_files`,
    /// then play or `ffprobe` the result.
    #[test]
    #[ignore]
    fn join_files() {
        let names = std::env::var("FARMSLICER_MP4_PIECES").expect("FARMSLICER_MP4_PIECES=a.mp4@1000,b.mp4@1300");
        let (names, ends): (Vec<&str>, Vec<&str>) = names.split(',').map(|n| n.split_once('@').unwrap()).unzip();
        let files: Vec<Vec<u8>> = names.iter().map(|n| std::fs::read(n).unwrap()).collect();
        let (mut pieces, data): (Vec<_>, Vec<_>) = files.iter().map(|f| piece(f)).unzip();
        for (p, end) in pieces.iter_mut().zip(ends) {
            p.finished = end.parse().unwrap();
        }
        let mut whole = join(&pieces).unwrap().head;
        whole.extend(data.concat());
        std::fs::write(std::env::var("FARMSLICER_MP4_OUT").expect("FARMSLICER_MP4_OUT"), whole).unwrap();
    }
}
