import settingsSchema from "./data/settings-schema.json";

/** What the slicer uses for settings the profiles leave out. */
export const SLICER_DEFAULTS: Record<string, string> = Object.fromEntries(settingsSchema.map((s) => [s.key, s.default]));
