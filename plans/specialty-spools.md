# Specialty spools: never pick automatically, require explicit opt-in

## Goal

Spools marked as specialty (auto-detected from filament type/name such as Glow,
Silk, Marble, Sparkle, Galaxy, Metal, Wood, Translucent, Aero, CF/GF-filled, or
manually marked on a printer's tray slot — e.g. a reserved colour or someone's
personal spool) must **never** be chosen by any automatic path:

- FarmSlicer's tray/AMS suggestions (`printing::suggest_mapping`);
- queue fit, `POST /api/printers/{id}/send-next`, and automatic dispatch (`src/dispatch.rs`);
- `POST /api/jobs/{id}/print` defaults (omitted `ams_mapping`);
- dual-nozzle side voting (`src/nozzles.rs`) for non-specialty filaments;
- Slice page default filament selection, retargeting (`web/src/retarget.ts`), and support-base suggestions (`web/src/supports.ts`);
- MCP tools (`list_printers`, `queue_plates`, and server instructions).

Using a specialty spool requires explicit opt-in:
- API: pass `ams_mapping` explicitly naming that slot **and** `allow_specialty: true`.
  Omitting `allow_specialty` (even with `ignore_mapping_problems: true`) is refused
  with `409 Conflict`, structured `specialty_slots`, and clear instructions.
- Web UI: specialty trays are visibly badged in printer cards, the Slice page's
  filament picker, and the Send dialog's AMS tray picker; picking one in the Send
  dialog reveals a dedicated confirmation checkbox before Print is enabled.

## Design decisions

1. **Both auto-detected and per-slot manual override**:
   - Auto-detection (`src/specialty.rs`) inspects `material`, `name` (`tray_sub_brands`),
     and Bambu `filament_id` (`tray_info_idx`), catching Glow, Silk, Marble, Sparkle,
     Galaxy, Glitter, Metal/Metallic, Wood, Translucent/Transparent, Rainbow, Dynamic,
     Aero, and CF/GF/carbon/glass-filled filaments. Support materials (`PLA-S`, `PVA`,
     `Support For ...`) are never auto-detected as specialty.
   - Filament profiles (`ProfileStore::filament_info`) expose `specialty: bool` so the
     Slice page and nozzle planner know which presets are specialty.
   - Per-slot manual overrides live in SQLite table `tray_specialty` (`src/db/specialty.rs`,
     keyed by `(printer_id, slot)`):
     - `specialty = 1` with optional `note` (e.g. `"Sam's spool"`): marks any spool
       in that slot as specialty (fail-safe: stays marked until cleared).
     - `specialty = 0`: overrides an auto-detected specialty spool to ordinary, bound to
       `spool_key` (`filament_id|material|name|color`) so loading a *different* specialty
       spool later automatically re-engages protection.
     - Clearing the override (`DELETE` or `PUT` with `specialty: null`) reverts to auto.
2. **Permissions and audit**:
   - Changing a tray's specialty state (`PUT`/`DELETE /api/printers/{id}/trays/{slot}/specialty`)
     uses `equipment::may_set` (the same `equipment_editors` setting as swapping build plates
     and nozzles) and writes an audit entry (`printer.tray_specialty`).
   - Changes broadcast immediately to SSE clients (`PrinterHub::notify`) and enrich every
     status read through `AppState::printer_status` / `printer_statuses`.
3. **Dedicated opt-in gate (separate from `ignore_mapping_problems`)**:
   - `SendRequest`, `queue_api::SendBody`, and `ApproveRequest` add `allow_specialty: bool`.
   - `ignore_mapping_problems: true` does **not** bypass specialty protection.
   - `prints.allow_specialty` records whether the print opted in (so an approved pending
     print doesn't lose its opt-in, while a tray newly marked specialty before approval
     still asks the approver for `allow_specialty: true`).
4. **Coordination with `plans/spool-remaining.md`**:
   - Spool remaining (`remain_g`) is already landed on `Tray`; specialty fields sit
     cleanly alongside it on `Tray` and in `src/db/specialty.rs` (minimising edits to
     `src/db.rs`).

## Plan / steps

- [x] 1. Backend specialty model & storage (`src/specialty.rs`, `src/db/specialty.rs`, `Tray` fields, `ProfileStore::filament_info`, `PUT`/`DELETE`/`GET` tray specialty endpoints, SSE live updates, unit tests).
- [x] 2. Backend enforcement across `printing.rs`, `prints_api.rs`, `queue.rs`, `queue_api.rs`, `nozzles.rs`, `mcp.rs`, plus Rust unit tests and `tests/specialty-spools-e2e.mjs`.
- [x] 3. Frontend: `printers.ts`, `filaments.ts`, `retarget.ts`, `supports.ts`, `PrinterCard.tsx` (badge + inline editor), `TrayPicker.tsx` (badge + dashed style), `SendDialog.tsx` (explicit specialty opt-in callout), `FilamentPicker.tsx`, `Prints.tsx`, `index.css`, `changelog.ts`, and `web/test/` unit tests.
- [x] 4. Docs (`README.md`, `CLAUDE.md`), full checks (`cargo test`, `tests/run-e2e.sh`, `bun test`, `bun run build`), and proposed wording update for `tsl:farmslicer-printing`.

## Progress log

- [x] 1. `src/specialty.rs` + `src/db/specialty.rs` (`tray_specialty` table + `prints.allow_specialty`), enriched `Tray` & `FilamentInfo`, `AppState::printer_status`/`printer_statuses`, `PrinterHub::notify`, and `GET`/`PUT`/`DELETE /api/printers/{id}/trays/{slot}/specialty` gated by `equipment::may_set` and audited as `printer.tray_specialty`.
- [x] 2. Enforced specialty exclusion in `printing::suggest_mapping`, `printing::check_mapping`, `printing::specialty_in_mapping`, `prints_api` (`send_plate_now` & `approve_print`, dedicated `allow_specialty` opt-in not bypassed by `ignore_mapping_problems`), `queue::fit`, `queue_api::send_entry`, `nozzles::plan`, and `mcp` (`INSTRUCTIONS`, `list_printers` loaded trays, `queue_plates`, `list_queue`). Added `host:port` support to `bambu::link` and full fake-Bambu e2e suite `tests/specialty-spools-e2e.mjs`.
- [x] 3. Frontend: `PrinterCard` specialty badge + click-to-edit inline popover, `TrayPicker` dashed specialty tile + sparkles icon + `"specialty"` row, `SendDialog` dedicated specialty opt-in callout/checkbox, `FilamentPicker` specialty tags, `Prints` approval confirm for specialty spools, `filaments.ts`/`retarget.ts`/`supports.ts` guards, `web/src/changelog.ts`, and unit tests.
- [x] 4. Docs (`README.md`, `CLAUDE.md`) updated. Verified:
  - Rust unit tests (WSL, `FARMSLICER_SKIP_CXX=1`): 201 passed, 0 failed (`gcode::harvest::tests` skipped on Windows CRLF worktree).
  - E2E tests (WSL, `tests/run-e2e.sh`): `specialty-spools-e2e.mjs` (31/31 checks), `mcp-e2e.mjs`, `equipment-e2e.mjs`, `nozzles-e2e.mjs`, `queue-e2e.mjs`, `dispatch-e2e.mjs` — all passed.
  - Web unit tests (`bun test`): 171 passed, 0 failed.
  - Frontend build (`tsc -b && vite build`): succeeded cleanly.
- [x] Rebased onto `7311da9` (camera previews), 2026-12-20. Re-verified in full: 222 Rust tests,
  181 web tests, lint, build, notices, all 33 e2e suites (`sdcp-e2e.mjs` failed once on the fake's
  temperature drifting before the first read, then passed 3 of 3; not this branch's code).
  Gotcha: on a WSL disk with slow fsync the server takes > 10 s to create its database and every
  suite fails with `ECONNREFUSED`; run with `TMPDIR=/dev/shm`.
- [x] Deployed 2026-12-20: `1df3a76` live (`/version.json`, `/api/health` ok), ops pin `973a1ded`.
  The `tsl:farmslicer-printing` skill carries the rule (claude-plugins `ef1a429`).
- [x] Live status checked: ordinary and support spools on all four printers are not flagged.
- [ ] See a real specialty spool flagged: none was loaded at deploy time (the Glow spool was out
  of its AMS). Load one and look at the printer card and the Print dialog.
