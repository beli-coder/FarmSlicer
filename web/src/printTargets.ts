// What the Slice page slices for ("Print on", plans/slice-print-flow.md):
// one printer, any printer of a model at a nozzle size, or no particular
// printer (a model and nozzle picked by hand). Pure: web/test/print-targets.test.ts.

import { describeState, formatMinutes, isBusy, plateLabel, type PrinterStatus } from "./printers";

/** The printer fields a target needs (the Slice page's `Printer`). */
export interface TargetPrinter {
  id: string;
  name: string;
  machine_profile: string;
  nozzle_diameter: string;
  plate_type: string;
}

export type Target =
  { kind: "printer"; id: string } | { kind: "type"; model: string; nozzle: string } | { kind: "none" };

/** The farm's printers of one model at one nozzle size. */
export interface TargetGroup {
  model: string;
  nozzle: string;
  printers: TargetPrinter[];
}

/** Printers by model and nozzle, the biggest group first. */
export function targetGroups(printers: TargetPrinter[]): TargetGroup[] {
  const groups = new Map<string, TargetGroup>();
  for (const p of printers) {
    const key = `${p.machine_profile}\n${p.nozzle_diameter}`;
    const group = groups.get(key) ?? {
      model: p.machine_profile,
      nozzle: p.nozzle_diameter,
      printers: [],
    };
    group.printers.push(p);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.printers.length - a.printers.length || a.model.localeCompare(b.model) || a.nozzle.localeCompare(b.nozzle),
  );
}

/** "Any <model>" is offered only where it means more than one printer. */
export const typeGroups = (printers: TargetPrinter[]) => targetGroups(printers).filter((g) => g.printers.length > 1);

/** The target the page's state describes. */
export function currentTarget(printerId: string, anyOfType: boolean, model: string, nozzle: string): Target {
  if (printerId) return { kind: "printer", id: printerId };
  if (anyOfType && model) return { kind: "type", model, nozzle };
  return { kind: "none" };
}

/** The obvious target when the farm has a single kind of printer, else null. */
export function soleTarget(printers: TargetPrinter[]): Target | null {
  const groups = targetGroups(printers);
  if (groups.length !== 1) return null;
  const [g] = groups;
  return g.printers.length === 1
    ? { kind: "printer", id: g.printers[0].id }
    : { kind: "type", model: g.model, nozzle: g.nozzle };
}

/** A key per target, for list selection. */
export function targetKey(t: Target): string {
  if (t.kind === "printer") return `printer:${t.id}`;
  if (t.kind === "type") return `type:${t.model}\n${t.nozzle}`;
  return "none";
}

export function parseTargetKey(key: string): Target {
  if (key.startsWith("printer:")) return { kind: "printer", id: key.slice("printer:".length) };
  if (key.startsWith("type:")) {
    const [model, nozzle = ""] = key.slice("type:".length).split("\n");
    return { kind: "type", model, nozzle };
  }
  return { kind: "none" };
}

const nozzleText = (nozzle: string) => (nozzle ? ` · ${nozzle}\u00A0mm` : "");

/** "Any Bambu Lab X1 Carbon · 0.4 mm". */
export const typeName = (model: string, nozzle: string) => `Any ${model}${nozzleText(nozzle)}`;

/** Who the Slice button names: "X1C-2", "any Bambu Lab X1 Carbon", the
 *  model when no printer is chosen, "" when there's nothing to name. */
export function targetPhrase(t: Target, printers: TargetPrinter[], model: string): string {
  if (t.kind === "printer") {
    const p = printers.find((x) => x.id === t.id);
    if (p) return p.name;
  }
  if (t.kind === "type") return `any ${t.model}`;
  return model;
}

/** A printer's model, nozzle and plate: "Bambu Lab X1 Carbon · 0.4 mm · Textured PEI". */
export function printerLine(p: TargetPrinter): string {
  return [p.machine_profile, p.nozzle_diameter && `${p.nozzle_diameter}\u00A0mm`, p.plate_type && plateLabel(p.plate_type)]
    .filter(Boolean)
    .join(" · ");
}

/** A printer's state for the picker: "Idle", "Printing · 18 min left", "Offline". */
export function printerState(status: PrinterStatus | undefined): {
  label: string;
  tone: string;
} {
  const { label, tone } = describeState(status);
  if (isBusy(status) && status?.remaining_minutes)
    return {
      label: `${label} · ${formatMinutes(status.remaining_minutes)} left`,
      tone,
    };
  return { label, tone };
}

/** Free = connected and not working on a job. */
const isFree = (status: PrinterStatus | undefined) => !!status?.online && !isBusy(status);

/** A group's subline: "2 of 3 free · Textured PEI" ("Textured PEI on 2 of 3" when plates differ). */
export function groupLine(g: TargetGroup, statuses: PrinterStatus[]): string {
  const byId = new Map(statuses.map((s) => [s.printer_id, s]));
  const free = g.printers.filter((p) => isFree(byId.get(p.id))).length;
  const plates = new Map<string, number>();
  for (const p of g.printers) if (p.plate_type) plates.set(p.plate_type, (plates.get(p.plate_type) ?? 0) + 1);
  const [plate, count] = [...plates].sort((a, b) => b[1] - a[1])[0] ?? [];
  const parts = [`${free} of ${g.printers.length} free`];
  if (plate)
    parts.push(
      count === g.printers.length ? plateLabel(plate) : `${plateLabel(plate)} on ${count} of ${g.printers.length}`,
    );
  return parts.join(" · ");
}

/** Printers in picker order: free first, then busy, then not connected; by name within. */
export function pickerOrder(printers: TargetPrinter[], statuses: PrinterStatus[]): TargetPrinter[] {
  const byId = new Map(statuses.map((s) => [s.printer_id, s]));
  const rank = (p: TargetPrinter) => {
    const s = byId.get(p.id);
    return isFree(s) ? 0 : s?.online ? 1 : 2;
  };
  return [...printers].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}
