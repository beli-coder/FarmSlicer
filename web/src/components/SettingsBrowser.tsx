// The slicing settings (data/settings-schema.json) as a list to search and
// filter: the Slice page's (OverridesPanel), a profile's (ProfileEditor), and
// a model's own (viewer/ObjectPanel).

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Button, Disclosure, DisclosurePanel, Heading } from "react-aria-components";
import { groupSettings, searchSettings, settingScore, settingWords, type SettingGroup } from "../settingsSearch";
import { inheritedValue } from "../settingValue";
import { Chips } from "./Choice";
import { SearchField } from "./FormFields";
import SettingInput, { type SettingDef } from "./SettingInput";

type Scope = "common" | "all" | "changed";

interface Props {
  settings: SettingDef[];
  /** The values without the overrides (a merged config, or a profile). */
  defaults: Record<string, unknown> | null;
  overrides: Record<string, string>;
  /** `what` says it for an undo step: "Set Wall Loops". */
  onChange: (overrides: Record<string, string>, what: string) => void;
  /** Whose values apply without an override. */
  inherits?: string;
  /** What's searched, for screen readers: "Search print settings". */
  searchLabel: string;
  /** Start with the common settings; a search still looks in all of them. */
  commonFirst?: boolean;
  /** How all the settings are browsed: folded, or a category at a time. */
  layout?: "folded" | "tabs";
  readOnly?: boolean;
  /** Settings that are somewhere else on the page, and where, for a search
   *  that would have found them. */
  elsewhere?: { settings: SettingDef[]; note: string };
}

/** The text once it has stopped changing, so a screen reader isn't told
 *  about every letter typed. */
function useSettled(text: string, ms = 300): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), ms);
    return () => clearTimeout(timer);
  }, [text, ms]);
  return settled;
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const size = (groups: SettingGroup[]) => groups.reduce((n, g) => n + g.settings.length, 0);

/** A category's name and settings, without folding. */
function Category({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="overrides-category">
      <div className="overrides-category-label">{title}</div>
      {children}
    </div>
  );
}

export default function SettingsBrowser({
  settings,
  defaults,
  overrides,
  onChange,
  inherits = "the profile",
  searchLabel,
  commonFirst,
  layout = "folded",
  readOnly,
  elsewhere,
}: Props) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<Scope>(commonFirst ? "common" : "all");
  // Browsing all of them: the open categories, or the one tab.
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [tab, setTab] = useState(settings[0]?.category ?? "");

  const words = useMemo(() => settingWords(query), [query]);
  const searching = words.length > 0;

  const changed = useMemo(() => settings.filter((s) => s.key in overrides), [settings, overrides]);
  /** Overrides the list has no control for (an admin's G-code, say). */
  const others = useMemo(() => {
    const known = new Set([...settings, ...(elsewhere?.settings ?? [])].map((s) => s.key));
    return Object.keys(overrides).filter((k) => !known.has(k));
  }, [settings, elsewhere, overrides]);

  const groups = useMemo(() => {
    if (scope === "changed") return searchSettings(changed, query);
    if (searching) return searchSettings(settings, query);
    // A changed setting stays in sight among the common ones.
    return groupSettings(scope === "common" ? settings.filter((s) => s.common || s.key in overrides) : settings);
  }, [scope, changed, searching, query, settings, overrides]);
  const otherRows = others.filter((k) => words.every((w) => k.toLowerCase().includes(w)));
  const shown = size(groups) + otherRows.length;
  const unchanged = scope === "changed" && searching ? size(searchSettings(settings, query)) - size(groups) : 0;
  const isElsewhere = searching && elsewhere?.settings.some((s) => settingScore(s, words) > 0);

  let summary = "";
  if (searching && shown > 0) summary = `${count(shown, "setting")} found`;
  else if (searching) {
    summary = `No ${scope === "changed" ? "changed settings" : "settings"} match “${query.trim()}”.`;
    if (unchanged) summary += ` ${count(unchanged, "unchanged setting")} ${unchanged === 1 ? "does" : "do"}.`;
  } else if (shown === 0 && scope === "changed") summary = `No changes from ${inherits}.`;
  const status = useSettled(summary);

  const change = (key: string, value: string | undefined) => {
    const next = { ...overrides };
    if (value === undefined) delete next[key];
    else next[key] = value;
    const label = settings.find((s) => s.key === key)?.label ?? key;
    onChange(next, `${value === undefined ? "Reset" : "Set"} ${label}`);
  };

  const rows = (list: SettingDef[]) =>
    list.map((s) => (
      <SettingInput
        key={s.key}
        setting={s}
        defaultValue={inheritedValue(defaults, s.key)}
        value={overrides[s.key]}
        onChange={change}
        inherits={inherits}
        readOnly={readOnly}
      />
    ));
  const badge = (g: SettingGroup) => {
    const n = g.settings.filter((s) => s.key in overrides).length;
    return n > 0 && <span className="override-badge">{n} changed</span>;
  };
  const fold = (category: string, on: boolean) => {
    const next = new Set(open);
    if (on) next.add(category);
    else next.delete(category);
    setOpen(next);
  };

  const browsing = scope === "all" && !searching ? layout : null;
  const current = groups.find((g) => g.category === tab) ?? groups[0];

  return (
    <div className="settings-browser">
      <SearchField
        label={searchLabel}
        value={query}
        onChange={setQuery}
        placeholder="Search settings…"
        hideKeyboardOnEnter
      />
      {!readOnly && (
        <Chips
          ariaLabel="Which settings to show"
          value={scope}
          onChange={(s) => setScope(s as Scope)}
          options={[
            ...(commonFirst ? [{ id: "common", label: "Common" }] : []),
            { id: "all", label: "All" },
            { id: "changed", label: `Changed (${changed.length + others.length})` },
          ]}
        />
      )}

      <p className="hint settings-status" role="status">
        {summary && status}
      </p>
      {shown === 0 && (
        <div className="settings-empty">
          {searching && (
            <button type="button" className="btn-sm" onClick={() => setQuery("")}>
              Clear search
            </button>
          )}
          {scope === "changed" && (!searching || unchanged > 0) && (
            <button type="button" className="btn-sm" onClick={() => setScope("all")}>
              Show all
            </button>
          )}
        </div>
      )}
      {isElsewhere && <p className="hint">{elsewhere?.note}</p>}

      {browsing === "tabs" && (
        <div className="editor-categories">
          {groups.map((g) => (
            <button
              key={g.category}
              type="button"
              className={`editor-cat-btn ${g === current ? "active" : ""}`}
              aria-pressed={g === current}
              onClick={() => setTab(g.category)}
            >
              {g.category}
              {badge(g)}
            </button>
          ))}
        </div>
      )}

      <div className="settings-list">
        {browsing === "tabs" && current && rows(current.settings)}
        {browsing === "folded" &&
          groups.map((g) => (
            <Disclosure
              key={g.category}
              className="settings-group"
              isExpanded={open.has(g.category)}
              onExpandedChange={(on) => fold(g.category, on)}
            >
              <Heading className="settings-group-heading">
                <Button slot="trigger" className="more-settings-trigger">
                  <span className="more-settings-chevron" aria-hidden="true" />
                  {g.category}
                  {badge(g)}
                </Button>
              </Heading>
              <DisclosurePanel className="settings-group-panel">
                {open.has(g.category) && rows(g.settings)}
              </DisclosurePanel>
            </Disclosure>
          ))}
        {!browsing &&
          groups.map((g) => (
            <Category key={g.category} title={g.category}>
              {rows(g.settings)}
            </Category>
          ))}
        {otherRows.length > 0 && (
          <Category title="Other">
            {otherRows.map((key) => (
              <div key={key} className="override-row setting-modified">
                <span className="setting-other-key">{key}</span>
                <span className="setting-other-value">{overrides[key]}</span>
                {!readOnly && (
                  <button
                    type="button"
                    className="btn-reset"
                    onClick={() => change(key, undefined)}
                    aria-label={`Remove ${key}`}
                  >
                    &times;
                  </button>
                )}
              </div>
            ))}
          </Category>
        )}
      </div>
    </div>
  );
}
