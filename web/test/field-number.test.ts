import { describe, expect, test } from "bun:test";
import { clampNumber, shownNumber } from "../src/fieldNumber";

describe("shownNumber", () => {
  test("a typed value stays as typed, up to 4 decimals", () => {
    expect(shownNumber(128, 2)).toBe(128);
    expect(shownNumber(12.345, 2)).toBe(12.345);
    expect(shownNumber(33.3333, 1)).toBe(33.3333);
  });
  test("survives the sums a position goes through", () => {
    expect(shownNumber(0.1 + 0.2, 2)).toBe(0.3);
    expect(shownNumber(12.345 - 128 + 128, 2)).toBe(12.345);
  });
  test("anything else is rounded", () => {
    expect(shownNumber(128.00347219, 2)).toBe(128);
    expect(shownNumber(100 / 3, 1)).toBe(33.3);
    expect(shownNumber(20.000001, 1)).toBe(20);
  });
  test("never minus zero", () => {
    expect(Object.is(shownNumber(-0.00000001, 2), 0)).toBe(true);
    expect(Object.is(shownNumber(-0.00312345, 2), 0)).toBe(true);
  });
  test("no number stays none", () => {
    expect(shownNumber(NaN, 2)).toBeNaN();
  });
});

test("clampNumber: either end can be open", () => {
  expect(clampNumber(5)).toBe(5);
  expect(clampNumber(-5, 0)).toBe(0);
  expect(clampNumber(95, -90, 90)).toBe(90);
});
