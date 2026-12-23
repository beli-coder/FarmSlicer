// Reading a job's stored config and package for its G-code preview
// (pages/Job.tsx, pages/Print.tsx).

import type { BedShape } from "./components/ModelViewer";
import type { Plate } from "./printers";

/** A JSON object column, or null. */
export function parseObject(raw: string | null | undefined): Record<string, unknown> | null {
  try {
    const v = JSON.parse(raw ?? "null");
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** The bed from the job's config: `printable_area` ("0x0", ...) and `printable_height`. */
export function bedFromConfig(config: Record<string, unknown> | null): BedShape | null {
  if (!config) return null;
  const raw = config.printable_area;
  const points = (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [])
    .map((p) => String(p).split("x").map(Number))
    .filter((p): p is [number, number] => p.length === 2 && p.every(Number.isFinite));
  if (points.length < 3) return null;
  const height = Number(Array.isArray(config.printable_height) ? config.printable_height[0] : config.printable_height);
  return { area: points, height: Number.isFinite(height) && height > 0 ? height : 0 };
}

/** The package's plates. */
export function packagePlates(packageJson: string | null | undefined): Plate[] {
  const plates = parseObject(packageJson)?.plates;
  return Array.isArray(plates) ? (plates as Plate[]) : [];
}

/** What jobColors reads of a job (`GET /api/jobs/{id}`). */
export interface ColoredJob {
  config_json: string | null;
  overrides_json: string | null;
  source: string;
  /** What it was sliced from, when known. */
  inputs: { filaments: string[]; colours?: string[] } | null;
}

const hexColor = (v: unknown): string | null => (typeof v === "string" && /^#[0-9a-f]{6}/i.test(v) ? v.slice(0, 7).toLowerCase() : null);
const slot = (list: unknown, i: number) => hexColor(Array.isArray(list) ? list[i] : i === 0 ? list : null);

/**
 * A job's real filament colours by slot, for the preview: null where nobody
 * said. Its G-code and package always name a colour, but for a filament
 * without one that's a placeholder (libslic3r's orange, or the grey and white
 * cxx/slice_core.cpp gives several filaments): the spool is picked when it's
 * sent. So: the job's own colours, an override, then the profile's colour. An
 * uploaded file's colours are its own.
 */
export function jobColors(job: ColoredJob, plate: Plate | null | undefined): (string | null)[] {
  const { inputs } = job;
  if (job.source === "upload" || !inputs) {
    const filaments = plate?.filaments ?? [];
    const count = Math.max(0, ...filaments.map((f) => f.id));
    return Array.from({ length: count }, (_, i) => hexColor(filaments.find((f) => f.id === i + 1)?.color));
  }
  const profile = parseObject(job.config_json)?.default_filament_colour;
  const override = parseObject(job.overrides_json)?.filament_colour;
  return inputs.filaments.map((_, i) => slot(inputs.colours, i) ?? slot(override, i) ?? slot(profile, i));
}

/** A print's: the spools it was sent to (`filament_colors`), else the job's. */
export function printColors(sent: string | null | undefined, job: (string | null)[]): (string | null)[] {
  const spools: unknown[] = sent ? JSON.parse(sent) : [];
  return Array.from({ length: Math.max(job.length, spools.length) }, (_, i) => slot(spools, i) ?? job[i] ?? null);
}
