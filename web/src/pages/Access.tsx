// /access: who may print on which printer, and the certifications
// (training sign-offs) rules can ask for (src/access.rs, src/access_api.rs).
import { useState } from "react";
import { Link } from "react-router";
import { apiJson, useAuth } from "../auth";
import { errorText, localDate, useJson } from "../api";
import PageHeader, { EmptyState } from "../components/PageHeader";
import { Tip } from "../components/Tip";
import type { GroupSummary } from "../groups";
import type { AccessEffect } from "../printers";
import { useRoles } from "../roles";
import { InputField, NumberInput } from "../components/FormFields";
import { Choice, SelectField } from "../components/Choice";

interface Principal {
  kind: "everyone" | "user" | "group" | "role" | "certified";
  id: string;
}

interface Rule {
  id: string;
  target_kind: TargetKind;
  target_id: string;
  target_name: string | null;
  position: number;
  principal: Principal;
  who: string;
  effect: AccessEffect;
  approvers: Principal[];
  approver_names: string[];
  note: string;
}

interface Holder {
  user_id: string;
  username: string;
  granted_by: string | null;
  granted_at: string;
  expires_at: string | null;
  note: string;
  valid: boolean;
}

interface Certification {
  id: string;
  name: string;
  description: string;
  valid_days: number | null;
  holders: Holder[];
  rules: number;
}

interface Overview {
  rules: Rule[];
  certifications: Certification[];
  targets: {
    printers: { id: string; name: string; model: string }[];
    pools: { id: string; name: string }[];
    models: string[];
  };
}

type TargetKind = "printer" | "pool" | "model" | "site";

const KIND_ORDER: TargetKind[] = ["printer", "pool", "model", "site"];
const KIND_TITLE: Record<TargetKind, string> = {
  printer: "Printer",
  pool: "Pool",
  model: "Printer model",
  site: "Every printer",
};
const EFFECT_LABEL: Record<AccessEffect, string> = {
  allow: "may print",
  approve: "may ask for approval",
  deny: "may not print",
};
const EFFECT_TONE: Record<AccessEffect, string> = { allow: "status-done", approve: "status-queued", deny: "status-failed" };

export default function AccessPage() {
  const { can } = useAuth();
  const manages = can("printers.manage");
  const grants = can("certifications.grant");
  const [rev, setRev] = useState(0);
  const data = useJson<Overview>("/api/printer-access", rev);
  const [error, setError] = useState("");
  const reload = () => setRev((r) => r + 1);
  const act = async (fn: () => Promise<unknown>) => {
    setError("");
    try {
      await fn();
      reload();
    } catch (err) {
      setError(errorText(err));
    }
  };

  const ov = data.data;
  // Rules by target, most specific first, each target's in order.
  const groups = new Map<string, Rule[]>();
  for (const r of [...(ov?.rules ?? [])].sort(
    (a, b) =>
      KIND_ORDER.indexOf(a.target_kind) - KIND_ORDER.indexOf(b.target_kind) ||
      (a.target_name ?? "").localeCompare(b.target_name ?? "") ||
      a.position - b.position,
  )) {
    const key = `${r.target_kind}:${r.target_id}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }

  const move = (list: Rule[], i: number, by: number) => {
    const ids = list.map((r) => r.id);
    const [id] = ids.splice(i, 1);
    ids.splice(i + by, 0, id);
    act(() =>
      apiJson("/api/printer-access/order", "PUT", { target_kind: list[0].target_kind, target_id: list[0].target_id, ids }),
    );
  };

  return (
    <div className="page">
      <PageHeader title="Printer access" icon="key">
        Who may print on which printer. Rules are read from the most specific down: the printer, its pools, its model,
        then every printer; within each, top to bottom. The first rule that matches the person decides. With no
        matching rule, anyone may print. The person asking counts (for a queued plate, whoever queued it); those who
        operate every printer are exempt. A print that needs approval waits for anyone who approves prints, the
        printer's operators, or the rule's approvers; the queue's send modes never send it by themselves.
      </PageHeader>
      {error && <p className="login-error">{error}</p>}
      {data.error && <p className="login-error">{data.error}</p>}

      <h3>Rules</h3>
      {ov && groups.size === 0 && (
        <EmptyState icon="key" title="No rules: every printer is open to everyone">
          Add a rule to keep a printer, a pool or a model to some people, or to have prints there approved.
        </EmptyState>
      )}
      {[...groups.values()].map((list) => (
        <div className="card access-target" key={`${list[0].target_kind}:${list[0].target_id}`}>
          <div className="access-target-head">
            <span className="hint">{KIND_TITLE[list[0].target_kind]}</span>{" "}
            <strong>{list[0].target_kind === "site" ? "" : (list[0].target_name ?? list[0].target_id)}</strong>
          </div>
          <ol className="access-rules">
            {list.map((r, i) => (
              <li key={r.id}>
                <span>
                  <strong>{r.who}</strong>{" "}
                  <span className={`status-badge ${EFFECT_TONE[r.effect]}`}>{EFFECT_LABEL[r.effect]}</span>
                  {r.effect === "approve" && (
                    <span className="hint">
                      {" "}
                      approved by {r.approver_names.length ? `${r.approver_names.join(", ")}, ` : ""}the printer's operators
                      or anyone who approves prints
                    </span>
                  )}
                  {r.note && <span className="hint"> · {r.note}</span>}
                </span>
                {manages && (
                  <span className="access-rule-actions">
                    <Tip text="Move up">
                      <button
                        className="btn-sm btn-ghost"
                        disabled={i === 0}
                        onClick={() => move(list, i, -1)}
                        aria-label={`Move the rule for ${r.who} up`}
                      >
                        ↑
                      </button>
                    </Tip>
                    <Tip text="Move down">
                      <button
                        className="btn-sm btn-ghost"
                        disabled={i === list.length - 1}
                        onClick={() => move(list, i, 1)}
                        aria-label={`Move the rule for ${r.who} down`}
                      >
                        ↓
                      </button>
                    </Tip>
                    <button
                      className="btn-sm btn-danger"
                      onClick={() => act(() => apiJson(`/api/printer-access/rules/${r.id}`, "DELETE"))}
                    >
                      Remove
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>
      ))}
      {manages && ov && <RuleForm overview={ov} onSaved={reload} onError={setError} />}

      <h3>Certifications</h3>
      <p className="hint">
        Sign-offs people earn (training on a printer, say). A rule for "holders of" a certification applies only while
        theirs is valid. {grants ? "" : "Those who sign people off give them; "}
        {manages ? "" : "those who manage printers make them."}
      </p>
      {ov && ov.certifications.length === 0 && <p className="hint">None yet.</p>}
      {ov?.certifications.map((c) => (
        <CertCard key={c.id} cert={c} manages={manages} grants={grants} act={act} />
      ))}
      {manages && <CertForm onSaved={reload} onError={setError} />}
      <p className="hint">
        Everyone can see where they stand on their <Link to="/account">Account</Link> page.
      </p>
    </div>
  );
}

function RuleForm({ overview, onSaved, onError }: { overview: Overview; onSaved: () => void; onError: (e: string) => void }) {
  const roles = useRoles().data?.roles.filter((r) => r.scope === "site") ?? [];
  const groups = useJson<GroupSummary[]>("/api/groups").data ?? [];
  const [kind, setKind] = useState<TargetKind>("printer");
  const [target, setTarget] = useState("");
  const [whoKind, setWhoKind] = useState<Principal["kind"]>("everyone");
  const [whoId, setWhoId] = useState("");
  const [effect, setEffect] = useState<AccessEffect>("approve");
  const [approver, setApprover] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    onError("");
    try {
      await apiJson("/api/printer-access/rules", "POST", {
        target_kind: kind,
        target_id: kind === "site" ? "" : target,
        who: { kind: whoKind, id: whoKind === "everyone" ? "" : whoId },
        effect,
        approvers: effect === "approve" && approver.trim() ? [{ kind: "user", id: approver.trim() }] : [],
        note,
      });
      setWhoId("");
      setApprover("");
      setNote("");
      onSaved();
    } catch (err) {
      onError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const targetOptions: [string, string][] =
    kind === "printer"
      ? overview.targets.printers.map((p) => [p.id, p.name])
      : kind === "pool"
        ? overview.targets.pools.map((p) => [p.id, p.name])
        : kind === "model"
          ? overview.targets.models.map((m) => [m, m])
          : [];

  return (
    <form className="card access-form" onSubmit={save}>
      <h4>Add a rule</h4>
      <div className="access-form-row">
        <SelectField label="For" value={kind} onChange={(v) => {
              setKind(v as TargetKind);
              setTarget("");
            }} options={KIND_ORDER.map((k) => ({ id: k, label: KIND_TITLE[k] }))} />
        {kind !== "site" && (
          <SelectField
            label={KIND_TITLE[kind]}
            value={target}
            onChange={setTarget}
            placeholder="Choose…"
            options={targetOptions.map(([id, name]) => ({ id, label: name }))}
            required
          />
        )}
      </div>
      <div className="access-form-row">
        <Choice label="Who" value={whoKind} onChange={(v) => {
              setWhoKind(v as Principal["kind"]);
              setWhoId("");
            }} options={[{ id: "everyone", label: "Everyone" }, { id: "user", label: "A person" }, { id: "group", label: "Members of a group" }, { id: "role", label: "Accounts with a role" }, { id: "certified", label: "Holders of a certification" }]} />
        {whoKind === "user" && (
          <InputField label="Username" value={whoId} onChange={setWhoId} required autoComplete="off" />
        )}
        {whoKind === "group" && (
          <SelectField
            label="Group (with its subgroups)"
            value={whoId}
            onChange={setWhoId}
            placeholder="Choose…"
            options={groups.map((g) => ({ id: g.id, label: g.path }))}
            required
          />
        )}
        {whoKind === "role" && (
          <SelectField
            label="Site role"
            value={whoId}
            onChange={setWhoId}
            placeholder="Choose…"
            options={roles.map((r) => ({ id: r.id, label: r.name }))}
            required
          />
        )}
        {whoKind === "certified" && (
          <SelectField
            label="Certification"
            value={whoId}
            onChange={setWhoId}
            placeholder="Choose…"
            options={overview.certifications.map((c) => ({ id: c.id, label: c.name }))}
            required
          />
        )}
        <Choice
          label="May"
          value={effect}
          onChange={(v) => setEffect(v as AccessEffect)}
          options={[
            { id: "allow", label: "print" },
            { id: "approve", label: "ask for approval" },
            { id: "deny", label: "not print" },
          ]}
        />
      </div>
      <div className="access-form-row">
        {effect === "approve" && (
          <InputField
            label="Also approved by (username, optional)"
            value={approver}
            onChange={setApprover}
            autoComplete="off"
          />
        )}
        <InputField label="Note (shown to people it stops)" value={note} onChange={setNote} maxLength={300} />
      </div>
      <button className="btn-primary btn-inline" type="submit" disabled={busy}>
        Add rule
      </button>
      <p className="hint">New rules go last for their printer, pool or model; move them up to come first.</p>
    </form>
  );
}

function CertCard({
  cert,
  manages,
  grants,
  act,
}: {
  cert: Certification;
  manages: boolean;
  grants: boolean;
  act: (fn: () => Promise<unknown>) => Promise<void>;
}) {
  const [username, setUsername] = useState("");
  const [note, setNote] = useState("");
  return (
    <div className="card cert-card">
      <div className="role-card-head">
        <strong>{cert.name}</strong>
        <span className="hint">
          {cert.valid_days ? `valid ${cert.valid_days} days` : "doesn't expire"} · {cert.rules} rule
          {cert.rules === 1 ? "" : "s"}
        </span>
        {manages && cert.rules === 0 && (
          <span className="role-card-actions">
            <button
              className="btn-sm btn-danger"
              onClick={() => {
                if (window.confirm(`Delete the certification "${cert.name}"? Everyone holding it loses it.`))
                  act(() => apiJson(`/api/certifications/${cert.id}`, "DELETE"));
              }}
            >
              Delete
            </button>
          </span>
        )}
      </div>
      {cert.description && <p className="hint">{cert.description}</p>}
      {cert.holders.length === 0 ? (
        <p className="hint">Nobody holds it yet.</p>
      ) : (
        <ul className="cert-holders">
          {cert.holders.map((h) => (
            <li key={h.user_id}>
              <strong>{h.username}</strong>{" "}
              <span className="hint">
                {h.valid ? "" : "expired · "}
                since {localDate(h.granted_at)}
                {h.granted_by ? ` (${h.granted_by})` : ""}
                {h.expires_at ? ` · until ${localDate(h.expires_at)}` : ""}
                {h.note ? ` · ${h.note}` : ""}
              </span>
              {grants && (
                <button
                  className="btn-sm btn-ghost"
                  onClick={() => act(() => apiJson(`/api/certifications/${cert.id}/holders/${h.user_id}`, "DELETE"))}
                >
                  Take back
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {grants && (
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              await apiJson(`/api/certifications/${cert.id}/holders`, "POST", { username, note });
              setUsername("");
              setNote("");
            });
          }}
        >
          <InputField ariaLabel="Username" value={username} onChange={setUsername} placeholder="Username" required />
          <InputField ariaLabel="Note" value={note} onChange={setNote} placeholder="Note (optional)" maxLength={300} />
          <button className="btn-sm btn-accent" type="submit">
            Sign off
          </button>
        </form>
      )}
    </div>
  );
}

function CertForm({ onSaved, onError }: { onSaved: () => void; onError: (e: string) => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [days, setDays] = useState<number | null>(null);
  return (
    <form
      className="card access-form"
      onSubmit={async (e) => {
        e.preventDefault();
        onError("");
        try {
          await apiJson("/api/certifications", "POST", {
            name,
            description,
            valid_days: days,
          });
          setName("");
          setDescription("");
          setDays(null);
          onSaved();
        } catch (err) {
          onError(errorText(err));
        }
      }}
    >
      <h4>New certification</h4>
      <div className="access-form-row">
        <InputField label="Name" value={name} onChange={setName} placeholder="H2D trained" required maxLength={60} />
        <NumberInput
          label="Valid for (days, empty = until taken back)"
          value={days}
          onChange={setDays}
          min={1}
          max={3650}
          whole
        />
      </div>
      <InputField label="Description" value={description} onChange={setDescription} maxLength={300} />
      <button className="btn-primary btn-inline" type="submit">
        Create certification
      </button>
    </form>
  );
}
