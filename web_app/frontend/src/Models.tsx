// The Silver model and Gold model pages and an entity's page, as the prototype draws them: the model three ways (by
// subject area with each area's last build, as entities, as links), a quick view, the selection bar and More; then
// one entity with its definition, attributes and their roles, its sources with their attribute sources, and its links.
// The Silver model also opens its diagram (Diagram.tsx): #/step/op-model/diagram|<subject area>; Lineage on a Silver
// entity's page opens it on that entity.

import { Fragment, useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { RunSummary } from "./api";
import { diagramLink, SilverDiagram } from "./Diagram";
import { EditDialog, lockedWhy, makeDraft, recordActs } from "./Edit";
import { Icon } from "./icons";
import { ActTag, Back, Empty, Head, Lead, ListPage, LockWord, Menu, Nil, pl, Props, QvList, QvText, say, Sec, SelBar, Table, Tag } from "./List";
import type { Col, Sheet } from "./List";
import { tableKey, useRecords, useScope } from "./Records";
import type { Row } from "./Records";
import type { ViewProps } from "./StepPage";
import { latest, num, when, whyNoChange } from "./ui";

type M = "operational" | "dimensional";
const LAYER = { operational: { name: "Silver", page: "op-model", key: "Silver key" }, dimensional: { name: "Gold", page: "dim-model", key: "Gold key" } };
const typeOf = (m: M, e: Row) => e[m === "operational" ? "operational_entity_type_code" : "dimensional_entity_type"];
// An area's last build: its newest Run of this model, by how it ended and what became of its draft.
const BUILD: Record<string, [string, string]> = { draft: ["warn", "Draft waiting"], applied: ["ok", "Built"], rejected: ["bad", "Rejected"] };
const buildTag = (r?: RunSummary) => {
  const [cls, text] = !r ? ["off", "Not built"] : r.run_status === "running" ? ["run", "Running"]
    : r.project_change_set_status ? BUILD[r.project_change_set_status] ?? ["off", r.project_change_set_status]
    : r.run_status === "completed" ? ["off", "No change"] : ["bad", "Failed"];
  return <Tag cls={cls}>{text}</Tag>;
};

/** One model's records, each entity's subject areas, and the helpers the pages use. */
function useModel(ctx: Ctx, m: M, version: number) {
  const entities = useRecords(ctx, `${m}_entity`, version);
  const attributes = useRecords(ctx, `${m}_attribute`, version);
  const sources = useRecords(ctx, `${m}_entity_source`, version);
  const attrSources = useRecords(ctx, `${m}_attribute_source`, version);
  const links = useRecords(ctx, `${m}_link`, version).filter((l) => l.is_active);
  const areas = useRecords(ctx, "subject_area", version);
  const members = useRecords(ctx, "subject_area_table", version).filter((t) => t.is_active);
  const silverSources = useRecords(ctx, "operational_entity_source", version);
  const scope = useScope(ctx, version);
  const name = (r: Row, prefix = "") => `${r[`${prefix}${m}_entity_schema_name`]}.${r[`${prefix}${m}_entity_name`]}`;
  const silverName = (r: Row) => `${r.operational_entity_schema_name}.${r.operational_entity_name}`;
  const silverTables = (key: string) => silverSources.filter((s) => s.is_active && silverName(s) === key).map(tableKey);
  // A Silver entity is in the areas of its source tables; a Gold entity in the areas of its Silver sources.
  const tablesOf = (e: Row) => m === "operational"
    ? sources.filter((s) => s.is_active && name(s) === name(e)).map(tableKey)
    : sources.filter((s) => s.is_active && name(s) === name(e)).flatMap((s) => silverTables(silverName(s)));
  const areasOf = (e: Row) => { const t = new Set(tablesOf(e)); return [...new Set(members.filter((x) => t.has(tableKey(x))).map((x) => String(x.subject_area_name)))]; };
  const attrsOf = (e: Row) => attributes.filter((a) => name(a) === name(e)).sort((x, y) => Number(x[`${m}_attribute_ordinal_position`]) - Number(y[`${m}_attribute_ordinal_position`]));
  const role = (a: Row) => {
    const link = links.find((l) => name(l) === name(a) && l[`${m}_attribute_name`] === a[`${m}_attribute_name`]);
    return a.is_surrogate_key ? LAYER[m].key : a.is_natural_key ? "Natural key" : link ? `Links to ${link[`parent_${m}_entity_name`]}` : "";
  };
  const attrCols: Col<Row>[] = [
    { key: `${m}_attribute_name`, label: "Attribute", mono: true },
    { key: `${m}_attribute_data_type`, label: "Data type", mono: true },
    { key: "is_nullable", label: "Nullable", show: (a) => (a.is_nullable ? "Yes" : "No") },
    { key: "role", label: "Role", show: (a) => role(a) || <Nil /> },
  ];
  return { m, entities, sources, attrSources, links, areas, members, scope, name, areasOf, attrsOf, attrCols };
}
type Model = ReturnType<typeof useModel>;

export function modelView(m: M) {
  return function ModelView({ ctx, detail, version, bar }: ViewProps) {
    const model = useModel(ctx, m, version);
    const { entities, links, areas, members, name, areasOf, attrsOf, attrCols } = model;
    const [editing, setEditing] = useState<Row | null>(null);
    const L = LAYER[m];
    const why = whyNoChange(ctx);
    const e = detail ? entities.find((x) => name(x) === detail) : undefined;
    const [page, area, focus] = (detail ?? "").split("|");
    const diagram = m === "operational" && page === "diagram";
    const lastBuild = (a: Row) => ctx.runs.find((r) => r.project_workflow === m && r.subject_area_name === a.subject_area_name);
    const order = (e: Row) => e[`${m}_entity_dependency_order`];
    function loadOrder() {
      api<{ change_set_id: number | null; loop: string[] }>("POST", `/api/projects/${ctx.projectId}/load-order/${m}`)
        .then((r) => {
          const loop = r.loop.length ? ` These link to each other in a loop, so they load last, by name: ${r.loop.join(", ")}.` : "";
          if (!r.change_set_id) return ctx.tell(`Every load order already follows the links, so there is no draft to make.${loop}`);
          if (loop) ctx.tell(loop.trim());
          ctx.openDraft(r.change_set_id);
        })
        .catch(ctx.showError);
    }
    const areaSheet: Sheet<Row> = {
      title: "Subject Areas", one: "area", many: "areas", rows: areas, id: (a) => String(a.subject_area_name), nameKey: "subject_area_name",
      find: (a) => String(a.subject_area_name), link: (a) => `#/step/subject-areas/${encodeURIComponent(String(a.subject_area_name))}`, none: "No subject areas yet.",
      cols: [
        { key: "subject_area_name", label: "Subject area" },
        { key: "n", label: "Tables", num: true, show: (a) => num(members.filter((t) => t.subject_area_name === a.subject_area_name).length) },
        { key: "e", label: `${L.name} entities`, num: true, show: (a) => num(entities.filter((e) => areasOf(e).includes(String(a.subject_area_name))).length) },
        { key: "build", label: "Last build", show: (a) => buildTag(lastBuild(a)) },
        { key: "run", label: "Run", pri: 2, show: (a) => { const r = lastBuild(a); return r ? <a className="lnk" href={`#/run/${r.run_id}`}>Run {r.run_id}</a> : <Nil />; } },
        { key: "when", label: "When", dim: true, pri: 3, show: (a) => when(lastBuild(a)?.started_time ?? null) || <Nil /> },
      ],
    };
    const entitySheet: Sheet<Row> = {
      title: "Entities", one: "entity", many: "entities", id: (e) => name(e), nameKey: `${m}_entity_name`,
      rows: [...entities].sort((a, b) => Number(order(a) ?? 1e9) - Number(order(b) ?? 1e9) || name(a).localeCompare(name(b))),
      find: (e) => `${e[`${m}_entity_name`]} ${e[`${m}_entity_definition`] ?? ""}`,
      cols: [
        { key: `${m}_entity_schema_name`, label: "Schema", mono: true, dim: true, pri: 2 },
        { key: `${m}_entity_name`, label: "Entity name", mono: true },
        { key: "type", label: "Type", pri: 2, show: (e) => say(typeOf(m, e)) },
        { key: `${m}_entity_dependency_order`, label: "Load order", num: true, show: (e) => (order(e) == null ? <Nil /> : num(Number(order(e)))) },
        { key: "is_active", label: "Status", show: (e) => <ActTag on={e.is_active} /> },
        { key: "is_locked", label: "Lock", show: (e) => <LockWord on={e.is_locked} /> },
        { key: "updated_time", label: "Updated", dim: true, pri: 2, show: (e) => latest([e, ...attrsOf(e)]) },
      ],
      filters: [
        { key: "area", label: "Subject area", all: "All subject areas", options: areas.map((a) => [String(a.subject_area_name), String(a.subject_area_name)]), test: (e, v) => areasOf(e).includes(v) },
        { key: "is_active", label: "Status", all: "All statuses", options: [["true", "Active"], ["false", "Inactive"]] },
        { key: "is_locked", label: "Lock", all: "All lock states", options: [["true", "Locked"], ["false", "Open"]] },
      ],
      none: `No ${L.name} entities yet. Run the ${L.name} model for a subject area.`,
      pick: recordActs(ctx, `${m}_entity`, (n) => pl(n, `${L.name} entity`, `${L.name} entities`)),
      quick: {
        where: (e) => `${L.name} model · ${e[`${m}_entity_schema_name`]}`, name: (e) => String(e[`${m}_entity_name`]), mono: true, sub: (e) => <Lead r={e} />,
        body: (e) => (
          <div className="qvb">
            <QvText text={e[`${m}_entity_definition`]} />
            <Props pairs={[["Type", say(typeOf(m, e))], ["Grain", e[`${m}_entity_grain`] as string], ["Load order", order(e) as number]]} />
            <QvList title="Attributes" n={attrsOf(e).length} cols={attrCols} rows={attrsOf(e)} />
          </div>
        ),
        open: (e) => `#/step/${L.page}/${name(e)}`,
      },
    };
    const linkSheet: Sheet<Row> = {
      title: "Links", one: "link", many: "links", rows: links, id: (l) => `${name(l)}.${l[`${m}_attribute_name`]}`, nameKey: "child", none: "No links yet.",
      find: (l) => `${l[`${m}_entity_name`]} ${l[`${m}_attribute_name`]} ${l[`parent_${m}_entity_name`]}`, link: (l) => `#/step/${L.page}/${name(l)}`,
      cols: [
        { key: "child", label: "Child entity", mono: true, show: (l) => String(l[`${m}_entity_name`]) },
        { key: `${m}_attribute_name`, label: "Foreign-key attribute", mono: true },
        { key: "parent", label: "Parent entity", mono: true, show: (l) => String(l[`parent_${m}_entity_name`]) },
        { key: "is_active", label: "Status", show: (l) => <ActTag on={l.is_active} /> },
      ],
    };
    return (
      <>
        <div hidden={!!e || diagram}>
          <ListPage title={`${L.name} model`} refresh={bar.refresh} banner={bar.drafts} tabs={{ areas: areaSheet, entities: entitySheet, links: linkSheet }}
                    actions={<>
                      {m === "operational" && <a className="btn2" href={diagramLink()}><Icon name="flow" /><span>Diagram</span></a>}
                      {bar.activity}<Menu label="More" items={[["Update load order", loadOrder, "Works out each entity’s load order from its links: parents load first.", why]]} />{bar.run}
                    </>} />
        </div>
        {diagram && <SilverDiagram ctx={ctx} area={area} focus={focus} version={version} bar={bar} />}
        {e && <EntityPage ctx={ctx} entity={e} model={model} banner={bar.drafts} onEdit={() => setEditing(e)} />}
        {editing && <EntityDialog ctx={ctx} m={m} entity={editing} onClose={() => setEditing(null)} />}
      </>
    );
  };
}

function EntityPage({ ctx, entity: e, model, banner, onEdit }: { ctx: Ctx; entity: Row; model: Model; banner: ReactNode; onEdit: () => void }) {
  const { m, name, areasOf, attrsOf, attrCols, sources, attrSources, links, scope } = model;
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [picks, setPicks] = useState<Set<string>>(new Set());
  const L = LAYER[m];
  const op = m === "operational";
  const attrs = attrsOf(e);
  const attrKey = (a: Row) => String(a[`${m}_attribute_name`]);
  const chosen = attrs.filter((a) => picks.has(attrKey(a)));
  const acts = recordActs(ctx, `${m}_attribute`, (n) => `${pl(n, `attribute`)} of ${e[`${m}_entity_name`]}`);
  const mine = sources.filter((s) => name(s) === name(e));
  const myLinks = links.filter((l) => name(l) === name(e));
  const sourceKey = (s: Row) => (op ? tableKey(s) : `${s.operational_entity_schema_name}.${s.operational_entity_name}`);
  const colsOf = (s: Row) => attrSources.filter((a) => name(a) === name(e) && (op ? tableKey(a) === tableKey(s)
    : `${a.operational_entity_schema_name}.${a.operational_entity_name}` === sourceKey(s)));
  const audit = (ctx.project?.project_config?.[`${m}_audit_columns`] as { name: string }[] | null)?.map((c) => c.name).join(", ");
  const act = (label: string, change: Row) => () => makeDraft(ctx, `${m}_entity`, [{ ...e, ...change }], `${label} ${e[`${m}_entity_name`]}`);
  const why = lockedWhy(ctx, e);
  return (
    <div className="doc full">
      <Back to={`#/step/${L.page}`} label={`${L.name} model`} />
      <Head eyebrow={`${L.name} model · ${e[`${m}_entity_schema_name`]}`} title={String(e[`${m}_entity_name`])}
            tags={<><Lead r={e} /><Tag cls="off">{say(typeOf(m, e))}</Tag></>}
            actions={<>
              {op && areasOf(e).length > 0 && <a className="btn2" href={diagramLink(areasOf(e)[0], name(e))}><Icon name="flow" /><span>Lineage</span></a>}
              <Menu label="More" items={[
                e.is_locked ? ["Unlock", act("Unlock", { is_locked: false }), undefined, whyNoChange(ctx)] : ["Lock", act("Lock", { is_locked: true }), undefined, whyNoChange(ctx)],
                e.is_active ? ["Deactivate", act("Deactivate", { is_active: false }), undefined, why] : ["Activate", act("Activate", { is_active: true }), undefined, why],
              ]} />
              <button className="btn2" type="button" disabled={!!why} title={why} onClick={onEdit}><Icon name="pen" /><span>Edit definition</span></button>
            </>} />
      {banner}
      <Sec title="Entity definition" />
      <Props pairs={[["Definition", e[`${m}_entity_definition`] as string], ["Grain", e[`${m}_entity_grain`] as string], ["Load order", e[`${m}_entity_dependency_order`] as number],
        ["Subject area", !areasOf(e).length ? "" : areasOf(e).map((a, i) => <Fragment key={a}>{i > 0 && ", "}<a className="lnk" href={`#/step/subject-areas/${encodeURIComponent(a)}`}>{a}</a></Fragment>)]]} />
      <Sec title="Attributes" n={attrs.length} />
      {chosen.length > 0 && <SelBar acts={acts} rows={chosen} onClear={() => setPicks(new Set())} />}
      <Table label="Attributes" rows={attrs} id={attrKey} pick={{ on: picks, of: attrs.map(attrKey), set: setPicks }} cols={[
        ...attrCols,
        { key: "is_active", label: "Status", show: (a) => <ActTag on={a.is_active} /> },
        { key: "is_locked", label: "Lock", show: (a) => <LockWord on={a.is_locked} /> },
      ]} />
      <p className="quiet sm">{audit ? `Python adds the audit columns after these, in this order: ${audit}.` : "Python adds the default audit columns after these."} They are set in Settings.</p>
      <Sec title="Entity sources" n={pl(mine.length, op ? "table in scope" : "Silver entity", op ? "tables in scope" : "Silver entities")} />
      <div className="tw">
        <table className="tbl" aria-label="Entity sources">
          <thead><tr><th>System</th><th>Schema</th><th>{op ? "Table" : "Silver entity"}</th><th>Driving source</th><th>Note for mapping</th><th>Status</th><th>Details</th></tr></thead>
          <tbody>
            {mine.map((s) => {
              const k = sourceKey(s);
              const cols = colsOf(s);
              const open = opened.has(k);
              const from = String(op ? s.object_name : s.operational_entity_name);
              return (
                <Fragment key={k}>
                  <tr>
                    <td>{op ? scope.find((t) => tableKey(t) === k)?.source_system_code : <Nil />}</td>
                    <td className="mono dim">{String(op ? s.object_schema : s.operational_entity_schema_name)}</td>
                    <th scope="row" className="mono">{from}</th>
                    <td>{s.is_driving_source ? <Tag cls="ok">Driving</Tag> : <span className="dim">Joined</span>}</td>
                    <td className="wrap">{s[`${m}_entity_source_note`] ? String(s[`${m}_entity_source_note`]) : <Nil />}</td>
                    <td><ActTag on={s.is_active} /></td>
                    <td>
                      <button className="btn2 ghost sm" type="button" aria-expanded={open}
                              onClick={() => setOpened((now) => { const next = new Set(now); if (open) next.delete(k); else next.add(k); return next; })}>{pl(cols.length, "column")}</button>
                    </td>
                  </tr>
                  {open && (
                    <tr className="subr">
                      <td colSpan={7}>
                        <ul className="asrc">
                          {cols.map((a) => (
                            <li key={attrKey(a) + String(op ? a.attribute_name : a.operational_attribute_name)}>
                              <code>{from}.{String(op ? a.attribute_name : a.operational_attribute_name)}</code><i aria-hidden="true">→</i><code>{attrKey(a)}</code>
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <Sec title="Links" n={`${myLinks.length} to a parent`} />
      {myLinks.length ? (
        <Table label="Links" rows={myLinks} nameKey="parent" link={(l) => `#/step/${L.page}/${name(l, "parent_")}`} cols={[
          { key: `${m}_attribute_name`, label: "Foreign-key attribute", mono: true },
          { key: "parent", label: "Parent entity", mono: true, show: (l) => String(l[`parent_${m}_entity_name`]) },
        ]} />
      ) : <Empty text="This entity points at no parent." />}
    </div>
  );
}

// Edit definition: the entity's type, load order, definition and Grain. Attributes, sources and links are changed by
// a Run or from VS Code.
function EntityDialog({ ctx, m, entity: e, onClose }: { ctx: Ctx; m: M; entity: Row; onClose: () => void }) {
  const [types, setTypes] = useState<[string, string][]>(m === "dimensional" ? [["dimension", "Dimension"], ["fact", "Fact"]] : []);
  useEffect(() => {
    if (m === "operational") api<Row[]>("GET", `/api/tenants/${ctx.tenant.tenant_id}/metadata/reference/Operational%20Entity%20Types`)
      .then((r) => setTypes(r.map((t) => [String(t.operational_entity_type_code), String(t.operational_entity_type_name)]))).catch(ctx.showError);
  }, []);
  if (!types.length) return null;
  return (
    <EditDialog ctx={ctx} eyebrow={`${LAYER[m].name} model · ${e[`${m}_entity_schema_name`]}`} title="Edit definition" part={`${m}_entity`} record={e}
                draftTitle={() => `Edit ${e[`${m}_entity_name`]}`} onClose={onClose}
                fields={[{ name: m === "operational" ? "operational_entity_type_code" : "dimensional_entity_type", label: "Type", type: "select", options: types },
                  { name: `${m}_entity_dependency_order`, label: "Load order", type: "number" },
                  { name: `${m}_entity_definition`, label: "Definition", type: "area", required: true, wide: true },
                  { name: `${m}_entity_grain`, label: "Grain", type: "area", wide: true }]} />
  );
}
