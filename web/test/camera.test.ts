import { describe, expect, test } from "bun:test";
import { clampPan, formatFps, isPermanentCameraError, nextPreviewRetryMs, nextZoom } from "../src/camera";

describe("formatFps", () => {
  test("formats integer and fractional rates cleanly", () => {
    expect(formatFps(2)).toBe("2 fps");
    expect(formatFps(1)).toBe("1 fps");
    expect(formatFps(1.5)).toBe("1.5 fps");
    expect(formatFps(0.5)).toBe("0.5 fps");
    expect(formatFps(0.1)).toBe("0.1 fps");
    expect(formatFps(0.04)).toBe("0.1 fps");
    expect(formatFps(15.2)).toBe("15 fps");
    expect(formatFps(0)).toBe("");
    expect(formatFps(Number.NaN)).toBe("");
  });
});

describe("preview retry backoff", () => {
  test("backs off exponentially up to 60s on transient errors", () => {
    expect(nextPreviewRetryMs(0, "connecting timed out")).toBe(5_000);
    expect(nextPreviewRetryMs(1, "camera stream ended")).toBe(10_000);
    expect(nextPreviewRetryMs(2)).toBe(20_000);
    expect(nextPreviewRetryMs(3)).toBe(40_000);
    expect(nextPreviewRetryMs(4)).toBe(60_000);
    expect(nextPreviewRetryMs(10)).toBe(60_000);
  });

  test("stops auto-retrying permanent configuration or codec errors", () => {
    expect(isPermanentCameraError("OctoPrint has no webcam set up")).toBe(true);
    expect(isPermanentCameraError("OctoPrint's webcam is switched off")).toBe(true);
    expect(isPermanentCameraError("PrusaLink has no camera")).toBe(true);
    expect(isPermanentCameraError("This browser can't decode avc1.640028.")).toBe(true);
    expect(nextPreviewRetryMs(0, "OctoPrint has no webcam set up")).toBeNull();
    expect(nextPreviewRetryMs(0, "the camera didn't answer (is LAN liveview on?)")).toBe(5_000);
  });
});

describe("zoom and pan", () => {
  test("cycles through zoom steps", () => {
    expect(nextZoom(1)).toBe(2);
    expect(nextZoom(2)).toBe(3);
    expect(nextZoom(3)).toBe(1);
  });

  test("clamps pan within zoomed viewport bounds", () => {
    expect(clampPan({ x: 50, y: -30 }, 1, 800, 450)).toEqual({ x: 0, y: 0 });
    expect(clampPan({ x: 500, y: -500 }, 2, 800, 450)).toEqual({ x: 400, y: -225 });
    expect(clampPan({ x: 120, y: -80 }, 2, 800, 450)).toEqual({ x: 120, y: -80 });
    expect(clampPan({ x: 900, y: 900 }, 3, 800, 450)).toEqual({ x: 800, y: 450 });
  });
});
