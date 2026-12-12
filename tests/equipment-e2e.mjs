#!/usr/bin/env node
// End-to-end test of printer equipment (src/equipment.rs): nozzles the
// printer reports are recorded and can't be set otherwise; who may change a
// printer's plate and nozzle follows the site setting `equipment_editors`
// (operators by default, anyone who may print on it, or printer managers
// only); changes are audited.
//
//   node tests/equipment-e2e.mjs http://localhost:9337
//
// Needs a fresh server (it performs first-run setup). Exit code 0 iff all
// checks pass.
import { BASE, check, Client, SoftAuthenticator, register, finish } from "./lib.mjs";
import { startFakeMoonraker } from "./fake-moonraker/fake-moonraker.mjs";
import { startFakePrusaLink } from "./fake-prusalink/fake-prusalink.mjs";
import { until } from "./farm-lib.mjs";

console.log(`equipment e2e against ${BASE}`);

const json = (r) => JSON.stringify(r.json);
const owner = new Client();
let r = await register(owner, new SoftAuthenticator(), "/api/auth/setup/start", { username: "owner" }, "/api/auth/setup/finish", "k");
check(r.status === 200, "owner set up", json(r));

// Visitors hold no site capability; Floor staff operate every printer.
r = await owner.post("/api/roles", { name: "Visitor", scope: "site", caps: [] });
const visitor = r.json.id;
r = await owner.post("/api/roles", { name: "Floor staff", scope: "site", caps: ["printers.operate"] });
const floor = r.json.id;
async function enrol(username, role) {
  const made = await owner.post("/api/users", { username, role });
  const token = made.json.invite_url.split("/invite/")[1];
  const client = new Client();
  const done = await register(client, new SoftAuthenticator(), `/api/auth/invite/${token}/start`, {}, `/api/auth/invite/${token}/finish`, "k");
  check(done.status === 200, `${username} enrols`, json(done));
  r = await owner.get("/api/users");
  return { client, id: r.json.find((u) => u.username === username)?.id };
}
const opal = await enrol("opal", visitor);
const bob = await enrol("bob", visitor);
const uma = await enrol("uma", floor);

// ---- reported nozzles -----------------------------------------------------------------
const prusaFake = await startFakePrusaLink({ password: "pw", nozzle: 0.6 });
const voronFake = await startFakeMoonraker({ nozzle: 0.25 });
r = await owner.post("/api/printers", {
  name: "MK4S", machine_profile: "Prusa MK4S", nozzle_diameter: "0.4", protocol: "prusalink",
  address: prusaFake.address, access_code: "pw", plate_type: "Textured PEI Plate",
});
const mk4 = r.json.id;
r = await owner.post("/api/printers", {
  name: "Voron", machine_profile: "Voron 2.4 350", nozzle_diameter: "0.4", protocol: "moonraker", address: voronFake.address,
});
const voron = r.json.id;
// Not connected: nobody reports its nozzle.
r = await owner.post("/api/printers", { name: "Shelf X1C", machine_profile: "Bambu Lab X1 Carbon", nozzle_diameter: "0.4", protocol: "bambu" });
const shelf = r.json.id;

const printer = (list, id) => list?.find((p) => p.id === id);
let list = await until(owner, "/api/printers", (l) => printer(l, mk4)?.nozzle_diameter === "0.6" && printer(l, voron)?.nozzle_diameter === "0.25");
check(printer(list, mk4)?.nozzle_diameter === "0.6" && printer(list, mk4)?.nozzle_reported, "PrusaLink's nozzle (0.6) replaces the 0.4 entered", json({ json: printer(list, mk4) }));
check(printer(list, voron)?.nozzle_diameter === "0.25" && printer(list, voron)?.nozzle_reported, "Klipper's configured nozzle (0.25) is recorded", json({ json: printer(list, voron) }));
check(printer(list, shelf)?.nozzle_reported === false, "an unconnected printer reports none");
r = await owner.patch(`/api/printers/${mk4}`, { nozzle_diameter: "0.4" });
check(r.status === 409 && /0\.6 mm/.test(r.json.error), "nor do admins set a reported nozzle to something else", json(r));
r = await owner.patch(`/api/printers/${mk4}`, { nozzle_diameter: "0.6", name: "MK4S" });
check(r.status === 200, "saving it unchanged is fine", json(r));

// ---- who may: operators (the default) ------------------------------------------------------
r = await owner.post("/api/pools", { name: "Bay", printer_ids: [mk4, shelf], operator_ids: [opal.id] });
check(r.status === 201, "opal operates MK4S and Shelf X1C", json(r));
r = await owner.get("/api/settings");
check(r.json.equipment_editors === "operators", "operators by default", json(r));

r = await bob.client.get("/api/printers");
check(r.json.every((p) => p.can_set_equipment === false), "bob may change none", json(r));
r = await opal.client.get("/api/printers");
check(printer(r.json, mk4)?.can_set_equipment && printer(r.json, shelf)?.can_set_equipment && !printer(r.json, voron)?.can_set_equipment,
  "opal may change her pool's printers only", json(r));
r = await uma.client.get("/api/printers");
check(r.json.every((p) => p.can_set_equipment), "uma (printers.operate) may change every printer", json(r));

r = await bob.client.post(`/api/printers/${mk4}/equipment`, { plate_type: "Cool Plate" });
check(r.status === 403, "bob can't change MK4S's plate", json(r));
r = await opal.client.post(`/api/printers/${mk4}/equipment`, { plate_type: "Cool Plate" });
check(r.status === 200 && r.json.plate_type === "Cool Plate" && r.json.nozzle_diameter === "0.6", "opal swaps MK4S's plate", json(r));
r = await opal.client.post(`/api/printers/${voron}/equipment`, { plate_type: "Cool Plate" });
check(r.status === 403, "but not the Voron's", json(r));
r = await uma.client.post(`/api/printers/${voron}/equipment`, { plate_type: "High Temp Plate" });
check(r.status === 200 && r.json.plate_type === "High Temp Plate", "uma swaps the Voron's", json(r));
r = await opal.client.post(`/api/printers/${mk4}/equipment`, { plate_type: "Glass" });
check(r.status === 400, "an unknown plate is refused", json(r));
r = await opal.client.post(`/api/printers/${mk4}/equipment`, { nozzle_diameter: "0.4" });
check(r.status === 409, "a reported nozzle can't be set", json(r));
r = await opal.client.post(`/api/printers/${shelf}/equipment`, { nozzle_diameter: "0.60" });
check(r.status === 200 && r.json.nozzle_diameter === "0.6", "an unreported one can (0.60 → 0.6)", json(r));
r = await opal.client.post(`/api/printers/${shelf}/equipment`, { nozzle_diameter: "wide" });
check(r.status === 400, "a nozzle must be a size", json(r));

r = await owner.get("/api/audit?action=printer.equipment");
const entries = r.json.entries ?? r.json;
check(Array.isArray(entries) && entries.length === 3 && entries.some((e) => e.actor_name === "opal" && e.target_name === "MK4S"),
  "each change is in the audit log", json(r));

// ---- anyone who may print on it ------------------------------------------------------------
r = await owner.put("/api/settings", { equipment_editors: "everyone" });
check(r.status === 400, "the setting is checked", json(r));
r = await owner.put("/api/settings", { equipment_editors: "printers" });
check(r.status === 200, "owner: anyone who may print on it", json(r));
r = await bob.client.post(`/api/printers/${voron}/equipment`, { plate_type: "Cool Plate" });
check(r.status === 200, "bob may now", json(r));
r = await owner.post("/api/printer-access/rules", { target_kind: "printer", target_id: voron, who: { kind: "user", id: bob.id }, effect: "deny" });
check(r.status === 201, "bob is denied the Voron", json(r));
r = await bob.client.post(`/api/printers/${voron}/equipment`, { plate_type: "Textured PEI Plate" });
check(r.status === 403, "so he can't change it", json(r));

// ---- printer managers only ----------------------------------------------------------------
r = await owner.put("/api/settings", { equipment_editors: "managers" });
check(r.status === 200, "owner: managers only", json(r));
r = await opal.client.post(`/api/printers/${mk4}/equipment`, { plate_type: "Textured PEI Plate" });
check(r.status === 403, "opal can't now", json(r));
r = await uma.client.post(`/api/printers/${mk4}/equipment`, { plate_type: "Textured PEI Plate" });
check(r.status === 403, "nor uma", json(r));
r = await owner.post(`/api/printers/${mk4}/equipment`, { plate_type: "Textured PEI Plate" });
check(r.status === 200, "the owner can", json(r));

await prusaFake.close();
await voronFake.close();
finish();
