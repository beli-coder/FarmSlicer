//! Finding a print's videos on a Bambu printer.
//!
//! The printer keeps two kinds (measured on X1C and H2D, see
//! `plans/print-videos.md`):
//! - `/ipcam/ipcam-record.<date>_<time>.<n>.mp4`: the camera's recording
//!   while it prints, in pieces of 250 MB (about 5 minutes), the oldest
//!   overwritten when its share of the storage is full;
//! - `/timelapse/video_<date>_<time>.mp4`: one per print that asked for it.
//!
//! Nothing in them says which print they show, and the printers' clocks are
//! not to be trusted: off by hours to days on a network without time
//! servers, with file names in yet another time zone. But the file uploaded
//! for a print carries the same clock's time (`MDTM`), and we know when we
//! finished uploading it, so times measured from that one are right.

use chrono::{DateTime, NaiveDateTime, TimeDelta, Utc};

use super::ftps::{Entry, Session};
use crate::videos::{Found, Kind, RemoteFile, Span, Video};

/// File names hold the time a video began, in some time zone: how far from
/// the file's own time it can be.
const ZONES: TimeDelta = TimeDelta::hours(15);
/// The last piece is closed a little after the print ends (2 to 21 s seen).
const RECORDING_SLACK: TimeDelta = TimeDelta::seconds(90);
/// A file changed this recently is still being written. It can't be played
/// until it's finished, and it grows with every look.
const WRITING: TimeDelta = TimeDelta::seconds(60);
/// A timelapse is written when the print has ended.
const TIMELAPSE_SLACK: TimeDelta = TimeDelta::minutes(10);

/// The time in `ipcam-record.2026-12-15_17-28-52.8.mp4` and
/// `video_2026-11-29_09-20-45.mp4`.
fn name_time(name: &str) -> Option<NaiveDateTime> {
    let rest = name.strip_prefix("ipcam-record.").or_else(|| name.strip_prefix("video_"))?;
    NaiveDateTime::parse_from_str(rest.get(..19)?, "%Y-%m-%d_%H-%M-%S").ok()
}

/// The files of `dir` that can be from between `from` and `to` going by
/// their names, with the time each was finished. (Asking the printer for
/// every file's time takes long once there are hundreds.)
async fn finished_files(
    session: &mut Session,
    dir: &str,
    from: NaiveDateTime,
    to: NaiveDateTime,
) -> Result<Vec<(Entry, NaiveDateTime)>, String> {
    let mut out = Vec::new();
    for entry in session.list(dir).await.map_err(|e| e.to_string())? {
        let near = name_time(&entry.name).is_some_and(|t| t > from - ZONES && t < to + ZONES);
        if !near || !(entry.name.ends_with(".mp4") || entry.name.ends_with(".avi")) {
            continue;
        }
        // Gone by now (overwritten)? Then it isn't there to show either.
        let time = session.modified(&format!("{dir}/{}", entry.name)).await.map_err(|e| e.to_string())?;
        if let Some(time) = time.filter(|t| *t > from && *t <= to) {
            out.push((entry, time));
        }
    }
    out.sort_by_key(|(_, time)| *time);
    Ok(out)
}

/// The videos of the print whose project was uploaded as `file_name` at
/// `sent` and ran over `print` (true times; a print still running ends now).
pub async fn find(
    session: &mut Session,
    file_name: &str,
    sent: DateTime<Utc>,
    print: Span,
    running: bool,
) -> Result<Found, String> {
    let Some(uploaded) = session.modified(&format!("/{file_name}")).await.map_err(|e| e.to_string())? else {
        return Ok(Found::CantTell);
    };
    // From the printer's clock to the real time.
    let real = |t: NaiveDateTime| -> DateTime<Utc> { sent + (t - uploaded) };
    let ended = uploaded + (print.end - sent);

    let mut videos = Vec::new();
    let until = if running { ended - WRITING } else { ended + RECORDING_SLACK };
    let pieces = finished_files(session, "/ipcam", uploaded, until).await?;
    let first = match pieces.first() {
        None => None,
        // Its thumbnail is written as the recording starts.
        Some((entry, finished)) => {
            let stem = entry.name.rsplit_once('.').map_or(entry.name.as_str(), |(s, _)| s);
            let thumbnail = format!("/ipcam/thumbnail/{stem}.jpg");
            let started = session.modified(&thumbnail).await.map_err(|e| e.to_string())?;
            Some(started.filter(|s| s <= finished).unwrap_or(*finished))
        }
    };
    let file = |dir: &str, (entry, finished): (Entry, NaiveDateTime)| RemoteFile {
        path: format!("{dir}/{}", entry.name),
        size: entry.size,
        finished: real(finished),
    };
    let (mp4, avi): (Vec<_>, Vec<_>) = pieces.into_iter().partition(|(e, _)| e.name.ends_with(".mp4"));
    if let (Some(start), Some((_, end))) = (first, mp4.last()) {
        let span = Span { start: real(start), end: real(*end) };
        videos.push(Video::mp4(Kind::Recording, Some(span), mp4.into_iter().map(|p| file("/ipcam", p)).collect()));
    }
    videos.extend(avi.into_iter().map(|p| Video::avi(Kind::Recording, file("/ipcam", p))));

    // Written when the print ends; the last one if an earlier print's was
    // still being written as this one was sent.
    if !running {
        let timelapses = finished_files(session, "/timelapse", uploaded, ended + TIMELAPSE_SLACK).await?;
        if let Some(found) = timelapses.into_iter().next_back() {
            let is_mp4 = found.0.name.ends_with(".mp4");
            let found = file("/timelapse", found);
            videos.push(if is_mp4 {
                Video::mp4(Kind::Timelapse, None, vec![found])
            } else {
                Video::avi(Kind::Timelapse, found)
            });
        }
    }
    Ok(Found::Videos(videos))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bambu::ftps::tests::fake_server;

    fn utc(s: &str) -> DateTime<Utc> {
        NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M:%S").unwrap().and_utc()
    }

    #[test]
    fn times_in_names() {
        assert_eq!(name_time("ipcam-record.2026-12-15_17-28-52.8.mp4").unwrap().to_string(), "2026-12-15 17:28:52");
        assert_eq!(name_time("video_2026-11-29_09-20-45.mp4").unwrap().to_string(), "2026-11-29 09:20:45");
        assert_eq!(name_time("index"), None);
        assert_eq!(name_time("video_x.mp4"), None);
    }

    /// Times as an X1C had them, 31 hours behind and with names 8 hours off.
    #[tokio::test]
    async fn goes_by_the_printers_own_clock() {
        let (port, seen) = fake_server("12345678").await;
        let files = [
            ("/Part-1.gcode.3mf", "20261215203855"),
            // The print before: ended before this one was uploaded.
            ("/ipcam/ipcam-record.2026-12-15_12-20-00.39.mp4", "20261215202500"),
            ("/ipcam/ipcam-record.2026-12-15_16-50-43.0.mp4", "20261216005528"),
            ("/ipcam/ipcam-record.2026-12-15_16-45-59.40.mp4", "20261216005041"),
            ("/ipcam/ipcam-record.2026-12-15_17-28-52.8.mp4", "20261216012902"),
            // The next print.
            ("/ipcam/ipcam-record.2026-12-15_17-40-00.9.mp4", "20261216014459"),
            ("/ipcam/index", "20261216012850"),
            ("/ipcam/thumbnail/ipcam-record.2026-12-15_16-45-59.40.jpg", "20261216004600"),
            ("/timelapse/video_2026-12-15_08-00-00.mp4", "20261215160200"),
            ("/timelapse/video_2026-12-15_12-40-45.mp4", "20261216012930"),
            ("/timelapse/video_2025-12-15_12-40-45.mp4", "20251216012930"),
        ];
        for (path, time) in files {
            seen.lock().unwrap().files.push((path.into(), vec![0; 7], time));
        }
        let mut session = Session::open("127.0.0.1", port, "12345678").await.unwrap();
        let print = Span { start: utc("2026-12-17 03:58:28"), end: utc("2026-12-17 08:48:19") };

        let Found::Videos(videos) = find(&mut session, "Part-1.gcode.3mf", print.start, print, false).await.unwrap() else {
            panic!("the upload is there");
        };
        let paths: Vec<Vec<&str>> =
            videos.iter().map(|v| v.files.iter().map(|f| f.path.rsplit('/').next().unwrap()).collect()).collect();
        assert_eq!(
            paths,
            [
                vec![
                    "ipcam-record.2026-12-15_16-45-59.40.mp4",
                    "ipcam-record.2026-12-15_16-50-43.0.mp4",
                    "ipcam-record.2026-12-15_17-28-52.8.mp4"
                ],
                vec!["video_2026-12-15_12-40-45.mp4"],
            ]
        );
        assert_eq!((videos[0].kind, videos[1].kind), (Kind::Recording, Kind::Timelapse));
        let span = videos[0].span.unwrap();
        assert_eq!((span.start, span.end), (utc("2026-12-17 08:05:33"), utc("2026-12-17 08:48:35")));

        // Uploaded 9 s before it started: the same files, all 9 s earlier.
        let sent = print.start - TimeDelta::seconds(9);
        let Found::Videos(videos) = find(&mut session, "Part-1.gcode.3mf", sent, print, false).await.unwrap() else {
            panic!("the upload is there");
        };
        let span = videos[0].span.unwrap();
        assert_eq!((span.start, span.end), (utc("2026-12-17 08:05:24"), utc("2026-12-17 08:48:26")));

        // While it runs there's no timelapse yet, and the newest piece is
        // still being written.
        let Found::Videos(videos) = find(&mut session, "Part-1.gcode.3mf", print.start, print, true).await.unwrap() else {
            panic!("the upload is there");
        };
        assert_eq!(videos.len(), 1);
        assert_eq!(videos[0].files.len(), 2);
        assert_eq!(videos[0].span.unwrap().end, utc("2026-12-17 08:15:01"));

        // Without the upload the printer's clock can't be told.
        assert!(matches!(find(&mut session, "Other.gcode.3mf", print.start, print, false).await.unwrap(), Found::CantTell));
        session.quit().await;
    }

    #[tokio::test]
    async fn avi_files_stand_alone() {
        let (port, seen) = fake_server("12345678").await;
        for (path, time) in [
            ("/Part-1.gcode.3mf", "20261215200000"),
            ("/ipcam/ipcam-record.2026-12-15_20-00-10.1.avi", "20261215200500"),
            ("/ipcam/ipcam-record.2026-12-15_20-05-01.2.avi", "20261215201000"),
            ("/timelapse/video_2026-12-15_20-00-10.avi", "20261215201005"),
        ] {
            seen.lock().unwrap().files.push((path.into(), vec![0; 7], time));
        }
        let mut session = Session::open("127.0.0.1", port, "12345678").await.unwrap();
        let print = Span { start: utc("2026-12-15 20:00:00"), end: utc("2026-12-15 20:10:00") };
        let Found::Videos(videos) = find(&mut session, "Part-1.gcode.3mf", print.start, print, false).await.unwrap() else {
            panic!("the upload is there");
        };
        assert_eq!(videos.len(), 3);
        assert!(videos.iter().all(|v| !v.playable && v.files.len() == 1));
        assert_eq!(videos[0].key, "ipcam-record.2026-12-15_20-00-10.1.avi");
        session.quit().await;
    }
}
