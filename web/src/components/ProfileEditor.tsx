import { useState, useEffect } from "react";
import SettingsBrowser from "./SettingsBrowser";
import type { SettingDef } from "./SettingInput";
import settingsSchema from "../data/settings-schema.json";
import { InputField } from "./FormFields";

const schema = settingsSchema as SettingDef[];

interface Props {
  baseProfile: string;
  profileType: string;
  overrides: Record<string, string>;
  onChange: (overrides: Record<string, string>) => void;
  readOnly?: boolean;
}

type Tab = "settings" | "json";

export default function ProfileEditor({
  baseProfile,
  overrides,
  onChange,
  readOnly,
}: Props) {
  const [tab, setTab] = useState<Tab>("settings");
  const [baseConfig, setBaseConfig] = useState<Record<string, string> | null>(
    null,
  );
  // The JSON tab's text while it's being edited, for the overrides it was
  // started from: new overrides start it again from them.
  const [draft, setDraft] = useState<{ of: Record<string, string>; text: string; error: string } | null>(null);
  const editing = draft?.of === overrides ? draft : null;
  const jsonText = editing?.text ?? JSON.stringify(overrides, null, 2);
  const jsonError = editing?.error ?? "";
  const setJsonError = (error: string) => setDraft({ of: overrides, text: jsonText, error });

  useEffect(() => {
    if (!baseProfile) return;
    fetch(
      `/api/profiles/resolve-single?name=${encodeURIComponent(baseProfile)}`,
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setBaseConfig(data))
      .catch(() => setBaseConfig(null));
  }, [baseProfile]);

  const overrideCount = Object.keys(overrides).length;

  const handleJsonSave = () => {
    try {
      const parsed = JSON.parse(jsonText);
      if (typeof parsed !== "object" || Array.isArray(parsed)) {
        setJsonError("Must be a JSON object");
        return;
      }
      const asStrings: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        asStrings[k] = String(v);
      }
      onChange(asStrings);
      setJsonError("");
    } catch {
      setJsonError("Invalid JSON");
    }
  };

  return (
    <div className="profile-editor">
      <div className="editor-tabs">
        <button
          className={`editor-tab ${tab === "settings" ? "active" : ""}`}
          onClick={() => setTab("settings")}
        >
          Settings
        </button>
        <button
          className={`editor-tab ${tab === "json" ? "active" : ""}`}
          onClick={() => setTab("json")}
        >
          Raw JSON
          {overrideCount > 0 && (
            <span className="override-badge">{overrideCount}</span>
          )}
        </button>
      </div>

      {tab === "settings" && (
        <div className="editor-settings">
          <SettingsBrowser
            settings={schema}
            defaults={baseConfig}
            overrides={overrides}
            onChange={onChange}
            searchLabel="Search the profile's settings"
            layout="tabs"
            readOnly={readOnly}
          />
          {overrideCount > 0 && !readOnly && (
            <div className="overrides-actions">
              <button type="button" className="btn-sm" onClick={() => onChange({})}>
                Reset changes
              </button>
            </div>
          )}
        </div>
      )}

      {tab === "json" && (
        <div className="editor-json">
          <InputField ariaLabel="Overrides as JSON" className="json-editor" value={jsonText} onChange={(v) => {
              setDraft({ of: overrides, text: v, error: "" });
            }} rows={16} readOnly={readOnly} spellCheck={false} />
          {jsonError && (
            <p style={{ color: "var(--error)", fontSize: "0.85rem" }}>
              {jsonError}
            </p>
          )}
          {!readOnly && (
            <>
              <button
                className="btn-sm"
                onClick={handleJsonSave}
                style={{ marginTop: "0.5rem" }}
              >
                Apply JSON
              </button>
              <p className="hint">
                Only admins can save settings beyond the ones listed on the Settings tab (custom G-code and the
                like); nobody can set post-processing scripts.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
