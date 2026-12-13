# Slice → print flow: target first, re-target fast

## Goal

Revisit how someone goes from a model to a print. Reported problems:

1. It's too easy to start slicing and slice with settings that don't match
   the printer it ends up on (model, nozzle, plate, or a filament that isn't
   loaded).
2. A user expected to choose the filament when choosing the printer (from
   what that printer has loaded).
3. With two printer types it's workable to slice for both and pick later;
   that doesn't scale.
4. After slicing, choosing a printer of another type (or another material)
   should make re-slicing for it quick and easy.

## What exists today (from the code, 2026-12-13)

- **Slice page** (`web/src/pages/Slice.tsx`, settings panel ~l.1410): native
  selects in this order: Printer (default **"Any available"**), Model,
  Nozzle, Build plate, Print Quality, Material (type), Variant, Filament
  (every profile for the machine), filament slots + colours, Supports,
  Quick Settings, **Routing** ("Auto-assign" / "Lock to selected printer"),
  Group, Project.
  - "Any available" slices for `modelChoice || offeredModels[0]`: the first
    model in the list when nobody chose one. Nothing says that's a guess.
  - Picking a printer locks model/nozzle/plate to it, but the filament list
    is still every profile: loaded trays only feed the *support* material
    defaults (`loadedMaterials` → `defaultSupportMaterials`).
- **Send** (`components/SendDialog.tsx`, from `SliceResult`'s "Send to
  printer…"): lists every printer; ones that don't fit are disabled with
  `printing::incompatibility`'s reason ("sliced for a 0.4 mm nozzle; X has
  0.6 mm", "sliced for a Bambu Lab X1 Carbon; …"). Dead end: no way forward
  from a disabled printer except going back and re-slicing by hand.
  Filament mismatch shows only in the tray mapping.
- **Re-slice** exists: `/slice?from=<job>` loads models, plates, profiles,
  overrides into the Slice page; the user then changes the printer and
  slices again. Profiles are by name, so a different machine means the
  process/filament reload picks new defaults (overrides survive).
- **Queue / dispatch** (`src/queue.rs` `fit`, `src/dispatch.rs`): queued
  plates go to printers that fit the *already sliced* plate. **Autoplate**
  (`src/autoplate.rs`) already slices on the server on demand from a
  project item's recipe.
- `Tray` (`web/src/printers.ts`) carries material, colour, name, remain, temps
  and nozzle, **not** Bambu's filament id (`tray_info_idx`, e.g. `GFA00`),
  so matching a tray to a profile today is by material + name.

## How established tools do it

- **Bambu Studio / OrcaSlicer**: printer preset first; "Sync AMS filaments"
  fills the filament list from the connected printer's trays (by
  `tray_info_idx`), colours included. Mismatch at send time is a warning.
- **Farm services (SimplyPrint, 3DPrinterOS, AutoFarm3D)**: the user submits
  *intent* (model + material + quality); the system slices for the printer
  that takes the job, at assignment time, per printer type. G-code is an
  output per target, not the thing the user picks.

## Proposal (after Neon's review)

Two layers. **A** ships alone and fixes 1, 2 and 4; **B** is the scalable
answer to 3 and builds on A's plumbing (tray → profile matching,
machine → machine mapping). Leading with B is wrong for this farm: bed
size, time, cost, supports and approvals depend on the machine, so people
need an honest preview before they commit; a handful of mixed printers is
picked by machine and spool; and B can't slice browser-kept models
(`keepLocal`) at dispatch.

### A. Target first, filament from the target, one-click re-target

**A1. "Print on" leads the settings panel.**
- One compact card for the chosen target, with a **Change** button that
  opens a React Aria popover (a sheet below 800 px); a chip rail instead
  when there are ≤ 3 targets. Never a full card per printer inline (it
  buries Slice at 360 px).
- Targets: each printer, plus **"Any <model> · <nozzle>"** only for groups
  of 2 or more (machine profile + nozzle). Printer subline: model · nozzle
  · plate, and a pill: Idle / Printing (18 min left) / Offline / Needs
  approval. Type subline: "2 of 3 free · Textured PEI" ("on 2 of 3" when
  plates differ). Idle first; busy and offline stay selectable; printers
  `access` denies are left out, approval ones badged (the same rules
  SendDialog applies, checked before slicing).
- The equipment line ("0.4 mm nozzle · Textured PEI", **Change** where
  `can_set_equipment`) replaces the Model/Nozzle/Build plate selects and
  the hint paragraph. Routing goes away: a printer = locked, a type = any
  of that type.
- **Gate slicing, not viewing.** Models can be dropped and inspected before
  a target is chosen (bed = the farm's most common type, with "Showing the
  X1 Carbon bed — choose a printer to slice"). Preselected when the farm
  has one type, on `/slice?printer=`, or from the last choice. No printers
  configured: "No printers added yet — choose a printer model to slice"
  (today's model list).

**A2. One filament list, loaded spools first.**
- Fold today's three filament UIs (Material/Variant/Filament selects, the
  `.filament-slots` list with colour inputs, the free-text Color field)
  into one slot list. Filament 1 is a slot like the others; support-only
  filaments the Supports panel adds show there too (so Send asking for a
  second tray isn't a surprise). **+ Add filament**.
- A slot opens a picker: **"Loaded on X1C-2"** (dual-nozzle printers:
  **Left nozzle** / **Right nozzle** groups, as `TrayPicker.tsx` does, and
  the chosen tray's side feeds the nozzle plan) or **"Loaded on X1 Carbon
  printers"** with "3 printers" counts; then **"Other filaments (not
  loaded)"** by material/variant. A swatch sets profile *and* colour.
  1-column list / 2-column grid at 360 px, 44 px targets.
- Tray → profile: add `tray_info_idx` to `Tray` (Bambu reports it) →
  the vendor profile's `filament_id`; non-RFID / generic spools ("Generic
  PLA", material + colour only) map to the generic profile of that
  material, and the exact profile can still be changed without losing the
  tray link.
- Printers that don't report spools (Klipper, PrusaLink, OctoPrint): no
  "Loaded" section; "Pick the filament you'll load on Prusa-1".
- Warnings, inline:
  - loaded on another printer of the farm: "PETG isn't loaded on X1C-1.
    X1C-2 has black PETG — **Switch to X1C-2**";
  - loaded nowhere: "Not loaded on X1C-1 — someone will need to load it
    before printing.";
  - type target, several filaments: check the **intersection**: "No single
    X1 Carbon has all of these loaded together.";
  - more filaments than the target can feed (no AMS, too few trays).
- The chosen printer and trays travel to SendDialog (preselected; today it
  takes `usable[0]` and its own tray guess).

**A3. Slice button names the target.** "Slice for X1C-2" / "Slice for any
X1 Carbon"; with none chosen, "Choose a printer to slice" (opens the
picker); a cache hit: "Show slice for X1C-2" + "Already sliced at 2:14 PM
with these settings." + Slice again; while slicing, "Slicing for
X1C-2…". Sticky at the bottom below 800 px. Changing the target while the
Preview is showing never starts a slice by itself: the button becomes
"Re-slice for A1-1" and the Preview gets a one-line banner.

**A4. Re-target in one click.**
- Where: SendDialog rows that don't fit ("Slice for A1-1" on the row);
  compatible printers whose loaded material differs ("Re-slice for loaded
  filament…"); the Job page; the Slice page's target picker while a slice
  is shown (A3).
- Confirmation **inline** in the dialog (`← Back`, never a second modal):
  "Slice for A1-1?" / "Your model, plate layout, and custom settings stay
  the same. What changes:" then one line per change — Printer, Quality,
  each Filament (with the tray it matched, or "isn't loaded on A1-1 —
  you'll need to load it before printing"). Parts that don't fit the new
  bed (size, exclusion zones, the dual-nozzle reach area) block it:
  "Parts don't fit on A1-1's 180 × 180 mm plate." → **Open on Slice page
  to adjust**. Actions: **Slice for A1-1**, **Edit settings first**
  (`/slice?from=<job>&printer=<id>`), Cancel.
- Mechanics: `POST /api/jobs/{id}/retarget?dry_run=1 {printer_id |
  machine, nozzle}` returns the mapped inputs and the change list (pure
  mapping in Rust, unit-tested: process by `layer_height` + name stem,
  filament by `filament_id` / tray / material, bed fit from the plate
  layout). Then the **Slice page** does the slice
  (`/slice?from=<job>&printer=<id>&go=1`), so both engines and
  browser-kept models work unchanged; it opens the preview with Send
  preselected on that printer. The new job records `retargeted_from`
  (one nullable column); the Job page lists siblings ("Also sliced for:
  A1-1, H2D-1").
- Slice history (`sliceCache`) already makes going back free.

**A5. Pulled in from B (cheap).**
- **Add to queue** in SliceResult and on busy rows in SendDialog (today
  only the Job page has `QueueButton`): makes "Any X1 Carbon" pay off now.
- Quality shown as clean labels ("0.20 mm Standard", "0.16 mm Fine") from
  the same layer-height + stem the mapping uses: B's quality class later.

**A6. The rest of the panel.** Order: Print on → Filament → Quality
(chips when ≤ 4, else a React Aria listbox) → Supports → **More
settings** (Quick settings, Changes by height, Project, Compute; Group
outside only with 2+ chargeable groups) → Slice. No native selects and no
`title=` in the rebuilt pieces (today: Preview tab, colour inputs,
+ Filament, Remove, + Change by height, Plate tabs).

### B. Print intent: slice per printer type at dispatch (later)

- "Print on: any printer that can do black PLA" (intent: material,
  colour, quality class, nozzle, maybe plate). A queue entry holds the
  intent and the job's models; `queue::fit` matches printers by intent;
  when a type without a slice is picked, the server slices for it
  (autoplate's path, A4's mapping), caches per machine profile, checks the
  G-code, and sends. Users preview one representative slice.
- Needs: an intent model, `queue::fit` on intent, several slices per job
  (`slices` per machine profile), server-kept models. Plan separately once
  A has been used; colour as a hard queue filter stays out until then.

## Decisions already made (don't re-ask)

- (none yet)

## Open questions

1. Scope: A now (A1–A6), B planned after A has been in use for a few
   weeks? Recommendation: yes.
2. Gate slicing (not viewing) on a chosen target? Recommendation: yes,
   as A1 describes.
3. Ship A in steps (A1+A3 → A2 → A4 → A5/A6) or one release?
   Recommendation: steps; A1+A3 alone fixes the "sliced for the wrong
   printer" report.

## Neon review (2026-12-13)

Gemini 4 Neon agreed with A-then-B. Taken: don't block viewing behind the
picker; dual-nozzle Left/Right groups; bed-fit check and browser-kept
models in re-target; material-only re-target; one filament list instead
of three; type targets check the intersection of loaded spools; carry
printer and trays into SendDialog; compact card + popover for mobile;
busy/offline/access/non-reporting cases; "Switch to X1C-2" pivot; "Any
<model>" only for 2+; More settings disclosure; Add to queue;
`retargeted_from`; clean quality labels; most microcopy. Changed: re-target
slices through the Slice page (`?from=&printer=&go=1`) instead of a
server-only slice, so browser-kept models need no special case.

## Progress

- [x] Survey current flow
- [x] Neon design review
- [ ] User picks scope (open questions)
- [ ] Build A
