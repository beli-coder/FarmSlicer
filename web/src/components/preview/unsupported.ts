// The layers of a G-code file that print over air: where a wall or a bottom
// surface is laid with nothing under it (a part starting in mid-air, a
// ledge, a bridge). Found from the file itself, so supports count, and it
// works for any slicer's file. Pure: web/test/unsupported.test.ts.
//
// How: a map of the plate, one height per cell, holds the top of what's been
// printed there. Each layer's lines are looked up in it before they are
// added to it.

import { GAP, type ParsedGcode } from "./types";

export interface UnsupportedSection {
  /** Layers, 0-based, both included. */
  from: number;
  to: number;
  /** Printed over air (mm of line). */
  length: number;
  /** A whole outline starts with nothing under it: not a ledge or a bridge. */
  floating: boolean;
}

/** Cell size (mm). A line covers its cell and the eight around it. */
const CELL = 0.4;
/**
 * What's this far under a line still carries it (mm): the gap slicers leave
 * between supports and the part.
 */
const GAP_UNDER = 0.35;
/** A layer with less than this over air doesn't count (mm of line). */
const MIN_LENGTH = 5;
/** An outline shorter than this isn't a part starting in mid-air (mm). */
const MIN_OUTLINE = 2;
/** Sections this few layers apart are one. */
const MERGE = 2;

/**
 * The lines looked at: a part's underside and outline. Lines inside a part
 * cross the gaps of its infill all the time.
 */
const OUTSIDE = ["Outer wall", "Overhang wall", "Bridge", "Bottom surface"];
const OUTLINE = ["Outer wall", "Overhang wall"];

export function findUnsupported(parsed: ParsedGcode): UnsupportedSection[] {
  const { extrusions: ex, layers, info } = parsed;
  if (!info.bounds || !layers.count) return [];
  const [x0, y0] = info.bounds.min;
  const [x1, y1] = info.bounds.max;
  // A border of one cell: the neighbours of every point are on the map.
  const cols = Math.floor((x1 - x0) / CELL) + 3;
  const rows = Math.floor((y1 - y0) / CELL) + 3;
  const top = new Float32Array(cols * rows).fill(-Infinity);
  const outside = info.features.map((f) => OUTSIDE.includes(f));
  const outline = info.features.map((f) => OUTLINE.includes(f));
  const p = ex.points;

  /** Every cell-sized step of segment i: its cell, and the length it stands for. */
  const along = (i: number, visit: (cell: number, length: number) => void) => {
    const x = p[i * 3];
    const y = p[i * 3 + 1];
    const dx = p[i * 3 + 3] - x;
    const dy = p[i * 3 + 4] - y;
    const length = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(length / CELL));
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      const col = Math.floor((x + dx * t - x0) / CELL) + 1;
      const row = Math.floor((y + dy * t - y0) / CELL) + 1;
      visit(row * cols + col, length / steps);
    }
  };

  const sections: UnsupportedSection[] = [];
  for (let layer = 0; layer < layers.count; layer++) {
    const start = layers.extrusionStart[layer];
    const end = layers.extrusionStart[layer + 1];
    let length = 0;
    let floating = false;
    // The line being followed, from gap to gap.
    let path = 0;
    let pathInAir = 0;
    let pathIsOutline = true;
    const endPath = () => {
      if (pathIsOutline && path >= MIN_OUTLINE && pathInAir >= path * 0.99) floating = true;
      path = pathInAir = 0;
      pathIsOutline = true;
    };
    for (let i = start; i < end; i++) {
      const feature = ex.feature[i];
      if (feature === GAP) {
        endPath();
        continue;
      }
      if (!outside[feature]) {
        pathIsOutline = false;
        continue;
      }
      if (!outline[feature]) pathIsOutline = false;
      const under = p[i * 3 + 5] - ex.size[i * 2 + 1] / 1000 - GAP_UNDER;
      // Within reach of the plate.
      if (under <= 0) {
        pathIsOutline = false;
        continue;
      }
      along(i, (cell, step) => {
        path += step;
        if (top[cell] < under) {
          length += step;
          pathInAir += step;
        }
      });
    }
    endPath();
    if (length >= MIN_LENGTH || floating) {
      const last = sections[sections.length - 1];
      if (last && layer - last.to <= MERGE) {
        last.to = layer;
        last.length += length;
        last.floating ||= floating;
      } else sections.push({ from: layer, to: layer, length, floating });
    }
    // Now this layer carries the next.
    for (let i = start; i < end; i++) {
      if (ex.feature[i] === GAP) continue;
      const z = p[i * 3 + 5];
      along(i, (cell) => {
        for (let row = -cols; row <= cols; row += cols)
          for (let c = cell + row - 1; c <= cell + row + 1; c++) if (top[c] < z) top[c] = z;
      });
    }
  }
  return sections;
}
