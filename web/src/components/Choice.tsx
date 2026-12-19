// The app's choice controls, on React Aria (no native form controls):
// `Chips` for a few short options, `SelectField` for a longer list (with
// sections), `Choice` to pick between them, `CheckField` for on or off, and
// `ColorButton`, a swatch that opens a colour picker.

import type { ReactNode } from "react";
import {
  Button,
  Checkbox,
  ColorArea,
  ColorField,
  ColorPicker,
  ColorSlider,
  ColorSwatch,
  ColorSwatchPicker,
  ColorSwatchPickerItem,
  ColorThumb,
  Dialog,
  DialogTrigger,
  Header,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  Popover,
  Radio,
  RadioGroup,
  SelectValue,
  Select,
  SliderTrack,
  Text,
  parseColor,
} from "react-aria-components";

export interface ChoiceOption {
  id: string;
  label: string;
  /** A second line in the list (not shown on chips). */
  detail?: string;
  disabled?: boolean;
}

export interface ChoiceSection {
  title: string;
  options: ChoiceOption[];
}

interface FieldProps {
  /** Shown above the control; omit it and give `ariaLabel` instead. */
  label?: ReactNode;
  ariaLabel?: string;
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  className?: string;
}

/** One of a few short options, all visible (a radio group drawn as chips). */
export function Chips({ label, ariaLabel, value, onChange, options, disabled, className }: FieldProps & { options: ChoiceOption[] }) {
  return (
    <RadioGroup
      className={`choice-field${className ? ` ${className}` : ""}`}
      value={value}
      onChange={onChange}
      isDisabled={disabled}
      orientation="horizontal"
      aria-label={label ? undefined : ariaLabel}
    >
      {label && <Label className="field-label">{label}</Label>}
      <div className="segmented chips">
        {options.map((o) => (
          <Radio key={o.id} value={o.id} isDisabled={o.disabled} className="chip">
            {o.label}
          </Radio>
        ))}
      </div>
    </RadioGroup>
  );
}

function Item({ o }: { o: ChoiceOption }) {
  return (
    <ListBoxItem id={o.id} textValue={o.label} isDisabled={o.disabled} className="select-option">
      <Text slot="label">{o.label}</Text>
      {o.detail && (
        <Text slot="description" className="hint">
          {o.detail}
        </Text>
      )}
    </ListBoxItem>
  );
}

/** A list that opens from a button, for more options than chips hold. */
export function SelectField({
  label,
  ariaLabel,
  value,
  onChange,
  options,
  sections,
  disabled,
  className,
  placeholder,
  invalid,
}: FieldProps & {
  options?: ChoiceOption[];
  sections?: ChoiceSection[];
  /** Shown while nothing is chosen (or the value isn't in the list). */
  placeholder?: string;
  invalid?: boolean;
}) {
  return (
    <Select
      className={`choice-field select-field${className ? ` ${className}` : ""}`}
      value={value || null}
      onChange={(key) => key !== null && onChange(String(key))}
      isDisabled={disabled}
      isInvalid={invalid}
      placeholder={placeholder}
      aria-label={label ? undefined : ariaLabel}
    >
      {label && <Label className="field-label">{label}</Label>}
      <Button className="select-button">
        {/* Only the label: an option's second line stays in the list. */}
        <SelectValue className="select-value">
          {({ isPlaceholder, selectedText }) => (isPlaceholder ? (placeholder ?? "Choose…") : selectedText)}
        </SelectValue>
      </Button>
      <Popover className="select-popover" placement="bottom start">
        <ListBox className="select-list">
          {sections
            ? sections.map((s) => (
                <ListBoxSection key={s.title}>
                  <Header className="target-list-header">{s.title}</Header>
                  {s.options.map((o) => (
                    <Item key={o.id} o={o} />
                  ))}
                </ListBoxSection>
              ))
            : (options ?? []).map((o) => <Item key={o.id} o={o} />)}
        </ListBox>
      </Popover>
    </Select>
  );
}

/** Chips for up to `chips` short options, else a list. */
export function Choice(props: FieldProps & { options: ChoiceOption[]; chips?: number; placeholder?: string }) {
  const { options, chips = 4 } = props;
  const short = options.every((o) => o.label.length <= 16);
  return options.length <= chips && short && options.some((o) => o.id === props.value) ? (
    <Chips {...props} />
  ) : (
    <SelectField {...props} />
  );
}

/** On or off: a box and its label, with an optional explanation beside it. */
export function CheckField({
  selected,
  onChange,
  disabled,
  ariaLabel,
  children,
}: {
  selected: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  /** When the label alone doesn't say what it's for ("On"). */
  ariaLabel?: string;
  children: ReactNode;
}) {
  return (
    <Checkbox className="rac-check" isSelected={selected} onChange={onChange} isDisabled={disabled} aria-label={ariaLabel}>
      <span className="check-box" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="M5 12.5l4.5 4.5L19 7" />
        </svg>
      </span>
      <span>{children}</span>
    </Checkbox>
  );
}

/** Filament colours people pick most, for one tap. */
const SWATCHES = [
  "#FFFFFF",
  "#161616",
  "#8E9089",
  "#C12E1F",
  "#F99963",
  "#F4EE2A",
  "#00AE42",
  "#0A2989",
  "#5E43B7",
  "#F55A74",
  "#7D6556",
  "#E8DBB7",
];

const colorOr = (hex: string) => {
  try {
    return parseColor(hex);
  } catch {
    return parseColor("#FFFFFF");
  }
};

/** A colour swatch that opens a picker: area, hue, hex, common colours. */
export function ColorButton({
  label,
  value,
  onChange,
  disabled,
}: {
  /** "Filament 1's colour". */
  label: string;
  /** `#RRGGBB`. */
  value: string;
  /** `#RRGGBB`, upper case. */
  onChange: (hex: string) => void;
  disabled?: boolean;
}) {
  const color = colorOr(value);
  return (
    <DialogTrigger>
      <Button className="color-button" aria-label={label} isDisabled={disabled}>
        <ColorSwatch color={color} className="color-swatch" />
      </Button>
      <Popover className="color-popover" placement="bottom start">
        <Dialog className="color-dialog" aria-label={label}>
          <ColorPicker value={color} onChange={(c) => onChange(c.toString("hex").toUpperCase())}>
            <ColorArea className="color-area" colorSpace="hsb" xChannel="saturation" yChannel="brightness">
              <ColorThumb className="color-thumb" />
            </ColorArea>
            <ColorSlider className="color-slider" colorSpace="hsb" channel="hue" aria-label="Hue">
              <SliderTrack className="color-track">
                <ColorThumb className="color-thumb" />
              </SliderTrack>
            </ColorSlider>
            <ColorField className="color-field">
              <Label className="field-label">Hex</Label>
              <Input />
            </ColorField>
            <ColorSwatchPicker className="color-swatches" aria-label="Common colours">
              {SWATCHES.map((c) => (
                <ColorSwatchPickerItem key={c} color={c} className="color-swatch-item">
                  <ColorSwatch className="color-swatch" />
                </ColorSwatchPickerItem>
              ))}
            </ColorSwatchPicker>
          </ColorPicker>
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
