import { Group, Input, NumberField } from "react-aria-components";
import { isPercent, sameValue, settingNumber, settingValue, stepFor } from "../settingValue";
import { CheckField, SelectField } from "./Choice";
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

const NUMBER_FORMAT = { useGrouping: false, maximumFractionDigits: 6 } as const;
const WHOLE_FORMAT = { useGrouping: false, maximumFractionDigits: 0 } as const;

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

export default function SettingInput({ setting, defaultValue, value, onChange }: Props) {
  const profileValue = parseOrcaValue(defaultValue);
  const resolved = value ?? profileValue;
  const isOverridden = value !== undefined;
  const on = resolved === "1" || resolved === "true";
  // A size given as a share ("105%"): its limits in mm don't apply.
  const share = setting.type !== "percent" && isPercent(setting, resolved);
  const unit = share || setting.type === "percent" ? "%" : setting.unit;

  const handleChange = (next: string) => onChange(setting.key, sameValue(next, profileValue) ? undefined : next);
  const reset = () => onChange(setting.key, undefined);

  let control;
  if (setting.type === "bool") {
    control = (
      <CheckField ariaLabel={setting.label} selected={on} onChange={(v) => handleChange(v ? "1" : "0")}>
        {on ? "On" : "Off"}
      </CheckField>
    );
  } else if (setting.type === "enum") {
    const options = setting.options ?? [];
    // A profile can have a value this list doesn't know: show it anyway.
    const all = resolved && !options.includes(resolved) ? [...options, resolved] : options;
    control = (
      <SelectField
        ariaLabel={setting.label}
        value={resolved}
        onChange={handleChange}
        options={all.map((o) => ({ id: o, label: o }))}
      />
    );
  } else {
    const n = settingNumber(resolved);
    control = (
      <NumberField
        className="number-field setting-number"
        aria-label={unit ? `${setting.label} (${unit})` : setting.label}
        value={n}
        // Nothing typed: back to the profile's.
        onChange={(v) => (Number.isFinite(v) ? handleChange(settingValue(setting, resolved, v)) : reset())}
        // As typed ("snap" would round it to a step); `settingValue` keeps it in range.
        commitBehavior="validate"
        validationBehavior="aria"
        step={stepFor(setting, n)}
        minValue={setting.min}
        maxValue={share ? undefined : setting.max}
        formatOptions={setting.type === "int" ? WHOLE_FORMAT : NUMBER_FORMAT}
      >
        <Group className="number-group">
          <Input />
        </Group>
      </NumberField>
    );
  }

  return (
    <div className={`override-row${isOverridden ? " setting-modified" : ""}`}>
      <div className="setting-label">
        <span>{setting.label}</span>
        {unit && <span className="setting-unit">{unit}</span>}
      </div>
      <div className="setting-control">
        {control}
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
