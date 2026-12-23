// Tooltips, on React Aria; never `title=` (slow, unstyled, and missing on
// touch). `Tip` explains a button that does something else: it opens on
// hover and keyboard focus, and on a long press on touch, where a tap still
// presses the button. `InfoTip` is text whose only job is its tip: a tap
// shows it (`info-tip-text` underlines plain words that have one). What
// people always need belongs on the page, not in a tip. The linter refuses
// `title` on elements and links (web/.oxlintrc.json).

import {
  cloneElement,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { Focusable, Tooltip, TooltipTrigger } from "react-aria-components";

const HOVER_MS = 150;
const LONG_PRESS_MS = 450;
/** A finger that moves further than this is scrolling, not pressing. */
const SLOP_PX = 10;

/** A tip opened by touch has no hover to end: the next touch closes it. */
function useCloseOnTouch(open: boolean, close: () => void, except?: (target: Node) => boolean) {
  const onDown = useEffectEvent((e: PointerEvent) => {
    if (e.pointerType !== "mouse" && !except?.(e.target as Node)) close();
  });
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => onDown(e);
    document.addEventListener("pointerdown", down, true);
    return () => document.removeEventListener("pointerdown", down, true);
  }, [open]);
}

function Bubble({ children }: { children: ReactNode }) {
  return (
    <Tooltip className="tip" offset={6} placement="bottom">
      {children}
    </Tooltip>
  );
}

/** Touch: holding the element opens its tip, and letting go doesn't click. */
function useLongPress(ref: RefObject<HTMLElement | null>, open: () => void) {
  const onHold = useEffectEvent(open);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let from = { x: 0, y: 0 };
    let held = false;
    const start = (e: TouchEvent) => {
      from = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      held = false;
      clearTimeout(timer);
      timer = setTimeout(() => {
        held = true;
        onHold();
      }, LONG_PRESS_MS);
    };
    const move = (e: TouchEvent) => {
      if (Math.hypot(e.touches[0].clientX - from.x, e.touches[0].clientY - from.y) > SLOP_PX) clearTimeout(timer);
    };
    const end = () => clearTimeout(timer);
    const menu = (e: Event) => held && e.preventDefault();
    const click = (e: Event) => {
      if (!held) return;
      held = false;
      e.preventDefault();
      e.stopPropagation();
    };
    const off = new AbortController();
    const { signal } = off;
    el.addEventListener("touchstart", start, { passive: true, signal });
    el.addEventListener("touchmove", move, { passive: true, signal });
    el.addEventListener("touchend", end, { signal });
    el.addEventListener("touchcancel", end, { signal });
    el.addEventListener("contextmenu", menu, { signal });
    el.addEventListener("click", click, { capture: true, signal });
    return () => {
      clearTimeout(timer);
      off.abort();
    };
  }, [ref]);
}

/** A tip on a button or a `<summary>` (its only child). A disabled button
 *  keeps its tip: it stays focusable and says it's off (`aria-disabled`), but
 *  does nothing. Not for links: their words say where they go, and a long
 *  press on one opens the browser's own menu. */
export function Tip({
  text,
  children,
}: {
  text: ReactNode;
  children: ReactElement<ComponentProps<"button">, "button"> | ReactElement<ComponentProps<"summary">, "summary">;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLElement>(null);
  const off = "disabled" in children.props && children.props.disabled;
  const button = cloneElement(children as ReactElement<Record<string, unknown>>, {
    "data-tip": "",
    ...(off ? { disabled: false, "aria-disabled": true, onClick: undefined } : {}),
  }) as ReactElement<ComponentProps<"button">, "button">;
  useCloseOnTouch(open, () => setOpen(false));
  useLongPress(trigger, () => setOpen(true));
  return (
    <TooltipTrigger delay={HOVER_MS} closeDelay={0} isOpen={open} onOpenChange={setOpen}>
      <Focusable ref={trigger}>{button}</Focusable>
      <Bubble>{text}</Bubble>
    </TooltipTrigger>
  );
}

/** A tip's text as a list, one line each. */
export function TipLines({ lines }: { lines: string[] }) {
  return (
    <span className="tip-lines">
      {lines.map((l) => (
        <span key={l}>{l}</span>
      ))}
    </span>
  );
}

/** Text that explains itself: hover, focus, tap, or click shows `text`.
 *  `label` is its name where the contents don't read well as one. */
export function InfoTip({
  text,
  className,
  label,
  children,
}: {
  text: ReactNode;
  className?: string;
  label?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useCloseOnTouch(
    open,
    () => setOpen(false),
    (target) => !!button.current?.contains(target),
  );
  return (
    <TooltipTrigger delay={HOVER_MS} closeDelay={0} isOpen={open} onOpenChange={setOpen} shouldCloseOnPress={false}>
      <Focusable>
        <button
          ref={button}
          type="button"
          aria-label={label}
          className={`info-tip${className ? ` ${className}` : ""}`}
          // With a mouse the hover has opened it already.
          onClick={(e) => setOpen((e.nativeEvent as PointerEvent).pointerType === "mouse" ? true : !open)}
        >
          {children}
        </button>
      </Focusable>
      <Bubble>{text}</Bubble>
    </TooltipTrigger>
  );
}
