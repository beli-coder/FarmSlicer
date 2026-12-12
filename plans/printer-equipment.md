# Printer equipment: build plate and nozzle without an admin

## Goal

When someone swaps a printer's build plate or nozzle, the Slice page (with
that printer selected) lets them say so, without an admin. Nozzles are read
from the printer where it reports one.

## Decisions already made (don't re-ask)

- Who may change a printer's plate (and its nozzle when the printer doesn't
  report one): **runtime configurable**, site setting `equipment_editors`,
  default **operators** (`printers.operate` holders and the printer's pool
  operators). Other values: `printers` (anyone the access rules let print on
  it: allow or approve) and `managers` (`printers.manage` only).
  `printers.manage` may always.
- The built-in **User** role stays without `printers.operate`. It was
  asked for ("most users default to operators"), built and tested, then
  dropped by Cameron (2026-12-13) because of the side effects in Findings.
  Regular users who should operate get a custom site role with
  `printers.operate`, or are made pool operators.
- Changes happen on the printer itself (one value for everyone), from the
  Slice page's Build plate / Nozzle fields; audit-logged
  (`printer.equipment`).

## Plan

1. Drivers report `PrinterStatus.nozzle_diameter`, normalised ("0.4"):
   - Bambu: `device.nozzle.info[]` (ids 0/1, the mounted nozzles; V2
     protocol, H2D) when they agree, else top-level `nozzle_diameter`
     (string or number). 0 = unknown. Rounded to 0.1 as Bambu Studio does
     (`DevNozzleSystemParser::ParseV1_0`).
   - Moonraker: `configfile.settings.extruder.nozzle_diameter` (subscribe
     `configfile: ["settings"]`).
   - PrusaLink: `/api/v1/info` `nozzle_diameter`, fetched with
     `/api/version` on (re)connect.
   - OctoPrint: not read. Its printer profile's `nozzleDiameter` is a
     default (0.4) nobody keeps up to date: trusting it would overwrite a
     correct value.
   - SDCP: no field.
2. `src/equipment.rs`: a task on the status broadcast; a reported nozzle
   that differs from `printers.nozzle_diameter` is written there (logged).
   `POST /api/printers/{id}/equipment` `{plate_type?, nozzle_diameter?}`,
   gated by `may_set`; nozzle refused (409) while the printer reports its
   own. Printer views carry `can_set_equipment`.
3. Site setting `equipment_editors` (Settings page, segmented control).
4. Slice page: with a printer selected, Build plate (and Nozzle when not
   reported) stay editable for those allowed and change the printer; hint
   says so; nozzle says "read from the printer" when it is.
5. ~~Built-in User role gets `printers.operate`~~: dropped (see Decisions).
6. Tests: unit (parsers, normalise, `may_set`), e2e
   (`tests/equipment-e2e.mjs`: permission by setting, nozzle sync from the
   PrusaLink fake). Changelog, CLAUDE.md.

## Findings / gotchas

- Giving the built-in User role `printers.operate` (tried, full e2e run):
  - access rules stop applying to plain users (`access::decide` exempts
    operate): printer-access-e2e's denies and approval holds all pass
    through ("ann can't send to Voron B" FAIL);
  - an account admin whose custom role lacks `printers.operate` can no
    longer invite, suspend or change plain users ("the role 'User' has
    permissions you don't have", permissions-e2e);
  - every user sees every queue entry and every pool, can stop anyone's
    print and send anything anywhere (pools-e2e, dispatch-e2e);
  - notifications offer everyone "Printers I operate" for all printers.
  Other failures were only tests assuming plain users don't operate.
- Bambu printers don't report the installed plate type (Bambu Studio has no
  field for it either: `DevBed` parses temperatures only). Plates stay
  people-set.

## Progress

- [x] 1 drivers
- [x] 2 equipment.rs + endpoint
- [x] 3 setting
- [x] 4 Slice page
- [x] 5 user role: dropped
- [x] 6 tests (unit, tests/equipment-e2e.mjs; full e2e suite passed
  without step 5), docs, changelog

## Open questions

None.
