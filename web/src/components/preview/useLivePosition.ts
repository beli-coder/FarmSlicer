// Where a running print is in its G-code (live.ts), re-estimated every second
// inside a layer when the printer only reports its layer.

import { useEffect, useMemo, useState } from "react";
import { livePosition, type LivePosition, type PrintProgress } from "./live";
import type { ParsedGcode } from "./types";

/** `watched`: the position is on screen, so keep the estimate moving. */
export function useLivePosition(parsed: ParsedGcode, live: PrintProgress | null | undefined, watched: boolean): LivePosition | null {
  const [layerSeen, setLayerSeen] = useState<{ layer: number | null; at: number | null }>({ layer: null, at: null });
  const [now, setNow] = useState(() => performance.now());
  const liveLayer = live?.layer ?? null;
  if (live && liveLayer !== layerSeen.layer) {
    // The first report says nothing about when its layer began; a change does.
    setLayerSeen({ layer: liveLayer, at: layerSeen.layer === null ? null : now });
  }
  const ticking = !!live && !live.done && !live.paused && !live.ended && liveLayer != null && live.filePosition == null && watched;
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(performance.now()), 1000);
    return () => clearInterval(t);
  }, [ticking]);
  const elapsed = layerSeen.at === null ? null : Math.max(0, (now - layerSeen.at) / 1000);
  return useMemo(() => (live ? livePosition(parsed, live, elapsed) : null), [parsed, live, elapsed]);
}
