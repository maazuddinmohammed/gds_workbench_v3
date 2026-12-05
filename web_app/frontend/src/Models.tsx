// The Silver Model and Gold Model pages and an entity's page, as the prototype draws them: the model three ways (by
// subject area, as entities, as links), a quick view, the bulk bar and More; then one entity with its definition,
// attributes and their roles, its entity sources with their attribute sources, and its links.

import { Fragment, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import { makeDraft } from "./Edit";
import { tableKey, useRecords, useScope } from "./Records";
import type { Row } from "./Records";
import {
  ActiveBadge, Check, CheckAll, Commandbar, DetailHead, EditDialog, FilterClear, FilterInput, FilterSelect, FilterToggle, Ledger,
  LockBadge, lockWord, onOff, QuickButton, QuickView, QvDef, QvFacts, QvList, SelectionBar, Tabs, toggled,
} from "./proto";
import type { ViewProps } from "./StepPage";
import { brk, latest, whyNoChange } from "./ui";

type M = "operational" | "dimensional";
const LAYER = { operational: { name: "Silver", page: "op-model", key: "Silver key" }, dimensional: { name: "Gold", page: "dim-model", key: "Gold key" } };
const DOWN = <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m7 10 5 5 5-5" /></svg>;
const CHECK = <svg viewBox="0 0 16 16"><path d="m4 8 2.5 2.5L12 5" /></svg>;
const typeOf = (m: M, e: Row) => String(m === "operational" ? e.operational_entity_type_code : e.dimensional_entity_type);
const Endpoint = ({ a, b }: { a: string; b: string }) => <span className="endpoint-cell"><strong>{a}</strong><span>{b}</span></span>;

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
    return a.is_surrogate_key ? LAYER[m].key : a.is_natural_key ? "Natural key" : link ? `Link to ${link[`parent_${m}_entity_name`]}` : "";
  };
  return { m, entities, attributes, sources, attrSources, links, areas, members, scope, name, areasOf, attrsOf, role };
}

const RoleChip = ({ role }: { role: string }) =>
  !role ? <>—</> : <span className={`atlas-chip${role === "Natural key" ? " is-key" : ""}`}>{role}</span>;

export function modelView(m: M) {
  return function ModelView({ ctx, detail, version, bar }: ViewProps) {
    const model = useModel(ctx, m, version);
    const { entities, links, areas, members, name, areasOf, attrsOf, role, sources } = model;
    const [tab, setTab] = useState<"areas" | "entities" | "links">("entities");
    const [filters, setFilters] = useState(false);
    const [f, setF] = useState({ name: "", area: "", status: "Active", lock: "" });
    const [picked, setPicked] = useState<Set<string>>(new Set());
    const [quick, setQuick] = useState<string | null>(null);
    const L = LAYER[m];
    if (detail) {
      const e = entities.find((x) => name(x) === detail);
      return e ? <EntityPage ctx={ctx} entity={e} model={model} /> : null;
    }
    const list = entities.filter((e) => String(e[`${m}_entity_name`]).toLowerCase().startsWith(f.name.toLowerCase())
      && (!f.area || areasOf(e).includes(f.area)) && (f.status === "All" || onOff(e.is_active) === f.status) && (!f.lock || lockWord(e.is_locked) === f.lock))
      .sort((a, b) => Number(a[`${m}_entity_dependency_order`] ?? 1e9) - Number(b[`${m}_entity_dependency_order`] ?? 1e9) || name(a).localeCompare(name(b)));
    const q = entities.find((e) => name(e) === quick);
    function loadOrder(el: HTMLElement) {
      el.closest("details")?.removeAttribute("open");
      api<{ change_set_id: number | null; loop: string[] }>("POST", `/api/projects/${ctx.projectId}/load-order/${m}`)
        .then((r) => {
          const loop = r.loop.length ? ` These link to each other in a loop, so they load last, by name: ${r.loop.join(", ")}.` : "";
          if (!r.change_set_id) return ctx.tell(`The load order is already up to date.${loop}`);
          ctx.tell(`Load order worked out from the links: parents first, and entities with the same number load at the same time. Review the draft to apply it.${loop}`);
          ctx.openDraft(r.change_set_id);
        })
        .catch(ctx.showError);
    }
    const why = whyNoChange(ctx);
    return (
      <div className="operational-page workflow-command-center">
        <Commandbar title={`${L.name} model`} cls="operational-commandbar"
                    context={<Tabs items={[["areas", "Subject Areas"], ["entities", "Entities", entities.length], ["links", "Links", links.length]]} value={tab} onChange={setTab} />}>
          <FilterToggle open={filters} onClick={() => setFilters(!filters)} count={tab === "entities" ? 1 : 0} />
          {bar.activity}
          <details className="workflow-command-menu">
            <summary className="button button-secondary button-small">More{DOWN}</summary>
            <div className="workflow-command-menu-content">
              <button className="button button-secondary button-small" type="button" disabled={!!why} title={why || "Works the load order out from the links: parents first, and entities that can load at the same time share a number. Makes a draft."}
                      onClick={(e) => loadOrder(e.currentTarget)}>Update load order</button>
            </div>
          </details>
          {bar.refresh}{bar.run}
        </Commandbar>
        {bar.drafts}
        {tab === "entities" && <SelectionBar ctx={ctx} part={`${m}_entity`} rows={entities.filter((e) => picked.has(name(e)))} title={`${L.name} entities`} />}
        <section className="workflow-surface">
          <div className="workflow-filter-panel" hidden={!filters}>
            <form className="workflow-filterbar operational-filterbar operational-entity-filterbar" onSubmit={(e) => e.preventDefault()}>
              <FilterInput label="Entity name starts with" value={f.name} onChange={(v) => setF({ ...f, name: v })} />
              <FilterSelect label="Subject area" value={f.area} options={[["", "All subject areas"], ...areas.map((a): [string, string] => [String(a.subject_area_name), String(a.subject_area_name)])]} onChange={(area) => setF({ ...f, area })} />
              <FilterSelect label="Status" value={f.status} options={[["Active", "Active"], ["Inactive", "Inactive"], ["All", "All statuses"]]} onChange={(status) => setF({ ...f, status })} />
              <FilterSelect label="Lock" value={f.lock} options={[["", "All lock states"], ["Locked", "Locked"], ["Open", "Open"]]} onChange={(lock) => setF({ ...f, lock })} />
              <FilterClear onClear={() => setF({ name: "", area: "", status: "Active", lock: "" })} />
            </form>
          </div>
          {tab === "areas" && (
            <Ledger cols={4} cls="model-subject-area-ledger" empty="No subject areas yet."
                    head={<><th>Subject area</th><th className="is-numeric">Tables</th><th className="is-numeric">{L.name} entities</th><th>Last build</th></>}>
              {areas.map((a) => {
                const n = entities.filter((e) => areasOf(e).includes(String(a.subject_area_name))).length;
                return (
                  <tr key={String(a.subject_area_name)}>
                    <td><Endpoint a={String(a.subject_area_name)} b={String(a.subject_area_definition ?? "")} /></td>
                    <td className="is-numeric">{members.filter((t) => t.subject_area_name === a.subject_area_name).length}</td>
                    <td className="is-numeric">{n}</td>
                    <td><span className={`build-status is-${n ? "complete" : ""}`}><span className="build-status-icon">{n ? CHECK : null}</span><span className="build-status-text">{n ? "Built" : "Not built yet"}</span></span></td>
                  </tr>
                );
              })}
            </Ledger>
          )}
          {tab === "links" && (
            <Ledger cols={4} empty="No links yet." head={<><th>Child entity</th><th>Foreign-key attribute</th><th>Parent entity</th><th>Status</th></>}>
              {links.map((l) => (
                <tr key={`${name(l)}.${l[`${m}_attribute_name`]}`}>
                  <td><strong>{name(l)}</strong></td><td>{String(l[`${m}_attribute_name`])}</td><td><strong>{name(l, "parent_")}</strong></td><td>{onOff(l.is_active)}</td>
                </tr>
              ))}
            </Ledger>
          )}
          {tab === "entities" && (
            <Ledger cols={8} cls="modeled-entity-ledger" label={`${L.name} entities`} empty={`No ${L.name} entities yet. Run the ${L.name} model for a subject area.`}
                    head={<>
                      <th><CheckAll keys={list.map((e) => name(e))} picked={picked} onSet={setPicked} /></th>
                      <th>Schema</th><th>Entity name</th><th>Load order</th><th>Status</th><th>Lock</th><th>Updated</th><th>Actions</th>
                    </>}>
              {list.map((e) => (
                <tr key={name(e)}>
                  <td><Check on={picked.has(name(e))} onChange={() => setPicked(toggled(picked, name(e)))} /></td>
                  <td>{String(e[`${m}_entity_schema_name`])}</td>
                  <td><a className="text-action" href={`#/step/${L.page}/${name(e)}`}><Endpoint a={String(e[`${m}_entity_name`])} b={typeOf(m, e)} /></a></td>
                  <td>{String(e[`${m}_entity_dependency_order`] ?? "—")}</td>
                  <td>{onOff(e.is_active)}</td>
                  <td>{lockWord(e.is_locked)}</td>
                  <td>{latest([e, ...attrsOf(e)])}</td>
                  <td><QuickButton open={quick === name(e)} label={String(e[`${m}_entity_name`])} onClick={() => setQuick(quick === name(e) ? null : name(e))} /></td>
                </tr>
              ))}
            </Ledger>
          )}
        </section>
        {q && (
          <QuickView title={String(q[`${m}_entity_name`])} sub={`${q[`${m}_entity_schema_name`]} · ${typeOf(m, q)}`} href={`#/step/${L.page}/${name(q)}`} onClose={() => setQuick(null)}>
            <QvDef text={q[`${m}_entity_definition`]} />
            <QvFacts pairs={[["Grain", String(q[`${m}_entity_grain`] ?? "—")],
              ["Natural key", attrsOf(q).filter((a) => a.is_natural_key).map((a) => String(a[`${m}_attribute_name`])).join(", ") || "—"],
              ["Subject areas", areasOf(q).join(", ") || "None"],
              ["Sources", sources.filter((s) => s.is_active && name(s) === name(q)).map((s) => (m === "operational" ? tableKey(s) : `${s.operational_entity_name}`)).join(", ") || "None"]]} />
            <QvList title="Attributes" count={attrsOf(q).length} head={["Attribute", "Data type", "Nullable", "Role"]}
                    rows={attrsOf(q).map((a) => [String(a[`${m}_attribute_name`]), String(a[`${m}_attribute_data_type`]), a.is_nullable ? "Yes" : "No", role(a) || "—"])} />
          </QuickView>
        )}
      </div>
    );
  };
}

function EntityPage({ ctx, entity: e, model }: { ctx: Ctx; entity: Row; model: ReturnType<typeof useModel> }) {
  const { m, name, areasOf, attrsOf, role, sources, attrSources, links, scope, entities } = model;
  const [editing, setEditing] = useState(false);
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const L = LAYER[m];
  const why = e.is_locked ? "This entity is locked. Unlock it first." : whyNoChange(ctx);
  const system = new Map(scope.map((t) => [tableKey(t), t.source_system_code]));
  const attrs = attrsOf(e);
  const mySources = sources.filter((s) => name(s) === name(e));
  const myLinks = links.filter((l) => name(l) === name(e));
  const sourceKey = (s: Row) => (m === "operational" ? tableKey(s) : `${s.operational_entity_schema_name}.${s.operational_entity_name}`);
  const colsOf = (s: Row) => attrSources.filter((a) => name(a) === name(e) && (m === "operational" ? tableKey(a) === tableKey(s)
    : `${a.operational_entity_schema_name}.${a.operational_entity_name}` === sourceKey(s)));
  const act = (label: string, change: Row) => (
    <button className="button button-secondary button-small" type="button" disabled={!!whyNoChange(ctx)}
            onClick={() => makeDraft(ctx, `${m}_entity`, [{ ...e, ...change }], `${label} ${name(e)}`)}>{label}</button>
  );
  const types = [...new Set([typeOf(m, e), ...entities.map((x) => typeOf(m, x))])];
  const typeField = m === "operational" ? "operational_entity_type_code" : "dimensional_entity_type";
  return (
    <article className="workflow-detail-page operational-detail-page modeled-detail-page">
      <DetailHead back={`#/step/${L.page}`} label={`${L.name} Model`} title={name(e)}
                  badges={<><ActiveBadge active={e.is_active} /><LockBadge locked={e.is_locked} /></>}>
        <div className="project-detail-tools">
          <div className="workflow-command-actions">
            <button className="button button-secondary button-small" type="button" disabled={!!why} title={why} onClick={() => setEditing(true)}>Edit definition</button>
            <details className="workflow-command-menu">
              <summary className="button button-secondary button-small">More{DOWN}</summary>
              <div className="workflow-command-menu-content">
                {e.is_locked ? act("Unlock", { is_locked: false }) : act("Lock", { is_locked: true })}
                {e.is_active ? act("Deactivate", { is_active: false }) : act("Activate", { is_active: true })}
              </div>
            </details>
          </div>
        </div>
      </DetailHead>
      <section className="detail-section detail-primary">
        <header><h2>Entity definition</h2></header>
        <dl className="modeled-detail-fields">
          <div className="is-definition"><dt>Definition</dt><dd>{String(e[`${m}_entity_definition`] ?? "—")}</dd></div>
          <div><dt>Grain</dt><dd>{String(e[`${m}_entity_grain`] ?? "—")}</dd></div>
          <div><dt>Type</dt><dd>{typeOf(m, e)}</dd></div>
          <div><dt>Natural key</dt><dd>{attrs.filter((a) => a.is_natural_key).map((a) => String(a[`${m}_attribute_name`])).join(", ") || "—"}</dd></div>
          <div><dt>Load order</dt><dd>{String(e[`${m}_entity_dependency_order`] ?? "—")}</dd></div>
          <div><dt>Updated</dt><dd>{latest([e, ...attrs])}</dd></div>
          <div><dt>Subject areas</dt><dd><ul className="entity-subject-areas">
            {areasOf(e).map((a) => <li key={a}><a href={`#/step/subject-areas/${encodeURIComponent(a)}`} className="subject-area-tag">{a}</a></li>)}
          </ul></dd></div>
        </dl>
      </section>
      <section className="detail-section">
        <header><h2>Attributes</h2><span>{attrs.length}</span></header>
        <Ledger cols={6} cls="entity-detail-attributes" head={<><th>Attribute</th><th>Data type</th><th>Nullable</th><th>Role</th><th>Status</th><th>Lock</th></>}>
          {attrs.map((a) => (
            <tr key={String(a[`${m}_attribute_name`])}>
              <td><strong>{brk(a[`${m}_attribute_name`])}</strong></td><td>{String(a[`${m}_attribute_data_type`])}</td>
              <td>{a.is_nullable ? "Yes" : "No"}</td><td><RoleChip role={role(a)} /></td><td>{onOff(a.is_active)}</td><td>{lockWord(a.is_locked)}</td>
            </tr>
          ))}
        </Ledger>
      </section>
      <section className="detail-section modeled-source-mappings">
        <header><h2>Entity sources</h2><span>{mySources.length} {m === "operational" ? "tables in scope" : "Silver entities"}</span></header>
        <Ledger cols={7} empty="No source yet." head={<><th>System</th><th>Schema</th><th>{m === "operational" ? "Table" : "Silver entity"}</th><th>Driving source</th><th>Note for mapping</th><th>Status</th><th>Details</th></>}>
          {mySources.map((s) => {
            const open = opened.has(sourceKey(s));
            return (
              <Fragment key={sourceKey(s)}>
                <tr>
                  <td>{m === "operational" ? system.get(tableKey(s)) : "—"}</td>
                  <td>{String(m === "operational" ? s.object_schema : s.operational_entity_schema_name)}</td>
                  <td><strong>{brk(m === "operational" ? s.object_name : s.operational_entity_name)}</strong></td>
                  <td>{s.is_driving_source ? <span className="atlas-chip">Driving</span> : "—"}</td>
                  <td className="modeled-source-rationale">{String(s[`${m}_entity_source_note`] ?? "—")}</td>
                  <td>{onOff(s.is_active)}</td>
                  <td><button className="text-action" type="button" aria-expanded={open} onClick={() => setOpened(toggled(opened, sourceKey(s)))}>
                    {open ? "Hide" : "Show"} attribute sources ({colsOf(s).length})</button></td>
                </tr>
                {open && (
                  <tr className="modeled-source-attributes">
                    <td colSpan={7}>
                      <table>
                        <thead><tr><th>{m === "operational" ? "Source column" : "Silver attribute"}</th><th>{L.name} attribute</th></tr></thead>
                        <tbody>
                          {colsOf(s).map((a) => (
                            <tr key={String(a[`${m}_attribute_name`])}>
                              <td>{brk(m === "operational" ? a.attribute_name : a.operational_attribute_name)}</td>
                              <td><strong>{brk(a[`${m}_attribute_name`])}</strong></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </Ledger>
      </section>
      <section className="detail-section">
        <header><h2>Links</h2><span>{myLinks.length} to a parent</span></header>
        <Ledger cols={3} empty="This entity points at no parent." head={<><th>Foreign-key attribute</th><th>Parent entity</th><th /></>}>
          {myLinks.map((l) => (
            <tr key={String(l[`${m}_attribute_name`])}>
              <td><strong>{String(l[`${m}_attribute_name`])}</strong></td><td>{name(l, "parent_")}</td>
              <td><a className="text-action" href={`#/step/${L.page}/${name(l, "parent_")}`}>Show parent</a></td>
            </tr>
          ))}
        </Ledger>
      </section>
      {editing && (
        <EditDialog ctx={ctx} small={`${L.name} model · entity`} title={`Edit ${name(e)}`} part={`${m}_entity`} record={e} onClose={() => setEditing(false)}
                    hint={`Attributes, sources and links are changed by a Run or from VS Code. Python adds the ${L.key} and the audit columns.`}
                    draftTitle={`Edit ${name(e)}`}
                    fields={[{ name: `${m}_entity_definition`, label: "Definition", type: "area" }, { name: `${m}_entity_grain`, label: "Grain", type: "text" },
                      { name: typeField, label: "Type", type: "select", options: types }]} />
      )}
    </article>
  );
}
