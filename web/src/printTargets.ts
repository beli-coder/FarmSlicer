// What the Slice page slices for ("Print on", plans/slice-print-flow.md):
// one printer, any printer of a model at a nozzle size, or no particular
// printer (a model and nozzle picked by hand). Pure: web/test/print-targets.test.ts.

import { describeState, formatMinutes, isBusy, plateLabel, type PrinterStatus } from "./printers";

/** Where this account stands with a printer (src/access.rs `standing`). */
export interface PrinterAccess {
  effect: "allow" | "approve" | "deny";
  /** The rule's note ("ask Sam"), if it has one. */
  note: string | null;
}

/** The printer fields a target needs (the Slice page's `Printer`). */
export interface TargetPrinter {
  id: string;
  name: string;
  machine_profile: string;
  nozzle_diameter: string;
  plate_type: string;
  /** Missing until it's known: taken as open (the server decides on sending). */
  access?: PrinterAccess;
}

/** `GET /api/printer-access/mine`'s printers. */
export type MyPrinterAccess = { printer_id: string } & PrinterAccess;

export function withAccess<P extends TargetPrinter>(printers: P[], mine: MyPrinterAccess[] | undefined): P[] {
  if (!mine) return printers;
  const byId = new Map(mine.map(({ printer_id, effect, note }) => [printer_id, { effect, note }]));
  return printers.map((p) => ({ ...p, access: byId.get(p.id) }));
}

/** May this account print on it (maybe after someone approves)? */
export const isOpen = (p: TargetPrinter) => p.access?.effect !== "deny";

/** "Needs approval: ask Sam", for limited printers only. */
export function accessText(access: PrinterAccess | null | undefined): string | null {
  if (!access || access.effect === "allow") return null;
  const what = access.effect === "deny" ? "Not open to you" : "Needs approval";
  return access.note ? `${what}: ${access.note}` : what;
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

/** "Any <model>" is offered only where it means more than one printer this
 *  account may use. */
export const typeGroups = (printers: TargetPrinter[]) =>
  targetGroups(printers).filter((g) => g.printers.filter(isOpen).length > 1);

/** The target the page's state describes. */
export function currentTarget(printerId: string, anyOfType: boolean, model: string, nozzle: string): Target {
  if (printerId) return { kind: "printer", id: printerId };
  if (anyOfType && model) return { kind: "type", model, nozzle };
  return { kind: "none" };
}

/** The obvious target when this account may use a single kind of printer, else null. */
export function soleTarget(printers: TargetPrinter[]): Target | null {
  const groups = targetGroups(printers.filter(isOpen));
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

/** A group's subline: "2 of 3 free · Textured PEI" ("Textured PEI on 2 of 3"
 *  when plates differ), counting the printers this account may use. */
export function groupLine(g: TargetGroup, statuses: PrinterStatus[]): string {
  const byId = new Map(statuses.map((s) => [s.printer_id, s]));
  const open = g.printers.filter(isOpen);
  const closed = g.printers.length - open.length;
  if (open.length === 0) return closed === 1 ? "Not open to you" : "None of them are open to you";
  const free = open.filter((p) => isFree(byId.get(p.id))).length;
  const plates = new Map<string, number>();
  for (const p of open) if (p.plate_type) plates.set(p.plate_type, (plates.get(p.plate_type) ?? 0) + 1);
  const [plate, count] = [...plates].sort((a, b) => b[1] - a[1])[0] ?? [];
  const parts = [`${free} of ${open.length} free`];
  if (plate)
    parts.push(count === open.length ? plateLabel(plate) : `${plateLabel(plate)} on ${count} of ${open.length}`);
  const approval = open.filter((p) => p.access?.effect === "approve").length;
  if (approval) parts.push(approval === open.length ? "needs approval" : `${approval} of ${open.length} ${approval === 1 ? "needs" : "need"} approval`);
  if (closed) parts.push(`${closed} not open to you`);
  return parts.join(" · ");
}

/** Printers in picker order: free first, then busy, then not connected; by
 *  name within. Those closed to this account are listed apart (`isOpen`). */
export function pickerOrder(printers: TargetPrinter[], statuses: PrinterStatus[]): TargetPrinter[] {
  const byId = new Map(statuses.map((s) => [s.printer_id, s]));
  const rank = (p: TargetPrinter) => {
    const s = byId.get(p.id);
    return isFree(s) ? 0 : s?.online ? 1 : 2;
  };
  return [...printers].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}
