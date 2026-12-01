// The Metadata page, as the prototype draws it (v2's Metadata page): the tenant's catalog, read only, in four groups
// (Reference, Foundational, Tables, Operational), each a row of sheets; a table opens in place with its columns.
// Column headings are the catalog's own column names, written as words (Tenant Code), like every table's headings.
// The Export and Import menus write the catalog in another format and read it back (Gds.tsx).

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import { ExportMenu, ImportMenu } from "./Gds";
import type { Row } from "./Records";
import { brk, RefreshButton } from "./ui";

const GROUP_LABEL: Record<string, string> = { reference: "Reference", foundational: "Foundational", tables: "Tables", operational: "Operational" };
const words = (k: string) => k.replaceAll("_", " ");
const cell = (v: unknown) => (v === null || v === undefined ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));
const PAGE = 15;

function Sheet({ rows, onOpen }: { rows: Row[]; onOpen?: (r: Row) => void }) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [rows]);
  const cols = rows[0] ? Object.keys(rows[0]) : [];
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice((page - 1) * PAGE, page * PAGE);
  return (
    <>
      <div className="table-scroll physical-catalog-scroll ledger-grid">
        <table>
          <thead><tr>{cols.map((c) => <th key={c} scope="col">{words(c)}</th>)}{onOpen && <th>Actions</th>}</tr></thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={i}>
                {cols.map((c) => <td key={c} className={c.endsWith("description") ? "physical-grid-description" : ""}>{brk(cell(r[c]))}</td>)}
                {onOpen && <td className="metadata-row-actions"><button className="text-action" type="button" onClick={() => onOpen(r)}>View columns</button></td>}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={Math.max(1, cols.length)}><div className="surface-state compact">No rows in this sheet.</div></td></tr>}
          </tbody>
        </table>
      </div>
      <div className="physical-page-controls">
        <span>{rows.length ? `${(page - 1) * PAGE + 1} to ${Math.min(page * PAGE, rows.length)} of ${rows.length} rows` : "No rows"} · Page {page} of {pages}</span>
        <button className="button button-secondary button-small" type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <button className="button button-secondary button-small" type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </>
  );
}

export function MetadataPage({ ctx }: { ctx: Ctx }) {
  const t = ctx.tenant.tenant_id;
  const [groups, setGroups] = useState<Record<string, string[]>>({});
  const [group, setGroup] = useState("tables");
  const [sheet, setSheet] = useState("All tables");
  const [rows, setRows] = useState<Row[]>([]);
  const [table, setTable] = useState<Row | null>(null);
  const [columns, setColumns] = useState<Row[]>([]);
  const [seen, setSeen] = useState(0);
  useEffect(() => { api<Record<string, string[]>>("GET", `/api/tenants/${t}/metadata`).then(setGroups).catch(ctx.showError); }, [t]);
  useEffect(() => {
    api<Row[]>("GET", `/api/tenants/${t}/metadata/${group}/${encodeURIComponent(sheet)}`).then(setRows).catch(ctx.showError);
  }, [t, group, sheet, seen]);
  useEffect(() => {
    if (!table) return;
    api<Row[]>("GET", `/api/tenants/${t}/metadata-columns?object_schema=${encodeURIComponent(String(table.object_schema))}&object_name=${encodeURIComponent(String(table.object_name))}`)
      .then(setColumns).catch(ctx.showError);
  }, [table]);
  const pick = (g: string) => { setGroup(g); setSheet(groups[g]?.[0] ?? ""); setTable(null); };
  return (
    <main className="metadata-catalog">
      <header className="metadata-catalog-titlebar">
        <h1>Metadata</h1>
        <div className="metadata-catalog-actions">
          <span className={`metadata-catalog-state${ctx.tenant.is_metadata_locked ? "" : " is-held"}`}>
            Version {ctx.tenant.tenant_metadata_version}{ctx.tenant.is_metadata_locked ? " · Catalog locked" : ""}
          </span>
          <RefreshButton onClick={() => setSeen((n) => n + 1)} />
          <ExportMenu ctx={ctx} />
          <ImportMenu ctx={ctx} />
        </div>
      </header>
      <nav className="metadata-category-tabs" aria-label="Metadata catalog navigation">
        {Object.keys(groups).map((g) => (
          <button key={g} type="button" aria-current={g === group ? "page" : undefined} onClick={() => pick(g)}>{GROUP_LABEL[g] ?? g}</button>
        ))}
      </nav>
      <div className="metadata-catalog-content">
        {table ? (
          <section className="metadata-object-workspace">
            <aside className="scope-object-inspector physical-object-inspector" aria-label="Table details">
              <a className="text-action metadata-object-back" href="#/metadata" onClick={(e) => { e.preventDefault(); setTable(null); }}>← Tables</a>
              <header><div><small>{String(table.zone_code)} / {String(table.object_schema)}</small><h2>{String(table.object_name)}</h2></div></header>
              <Sheet rows={[table]} />
              <section aria-label="Columns">
                <header className="physical-attribute-heading"><h3>Columns</h3></header>
                <Sheet rows={columns} />
              </section>
            </aside>
          </section>
        ) : group === "tables" ? (
          <section className="metadata-object-workspace">
            <nav className="metadata-sheet-tabs" aria-label="Table zones">
              {(groups.tables ?? []).map((n) => <button key={n} type="button" aria-current={n === sheet ? "page" : undefined} onClick={() => setSheet(n)}>{n}</button>)}
            </nav>
            <section className="physical-object-ledger" aria-label="Tables">
              <Sheet rows={rows} onOpen={sheet === "Ingestion Lineage" ? undefined : setTable} />
            </section>
          </section>
        ) : (
          <>
            <div className="metadata-sheetbar">
              <nav className="metadata-sheet-tabs" aria-label={`${GROUP_LABEL[group]} sheets`}>
                {(groups[group] ?? []).map((n) => <button key={n} type="button" aria-current={n === sheet ? "page" : undefined} onClick={() => setSheet(n)}>{n}</button>)}
              </nav>
              <span className="metadata-readonly-badge">Read-only</span>
            </div>
            <section className="metadata-catalog-browser"><div className="metadata-catalog-table-frame"><Sheet rows={rows} /></div></section>
          </>
        )}
      </div>
    </main>
  );
}
