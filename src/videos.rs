//! The videos printers keep of their prints: the camera's recording and the
//! timelapse, played and downloaded through FarmSlicer.
//!
//! Nothing is fetched until someone asks, and nothing is stored here: the
//! bytes a browser asks for are read from the printer and passed on.
//!
//! - `GET /api/prints/{id}/videos` asks the printer what it has of a print
//!   (each protocol finds them its own way: `bambu/videos.rs`), and says when
//!   the print's layers began (src/db/layers.rs).
//! - `GET /api/prints/{id}/videos/{key}` serves one, with byte ranges, so
//!   the browser's own player can seek and its download can resume. A
//!   recording the printer keeps in pieces is served as one MP4: the pieces'
//!   indexes are read (about 100 KB each) and joined into one that goes in
//!   front of their media data (src/mp4.rs).
//!
//! Both are for whoever can see the print.

use std::collections::{HashMap, VecDeque};
use std::ops::Range;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Extension, Json, Router};
use bytes::Bytes;
use chrono::{DateTime, NaiveDateTime, Utc};
use futures_util::{StreamExt, TryStreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio::sync::{OnceCell, Semaphore, mpsc};

use crate::auth::CurrentUser;
use crate::bambu::ftps::{self, Session};
use crate::db::{PrintRecord, Printer};
use crate::groups_api;
use crate::mp4;
use crate::printer::{Protocol, protocol_of};
use crate::server::AppState;

type ApiError = (StatusCode, Json<Value>);

fn api_err(code: StatusCode, msg: impl Into<String>) -> ApiError {
    (code, Json(json!({"error": msg.into()})))
}

pub fn routes() -> Router<Arc<AppState>> {
    Router::new()
        .route("/api/prints/{id}/videos", get(list_videos))
        .route("/api/prints/{id}/videos/{key}", get(serve_video))
}

// -- What printers have ------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    /// The camera's recording of the whole print (or what's left of it).
    Recording,
    Timelapse,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Span {
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
}

/// A file on the printer.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct RemoteFile {
    pub path: String,
    pub size: u64,
    pub finished: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct Video {
    /// Names it in its URL.
    pub key: String,
    pub kind: Kind,
    /// Browsers can play it (MP4); otherwise it's only for downloading.
    pub playable: bool,
    /// What it covers, when known.
    pub span: Option<Span>,
    /// In order.
    pub files: Vec<RemoteFile>,
    /// Changes when the files do.
    version: String,
}

impl Video {
    /// One video out of MP4 pieces.
    pub fn mp4(kind: Kind, span: Option<Span>, files: Vec<RemoteFile>) -> Video {
        let key = match kind {
            Kind::Recording => "recording",
            Kind::Timelapse => "timelapse",
        };
        Self::new(key.to_string(), kind, true, span, files)
    }

    /// An AVI file, served as it is.
    pub fn avi(kind: Kind, file: RemoteFile) -> Video {
        let key = file.path.rsplit('/').next().unwrap_or_default().to_string();
        Self::new(key, kind, false, None, vec![file])
    }

    fn new(key: String, kind: Kind, playable: bool, span: Option<Span>, files: Vec<RemoteFile>) -> Video {
        let mut hash = Sha256::new();
        // How the pieces are joined: change it when that changes, or browsers
        // go on with parts of the file as it was.
        hash.update("real time\n");
        for f in &files {
            hash.update(format!("{}\n{}\n{}\n", f.path, f.size, f.finished.timestamp()));
        }
        let version = hex::encode(&hash.finalize()[..8]);
        Video { key, kind, playable, span, files, version }
    }

    fn bytes(&self) -> u64 {
        self.files.iter().map(|f| f.size).sum()
    }
}

pub enum Found {
    Videos(Vec<Video>),
    /// The printer no longer has what tells this print's videos from others.
    CantTell,
}

// -- Serving a video ---------------------------------------------------------

/// A file made of `head` and then ranges of files on the printer.
struct Served {
    head: Bytes,
    extents: Vec<Extent>,
    total: u64,
    /// The pieces' own indexes, kept while the print runs (see [`prepare`]).
    indexes: Indexes,
}

/// Indexes already read, by the file they're of.
type Indexes = HashMap<RemoteFile, Arc<mp4::Piece>>;

#[derive(Debug, PartialEq, Clone)]
struct Extent {
    path: String,
    offset: u64,
    len: u64,
}

impl Served {
    fn new(head: Vec<u8>, extents: Vec<Extent>) -> Self {
        let total = head.len() as u64 + extents.iter().map(|e| e.len).sum::<u64>();
        Self { head: head.into(), extents, total, indexes: Indexes::new() }
    }

    /// What to read for `range` of the whole: some of the head, then parts
    /// of files.
    fn parts(&self, range: &Range<u64>) -> (Bytes, Vec<Extent>) {
        let head_len = self.head.len() as u64;
        let head = self.head.slice(range.start.min(head_len) as usize..range.end.min(head_len) as usize);
        let mut at = head_len;
        let mut out = Vec::new();
        for e in &self.extents {
            let from = range.start.max(at);
            let to = range.end.min(at + e.len);
            if from < to {
                out.push(Extent { path: e.path.clone(), offset: e.offset + (from - at), len: to - from });
            }
            at += e.len;
        }
        (head, out)
    }
}

/// A video someone asked about, and how to serve it once someone played it.
struct Known {
    print_id: String,
    video: Video,
    served: OnceCell<Served>,
}

/// An index of a ten-hour recording takes about 15 MB (twice that while the
/// print runs).
const KEPT: usize = 8;
/// Reads under way per printer: a player has one or two (it starts a new
/// one to seek before it drops the old).
const READERS: usize = 4;

#[derive(Default)]
pub struct Videos {
    known: Mutex<VecDeque<Arc<Known>>>,
    readers: Mutex<HashMap<String, Arc<Semaphore>>>,
}

impl Videos {
    fn get(&self, print_id: &str, key: &str, version: &str) -> Option<Arc<Known>> {
        let mut known = self.known.lock().unwrap();
        let at = known
            .iter()
            .position(|k| k.print_id == print_id && k.video.key == key && k.video.version == version)?;
        let hit = known.remove(at)?;
        known.push_back(hit.clone());
        Some(hit)
    }

    /// Keep what a printer said, unless it's known (its index too).
    fn remember(&self, print_id: &str, video: Video) -> Arc<Known> {
        if let Some(known) = self.get(print_id, &video.key, &video.version) {
            return known;
        }
        let entry = Arc::new(Known { print_id: print_id.to_string(), video, served: OnceCell::new() });
        let mut known = self.known.lock().unwrap();
        known.push_back(entry.clone());
        while known.len() > KEPT {
            known.pop_front();
        }
        entry
    }

    /// The indexes read for earlier versions of a video.
    fn indexes(&self, print_id: &str, key: &str) -> Indexes {
        let known = self.known.lock().unwrap();
        let earlier = known.iter().filter(|k| k.print_id == print_id && k.video.key == key);
        earlier.filter_map(|k| k.served.get()).flat_map(|s| s.indexes.clone()).collect()
    }

    fn forget(&self, entry: &Arc<Known>) {
        self.known.lock().unwrap().retain(|k| !Arc::ptr_eq(k, entry));
    }

    fn readers_of(&self, printer_id: &str) -> Arc<Semaphore> {
        let mut readers = self.readers.lock().unwrap();
        readers.entry(printer_id.to_string()).or_insert_with(|| Arc::new(Semaphore::new(READERS))).clone()
    }
}

/// Where a printer's files are.
#[derive(Clone)]
struct Source {
    address: String,
    port: u16,
    access_code: String,
}

impl Source {
    fn of(printer: &Printer) -> Source {
        Source {
            address: printer.address.trim().to_string(),
            port: ftps::FTPS_PORT,
            access_code: printer.access_code.trim().to_string(),
        }
    }

    async fn open(&self) -> Result<Session, String> {
        Session::open(&self.address, self.port, &self.access_code).await.map_err(|e| e.to_string())
    }
}

/// An index bigger than this isn't one (a 5-minute piece's is 100 KB).
const MAX_INDEX: u64 = 32 << 20;

/// Read one MP4's index. `None`: it has none, so it's still being written
/// (or was cut off), or it's gone.
async fn read_index(session: &mut Session, file: &RemoteFile) -> Result<Option<mp4::Piece>, String> {
    let mut data = None;
    let mut at = 0u64;
    let mut window = (0u64, Vec::new());
    while at < file.size {
        // One read shows the boxes before the media data.
        let mut header = window.1.get((at - window.0) as usize..).and_then(mp4::box_header);
        if header.is_none() {
            let Some(bytes) = session.read_range(&file.path, at, 64).await.map_err(|e| e.to_string())? else {
                return Ok(None);
            };
            header = mp4::box_header(&bytes);
            window = (at, bytes);
        }
        let Some((kind, header_len, len)) = header else { return Ok(None) };
        match &kind {
            b"mdat" => data = Some((at + header_len, len - header_len)),
            b"moov" => {
                let Some((data_offset, data_len)) = data else {
                    return Err(format!("{}: the index comes before the video", file.path));
                };
                if len > MAX_INDEX {
                    return Err(format!("{}: its index is too big", file.path));
                }
                let moov = session.read_range(&file.path, at, len as usize).await.map_err(|e| e.to_string())?;
                return Ok(moov
                    .filter(|m| m.len() as u64 == len)
                    .map(|moov| mp4::Piece { moov, data_offset, data_len, finished: file.finished.timestamp() }));
            }
            _ => {}
        }
        at = at.saturating_add(len);
    }
    Ok(None)
}

/// Sessions reading indexes at once.
const INDEX_SESSIONS: usize = 3;

async fn read_indexes(source: &Source, files: &[RemoteFile]) -> Result<Vec<Option<mp4::Piece>>, String> {
    let share = files.len().div_ceil(INDEX_SESSIONS).max(1);
    let read_share = |share: Vec<RemoteFile>| async move {
        let mut session = source.open().await?;
        let mut out = Vec::new();
        for file in &share {
            out.push(read_index(&mut session, file).await?);
        }
        session.quit().await;
        Ok::<_, String>(out)
    };
    let shares: Vec<Vec<RemoteFile>> = files.chunks(share).map(<[RemoteFile]>::to_vec).collect();
    let read: Vec<_> = futures_util::stream::iter(shares.into_iter().map(read_share))
        .buffered(INDEX_SESSIONS)
        .try_collect()
        .await?;
    Ok(read.into_iter().flatten().collect())
}

/// Work out how to serve a video. `had`: indexes that needn't be read
/// again. `growing`: the print still runs, so the same video comes back with
/// one more piece every few minutes; keep its indexes for then.
async fn prepare(source: &Source, video: &Video, had: &Indexes, growing: bool) -> Result<Served, String> {
    if !video.playable {
        let whole = |f: &RemoteFile| Extent { path: f.path.clone(), offset: 0, len: f.size };
        return Ok(Served::new(Vec::new(), video.files.iter().map(whole).collect()));
    }
    let missing: Vec<RemoteFile> = video.files.iter().filter(|f| !had.contains_key(f)).cloned().collect();
    let mut read = read_indexes(source, &missing).await?.into_iter();
    let mut pieces = Vec::new();
    let mut extents = Vec::new();
    let mut indexes = Indexes::new();
    for file in &video.files {
        let index = match had.get(file) {
            Some(piece) => Some(piece.clone()),
            None => read.next().flatten().map(Arc::new),
        };
        match index {
            Some(piece) => {
                if growing {
                    indexes.insert(file.clone(), piece.clone());
                }
                extents.push(Extent { path: file.path.clone(), offset: piece.data_offset, len: piece.data_len });
                pieces.push(piece);
            }
            None => println!("Video {}: skipped, it isn't finished or is gone", file.path),
        }
    }
    if pieces.is_empty() {
        return Err("the printer hasn't finished writing it yet".into());
    }
    let joined = tokio::task::spawn_blocking(move || mp4::join(&pieces))
        .await
        .map_err(|e| format!("joining the recording failed: {e}"))??;
    Ok(Served { indexes, ..Served::new(joined.head, extents) })
}

type Chunks = mpsc::Sender<Result<Bytes, std::io::Error>>;

/// A paused player stops reading. Give up before the printer does (vsftpd:
/// 5 minutes); the player asks again from where it was.
const PAUSE_LIMIT: Duration = Duration::from_secs(4 * 60);

/// Pass on `chunk`; false once nobody wants more, or not for now (the
/// response then ends short of its length).
async fn pass_on(tx: &Chunks, chunk: Bytes) -> bool {
    matches!(tokio::time::timeout(PAUSE_LIMIT, tx.send(Ok(chunk))).await, Ok(Ok(())))
}

/// Read `head` and `parts` into `tx`, until the client leaves or pauses for
/// long. `Err`: the printer failed.
async fn relay(source: &Source, head: Bytes, parts: Vec<Extent>, tx: &Chunks) -> Result<(), String> {
    if !head.is_empty() && !pass_on(tx, head).await {
        return Ok(());
    }
    if parts.is_empty() {
        return Ok(());
    }
    let mut session = source.open().await?;
    for part in parts {
        let Some(mut file) = session.open_file(&part.path, part.offset).await.map_err(|e| e.to_string())? else {
            return Err(format!("{} is gone", part.path));
        };
        let mut left = part.len;
        while left > 0 {
            let chunk = tokio::select! {
                chunk = file.chunk() => chunk.map_err(|e| e.to_string())?,
                () = tx.closed() => return Ok(()),
            };
            let mut chunk = chunk.ok_or_else(|| format!("{} ended early", part.path))?;
            chunk.truncate(usize::try_from(left).unwrap_or(usize::MAX));
            left -= chunk.len() as u64;
            if !pass_on(tx, chunk).await {
                return Ok(());
            }
        }
        file.abandon().await.map_err(|e| e.to_string())?;
    }
    session.quit().await;
    Ok(())
}

/// The bytes a `Range` header asks for. `None`: all of them (no header, or
/// one we needn't honour, like several ranges). `Err`: none exist.
fn asked_range(headers: &HeaderMap, total: u64, etag: &str) -> Result<Option<Range<u64>>, ()> {
    let Some(spec) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("bytes="))
    else {
        return Ok(None);
    };
    // Resuming a download of something that has changed since: all of it.
    if headers.get(header::IF_RANGE).is_some_and(|v| v.as_bytes() != etag.as_bytes()) {
        return Ok(None);
    }
    let Some((from, to)) = spec.split_once('-') else { return Ok(None) };
    let range = match (from.trim().parse::<u64>(), to.trim().parse::<u64>()) {
        (Ok(from), Ok(to)) if to >= from => from..to.saturating_add(1).min(total),
        (Ok(from), Err(_)) if to.trim().is_empty() => from..total,
        (Err(_), Ok(last)) if from.trim().is_empty() => total.saturating_sub(last)..total,
        _ => return Ok(None),
    };
    if range.is_empty() { Err(()) } else { Ok(Some(range)) }
}

// -- HTTP --------------------------------------------------------------------

/// A print the caller can see, on a printer that keeps videos.
fn print_on_printer(
    state: &AppState,
    user: &crate::db::User,
    id: &str,
) -> Result<(PrintRecord, Printer), ApiError> {
    let (tree, viewer) = groups_api::context(state, user);
    let print = state
        .db
        .get_print(id)
        .filter(|p| crate::prints_api::can_see_print(state, &tree, &viewer, p))
        .ok_or_else(|| api_err(StatusCode::NOT_FOUND, "print not found"))?;
    let printer = print
        .printer_id
        .as_deref()
        .and_then(|p| state.db.get_printer(p))
        .ok_or_else(|| api_err(StatusCode::NOT_FOUND, "this print's printer was removed"))?;
    if !protocol_of(&printer).is_some_and(|p| p.capabilities().recordings) {
        return Err(api_err(StatusCode::NOT_FOUND, "this printer keeps no videos FarmSlicer can fetch"));
    }
    Ok((print, printer))
}

fn sqlite_time(s: &str) -> Option<DateTime<Utc>> {
    NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M:%S").ok().map(|t| t.and_utc())
}

fn to_sqlite(t: DateTime<Utc>) -> String {
    t.format("%Y-%m-%d %H:%M:%S").to_string()
}

/// Ask the printer what it has of `print`.
async fn ask(print: &PrintRecord, printer: &Printer) -> Result<Found, ApiError> {
    let start = print
        .started_at
        .as_deref()
        .and_then(sqlite_time)
        .ok_or_else(|| api_err(StatusCode::NOT_FOUND, "this print never started"))?;
    // Prints from before the upload was noted: it was seconds before the start.
    let sent = print.uploaded_at.as_deref().and_then(sqlite_time).unwrap_or(start);
    let finished = print.finished_at.as_deref().and_then(sqlite_time);
    let span = Span { start, end: finished.unwrap_or_else(Utc::now) };
    let found = match protocol_of(printer) {
        Some(Protocol::Bambu) => {
            let mut session = Source::of(printer).open().await.map_err(|e| unreachable(printer, &e))?;
            let found = crate::bambu::videos::find(&mut session, &print.file_name, sent, span, finished.is_none()).await;
            session.quit().await;
            found
        }
        _ => return Err(api_err(StatusCode::NOT_FOUND, "this printer keeps no videos FarmSlicer can fetch")),
    };
    found.map_err(|e| unreachable(printer, &e))
}

/// Not a 5xx: printers are switched off all the time, and the web app
/// reports those as server errors.
fn unreachable(printer: &Printer, why: &str) -> ApiError {
    eprintln!("Printer {}: can't get its videos: {why}", printer.name);
    api_err(StatusCode::CONFLICT, format!("Couldn't get videos from {}: {why}", printer.name))
}

/// `GET /api/prints/{id}/videos`: what the printer has of this print.
/// `{"videos": [...], "note": null | "cant_tell"}`.
async fn list_videos(
    State(state): State<Arc<AppState>>,
    Extension(CurrentUser(user)): Extension<CurrentUser>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let (print, printer) = print_on_printer(&state, &user, &id)?;
    let videos = match ask(&print, &printer).await? {
        Found::CantTell => return Ok(Json(json!({"videos": [], "note": "cant_tell", "layers": []}))),
        Found::Videos(videos) => videos,
    };
    let list: Vec<Value> = videos
        .into_iter()
        .map(|v| {
            let known = state.videos.remember(&print.id, v);
            let v = &known.video;
            json!({
                "key": v.key,
                "kind": v.kind,
                "playable": v.playable,
                "bytes": v.bytes(),
                "files": v.files.len(),
                "starts_at": v.span.map(|s| to_sqlite(s.start)),
                "ends_at": v.span.map(|s| to_sqlite(s.end)),
                "url": format!("/api/prints/{}/videos/{}?v={}", print.id, v.key, v.version),
            })
        })
        .collect();
    Ok(Json(json!({"videos": list, "note": null, "layers": state.db.print_layers(&print.id)})))
}

#[derive(Deserialize)]
struct VideoQuery {
    /// The version the list gave.
    v: Option<String>,
    /// `1`: as a download.
    #[serde(default, deserialize_with = "crate::query::flag")]
    download: Option<bool>,
}

/// `<print>-recording.mp4`, in characters every header and file system takes.
fn download_name(print: &PrintRecord, video: &Video) -> String {
    let stem: String =
        print.name.chars().map(|c| if c.is_ascii_alphanumeric() || " ._-+()".contains(c) { c } else { '_' }).collect();
    let stem = stem.trim().trim_end_matches(".stl").trim_end_matches(".3mf");
    if video.playable { format!("{stem}-{}.mp4", video.key) } else { format!("{stem}-{}", video.key) }
}

/// `GET /api/prints/{id}/videos/{key}?v=&download=1`: the video itself,
/// with byte ranges.
async fn serve_video(
    State(state): State<Arc<AppState>>,
    Extension(CurrentUser(user)): Extension<CurrentUser>,
    Path((id, key)): Path<(String, String)>,
    Query(q): Query<VideoQuery>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let (print, printer) = print_on_printer(&state, &user, &id)?;
    let known = match q.v.as_deref().and_then(|v| state.videos.get(&print.id, &key, v)) {
        Some(known) => known,
        // An old link, or it was dropped to make room: look again.
        None => match ask(&print, &printer).await? {
            Found::Videos(videos) => videos.into_iter().find(|v| v.key == key),
            Found::CantTell => None,
        }
        .map(|v| state.videos.remember(&print.id, v))
        .ok_or_else(|| api_err(StatusCode::NOT_FOUND, "the printer doesn't have this video any more"))?,
    };
    let source = Source::of(&printer);
    let served = known
        .served
        .get_or_try_init(|| async {
            let had = state.videos.indexes(&print.id, &key);
            prepare(&source, &known.video, &had, print.finished_at.is_none()).await
        })
        .await
        .map_err(|e| unreachable(&printer, &e))?;

    let etag = format!("\"{}\"", known.video.version);
    let total = served.total;
    let Ok(asked) = asked_range(&headers, total, &etag) else {
        let none = [(header::CONTENT_RANGE, format!("bytes */{total}"))];
        return Ok((StatusCode::RANGE_NOT_SATISFIABLE, none).into_response());
    };
    let range = asked.clone().unwrap_or(0..total);
    let (head, parts) = served.parts(&range);

    // Reads of the index alone don't need the printer.
    let permit = if parts.is_empty() {
        None
    } else {
        let readers = state.videos.readers_of(&printer.id);
        let permit = tokio::time::timeout(Duration::from_secs(10), readers.acquire_owned()).await;
        Some(permit.ok().and_then(Result::ok).ok_or_else(|| {
            api_err(
                StatusCode::TOO_MANY_REQUESTS,
                format!("{} is already sending videos to several people. Try again in a moment.", printer.name),
            )
        })?)
    };

    let (tx, rx) = mpsc::channel(8);
    let (task_state, task_known, name) = (state.clone(), known.clone(), printer.name.clone());
    tokio::spawn(async move {
        let _permit = permit;
        if let Err(e) = relay(&source, head, parts, &tx).await {
            eprintln!("Printer {name}: sending a video stopped: {e}");
            // Its files may have changed: the next request looks again.
            task_state.videos.forget(&task_known);
            // The response ends short of its length, so the browser knows.
            let _ = tx.try_send(Err(std::io::Error::other(e)));
        }
    });

    let stream = futures_util::stream::unfold(rx, |mut rx| async move { rx.recv().await.map(|item| (item, rx)) });
    let mut response = Body::from_stream(stream).into_response();
    if asked.is_some() {
        *response.status_mut() = StatusCode::PARTIAL_CONTENT;
    }
    let h = response.headers_mut();
    let mut set = |name, value: String| {
        if let Ok(v) = HeaderValue::from_str(&value) {
            h.insert(name, v);
        }
    };
    if asked.is_some() {
        set(header::CONTENT_RANGE, format!("bytes {}-{}/{total}", range.start, range.end - 1));
    }
    set(header::CONTENT_LENGTH, (range.end - range.start).to_string());
    set(header::CONTENT_TYPE, if known.video.playable { "video/mp4" } else { "video/x-msvideo" }.into());
    set(header::ACCEPT_RANGES, "bytes".into());
    set(header::ETAG, etag);
    set(header::CACHE_CONTROL, "private, max-age=3600".into());
    let disposition = if q.download.unwrap_or(false) { "attachment" } else { "inline" };
    set(header::CONTENT_DISPOSITION, format!("{disposition}; filename=\"{}\"", download_name(&print, &known.video)));
    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bambu::ftps::tests::fake_server;

    fn headers(range: &str) -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert(header::RANGE, HeaderValue::from_str(range).unwrap());
        h
    }

    #[test]
    fn ranges() {
        let ask = |r: &str| asked_range(&headers(r), 1000, "\"a\"");
        assert_eq!(asked_range(&HeaderMap::new(), 1000, "\"a\""), Ok(None));
        assert_eq!(ask("bytes=0-"), Ok(Some(0..1000)));
        assert_eq!(ask("bytes=10-19"), Ok(Some(10..20)));
        assert_eq!(ask("bytes=990-5000"), Ok(Some(990..1000)));
        assert_eq!(ask("bytes=-100"), Ok(Some(900..1000)));
        assert_eq!(ask("bytes=1000-"), Err(()));
        assert_eq!(ask("bytes=0-1,5-6"), Ok(None), "several ranges: the whole file");
        assert_eq!(ask("bytes=9-3"), Ok(None));
        let mut resumed = headers("bytes=10-");
        resumed.insert(header::IF_RANGE, HeaderValue::from_static("\"a\""));
        assert_eq!(asked_range(&resumed, 1000, "\"a\""), Ok(Some(10..1000)));
        assert_eq!(asked_range(&resumed, 1000, "\"b\""), Ok(None), "it changed");
    }

    #[test]
    fn a_range_falls_in_the_right_files() {
        let extent = |path: &str, offset, len| Extent { path: path.into(), offset, len };
        let served = Served::new(vec![7; 10], vec![extent("/a", 48, 100), extent("/b", 48, 50)]);
        assert_eq!(served.total, 160);
        let (head, parts) = served.parts(&(0..160));
        assert_eq!((head.len(), parts), (10, vec![extent("/a", 48, 100), extent("/b", 48, 50)]));
        let (head, parts) = served.parts(&(5..12));
        assert_eq!((head.len(), parts), (5, vec![extent("/a", 48, 2)]));
        let (head, parts) = served.parts(&(100..120));
        assert_eq!((head.len(), parts), (0, vec![extent("/a", 138, 10), extent("/b", 48, 10)]));
        assert_eq!(served.parts(&(110..111)).1, [extent("/b", 48, 1)]);
        assert_eq!(served.parts(&(0..10)).1, []);
    }

    async fn collect(source: &Source, served: &Served, range: Range<u64>) -> Result<Vec<u8>, String> {
        let (head, parts) = served.parts(&range);
        let (tx, mut rx) = mpsc::channel(8);
        let source = source.clone();
        let task = tokio::spawn(async move { relay(&source, head, parts, &tx).await });
        let mut out = Vec::new();
        while let Some(chunk) = rx.recv().await {
            out.extend_from_slice(&chunk.unwrap());
        }
        task.await.unwrap().map(|()| out)
    }

    /// From pieces on a printer to one seekable file, over real FTPS.
    #[tokio::test]
    async fn pieces_play_as_one() {
        let (port, seen) = fake_server("12345678").await;
        let pieces = [mp4::tests::recording(6, 0), mp4::tests::recording(5, 60), mp4::tests::recording(4, 120)];
        let mut files = Vec::new();
        for (i, bytes) in pieces.iter().enumerate() {
            let path = format!("/ipcam/{i}.mp4");
            files.push(RemoteFile { path: path.clone(), size: bytes.len() as u64, finished: Utc::now() });
            seen.lock().unwrap().files.push((path, bytes.clone(), "20261215222311"));
        }
        // The one being written: no index yet, and an unfinished length.
        let mut growing = pieces[0][..60].to_vec();
        growing[40..44].copy_from_slice(&[0; 4]);
        files.push(RemoteFile { path: "/ipcam/3.mp4".into(), size: 60, finished: Utc::now() });
        seen.lock().unwrap().files.push(("/ipcam/3.mp4".into(), growing, "20261215222311"));

        let source = Source { address: "127.0.0.1".into(), port, access_code: "12345678".into() };
        let video = Video::mp4(Kind::Recording, None, files);
        let served = prepare(&source, &video, &Indexes::new(), true).await.unwrap();
        assert_eq!(served.extents.len(), 3);

        // Asked again a piece later, only the new one is read.
        seen.lock().unwrap().reads.clear();
        let again = prepare(&source, &video, &served.indexes, false).await.unwrap();
        assert_eq!(again.head, served.head);
        assert!(again.indexes.is_empty());
        assert!(seen.lock().unwrap().reads.iter().all(|r| r.0 == "/ipcam/3.mp4"));

        let whole = collect(&source, &served, 0..served.total).await.unwrap();
        assert_eq!(whole.len() as u64, served.total);
        let expected: Vec<Vec<u8>> = pieces.iter().flat_map(|p| mp4::tests::frames(p)).collect();
        assert_eq!(mp4::tests::frames(&whole), expected);

        // Any range is the same bytes, and reads only the file it is in.
        seen.lock().unwrap().reads.clear();
        let last = served.total - 20;
        assert_eq!(collect(&source, &served, last..served.total).await.unwrap(), whole[last as usize..]);
        let reads = seen.lock().unwrap().reads.clone();
        assert_eq!(reads.len(), 1);
        assert_eq!(reads[0].0, "/ipcam/2.mp4");
        for start in (0..served.total - 40).step_by(37) {
            let range = start..start + 40;
            let got = collect(&source, &served, range.clone()).await.unwrap();
            assert_eq!(got, whole[range.start as usize..range.end as usize]);
        }

        // A piece overwritten since ends the response with an error.
        seen.lock().unwrap().files.retain(|(p, ..)| p != "/ipcam/1.mp4");
        assert!(collect(&source, &served, 0..served.total).await.is_err());
    }

    #[test]
    fn known_videos() {
        let videos = Videos::default();
        let file = |size| RemoteFile { path: "/ipcam/1.mp4".into(), size, finished: DateTime::UNIX_EPOCH };
        let first = videos.remember("p", Video::mp4(Kind::Recording, None, vec![file(1)]));
        let again = videos.remember("p", Video::mp4(Kind::Recording, None, vec![file(1)]));
        assert!(Arc::ptr_eq(&first, &again), "asked twice, read once");
        let grown = videos.remember("p", Video::mp4(Kind::Recording, None, vec![file(2)]));
        assert!(!Arc::ptr_eq(&first, &grown));
        assert!(videos.get("p", "recording", &first.video.version).is_some(), "a player keeps its version");
        assert!(videos.get("q", "recording", &first.video.version).is_none());
        for n in 10..10 + KEPT as u64 {
            videos.remember("p", Video::mp4(Kind::Recording, None, vec![file(n)]));
        }
        assert!(videos.get("p", "recording", &grown.video.version).is_none());
    }

    /// Against a real printer, reading only:
    /// `FARMSLICER_VIDEO_TEST=host:code:uploaded-file:start:end` (times as
    /// the print has them, with `T` and `.` for the space and colons, e.g.
    /// `2026-12-17T03.58.28`), and `FARMSLICER_VIDEO_OUT` a directory for
    /// the timelapse, the recording's index and its last 8 MB.
    #[tokio::test]
    #[ignore]
    async fn live_videos() {
        let target = std::env::var("FARMSLICER_VIDEO_TEST").expect("FARMSLICER_VIDEO_TEST");
        let out = std::path::PathBuf::from(std::env::var("FARMSLICER_VIDEO_OUT").expect("FARMSLICER_VIDEO_OUT"));
        let parts: Vec<&str> = target.split(':').collect();
        let time = |s: &str| NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H.%M.%S").unwrap().and_utc();
        let source = Source { address: parts[0].into(), port: ftps::FTPS_PORT, access_code: parts[1].into() };
        let span = Span { start: time(parts[3]), end: time(parts[4]) };
        let started = std::time::Instant::now();
        let mut session = source.open().await.unwrap();
        let found = crate::bambu::videos::find(&mut session, parts[2], span.start, span, false).await.unwrap();
        session.quit().await;
        let Found::Videos(videos) = found else { panic!("the upload is gone") };
        println!("found {} in {:.1?}", videos.len(), started.elapsed());
        for video in videos {
            let started = std::time::Instant::now();
            let served = prepare(&source, &video, &Indexes::new(), false).await.unwrap();
            println!(
                "{}: {} files, {:?}, {} bytes, index {} bytes in {:.1?}",
                video.key,
                video.files.len(),
                video.span,
                served.total,
                served.head.len(),
                started.elapsed()
            );
            let from = served.total.saturating_sub(8 << 20).max(served.head.len() as u64);
            let tail = collect(&source, &served, from..served.total).await.unwrap();
            // Sparse: the bytes in between read as zeros.
            let mut file = std::fs::File::create(out.join(format!("{}.mp4", video.key))).unwrap();
            use std::io::{Seek, SeekFrom, Write};
            file.write_all(&served.head).unwrap();
            file.seek(SeekFrom::Start(from)).unwrap();
            file.write_all(&tail).unwrap();
        }
    }
}
