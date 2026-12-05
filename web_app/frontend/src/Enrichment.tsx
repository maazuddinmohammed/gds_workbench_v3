// The Enrichment page, as the prototype draws it: each scope table with its definition and Grain, picked to lock or
// unlock, with a quick view; and a table's own page with its columns. A lock keeps a row as it is through later Runs.
// Every edit makes a draft change set; nothing is saved until it is applied.

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { ScopeTable } from "./api";
import { EditDialog, lockedWhy, recordActs } from "./Edit";
import { Back, Clip, Empty, Head, ListPage, LockWord, Nil, pl, Props, QvList, QvText, say, Sec, SelBar, Table, Tag, yn } from "./List";
import type { Sheet } from "./List";
import { tableKey, useRecords, useScope } from "./Records";
import type { Row } from "./Records";
import type { ViewProps } from "./StepPage";
import { num } from "./ui";

type Enriched = ScopeTable & { def: unknown; grain: unknown; locked: boolean; saved?: Row };
type Column = { attribute_name: string; attribute_ordinal_position: number; attribute_data_type: string };
const text = (v: unknown) => (v ? String(v) : <Nil />);

export function EnrichmentView({ ctx, detail, version, bar }: ViewProps) {
  const scope = useScope(ctx, version);
  const enriched = useRecords(ctx, "object_enrichment", version);
  const columns = useRecords(ctx, "attribute_enrichment", version);
  const colsOf = (r: Enriched) => columns.filter((c) => tableKey(c) === tableKey(r));
  const rows: Enriched[] = scope.map((t) => {
    const e = enriched.find((x) => tableKey(x) === tableKey(t));
    return { ...t, def: e?.object_definition, grain: e?.object_grain, locked: !!e?.is_locked, saved: e };
  });
  const t = detail ? rows.find((r) => tableKey(r) === detail) : undefined;
  const sheet: Sheet<Enriched> = {
    title: "Enrichment", one: "table", many: "tables", rows, id: tableKey, nameKey: "object_name", none: "No tables in scope yet.",
    find: (r) => `${tableKey(r)} ${r.def ?? ""}`,
    cols: [
      { key: "object_schema", label: "Schema", mono: true, pri: 2 },
      { key: "object_name", label: "Table", mono: true },
      { key: "def", label: "Definition", show: (r) => (r.def ? <Clip text={String(r.def)} /> : <span className="dim">Not enriched yet</span>) },
      { key: "grain", label: "Grain", pri: 2, show: (r) => <Clip text={r.grain as string} /> },
      { key: "zone_code", label: "Zone", pri: 3, show: (r) => say(r.zone_code) },
      { key: "column_count", label: "Columns", num: true, pri: 2 },
      { key: "locked", label: "Lock", show: (r) => <LockWord on={r.locked} /> },
    ],
    filters: [
      { key: "source_system_code", label: "System", all: "All systems", options: [...new Set(scope.map((t) => t.source_system_code))].sort().map((s) => [s, s]) },
      { key: "zone_code", label: "Zone", all: "All zones", options: [["source", "Source"], ["bronze", "Bronze"]] },
      { key: "locked", label: "Lock", all: "All lock states", options: [["true", "Locked"], ["false", "Open"]] },
    ],
    pick: recordActs(ctx, "object_enrichment", (n) => `${pl(n, "table")} in Enrichment`, ["lock", "unlock"], (r: Enriched) => r.saved),
    quick: {
      where: (r) => `${r.source_system_code} · ${say(r.zone_code)} · ${r.object_schema}`, name: (r) => r.object_name, mono: true, sub: (r) => <LockWord on={r.locked} />,
      body: (r) => {
        const c = colsOf(r);
        return (
          <div className="qvb">
            <QvText text={r.def} />
            <Props pairs={[["Grain", r.grain as string], ["Columns", num(r.column_count)]]} />
            <QvList title="Column definitions" n={c.length > 5 ? `first 5 of ${c.length}` : c.length} rows={c.slice(0, 5)} empty="Columns not enriched yet."
                    cols={[{ key: "attribute_name", label: "Column", mono: true }, { key: "attribute_definition", label: "Definition", wrap: true }]} />
          </div>
        );
      },
      open: (r) => `#/step/enrichment/${tableKey(r)}`,
    },
  };
  return (
    <>
      <div hidden={!!t}>
        <ListPage title="Enrichment" refresh={bar.refresh} actions={<>{bar.activity}{bar.run}</>} banner={bar.drafts} tabs={{ all: sheet }} />
      </div>
      {t && <TablePage ctx={ctx} table={t} columns={colsOf(t)} banner={bar.drafts} />}
    </>
  );
}

// One table's page: its definition and Grain, then every column of the catalog with its enrichment, once any column
// is enriched. A row's Edit opens the edit pop-up; picked rows can be locked or unlocked.
function TablePage({ ctx, table: t, columns, banner }: { ctx: Ctx; table: Enriched; columns: Row[]; banner: ReactNode }) {
  const [catalog, setCatalog] = useState<Column[]>([]);
  const [editing, setEditing] = useState<Row | "table" | null>(null);
  const [picks, setPicks] = useState<Set<string>>(new Set());
  useEffect(() => {
    api<Column[]>("GET", `/api/projects/${ctx.projectId}/columns?object_schema=${encodeURIComponent(t.object_schema)}&object_name=${encodeURIComponent(t.object_name)}`)
      .then(setCatalog).catch(ctx.showError);
  }, [ctx.projectId, tableKey(t)]);
  type Line = Row & Column & { saved?: Row };
  const rows: Line[] = catalog.map((c) => {
    const saved = columns.find((x) => x.attribute_name === c.attribute_name);
    return { ...saved, ...c, saved };
  });
  const acts = recordActs(ctx, "attribute_enrichment", (n) => `${pl(n, "column")} of ${t.object_name}`, ["lock", "unlock"], (r: Line) => r.saved);
  const chosen = rows.filter((r) => picks.has(r.attribute_name));
  const blank = { object_schema: t.object_schema, object_name: t.object_name, is_locked: false, is_active: true };
  const why = lockedWhy(ctx, t.saved ?? {});
  return (
    <div className="doc full">
      <Back to="#/step/enrichment" label="Enrichment" />
      <Head eyebrow={`${t.source_system_code} · ${t.object_schema} · ${say(t.zone_code)}`} title={t.object_name} tags={<LockWord on={t.locked} />}
            actions={<button className="btn2" type="button" disabled={!!why} title={why} onClick={() => setEditing("table")}>Edit table</button>} />
      {banner}
      <Sec title="Table" />
      <Props pairs={[["Definition", t.def as string], ["Grain", t.grain as string]]} />
      <Sec title="Columns" n={columns.length ? (columns.length < catalog.length ? `${columns.length} of ${catalog.length} enriched` : catalog.length) : undefined} />
      {columns.length ? (
        <>
          {chosen.length > 0 && <SelBar acts={acts} rows={chosen} onClear={() => setPicks(new Set())} />}
          <Table label={`Columns of ${t.object_name}`} x rows={rows} id={(r) => r.attribute_name} nameKey="attribute_name"
                 pick={{ on: picks, of: rows.map((r) => r.attribute_name), set: setPicks }} cols={[
            { key: "attribute_name", label: "Column", mono: true },
            { key: "attribute_ordinal_position", label: "Position", num: true, dim: true, pri: 3 },
            { key: "attribute_data_type", label: "Data type", mono: true, pri: 2 },
            { key: "attribute_inferred_data_type", label: "Inferred type", mono: true, show: (r) => text(r.attribute_inferred_data_type) },
            { key: "attribute_definition", label: "Definition", wrap: true, show: (r) => text(r.attribute_definition) },
            { key: "is_natural_key", label: "Natural key", show: (r) => yn(r.is_natural_key) },
            { key: "is_surrogate_key", label: "Surrogate key", pri: 2, show: (r) => yn(r.is_surrogate_key) },
            { key: "is_nullable", label: "Nullable", pri: 2, show: (r) => yn(r.is_nullable) },
            { key: "is_pii", label: "PII", show: (r) => (r.is_pii ? <Tag cls="pii">PII</Tag> : yn(r.is_pii)) },
            { key: "is_locked", label: "Lock", show: (r) => <LockWord on={r.is_locked} /> },
            { key: "e", label: <span className="vh">Actions</span>, cls: "acts", show: (r) => (
              <button className="btn2 ghost sm" type="button" disabled={!!lockedWhy(ctx, r)} title={lockedWhy(ctx, r)}
                      onClick={() => setEditing(r.saved ?? { ...blank, attribute_name: r.attribute_name })}>Edit</button>
            ) },
          ]} />
        </>
      ) : <Empty text={t.saved ? "Columns not enriched yet. Run Enrichment · Columns for this table." : "Not enriched yet. Run Enrichment · Tables first."} />}
      {editing === "table" && (
        <EditDialog ctx={ctx} eyebrow={`Enrichment · ${tableKey(t)}`} title="Edit table" part="object_enrichment" record={t.saved ?? blank}
                    draftTitle={() => `Edit table enrichment ${t.object_name}`} onClose={() => setEditing(null)}
                    fields={[{ name: "object_definition", label: "Definition", type: "area", required: true, wide: true }, { name: "object_grain", label: "Grain", type: "area", wide: true }]} />
      )}
      {editing && editing !== "table" && (
        <EditDialog ctx={ctx} eyebrow={`Enrichment · ${t.object_name}`} title={`Edit ${editing.attribute_name}`} part="attribute_enrichment" record={editing}
                    draftTitle={() => `Edit column enrichment ${t.object_name}.${editing.attribute_name}`} onClose={() => setEditing(null)}
                    fields={[{ name: "attribute_definition", label: "Definition", type: "area", wide: true },
                      { name: "attribute_inferred_data_type", label: "Inferred type", type: "text" },
                      { name: "is_natural_key", label: "Natural key", type: "yn" }, { name: "is_surrogate_key", label: "Surrogate key", type: "yn" },
                      { name: "is_nullable", label: "Nullable", type: "yn" }, { name: "is_pii", label: "PII", type: "yn" }]} />
      )}
    </div>
  );
}
