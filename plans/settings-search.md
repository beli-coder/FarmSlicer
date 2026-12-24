# Settings search and filtering

## Goal

Add fast, consistent text search and filtering to FarmSlicer's slicing settings
across every view where they are inspected or edited:

- the **Slice page** settings panel (`web/src/pages/Slice.tsx`,
  `web/src/components/OverridesPanel.tsx`),
- the **Profile editor** (`web/src/components/ProfileEditor.tsx`, rendered on
  `web/src/pages/Profiles.tsx`), and
- **per-model and modifier settings** (`web/src/components/viewer/ObjectPanel.tsx`).

All three views share `web/src/data/settings-schema.json` and should share one
filtering helper, one modernized `SettingInput`, and one `SettingsBrowser`
component built on the app's React Aria controls (`web/src/components/Choice.tsx`
and `react-aria-components`), with no native `<select>` elements, no `title=`
tooltips, and no new npm dependencies.

## Status (2026-12-23)

Cameron: "We need to get moving on this." Built with the recommendations in
section 7, except the per-model settings, which wait for PR #34. Sections 1-6
are the investigation as written against e79428f; where they differ, this
section is right.

- [x] Phase 1: search (`web/src/settingsSearch.ts`), aliases in the schema
- [x] Phase 2: already on master (the viewer controls and tooltips work);
  only `readOnly` was left
- [x] Phase 3: `SettingsBrowser` on the Slice page and in the profile editor
- [x] Pushed 2026-12-23 (Cameron's OK), in one push with two other threads'
  docs commits
- [x] Deployed: production was on `d23134b` on 2026-12-23
- [x] Phase 4: `ObjectPanel` on `SettingsBrowser`, on top of beli-coder's
  PR #34 commit (Cameron, 2026-12-23: do it ourselves, with Objects in the
  right-hand panel). A "Whole print | Objects" switch at the top of the
  settings panel; `ModelViewer` renders the panel there (a portal), so it
  needs no `dark` controls
- [x] Pushed to PR #34's branch at `f15cb74`, with the comment (Cameron's OK,
  2026-12-23)
- [x] Real slices on 2026-12-23, this branch's web build on the `d23134b`
  server image: a model's own 6 wall loops (the other model kept the print's 2),
  a modifier's own 80% infill, and all seven corrected options (each one is in
  the G-code's config). The old spelling `archimedeanChords` is refused, by name
- [x] PR #34 merged as `08aadcc` (Cameron's OK, 2026-12-23)
- [ ] Phase 4 deployed: CI's image, then the ops pin

Different from the plan:

- No `footer` or `showUnknownOverrides` props: overrides without a control
  are always listed, under "Other".
- "arachne" and "snug" aren't aliases: those are other settings here.
- Words of one or two letters must start a word, and an exact alias ranks
  first ("pa" finds pressure advance, not "compensation").

Findings:

- The schema had values libslic3r doesn't know. slice_core reads configs with
  `ForwardCompatibilitySubstitutionRule::EnableSilent`, so they became the
  default with only a logged warning: `archimedeanChords`, `octagramSpiral`
  (libslic3r's are lower case), `all solid layer` (`solid`),
  `rectilinear_grid` (`rectilinear-grid`), and `infill_combination` as a
  number (it's on/off). Checked against v2.4.2's `PrintConfig.cpp`; do it
  again when OrcaSlicer is bumped. Re-slicing an old job that has one of these
  is now refused, naming the setting, until it's changed.
- Line widths and bridge acceleration can be "105%", and vendor profiles use
  it, but `config_policy.rs` refused it ("isn't a number"): `share`.
- A filament's `nil` means the printer's own value (`z_hop` for
  `filament_z_hop`): `inheritedValue`. What no profile sets shows libslic3r's
  default (`default`), or "Off" would be shown for settings that are on.
- React Aria's hidden inputs are absolutely positioned: a scrolling container
  without `position: relative` lets them stretch the whole page.

---

## 1. What exists today

### Shared schema and input

- **`web/src/data/settings-schema.json`**: **111 settings** across **11
  categories** (`Quality` 13, `Walls` 8, `Infill` 9, `Speed` 12, `Acceleration`
  8, `Temperature` 7, `Cooling` 9, `Retraction` 9, `Support` 17, `Adhesion` 6,
  `Advanced` 13).
  - **14** are marked `common: true`; **97** are `common: false`.
  - Types: 59 `float`, 23 `int`, 14 `bool`, 12 `enum`, 3 `percent`.
  - Also embedded by Rust in `src/config_policy.rs` (`include_str!`) without
    `deny_unknown_fields`, so adding optional metadata such as `aliases` is safe
    for backend deserialization. `web/src/sliceHistory.ts` also imports it for
    slice diffs.
- **`web/src/components/SettingInput.tsx`**: shared by `OverridesPanel` and
  `ProfileEditor` (not yet by `ObjectPanel`). Unwraps OrcaSlicer array values
  (`parseOrcaValue`), highlights overrides (`.setting-modified`), and offers a
  per-setting reset button. Several pre-existing issues should be fixed alongside
  this work:
  1. Uses native `<select>`, native `<input type="checkbox">`, native
     `<input type="number">`, and `title="Reset to default"` (with no
     `aria-label`), against the conventions in `CLAUDE.md`.
  2. **CSS collision in `web/src/index.css`**: `.setting-row` is defined at line
     4212 for `SettingInput` (compact flex row, `padding: 0.3rem 0`) and
     redefined at line 8016 for card rows on Account and Site Settings
     (`padding: 0.9rem 1rem; border: 1px solid var(--border); background:
     var(--bg-card)`), so the later card rule overrides `SettingInput`.
  3. No `readOnly` prop: in `ProfileEditor`'s read-only view, inputs stay
     interactive and edits are silently dropped by `handleSettingChange`.

### Summary by view

| View | Files | Settings shown today | Grouping today | Existing search / filter |
| --- | --- | --- | --- | --- |
| **Slice page** | `pages/Slice.tsx`, `components/OverridesPanel.tsx` | **11** (`14 common` minus 3 common `SUPPORT_KEYS` owned by `SupportsPanel`). The remaining **95** non-support schema settings are unreachable on Slice. | Double-collapsed: `More settings` (`Disclosure`, closed) → `Quick Settings` (`OverridesPanel`, closed) → 5 flat category headings (Quality 1, Walls 3, Infill 2, Speed 3, Temperature 2). | None. Override count badge on the toggle, `Reset All`, and `Save as Profile` (which also has a native `<select>`). |
| **Profile editor** | `components/ProfileEditor.tsx` (on `pages/Profiles.tsx`) | All **111** schema settings (both read-only vendor browse and editable custom profiles), plus a `Raw JSON` tab. | 11 horizontal category pill buttons (1 category visible at a time, default `Quality`, 6–17 rows) in a `max-height: 400px` list, with override count badges per pill and a bottom `Modified (N)` diff list. | Basic single-substring `<input type="text" className="editor-search">` matching `label` or `key` (`.includes(q)`). Hides category pills while searching and groups matches by category. Not `.search-field`, no icon, no clear button, no `aria-label`, no category/synonym match, no changed-only filter. |
| **Per-model & modifier settings** (`master`) | `components/viewer/ObjectPanel.tsx` (in `ModelViewer.tsx`) | **0 by default**; only already-overridden rows render. **57** eligible settings (`OBJECT_SETTINGS`: 6 categories — Quality, Walls, Infill, Speed, Support, Adhesion — minus 8 `PRINT_WIDE` keys) live inside a single native `<select>` (`+ Setting…`). | Native `<optgroup>` by category inside `+ Setting…`. Floating `17rem` overlay in bottom-right of the 3D view (collapsed on `≤ 800px`). | None. Also lacks resolved job/model defaults (new overrides start at `min ?? 0` or `options[0]`), duplicates `SettingInput` with native controls, and uses `title=`. |
| **Per-model & modifier settings** (PR #34) | `feat/object-settings-sidebar` | All **57** `OBJECT_SETTINGS` with inherited job/model values, plus an `Other overrides` section for unknown 3MF keys. | 6 `<details>` accordions inside a dedicated `290px` left sidebar. | `<input type="search">` matching `${label} ${key} ${category}` as one substring, plus an `Overrides only` checkbox. (Review requested changes; see Section 5.) |

### Other settings pages: do any need search more?

- **Site Settings (`web/src/pages/Settings.tsx`)**: ~18–20 admin controls across
  6 short prose-guided sections (season, quotas, print rules, prints & queue,
  pools, G-code checks & limits, guide notes, filament prices). Fits in ~2
  screens and is rarely edited; browser find (`Ctrl+F`) is enough.
- **Group Settings (`web/src/pages/Group.tsx`, Settings tab)**: ~12 controls in
  2 sections (`Inherited by subgroups`, `This group only`). Too short to benefit
  from a filter.
- **Account (`web/src/pages/Account.tsx`)**: theme chips, notifications,
  passkeys, recovery code, API keys, and setup instructions. Not a large setting
  list.
- **Profiles → Browse list (`web/src/pages/Profiles.tsx`)**: adjacent gap worth
  noting. Once a manufacturer/model/nozzle is picked, `.profile-list` renders
  40–100+ vendor profiles with no text filter (unlike `FilamentPicker` on Slice,
  which already has a React Aria `SearchField`). That is *profile* filtering
  rather than *setting* filtering and should stay a tiny separate follow-up.

**Conclusion:** Slicing settings are unambiguously where search and filtering
matter most — especially on the **Slice page** (where 95 of 106 non-support
settings are currently unreachable) and **`ObjectPanel`** (57 settings behind a
native `<select>` on `master`).

---

## 2. What to match on and how

### Fields to match

1. **`label`** (highest weight) — e.g. `"Wall Loops"`, `"Infill Density"`.
2. **`key`** (high weight, with `_` treated as a word separator so both
   `wall_loops` and `wall loops` match) — helps users who know OrcaSlicer /
   Bambu Studio JSON keys (including quirks like `elefant_foot_compensation`).
3. **`category`** — typing `"cooling"`, `"retraction"`, `"adhesion"`, or
   `"support"` returns the whole category even when labels omit the category
   word (e.g. `Brim Width` and `Raft Layers` under `Adhesion`, or `Z Hop Height`
   under `Retraction`).
4. **Cross-slicer synonyms (`aliases?: string[]` in `settings-schema.json`)** —
   people coming from PrusaSlicer, SuperSlicer, or Cura routinely search their
   familiar names. High-value examples:
   - `initial_layer_*` (6 settings): `"first layer"`
   - `wall_loops`: `"perimeters"`, `"shells"`, `"wall line count"`
   - `top_shell_layers` / `bottom_shell_layers`: `"top solid layers"`,
     `"bottom solid layers"`, `"shells"`
   - `*_line_width`: `"extrusion width"`
   - `sparse_infill_density` / `sparse_infill_pattern`: `"fill density"`,
     `"fill pattern"`
   - `spiral_mode`: `"vase mode"`, `"spiralize outer contour"`
   - `seam_position`: `"z seam"`, `"z-seam"`
   - `filament_flow_ratio`: `"extrusion multiplier"`, `"flow rate"`
   - `pressure_advance` / `enable_pressure_advance`: `"linear advance"`,
     `"k factor"`, `"pa"`
   - `elefant_foot_compensation`: `"elephant foot"`,
     `"initial layer horizontal expansion"`
   - `xy_hole_compensation` / `xy_contour_compensation`:
     `"horizontal expansion"`, `"xy size compensation"`, `"tolerance"`
   - `filament_z_hop`: `"z lift"`, `"lift z"`, `"zhop"`
   - `filament_deretraction_speed` / `filament_retract_restart_extra`:
     `"unretract"`, `"retraction prime"`
   - `support_type`: `"organic"`, `"snug"` (PrusaSlicer names)
   - `support_top_z_distance` / `support_bottom_z_distance`:
     `"top contact z distance"`, `"air gap"`
   - `support_threshold_angle`: `"overhang angle"`, `"overhang threshold"`
   - `brim_type` / `brim_width`: `"mouse ears"`, `"bed adhesion"`, `"warping"`
   - `hot_plate_temp` / `cool_plate_temp` / `textured_plate_temp`:
     `"bed temp"`, `"build plate temperature"`, `"heated bed"`
   - `nozzle_temperature`: `"hotend"`, `"extruder temp"`, `"print temp"`
   - `additional_cooling_fan_speed`: `"aux fan"`, `"part cooling"`
   - `reduce_crossing_wall`: `"avoid crossing perimeters"`, `"combing"`
   - `print_sequence`: `"sequential printing"`, `"one at a time"`,
     `"complete individual objects"`
   - `enable_arc_fitting`: `"g2"`, `"g3"`, `"arc welder"`
   - `detect_thin_wall`: `"arachne"`, `"thin walls"`
   - `default_jerk`: `"square corner velocity"`, `"scv"`,
     `"junction deviation"`
   - `filament_max_volumetric_speed`: `"max flow"`, `"volumetric flow"`, `"mvs"`
5. **Enum `options`** (keyword weight) — typing `"gyroid"`, `"lightning"`,
   `"monotonic"`, `"tree"`, or `"by object"` surfaces the enum setting that
   offers that option, at zero maintenance cost.

### Matching algorithm: multi-word ranked substring (not character-level fuzzy)

Reuse `matchScore` from `web/src/search.ts` (already unit-tested in
`web/test/search.test.ts` for `CommandPalette`):

- Split the query on whitespace (case-insensitive, punctuation-tolerant so
  `"z-hop"` and `"z hop"` both work). Every word must match somewhere (**AND**
  semantics, any word order: `"bed temp"` and `"temp bed"` both match).
- Score per word:
  - `4` — starts `label`
  - `3` — starts a word inside `label` (splitting on `[\s/._-]+`)
  - `2` — substring inside `label`
  - `1` — substring in `key`, `category`, `aliases`, or `options`
  - `0` — misses (setting excluded)
- **Why not subsequence/Levenshtein fuzzy?** With only 57–111 settings,
  character-subsequence matching produces noisy false positives (short queries
  like `"pa"` or `"brim"` match unrelated labels) and feels unpredictable.
  Multi-word token matching plus curated cross-slicer aliases solves the real
  vocabulary mismatches with zero noise.
- **Ordering**:
  - Empty query: preserve the schema's natural category and setting order.
  - Non-empty query: order categories by their highest-scoring match (ties in
    schema order) and settings within each category by `matchScore` descending
    (ties in schema order), matching how `CommandPalette` orders groups. For
    example, `"bed"` puts `Temperature` (`Bed Temperature`) ahead of `Support`
    (`Support on Build Plate Only`).

---

## 3. Behavior

### Collapsed groups

- While a search query is non-empty (or `Changed` filter is active),
  **auto-expand** every category that has at least one match and **hide**
  categories with zero matches.
- Keep the user's manual open/closed group set in separate state and only
  override it while filtering, so **clearing the search restores the user's
  prior collapsed/expanded state** rather than leaving all 11 groups open.

### Common versus advanced settings

- On the **Slice page**, browsing with an empty query should stay calm: show the
  11 `common` non-support settings **plus any currently overridden advanced
  settings** (so an override set via search never vanishes once the user clears
  the search box).
- **Typing a search query on the Slice page searches all 106 eligible schema
  settings**, not just the 11 common ones. If someone types `"brim"`,
  `"ironing"`, `"retract"`, or `"elephant"`, they want that setting without
  having to flip an "Advanced" switch first. A compact `Common | All | Changed`
  control lets users browse all categories explicitly too.
- In **`ProfileEditor`** and **`ObjectPanel`**, browsing defaults to `All`
  (with `All | Changed` toggle when editable).

### Changed-only filter

- Shown whenever the view is editable (omitted in `ProfileEditor`'s `readOnly`
  mode).
- Displays the live override count (`Changed (3)`).
- Combines with text search via **AND**: searching `"wall"` with `Changed` on
  shows only overridden wall settings.
- When `Changed` + search yields 0 rows while unchanged settings match, the
  empty state reports how many unchanged settings matched and offers a one-click
  `Show all` button.

### Empty results and cross-location hints

Keep empty states inline and actionable (no full-page `EmptyState` card):

- Search with 0 matches: `No settings match "foo".` + `Clear search` button.
- `Changed` active with 0 overrides: `No settings changed from the profile yet.`
  + `Show all` button.
- `Changed` + search with 0 changed matches but `N` unchanged matches:
  `No changed settings match "foo" (N unchanged match).` + `Show all` button.
- **Excluded-key hints**:
  - On **Slice**, if the query matches one of the 5 `SUPPORT_KEYS` owned by
    `SupportsPanel` (`enable_support`, `support_type`,
    `support_on_build_plate_only`, `support_filament`,
    `support_interface_filament`), show a 1-line note above/below results:
    `Enable support, style, and support materials are in Supports above.`
  - In **`ObjectPanel`**, if the query matches one of the 8 `PRINT_WIDE` keys
    (`spiral_mode`, `travel_speed`, `skirt_loops`, etc.), show a 1-line note:
    `Print-wide settings like Travel Speed are set in the job's Settings panel.`

### Clearing

- Inline clear (`×`) button inside the search input whenever `query` is
  non-empty (React Aria `SearchField`'s `<Button slot="clear">`, which returns
  focus to the `<Input>` automatically).
- `Escape` inside the search field:
  - When non-empty: clears the query (native to React Aria `SearchField`) and
    calls `e.stopPropagation()` so `ModelViewer`'s global `Escape` listener
    doesn't cancel an active Paint/Cut/Measure tool and parent dialogs stay
    open.
  - When already empty: blurs the input.
- In `ObjectPanel`, switching between two models or modifiers should **keep the
  current search query** so applying the same setting (e.g. `Infill Density`) to
  several objects or modifiers is fast.

### Keyboard shortcuts

- `Layout.tsx` already claims `Ctrl/Cmd+K` and bare `/` (outside inputs) for
  `CommandPalette`. `ModelViewer.tsx` claims single-letter tool keys (`m`, `r`,
  `s`, `a`, `o`, `c`, `p`, `Delete`, `Backspace`, `Escape`) when `e.target` is
  not an `<input>`, `<textarea>`, or `<select>`.
- **Do not** hijack `/`, `Ctrl/Cmd+K`, or the browser's `Ctrl/Cmd+F`.
- **Important guard**: React Aria `SelectField`, `Chips`, and `Checkbox` receive
  focus on `<button>` or `[role="checkbox"]` elements, not native `<select>` or
  `<input>`. Pressing a single-letter key (or `Backspace`) while focused on a
  React Aria control inside `Slice`'s settings panel or `ObjectPanel` would
  trigger `ModelViewer`'s window `keydown` handler unless guarded. Fix
  `ModelViewer.tsx`'s keydown guard to also skip events originating inside
  `.settings-panel`, `.object-panel`, or `[role="listbox"]` / `[role="dialog"]`
  (or `e.target.closest("button, [role=checkbox], [role=radio], [role=listbox]")`
  for non-canvas controls).

### Screen readers

- Use React Aria `SearchField` (already used in `FilamentPicker.tsx`) with an
  explicit scoped `aria-label` (e.g. `"Search job settings"`, `"Search profile
  settings"`, `"Search settings for Cube"`), `<Input>`, and `<Button
  slot="clear" aria-label="Clear search">`.
- Announce result counts in a debounced (~250 ms) `aria-live="polite"` status
  element (`"5 settings in 2 categories"` or `"No settings match …"`), using a
  `.sr-only` helper or visible compact count text so screen readers don't speak
  on every keystroke.
- Use React Aria `Disclosure` + `DisclosurePanel` for collapsible category
  groups (`aria-expanded` and `aria-controls` wired automatically).
- In `SettingInput`, associate every label with its React Aria control, replace
  `title="Reset to default"` with `aria-label={`Reset ${setting.label} to
  default`}`, and ensure modified state isn't conveyed by colour alone (the
  visible `Reset` button / `"Changed"` indicator communicates it).

### Phones (`≤ 800px` / touch)

- `web/src/index.css` already forces `font-size: max(16px, 1em) !important` on
  inputs at `(max-width: 800px), (pointer: coarse)` (preventing iOS zoom on
  focus). Make sure the clear button, `Chips` scope toggles, `Disclosure`
  headers, and `SettingInput` reset buttons meet the ≥ 36–44 px touch target
  rule from `plans/mobile.md`.
- Put `enterKeyHint="search"` on the search `<Input>` and blur on `Enter` on
  coarse pointers so tapping Search on a phone keyboard reveals the filtered
  results immediately.
- Use `inputMode="decimal"` / `"numeric"` on `NumberField` inputs inside
  `SettingInput`.
- Avoid pinning a sticky search header inside a short nested `overflow-y: auto`
  box on phones: below `1000px`, `.settings-panel` already uses `overflow-y:
  visible` so the whole page scrolls cleanly above the virtual keyboard.

---

## 4. Recommended design

### Architecture: one helper, one input, one shared browser

1. **`web/src/data/settings-schema.json`**
   - Add optional `aliases?: string[]` to ~35–45 settings with well-known
     PrusaSlicer / SuperSlicer / Cura equivalents.
2. **`web/src/settingsSearch.ts`** (pure TS, unit-tested in
   `web/test/settings-search.test.ts`)
   - Reuses `matchScore` from `web/src/search.ts`.
   - Exports `filterSettings(settings, query, opts)` returning grouped matches,
     total match count, `unchangedMatchCount`, `expandedFromCommon` flag, and
     any triggered `excludedHints`.
3. **`web/src/components/SettingInput.tsx`** (modernized in place)
   - Controls on React Aria (`Choice.tsx` / `react-aria-components`):
     - `enum` → `SelectField` (predictable width in 300 px sidebars; no chip
       wrapping).
     - `bool` → React Aria `Checkbox` (`.rac-check`).
     - `float` / `int` / `percent` → React Aria `NumberField` (`.number-group`,
       unit suffix, `minValue`/`maxValue`/`step`, `formatOptions`).
     - Reset button with `aria-label` (no `title=`).
   - Add `readOnly?: boolean` and an optional `onChange(key, value, label)`
     signature (or wrap at the caller) so `ObjectPanel` keeps descriptive undo
     labels (`"Set Infill Density"`).
   - Rename `SettingInput`'s row class (e.g. `.slicer-setting-row`) so it stops
     colliding with Account/Settings `.setting-row` cards at `index.css:8016`.
4. **`web/src/components/SettingsBrowser.tsx`** (the single shared component)
   - Props:
     - `settings: SettingDef[]`
     - `defaults: Record<string, unknown> | null`
     - `overrides: Record<string, string>`
     - `onChange: (key: string, value: string | undefined) => void`
     - `scopeLabel: string`
     - `defaultScope?: "common" | "all"` (default `"all"`)
     - `layout?: "accordion" | "tabs"` (default `"accordion"`)
     - `readOnly?: boolean`
     - `showUnknownOverrides?: boolean`
     - `excludedHints?: { keys: Set<string>; message: string }[]`
     - `footer?: ReactNode`
   - Renders:
     - React Aria `SearchField` styled with `.search-field` (`Icon name="search"`,
       `<Input>`, `<Button slot="clear">`).
     - Compact `Chips` filter (`Common | All | Changed (N)` when
       `defaultScope === "common"`, or `All | Changed (N)` when
       `defaultScope === "all"` and `!readOnly`).
     - Debounced `aria-live="polite"` match summary + any `excludedHints`.
     - Category groups:
       - `layout="accordion"`: React Aria `Disclosure` per category showing
         category title + count (`2 changed` or `9`), auto-expanded while
         searching or in `Changed` mode, preserving manual open/closed state
         otherwise.
       - `layout="tabs"`: horizontal category pills with override badges while
         browsing (matching `ProfileEditor`'s current layout), switching to
         grouped result sections while searching or in `Changed` mode.
     - Optional `Other overrides` group for non-schema keys present in
       `overrides` (3MF overrides in `ObjectPanel`, admin JSON overrides in
       `ProfileEditor`).
     - Inline actionable empty states and optional `footer` slot.

### Where it goes in each view

1. **Slice page (`web/src/pages/Slice.tsx` + `web/src/components/OverridesPanel.tsx`)**
   - Flatten the current double collapse (`More settings` → `Quick Settings`):
     opening `More settings` shows `OverridesPanel` directly at the top, without
     a second `Quick Settings` toggle.
   - `OverridesPanel` becomes a thin wrapper around `SettingsBrowser` with
     `settings = schema minus SUPPORT_KEYS` (106 settings),
     `defaults = resolvedConfig`, `defaultScope="common"`, `layout="accordion"`,
     `excludedHints` pointing to `SupportsPanel`, and `footer` holding `Reset
     All` + `Save as Profile` (converting `Save as Profile`'s Process/Filament
     native `<select>` to `Chips`).
   - Update `More settings`'s closed subtitle from `"Quick Settings, changes by
     height, …"` to `"Search settings, changes by height, …"`.
2. **Profile editor (`web/src/components/ProfileEditor.tsx`)**
   - Keep the `Settings | Raw JSON` tabs.
   - Inside the `Settings` tab, replace the bespoke `.editor-search`, category
     pills, and filtered list with `<SettingsBrowser settings={schema}
     defaults={baseConfig} overrides={overrides} layout="tabs"
     defaultScope="all" readOnly={readOnly} showUnknownOverrides />`.
   - Replace the bottom read-only `Modified (N)` list with the live-editable
     `Changed (N)` chip (plus a `Reset all` button in `footer` when
     `!readOnly && overrideCount > 0`).
3. **Per-model & modifier settings (`web/src/components/viewer/ObjectPanel.tsx`)**
   - Plumb `objectSettingDefaults={{ ...resolvedConfig, ...jobOverrides }}` from
     `Slice.tsx` → `ModelViewer.tsx` → `ObjectPanel.tsx` (and pass
     `{ ...settingDefaults, ...object.settings }` to modifiers).
   - Replace `SettingsList` with `<SettingsBrowser settings={OBJECT_SETTINGS}
     defaults={inherited} overrides={...} layout="accordion" defaultScope="all"
     showUnknownOverrides excludedHints={PRINT_WIDE_HINT} />`.
   - Host `ObjectPanel` inside the right-hand `.settings-panel` behind a
     `Job | Object` segmented switch at the top whenever models are on the plate
     (see Section 5 below), so both job settings and per-object settings share
     the same 300 px column without squeezing the 3D viewport.

---

## 5. How this fits with PR #34 (`beli-coder`)

PR #34 (`feat/object-settings-sidebar`) moves `ObjectPanel` out of its floating
overlay, passes inherited job/model defaults into per-model and modifier
settings, bounds `.object-list`'s height, and adds category `<details>`, search,
`Overrides only`, and `Other overrides`. The 2026-12-21 review requested four
changes:

1. Avoid a permanent third column (it shrinks the 3D view to 154 px at 1100 px):
   make it collapsible or share the right-hand settings panel.
2. Reuse `SettingInput.tsx` instead of adding `settingText` and duplicate
   controls.
3. Use `Choice.tsx` instead of native `<select>`s and drop `title=` tooltips.
4. Drop `web/test/object-sidebar-feedback.cjs` (not run by CI).

### Keeping PR #34's work without duplication

- **What carries straight forward from PR #34**:
  - `objectSettingDefaults={{ ...resolvedConfig, ...jobOverrides }}` plumbing
    through `Slice.tsx` and `ModelViewer.tsx`, and modifier inheritance
    `{ ...settingDefaults, ...object.settings }`.
  - Showing all 57 `OBJECT_SETTINGS` with inherited defaults instead of the old
    `+ Setting…` dropdown, plus keeping unknown 3MF overrides visible in an
    `Other overrides` group.
  - Bounding `.object-list` height (`max-height: 9rem; overflow-y: auto`) so
    long lists don't push settings off screen.
  - The pure override-update helper tests (`withSettingOverride` in
    `web/test/object-settings.test.ts`).
- **What `SettingsBrowser` replaces cleanly**:
  - PR #34's bespoke `SettingsList`, `settingText`, native `<select>`s, and
    `title=` tooltips disappear in favour of `<SettingsBrowser>` + the
    modernized `<SettingInput>`, resolving review items 2 and 3 in one stroke.
  - Hosting `ObjectPanel` in a `Job | Object` tab inside the existing right-hand
    `.settings-panel` (instead of a third column) resolves review item 1 and
    gives `ObjectPanel` the exact same 300 px width and scroll behaviour as
    `OverridesPanel`.
- **Recommended sequencing**:
  - Land Phases 1–3 below (`settingsSearch.ts`, modernized `SettingInput`, and
    `SettingsBrowser` wired into `OverridesPanel` and `ProfileEditor`) on
    `master` first, then point PR #34 at `SettingsBrowser` so the contributor
    doesn't spend time rewriting `ObjectPanel`'s controls to React Aria twice.
  - If PR #34 lands first (using `SettingInput` and the shared right-hand panel
    or collapsible drawer), keeping its `SettingsList` prop shape (`settings`,
    `inherited`, `onChange`, `scope`) makes swapping in `SettingsBrowser` a
    small follow-up with no wasted layout or plumbing work.

---

## 6. Plan / rough size

Zero backend changes, zero new npm packages (`THIRD-PARTY-NOTICES.txt`
unchanged). Roughly **3–4 days** end to end across four small, independently
testable commits:

1. **Schema aliases + pure search helper** (~0.5 day)
   - Add `aliases` to `web/src/data/settings-schema.json`.
   - Add `web/src/settingsSearch.ts` (building on `web/src/search.ts`) +
     `web/test/settings-search.test.ts`.
   - Verify `bun test` and `cargo test config_policy`.
2. **Modernize `SettingInput.tsx` + fix `.setting-row` CSS collision**
   (~0.5–1 day)
   - Migrate `SettingInput` to React Aria `SelectField`, `Checkbox`
     (`.rac-check`), `NumberField` (`.number-group`), `aria-label` resets, and
     `readOnly`.
   - Rename `SettingInput`'s row class so it stops inheriting the Account/Site
     Settings `.setting-row` card rule in `web/src/index.css`.
   - Guard `ModelViewer.tsx`'s global `keydown` handler against React Aria
     buttons/checkboxes inside the settings and object panels.
3. **Shared `SettingsBrowser.tsx` + Slice & Profiles integration** (~1–1.5 days)
   - Build `web/src/components/SettingsBrowser.tsx` and its styles in
     `web/src/index.css` (dark + light tokens, `.sr-only`, phone touch targets).
   - Wire into `OverridesPanel.tsx` (flattening the `More settings` → `Quick
     Settings` double collapse and replacing `Save as Profile`'s native
     `<select>` with `Chips`) and `ProfileEditor.tsx`.
   - Verify `bun test`, `bun run lint`, `bun run build`, desktop (1440 & 1100
     px) and phone (390 px) layouts.
4. **Integrate `ObjectPanel.tsx` (coordinated with PR #34)** (~0.5–1 day)
   - Plumb `objectSettingDefaults`, move `ObjectPanel` into the shared
     right-hand panel (`Job | Object` switch) or collapsible panel, and render
     `SettingsBrowser` for model and modifier settings.

---

## 7. Open questions

1. **Should search on the Slice page return all 106 non-support schema settings
   (not just the 11 `common` ones)?**
   - *Recommendation:* Yes — keep `Common` (+ any active overrides) as the calm
     default while browsing, and search across all 106 settings whenever a query
     is typed (plus an explicit `All` chip). Otherwise searching for Brim,
     Ironing, Retraction, Cooling, or Flow Ratio on Slice returns nothing.

2. **Where should the Slice page search input sit: inside `More settings` (with
   the inner `Quick Settings` toggle removed), or always visible at the top of
   `More settings` so typing auto-expands it?**
   - *Recommendation:* Inside `More settings` with the redundant `Quick
     Settings` toggle removed (one click instead of two, while keeping the main
     Slice form uncluttered for everyday prints). Putting a compact search input
     in the `More settings` header that expands on input is the alternative if
     zero-click access is preferred.

3. **How should `ObjectPanel` (PR #34) fit without a permanent third column:
   share the right-hand Settings panel behind a `Job | Object` switch, or use a
   collapsible left drawer?**
   - *Recommendation:* Share the right-hand Settings panel with a `Job | Object`
     `Chips` switch whenever models are on the plate. It preserves full 3D
     viewport width at 1100 px, gives both job and object settings the same
     300 px layout, and stacks cleanly on phones.

4. **How should we sequence this with PR #34 (`beli-coder`)?**
   - *Recommendation:* Land Phases 1–3 (`SettingInput` cleanup +
     `SettingsBrowser` for Slice and Profiles) on `master` first, then comment
     on PR #34 so the contributor can rebase onto `SettingsBrowser` instead of
     migrating `ObjectPanel`'s bespoke controls to React Aria twice.

5. **In `ProfileEditor`, should the `Changed (N)` filter replace the bottom
   `Modified (N)` diff list, or keep both?**
   - *Recommendation:* Replace the bottom read-only `Modified (N)` block with
     the `Changed (N)` chip and a `Reset all` button so overrides are reviewed
     and edited in one place.

6. **Should `Profiles → Browse Profiles` also get a profile-name search box as
   part of this work, or stay a separate small change?**
   - *Recommendation:* Keep it separate — it filters vendor profile names
     rather than slicing settings and is an independent ~20-line `.search-field`
     addition to `web/src/pages/Profiles.tsx`.
