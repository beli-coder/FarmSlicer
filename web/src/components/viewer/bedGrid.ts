// The bed's 10 and 50 mm grid, clipped to its outline.

import * as THREE from "three";
import type { SceneBed } from "./part";

const GRID_MINOR = 10;
const GRID_MAJOR = 50;

/** Where the line x = c (or y = c) crosses the bed outline: [from, to] or null. */
function clip(polygon: THREE.Vector2[], c: number, vertical: boolean): [number, number] | null {
  const hits: number[] = [];
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = vertical ? polygon[i] : new THREE.Vector2(polygon[i].y, polygon[i].x);
    const b = vertical ? polygon[j] : new THREE.Vector2(polygon[j].y, polygon[j].x);
    if (a.x === b.x || (c - a.x) * (c - b.x) > 0) continue;
    hits.push(a.y + ((c - a.x) / (b.x - a.x)) * (b.y - a.y));
  }
  if (hits.length < 2) return null;
  return [Math.min(...hits), Math.max(...hits)];
}

/** The bed's grid as line segments: round slicer coordinates (scene =
 *  slicer - centre), clipped to the outline. */
export function bedGrid(bed: SceneBed): { minor: THREE.Vector3[]; major: THREE.Vector3[] } {
  const minor: THREE.Vector3[] = [];
  const major: THREE.Vector3[] = [];
  for (const vertical of [true, false]) {
    const lo = vertical ? bed.min.x : bed.min.y;
    const hi = vertical ? bed.max.x : bed.max.y;
    const shift = vertical ? bed.center.x : bed.center.y;
    for (let s = Math.ceil((lo + shift) / GRID_MINOR) * GRID_MINOR; s <= hi + shift; s += GRID_MINOR) {
      const c = s - shift;
      const span = clip(bed.polygon, c, vertical);
      if (!span) continue;
      const list = s % GRID_MAJOR === 0 ? major : minor;
      list.push(
        vertical ? new THREE.Vector3(c, span[0], 0) : new THREE.Vector3(span[0], c, 0),
        vertical ? new THREE.Vector3(c, span[1], 0) : new THREE.Vector3(span[1], c, 0),
      );
    }
  }
  return { minor, major };
}
