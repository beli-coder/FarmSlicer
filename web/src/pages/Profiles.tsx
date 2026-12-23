import { useState, useMemo } from "react";
import { useJson } from "../api";
import ProfileEditor from "../components/ProfileEditor";
import PageHeader from "../components/PageHeader";
import { ComboField, InputField } from "../components/FormFields";
import { Choice, SelectField } from "../components/Choice";

interface CustomProfile {
  id: string;
  name: string;
  profile_type: string;
  base_profile: string;
  overrides: string;
  created_at: string;
  updated_at: string;
}

interface MachineModel {
  name: string;
  vendor: string;
  vendor_display: string;
  nozzle_diameters: string[];
}

interface ProfileEntry {
  name: string;
  vendor: string;
}

type ViewMode = "browse" | "custom";
// One empty list while loading, so memos keyed on the lists stay put.
const NONE: never[] = [];

export default function ProfilesPage() {
  const [viewMode, setViewMode] = useState<ViewMode>("browse");

  // -- Browse state --
  const [selectedVendor, setSelectedVendor] = useState("");
  const [selectedModel, setSelectedModel] = useState("");
  const [selectedNozzle, setSelectedNozzle] = useState("");
  const [browseType, setBrowseType] = useState<"process" | "filament">(
    "process",
  );
  const [viewingProfile, setViewingProfile] = useState<string | null>(null);

  // -- Custom profiles state --
  const [profilesRev, setProfilesRev] = useState(0);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [profileType, setProfileType] = useState("process");
  const [baseProfile, setBaseProfile] = useState("");
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  // -- Load machine models + custom profiles --
  const profiles = useJson<CustomProfile[]>("/api/custom-profiles", profilesRev).data ?? NONE;
  const models = useJson<MachineModel[]>("/api/profiles/machine-models").data ?? NONE;

  // -- Manufacturer / model / nozzle cascade --
  const vendors = useMemo(() => {
    const v = [...new Set(models.map((m) => m.vendor_display))];
    v.sort();
    return v;
  }, [models]);

  const vendorModels = useMemo(
    () => models.filter((m) => m.vendor_display === selectedVendor),
    [models, selectedVendor],
  );

  const currentModel = models.find((m) => m.name === selectedModel);
  const nozzleOptions = currentModel?.nozzle_diameters ?? [];

  const resolvedMachine = useMemo(() => {
    if (!selectedModel) return "";
    return selectedNozzle
      ? `${selectedModel} ${selectedNozzle} nozzle`
      : selectedModel;
  }, [selectedModel, selectedNozzle]);

  const handleVendorChange = (vendor: string) => {
    setSelectedVendor(vendor);
    setSelectedModel("");
    setSelectedNozzle("");
  };

  const handleModelChange = (modelName: string) => {
    setSelectedModel(modelName);
    const m = models.find((x) => x.name === modelName);
    if (m && m.nozzle_diameters.length > 0) {
      setSelectedNozzle(
        m.nozzle_diameters.find((n) => n === "0.4") ?? m.nozzle_diameters[0],
      );
    } else {
      setSelectedNozzle("");
    }
  };

  // -- Profiles for the selected machine --
  const browseProfiles =
    useJson<ProfileEntry[]>(
      resolvedMachine
        ? `/api/profiles/${browseType === "process" ? "processes" : "filaments"}?machine=${encodeURIComponent(resolvedMachine)}`
        : null,
    ).data ?? NONE;

  // -- Custom profile CRUD --
  const resetForm = () => {
    setName("");
    setProfileType("process");
    setBaseProfile("");
    setOverrides({});
    setEditingId(null);
    setShowForm(false);
    setError("");
  };

  const startCustomize = (profileName: string, type: "process" | "filament") => {
    setViewMode("custom");
    setName("");
    setProfileType(type);
    setBaseProfile(profileName);
    setOverrides({});
    setEditingId(null);
    setShowForm(true);
    setError("");
    setViewingProfile(null);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      setError("Name is required");
      return;
    }

    const overridesJson = JSON.stringify(overrides);

    if (editingId) {
      const res = await fetch(`/api/custom-profiles/${editingId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, overrides: overridesJson }),
      });
      if (!res.ok) {
        // Members may only change the Slice page's settings (src/config_policy.rs).
        const data = await res.json().catch(() => ({}));
        setError(data.error || "Failed to update profile");
        return;
      }
    } else {
      const res = await fetch("/api/custom-profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          profile_type: profileType,
          base_profile: baseProfile,
          overrides: overridesJson,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "Failed to create profile");
        return;
      }
    }

    resetForm();
    setProfilesRev((r) => r + 1);
  };

  const handleEdit = (p: CustomProfile) => {
    setViewMode("custom");
    setName(p.name);
    setProfileType(p.profile_type);
    setBaseProfile(p.base_profile);
    try {
      setOverrides(JSON.parse(p.overrides));
    } catch {
      setOverrides({});
    }
    setEditingId(p.id);
    setShowForm(true);
    setError("");
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/custom-profiles/${id}`, { method: "DELETE" });
    setProfilesRev((r) => r + 1);
  };

  const overrideCount = (raw: string): number => {
    try {
      return Object.keys(JSON.parse(raw)).length;
    } catch {
      return 0;
    }
  };

  return (
    <div className="page">
      <PageHeader title="Profiles" icon="profiles" />

      <div className="profile-tabs">
        <button
          className={`profile-tab ${viewMode === "browse" ? "active" : ""}`}
          onClick={() => {
            setViewMode("browse");
            resetForm();
          }}
        >
          Browse Profiles
        </button>
        <button
          className={`profile-tab ${viewMode === "custom" ? "active" : ""}`}
          onClick={() => setViewMode("custom")}
        >
          Custom Profiles
          {profiles.length > 0 && (
            <span className="override-badge">{profiles.length}</span>
          )}
        </button>
      </div>

      {/* ── Browse OrcaSlicer Profiles ── */}
      {viewMode === "browse" && (
        <div className="browse-section">
          <div className="browse-filters">
            <ComboField
              label="Manufacturer"
              value={selectedVendor}
              onChange={handleVendorChange}
              options={vendors}
              placeholder="Type to search…"
            />

            {vendorModels.length > 0 && (
              <SelectField
                label="Printer Model"
                value={selectedModel}
                onChange={handleModelChange}
                placeholder="Choose…"
                options={vendorModels.map((m) => ({ id: m.name, label: m.name }))}
              />
            )}

            {nozzleOptions.length > 0 && (
              <Choice
                label="Nozzle Size"
                value={selectedNozzle}
                onChange={setSelectedNozzle}
                options={nozzleOptions.map((n) => ({ id: n, label: `${n}mm` }))}
              />
            )}

            {resolvedMachine && (
              <Choice
                label="Profile Type"
                value={browseType}
                onChange={(v) => setBrowseType(v as "process" | "filament")}
                options={[
                  { id: "process", label: "Process (print quality)" },
                  { id: "filament", label: "Filament" },
                ]}
              />
            )}
          </div>

          {!resolvedMachine ? (
            <p className="empty-state">
              Select a manufacturer and model to browse available profiles.
            </p>
          ) : browseProfiles.length === 0 ? (
            <p className="empty-state">Loading profiles...</p>
          ) : (
            <>
              <p className="hint" style={{ marginBottom: "0.75rem" }}>
                {browseProfiles.length}{" "}
                {browseType === "process" ? "process" : "filament"} profile
                {browseProfiles.length !== 1 ? "s" : ""} for{" "}
                {resolvedMachine}
              </p>

              {viewingProfile && (
                <div
                  className="card"
                  style={{ marginBottom: "1rem", maxWidth: 720 }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: "0.5rem",
                    }}
                  >
                    <h3 style={{ fontSize: "1rem" }}>{viewingProfile}</h3>
                    <div style={{ display: "flex", gap: "0.5rem" }}>
                      <button
                        className="btn-sm"
                        onClick={() =>
                          startCustomize(viewingProfile, browseType)
                        }
                      >
                        Customize
                      </button>
                      <button
                        className="btn-sm"
                        onClick={() => setViewingProfile(null)}
                      >
                        Close
                      </button>
                    </div>
                  </div>
                  <ProfileEditor
                    baseProfile={viewingProfile}
                    profileType={browseType}
                    overrides={{}}
                    onChange={() => {}}
                    readOnly
                  />
                </div>
              )}

              <div className="profile-list">
                {browseProfiles.map((p) => (
                  <div
                    key={p.name}
                    className={`profile-list-item ${viewingProfile === p.name ? "active" : ""}`}
                  >
                    <span className="profile-list-name">{p.name}</span>
                    <div style={{ display: "flex", gap: "0.5rem" }}>
                      <button
                        className="btn-sm"
                        onClick={() =>
                          setViewingProfile(
                            viewingProfile === p.name ? null : p.name,
                          )
                        }
                      >
                        {viewingProfile === p.name ? "Hide" : "View"}
                      </button>
                      <button
                        className="btn-sm"
                        onClick={() => startCustomize(p.name, browseType)}
                      >
                        Customize
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* ── Custom Profiles ── */}
      {viewMode === "custom" && (
        <>
          <div className="page-actions">
            <button
              className="btn-primary"
              style={{ width: "auto" }}
              onClick={() => {
                if (showForm) resetForm();
                else setShowForm(true);
              }}
            >
              {showForm ? "Cancel" : "New Profile"}
            </button>
          </div>

          {showForm && (
            <div
              className="card"
              style={{ marginBottom: "1.5rem", maxWidth: 720 }}
            >
              <div className="printer-form">
                <InputField label="Name" value={name} onChange={setName} placeholder="My Fast PLA" />

                {!editingId && (
                  <Choice
                    label="Type"
                    value={profileType}
                    onChange={setProfileType}
                    options={[
                      { id: "process", label: "Process (print quality)" },
                      { id: "filament", label: "Filament" },
                    ]}
                  />
                )}

                <InputField
                  label="Base Profile"
                  value={baseProfile}
                  onChange={setBaseProfile}
                  readOnly={!!editingId}
                  placeholder="e.g. 0.20mm Standard @BBL X1C"
                  hint={editingId ? "Base profile cannot be changed after creation" : undefined}
                />

                <ProfileEditor
                  baseProfile={baseProfile}
                  profileType={profileType}
                  overrides={overrides}
                  onChange={setOverrides}
                />

                {error && (
                  <p style={{ color: "var(--error)", fontSize: "0.85rem" }}>
                    {error}
                  </p>
                )}

                <button
                  className="btn-primary"
                  onClick={handleSave}
                  style={{ marginTop: "0.5rem" }}
                >
                  {editingId ? "Update Profile" : "Create Profile"}
                </button>
              </div>
            </div>
          )}

          {profiles.length === 0 && !showForm ? (
            <p className="empty-state">
              No custom profiles yet. Browse OrcaSlicer profiles and click
              "Customize" to create one, or use "New Profile" above.
            </p>
          ) : (
            !showForm && (
              <div className="card-grid">
                {profiles.map((p) => (
                  <div key={p.id} className="card profile-card">
                    <div className="printer-header">
                      <h3>{p.name}</h3>
                      <span
                        className="profile-type-badge"
                        data-type={p.profile_type}
                      >
                        {p.profile_type}
                      </span>
                    </div>
                    <p className="hint">Based on: {p.base_profile}</p>
                    <p className="hint">
                      {overrideCount(p.overrides)} override
                      {overrideCount(p.overrides) !== 1 ? "s" : ""}
                    </p>
                    <div
                      style={{
                        display: "flex",
                        gap: "0.5rem",
                        marginTop: "0.5rem",
                      }}
                    >
                      <button
                        className="btn-sm"
                        onClick={() => handleEdit(p)}
                      >
                        Edit
                      </button>
                      <button
                        className="btn-sm btn-danger"
                        onClick={() => handleDelete(p.id)}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}
        </>
      )}
    </div>
  );
}
