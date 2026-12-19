// Numbers in profile settings (src/settingValue.ts): `bun test` in web/.
import { expect, test } from "bun:test";
import { sameValue, settingNumber, settingValue, stepFor } from "../src/settingValue";

const width = { type: "float", unit: "mm", min: 0.1, max: 2, step: 0.01 };
const accel = { type: "float", unit: "mm/s²", min: 0, max: 50000, step: 100 };
const infill = { type: "percent", min: 0, max: 100, step: 5 };

test("numbers stay within the limits and keep their unit", () => {
  expect(settingValue(width, "0.42", 0.45)).toBe("0.45");
  expect(settingValue(width, "0.42", 9)).toBe("2");
  expect(settingValue(infill, "15%", 20)).toBe("20%");
  expect(settingValue(infill, "15%", 140)).toBe("100%");
});

test("a share of another setting stays a share", () => {
  expect(settingValue(width, "105%", 110)).toBe("110%");
  expect(settingValue(accel, "50%", 60)).toBe("60%");
  // Only a length could be this small.
  expect(settingValue(width, "105%", 0.42)).toBe("0.42");
});

test("the arrows use the setting's step, or a finer one for values off it", () => {
  expect(stepFor({ type: "float", min: 0.04, max: 0.6, step: 0.04 }, 0.2)).toBe(0.04);
  expect(stepFor({ type: "float", min: 0.04, max: 0.6, step: 0.04 }, 0.15)).toBe(0.01);
  expect(stepFor({ type: "float", min: 5, max: 600, step: 5 }, 37)).toBe(1);
  expect(stepFor(infill, NaN)).toBe(5);
});

test("reading and comparing values", () => {
  expect(settingNumber("15%")).toBe(15);
  expect(settingNumber("")).toBeNaN();
  expect(sameValue("0.20", "0.2")).toBe(true);
  expect(sameValue("20%", "20")).toBe(false);
  expect(sameValue("grid", "gyroid")).toBe(false);
});
