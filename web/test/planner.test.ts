// Unit tests of when each move happens (src/components/preview/planner.ts).
import { describe, expect, test } from "bun:test";
import { Planner } from "../src/components/preview/planner";

/** A planner with these limits, and what it timed. */
function plan(accel = 1000, jerk = 10) {
  const took: number[] = [];
  const planner = new Planner((_kind, index, _bucket, _start, t) => (took[index] = t));
  planner.limits.jerk.fill(jerk, 0, 2);
  let n = 0;
  const go = (distance: number, feed: number, x: number, y: number) => planner.move(distance, feed, x, y, 0, 0, accel, 0, n++, 0);
  return { planner, took, go };
}

// From 10 to 100 mm/s and back at 1000 mm/s²: 0.09 s each way, over 4.95 mm.
const RAMPS = 0.18;
const cruise = (distance: number) => (distance - 9.9) / 100;

describe("Planner", () => {
  test("a move speeds up and slows down", () => {
    const { planner, go } = plan();
    go(100, 100, 1, 0);
    planner.stop();
    expect(planner.clock).toBeCloseTo(RAMPS + cruise(100), 6);
  });

  test("a short move never gets to its speed", () => {
    const { planner, go } = plan();
    go(1, 1000, 1, 0);
    planner.stop();
    expect(planner.clock).toBeCloseTo((2 * (Math.sqrt(1000 + 100) - 10)) / 1000, 6);
  });

  test("straight on doesn't slow down, a corner does", () => {
    const straight = plan();
    straight.go(50, 100, 1, 0);
    straight.go(50, 100, 1, 0);
    straight.planner.stop();
    expect(straight.planner.clock).toBeCloseTo(RAMPS + cruise(100), 6);
    const corner = plan();
    corner.go(50, 100, 1, 0);
    corner.go(50, 100, 0, 1);
    corner.planner.stop();
    expect(corner.planner.clock).toBeCloseTo(2 * (RAMPS + cruise(50)), 6);
  });

  test("it looks ahead: many short moves slow down in time for the stop", () => {
    const { planner, took, go } = plan();
    for (let i = 0; i < 1000; i++) go(0.1, 100, 1, 0);
    planner.stop();
    expect(took.length).toBe(1000);
    expect(planner.clock).toBeCloseTo(RAMPS + cruise(100), 2);
    expect(took[999]).toBeGreaterThan(took[500] * 4);
  });

  test("an arc is as fast as its radius allows, not a chain of corners", () => {
    const { planner, go } = plan(1000, 1);
    const r = 10;
    const steps = 100;
    for (let i = 0; i < steps; i++) {
      planner.curve = i > 0 ? r : 0;
      const a = (i * 2 * Math.PI) / steps;
      go((2 * Math.PI * r) / steps, 500, -Math.sin(a), Math.cos(a));
    }
    planner.stop();
    const ideal = (2 * Math.PI * r) / Math.sqrt(1000 * r);
    expect(planner.clock).toBeGreaterThan(ideal);
    expect(planner.clock).toBeLessThan(ideal + 0.15);
  });

  test("standing still counts, and marks get the time they're reached", () => {
    const { planner, go } = plan();
    const marks: number[] = [];
    planner.whenDone((t) => marks.push(t));
    go(100, 100, 1, 0);
    planner.whenDone((t) => marks.push(t));
    go(100, 100, 1, 0);
    planner.idle(5);
    planner.whenDone((t) => marks.push(t));
    expect(marks[0]).toBe(0);
    expect(marks[1]).toBeGreaterThan(0.9);
    expect(marks[1]).toBeLessThan(1.2);
    expect(marks[2]).toBeCloseTo(planner.clock, 9);
    expect(planner.clock).toBeCloseTo(5 + RAMPS + cruise(200), 6);
  });
});
