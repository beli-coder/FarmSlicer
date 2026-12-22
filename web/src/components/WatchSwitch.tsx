// Video, Both, or Layers: the one switch for watching a print, on its page
// and in the printer's camera window.

import type { WatchView } from "../links";
import { Chips } from "./Choice";

const OPTIONS = [
  { id: "video", label: "Video" },
  { id: "both", label: "Both" },
  { id: "layers", label: "Layers" },
];

export default function WatchSwitch({ value, onChange }: { value: WatchView; onChange: (view: WatchView) => void }) {
  return <Chips className="watch-switch" ariaLabel="Show" value={value} onChange={(v) => onChange(v as WatchView)} options={OPTIONS} />;
}
