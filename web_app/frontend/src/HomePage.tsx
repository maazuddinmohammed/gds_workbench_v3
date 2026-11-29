// Home, as the prototype draws it: four tiles (projects, drafts waiting, the Run going, the metadata version), the
// tenant lock with its actions, and the systems that hold the tenant's tables. The data lake is left out: its tables
// are the tenant's Bronze copies, which come from the tenant's own systems (Nov 29, Maaz).

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { ChangeSetRow, Project, RunSummary } from "./api";
import { LockFocus } from "./Frame";
import { Ledger } from "./proto";
import { when } from "./ui";

type System = { system_code: string; system_name: string; system_type_code: string; connection_count: number;
  table_count: number; project_count: number; updated_time: string | null };

export function HomePage({ ctx, projects }: { ctx: Ctx; projects: Project[] }) {
  const [drafts, setDrafts] = useState<ChangeSetRow[]>([]);
  const [systems, setSystems] = useState<System[]>([]);
  const [going, setGoing] = useState<RunSummary | null>(null);
  const t = ctx.tenant.tenant_id;
  useEffect(() => {
    api<ChangeSetRow[]>("GET", `/api/tenants/${t}/change-sets?status=draft`).then(setDrafts).catch(ctx.showError);
    api<System[]>("GET", `/api/tenants/${t}/systems`)
      .then((rows) => setSystems(rows.filter((s) => s.system_type_code !== "DATA_LAKE"))).catch(ctx.showError);
    // One Run at a time per tenant (RUN-003): find it in the projects' newest Runs.
    Promise.all(projects.map((p) => api<RunSummary[]>("GET", `/api/projects/${p.project_id}/runs?limit=1`)))
      .then((lists) => setGoing(lists.flat().find((r) => r.run_status === "running") ?? null))
      .catch(ctx.showError);
  }, [t, projects]);
  return (
    <div className="tenant-home-page">
      <section className="atlas-tiles" aria-label="At a glance">
        <a className="atlas-tile" href="#/projects">
          <small>Projects</small><strong>{projects.length}</strong>
          <span>{projects.filter((p) => p.is_locked).length} locked</span>
        </a>
        <a className={`atlas-tile${drafts.length ? " is-amber" : ""}`} href="#/change-sets">
          <small>Drafts waiting</small><strong>{drafts.length}</strong>
          <span>{drafts.length ? `${drafts.map((d) => d.project_change_set_id).join(", ")} need a review` : "Nothing to review"}</span>
        </a>
        <a className={`atlas-tile${going ? " is-blue" : ""}`} href={going ? `#/run/${going.run_id}` : "#/overview"}>
          <small>Run</small><strong>{going ? `Run ${going.run_id}` : "None going"}</strong>
          <span>{going ? going.project_workflow : "One Run at a time per tenant"}</span>
        </a>
        <a className="atlas-tile" href="#/metadata">
          <small>Metadata</small><strong>v{ctx.tenant.tenant_metadata_version}</strong>
          <span>Catalog {ctx.tenant.is_metadata_locked ? "locked" : "open"} · {systems.length} systems</span>
        </a>
      </section>
      <LockFocus ctx={ctx} onLock={ctx.setLock} />
      <section className="systems-section" aria-labelledby="systems-heading">
        <header><div><h2 id="systems-heading">Systems</h2></div></header>
        <Ledger cols={6} scroll="table-scroll ledger-grid" label="Registered Systems" empty="No tables of this tenant in the catalog yet."
                head={<><th>System</th><th>Type</th><th>Connections</th><th>Registered tables</th><th>Used by Projects</th><th>Last metadata update</th></>}>
          {systems.map((s) => (
            <tr key={s.system_code}>
              <td><strong>{s.system_code}</strong></td>
              <td>{s.system_type_code}</td>
              <td>{s.connection_count}</td>
              <td>{s.table_count}</td>
              <td>{s.project_count}</td>
              <td>{when(s.updated_time) || "—"}</td>
            </tr>
          ))}
        </Ledger>
      </section>
    </div>
  );
}
