// The Profiling page and a table's column profiles, as the prototype draws them: each scope table with how many
// columns were measured and its row count, then one table's profiles column by column and its sample values.

import { useEffect, useState } from "react";
import { api } from "./api";
import type { ScopeTable } from "./api";
import { tableKey, useRecords, useScope } from "./Records";
import type { Row } from "./Records";
import { Commandbar, FilterClear, FilterInput, FilterSelect, FilterToggle, Ledger } from "./proto";
import type { ViewProps } from "./StepPage";
import { Badge, brk, latest, num } from "./ui";

type Column = { attribute_name: string; attribute_ordinal_position: number; attribute_data_type: string };
const pct = (v: unknown) => (v === null || v === undefined ? "—" : `${Math.round(Number(v) * 100) / 100}%`);
const n = (v: unknown) => (v === null || v === undefined ? "—" : num(Number(v)));

export function ProfilingView(props: ViewProps) {
  const { ctx, detail, version, bar } = props;
  const scope = useScope(ctx, version);
  const profiles = useRecords(ctx, "attribute_profile", version);
  const [filters, setFilters] = useState(false);
  const [f, setF] = useState({ source: "", system: "", schema: "", name: "" });
  if (detail) {
    const t = scope.find((s) => tableKey(s) === detail);
    return t ? <ColumnProfiles {...props} table={t} profiles={profiles.filter((p) => tableKey(p) === detail)} /> : null;
  }
  const of = (t: ScopeTable) => profiles.filter((p) => tableKey(p) === tableKey(t));
  const list = scope.filter((t) => (!f.source || t.source_tenant_code === f.source) && (!f.system || t.source_system_code === f.system)
    && t.object_schema.toLowerCase().includes(f.schema.toLowerCase()) && t.object_name.toLowerCase().includes(f.name.toLowerCase()));
  const opts = (values: string[]) => [["", "All"], ...[...new Set(values)].sort().map((v): [string, string] => [v, v])] as [string, string][];
  return (
    <div className="profiling-page workflow-command-center">
      <Commandbar title="Profiling" context={<strong className="workflow-view-label">Results</strong>}>
        <FilterToggle open={filters} onClick={() => setFilters(!filters)} />
        {bar.activity}{bar.refresh}{bar.run}
      </Commandbar>
      {bar.drafts}
      <section className="workflow-surface">
        <div className="workflow-filter-panel" hidden={!filters}>
          <form className="workflow-filterbar profiling-filterbar" onSubmit={(e) => e.preventDefault()}>
            <FilterSelect label="Tenant" value={f.source} options={opts(scope.map((t) => t.source_tenant_code))} onChange={(source) => setF({ ...f, source })} />
            <FilterSelect label="System" value={f.system} options={opts(scope.map((t) => t.source_system_code))} onChange={(system) => setF({ ...f, system })} />
            <FilterInput label="Schema" value={f.schema} onChange={(schema) => setF({ ...f, schema })} />
            <FilterInput label="Table name" value={f.name} onChange={(name) => setF({ ...f, name })} />
            <FilterClear onClear={() => setF({ source: "", system: "", schema: "", name: "" })} />
          </form>
        </div>
        <Ledger cols={8} label="Profiling results" empty="No tables in scope yet."
                head={<><th>Tenant</th><th>System</th><th>Schema</th><th>Table</th><th>Profiles</th><th>Rows</th><th>Last profiled</th><th>Actions</th></>}>
          {list.map((t) => {
            const mine = of(t);
            return (
              <tr key={tableKey(t)}>
                <td><strong>{t.source_tenant_code}</strong></td>
                <td><strong>{t.source_system_code}</strong></td>
                <td>{t.object_schema}</td>
                <td><strong>{brk(t.object_name)}</strong></td>
                <td>{mine.length ? `${mine.length} columns` : "Not profiled"}</td>
                <td>{mine.length ? n(mine[0].row_count) : "—"}</td>
                <td>{latest(mine)}</td>
                <td>{mine.length > 0 && <a className="text-action" href={`#/step/profiling/${tableKey(t)}`}>Show details</a>}</td>
              </tr>
            );
          })}
        </Ledger>
      </section>
    </div>
  );
}

function ColumnProfiles({ ctx, table: t, profiles }: ViewProps & { table: ScopeTable; profiles: Row[] }) {
  const [catalog, setCatalog] = useState<Column[]>([]);
  const enriched = useRecords(ctx, "attribute_enrichment", 0).filter((c) => tableKey(c) === tableKey(t));
  useEffect(() => {
    api<Column[]>("GET", `/api/projects/${ctx.projectId}/columns?object_schema=${encodeURIComponent(t.object_schema)}&object_name=${encodeURIComponent(t.object_name)}`)
      .then(setCatalog).catch(ctx.showError);
  }, [ctx.projectId, tableKey(t)]);
  const profile = new Map(profiles.map((p) => [String(p.attribute_name), p]));
  const inferred = new Map(enriched.map((c) => [String(c.attribute_name), c.attribute_inferred_data_type]));
  const shown = catalog.filter((c) => profile.has(c.attribute_name));
  const num_ = (v: unknown) => <td className="profile-evidence-number">{v as React.ReactNode}</td>;
  return (
    <article className="workflow-detail-page profiling-detail-page">
      <header className="workflow-detail-header">
        <div className="workspace-record-heading"><a className="text-action" href="#/step/profiling">← Back to Profiling</a><h1>{t.object_name}</h1></div>
        <Badge kind="neutral">{t.column_count} column profiles</Badge>
      </header>
      <section className="detail-section">
        <header><h2>Column profiles</h2><span>{shown.length} of {t.column_count} shown</span></header>
        <Ledger cols={13} scroll="profile-evidence-table-scroll table-scroll ledger-grid" cls="profile-evidence-table"
                head={<>
                  <th>Column</th><th className="profile-evidence-number">Position</th><th>Data type</th><th>Inferred data type</th>
                  {["Total rows", "Non-null rows", "Null rows", "Distinct values", "Populated (%)", "Distinct (%)", "Minimum length", "Maximum length", "Average length"]
                    .map((h) => <th key={h} className="profile-evidence-number">{h}</th>)}
                </>}>
          {shown.map((c) => {
            const p = profile.get(c.attribute_name)!;
            return (
              <tr key={c.attribute_name}>
                <th className="profile-evidence-name">{brk(c.attribute_name)}</th>
                {num_(c.attribute_ordinal_position)}
                <td className="profile-evidence-wrap">{c.attribute_data_type}</td>
                <td className="profile-evidence-wrap">{String(inferred.get(c.attribute_name) ?? "—")}</td>
                {num_(n(p.row_count))}{num_(n(p.non_null_count))}{num_(n(p.null_count))}{num_(n(p.distinct_count))}
                {num_(pct(p.percent_populated))}{num_(pct(p.percent_distinct))}
                {num_(n(p.min_data_length))}{num_(n(p.max_data_length))}{num_(n(p.avg_data_length))}
              </tr>
            );
          })}
        </Ledger>
      </section>
      <section className="detail-section">
        <header><h2>Sample values</h2><span>stored, as the project allows</span></header>
        <Ledger cols={2} scroll="table-scroll ledger-grid" empty="No sample values stored."
                head={<><th>Column</th><th>Sample values</th></>}>
          {shown.filter((c) => (profile.get(c.attribute_name)!.sample_values as unknown[] | null)?.length).map((c) => (
            <tr key={c.attribute_name}>
              <td><strong>{brk(c.attribute_name)}</strong></td>
              <td>{(profile.get(c.attribute_name)!.sample_values as unknown[]).map(String).join(" | ")}</td>
            </tr>
          ))}
        </Ledger>
      </section>
    </article>
  );
}
