# No `title=` tooltips anywhere in the web app

Asked by Cameron, 2026-12-21: the native tooltips "should never have been
created in the first place". 66ce940 did the 3D view, the G-code preview, the
slice comparison, and the Slice/Print flow (`plans/slice-print-flow.md`, step
5); this is the rest of `web/src`.

## Decisions

- A title that repeats what's visible is dropped; icon buttons keep a `Tip`
  with their name, and `aria-label`.
- Links get no tips: a link's words say where it goes, and a long press on a
  link belongs to the browser's own menu. Thumbnails that repeat the link next
  to them are `aria-hidden`; one on its own has an `aria-label`.
- `Tip` also takes a `<summary>` (the label picker). Badges and plain text use
  `InfoTip`; plain text gets a dotted underline (`info-tip-text`).
- What people need every time is on the page: the feedback categories' hints,
  the description of the role being given, the "Speed" and "Upload for" labels,
  a webhook delivery's payload (it opens in place).
- Cut-off text whose title held the rest now wraps.
- Guard: oxlint's `react/forbid-dom-props` (any element) and
  `react/forbid-component-props` (`Link`, `NavLink`, which pass it on). Our own
  components' `title` props are headings, so they stay allowed.

## Not here

The native number boxes, sliders, and selects in `ModelViewer.tsx`,
`components/viewer/*`, and `components/preview/*`: another thread
(`viewer-controls`).

## Progress

- [x] The lint rules find every one on f5d0b11
- [x] Tip.tsx, components
- [x] Pages
- [x] tsc, unit tests, lint
- [x] Headless at 1400 and 360 px, mocked API: every tip on 17 pages and
  dialogs opened by hover, focus, and long press or tap, closed by Escape or a
  touch elsewhere; no `[title]` left in the DOM; holding a button doesn't
  press it; TrayPicker's arrows skip trays that can't be picked
- [x] Neon review of the texts and What's new (below)
- [x] Rebased on 1dd6828 (the viewer controls)
- [x] Cameron's yes (2026-12-21), pushed to master

## Findings

- React Aria opens a tip on hover only once the pointer has moved, and on
  focus only after a real key (Shift doesn't count): a headless check has to
  move the mouse in steps and press Tab first.
- `.info-tip`'s reset is `:where()` (zero specificity), or it strips the
  badges and chips that are `InfoTip`s now.
- The Jobs table was already too wide at 1400 px (ISSUES.md); long group
  names made it worse, so table selects are capped at 14rem.
- At 360 px the audit log's filter, a job's buttons, and a group's members were
  already too wide on master; fixed here.

## Neon review, 2026-12-21

Taken: shorter, plainer texts; "Move up" / "Move down" for access rules;
YOLO's tip says what it skips (someone clearing the bed); a dotted underline
on badges that open; the webhook log as cards on phones; a readable link in a
printer's error.

Not taken: "4/5 (dry)" for AMS humidity (which end is dry isn't verified),
"AMS 1, slot 2" (the app says "AMS 1 · 2" everywhere), and dropping "HMS"
(it's the code people look up).
