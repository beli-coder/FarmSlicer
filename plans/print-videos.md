# Videos of prints, from the printer, on demand

## Goal

On a print's page, one click shows (and downloads) the video the printer
recorded of it: the full recording, and the timelapse as a separate choice.
Nothing is fetched from the printer until someone asks, and then only the
parts they watch. Asked for on 2026-12-18.

Since 2026-12-19 (asked for): the live camera and the recording are one
player. Going back in time keeps a small picture of now in the corner.

Since 2026-12-20 (asked for): the model can be lined up with the camera's
picture, and swiped against it, live and in the past.

## Environment / context

- Bambu printers only for now: `Capabilities.recordings`. The seam is
  `src/videos.rs` (what a video is, HTTP, caching) over
  `src/bambu/videos.rs` (finding them on the printer). Klipper's and
  OctoPrint's timelapse plugins and SDCP's export could follow.
- `src/mp4.rs` joins the pieces; `src/bambu/ftps.rs` reads byte ranges.
- Web: `web/src/components/PrintPlayer.tsx` (+ `TimeBar.tsx`,
  `printVideos.ts`) on `pages/Print.tsx`.

## Decisions already made (don't re-ask)

- Nothing is stored on the server: FarmSlicer relays bytes from the printer.
- The recording is shown as one video, though the printer keeps it in
  pieces. The browser's own player and download do the rest (byte ranges).
- Whoever can see the print can see its video (the live camera is open to
  every account already).
- Videos are offered per print sent from FarmSlicer. Browsing everything on
  a printer would be a new page: not asked for.
- One "Video" button and one player (2026-12-19), not a live view and a
  video side by side. "Now" stays visible while looking back.
- The video is never touched: the model is bent to match the lens.
- Printer models whose camera hasn't been measured get no button, rather
  than a view that doesn't line up.

## How it works

1. `GET /api/prints/{id}/videos`: log in over FTPS, work out the printer's
   clock, list `/ipcam` and `/timelapse`, keep what belongs to the print.
2. `GET /api/prints/{id}/videos/{key}?v=`: on the first request, read each
   piece's index (`moov`, ~100 KB) and build one index for all of them.
   The file served is that index followed by the pieces' media data, so a
   byte range maps to a file and an offset on the printer (FTP `REST`).

## The player

- Opens live while the print runs on a printer with a camera, else with the
  recording. The bar runs from the recording's start to now in clock time.
- The end of the bar is hatched: what the printer hasn't saved yet. A click
  there goes to the nearer of the newest saved moment and live.
- The live feed is one `CameraView` for as long as the player is open. CSS
  moves it between the stage and the corner, so it doesn't reconnect.
- The list is asked for when the player opens, every 2 minutes while the
  print runs, when someone goes back from live, and when the recording plays
  to its end. If more was saved by then it goes on there, else it goes live.
- Own controls, because the browser's can't show a bar that goes on to now.
  iPhones can't make anything but a `<video>` full screen: there, full
  screen has no corner view, and the live view has no full screen button.

## Layers printed over air (2026-12-23)

Asked for: when a print is done, go straight to where its critical layers
start in the video, to review them quickly.

- `web/src/components/preview/unsupported.ts` finds them in the parsed
  G-code: a height map of the plate; an outer wall, bridge or bottom surface
  laid with nothing within 0.35 mm under it counts, from 5 mm per layer.
  Supports count as something, and it works for uploads and both engines,
  with nothing new on the server. The G-code is the preview's (same cache).
- `riskyPlaces` (`printVideos.ts`) puts them in time by the layer starts the
  server noted. Prints without those get no marks: an estimate could show
  the wrong layer.
- The recording of an ended print opens 5 s before the first one. If the
  G-code is still being read then, it goes there once it's known, unless
  someone has moved the bar. The page itself still opens on Layers, so old
  prints don't make the printer send anything.
- On a real print (a folding handle, 144 layers) it found one place, layer 94.

## The model against the camera

- X1C and H2D: the camera sits front left on the frame, looking to the back
  right, and the bed moves down. So the layer being printed is always at the
  nozzle's height, and one camera pose relative to the nozzle fits all
  heights (`web/src/printerCameras.ts`). A1/P1-style and other printers
  whose bed moves in Y, or whose camera is elsewhere, need more than that.
- Lens: a ray `a` radians off the axis lands `focal * a * (1 + curve * a^2)`
  pixels from the lens centre. The live feed and the recording have the same
  frame size (X1C 1760x1080, H2D 1680x1080).
- Which layer: live, the preview's own live position. In the recording, the
  layer starts the server noted (`print_layers`). Prints from before that
  have none: the layers' times are stretched over the print, and the label
  says "About layer N". The timelapse has one picture per layer.
- **Measuring a printer**: take a frame of a print with sharp corners from
  its recording, and the layer it was on. Note by hand where 10 or more
  corners are in the picture and in the G-code (bed X/Y, height below the
  nozzle), spread over the bed and at different heights, then fit position,
  angles, focal length, curve and lens centre by least squares. Test the
  result on a frame it wasn't fitted to, and put the points in
  `web/test/printerCameras.test.ts`.
- What went wrong while measuring: fitting outlines automatically falls into
  wrong answers near the start; a part with a repeating pattern matches one
  step off; a brim or chamfer makes the lowest corner a different one than
  it looks. One flat print can't tell depth: the H2D needed a second one.
- How well it fits: about 5 px (X1C) and 3 px (H2D) at the measured points.
  Between two X1Cs the difference was 12-28 px of 1760, so the X1C values
  are the middle of three units, each off by up to about 2% of the width. An
  adjustment per printer would remove that; not built.

## Where the nozzle is (2026-12-22)

Asked: the preview's nozzle and the real one differ, and not by a simple
delay. Measured on one X1C and one H2D print, against the layer times the
server noted and against the recordings' frames. Causes, and what was done:

- Time in a layer was length / speed. Now `preview/planner.ts` plans moves
  like a printer (acceleration, jerk, look-ahead). Arcs must count as
  curves (`v <= sqrt(a * r)`), not as chains of corners. Layer times are
  within 1-2 s of the real ones on the X1C (were ~13 s off) and mostly
  within 12 s on the H2D (were up to 65 s off).
- Travels, wiper trips and nozzle changes had no place, so the marker stayed
  on the part. Moves now all have times, and the nozzle follows them.
- The recording loses time at every join, and the player stretched it
  evenly. `mp4::join` now holds the last frame until the next piece began.
- The upload's `MDTM` was set against `started_at`, which is up to ~9 s
  later. `prints.uploaded_at` is now noted. Older prints keep the error.
- An H2D says "layer 1" for minutes of its start sequence (271 s once), so
  the first layer's moves are counted back from the second layer's start.
- Live, a page opened mid-layer started at the layer's beginning. The
  server now says how long it has been on it (`layer_age`).

Known limits:

- During an H2D nozzle change (~19 s) the printer's firmware moves the head
  by itself. Those moves aren't in the G-code, so the marker waits where the
  file left it for about 14 s.
- Live on an H2D's first layer the marker runs ahead by the start sequence.
- Pausing inside a layer counts as time in that layer.
- A filament change on a one-nozzle printer uses the file's load and unload
  times, not compared with a real one yet.

## With the camera controls (2026-12-20)

`master` had meanwhile given the Print page's camera zoom, snapshots, a
larger size, and a pop-out. In the one player: zoom and snapshot sit on the
live picture (not while comparing), Larger is the player's and also widens
recordings, and full screen is the player's own. Once a print has ended, "Printer now"
opens the camera window the printer cards use, since the player then shows
the recording.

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
- While printing (2026-12-19, an X1C 20 minutes in, through the deployed
  API): 5 finished pieces and the one being written, whose `MDTM` is always
  now. It was counted, so the video's version changed with every list
  (each one read all the indexes again) and its end said "now" while
  the file held 1270 s of 1390 s. Now a piece changed in the last 60 s is
  left out. Opening took 5.3 s.
- The printer misses seconds between pieces (found 2026-12-22; this said
  there were no gaps): about 5 s each on an H2D (30,478 s of video in
  31,057 s, 117 pieces), 1.5 s on an X1C. See "Where the nozzle is".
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
- [x] Gemini 4 Neon review of the wording (UI, changelog): back
      2026-12-23, applied to the player's notes, the error texts and the
      2026-12-18 changelog entry
- [x] Push to master (maintainer's OK, 2026-12-18: push now, fix the wording
      later)
- [x] Deploy (maintainer's OK, 2026-12-20)
- [x] One player, live and recorded (2026-12-19): headless Chrome against a
      stand-in server at 1280 and 360 px (live, back, keys, catching up, a
      piece saved meanwhile, the print ending, errors, AVI, no recordings)
- [x] Compare with the model and Camera view (2026-12-20): real frames and
      G-code from an X1C and an H2D through a stand-in server, headless
      Chrome, live and recorded, 1280 and 390 px
- [x] Gemini 4 Neon review of the player's and Compare's wording, and the
      README and changelog about them (2026-12-20)
- [x] Deployed 2026-12-20 9:34 PM PST and tried there on that evening's
      recordings: Compare lines up on an X1C and an H2D, and a live feed
      plays. Found and fixed: "Larger" was taller than a 4K window, and the
      layer label covered the "Camera view" button
- [x] The nozzle's position (2026-12-22): unit, Rust and e2e tests; the held
      seconds play and seek in Chrome; the marker drawn on 2 minutes of H2D
      footage follows the real nozzle, with the delay found from the footage
- [ ] After deploying it: a recording's times on a real printer (the hold
      between pieces has only been tried on made-up pieces)
- [ ] After deploying: the player and Compare on a print that is still
      running, and an iPhone

- [x] Layers printed over air (2026-12-23): unit tests; headless Chrome with
      a real print's G-code, a test-pattern video, and made-up layer times,
      1300 and 360 px, the G-code early and late
- [ ] After deploying it: a real print's recording, opened at its layer

## Open questions

None.
