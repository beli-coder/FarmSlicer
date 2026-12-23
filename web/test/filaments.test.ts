// Filament profiles and loaded spools (src/filaments.ts): `bun test` in web/.
import { expect, test } from "bun:test";
import {
  filamentNotes,
  loadedSpools,
  materialType,
  materialVariant,
  offerOrder,
  pickDefaultFilament,
  printerSpools,
  profileForTray,
  spoolLine,
} from "../src/filaments";
import type { PrinterStatus, Tray } from "../src/printers";
import type { TargetPrinter } from "../src/printTargets";
import type { FilamentOption } from "../src/supports";

const X1C = "Bambu Lab X1 Carbon";
const printer = (id: string, model = X1C): TargetPrinter => ({
  id,
  name: id.toUpperCase(),
  machine_profile: model,
  nozzle_diameter: "0.4",
  plate_type: "",
});
const tray = (index: number, material: string | null, extra: Partial<Tray> = {}): Tray => ({
  slot: index,
  unit: 0,
  index,
  material,
  color: "#000000",
  name: null,
  filament_id: null,
  remain: null,
  remain_g: null,
  nozzle_temp_min: null,
  nozzle_temp_max: null,
  nozzle: null,
  ...extra,
});
const status = (printer_id: string, trays: Tray[], external: Tray[] = []) =>
  ({ printer_id, online: true, ams: [{ id: 0, humidity: null, nozzle: null, trays }], external }) as unknown as PrinterStatus;

const profiles: FilamentOption[] = [
  { name: "Bambu PLA Basic @BBL X1C", vendor: "BBL", material: "PLA", tray_material: "PLA", filament_id: "GFA00" },
  { name: "Bambu PLA Matte @BBL X1C", vendor: "BBL", material: "PLA", tray_material: "PLA", filament_id: "GFA01" },
  { name: "Generic PLA @BBL X1C", vendor: "BBL", material: "PLA", tray_material: "PLA", filament_id: "GFL99" },
  { name: "Generic PETG @BBL X1C", vendor: "BBL", material: "PETG", tray_material: "PETG", filament_id: "GFG99" },
  { name: "Bambu Support For PLA @BBL X1C", vendor: "BBL", material: "PLA", tray_material: "PLA-S", support: true },
];
const named = (name: string) => profiles.find((f) => f.name.startsWith(name))!;

test("profile names: material, variant, the default", () => {
  expect(materialType("Bambu PA6-CF @BBL H2D")).toBe("PA");
  expect(materialType("Generic PETG-CF @BBL H2D")).toBe("PETG");
  expect(materialVariant("Generic PETG-CF @BBL H2D")).toBe("CF");
  expect(materialVariant("Bambu PLA Basic @BBL X1C")).toBe("Standard");
  expect(pickDefaultFilament(profiles, "Bambu")?.name).toBe("Bambu PLA Basic @BBL X1C");
  const names = ["AliZ PLA @BBL X1C", "Generic PLA @BBL X1C", "Bambu PLA Matte @BBL X1C", "Bambu PLA Basic @BBL X1C"];
  expect(offerOrder(names.map((name) => ({ name })), "Bambu").map((f) => f.name)).toEqual([
    "Bambu PLA Basic @BBL X1C",
    "Bambu PLA Matte @BBL X1C",
    "Generic PLA @BBL X1C",
    "AliZ PLA @BBL X1C",
  ]);
});

test("a spool's profile: by id, then by name, then the generic one", () => {
  expect(profileForTray(tray(0, "PLA", { filament_id: "GFA01" }), profiles, "Bambu")?.name).toBe("Bambu PLA Matte @BBL X1C");
  // No id (a spool without a tag): its name, then the material's generic.
  expect(profileForTray(tray(0, "PLA", { name: "PLA Matte" }), profiles, "Bambu")?.name).toBe("Bambu PLA Matte @BBL X1C");
  expect(profileForTray(tray(0, "pla"), profiles, "Bambu")?.name).toBe("Generic PLA @BBL X1C");
  // Support materials are their own material on the printer.
  expect(profileForTray(tray(0, "PLA-S"), profiles, "Bambu")?.name).toBe("Bambu Support For PLA @BBL X1C");
  expect(profileForTray(tray(0, "TPU"), profiles, "Bambu")).toBeNull();
  // An id the machine's profiles don't have falls back to the material.
  expect(profileForTray(tray(0, "PETG", { filament_id: "GFG02" }), profiles, "Bambu")?.name).toBe("Generic PETG @BBL X1C");
});

test("the same spool on several printers is listed once", () => {
  const farm = printerSpools(
    [printer("x1c-1"), printer("x1c-2")],
    [
      status("x1c-1", [tray(0, "PLA", { filament_id: "GFA00", name: "PLA Basic", remain_g: 640, remain: 64 }), tray(1, null)]),
      status("x1c-2", [tray(0, "PLA", { filament_id: "GFA00", name: "PLA Basic" }), tray(1, "PETG")]),
    ],
  );
  expect(farm.map((p) => [p.trays.length, p.positions, p.reports])).toEqual([
    [1, 2, true],
    [2, 2, true],
  ]);
  const spools = loadedSpools(farm, profiles, "Bambu");
  expect(spools.map((s) => [s.label, s.profile?.name, s.places.length])).toEqual([
    // No name from the spool: the profile it prints with.
    ["Generic PETG", "Generic PETG @BBL X1C", 1],
    ["PLA Basic", "Bambu PLA Basic @BBL X1C", 2],
  ]);
  expect(spoolLine(spools[1])).toBe("PLA · on 2 printers");
  expect(spoolLine(loadedSpools([farm[0]], profiles, "Bambu")[0])).toBe("PLA · AMS 1 · 1 · about 640 g left (64%)");
});

test("notes: loaded elsewhere, nowhere, split across a model, too many", () => {
  const farm = printerSpools(
    [printer("x1c-1"), printer("x1c-2"), printer("a1-1", "Bambu Lab A1"), printer("prusa-1", "Prusa MK4S")],
    [
      status("x1c-1", [tray(0, "PLA"), tray(1, null)]),
      status("x1c-2", [tray(0, "PETG")]),
      status("a1-1", [tray(0, "PETG")]),
      // prusa-1 reports nothing.
    ],
  );
  const [x1c1, x1c2, , prusa] = farm;
  const petg = named("Generic PETG");
  const pla = named("Bambu PLA Basic");
  // On X1C-1: PETG is on X1C-2 (same model first) and A1-1.
  expect(filamentNotes([petg], 1, [x1c1], farm, "X1C-1", X1C)).toEqual([
    { kind: "elsewhere", filament: 1, material: "PETG", printer: "X1C-1", others: [x1c2.printer, farm[2].printer] },
  ]);
  // Support for PLA (PLA-S on the printer) isn't loaded anywhere.
  expect(filamentNotes([named("Bambu Support")], 1, [x1c2], farm, "X1C-2", X1C)).toEqual([
    { kind: "nowhere", filament: 1, material: "PLA-S", target: "X1C-2" },
  ]);
  // Only for supports: no other printer suggested, even one that has it.
  expect(filamentNotes([pla, petg], 1, [x1c1], farm, "X1C-1", X1C)).toEqual([
    { kind: "support", filament: 2, material: "PETG", target: "X1C-1" },
  ]);
  // Any X1 Carbon: PLA on one, PETG on the other, neither has both.
  expect(filamentNotes([pla, petg], 2, [x1c1, x1c2], farm, "any X1 Carbon", X1C)).toEqual([{ kind: "split", model: X1C }]);
  // Three filaments, two spool positions.
  expect(filamentNotes([pla, pla, pla], 3, [x1c1], farm, "X1C-1", X1C)).toEqual([
    { kind: "too-many", printer: "X1C-1", positions: 2, needed: 3 },
  ]);
  // A printer that doesn't report spools: nothing to say.
  expect(filamentNotes([petg], 1, [prusa], farm, "PRUSA-1", "Prusa MK4S")).toEqual([]);
  expect(filamentNotes([petg], 1, [], farm, "", X1C)).toEqual([]);
});

test("specialty spools are never defaulted and don't satisfy ordinary material checks", () => {
  const withGlow: FilamentOption[] = [
    { name: "Bambu PLA Glow @BBL X1C", vendor: "BBL", material: "PLA", tray_material: "PLA", filament_id: "GFA12", specialty: true },
    ...profiles,
  ];
  expect(pickDefaultFilament(withGlow, "Bambu")?.name).toBe("Bambu PLA Basic @BBL X1C");

  const farm = printerSpools(
    [printer("x1c-1"), printer("x1c-2")],
    [
      status("x1c-1", [
        tray(0, "PLA", {
          filament_id: "GFA12",
          name: "PLA Glow",
          remain_g: 830,
          remain: 83,
          specialty: true,
          specialty_source: "auto",
          specialty_reason: "PLA Glow",
        }),
      ]),
      status("x1c-2", [tray(0, "PLA", { filament_id: "GFA00", name: "PLA Basic" })]),
    ],
  );
  // Ordinary PLA Basic on x1c-1 (which only has specialty PLA Glow) reports that ordinary PLA is on x1c-2.
  const pla = named("Bambu PLA Basic");
  expect(filamentNotes([pla], 1, [farm[0]], farm, "X1C-1", X1C)).toEqual([
    { kind: "elsewhere", filament: 1, material: "PLA", printer: "X1C-1", others: [farm[1].printer] },
  ]);
  // Ordinary spools sort ahead of specialty spools in loadedSpools, and spoolLine labels specialty.
  const spools = loadedSpools(farm, withGlow, "Bambu");
  expect(spools.map((s) => [s.label, s.specialty])).toEqual([
    ["PLA Basic", false],
    ["PLA Glow", true],
  ]);
  expect(spoolLine(spools[1])).toContain("Specialty");
});
