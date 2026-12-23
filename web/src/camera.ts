// Camera preview and viewer helpers (pure functions, unit-tested in web/test/camera.test.ts).

export const CAMERA_PREVIEWS_KEY = "farmslicer.camera.previews";
export const CAMERA_MODAL_LARGE_KEY = "farmslicer.camera.modalLarge";
export const CAMERA_INLINE_WIDE_KEY = "farmslicer.camera.inlineWide";

export const ZOOM_LEVELS = [1, 2, 3] as const;

/** Format a preview frame rate for a compact badge (e.g. "2 fps", "0.5 fps", "0.1 fps"). */
export function formatFps(fps: number): string {
  if (!Number.isFinite(fps) || fps <= 0) return "";
  const clamped = Math.max(0.1, Math.min(fps, 60));
  if (clamped >= 10) return `${Math.round(clamped)} fps`;
  const rounded = Math.round(clamped * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded} fps` : `${rounded.toFixed(1)} fps`;
}

/** Errors that won't resolve by reconnecting a preview in the background. */
export function isPermanentCameraError(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes("no camera") ||
    m.includes("no webcam") ||
    m.includes("switched off") ||
    m.includes("no address") ||
    m.includes("can't show this printer's camera") ||
    m.includes("doesn't list webcams") ||
    m.includes("can't decode") ||
    m.includes("no webcodecs")
  );
}

/**
 * Delay before a failed preview reconnects, or `null` when it should stop
 * retrying automatically (manual retry and opening the live view still work).
 */
export function nextPreviewRetryMs(attempt: number, errorMessage?: string): number | null {
  if (errorMessage && isPermanentCameraError(errorMessage)) return null;
  const step = Math.max(0, Math.floor(attempt));
  return Math.min(60_000, 5_000 * 2 ** Math.min(step, 4));
}

/** Cycle zoom level: 1× → 2× → 3× → 1×. */
export function nextZoom(current: number): number {
  const idx = ZOOM_LEVELS.findIndex((z) => z > current);
  return idx === -1 ? ZOOM_LEVELS[0] : ZOOM_LEVELS[idx];
}

/** Keep a zoomed video's pan offset within the container bounds. */
export function clampPan(
  pan: { x: number; y: number },
  zoom: number,
  width: number,
  height: number,
): { x: number; y: number } {
  if (zoom <= 1 || width <= 0 || height <= 0) return { x: 0, y: 0 };
  const maxX = ((zoom - 1) * width) / 2;
  const maxY = ((zoom - 1) * height) / 2;
  return {
    x: Math.max(-maxX, Math.min(maxX, pan.x)),
    y: Math.max(-maxY, Math.min(maxY, pan.y)),
  };
}

export function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    if (v === "1") return true;
    if (v === "0") return false;
  } catch {
    // Storage disabled or unavailable.
  }
  return fallback;
}

export function writeBoolPref(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // Storage disabled or unavailable.
  }
}
