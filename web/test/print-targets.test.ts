// The Slice page's "Print on" targets (src/printTargets.ts): `bun test` in web/.
import { expect, test } from "bun:test";
import {
  accessText,
  currentTarget,
  groupLine,
  parseTargetKey,
  pickerOrder,
  soleTarget,
  targetPhrase,
  targetGroups,
  targetKey,
  typeGroups,
  withAccess,
  type TargetPrinter,
} from "../src/printTargets";
import type { PrinterStatus } from "../src/printers";

const X1C = "Bambu Lab X1 Carbon";
const A1 = "Bambu Lab A1";
const printer = (id: string, model = X1C, nozzle = "0.4", plate = "Textured PEI Plate"): TargetPrinter => ({
  id,
  name: id.toUpperCase(),
  machine_profile: model,
  nozzle_diameter: nozzle,
  plate_type: plate,
});
const status = (printer_id: string, state: string | null, online = true, remaining_minutes: number | null = null) =>
  ({
    printer_id,
    online,
    state,
    remaining_minutes,
    hms: [],
    print_error: null,
    message: null,
  }) as unknown as PrinterStatus;

test("groups by model and nozzle, biggest first; Any only for two or more", () => {
  const farm = [printer("a1-1", A1), printer("x1c-1"), printer("x1c-2"), printer("x1c-3", X1C, "0.6")];
  const groups = targetGroups(farm);
  expect(groups.map((g) => [g.model, g.nozzle, g.printers.length])).toEqual([
    [X1C, "0.4", 2],
    [A1, "0.4", 1],
    [X1C, "0.6", 1],
  ]);
  expect(typeGroups(farm).map((g) => g.model)).toEqual([X1C]);
});

test("a farm of one kind picks itself", () => {
  expect(soleTarget([printer("x1c-1")])).toEqual({
    kind: "printer",
    id: "x1c-1",
  });
  expect(soleTarget([printer("x1c-1"), printer("x1c-2")])).toEqual({
    kind: "type",
    model: X1C,
    nozzle: "0.4",
  });
  expect(soleTarget([printer("x1c-1"), printer("a1-1", A1)])).toBeNull();
  expect(soleTarget([])).toBeNull();
});

test("state → target → key and back", () => {
  expect(currentTarget("x1c-1", true, X1C, "0.4")).toEqual({
    kind: "printer",
    id: "x1c-1",
  });
  expect(currentTarget("", true, X1C, "0.4")).toEqual({
    kind: "type",
    model: X1C,
    nozzle: "0.4",
  });
  expect(currentTarget("", false, X1C, "0.4")).toEqual({ kind: "none" });
  for (const t of [
    { kind: "printer", id: "x1c-1" },
    { kind: "type", model: X1C, nozzle: "0.4" },
    { kind: "none" },
  ] as const)
    expect(parseTargetKey(targetKey(t))).toEqual(t);
});

test("the Slice button names the target", () => {
  const farm = [printer("x1c-1"), printer("x1c-2")];
  expect(targetPhrase({ kind: "printer", id: "x1c-2" }, farm, X1C)).toBe("X1C-2");
  expect(targetPhrase({ kind: "type", model: X1C, nozzle: "0.4" }, farm, X1C)).toBe(`any ${X1C}`);
  expect(targetPhrase({ kind: "none" }, farm, A1)).toBe(A1);
  // A printer since removed: the model it sliced for.
  expect(targetPhrase({ kind: "printer", id: "gone" }, farm, X1C)).toBe(X1C);
});

test("a group says how many are free and which plate they carry", () => {
  const [g] = targetGroups([printer("x1c-1"), printer("x1c-2"), printer("x1c-3", X1C, "0.4", "Cool Plate")]);
  const statuses = [status("x1c-1", "IDLE"), status("x1c-2", "RUNNING"), status("x1c-3", "FINISH")];
  expect(groupLine(g, statuses)).toBe("2 of 3 free · Textured PEI on 2 of 3");
  const [same] = targetGroups([printer("x1c-1"), printer("x1c-2")]);
  expect(groupLine(same, [])).toBe("0 of 2 free · Textured PEI");
});

test("printers closed to the account don't count as choices", () => {
  const farm = withAccess(
    [printer("x1c-1"), printer("x1c-2"), printer("x1c-3"), printer("a1-1", A1)],
    [
      { printer_id: "x1c-1", effect: "allow", note: null },
      { printer_id: "x1c-2", effect: "approve", note: "ask Sam" },
      { printer_id: "x1c-3", effect: "deny", note: null },
      { printer_id: "a1-1", effect: "deny", note: "needs the A1 training" },
    ],
  );
  // Only X1 Carbons are left, so that's the target.
  expect(soleTarget(farm)).toEqual({ kind: "type", model: X1C, nozzle: "0.4" });
  const [x1c, a1] = targetGroups(farm);
  expect(groupLine(x1c, [status("x1c-1", "IDLE"), status("x1c-3", "IDLE")])).toBe(
    "1 of 2 free · Textured PEI · 1 of 2 needs approval · 1 not open to you",
  );
  expect(groupLine(a1, [])).toBe("Not open to you");
  // One open printer left: no "any" for it.
  expect(typeGroups(farm.filter((p) => p.id !== "x1c-2"))).toEqual([]);
  expect(accessText(farm[0].access)).toBeNull();
  expect(accessText(farm[1].access)).toBe("Needs approval: ask Sam");
  // Not known yet: open.
  expect(soleTarget([printer("x1c-1")])).toEqual({ kind: "printer", id: "x1c-1" });
});

test("free printers first, then busy, then not connected", () => {
  const farm = [printer("x1c-10"), printer("x1c-2"), printer("x1c-3"), printer("x1c-1")];
  const statuses = [status("x1c-10", "IDLE"), status("x1c-2", "RUNNING", true, 18), status("x1c-3", null, false)];
  expect(pickerOrder(farm, statuses).map((p) => p.id)).toEqual(["x1c-10", "x1c-2", "x1c-1", "x1c-3"]);
});
