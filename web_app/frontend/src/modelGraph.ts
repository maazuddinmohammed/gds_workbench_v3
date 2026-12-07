// The Silver diagram's picture, worked out from the project's records (Diagram.tsx draws it): boxes in lanes and the
// lines between them, at the level of tables and entities or of columns and attributes. No layout library: the lanes
// are a grid, and the page draws each line from where its two ends land.
//
// Ids: a box is "T|schema.table", "S|schema.entity" (Silver) or "G|schema.entity" (Gold); a row adds "|name" to its
// box, a table's column or an entity's attribute.

import type { ScopeTable } from "./api.ts";

type Row = Record<string, unknown>;
export type Layer = "T" | "S" | "G";
export type Item = { id: string; name: string; type: string; def?: string; nullable?: boolean; key?: "SK" | "NK"; parent?: string; from: string[] }; // from: the rows it comes from
export type Node = {
  id: string; layer: Layer; schema: string; name: string; kind: string; order: number | null; def: string; grain?: string; locked?: boolean;
  from: { id: string; driving: boolean; note: string }[]; // the boxes it is built from
  items: Item[]; // an entity's attributes; a table's columns are the ones the drawn Silver attributes read
  table?: ScopeTable; // a table in scope
};
export type Graph = Map<string, Node>;
export type Records = {
  scope: ScopeTable[];
  silver: { entities: Row[]; attributes: Row[]; sources: Row[]; attrSources: Row[]; links: Row[] };
  gold: { entities: Row[]; attributes: Row[]; sources: Row[]; attrSources: Row[] };
};
export type Box = { node: Node; out: string; rows: Item[]; hidden: number }; // out: why it is faded, or ""; hidden: rows not listed
export type Lane = { layer?: Layer; order?: number | null; boxes: Box[] }; // Lineage: a lane per layer; Links: per load order
export type Edge = { from: string; to: string; dash?: boolean };

const on = (r: Row) => r.is_active !== false;
const tableId = (r: Row) => `T|${r.object_schema}.${r.object_name}`;
const silverId = (r: Row) => `S|${r.operational_entity_schema_name}.${r.operational_entity_name}`;
const goldId = (r: Row) => `G|${r.dimensional_entity_schema_name}.${r.dimensional_entity_name}`;
export const boxOf = (id: string) => id.split("|").slice(0, 2).join("|");

/** The active rows grouped by a key, so each entity finds its own rows at once. */
function groupBy(rows: Row[], key: (r: Row) => string) {
  const m = new Map<string, Row[]>();
  for (const x of rows) if (on(x)) (m.get(key(x)) ?? m.set(key(x), []).get(key(x))!).push(x);
  return m;
}

/** Every active table, Silver entity and Gold entity, with what each is built from. */
export function graphOf(r: Records): Graph {
  const g: Graph = new Map();
  const add = (m: "operational" | "dimensional", layer: Layer, own: (x: Row) => string, fromId: (x: Row) => string, fromCol: string,
               t: Records["silver"] | Records["gold"], linkRows: Row[] = []) => {
    const attrs = groupBy(t.attributes, own);
    const sources = groupBy(t.sources, own);
    const cols = groupBy(t.attrSources, (x) => `${own(x)}|${x[`${m}_attribute_name`]}`);
    const links = groupBy(linkRows, (x) => `${own(x)}|${x.operational_attribute_name}`);
    for (const e of t.entities.filter(on)) {
      const id = own(e);
      g.set(id, {
        id, layer, schema: String(e[`${m}_entity_schema_name`]), name: String(e[`${m}_entity_name`]), def: String(e[`${m}_entity_definition`] ?? ""),
        grain: String(e[`${m}_entity_grain`] ?? ""), locked: !!e.is_locked,
        kind: String(e[layer === "S" ? "operational_entity_type_code" : "dimensional_entity_type"] ?? ""),
        order: e[`${m}_entity_dependency_order`] == null ? null : Number(e[`${m}_entity_dependency_order`]),
        from: (sources.get(id) ?? []).map((x) => ({ id: fromId(x), driving: !!x.is_driving_source, note: String(x[`${m}_entity_source_note`] ?? "") })),
        items: (attrs.get(id) ?? []).sort((a, b) => Number(a[`${m}_attribute_ordinal_position`]) - Number(b[`${m}_attribute_ordinal_position`])).map((a) => {
          const name = String(a[`${m}_attribute_name`]);
          const link = links.get(`${id}|${name}`)?.[0];
          return { id: `${id}|${name}`, name, type: String(a[`${m}_attribute_data_type`] ?? ""), def: String(a[`${m}_attribute_definition`] ?? ""), nullable: !!a.is_nullable,
            key: a.is_surrogate_key ? "SK" : a.is_natural_key ? "NK" : undefined,
            parent: link && `S|${link.parent_operational_entity_schema_name}.${link.parent_operational_entity_name}`,
            from: (cols.get(`${id}|${name}`) ?? []).map((x) => `${fromId(x)}|${x[fromCol]}`) };
        }),
      });
    }
  };
  add("operational", "S", silverId, tableId, "attribute_name", r.silver, r.silver.links);
  add("dimensional", "G", goldId, silverId, "operational_attribute_name", r.gold);
  const scope = new Map(r.scope.map((t) => [tableId(t), t]));
  for (const x of [...r.scope, ...r.silver.sources.filter(on)]) { // the tables in scope, and a source taken out of scope since
    const id = tableId(x);
    const table = scope.get(id);
    if (!g.has(id)) g.set(id, { id, layer: "T", schema: String(x.object_schema), name: String(x.object_name), kind: "", order: null, def: table?.object_description ?? "", from: [], items: [], table });
  }
  return g;
}

/** A subject area's picture: the Silver entities built from its tables, every table they read (a table of another
 * area is faded), and the Gold entities that read them. */
export function areaBoxes(g: Graph, tables: string[]) {
  const mine = new Set(tables.map((t) => `T|${t}`));
  const silver = [...g.values()].filter((n) => n.layer === "S" && n.from.some((f) => mine.has(f.id)));
  const ids = new Set(silver.flatMap((n) => [n.id, ...n.from.map((f) => f.id)]));
  for (const n of g.values()) if (n.layer === "G" && n.from.some((f) => ids.has(f.id))) ids.add(n.id);
  return { ids, out: (id: string) => (id[0] === "T" && !mine.has(id) ? "other area" : "") };
}

/** Lineage: tables, then Silver, then Gold, each lane ordered after the one it feeds, so lines cross little. With
 * columns, a line runs from each column to each attribute it feeds; else from each box to each box it feeds (a
 * joined source dashed). A line is drawn only when both its ends are. A table lists the columns read by usedBy: the
 * drawn Silver, unless given. */
export function lineage(g: Graph, ids: Set<string>, columns: boolean, out: (id: string) => string, usedBy?: Node[]): { lanes: Lane[]; edges: Edge[] } {
  const of = (l: Layer) => [...ids].map((id) => g.get(id)).filter((n): n is Node => n?.layer === l);
  const silver = of("S").sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.name.localeCompare(b.name));
  const at = new Map(silver.map((n, i) => [n.id, i]));
  const rank = (t: Node) => Math.min(1e9, ...silver.flatMap((n, i) => n.from.filter((f) => f.id === t.id).map((f) => i * 2 + (f.driving ? 0 : 1))));
  const tables = of("T").sort((a, b) => rank(a) - rank(b));
  const gold = of("G").sort((a, b) => Math.min(1e9, ...a.from.map((f) => at.get(f.id) ?? 1e9)) - Math.min(1e9, ...b.from.map((f) => at.get(f.id) ?? 1e9)));
  const entities = [...silver, ...gold];
  const edges: Edge[] = columns
    ? entities.flatMap((n) => n.items.flatMap((a) => a.from.filter((c) => ids.has(boxOf(c))).map((c) => ({ from: c, to: a.id }))))
    : entities.flatMap((n) => n.from.filter((f) => ids.has(f.id)).map((f) => ({ from: f.id, to: n.id, dash: !f.driving })));
  const used = (t: Node) => [...new Set((usedBy ?? silver).flatMap((n) => n.items.flatMap((a) => a.from.filter((c) => boxOf(c) === t.id))))]
    .map((c) => ({ id: c, name: c.slice(t.id.length + 1), type: "", from: [] }));
  const tableBox = (t: Node): Box => { const rows = used(t); return { node: t, out: out(t.id), rows, hidden: Math.max(0, (t.table?.column_count ?? rows.length) - rows.length) }; };
  const entityBox = (n: Node): Box => ({ node: n, out: out(n.id), rows: n.items, hidden: 0 });
  return { edges, lanes: [{ layer: "T", boxes: tables.map(tableBox) }, { layer: "S", boxes: silver.map(entityBox) }, { layer: "G", boxes: gold.map(entityBox) }] };
}

/** Links: the Silver entities by load order, parents first, each foreign key drawn to its parent's key. A parent not
 * drawn here joins faded, with its keys only; away(id) says why. */
export function links(g: Graph, ids: Set<string>, columns: boolean, away: (id: string) => string): { lanes: Lane[]; edges: Edge[] } {
  const mine = [...ids].map((id) => g.get(id)).filter((n): n is Node => n?.layer === "S");
  const fks = mine.flatMap((n) => n.items.filter((a) => a.parent && a.parent !== n.id && g.has(a.parent)).map((a) => [n, a, g.get(a.parent!)!] as const));
  const parents = [...new Set(fks.map(([, , p]) => p))].filter((p) => !ids.has(p.id));
  const keyOf = (p: Node) => (p.items.find((a) => a.key === "SK") ?? p.items.find((a) => a.key === "NK"))?.id ?? p.id;
  const edges: Edge[] = columns ? fks.map(([, a, p]) => ({ from: a.id, to: keyOf(p) }))
    : [...new Map(fks.map(([n, , p]) => [`${n.id}>${p.id}`, { from: n.id, to: p.id }])).values()];
  const box = (n: Node): Box => {
    const out = ids.has(n.id) ? "" : away(n.id);
    const rows = out ? n.items.filter((a) => a.key) : n.items;
    return { node: n, out, rows, hidden: n.items.length - rows.length };
  };
  const all = [...mine, ...parents].sort((a, b) => a.name.localeCompare(b.name));
  const orders = [...new Set(all.map((n) => n.order))].sort((a, b) => (a ?? 1e9) - (b ?? 1e9));
  return { edges, lanes: orders.map((o) => ({ order: o, boxes: all.filter((n) => n.order === o).map(box) })) };
}

/** Who reads each box and row: the entities and attributes built from it. */
export function readersOf(g: Graph): Map<string, string[]> {
  const r = new Map<string, string[]>();
  const add = (from: string, to: string) => (r.get(from) ?? r.set(from, []).get(from)!).push(to);
  for (const n of g.values()) {
    n.from.forEach((f) => add(f.id, n.id));
    n.items.forEach((a) => a.from.forEach((f) => add(f, a.id)));
  }
  return r;
}

/** Picked: the picks and, with their lineage, everything they come from and everything that reads them, all the way:
 * up from the picks and down from the picks, so a picked table brings what it feeds, not that entity's other sources. */
export function pickedBoxes(g: Graph, readers: Map<string, string[]>, picks: string[], withLineage: boolean): Set<string> {
  if (!withLineage) return new Set(picks);
  const walk = (next: (id: string) => string[]) => {
    const seen = new Set(picks);
    const todo = [...picks];
    while (todo.length) for (const y of next(todo.pop()!)) if (!seen.has(y)) { seen.add(y); todo.push(y); }
    return seen;
  };
  return new Set([...walk((id) => g.get(id)?.from.map((f) => f.id) ?? []), ...walk((id) => readers.get(id) ?? [])]);
}

/** What a box or row comes from and what reads it: every line followed back and forward, all the way when far (Lineage),
 * one step when not (Links). A box counts as reached when one of its rows is; a box traces through all its rows. */
export function trace(edges: Edge[], rows: Map<string, string[]>, from: string, far: boolean): Set<string> {
  const seeds = [from, ...(rows.get(from) ?? [])];
  const lit = new Set(seeds);
  const walk = (next: (id: string) => string[]) => {
    const todo = [...seeds];
    while (todo.length) for (const y of next(todo.pop()!)) if (!lit.has(y)) { lit.add(y); if (far) todo.push(y); }
  };
  walk((id) => edges.filter((e) => e.to === id).map((e) => e.from));
  walk((id) => edges.filter((e) => e.from === id).map((e) => e.to));
  for (const [box, list] of rows) if (list.some((r) => lit.has(r))) lit.add(box);
  return lit;
}
