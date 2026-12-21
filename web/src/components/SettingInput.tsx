import { isShare, sameValue, settingNumber, settingUnit, settingValue } from "../settingValue";
import { CheckField, SelectField } from "./Choice";
import { NumberBox } from "./Fields";
import { Tip } from "./Tip";

interface SettingDef {
  key: string;
  label: string;
  type: "float" | "int" | "bool" | "enum" | "percent";
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  category: string;
  common: boolean;
}

interface Props {
  setting: SettingDef;
  defaultValue: unknown;
  value: string | undefined;
  onChange: (key: string, value: string | undefined) => void;
}

function parseOrcaValue(raw: unknown): string {
  if (raw === undefined || raw === null) return "";
  if (typeof raw !== "string") {
    if (Array.isArray(raw)) return String(raw[0] ?? "");
    return String(raw);
  }
  if (raw.startsWith("[")) {
    try {
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? String(arr[0] ?? "") : raw;
    } catch {
      return raw;
    }
  }
  return raw;
}

/** One setting's control: a box, a list, or a number. */
export function SettingControl({
  setting,
  value,
  onChange,
  onClear,
  dark,
}: {
  setting: SettingDef;
  value: string;
  onChange: (value: string) => void;
  /** A number was emptied (without this, the old one comes back). */
  onClear?: () => void;
  /** In the 3D view, dark in both themes. */
  dark?: boolean;
}) {
  if (setting.type === "bool") {
    const on = value === "1" || value === "true";
    return (
      <CheckField ariaLabel={setting.label} selected={on} onChange={(v) => onChange(v ? "1" : "0")}>
        {on ? "On" : "Off"}
      </CheckField>
    );
  }
  if (setting.type === "enum") {
    const options = setting.options ?? [];
    // A profile can have a value this list doesn't know: show it anyway.
    const all = value && !options.includes(value) ? [...options, value] : options;
    return (
      <SelectField
        ariaLabel={setting.label}
        value={value}
        onChange={onChange}
        options={all.map((o) => ({ id: o, label: o }))}
        dark={dark}
      />
    );
  }
  const unit = settingUnit(setting, value);
  return (
    <NumberBox
      className="setting-number"
      label={unit ? `${setting.label} (${unit})` : setting.label}
      value={settingNumber(value)}
      digits={6}
      // As typed; `settingValue` keeps it in range.
      onCommit={(v) => onChange(settingValue(setting, value, v))}
      onClear={onClear}
      step={setting.step ?? 1}
      whole={setting.type === "int"}
      min={setting.min}
      max={isShare(setting, value) ? undefined : setting.max}
    />
  );
}

export default function SettingInput({ setting, defaultValue, value, onChange }: Props) {
  const profileValue = parseOrcaValue(defaultValue);
  const resolved = value ?? profileValue;
  const isOverridden = value !== undefined;
  const unit = settingUnit(setting, resolved);

  const handleChange = (next: string) => onChange(setting.key, sameValue(next, profileValue) ? undefined : next);
  const reset = () => onChange(setting.key, undefined);

  return (
    <div className={`override-row${isOverridden ? " setting-modified" : ""}`}>
      <div className="setting-label">
        <span>{setting.label}</span>
        {unit && <span className="setting-unit">{unit}</span>}
      </div>
      <div className="setting-control">
        {/* Nothing typed: back to the profile's. */}
        <SettingControl setting={setting} value={resolved} onChange={handleChange} onClear={reset} />
        {isOverridden && (
          <Tip text="Reset to the profile's value">
            <button type="button" className="btn-reset" onClick={reset} aria-label={`Reset ${setting.label}`}>
              &times;
            </button>
          </Tip>
        )}
      </div>
    </div>
  );
}

export type { SettingDef };
