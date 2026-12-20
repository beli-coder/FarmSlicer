// Moving settings to another printer (src/retarget.ts): `bun test` in web/.
import { expect, test } from "bun:test";
import type { LoadedSpool } from "../src/filaments";
import { layerHeight, mapFilament, mapProcess, qualityLabel, qualityOptions, retargetChanges } from "../src/retarget";
import type { FilamentOption } from "../src/supports";

const A1 = [
  "0.08mm Extra Fine @BBL A1",
  "0.12mm Fine @BBL A1",
  "0.20mm Standard @BBL A1",
  "0.20mm Strength @BBL A1",
  "0.24mm Draft @BBL A1",
].map((name) => ({ name }));

test("qualities read cleanly, finest first", () => {
  expect(qualityLabel("0.20mm Standard @BBL X1C")).toBe("0.20 mm Standard");
  expect(qualityLabel("My PETG settings")).toBe("My PETG settings");
  expect(qualityOptions([{ name: "0.24mm Draft @BBL A1" }, ...A1.slice(0, 3), { name: "Custom" }])).toEqual([
    { id: "0.08mm Extra Fine @BBL A1", label: "0.08 mm Extra Fine" },
    { id: "0.12mm Fine @BBL A1", label: "0.12 mm Fine" },
    { id: "0.20mm Standard @BBL A1", label: "0.20 mm Standard" },
    { id: "0.24mm Draft @BBL A1", label: "0.24 mm Draft" },
    { id: "Custom", label: "Custom" },
  ]);
  // Two that would read the same keep their full names.
  expect(qualityOptions([{ name: "0.20mm Standard @BBL A1" }, { name: "0.20mm Standard @BBL A1 mini" }])).toEqual([
    { id: "0.20mm Standard @BBL A1", label: "0.20mm Standard @BBL A1" },
    { id: "0.20mm Standard @BBL A1 mini", label: "0.20mm Standard @BBL A1 mini" },
  ]);
});

test("layer heights come from the name", () => {
  expect(layerHeight("0.20mm Standard @BBL X1C")).toBe(0.2);
  expect(layerHeight("0.2mm Fine")).toBe(0.2);
  expect(layerHeight("Custom")).toBeNull();
});

test("a process keeps its name on another machine, else its layer height", () => {
  expect(mapProcess("0.12mm Fine @BBL X1C", A1)).toBe("0.12mm Fine @BBL A1");
  expect(mapProcess("0.20mm Strength @BBL A1", A1)).toBe("0.20mm Strength @BBL A1");
  // No "Balanced Quality" on this machine: the same height, Standard first.
  expect(mapProcess("0.20mm Balanced Quality @BBL X1C", A1)).toBe("0.20mm Standard @BBL A1");
  expect(mapProcess("0.24mm Draft @BBL X1C", A1)).toBe("0.24mm Draft @BBL A1");
  // Nothing of its height, or nothing chosen yet: 0.20 mm Standard.
  expect(mapProcess("0.28mm Extra Draft @BBL X1C", A1)).toBe("0.20mm Standard @BBL A1");
  expect(mapProcess("", A1)).toBe("0.20mm Standard @BBL A1");
  expect(mapProcess("x", [])).toBeNull();
});

const f = (name: string, material: string, specialty = false): FilamentOption => ({ name, material, vendor: "Bambu", specialty });
const LIST = [
  f("Bambu PLA Basic @BBL A1", "PLA"),
  f("Bambu PLA Matte @BBL A1", "PLA"),
  f("Bambu PLA Glow @BBL A1", "PLA", true),
  f("Bambu PETG HF @BBL A1", "PETG"),
  f("Generic PETG @BBL A1", "PETG"),
  f("Generic TPU @BBL A1", "TPU"),
];
const spool = (profile: FilamentOption, slot: number, specialty = false): LoadedSpool => ({
  key: profile.name,
  label: profile.name,
  material: profile.material ?? "",
  color: "#112233",
  nozzle: null,
  profile,
  specialty,
  specialtyReason: specialty ? "PLA Glow" : null,
  places: [
    {
      printer: { id: "a1", name: "A1-1", machine_profile: "Bambu Lab A1", nozzle_diameter: "0.4", plate_type: "" },
      tray: {
        slot,
        unit: 0,
        index: slot,
        material: profile.material ?? null,
        color: "#112233",
        name: null,
        filament_id: null,
        remain: null,
        remain_g: null,
        nozzle_temp_min: null,
        nozzle_temp_max: null,
        nozzle: null,
        specialty,
      },
    },
  ],
});

test("a filament finds its twin, then a spool of its material, then a generic", () => {
  // The same profile for the new machine.
  expect(mapFilament("Bambu PLA Basic @BBL X1C", LIST, [], "Bambu")).toEqual({ name: "Bambu PLA Basic @BBL A1", spool: null });
  // Loaded, the same profile: that spool.
  const basic = spool(LIST[0], 1);
  expect(mapFilament("Bambu PLA Basic @BBL X1C", LIST, [basic], "Bambu")?.spool).toBe(basic);
  // A different PLA loaded: it wins on a machine change (the name isn't this machine's)...
  const matte = spool(LIST[1], 2);
  expect(mapFilament("Bambu PLA Basic @BBL X1C", LIST, [matte], "Bambu")).toEqual({ name: "Bambu PLA Matte @BBL A1", spool: matte });
  // ...but a profile this machine has stays, unless the loaded one is preferred.
  expect(mapFilament("Bambu PLA Basic @BBL A1", LIST, [matte], "Bambu")?.name).toBe("Bambu PLA Basic @BBL A1");
  expect(mapFilament("Bambu PLA Basic @BBL A1", LIST, [matte], "Bambu", true)?.spool).toBe(matte);
  // Another material loaded is never taken.
  expect(mapFilament("Bambu PETG HF @BBL X1C", LIST, [matte], "Bambu")?.name).toBe("Bambu PETG HF @BBL A1");
  // No twin: the material's generic profile.
  expect(mapFilament("Polymaker PETG @BBL X1C", LIST, [], "Bambu")?.name).toBe("Generic PETG @BBL A1");
  // A material this machine has no profile of, or nothing chosen: the maker's basic PLA.
  expect(mapFilament("Bambu PA6-CF @BBL X1C", LIST, [], "Bambu")?.name).toBe("Bambu PLA Basic @BBL A1");
  expect(mapFilament("", LIST, [matte], "Bambu")?.name).toBe("Bambu PLA Basic @BBL A1");
  expect(mapFilament("x", [], [], "Bambu")).toBeNull();
});

test("retargeting never switches an ordinary filament onto a specialty spool", () => {
  const glow = spool(LIST[2], 0, true);
  // Retargeting ordinary PLA Basic when only specialty PLA Glow is loaded: keeps PLA Basic (no spool).
  expect(mapFilament("Bambu PLA Basic @BBL X1C", LIST, [glow], "Bambu", true)).toEqual({
    name: "Bambu PLA Basic @BBL A1",
    spool: null,
  });
  // Retargeting a job that was explicitly sliced for PLA Glow still matches the loaded PLA Glow spool.
  expect(mapFilament("Bambu PLA Glow @BBL X1C", LIST, [glow], "Bambu", true)?.spool).toBe(glow);
});

test("changes are by name, without the machine", () => {
  expect(
    retargetChanges(
      { process: "0.20mm Balanced Quality @BBL X1C", filaments: ["Bambu PLA Basic @BBL X1C", "Bambu PETG HF @BBL X1C"] },
      { process: "0.20mm Standard @BBL A1", filaments: ["Bambu PLA Basic @BBL A1", "Generic PETG @BBL A1"] },
    ),
  ).toEqual([
    { what: "Quality", from: "0.20mm Balanced Quality", to: "0.20mm Standard" },
    { what: "Filament 2", from: "Bambu PETG HF", to: "Generic PETG" },
  ]);
  expect(retargetChanges({ process: "a @X", filaments: ["b @X"] }, { process: "a @Y", filaments: ["c @Y"] })).toEqual([
    { what: "Filament", from: "b", to: "c" },
  ]);
});
