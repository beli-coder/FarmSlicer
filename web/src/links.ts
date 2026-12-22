// Paths to the sliced views, so every page links the same way.

/**
 * A job's G-code preview: `/jobs/:id`, at a plate and a layer when given
 * (both 1-based, as the UI shows them).
 */
export function previewPath(jobId: string, plate?: number | null, layer?: number | null): string {
  const q = new URLSearchParams();
  if (plate != null && plate > 0) q.set("plate", String(plate));
  if (layer != null && layer > 0) q.set("layer", String(layer));
  const s = q.toString();
  return `/jobs/${encodeURIComponent(jobId)}${s ? `?${s}` : ""}`;
}

/** What of a print is on screen: its video, its layers (the G-code preview), or both. */
export type WatchView = "video" | "both" | "layers";

/**
 * A print's page: its plate's preview, following the printer while it prints;
 * `view`: what it opens on, instead of what the page would pick.
 */
export function printPath(printId: string, view?: WatchView): string {
  return `/prints/${encodeURIComponent(printId)}${view ? `?view=${view}` : ""}`;
}

/** A view named in a link or remembered, else null. */
export function watchView(raw: string | null): WatchView | null {
  return raw === "video" || raw === "both" || raw === "layers" ? raw : null;
}

/** A positive whole number from a query parameter, else null. */
export function positiveParam(raw: string | null): number | null {
  const n = Number(raw);
  return raw && Number.isInteger(n) && n > 0 ? n : null;
}
