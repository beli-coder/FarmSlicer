// Numbers in profile settings (components/SettingInput.tsx): what a typed
// number becomes, and how far the arrow keys move it. Pure:
// web/test/setting-value.test.ts.

export interface NumberSetting {
  type: string;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
}

/** Some settings that are usually a size can be a share of another instead
 *  (a line width of "105%"). */
export const isPercent = (s: NumberSetting, current: string) => s.type === "percent" || current.trim().endsWith("%");

/** A size given as a share ("105%"): its limits in mm don't apply. */
export const isShare = (s: NumberSetting, value: string) => s.type !== "percent" && isPercent(s, value);

export const settingUnit = (s: NumberSetting, value: string) => (isPercent(s, value) ? "%" : s.unit);

/** The number in a setting's value; NaN when there's none. */
export const settingNumber = (value: string) => {
  const text = value.replace("%", "").trim();
  return text === "" ? NaN : Number(text);
};

/** What to store for a typed number, kept within the setting's limits. */
export function settingValue(s: NumberSetting, current: string, n: number): string {
  // A share stays one, unless the number only makes sense as a length
  // (0.42 in place of "105%").
  if (isShare(s, current) && !(s.unit === "mm" && s.max !== undefined && n <= s.max))
    return `${Math.max(0, n)}%`;
  const within = Math.min(s.max ?? Infinity, Math.max(s.min ?? -Infinity, n));
  return s.type === "percent" ? `${within}%` : String(within);
}

/** A config value as text: a list's first ("" when there's none). */
export function firstValue(raw: unknown): string {
  if (raw === undefined || raw === null) return "";
  if (Array.isArray(raw)) return String(raw[0] ?? "");
  if (typeof raw !== "string") return String(raw);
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

/** What a setting is without an override. A filament's own retraction (and
 *  the like) can be "nil": the printer's then applies, under the same key
 *  without `filament_`. */
export function inheritedValue(config: Record<string, unknown> | null, key: string): string {
  const own = firstValue(config?.[key]);
  if (own !== "nil") return own;
  const printers = firstValue(config?.[key.replace(/^filament_/, "")]);
  return printers === "nil" ? "" : printers;
}

const decimals = (n: number) => (String(n).split(".")[1] ?? "").length;

/** The step for the arrow keys: the setting's own while the value is on it,
 *  else fine enough for the value (profiles have 0.42 where the step is
 *  0.05), so no value is treated as a mistake. */
export function stepFor(s: NumberSetting, n: number): number {
  const step = s.step ?? 1;
  const min = s.min ?? 0;
  if (!Number.isFinite(n)) return step;
  const steps = (n - min) / step;
  if (Math.abs(steps - Math.round(steps)) < 1e-6) return step;
  return 10 ** -Math.max(decimals(n), decimals(min));
}

/** Two values that mean the same ("0.20" and "0.2"). */
export function sameValue(a: string, b: string): boolean {
  if (a === b) return true;
  const [x, y] = [settingNumber(a), settingNumber(b)];
  return a.trim().endsWith("%") === b.trim().endsWith("%") && x === y;
}
