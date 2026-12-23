// Where a print was in its G-code at some time in the past, for showing the
// render of what a recording shows. Pure: web/test/preview-past.test.ts.
//
// The server notes when each layer began (src/db/layers.rs), which makes the
// layer exact; between two notes our own times for its moves are stretched to fit.
// A print from before that has only its start and end, so it's an estimate.

import { layerSeconds, momentAt, type MomentInFile } from "./live";
import type { ParsedGcode } from "./types";

/** What's known of a print's course. Times are Unix seconds. */
export interface PrintCourse {
  started: number | null;
  /** When it ended, and how much of it was printed then (0-1). */
  ended: { at: number; part: number } | null;
  /** The printer's layer (1-based) and when it began, in order. */
  layers: [number, number][];
}

export interface PastPosition extends MomentInFile {
  /** Layer index in the parsed file (0-based). */
  layer: number;
  /** The printer reported this layer then; otherwise it's an estimate. */
  exact: boolean;
}

/** A moment, and the file's seconds printed by then. */
interface Mark {
  at: number;
  done: number;
  noted: boolean;
}

/** Seconds from the file's first layer to each layer's start, and its end. */
function layerStarts(parsed: ParsedGcode): Float64Array {
  const { count } = parsed.layers;
  const out = new Float64Array(count + 1);
  for (let i = 0; i < count; i++) out[i + 1] = out[i] + layerSeconds(parsed.layers, i);
  return out;
}

export function pastPosition(parsed: ParsedGcode, at: number, course: PrintCourse): PastPosition | null {
  const { count } = parsed.layers;
  if (count === 0) return null;
  const starts = layerStarts(parsed);
  const total = starts[count];

  const marks: Mark[] = [];
  const add = (m: Mark) => {
    const last = marks.at(-1);
    if (!last || (m.at > last.at && m.done > last.done)) marks.push(m);
  };
  for (const [n, t] of course.layers) {
    if (n < 1 || n > count) continue;
    // Some printers are on layer 1 from the start of their start sequence:
    // the layer's own moves come last.
    if (n === 2 && marks.length === 1 && marks[0].done === 0) marks[0].at = Math.max(marks[0].at, t - starts[1]);
    add({ at: t, done: starts[n - 1], noted: true });
  }
  // The print's start sequence comes before its first layer.
  if (course.started !== null) {
    const first = { at: course.started + parsed.info.prepareTime, done: 0, noted: false };
    if (!marks[0] || (first.at < marks[0].at && marks[0].done > 0)) marks.unshift(first);
  }
  const { ended } = course;
  if (ended) add({ at: ended.at, done: Math.min(1, Math.max(0, ended.part)) * total, noted: false });
  if (!marks[0]) return null;

  const place = (done: number, exact: boolean): PastPosition => {
    let layer = 0;
    while (layer < count - 1 && starts[layer + 1] <= done) layer++;
    const part = (done - starts[layer]) / (starts[layer + 1] - starts[layer]);
    return { layer, ...momentAt(parsed, layer, part), exact };
  };

  if (at <= marks[0].at) return place(0, marks[0].noted && marks[0].done === 0);
  const next = marks.findIndex((m) => m.at > at);
  if (next === -1) {
    // After the last thing known: at the file's own pace, but not past the
    // layer the printer was on, as it hasn't reported another.
    const last = marks[marks.length - 1];
    if (!last.noted) return place(ended ? last.done : Math.min(total, last.done + at - last.at), false);
    const layer = starts.indexOf(last.done);
    const room = starts[layer + 1] - last.done;
    return place(last.done + Math.min(room * 0.99, at - last.at), true);
  }
  const [a, b] = [marks[next - 1], marks[next]];
  const done = a.done + ((at - a.at) / (b.at - a.at)) * (b.done - a.done);
  // Layers the printer went through between two of its reports are a guess.
  const oneLayer = starts.indexOf(b.done) - starts.indexOf(a.done) === 1;
  return place(Math.min(done, total), a.noted && b.noted && oneLayer);
}

/** A timelapse has a picture per layer, taken as the layer ends. */
export function timelapsePosition(parsed: ParsedGcode, part: number): PastPosition | null {
  const { count, extrusionStart } = parsed.layers;
  if (count === 0) return null;
  const layer = Math.min(count - 1, Math.max(0, Math.floor(part * count)));
  return { layer, upTo: extrusionStart[layer + 1], nozzle: null, exact: true };
}
