// The Subject areas page and an area's page, as the prototype draws them: the areas (or the scope tables in no area),
// a quick view, the selection bar, New area and Edit area; then one area with its tables and the entities built from
// it. An area's Silver entities are those with a source among its tables; its Gold entities, those built from them.
// A table can be in more than one area (design/workflows/subject-areas.md), so ticking it adds it here and keeps it
// in its other areas.

import { useState } from "react";
import type { ReactNode } from "react";
import type { Ctx } from "./App";
import type { ScopeTable } from "./api";
import { EditDialog, lockedWhy, recordActs } from "./Edit";
import { Icon } from "./icons";
import { ActTag, Back, Empty, Head, Lead, ListPage, LockWord, Nil, pl, Props, QvList, QvText, say, Sec, Table, ZoneTag } from "./List";
import type { Sheet } from "./List";
import { builtFrom, tableKey, useRecords, useScope } from "./Records";
import type { Row } from "./Records";
import type { ViewProps } from "./StepPage";
import { latest, num, whyNoChange } from "./ui";

const ent = (m: string, r: Row) => `${r[`${m}_entity_schema_name`]}.${r[`${m}_entity_name`]}`;
const nameOf = (a: Row) => String(a.subject_area_name);

/** Everything the area pages read, and which entities each area built. */
function useAreas(ctx: Ctx, version: number) {
  const areas = useRecords(ctx, "subject_area", version);
  const members = useRecords(ctx, "subject_area_table", version).filter((t) => t.is_active);
  const scope = useScope(ctx, version);
  const silver = useRecords(ctx, "operational_entity", version);
  const gold = useRecords(ctx, "dimensional_entity", version);
  const silverSources = useRecords(ctx, "operational_entity_source", version);
  const goldSources = useRecords(ctx, "dimensional_entity_source", version);
  const tablesOf = (a: Row) => members.filter((t) => t.subject_area_name === a.subject_area_name);
  const columnsOf = (a: Row) => tablesOf(a).reduce((n, t) => n + (scope.find((s) => tableKey(s) === tableKey(t))?.column_count ?? 0), 0);
  const entitiesOf = (a: Row) => {
    const { silver: s, gold: g } = builtFrom(tablesOf(a), silverSources, goldSources);
    return { silver: silver.filter((e) => s.has(ent("operational", e))), gold: gold.filter((e) => g.has(ent("dimensional", e))) };
  };
  return { areas, members, scope, tablesOf, columnsOf, entitiesOf };
}
type Areas = ReturnType<typeof useAreas>;

export function SubjectAreasView({ ctx, detail, version, bar }: ViewProps) {
  const data = useAreas(ctx, version);
  const { areas, members, scope, tablesOf, columnsOf } = data;
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [placing, setPlacing] = useState<ScopeTable | null>(null);
  const why = whyNoChange(ctx);
  const a = detail ? areas.find((x) => x.subject_area_name === detail) : undefined;
  const systemOf = (t: Row) => scope.find((s) => tableKey(s) === tableKey(t))?.source_system_code;
  const placed = new Set(members.map(tableKey));
  const areaSheet: Sheet<Row> = {
    title: "Areas", one: "area", many: "areas", rows: areas, id: nameOf, nameKey: "subject_area_name",
    find: (a) => `${a.subject_area_name} ${a.subject_area_definition ?? ""}`,
    cols: [
      { key: "subject_area_name", label: "Subject area" },
      { key: "n", label: "Tables", num: true, show: (a) => num(tablesOf(a).length) },
      { key: "c", label: "Columns", num: true, show: (a) => num(columnsOf(a)) },
      { key: "is_active", label: "Status", show: (a) => <ActTag on={a.is_active} /> },
      { key: "is_locked", label: "Lock", show: (a) => <LockWord on={a.is_locked} /> },
      { key: "updated_time", label: "Updated", dim: true, pri: 2, show: (a) => latest([a, ...tablesOf(a)]) },
    ],
    filters: [
      { key: "is_active", label: "Status", all: "All statuses", options: [["true", "Active"], ["false", "Inactive"]] },
      { key: "is_locked", label: "Lock", all: "All lock states", options: [["true", "Locked"], ["false", "Open"]] },
    ],
    none: "No subject areas yet. Run Subject areas to group the scope tables.",
    pick: recordActs(ctx, "subject_area", (n) => pl(n, "subject area")),
    quick: {
      where: () => "Subject area", name: nameOf, sub: (a) => <Lead r={a} />,
      body: (a) => (
        <div className="qvb">
          <QvText text={a.subject_area_definition} />
          <Props pairs={[["Tables", num(tablesOf(a).length)], ["Columns", num(columnsOf(a))]]} />
          <QvList title="Tables" n={tablesOf(a).length} rows={tablesOf(a)}
                  cols={[{ key: "object_name", label: "Table", mono: true, show: tableKey }, { key: "system", label: "System", show: systemOf }]} />
        </div>
      ),
      open: (a) => `#/step/subject-areas/${encodeURIComponent(nameOf(a))}`,
    },
  };
  const leftOut: Sheet<ScopeTable> = {
    title: "Unassigned", one: "table", many: "tables", rows: scope.filter((t) => !placed.has(tableKey(t))), id: tableKey, nameKey: "object_name",
    find: tableKey, none: "Every scope table is in an area.",
    cols: [
      { key: "source_system_code", label: "System" },
      { key: "object_schema", label: "Schema", mono: true },
      { key: "object_name", label: "Table", mono: true },
      { key: "zone_code", label: "Zone", show: (t) => say(t.zone_code) },
      { key: "column_count", label: "Columns", num: true },
      { key: "e", label: <span className="vh">Actions</span>, cls: "acts", show: (t) => (
        <button className="btn2 sm" type="button" disabled={!!why} title={why} onClick={() => setPlacing(t)}>Put in an area</button>
      ) },
    ],
  };
  return (
    <>
      <div hidden={!!a}>
        <ListPage title="Subject areas" refresh={bar.refresh} banner={bar.drafts} tabs={{ areas: areaSheet, unassigned: leftOut }}
                  actions={<>{bar.activity}<button className="btn2" type="button" disabled={!!why} title={why} onClick={() => setEditing("new")}><Icon name="plus" /><span>New area</span></button>{bar.run}</>} />
      </div>
      {a && <AreaPage ctx={ctx} area={a} data={data} banner={bar.drafts} onEdit={() => setEditing(a)} />}
      {editing && <AreaDialog ctx={ctx} area={editing === "new" ? null : editing} data={data} onClose={() => setEditing(null)} />}
      {placing && (
        <EditDialog ctx={ctx} eyebrow={`Subject areas · ${tableKey(placing)}`} title="Put in an area" part="subject_area_table"
                    record={{ object_schema: placing.object_schema, object_name: placing.object_name, is_locked: false, is_active: true }}
                    fields={[{ name: "subject_area_name", label: "Subject area", type: "select", options: areas.filter((x) => x.is_active).map(nameOf) }]}
                    draftTitle={(r) => `Put ${placing.object_name} in ${r.subject_area_name}`} onClose={() => setPlacing(null)} />
      )}
    </>
  );
}

function AreaPage({ ctx, area: a, data, banner, onEdit }: { ctx: Ctx; area: Row; data: Areas; banner: ReactNode; onEdit: () => void }) {
  const grains = useRecords(ctx, "object_enrichment", 0);
  const rows: Row[] = data.tablesOf(a).map((m) => {
    const s = data.scope.find((x) => tableKey(x) === tableKey(m));
    return { ...m, system: s?.source_system_code, zone: s?.zone_code, columns: s?.column_count, grain: grains.find((g) => tableKey(g) === tableKey(m))?.object_grain };
  });
  const built = data.entitiesOf(a);
  const ents = [...built.silver.map((e) => ({ layer: "Silver", page: "op-model", key: ent("operational", e), type: e.operational_entity_type_code, is_active: e.is_active })),
    ...built.gold.map((e) => ({ layer: "Gold", page: "dim-model", key: ent("dimensional", e), type: e.dimensional_entity_type, is_active: e.is_active }))];
  const why = lockedWhy(ctx, a);
  return (
    <div className="doc full">
      <Back to="#/step/subject-areas" label="Subject areas" />
      <Head eyebrow="Subject area" title={nameOf(a)} tags={<Lead r={a} />}
            actions={<button className="btn2" type="button" disabled={!!why} title={why} onClick={onEdit}>Edit area</button>} />
      {banner}
      <Sec title="About this area" />
      <QvText text={a.subject_area_definition} />
      <Props pairs={[["Tables", num(rows.length)], ["Columns", num(data.columnsOf(a))], ["Updated", latest([a, ...rows])]]} />
      <Sec title="Tables" n={`${rows.length} in the area`} />
      <Table label="Tables" nameKey="object_name" rows={rows} cols={[
        { key: "system", label: "System" },
        { key: "object_schema", label: "Schema", mono: true, pri: 2 },
        { key: "object_name", label: "Table", mono: true },
        { key: "zone", label: "Zone", pri: 2, show: (r) => (r.zone ? <ZoneTag zone={String(r.zone)} /> : <Nil />) },
        { key: "columns", label: "Columns", num: true },
        { key: "grain", label: "Grain", wrap: true, show: (r) => (r.grain ? String(r.grain) : <Nil />) },
      ]} />
      <Sec title="Entities built from this area" n={ents.length} />
      {ents.length ? (
        <Table label="Entities" nameKey="key" rows={ents} link={(r) => `#/step/${r.page}/${r.key}`} cols={[
          { key: "layer", label: "Layer" },
          { key: "key", label: "Entity", mono: true },
          { key: "type", label: "Type", show: (r) => say(r.type) },
          { key: "is_active", label: "Status", show: (r) => <ActTag on={r.is_active} /> },
        ]} />
      ) : <Empty text="No entity yet. Run the Silver model for this area." />}
    </div>
  );
}

// New area and Edit area: the area's fields and which scope tables are in it. The name is fixed once saved, since it
// names the area. Only tables in scope can be in an area (SUBJECT-AREA-001).
function AreaDialog({ ctx, area, data, onClose }: { ctx: Ctx; area: Row | null; data: Areas; onClose: () => void }) {
  const mine = new Map((area ? data.tablesOf(area) : []).map((t) => [tableKey(t), t]));
  const [on, setOn] = useState(new Set(mine.keys()));
  const areasOf = (t: ScopeTable) => data.members.filter((m) => tableKey(m) === tableKey(t)).map(nameOf).join(", ");
  const flip = (k: string) => setOn((now) => { const next = new Set(now); if (next.has(k)) next.delete(k); else next.add(k); return next; });
  return (
    <EditDialog ctx={ctx} eyebrow="Subject areas" title={area ? "Edit area" : "New area"} part="subject_area" record={area ?? { is_active: true, is_locked: false }}
                fields={[{ name: "subject_area_name", label: "Subject area name", type: "text", required: true, readOnly: !!area },
                  { name: "is_active", label: "Status", type: "status" }, { name: "subject_area_definition", label: "Definition", type: "area", required: true, wide: true }]}
                more={(v) => ({ subject_area_table: data.scope.filter((t) => on.has(tableKey(t)) !== mine.has(tableKey(t))).map((t) => ({
                  ...(mine.get(tableKey(t)) ?? { subject_area_name: v.subject_area_name, object_schema: t.object_schema, object_name: t.object_name, is_locked: false }),
                  is_active: on.has(tableKey(t)) })) })}
                draftTitle={(r) => (area ? `Edit area ${nameOf(area)}` : `New area ${r.subject_area_name}`)} onClose={onClose}>
      <section className="pks">
        <header><b>Tables in the area</b><span>A table can be in more than one area. Only tables in scope can be in one.</span></header>
        <div className="tw pkt">
          <table className="tbl sm">
            <thead><tr><th className="ck"><span className="vh">In the area</span></th><th>Table</th><th>System</th><th>Now in</th></tr></thead>
            <tbody>
              {data.scope.map((t) => (
                <tr key={tableKey(t)}>
                  <td className="ck"><input type="checkbox" className="cbx" aria-label={`${t.object_name} in the area`} checked={on.has(tableKey(t))} onChange={() => flip(tableKey(t))} /></td>
                  <th scope="row" className="mono">{tableKey(t)}</th>
                  <td>{t.source_system_code}</td>
                  <td>{areasOf(t) || <span className="dim">No area</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </EditDialog>
  );
}
