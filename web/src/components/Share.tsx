// Sharing a job, project, folder or group library (src/shares.rs): a
// button that appears for those who may share it, and its dialog.
import { useEffect, useState } from "react";
import { apiJson } from "../auth";
import { errorText, localDate, useJson } from "../api";
import type { GroupSummary } from "../groups";
import Icon from "./Icon";
import { InputField, NumberInput } from "./FormFields";
import { RadioRows, SelectField } from "./Choice";

export type ShareKind = "job" | "project" | "folder" | "library";
type Level = "view" | "use" | "edit";

interface Share {
  id: string;
  principal_kind: "user" | "group" | "link";
  who: string;
  level: Level;
  expires_at: string | null;
  url?: string;
}

interface SharesOn {
  shares: Share[];
  public_links: boolean;
}

const LEVELS: [Level, string, string][] = [
  ["view", "View", "See it, its plates and preview"],
  ["use", "Use", "Also print it, queue it, download the model and slice it again"],
  ["edit", "Edit", "Also label and file it (deleting and sharing stay with its owners)"],
];

/** "Share" for whoever may share this (hidden for everyone else). */
export function ShareButton({ kind, id, name, small = true }: { kind: ShareKind; id: string; name: string; small?: boolean }) {
  const [rev, setRev] = useState(0);
  const data = useJson<SharesOn>(`/api/shares?kind=${kind}&id=${encodeURIComponent(id)}`, rev);
  const [open, setOpen] = useState(false);
  if (!data.data) return null;
  const n = data.data.shares.length;
  return (
    <>
      <button
        className={small ? "btn-sm" : "btn-sm btn-accent"}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <Icon name="users" size={14} /> Share{n ? ` (${n})` : ""}
      </button>
      {open && (
        <ShareDialog
          kind={kind}
          id={id}
          name={name}
          data={data.data}
          onChange={() => setRev((r) => r + 1)}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function ShareDialog({
  kind,
  id,
  name,
  data,
  onChange,
  onClose,
}: {
  kind: ShareKind;
  id: string;
  name: string;
  data: SharesOn;
  onChange: () => void;
  onClose: () => void;
}) {
  const groups = useJson<GroupSummary[]>("/api/groups").data ?? [];
  const [withKind, setWithKind] = useState<"user" | "group" | "link">("user");
  const [who, setWho] = useState("");
  const [level, setLevel] = useState<Level>("view");
  const [days, setDays] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const act = async (fn: () => Promise<unknown>) => {
    setError("");
    setBusy(true);
    try {
      await fn();
      onChange();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    act(async () => {
      await apiJson("/api/shares", "POST", {
        kind,
        target_id: id,
        with: { kind: withKind, id: withKind === "link" ? "" : who },
        level: withKind === "link" ? "view" : level,
        expires_days: days,
      });
      setWho("");
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal share-dialog" role="dialog" aria-label={`Share ${name}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Share {name}</h3>
          <button className="btn-sm btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <p className="hint">
          {kind === "folder"
            ? "Everything filed in this folder and its subfolders, as it is now and as it changes."
            : kind === "library"
              ? "Everything charged to this group and its subgroups."
              : "Only this " + kind + "."}{" "}
          Prints still follow the printers' access rules and the sender's own limits.
        </p>

        {data.shares.length === 0 ? (
          <p className="hint">Not shared with anyone yet.</p>
        ) : (
          <ul className="share-list">
            {data.shares.map((s) => (
              <li key={s.id}>
                <span>
                  <strong>{s.who}</strong> <span className="status-badge">{s.level}</span>
                  {s.expires_at && <span className="hint"> until {localDate(s.expires_at)}</span>}
                  {s.url && (
                    <span className="share-url">
                      <code>{s.url}</code>
                      <button className="btn-sm btn-ghost" onClick={() => navigator.clipboard?.writeText(s.url!).catch(() => {})}>
                        Copy
                      </button>
                    </span>
                  )}
                </span>
                <button className="btn-sm btn-danger" disabled={busy} onClick={() => act(() => apiJson(`/api/shares/${s.id}`, "DELETE"))}>
                  Stop sharing
                </button>
              </li>
            ))}
          </ul>
        )}

        <form className="access-form" onSubmit={add}>
          <div className="access-form-row">
            <SelectField
              label="With"
              value={withKind}
              onChange={(v) => {
                setWithKind(v as typeof withKind);
                setWho("");
              }}
              options={[
                { id: "user", label: "A person" },
                { id: "group", label: "A group (and its subgroups)" },
                ...(data.public_links ? [{ id: "link", label: "Anyone with a link" }] : []),
              ]}
              hint={
                !data.public_links && kind !== "library"
                  ? "Public links are off here (the group's settings, or the site's)."
                  : undefined
              }
            />
            {withKind === "user" && (
              <InputField label="Username" value={who} onChange={setWho} required autoComplete="off" />
            )}
            {withKind === "group" && (
              <SelectField
                label="Group"
                value={who}
                onChange={setWho}
                placeholder="Choose…"
                options={groups.map((g) => ({ id: g.id, label: g.path }))}
                required
              />
            )}
          </div>
          {withKind === "link" ? (
            <p className="hint">
              A link anyone can open, even from outside, without an account: names, facts and plate pictures only,
              no files.
            </p>
          ) : (
            <RadioRows
              label="They may"
              value={level}
              onChange={(v) => setLevel(v as typeof level)}
              options={LEVELS.map(([id, label, detail]) => ({ id, label, detail }))}
            />
          )}
          <NumberInput
            label="For how long (days, empty = until you stop it)"
            value={days}
            onChange={setDays}
            min={1}
            max={3650}
            whole
          />
          {error && <p className="printer-error">{error}</p>}
          <div className="modal-actions">
            <button className="btn-sm" type="button" onClick={onClose}>
              Done
            </button>
            <button className="btn-primary btn-inline" type="submit" disabled={busy}>
              {withKind === "link" ? "Make a link" : "Share"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
