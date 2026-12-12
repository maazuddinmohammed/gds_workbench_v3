// The Silver mapping and Gold mapping pages and a mapping's page, as the prototype draws them: a tab per source system
// with each mapping's load order and attribute lines, a quick view, the selection bar and Add mapping; then one
// mapping's entity transformation (source tables, transformation logic, filter criteria, sample query) and its
// attribute transformations, and the page that edits them. A mapping stores each table's alias and role (no join; the
// joins are in the sample query) and one transformation per line.

import { Fragment, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import { recordActs } from "./Edit";
import { Icon } from "./icons";
import { ExportButton, ImportButton } from "./MappingWorkbook";
import { ActTag, Back, Dialog, DialogHead, Head, Lead, ListPage, LockWord, Nil, pl, Props, QvList, QvText, say, Sec, SqlBlock, Table } from "./List";
import type { Sheet } from "./List";
import { tableKey, useRecords, useScope } from "./Records";
import type { Row } from "./Records";
import type { ViewProps } from "./StepPage";
import { latest, num, stepOf, whyNoChange } from "./ui";

type M = "operational" | "dimensional";
const NAME = { operational: "Silver", dimensional: "Gold" } as const;
const ent = (m: M, r: Row) => `${r[`${m}_entity_schema_name`]}.${r[`${m}_entity_name`]}`;
const mapKey = (m: M, r: Row) => `${ent(m, r)}|${r.system_code}`;
const pageOf = (m: M, key = "") => `#/step/${stepOf(m, "mapping")}${key && `/${encodeURIComponent(key)}`}`;
type Table = { alias: string; role: string; object_schema?: string; object_name?: string; operational_entity_schema_name?: string; operational_entity_name?: string };
const tableName = (t: Table) => (t.object_name ? `${t.object_schema}.${t.object_name}` : `${t.operational_entity_schema_name}.${t.operational_entity_name}`);
const tablesOf = (m: M, x: Row) => (x[`${m}_object_mapping_tables`] as Table[] | null) ?? [];

export function MappingView({ ctx, detail, version, layer: m, bar }: ViewProps) {
  const mappings = useRecords(ctx, `${m}_object_mapping`, version);
  const lines = useRecords(ctx, `${m}_attribute_mapping`, version);
  const entities = useRecords(ctx, `${m}_entity`, version);
  const attributes = useRecords(ctx, `${m}_attribute`, version);
  const attrSources = useRecords(ctx, `${m}_attribute_source`, version).filter((a) => a.is_active);
  const sources = useRecords(ctx, `${m}_entity_source`, version).filter((x) => x.is_active);
  const silver = useRecords(ctx, "operational_entity", version);
  const silverMappings = useRecords(ctx, "operational_object_mapping", version).filter((x) => x.is_active);
  const files = useRecords(ctx, `${m}_code`, version).filter((f) => f.is_active);
  const scope = useScope(ctx, version);
  const [adding, setAdding] = useState(false);
  const N = NAME[m];
  const why = whyNoChange(ctx);
  const entityOf = (x: Row) => entities.find((e) => ent(m, e) === ent(m, x));
  const order = (x: Row) => entityOf(x)?.[`${m}_entity_dependency_order`] as number | null | undefined;
  const position = (a: Row) => Number(attributes.find((t) => ent(m, t) === ent(m, a) && t[`${m}_attribute_name`] === a[`${m}_attribute_name`])?.[`${m}_attribute_ordinal_position`]);
  const linesOf = (x: Row) => lines.filter((l) => l.is_active && mapKey(m, l) === mapKey(m, x)).sort((a, b) => position(a) - position(b));
  // An entity's active attributes in order; the ones a mapping fills are all but the key Python makes.
  const attributesOf = (key: string) => attributes.filter((a) => ent(m, a) === key && a.is_active)
    .sort((a, b) => Number(a[`${m}_attribute_ordinal_position`]) - Number(b[`${m}_attribute_ordinal_position`]));
  const targetsOf = (key: string) => attributesOf(key).filter((a) => !a.is_surrogate_key);
  // A Silver mapping comes from a system of the entity's source tables; a Gold one from a system its Silver sources load from.
  const systemOfTable = new Map(scope.map((t) => [tableKey(t), t.source_system_code]));
  const silverName = (r: Row) => `${r.operational_entity_schema_name}.${r.operational_entity_name}`;
  const sourcesOf = (key: string) => sources.filter((x) => ent(m, x) === key);
  const systemsFor = (key: string) => [...new Set(m === "operational"
    ? sourcesOf(key).map((x) => systemOfTable.get(tableKey(x))).filter(Boolean) as string[]
    : silverMappings.filter((x) => sourcesOf(key).some((s) => silverName(s) === silverName(x))).map((x) => String(x.system_code)))].sort();
  const newMapping = (key: string, sys: string): Row => {
    const taken = new Set<string>();
    const tables = m === "operational"
      ? sourcesOf(key).filter((x) => systemOfTable.get(tableKey(x)) === sys).sort((a, b) => Number(!!b.is_driving_source) - Number(!!a.is_driving_source))
        .map((x) => ({ alias: aliasFor(String(x.object_name), taken), role: "source", object_schema: x.object_schema, object_name: x.object_name }))
      : sourcesOf(key).map((x) => ({ alias: aliasFor(String(x.operational_entity_name), taken), role: "source",
          operational_entity_schema_name: x.operational_entity_schema_name, operational_entity_name: x.operational_entity_name }));
    const dot = key.indexOf(".");
    return { [`${m}_entity_schema_name`]: key.slice(0, dot), [`${m}_entity_name`]: key.slice(dot + 1), system_code: sys, [`${m}_object_mapping_tables`]: tables,
      [`${m}_object_mapping_transformation`]: null, [`${m}_object_mapping_row_filter`]: null, [`${m}_object_mapping_sample_query`]: null,
      is_locked: false, is_active: true };
  };

  // The page asked for: a mapping, its edit page (key|edit), or a new one (entity|system|new).
  const [key, sub] = detail ? (detail.match(/^(.*)\|(edit|new)$/)?.slice(1) ?? [detail]) : [];
  const x = key && sub !== "new" ? mappings.find((r) => mapKey(m, r) === key) : undefined;
  let page: ReactNode = null;
  if (sub === "new" && entities.length && scope.length) {
    const [e, sys] = key.split("|");
    page = <MappingEdit ctx={ctx} m={m} mapping={newMapping(e, sys)} lines={[]} targets={targetsOf(e)} silver={silver} scope={scope} isNew />;
  } else if (x && sub === "edit") {
    page = <MappingEdit ctx={ctx} m={m} mapping={x} lines={lines.filter((l) => mapKey(m, l) === key)} targets={targetsOf(ent(m, x))} silver={silver} scope={scope} />;
  } else if (x) {
    const file = files.find((f) => ent(m, f) === ent(m, x));
    page = <MappingPage ctx={ctx} m={m} mapping={x} order={order(x)} lines={linesOf(x)} targets={targetsOf(ent(m, x))} all={attributesOf(ent(m, x))} banner={bar.drafts}
                        attrSources={attrSources.filter((a) => ent(m, a) === ent(m, x))}
                        code={file && `#/step/${stepOf(m, "code")}/${encodeURIComponent(`${ent(m, file)}|${file[`${m}_file_name`]}`)}`} />;
  }

  const sheet = (title: string, sys?: string): Sheet<Row> => ({
    title, one: "mapping", many: "mappings", rows: mappings.filter((r) => !sys || r.system_code === sys), id: (r) => mapKey(m, r), nameKey: `${m}_entity_name`,
    find: (r) => `${r[`${m}_entity_name`]} ${r.system_code}`,
    order: (a, b) => Number(order(a) ?? 1e9) - Number(order(b) ?? 1e9) || mapKey(m, a).localeCompare(mapKey(m, b)),
    cols: [
      { key: "system_code", label: "Source system" },
      { key: "order", label: "Load order", num: true, show: (r) => (order(r) == null ? <Nil /> : num(Number(order(r)))) },
      { key: `${m}_entity_schema_name`, label: "Schema", mono: true, dim: true, pri: 2 },
      { key: `${m}_entity_name`, label: "Entity name", mono: true },
      { key: "lines", label: "Attribute lines", num: true, show: (r) => num(linesOf(r).length) },
      { key: "is_active", label: "Status", show: (r) => <ActTag on={r.is_active} /> },
      { key: "is_locked", label: "Lock", show: (r) => <LockWord on={r.is_locked} /> },
      { key: "updated_time", label: "Updated", dim: true, pri: 2, show: (r) => latest([r, ...linesOf(r)]) },
    ],
    filters: [
      { key: "is_active", label: "Status", all: "All statuses", options: [["true", "Active"], ["false", "Inactive"]] },
      { key: "is_locked", label: "Lock", all: "All lock states", options: [["true", "Locked"], ["false", "Open"]] },
    ],
    none: `No ${N} mapping yet. Run ${N} mapping, or add one by hand.`,
    pick: recordActs(ctx, `${m}_object_mapping`, (n) => pl(n, `${N} mapping`)),
    quick: {
      where: (r) => `${N} mapping · ${r.system_code}`, name: (r) => String(r[`${m}_entity_name`]), mono: true, sub: (r) => <Lead r={r} />,
      body: (r) => {
        const ls = linesOf(r);
        return (
          <div className="qvb">
            <QvText text={r[`${m}_object_mapping_transformation`]} />
            <Props pairs={[["Source system", String(r.system_code)], ["Load order", order(r)],
              ["Tables", tablesOf(m, r).map((t, i) => <Fragment key={t.alias}>{i > 0 && <br />}{t.alias} · {tableName(t)}</Fragment>)]]} />
            <QvList title="Attribute transformations" n={ls.length > 5 ? `first 5 of ${ls.length}` : ls.length} rows={ls.slice(0, 5)}
                    cols={[{ key: `${m}_attribute_name`, label: "Target attribute", mono: true }, { key: `${m}_attribute_mapping_transformation`, label: "Transformation logic", wrap: true }]} />
          </div>
        );
      },
      open: (r) => pageOf(m, mapKey(m, r)),
    },
  });
  const systems = [...new Set(mappings.map((r) => String(r.system_code)))].sort();
  const exportable = [...new Set(mappings.filter((r) => r.is_active).map((r) => String(r.system_code)))].sort();
  return (
    <>
      <div hidden={!!page}>
        <ListPage title={`${N} mapping`} refresh={bar.refresh} banner={bar.drafts}
                  tabs={Object.fromEntries([["all", sheet("All systems")], ...systems.map((s) => [s, sheet(s, s)])])}
                  actions={<>{bar.activity}<ExportButton ctx={ctx} layer={N} systems={exportable} /><ImportButton ctx={ctx} layer={N} /><button className="btn2" type="button" disabled={!!why} title={why} onClick={() => setAdding(true)}><Icon name="plus" /><span>Add mapping</span></button>{bar.run}</>} />
      </div>
      {page}
      {adding && <AddMapping m={m} entities={entities.filter((e) => e.is_active)} mappings={mappings} systemsFor={systemsFor} targetsOf={targetsOf} onClose={() => setAdding(false)} />}
    </>
  );
}

type PageProps = { ctx: Ctx; m: M; mapping: Row; lines: Row[]; targets: Row[] };

function MappingPage({ ctx, m, mapping: x, order, lines, targets, all, attrSources, code, banner }: PageProps & { order?: number | null; all: Row[]; attrSources: Row[]; code?: string; banner: ReactNode }) {
  const N = NAME[m];
  const tables = tablesOf(m, x);
  const attr = (a: Row) => String(a[`${m}_attribute_name`]);
  const byAttr = new Map(lines.map((l) => [attr(l), l]));
  // A line's source attributes: the model's attribute sources that come from this mapping's own tables, by their alias.
  const aliasOf = new Map(tables.map((t) => [tableName(t).toLowerCase(), t.alias]));
  const sourcesOf = (a: Row) => attrSources.filter((s) => attr(s) === attr(a)).flatMap((s) => {
    const table = m === "operational" ? `${s.object_schema}.${s.object_name}` : `${s.operational_entity_schema_name}.${s.operational_entity_name}`;
    const column = String(m === "operational" ? s.attribute_name : s.operational_attribute_name);
    const alias = aliasOf.get(table.toLowerCase());
    return alias ? [{ alias, table, column }] : [];
  });
  const edit = pageOf(m, `${mapKey(m, x)}|edit`);
  const why = whyNoChange(ctx) || (x.is_locked ? "This mapping is locked. Unlock it first." : "");
  const keep = x[`${m}_object_mapping_row_filter`];
  const query = x[`${m}_object_mapping_sample_query`];
  return (
    <div className="doc full">
      <Back to={pageOf(m)} label={`${N} mapping`} />
      <Head eyebrow={`${N} mapping · ${x.system_code}`} title={String(x[`${m}_entity_name`])} tags={<Lead r={x} />}
            actions={<>
              {code && <a className="btn2" href={code}><Icon name="code" /><span>Open the code</span></a>}
              {why ? <button className="btn" type="button" disabled title={why}><Icon name="pen" /><span>Edit mapping</span></button>
                : <a className="btn" href={edit}><Icon name="pen" /><span>Edit mapping</span></a>}
            </>} />
      {banner}
      <dl className="kv">
        <div><dt>Schema</dt><dd><code>{String(x[`${m}_entity_schema_name`])}</code></dd></div>
        <div><dt>Source system</dt><dd>{String(x.system_code)}</dd></div>
        <div><dt>Layer</dt><dd>{N}</dd></div>
        <div><dt>Load order</dt><dd>{order ?? <Nil />}</dd></div>
      </dl>
      <Sec title="Entity transformation" />
      <div className="etx">
        <div>
          <h3>Source tables</h3>
          <Table label="Source tables" small rows={tables} nameKey="ref" cols={[
            { key: "alias", label: "Alias", mono: true },
            { key: "ref", label: "Table", mono: true, show: tableName },
            { key: "role", label: "Role", show: (t) => say(t.role) },
          ]} />
        </div>
        <div><h3>Transformation logic</h3><p className="qvd">{x[`${m}_object_mapping_transformation`] ? String(x[`${m}_object_mapping_transformation`]) : <Nil />}</p></div>
        <div><h3>Filter criteria</h3>{keep ? <code className="blk">{String(keep)}</code> : <p className="quiet">All rows</p>}</div>
      </div>
      <h3>Sample query</h3>
      {query ? <SqlBlock sql={String(query)} label="Sample query" /> : <p className="quiet">None</p>}
      <Sec title="Attribute transformations" n={`${lines.length} of ${targets.length} with a line`} />
      <Table label="Attribute transformations" x rows={all} cols={[
        { key: `${m}_attribute_name`, label: "Target attribute", mono: true },
        { key: `${m}_attribute_data_type`, label: "Data type", mono: true, dim: true, pri: 2 },
        { key: "line", label: "Transformation logic", wrap: true, show: (a) => (a.is_surrogate_key ? <span className="dim">Filled by Python</span>
          : byAttr.has(attr(a)) ? String(byAttr.get(attr(a))![`${m}_attribute_mapping_transformation`])
          : <span className="dim">Not mapped: this system has no source for it.</span>) },
        { key: "src", label: "Source attributes", show: (a) => {
          const src = sourcesOf(a);
          return src.length ? src.map((s, i) => <Fragment key={`${s.alias}.${s.column}`}>{i > 0 && " "}<code className="sv" title={`${s.table}.${s.column}`}>{s.alias}.{s.column}</code></Fragment>)
            : <span className="dim">None</span>;
        } },
        { key: "e", label: <span className="vh">Actions</span>, cls: "acts", show: (a) => (a.is_surrogate_key ? null
          : why ? <span className="dim" title={why}>Edit</span> : <a className="btn2 ghost sm" href={edit}>Edit</a>) },
      ]} />
      <p className="quiet sm">Python fills the {N} key and the audit columns, so they have no line.</p>
    </div>
  );
}

// The mapping's edit page, laid out like its page. Save as draft makes a draft of the mapping and its changed lines,
// then goes back to the mapping; a line left empty is switched off.
function MappingEdit({ ctx, m, mapping: x, lines, targets, silver, scope, isNew }: PageProps & { silver: Row[]; scope: Row[]; isNew?: boolean }) {
  const N = NAME[m];
  const tx = `${m}_attribute_mapping_transformation`;
  const attr = (a: Row) => String(a[`${m}_attribute_name`]);
  const saved = new Map(lines.map((l) => [attr(l), l]));
  const fromLines = () => Object.fromEntries(lines.filter((l) => l.is_active).map((l) => [attr(l), String(l[tx] ?? "")]));
  const [tables, setTables] = useState<Table[]>(() => tablesOf(m, x).map((t) => ({ ...t })));
  const [texts, setTexts] = useState<Record<string, string>>(fromLines);
  useEffect(() => setTexts(fromLines()), [lines.length]); // the lines arrive after the page opens
  const [top, setTop] = useState({ logic: String(x[`${m}_object_mapping_transformation`] ?? ""), keep: String(x[`${m}_object_mapping_row_filter`] ?? ""),
    query: String(x[`${m}_object_mapping_sample_query`] ?? "") });
  const name = `${x[`${m}_entity_name`]} · ${x.system_code}`;
  const back = isNew ? pageOf(m) : pageOf(m, mapKey(m, x));
  const why = whyNoChange(ctx);
  // Silver maps from the system's scope tables and looks up Silver entities; Gold maps from Silver entities.
  const choices: Table[] = [
    ...(m === "operational" ? scope.filter((t) => t.source_system_code === x.system_code).map((t) => ({ alias: "", role: "source", object_schema: String(t.object_schema), object_name: String(t.object_name) })) : []),
    ...silver.filter((e) => e.is_active).map((e) => ({ alias: "", role: "lookup", operational_entity_schema_name: String(e.operational_entity_schema_name), operational_entity_name: String(e.operational_entity_name) })),
  ];
  const set = (i: number, t: Partial<Table>) => setTables(tables.map((old, j) => (j === i ? { ...old, ...t } : old)));
  const pickTable = (i: number, ref: string) => {
    const c = choices.find((t) => tableName(t) === ref);
    if (c) setTables(tables.map((old, j) => (j === i ? { ...c, alias: old.alias, role: old.role } : old)));
  };
  function save(e: FormEvent) {
    e.preventDefault();
    const mapping = { ...x, [`${m}_object_mapping_tables`]: tables, [`${m}_object_mapping_transformation`]: top.logic.trim() || null,
      [`${m}_object_mapping_row_filter`]: top.keep.trim() || null, [`${m}_object_mapping_sample_query`]: top.query.trim() || null };
    const owner = { [`${m}_entity_schema_name`]: x[`${m}_entity_schema_name`], [`${m}_entity_name`]: x[`${m}_entity_name`], system_code: x.system_code };
    const changed = targets.map(attr).flatMap((a) => {
      const text = (texts[a] ?? "").trim(), old = saved.get(a);
      if (text === (old?.is_active ? String(old[tx] ?? "") : "")) return [];
      return [old ? { ...old, [tx]: text || old[tx], is_active: !!text } : { ...owner, [`${m}_attribute_name`]: a, [tx]: text, is_locked: false, is_active: true }];
    });
    const documents: Record<string, Row[]> = {};
    if (isNew || JSON.stringify(mapping) !== JSON.stringify(x)) documents[`${m}_object_mapping`] = [mapping];
    if (changed.length) documents[`${m}_attribute_mapping`] = changed;
    if (!Object.keys(documents).length) return ctx.showError(new Error("Nothing was changed, so there is no draft to make."));
    api<{ change_set_id: number }>("POST", `/api/projects/${ctx.projectId}/change-sets`, { title: `${isNew ? "Add" : "Edit"} mapping ${name}`, documents })
      .then((r) => { location.hash = back; ctx.openDraft(r.change_set_id); })
      .catch(ctx.showError);
  }
  const roles = ["source", "lookup", "added"];
  return (
    <div className="doc full">
      <Back to={back} label={isNew ? `${N} mapping` : name} />
      <Head eyebrow={`${N} mapping · ${isNew ? "new, by hand" : "edit"}`} title={name} />
      <form className="medit" onSubmit={save}>
        <Sec title="Entity transformation" />
        <h3>Source tables</h3>
        <div className="tw">
          <table className="tbl sm" aria-label="Source tables">
            <thead><tr><th>Alias</th><th>Table</th><th>Role</th><th><span className="vh">Actions</span></th></tr></thead>
            <tbody>
              {tables.map((t, i) => (
                <tr key={i}>
                  <td><input className="cin sm" aria-label="Alias" value={t.alias} onChange={(e) => set(i, { alias: e.target.value })} /></td>
                  <td>
                    <span className="sel">
                      <select aria-label="Table" value={tableName(t)} onChange={(e) => pickTable(i, e.target.value)}>
                        {[...new Set([tableName(t), ...choices.map(tableName)])].map((n) => <option key={n}>{n}</option>)}
                      </select>
                      <Icon name="down" />
                    </span>
                  </td>
                  <td>
                    <span className="sel">
                      <select aria-label="Role" value={t.role} onChange={(e) => set(i, { role: e.target.value })}>{roles.map((r) => <option key={r} value={r}>{say(r)}</option>)}</select>
                      <Icon name="down" />
                    </span>
                  </td>
                  <td className="acts"><button type="button" className="btn2 ghost sm" disabled={tables.length < 2} onClick={() => setTables(tables.filter((_, j) => j !== i))}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" className="btn2 sm" disabled={!choices.length} onClick={() => setTables([...tables, { ...choices[0], alias: `t${tables.length + 1}` }])}>
          <Icon name="plus" /><span>Add table</span>
        </button>
        <div className="efields">
          <label className="fld wide"><span>Transformation logic</span><textarea rows={2} value={top.logic} onChange={(e) => setTop({ ...top, logic: e.target.value })} /></label>
          <label className="fld wide"><span>Filter criteria</span>
            <textarea rows={2} className="code" spellCheck={false} placeholder="All rows" value={top.keep} onChange={(e) => setTop({ ...top, keep: e.target.value })} />
          </label>
          <label className="fld wide"><span>Sample query</span>
            <textarea rows={10} className="code" spellCheck={false} value={top.query} onChange={(e) => setTop({ ...top, query: e.target.value })} />
          </label>
        </div>
        <Sec title="Attribute transformations" n={`${targets.length} attributes of ${x[`${m}_entity_name`]}`} />
        <div className="tw">
          <table className="tbl sm mlines" aria-label="Attribute transformations">
            <thead><tr><th>Target attribute</th><th>Data type</th><th>Transformation logic</th></tr></thead>
            <tbody>
              {targets.map((a) => (
                <tr key={attr(a)}>
                  <th scope="row" className="mono">{attr(a)}</th>
                  <td className="mono dim">{String(a[`${m}_attribute_data_type`])}</td>
                  <td><input className="cin" aria-label={`Transformation logic for ${attr(a)}`} placeholder="Empty: switched off" value={texts[attr(a)] ?? ""}
                             onChange={(e) => setTexts({ ...texts, [attr(a)]: e.target.value })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="quiet sm">A line left empty is switched off. Audit columns and the {N} key are filled by Python.</p>
        <div className="qvf page">
          <p className="dlfn">{why || "Save as draft makes a change set of the mapping and its changed lines."}</p>
          <a className="btn2" href={back}>Cancel</a>
          <button className="btn" disabled={!!why} title={why}>Save as draft</button>
        </div>
      </form>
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
// (Nov 30, Maaz: one long dropdown of entities was hard to get around), then fill the mapping in on its edit page.
function AddMapping({ m, entities, mappings, systemsFor, targetsOf, onClose }: {
  m: M; entities: Row[]; mappings: Row[]; systemsFor: (key: string) => string[]; targetsOf: (key: string) => Row[]; onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState("");
  const N = NAME[m];
  const mapped = new Set(mappings.map((x) => mapKey(m, x)));
  const pairs = entities.flatMap((e) => systemsFor(ent(m, e)).map((system) => ({ key: ent(m, e), system, id: `${ent(m, e)}|${system}` })));
  const shown = pairs.filter((x) => (all || !mapped.has(x.id)) && `${x.key} ${x.system}`.toLowerCase().includes(text.trim().toLowerCase()));
  const open = pairs.filter((x) => !mapped.has(x.id)).length;
  return (
    <Dialog label="Add mapping" cls="wide" onClose={onClose}>
      <div className="gds">
        <DialogHead eyebrow={`${N} mapping · by hand`} title="Add mapping" onClose={onClose} />
        <p className="dlp">One mapping per target entity and source system. Pick one, then fill it in on the next page.</p>
        <div className="atf">
          <label className="fld grow"><span>Find</span>
            <input type="search" value={text} placeholder="Part of an entity or system name" autoComplete="off" data-autofocus onChange={(e) => setText(e.target.value)} />
          </label>
          <label className="chk"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /><span>Show the ones with a mapping</span></label>
        </div>
        <section className="pks">
          <header><b>{open ? `${open} of ${pairs.length} have no mapping yet` : `All ${pairs.length} have a mapping`}</b><span>{picked ? picked.replace("|", " · ") : "None chosen"}</span></header>
          <div className="tw pkt">
            <table className="tbl sm">
              <thead><tr><th className="ck"><span className="vh">Choose</span></th><th>Target entity</th><th>Source system</th><th className="num">Attribute lines</th><th>Mapping</th></tr></thead>
              <tbody>
                {shown.map((x) => (
                  <tr key={x.id} className={mapped.has(x.id) ? "off" : undefined}>
                    <td className="ck">
                      <input type="radio" name="am" className="cbx" aria-label={`Choose ${x.key} from ${x.system}`} checked={picked === x.id}
                             disabled={mapped.has(x.id)} onChange={() => setPicked(x.id)} />
                    </td>
                    <th scope="row" className="mono">{x.key}</th>
                    <td>{x.system}</td>
                    <td className="num">{targetsOf(x.key).length}</td>
                    <td>{mapped.has(x.id) ? <a className="lnk" href={pageOf(m, x.id)} onClick={onClose}>Open it</a> : <span className="dim">None yet</span>}</td>
                  </tr>
                ))}
                {!shown.length && (
                  <tr><td colSpan={5} className="quiet">{!pairs.length ? `The ${N} model names no source system for any entity yet.`
                    : open || all ? "Nothing matches." : "Every entity has a mapping from each of its systems. Tick the box to see them."}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        <div className="dlgf">
          <span className="grow" />
          <button className="btn2" type="button" onClick={onClose}>Cancel</button>
          {picked ? <a className="btn" href={pageOf(m, `${picked}|new`)} onClick={onClose}>Start mapping</a>
            : <button className="btn" type="button" disabled title="Pick an entity and system first">Start mapping</button>}
        </div>
      </div>
    </Dialog>
  );
}
