// Catalog, the Metadata page (core/metadata.py), as the prototype draws it: the tenant's catalog, read only, on the list
// page, in four groups (Reference, Foundational, Tables, Operational), each a row of sheets. Column headings are the
// catalog's own column names in words (Tenant Code); values are as stored, and — when empty. A sheet with many columns
// opens a row in the quick view. A table's quick view lists its first columns, and Show details opens the table's page
// (#/metadata/table/...), with the list kept behind it. #/metadata/system/ERP opens the tables of one system, as Home
// links to it. The Export and Import menus write the catalog as a GDS workbook and read one back (Gds.tsx).

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import { ExportMenu, ImportMenu } from "./Gds";
import { Icon } from "./icons";
import { Clip, ListPage, Nil, Props, Refresher, Table } from "./List";
import type { Col, Sheet } from "./List";
import type { Row } from "./Records";
import { num } from "./ui";

const GROUPS = { reference: "Reference", foundational: "Foundational", tables: "Tables", operational: "Operational" };
const heading = (k: string) => k.split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
const cell = (v: unknown): ReactNode => (v === null || v === undefined ? <Nil /> : Array.isArray(v) ? JSON.stringify(v) : typeof v === "number" ? num(v) : String(v));
const show = (k: string) => (k.endsWith("description") ? (r: Row) => <Clip text={r[k] as string | null} /> : (r: Row) => cell(r[k]));

/* Each sheet's own look: main is how many columns stay beside the quick view (a sheet without it has none), name is
   the column that names a row, mono the columns in the code font. */
const SHEETS: Record<string, { main?: number; name?: number; mono?: string[] }> = {
  "Agent Models": { main: 4, name: 1, mono: ["agent_model_name"] },
  Tenants: { main: 5, name: 1 },
  "System Notebook Paths": { mono: ["system_notebook_path"] },
  Connections: { main: 5, name: 2, mono: ["connection_code", "foreign_catalog"] },
  "Connection Locations": { main: 5, name: 2, mono: ["connection_code", "connection_location_storage_account", "connection_location_container", "connection_location_path", "connection_location_secret_reference"] },
  "Connection Values": { mono: ["connection_code", "connection_value"] },
  "Ingestion Lineage": { mono: ["source_schema", "target_schema"] },
  "Copy Groups": { mono: ["copy_group_name"] },
  Copies: { main: 6, name: 5, mono: ["copy_group_name", "source_table", "target_table"] },
  "Member Groups": { mono: ["member_group_name"] },
  Members: { mono: ["member_group_name", "member_attribute_name"] },
  "Process Groups": { mono: ["process_group_name", "copy_group_name"] },
  Processes: { main: 6, name: 5, mono: ["process_group_name", "connection_code", "object_name", "process_location", "process_executable"] },
};

function sheetOf(title: string, rows: Row[]): Sheet<Row> {
  const keys = Object.keys(rows[0] ?? {});
  const { main, name = 0, mono = [] } = SHEETS[title] ?? {};
  const at = new Map(rows.map((r, i) => [r, String(i)]));
  return {
    title, one: "row", many: "rows", none: "This sheet has no rows.", rows, x: true, nameKey: keys[name],
    cols: keys.map((k, j) => ({ key: k, label: heading(k), num: typeof rows[0][k] === "number", mono: mono.includes(k), pri: main && j >= main ? 3 : undefined, show: show(k) })),
    id: (r) => at.get(r)!, find: (r) => keys.map((k) => r[k]).join(" "),
    quick: main ? {
      where: () => title, name: (r) => String(r[keys[name]]), mono: mono.includes(keys[name]),
      body: (r) => <div className="qvb"><Props pairs={keys.map((k) => [heading(k), cell(r[k]), mono.includes(k)])} /></div>,
    } : undefined,
  };
}

/* Tables: one row per table. Tenant, System and Source Tenant Code fold into Connection Code until its button opens them. */
const CODES = ["tenant_code", "system_code", "source_tenant_code"];
const tableId = (r: Row) => `${r.connection_code}/${r.object_schema}/${r.object_name}`;
const tableProps = (r: Row): [string, ReactNode, boolean][] => Object.keys(r).map((k) => [heading(k), cell(r[k]), k === "object_schema" || k === "batch_attribute_name"]);
const attrCols = (rows: Row[]): Col<Row>[] => Object.keys(rows[0] ?? {}).map((k) => ({
  key: k, label: heading(k), num: k === "attribute_ordinal_position", mono: k === "attribute_name" || k === "attribute_data_type", show: show(k),
  pri: ["attribute_name", "attribute_data_type"].includes(k) ? undefined : ["attribute_ordinal_position", "attribute_nullability"].includes(k) ? 2 : 3,
}));

function useColumns(ctx: Ctx, r: Row) {
  const [cols, setCols] = useState<Row[] | null>(null);
  useEffect(() => {
    api<Row[]>("GET", `/api/tenants/${ctx.tenant.tenant_id}/metadata-columns?object_schema=${encodeURIComponent(String(r.object_schema))}&object_name=${encodeURIComponent(String(r.object_name))}`)
      .then(setCols).catch(ctx.showError);
  }, [ctx.tenant.tenant_id, r.object_schema, r.object_name]);
  return cols;
}

function TableQuick({ ctx, r }: { ctx: Ctx; r: Row }) {
  const cols = useColumns(ctx, r);
  const first = cols?.slice(0, 10) ?? [];
  return (
    <div className="qvb">
      <Props pairs={tableProps(r)} />
      {cols && (
        <>
          <h3>Columns<small>{first.length} of {cols.length}</small></h3>
          <Table label={`Columns of ${r.object_name}`} cols={attrCols(cols)} rows={first} small x />
          <a className="btn2 wide-btn" href={`#/metadata/table/${encodeURIComponent(tableId(r))}`}>See all {cols.length} columns</a>
        </>
      )}
    </div>
  );
}

function TablePage({ ctx, r }: { ctx: Ctx; r: Row }) {
  const cols = useColumns(ctx, r);
  return (
    <div className="doc full">
      <a className="backl" href="#/metadata"><Icon name="left" /><span>Back to Catalog</span></a>
      <p className="qvp top">{String(r.zone_code)} / {String(r.object_schema)}</p>
      <h1>{String(r.object_name)}</h1>
      <Props pairs={tableProps(r)} />
      {cols && (
        <>
          <h2>Columns<small>{cols.length}</small></h2>
          <Table label={`Columns of ${r.object_name}`} cols={attrCols(cols)} rows={cols} x />
        </>
      )}
    </div>
  );
}

export function MetadataPage({ ctx, args }: { ctx: Ctx; args: string[] }) {
  const t = ctx.tenant.tenant_id;
  const [names, setNames] = useState<Record<string, string[]>>({});
  const [group, setGroup] = useState("tables");
  const [data, setData] = useState<Record<string, Record<string, Row[]>>>({}); // each group's sheets, once read
  const [seen, setSeen] = useState(0);
  const [codes, setCodes] = useState(false);
  useEffect(() => { api<Record<string, string[]>>("GET", `/api/tenants/${t}/metadata`).then(setNames).catch(ctx.showError); }, [t]);
  useEffect(() => {
    const list = names[group];
    if (!list) return;
    Promise.all(list.map((n) => api<Row[]>("GET", `/api/tenants/${t}/metadata/${group}/${encodeURIComponent(n)}`)))
      .then((all) => setData((d) => ({ ...d, [group]: Object.fromEntries(list.map((n, i) => [n, all[i]])) })))
      .catch(ctx.showError);
  }, [t, names, group, seen]);
  if (!names.tables) return null;

  const [what, arg] = args;
  const table = what === "table" ? data.tables?.["All tables"]?.find((r) => tableId(r) === decodeURIComponent(arg)) : undefined;
  const w = codes ? "Hide Tenant, System and Source Tenant Code" : "Show Tenant, System and Source Tenant Code";
  const tableCols = (rows: Row[]): Col<Row>[] => Object.keys(rows[0] ?? {}).filter((k) => codes || !CODES.includes(k)).map((k) => ({
    key: k, label: heading(k), num: k === "attribute_count", mono: k === "object_schema", show: show(k), cls: CODES.includes(k) ? "cg" : undefined,
    pri: CODES.includes(k) || k === "connection_code" || k === "object_schema" ? 2 : k === "object_name" || k === "zone_code" ? undefined : 3,
    head: k === "connection_code" && (
      <button className="cgx" type="button" aria-expanded={codes} aria-label={w} title={w} onClick={() => setCodes(!codes)}>
        <Icon name={codes ? "minus" : "plus"} />{!codes && <small>3</small>}
      </button>
    ),
  }));
  const tableSheet = (title: string, rows: Row[]): Sheet<Row> => ({
    title, one: "table", many: "tables", none: "This sheet has no tables.", rows, cols: tableCols(rows), nameKey: "object_name", x: true,
    id: tableId, find: (r) => `${r.object_schema} ${r.object_name}`,
    filters: [{ key: "system_code", label: "System", all: "All systems", options: [...new Set(rows.map((r) => String(r.system_code)))].sort().map((s) => [s, s]) }],
    quick: {
      where: (r) => `${r.zone_code} / ${r.object_schema}`, name: (r) => String(r.object_name), open: (r) => `#/metadata/table/${encodeURIComponent(tableId(r))}`,
      body: (r) => <TableQuick key={tableId(r)} ctx={ctx} r={r} />,
    },
  });
  const sheets = data[group];
  const tabs = Object.fromEntries(names[group].map((n) => {
    const rows = sheets?.[n] ?? [];
    return [n, group === "tables" && n !== "Ingestion Lineage" ? tableSheet(n, rows) : sheetOf(n, rows)];
  }));
  return (
    <>
      <div hidden={!!table}>
        <ListPage title="Catalog" tabs={tabs} groups={{ tabs: GROUPS, on: group, pick: setGroup }} f={what === "system" ? { system_code: decodeURIComponent(arg) } : undefined}
                  refresh={<Refresher data={sheets} onClick={() => setSeen((n) => n + 1)} />}
                  actions={<><span className="pver">Version {ctx.tenant.tenant_metadata_version}</span><ExportMenu ctx={ctx} /><ImportMenu ctx={ctx} /></>} />
      </div>
      {table && <TablePage ctx={ctx} r={table} />}
    </>
  );
}
