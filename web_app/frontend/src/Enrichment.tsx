// The Enrichment page and a table's enrichment page, as the prototype draws them: each scope table with its
// definition and Grain, picked for a Run or for the bulk bar; a quick view; and one table with its columns.

import { useEffect, useState } from "react";
import { api } from "./api";
import type { ScopeTable } from "./api";
import { tableKey, useRecords, useScope } from "./Records";
import type { Row } from "./Records";
import {
  Check, CheckAll, Commandbar, DetailHead, EditDialog, FilterClear, FilterInput, FilterSelect, FilterToggle, firstOf, Ledger,
  LockBadge, LockNote, lockWord, QuickButton, QuickView, QvDef, QvFacts, QvList, quiet, SelectionBar, toggled, yn,
} from "./proto";
import type { ViewProps } from "./StepPage";
import { brk, whyNoChange } from "./ui";

const enrichmentRecord = (t: ScopeTable, saved?: Row): Row =>
  saved ?? { object_schema: t.object_schema, object_name: t.object_name, is_locked: false, is_active: true };

export function EnrichmentView(props: ViewProps) {
  const { ctx, detail, picks, setPicks, version, bar } = props;
  const scope = useScope(ctx, version);
  const enriched = useRecords(ctx, "object_enrichment", version);
  const columns = useRecords(ctx, "attribute_enrichment", version);
  const [filters, setFilters] = useState(false);
  const [f, setF] = useState({ system: "", name: "", zone: "" });
  const [quick, setQuick] = useState<string | null>(null);
  const byTable = new Map(enriched.map((e) => [tableKey(e), e]));
  if (detail) {
    const t = scope.find((s) => tableKey(s) === detail);
    return t ? <EnrichmentTable {...props} table={t} saved={byTable.get(detail)} columns={columns.filter((c) => tableKey(c) === detail)} /> : null;
  }

  const list = scope.filter((t) => (!f.system || t.source_system_code === f.system) && (!f.zone || t.zone_code === f.zone)
    && (!f.name || tableKey(t).toLowerCase().includes(f.name.toLowerCase())));
  const keys = list.map(tableKey);
  const pickedRows = enriched.filter((e) => picks.has(tableKey(e)));
  const q = quick ? scope.find((t) => tableKey(t) === quick) : undefined;
  const qe = q && byTable.get(quick!);
  const qc = q ? columns.filter((c) => tableKey(c) === quick) : [];
  const systems = [...new Set(scope.map((t) => t.source_system_code))].sort();

  return (
    <div className="metadata-enrichment-screen workflow-command-center">
      <Commandbar title="Enrichment" context={<LockNote ctx={ctx} />}>
        <FilterToggle open={filters} onClick={() => setFilters(!filters)} />
        {bar.activity}{bar.refresh}{bar.run}
      </Commandbar>
      {bar.drafts}
      <SelectionBar ctx={ctx} part="object_enrichment" rows={pickedRows} title="tables' enrichment" />
      <section className="workflow-surface">
        <div className="workflow-filter-panel" hidden={!filters}>
          <form className="scope-filterbar" onSubmit={(e) => e.preventDefault()}>
            <FilterSelect label="System" value={f.system} options={[["", "All"], ...systems.map((s): [string, string] => [s, s])]} onChange={(system) => setF({ ...f, system })} />
            <FilterInput label="Schema or table name" value={f.name} onChange={(name) => setF({ ...f, name })} />
            <FilterSelect label="Zone" value={f.zone} options={[["", "All zones"], ["source", "Source"], ["bronze", "Bronze"]]} onChange={(zone) => setF({ ...f, zone })} />
            <FilterClear onClear={() => setF({ system: "", name: "", zone: "" })} />
          </form>
        </div>
        <Ledger cols={9} cls="enrichment-metadata-table" label="Enrichment" empty="No tables in scope yet."
                head={<>
                  <th className="selection-cell"><CheckAll keys={keys} picked={picks} onSet={setPicks} /></th>
                  <th>Schema</th><th>Table</th><th>Definition</th><th>Grain</th><th>Zone</th><th>Columns</th><th>Lock</th><th>Actions</th>
                </>}>
          {list.map((t) => {
            const k = tableKey(t), e = byTable.get(k);
            return (
              <tr key={k}>
                <td className="selection-cell"><Check on={picks.has(k)} onChange={() => setPicks(toggled(picks, k))} /></td>
                <td>{t.object_schema}</td>
                <td><a className="text-action" href={`#/step/enrichment/${k}`}><strong>{brk(t.object_name)}</strong></a></td>
                <td className="enrichment-description">{e?.object_definition ? String(e.object_definition) : quiet("No definition")}</td>
                <td className="enrichment-description">{e?.object_grain ? String(e.object_grain) : quiet("No grain")}</td>
                <td>{t.zone_code}</td>
                <td>{t.column_count}</td>
                <td>{lockWord(e?.is_locked)}</td>
                <td><QuickButton open={quick === k} label={t.object_name} onClick={() => setQuick(quick === k ? null : k)} /></td>
              </tr>
            );
          })}
        </Ledger>
      </section>
      {q && (
        <QuickView title={q.object_name} sub={`${q.object_schema} · ${q.zone_code}`} href={`#/step/enrichment/${quick}`} onClose={() => setQuick(null)}>
          <QvDef text={qe?.object_definition} />
          <QvFacts pairs={[["Grain", String(qe?.object_grain ?? "—")], ["Columns", q.column_count], ["Lock", lockWord(qe?.is_locked)],
            ["Keys and PII", qc.length ? `${qc.filter((c) => c.is_natural_key).length} key, ${qc.filter((c) => c.is_pii).length} PII` : "—"]]} />
          <QvList title="Column definitions" count={firstOf(qc.length, 5)} head={["Column", "Definition"]}
                  rows={qc.slice(0, 5).map((c) => [String(c.attribute_name), String(c.attribute_definition ?? "—")])} empty="No column enriched yet." />
        </QuickView>
      )}
    </div>
  );
}

type Column = { attribute_name: string; attribute_ordinal_position: number; attribute_data_type: string };

function EnrichmentTable({ ctx, table: t, saved, columns }: ViewProps & { table: ScopeTable; saved?: Row; columns: Row[] }) {
  const [catalog, setCatalog] = useState<Column[]>([]);
  const [editing, setEditing] = useState<Row | "table" | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => {
    api<Column[]>("GET", `/api/projects/${ctx.projectId}/columns?object_schema=${encodeURIComponent(t.object_schema)}&object_name=${encodeURIComponent(t.object_name)}`)
      .then(setCatalog).catch(ctx.showError);
  }, [ctx.projectId, tableKey(t)]);
  const byName = new Map(columns.map((c) => [String(c.attribute_name), c]));
  const why = whyNoChange(ctx);
  const record = enrichmentRecord(t, saved);
  return (
    <article className="workflow-detail-page metadata-enrichment-screen enrichment-detail-page">
      <DetailHead back="#/step/enrichment" label="Enrichment" title={t.object_name} sub={`${t.object_schema} · ${t.zone_code}`}
                  badges={<LockBadge locked={saved?.is_locked} />}>
        <button className="button button-secondary button-small" type="button" disabled={!!(saved?.is_locked ? "locked" : why)}
                title={saved?.is_locked ? "This table is locked. Unlock it first." : why} onClick={() => setEditing("table")}>Edit table</button>
      </DetailHead>
      <section className="detail-section detail-primary">
        <header><h2>Table</h2></header>
        <dl className="modeled-detail-fields">
          <div className="is-definition"><dt>Definition</dt><dd>{String(saved?.object_definition ?? "—")}</dd></div>
          <div><dt>Grain</dt><dd>{String(saved?.object_grain ?? "—")}</dd></div>
        </dl>
      </section>
      <SelectionBar ctx={ctx} part="attribute_enrichment" rows={columns.filter((c) => picked.has(String(c.attribute_name)))} title="columns' enrichment" />
      <section className="detail-section">
        <header><h2>Columns</h2><span>{columns.length} of {catalog.length} enriched</span></header>
        <Ledger cols={12} cls="enrichment-metadata-table" empty="No columns in the catalog for this table."
                head={<>
                  <th className="selection-cell"><CheckAll keys={columns.map((c) => String(c.attribute_name))} picked={picked} onSet={setPicked} /></th>
                  <th>Column</th><th>Position</th><th>Data type</th><th>Inferred type</th><th>Definition</th><th>Natural key</th>
                  <th>Surrogate key</th><th>Nullable</th><th>PII</th><th>Lock</th><th>Actions</th>
                </>}>
          {catalog.map((c) => {
            const e = byName.get(c.attribute_name);
            return (
              <tr key={c.attribute_name}>
                <td className="selection-cell">{e && <Check on={picked.has(c.attribute_name)} onChange={() => setPicked(toggled(picked, c.attribute_name))} />}</td>
                <td><strong>{brk(c.attribute_name)}</strong></td>
                <td>{c.attribute_ordinal_position}</td>
                <td>{c.attribute_data_type}</td>
                <td>{e?.attribute_inferred_data_type ? String(e.attribute_inferred_data_type) : quiet("Not inferred")}</td>
                <td className="enrichment-description">{e?.attribute_definition ? String(e.attribute_definition) : quiet("No definition")}</td>
                <td>{yn(e?.is_natural_key)}</td>
                <td>{yn(e?.is_surrogate_key)}</td>
                <td>{yn(e?.is_nullable)}</td>
                <td>{yn(e?.is_pii)}</td>
                <td>{lockWord(e?.is_locked)}</td>
                <td>
                  <button className="text-action" type="button" disabled={!!(e?.is_locked || saved?.is_locked || why)}
                          onClick={() => setEditing(e ?? { object_schema: t.object_schema, object_name: t.object_name, attribute_name: c.attribute_name, is_locked: false, is_active: true })}>
                    Edit
                  </button>
                </td>
              </tr>
            );
          })}
        </Ledger>
      </section>
      {editing === "table" && (
        <EditDialog ctx={ctx} small="Enrichment · table" title={`Edit ${t.object_schema}.${t.object_name}`} part="object_enrichment" record={record}
                    hint="Grain says what one row is. It is its own field, apart from the definition."
                    draftTitle={`Edit enrichment of ${t.object_schema}.${t.object_name}`} onClose={() => setEditing(null)}
                    fields={[{ name: "object_definition", label: "Definition", type: "area" }, { name: "object_grain", label: "Grain", type: "text" }]} />
      )}
      {editing && editing !== "table" && (
        <EditDialog ctx={ctx} small={`Enrichment · ${t.object_schema}.${t.object_name}`} title={`Edit ${String(editing.attribute_name)}`}
                    part="attribute_enrichment" record={editing} onClose={() => setEditing(null)}
                    draftTitle={`Edit enrichment of ${t.object_name}.${String(editing.attribute_name)}`}
                    fields={[{ name: "attribute_definition", label: "Definition", type: "area" },
                      { name: "attribute_inferred_data_type", label: "Inferred type", type: "text" },
                      { name: "is_natural_key", label: "Natural key", type: "yn" }, { name: "is_surrogate_key", label: "Surrogate key", type: "yn" },
                      { name: "is_nullable", label: "Nullable", type: "yn" }, { name: "is_pii", label: "PII", type: "yn" }]} />
      )}
    </article>
  );
}
