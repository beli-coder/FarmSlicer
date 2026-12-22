import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { apiJson, useAuth } from "../auth";
import { errorText, useJson } from "../api";
import type { GroupSummary } from "../groups";
import GroupTable from "../components/GroupTable";
import PageHeader from "../components/PageHeader";
import { InputField } from "../components/FormFields";

/** /groups — the caller's groups (admins: every group), joining, creating top-level groups. */
export default function GroupsPage() {
  const { status, can, isGuest } = useAuth();
  const managesAll = can("groups.manage_all");
  const navigate = useNavigate();
  const [rev, setRev] = useState(0);
  const groups = useJson<GroupSummary[]>("/api/groups", rev);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [link, setLink] = useState("");
  const [error, setError] = useState("");

  const all = groups.data ?? [];
  const mine = all.filter((g) => g.my_role);
  const others = all.filter((g) => !g.my_role);
  const joinable = (status?.join_groups ?? []).filter((j) => !mine.some((g) => g.id === j.id));

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      const g = await apiJson<GroupSummary>("/api/groups", "POST", { name, description });
      setName("");
      setDescription("");
      setRev((r) => r + 1);
      navigate(`/groups/${g.id}`);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const openLink = (e: React.FormEvent) => {
    e.preventDefault();
    // Accept a whole URL or just the code.
    const code = link.trim().replace(/^.*\/join\//, "").replace(/[/?#].*$/, "");
    if (code) navigate(`/join/${encodeURIComponent(code)}`);
  };

  return (
    <div className="page">
      <PageHeader title="Groups" icon="groups">
        Jobs you slice for a group land in its library, where its members can see them. Groups can have
        subgroups; limits and settings carry down from parent groups.
      </PageHeader>

      <h3>Your groups</h3>
      {groups.data === undefined ? (
        <p className="hint">Loading…</p>
      ) : mine.length === 0 ? (
        <p className="hint">You aren't in any group yet.</p>
      ) : (
        <GroupTable groups={mine} />
      )}

      {others.length > 0 && (
        <>
          <h3>{managesAll ? "All other groups" : "Groups you manage"}</h3>
          <GroupTable groups={others} />
        </>
      )}

      <h3>Join a group</h3>
      {joinable.length > 0 && (
        <ul className="join-list">
          {joinable.map((j) => (
            <li key={j.id}>
              <Link to={`/join/group/${j.id}`}>Join {j.name}</Link>
              {j.description && <span className="hint"> · {j.description}</span>}
            </li>
          ))}
        </ul>
      )}
      <form className="printer-form inline-form" onSubmit={openLink}>
        <InputField
          label="Got a join link? Paste it here"
          value={link}
          onChange={setLink}
          placeholder="https://…/join/…"
        />
        <button className="btn-primary" type="submit" disabled={!link.trim()}>
          Open
        </button>
      </form>

      {managesAll && !isGuest && (
        <>
          <h3>New top-level group</h3>
          <form className="printer-form inline-form" onSubmit={create}>
            <InputField label="Name" value={name} onChange={setName} required maxLength={80} />
            <InputField label="Description" value={description} onChange={setDescription} />
            <button className="btn-primary" type="submit">
              Create
            </button>
          </form>
          <p className="hint">Managers create subgroups from a group's Subgroups tab.</p>
        </>
      )}
      {error && <p className="login-error">{error}</p>}
    </div>
  );
}
