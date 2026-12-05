// Access, as the prototype draws it: the tenant's people with their role, MCP access (ACCESS-004) and SQL access
// (ACCESS-010), and the locks on the metadata catalog (CHANGE-SET-011) and on each project (CHANGE-SET-004). Only a
// Tenant Admin opens it (ACCESS-002). Changes are saved at once, without the tenant lock (Nov 29, Maaz). The user load
// adds the people; nobody is added or removed here.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { Project } from "./api";
import { ActTag, ListPage, Props, Refresher, Sel, Tag } from "./List";
import type { Sheet } from "./List";
import { when } from "./ui";

type Member = {
  principal_display_name: string; principal_email: string; tenant_role: string; mcp_access_enabled: boolean; sql_access_enabled: boolean;
  is_active: boolean; granted_time: string; granted_by_display_name: string;
};
type LockRow = { id: string; name: string; kind: string; version: number; stops: string; locked: boolean; set: (on: boolean) => Promise<unknown> };
const ROLE: Record<string, string> = { viewer: "Viewer", developer: "Developer", tenant_admin: "Tenant Admin" };

const Switch = ({ on, label, words = ["On", "Off"], onChange }: { on: boolean; label: string; words?: [string, string]; onChange: (on: boolean) => void }) => (
  <label className="swt">
    <input type="checkbox" role="switch" aria-label={label} checked={on} onChange={(e) => onChange(e.target.checked)} />
    <i aria-hidden="true" /><span>{on ? words[0] : words[1]}</span>
  </label>
);

/** What a person can do in the tenant, from their role and switches, in the words of the rules. */
function canDo(m: Member): [string, boolean, string][] {
  if (!m.is_active) return [["Web app", false, "No access while inactive (ACCESS-001)."], ["VS Code", false, "No access while inactive."], ["Own SQL", false, "No access while inactive."]];
  const web = { viewer: "Reads everything. Changes nothing (ACCESS-002).", developer: "Reads, takes the tenant lock, runs steps, and applies or rejects change sets.",
    tenant_admin: "All a Developer does, and manages people, roles and locks here." }[m.tenant_role] ?? "";
  const mcp = !m.mcp_access_enabled ? "Refused: MCP access is off (ACCESS-004)."
    : m.tenant_role === "viewer" ? "Reads through MCP. Pull works; push needs Developer." : "Works through MCP: pull, check and push.";
  const sql = !m.mcp_access_enabled ? "Refused: MCP access comes first (ACCESS-004)."
    : m.sql_access_enabled ? "Runs their own SQL on Databricks through MCP." : "Refused: SQL access is off (ACCESS-010).";
  return [["Web app", true, web], ["VS Code", m.mcp_access_enabled, mcp], ["Own SQL", m.mcp_access_enabled && m.sql_access_enabled, sql]];
}

export function TenantAccessPage({ ctx, projects }: { ctx: Ctx; projects: Project[] }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [seen, setSeen] = useState(0);
  const admin = ctx.tenant.permissions.includes("MANAGE_TENANT");
  useEffect(() => {
    if (admin) api<Member[]>("GET", `/api/tenants/${ctx.tenant.tenant_id}/members`).then(setMembers).catch(ctx.showError);
  }, [ctx.tenant.tenant_id, seen]);
  if (!admin) return <div className="doc"><h1>Access</h1><p className="note stop">ACCESS-002: only a Tenant Admin can open Access.</p></div>;

  const t = ctx.tenant.tenant_id;
  const code = ctx.tenant.tenant_code;
  const saved = (note: string) => () => { ctx.tell(note); setSeen((n) => n + 1); ctx.refresh(); };
  const setMember = (m: Member, change: Partial<Member>, note: string) =>
    api("PUT", `/api/tenants/${t}/members`, { principal_email: m.principal_email, ...change }).then(saved(note)).catch(ctx.showError);
  const lockRow = (row: LockRow) => (on: boolean) => row.set(on).then(saved(row.kind === "Catalog" ? `The metadata catalog is ${on ? "locked" : "open"}.` : `${row.name} is ${on ? "locked" : "open"}.`)).catch(ctx.showError);
  const locks: LockRow[] = [
    { id: "catalog", name: "Metadata catalog", kind: "Catalog", version: ctx.tenant.tenant_metadata_version, locked: ctx.tenant.is_metadata_locked,
      stops: "No metadata change set can be applied (CHANGE-SET-011).", set: (on) => api("PUT", `/api/tenants/${t}/catalog-lock`, { is_locked: on }) },
    ...projects.map((p) => ({ id: String(p.project_id), name: p.project_name, kind: "Project", version: p.project_version, locked: p.is_locked,
      stops: "Nothing in the project can change (CHANGE-SET-004).", set: (on: boolean) => api("PUT", `/api/projects/${p.project_id}/lock`, { is_locked: on }) })),
  ];

  const people: Sheet<Member> = {
    title: "People", one: "person", many: "people", none: "No members yet.", x: true, rows: members, nameKey: "principal_display_name",
    id: (m) => m.principal_email, find: (m) => `${m.principal_display_name} ${m.principal_email}`,
    filters: [
      { key: "tenant_role", label: "Tenant role", all: "All roles", options: Object.entries(ROLE) },
      { key: "is_active", label: "Status", all: "All statuses", options: [["true", "Active"], ["false", "Inactive"]] },
    ],
    cols: [
      { key: "principal_display_name", label: "Person", show: (m) => <>{m.principal_display_name}{m.principal_email === ctx.user.email && <span className="dim"> · You</span>}</> },
      { key: "principal_email", label: "Email", dim: true, pri: 2 },
      { key: "tenant_role", label: "Tenant role", show: (m) => (
        <Sel label={`Tenant role of ${m.principal_display_name}`} value={m.tenant_role} options={Object.entries(ROLE)}
             onChange={(v) => setMember(m, { tenant_role: v }, `${m.principal_display_name} is now ${ROLE[v]}.`)} />
      ) },
      { key: "mcp_access_enabled", label: "MCP access", show: (m) => (
        <Switch on={m.mcp_access_enabled} label={`MCP access for ${m.principal_display_name}`}
                onChange={(on) => setMember(m, { mcp_access_enabled: on }, `MCP access for ${m.principal_display_name} is ${on ? "on" : "off"}.`)} />
      ) },
      { key: "sql_access_enabled", label: "SQL access", show: (m) => (
        <Switch on={m.sql_access_enabled} label={`SQL access for ${m.principal_display_name}`}
                onChange={(on) => setMember(m, { sql_access_enabled: on }, `SQL access for ${m.principal_display_name} is ${on ? "on" : "off"}.`)} />
      ) },
      { key: "is_active", label: "Status", show: (m) => <ActTag on={m.is_active} /> },
      { key: "granted_time", label: "Added", dim: true, pri: 2, show: (m) => when(m.granted_time) },
    ],
    quick: {
      where: (m) => `${ROLE[m.tenant_role]} · ${code}`, name: (m) => m.principal_display_name, sub: (m) => <ActTag on={m.is_active} />,
      body: (m) => (
        <div className="qvb">
          <Props pairs={[["Email", m.principal_email], ["Tenant role", ROLE[m.tenant_role]], ["MCP access", m.mcp_access_enabled ? "On" : "Off"],
                         ["SQL access", m.sql_access_enabled ? "On" : "Off"], ["Added", `${when(m.granted_time)} by ${m.granted_by_display_name}`]]} />
          <h3>What {m.principal_display_name.split(" ")[0]} can do in {code}</h3>
          <ul className="cando">
            {canDo(m).map(([w, ok, text]) => <li key={w}>{ok ? <Tag cls="ok">Yes</Tag> : <Tag cls="off">No</Tag>}<b>{w}</b><span>{text}</span></li>)}
          </ul>
        </div>
      ),
    },
  };
  const lockSheet: Sheet<LockRow> = {
    title: "Locks", one: "lock", many: "locks", none: "Nothing to lock.", rows: locks, nameKey: "name", id: (r) => r.id, find: (r) => r.name,
    link: (r) => (r.kind === "Catalog" ? "#/metadata" : `#/project/${r.id}`),
    cols: [
      { key: "name", label: "What" }, { key: "kind", label: "Kind" }, { key: "version", label: "Version", num: true },
      { key: "stops", label: "What the lock stops", wrap: true, pri: 2 },
      { key: "locked", label: "Status", show: (r) => <Switch on={r.locked} label={`Lock ${r.name}`} words={["Locked", "Open"]} onChange={lockRow(r)} /> },
    ],
  };
  return (
    <ListPage title="Access" tabs={{ people, locks: lockSheet }}
              refresh={<Refresher data={members} onClick={() => { setSeen((n) => n + 1); ctx.refresh(); }} />}
              actions={<span className="pver">People come from the user load</span>} />
  );
}
