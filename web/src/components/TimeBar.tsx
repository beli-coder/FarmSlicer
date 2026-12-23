// The player's time bar: drag the handle, click anywhere on the bar, or use
// the keys on the focused handle (arrows 10 s, Page Up/Down 5 min, Home,
// End). What can't be played (`saved` to `to`) is hatched. A drag only says
// where it would go: the video moves when it ends, because each seek is a
// request to the printer.

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Timeline } from "../printVideos";

interface Props {
  timeline: Timeline;
  value: number;
  /** Times worth a look, marked on the bar. */
  marks?: number[];
  /** What a time is called, for the bubble and screen readers. */
  label: (at: number) => string;
  /** A click, or the end of a drag. */
  onPick: (at: number) => void;
  /** A key press, in seconds (±Infinity: to an end). */
  onStep: (by: number) => void;
}

const STEPS: Record<string, number> = {
  ArrowLeft: -10,
  ArrowDown: -10,
  ArrowRight: 10,
  ArrowUp: 10,
  PageDown: -300,
  PageUp: 300,
  Home: -Infinity,
  End: Infinity,
};

export default function TimeBar({ timeline, value, marks = [], label, onPick, onStep }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const { from, saved, to } = timeline;
  const pct = (at: number) => (to > from ? Math.min(1, Math.max(0, (at - from) / (to - from))) * 100 : 100);

  const timeAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    return from + Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * (to - from);
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    handle.current?.focus();
    setDragged(timeAt(e.clientX));
    e.preventDefault();
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (dragged !== null) setDragged(timeAt(e.clientX));
    else if (e.pointerType === "mouse") setHovered(timeAt(e.clientX));
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (dragged !== null) onPick(timeAt(e.clientX));
    setDragged(null);
    setHovered(null);
  };
  const key = (e: KeyboardEvent) => {
    const by = STEPS[e.key];
    if (by === undefined) return;
    e.preventDefault();
    onStep(by);
  };

  const shown = dragged ?? value;
  const bubble = dragged ?? hovered;
  return (
    <div
      className="time-bar"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setDragged(null)}
      onPointerLeave={() => setHovered(null)}
    >
      <div className="time-bar-track" ref={track}>
        {to > saved && <div className="time-bar-unsaved" style={{ left: `${pct(saved)}%` }} />}
        <div className="time-bar-fill" style={{ width: `${Math.min(pct(shown), pct(saved))}%` }} />
        {marks.map((at) => (
          <div key={at} className="time-bar-mark" style={{ left: `${pct(at)}%` }} />
        ))}
        <div
          ref={handle}
          className="time-bar-handle"
          style={{ left: `${pct(shown)}%` }}
          role="slider"
          tabIndex={0}
          aria-label="Time"
          aria-valuemin={Math.round(from)}
          aria-valuemax={Math.round(to)}
          aria-valuenow={Math.round(shown)}
          aria-valuetext={label(shown)}
          onKeyDown={key}
        />
        {bubble !== null && (
          <div className="time-bar-bubble" style={{ left: `clamp(5rem, ${pct(bubble)}%, calc(100% - 5rem))` }}>
            {label(bubble)}
          </div>
        )}
      </div>
    </div>
  );
}
