// The smaller pages: the project's overview, the tenant's projects, one Run.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { Project, RunSummary } from "./api";
import { fullOf, PATH, stateOf, workflowsOf } from "./Frame";
import type { StepState } from "./Frame";
import { RunDetail } from "./RunPanel";
import { Icon } from "./icons";
import { Clip, Dialog, DialogHead, ListPage, LockTag, Nil, Refresher, Table, Tag } from "./List";
import type { Col, Sheet } from "./List";
import { Banners, num, useDrafts, when, whyNoChange } from "./ui";

// The project's Overview, as the prototype's: its schemas, status and version, then each step on the path with how much
// it covers, how its newest Run ended, and Review draft when that Run's draft waits.
const STATE_TAG: Record<StepState, [string, string]> = {
  complete: ["ok", "Completed"], waiting: ["draft", "Draft waiting"], running: ["run", "Running"], failed: ["bad", "Failed"], stopped: ["bad", "Stopped"], none: ["off", "Not run"],
};
type Step = { key: string; step: string; cov: string; tag: [string, string]; run?: RunSummary };

export function OverviewPage({ ctx }: { ctx: Ctx }) {
  const drafts = useDrafts(ctx);
  const p = ctx.project;
  if (!p) return null;
  const n = p.row_counts;
  const cfg = p.project_config ?? {};
  const pl = (k: number, one: string, many = `${one}s`) => `${num(k)} ${k === 1 ? one : many}`;
  const cov: Record<string, string> = {
    scope: pl(n.project_input_scope, "table"), context: pl(n.context_record, "record"),
    "step/profiling": pl(n.attribute_profile, "column measured", "columns measured"),
    "step/enrichment": `${num(n.object_enrichment)} of ${pl(n.project_input_scope, "table")}`,
    "step/relationships": `${num(n.analysis_result)} found`, "step/subject-areas": pl(n.subject_area, "area"),
  };
  for (const [l, m] of [["op", "operational"], ["dim", "dimensional"]])
    Object.assign(cov, {
      [`step/${l}-model`]: pl(n[`${m}_entity`], "entity", "entities"), [`step/${l}-mapping`]: pl(n[`${m}_object_mapping`], "mapping"),
      [`step/${l}-code`]: pl(n[`${m}_code`], "SQL file"), [`step/${l}-validation`]: pl(n[`${m}_validation_check`], "check"),
    });
  const rows: Step[] = PATH.flatMap((ph) => ph.steps).map((key) => {
    if (key === "scope" || key === "context") return { key, step: fullOf(key), cov: cov[key], tag: n[key === "scope" ? "project_input_scope" : "context_record"] ? ["ok", "Ready"] : ["off", "Not started"] };
    const run = ctx.runs.find((r) => workflowsOf(key).includes(r.project_workflow));
    return { key, step: fullOf(key), cov: cov[key], tag: STATE_TAG[stateOf(run)], run };
  });
  const cols: Col<Step>[] = [
    { key: "step", label: "Step" }, { key: "cov", label: "Coverage" },
    { key: "state", label: "State", show: (r) => <Tag cls={r.tag[0]}>{r.tag[1]}</Tag> },
    { key: "run", label: "Latest Run", pri: 2, show: (r) => (r.run ? <a className="lnk" href={`#/run/${r.run.run_id}`}>Run {r.run.run_id}</a> : <Nil />) },
    { key: "when", label: "When", dim: true, pri: 2, show: (r) => (r.run ? when(r.run.completed_time ?? r.run.started_time) : <Nil />) },
    { key: "next", label: <span className="vh">Next</span>, cls: "nx", show: (r) => r.run?.project_change_set_status === "draft" && (
      <button className="btn2 sm" type="button" onClick={() => ctx.openDraft(r.run!.project_change_set_id!)}>Review draft {r.run.project_change_set_id}</button>
    ) },
  ];
  const schemas = (list?: { schema_name: string }[]) => (list ?? []).map((x) => <code key={x.schema_name}>{x.schema_name} </code>);
  return (
    <div className="doc full">
      <div className="phd"><h1>Overview</h1><div className="pha"><Refresher data={p} onClick={ctx.refresh} /></div></div>
      <Banners ctx={ctx} drafts={drafts} />
      <dl className="kv">
        <div><dt>Silver schemas</dt><dd>{schemas(cfg.operational_schemas)}</dd></div>
        <div><dt>Gold schemas</dt><dd>{schemas(cfg.dimensional_schemas)}</dd></div>
        <div><dt>Status</dt><dd>{p.is_locked ? <LockTag /> : <Tag cls="ok">Active</Tag>}</dd></div>
        <div><dt>Version</dt><dd>{p.project_version}</dd></div>
      </dl>
      <div className="sech"><h2>Step coverage</h2></div>
      <div className="tbox"><Table label="Step coverage" cols={cols} rows={rows} id={(r) => r.key} link={(r) => `#/${r.key}`} /></div>
    </div>
  );
}

// #/projects/new opens Create Project, from here or from the + beside Projects in the sidebar.
export function ProjectsPage({ ctx, projects, creating, onOpen }: { ctx: Ctx; projects: Project[]; creating: boolean; onOpen: (id: number) => void }) {
  const why = whyNoChange(ctx);
  const sheet: Sheet<Project> = {
    title: "Projects", one: "project", many: "projects", none: "No projects yet.", rows: projects, nameKey: "project_name",
    id: (p) => String(p.project_id), find: (p) => `${p.project_name} ${p.project_description ?? ""}`, link: (p) => `#/project/${p.project_id}`,
    cols: [
      { key: "project_name", label: "Project" },
      { key: "project_description", label: "Description", show: (p) => <Clip text={p.project_description} /> },
      { key: "project_version", label: "Version", num: true, show: (p) => `v${p.project_version}` },
      { key: "is_locked", label: "Lock status", show: (p) => (p.is_locked ? <LockTag /> : <span className="dim">Unlocked</span>) },
    ],
  };
  return (
    <>
      <ListPage title="Projects" refresh={<Refresher data={projects} onClick={ctx.refresh} />} tabs={{ all: sheet }}
                actions={<button className="btn" type="button" disabled={!!why} title={why} onClick={() => ctx.go("#/projects/new")}><Icon name="plus" /><span>Create project</span></button>} />
      {creating && <CreateProject ctx={ctx} onClose={() => ctx.go("#/projects")}
                                  onCreated={(id, name) => { ctx.refresh(); onOpen(id); ctx.go("#/overview"); ctx.tell(`Created ${name} at version 1. Its path starts with Scope.`); }} />}
    </>
  );
}

// Create project, as the prototype draws it: name, description, and one Silver and one Gold schema to start with.
// Saved directly at version 1 (a new project has no version for a draft to build on); the rest is on Settings.
// The name must be filled in and not used by another project in the tenant, as the backend checks (PROJECT-001).
function CreateProject({ ctx, onClose, onCreated }: { ctx: Ctx; onClose: () => void; onCreated: (id: number, name: string) => void }) {
  const [f, setF] = useState({ name: "", desc: "", silver: "", silverDesc: "", gold: "", goldDesc: "" });
  const [error, setError] = useState("");
  const schema = (name: string, desc: string) => (name.trim() ? [{ schema_name: name.trim(), description: desc.trim() || null }] : []);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return setError("Give the project a name.");
    api<{ project_id: number }>("POST", `/api/tenants/${ctx.tenant.tenant_id}/projects`, {
      project_name: f.name, project_description: f.desc,
      operational_schemas: schema(f.silver, f.silverDesc), dimensional_schemas: schema(f.gold, f.goldDesc),
    }).then((r) => onCreated(r.project_id, f.name.trim())).catch((e) => setError(e.message));
  }
  const field = (label: string, k: keyof typeof f, more: object = {}) => (
    <label className="fld"><span>{label}</span><input autoComplete="off" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...more} /></label>
  );
  const card = (name: string, k: "silver" | "gold") => (
    <fieldset className="scard top">
      <legend>{name} schema</legend>
      <div className="efields">{field("Schema name", k, { placeholder: `${k}_sales` })}{field("Description", `${k}Desc`)}</div>
    </fieldset>
  );
  return (
    <Dialog label="Create project" cls="wide" onClose={onClose}>
      <form className="gds" noValidate onSubmit={submit}>
        <DialogHead eyebrow={ctx.tenant.tenant_name} title="Create project" onClose={onClose} />
        <div className="efields">
          <label className="fld"><span>Project name <i>Required</i></span>
            <input autoComplete="off" maxLength={255} data-autofocus aria-invalid={!!error} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="fld"><span>Description</span><textarea rows={2} value={f.desc} onChange={(e) => setF({ ...f, desc: e.target.value })} /></label>
        </div>
        {error && <p className="err"><Icon name="alert" />{error}</p>}
        <p className="dlp">Add tables to Scope after creating the project. Model settings, sample settings and AI defaults are on the project’s Settings page.</p>
        {card("Silver", "silver")}{card("Gold", "gold")}
        <div className="dlgf">
          <p className="dlfn">Created in {ctx.tenant.tenant_name} at version 1.</p>
          <button className="btn2" type="button" onClick={onClose}>Cancel</button>
          <button className="btn" type="submit">Create project</button>
        </div>
      </form>
    </Dialog>
  );
}

/** A Run's own page, as the Activity panel shows it, with the way back to its step. */
export function RunPage({ ctx, runId }: { ctx: Ctx; runId: number }) {
  const wf = ctx.runs.find((r) => r.run_id === runId)?.project_workflow ?? "";
  const step = PATH.flatMap((p) => p.steps).find((k) => workflowsOf(k).includes(wf));
  return (
    <div className="doc rpage">
      <a className="backl" href={step ? `#/${step}` : "#/overview"}><Icon name="left" /><span>Back to {step ? fullOf(step) : "Overview"}</span></a>
      <RunDetail ctx={ctx} runId={runId} page />
    </div>
  );
}
