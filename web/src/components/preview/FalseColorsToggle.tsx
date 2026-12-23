import { Checkbox } from "react-aria-components";

/** The filament view's "False colours" (useFalseColors.ts). */
export default function FalseColorsToggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <Checkbox className="gp-false-colors rac-check" isSelected={on} onChange={onChange}>
      <span className="check-box" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="M5 12.5l4.5 4.5L19 7" />
        </svg>
      </span>
      False colours (easier to tell apart)
    </Checkbox>
  );
}
