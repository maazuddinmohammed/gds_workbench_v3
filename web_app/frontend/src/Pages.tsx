// The smaller pages: the project's overview, the tenant's projects and change sets, one Run.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api, asChangeSet } from "./api";
import type { ChangeSet, Project, RunSummary } from "./api";
import { STATE_WORD, stateOf, workflowsOf } from "./Frame";
import { sourceName, StatusBadge } from "./Review";
import { RunDetail } from "./RunPanel";
import { Badge, DraftBanner, num, RefreshButton, useWaitingDraft, when, whyNoChange } from "./ui";
import type { BadgeKind } from "./ui";

// The project's step coverage, as the prototype's Overview: for each step how much it covers, how its newest Run
// ended and where to go next.
export function OverviewPage({ ctx }: { ctx: Ctx }) {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const draft = useWaitingDraft(ctx);
  useEffect(() => {
    api<RunSummary[]>("GET", `/api/projects/${ctx.projectId}/runs?limit=500`).then(setRuns).catch(ctx.showError);
  }, [ctx.projectId, ctx.project?.project_version]);
  const p = ctx.project;
  if (!p) return null;
  const n = p.row_counts;
  const cfg = p.project_config ?? {};
  const schemas = (list?: { schema_name: string }[]) => (list ?? []).map((x) => <li key={x.schema_name}>{x.schema_name}</li>);
  const coverage = (a: string, b?: string) => <span className="workflow-coverage"><strong>{a}</strong>{b && <small>{b}</small>}</span>;
  const state = (kind: BadgeKind, label: string, small?: string) => (
    <span className="workflow-state-cell"><Badge kind={kind}>{label}</Badge>{small && <small>{small}</small>}</span>
  );

  function live(key: string, label: string, workflows = workflowsOf(key)) {
    const run = runs.find((r) => workflows.includes(r.project_workflow));
    const s = stateOf(run);
    const at = run && `Run ${run.run_id} · ${when(run.completed_time ?? run.started_time)}`;
    const kind: BadgeKind = s === "complete" ? "success" : s === "failed" || s === "stopped" ? "danger" : s === "none" ? "neutral" : "warning";
    if (s === "waiting")
      return [state(kind, STATE_WORD[s], `Change set ${run!.project_change_set_id}`),
        <button className="text-action" type="button" onClick={() => ctx.openDraft(run!.project_change_set_id!)}>Review change set {run!.project_change_set_id}</button>];
    return [state(kind, STATE_WORD[s], at), <a href={`#/${key}`} className="text-action">Open {label}</a>];
  }
  const ready = (count: number, key: string, label: string) =>
    [count ? state("success", "Ready") : state("neutral", "Not started"), <a href={`#/${key}`} className="text-action">Open {label}</a>];

  const rows: [string, React.ReactNode, React.ReactNode[]][] = [
    ["Scope", coverage(`${num(n.project_input_scope)} tables`), ready(n.project_input_scope, "scope", "Scope")],
    ["Context", coverage(`${num(n.context_record)} context`), ready(n.context_record, "context", "Context")],
    ["Profiling", coverage(`${num(n.attribute_profile)} columns measured`), live("step/profiling", "Profiling")],
    ["Enrichment", coverage(`${num(n.object_enrichment)} of ${num(n.project_input_scope)} tables`), live("step/enrichment", "Enrichment")],
    ["Relationships", coverage(`${num(n.analysis_result)} found`), live("step/relationships", "Relationships")],
    ["Subject areas", coverage(`${num(n.subject_area)} areas`), live("step/subject-areas", "Subject areas")],
    ["Silver model", coverage(`${num(n.operational_entity)} entities`), live("step/op-model", "Silver model")],
    ["Gold model", coverage(`${num(n.dimensional_entity)} entities`), live("step/dim-model", "Gold model")],
    ["Silver mapping", coverage(`${num(n.operational_object_mapping)} mappings`, "by entity and system"), live("step/op-mapping", "Silver mapping")],
    ["Gold mapping", coverage(`${num(n.dimensional_object_mapping)} mappings`, "by entity and system"), live("step/dim-mapping", "Gold mapping")],
    ["Code", coverage(`${num(n.operational_code + n.dimensional_code)} SQL files`, `${num(n.operational_code)} Silver · ${num(n.dimensional_code)} Gold`), live("step/op-code", "Code", [...workflowsOf("step/op-code"), ...workflowsOf("step/dim-code")])],
    ["Validation", coverage(`${num(n.operational_validation_check + n.dimensional_validation_check)} checks`,
      `${num(n.operational_validation_check)} Silver · ${num(n.dimensional_validation_check)} Gold`), live("step/op-validation", "Validation", [...workflowsOf("step/op-validation"), ...workflowsOf("step/dim-validation")])],
  ];

  return (
    <div className="project-overview">
      <h1 className="project-section-title sr-only">Overview</h1>
      <header className="workspace-toolbar">
        <div className="workflow-command-context"><span>Step coverage</span></div>
        <div className="workflow-command-actions"><RefreshButton onClick={ctx.refresh} /></div>
      </header>
      <DraftBanner ctx={ctx} draft={draft} />
      <header className="project-overview-header" aria-label="Project summary">
        <dl className="project-overview-schemas">
          <div><dt>Silver schemas</dt><dd><ul role="list">{schemas(cfg.operational_schemas)}</ul></dd></div>
          <div><dt>Gold schemas</dt><dd><ul role="list">{schemas(cfg.dimensional_schemas)}</ul></dd></div>
        </dl>
        <dl className="project-overview-meta">
          <div><dt>Status</dt><dd><Badge kind={p.is_locked ? "warning" : "success"}>{p.is_locked ? "Locked" : "Active"}</Badge></dd></div>
          <div><dt>Version</dt><dd>{p.project_version}</dd></div>
        </dl>
      </header>
      <section className="workflow-ledger">
        <div className="table-scroll ledger-grid" role="region" tabIndex={0} aria-label="Step coverage">
          <table>
            <thead><tr><th>Step</th><th>Coverage</th><th>State / latest Run</th><th>Next</th></tr></thead>
            <tbody>
              {rows.map(([step, cov, [cell, next]]) => (
                <tr key={step}><td><strong>{step}</strong></td><td>{cov}</td><td>{cell}</td><td>{next}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// #/projects/new opens Create Project, from here or from the + beside Projects in the sidebar.
export function ProjectsPage({ ctx, projects, creating, onOpen }: { ctx: Ctx; projects: Project[]; creating: boolean; onOpen: (id: number) => void }) {
  const why = whyNoChange(ctx);
  return (
    <section className="projects-page" aria-labelledby="projects-heading">
      <header className="projects-commandbar">
        <div><h1 id="projects-heading">Projects</h1></div>
        <div className="projects-ledger-actions">
          <button className="button button-primary button-small" type="button" disabled={!!why} title={why} onClick={() => ctx.go("#/projects/new")}>Create Project</button>
        </div>
      </header>
      {creating && <CreateProject ctx={ctx} onClose={() => ctx.go("#/projects")}
                                  onCreated={(id) => { ctx.refresh(); onOpen(id); ctx.go("#/overview"); }} />}
      <div className="projects-table-scroll table-scroll ledger-grid" role="region" tabIndex={0} aria-label="Projects">
        <table>
          <thead><tr><th>Project</th><th>Version</th><th>Lock status</th><th>Actions</th></tr></thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.project_id}>
                <td><span className="project-name"><strong>{p.project_name}</strong><span>{p.project_description}</span></span></td>
                <td>v{p.project_version}</td>
                <td><Badge kind={p.is_locked ? "warning" : "neutral"}>{p.is_locked ? "Locked" : "Unlocked"}</Badge></td>
                <td>
                  <button className="button button-secondary button-small" type="button" onClick={() => { onOpen(p.project_id); ctx.go("#/overview"); }}>Open</button>
                </td>
              </tr>
            ))}
            {projects.length === 0 && <tr><td colSpan={4}><div className="surface-state compact">No projects yet.</div></td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// Create Project, as the prototype draws it: name, description, and one Silver and one Gold schema to start with.
// Saved directly at version 1 (a new project has no version for a draft to build on); the rest is on Settings.
function CreateProject({ ctx, onClose, onCreated }: { ctx: Ctx; onClose: () => void; onCreated: (id: number) => void }) {
  const [f, setF] = useState({ name: "", desc: "", silver: "silver", silverDesc: "", gold: "gold", goldDesc: "" });
  const schema = (name: string, desc: string) => (name.trim() ? [{ schema_name: name.trim(), description: desc.trim() || null }] : []);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    api<{ project_id: number }>("POST", `/api/tenants/${ctx.tenant.tenant_id}/projects`, {
      project_name: f.name, project_description: f.desc,
      operational_schemas: schema(f.silver, f.silverDesc), dimensional_schemas: schema(f.gold, f.goldDesc),
    }).then((r) => onCreated(r.project_id)).catch(ctx.showError);
  }
  const schemaCard = (label: string, k: "silver" | "gold") => (
    <details className="create-project-settings project-schema-settings" open>
      <summary>{label} schemas<span>1</span></summary>
      <div className="create-project-fields">
        <fieldset className="project-schema-row is-editing">
          <label><span>Schema name</span><input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
          <label><span>Description</span><textarea rows={1} value={f[`${k}Desc`]} onChange={(e) => setF({ ...f, [`${k}Desc`]: e.target.value })} /></label>
        </fieldset>
      </div>
    </details>
  );
  return (
    <div className="dialog-scrim" role="presentation" onClick={onClose}>
      <section className="run-configuration-dialog create-project-dialog" role="dialog" aria-modal="true" aria-label="Create Project" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-header">
          <div><small>{ctx.tenant.tenant_name}</small><h2>Create Project</h2></div>
          <button className="panel-close" type="button" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <form className="project-definition-form" onSubmit={submit}>
          <fieldset className="create-project-fields">
            <div className="project-definition-identity">
              <label><span>Project name <small>Required</small></span><input required autoComplete="off" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
              <label><span>Description</span><textarea rows={2} value={f.desc} onChange={(e) => setF({ ...f, desc: e.target.value })} /></label>
            </div>
            <p className="field-help">Add tables to Scope after creating the Project. Model settings, sample settings and AI defaults are on the Project's Settings page.</p>
            {schemaCard("Silver", "silver")}{schemaCard("Gold", "gold")}
          </fieldset>
          <footer className="dialog-actions">
            <p>Created in {ctx.tenant.tenant_name} at version 1.</p>
            <div>
              <button className="button button-secondary" type="button" onClick={onClose}>Cancel</button>
              <button className="button button-primary" type="submit">Create Project</button>
            </div>
          </footer>
        </form>
      </section>
    </div>
  );
}

// Every change set of the tenant, its projects' and its catalog's, newest first: waiting ones first on their own tab.
export function ChangeSetsPage({ ctx }: { ctx: Ctx }) {
  const [rows, setRows] = useState<ChangeSet[]>([]);
  const [tab, setTab] = useState<"waiting" | "all">("waiting");
  const [seen, setSeen] = useState(0);
  useEffect(() => {
    const t = ctx.tenant.tenant_id;
    Promise.all([api<Record<string, unknown>[]>("GET", `/api/tenants/${t}/change-sets`),
                 api<Record<string, unknown>[]>("GET", `/api/tenants/${t}/metadata-change-sets`)])
      .then(([projects, catalog]) => setRows([...projects.map((r) => asChangeSet("project", r)), ...catalog.map((r) => asChangeSet("metadata", r))]
        .sort((a, b) => b.created_time.localeCompare(a.created_time))))
      .catch(ctx.showError);
  }, [ctx.tenant.tenant_id, seen]);
  const waiting = rows.filter((c) => ["draft", "receiving"].includes(c.status));
  const list = tab === "waiting" ? waiting : rows;
  const who = (name: string | null, time: string | null) =>
    name ? <span className="workflow-state-cell"><span>{name}</span><small>{when(time)}</small></span> : "—";
  return (
    <section className="projects-page atlas-changesets workflow-command-center">
      <header className="projects-commandbar">
        <div><h1>Change Sets</h1></div>
        <div className="projects-ledger-actions">
          <nav className="workspace-tabs">
            {([["waiting", "Waiting", waiting.length], ["all", "All", rows.length]] as const).map(([key, label, n]) => (
              <button key={key} className={tab === key ? "is-active" : ""} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
                {label}<span className="command-count" aria-hidden="true">{n}</span>
              </button>
            ))}
          </nav>
          <RefreshButton onClick={() => setSeen((n) => n + 1)} />
        </div>
      </header>
      <div className="projects-table-scroll table-scroll ledger-grid" role="region" tabIndex={0} aria-label="Change sets">
        <table>
          <thead><tr><th>ID</th><th>Change set</th><th>Kind</th><th>Source</th><th>Status</th><th>Built on</th><th>Made by</th><th>Decided by</th></tr></thead>
          <tbody>
            {list.map((c) => {
              const href = c.kind === "project" ? `#/change-set/${c.id}` : `#/change-set/metadata/${c.id}`;
              return (
                <tr key={`${c.kind}-${c.id}`}>
                  <td><a className="text-action" href={href}><strong>{c.id}</strong></a></td>
                  <td>
                    <span className="project-name">
                      <a className="text-action" href={href}><strong>{c.title}</strong></a>
                      <span>{c.about}</span>
                    </span>
                  </td>
                  <td><span className="zone-badge">{c.kind}</span></td>
                  <td>{sourceName(c.source)}</td>
                  <td><StatusBadge status={c.status} /></td>
                  <td>v{c.base_version}{c.base_version !== c.version && c.status === "draft" ? ` (now v${c.version})` : ""}</td>
                  <td>{who(c.created_by_display_name, c.created_time)}</td>
                  <td>{who(c.decided_by_display_name, c.decided_time)}</td>
                </tr>
              );
            })}
            {list.length === 0 && <tr><td colSpan={8}><div className="surface-state compact">{tab === "waiting" ? "No draft is waiting for review." : "No change sets here."}</div></td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function RunPage({ ctx, runId }: { ctx: Ctx; runId: number }) {
  return (
    <article className="workflow-detail-page">
      <header className="workflow-detail-header">
        <div className="workspace-record-heading"><a className="text-action" href="#/overview">← Back to Overview</a><h1>Run {runId}</h1></div>
      </header>
      <section className="detail-section"><RunDetail ctx={ctx} runId={runId} /></section>
    </article>
  );
}
