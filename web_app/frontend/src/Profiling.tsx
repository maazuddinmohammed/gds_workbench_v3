// The Profiling page, as the prototype draws it: each scope table with how many of its columns were measured, its row
// count and when; a measured table opens its own page, with its profiles column by column and its sample values.

import { Fragment, useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { ScopeTable } from "./api";
import { Back, Empty, Head, ListPage, Nil, pl, say, Sec, Table, Tag } from "./List";
import type { Col, Sheet } from "./List";
import { tableKey, useRecords, useScope } from "./Records";
import type { Row } from "./Records";
import type { ViewProps } from "./StepPage";
import { newest, num, when } from "./ui";

type Column = { attribute_name: string; attribute_ordinal_position: number; attribute_data_type: string };
type Profiled = ScopeTable & { profiles: Row[]; n: number; row_count: unknown; profiled: string };
const count = (v: unknown) => (v == null ? <Nil /> : num(Number(v)));
const pct = (v: unknown) => (v == null ? <Nil /> : `${Math.round(Number(v) * 100) / 100}%`);

export function ProfilingView({ ctx, detail, version, bar }: ViewProps) {
  const scope = useScope(ctx, version);
  const profiles = useRecords(ctx, "attribute_profile", version);
  const rows: Profiled[] = scope.map((t) => {
    const mine = profiles.filter((p) => tableKey(p) === tableKey(t));
    return { ...t, profiles: mine, n: mine.length, row_count: mine[0]?.row_count, profiled: newest(mine) };
  });
  const t = detail ? rows.find((r) => tableKey(r) === detail) : undefined;
  const sheet: Sheet<Profiled> = {
    title: "Profiling", one: "table", many: "tables", rows, id: tableKey, nameKey: "object_name", none: "No tables in scope yet.",
    find: (t) => `${tableKey(t)} ${t.source_system_code}`,
    link: (t) => (t.n ? `#/step/profiling/${tableKey(t)}` : undefined),
    cols: [
      { key: "source_tenant_code", label: "Tenant", pri: 3 },
      { key: "source_system_code", label: "System" },
      { key: "object_schema", label: "Schema", mono: true, pri: 2 },
      { key: "object_name", label: "Table", mono: true },
      { key: "n", label: "Profiles", show: (t) => (t.n ? pl(t.n, "column") : <span className="dim">Not profiled</span>) },
      { key: "row_count", label: "Rows", num: true, show: (t) => count(t.row_count) },
      { key: "profiled", label: "Last profiled", dim: true, pri: 2, show: (t) => when(t.profiled || null) || <Nil /> },
    ],
    filters: [
      { key: "source_system_code", label: "System", all: "All systems", options: [...new Set(scope.map((t) => t.source_system_code))].sort().map((s) => [s, s]) },
      { key: "zone_code", label: "Zone", all: "All zones", options: [["source", "Source"], ["bronze", "Bronze"]] },
    ],
  };
  return (
    <>
      <div hidden={!!t}>
        <ListPage title="Profiling" refresh={bar.refresh} actions={<>{bar.activity}{bar.run}</>} banner={bar.drafts} tabs={{ all: sheet }} />
      </div>
      {t && <ColumnProfiles ctx={ctx} table={t} />}
    </>
  );
}

// One table's page: its profiles in the catalog's column order, then the sample values kept, as the project allows.
function ColumnProfiles({ ctx, table: t }: { ctx: Ctx; table: Profiled }) {
  const [catalog, setCatalog] = useState<Column[]>([]);
  const inferred = new Map(useRecords(ctx, "attribute_enrichment", 0).filter((c) => tableKey(c) === tableKey(t))
    .map((c) => [String(c.attribute_name), c.attribute_inferred_data_type]));
  useEffect(() => {
    api<Column[]>("GET", `/api/projects/${ctx.projectId}/columns?object_schema=${encodeURIComponent(t.object_schema)}&object_name=${encodeURIComponent(t.object_name)}`)
      .then(setCatalog).catch(ctx.showError);
  }, [ctx.projectId, tableKey(t)]);
  const profile = new Map(t.profiles.map((p) => [String(p.attribute_name), p]));
  const rows: Row[] = catalog.filter((c) => profile.has(c.attribute_name)).map((c) => ({ ...profile.get(c.attribute_name), ...c, inferred: inferred.get(c.attribute_name) }));
  const samples = rows.filter((r) => (r.sample_values as unknown[] | null)?.length);
  const n = (key: string, label: string): Col<Row> => ({ key, label, num: true, show: (r) => count(r[key]) });
  return (
    <div className="doc full">
      <Back to="#/step/profiling" label="Profiling" />
      <Head eyebrow={`${t.source_system_code} · ${say(t.zone_code)} · ${t.object_schema}`} title={t.object_name} tags={<Tag cls="off">{pl(t.n, "column profile")}</Tag>} />
      <Sec title="Column profiles" n={`${rows.length} of ${t.column_count} shown`} />
      <Table label={`Column profiles of ${t.object_name}`} x rows={rows} nameKey="attribute_name" cols={[
        { key: "attribute_name", label: "Column", mono: true },
        { key: "attribute_ordinal_position", label: "Position", num: true, dim: true },
        { key: "attribute_data_type", label: "Data type", mono: true },
        { key: "inferred", label: "Inferred data type", mono: true, show: (r) => (r.inferred ? String(r.inferred) : <Nil />) },
        n("row_count", "Total rows"), n("non_null_count", "Non-null rows"), n("null_count", "Null rows"), n("distinct_count", "Distinct values"),
        { key: "percent_populated", label: "Populated (%)", num: true, show: (r) => pct(r.percent_populated) },
        { key: "percent_distinct", label: "Distinct (%)", num: true, show: (r) => pct(r.percent_distinct) },
        n("min_data_length", "Minimum length"), n("max_data_length", "Maximum length"), n("avg_data_length", "Average length"),
      ]} />
      <Sec title="Sample values" n="stored, as the project allows" />
      {samples.length ? (
        <Table label="Sample values" rows={samples} cols={[
          { key: "attribute_name", label: "Column", mono: true },
          { key: "sample_values", label: "Sample values", wrap: true, show: (r) => (r.sample_values as unknown[]).map((v, i) => <Fragment key={i}><code className="sv">{String(v)}</code> </Fragment>) },
        ]} />
      ) : <Empty text="No sample values stored." />}
    </div>
  );
}
