// Context, as the prototype draws it (v3's tables context_group and context_record): what the tenant knows and wants,
// which each step reads by context type (design/shared/notes-and-prompt-builder.md). First the context groups under
// their context type, each type written once (Nov 29, Maaz), then one group's records. Every hand edit makes a draft,
// reviewed and applied like any change.

import { useState } from "react";
import type { Ctx } from "./App";
import { useRecords, useScope } from "./Records";
import type { Row } from "./Records";
import {
  ActiveBadge, Check, CheckAll, Commandbar, EditDialog, Facts, FilterClear, FilterInput, FilterSelect, FilterToggle, firstOf,
  Ledger, LockNote, lockWord, onOff, QuickButton, QuickView, QvDef, QvFacts, QvList, SelectionBar, toggled,
} from "./proto";
import { latest, RefreshButton, whyNoChange } from "./ui";

const TYPES = ["source_information", "enrichment_requirement", "analysis_requirement", "subject_area_requirement",
  "operational_model_requirement", "dimensional_model_requirement", "kpi_requirement", "reporting_requirement",
  "mapping_requirement", "code_requirement", "validation_requirement", "agent"];
const words = (code: unknown) => String(code ?? "").replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
const WHOLE = "Whole project";
// A context type shows as a tag, so the types stand out (Nov 29, Maaz).
const TypeTag = ({ code }: { code: unknown }) => <span className="subject-area-tag">{words(code)}</span>;

export function ContextPage({ ctx, group }: { ctx: Ctx; group?: string }) {
  const [seen, setSeen] = useState(0);
  const groups = useRecords(ctx, "context_group", seen);
  const records = useRecords(ctx, "context_record", seen);
  const scope = useScope(ctx, seen);
  const systems = [...new Set(scope.map((t) => t.source_system_code))].sort();
  const notesOf = (name: unknown) => records.filter((n) => n.context_group_name === name);
  const g = groups.find((x) => x.context_group_name === group);
  return group
    ? <ContextGroup ctx={ctx} group={g ?? { context_group_name: group }} notes={notesOf(group)} systems={systems} />
    : <ContextGroups ctx={ctx} groups={groups} notesOf={notesOf} systems={systems} onRefresh={() => setSeen((n) => n + 1)} />;
}

const groupFields = (systems: string[]) => [
  { name: "context_group_name", label: "Context group name", type: "text" as const, required: true },
  { name: "context_type_code", label: "Context type", type: "select" as const, options: TYPES.map((t): [string, string] => [t, words(t)]) },
  { name: "system_code", label: "Source system", type: "select" as const, options: [WHOLE, ...systems] },
  { name: "context_group_description", label: "Description", type: "area" as const },
];
// The dialog shows "Whole project" for a group of no system; the record keeps it empty.
const asForm = (g: Row) => ({ ...g, system_code: g.system_code ?? WHOLE });
const asRecord = (r: Row) => ({ ...r, system_code: r.system_code === WHOLE ? null : r.system_code });

function ContextGroups({ ctx, groups, notesOf, systems, onRefresh }: {
  ctx: Ctx; groups: Row[]; notesOf: (name: unknown) => Row[]; systems: string[]; onRefresh: () => void;
}) {
  const [filters, setFilters] = useState(false);
  const [f, setF] = useState({ name: "", type: "", system: "", status: "" });
  const [quick, setQuick] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const why = whyNoChange(ctx);
  const typeOrder = (x: Row) => TYPES.indexOf(String(x.context_type_code));
  const list = groups.filter((x) => String(x.context_group_name).toLowerCase().startsWith(f.name.toLowerCase())
    && (!f.type || x.context_type_code === f.type) && (!f.system || (x.system_code ?? WHOLE) === f.system)
    && (!f.status || onOff(x.is_active) === f.status))
    .sort((a, b) => typeOrder(a) - typeOrder(b) || String(a.context_group_name).localeCompare(String(b.context_group_name)));
  const q = groups.find((x) => x.context_group_name === quick);
  return (
    <div className="context-page workflow-command-center">
      <Commandbar title="Context groups" context={<LockNote ctx={ctx} />} cls="context-commandbar">
        <FilterToggle open={filters} onClick={() => setFilters(!filters)} />
        <span className="workflow-activity-slot" />
        <RefreshButton onClick={onRefresh} />
        <button className="button button-primary button-small" type="button" disabled={!!why} title={why} onClick={() => setCreating(true)}>Create group</button>
      </Commandbar>
      <div className="workflow-filter-panel" hidden={!filters}>
        <form className="workflow-filterbar context-group-filterbar" onSubmit={(e) => e.preventDefault()}>
          <FilterInput label="Context group name starts with" value={f.name} onChange={(name) => setF({ ...f, name })} />
          <FilterSelect label="Context type" value={f.type} options={[["", "All types"], ...TYPES.map((t): [string, string] => [t, words(t)])]} onChange={(type) => setF({ ...f, type })} />
          <FilterSelect label="Source system" value={f.system} options={[["", "All systems"], ...[...systems, WHOLE].map((s): [string, string] => [s, s])]} onChange={(system) => setF({ ...f, system })} />
          <FilterSelect label="Status" value={f.status} options={[["", "All"], ["Active", "Active"], ["Inactive", "Inactive"]]} onChange={(status) => setF({ ...f, status })} />
          <FilterClear onClear={() => setF({ name: "", type: "", system: "", status: "" })} />
        </form>
      </div>
      <Ledger cols={8} label="Context groups" empty="No context yet. Create a group to start."
              head={<><th>Context type</th><th>Context group</th><th>Source system</th><th>Context</th><th>Locked</th><th>Status</th><th>Updated</th><th>Actions</th></>}>
        {list.map((x, i) => {
          const name = String(x.context_group_name), notes = notesOf(name);
          const firstOfType = i === 0 || list[i - 1].context_type_code !== x.context_type_code;
          return (
            <tr key={name}>
              {firstOfType && (
                <td className="context-type-cell" rowSpan={list.filter((y) => y.context_type_code === x.context_type_code).length}>
                  <TypeTag code={x.context_type_code} />
                </td>
              )}
              <td><a className="text-action" href={`#/context/${encodeURIComponent(name)}`}><strong>{name}</strong></a></td>
              <td>{String(x.system_code ?? WHOLE)}</td>
              <td>{notes.length}</td>
              <td>{notes.filter((n) => n.is_locked).length}</td>
              <td><ActiveBadge active={x.is_active} /></td>
              <td>{latest([x, ...notes])}</td>
              <td><QuickButton open={quick === name} label={name} onClick={() => setQuick(quick === name ? null : name)} /></td>
            </tr>
          );
        })}
      </Ledger>
      {q && (
        <QuickView title={String(q.context_group_name)} sub={`${words(q.context_type_code)} · ${String(q.system_code ?? WHOLE)}`}
                   href={`#/context/${encodeURIComponent(String(q.context_group_name))}`} onClose={() => setQuick(null)}>
          <QvDef text={q.context_group_description} />
          <QvFacts pairs={[["Status", onOff(q.is_active)], ["Context", notesOf(q.context_group_name).length],
            ["Locked", notesOf(q.context_group_name).filter((n) => n.is_locked).length]]} />
          <QvList title="Context" count={firstOf(notesOf(q.context_group_name).length, 3)} head={["#", "Context"]}
                  rows={notesOf(q.context_group_name).slice(0, 3).map((n) => [`#${n.context_record_number}`, String(n.context_record_text)])} />
        </QuickView>
      )}
      {creating && (
        <EditDialog ctx={ctx} small="Context" title="Create context group" part="context_group" hint="The context type decides which steps read this group."
                    record={asForm({ context_type_code: TYPES[0], is_active: true })} fields={groupFields(systems)} toRecord={asRecord}
                    draftTitle="Create context group" onClose={() => setCreating(false)} />
      )}
    </div>
  );
}

function ContextGroup({ ctx, group: g, notes, systems }: { ctx: Ctx; group: Row; notes: Row[]; systems: string[] }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState(false);
  const [f, setF] = useState({ text: "", status: "", lock: "" });
  const [editing, setEditing] = useState<Row | "group" | null>(null);
  const why = whyNoChange(ctx);
  const name = String(g.context_group_name);
  const next = Math.max(0, ...notes.map((n) => Number(n.context_record_number))) + 1;
  const key = (n: Row) => String(n.context_record_number);
  const list = notes.filter((n) => String(n.context_record_text).toLowerCase().includes(f.text.toLowerCase())
    && (!f.status || onOff(n.is_active) === f.status) && (!f.lock || lockWord(n.is_locked) === f.lock));
  const isNew = editing !== null && editing !== "group" && !notes.includes(editing);
  return (
    <article className="context-page">
      <div className="context-records-workspace workflow-command-center">
        <header className="workspace-toolbar">
          <div className="workflow-command-context">
            <div className="workspace-record-heading">
              <a className="text-action" href="#/context">← Context groups</a>
              <h1>{name}</h1>
              <p><TypeTag code={g.context_type_code} /> {String(g.system_code ?? WHOLE)} · {onOff(g.is_active)}</p>
            </div>
          </div>
          <div className="workflow-command-actions">
            <FilterToggle open={filters} onClick={() => setFilters(!filters)} />
            <span className="workflow-activity-slot" />
            <button className="button button-primary button-small" type="button" disabled={!!why} title={why}
                    onClick={() => setEditing({ context_group_name: name, context_record_number: next, is_active: true, is_locked: false })}>Add context</button>
            <button className="button button-secondary button-small" type="button" disabled={!!why} title={why} onClick={() => setEditing("group")}>Edit group</button>
          </div>
        </header>
        <SelectionBar ctx={ctx} part="context_record" rows={notes.filter((n) => picked.has(key(n)))} title={`context in ${name}`} />
        <div className="workflow-filter-panel" hidden={!filters}>
          <form className="workflow-filterbar context-record-filterbar" onSubmit={(e) => e.preventDefault()}>
            <FilterInput label="Search context" value={f.text} onChange={(text) => setF({ ...f, text })} />
            <FilterSelect label="Status" value={f.status} options={[["", "All statuses"], ["Active", "Active"], ["Inactive", "Inactive"]]} onChange={(status) => setF({ ...f, status })} />
            <FilterSelect label="Lock" value={f.lock} options={[["", "All locks"], ["Locked", "Locked"], ["Open", "Open"]]} onChange={(lock) => setF({ ...f, lock })} />
            <FilterClear onClear={() => setF({ text: "", status: "", lock: "" })} />
          </form>
        </div>
        <Ledger cols={8} cls="context-records-table" label="Context" empty="No context in this group yet."
                head={<>
                  <th><CheckAll keys={list.map(key)} picked={picked} onSet={setPicked} /></th>
                  <th>Number</th><th>Record</th><th>Source reference</th><th>Status</th><th>Lock</th><th>Updated</th><th>Actions</th>
                </>}>
          {list.map((n) => (
            <tr key={key(n)}>
              <td><Check on={picked.has(key(n))} onChange={() => setPicked(toggled(picked, key(n)))} /></td>
              <td><strong>#{key(n)}</strong></td>
              <td className="context-record-text">{String(n.context_record_text)}</td>
              <td className="context-source-reference">{String(n.context_record_source_reference ?? "")}</td>
              <td>{onOff(n.is_active)}</td>
              <td>{lockWord(n.is_locked)}</td>
              <td>{latest([n])}</td>
              <td><button className="text-action" type="button" disabled={!!(n.is_locked || why)} onClick={() => setEditing(n)}>Edit</button></td>
            </tr>
          ))}
        </Ledger>
        <details className="detail-section detail-disclosure">
          <summary><h2>Group details</h2></summary>
          <dl className="workspace-detail-facts"><div><dt>Description</dt><dd>{String(g.context_group_description ?? "—")}</dd></div></dl>
          <Facts pairs={[["Context type", words(g.context_type_code)], ["Source system", String(g.system_code ?? WHOLE)]]} />
        </details>
      </div>
      {editing === "group" && (
        <EditDialog ctx={ctx} small="Context" title="Edit context group" part="context_group" hint="The context type decides which steps read this group."
                    record={asForm(g)} fields={groupFields(systems)} toRecord={asRecord}
                    draftTitle={`Edit context group ${name}`} onClose={() => setEditing(null)} />
      )}
      {editing && editing !== "group" && (
        <EditDialog ctx={ctx} small={`${name} · #${editing.context_record_number}`} title={isNew ? "Add context" : "Edit context"}
                    hint={isNew ? `It gets number ${editing.context_record_number}, the next free number in this group.` : undefined}
                    part="context_record" record={editing} onClose={() => setEditing(null)}
                    draftTitle={`${isNew ? "Add" : "Edit"} context in ${name}`}
                    fields={[{ name: "context_record_text", label: "Context", type: "area", required: true },
                      { name: "context_record_source_reference", label: "Source reference", type: "text" }]} />
      )}
    </article>
  );
}
