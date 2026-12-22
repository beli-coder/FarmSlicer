# Watch a print: video and layers together

## Goal

Get from a printer's live camera to the layer view next to the video in one
click, and never show the model twice. Asked for on 2026-12-21.

## Decisions already made (don't re-ask)

- One switch, Video | Both | Layers, on the print page and in the printer's
  camera window (`components/WatchSwitch.tsx`).
- Comparing (the player's swipe between video and model) shows the video
  alone. The switch then says Video, and choosing Both or Layers ends the
  comparison.
- The print page opens on the link's `?view=`, else, for a print under way,
  on this browser's last choice, else on Layers. A print that's over opens
  on Layers, so looking through old prints doesn't ask printers for videos.
- The camera window always opens on Video and asks for the G-code only once
  Both or Layers is picked. It stays live only: recordings and Compare are
  on the print's page.
- On narrow screens Both puts the video above the layers. The design review
  suggested dropping Both there; stacking was what the maintainer agreed to.
- Next to a video the preview's side panel is folded behind "Legend"
  (not "Details": the page has "Job details").

## How it works

- `preview/usePrintLayers.ts`: what the preview of a print needs (file, bed,
  colours, where the printer is), for the page and the camera window.
- `components/PrintWatch.tsx`: the page's switch, player, and preview. The
  preview stays mounted while hidden; the player doesn't, so on Layers no
  camera feed runs.
- `GcodePreview`'s `folded`: fills its box, short readout, panel over the view.

## Progress

- [x] Design review by Gemini 4 Neon (2026-12-21)
- [x] Built, on the page and in the camera window
- [x] tsc, lint, unit tests
- [x] Headless Chromium with a stand-in API: 1440, 2560, and 390 px
- [x] Gemini 4 Neon review of screenshots and wording (2026-12-21)
- [x] Push to master (maintainer's OK, 2026-12-21)
- [ ] After deploying: a real running print, and an iPhone
