// The sliced model over the player's picture, as the printer's camera would
// see it, with a divider to swipe between the two: the video on the left of
// it, the model on the right. It shows what was printed at the moment on
// screen, live or long ago.

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { PrinterCamera } from "../printerCameras";
import CameraRender from "./preview/CameraRender";
import type { FilamentColors } from "./preview/colors";
import type { PrintProgress } from "./preview/live";
import type { GcodeSource } from "./preview/load";
import { pastPosition, timelapsePosition, type PrintCourse } from "./preview/past";
import type { ParsedGcode } from "./preview/types";
import { useGcode } from "./preview/useGcode";
import { useLivePosition } from "./preview/useLivePosition";
import type { Bed } from "./viewer/part";

/** What the page knows of the print's G-code and of the printer's camera. */
export interface CompareWith {
  view: PrinterCamera;
  source: GcodeSource;
  cacheKey: string;
  bed: Bed | null;
  filamentColors: FilamentColors;
  /** Where the printer is now. */
  live: PrintProgress | null;
}

/** The moment on screen: now, a time (Unix seconds), or a part of a timelapse. */
export type Moment = "live" | { at: number } | { part: number };

interface Props {
  what: CompareWith;
  moment: Moment;
  course: PrintCourse;
}

export default function PlayerCompare({ what, moment, course }: Props) {
  const load = useGcode(what.source, { cacheKey: what.cacheKey });
  const [split, setSplit] = useState(0.5);
  const frame = useRef<HTMLDivElement>(null);
  const { width, height } = what.view;

  const follow = (e: PointerEvent) => {
    const r = frame.current!.getBoundingClientRect();
    setSplit(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    follow(e);
  };
  const key = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") setSplit((s) => Math.max(0, s - step));
    else if (e.key === "ArrowRight" || e.key === "ArrowUp") setSplit((s) => Math.min(1, s + step));
    else if (e.key === "Home") setSplit(0);
    else if (e.key === "End") setSplit(1);
    else return;
    e.preventDefault();
  };

  const percent = Math.round(split * 100);
  return (
    <div className="compare" ref={frame} style={{ aspectRatio: `${width} / ${height}`, width: `min(100cqw, ${(width / height) * 100}cqh)` }}>
      {load.status === "ready" ? (
        <Model parsed={load.parsed} split={split} what={what} moment={moment} course={course} />
      ) : (
        <p className="compare-note" role="status">
          {load.status === "error" ? `Can't show the model: ${load.message}` : "Loading the model…"}
        </p>
      )}
      {load.status === "ready" && (
        <div
          className="compare-divider"
          style={{ left: `${split * 100}%` }}
          role="slider"
          tabIndex={0}
          aria-label="Video and model divider"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={`${percent}% video`}
          onPointerDown={down}
          onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && follow(e)}
          onKeyDown={key}
        >
          <span className="compare-grip" aria-hidden />
        </div>
      )}
    </div>
  );
}

function Model({ parsed, split, what, moment, course }: Props & { parsed: ParsedGcode; split: number }) {
  const isLive = moment === "live";
  const now = useLivePosition(parsed, what.live, isLive);
  const position = isLive
    ? now && { layer: now.layer, upTo: now.upTo, nozzle: now.nozzle, exact: now.source === "layer" || now.source === "file" }
    : "at" in moment
      ? pastPosition(parsed, moment.at, course)
      : timelapsePosition(parsed, moment.part);
  // Nothing known of where the print is: the empty bed.
  const { layer, upTo, nozzle } = position ?? { layer: 0, upTo: 0, nozzle: null };
  return (
    <div className="compare-model" style={{ clipPath: `inset(0 0 0 ${split * 100}%)` }}>
      <CameraRender parsed={parsed} view={what.view} bed={what.bed} filamentColors={what.filamentColors} layer={layer} upTo={upTo} nozzle={nozzle} />
      <span className="compare-label">
        {position ? `${position.exact ? "Layer" : "About layer"} ${layer + 1} of ${parsed.layers.count}` : "Waiting for the first layer"}
      </span>
    </div>
  );
}
