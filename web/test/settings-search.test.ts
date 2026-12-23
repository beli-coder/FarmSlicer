import { describe, expect, test } from "bun:test";
import type { SettingDef } from "../src/components/SettingInput";
import schema from "../src/data/settings-schema.json";
import { inheritedValue } from "../src/settingValue";
import { groupSettings, searchSettings } from "../src/settingsSearch";

const all = schema as SettingDef[];
const keys = (query: string) => searchSettings(all, query).flatMap((g) => g.settings.map((s) => s.key));

describe("searchSettings", () => {
  test("no query: everything, in the schema's order", () => {
    expect(keys("  ")).toEqual(groupSettings(all).flatMap((g) => g.settings.map((s) => s.key)));
    expect(keys("")).toHaveLength(all.length);
  });

  test("labels, keys, and words in any order", () => {
    expect(keys("wall loops")[0]).toBe("wall_loops");
    expect(keys("wall_loops")).toEqual(["wall_loops"]);
    expect(keys("temp bed").sort()).toEqual(keys("bed temp").sort());
    expect(keys("z-hop")[0]).toBe("filament_z_hop");
    expect(keys("Z HOP")[0]).toBe("filament_z_hop");
    // Misspelt in the key, not in the name.
    expect(keys("elefant")).toEqual(["elefant_foot_compensation"]);
  });

  test("a category finds all of it", () => {
    const found = keys("adhesion");
    for (const s of all.filter((x) => x.category === "Adhesion")) expect(found).toContain(s.key);
  });

  test("other slicers' names, best first", () => {
    expect(keys("perimeters")[0]).toBe("wall_loops");
    expect(keys("vase")[0]).toBe("spiral_mode");
    expect(keys("extrusion multiplier")).toEqual(["filament_flow_ratio"]);
    expect(keys("first layer")[0]).toContain("initial_layer");
    expect(keys("pa").slice(0, 2).sort()).toEqual(["enable_pressure_advance", "pressure_advance"]);
  });

  test("choices", () => {
    expect(keys("gyroid")).toEqual(["sparse_infill_pattern"]);
    expect(keys("by object")).toEqual(["print_sequence"]);
  });

  test("short words start a word; every word must be there", () => {
    expect(keys("pa")).not.toContain("xy_hole_compensation");
    expect(keys("wall zzz")).toEqual([]);
  });

  test("the best match's category comes first", () => {
    expect(searchSettings(all, "bed")[0].category).toBe("Temperature");
  });
});

test("the schema's defaults are among its options", () => {
  for (const s of all) {
    expect(typeof s.default).toBe("string");
    if (s.type === "enum") expect(s.options).toContain(s.default);
    if (s.type === "bool" && s.default !== "nil") expect(["0", "1"]).toContain(s.default);
  }
});

describe("inheritedValue", () => {
  test("a filament without its own value takes the printer's", () => {
    const config = { filament_z_hop: ["nil", "nil"], z_hop: ["0.4"], filament_wipe: ["1"], wipe: ["0"] };
    expect(inheritedValue(config, "filament_z_hop")).toBe("0.4");
    expect(inheritedValue(config, "filament_wipe")).toBe("1");
  });

  test("nothing known is empty", () => {
    expect(inheritedValue({ filament_z_hop: "nil" }, "filament_z_hop")).toBe("");
    expect(inheritedValue(null, "wall_loops")).toBe("");
    expect(inheritedValue({ line_width: '["0.42"]' }, "line_width")).toBe("0.42");
  });
});
