import { useState } from "react";
import { apiJson } from "../auth";
import { errorText, useJson } from "../api";
import { QuotaRulesEditor } from "../components/Quota";
import type { Rule } from "../groups";
import PrintRulesEditor from "../components/PrintRulesEditor";
import PoolsEditor from "../components/PoolsEditor";
import { UPLOAD_POLICIES, type GcodeLimits, type Prices, type PrintRules, type UploadPolicy } from "../printers";
import PageHeader from "../components/PageHeader";
import { InputField, NumberInput } from "../components/FormFields";
import { CheckField, Choice, RadioRows, SelectField } from "../components/Choice";

interface SiteSettings {
  season_start: string;
  default_user_quotas: Rule[];
  default_guest_quotas: Rule[];
  guest_session_days: number;
  print_rules: PrintRules;
  filament_prices: Prices;
  guide_notes: string;
  uploads: UploadPolicy;
  gcode_limits: GcodeLimits;
  finished_outcome: "ask" | "good";
  requeue_failed: boolean;
  mixing: "none" | "group" | "any";
  public_shares: boolean;
  equipment_editors: "operators" | "printers" | "managers";
}

/** /settings (admins): site-wide defaults. Group-level settings live on each group's page. */
export default function SettingsPage() {
  const [rev, setRev] = useState(0);
  const settings = useJson<SiteSettings>("/api/settings", rev);
  if (settings.error) return <div className="page"><p className="login-error">{settings.error}</p></div>;
  if (!settings.data) return <div className="page"><p className="hint">Loading…</p></div>;
  return <SettingsForm key={rev} initial={settings.data} onSaved={() => setRev((r) => r + 1)} />;
}

function SettingsForm({ initial, onSaved }: { initial: SiteSettings; onSaved: () => void }) {
  const [s, setS] = useState(initial);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSaved(false);
    try {
      await apiJson("/api/settings", "PUT", s);
      setSaved(true);
      onSaved();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <div className="page page-narrow">
      <PageHeader title="Settings" icon="settings">
        Site-wide defaults. Groups have their own settings and limits (Groups page); a user's own limits can be
        changed on the Users page.
      </PageHeader>
      <form className="printer-form settings-form" onSubmit={save}>
        <InputField
          label="Season starts (MM-DD)"
          value={s.season_start}
          onChange={(v) => setS({ ...s, season_start: v })}
          required
          pattern="[0-1][0-9]-[0-3][0-9]"
          hint="For per-season limits and libraries, unless a group sets its own."
        />

        <h3>Default limits for every account</h3>
        <p className="hint">Each account's own jobs, wherever they're charged. Empty = no limit.</p>
        <QuotaRulesEditor rules={s.default_user_quotas} onChange={(r) => setS({ ...s, default_user_quotas: r })} />

        <h3>Default limits for guest accounts</h3>
        <p className="hint">Replace the above for guests (accounts without a passkey).</p>
        <QuotaRulesEditor rules={s.default_guest_quotas} onChange={(r) => setS({ ...s, default_guest_quotas: r })} />

        <NumberInput
          label="Guests stay signed in for (days)"
          value={s.guest_session_days}
          onChange={(v) => v !== null && setS({ ...s, guest_session_days: v })}
          min={1}
          max={3650}
          whole
          hint="Applies to new guest sign-ins."
        />

        <h3>Print rules</h3>
        <p className="hint">For personal jobs and for groups that set none.</p>
        <PrintRulesEditor rules={s.print_rules ?? {}} onChange={(r) => setS({ ...s, print_rules: r })} />

        <h3>Prints and the queue</h3>
        <Choice
          label="When a print finishes"
          value={s.finished_outcome}
          onChange={(v) => setS({ ...s, finished_outcome: v as SiteSettings["finished_outcome"] })}
          options={[
            { id: "ask", label: "Ask someone how it came out (unchecked until then)" },
            { id: "good", label: "Count every copy as good" },
          ]}
          hint="Prints the printer stops or fails are recorded as failed either way; anyone who may control a print can correct its record on the Prints page."
        />
        <CheckField selected={s.requeue_failed} onChange={(v) => setS({ ...s, requeue_failed: v })}>
          Put a plate back in the queue when its print fails
        </CheckField>
        <span className="hint">
          Otherwise the project shows the copies as missing, and someone queues them again (Projects page).
        </span>
        <Choice
          label="Parts of different projects on one plate"
          value={s.mixing}
          onChange={(v) => setS({ ...s, mixing: v as SiteSettings["mixing"] })}
          options={[
            { id: "none", label: "Never" },
            { id: "group", label: "Same group and client only" },
            { id: "any", label: "Any" },
          ]}
          hint="For plates FarmSlicer makes from projects' missing parts; a pool can set its own."
        />

        <CheckField selected={s.public_shares} onChange={(v) => setS({ ...s, public_shares: v })}>
          Allow public share links
        </CheckField>
        <span className="hint">
          People may then share a job, project or folder with anyone holding a link, even from outside the local
          network and without an account: names, facts and plate pictures only, no files. Groups can set their own (a
          group's Settings tab); this is the default, and the rule for personal jobs. Turning it off stops every link
          that follows it.
        </span>

        <RadioRows
          label="Who may change a printer's plate and nozzle"
          value={s.equipment_editors}
          onChange={(v) => setS({ ...s, equipment_editors: v as SiteSettings["equipment_editors"] })}
          options={[
            { id: "operators", label: "Its operators" },
            { id: "printers", label: "Anyone who may print on it" },
            { id: "managers", label: "Printer managers only" },
          ]}
          hint="From the Slice page, when someone swaps them. Printers that report their nozzle (Bambu, Klipper, PrusaLink) set it themselves. Printer managers always may."
        />

        <h3>Printer pools</h3>
        <PoolsEditor />

        <h3>Sliced files and G-code checks</h3>
        <p className="hint">
          Every plate's G-code is checked before it's sent: FarmSlicer runs it through a model of the printer
          (its bed, its height, the filament's temperatures), and holds Bambu printers' G-code to what Bambu's
          own G-code does. Plates it can't read safely are never sent; plates that do something unusual wait for
          an admin's approval.
        </p>
        <SelectField
          label="Uploaded sliced files (.gcode.3mf)"
          value={s.uploads}
          onChange={(v) => setS({ ...s, uploads: v as UploadPolicy })}
          options={UPLOAD_POLICIES.map(([v, label]) => ({ id: v, label }))}
          hint="For personal jobs and groups that set none. Admins and group managers are exempt."
        />
        <GcodeLimitsEditor limits={s.gcode_limits} onChange={(l) => setS({ ...s, gcode_limits: l })} />

        <h3>Guide</h3>
        <InputField
          label="Notes for the Guide page"
          value={s.guide_notes ?? ""}
          onChange={(v) => setS({ ...s, guide_notes: v })}
          rows={8}
          placeholder="Opening hours, who to ask, where the build plates live, which printers are for what…"
          maxLength={20000}
          hint="Plain text; blank lines start paragraphs, links work."
        />

        <h3>Filament prices</h3>
        <p className="hint">Per kilogram, for the cost estimates on jobs and prints.</p>
        <PricesEditor prices={s.filament_prices} onChange={(p) => setS({ ...s, filament_prices: p })} />

        <button className="btn-primary" type="submit">
          Save
        </button>
        {saved && <p className="hint">Saved.</p>}
        {error && <p className="login-error">{error}</p>}
      </form>
    </div>
  );
}

function GcodeLimitsEditor({ limits, onChange }: { limits: GcodeLimits; onChange: (l: GcodeLimits) => void }) {
  const field = (key: keyof GcodeLimits, label: string, hint: string, unit: string, scale: number, min: number, max: number) => (
    <NumberInput
      key={key}
      label={`${label} (${unit})`}
      value={Math.round((limits[key] / scale) * 100) / 100}
      onChange={(v) => v !== null && onChange({ ...limits, [key]: v * scale })}
      min={min}
      max={max}
      hint={hint}
    />
  );
  return (
    <>
      {field("max_dwell_sec", "Longest single pause", "A longer G4 or M400 wait needs review.", "minutes", 60, 1, 1440)}
      {field(
        "max_heated_idle_sec",
        "Longest a heater may stay on with nothing printed",
        "Longer needs review.",
        "minutes",
        60,
        1,
        1440,
      )}
      {field(
        "nozzle_margin_c",
        "Nozzle margin",
        "How far past the hottest vendor profile of a material the nozzle may go.",
        "°C",
        1,
        0,
        50,
      )}
      {field("bed_margin_c", "Plate margin", "The same for the plate.", "°C", 1, 0, 50)}
      {field(
        "reach_margin_mm",
        "Reach margin",
        "How far past the printer's own G-code moves (and its print area) the nozzle may go.",
        "mm",
        1,
        0,
        50,
      )}
    </>
  );
}

function PricesEditor({ prices, onChange }: { prices: Prices; onChange: (p: Prices) => void }) {
  const [newMaterial, setNewMaterial] = useState("");
  const rows = Object.entries(prices.per_kg);
  const setPrice = (material: string, value: number) =>
    onChange({ ...prices, per_kg: { ...prices.per_kg, [material]: value } });
  const remove = (material: string) => {
    const per_kg = { ...prices.per_kg };
    delete per_kg[material];
    onChange({ ...prices, per_kg });
  };
  return (
    <div className="prices-editor">
      <InputField
        label="Currency symbol"
        value={prices.currency}
        onChange={(v) => onChange({ ...prices, currency: v })}
        maxLength={8}
      />
      <NumberInput
        label={`Any other material (${prices.currency}/kg)`}
        value={prices.default_per_kg}
        onChange={(v) => v !== null && onChange({ ...prices, default_per_kg: v })}
        min={0}
        step={0.01}
      />
      <table className="data-table">
        <thead>
          <tr>
            <th>Material</th>
            <th>{prices.currency}/kg</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([material, price]) => (
            <tr key={material}>
              <td>{material}</td>
              <td>
                <NumberInput ariaLabel={`${material} per kilogram`} value={price} onChange={(v) => v !== null && setPrice(material, v)} min={0} step={0.01} />
              </td>
              <td>
                <button type="button" className="btn-sm" onClick={() => remove(material)}>
                  Remove
                </button>
              </td>
            </tr>
          ))}
          <tr>
            <td>
              <InputField ariaLabel="New material" value={newMaterial} onChange={setNewMaterial} placeholder="e.g. PETG-HF" />
            </td>
            <td colSpan={2}>
              <button
                type="button"
                className="btn-sm"
                disabled={!newMaterial.trim() || newMaterial.trim() in prices.per_kg}
                onClick={() => {
                  setPrice(newMaterial.trim(), prices.default_per_kg);
                  setNewMaterial("");
                }}
              >
                Add material
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
