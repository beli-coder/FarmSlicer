import { useState } from "react";
import { Button, FileTrigger } from "react-aria-components";
import PrintRulesEditor from "../components/PrintRulesEditor";
import { describeRules, UPLOAD_POLICIES, type UploadPolicy } from "../printers";
import { Link, useNavigate, useParams } from "react-router";
import { apiJson, useAuth } from "../auth";
import type { GroupCap } from "../auth";
import { assignableGroupRoles, roleName, useRoles } from "../roles";
import { errorText, localDate, useJson } from "../api";
import { QuotaRulesEditor, UsageLines } from "../components/Quota";
import GroupTable from "../components/GroupTable";
import SeasonLibrary from "../components/SeasonLibrary";
import type {
  GroupDetail,
  GroupLibrary,
  GroupQuotas,
  GroupSettings,
  GroupSummary,
  JoinLink,
  Member,
  QuotaLine,
  Rule,
  SubgroupPolicy,
} from "../groups";
import { ruleText, usageText } from "../groups";
import { InputField, NumberInput } from "../components/FormFields";
import { CheckField, Choice, SelectField } from "../components/Choice";

type Tab = "library" | "members" | "subgroups" | "links" | "settings" | "quotas";

/** /groups/:id — one group: its library by season, members, subgroups, join links, settings, quotas. */
export default function GroupPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { user, refresh } = useAuth();
  const roles = useRoles().data?.roles;
  const [rev, setRev] = useState(0);
  const [tab, setTab] = useState<Tab>("library");
  const [error, setError] = useState("");
  const reload = () => setRev((r) => r + 1);
  const detail = useJson<GroupDetail>(`/api/groups/${id}`, rev);
  const g = detail.data;

  if (detail.status === 404) {
    return (
      <div className="page">
        <h2>Group not found</h2>
        <p className="hint">
          It doesn't exist, or you aren't in it. <Link to="/groups">Back to groups</Link>
        </p>
      </div>
    );
  }
  if (!g) return <div className="page"><p className="hint">Loading…</p></div>;

  const active = g.my_status === "active";
  const pending = g.my_status === "pending";
  const has = (cap: GroupCap) => g.my_caps.includes(cap);
  const tabs: [Tab, string, boolean][] = [
    ["library", "Library", true],
    ["members", "Members", has("members") || active],
    ["subgroups", "Subgroups", g.can_manage],
    ["links", "Join links", has("links")],
    ["settings", "Settings", has("settings")],
    ["quotas", "Quotas", true],
  ];

  const leave = async () => {
    if (!user || !window.confirm(`Leave ${g.name}? You'll lose access to its library.`)) return;
    try {
      await apiJson(`/api/groups/${g.id}/members/${user.id}`, "DELETE");
      await refresh();
      navigate("/groups");
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <div className="page group-page">
      <p className="hint breadcrumb">
        <Link to="/groups">Groups</Link>
        {g.ancestors.map((a) => (
          <span key={a.id}>
            {" / "}
            <Link to={`/groups/${a.id}`}>{a.name}</Link>
          </span>
        ))}
      </p>
      <h2>
        {g.name}
        {g.my_role && g.my_role !== "member" && (
          <span className="status-badge role-badge">{roleName(roles, g.my_role).toLowerCase()}</span>
        )}
        {pending && <span className="status-badge status-queued">waiting for approval</span>}
      </h2>
      {g.description && <p className="group-description">{g.description}</p>}
      <p className="hint">
        {g.member_count} member{g.member_count === 1 ? "" : "s"}
        {g.my_role && (
          <>
            {" · "}
            <button className="link-button" onClick={leave}>
              Leave this group
            </button>
          </>
        )}
      </p>
      {error && <p className="login-error">{error}</p>}

      <div className="profile-tabs">
        {tabs
          .filter(([, , shown]) => shown)
          .map(([t, label]) => (
            <button key={t} className={`profile-tab ${tab === t ? "active" : ""}`} onClick={() => setTab(t)}>
              {label}
            </button>
          ))}
      </div>

      {tab === "library" && <LibraryTab group={g} rev={rev} />}
      {tab === "members" && <MembersTab group={g} onChange={reload} />}
      {tab === "subgroups" && <SubgroupsTab group={g} onChange={reload} />}
      {tab === "links" && <LinksTab group={g} />}
      {tab === "settings" && <SettingsTab key={`${g.id}#${rev}`} group={g} onSaved={reload} />}
      {tab === "quotas" && <QuotasTab key={`${g.id}#${rev}`} group={g} onSaved={reload} />}
    </div>
  );
}

// ---- library -------------------------------------------------------------------------

function LibraryTab({ group, rev }: { group: GroupDetail; rev: number }) {
  const lib = useJson<GroupLibrary>(`/api/groups/${group.id}/library`, rev);
  if (lib.error) return <p className="login-error">{lib.error}</p>;
  if (!lib.data) return <p className="hint">Loading…</p>;
  return (
    <>
      {!group.effective.shared_library && !group.my_caps.includes("library.view") && (
        <p className="hint">This group's library isn't shared: you see only your own jobs here.</p>
      )}
      <SeasonLibrary library={lib.data} groupId={group.id} />
    </>
  );
}

// ---- members -------------------------------------------------------------------------

function MembersTab({ group, onChange }: { group: GroupDetail; onChange: () => void }) {
  const [rev, setRev] = useState(0);
  const members = useJson<Member[]>(`/api/groups/${group.id}/members`, rev);
  const [username, setUsername] = useState("");
  const [role, setRole] = useState("member");
  const roles = useRoles().data?.roles;
  const givable = assignableGroupRoles(roles, group.my_caps);
  const roleHint = givable.find((r) => r.id === role)?.description;
  const managesMembers = group.my_caps.includes("members");
  /** A member's role can be changed only by someone who could give it. */
  const changeable = (r: string) => givable.some((x) => x.id === r);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Rule[]>([]);

  const act = async (fn: () => Promise<unknown>) => {
    setError("");
    try {
      await fn();
      setRev((r) => r + 1);
      onChange();
    } catch (err) {
      setError(errorText(err));
    }
  };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    act(async () => {
      await apiJson(`/api/groups/${group.id}/members`, "POST", { username, role });
      setUsername("");
    });
  };

  const list = members.data ?? [];
  const pending = list.filter((m) => m.status === "pending");
  return (
    <>
      {members.error && <p className="login-error">{members.error}</p>}
      {managesMembers && pending.length > 0 && (
        <p className="hint">
          {pending.length} waiting for approval (join policy: {group.effective.join_policy}).
        </p>
      )}
      <table className="data-table cards">
        <thead>
          <tr>
            <th>User</th>
            <th>Role</th>
            <th>Status</th>
            <th>Joined</th>
            <th>Limits</th>
            {managesMembers && <th></th>}
          </tr>
        </thead>
        <tbody>
          {list.map((m) => (
            <tr key={m.user_id}>
              <td className="cell-title">
                {m.username}
                {m.kind === "guest" && <span className="source-badge"> guest</span>}
              </td>
              <td data-label="Role">
                {managesMembers && changeable(m.role) ? (
                  <SelectField
                    ariaLabel={`${m.username}'s role`} value={m.role}
                    onChange={(v) => act(() => apiJson(`/api/groups/${group.id}/members/${m.user_id}`, "PUT", { role: v }))}
                    options={givable.map((r) => ({ id: r.id, label: r.name.toLowerCase() }))}
                  />
                ) : (
                  roleName(roles, m.role).toLowerCase()
                )}
              </td>
              <td data-label="Status">
                {m.status === "pending" ? (
                  managesMembers && changeable(m.role) ? (
                    <button
                      className="btn-sm"
                      onClick={() =>
                        act(() => apiJson(`/api/groups/${group.id}/members/${m.user_id}`, "PUT", { status: "active" }))
                      }
                    >
                      Approve
                    </button>
                  ) : (
                    "pending"
                  )
                ) : (
                  "active"
                )}
              </td>
              <td data-label="Joined">{localDate(m.joined_at)}</td>
              <td data-label="Limits">
                {editing === m.user_id ? (
                  <div>
                    <QuotaRulesEditor rules={draft} onChange={setDraft} />
                    <button
                      className="btn-sm"
                      onClick={() =>
                        act(async () => {
                          await apiJson(`/api/groups/${group.id}/members/${m.user_id}`, "PUT", { quotas: draft });
                          setEditing(null);
                        })
                      }
                    >
                      Save
                    </button>
                    <button
                      className="btn-sm"
                      onClick={() =>
                        act(async () => {
                          await apiJson(`/api/groups/${group.id}/members/${m.user_id}`, "PUT", { quotas: null });
                          setEditing(null);
                        })
                      }
                    >
                      Use group default
                    </button>
                    <button className="btn-sm" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="hint">{m.quotas ? m.quotas.map(ruleText).join("; ") || "none" : "group default"}</span>
                    {group.can_govern && (
                      <>
                        {" "}
                        <button
                          className="btn-sm"
                          onClick={() => {
                            setDraft(m.quotas ?? (m.kind === "guest" && group.quotas.guest ? group.quotas.guest : group.quotas.member));
                            setEditing(m.user_id);
                          }}
                        >
                          Customize
                        </button>
                      </>
                    )}
                  </>
                )}
              </td>
              {managesMembers && (
                <td className="cell-actions">
                  {changeable(m.role) && (
                  <button
                    className="btn-sm btn-danger"
                    onClick={() => {
                      if (window.confirm(`Remove ${m.username} from ${group.name}?`))
                        act(() => apiJson(`/api/groups/${group.id}/members/${m.user_id}`, "DELETE"));
                    }}
                  >
                    Remove
                  </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {managesMembers && (
        <>
          <h3>Add a member</h3>
          <form className="printer-form inline-form" onSubmit={add}>
            <InputField label="Username (an existing account)" value={username} onChange={setUsername} required />
            <SelectField
              label="Role"
              value={role}
              onChange={setRole}
              options={givable.map((r) => ({ id: r.id, label: r.name.toLowerCase() }))}
            />
            <button className="btn-primary" type="submit">
              Add
            </button>
          </form>
          {roleHint && <p className="hint">{roleHint}</p>}
          <p className="hint">
            People without an account join through a <strong>join link</strong> (Join links tab) when
            this group allows new accounts or guests.
          </p>
        </>
      )}
      {error && <p className="login-error">{error}</p>}
    </>
  );
}

// ---- subgroups -----------------------------------------------------------------------

function SubgroupsTab({ group, onChange }: { group: GroupDetail; onChange: () => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await apiJson("/api/groups", "POST", { name, description, parent_id: group.id });
      setName("");
      setDescription("");
      onChange();
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <>
      {group.children.length === 0 ? (
        <p className="hint">No subgroups.</p>
      ) : (
        <GroupTable groups={group.children} />
      )}
      <h3>New subgroup</h3>
      <form className="printer-form inline-form" onSubmit={create}>
        <InputField label="Name" value={name} onChange={setName} required maxLength={80} />
        <InputField label="Description" value={description} onChange={setDescription} />
        <button className="btn-primary" type="submit">
          Create
        </button>
      </form>
      {error && <p className="login-error">{error}</p>}
    </>
  );
}

// ---- join links ----------------------------------------------------------------------

function LinksTab({ group }: { group: GroupDetail }) {
  const [rev, setRev] = useState(0);
  const links = useJson<JoinLink[]>(`/api/groups/${group.id}/links`, rev);
  const [label, setLabel] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [code, setCode] = useState("");
  const [bypass, setBypass] = useState<"default" | "yes" | "no">("default");
  const [maxUses, setMaxUses] = useState<number | null>(null);
  const [expiresHours, setExpiresHours] = useState<number | null>(null);
  const [error, setError] = useState("");

  const act = async (fn: () => Promise<unknown>) => {
    setError("");
    try {
      await fn();
      setRev((r) => r + 1);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    act(async () => {
      await apiJson(`/api/groups/${group.id}/links`, "POST", {
        label,
        public: isPublic,
        code: isPublic ? code : undefined,
        bypass_approval: bypass === "default" ? undefined : bypass === "yes",
        max_uses: maxUses ?? undefined,
        expires_hours: expiresHours ?? undefined,
      });
      setLabel("");
      setCode("");
      setMaxUses(null);
      setExpiresHours(null);
    });
  };

  const eff = group.effective;
  return (
    <>
      <p className="hint">
        Anyone with a link can join <strong>{group.name}</strong>
        {group.settings.subgroups && group.settings.subgroups.mode !== "none" ? " (and pick a subgroup)" : ""}. New
        accounts: {eff.allow_registration ? "allowed" : "not allowed"}; guests: {eff.allow_guests ? "allowed" : "not allowed"}
        ; joining needs approval: {eff.join_policy === "approval" ? "yes, unless the link skips it" : "no"}. Change
        these on the Settings tab.
      </p>
      <table className="data-table">
        <thead>
          <tr>
            <th>Link</th>
            <th>Kind</th>
            <th>Approval</th>
            <th>Uses</th>
            <th>Expires</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {(links.data ?? []).map((l) => (
            <tr key={l.id} className={l.disabled ? "row-disabled" : undefined}>
              <td>
                {l.label && <div>{l.label}</div>}
                <code className="link-url">{l.url}</code>{" "}
                <button className="btn-sm" onClick={() => navigator.clipboard?.writeText(l.url).catch(() => {})}>
                  Copy
                </button>
              </td>
              <td>{l.public ? "public" : "secret"}</td>
              <td>{l.bypass_approval ? "skips approval" : "follows join policy"}</td>
              <td>
                {l.uses}
                {l.max_uses != null ? ` / ${l.max_uses}` : ""}
              </td>
              <td>{l.expires_at ? localDate(l.expires_at) : "never"}</td>
              <td>
                <button
                  className="btn-sm"
                  onClick={() => act(() => apiJson(`/api/groups/${group.id}/links/${l.id}`, "PUT", { disabled: !l.disabled }))}
                >
                  {l.disabled ? "Enable" : "Disable"}
                </button>
                <button
                  className="btn-sm btn-danger"
                  onClick={() => {
                    if (window.confirm("Delete this link? It stops working at once."))
                      act(() => apiJson(`/api/groups/${group.id}/links/${l.id}`, "DELETE"));
                  }}
                >
                  Delete
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>New join link</h3>
      <form className="printer-form inline-form" onSubmit={create}>
        <InputField label="Label (for you)" value={label} onChange={setLabel} placeholder="e.g. mentors, kickoff flyer" />
        <Choice
          label="Kind"
          value={isPublic ? "public" : "secret"}
          onChange={(v) => setIsPublic(v === "public")}
          options={[
            { id: "secret", label: "Secret (random code)" },
            { id: "public", label: "Public (a code you choose)" },
          ]}
        />
        {isPublic && (
          <InputField
            label="Code (a-z, 0-9, -)"
            value={code}
            onChange={(v) => setCode(v.toLowerCase())}
            required
            pattern="[a-z0-9\-]{3,40}"
          />
        )}
        <Choice
          label="Approval"
          value={bypass}
          onChange={(v) => setBypass(v as "default" | "yes" | "no")}
          options={[
            { id: "default", label: `Default (${isPublic ? "follows the join policy" : "skips approval"})` },
            { id: "yes", label: "Skips approval" },
            { id: "no", label: "Follows the join policy" },
          ]}
        />
        <NumberInput
          label="Max uses"
          value={maxUses}
          onChange={setMaxUses}
          min={1}
          whole
          placeholder="unlimited"
        />
        <NumberInput
          label="Expires after (hours)"
          value={expiresHours}
          onChange={setExpiresHours}
          min={1}
          whole
          placeholder="never"
        />
        <button className="btn-primary" type="submit">
          Create link
        </button>
      </form>
      {error && <p className="login-error">{error}</p>}
    </>
  );
}

// ---- settings ------------------------------------------------------------------------

type TriState = "inherit" | "on" | "off";
const toTri = (v: boolean | undefined): TriState => (v === undefined ? "inherit" : v ? "on" : "off");
const fromTri = (t: TriState): boolean | undefined => (t === "inherit" ? undefined : t === "on");

const BOOL_SETTINGS: {
  key: "shared_library" | "allow_registration" | "allow_guests" | "public_shares";
  label: string;
  help: string;
}[] = [
  { key: "shared_library", label: "Shared library", help: "Members see each other's jobs in this group." },
  { key: "allow_registration", label: "New accounts", help: "The join flow may create passkey accounts." },
  { key: "allow_guests", label: "Guest accounts", help: "The join flow may create guest accounts (no passkey; limited)." },
  {
    key: "public_shares",
    label: "Public share links",
    help: "Jobs, projects and folders charged here may be shared with anyone holding a link (names, facts and plate pictures). Off stops their links; turning it on where it would be off takes the site settings permission.",
  },
];

/** The group's thumbnail logo: upload, replace, remove (managers). */
function LogoSetting({ group }: { group: GroupDetail }) {
  const [rev, setRev] = useState(0);
  const [error, setError] = useState("");
  const overlay = useJson<{ label: string; logo_group: string | null }>(`/api/groups/${group.id}/overlay`, rev).data;
  const own = overlay?.logo_group === group.id;
  const from = overlay?.logo_group
    ? overlay.logo_group === group.id
      ? null
      : (group.ancestors.find((a) => a.id === overlay.logo_group)?.name ?? "a parent group")
    : null;

  const upload = async (file: File) => {
    setError("");
    const form = new FormData();
    form.append("file", file);
    const res = await fetch(`/api/groups/${group.id}/logo`, { method: "PUT", body: form });
    if (!res.ok) setError((await res.json().catch(() => null))?.error ?? `HTTP ${res.status}`);
    setRev((r) => r + 1);
  };
  const remove = async () => {
    setError("");
    await fetch(`/api/groups/${group.id}/logo`, { method: "DELETE" });
    setRev((r) => r + 1);
  };

  return (
    <div className="logo-setting">
      <span>Thumbnail logo</span>
      <div className="logo-row">
        {overlay?.logo_group && (
          <img
            className="logo-preview"
            src={`/api/groups/${group.id}/overlay/logo?rev=${rev}`}
            alt="Logo drawn on thumbnails"
          />
        )}
        <div>
          <p className="hint">
            {own
              ? "Drawn in the corner of every thumbnail of jobs charged here and in subgroups without their own."
              : from
                ? `Inherited from ${from}. Upload one to use your own.`
                : "None. PNG or JPEG; it's shrunk to 256 px."}
            {overlay?.label && <> Label: <strong>{overlay.label}</strong>.</>}
          </p>
          {group.my_caps.includes("settings") && (
            <span className="logo-actions">
              <FileTrigger acceptedFileTypes={["image/png", "image/jpeg"]} onSelect={(files) => files?.[0] && upload(files[0])}>
                <Button className="btn-sm">{own ? "Replace…" : "Upload…"}</Button>
              </FileTrigger>
              {own && (
                <button type="button" className="btn-sm btn-danger" onClick={remove}>
                  Remove
                </button>
              )}
            </span>
          )}
          {error && <p className="login-error">{error}</p>}
        </div>
      </div>
    </div>
  );
}

function SettingsTab({ group, onSaved }: { group: GroupDetail; onSaved: () => void }) {
  // Turning public links on where they'd be off takes the site settings permission.
  const siteSettings = useAuth().can("settings.manage");
  const navigate = useNavigate();
  const [s, setS] = useState<GroupSettings>(group.settings);
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description);
  const [parent, setParent] = useState(group.parent_id ?? "");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const allGroups = useJson<GroupSummary[]>(group.manage_all ? "/api/groups" : null);

  const sourceName = (key: string) => {
    const src = group.effective.sources[key];
    if (src === undefined || src === null) return "site default";
    if (src === group.id) return "this group";
    return group.ancestors.find((a) => a.id === src)?.name ?? "a parent group";
  };
  // What clearing the value would give is only known when it's inherited now.
  const inheritLabel = (key: string, value: string) =>
    group.effective.sources[key] === group.id
      ? "Inherit from parent groups"
      : `Inherit: ${value} (from ${sourceName(key)})`;
  const sub: SubgroupPolicy = s.subgroups ?? {
    mode: "none",
    required: false,
    label: "",
    pattern: "",
    name_template: "",
    creator_becomes_manager: false,
  };
  const setSub = (patch: Partial<SubgroupPolicy>) => {
    const next = { ...sub, ...patch };
    setS({ ...s, subgroups: next.mode === "none" ? undefined : next });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSaved(false);
    try {
      const body: Record<string, unknown> = { name, description, settings: s };
      if (group.manage_all && (parent || null) !== group.parent_id) body.parent_id = parent || null;
      await apiJson(`/api/groups/${group.id}`, "PUT", body);
      setSaved(true);
      onSaved();
    } catch (err) {
      setError(errorText(err));
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete ${group.name}? Its jobs become their creators' personal jobs.`)) return;
    try {
      await apiJson(`/api/groups/${group.id}`, "DELETE");
      navigate("/groups");
    } catch (err) {
      setError(errorText(err));
    }
  };

  const eff = group.effective;
  return (
    <form className="printer-form settings-form" onSubmit={save}>
      <InputField label="Name" value={name} onChange={setName} required maxLength={80} />
      <InputField label="Description" value={description} onChange={setDescription} />
      {group.manage_all && (
        <SelectField
          label="Parent group"
          value={parent}
          onChange={setParent}
          options={[
            { id: "", label: "(top level)" },
            ...(allGroups.data ?? [])
              .filter((o) => o.id !== group.id && !o.path.startsWith(`${group.path} / `))
              .map((o) => ({ id: o.id, label: o.path })),
          ]}
        />
      )}

      <h3>Inherited by subgroups</h3>
      {BOOL_SETTINGS.map(({ key, label, help }) => (
        <Choice
          key={key}
          label={label}
          value={toTri(s[key])}
          onChange={(v) => setS({ ...s, [key]: fromTri(v as TriState) })}
          options={[
            { id: "inherit", label: inheritLabel(key, eff[key] ? "on" : "off") },
            { id: "on", label: "On", disabled: key === "public_shares" && !siteSettings && s[key] !== true && group.settings.public_shares === undefined && !eff[key] },
            { id: "off", label: "Off" },
          ]}
          hint={help}
        />
      ))}
      <Choice
        label="Joining"
        value={s.join_policy ?? "inherit"}
        onChange={(v) => setS({ ...s, join_policy: v === "inherit" ? undefined : (v as "open" | "approval") })}
        options={[
          { id: "inherit", label: inheritLabel("join_policy", eff.join_policy) },
          { id: "open", label: "Open: joiners are members at once" },
          { id: "approval", label: "Approval: a manager approves each joiner" },
        ]}
        hint="Secret links to this exact group skip approval unless set otherwise."
      />
      <SelectField
        label="Uploaded sliced files"
        value={s.uploads ?? "inherit"}
        onChange={(v) => setS({ ...s, uploads: v === "inherit" ? undefined : (v as UploadPolicy) })}
        options={[
          { id: "inherit", label: inheritLabel("uploads", UPLOAD_POLICIES.find(([v]) => v === eff.uploads)?.[1] ?? eff.uploads) },
          ...UPLOAD_POLICIES.map(([v, label]) => ({ id: v, label })),
        ]}
        hint=".gcode.3mf files from Bambu Studio and the like. Their G-code is checked either way; managers of this group and admins are exempt."
      />
      <InputField
        label="Season starts (MM-DD)"
        value={s.season_start ?? ""}
        onChange={(v) => setS({ ...s, season_start: v.trim() || undefined })}
        placeholder={inheritLabel("season_start", eff.season_start)}
        pattern="[0-1][0-9]-[0-3][0-9]"
        hint="The library shows this season first and earlier seasons separately."
      />
      <InputField
        label="Thumbnail label"
        value={s.thumbnail_label ?? ""}
        onChange={(v) => setS({ ...s, thumbnail_label: v || undefined })}
        placeholder={inheritLabel("thumbnail_label", eff.thumbnail_label || "none")}
        disabled={s.thumbnail_label === ""}
        maxLength={64}
        hint={<>Drawn on the plate thumbnail of every job charged here. <code>{"{key}"}</code> is the identifier the group was created under (e.g. a team number), <code>{"{group}"}</code> its name.</>}
      />
      <CheckField selected={s.thumbnail_label === ""} onChange={(v) => setS({ ...s, thumbnail_label: v ? "" : undefined })}>
        No label here (don't inherit one)
      </CheckField>

      <LogoSetting group={group} />

      <div className="rules-setting">
        <CheckField selected={s.print_rules !== undefined} onChange={(v) => setS({ ...s, print_rules: v ? { ...eff.print_rules } : undefined })}>
          Set print rules here
          {s.print_rules === undefined && (
            <span className="hint">
              {" "}
              (inheriting from {sourceName("print_rules")}: {describeRules(eff.print_rules)})
            </span>
          )}
        </CheckField>
        {s.print_rules !== undefined && (
          <PrintRulesEditor rules={s.print_rules} onChange={(r) => setS({ ...s, print_rules: r })} />
        )}
      </div>

      <h3>This group only</h3>
      {group.manage_all && (
        <CheckField selected={!!s.listed} onChange={(v) => setS({ ...s, listed: v || undefined })}>
          Offer “Join {name}” on the sign-in page
        </CheckField>
      )}
      <Choice
        label="Subgroups for joiners"
        value={sub.mode}
        onChange={(v) => setSub({ mode: v as SubgroupPolicy["mode"] })}
        options={[
          { id: "none", label: "None: join this group itself" },
          { id: "choose", label: "Choose one of the existing subgroups" },
          { id: "self_service", label: "Type an identifier; a new subgroup is created when needed" },
        ]}
      />
      {sub.mode !== "none" && (
        <>
          <CheckField selected={sub.required} onChange={(v) => setSub({ required: v })}>
            Joiners must pick a subgroup (they don't join this group itself)
          </CheckField>
          <InputField
            label="What to call the choice"
            value={sub.label}
            onChange={(v) => setSub({ label: v })}
            placeholder="e.g. Team number"
          />
        </>
      )}
      {sub.mode === "self_service" && (
        <>
          <InputField
            label="Allowed identifiers (regular expression, whole value)"
            value={sub.pattern}
            onChange={(v) => setSub({ pattern: v })}
            placeholder="[0-9]{1,5}"
            required
          />
          <InputField
            label="New subgroup name ({value} = the identifier)"
            value={sub.name_template}
            onChange={(v) => setSub({ name_template: v })}
            placeholder="Team {value}"
            required
          />
          <CheckField selected={sub.creator_becomes_manager} onChange={(v) => setSub({ creator_becomes_manager: v })}>
            Whoever creates a subgroup becomes its manager
          </CheckField>
        </>
      )}

      <button className="btn-primary" type="submit">
        Save settings
      </button>
      {saved && <p className="hint">Saved.</p>}
      {error && <p className="login-error">{error}</p>}
      {group.can_govern && group.children.length === 0 && (
        <p>
          <button type="button" className="btn-sm btn-danger" onClick={remove}>
            Delete this group
          </button>
        </p>
      )}
    </form>
  );
}

// ---- quotas --------------------------------------------------------------------------

function QuotasTab({ group, onSaved }: { group: GroupDetail; onSaved: () => void }) {
  const [q, setQ] = useState<GroupQuotas>({ pool: group.quotas.pool ?? [], member: group.quotas.member ?? [], guest: group.quotas.guest });
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const usage = useJson<{ lines: QuotaLine[]; members: { user_id: string; username: string; lines: QuotaLine[] }[] }>(
    `/api/groups/${group.id}/usage`,
  );

  const save = async () => {
    setError("");
    setSaved(false);
    try {
      await apiJson(`/api/groups/${group.id}`, "PUT", { quotas: q });
      setSaved(true);
      onSaved();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <>
      <h3>Your usage here</h3>
      <p className="hint">
        Every limit that applies when you slice for this group: this group's and its parent groups'. Your own
        account limits are on the Account page.
      </p>
      {usage.data ? <UsageLines lines={usage.data.lines} /> : <p className="hint">Loading…</p>}

      {usage.data && usage.data.members.length > 0 && (
        <>
          <h3>Members' usage of the per-member limits</h3>
          <table className="data-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Usage</th>
              </tr>
            </thead>
            <tbody>
              {usage.data.members.map((m) => (
                <tr key={m.user_id}>
                  <td>{m.username}</td>
                  <td>
                    {m.lines.length === 0
                      ? "no per-member limits"
                      : m.lines
                          .map((l) => `${l.group_name}: ${usageText(l)}`)
                          .join("; ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h3>Limits</h3>
      {!group.can_govern && (
        <p className="hint">Set by admins or managers of a parent group.</p>
      )}
      <div className="quota-sections">
        <div>
          <h4>Shared pool</h4>
          <p className="hint">Everything charged to this group and its subgroups, together.</p>
          <QuotaRulesEditor rules={q.pool} onChange={(pool) => setQ({ ...q, pool })} disabled={!group.can_govern} />
        </div>
        <div>
          <h4>Per member</h4>
          <p className="hint">Each member's own jobs in this group and its subgroups. Members can have their own limits (Members tab).</p>
          <QuotaRulesEditor rules={q.member} onChange={(member) => setQ({ ...q, member })} disabled={!group.can_govern} />
        </div>
        <div>
          <h4>Per guest</h4>
          <CheckField selected={q.guest !== undefined} onChange={(v) => setQ({ ...q, guest: v ? [...q.member] : undefined })} disabled={!group.can_govern}>
            Guests get different limits from other members
          </CheckField>
          {q.guest !== undefined && (
            <QuotaRulesEditor rules={q.guest} onChange={(guest) => setQ({ ...q, guest })} disabled={!group.can_govern} />
          )}
        </div>
      </div>
      {group.can_govern && (
        <button className="btn-primary btn-inline" onClick={save}>
          Save limits
        </button>
      )}
      {saved && <p className="hint">Saved.</p>}
      {error && <p className="login-error">{error}</p>}
    </>
  );
}
