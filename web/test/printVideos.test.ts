import { expect, test } from "bun:test";
import { formatSize } from "../src/api";
import { coverage, videoLabel, type PrintVideo } from "../src/printVideos";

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
  expect(coverage(recording, print)).toStartWith("Only the last 3h 10m of 4h 49m is left:");
  expect(coverage(recording, { ...print, finished_at: null })).toStartWith("Only the last 3h 10m is left:");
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
