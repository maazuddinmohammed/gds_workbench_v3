// The Silver diagram, as the prototype draws it (its lineage.js): one subject area's operational model as a picture.
// Lineage shows the tables in scope that feed the area's Silver entities, then the Gold entities that read them, left
// to right; a solid line is a driving source, a dashed one a joined source. Tables shows one box per table or entity;
// Columns lists the columns and attributes, so a line runs from each column to each attribute it feeds. Point at a
// box or a row to light where it comes from and what reads it; click it to keep it lit. modelGraph.ts works out the
// picture; this page lays it out and draws each line from where its two ends land.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Ctx } from "./App";
import { Back, Empty, pl, say } from "./List";
import { tableKey, useRecords, useScope } from "./Records";
import type { Bar } from "./StepPage";
import { areaBoxes, boxOf, graphOf, lineage, trace } from "./modelGraph";
import type { Box, Edge, Item, Layer } from "./modelGraph";

const HEAD: Record<Layer, ReactNode> = { T: "Tables in scope", S: <><span className="tag slv">Silver</span>Entities</>, G: <><span className="tag gld">Gold</span>Entities</> };
const LANE: Record<Layer, string> = { T: "Tables in scope", S: "Silver entities", G: "Gold entities" };
export const diagramLink = (area?: string) => `#/step/op-model/${encodeURIComponent(area ? `diagram|${area}` : "diagram")}`;
const nameOf = (id: string) => id.slice(id.indexOf(".") + 1); // a box's name without its schema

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

export function SilverDiagram({ ctx, area, version, bar }: { ctx: Ctx; area?: string; version: number; bar: Bar }) {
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
  const [detail, setDetail] = useState<"tables" | "columns">("tables");
  const [sel, setSel] = useState<string | null>(null);
  const [point, setPoint] = useState<string | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const cols = detail === "columns";

  const graph = useMemo(() => graphOf({
    scope, silver: { entities: sEntities, attributes: sAttributes, sources: sSources, attrSources: sAttrSources, links: sLinks },
    gold: { entities: gEntities, attributes: gAttributes, sources: gSources, attrSources: gAttrSources },
  }), [scope, sEntities, sAttributes, sSources, sAttrSources, sLinks, gEntities, gAttributes, gSources, gAttrSources]);
  const tablesOf = (name: unknown) => members.filter((t) => t.is_active !== false && t.subject_area_name === name).map(tableKey);
  const silverIn = (ids: Set<string>) => [...ids].filter((id) => id[0] === "S").length;
  const a = areas.find((x) => x.subject_area_name === area) ?? areas[0];
  const name = a ? String(a.subject_area_name) : "";
  const picture = useMemo(() => {
    const { ids, out } = areaBoxes(graph, tablesOf(name));
    return silverIn(ids) ? lineage(graph, ids, cols, out) : null;
  }, [graph, members, name, cols]);
  const edges = picture?.edges ?? [];
  const rows = useMemo(() => new Map(picture?.lanes.flatMap((l) => l.boxes.map((b) => [b.node.id, cols ? b.rows.map((r) => r.id) : []] as [string, string[]])) ?? []), [picture]);
  const nodes = new Set([...rows.keys(), ...[...rows.values()].flat()]);
  const picked = sel && (nodes.has(sel) ? sel : nodes.has(boxOf(sel)) ? boxOf(sel) : null); // Columns to Tables keeps the box
  const at = picked ?? (point && nodes.has(point) ? point : null);
  const lit = at ? trace(edges, rows, at, true) : null;
  const moved = useRef(false); // an arrow key moved to another area: its tab takes the focus once drawn

  useEffect(() => {
    setSel(null);
    if (moved.current) document.querySelector<HTMLElement>(".dgd .utabs [aria-selected=true]")?.focus();
    moved.current = false;
  }, [name]);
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
      : `${say(x.kind)} · ${x.order == null ? "no load order" : `load order ${x.order}`}`;
    return b.out ? `${where} · ${b.out}` : where;
  };
  const box = (b: Box) => (
    <div key={b.node.id} className={`dgc${b.out ? " out" : ""}${on(b.node.id)}`}>
      <button type="button" className={`dgh${on(b.node.id)}${b.node.id === picked ? " sel" : ""}`} data-n={b.node.id}><b>{b.node.name}</b><span>{meta(b)}</span></button>
      {cols && <ul>{b.rows.map((r) => row(r, b.node.layer !== "T"))}</ul>}
      {cols && b.hidden > 0 && <p className="dgx">{pl(b.hidden, "more column")} not used here</p>}
    </div>
  );
  return (
    <div className="doc full dgd">
      <Back to="#/step/op-model" label="Silver model" />
      <div className="phd">
        <h1>Silver diagram</h1>
        <div className="pha">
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
            {picture && <span className="dglg">{cols ? <><i />Column to the attribute it feeds</> : <><i />Driving source<i className="dash" />Joined source</>}</span>}
          </p>
          {!picture ? <Empty text="No Silver entity is built from this area yet. Run the Silver model for it, or review its draft." /> : (
            <>
              <div className="dgw">
                <div ref={canvas} className={`dg lineage${cols ? " cols" : ""}${lit ? " lit" : ""}`} style={{ "--n": picture.lanes.length } as React.CSSProperties}
                     onMouseOver={(e) => setPoint(n(e.target))} onMouseLeave={() => setPoint(null)}
                     onFocus={(e) => setPoint(n(e.target))} onBlur={() => setPoint(null)}
                     onClick={(e) => { const id = n(e.target); setSel(id && id !== picked ? id : null); }}>
                  <svg className="dgs" aria-hidden="true">
                    <defs><marker id="dgm" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><polygon points="0,1 8,4 0,7" /></marker></defs>
                    {edges.map((e, i) => <path key={i} className={`${e.dash ? "dash" : ""}${lit?.has(e.from) && lit.has(e.to) ? " on" : ""}`} markerEnd="url(#dgm)" />)}
                  </svg>
                  {picture.lanes.map((l) => (
                    <section key={l.layer} className="dgl" aria-label={LANE[l.layer]}>
                      <h2>{HEAD[l.layer]}<small>{l.boxes.length}</small></h2>
                      {l.boxes.length ? l.boxes.map(box) : <p className="dgx">No Gold entity reads these yet.</p>}
                    </section>
                  ))}
                </div>
              </div>
              <p className="quiet sm">Point at a box{cols ? " or a row" : ""} to see where it comes from and what reads it. Click it to keep it lit.</p>
            </>
          )}
        </>
      )}
    </div>
  );
}
