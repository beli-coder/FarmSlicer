// When each move of a G-code file happens: the motion planning a printer
// does, as OrcaSlicer estimates it. Every move speeds up and slows down
// within its acceleration, corners are taken at the speed the axes' jerk
// limits allow, and the planner looks ahead, so a run of short moves can't
// be faster than what follows it lets it.
// Pure: web/test/planner.test.ts.

/** Moves planned together. */
const QUEUE = 256;
const AXES = 4; // X Y Z E

export interface Limits {
  /** Highest speed per axis, mm/s. */
  feed: number[];
  /** Highest acceleration per axis, mm/s². */
  accel: number[];
  /** Speed an axis may change by at once, mm/s. */
  jerk: number[];
}

/** A move's time is known: it ran from `start` for `took` seconds. */
export type Timed = (kind: number, index: number, bucket: number, start: number, took: number) => void;

export class Planner {
  /** Seconds, up to the last move timed. */
  clock = 0;
  readonly limits: Limits = {
    feed: [Infinity, Infinity, Infinity, Infinity],
    accel: [Infinity, Infinity, Infinity, Infinity],
    jerk: [8, 8, Infinity, Infinity],
  };

  private n = 0;
  private distance = new Float64Array(QUEUE);
  private speed = new Float64Array(QUEUE);
  private accel = new Float64Array(QUEUE);
  /** Highest speed to enter the move at, for the corner before it. */
  private corner = new Float64Array(QUEUE);
  private entry = new Float64Array(QUEUE + 1);
  /** Speed it may start or stop at. */
  private safe = new Float64Array(QUEUE);
  private kind = new Uint8Array(QUEUE);
  private bucket = new Uint8Array(QUEUE);
  private index = new Float64Array(QUEUE);
  /** Per-axis direction of the last move (E: filament per mm). */
  private last = new Float64Array(AXES);
  private dir = new Float64Array(AXES);
  /** Calls waiting for the time after so many of the queued moves. */
  private waiting: { after: number; then: (clock: number) => void }[] = [];
  private timed: Timed;

  constructor(timed: Timed) {
    this.timed = timed;
  }

  /** Radius of the arc the next moves follow after its first; 0 = straight moves. */
  curve = 0;

  /** A move of `distance` mm at `feed` mm/s in direction (x, y, z), with `e` mm of filament per mm. */
  move(
    distance: number,
    feed: number,
    x: number,
    y: number,
    z: number,
    e: number,
    accel: number,
    kind: number,
    index: number,
    bucket: number,
  ): void {
    if (this.n === QUEUE) this.settle(QUEUE / 2);
    const { limits, dir, last } = this;
    dir[0] = x;
    dir[1] = y;
    dir[2] = z;
    dir[3] = e;
    let v = feed;
    let a = accel > 0 ? accel : 1500;
    for (let i = 0; i < AXES; i++) {
      const d = Math.abs(dir[i]);
      if (d < 1e-9) continue;
      v = Math.min(v, limits.feed[i] / d);
      a = Math.min(a, limits.accel[i] / d);
    }
    if (!(v > 0)) v = 1;
    let safe = v;
    for (let i = 0; i < AXES; i++) {
      const d = Math.abs(dir[i]);
      if (d * safe > limits.jerk[i]) safe = limits.jerk[i] / d;
    }
    let corner = safe;
    const n = this.n;
    if (this.curve > 0) {
      // Along an arc there's no corner, only the pull to its centre.
      v = Math.min(v, Math.sqrt(a * this.curve));
      corner = n > 0 ? Math.min(v, this.speed[n - 1]) : safe;
    } else if (n > 0) {
      // Both moves at the slower one's speed, then slower until no axis jumps.
      corner = Math.min(v, this.speed[n - 1]);
      let factor = 1;
      for (let i = 0; i < AXES; i++) {
        const jump = Math.abs(dir[i] - last[i]) * corner;
        if (jump * factor > limits.jerk[i]) factor = limits.jerk[i] / jump;
      }
      corner *= factor;
    }
    this.distance[n] = distance;
    this.speed[n] = v;
    this.accel[n] = a;
    this.corner[n] = corner;
    if (n === 0) this.entry[0] = corner;
    this.safe[n] = safe;
    this.kind[n] = kind;
    this.index[n] = index;
    this.bucket[n] = bucket;
    this.n = n + 1;
    last.set(dir);
  }

  /** Call `then` with the time at which everything queued so far is done. */
  whenDone(then: (clock: number) => void): void {
    if (this.n === 0) then(this.clock);
    else this.waiting.push({ after: this.n, then });
  }

  /** The printer stops, and stands still for this long. */
  idle(seconds: number): void {
    this.stop();
    this.clock += seconds;
  }

  /** Everything queued ends in a stop. */
  stop(): void {
    this.settle(this.n);
  }

  /** Time the first `count` queued moves. */
  private settle(count: number): void {
    const { n, entry, corner, accel, distance, speed, waiting } = this;
    if (n === 0) return;
    // Backwards: slow enough for what follows. Then forwards: no faster than it can get.
    let next = this.safe[n - 1];
    entry[n] = next;
    for (let i = n - 1; i > 0; i--) {
      next = Math.min(corner[i], Math.sqrt(next * next + 2 * accel[i] * distance[i]));
      entry[i] = next;
    }
    for (let i = 0; i < n; i++) {
      entry[i + 1] = Math.min(entry[i + 1], Math.sqrt(entry[i] * entry[i] + 2 * accel[i] * distance[i]));
    }
    let w = 0;
    for (let i = 0; i < count; i++) {
      const v = speed[i];
      const a = accel[i];
      const d = distance[i];
      const v0 = Math.min(entry[i], v);
      const v1 = Math.min(entry[i + 1], v);
      const ramps = (2 * v * v - v0 * v0 - v1 * v1) / (2 * a);
      let took: number;
      if (ramps <= d) took = (2 * v - v0 - v1) / a + (d - ramps) / v;
      else {
        const peak = Math.sqrt(a * d + (v0 * v0 + v1 * v1) / 2);
        // A stop that comes too soon to slow down for: at the average speed.
        took = peak < Math.max(v0, v1) ? (2 * d) / Math.max(v0 + v1, 1e-9) : (2 * peak - v0 - v1) / a;
      }
      this.timed(this.kind[i], this.index[i], this.bucket[i], this.clock, took);
      this.clock += took;
      while (w < waiting.length && waiting[w].after <= i + 1) waiting[w++].then(this.clock);
    }
    waiting.splice(0, w);
    for (const m of waiting) m.after -= count;
    const left = n - count;
    if (left > 0) {
      for (const a of [this.distance, this.speed, this.accel, this.corner, this.safe, this.kind, this.bucket, this.index]) a.copyWithin(0, count, n);
      entry[0] = entry[count];
    }
    this.n = left;
  }
}
