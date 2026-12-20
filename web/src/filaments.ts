// Filament profiles and the spools printers have loaded, for the Slice
// page's filament list (plans/slice-print-flow.md, step A2). Pure:
// web/test/filaments.test.ts.

import { slotLabel, trayLeft, trayLayout, type PrinterStatus, type Tray } from "./printers";
import type { TargetPrinter } from "./printTargets";
import type { FilamentOption } from "./supports";

/**
 * The filament to offer from a list: the machine maker's own "Basic" line
 * (Bambu PLA Basic on a Bambu printer, not another brand's), then any
 * "Basic", then a generic one, then the first — skipping specialty presets
 * whenever ordinary ones exist.
 */
export function pickDefaultFilament<F extends { name: string; specialty?: boolean }>(list: F[], maker: string): F | undefined {
  const pool = list.some((f) => !f.specialty) ? list.filter((f) => !f.specialty) : list;
  const own = (f: F) => maker !== "" && f.name.startsWith(`${maker} `);
  return (
    pool.find((f) => own(f) && /\bBasic\b/.test(f.name)) ??
    pool.find((f) => /\bBasic\b/.test(f.name)) ??
    pool.find((f) => f.name.startsWith("Generic")) ??
    pool[0]
  );
}

/**
 * The base material of a filament profile, by its name: "Bambu PLA Aero
 * @BBL X1C" → "PLA", "Generic PETG-CF @BBL H2D" → "PETG", "Bambu PA6-CF
 * @BBL H2D" → "PA". Composites group with their base polymer.
 */
export function materialType(name: string): string {
  const afterBrand = name
    .replace(/@.*$/, "")
    .trim()
    .replace(/^\S+\s+/, "");
  // Longer, more specific prefixes first.
  const groups: [string, string][] = [
    ["PAHT", "PA"],
    ["PA6", "PA"],
    ["PA", "PA"],
    ["PETG", "PETG"],
    ["PET", "PET"],
    ["PLA", "PLA"],
    ["PPS", "PPS"],
    ["PPA", "PPA"],
    ["PP", "PP"],
    ["PCTG", "PCTG"],
    ["PC", "PC"],
    ["PE", "PE"],
    ["ASA", "ASA"],
    ["ABS", "ABS"],
    ["TPU", "TPU"],
    ["PVA", "PVA"],
    ["BVOH", "BVOH"],
    ["HIPS", "HIPS"],
    ["EVA", "EVA"],
    ["PHA", "PHA"],
    ["Support", "Support"],
  ];
  for (const [prefix, group] of groups) if (afterBrand.startsWith(prefix)) return group;
  return "Other";
}

/**
 * The structural variant of a filament profile: CF (carbon fibre), GF
 * (glass fibre) or FR (fire retardant), which change how it prints (a
 * hardened nozzle, say); "Standard" without one.
 */
export function materialVariant(name: string): string {
  const afterBrand = name
    .replace(/@.*$/, "")
    .trim()
    .replace(/^\S+\s+/, "");
  const hyphen = afterBrand.match(/-(\w+)/);
  if (hyphen && ["CF", "GF", "FR"].includes(hyphen[1].toUpperCase())) return hyphen[1].toUpperCase();
  if (/\bFR\b/.test(afterBrand) && materialType(name) === "PC") return "FR";
  return "Standard";
}

/** Profiles in offering order: the machine maker's own, then generic
 *  ones, then the rest, by name within each. */
export function offerOrder<F extends { name: string }>(list: F[], maker: string): F[] {
  const rank = (f: F) => (maker !== "" && f.name.startsWith(`${maker} `) ? 0 : f.name.startsWith("Generic") ? 1 : 2);
  return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** A profile's name without its machine: "Bambu PLA Basic @BBL X1C" → "Bambu PLA Basic". */
export const filamentDisplayName = (name: string) => name.replace(/@.*$/, "").trim();

/** What a profile prints as on a printer ("PLA", "PLA-S"), upper-case. */
export const trayMaterialOf = (f: FilamentOption) => (f.tray_material ?? f.material ?? materialType(f.name)).toUpperCase();

const norm = (s: string | null | undefined) => (s ?? "").trim().toUpperCase();

/**
 * The profile a loaded spool prints with: the one with its filament id
 * (Bambu's `tray_info_idx`), else one of the same material whose name
 * holds the spool's ("PLA Basic", the maker's own first), else that
 * material's generic one, else its default. Null when the machine has
 * no profile of that material.
 */
export function profileForTray(tray: Tray, filaments: FilamentOption[], maker: string): FilamentOption | null {
  if (tray.filament_id) {
    const byId = filaments.filter((f) => f.filament_id === tray.filament_id);
    if (byId.length > 0) return byId[0];
  }
  const material = norm(tray.material);
  if (!material) return null;
  const same = filaments.filter((f) => trayMaterialOf(f) === material);
  if (same.length === 0) return null;
  const name = norm(tray.name);
  if (name) {
    const named = same.filter((f) => norm(filamentDisplayName(f.name)).includes(name));
    const own = named.find((f) => maker !== "" && f.name.startsWith(`${maker} `));
    if (own ?? named[0]) return own ?? named[0];
  }
  return same.find((f) => f.name.startsWith("Generic")) ?? pickDefaultFilament(same, maker) ?? null;
}

/** A printer and what it has loaded. `reports`: it tells FarmSlicer (a
 *  status with holders); without that nothing is known either way. */
export interface PrinterSpools {
  printer: TargetPrinter;
  trays: Tray[];
  /** Spool positions it has, empty ones included (AMS trays, external). */
  positions: number;
  reports: boolean;
}

export function printerSpools(printers: TargetPrinter[], statuses: PrinterStatus[]): PrinterSpools[] {
  return printers.map((printer) => {
    const status = statuses.find((s) => s.printer_id === printer.id);
    const holders = trayLayout(status);
    const all = holders.flatMap((h) => h.trays);
    return { printer, trays: all.filter((t) => t.material), positions: all.length, reports: holders.length > 0 };
  });
}

/** One kind of spool the target has loaded (the same spool on several of
 *  its printers is one), and the profile it prints with. */
export interface LoadedSpool {
  key: string;
  /** What to call it: the spool's name ("PLA Basic"), else its profile's. */
  label: string;
  material: string;
  color: string | null;
  /** Dual-nozzle printers: the nozzle it feeds, 1 left, 2 right. */
  nozzle: number | null;
  profile: FilamentOption | null;
  /** Specialty spool: never picked automatically. */
  specialty: boolean;
  /** Why it is specialty (e.g. "PLA Glow" or "Sam's spool"). */
  specialtyReason: string | null;
  /** Where it is: each printer with the tray. */
  places: { printer: TargetPrinter; tray: Tray }[];
}

/** The target's loaded spools, by nozzle then ordinary before specialty, material and name. */
export function loadedSpools(target: PrinterSpools[], filaments: FilamentOption[], maker: string): LoadedSpool[] {
  const byKey = new Map<string, LoadedSpool>();
  for (const { printer, trays } of target) {
    for (const tray of trays) {
      const specialty = !!tray.specialty;
      const specialtyReason = specialty ? (tray.specialty_reason?.trim() || null) : null;
      const key = [
        tray.nozzle ?? "",
        specialty ? "1" : "0",
        norm(specialtyReason),
        norm(tray.filament_id),
        norm(tray.material),
        norm(tray.name),
        norm(tray.color),
      ].join("|");
      const profile = byKey.get(key)?.profile ?? profileForTray(tray, filaments, maker);
      const spool = byKey.get(key) ?? {
        key,
        // The spool's own name, else the profile it prints with.
        label: tray.name?.trim() || (profile ? filamentDisplayName(profile.name) : tray.material || "Unknown"),
        material: tray.material ?? "",
        color: tray.color,
        nozzle: tray.nozzle,
        profile,
        specialty,
        specialtyReason,
        places: [],
      };
      spool.places.push({ printer, tray });
      byKey.set(key, spool);
    }
  }
  return [...byKey.values()].sort(
    (a, b) =>
      (a.nozzle ?? 0) - (b.nozzle ?? 0) ||
      Number(a.specialty) - Number(b.specialty) ||
      a.material.localeCompare(b.material) ||
      a.label.localeCompare(b.label),
  );
}

/** A spool's line in the picker: where it sits and what's left on one
 *  printer ("AMS 1 · 2 · about 640 g left"), how many have it on several. */
export function spoolLine(spool: LoadedSpool): string {
  const spec = spool.specialty
    ? spool.specialtyReason && spool.specialtyReason.toLowerCase() !== spool.label.toLowerCase()
      ? ` · Specialty: ${spool.specialtyReason}`
      : " · Specialty"
    : "";
  if (spool.places.length === 1) {
    const { tray } = spool.places[0];
    const left = tray.remain_g != null || tray.remain != null ? ` · ${trayLeft(tray)}` : "";
    return `${spool.material} · ${slotLabel(tray)}${left}${spec}`;
  }
  const printers = new Set(spool.places.map((p) => p.printer.id)).size;
  return `${spool.material} · on ${printers} printer${printers === 1 ? "" : "s"}${spec}`;
}

/** Whether a printer has a profile's material loaded (for ordinary profiles,
 *  specialty spools don't count: they're never picked automatically). */
export const hasLoaded = (p: PrinterSpools, f: FilamentOption) =>
  p.trays.some((t) => norm(t.material) === trayMaterialOf(f) && (f.specialty || !t.specialty));

/** What to say about the job's filaments against the target. */
export type FilamentNote =
  /** The target's printer hasn't it; `others` (same model first) have it. */
  | { kind: "elsewhere"; filament: number; material: string; printer: string; others: TargetPrinter[] }
  /** Nobody the check knows of has it loaded. */
  | { kind: "nowhere"; filament: number; material: string; target: string }
  /** A support-only filament the target hasn't loaded. */
  | { kind: "support"; filament: number; material: string; target: string }
  /** Any of a model: each is loaded on one of them, but none has them all. */
  | { kind: "split"; model: string }
  /** More filaments than the printer holds spools. */
  | { kind: "too-many"; printer: string; positions: number; needed: number };

/**
 * Notes for the job's filaments (1-based, in job order) on the target:
 * the first `slots` are the model's, the rest only print supports;
 * `target` = its printers (one, or any of a model; empty with no
 * printer), `farm` = every printer. Printers that don't report what's
 * loaded are left out of every check.
 */
export function filamentNotes(
  job: FilamentOption[],
  slots: number,
  target: PrinterSpools[],
  farm: PrinterSpools[],
  targetName: string,
  model: string,
): FilamentNote[] {
  const reporting = target.filter((p) => p.reports);
  if (reporting.length === 0) return [];
  const notes: FilamentNote[] = [];
  const materials = new Map<string, FilamentOption>();
  job.forEach((f, i) => {
    const material = trayMaterialOf(f);
    if (materials.has(material)) return;
    materials.set(material, f);
    if (reporting.some((p) => hasLoaded(p, f))) return;
    // Supports can go another way (the part's filament); no other printer for them.
    if (i >= slots) {
      notes.push({ kind: "support", filament: i + 1, material, target: targetName });
      return;
    }
    const ids = new Set(target.map((p) => p.printer.id));
    const others = farm
      .filter((p) => p.reports && !ids.has(p.printer.id) && hasLoaded(p, f))
      .map((p) => p.printer)
      .sort((a, b) => Number(b.machine_profile === model) - Number(a.machine_profile === model));
    if (others.length > 0 && target.length === 1)
      notes.push({ kind: "elsewhere", filament: i + 1, material, printer: targetName, others });
    else notes.push({ kind: "nowhere", filament: i + 1, material, target: targetName });
  });
  const kinds = [...materials.values()];
  if (target.length > 1 && kinds.length > 1 && kinds.every((f) => reporting.some((p) => hasLoaded(p, f)))) {
    if (!reporting.some((p) => kinds.every((f) => hasLoaded(p, f)))) notes.push({ kind: "split", model });
  }
  // Each filament takes a spool, even two of one material in two colours.
  if (target.length === 1 && reporting.length === 1 && job.length > Math.max(reporting[0].positions, 1)) {
    notes.push({ kind: "too-many", printer: targetName, positions: reporting[0].positions, needed: job.length });
  }
  return notes;
}
