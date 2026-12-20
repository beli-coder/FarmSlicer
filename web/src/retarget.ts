// Moving a job's settings to another printer (plans/slice-print-flow.md,
// A4): profiles are per machine ("0.20mm Standard @BBL X1C" has an
// "@BBL A1" twin), so the quality and each filament are matched by name
// without the machine, by layer height and by material, and a filament
// the target has loaded wins where its material matches. Pure; the Slice
// page applies it whenever the machine changes, and to re-targets.

import { filamentDisplayName, materialType, pickDefaultFilament, trayMaterialOf, type LoadedSpool } from "./filaments";
import type { FilamentOption } from "./supports";

/** A profile's name without its machine: "0.20mm Standard @BBL X1C" → "0.20mm Standard". */
export const profileStem = filamentDisplayName;

const norm = (s: string) => s.trim().toUpperCase();

/** A process's layer height from its name ("0.20mm Standard" → 0.2). */
export function layerHeight(name: string): number | null {
  const m = /^\s*(\d*\.?\d+)\s*mm\b/i.exec(name);
  return m ? Number(m[1]) : null;
}

/** A process as people read it: "0.20mm Standard @BBL X1C" → "0.20 mm Standard". */
export const qualityLabel = (name: string) => profileStem(name).replace(/^(\d*\.?\d+)\s*mm\b/i, "$1 mm");

/**
 * A machine's processes to choose from: finest layers first, each by its
 * `qualityLabel`, or by its full name where two would read the same.
 */
export function qualityOptions(list: { name: string }[]): { id: string; label: string }[] {
  const labels = list.map((p) => qualityLabel(p.name));
  return list
    .map((p, i) => ({
      id: p.name,
      label: labels.filter((l) => l === labels[i]).length > 1 ? p.name : labels[i],
      height: layerHeight(p.name) ?? Infinity,
    }))
    .sort((a, b) => a.height - b.height)
    .map(({ id, label }) => ({ id, label }));
}

/**
 * The process on another machine that prints like `current`: the same
 * one, else the one of the same name ("0.20mm Standard"), else one of the
 * same layer height (Standard first), else 0.20 mm Standard. Null when
 * the machine has none.
 */
export function mapProcess(current: string, list: { name: string }[]): string | null {
  if (list.length === 0) return null;
  if (list.some((p) => p.name === current)) return current;
  const stem = profileStem(current);
  const same = list.find((p) => profileStem(p.name) === stem);
  if (same) return same.name;
  const standard = (l: { name: string }[]) => l.find((p) => /\bStandard\b/.test(p.name)) ?? l[0];
  const of = (h: number) => list.filter((p) => layerHeight(p.name) === h);
  const byLayer = of(layerHeight(current) ?? 0.2);
  if (byLayer.length) return standard(byLayer).name;
  const usual = of(0.2);
  return standard(usual.length ? usual : list).name;
}

export interface FilamentMatch {
  name: string;
  /** The loaded spool it prints from, when one matched. */
  spool: LoadedSpool | null;
}

/**
 * The filament on another machine (or from the target's loaded spools)
 * for `current`. A loaded spool of the same profile comes first; then,
 * unless `preferLoaded`, the same profile kept; then a loaded spool of the
 * same material; then the profile of the same name for this machine; then
 * that material's generic one, else the maker's own of it; else the
 * maker's basic PLA. Null when the machine has no filaments.
 */
export function mapFilament(
  current: string,
  list: FilamentOption[],
  loaded: LoadedSpool[],
  maker: string,
  preferLoaded = false,
): FilamentMatch | null {
  if (list.length === 0) return null;
  const stem = norm(profileStem(current));
  const exact = list.find((f) => f.name === current);
  const sameName = exact ?? (stem ? list.find((f) => norm(profileStem(f.name)) === stem) : undefined);
  const material = sameName ? trayMaterialOf(sameName) : current ? materialType(current).toUpperCase() : "";
  const wantSpecialty = !!sameName?.specialty;
  const ofMaterial = loaded.filter(
    (s) =>
      material !== "" &&
      s.profile &&
      list.some((f) => f.name === s.profile!.name) &&
      (norm(s.material) === material || trayMaterialOf(s.profile) === material),
  );
  // A loaded spool of the exact same profile (including when the job itself
  // explicitly used a specialty preset like PLA Glow).
  const sameSpool = ofMaterial.find((s) => norm(profileStem(s.profile!.name)) === stem && (wantSpecialty || !s.specialty));
  if (sameSpool) return { name: sameSpool.profile!.name, spool: sameSpool };
  if (exact && !preferLoaded) return { name: exact.name, spool: null };
  // Automatic material-only fallback NEVER switches an ordinary job onto a specialty spool.
  const fallbackSpool = ofMaterial.find((s) => !s.specialty);
  if (fallbackSpool) return { name: fallbackSpool.profile!.name, spool: fallbackSpool };
  if (sameName) return { name: sameName.name, spool: null };
  const pool = material ? list.filter((f) => trayMaterialOf(f) === material) : [];
  const fallback =
    pool.find((f) => f.name.startsWith("Generic")) ??
    pickDefaultFilament(pool, maker) ??
    pickDefaultFilament(
      list.filter((f) => materialType(f.name) === "PLA"),
      maker,
    ) ??
    list[0];
  return { name: fallback.name, spool: null };
}

/** One thing a re-target changed, for the Slice page to say. */
export interface RetargetChange {
  what: string;
  from: string;
  to: string;
}

/** What changed between two sets of picks, by name without the machine
 *  (the "@BBL A1" twin of the same profile is no change). */
export function retargetChanges(
  before: { process: string; filaments: string[] },
  after: { process: string; filaments: string[] },
): RetargetChange[] {
  const changes: RetargetChange[] = [];
  const differ = (a: string, b: string) => norm(profileStem(a)) !== norm(profileStem(b));
  if (before.process && after.process && differ(before.process, after.process))
    changes.push({ what: "Quality", from: profileStem(before.process), to: profileStem(after.process) });
  before.filaments.forEach((f, i) => {
    const to = after.filaments[i];
    if (f && to && differ(f, to))
      changes.push({
        what: before.filaments.length > 1 ? `Filament ${i + 1}` : "Filament",
        from: profileStem(f),
        to: profileStem(to),
      });
  });
  return changes;
}
