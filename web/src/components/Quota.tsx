import { METRICS, PERIODS, formatAmount, metricLabel } from "../groups";
import type { Metric, Period, QuotaLine, Rule } from "../groups";
import { NumberInput } from "./FormFields";
import { SelectField } from "./Choice";

/** Edit a list of quota rules. Every rule is optional; an empty list = no limits. */
export function QuotaRulesEditor({
  rules,
  onChange,
  disabled,
}: {
  rules: Rule[];
  onChange: (rules: Rule[]) => void;
  disabled?: boolean;
}) {
  const update = (i: number, patch: Partial<Rule>) =>
    onChange(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="quota-editor">
      {rules.length === 0 && <p className="hint">No limits.</p>}
      {rules.map((r, i) => (
        <div className="quota-rule" key={i}>
          <SelectField
            ariaLabel="Metric"
            value={r.metric}
            onChange={(v) => update(i, { metric: v as Metric })}
            options={METRICS.map((m) => ({ id: m.value, label: `${m.label}${m.unit ? ` (${m.unit})` : ""}` }))}
            disabled={disabled}
          />
          <NumberInput
            ariaLabel="Limit"
            value={Number.isFinite(r.limit) ? r.limit : 0}
            onChange={(v) => v !== null && update(i, { limit: v })}
            min={0}
            disabled={disabled}
          />
          <SelectField
            ariaLabel="Period"
            value={r.metric === "storage_mb" ? "total" : r.period}
            onChange={(v) => update(i, { period: v as Period })}
            options={PERIODS.map((p) => ({ id: p.value, label: p.label }))}
            disabled={disabled || r.metric === "storage_mb"}
          />
          <button
            type="button"
            className="btn-sm btn-danger"
            onClick={() => onChange(rules.filter((_, j) => j !== i))}
            disabled={disabled}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn-sm"
        onClick={() => onChange([...rules, { metric: "filament_g", period: "month", limit: 1000 }])}
        disabled={disabled}
      >
        Add a limit
      </button>
    </div>
  );
}

const SCOPE_LABEL: Record<QuotaLine["scope"], string> = {
  user: "You",
  member: "Per member",
  pool: "Shared pool",
};

/** Quota usage: one row per applicable rule, with a fill bar. */
export function UsageLines({ lines, showGroup = true }: { lines: QuotaLine[]; showGroup?: boolean }) {
  if (lines.length === 0) return <p className="hint">No limits apply.</p>;
  return (
    <table className="data-table usage-table">
      <thead>
        <tr>
          <th>Limit</th>
          {showGroup && <th>Group</th>}
          <th>Used</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l, i) => {
          const pct = l.limit > 0 ? Math.min(100, (l.used / l.limit) * 100) : 100;
          const period = l.metric === "storage_mb" ? "in total" : PERIODS.find((p) => p.value === l.period)?.label;
          return (
            <tr key={i}>
              <td>
                {SCOPE_LABEL[l.scope]}: {metricLabel(l.metric)} {period}
              </td>
              {showGroup && <td>{l.group_name ?? "—"}</td>}
              <td>
                {formatAmount(l.metric, l.used)} of {formatAmount(l.metric, l.limit)}
              </td>
              <td className="usage-bar-cell">
                <div className="progress-bar">
                  <div
                    className={`progress-fill${l.used >= l.limit ? " progress-full" : ""}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
