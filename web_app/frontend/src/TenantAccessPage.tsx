// Tenant Access, as the prototype draws it: the tenant's people with role, MCP access and SQL access (ACCESS-010), the
// metadata catalog lock, and each project's lock. A Tenant Admin changes them here, saved at once without the tenant
// lock (Nov 29, Maaz; ACCESS-002). The user load adds the people.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { Project } from "./api";
import { Ledger, Tabs } from "./proto";
import { RefreshButton } from "./ui";

type Member = { principal_display_name: string; principal_email: string; tenant_role: string; mcp_access_enabled: boolean; sql_access_enabled: boolean; is_active: boolean };
const ROLE: Record<string, string> = { viewer: "Viewer", developer: "Developer", tenant_admin: "Tenant Admin" };

const Switch = ({ on, label, words = ["On", "Off"], onChange, title }: {
  on: boolean; label: string; words?: [string, string]; onChange?: (on: boolean) => void; title?: string;
}) => (
  <label className="atlas-switch" title={title}>
    <input type="checkbox" aria-label={label} checked={on} disabled={!onChange} onChange={(e) => onChange?.(e.target.checked)} />
    <span className="atlas-switch-track" /><span>{on ? words[0] : words[1]}</span>
  </label>
);

export function TenantAccessPage({ ctx, projects }: { ctx: Ctx; projects: Project[] }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [tab, setTab] = useState<"people" | "metadata-lock" | "project-locks">("people");
  const [seen, setSeen] = useState(0);
  const admin = ctx.tenant.permissions.includes("MANAGE_TENANT");
  useEffect(() => {
    if (admin) api<Member[]>("GET", `/api/tenants/${ctx.tenant.tenant_id}/members`).then(setMembers).catch(ctx.showError);
  }, [ctx.tenant.tenant_id, seen]);
  if (!admin) return <div className="surface-state">ACCESS-002: only a Tenant Admin can open Tenant Access.</div>;
  const t = ctx.tenant.tenant_id;
  const saved = (note: string) => () => { ctx.tell(note); setSeen((n) => n + 1); ctx.refresh(); };
  const setMember = (m: Member, change: Partial<Member>, note: string) =>
    api("PUT", `/api/tenants/${t}/members`, { principal_email: m.principal_email, ...change }).then(saved(note)).catch(ctx.showError);
  return (
    <div className="tenant-access-page workflow-command-center">
      <header className="workspace-toolbar">
        <div className="workflow-command-context"><h1>Tenant Access</h1></div>
        <div className="workflow-command-actions"><span className="workflow-activity-slot" /><RefreshButton onClick={() => setSeen((n) => n + 1)} /></div>
      </header>
      <Tabs cls="metadata-category-tabs atlas-access-tabs" value={tab} onChange={setTab}
            items={[["people", "People", members.length], ["metadata-lock", "Metadata lock"], ["project-locks", "Project locks", projects.length]]} />
      {tab === "people" && (
        <Ledger cols={5} scroll="table-scroll ledger-grid" label="People in this tenant" empty="No members yet."
                head={<><th>User</th><th>Tenant role</th><th>MCP access</th><th>SQL access</th><th>Status</th></>}>
          {members.map((m) => (
            <tr key={m.principal_email}>
              <td><strong>{m.principal_display_name}</strong><small>{m.principal_email}</small></td>
              <td><select aria-label={`Tenant role of ${m.principal_display_name}`} value={m.tenant_role}
                          onChange={(e) => setMember(m, { tenant_role: e.target.value }, `${m.principal_display_name} is now ${ROLE[e.target.value]}.`)}>
                {Object.entries(ROLE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select></td>
              <td><Switch on={m.mcp_access_enabled} label={`MCP access for ${m.principal_display_name}`}
                          onChange={(on) => setMember(m, { mcp_access_enabled: on }, `MCP access for ${m.principal_display_name} is ${on ? "on" : "off"}.`)} /></td>
              <td><Switch on={m.sql_access_enabled} label={`SQL access for ${m.principal_display_name}`}
                          onChange={(on) => setMember(m, { sql_access_enabled: on }, `SQL access for ${m.principal_display_name} is ${on ? "on" : "off"}.`)} /></td>
              <td>{m.is_active ? "Active" : "Inactive"}</td>
            </tr>
          ))}
        </Ledger>
      )}
      {tab === "metadata-lock" && (
        <Ledger cols={3} scroll="table-scroll ledger-grid" cls="atlas-locks-table" label="Metadata lock" head={<><th>Catalog</th><th>What the lock stops</th><th>Status</th></>}>
          {[<tr key="catalog">
            <td><strong>Metadata catalog of {ctx.tenant.tenant_name}</strong><small>Version {ctx.tenant.tenant_metadata_version}</small></td>
            <td>No metadata change set can be applied (CHANGE-SET-011).</td>
            <td><Switch on={ctx.tenant.is_metadata_locked} label="Lock the metadata catalog" words={["Locked", "Open"]}
                        onChange={(on) => api("PUT", `/api/tenants/${t}/catalog-lock`, { is_locked: on })
                          .then(saved(on ? "The metadata catalog is locked." : "The metadata catalog is open.")).catch(ctx.showError)} /></td>
          </tr>]}
        </Ledger>
      )}
      {tab === "project-locks" && (
        <Ledger cols={4} scroll="table-scroll ledger-grid" cls="atlas-locks-table" label="Project locks" empty="No active project."
                head={<><th>Project</th><th>Version</th><th>What the lock stops</th><th>Status</th></>}>
          {projects.map((p) => (
            <tr key={p.project_id}>
              <td><strong>{p.project_name}</strong><small>{p.project_description}</small></td>
              <td>{p.project_version}</td>
              <td>Nothing in the project can change (CHANGE-SET-004).</td>
              <td><Switch on={p.is_locked} label={`Lock project ${p.project_name}`} words={["Locked", "Open"]}
                          onChange={(on) => api("PUT", `/api/projects/${p.project_id}/lock`, { is_locked: on })
                            .then(saved(`${p.project_name} is ${on ? "locked" : "open"}.`)).catch(ctx.showError)} /></td>
            </tr>
          ))}
        </Ledger>
      )}
    </div>
  );
}
