// Number, text, and slider fields on React Aria, for controls that act on
// something as they're used (the 3D view's panels, the G-code preview).
// Choices are in Choice.tsx, profile settings in SettingInput.tsx.

import { useRef, useState, type KeyboardEvent } from "react";
import {
  Group,
  Input,
  NumberField,
  Slider,
  SliderFill,
  SliderThumb,
  SliderTrack,
  TextField,
} from "react-aria-components";
import { clampNumber, shownNumber } from "../fieldNumber";
import { stepFor } from "../settingValue";

const NUMBER_FORMAT = { useGrouping: false, maximumFractionDigits: 6 } as const;
const WHOLE_FORMAT = { useGrouping: false, maximumFractionDigits: 0 } as const;
const STEP_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);

/**
 * A number that commits once per change: on Enter, on leaving the field, or
 * when an arrow key is let go, however long it was held (`live`: on every
 * step). Escape puts the old value back.
 */
export function NumberBox({
  label,
  axis,
  value,
  onCommit,
  onClear,
  digits = 2,
  min,
  max,
  step,
  whole,
  live,
  disabled,
  className,
}: {
  /** For screen readers: "Position X (mm)". */
  label: string;
  /** A letter shown before the field. */
  axis?: string;
  value: number;
  onCommit: (v: number) => void;
  /** The field was emptied (without this, the old value comes back). */
  onClear?: () => void;
  /** Decimals for a value that wasn't typed (fieldNumber.ts). */
  digits?: number;
  min?: number;
  max?: number;
  /** What the arrow keys add; without it, they go to the next whole number. */
  step?: number;
  /** Whole numbers only. */
  whole?: boolean;
  live?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  /** Where the arrow keys have got to, before it's committed. */
  const [draft, setDraft] = useState<number | null>(null);
  const pending = useRef<number | null>(null);
  const mode = useRef<"typing" | "stepping" | "cancelled">("typing");
  const entered = useRef(false);
  const shown = draft ?? shownNumber(value, digits);

  const change = (v: number) => {
    if (mode.current === "cancelled") return;
    if (!Number.isFinite(v)) {
      onClear?.();
      return;
    }
    const n = clampNumber(v, min, max);
    if (mode.current === "stepping") {
      pending.current = n;
      setDraft(n);
    } else onCommit(n);
  };
  /** The arrow keys are done. */
  const settle = () => {
    const n = pending.current;
    pending.current = null;
    mode.current = "typing";
    setDraft(null);
    if (n !== null) onCommit(n);
  };
  // In the capture phase: before React Aria acts on the key.
  const keyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      pending.current = null;
      setDraft(null);
      mode.current = "cancelled";
      e.currentTarget.blur();
    } else if (e.key === "Enter") {
      if (pending.current !== null) settle();
      entered.current = true;
    } else if (STEP_KEYS.has(e.key) && !live) mode.current = "stepping";
  };
  // Enter leaves the field on the way up: React Aria commits on the way
  // down, and leaving there too would commit twice.
  const keyUp = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && entered.current) e.currentTarget.blur();
    else if (STEP_KEYS.has(e.key) && mode.current === "stepping") settle();
  };

  return (
    <NumberField
      className={`number-field${axis ? " number-axis" : ""}${className ? ` ${className}` : ""}`}
      aria-label={label}
      value={shown}
      onChange={change}
      // Never rounded to a step. With a `step`, only "validate" keeps what's
      // typed; without one it would call 12.5 a mistake, and "snap" only clamps.
      commitBehavior={step === undefined ? "snap" : "validate"}
      validationBehavior="aria"
      step={step === undefined ? undefined : stepFor({ type: "float", step, min }, shown)}
      minValue={min}
      maxValue={max}
      isDisabled={disabled}
      // The panels scroll under the pointer.
      isWheelDisabled
      formatOptions={whole ? WHOLE_FORMAT : NUMBER_FORMAT}
      onBlur={() => {
        entered.current = false;
        settle();
      }}
    >
      {axis && (
        <span className="number-axis-name" aria-hidden="true">
          {axis}
        </span>
      )}
      <Group className="number-group">
        <Input onKeyDownCapture={keyDown} onKeyUpCapture={keyUp} />
      </Group>
    </NumberField>
  );
}

/** A line of text that commits on Enter or on leaving it; Escape puts the old one back. */
export function TextBox({
  label,
  value,
  onCommit,
  className,
}: {
  label: string;
  value: string;
  /** Trimmed, never empty, never the same. */
  onCommit: (v: string) => void;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  return (
    <TextField
      className={`text-field${className ? ` ${className}` : ""}`}
      aria-label={label}
      value={draft ?? value}
      onChange={setDraft}
      onBlur={() => {
        const next = draft?.trim();
        setDraft(null);
        if (!cancelled.current && next && next !== value) onCommit(next);
        cancelled.current = false;
      }}
    >
      <Input
        onKeyDownCapture={(e) => {
          if ((e.key !== "Enter" && e.key !== "Escape") || e.nativeEvent.isComposing) return;
          cancelled.current = e.key === "Escape";
          e.currentTarget.blur();
        }}
      />
    </TextField>
  );
}

/** One value on a horizontal track, drawn like the preview's LayerSlider. */
export function SliderField({
  label,
  value,
  min,
  max,
  step = 1,
  fillFrom = min,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Where the filled part starts (0 for a tilt either way). */
  fillFrom?: number;
  /** How screen readers say it ({ style: "unit", unit: "degree" }). */
  format?: Intl.NumberFormatOptions;
  /** Every move, not only the last. */
  onChange: (v: number) => void;
}) {
  return (
    <Slider
      className="slider-field"
      aria-label={label}
      value={value}
      onChange={onChange}
      minValue={min}
      maxValue={max}
      step={step}
      formatOptions={format}
    >
      <SliderTrack className="slider-track">
        <SliderFill className="slider-fill" offset={fillFrom} />
        <SliderThumb className="slider-thumb" />
      </SliderTrack>
    </Slider>
  );
}
