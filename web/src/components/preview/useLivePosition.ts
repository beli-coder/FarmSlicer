// Where a running print is in its G-code (live.ts), re-estimated all the time
// inside a layer when the printer only reports its layer.

import { useEffect, useMemo, useState } from "react";
import { livePosition, type LivePosition, type PrintProgress } from "./live";
import type { ParsedGcode } from "./types";

/** Between estimates: the nozzle moves many millimetres a second. */
const TICK_MS = 250;

/** `watched`: the position is on screen, so keep the estimate moving. */
export function useLivePosition(parsed: ParsedGcode, live: PrintProgress | null | undefined, watched: boolean): LivePosition | null {
  const [layerSeen, setLayerSeen] = useState<{ layer: number | null; at: number | null }>({ layer: null, at: null });
  const [now, setNow] = useState(() => performance.now());
  const liveLayer = live?.layer ?? null;
  if (live && liveLayer !== layerSeen.layer) {
    // The first report says nothing about when its layer began; a change does.
    setLayerSeen({ layer: liveLayer, at: layerSeen.layer === null ? null : now });
  }
  // The server knows how long the printer had been on it when the page asked:
  // for a page opened in the middle of a layer. Answers are rounded, and one
  // can be a few seconds old here, so later ones only correct a clear error.
  const age = live?.layerAge ?? null;
  useEffect(() => {
    if (!age) return;
    const at = performance.now() - age[1] * 1000;
    const t = setTimeout(() => {
      setNow(performance.now());
      setLayerSeen((seen) =>
        seen.layer === age[0] && (seen.at === null || Math.abs(seen.at - at) > 2000) ? { layer: age[0], at } : seen,
      );
    });
    return () => clearTimeout(t);
  }, [age]);
  const ticking = !!live && !live.done && !live.paused && !live.ended && liveLayer != null && live.filePosition == null && watched;
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(performance.now()), TICK_MS);
    return () => clearInterval(t);
  }, [ticking]);
  const elapsed = layerSeen.at === null ? null : Math.max(0, (now - layerSeen.at) / 1000);
  return useMemo(() => (live ? livePosition(parsed, live, elapsed) : null), [parsed, live, elapsed]);
}
