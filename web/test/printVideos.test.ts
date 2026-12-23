import { describe, expect, test } from "bun:test";
import { formatSize } from "../src/api";
import {
  clockAt,
  coverage,
  landing,
  playTime,
  recordingTimeline,
  secondsAt,
  step,
  time,
  videoLabel,
  type PrintVideo,
  type Timeline,
  placesAround,
  riskyPlaces,
} from "../src/printVideos";

const recording: PrintVideo = {
  key: "recording",
  kind: "recording",
  playable: true,
  bytes: 10_100_000_000,
  files: 41,
  starts_at: "2026-12-17 05:38:01",
  ends_at: "2026-12-17 08:48:35",
  url: "/api/prints/p/videos/recording?v=1",
};
const timelapse: PrintVideo = { ...recording, key: "timelapse", kind: "timelapse", starts_at: null, ends_at: null };

test("a recording says what the printer no longer has", () => {
  const print = { started_at: "2026-12-17 03:58:28", finished_at: "2026-12-17 08:48:19" };
  expect(coverage(recording, print)).toStartWith("Only the last 3h 10m of this 4h 49m print is left.");
  expect(coverage(recording, { ...print, finished_at: null })).toStartWith("Only the last 3h 10m is left.");
});

test("a whole recording doesn't", () => {
  const print = { started_at: "2026-12-17 05:34:00", finished_at: "2026-12-17 08:48:19" };
  expect(coverage(recording, print)).not.toContain("left");
  expect(coverage(timelapse, print)).toBe("");
});

test("names", () => {
  expect(videoLabel(recording, [recording, timelapse])).toBe("Full recording");
  expect(videoLabel(timelapse, [recording, timelapse])).toBe("Timelapse");
  const second = { ...recording, key: "b.avi" };
  expect(videoLabel(second, [recording, second])).toBe("Recording 2");
});

test("sizes go up to gigabytes", () => {
  expect(formatSize(8_900_000)).toBe("8.5 MB");
  expect(formatSize(10_100_000_000)).toBe("9.4 GB");
});

// -- The player's time bar ---------------------------------------------------

const t0 = time("2026-12-17 05:38:01");
/** An hour in, with the last 5 minutes not saved yet. */
const bar: Timeline = { from: t0, saved: t0 + 3300, to: t0 + 3600 };

test("a recording's bar ends now while the print runs", () => {
  const end = time("2026-12-17 08:48:35");
  expect(recordingTimeline(recording, null)).toEqual({ from: t0, saved: end, to: end });
  expect(recordingTimeline(recording, end + 200)).toEqual({ from: t0, saved: end, to: end + 200 });
  // A clock that's behind doesn't cut off what's there.
  expect(recordingTimeline(recording, end - 999)?.to).toBe(end);
  expect(recordingTimeline(timelapse, null)).toBeNull();
});

test("a click lands on something that can be shown", () => {
  expect(landing(t0 + 600, bar, true)).toBe(t0 + 600);
  expect(landing(t0 - 50, bar, true)).toBe(t0);
  expect(landing(t0 + 3600, bar, true)).toBe("live");
  // Nothing is saved there yet: the nearer end.
  expect(landing(t0 + 3350, bar, true)).toBe(t0 + 3290);
  expect(landing(t0 + 3500, bar, true)).toBe("live");
  // On a long bar the last pixels are live, saved or not.
  const long = { from: 0, saved: 35_940, to: 36_000 };
  expect(landing(35_700, long, true)).toBe("live");
  expect(landing(t0 + 9999, { ...bar, to: bar.saved }, false)).toBe(bar.saved);
});

test("keys leave the live view and come back to it", () => {
  expect(step("live", -10, bar, true)).toBe(t0 + 3290);
  expect(step("live", 10, bar, true)).toBe("live");
  expect(step("live", -Infinity, bar, true)).toBe(t0);
  expect(step(t0 + 3295, 10, bar, true)).toBe("live");
  expect(step(t0 + 5, -10, bar, true)).toBe(t0);
  expect(step(t0 + 5, Infinity, bar, false)).toBe(bar.saved);
});

test("times in the video and on the bar", () => {
  expect(clockAt(1650, 3300, bar)).toBe(t0 + 1650);
  // A file a little shorter than the bar isn't stretched: it ends with it.
  expect(clockAt(3290, 3290, bar)).toBe(bar.saved);
  expect(clockAt(1000, 3290, bar)).toBe(t0 + 1010);
  expect(secondsAt(t0 + 1010, 3290, bar)).toBe(1000);
  expect(secondsAt(bar.saved, 3290, bar)).toBe(3290);
  expect(secondsAt(t0 - 5, 3290, bar)).toBe(0);
  expect(clockAt(0, 0, bar)).toBe(t0);
  expect([playTime(65), playTime(7389), playTime(0)]).toEqual(["1:05", "2:03:09", "0:00"]);
});

describe("places printed over air", () => {
  const t = { from: 1000, saved: 2000, to: 2000 };
  const layers: [number, number][] = [
    [1, 900],
    [2, 1002],
    [3, 1100],
    [5, 1300],
    [6, 1400],
    [7, 2100],
  ];
  const section = (from: number, to = from, floating = false) => ({ from, to, floating, length: 10 });

  test("a little before the layer, until the one after", () => {
    expect(riskyPlaces([section(2)], layers, t)).toEqual([{ at: 1095, until: 1300, name: "layer 3", label: "layer 3" }]);
    expect(riskyPlaces([section(4, 5, true)], layers, t)).toEqual([
      { at: 1295, until: 2000, name: "layers 5 to 6", label: "layers 5 to 6, starting in mid-air" },
    ]);
  });
  test("not before the recording", () => {
    expect(riskyPlaces([section(1)], layers, t)[0].at).toBe(1000);
  });
  test("a layer the printer didn't report: the next", () => {
    expect(riskyPlaces([section(3)], layers, t)[0].at).toBe(1295);
  });
  test("nothing for what wasn't recorded or noted", () => {
    expect(riskyPlaces([section(0), section(6), section(9)], layers, t)).toEqual([]);
    expect(riskyPlaces([section(2)], [], t)).toEqual([]);
  });
  test("around a time", () => {
    const [a, b] = riskyPlaces([section(2), section(4)], layers, t);
    expect(placesAround([a, b], 1050)).toEqual({ previous: null, current: null, next: a });
    expect(placesAround([a, b], a.at)).toEqual({ previous: null, current: a, next: b });
    expect(placesAround([a, b], a.at + 60)).toEqual({ previous: a, current: a, next: b });
    expect(placesAround([a, b], b.at)).toEqual({ previous: a, current: b, next: null });
    expect(placesAround([a, b], -Infinity)).toEqual({ previous: null, current: null, next: a });
  });
});
