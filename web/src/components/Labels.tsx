// Label chips, the picker that puts labels on an item, and the label
// filter for lists (web/src/labels.ts, src/labels.rs).
import { useRef, useState } from "react";
import { Dialog, Popover } from "react-aria-components";
import { errorText } from "../api";
import type { Label, LabelKind } from "../labels";
import { createLabel, labelsOn, scopeText, setLabel, useLabels } from "../labels";
import Icon from "./Icon";
import { Tip } from "./Tip";
import { InputField } from "./FormFields";
import { ActionMenu, CheckField } from "./Choice";

export function LabelChip({ label, onRemove }: { label: Label; onRemove?: () => void }) {
  return (
    <span className={`label-chip label-${label.color}`}>
      {label.name}
      {onRemove && (
        <button
          type="button"
          className="label-chip-x"
          aria-label={`Remove ${label.name}`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onRemove();
          }}
        >
          ×
        </button>
      )}
    </span>
  );
}

/** The labels on an item, and (unless `readOnly`) a button to change them. */
export function ItemLabels({ kind, id, readOnly = false }: { kind: LabelKind; id: string; readOnly?: boolean }) {
  const d = useLabels();
  const on = labelsOn(d, kind, id);
  if (readOnly && on.length === 0) return null;
  return (
    <span className="item-labels">
      {on.map((l) => (
        <LabelChip key={l.id} label={l} />
      ))}
      {!readOnly && <LabelPicker kind={kind} id={id} />}
    </span>
  );
}

/** A small menu of every label this account sees, ticked when on the item. */
export function LabelPicker({ kind, id }: { kind: LabelKind; id: string }) {
  const d = useLabels();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const on = new Set(labelsOn(d, kind, id).map((l) => l.id));

  const toggle = async (l: Label) => {
    setError("");
    try {
      await setLabel(l.id, kind, id, !on.has(l.id));
    } catch (err) {
      setError(errorText(err));
    }
  };

  const make = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError("");
    try {
      const made = await createLabel({ name: name.trim(), color: "gray", scope: "user" });
      await setLabel(made.id, kind, id, true);
      setName("");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="label-picker" onClick={(e) => e.stopPropagation()}>
      <Tip text="Labels">
        <button
          ref={button}
          type="button"
          className="btn-sm btn-ghost btn-icon"
          aria-label="Labels"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <Icon name="tag" size={14} />
        </button>
      </Tip>
      {/* Over the page, not inside it: a short table would cut it off. */}
      <Popover className="select-popover" triggerRef={button} isOpen={open} onOpenChange={setOpen} placement="bottom start">
        <Dialog className="label-menu" aria-label="Labels">
          {(d?.labels ?? []).length === 0 && <p className="hint">No labels yet.</p>}
          {(d?.labels ?? []).map((l) => (
            <CheckField key={l.id} className="label-menu-item" selected={on.has(l.id)} onChange={() => toggle(l)}>
              <LabelChip label={l} />
              <span className="hint">{scopeText(l)}</span>
            </CheckField>
          ))}
          <form className="label-menu-new" onSubmit={make}>
            <InputField ariaLabel="New label" value={name} onChange={setName} placeholder="New label (only you)" maxLength={40} />
            <button className="btn-sm" type="submit" disabled={busy || !name.trim()}>
              Add
            </button>
          </form>
          {error && <p className="printer-error">{error}</p>}
        </Dialog>
      </Popover>
    </span>
  );
}

/** Pick labels to show only items carrying all of them. */
export function LabelFilter({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const d = useLabels();
  const labels = d?.labels ?? [];
  if (labels.length === 0) return null;
  const chosen = labels.filter((l) => value.includes(l.id));
  const rest = labels.filter((l) => !value.includes(l.id));
  return (
    <span className="label-filter">
      {chosen.map((l) => (
        <LabelChip key={l.id} label={l} onRemove={() => onChange(value.filter((v) => v !== l.id))} />
      ))}
      {rest.length > 0 && (
        <ActionMenu
          label={chosen.length ? "+ label" : "Label…"}
          ariaLabel="Filter by label"
          onAction={(id) => onChange([...value, id])}
          options={rest.map((l) => ({ id: l.id, label: l.name }))}
        />
      )}
    </span>
  );
}
