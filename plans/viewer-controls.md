# The 3D view's and the G-code preview's own controls

## Goal

No native `<input>` or `<select>` in the Slice page's 3D view and the G-code
preview (asked for 2026-12-21): the app's React Aria controls, as 66ce940 did
for Quick Settings, Supports, and the Print dialog
(`plans/slice-print-flow.md`, step 5). Hidden file inputs stay.

Files: `web/src/components/ModelViewer.tsx`,
`viewer/{CutTool,ObjectPanel,PaintTool}.tsx`,
`preview/{GcodePreview,SliceCompare}.tsx`.

## Decisions

- `components/Fields.tsx`: `NumberBox`, `TextBox`, `SliderField`.
  `Choice.tsx` gains `ActionMenu` (for selects that were really menus:
  "Merge with…", "Move to…", "Add a setting") and `dark` for lists opened from
  the 3D view, whose popovers are outside it and would take the page's theme.
- A number commits once: on Enter, on leaving the field, or when an arrow key
  is let go (held down, it's still one undo step). Escape puts the old one back.
- Numbers show as typed up to 4 decimals (`fieldNumber.ts`), else rounded
  (a dragged 128.00347 reads 128).
- `LayerSlider` stays its own: two handles that push each other, drawn in the
  pointer's frame. `SliderField` has the same look, for one value.
- Per-model settings use the same control as Quick Settings (`SettingControl`
  in `SettingInput.tsx`).
- Up to 5 short options are chips (colour mode, shape to add). Lists stay for
  long labels (part types), profile enums (as in Quick Settings), and a
  model's filament (no room for chips in its row).

## Findings

- React Aria checks a number against `step` when `commitBehavior="validate"`
  and marks it invalid; with no `step`, the browser's default of 1 applies.
  Fields that step by whole numbers use `snap` without a `step`, which only
  clamps.
- `NumberField`'s arrow grid starts at `minValue`: a minimum of 0.1 % makes the
  arrows go 100 → 100.1. Give 0 and clamp in the handler.
- React Aria commits a number on Enter, then again on blur. Blurring in Enter's
  own keydown commits twice from one render, and resizing by ratio would then
  apply twice: `NumberBox` leaves the field on keyup.
- A slider thumb handles all four arrow keys. The preview's scrubber keeps
  Up and Down for layers by catching the keys first.
- A list or menu opens in `<body>`, but its keys still reach the viewer's
  window listener ("a" to find an option would arrange the plate, Delete would
  remove the part): `takesKeys` in ModelViewer.

- Clicking the plate doesn't blur a field by itself (the canvas takes no
  focus), so a typed number would land on the part selected next: the viewer
  blurs it first.
- Scrubbing an 86 MB file (dev builds, three passes, a busy machine), main
  thread per move: median 19-22 ms before, 15-22 ms after; 95th percentile
  25-28 ms before, 30-41 ms after; median frame 16.7 ms in both.
- Phones: the Cut and paint panels were about 30 px wide before this, and
  scale fields were cut off. Tool panels now span the view and scroll.

## Progress

- [x] Shared controls, unit tests
- [x] Placement panel, plate menu, shortcuts
- [x] Object panel, cut, paint
- [x] Preview, comparison
- [x] tsc, unit tests, lint; headless Chrome at 1400 and 360 px (mouse, keys,
  touch); again on top of a681cb4. Not tried: WebKit (iPhone).
- [x] Neon review of the UI and What's new, 2026-12-21. Taken: on phones the
  tool panels' last row (Cut, Clear, Mirror, Delete) stays in view beside the
  Objects button, and the open Objects panel's own button stays on top; the
  shape to add comes before Add, with a line above the selected part's
  fields; a clear choice in "Colour by"; smaller menus; taller preview
  checkboxes for fingers; touch wording in the paint and cut hints; the cut
  panel's boxes line up; What's new wording. Not taken: "+ Add a setting"
  and dropping the "…" ("Add" says it, and "Merge with…" alone reads as
  unfinished without it).
- [x] CLAUDE.md, changelog
- [x] Pushed as 1dd6828, 2026-12-21; CI passed on 91132c6, which has it

## Still native elsewhere (not part of this)

- Pages: Access, Account, Feedback, Group, Groups, Integrations, Jobs, Join,
  Labels, Library, Login, Printers, Prints, Profiles, Project, Projects,
  Queue, Recover, Reports, Roles, Settings, Setup, Users.
- Components: CommandPalette, FeedbackDialog, JobProjects, Labels,
  NotificationSettings, OutcomeDialog, PoolsEditor, PrintControls,
  PrintRulesEditor, PrinterCard, ProfileEditor, Quota, SearchSelect, Share,
  SliceHistory (its two size limits).
