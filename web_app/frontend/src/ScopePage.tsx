// The Scope page, as the prototype draws it: the project's scope tables (in scope, or inactive on their own tab),
// pick rows to switch them off or on, lock or unlock them, or add tables from the catalog. Every change becomes a
// draft change set and opens on the review page; nothing is saved until it is applied there.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { CatalogTable, ScopeRecord, ScopeTable, TablePage } from "./api";
import { addRecords, editRecords, keyOfTable, rowKey } from "./scopeChanges";
import { brk, DraftBanner, RefreshButton, useWaitingDraft, whyNoChange } from "./ui";

export function ScopePage({ ctx }: { ctx: Ctx }) {
  const [scope, setScope] = useState<ScopeTable[]>([]);
  const [tab, setTab] = useState<"on" | "off">("on");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [seen, setSeen] = useState(0);
  const draft = useWaitingDraft(ctx);
  const why = whyNoChange(ctx);

  useEffect(() => {
    api<ScopeTable[]>("GET", `/api/projects/${ctx.projectId}/scope?include_switched_off=true`).then(setScope).catch(ctx.showError);
  }, [ctx.projectId, ctx.project?.project_version, seen]);
  useEffect(() => setPicked(new Set()), [tab]);

  const on = scope.filter((t) => t.is_active);
  const off = scope.filter((t) => !t.is_active);
  const list = tab === "on" ? on : off;
  const chosen = list.filter((t) => picked.has(rowKey(t)));

  function makeDraft(title: string, records: ScopeRecord[]) {
    api<{ change_set_id: number }>("POST", `/api/projects/${ctx.projectId}/change-sets`, {
      title,
      documents: { project_input_scope: records },
    })
      .then((r) => ctx.go(`#/change-set/${r.change_set_id}`))
      .catch(ctx.showError);
  }
  const tables = (n: number) => `${n} ${n === 1 ? "table" : "tables"}`;
  const bulk = (label: string, verb: string, change: { is_active?: boolean; is_locked?: boolean }) => (
    <button className="button button-secondary button-small" type="button" disabled={!!why} title={why}
            onClick={() => makeDraft(`${verb} ${tables(chosen.length)} in Scope`, editRecords(chosen, change))}>
      {label}
    </button>
  );
  const toggle = (key: string) =>
    setPicked((now) => { const next = new Set(now); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const all = list.length > 0 && chosen.length === list.length;

  return (
    <div className="scope-page workflow-command-center">
      <header className="workflow-commandbar project-section-toolbar">
        <h1 className="project-section-title sr-only">Scope</h1>
        <div className="workflow-command-context">
          <nav className="workflow-tabs">
            {([["on", "In scope", on.length], ["off", "Inactive", off.length]] as const).map(([key, label, n]) => (
              <button key={key} className={tab === key ? "is-active" : ""} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
                {label}<span className="command-count" aria-hidden="true">{n}</span>
              </button>
            ))}
          </nav>
        </div>
        <div className="workflow-command-actions">
          <RefreshButton onClick={() => setSeen((n) => n + 1)} />
          <button className="button button-primary button-small" type="button" disabled={!!why} title={why} onClick={() => setAdding(true)}>
            Add Tables
          </button>
        </div>
      </header>
      <DraftBanner draft={draft} />
      <div className="review-selectionbar" hidden={chosen.length === 0}>
        <span>{chosen.length} selected</span>
        <div className="workflow-command-actions">
          {bulk("Lock selected", "Lock", { is_locked: true })}
          {bulk("Unlock selected", "Unlock", { is_locked: false })}
          {tab === "on" ? bulk("Deactivate selected", "Deactivate", { is_active: false }) : bulk("Activate selected", "Activate", { is_active: true })}
        </div>
      </div>
      <div className="scope-data-layout">
        <section className="scope-ledger" aria-label="Scope">
          <div className="workflow-table-scroll table-scroll ledger-grid" role="region" tabIndex={0} aria-label="Scope">
            <table>
              <thead>
                <tr>
                  <th>
                    <input className="project-review-checkbox" type="checkbox" aria-label="Select all" checked={all}
                           onChange={() => setPicked(all ? new Set() : new Set(list.map(rowKey)))} />
                  </th>
                  <th>Source tenant</th><th>System</th><th>Schema</th><th>Table</th><th>Zone</th><th>Lock</th>
                </tr>
              </thead>
              <tbody>
                {list.map((t) => (
                  <tr key={rowKey(t)}>
                    <td>
                      <input className="project-review-checkbox" type="checkbox" aria-label="Select" checked={picked.has(rowKey(t))}
                             onChange={() => toggle(rowKey(t))} />
                    </td>
                    <td><strong>{t.source_tenant_code}</strong></td>
                    <td><strong>{t.system_code}</strong></td>
                    <td>{t.object_schema}</td>
                    <td>
                      <span className="scope-object-name"><strong>{brk(t.object_name)}</strong></span>
                      {!t.table_is_active && <span className="atlas-chip is-muted">Switched off in the catalog</span>}
                    </td>
                    <td><span className="zone-badge">{t.zone_code}</span></td>
                    <td>{t.is_locked ? "Locked" : "Open"}</td>
                  </tr>
                ))}
                {list.length === 0 && (
                  <tr>
                    <td colSpan={7}>
                      <div className="surface-state compact">
                        {tab === "on" ? "No tables in scope yet. Add tables to start." : "No inactive tables."}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      {adding && (
        <AddTables ctx={ctx} scope={scope} onClose={() => setAdding(false)}
                   onAdd={(picks) => makeDraft(`Add ${tables(picks.length)} to Scope`, addRecords(scope, picks))} />
      )}
    </div>
  );
}

// Add Tables: pick Source or Bronze tables of this tenant (and of global tenants) from the catalog, 50 a page.
// Picks stay while the zone, search or page changes.
function AddTables({ ctx, scope, onClose, onAdd }: { ctx: Ctx; scope: ScopeTable[]; onClose: () => void; onAdd: (picks: CatalogTable[]) => void }) {
  const [zone, setZone] = useState<"source" | "bronze">("source");
  const [search, setSearch] = useState("");
  const [system, setSystem] = useState("");
  const [systems, setSystems] = useState<{ system_code: string; system_type_code: string }[]>([]);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<TablePage | null>(null);
  const [picks, setPicks] = useState<Map<number, CatalogTable>>(new Map());
  const inScope = new Set(scope.filter((t) => t.is_active).map(rowKey));

  useEffect(() => { api<typeof systems>("GET", `/api/tenants/${ctx.tenant.tenant_id}/systems`).then(setSystems).catch(ctx.showError); }, []);
  useEffect(() => { setPage(1); setSystem(""); }, [zone]);
  useEffect(() => setPage(1), [search, system]);
  useEffect(() => {
    const query = new URLSearchParams({ zones: zone, page: String(page), search, ...(system ? { system_code: system } : {}) });
    api<TablePage>("GET", `/api/tenants/${ctx.tenant.tenant_id}/tables?${query}`).then(setResult).catch(ctx.showError);
  }, [zone, search, system, page]);
  // Source tables sit on the tenant's own systems; Bronze copies on the data lake's.
  const zoneSystems = systems.filter((s) => (s.system_type_code === "DATA_LAKE") === (zone === "bronze")).map((s) => s.system_code);
  const lake = ctx.tenant.data_lake_connection?.tenant_code;

  const pick = (t: CatalogTable) =>
    setPicks((now) => { const next = new Map(now); if (next.has(t.object_id)) next.delete(t.object_id); else next.set(t.object_id, t); return next; });
  const rows = result?.tables ?? [];
  const open = rows.filter((t) => !inScope.has(rowKey(keyOfTable(t))));
  const allOpen = open.length > 0 && open.every((t) => picks.has(t.object_id));
  const pages = result ? Math.max(1, Math.ceil(result.total / result.page_size)) : 1;
  const chosen = [...picks.values()];
  const n = chosen.length;

  return (
    <div className="dialog-scrim" role="presentation" onClick={onClose}>
      <section className="run-configuration-dialog scope-add-dialog atlas-pick-dialog" role="dialog" aria-modal="true" aria-label="Add Tables"
               onClick={(e) => e.stopPropagation()}>
        <header className="drawer-header">
          <div><small>Scope · pick from the catalog</small><h2>Add Tables</h2></div>
          <button className="panel-close" type="button" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <form className="atlas-pick-filters" onSubmit={(e) => e.preventDefault()}>
          <div className="atlas-pick-field">
            <span>Zone</span>
            <div className="atlas-pick-seg" role="group" aria-label="Zone">
              {(["source", "bronze"] as const).map((z) => (
                <button key={z} type="button" className={z === zone ? "is-active" : ""} aria-pressed={z === zone} onClick={() => setZone(z)}>
                  {z === "source" ? "Source" : "Bronze"}
                </button>
              ))}
            </div>
          </div>
          <label className="atlas-pick-field">
            <span>Tenant</span>
            <select disabled value={zone === "source" ? ctx.tenant.tenant_code : lake ?? ""}>
              <option value={ctx.tenant.tenant_code}>{ctx.tenant.tenant_name}</option>
              {lake && <option value={lake}>{lake} · data lake</option>}
            </select>
          </label>
          <label className="atlas-pick-field">
            <span>System</span>
            <select value={system} onChange={(e) => setSystem(e.target.value)}>
              <option value="">All systems</option>
              {zoneSystems.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="atlas-pick-field atlas-pick-search">
            <span>Search</span>
            <input type="search" placeholder="Schema, table or system" value={search} autoComplete="off" onChange={(e) => setSearch(e.target.value)} />
          </label>
        </form>
        <p className="atlas-pick-help">
          {zone === "source"
            ? `Tables in ${ctx.tenant.tenant_name}'s own systems, and in global tenants'.`
            : `Tables copied into the data lake, for ${ctx.tenant.tenant_name} and global tenants.`}
        </p>
        <div className="atlas-pick-count">
          <span><strong>{result?.total ?? 0}</strong> tables{search.trim() && ` match “${search.trim()}”`}</span>
          {pages > 1 && (
            <span className="atlas-pick-pages">
              <button className="button button-secondary button-small" type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
              <span>Page {page} of {pages}</span>
              <button className="button button-secondary button-small" type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
            </span>
          )}
        </div>
        <div className="workflow-table-scroll">
          <table className="enrichment-selection-table atlas-pick-table">
            <thead>
              <tr>
                <th>
                  {open.length > 0 && (
                    <input className="project-review-checkbox" type="checkbox" aria-label="Select all" checked={allOpen}
                           onChange={() => setPicks((now) => {
                             const next = new Map(now);
                             open.forEach((t) => (allOpen ? next.delete(t.object_id) : next.set(t.object_id, t)));
                             return next;
                           })} />
                  )}
                </th>
                <th>System</th><th>Connection</th><th>Schema</th><th>Table</th><th>Owner</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const already = inScope.has(rowKey(keyOfTable(t)));
                return (
                  <tr key={t.object_id} className={already ? "is-in-scope" : ""}>
                    <td>
                      <input className="project-review-checkbox" type="checkbox" aria-label={already ? "Already in scope" : "Select"}
                             checked={already || picks.has(t.object_id)} disabled={already} onChange={() => pick(t)} />
                    </td>
                    <td>{t.system_code}</td>
                    <td>{t.connection_code}</td>
                    <td>{t.object_schema}</td>
                    <th scope="row">{brk(t.object_name)}{already && <span className="atlas-chip is-muted">In scope</span>}</th>
                    <td>{t.source_tenant_name}</td>
                  </tr>
                );
              })}
              {result && rows.length === 0 && (
                <tr><td colSpan={6}><div className="surface-state compact">No table matches. Try another zone or search.</div></td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="atlas-pick-tray">
          {n ? (
            <>
              <span className="atlas-pick-tray-label">Chosen</span>
              {chosen.slice(0, 8).map((t) => (
                <span key={t.object_id} className="atlas-pick-chip">
                  {t.object_schema}.{t.object_name}
                  <button type="button" aria-label={`Remove ${t.object_schema}.${t.object_name}`} onClick={() => pick(t)}>×</button>
                </span>
              ))}
              {n > 8 && <span className="atlas-pick-more">and {n - 8} more</span>}
              <button type="button" className="text-action" onClick={() => setPicks(new Map())}>Clear</button>
            </>
          ) : (
            <span className="field-help">Nothing chosen yet. Your picks stay while you change the filters.</span>
          )}
        </div>
        <footer className="scope-add-actions">
          <span>{n} chosen · adding makes a draft change set</span>
          <button className="button button-primary" type="button" disabled={!n} onClick={() => onAdd(chosen)}>
            {n ? `Add ${n} ${n === 1 ? "table" : "tables"}` : "Add tables"}
          </button>
        </footer>
      </section>
    </div>
  );
}
