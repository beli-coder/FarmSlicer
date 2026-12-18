# Videos of prints, from the printer, on demand

## Goal

On a print's page, one click shows (and downloads) the video the printer
recorded of it: the full recording, and the timelapse as a separate choice.
Nothing is fetched from the printer until someone asks, and then only the
parts they watch. Asked for on 2026-12-18.

## Environment / context

- Bambu printers only for now: `Capabilities.recordings`. The seam is
  `src/videos.rs` (what a video is, HTTP, caching) over
  `src/bambu/videos.rs` (finding them on the printer). Klipper's and
  OctoPrint's timelapse plugins and SDCP's export could follow.
- `src/mp4.rs` joins the pieces; `src/bambu/ftps.rs` reads byte ranges.
- Web: `web/src/components/PrintVideos.tsx` on `pages/Print.tsx`.

## Decisions already made (don't re-ask)

- Nothing is stored on the server: FarmSlicer relays bytes from the printer.
- The recording is shown as one video, though the printer keeps it in
  pieces. The browser's own player and download do the rest (byte ranges).
- Whoever can see the print can see its video (the live camera is open to
  every account already).
- Videos are offered per print sent from FarmSlicer. Browsing everything on
  a printer would be a new page: not asked for.

## How it works

1. `GET /api/prints/{id}/videos`: log in over FTPS, work out the printer's
   clock, list `/ipcam` and `/timelapse`, keep what belongs to the print.
2. `GET /api/prints/{id}/videos/{key}?v=`: on the first request, read each
   piece's index (`moov`, ~100 KB) and build one index for all of them.
   The file served is that index followed by the pieces' media data, so a
   byte range maps to a file and an offset on the printer (FTP `REST`).

## Findings (real printers, 2026-12-18: two X1Cs, an H2D, read-only)

- **The printers' clocks are wrong**, by 23 h, 31 h and 10 days (no NTP on
  their network), and the time zones in the file names are wrong too (-8,
  -7, +8 h). What works: the file FarmSlicer uploaded for the print is
  stamped (`MDTM`) by the same clock, right before the print started. With
  that offset, the recordings ended 2 to 21 s after FarmSlicer saw the
  print finish, on all three.
- `/ipcam/ipcam-record.<date>_<time>.<n>.mp4`: 250 MB pieces, about 5 min
  each (H.264 High, 1080p30, ~7.5 Mbit/s, no sound), only while printing
  ("Auto-record monitoring" on the printer). The oldest are overwritten:
  10 GB (3 h) kept on one X1C, 20 GB on another, 40 GB on the H2D.
  A piece's `MDTM` is when it ended; its thumbnail's
  (`/ipcam/thumbnail/<stem>.jpg`) when it started.
- `/timelapse/video_<date>_<time>.mp4`: one per print, a few MB, 24 fps,
  kept for years. `MDTM` = when it was finished.
- Both: `ftyp free mdat moov`, the index last.
- vsftpd 3.0.3 with `MDTM`, `SIZE`, `REST STREAM`. Hanging up in the middle
  of a file gives 426 and the session stays usable.
- Speed differs: about 1 MB/s from an X1C (as fast as the video plays, so
  a full download takes as long as the recording), 5 MB/s from the H2D.
- P1/A1 printers record AVI (not seen here): offered as downloads only,
  browsers don't play them.

## Progress

- [x] FTPS: byte ranges, listings, file times
- [x] MP4 joining
- [x] Finding a print's videos
- [x] HTTP: list, play (ranges), download
- [x] Print page
- [x] Tests, real-printer check (2026-12-18, headless Chrome through a test
      server): lists in under 1 s, recordings open in about 11 s (41 to 148
      pieces), seeks in 1.1 s or less anywhere in them, a timelapse found
      and played
- [x] Docs, changelog
- [ ] Gemini 4 Neon review of the wording (UI, changelog, README): tried
      2026-12-18, its quota was used up until about 2026-12-19 2 PM PST
- [x] Push to master (maintainer's OK, 2026-12-18: push now, fix the wording
      later)
- [ ] Deploy (needs the maintainer's OK)
- [ ] After deploying: a print that is still running (its newest piece has
      no index yet and is left out; only unit-tested), and an iPhone

## Open questions

None.
