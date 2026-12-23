// Finding slicing settings by what people call them
// (components/SettingsBrowser.tsx). Pure: web/test/settings-search.test.ts.

import type { SettingDef } from "./components/SettingInput";
import { matchScore } from "./search";

export interface SettingGroup {
  category: string;
  settings: SettingDef[];
}

const SEPARATORS = /[\s_/-]+/;

/** The words typed, lower-cased; "z-hop" and "wall_loops" are two each. */
export const settingWords = (query: string): string[] => query.toLowerCase().split(SEPARATORS).filter(Boolean);

/** How well a setting matches (0 = not at all). Every word has to be in its
 *  name, key, category, choices, or other slicers' names for it. */
export function settingScore(setting: SettingDef, words: string[]): number {
  if (words.length === 0) return 1;
  const aliases = (setting.aliases ?? []).map((a) => a.toLowerCase());
  const keywords = [setting.key.replaceAll("_", " "), setting.category, ...aliases, ...(setting.options ?? [])]
    .join(" ")
    .toLowerCase();
  // One or two letters are in the middle of nearly everything ("pa" in
  // "compensation"): they have to start a word.
  const starts = `${setting.label.toLowerCase()} ${keywords}`.split(/[^a-z0-9]+/);
  if (words.some((w) => w.length < 3 && !starts.some((s) => s.startsWith(w)))) return 0;
  const score = matchScore(words, setting.label, keywords);
  // Another slicer's exact name for it beats a word that happens to be there.
  return score && aliases.includes(words.join(" ")) ? score + 5 * words.length : score;
}

/** Settings by category, in the order they came. */
export function groupSettings(settings: SettingDef[]): SettingGroup[] {
  const groups = new Map<string, SettingDef[]>();
  for (const s of settings) {
    const list = groups.get(s.category);
    if (list) list.push(s);
    else groups.set(s.category, [s]);
  }
  return [...groups].map(([category, list]) => ({ category, settings: list }));
}

/** The settings that match, by category: the best match's category first,
 *  and the best first in each. Without a query, all of them as they came. */
export function searchSettings(settings: SettingDef[], query: string): SettingGroup[] {
  const words = settingWords(query);
  const found = settings
    .map((setting) => ({ setting, score: settingScore(setting, words) }))
    .filter((x) => x.score > 0);
  // Stable, so equals keep their order.
  if (words.length) found.sort((a, b) => b.score - a.score);
  return groupSettings(found.map((x) => x.setting));
}
