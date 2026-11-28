// The smaller pages: the project's overview, the tenant's projects and change sets, one change set's review, one Run.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { ChangeSetRow, Project, RunSummary } from "./api";
import { STATE_WORD, stateOf, workflowsOf } from "./Frame";
import { Review } from "./Review";
import { RunDetail } from "./RunPanel";
import { Badge, DraftBanner, num, RefreshButton, useWaitingDraft, when } from "./ui";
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
        <a href={`#/change-set/${run!.project_change_set_id}`} className="text-action">Review change set {run!.project_change_set_id}</a>];
    return [state(kind, STATE_WORD[s], at), <a href={`#/${key}`} className="text-action">Open {label}</a>];
  }
  const ready = (count: number, key: string, label: string) =>
    [count ? state("success", "Ready") : state("neutral", "Not started"), <a href={`#/${key}`} className="text-action">Open {label}</a>];

  const rows: [string, React.ReactNode, React.ReactNode[]][] = [
    ["Scope", coverage(`${num(n.project_input_scope)} tables`), ready(n.project_input_scope, "scope", "Scope")],
    ["Notes", coverage(`${num(n.context_record)} Notes`), ready(n.context_record, "notes", "Notes")],
    ["Profiling", coverage(`${num(n.attribute_profile)} columns measured`), live("step/profiling", "Profiling")],
    ["Enrichment", coverage(`${num(n.object_enrichment)} of ${num(n.project_input_scope)} tables`), live("step/enrichment", "Enrichment")],
    ["Relationships", coverage(`${num(n.analysis_result)} found`), live("step/relationships", "Relationships")],
    ["Subject areas", coverage(`${num(n.subject_area)} areas`), live("step/subject-areas", "Subject Areas")],
    ["Silver model", coverage(`${num(n.operational_entity)} entities`), live("step/silver", "Silver Model")],
    ["Gold model", coverage(`${num(n.dimensional_entity)} entities`), live("step/gold", "Gold Model")],
    ["Silver mapping", coverage(`${num(n.operational_object_mapping)} mappings`, "by entity and system"), live("step/mapping", "Mapping", ["operational_mapping"])],
    ["Gold mapping", coverage(`${num(n.dimensional_object_mapping)} mappings`, "by entity and system"), live("step/mapping", "Mapping", ["dimensional_mapping"])],
    ["Code", coverage(`${num(n.operational_code + n.dimensional_code)} SQL files`, `${num(n.operational_code)} Silver · ${num(n.dimensional_code)} Gold`), live("step/code", "Code")],
    ["Validation", coverage(`${num(n.operational_validation_check + n.dimensional_validation_check)} checks`,
      `${num(n.operational_validation_check)} Silver · ${num(n.dimensional_validation_check)} Gold`), live("step/validation", "Validation")],
  ];

  return (
    <div className="project-overview">
      <h1 className="project-section-title sr-only">Overview</h1>
      <header className="workspace-toolbar">
        <div className="workflow-command-context"><span>Step coverage</span></div>
        <div className="workflow-command-actions"><RefreshButton onClick={ctx.refresh} /></div>
      </header>
      <DraftBanner draft={draft} />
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

export function ProjectsPage({ ctx, projects, onOpen }: { ctx: Ctx; projects: Project[]; onOpen: (id: number) => void }) {
  return (
    <section className="card">
      <h2>Projects in {ctx.tenant.tenant_name}</h2>
      <table>
        <tbody>
          {projects.map((p) => (
            <tr key={p.project_id}>
              <td>
                <a onClick={() => { onOpen(p.project_id); ctx.go("#/overview"); }}>{p.project_name}</a>
              </td>
              <td className="muted">{p.project_description}</td>
              <td>Version {p.project_version}{p.is_locked ? " · locked" : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function ChangeSetsPage({ ctx }: { ctx: Ctx }) {
  const [rows, setRows] = useState<ChangeSetRow[]>([]);
  useEffect(() => {
    api<ChangeSetRow[]>("GET", `/api/tenants/${ctx.tenant.tenant_id}/change-sets`).then(setRows).catch(ctx.showError);
  }, [ctx.tenant.tenant_id]);
  return (
    <section className="card">
      <h2>Change sets in {ctx.tenant.tenant_name}</h2>
      <table>
        <thead>
          <tr><th>#</th><th>Title</th><th>Project</th><th>Status</th><th>Source</th><th>Made by</th><th>Version</th></tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.project_change_set_id}>
              <td><a href={`#/change-set/${c.project_change_set_id}`}>{c.project_change_set_id}</a></td>
              <td>{c.project_change_set_title}</td>
              <td>{c.project_name}</td>
              <td className={`status ${c.project_change_set_status}`}>{c.project_change_set_status}</td>
              <td>{c.project_change_set_source}</td>
              <td>{c.created_by_display_name}</td>
              <td>{c.base_project_version}{c.base_project_version !== c.project_version && c.project_change_set_status === "draft" ? ` (now ${c.project_version})` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function ReviewPage({ ctx, changeSetId }: { ctx: Ctx; changeSetId: number }) {
  const [done, setDone] = useState<string | null>(null);
  if (done) return <p className="message">{done} <a onClick={() => history.back()}>Back</a></p>;
  return (
    <Review
      key={changeSetId}
      changeSetId={changeSetId}
      canChange={ctx.canChange}
      onDone={(applied) => {
        setDone(applied ? "Applied. The project moved to its next version." : "Rejected. Nothing in the project changed.");
        ctx.refresh();
      }}
      onClose={() => history.back()}
      onError={ctx.showError}
    />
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
