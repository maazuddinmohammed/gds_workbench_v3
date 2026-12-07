// The Silver diagram, as the prototype draws it (its lineage.js): one subject area's operational model as a picture.
// Lineage shows the tables in scope that feed the area's Silver entities, then the Gold entities that read them, left
// to right; a solid line is a driving source, a dashed one a joined source. Links shows the same Silver entities by
// load order, parents first, each foreign key drawn to its parent; a parent from another area is faded, with its keys
// only. Tables shows one box per table or entity; Columns lists the columns and attributes, so a line runs from each
// column to each attribute it feeds. Point at a box or a row to light where it comes from and what reads it; click it
// to keep it lit and read the same in words at the side, with each system's mapping line. modelGraph.ts works out the
// picture; this page lays it out and draws each line from where its two ends land. An entity's page opens it on that
// entity, with its columns: #/step/op-model/diagram|<subject area>|<schema.entity>.

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Ctx } from "./App";
import { Icon } from "./icons";
import { Back, Empty, Lead, pl, Props, QvText, say, Tag, yn, ZoneTag } from "./List";
import { tableKey, useRecords, useScope } from "./Records";
import type { Row } from "./Records";
import type { Bar } from "./StepPage";
import { areaBoxes, boxOf, graphOf, lineage, links, readersOf, trace } from "./modelGraph";
import type { Box, Edge, Graph, Item, Layer, Node } from "./modelGraph";

const HEAD: Record<Layer, ReactNode> = { T: "Tables in scope", S: <><span className="tag slv">Silver</span>Entities</>, G: <><span className="tag gld">Gold</span>Entities</> };
const LANE: Record<Layer, string> = { T: "Tables in scope", S: "Silver entities", G: "Gold entities" };
const order = (o: number | null | undefined) => (o == null ? "No load order" : `Load order ${o}`);
export const diagramLink = (area?: string, entity?: string) => `#/step/op-model/${encodeURIComponent(["diagram", area, entity].filter(Boolean).join("|"))}`;
const nameOf = (id: string) => id.slice(id.indexOf(".") + 1); // a box's name without its schema
const LAYER_NAME: Record<Layer, string> = { T: "Table", S: "Silver", G: "Gold" };

function Seg<V extends string>({ label, value, options, onChange }: { label: string; value: V; options: [V, string][]; onChange: (v: V) => void }) {
  return (
    <fieldset className="seg">
      <legend className="vh">{label}</legend>
      <span>{options.map(([v, text]) => <label key={v}><input type="radio" name={label} value={v} checked={v === value} onChange={() => onChange(v)} /><span>{text}</span></label>)}</span>
    </fieldset>
  );
}

/** A curve from the right edge of one end to the left edge of the other; two ends in one lane curve round its right side. */
function drawLines(canvas: HTMLElement, edges: Edge[]) {
  const o = canvas.getBoundingClientRect();
  const at = new Map([...canvas.querySelectorAll<HTMLElement>("[data-n]")].map((el) => [el.dataset.n!, el.getBoundingClientRect()]));
  canvas.querySelectorAll(".dgs path").forEach((p, i) => {
    const a = at.get(edges[i].from), b = at.get(edges[i].to);
    if (!a || !b) return p.removeAttribute("d");
    const y1 = a.top + a.height / 2 - o.top, y2 = b.top + b.height / 2 - o.top;
    let x1, x2, c1, c2;
    if (Math.abs(a.left - b.left) < 8) { x1 = a.right - o.left; x2 = b.right - o.left; c1 = x1 + 24; c2 = x2 + 24; }
    else if (a.left < b.left) { x1 = a.right - o.left; x2 = b.left - o.left; c1 = c2 = (x1 + x2) / 2; }
    else { x1 = a.left - o.left; x2 = b.right - o.left; c1 = c2 = (x1 + x2) / 2; }
    p.setAttribute("d", `M${x1} ${y1}C${c1} ${y1} ${c2} ${y2} ${x2} ${y2}`);
  });
}

/** The side panel: what is picked, in words. A name that is also on the diagram picks it there. */
function Panel({ ctx, graph, readers, id, out, drawn, maps, lines, pick }: {
  ctx: Ctx; graph: Graph; readers: Map<string, string[]>; id: string; out: string; drawn: Set<string>; maps: Row[]; lines: Row[]; pick: (id: string | null) => void;
}) {
  const n = graph.get(boxOf(id))!;
  const part = id.slice(n.id.length + 1); // a column's or attribute's name, or "" for a box
  const a = n.items.find((x) => x.name === part);
  const entity = `${n.schema}.${n.name}`;
  const label = (x: string) => `${graph.get(boxOf(x))?.name}${x.slice(boxOf(x).length).replace("|", ".")}`; // KNA1, or KNA1.KUNNR for a row
  const pk = (x: string) => (drawn.has(x) ? <button type="button" className="dgp" onClick={() => pick(x)}><code>{label(x)}</code></button> : <code>{label(x)}</code>);
  const list = (items: ReactNode[], none = "") => (items.length ? <ul className="dgi">{items}</ul> : <p className="quiet">{none}</p>);
  const h3 = (title: string, count: number) => <h3>{title}<small>{count}</small></h3>;
  const system = (x: string) => graph.get(boxOf(x))?.table?.source_system_code;
  const how = (f: Node["from"][number]) => <>{f.driving ? <Tag cls="ok">Driving</Tag> : <span className="dim">Joined</span>}{f.note && <p>{f.note}</p>}</>;
  const t = n.table;
  const catalog = t && t.source_tenant_code === ctx.tenant.tenant_code // the catalog holds the tenant's own tables only
    ? `#/metadata/table/${encodeURIComponent(`${t.connection_code}/${t.object_schema}/${t.object_name}`)}` : undefined;
  const page = `#/step/${n.layer === "S" ? "op-model" : "dim-model"}/${entity}`;
  const role = (x: Item) => (x.key === "SK" ? `${LAYER_NAME[n.layer]} key` : x.key === "NK" ? "Natural key" : x.parent ? `Links to ${nameOf(x.parent)}` : "");
  const away = out && <Tag cls="off">{say(out)}</Tag>;
  let where: string, open: string | undefined, sub: ReactNode = null, body: ReactNode;
  if (n.layer === "T" && !part) {
    const used = [...readers.keys()].filter((k) => k.startsWith(`${n.id}|`)).length;
    const feeds = readers.get(n.id) ?? [];
    [where, open, sub] = [`${t ? t.source_system_code : "Not in scope"} · ${n.schema}`, catalog, <>{t && <ZoneTag zone={t.zone_code} />}{away}</>];
    body = <>
      <QvText text={n.def} />
      <Props pairs={[["Connection", t?.connection_code, true], ["Columns used", t ? `${used} of ${t.column_count}` : used]]} />
      {h3("Feeds", feeds.length)}
      {list(feeds.map((e) => <li key={e}>{pk(e)}{how(graph.get(e)!.from.find((f) => f.id === n.id)!)}</li>))}
    </>;
  } else if (n.layer === "T") {
    const feeds = readers.get(id) ?? [];
    [where, open] = [`Column · ${t ? `${t.source_system_code} · ` : ""}${n.schema}`, catalog];
    body = <>
      <Props pairs={[["Table", n.name, true]]} />
      {h3("Feeds", feeds.length)}
      {list(feeds.map((x) => <li key={x}>{pk(x)}{(readers.get(x) ?? []).map((g) => <Fragment key={g}><i aria-hidden="true">→</i>{pk(g)}</Fragment>)}</li>), "Nothing in the model reads it.")}
    </>;
  } else if (!a) {
    const gold = n.layer === "S" ? readers.get(n.id) ?? [] : [];
    const parents = n.items.filter((x) => x.parent);
    const kids = [...graph.values()].filter((c) => c.layer === "S" && c.id !== n.id && c.items.some((x) => x.parent === n.id));
    [where, open, sub] = [`${LAYER_NAME[n.layer]} entity · ${n.schema}`, page, <><Lead r={{ is_locked: n.locked }} /><Tag cls="off">{say(n.kind)}</Tag>{away}</>];
    body = <>
      <QvText text={n.def} />
      <Props pairs={[["Grain", n.grain], ["Load order", n.order], ["Attributes", n.items.length]]} />
      {h3("Comes from", n.from.length)}
      {list(n.from.map((f) => <li key={f.id}>{pk(f.id)}{system(f.id) && <span className="dim">{system(f.id)}</span>}{how(f)}</li>))}
      {n.layer === "S" && <>
        {h3("Read by Gold", gold.length)}
        {list(gold.map((g) => <li key={g}>{pk(g)}<span className="dim">{say(graph.get(g)!.kind)}</span></li>), "No Gold entity reads it yet.")}
        {h3("Links to", parents.length)}
        {list(parents.map((x) => <li key={x.id}><code>{x.name}</code><i aria-hidden="true">→</i>{pk(x.parent!)}</li>), "It points at no parent.")}
        {h3("Linked from", kids.length)}
        {list(kids.map((c) => <li key={c.id}>{pk(c.id)}</li>), "No entity points at it.")}
      </>}
    </>;
  } else {
    const mine = maps.filter((m) => `${m.operational_entity_schema_name}.${m.operational_entity_name}` === entity);
    const line = (sys: unknown) => lines.find((l) => l.system_code === sys && l.operational_attribute_name === a.name
      && `${l.operational_entity_schema_name}.${l.operational_entity_name}` === entity)?.operational_attribute_mapping_transformation;
    const gold = readers.get(id) ?? [];
    [where, open] = [`${LAYER_NAME[n.layer]} attribute · ${n.schema}`, page];
    body = <>
      <QvText text={a.def} />
      <Props pairs={[["Role", role(a)], ["Data type", a.type, true], ["Nullable", yn(a.nullable)]]} />
      {h3("Comes from", a.from.length)}
      {list(a.from.map((c) => <li key={c}>{pk(c)}{system(c) && <span className="dim">{system(c)}</span>}</li>), a.key === "SK" ? "No source: the load fills the key." : "No source column.")}
      {n.layer === "S" && <>
        {h3("How each system loads it", mine.length)}
        {list(mine.map((m) => (
          <li key={String(m.system_code)}>
            <b>{String(m.system_code)}</b>
            <a className="lnk" href={`#/step/op-mapping/${encodeURIComponent(`${entity}|${m.system_code}`)}`}>Open mapping</a>
            <p>{String(line(m.system_code) ?? "Not mapped: this system has no source for it.")}</p>
          </li>
        )), a.key === "SK" ? "The load fills the key, so no mapping line." : "No mapping yet.")}
        {h3("Used by Gold", gold.length)}
        {list(gold.map((g) => <li key={g}>{pk(g)}</li>), "No Gold attribute reads it yet.")}
      </>}
    </>;
  }
  return (
    <>
      <div className="qvh">
        <div className="qvt">
          <span className="qvp">{where}</span>
          {open && <a className="btn2" href={open}>Show details</a>}
          <button className="ib" type="button" aria-label="Close" title="Close (Esc)" onClick={() => pick(null)}><Icon name="close" /></button>
        </div>
        <h2 id="dgq-h" className="mono">{label(id)}</h2>
        {sub && <div className="qvs">{sub}</div>}
      </div>
      <div className="qvb">{body}</div>
    </>
  );
}

export function SilverDiagram({ ctx, area, focus, version, bar }: { ctx: Ctx; area?: string; focus?: string; version: number; bar: Bar }) {
  const scope = useScope(ctx, version);
  const areas = useRecords(ctx, "subject_area", version).filter((a) => a.is_active !== false);
  const members = useRecords(ctx, "subject_area_table", version);
  const sEntities = useRecords(ctx, "operational_entity", version);
  const sAttributes = useRecords(ctx, "operational_attribute", version);
  const sSources = useRecords(ctx, "operational_entity_source", version);
  const sAttrSources = useRecords(ctx, "operational_attribute_source", version);
  const sLinks = useRecords(ctx, "operational_link", version);
  const gEntities = useRecords(ctx, "dimensional_entity", version);
  const gAttributes = useRecords(ctx, "dimensional_attribute", version);
  const gSources = useRecords(ctx, "dimensional_entity_source", version);
  const gAttrSources = useRecords(ctx, "dimensional_attribute_source", version);
  const maps = useRecords(ctx, "operational_object_mapping", version).filter((m) => m.is_active);
  const lines = useRecords(ctx, "operational_attribute_mapping", version).filter((l) => l.is_active);
  const [view, setView] = useState<"lineage" | "links">("lineage");
  const [detail, setDetail] = useState<"tables" | "columns">(focus ? "columns" : "tables");
  const [sel, setSel] = useState<string | null>(focus ? `S|${focus}` : null);
  const [point, setPoint] = useState<string | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const reveal = useRef(!!focus); // opened from an entity: kept in view while the records arrive, until a click
  const cols = detail === "columns";
  const far = view === "lineage";

  const graph = useMemo(() => graphOf({
    scope, silver: { entities: sEntities, attributes: sAttributes, sources: sSources, attrSources: sAttrSources, links: sLinks },
    gold: { entities: gEntities, attributes: gAttributes, sources: gSources, attrSources: gAttrSources },
  }), [scope, sEntities, sAttributes, sSources, sAttrSources, sLinks, gEntities, gAttributes, gSources, gAttrSources]);
  const tablesOf = (name: unknown) => members.filter((t) => t.is_active !== false && t.subject_area_name === name).map(tableKey);
  const silverIn = (ids: Set<string>) => [...ids].filter((id) => id[0] === "S").length;
  const a = areas.find((x) => x.subject_area_name === area) ?? areas[0];
  const name = a ? String(a.subject_area_name) : "";
  const readers = useMemo(() => readersOf(graph), [graph]);
  const areaOf = (id: string) => areas.find((x) => { const t = new Set(tablesOf(x.subject_area_name).map((k) => `T|${k}`)); return graph.get(id)!.from.some((f) => t.has(f.id)); });
  const picture = useMemo(() => {
    const { ids, out } = areaBoxes(graph, tablesOf(name));
    if (!silverIn(ids)) return null;
    return far ? lineage(graph, ids, cols, out) : links(graph, ids, cols, (id) => `${areaOf(id)?.subject_area_name ?? "no"} area`);
  }, [graph, members, name, cols, far]);
  const edges = picture?.edges ?? [];
  const boxes = useMemo(() => new Map(picture?.lanes.flatMap((l) => l.boxes.map((b) => [b.node.id, b] as [string, Box])) ?? []), [picture]);
  const rows = useMemo(() => new Map([...boxes].map(([id, b]) => [id, cols ? b.rows.map((r) => r.id) : []])), [boxes, cols]);
  const nodes = new Set([...rows.keys(), ...[...rows.values()].flat()]);
  const picked = sel && (nodes.has(sel) ? sel : nodes.has(boxOf(sel)) ? boxOf(sel) : null); // Columns to Tables keeps the box
  const at = picked ?? (point && nodes.has(point) ? point : null);
  const lit = at ? trace(edges, rows, at, far) : null;
  const moved = useRef(false); // an arrow key moved to another area: its tab takes the focus once drawn

  useEffect(() => {
    setSel(focus ? `S|${focus}` : null);
    reveal.current = !!focus;
    if (moved.current) document.querySelector<HTMLElement>(".dgd .utabs [aria-selected=true]")?.focus();
    moved.current = false;
  }, [name, focus]);
  useEffect(() => { // Escape lets go, unless a pop-up is open
    if (!picked) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) setSel(null); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [picked]);
  useLayoutEffect(() => { // the lines follow the boxes: drawn again whenever the canvas changes size
    const c = canvas.current;
    if (!c) return;
    drawLines(c, edges);
    if (reveal.current && picked) c.querySelector(`[data-n="${CSS.escape(picked)}"]`)?.scrollIntoView({ block: "center" });
    const size = new ResizeObserver(() => drawLines(c, edges));
    size.observe(c);
    return () => size.disconnect();
  }, [picture]);

  const n = (el: EventTarget) => (el as Element).closest?.<HTMLElement>(".dg [data-n]")?.dataset.n ?? null;
  const tabs = (e: React.KeyboardEvent) => { // left and right arrows move between the areas
    const d = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[e.key];
    if (!d || !areas.length) return;
    const i = (areas.indexOf(a) + d + areas.length) % areas.length;
    moved.current = true;
    ctx.go(diagramLink(String(areas[i].subject_area_name)));
  };
  const on = (id: string) => (lit?.has(id) ? " on" : "");
  const row = (r: Item, entity: boolean) => {
    const dim = entity && !r.from.length && r.key !== "SK"; // an attribute with no source column
    return (
      <li key={r.id}>
        <button type="button" data-n={r.id} className={`${dim ? "dim" : ""}${on(r.id)}${r.id === picked ? " sel" : ""}`}
                title={`${r.name}${r.type ? ` · ${r.type}` : ""}${dim ? " · no source column" : ""}`}>
          <code>{r.name}</code>
          {r.key ? <i className="dgk" title={r.key === "SK" ? "Surrogate key" : "Natural key"}>{r.key}</i>
            : r.parent ? <i className="dgk fk" title={`Links to ${nameOf(r.parent)}`}>→ {nameOf(r.parent)}</i> : null}
        </button>
      </li>
    );
  };
  const meta = (b: Box) => {
    const x = b.node;
    const where = x.layer === "T"
      ? `${x.table ? `${x.table.source_system_code} · ${say(x.table.zone_code)}` : "Not in scope"} · ${b.rows.length} of ${b.rows.length + b.hidden} columns`
      : far ? `${say(x.kind)} · ${x.order == null ? "no load order" : `load order ${x.order}`}` : say(x.kind); // Links: the lane says the load order
    return b.out ? `${where} · ${b.out}` : where;
  };
  const box = (b: Box) => (
    <div key={b.node.id} className={`dgc${b.out ? " out" : ""}${on(b.node.id)}`}>
      <button type="button" className={`dgh${on(b.node.id)}${b.node.id === picked ? " sel" : ""}`} data-n={b.node.id}><b>{b.node.name}</b><span>{meta(b)}</span></button>
      {cols && <ul>{b.rows.map((r) => row(r, b.node.layer !== "T"))}</ul>}
      {cols && b.hidden > 0 && <p className="dgx">{b.node.layer === "T" ? `${pl(b.hidden, "more column")} not used here` : pl(b.hidden, "more attribute")}</p>}
    </div>
  );
  return (
    <div className={`dp dgd${picked ? " open" : ""}`}>
      <div className="doc full">
        <Back to="#/step/op-model" label="Silver model" />
        <div className="phd">
          <h1>Silver diagram</h1>
          <div className="pha">
            <Seg label="View" value={view} options={[["lineage", "Lineage"], ["links", "Links"]]} onChange={setView} />
            <Seg label="Detail" value={detail} options={[["tables", "Tables"], ["columns", "Columns"]]} onChange={setDetail} />
          </div>
        </div>
        {bar.drafts}
        {!areas.length ? <Empty text="No subject areas yet. Run Subject areas, then the Silver model for an area." /> : (
          <>
            <div className="utabs" role="tablist" aria-label="Subject areas" onKeyDown={tabs}>
              {areas.map((x) => (
                <button key={String(x.subject_area_name)} type="button" role="tab" aria-selected={x === a} tabIndex={x === a ? 0 : -1}
                        onClick={() => ctx.go(diagramLink(String(x.subject_area_name)))}>
                  {String(x.subject_area_name)}<small>{silverIn(areaBoxes(graph, tablesOf(x.subject_area_name)).ids)}</small>
                </button>
              ))}
            </div>
            <p className="dgkey">
              <span>{String(a.subject_area_definition ?? "")}</span>
              {picture && <span className="dglg">{!far ? <><i />Foreign key to its parent</> : cols ? <><i />Column to the attribute it feeds</> : <><i />Driving source<i className="dash" />Joined source</>}</span>}
            </p>
            {!picture ? <Empty text="No Silver entity is built from this area yet. Run the Silver model for it, or review its draft." /> : (
              <>
                <div className="dgw">
                  <div ref={canvas} className={`dg ${view}${cols ? " cols" : ""}${lit ? " lit" : ""}`} style={{ "--n": picture.lanes.length } as React.CSSProperties}
                       onMouseOver={(e) => setPoint(n(e.target))} onMouseLeave={() => setPoint(null)}
                       onFocus={(e) => setPoint(n(e.target))} onBlur={() => setPoint(null)}
                       onClick={(e) => { const id = n(e.target); setSel(id && id !== picked ? id : null); reveal.current = false; }}>
                    <svg className="dgs" aria-hidden="true">
                      <defs><marker id="dgm" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><polygon points="0,1 8,4 0,7" /></marker></defs>
                      {edges.map((e, i) => <path key={i} className={`${e.dash ? "dash" : ""}${lit?.has(e.from) && lit.has(e.to) ? " on" : ""}`} markerEnd="url(#dgm)" />)}
                    </svg>
                    {picture.lanes.map((l) => (
                      <section key={l.layer ?? String(l.order)} className="dgl" aria-label={l.layer ? LANE[l.layer] : order(l.order)}>
                        <h2>{l.layer ? HEAD[l.layer] : order(l.order)}<small>{l.boxes.length}</small></h2>
                        {l.boxes.length ? l.boxes.map(box) : <p className="dgx">No Gold entity reads these yet.</p>}
                      </section>
                    ))}
                  </div>
                </div>
                <p className="quiet sm">Point at a box{cols ? " or a row" : ""} to see where it comes from and what reads it. Click it to keep it lit and read it at the side.</p>
              </>
            )}
          </>
        )}
      </div>
      <aside className="qv" aria-labelledby="dgq-h" hidden={!picked}>{/* not #qv: the Silver model's list keeps its own behind this page */}
        {picked && <Panel ctx={ctx} graph={graph} readers={readers} id={picked} out={boxes.get(boxOf(picked))?.out ?? ""} drawn={nodes} maps={maps} lines={lines} pick={setSel} />}
      </aside>
    </div>
  );
}
