// Notes: what the tenant knows and wants, which each step reads by type (design/shared/notes-and-prompt-builder.md).
// As the prototype draws its Context page: the project's Note groups, then the Notes of one group. Adding a Note (and
// its group, when new) makes a draft, reviewed and applied like any change.

import { useState } from "react";
import type { FormEvent } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { Row } from "./Records";
import { useRecords } from "./StepPage";
import { Badge, DetailHeader, whyNoChange } from "./ui";

const TYPES = ["source_information", "enrichment_requirement", "analysis_requirement", "subject_area_requirement",
  "operational_model_requirement", "dimensional_model_requirement", "kpi_requirement", "reporting_requirement",
  "mapping_requirement", "code_requirement", "validation_requirement", "agent"];
const words = (code: unknown) => String(code ?? "").replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

export function NotesPage({ ctx, group }: { ctx: Ctx; group?: string }) {
  const [seen, setSeen] = useState(0);
  const groups = useRecords(ctx, "context_group", seen);
  const notes = useRecords(ctx, "context_record", seen);
  const [adding, setAdding] = useState(false);
  const why = whyNoChange(ctx);
  const open = groups.find((g) => g.context_group_name === group);
  const notesOf = (name: unknown) => notes.filter((n) => n.context_group_name === name);

  const addButton = (
    <button className="button button-primary button-small" type="button" disabled={!!why} title={why} onClick={() => setAdding(true)}>Add Note</button>
  );
  return (
    <div className="context-page workflow-command-center">
      {group ? (
        <header className="workspace-toolbar">
          <div className="workflow-command-context">
            <DetailHeader back="#/notes" label="Note groups" title={group}
                          sub={open ? `${words(open.context_type_code)} · ${open.system_code ?? "Whole project"}` : undefined} />
          </div>
          <div className="workflow-command-actions">{addButton}</div>
        </header>
      ) : (
        <header className="workflow-commandbar project-section-toolbar context-commandbar">
          <h1 className="project-section-title sr-only">Notes</h1>
          <div className="workflow-command-context">
            <span>Facts and requirements the AI reads. Each step reads only its own types; a group for one system goes in only when a Run involves that system.</span>
          </div>
          <div className="workflow-command-actions">{addButton}</div>
        </header>
      )}
      <div className="workflow-table-scroll table-scroll ledger-grid" role="region" tabIndex={0}>
        {group ? (
          <table className="context-records-table">
            <thead><tr><th>Number</th><th>Note</th><th>Source reference</th><th>Status</th><th>Lock</th></tr></thead>
            <tbody>
              {notesOf(group).map((n) => (
                <tr key={String(n.context_record_number)}>
                  <td><strong>#{String(n.context_record_number)}</strong></td>
                  <td className="context-record-text">{String(n.context_record_text)}</td>
                  <td className="context-source-reference">{String(n.context_record_source_reference ?? "")}</td>
                  <td><Badge kind={n.is_active ? "success" : "neutral"}>{n.is_active ? "Active" : "Inactive"}</Badge></td>
                  <td>{n.is_locked ? "Locked" : "Open"}</td>
                </tr>
              ))}
              {notesOf(group).length === 0 && <tr><td colSpan={5}><div className="surface-state compact">No Notes in this group yet.</div></td></tr>}
            </tbody>
          </table>
        ) : (
          <table>
            <thead><tr><th>Note group</th><th>Note type</th><th>Source system</th><th>Notes</th><th>Locked</th><th>Status</th></tr></thead>
            <tbody>
              {groups.map((g) => (
                <tr key={String(g.context_group_name)}>
                  <td><a className="text-action" href={`#/notes/${encodeURIComponent(String(g.context_group_name))}`}><strong>{String(g.context_group_name)}</strong></a></td>
                  <td>{words(g.context_type_code)}</td>
                  <td>{String(g.system_code ?? "Whole project")}</td>
                  <td>{notesOf(g.context_group_name).length}</td>
                  <td>{notesOf(g.context_group_name).filter((n) => n.is_locked).length}</td>
                  <td><Badge kind={g.is_active ? "success" : "neutral"}>{g.is_active ? "Active" : "Inactive"}</Badge></td>
                </tr>
              ))}
              {groups.length === 0 && <tr><td colSpan={6}><div className="surface-state compact">No Notes yet. Add the first one.</div></td></tr>}
            </tbody>
          </table>
        )}
      </div>
      {adding && <AddNote ctx={ctx} groups={groups} notes={notes} group={group} onClose={() => { setAdding(false); setSeen((n) => n + 1); }} />}
    </div>
  );
}

// Add a Note: to a group already saved, or to a new group with its type and system. It becomes a draft.
function AddNote({ ctx, groups, notes, group, onClose }: { ctx: Ctx; groups: Row[]; notes: Row[]; group?: string; onClose: () => void }) {
  const [name, setName] = useState(group ?? "");
  const saved = groups.find((g) => String(g.context_group_name).toLowerCase() === name.trim().toLowerCase());

  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (key: string) => String(form.get(key) ?? "").trim();
    const groupName = saved ? String(saved.context_group_name) : name.trim();
    const next = Math.max(0, ...notes.filter((n) => n.context_group_name === groupName).map((n) => Number(n.context_record_number))) + 1;
    const documents: Record<string, Row[]> = {
      context_record: [{ context_group_name: groupName, context_record_number: next, context_record_text: text("text") }],
    };
    if (!saved) documents.context_group = [{ context_group_name: groupName, context_type_code: text("type"), system_code: text("system") || null }];
    api<{ change_set_id: number }>("POST", `/api/projects/${ctx.projectId}/change-sets`, { title: `Note in ${groupName}`, documents })
      .then((r) => ctx.go(`#/change-set/${r.change_set_id}`))
      .catch(ctx.showError);
  }

  return (
    <div className="dialog-scrim" role="presentation" onClick={onClose}>
      <section className="atlas-dialog" role="dialog" aria-modal="true" aria-label="Add Note" onClick={(e) => e.stopPropagation()}>
        <header>
          <div><small>Notes · by hand</small><h2>Add Note</h2></div>
          <button className="panel-close" type="button" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <form onSubmit={add}>
          <label className="atlas-field">
            <span>Note group</span>
            <input list="note-groups" value={name} onChange={(e) => setName(e.target.value)} placeholder="Such as KICS facts" required />
            <datalist id="note-groups">{groups.map((g) => <option key={String(g.context_group_name)} value={String(g.context_group_name)} />)}</datalist>
          </label>
          {!saved && (
            <>
              <label className="atlas-field">
                <span>Note type <small>for a new group</small></span>
                <select name="type">{TYPES.map((t) => <option key={t} value={t}>{words(t)}</option>)}</select>
              </label>
              <label className="atlas-field">
                <span>Source system <small>empty: the whole project</small></span>
                <input name="system" placeholder="Such as KICS" />
              </label>
            </>
          )}
          <label className="atlas-field">
            <span>Note</span>
            <textarea name="text" rows={4} required />
          </label>
          <footer>
            <button className="button button-secondary" type="button" onClick={onClose}>Cancel</button>
            <button className="button button-primary" type="submit">Make a draft</button>
          </footer>
        </form>
      </section>
    </div>
  );
}
