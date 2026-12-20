// One filament of the job (the Slice page's filament list): the button
// shows it; the list offers what the target has loaded first, then every
// other profile for the machine, searchable (src/filaments.ts).

import { useMemo, useState } from "react";
import {
  Button,
  Dialog,
  DialogTrigger,
  Header,
  Input,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  Popover,
  SearchField,
  Text,
} from "react-aria-components";
import { filamentDisplayName, materialType, offerOrder, spoolLine, type LoadedSpool } from "../filaments";
import Icon from "./Icon";
import { nozzleSide } from "../printers";
import type { FilamentOption } from "../supports";

/** What picking gives: a profile, and from a spool its colour and where it is. */
export interface FilamentPick {
  name: string;
  color?: string;
  spool?: LoadedSpool;
}

interface Props {
  /** "Filament 1", for screen readers. */
  label: string;
  value: string;
  /** Under the name: the spool it came from, or the material. */
  detail?: string;
  filaments: FilamentOption[];
  /** The machine's maker ("Bambu"): its own profiles come first. */
  maker: string;
  spools: LoadedSpool[];
  /** "Loaded on X1C-2", "Loaded on X1 Carbon printers"; "" = no loaded section. */
  loadedTitle: string;
  /** Why there's no loaded section (a printer that doesn't report spools). */
  loadedNote?: string;
  onPick: (pick: FilamentPick) => void;
  disabled?: boolean;
}

const matches = (q: string, ...texts: (string | null | undefined)[]) =>
  !q || texts.some((t) => t?.toLowerCase().includes(q));

export default function FilamentPicker(props: Props) {
  const { label, value, detail, filaments, maker, spools, loadedTitle, loadedNote, onPick, disabled } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();

  // Loaded spools, by nozzle on dual-nozzle printers.
  const loadedSections = useMemo(() => {
    const shown = spools.filter((s) => matches(q, s.label, s.material, s.profile?.name));
    const nozzles = [...new Set(shown.map((s) => s.nozzle))];
    return nozzles.map((n) => ({
      title: n == null ? loadedTitle : `${loadedTitle} · ${nozzleSide(n)} nozzle`,
      spools: shown.filter((s) => s.nozzle === n),
    }));
  }, [spools, q, loadedTitle]);

  // Everything else, by material.
  const otherSections = useMemo(() => {
    const byMaterial = new Map<string, FilamentOption[]>();
    for (const f of offerOrder(filaments, maker)) {
      if (!matches(q, f.name, f.material, f.tray_material)) continue;
      // By name ("Rapid TPU 95A" names no known material first), else the profile's own type.
      const byName = materialType(f.name);
      const m = byName !== "Other" ? byName : (f.material?.toUpperCase() || "Other");
      byMaterial.set(m, [...(byMaterial.get(m) ?? []), f]);
    }
    // PLA first, Other last.
    const rank = (m: string) => (m === "PLA" ? 0 : m === "Other" ? 2 : 1);
    return [...byMaterial].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
  }, [filaments, maker, q]);

  const pick = (key: string) => {
    if (key.startsWith("spool:")) {
      const spool = spools.find((s) => `spool:${s.key}` === key);
      if (spool?.profile) onPick({ name: spool.profile.name, color: spool.color ?? undefined, spool });
    } else if (key.startsWith("profile:")) {
      onPick({ name: key.slice("profile:".length) });
    }
    setOpen(false);
    setQuery("");
  };

  return (
    <DialogTrigger
      isOpen={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQuery("");
      }}
    >
      <Button className="filament-pick" isDisabled={disabled} aria-label={`${label}: ${value ? filamentDisplayName(value) : "none"}`}>
        <span className="filament-pick-main">
          <span className="filament-pick-name">{value ? filamentDisplayName(value) : "Choose a filament"}</span>
          {detail && <span className="hint">{detail}</span>}
        </span>
        <span className="target-card-change">Change</span>
      </Button>
      <Popover placement="bottom start" className="target-popover filament-popover">
        <Dialog aria-label={label} className="target-dialog">
          <SearchField aria-label="Search filaments" value={query} onChange={setQuery} className="filament-search" autoFocus>
            <Input placeholder="Search filaments" />
          </SearchField>
          {loadedNote && <p className="hint filament-popover-note">{loadedNote}</p>}
          <ListBox
            aria-label={label}
            className="target-list-box"
            onAction={(key) => pick(String(key))}
            renderEmptyState={() => <p className="hint filament-popover-note">No filament matches “{query}”.</p>}
          >
            {loadedSections.map((section) => (
              <ListBoxSection key={section.title} id={section.title}>
                <Header className="target-list-header">{section.title}</Header>
                {section.spools.map((s) => (
                  <ListBoxItem
                    key={s.key}
                    id={`spool:${s.key}`}
                    textValue={`${s.label} ${s.material}`}
                    className="target-option"
                    isDisabled={!s.profile}
                  >
                    <span className="filament-swatch" style={{ background: s.color ?? "transparent" }} aria-hidden="true" />
                    <span className="target-option-main">
                      <Text slot="label">
                        {s.label}
                        {s.specialty && (
                          <span className="specialty-tag">
                            <Icon name="sparkles" size={10} /> Specialty
                          </span>
                        )}
                      </Text>
                      <Text slot="description" className="hint">
                        {s.profile ? spoolLine(s) : `${s.material}: no profile for it on this printer`}
                      </Text>
                    </span>
                  </ListBoxItem>
                ))}
              </ListBoxSection>
            ))}
            {otherSections.map(([material, list]) => (
              <ListBoxSection key={material} id={`other:${material}`}>
                <Header className="target-list-header">
                  {loadedSections.length > 0 ? `Not loaded · ${material}` : material}
                </Header>
                {list.map((f) => (
                  <ListBoxItem
                    key={f.name}
                    id={`profile:${f.name}`}
                    textValue={filamentDisplayName(f.name)}
                    className={`target-option${f.name === value ? " is-current" : ""}`}
                  >
                    <span className="target-option-main">
                      <Text slot="label">
                        {filamentDisplayName(f.name)}
                        {f.specialty && (
                          <span className="specialty-tag">
                            <Icon name="sparkles" size={10} /> Specialty
                          </span>
                        )}
                      </Text>
                    </span>
                  </ListBoxItem>
                ))}
              </ListBoxSection>
            ))}
          </ListBox>
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
