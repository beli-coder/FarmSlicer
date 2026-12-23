// /projects: what people need printed, most urgent first, and a form for a
// new one.

import { ItemLabels, LabelFilter } from "../components/Labels";
import { useLabelFilter } from "../labels";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { apiJson } from "../auth";
import { errorText, localDate, useJson } from "../api";
import ProgressBar from "../components/ProgressBar";
import Icon from "../components/Icon";
import PageHeader, { EmptyState } from "../components/PageHeader";
import { STATUS_LABELS, overdue, progressText, type Project } from "../projects";
import { DateField, InputField, NumberInput, SearchField } from "../components/FormFields";
import { SelectField } from "../components/Choice";

interface MeGroups {
  chargeable: { id: string; path: string }[];
}

export default function ProjectsPage() {
  const [show, setShow] = useState<"active" | "all">("active");
  const [search, setSearch] = useState("");
  const [rev, setRev] = useState(0);
  const params = new URLSearchParams();
  if (show === "active") params.set("status", "active");
  if (search.trim()) params.set("q", search.trim());
  const projects = useJson<Project[]>(`/api/projects?${params}`, rev);
  const [creating, setCreating] = useState(false);
  const [labelFilter, setLabelFilter] = useState<string[]>([]);
  const labelled = useLabelFilter("project", labelFilter);

  return (
    <div className="page">
      <PageHeader
        title="Projects"
        icon="projects"
        actions={
          <button className={creating ? "btn-sm" : "btn-primary btn-inline"} onClick={() => setCreating((c) => !c)}>
            {creating ? (
              "Cancel"
            ) : (
              <>
                <Icon name="plus" /> New project
              </>
            )}
          </button>
        }
      >
        What needs printing, part by part, and how far each part has got: good copies, copies on a printer or
        waiting to be checked, and copies that failed and need printing again. Slice a part for a project from the
        Slice page (Project), or add an existing job from its page.
      </PageHeader>
      {creating && <NewProject onCreated={() => setRev((r) => r + 1)} />}
      <div className="list-toolbar">
        <SearchField
            label="Search projects"
            value={search}
            onChange={setSearch}
            placeholder="Search name, client, order…"
          />
        <LabelFilter value={labelFilter} onChange={setLabelFilter} />
        <div className="segmented" role="group" aria-label="Which projects">
          <button className={show === "active" ? "active" : ""} aria-pressed={show === "active"} onClick={() => setShow("active")}>
            In progress
          </button>
          <button className={show === "all" ? "active" : ""} aria-pressed={show === "all"} onClick={() => setShow("all")}>
            All
          </button>
        </div>
      </div>
      {projects.error && <p className="login-error">{projects.error}</p>}
      {projects.data?.length === 0 && (
        <EmptyState
          icon="projects"
          title={search.trim() ? "No projects match" : show === "active" ? "No projects in progress" : "No projects yet"}
          action={
            !creating &&
            !search.trim() && (
              <button className="btn-primary btn-inline" onClick={() => setCreating(true)}>
                <Icon name="plus" /> New project
              </button>
            )
          }
        >
          A project is what someone needs printed: its parts, how many of each, and when.
        </EmptyState>
      )}
      {projects.data && projects.data.length > 0 && (
        <table className="data-table cards">
          <thead>
            <tr>
              <th>Project</th>
              <th>Status</th>
              <th>Progress</th>
              <th>Due</th>
              <th>For</th>
            </tr>
          </thead>
          <tbody>
            {projects.data.filter((p) => !labelled || labelled.has(p.id)).map((p) => (
              <tr key={p.id}>
                <td className="cell-title">
                  <Link to={`/projects/${p.id}`}>{p.name}</Link>
                  <ItemLabels kind="project" id={p.id} />
                  {p.priority !== 0 && <span className="hint"> · priority {p.priority}</span>}
                  {p.external_ref && <div className="hint">{p.external_ref}</div>}
                </td>
                <td data-label="Status">
                  <span className={`status-badge project-${p.status}`}>{STATUS_LABELS[p.status]}</span>
                </td>
                <td data-label="Progress" className="project-progress-cell">
                  <ProgressBar progress={p.summary} wanted={p.summary.wanted} />
                  <span className="hint">
                    {p.summary.items_done}/{p.summary.items} parts done · {progressText(p.summary)}
                  </span>
                </td>
                <td data-label="Due" className={overdue(p.due_at, p.status) ? "printer-error" : ""}>
                  {p.due_at ? localDate(p.due_at.length === 10 ? `${p.due_at} 12:00:00` : p.due_at) : "—"}
                </td>
                <td data-label="For">
                  {p.client_ref ?? p.group_name ?? p.username ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function NewProject({ onCreated }: { onCreated: () => void }) {
  const navigate = useNavigate();
  const groups = useJson<MeGroups>("/api/me").data?.chargeable ?? [];
  const [form, setForm] = useState({ name: "", group_id: "", client_ref: "", external_ref: "", due_at: "", priority: 0, notes: "" });
  const [error, setError] = useState("");
  const set = (k: keyof typeof form, v: string | number) => setForm((f) => ({ ...f, [k]: v }));

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      const p = await apiJson<Project>("/api/projects", "POST", {
        ...form,
        group_id: form.group_id || null,
        due_at: form.due_at || null,
      });
      onCreated();
      navigate(`/projects/${p.id}`);
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <form className="printer-form project-form" onSubmit={create}>
      <InputField label="Name" value={form.name} onChange={(v) => set("name", v)} required maxLength={200} />
      {groups.length > 0 && (
        <SelectField
          label="Group"
          value={form.group_id}
          onChange={(v) => set("group_id", v)}
          options={[{ id: "", label: "Personal" }, ...groups.map((g) => ({ id: g.id, label: g.path }))]}
        />
      )}
      <InputField
        label="Client reference (optional)"
        value={form.client_ref}
        onChange={(v) => set("client_ref", v)}
        maxLength={200}
        hint="Whoever it's for, as your own records name them. FarmSlicer keeps no customer details."
      />
      <InputField
        label="Order number (optional)"
        value={form.external_ref}
        onChange={(v) => set("external_ref", v)}
        maxLength={200}
      />
      <DateField label="Due (optional)" value={form.due_at} onChange={(v) => set("due_at", v)} />
      <NumberInput
        label="Priority"
        value={form.priority}
        onChange={(v) => v !== null && set("priority", v)}
        min={-100}
        max={100}
        whole
        hint="Higher goes first in the queue."
      />
      <InputField label="Notes" value={form.notes} onChange={(v) => set("notes", v)} rows={2} />
      {error && <p className="login-error">{error}</p>}
      <button className="btn-primary" type="submit" style={{ width: "auto" }}>
        Create project
      </button>
    </form>
  );
}
