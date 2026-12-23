// What of a print's G-code printed over air (unsupported.ts), for the
// player to go to. The file is read as the preview reads it, and shared with
// it through its cache key.

import { useEffect, useState } from "react";
import { loadGcode } from "./load";
import { findUnsupported, type UnsupportedSection } from "./unsupported";

const NONE: UnsupportedSection[] = [];

/** Empty until known, and when there's no file or it can't be read (the
 *  preview says so). */
export function useUnsupported(file: { source: { url: string }; cacheKey: string } | null): UnsupportedSection[] {
  const [found, setFound] = useState<{ key: string; sections: UnsupportedSection[] } | null>(null);
  const url = file?.source.url;
  const key = file?.cacheKey;
  useEffect(() => {
    if (!url || !key) return;
    const ctrl = new AbortController();
    loadGcode({ url }, { cacheKey: key, signal: ctrl.signal })
      .then(({ result }) => {
        if (!ctrl.signal.aborted) setFound({ key, sections: findUnsupported(result) });
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) console.error("Looking for layers printed over air:", e);
      });
    return () => ctrl.abort();
  }, [url, key]);
  return found && found.key === key ? found.sections : NONE;
}
