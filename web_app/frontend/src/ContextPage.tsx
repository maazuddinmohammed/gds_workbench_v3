// Context, as the prototype draws it (v3's tables context_group and context_record): what the tenant knows and wants,
// which each step reads by context type (design/shared/notes-and-prompt-builder.md). First the context groups under
// their context type, each type written once (Nov 29, Maaz), then one group's own page with its numbered context.
// Every hand edit makes a draft, reviewed and applied like any change.

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import { EditDialog, lockedWhy, recordActs } from "./Edit";
import type { Field } from "./Edit";
import { Icon } from "./icons";
import { ActTag, ListPage, LockTag, Props, Refresher, SelBar, Table } from "./List";
import type { Sheet } from "./List";
import { useRecords } from "./Records";
import type { Row } from "./Records";
import { Banners, latest, num, useDrafts, whyNoChange } from "./ui";

// The context types in the path's order (the seed's names); the hue says which part of the path a type feeds.
const TYPES: Record<string, string> = {
  source_information: "Source information", enrichment_requirement: "Enrichment requirements", analysis_requirement: "Analysis requirements",
  subject_area_requirement: "Subject area requirements", operational_model_requirement: "Operational model requirements",
  dimensional_model_requirement: "Dimensional model requirements", kpi_requirement: "KPI requirements", reporting_requirement: "Reporting requirements",
  mapping_requirement: "Mapping requirements", code_requirement: "Code requirements", validation_requirement: "Validation requirements", agent: "Agent",
};
const HUE: Record<string, string> = {
  source_information: "cyan", enrichment_requirement: "teal", analysis_requirement: "teal", subject_area_requirement: "teal",
  operational_model_requirement: "slv", dimensional_model_requirement: "gld", kpi_requirement: "gld", reporting_requirement: "gld",
  mapping_requirement: "brz", code_requirement: "brz", validation_requirement: "brz",
};
const typeOf = (g: Row) => TYPES[String(g.context_type_code)] ?? String(g.context_type_code);
const WHOLE = "Whole project";
const systemOf = (g: Row) => String(g.system_code ?? WHOLE);
const zero = (n: number) => (n ? num(n) : <span className="dim">0</span>);

const groupFields = (systems: string[], isNew: boolean): Field[] => [
  { name: "context_group_name", label: "Context group name", type: "text", required: true, readOnly: !isNew },
  { name: "context_type_code", label: "Context type", type: "select", options: Object.entries(TYPES), help: "The type decides which steps read this group." },
  { name: "system_code", label: "Source system", type: "select", options: [WHOLE, ...systems] },
  { name: "is_active", label: "Status", type: "status" },
  { name: "context_group_description", label: "Description", type: "area", wide: true },
];
const recordFields: Field[] = [
  { name: "context_record_text", label: "Context", type: "area", required: true, wide: true },
  { name: "context_record_source_reference", label: "Source reference", type: "text" },
  { name: "is_active", label: "Status", type: "status" },
];
// The pop-up shows "Whole project" for a group of no system; the record keeps it empty.
const asForm = (g: Row) => ({ ...g, system_code: g.system_code ?? WHOLE });
const asRecord = (r: Row) => ({ ...r, system_code: r.system_code === WHOLE ? null : r.system_code });

export function ContextPage({ ctx, group }: { ctx: Ctx; group?: string }) {
  const [seen, setSeen] = useState(0);
  const [creating, setCreating] = useState(false);
  const groups = useRecords(ctx, "context_group", seen);
  const records = useRecords(ctx, "context_record", seen);
  const [systems, setSystems] = useState<string[]>([]); // the tenant's systems, from its connections
  const drafts = useDrafts(ctx);
  const why = whyNoChange(ctx);
  const recsOf = (g: Row) => records.filter((r) => r.context_group_name === g.context_group_name);
  const g = groups.find((x) => x.context_group_name === group);
  useEffect(() => {
    api<{ system_code: string }[]>("GET", `/api/tenants/${ctx.tenant.tenant_id}/systems`).then((s) => setSystems(s.map((x) => x.system_code))).catch(ctx.showError);
  }, []);

  const sheet: Sheet<Row> = {
    title: "Context groups", one: "group", many: "groups", rows: groups, id: (g) => String(g.context_group_name), nameKey: "context_group_name",
    find: (g) => `${g.context_group_name} ${g.context_group_description ?? ""}`,
    order: (a, b) => Object.keys(TYPES).indexOf(String(a.context_type_code)) - Object.keys(TYPES).indexOf(String(b.context_type_code))
      || String(a.context_group_name).localeCompare(String(b.context_group_name)),
    cols: [
      { key: "context_type_code", label: "Context type", cls: "grp", show: (g, i, rows) => (i && rows[i - 1].context_type_code === g.context_type_code
        ? null : <span className={`tag ${HUE[String(g.context_type_code)] ?? ""}`}>{typeOf(g)}</span>) },
      { key: "context_group_name", label: "Context group" },
      { key: "system_code", label: "Source system", show: systemOf },
      { key: "n", label: "Context", num: true, show: (g) => num(recsOf(g).length) },
      { key: "lk", label: "Locked", num: true, pri: 2, show: (g) => zero(recsOf(g).filter((r) => r.is_locked).length) },
      { key: "is_active", label: "Status", show: (g) => <ActTag on={g.is_active} /> },
      { key: "updated_time", label: "Updated", dim: true, pri: 2, show: (g) => latest([g, ...recsOf(g)]) },
    ],
    filters: [
      { key: "context_type_code", label: "Context type", all: "All types", options: Object.entries(TYPES).filter(([k]) => groups.some((g) => g.context_type_code === k)) },
      { key: "system_code", label: "Source system", all: "All systems", options: [WHOLE, ...systems].map((s) => [s, s]), test: (g, v) => systemOf(g) === v },
      { key: "is_active", label: "Status", all: "All statuses", options: [["true", "Active"], ["false", "Inactive"]] },
    ],
    none: "No context yet. Create a group to start.",
    quick: {
      where: (g) => `${typeOf(g)} · ${systemOf(g)}`, name: (g) => String(g.context_group_name), sub: (g) => <ActTag on={g.is_active} />,
      body: (g) => {
        const recs = recsOf(g);
        return (
          <div className="qvb">
            <p className="qvd">{g.context_group_description ? String(g.context_group_description) : <span className="nil">No definition yet.</span>}</p>
            <Props pairs={[["Context", num(recs.length)], ["Locked", num(recs.filter((r) => r.is_locked).length)]]} />
            <h3>Context<small>{recs.length > 3 ? `first 3 of ${recs.length}` : recs.length}</small></h3>
            {recs.length ? (
              <Table label="Context" small rows={recs.slice(0, 3)} cols={[
                { key: "context_record_number", label: "#", num: true, dim: true }, { key: "context_record_text", label: "Context", wrap: true },
              ]} nameKey="context_record_text" />
            ) : <p className="quiet">Nothing yet.</p>}
          </div>
        );
      },
      open: (g) => `#/context/${encodeURIComponent(String(g.context_group_name))}`,
    },
  };

  return (
    <>
      <div hidden={!!group}>
        <ListPage title="Context" refresh={<Refresher data={groups} onClick={() => setSeen((n) => n + 1)} />} banner={<Banners ctx={ctx} drafts={drafts} />}
                  actions={<button className="btn" type="button" disabled={!!why} title={why} onClick={() => setCreating(true)}><Icon name="plus" /><span>Create group</span></button>}
                  tabs={{ all: sheet }} />
      </div>
      {group && g && <GroupPage ctx={ctx} group={g} recs={recsOf(g)} systems={systems} banner={<Banners ctx={ctx} drafts={drafts} />} />}
      {creating && (
        <EditDialog ctx={ctx} eyebrow="Context" title="Create context group" part="context_group" record={asForm({ context_type_code: "source_information", is_active: true })}
                    fields={groupFields(systems, true)} toRecord={asRecord} draftTitle={(r) => `Create context group ${r.context_group_name}`} onClose={() => setCreating(false)} />
      )}
    </>
  );
}

// One group's page: its type and system, its description, then its numbered context, which can be picked for the
// selection bar, added or edited one at a time.
function GroupPage({ ctx, group: g, recs, systems, banner }: { ctx: Ctx; group: Row; recs: Row[]; systems: string[]; banner: ReactNode }) {
  const [picks, setPicks] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Row | "group" | null>(null);
  const name = String(g.context_group_name);
  const why = whyNoChange(ctx);
  const key = (r: Row) => String(r.context_record_number);
  const next = Math.max(0, ...recs.map((r) => Number(r.context_record_number))) + 1;
  const isNew = editing !== null && editing !== "group" && !recs.includes(editing);
  const acts = recordActs(ctx, "context_record", `context in ${name}`);
  const chosen = recs.filter((r) => picks.has(key(r)));
  return (
    <div className="doc full">
      <a className="backl" href="#/context"><Icon name="left" /><span>Back to Context</span></a>
      <p className="qvp top">{typeOf(g)} · {systemOf(g)}</p>
      <div className="phd">
        <h1>{name}</h1>
        <div className="pha">
          <button className="btn2" type="button" disabled={!!why} title={why} onClick={() => setEditing("group")}>Edit group</button>
          <button className="btn" type="button" disabled={!!why} title={why}
                  onClick={() => setEditing({ context_group_name: name, context_record_number: next, is_active: true, is_locked: false })}>
            <Icon name="plus" /><span>Add context</span>
          </button>
        </div>
      </div>
      <p className="dtags"><ActTag on={g.is_active} /></p>
      {banner}
      <p className="qvd">{g.context_group_description ? String(g.context_group_description) : <span className="nil">No definition yet.</span>}</p>
      <div className="sech"><h2>Context<small>{recs.length}</small></h2></div>
      {recs.length ? (
        <>
          {chosen.length > 0 && <SelBar acts={acts} rows={chosen} onClear={() => setPicks(new Set())} />}
          <Table label="Context" rows={recs} id={key} nameKey="context_record_text" pick={{ on: picks, of: recs.map(key), set: setPicks }} cols={[
            { key: "context_record_number", label: "Number", num: true, dim: true },
            { key: "context_record_text", label: "Record", wrap: true },
            { key: "context_record_source_reference", label: "Source reference", pri: 2, show: (r) => (r.context_record_source_reference ? String(r.context_record_source_reference) : <span className="nil">—</span>) },
            { key: "is_active", label: "Status", show: (r) => <ActTag on={r.is_active} /> },
            { key: "is_locked", label: "Lock", show: (r) => (r.is_locked ? <LockTag /> : <span className="dim">Open</span>) },
            { key: "updated_time", label: "Updated", dim: true, pri: 3, show: (r) => latest([r]) },
            { key: "e", label: <span className="vh">Actions</span>, cls: "acts", show: (r) => (
              <button className="btn2 ghost sm" type="button" disabled={!!lockedWhy(ctx, r)} title={lockedWhy(ctx, r)} onClick={() => setEditing(r)}>Edit</button>
            ) },
          ]} />
        </>
      ) : <div className="empty"><b>No context in this group yet.</b></div>}
      {editing === "group" && (
        <EditDialog ctx={ctx} eyebrow="Context" title="Edit group" part="context_group" record={asForm(g)} fields={groupFields(systems, false)}
                    toRecord={asRecord} draftTitle={() => `Edit context group ${name}`} onClose={() => setEditing(null)} />
      )}
      {editing && editing !== "group" && (
        <EditDialog ctx={ctx} eyebrow={`Context · ${name}${isNew ? "" : ` · #${editing.context_record_number}`}`} title={isNew ? "Add context" : "Edit context"}
                    hint={isNew ? `It becomes number ${editing.context_record_number} of this group.` : undefined}
                    part="context_record" record={editing} fields={recordFields} onClose={() => setEditing(null)}
                    draftTitle={() => (isNew ? `Add context to ${name}` : `Edit context #${editing.context_record_number} of ${name}`)} />
      )}
    </div>
  );
}
