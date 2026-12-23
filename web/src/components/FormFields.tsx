// Fields for forms and filters, on React Aria: text, search, numbers, dates,
// and a text field that offers a list. They change as they're typed in (a
// number when it's left, or on Enter). For controls that act on something at
// once, see Fields.tsx; for choices, Choice.tsx.

import { parseDate } from "@internationalized/date";
import { useMemo, useRef, type ReactNode } from "react";
import {
  Button,
  Calendar,
  CalendarCell,
  CalendarGrid,
  CalendarHeading,
  ComboBox,
  DateInput,
  DatePicker,
  DateSegment,
  Dialog,
  FieldError,
  Group,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  NumberField,
  Popover,
  SearchField as AriaSearchField,
  Text,
  TextArea,
  TextField,
} from "react-aria-components";
import { noteEdit } from "../appUpdate";
import { stepFor } from "../settingValue";
import Icon from "./Icon";

interface FormFieldProps {
  /** Shown above the field; omit it and give `ariaLabel` instead. */
  label?: ReactNode;
  ariaLabel?: string;
  /** A line under the field. */
  hint?: ReactNode;
  disabled?: boolean;
  required?: boolean;
  className?: string;
}

const fieldClass = (kind: string, className?: string) => `form-field ${kind}${className ? ` ${className}` : ""}`;

/** What's under a field: its explanation, then what's wrong with it. */
function FieldNotes({ hint }: { hint?: ReactNode }) {
  return (
    <>
      {hint && (
        <Text slot="description" className="hint">
          {hint}
        </Text>
      )}
      <FieldError className="field-error" />
    </>
  );
}

/** A line of text, or several with `rows`. */
export function InputField({
  label,
  ariaLabel,
  hint,
  value,
  onChange,
  type = "text",
  rows,
  placeholder,
  disabled,
  required,
  readOnly,
  autoFocus,
  autoComplete,
  maxLength,
  pattern,
  spellCheck,
  className,
}: FormFieldProps & {
  value: string;
  onChange: (v: string) => void;
  type?: "text" | "password";
  /** A box of this many lines. */
  rows?: number;
  placeholder?: string;
  readOnly?: boolean;
  autoFocus?: boolean;
  autoComplete?: string;
  maxLength?: number;
  /** A regular expression the whole value must match. */
  pattern?: string;
  spellCheck?: boolean;
}) {
  return (
    <TextField
      className={fieldClass("text-field", className)}
      aria-label={label ? undefined : ariaLabel}
      value={value}
      onChange={onChange}
      type={type}
      isDisabled={disabled}
      isRequired={required}
      isReadOnly={readOnly}
      autoFocus={autoFocus}
      autoComplete={autoComplete}
      maxLength={maxLength}
      pattern={pattern}
    >
      {label && <Label className="field-label">{label}</Label>}
      {rows ? (
        <TextArea rows={rows} placeholder={placeholder} spellCheck={spellCheck} />
      ) : (
        <Input placeholder={placeholder} spellCheck={spellCheck} />
      )}
      <FieldNotes hint={hint} />
    </TextField>
  );
}

/** Finds things in a list as it's typed in. Escape empties it. */
export function SearchField({
  label,
  value,
  onChange,
  placeholder,
  hideKeyboardOnEnter,
}: {
  /** For screen readers. */
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  /** On touch, Enter puts the keyboard away: it covers what was found. */
  hideKeyboardOnEnter?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const submit = () => {
    if (window.matchMedia("(pointer: coarse)").matches) input.current?.blur();
  };
  return (
    <AriaSearchField
      className="search-field"
      aria-label={label}
      value={value}
      onChange={onChange}
      onSubmit={hideKeyboardOnEnter ? submit : undefined}
    >
      <Icon name="search" />
      <Input ref={input} placeholder={placeholder} enterKeyHint="search" />
      {value && (
        <Button className="search-clear" aria-label="Clear">
          <Icon name="x" size={14} />
        </Button>
      )}
    </AriaSearchField>
  );
}

const NUMBER_FORMAT = { useGrouping: false, maximumFractionDigits: 6 } as const;
const WHOLE_FORMAT = { useGrouping: false, maximumFractionDigits: 0 } as const;

/** A number, or null while the field is empty. */
export function NumberInput({
  label,
  ariaLabel,
  hint,
  value,
  onChange,
  min,
  max,
  step,
  whole,
  placeholder,
  disabled,
  required,
  className,
}: FormFieldProps & {
  value: number | null;
  onChange: (v: number | null) => void;
  min?: number;
  max?: number;
  /** What the arrow keys add; without it, they go to the next whole number. */
  step?: number;
  /** Whole numbers only. */
  whole?: boolean;
  placeholder?: string;
}) {
  return (
    <NumberField
      className={fieldClass("number-field", className)}
      aria-label={label ? undefined : ariaLabel}
      value={value ?? NaN}
      onChange={(v) => onChange(Number.isFinite(v) ? v : null)}
      // As in NumberBox (Fields.tsx): never rounded to a step.
      commitBehavior={step === undefined ? "snap" : "validate"}
      step={step === undefined ? undefined : stepFor({ type: "float", step, min }, value ?? 0)}
      minValue={min}
      maxValue={max}
      isDisabled={disabled}
      isRequired={required}
      // The page scrolls under the pointer.
      isWheelDisabled
      formatOptions={whole ? WHOLE_FORMAT : NUMBER_FORMAT}
    >
      {label && <Label className="field-label">{label}</Label>}
      <Group className="number-group">
        <Input placeholder={placeholder} />
      </Group>
      <FieldNotes hint={hint} />
    </NumberField>
  );
}

const dateOr = (iso: string) => {
  try {
    return iso ? parseDate(iso) : null;
  } catch {
    return null;
  }
};

/** A day, typed or picked from a calendar. */
export function DateField({
  label,
  ariaLabel,
  hint,
  value,
  onChange,
  disabled,
  required,
  className,
}: FormFieldProps & {
  /** YYYY-MM-DD, or "" for none. */
  value: string;
  onChange: (v: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const change = (v: string) => {
    noteEdit(ref.current);
    onChange(v);
  };
  return (
    <DatePicker
      ref={ref}
      className={fieldClass("date-field", className)}
      aria-label={label ? undefined : ariaLabel}
      value={dateOr(value)}
      onChange={(d) => change(d ? d.toString() : "")}
      isDisabled={disabled}
      isRequired={required}
    >
      {({ state }) => (
        <>
          {label && <Label className="field-label">{label}</Label>}
          <Group className="date-group">
            <DateInput className="date-input">{(s) => <DateSegment segment={s} className="date-segment" />}</DateInput>
            <Button className="date-button">
              <Icon name="calendar" size={16} />
            </Button>
          </Group>
          <FieldNotes hint={hint} />
          <Popover className="select-popover date-popover" placement="bottom start">
            <Dialog className="date-dialog">
              <Calendar>
                <header className="calendar-header">
                  <Button slot="previous" className="btn-sm btn-ghost">
                    ‹
                  </Button>
                  <CalendarHeading className="calendar-heading" />
                  <Button slot="next" className="btn-sm btn-ghost">
                    ›
                  </Button>
                </header>
                <CalendarGrid className="calendar-grid">
                  {(d) => <CalendarCell date={d} className="calendar-cell" />}
                </CalendarGrid>
              </Calendar>
              {value && !required && (
                <Button
                  // Not the picker's own button: that one opens it.
                  slot={null}
                  className="btn-sm"
                  onPress={() => {
                    change("");
                    state.close();
                  }}
                >
                  No date
                </Button>
              )}
            </Dialog>
          </Popover>
        </>
      )}
    </DatePicker>
  );
}

/** Text that offers what it might be; anything else can be typed too. */
export function ComboField({
  label,
  ariaLabel,
  hint,
  value,
  onChange,
  options,
  placeholder,
  disabled,
  required,
  className,
}: FormFieldProps & {
  value: string;
  onChange: (v: string) => void;
  options: string[];
  placeholder?: string;
}) {
  const items = useMemo(() => [...new Set(options)].map((o) => ({ id: o, name: o })), [options]);
  return (
    <ComboBox
      className={fieldClass("combo-field", className)}
      aria-label={label ? undefined : ariaLabel}
      defaultItems={items}
      inputValue={value}
      onInputChange={onChange}
      allowsCustomValue
      menuTrigger="focus"
      isDisabled={disabled}
      isRequired={required}
    >
      {label && <Label className="field-label">{label}</Label>}
      <div className="combo-group">
        <Input placeholder={placeholder} />
        <Button className="combo-button" />
      </div>
      <FieldNotes hint={hint} />
      <Popover className="select-popover" placement="bottom start">
        <ListBox<{ id: string; name: string }> className="select-list">
          {(o) => (
            <ListBoxItem textValue={o.name} className="select-option">
              {o.name}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </ComboBox>
  );
}
