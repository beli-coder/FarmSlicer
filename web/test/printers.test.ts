// Printer helpers (src/printers.ts): `bun test` in web/.
import { expect, test } from "bun:test";
import {
  hmsCode,
  hmsHelpUrl,
  sameMaterial,
  trayLayout,
  trayPosition,
  withPickedTrays,
  type PrinterStatus,
  type Tray,
} from "../src/printers";

test("HMS codes as Bambu writes them, and their help link", () => {
  const h = { attr: 0x07002000, code: 0x00020001 };
  expect(hmsCode(h)).toBe("0700_2000_0002_0001");
  expect(hmsHelpUrl(h)).toBe("https://e.bambulab.com/index.php?e=0700200000020001&s=device_hms&lang=en");
  // Attrs above 0x7FFFFFFF arrive as negative numbers from some printers.
  expect(hmsHelpUrl({ attr: -1, code: 1 })).toBe("https://e.bambulab.com/index.php?e=FFFFFFFF00000001&s=device_hms&lang=en");
});

const tray = (slot: number, unit: number | null, index: number, material: string | null, nozzle: number | null = null): Tray => ({
  slot,
  unit,
  index,
  material,
  color: null,
  name: null,
  filament_id: null,
  remain: null,
  remain_g: null,
  nozzle_temp_min: null,
  nozzle_temp_max: null,
  nozzle,
});

test("trays laid out as the printer holds them: AMS units, AMS HT, then external spools", () => {
  const status = {
    ams: [
      { id: 128, humidity: null, nozzle: 2, trays: [tray(128, 128, 0, "PETG", 2)] },
      { id: 0, humidity: 3, nozzle: 1, trays: [tray(1, 0, 1, null, 1), tray(0, 0, 0, "PLA", 1)] },
    ],
    external: [tray(255, null, 0, "TPU", 2), tray(254, null, 0, null, 1)],
  } as unknown as PrinterStatus;
  const groups = trayLayout(status);
  expect(groups.map((g) => [g.label, g.nozzle, g.trays.map((t) => t.slot)])).toEqual([
    ["AMS 1", 1, [0, 1]],
    ["AMS HT 1", 2, [128]],
    ["External", 1, [254]],
    ["External", 2, [255]],
  ]);
  expect(groups.flatMap((g) => g.trays.map(trayPosition))).toEqual(["1", "2", "", "", ""]);
  expect(trayLayout(null)).toEqual([]);
});

test("materials match regardless of case; empty trays match nothing", () => {
  expect(sameMaterial(tray(0, 0, 0, "pla"), "PLA ")).toBe(true);
  expect(sameMaterial(tray(0, 0, 0, "PLA-CF"), "PLA")).toBe(false);
  expect(sameMaterial(tray(0, 0, 0, null), "")).toBe(false);
});

test("picked trays replace the suggestion only while still loaded", () => {
  const trays = [0, 1, 254].map((slot) => ({ slot }) as Tray);
  // Filament 1 picked from tray 1, filament 2 not picked, filament 3 from a tray since emptied.
  expect(withPickedTrays([0, 0, 1], [1, null, 3], trays)).toEqual([1, 0, 1]);
  expect(withPickedTrays([0, 1], [], trays)).toEqual([0, 1]);
});
