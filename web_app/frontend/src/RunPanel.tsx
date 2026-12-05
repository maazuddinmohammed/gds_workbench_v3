// Runs, as the prototype draws them (design/overview/run.md): the Run dialog that starts one, and a Run's detail
// (overview, Run log, AI usage, draft) shown in a step's Activity panel and on a Run's own page. The AI settings start
// from the project's defaults; the person may change the model and effort, and add instructions for this Run only.

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { Model, Run, RunSummary } from "./api";
import { RunPick } from "./RunPick";
import type { Pick } from "./RunPick";
import { Badge, num, when, whyNoChange } from "./ui";
import type { BadgeKind } from "./ui";

const RUN_BADGE: Record<string, [string, BadgeKind]> = {
  running: ["Running", "warning"], completed: ["Completed", "success"], stopped: ["Stopped", "danger"], failed: ["Failed", "danger"],
};
export const RunBadge = ({ status }: { status: string }) => <Badge kind={RUN_BADGE[status][1]}>{RUN_BADGE[status][0]}</Badge>;

type RunDialogProps = {
  ctx: Ctx;
  workflow: string;
  label: string;
  about: string;
  pick: Pick; // what the Run works on, chosen here
  layer: "operational" | "dimensional";
  preset?: string[]; // chosen to start with, in place of all
  noAI?: boolean; // profiling: queries only, so batch IDs and an environment instead of a model
  waitingDraft: number | null;
  onStarted: (runId: number) => void;
  onClose: () => void;
};

export function RunDialog({ ctx, workflow, label, about, pick, layer, preset, noAI, waitingDraft, onStarted, onClose }: RunDialogProps) {
  const [models, setModels] = useState<Model[]>([]);
  const [modelId, setModelId] = useState<number | "">("");
  const [request, setRequest] = useState<Record<string, unknown> | null>(null);
  const [picked, setPicked] = useState("");
  const why = whyNoChange(ctx) || (request ? "" : "Choose what this Run works on.");

  useEffect(() => {
    if (!noAI) api<Model[]>("GET", "/api/models").then(setModels).catch(ctx.showError);
  }, []);

  function start(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const body = noAI
      ? { project_workflow: workflow,
          request: { ...request, environment_code: text("environment") || "dev",
                     batch_ids: text("batch").split(",").map((b) => b.trim()).filter(Boolean) } }
      : { project_workflow: workflow, request, agent_model_id: modelId || null,
          reasoning_effort_code: text("effort") || null, extra_instructions: text("extra") || null };
    api<{ run_id: number }>("POST", `/api/projects/${ctx.projectId}/runs`, body).then((r) => onStarted(r.run_id)).catch(ctx.showError);
  }

  const model = models.find((m) => m.agent_model_id === modelId);
  return (
    <div className="dialog-scrim" role="presentation" onClick={onClose}>
      <section className="run-configuration-dialog atlas-run-dialog" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
        <header className="drawer-header">
          <div><small>{noAI ? "Run · queries only, no AI" : "Run · the AI proposes, a person applies"}</small><h2>{label}</h2></div>
          <button className="panel-close" type="button" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <form onSubmit={start}>
          {noAI ? (
            <section className="agent-run-configuration">
              <header><strong>Where to measure</strong></header>
              <fieldset className="agent-run-grid">
                <legend className="sr-only">Where to measure</legend>
                <label style={{ gridColumn: "span 2" }}>
                  <span>Batch IDs</span>
                  <input name="batch" placeholder="For example 1058, 1059" autoComplete="off" />
                  <small>One list for the whole Run, up to 2,000 values. A table with a batch column is measured only on these batches. A table without one is measured whole.</small>
                </label>
                <label>
                  <span>Environment</span>
                  <input name="environment" defaultValue="dev" />
                  <small>It picks the Databricks connection of the tenant's data lake.</small>
                </label>
              </fieldset>
            </section>
          ) : (
            <>
              <section className="agent-run-configuration">
                <header><strong>Run configuration</strong></header>
                <fieldset className="agent-run-grid">
                  <legend className="sr-only">Run configuration</legend>
                  <label>
                    <span>Model</span>
                    <select value={modelId} onChange={(e) => setModelId(e.target.value ? Number(e.target.value) : "")}>
                      <option value="">The project's model</option>
                      {models.map((m) => <option key={m.agent_model_id} value={m.agent_model_id}>{m.agent_model_display_name}</option>)}
                    </select>
                    <small>Left as it is, the Run uses the project's default.</small>
                  </label>
                  <label>
                    <span>Reasoning effort</span>
                    <select name="effort" defaultValue="">
                      <option value="">The project's effort</option>
                      {(model?.reasoning_effort_codes ?? ["low", "medium", "high"]).map((code) => <option key={code}>{code}</option>)}
                    </select>
                    <small>Only what the model allows (RUN-002).</small>
                  </label>
                </fieldset>
              </section>
              <label className="atlas-field atlas-run-extra">
                <span>Extra instructions <small>optional · for this Run only</small></span>
                <textarea name="extra" rows={2} placeholder="Added after the prompt." />
              </label>
            </>
          )}
          <p className="run-kind-note">{about}</p>
          {waitingDraft !== null && (
            <div className="atlas-banner is-draft">
              <span className="atlas-banner-dot" aria-hidden="true" />
              <p>
                <strong>Change set {waitingDraft}</strong> is a draft waiting for review. A draft applies only on the version it was built
                on (CHANGE-SET-002): if one is applied first, the other goes stale and its Run must be done again.
              </p>
              <button className="button button-secondary button-small" type="button" onClick={() => ctx.openDraft(waitingDraft)}>Review it first</button>
            </div>
          )}
          <RunPick ctx={ctx} pick={pick} layer={layer} preset={preset} onRequest={(r, words) => { setRequest(r); setPicked(words); }} />
          {pick.kind === "none" && <p className="atlas-run-all">This Run works on {picked}. There is nothing to choose.</p>}
          <footer className="dialog-actions">
            <p>{why || `One Run at a time in ${ctx.tenant.tenant_name}. The Run log shows each stage as it happens.`}</p>
            <div>
              <button className="button button-secondary button-small" type="button" onClick={onClose}>Cancel</button>
              <button className="button button-primary button-small" type="submit" disabled={!!why}>Start Run</button>
            </div>
          </footer>
        </form>
      </section>
    </div>
  );
}

/** One Run, read again every 2 seconds while it runs. */
function useRun(ctx: Ctx, runId: number | null, onEnded?: () => void) {
  const [run, setRun] = useState<Run | null>(null);
  useEffect(() => {
    if (runId === null) return;
    let stop = false;
    let running = false;
    const read = () =>
      api<Run>("GET", `/api/runs/${runId}`)
        .then((r) => {
          if (stop) return;
          setRun(r);
          if (r.run_status === "running") { running = true; setTimeout(read, 2000); }
          else if (running) onEnded?.(); // it ended while we watched
        })
        .catch(ctx.showError);
    read();
    return () => { stop = true; };
  }, [runId]);
  return run?.run_id === runId ? run : null;
}

/** Cancels a running Run (it needs the Tenant Lock, like any change); the Run's next read shows it ended. */
function CancelRun({ ctx, runId }: { ctx: Ctx; runId: number }) {
  const [sent, setSent] = useState(false);
  const cancel = () => {
    setSent(true);
    api("POST", `/api/runs/${runId}/cancel`).catch((error) => { setSent(false); ctx.showError(error); });
  };
  return (
    <div className="workflow-cancel-action">
      <button className="button button-secondary button-small" type="button" disabled={sent} onClick={cancel}>
        {sent ? "Cancelling…" : "Cancel run"}
      </button>
    </div>
  );
}

export function RunDetail({ ctx, runId, onEnded }: { ctx: Ctx; runId: number; onEnded?: () => void }) {
  const run = useRun(ctx, runId, onEnded);
  const [tab, setTab] = useState<"overview" | "log" | "usage" | "draft">("overview");
  if (!run) return null;
  const draft = run.project_change_set_id;
  const outcome = run.run_status === "running" ? <p className="atlas-quiet">The Run is going. Its result shows here when it ends.</p>
    : run.run_status === "failed" ? (
      <div className="atlas-banner is-stop"><span className="atlas-banner-dot" aria-hidden="true" />
        <p><strong>Failed.</strong> {run.failure_message} There is no retry: start the Run again when ready.</p></div>
    ) : draft ? (
      <div className={`atlas-banner ${run.project_change_set_status === "draft" ? "is-draft" : run.project_change_set_status === "applied" ? "is-ok" : "is-info"}`}>
        <span className="atlas-banner-dot" aria-hidden="true" />
        <p>
          <strong>Change set {draft}</strong> is {run.project_change_set_status === "draft" ? "a draft waiting for review" : run.project_change_set_status}.
          {run.run_status === "stopped" && ` The Run stopped early: ${run.failure_message}`}
        </p>
        {run.project_change_set_status === "draft"
          ? <button className="button button-secondary button-small" type="button" onClick={() => ctx.openDraft(draft)}>Review draft</button>
          : <a href={`#/change-set/${draft}`} className="button button-secondary button-small">Open</a>}
      </div>
    ) : <p className="atlas-quiet">The AI proposed no change, so no draft was made.</p>;

  return (
    <article>
      {run.run_status === "running" && <CancelRun ctx={ctx} runId={run.run_id} />}
      <header className="workflow-run-detail-header">
        <div><small>Run {run.run_id}</small><strong>{run.project_workflow}</strong></div>
        <RunBadge status={run.run_status} />
      </header>
      <dl className="workflow-run-timing">
        <div><dt>Started</dt><dd>{when(run.started_time)}</dd></div>
        <div><dt>Ended</dt><dd>{when(run.completed_time) || "—"}</dd></div>
        <div><dt>Started by</dt><dd>{run.started_by_display_name}</dd></div>
      </dl>
      <nav className="workspace-tabs workflow-activity-tabs">
        {([["overview", "Overview"], ["log", "Run log"], ["usage", "AI usage"], ["draft", "Draft"]] as const).map(([key, title]) => (
          <button key={key} className={tab === key ? "is-active" : ""} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>{title}</button>
        ))}
      </nav>
      {tab === "overview" && (
        <>
          <dl className="workflow-run-facts">
            <div><dt>Model</dt><dd>{run.agent_model_display_name ?? "No AI"}</dd></div>
            <div><dt>Reasoning effort</dt><dd>{run.reasoning_effort_code ?? "—"}</dd></div>
            <div><dt>Kind of Run</dt><dd>{run.workflow_execution_mode === "tool_assisted" ? "Tool based" : run.agent_model_display_name ? "One shot" : "No AI"}</dd></div>
            <div><dt>Extra instructions</dt><dd>{run.extra_instructions || "None"}</dd></div>
          </dl>
          {outcome}
        </>
      )}
      {tab === "log" && (
        <section className="workflow-run-events">
          <h3>Run log</h3>
          <ol>
            {run.events.map((e, i) => (
              <li key={i}>
                <Badge kind={e.run_event_status === "failed" ? "danger" : e.run_event_status === "completed" ? "success" : "warning"}>{e.run_event_status}</Badge>
                <div><strong>{e.run_event_stage}</strong>{e.run_event_message && <p>{e.run_event_message}</p>}</div>
                <time>{when(e.created_time)}</time>
              </li>
            ))}
          </ol>
        </section>
      )}
      {tab === "usage" && (
        <section className="workflow-token-usage">
          <header><h3>AI usage</h3><Badge kind={run.run_status === "running" ? "warning" : "success"}>{run.run_status === "running" ? "So far" : "Complete"}</Badge></header>
          <dl className="workflow-token-totals">
            <div><dt>AI calls</dt><dd>{num(run.usage.calls)}</dd></div>
            <div><dt>Input tokens</dt><dd>{num(Number(run.usage.input_tokens))}</dd></div>
            <div><dt>Cached input</dt><dd>{num(Number(run.usage.cached_input_tokens))}</dd></div>
            <div><dt>Output tokens</dt><dd>{num(Number(run.usage.output_tokens))}</dd></div>
          </dl>
          <section className="workflow-cost-estimate">
            <dl><dt>Estimated cost</dt><dd>USD {Number(run.usage.cost_usd ?? 0).toFixed(3)}</dd></dl>
            <details><summary>About this estimate</summary><p>Worked out from the token prices set for the model. It is an estimate, not an invoice.</p></details>
          </section>
        </section>
      )}
      {tab === "draft" && outcome}
    </article>
  );
}

// A step's Activity: its Runs, newest first, and the detail of the one picked.
export function ActivityPanel({ ctx, title, workflows, runId, onPick, onEnded, onClose }: {
  ctx: Ctx; title: string; workflows: string[]; runId: number | null; onPick: (id: number) => void; onEnded: () => void; onClose: () => void;
}) {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [seen, setSeen] = useState(0);
  const [state, setState] = useState("all");
  useEffect(() => {
    api<RunSummary[]>("GET", `/api/projects/${ctx.projectId}/runs?limit=500`)
      .then((all) => setRuns(all.filter((r) => workflows.includes(r.project_workflow))))
      .catch(ctx.showError);
  }, [ctx.projectId, workflows.join(), seen, runId]);
  const shown = runs.filter((r) => state === "all" || r.run_status === state);
  const picked = runId ?? shown[0]?.run_id ?? null;
  return (
    <aside className="workflow-activity-panel" aria-label={`${title} activity`}>
      <header className="workflow-activity-heading">
        <div><h2>{title} activity</h2><span>Runs of this step, newest first</span></div>
        <div className="workflow-activity-actions">
          <button className="button button-secondary button-small" type="button" onClick={() => setSeen((n) => n + 1)}>Refresh Runs</button>
          <button className="panel-close" type="button" aria-label="Close activity" onClick={onClose}>×</button>
        </div>
      </header>
      <div className="workflow-activity-body">
        <section className="workflow-run-monitor">
          <div className="workflow-run-monitor-body">
            <label className="workflow-run-state-filter">
              <span>Run state</span>
              <select value={state} onChange={(e) => setState(e.target.value)}>
                {[["all", "All states"], ["running", "Running"], ["completed", "Completed"], ["stopped", "Stopped"], ["failed", "Failed"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <div className="workflow-run-monitor-layout">
              <div className="workflow-run-browser">
                <ol className="workflow-recent-runs">
                  {shown.map((r) => (
                    <li key={r.run_id}>
                      <button className={r.run_id === picked ? "is-selected" : ""} type="button" onClick={() => onPick(r.run_id)}>
                        <span>
                          <strong>Run {r.run_id}</strong>
                          <small>{r.project_workflow} · {r.agent_model_display_name ?? "no AI"}</small>
                          <small>{when(r.started_time)}</small>
                        </span>
                        <RunBadge status={r.run_status} />
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
              <div className="workflow-run-monitor-detail">
                {picked !== null
                  ? <RunDetail key={picked} ctx={ctx} runId={picked} onEnded={() => { setSeen((n) => n + 1); onEnded(); }} />
                  : <div className="surface-state compact">{runs.length ? "No Run in this state." : `No Run yet for ${title}. Press Run on the page to start one.`}</div>}
              </div>
            </div>
          </div>
        </section>
      </div>
    </aside>
  );
}
