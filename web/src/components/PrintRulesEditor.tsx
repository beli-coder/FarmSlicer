import { useState } from "react";
import type { PrintRules } from "../printers";
import { InputField, NumberInput } from "./FormFields";

/** Max print time + allowed materials. Empty fields = no limit. */
export default function PrintRulesEditor({
  rules,
  onChange,
}: {
  rules: PrintRules;
  onChange: (rules: PrintRules) => void;
}) {
  const materials = (rules.materials ?? []).join(", ");
  // As typed, so a comma or a space isn't tidied away under the cursor.
  const [typed, setTyped] = useState({ text: materials, means: materials });
  return (
    <div className="rules-editor">
      <NumberInput
        label="Longest print without approval (hours)"
        value={rules.max_minutes != null ? +(rules.max_minutes / 60).toFixed(2) : null}
        onChange={(h) => onChange({ ...rules, max_minutes: h ? Math.round(h * 60) : undefined })}
        min={0.25}
        step={0.25}
        placeholder="No limit"
      />
      <InputField
        label="Materials allowed without approval"
        value={typed.means === materials ? typed.text : materials}
        onChange={(text) => {
          const list = text
            .split(",")
            .map((m) => m.trim())
            .filter(Boolean);
          setTyped({ text, means: list.join(", ") });
          onChange({ ...rules, materials: list.length > 0 ? list : undefined });
        }}
        placeholder="Any material"
        hint={
          <>
            As printers name them, comma-separated: <code>PLA, PLA-CF</code>. Prints outside the rules wait for an admin
            or a manager of the group to approve them.
          </>
        }
      />
    </div>
  );
}
