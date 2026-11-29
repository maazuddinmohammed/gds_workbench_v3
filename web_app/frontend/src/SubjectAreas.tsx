// The Subject Areas page and an area's page, as the prototype draws them: the areas (or the scope tables in no area),
// a quick view, the bulk bar, New area and Edit area; then one area with its tables and the entities built from it.
// An area's Silver entities are those with a source among its tables; its Gold entities, those built from them.

import { useState } from "react";
import type { FormEvent } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { ScopeTable } from "./api";
import { tableKey, useRecords, useScope } from "./Records";
import type { Row } from "./Records";
import {
  ActiveBadge, Check, CheckAll, Commandbar, DetailHead, FilterClear, FilterInput, FilterSelect, FilterToggle, Ledger, LockBadge,
  lockWord, onOff, QuickButton, QuickView, QvDef, QvFacts, QvList, SelectionBar, Tabs, toggled,
} from "./proto";
import type { ViewProps } from "./StepPage";
import { brk, latest, whyNoChange } from "./ui";

const CHECK = <svg viewBox="0 0 16 16"><path d="m4 8 2.5 2.5L12 5" /></svg>;
const Built = ({ built }: { built: boolean }) => (
  <span className={`build-status is-${built ? "complete" : ""}`} title={built ? "Built" : "Not built yet"}>
    <span className="build-status-icon">{built ? CHECK : null}</span><span className="build-status-text">{built ? "Built" : "Not built yet"}</span>
  </span>
);
const ent = (m: string, r: Row) => `${r[`${m}_entity_schema_name`]}.${r[`${m}_entity_name`]}`;

/** Everything the area pages read, and which entities each area built. */
function useAreas(ctx: Ctx, version: number) {
  const areas = useRecords(ctx, "subject_area", version);
  const members = useRecords(ctx, "subject_area_table", version).filter((t) => t.is_active);
  const scope = useScope(ctx, version);
  const silver = useRecords(ctx, "operational_entity", version);
  const gold = useRecords(ctx, "dimensional_entity", version);
  const silverSources = useRecords(ctx, "operational_entity_source", version);
  const goldSources = useRecords(ctx, "dimensional_entity_source", version);
  const tablesOf = (area: unknown) => members.filter((t) => t.subject_area_name === area);
  const entitiesOf = (area: unknown) => {
    const tables = new Set(tablesOf(area).map(tableKey));
    const s = new Set(silverSources.filter((x) => x.is_active && tables.has(tableKey(x))).map((x) => ent("operational", x)));
    const g = new Set(goldSources.filter((x) => x.is_active && s.has(ent("operational", x))).map((x) => ent("dimensional", x)));
    return { silver: silver.filter((e) => s.has(ent("operational", e))), gold: gold.filter((e) => g.has(ent("dimensional", e))) };
  };
  return { areas, members, scope, tablesOf, entitiesOf };
}

export function SubjectAreasView({ ctx, detail, version, bar }: ViewProps) {
  const data = useAreas(ctx, version);
  const { areas, members, scope, tablesOf, entitiesOf } = data;
  const [tab, setTab] = useState<"areas" | "unassigned">("areas");
  const [filters, setFilters] = useState(false);
  const [f, setF] = useState({ text: "", status: "Active" });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [quick, setQuick] = useState<string | null>(null);
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [placing, setPlacing] = useState<ScopeTable | null>(null);
  const why = whyNoChange(ctx);
  if (detail) {
    const a = areas.find((x) => x.subject_area_name === detail);
    return a ? <AreaPage ctx={ctx} area={a} data={data} /> : null;
  }
  const cols = new Map(scope.map((t) => [tableKey(t), t.column_count]));
  const assigned = new Set(members.map(tableKey));
  const unassigned = scope.filter((t) => !assigned.has(tableKey(t)));
  const list = areas.filter((a) => (f.status === "All" || onOff(a.is_active) === f.status)
    && `${a.subject_area_name} ${a.subject_area_definition}`.toLowerCase().includes(f.text.toLowerCase()));
  const name = (a: Row) => String(a.subject_area_name);
  const q = areas.find((a) => a.subject_area_name === quick);
  return (
    <div className="subject-areas-page workflow-command-center">
      <Commandbar title="Subject Areas" cls="subject-areas-commandbar"
                  context={<Tabs items={[["areas", "Areas", areas.length], ["unassigned", "Unassigned", unassigned.length]]} value={tab} onChange={setTab} />}>
        <FilterToggle open={filters} onClick={() => setFilters(!filters)} />
        {bar.activity}{bar.refresh}
        <button className="button button-secondary button-small" type="button" disabled={!!why} title={why} onClick={() => setEditing("new")}>New area</button>
        {bar.run}
      </Commandbar>
      <div className="workflow-filter-panel" hidden={!filters}>
        <form className="workflow-filterbar subject-area-filterbar" onSubmit={(e) => e.preventDefault()}>
          <FilterInput label="Search" value={f.text} onChange={(text) => setF({ ...f, text })} />
          <FilterSelect label="Status" value={f.status} options={[["Active", "Active"], ["Inactive", "Inactive"], ["All", "All"]]} onChange={(status) => setF({ ...f, status })} />
          <FilterClear onClear={() => setF({ text: "", status: "Active" })} />
        </form>
      </div>
      <p className="subject-area-overview"><span><strong>{scope.length - unassigned.length}</strong> of {scope.length} scope tables are in an area</span></p>
      {bar.drafts}
      <SelectionBar ctx={ctx} part="subject_area" rows={areas.filter((a) => picked.has(name(a)))} title="subject areas" />
      <section className="workflow-surface">
        {tab === "areas" ? (
          <Ledger cols={8} scroll="workflow-table-scroll table-scroll ledger-grid subject-area-ledger" empty="No subject areas yet. Run Subject Areas to group the tables."
                  head={<>
                    <th><CheckAll keys={list.map(name)} picked={picked} onSet={setPicked} /></th>
                    <th>Subject area</th><th className="is-numeric">Tables</th><th className="is-numeric">Columns</th><th>Status</th><th>Lock</th><th>Updated</th>
                    <th><span className="sr-only">Actions</span></th>
                  </>}>
            {list.map((a) => (
              <tr key={name(a)}>
                <td><Check on={picked.has(name(a))} onChange={() => setPicked(toggled(picked, name(a)))} /></td>
                <th scope="row">
                  <span className="subject-area-name-cell">
                    <a className="text-action" href={`#/step/subject-areas/${encodeURIComponent(name(a))}`}><strong>{name(a)}</strong></a>
                    <small>{String(a.subject_area_definition ?? "")}</small>
                  </span>
                </th>
                <td className="is-numeric">{tablesOf(a.subject_area_name).length}</td>
                <td className="is-numeric">{tablesOf(a.subject_area_name).reduce((n, t) => n + (cols.get(tableKey(t)) ?? 0), 0)}</td>
                <td><ActiveBadge active={a.is_active} /></td>
                <td>{lockWord(a.is_locked)}</td>
                <td>{latest([a, ...tablesOf(a.subject_area_name)])}</td>
                <td><QuickButton open={quick === name(a)} label={name(a)} onClick={() => setQuick(quick === name(a) ? null : name(a))} /></td>
              </tr>
            ))}
          </Ledger>
        ) : (
          <Ledger cols={6} empty="Every scope table is in an area." head={<><th>System</th><th>Schema</th><th>Table</th><th>Zone</th><th>Columns</th><th>Actions</th></>}>
            {unassigned.map((t) => (
              <tr key={tableKey(t)}>
                <td><strong>{t.source_system_code}</strong></td><td>{t.object_schema}</td><td><strong>{brk(t.object_name)}</strong></td>
                <td><span className="zone-badge">{t.zone_code}</span></td><td>{t.column_count}</td>
                <td><button className="text-action" type="button" disabled={!!why} title={why} onClick={() => setPlacing(t)}>Put in an area</button></td>
              </tr>
            ))}
          </Ledger>
        )}
      </section>
      {q && (() => {
        const built = entitiesOf(q.subject_area_name);
        return (
          <QuickView title={name(q)} sub="Subject area" href={`#/step/subject-areas/${encodeURIComponent(name(q))}`} onClose={() => setQuick(null)}>
            <QvDef text={q.subject_area_definition} />
            <QvFacts pairs={[["Silver model", <Built built={built.silver.length > 0} />], ["Gold model", <Built built={built.gold.length > 0} />],
              ["Status", onOff(q.is_active)], ["Lock", lockWord(q.is_locked)]]} />
            <QvList title="Tables" count={tablesOf(q.subject_area_name).length} head={["Table", "Role"]}
                    rows={tablesOf(q.subject_area_name).map((t) => [tableKey(t), "In the area"])} />
          </QuickView>
        );
      })()}
      {editing && <AreaDialog ctx={ctx} area={editing === "new" ? null : editing} scope={scope} members={members} onClose={() => setEditing(null)} />}
      {placing && <PlaceDialog ctx={ctx} table={placing} areas={areas} onClose={() => setPlacing(null)} />}
    </div>
  );
}

function AreaPage({ ctx, area: a, data }: { ctx: Ctx; area: Row; data: ReturnType<typeof useAreas> }) {
  const [editing, setEditing] = useState(false);
  const why = a.is_locked ? "This area is locked. Unlock it first." : whyNoChange(ctx);
  const scope = new Map(data.scope.map((t) => [tableKey(t), t]));
  const grains = useRecords(ctx, "object_enrichment", 0);
  const grain = new Map(grains.map((g) => [tableKey(g), g.object_grain]));
  const tables = data.tablesOf(a.subject_area_name);
  const built = data.entitiesOf(a.subject_area_name);
  const ents = [...built.silver.map((e) => ["Silver", "operational", e, "silver"] as const), ...built.gold.map((e) => ["Gold", "dimensional", e, "gold"] as const)];
  return (
    <article className="workflow-detail-page">
      <DetailHead back="#/step/subject-areas" label="Subject Areas" title={String(a.subject_area_name)}
                  badges={<><ActiveBadge active={a.is_active} /><LockBadge locked={a.is_locked} /></>}>
        <button className="button button-secondary button-small" type="button" disabled={!!why} title={why} onClick={() => setEditing(true)}>Edit area</button>
      </DetailHead>
      <section className="detail-section detail-primary">
        <header><h2>About this area</h2></header>
        <dl className="modeled-detail-fields">
          <div className="is-definition"><dt>Description</dt><dd>{String(a.subject_area_definition ?? "—")}</dd></div>
          <div><dt>Silver model</dt><dd><Built built={built.silver.length > 0} /></dd></div>
          <div><dt>Gold model</dt><dd><Built built={built.gold.length > 0} /></dd></div>
          <div><dt>Updated</dt><dd>{latest([a, ...tables])}</dd></div>
        </dl>
      </section>
      <section className="detail-section">
        <header><h2>Tables</h2><span>{tables.length} in the area</span></header>
        <Ledger cols={7} head={<><th>System</th><th>Schema</th><th>Table</th><th>Zone</th><th>Columns</th><th>Role</th><th>Grain</th></>}>
          {tables.map((t) => {
            const s = scope.get(tableKey(t));
            return (
              <tr key={tableKey(t)}>
                <td><strong>{s?.source_system_code}</strong></td><td>{String(t.object_schema)}</td><td><strong>{brk(t.object_name)}</strong></td>
                <td><span className="zone-badge">{s?.zone_code}</span></td><td>{s?.column_count}</td>
                <td><span className="atlas-chip">In the area</span></td><td>{String(grain.get(tableKey(t)) ?? "—")}</td>
              </tr>
            );
          })}
        </Ledger>
      </section>
      <section className="detail-section">
        <header><h2>Entities built from this area</h2><span>{ents.length}</span></header>
        <Ledger cols={5} empty="No entity yet. Run the Silver model for this area." head={<><th>Layer</th><th>Entity</th><th>Type</th><th>Status</th><th /></>}>
          {ents.map(([layer, m, e, page]) => (
            <tr key={layer + ent(m, e)}>
              <td>{layer}</td><td><strong>{ent(m, e)}</strong></td>
              <td>{String(e.operational_entity_type_code ?? e.dimensional_entity_type ?? "")}</td>
              <td>{onOff(e.is_active)}</td>
              <td><a className="text-action" href={`#/step/${page}/${ent(m, e)}`}>Show details</a></td>
            </tr>
          ))}
        </Ledger>
      </section>
      {editing && <AreaDialog ctx={ctx} area={a} scope={data.scope} members={data.members} onClose={() => setEditing(false)} />}
    </article>
  );
}

function saveDraft(ctx: Ctx, documents: Record<string, Row[]>, title: string) {
  const parts = Object.fromEntries(Object.entries(documents).filter(([, r]) => r.length));
  if (!Object.keys(parts).length) return ctx.showError(new Error("Nothing was changed, so there is no draft to make."));
  api<{ change_set_id: number }>("POST", `/api/projects/${ctx.projectId}/change-sets`, { title, documents: parts })
    .then((r) => ctx.go(`#/change-set/${r.change_set_id}`)).catch(ctx.showError);
}

// New area or Edit area: its name (fixed once saved, since it names the area), description and tables in scope.
function AreaDialog({ ctx, area, scope, members, onClose }: { ctx: Ctx; area: Row | null; scope: ScopeTable[]; members: Row[]; onClose: () => void }) {
  const before = new Set(area ? members.filter((t) => t.subject_area_name === area.subject_area_name).map(tableKey) : []);
  const [inArea, setInArea] = useState<Set<string>>(before);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const name = area ? String(area.subject_area_name) : String(form.get("name") ?? "").trim();
    const definition = String(form.get("definition") ?? "").trim() || null;
    if (!name) return ctx.showError(new Error("Subject area name is needed."));
    const areaRecords = !area || definition !== (area.subject_area_definition ?? null)
      ? [{ ...(area ?? { is_locked: false, is_active: true }), subject_area_name: name, subject_area_definition: definition }] : [];
    const tableRecords = scope.filter((t) => inArea.has(tableKey(t)) !== before.has(tableKey(t))).map((t) => (
      { subject_area_name: name, object_schema: t.object_schema, object_name: t.object_name, is_locked: false, is_active: inArea.has(tableKey(t)) }));
    saveDraft(ctx, { subject_area: areaRecords, subject_area_table: tableRecords }, area ? `Edit ${name}` : "New subject area");
  }
  return (
    <div className="dialog-scrim" role="presentation" onClick={onClose}>
      <section className="atlas-dialog atlas-edit is-large" role="dialog" aria-modal="true" aria-label="Subject area" onClick={(e) => e.stopPropagation()}>
        <header>
          <div><small>Subject areas</small><h2>{area ? `Edit ${String(area.subject_area_name)}` : "New subject area"}</h2></div>
          <button className="panel-close" type="button" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <form onSubmit={submit}>
          <p className="atlas-edit-hint">A table can be in more than one area. Only tables in scope can be in an area (SUBJECT-AREA-001).</p>
          <div className="atlas-form-grid">
            <label className="atlas-field"><span>Subject area name <small>Required</small></span>
              <input name="name" defaultValue={String(area?.subject_area_name ?? "")} readOnly={!!area} autoComplete="off" /></label>
            <label className="atlas-field"><span>Description</span><textarea name="definition" rows={3} defaultValue={String(area?.subject_area_definition ?? "")} /></label>
            <div className="atlas-field is-wide">
              <span>Tables · only tables in scope</span>
              <div className="workflow-table-scroll atlas-role-scroll">
                <table className="enrichment-selection-table">
                  <thead><tr><th>In the area</th><th>Table</th><th>System</th><th>Zone</th></tr></thead>
                  <tbody>
                    {scope.map((t) => (
                      <tr key={tableKey(t)}>
                        <td><Check on={inArea.has(tableKey(t))} onChange={() => setInArea(toggled(inArea, tableKey(t)))} /></td>
                        <th scope="row">{tableKey(t)}</th><td>{t.source_system_code}</td><td>{t.zone_code}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <footer>
            <p>Saving makes a draft change set. Nothing is saved until it is applied.</p>
            <div>
              <button className="button button-secondary" type="button" onClick={onClose}>Cancel</button>
              <button className="button button-primary" type="submit" disabled={!!whyNoChange(ctx)}>Make draft</button>
            </div>
          </footer>
        </form>
      </section>
    </div>
  );
}

function PlaceDialog({ ctx, table: t, areas, onClose }: { ctx: Ctx; table: ScopeTable; areas: Row[]; onClose: () => void }) {
  const [area, setArea] = useState(String(areas[0]?.subject_area_name ?? ""));
  return (
    <div className="dialog-scrim" role="presentation" onClick={onClose}>
      <section className="atlas-dialog" role="dialog" aria-modal="true" aria-label="Put in an area" onClick={(e) => e.stopPropagation()}>
        <header>
          <div><small>Subject areas</small><h2>Put {t.object_name} in an area</h2></div>
          <button className="panel-close" type="button" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <label className="atlas-field"><span>Subject area</span>
          <select value={area} onChange={(e) => setArea(e.target.value)}>{areas.map((a) => <option key={String(a.subject_area_name)}>{String(a.subject_area_name)}</option>)}</select>
        </label>
        <footer>
          <button className="button button-secondary" type="button" onClick={onClose}>Cancel</button>
          <button className="button button-primary" type="button" disabled={!area}
                  onClick={() => saveDraft(ctx, { subject_area_table: [{ subject_area_name: area, object_schema: t.object_schema, object_name: t.object_name, is_locked: false, is_active: true }] }, `Put ${t.object_name} in ${area}`)}>
            Make draft
          </button>
        </footer>
      </section>
    </div>
  );
}
