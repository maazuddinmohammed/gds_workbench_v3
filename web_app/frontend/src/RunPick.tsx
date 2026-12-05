// What a Run works on, chosen in the Run dialog as the prototype draws it: scope tables (all chosen to start, a locked
// row left out where the Run would leave it as saved), one subject area, or entities of the Silver or Gold model.
// The areas come in the suggested order, each with its last Run of this model (Nov 30, Maaz: which areas he ran;
// what is built says less, as a Run for one area also builds entities from tables other areas share).
// It reads what it lists and hands back the request the Run takes (design/overview/run.md).

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { RunSummary, ScopeTable } from "./api";
import type { Row } from "./Records";
import { tableKey } from "./Records";
import { num, when } from "./ui";

export type Pick =
  | { kind: "none" }
  | { kind: "tables"; lockPart?: string } // lockPart: the part whose locked rows a Run leaves as saved
  | { kind: "area"; model: Layer } // model: whose built state the list shows, Silver or Gold
  | { kind: "entities"; field: "mappings" | "code_files"; done: string; doneWord: string }; // done: the part per entity
const toggled = (set: Set<string>, key: string) => { const next = new Set(set); if (next.has(key)) next.delete(key); else next.add(key); return next; };

type Layer = "operational" | "dimensional";
type Line = { key: string; cells: React.ReactNode[]; off?: string };
type Spec = { title: string; head: string[]; lines: Line[]; one?: boolean; request: (keys: string[]) => Record<string, unknown> };

const read = (ctx: Ctx, part: string) => api<Row[]>("GET", `/api/projects/${ctx.projectId}/records/${part}`);
const split = (k: string) => [k.split(".")[0], k.split(".").slice(1).join(".")];

async function load(ctx: Ctx, pick: Pick, layer: Layer): Promise<Spec | null> {
  if (pick.kind === "none") return null;
  if (pick.kind === "tables") {
    const [scope, locks] = await Promise.all([
      api<ScopeTable[]>("GET", `/api/projects/${ctx.projectId}/scope`), pick.lockPart ? read(ctx, pick.lockPart) : Promise.resolve([]),
    ]);
    const locked = new Set(locks.filter((r) => r.is_locked).map(tableKey));
    return {
      title: "Tables for this Run", head: ["Table", "System", "Zone", "Columns", pick.lockPart ? "Lock" : "Batch column"],
      lines: scope.map((t) => {
        const off = locked.has(tableKey(t)) ? "Locked. A Run leaves a locked row as saved." : undefined;
        return { key: tableKey(t), off, cells: [`${t.object_schema}.${t.object_name}`, t.source_system_code, t.zone_code[0].toUpperCase() + t.zone_code.slice(1), t.column_count,
          pick.lockPart ? (off ? "Locked · left as saved" : "Open") : (t.batch_attribute_name ?? "None")] };
      }),
      request: (keys) => ({ tables: keys.map((k) => { const [object_schema, object_name] = split(k); return { object_schema, object_name }; }) }),
    };
  }
  if (pick.kind === "area") {
    const [order, tables, scope, runs] = await Promise.all([
      api<string[]>("GET", `/api/projects/${ctx.projectId}/subject-areas/run-order`), read(ctx, "subject_area_table"),
      api<ScopeTable[]>("GET", `/api/projects/${ctx.projectId}/scope`), api<RunSummary[]>("GET", `/api/projects/${ctx.projectId}/runs?limit=500`)]);
    const cols = new Map(scope.map((t) => [tableKey(t), t.column_count]));
    return {
      title: "Subject area for this Run, in the suggested order", head: ["Order", "Subject area", "Tables", "Columns", "Last Run"], one: true,
      lines: order.map((area, i) => {
        const mine = tables.filter((t) => t.is_active && t.subject_area_name === area);
        const last = runs.find((r) => r.project_workflow === pick.model && r.subject_area_name === area); // newest first
        return { key: area, cells: [i + 1, area, mine.length, mine.reduce((n, t) => n + (cols.get(tableKey(t)) ?? 0), 0),
          last ? `Run ${last.run_id} · ${outcome(last)} · ${when(last.started_time)}` : "Not run"] };
      }),
      request: (keys) => ({ subject_area_name: keys[0] }),
    };
  }
  const [entities, done] = await Promise.all([read(ctx, `${layer}_entity`), read(ctx, `${layer}_${pick.done}`)]);
  const name = (r: Row) => `${r[`${layer}_entity_schema_name`]}.${r[`${layer}_entity_name`]}`;
  return {
    title: "Entities for this Run", head: ["Target entity", "Load order", pick.doneWord],
    lines: entities.filter((e) => e.is_active).map((e) => ({
      key: name(e), cells: [name(e), String(e[`${layer}_entity_dependency_order`] ?? "—"), done.filter((d) => d.is_active && name(d) === name(e)).length],
    })),
    request: (keys) => ({ [pick.field]: keys.map((k) => { const [s, n] = split(k); return { [`${layer}_entity_schema_name`]: s, [`${layer}_entity_name`]: n }; }) }),
  };
}

/** How a Run ended, in a word or two: where its draft stands, or why there is none. */
function outcome(r: RunSummary) {
  if (r.run_status === "running" || r.run_status === "failed") return r.run_status === "running" ? "Running" : "Failed";
  return { draft: "Draft waiting", applied: "Applied", rejected: "Rejected" }[r.project_change_set_status ?? ""] ?? "No change";
}

/** The picker; it reports the Run's request, or null while nothing is chosen. */
export function RunPick({ ctx, pick, layer, preset, onRequest }: {
  ctx: Ctx; pick: Pick; layer: Layer; preset?: string[]; onRequest: (r: Record<string, unknown> | null) => void;
}) {
  const [spec, setSpec] = useState<Spec | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  useEffect(() => {
    load(ctx, pick, layer).then((s) => {
      setSpec(s);
      setChosen(new Set(preset ?? (s && !s.one ? s.lines.filter((l) => !l.off).map((l) => l.key) : [])));
    }).catch(ctx.showError);
  }, [pick.kind, layer]);
  useEffect(() => {
    if (pick.kind === "none") return onRequest({});
    if (spec) onRequest(chosen.size ? spec.request([...chosen]) : null);
  }, [spec, chosen]);
  if (!spec) return null;
  const open = spec.lines.filter((l) => !l.off).map((l) => l.key);
  const all = open.length > 0 && open.every((k) => chosen.has(k));
  const isNum = (i: number) => i > 0 && typeof spec.lines[0]?.cells[i] === "number";
  return (
    <section className="pks">
      <header><b>{spec.title}</b><span>{chosen.size ? (spec.one ? [...chosen][0] : `${chosen.size} of ${open.length} chosen`) : "None chosen"}</span></header>
      <div className="tw pkt">
        <table className="tbl sm">
          <thead>
            <tr>
              <th className="ck">
                {spec.one ? <span className="vh">Choose</span> : (
                  <input type="checkbox" className="cbx" aria-label="Select all" checked={all} disabled={!open.length} onChange={() => setChosen(all ? new Set() : new Set(open))} />
                )}
              </th>
              {spec.head.map((h, i) => <th key={h} scope="col" className={isNum(i) ? "num" : undefined}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {spec.lines.map((l) => (
              <tr key={l.key} className={l.off ? "off" : undefined}>
                <td className="ck">
                  <input type={spec.one ? "radio" : "checkbox"} name="rp" className="cbx" aria-label={`Choose ${l.key}`} checked={chosen.has(l.key)} disabled={!!l.off} title={l.off}
                         onChange={() => setChosen(spec.one ? new Set([l.key]) : toggled(chosen, l.key))} />
                </td>
                {l.cells.map((c, i) => (i ? <td key={i} className={isNum(i) ? "num" : undefined}>{typeof c === "number" ? num(c) : c}</td> : <th key={i} scope="row">{c}</th>))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
