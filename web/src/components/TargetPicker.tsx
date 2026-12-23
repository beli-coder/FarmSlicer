// "Print on": what the Slice page slices for (src/printTargets.ts). The
// chosen target as one card; Change opens the list: printers (free first),
// any printer of a model, or no particular printer.

import { useId, useState } from "react";
import {
  Button,
  Dialog,
  DialogTrigger,
  Header,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  Popover,
  Text,
} from "react-aria-components";
import type { PrinterStatus } from "../printers";
import {
  accessText,
  groupLine,
  isOpen,
  parseTargetKey,
  pickerOrder,
  printerLine,
  printerState,
  targetGroups,
  targetKey,
  typeGroups,
  typeName,
  type Target,
  type TargetPrinter,
} from "../printTargets";

interface Props {
  printers: TargetPrinter[];
  statuses: PrinterStatus[];
  target: Target;
  onChange: (target: Target) => void;
  /** No particular printer: the model and nozzle it slices for. */
  model: string;
  nozzle: string;
  disabled?: boolean;
  /** The id of the field's visible label ("Print on"). */
  labelId?: string;
}

function StatePill({ status }: { status: PrinterStatus | undefined }) {
  const { label, tone } = printerState(status);
  return (
    <span className={`printer-state tone-${tone}`}>
      <span className={`status-dot status-${tone}`} />
      {label}
    </span>
  );
}

/** Why a printer is limited for this account: nothing when it isn't.
 *  `noteOnly` under "Not open to you", which says the rest. */
function AccessNote({ printer, noteOnly }: { printer: TargetPrinter; noteOnly?: boolean }) {
  const note = printer.access?.note;
  const text = noteOnly ? note && note[0].toUpperCase() + note.slice(1) : accessText(printer.access);
  if (!text) return null;
  return <span className={`target-access${isOpen(printer) ? "" : " target-access-closed"}`}>{text}</span>;
}

function PrinterOption({ printer: p, status }: { printer: TargetPrinter; status: PrinterStatus | undefined }) {
  return (
    <ListBoxItem
      id={targetKey({ kind: "printer", id: p.id })}
      textValue={p.name}
      className="target-option"
      isDisabled={!isOpen(p)}
    >
      <span className="target-option-main">
        <span className="target-title">
          <Text slot="label">{p.name}</Text>
          {isOpen(p) && <StatePill status={status} />}
        </span>
        <Text slot="description" className="hint">
          {printerLine(p)}
          <AccessNote printer={p} noteOnly={!isOpen(p)} />
        </Text>
      </span>
    </ListBoxItem>
  );
}

export default function TargetPicker({ printers, statuses, target, onChange, model, nozzle, disabled, labelId }: Props) {
  const [open, setOpen] = useState(false);
  const cardId = useId();
  const statusOf = (id: string) => statuses.find((s) => s.printer_id === id);
  const groups = typeGroups(printers);
  const ordered = pickerOrder(printers, statuses);
  const available = ordered.filter(isOpen);
  const closed = ordered.filter((p) => !isOpen(p));
  const chosen = target.kind === "printer" ? printers.find((p) => p.id === target.id) : undefined;
  const group =
    target.kind === "type"
      ? targetGroups(printers).find((g) => g.model === target.model && g.nozzle === target.nozzle)
      : undefined;

  let card;
  if (chosen) {
    card = (
      <span className="target-card-main">
        <span className="target-title">
          <strong>{chosen.name}</strong>
          <StatePill status={statusOf(chosen.id)} />
        </span>
        <span className="hint">{printerLine(chosen)}</span>
        <AccessNote printer={chosen} />
      </span>
    );
  } else if (target.kind === "type") {
    card = (
      <span className="target-card-main">
        <strong>{typeName(target.model, target.nozzle)}</strong>
        <span className="hint">
          {group ? groupLine(group, statuses) : "No printers of this model and nozzle right now"}
        </span>
      </span>
    );
  } else {
    card = (
      <span className="target-card-main">
        <strong>{printers.length > 0 ? "Choose a printer" : "No printers added yet"}</strong>
        <span className="hint">
          {model ? `For now: ${model}${nozzle ? ` · ${nozzle} mm` : ""}` : "Choose a printer model below"}
        </span>
      </span>
    );
  }

  if (printers.length === 0)
    return (
      <div className="target-card target-card-unset" id={cardId}>
        {card}
      </div>
    );

  return (
    <DialogTrigger isOpen={open} onOpenChange={setOpen}>
      <Button
        className={`target-card${target.kind === "none" ? " target-card-unset" : ""}`}
        isDisabled={disabled}
        aria-labelledby={labelId ? `${labelId} ${cardId}` : undefined}
      >
        <span className="target-card-body" id={cardId}>
          {card}
        </span>
        <span className="target-card-change">Change</span>
      </Button>
      <Popover placement="bottom start" className="target-popover">
        <Dialog aria-label="Print on" className="target-dialog">
          <ListBox
            aria-label="Print on"
            className="target-list-box"
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[targetKey(target)]}
            onSelectionChange={(keys) => {
              if (keys === "all") return;
              const [key] = [...keys];
              if (key !== undefined) onChange(parseTargetKey(String(key)));
              setOpen(false);
            }}
          >
            {available.length > 0 && (
              <ListBoxSection>
                <Header className="target-list-header">Printers</Header>
                {available.map((p) => (
                  <PrinterOption key={p.id} printer={p} status={statusOf(p.id)} />
                ))}
              </ListBoxSection>
            )}
            {groups.length > 0 && (
              <ListBoxSection>
                <Header className="target-list-header">Whichever is free</Header>
                {groups.map((g) => {
                  const t: Target = {
                    kind: "type",
                    model: g.model,
                    nozzle: g.nozzle,
                  };
                  return (
                    <ListBoxItem
                      key={targetKey(t)}
                      id={targetKey(t)}
                      textValue={typeName(g.model, g.nozzle)}
                      className="target-option"
                    >
                      <span className="target-option-main">
                        <Text slot="label">{typeName(g.model, g.nozzle)}</Text>
                        <Text slot="description" className="hint">
                          {groupLine(g, statuses)}
                        </Text>
                      </span>
                    </ListBoxItem>
                  );
                })}
              </ListBoxSection>
            )}
            <ListBoxSection>
              <Header className="target-list-header">Not sure yet</Header>
              <ListBoxItem id="none" textValue="No particular printer" className="target-option">
                <span className="target-option-main">
                  <Text slot="label">No particular printer</Text>
                  <Text slot="description" className="hint">
                    Pick a model and nozzle yourself
                  </Text>
                </span>
              </ListBoxItem>
            </ListBoxSection>
            {closed.length > 0 && (
              <ListBoxSection>
                <Header className="target-list-header">Not open to you</Header>
                {closed.map((p) => (
                  <PrinterOption key={p.id} printer={p} status={statusOf(p.id)} />
                ))}
              </ListBoxSection>
            )}
          </ListBox>
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
