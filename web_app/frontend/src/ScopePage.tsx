// The Scope page, as the prototype draws it: the project's scope tables on the shared list (in scope, or inactive on
// their own tab), pick rows to lock or unlock them or switch them off or on, or add tables from the catalog. Every
// change becomes a draft change set and opens in the draft's pop-up; nothing is saved until it is applied.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { CatalogTable, ScopeTable, TablePage } from "./api";
import { makeDraft } from "./Edit";
import { Icon } from "./icons";
import { ActTag, Dialog, DialogHead, ListPage, LockTag, Props, Refresher, Tag, ZoneTag } from "./List";
import type { Sheet } from "./List";
import { addRecords, editRecords, keyOfTable, rowKey } from "./scopeChanges";
import { Banners, num, useDrafts, whyNoChange } from "./ui";

const tables = (n: number) => `${num(n)} ${n === 1 ? "table" : "tables"}`;

export function ScopePage({ ctx }: { ctx: Ctx }) {
  const [scope, setScope] = useState<ScopeTable[]>([]);
  const [adding, setAdding] = useState(false);
  const [seen, setSeen] = useState(0);
  const drafts = useDrafts(ctx);
  const why = whyNoChange(ctx);

  useEffect(() => {
    api<ScopeTable[]>("GET", `/api/projects/${ctx.projectId}/scope?include_switched_off=true`).then(setScope).catch(ctx.showError);
  }, [ctx.projectId, ctx.project?.project_version, seen]);

  const act = (label: string, verb: string, change: { is_active?: boolean; is_locked?: boolean }): [string, (rows: ScopeTable[]) => void] =>
    [label, (rows) => makeDraft(ctx, "project_input_scope", editRecords(rows, change), `${verb} ${tables(rows.length)} in Scope`)];
  const systems = [...new Set(scope.map((t) => t.source_system_code))].sort().map((s): [string, string] => [s, s]);
  const sheet = (title: string, on: boolean): Sheet<ScopeTable> => ({
    title, one: "table", many: "tables", rows: scope.filter((t) => t.is_active === on), id: rowKey, nameKey: "object_name",
    find: (t) => `${t.object_schema}.${t.object_name} ${t.source_system_code}`,
    cols: [
      { key: "source_tenant_code", label: "Tenant", pri: 2 },
      { key: "source_system_code", label: "System" },
      { key: "object_schema", label: "Schema", mono: true, pri: 2 },
      { key: "object_name", label: "Table", mono: true, show: (t) => <>{t.object_name}{!t.table_is_active && <> <Tag cls="off">Off in the catalog</Tag></>}</> },
      { key: "zone_code", label: "Zone", pri: 2, show: (t) => <ZoneTag zone={t.zone_code} /> },
      { key: "is_locked", label: "Lock", show: (t) => (t.is_locked ? <LockTag /> : <span className="dim">Open</span>) },
    ],
    filters: [
      { key: "source_system_code", label: "System", all: "All systems", options: systems },
      { key: "zone_code", label: "Zone", all: "All zones", options: [["source", "Source"], ["bronze", "Bronze"]] },
      { key: "is_locked", label: "Lock", all: "All lock states", options: [["true", "Locked"], ["false", "Open"]] },
    ],
    none: on ? "No tables in scope yet. Add tables from the catalog." : "No table was taken out of scope.",
    pick: { why, acts: [act("Lock selected", "Lock", { is_locked: true }), act("Unlock selected", "Unlock", { is_locked: false }),
      on ? act("Deactivate selected", "Deactivate", { is_active: false }) : act("Activate selected", "Activate", { is_active: true })] },
    quick: {
      where: (t) => `${t.source_system_code} · ${t.zone_code[0].toUpperCase() + t.zone_code.slice(1)} · ${t.object_schema}`,
      name: (t) => t.object_name, mono: true, sub: (t) => <><ActTag on={t.is_active} />{t.is_locked && <LockTag />}</>,
      body: (t) => (
        <div className="qvb">
          <p className="qvd">{t.object_description || <span className="nil">No definition yet.</span>}</p>
          <Props pairs={[["Connection", t.connection_code, true], ["Columns", num(t.column_count)], ["Batch column", t.batch_attribute_name, true]]} />
        </div>
      ),
      // the catalog holds the tenant's own tables: a global tenant's table has no page there
      open: (t) => (t.source_tenant_code === ctx.tenant.tenant_code
        ? `#/metadata/table/${encodeURIComponent(`${t.connection_code}/${t.object_schema}/${t.object_name}`)}` : undefined),
    },
  });

  return (
    <>
      <ListPage title="Scope" refresh={<Refresher data={scope} onClick={() => setSeen((n) => n + 1)} />} banner={<Banners ctx={ctx} drafts={drafts} />}
                actions={<button className="btn" type="button" disabled={!!why} title={why} onClick={() => setAdding(true)}><Icon name="plus" /><span>Add tables</span></button>}
                tabs={{ on: sheet("In scope", true), off: sheet("Inactive", false) }} />
      {adding && (
        <AddTables ctx={ctx} scope={scope} onClose={() => setAdding(false)}
                   onAdd={(picks) => makeDraft(ctx, "project_input_scope", addRecords(scope, picks), `Add ${tables(picks.length)} to Scope`)} />
      )}
    </>
  );
}

// Add tables: pick Source or Bronze tables of this tenant (and of global tenants) from the catalog, 50 a page.
// Picks stay while the zone, search or page changes.
function AddTables({ ctx, scope, onClose, onAdd }: { ctx: Ctx; scope: ScopeTable[]; onClose: () => void; onAdd: (picks: CatalogTable[]) => void }) {
  const [zone, setZone] = useState<"source" | "bronze">("source");
  const [search, setSearch] = useState("");
  const [system, setSystem] = useState("");
  const [systems, setSystems] = useState<{ system_code: string }[]>([]);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<TablePage | null>(null);
  const [picks, setPicks] = useState<Map<number, CatalogTable>>(new Map());
  const inScope = new Set(scope.filter((t) => t.is_active).map(rowKey));
  const why = whyNoChange(ctx);

  // The tenant's own systems, from its connections. Both zones pick from them: a Bronze copy sits on the data lake
  // but is found by the system it was ingested from.
  useEffect(() => { api<typeof systems>("GET", `/api/tenants/${ctx.tenant.tenant_id}/systems`).then(setSystems).catch(ctx.showError); }, []);
  useEffect(() => setPage(1), [zone, search, system]);
  useEffect(() => {
    const query = new URLSearchParams({ zones: zone, page: String(page), search, ...(system ? { system_code: system } : {}) });
    api<TablePage>("GET", `/api/tenants/${ctx.tenant.tenant_id}/tables?${query}`).then(setResult).catch(ctx.showError);
  }, [zone, search, system, page]);
  const lake = ctx.tenant.data_lake_connection?.tenant_code;

  const pick = (t: CatalogTable) =>
    setPicks((now) => { const next = new Map(now); if (next.has(t.object_id)) next.delete(t.object_id); else next.set(t.object_id, t); return next; });
  const rows = result?.tables ?? [];
  const open = rows.filter((t) => !inScope.has(rowKey(keyOfTable(t))));
  const allOpen = open.length > 0 && open.every((t) => picks.has(t.object_id));
  const pages = result ? Math.max(1, Math.ceil(result.total / result.page_size)) : 1;
  const chosen = [...picks.values()];
  const n = chosen.length;
  const q = search.trim();

  return (
    <Dialog label="Add tables" cls="wide" onClose={onClose}>
      <div className="gds">
        <DialogHead eyebrow="Scope · pick from the catalog" title="Add tables" onClose={onClose} />
        <div className="atf">
          <fieldset className="seg">
            <legend>Zone</legend>
            <span>
              {(["source", "bronze"] as const).map((z) => (
                <label key={z}><input type="radio" name="at-zone" checked={z === zone} onChange={() => setZone(z)} /><span>{z === "source" ? "Source" : "Bronze"}</span></label>
              ))}
            </span>
          </fieldset>
          <label className="fld"><span>Tenant</span>
            <span className="sel big">
              <select disabled value={zone === "source" ? ctx.tenant.tenant_code : lake ?? ""}>
                <option value={ctx.tenant.tenant_code}>{ctx.tenant.tenant_code}</option>
                {lake && <option value={lake}>{lake}</option>}
              </select>
              <Icon name="down" />
            </span>
          </label>
          <label className="fld"><span>System</span>
            <span className="sel big">
              <select value={system} onChange={(e) => setSystem(e.target.value)}>
                <option value="">All systems</option>
                {systems.map((s) => <option key={s.system_code} value={s.system_code}>{s.system_code}</option>)}
              </select>
              <Icon name="down" />
            </span>
          </label>
          <label className="fld grow"><span>Search</span>
            <input type="search" value={search} placeholder="Schema, table or system" autoComplete="off" onChange={(e) => setSearch(e.target.value)} />
          </label>
        </div>
        <section className="pks">
          <header>
            <b>{tables(result?.total ?? 0)}{q && ` match “${q}”`}</b>
            {pages > 1 && (
              <span className="pager">
                <button className="ib" type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><Icon name="left" /></button>
                <span>Page {page} of {pages}</span>
                <button className="ib" type="button" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)}><Icon name="right" /></button>
              </span>
            )}
          </header>
          <div className="tw pkt">
            <table className="tbl sm">
              <thead>
                <tr>
                  <th className="ck">
                    <input type="checkbox" className="cbx" aria-label="Select all on this page" checked={allOpen} disabled={!open.length}
                           onChange={() => setPicks((now) => {
                             const next = new Map(now);
                             open.forEach((t) => (allOpen ? next.delete(t.object_id) : next.set(t.object_id, t)));
                             return next;
                           })} />
                  </th>
                  <th>System</th><th>Connection</th><th>Schema</th><th>Table</th><th className="p2">Owner</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => {
                  const already = inScope.has(rowKey(keyOfTable(t)));
                  return (
                    <tr key={t.object_id} className={already ? "off" : undefined}>
                      <td className="ck">
                        <input type="checkbox" className="cbx" aria-label={already ? "Already in scope" : `Select ${t.object_name}`}
                               checked={already || picks.has(t.object_id)} disabled={already} onChange={() => pick(t)} />
                      </td>
                      <td>{t.source_system_code}</td>
                      <td className="mono">{t.connection_code}</td>
                      <td className="mono">{t.object_schema}</td>
                      <th scope="row" className="mono">{t.object_name}{already && <> <Tag cls="ok">In scope</Tag></>}</th>
                      <td className="p2">{t.source_tenant_name}</td>
                    </tr>
                  );
                })}
                {result && !rows.length && <tr><td colSpan={6} className="quiet">Nothing matches.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
        <div className="tray">
          {n ? (
            <>
              <b>Chosen</b>
              {chosen.slice(0, 8).map((t) => (
                <span key={t.object_id} className="tchip">
                  {t.object_schema}.{t.object_name}
                  <button type="button" aria-label={`Remove ${t.object_name}`} onClick={() => pick(t)}><Icon name="close" /></button>
                </span>
              ))}
              {n > 8 && <span>and {n - 8} more</span>}
              <button className="btn2 ghost sm" type="button" onClick={() => setPicks(new Map())}>Clear</button>
            </>
          ) : <span className="dim">Nothing chosen yet. Your picks stay while you change the filters.</span>}
        </div>
        <div className="dlgf">
          <p className="dlfn">{n} chosen · adding makes a draft change set</p>
          <button className="btn2" type="button" onClick={onClose}>Cancel</button>
          <button className="btn" type="button" disabled={!!why || !n} title={why || (n ? undefined : "Choose a table first.")} onClick={() => onAdd(chosen)}>
            Add {n ? tables(n) : "tables"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
