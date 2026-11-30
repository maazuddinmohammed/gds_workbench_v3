// The Mapping page and a mapping's page, as the prototype draws them (v2's Mapping page): the Silver and Gold switch,
// a tab per source system, the mappings ledger with quick view and bulk bar; then one mapping's entity transformation
// (source tables, transformation logic, filter criteria, sample query) and its attribute transformations. A mapping
// stores each table's alias and role (no join; the joins are in the sample query) and one transformation per line.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import { tableKey, useRecords, useScope } from "./Records";
import type { Row } from "./Records";
import {
  ActiveBadge, Check, CheckAll, FilterClear, FilterSelect, FilterToggle, firstOf, Ledger, LockBadge, lockWord, onOff, QuickButton,
  QuickView, QvDef, QvFacts, QvList, SelectionBar, toggled,
} from "./proto";
import type { ViewProps } from "./StepPage";
import { brk, latest, whyNoChange } from "./ui";

type M = "operational" | "dimensional";
const NAME = { operational: "Silver", dimensional: "Gold" };
const ent = (m: M, r: Row) => `${r[`${m}_entity_schema_name`]}.${r[`${m}_entity_name`]}`;
const mapKey = (m: M, r: Row) => `${ent(m, r)}|${r.system_code}`;
type Table = { alias: string; role: string; object_schema?: string; object_name?: string; operational_entity_schema_name?: string; operational_entity_name?: string };
const tableName = (t: Table) => (t.object_name ? `${t.object_schema}.${t.object_name}` : `${t.operational_entity_schema_name}.${t.operational_entity_name}`);
const where = (t: Table) => (t.object_name ? "Scope table" : "Silver entity");

export function LayerSwitch({ m, onChange }: { m: M; onChange: (m: M) => void }) {
  return (
    <div className="mapping-layer-header">
      <nav className="target-layer-switch" aria-label="Layer">
        {(["operational", "dimensional"] as M[]).map((l) => (
          <a key={l} href="#" className={m === l ? "is-active" : ""} onClick={(e) => { e.preventDefault(); onChange(l); }}>{NAME[l]}</a>
        ))}
      </nav>
      <span>{m === "operational" ? "Bronze tables → Silver entities" : "Silver entities → Gold entities"}</span>
    </div>
  );
}

export function MappingView({ ctx, detail, version, layer: m, setLayer, bar }: ViewProps) {
  const mappings = useRecords(ctx, `${m}_object_mapping`, version);
  const lines = useRecords(ctx, `${m}_attribute_mapping`, version);
  const entities = useRecords(ctx, `${m}_entity`, version);
  const attributes = useRecords(ctx, `${m}_attribute`, version);
  const attrSources = useRecords(ctx, `${m}_attribute_source`, version).filter((a) => a.is_active);
  const silver = useRecords(ctx, "operational_entity", version);
  const sources = useRecords(ctx, `${m}_entity_source`, version).filter((x) => x.is_active);
  const silverMappings = useRecords(ctx, "operational_object_mapping", version).filter((x) => x.is_active);
  const scope = useScope(ctx, version);
  const [adding, setAdding] = useState(false);
  const [system, setSystem] = useState("all");
  const [filters, setFilters] = useState(false);
  const [f, setF] = useState({ status: "", lock: "" });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [quick, setQuick] = useState<string | null>(null);
  const order = new Map(entities.map((e) => [ent(m, e), Number(e[`${m}_entity_dependency_order`] ?? 1e9)]));
  const linesOf = (x: Row) => lines.filter((l) => mapKey(m, l) === mapKey(m, x) && l.is_active);
  // A Silver mapping comes from a system of the entity's source tables; a Gold one from a system its Silver sources load from.
  const systemOfTable = new Map(scope.map((t) => [tableKey(t), t.source_system_code]));
  const silverName = (r: Row) => `${r.operational_entity_schema_name}.${r.operational_entity_name}`;
  const sourcesOf = (key: string) => sources.filter((x) => ent(m, x) === key);
  const systemsFor = (key: string) => [...new Set(m === "operational"
    ? sourcesOf(key).map((x) => systemOfTable.get(tableKey(x))).filter(Boolean) as string[]
    : silverMappings.filter((x) => sourcesOf(key).some((sx) => silverName(sx) === silverName(x))).map((x) => String(x.system_code)))].sort();
  const newMapping = (key: string, sys: string): Row => {
    const taken = new Set<string>();
    const tables = m === "operational"
      ? sourcesOf(key).filter((x) => systemOfTable.get(tableKey(x)) === sys).sort((a, b) => Number(!!b.is_driving_source) - Number(!!a.is_driving_source)).map((x) => ({ alias: aliasFor(String(x.object_name), taken), role: "source", object_schema: x.object_schema, object_name: x.object_name }))
      : sourcesOf(key).map((x) => ({ alias: aliasFor(String(x.operational_entity_name), taken), role: "source",
          operational_entity_schema_name: x.operational_entity_schema_name, operational_entity_name: x.operational_entity_name }));
    const [schema, name] = [key.split(".")[0], key.split(".").slice(1).join(".")];
    return { [`${m}_entity_schema_name`]: schema, [`${m}_entity_name`]: name, system_code: sys, [`${m}_object_mapping_tables`]: tables,
      [`${m}_object_mapping_transformation`]: null, [`${m}_object_mapping_row_filter`]: null, [`${m}_object_mapping_sample_query`]: null,
      is_locked: false, is_active: true };
  };
  if (detail?.endsWith("|new")) {
    const [key, sys] = detail.split("|");
    if (!entities.length || !scope.length) return null;
    return <MappingEdit ctx={ctx} m={m} mapping={newMapping(key, sys)} lines={[]} attributes={attributes.filter((a) => ent(m, a) === key)} silver={silver} isNew />;
  }
  if (detail) {
    const editing = detail.endsWith("|edit");
    const x = mappings.find((r) => mapKey(m, r) === detail.replace(/\|edit$/, ""));
    const e = x && entities.find((r) => ent(m, r) === ent(m, x));
    if (!x) return null;
    const props = { ctx, m, mapping: x, entity: e, lines: linesOf(x), attributes: attributes.filter((a) => ent(m, a) === ent(m, x)) };
    return editing ? <MappingEdit {...props} silver={silver} /> : <MappingPage {...props} attrSources={attrSources.filter((a) => ent(m, a) === ent(m, x))} />;
  }
  const systems = [...new Set(mappings.map((x) => String(x.system_code)))].sort();
  const list = mappings.filter((x) => (system === "all" || x.system_code === system) && (!f.status || onOff(x.is_active) === f.status) && (!f.lock || lockWord(x.is_locked) === f.lock))
    .sort((a, b) => (order.get(ent(m, a)) ?? 0) - (order.get(ent(m, b)) ?? 0) || String(a.system_code).localeCompare(String(b.system_code)) || ent(m, a).localeCompare(ent(m, b)));
  const q = mappings.find((x) => mapKey(m, x) === quick);
  return (
    <div className="mapping-workspace workflow-command-center">
      <h1 className="project-section-title sr-only">Mapping</h1>
      <header className="workflow-commandbar mapping-commandbar project-section-toolbar">
        <div className="workflow-command-context mapping-command-context"><LayerSwitch m={m} onChange={(l) => { setLayer(l); setPicked(new Set()); setSystem("all"); }} /></div>
        <div className="workflow-command-actions">
          <FilterToggle open={filters} onClick={() => setFilters(!filters)} />
          {bar.activity}{bar.refresh}
          <button className="button button-secondary button-small" type="button" disabled={!!whyNoChange(ctx)} title={whyNoChange(ctx)} onClick={() => setAdding(true)}>Add mapping</button>
          {bar.run}
        </div>
      </header>
      <div className="mapping-system-bar">
        <nav className="workspace-tabs mapping-system-tabs" aria-label="Source system">
          {[["all", "All systems", mappings.length] as const, ...systems.map((s) => [s, s, mappings.filter((x) => x.system_code === s).length] as const)].map(([v, label, n]) => (
            <button key={v} type="button" className={system === v ? "is-active" : ""} aria-pressed={system === v} onClick={() => setSystem(v)}>{label}<small>{n}</small></button>
          ))}
        </nav>
      </div>
      {bar.drafts}
      <SelectionBar ctx={ctx} part={`${m}_object_mapping`} rows={mappings.filter((x) => picked.has(mapKey(m, x)))} title={`${NAME[m]} mappings`} />
      <section className="workflow-surface mapping-surface">
        <div className="workflow-filter-panel" hidden={!filters}>
          <form className="workflow-filterbar mapping-filterbar" onSubmit={(e) => e.preventDefault()}>
            <FilterSelect label="Status" value={f.status} options={[["", "All statuses"], ["Active", "Active"], ["Inactive", "Inactive"]]} onChange={(status) => setF({ ...f, status })} />
            <FilterSelect label="Lock" value={f.lock} options={[["", "All lock states"], ["Locked", "Locked"], ["Open", "Open"]]} onChange={(lock) => setF({ ...f, lock })} />
            <FilterClear onClear={() => setF({ status: "", lock: "" })} />
          </form>
        </div>
        <Ledger cols={10} scroll="workflow-table-scroll mapping-table-scroll table-scroll ledger-grid" label="Mappings" empty={`No ${NAME[m]} mapping yet.`}
                head={<>
                  <th className="mapping-column-selection"><CheckAll keys={list.map((x) => mapKey(m, x))} picked={picked} onSet={setPicked} /></th>
                  <th>Source system</th><th>Load order</th><th>Schema</th><th>Entity name</th><th>Attribute lines</th><th>Status</th><th>Lock</th><th>Updated</th><th>Actions</th>
                </>}>
          {list.map((x) => (
            <tr key={mapKey(m, x)}>
              <td className="mapping-column-selection"><Check on={picked.has(mapKey(m, x))} onChange={() => setPicked(toggled(picked, mapKey(m, x)))} /></td>
              <td>{String(x.system_code)}</td>
              <td>{order.get(ent(m, x)) === 1e9 ? "—" : order.get(ent(m, x))}</td>
              <td>{String(x[`${m}_entity_schema_name`])}</td>
              <td><a className="text-action" href={`#/step/mapping/${encodeURIComponent(mapKey(m, x))}`}><strong>{brk(x[`${m}_entity_name`])}</strong></a></td>
              <td>{linesOf(x).length}</td>
              <td>{onOff(x.is_active)}</td>
              <td>{lockWord(x.is_locked)}</td>
              <td>{latest([x, ...linesOf(x)])}</td>
              <td><QuickButton open={quick === mapKey(m, x)} label={`${x[`${m}_entity_name`]} · ${x.system_code}`} onClick={() => setQuick(quick === mapKey(m, x) ? null : mapKey(m, x))} /></td>
            </tr>
          ))}
        </Ledger>
      </section>
      {adding && <AddMapping m={m} entities={entities.filter((e) => e.is_active)} mappings={mappings} systemsFor={systemsFor}
                             attributes={attributes} onClose={() => setAdding(false)} />}
      {q && (
        <QuickView title={`${q[`${m}_entity_name`]} · ${q.system_code}`} sub={`${q[`${m}_entity_schema_name`]} · ${NAME[m]} mapping`}
                   href={`#/step/mapping/${encodeURIComponent(mapKey(m, q))}`} onClose={() => setQuick(null)}>
          <QvDef text={q[`${m}_object_mapping_transformation`]} />
          <QvFacts pairs={[["Source tables", ((q[`${m}_object_mapping_tables`] as Table[]) ?? []).map((t) => `${tableName(t)} (${t.role})`).join(", ")],
            ["Filter criteria", String(q[`${m}_object_mapping_row_filter`] ?? "All rows")], ["Load order", String(order.get(ent(m, q)) ?? "—")], ["Lock", lockWord(q.is_locked)]]} />
          <QvList title="Attribute transformations" count={firstOf(linesOf(q).length, 5)} head={["Target attribute", "Transformation logic"]}
                  rows={linesOf(q).slice(0, 5).map((l) => [String(l[`${m}_attribute_name`]), String(l[`${m}_attribute_mapping_transformation`] ?? "None")])} />
        </QuickView>
      )}
    </div>
  );
}

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <section className="mapping-logic-field"><h3>{label}</h3><div className="mapping-logic-value">{children}</div></section>
);
const Expr = ({ v, empty, code }: { v: unknown; empty: string; code?: boolean }) => (
  <p className={`mapping-logic-expression${code ? " is-code" : ""}`}>{v ? String(v) : <span className="atlas-quiet">{empty}</span>}</p>
);

function MappingPage({ ctx, m, mapping: x, entity: e, lines, attributes, attrSources }: Props & { attrSources: Row[] }) {
  const tables = (x[`${m}_object_mapping_tables`] as Table[]) ?? [];
  // A line's source attributes: the model's attribute sources that come from this mapping's own tables, by their alias.
  const aliasOf = new Map(tables.map((t) => [tableName(t).toLowerCase(), t.alias]));
  const sourcesOf = (attr: unknown) => attrSources.filter((a) => a[`${m}_attribute_name`] === attr).flatMap((a) => {
    const table = m === "operational" ? `${a.object_schema}.${a.object_name}` : `${a.operational_entity_schema_name}.${a.operational_entity_name}`;
    const column = String(m === "operational" ? a.attribute_name : a.operational_attribute_name);
    const alias = aliasOf.get(table.toLowerCase());
    return alias ? [{ alias, table, column }] : [];
  });
  const editHref = `#/step/mapping/${encodeURIComponent(mapKey(m, x))}|edit`;
  const byAttr = new Map(lines.map((l) => [String(l[`${m}_attribute_name`]), l]));
  const targets = attributes.filter((a) => a.is_active && !a.is_surrogate_key)
    .sort((a, b) => Number(a[`${m}_attribute_ordinal_position`]) - Number(b[`${m}_attribute_ordinal_position`]));
  const why = x.is_locked ? "This mapping is locked. Unlock it first." : whyNoChange(ctx);
  const codeOf = "#/step/code";
  return (
    <div className="mapping-workspace">
      <article className="workflow-detail-page mapping-detail-page mapping-object-detail">
        <header className="workflow-detail-header mapping-detail-heading workspace-entity-heading">
          <a href="#/step/mapping" className="text-action">← Back to {NAME[m]} Mapping</a>
          <div className="mapping-detail-identity">
            <div className="mapping-detail-name workspace-record-heading">
              <h1>{String(x[`${m}_entity_name`])}</h1>
              <dl className="workspace-identity-context">
                <div><dt>Schema</dt><dd>{String(x[`${m}_entity_schema_name`])}</dd></div>
                <div><dt>Source system</dt><dd>{String(x.system_code)}</dd></div>
                <div><dt>Layer</dt><dd>{NAME[m]}</dd></div>
                <div><dt>Load order</dt><dd>{String(e?.[`${m}_entity_dependency_order`] ?? "—")}</dd></div>
              </dl>
            </div>
            <div className="mapping-detail-controls">
              <div className="detail-badge-stack"><ActiveBadge active={x.is_active} /><LockBadge locked={x.is_locked} /></div>
              <div className="workflow-command-actions mapping-edit-actions">
                <a className="button button-primary button-small" href={why ? undefined : editHref}
                   aria-disabled={!!why} title={why}>Edit mapping</a>
                <a className="button button-secondary button-small" href={codeOf}>Open the code</a>
              </div>
            </div>
          </div>
        </header>
        <section className="mapping-transformation-panel atlas-map-panel" aria-label="Entity transformation">
          <header><h2>Entity transformation</h2></header>
          <div className="mapping-logic-document mapping-logic-grid">
            <Field label="Source tables">
              <div className="mapping-document-table-scroll">
                <table className="mapping-document-table" aria-label="Source tables">
                  <thead><tr><th>Alias</th><th>Table</th><th>Role</th></tr></thead>
                  <tbody>
                    {tables.map((t) => (
                      <tr key={t.alias}><td>{t.alias}</td><td>{brk(tableName(t))}<small className="atlas-map-where">{where(t)}</small></td><td>{t.role.replace(/^./, (c) => c.toUpperCase())}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Field>
            <Field label="Transformation logic"><Expr v={x[`${m}_object_mapping_transformation`]} empty="None" /></Field>
            <Field label="Filter criteria"><Expr v={x[`${m}_object_mapping_row_filter`]} empty="All rows" code /></Field>
            <Field label="Sample query"><Expr v={x[`${m}_object_mapping_sample_query`]} empty="None" code /></Field>
          </div>
        </section>
        <section className="detail-section atlas-map-section">
          <header><h2>Attribute transformations</h2><span>{lines.length} of {targets.length} attributes</span></header>
          <Ledger cols={4} scroll="table-scroll atlas-map-scroll" cls="atlas-map-table atlas-map-lines" label="Attribute transformations"
                  head={<><th className="mapping-column-target">Target attribute</th><th>Transformation logic</th><th>Source attributes</th><th>Actions</th></>}>
            {targets.map((a) => {
              const l = byAttr.get(String(a[`${m}_attribute_name`]));
              const src = sourcesOf(a[`${m}_attribute_name`]);
              return (
                <tr key={String(a[`${m}_attribute_name`])}>
                  <td className="mapping-column-target"><span className="mapping-attribute-identity"><strong>{String(a[`${m}_attribute_name`])}</strong><small>{String(a[`${m}_attribute_data_type`])}</small></span></td>
                  <td className="atlas-map-logic">{l ? String(l[`${m}_attribute_mapping_transformation`]) : <span className="atlas-quiet">Not mapped: this system has no source for it.</span>}</td>
                  <td className="atlas-map-src">{src.length ? (
                    <span className="atlas-src-list">
                      {src.map((s) => <span key={`${s.alias}.${s.column}`} className="atlas-src-chip" title={`${s.table}.${s.column}`}><span>{s.alias}.</span>{s.column}</span>)}
                    </span>
                  ) : <span className="atlas-quiet">None</span>}</td>
                  <td><a className="text-action" href={why ? undefined : editHref} aria-disabled={!!why} title={why}>Edit</a></td>
                </tr>
              );
            })}
          </Ledger>
          <p className="field-help">Audit columns and the {NAME[m]} key are filled by Python, so they have no line.</p>
        </section>
      </article>
    </div>
  );
}

type Props = { ctx: Ctx; m: M; mapping: Row; entity?: Row; lines: Row[]; attributes: Row[] };

// The mapping editor: one page for the whole mapping, laid out like its page. Save as draft makes a draft of the
// mapping and its changed lines; a line left empty is switched off.
function MappingEdit({ ctx, m, mapping: x, lines, attributes, silver, isNew }: Props & { silver: Row[]; isNew?: boolean }) {
  const scope = useScope(ctx, 0);
  const [tables, setTables] = useState<Table[]>(() => ((x[`${m}_object_mapping_tables`] as Table[]) ?? []).map((t) => ({ ...t })));
  const fromLines = () => Object.fromEntries(lines.map((l) => [String(l[`${m}_attribute_name`]), String(l[`${m}_attribute_mapping_transformation`] ?? "")]));
  const [texts, setTexts] = useState<Record<string, string>>(fromLines);
  useEffect(() => setTexts(fromLines()), [lines.length]); // the lines arrive after the page opens
  const [top, setTop] = useState({ logic: String(x[`${m}_object_mapping_transformation`] ?? ""), keep: String(x[`${m}_object_mapping_row_filter`] ?? ""),
    query: String(x[`${m}_object_mapping_sample_query`] ?? "") });
  const back = isNew ? "#/step/mapping" : `#/step/mapping/${encodeURIComponent(mapKey(m, x))}`;
  const why = whyNoChange(ctx);
  const targets = attributes.filter((a) => a.is_active && !a.is_surrogate_key)
    .sort((a, b) => Number(a[`${m}_attribute_ordinal_position`]) - Number(b[`${m}_attribute_ordinal_position`]));
  // Silver maps from the system's scope tables and looks up Silver entities; Gold maps from Silver entities.
  const choices: Table[] = [
    ...(m === "operational" ? scope.filter((t) => t.source_system_code === x.system_code).map((t) => ({ alias: "", role: "source", object_schema: t.object_schema, object_name: t.object_name })) : []),
    ...silver.filter((e) => e.is_active).map((e) => ({ alias: "", role: "lookup", operational_entity_schema_name: String(e.operational_entity_schema_name), operational_entity_name: String(e.operational_entity_name) })),
  ];
  const set = (i: number, t: Partial<Table>) => setTables(tables.map((old, j) => (j === i ? { ...old, ...t } : old)));
  const pickTable = (i: number, name: string) => {
    const c = choices.find((t) => tableName(t) === name);
    if (!c) return;
    const { alias, role } = tables[i];
    set(i, { object_schema: undefined, object_name: undefined, operational_entity_schema_name: undefined, operational_entity_name: undefined, ...c, alias, role });
  };
  function save() {
    const clean = tables.map((t) => Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined)));
    const owner = { [`${m}_entity_schema_name`]: x[`${m}_entity_schema_name`], [`${m}_entity_name`]: x[`${m}_entity_name`], system_code: x.system_code };
    const mapping = { ...x, [`${m}_object_mapping_tables`]: clean, [`${m}_object_mapping_transformation`]: top.logic.trim() || null,
      [`${m}_object_mapping_row_filter`]: top.keep.trim() || null, [`${m}_object_mapping_sample_query`]: top.query.trim() || null };
    const changedTop = isNew || JSON.stringify(mapping) !== JSON.stringify(x);
    const saved = new Map(lines.map((l) => [String(l[`${m}_attribute_name`]), l]));
    const lineRecords = targets.map((a) => String(a[`${m}_attribute_name`])).flatMap((name) => {
      const text = (texts[name] ?? "").trim(), old = saved.get(name);
      if (old && text === String(old[`${m}_attribute_mapping_transformation`] ?? "")) return [];
      if (!old && !text) return [];
      return [{ ...owner, [`${m}_attribute_name`]: name, [`${m}_attribute_mapping_transformation`]: text || old?.[`${m}_attribute_mapping_transformation`],
        is_locked: old?.is_locked ?? false, is_active: !!text }];
    });
    const documents: Record<string, Row[]> = {};
    if (changedTop) documents[`${m}_object_mapping`] = [mapping];
    if (lineRecords.length) documents[`${m}_attribute_mapping`] = lineRecords;
    if (!Object.keys(documents).length) return ctx.showError(new Error("Nothing was changed, so there is no draft to make."));
    api<{ change_set_id: number }>("POST", `/api/projects/${ctx.projectId}/change-sets`, { title: `${isNew ? "New" : "Edit"} mapping ${x[`${m}_entity_name`]} · ${x.system_code}`, documents })
      .then((r) => ctx.go(`#/change-set/${r.change_set_id}`)).catch(ctx.showError);
  }
  return (
    <div className="mapping-workspace">
      <article className="workflow-detail-page mapping-detail-page atlas-medit">
        <header className="workflow-detail-header mapping-detail-heading workspace-entity-heading">
          <a href={back} className="text-action">← {isNew ? `Back to ${NAME[m]} Mapping` : "Back to the mapping"}</a>
          <div className="mapping-detail-identity">
            <div className="mapping-detail-name workspace-record-heading">
              <h1>{isNew ? "New mapping" : "Edit mapping"} · {String(x[`${m}_entity_name`])}</h1>
              <dl className="workspace-identity-context">
                <div><dt>Schema</dt><dd>{String(x[`${m}_entity_schema_name`])}</dd></div>
                <div><dt>Source system</dt><dd>{String(x.system_code)}</dd></div>
                <div><dt>Layer</dt><dd>{NAME[m]}</dd></div>
              </dl>
            </div>
            <div className="workflow-command-actions">
              <a className="button button-secondary button-small" href={back}>Cancel</a>
              <button className="button button-primary button-small" type="button" disabled={!!why} title={why} onClick={save}>Save as draft</button>
            </div>
          </div>
        </header>
        <section className="mapping-transformation-panel atlas-map-panel" aria-label="Entity transformation">
          <header><h2>Entity transformation</h2></header>
          <div className="mapping-logic-document mapping-logic-grid">
            <Field label="Source tables">
              <div className="mapping-document-table-scroll">
                <table className="mapping-document-table atlas-medit-table" aria-label="Source tables">
                  <thead><tr><th>Alias</th><th>Table</th><th>Role</th><th><span className="sr-only">Remove</span></th></tr></thead>
                  <tbody>
                    {tables.map((t, i) => (
                      <tr key={i}>
                        <td><input className="atlas-medit-alias" value={t.alias} aria-label="Alias" onChange={(e) => set(i, { alias: e.target.value })} /></td>
                        <td>
                          <select aria-label="Table" value={tableName(t)} onChange={(e) => pickTable(i, e.target.value)}>
                            {[...new Set([tableName(t), ...choices.map(tableName)])].map((n) => <option key={n}>{n}</option>)}
                          </select>
                          <small>{where(t)}</small>
                        </td>
                        <td>
                          <select aria-label="Role" value={t.role} onChange={(e) => set(i, { role: e.target.value })}>
                            {["source", "lookup", "added"].map((r) => <option key={r} value={r}>{r.replace(/^./, (c) => c.toUpperCase())}</option>)}
                          </select>
                        </td>
                        <td className="atlas-medit-xcell">
                          {tables.length > 1 && <button className="atlas-medit-x" type="button" aria-label={`Remove ${tableName(t)}`} onClick={() => setTables(tables.filter((_, j) => j !== i))}>×</button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="atlas-medit-add-row">
                <button className="button button-secondary button-small" type="button" disabled={!choices.length}
                        onClick={() => setTables([...tables, { ...choices[0], alias: `t${tables.length + 1}` }])}>Add table</button>
                <span className="field-help">{m === "operational" ? `Scope tables of ${x.system_code}, and Silver entities for lookups.` : "Silver entities."}</span>
              </div>
            </Field>
            <Field label="Transformation logic">
              <textarea rows={2} aria-label="Transformation logic" value={top.logic} onChange={(e) => setTop({ ...top, logic: e.target.value })} />
            </Field>
            <Field label="Filter criteria">
              <input className="is-code" aria-label="Filter criteria" placeholder="All rows" value={top.keep} onChange={(e) => setTop({ ...top, keep: e.target.value })} />
            </Field>
            <Field label="Sample query">
              <textarea rows={Math.max(4, top.query.split("\n").length + 1)} className="is-code" spellCheck={false} aria-label="Sample query" value={top.query}
                        onChange={(e) => setTop({ ...top, query: e.target.value })} />
            </Field>
          </div>
        </section>
        <section className="detail-section atlas-map-section">
          <header><h2>Attribute transformations</h2><span>{targets.length} attributes of {String(x[`${m}_entity_name`])}</span></header>
          <div className="table-scroll atlas-map-scroll">
            <table className="atlas-map-table atlas-medit-table atlas-medit-lines">
              <thead><tr><th>Target attribute</th><th>Transformation logic</th></tr></thead>
              <tbody>
                {targets.map((a) => {
                  const name = String(a[`${m}_attribute_name`]);
                  return (
                    <tr key={name}>
                      <td className="mapping-column-target"><span className="mapping-attribute-identity"><strong>{name}</strong><small>{String(a[`${m}_attribute_data_type`])}</small></span></td>
                      <td><textarea rows={Math.max(2, Math.ceil((texts[name] ?? "").length / 60))} aria-label={`Transformation logic for ${name}`}
                                    placeholder="Empty: this system has no source for it" value={texts[name] ?? ""}
                                    onChange={(e) => setTexts({ ...texts, [name]: e.target.value })} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="field-help">Audit columns and the {NAME[m]} key are filled by Python. Nothing is saved until the draft is applied.</p>
        </section>
      </article>
    </div>
  );
}

/** A short alias from a name's words, as core/mapping.py makes it: kics_user_info_v1 -> kui, JobProfile -> jp. */
function aliasFor(name: string, taken: Set<string>) {
  const words = name.split(/_|(?<=[a-z])(?=[A-Z])/).filter((w) => w && !/^v\d+$/i.test(w));
  const base = words.map((w) => w[0]).join("").toLowerCase().slice(0, 4) || "t";
  let alias = base;
  for (let n = 2; taken.has(alias); n++) alias = `${base}${n}`;
  taken.add(alias);
  return alias;
}

// Add mapping: pick a target entity and source system that have no mapping yet, from a list that filters as you type
// (Nov 30, Maaz: one long dropdown of entities was hard to get around), then fill the mapping in on the editor page.
function AddMapping({ m, entities, mappings, systemsFor, attributes, onClose }: {
  m: M; entities: Row[]; mappings: Row[]; systemsFor: (key: string) => string[]; attributes: Row[]; onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState("");
  const mapped = new Set(mappings.map((x) => mapKey(m, x)));
  const pairs = entities.flatMap((e) => systemsFor(ent(m, e)).map((system) => ({ key: ent(m, e), system, id: `${ent(m, e)}|${system}` })));
  const shown = pairs.filter((x) => (all || !mapped.has(x.id)) && `${x.key} ${x.system}`.toLowerCase().includes(text.trim().toLowerCase()));
  const lines = (key: string) => attributes.filter((a) => ent(m, a) === key && a.is_active && !a.is_surrogate_key).length;
  const open = pairs.length - mapped.size;
  return (
    <div className="dialog-scrim" role="presentation" onClick={onClose}>
      <section className="run-configuration-dialog atlas-run-dialog" role="dialog" aria-modal="true" aria-label="Add mapping" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-header">
          <div><small>{NAME[m]} mapping · by hand</small><h2>Add mapping</h2></div>
          <button className="panel-close" type="button" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <p className="field-help">One mapping per target entity and source system. Pick one, then fill it in on the next page.</p>
        <div className="atlas-addmap-find">
          <label><span>Find</span><input value={text} placeholder="Part of an entity or system name" autoFocus onChange={(e) => setText(e.target.value)} /></label>
          <label className="checkbox-field"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /><span>Show the ones with a mapping</span></label>
        </div>
        <section className="run-object-selection run-build-areas">
          <header><strong>{open ? `${open} of ${pairs.length} have no mapping yet` : `All ${pairs.length} have a mapping`}</strong>
            <span>{picked ? picked.replace("|", " · ") : "None chosen"}</span></header>
          <div className="workflow-table-scroll run-build-area-scroll">
            <table className="enrichment-selection-table run-build-area-table">
              <thead><tr><th className="selection-cell"><span className="sr-only">Choose</span></th><th>Target entity</th><th>Source system</th><th>Attribute lines</th><th>Mapping</th></tr></thead>
              <tbody>
                {shown.map((x) => (
                  <tr key={x.id}>
                    <td className="selection-cell">
                      <input type="radio" name="add-mapping" aria-label={`Choose ${x.key} from ${x.system}`} checked={picked === x.id}
                             disabled={mapped.has(x.id)} onChange={() => setPicked(x.id)} />
                    </td>
                    <th scope="row">{x.key}</th><td>{x.system}</td><td>{lines(x.key)}</td>
                    <td>{mapped.has(x.id) ? <a className="text-action" href={`#/step/mapping/${encodeURIComponent(x.id)}`} onClick={onClose}>Open it</a> : "None yet"}</td>
                  </tr>
                ))}
                {!shown.length && <tr><td colSpan={5}><div className="surface-state compact">{!pairs.length ? `The ${NAME[m]} model names no source system for any entity yet.`
                  : open || all ? "Nothing matches." : "Every entity has a mapping from each of its systems. Tick the box to see them."}</div></td></tr>}
              </tbody>
            </table>
          </div>
        </section>
        <footer className="dialog-actions">
          <span />
          <div>
            <button className="button button-secondary button-small" type="button" onClick={onClose}>Cancel</button>
            {picked
              ? <a className="button button-primary button-small" href={`#/step/mapping/${encodeURIComponent(`${picked}|new`)}`} onClick={onClose}>Start mapping</a>
              : <button className="button button-primary button-small" type="button" disabled title="Pick an entity and system first">Start mapping</button>}
          </div>
        </footer>
      </section>
    </div>
  );
}
