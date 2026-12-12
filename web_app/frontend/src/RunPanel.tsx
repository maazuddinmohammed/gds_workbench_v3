// Runs, as the prototype draws them (design/overview/run.md): the Run pop-up that starts one, and a Run's detail
// (overview, Run log, AI usage, draft) shown in a step's Activity panel and on a Run's own page. The AI settings start
// from the project's defaults; the person may change the model and effort, and add instructions for this Run only.

import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { Model, Run, RunSummary } from "./api";
import { Icon } from "./icons";
import { Dialog, DialogHead, Props, Tag } from "./List";
import { promptHref } from "./PromptsPage";
import type { Row } from "./Records";
import { RunPick } from "./RunPick";
import type { Pick } from "./RunPick";
import { num, when, whyNoChange } from "./ui";

const RUN_TAG: Record<string, [string, string]> = {
  running: ["run", "Running"], completed: ["ok", "Completed"], stopped: ["bad", "Stopped"], failed: ["bad", "Failed"],
};
export const RunTag = ({ status }: { status: string }) => <Tag cls={RUN_TAG[status][0]}>{RUN_TAG[status][1]}</Tag>;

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
  const [envs, setEnvs] = useState(["dev"]);
  const [env, setEnv] = useState(String(ctx.project?.project_config?.environment_code ?? "dev")); // the project's default
  const [modelId, setModelId] = useState<number | "">("");
  const [request, setRequest] = useState<Record<string, unknown> | null>(null);
  const why = whyNoChange(ctx) || (request ? "" : "Choose what this Run works on.");

  useEffect(() => {
    if (!noAI) api<Model[]>("GET", "/api/models").then(setModels).catch(ctx.showError);
    else api<Row[]>("GET", `/api/tenants/${ctx.tenant.tenant_id}/metadata/reference/Environments`)
      .then((rows) => { const codes = rows.filter((r) => r.is_active).map((r) => String(r.environment_code)); if (codes.length) setEnvs(codes); })
      .catch(ctx.showError);
  }, []);

  function start(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const body = noAI
      ? { project_workflow: workflow,
          request: { ...request, environment_code: text("environment"), batch_ids: text("batch").split(",").map((b) => b.trim()).filter(Boolean) } }
      : { project_workflow: workflow, request, agent_model_id: modelId || null,
          reasoning_effort_code: text("effort") || null, extra_instructions: text("extra") || null };
    api<{ run_id: number }>("POST", `/api/projects/${ctx.projectId}/runs`, body).then((r) => onStarted(r.run_id)).catch(ctx.showError);
  }

  const model = models.find((m) => m.agent_model_id === modelId);
  return (
    <Dialog label={label} cls="wide" onClose={onClose}>
      <form className="gds" onSubmit={start}>
        <DialogHead eyebrow={noAI ? "Run · queries only, no AI" : "Run · the AI proposes, a person applies"} title={label} onClose={onClose} />
        {noAI ? (
          <div className="gfields eq">
            <label className="fld"><span>Batch IDs</span>
              <input name="batch" placeholder="For example 1058, 1059" autoComplete="off" />
              <small>One list for the whole Run, up to 2,000 values. A table with a batch column is measured only on these batches. A table without one is measured whole.</small>
            </label>
            <label className="fld"><span>Environment</span>
              <span className="sel big"><select name="environment" value={env} onChange={(e) => setEnv(e.target.value)}>{envs.map((e) => <option key={e}>{e}</option>)}</select><Icon name="down" /></span>
              <small>It picks the Databricks connection of the tenant’s data lake. It starts on the project’s default.</small>
            </label>
          </div>
        ) : (
          <>
            <div className="gfields eq">
              <label className="fld"><span>Model</span>
                <span className="sel big">
                  <select value={modelId} onChange={(e) => setModelId(e.target.value ? Number(e.target.value) : "")}>
                    <option value="">The project’s model</option>
                    {models.map((m) => <option key={m.agent_model_id} value={m.agent_model_id}>{m.agent_model_display_name}</option>)}
                  </select>
                  <Icon name="down" />
                </span>
                <small>Left as it is, the Run uses the project’s default.</small>
              </label>
              <label className="fld"><span>Reasoning effort</span>
                <span className="sel big">
                  <select name="effort" defaultValue="">
                    <option value="">The project’s effort</option>
                    {(model?.reasoning_effort_codes ?? ["low", "medium", "high"]).map((c) => <option key={c}>{c}</option>)}
                  </select>
                  <Icon name="down" />
                </span>
                <small>Only what the model allows (RUN-002).</small>
              </label>
            </div>
            <label className="fld"><span>Extra instructions <i>optional · for this Run only</i></span>
              <textarea name="extra" rows={2} placeholder="Added after the prompt." />
            </label>
          </>
        )}
        <p className="dlp">{about}</p>
        {waitingDraft !== null && (
          <div className="bnr">
            <i aria-hidden="true" />
            <p><b>Change set {waitingDraft}</b> is a draft waiting for review. A draft applies only on the version it was built on
              (CHANGE-SET-002): if one is applied first, the other goes stale and its Run must be done again.</p>
            <button className="btn2" type="button" onClick={() => ctx.openDraft(waitingDraft)}>Review it first</button>
          </div>
        )}
        {pick.kind === "none" && <p className="note">This Run works on all the tables in scope. There is nothing to choose.</p>}
        <RunPick ctx={ctx} pick={pick} layer={layer} preset={preset} onRequest={setRequest} />
        <div className="dlgf">
          <p className="dlfn">{why || `One Run at a time in ${ctx.tenant.tenant_code}. The Run log shows each stage as it happens.`}</p>
          <button className="btn2" type="button" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={!!why} title={why}>Start Run</button>
        </div>
      </form>
    </Dialog>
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
  return <button className="btn2" type="button" disabled={sent} onClick={cancel}>{sent ? "Cancelling…" : "Cancel run"}</button>;
}

/** Where the Run's draft stands, or why there is none. */
function Outcome({ ctx, run }: { ctx: Ctx; run: Run }) {
  const draft = run.project_change_set_id;
  const status = run.project_change_set_status;
  if (run.run_status === "running") return <p className="quiet">The Run is going. Its result shows here when it ends.</p>;
  if (run.run_status === "failed") return <p className="note stop"><b>Failed.</b> {run.failure_message} There is no retry: start the Run again when ready.</p>;
  if (!draft) return <p className="quiet">The AI proposed no change, so no draft was made.</p>;
  return (
    <div className={`bnr${status === "applied" ? " ok" : status === "rejected" ? " bad" : ""}`}>
      <i aria-hidden="true" />
      <p><b>Change set {draft}</b> is {status === "draft" ? "a draft waiting for review" : status}.{run.run_status === "stopped" && ` The Run stopped early: ${run.failure_message}`}</p>
      {status === "draft"
        ? <button className="btn2" type="button" onClick={() => ctx.openDraft(draft)}>Review draft</button>
        : <a className="btn2" href={`#/change-set/${draft}`}>Open</a>}
    </div>
  );
}

const TABS = { overview: "Overview", log: "Run log", usage: "AI usage", draft: "Draft" };
const EVENT_TAG: Record<string, string> = { completed: "ok", failed: "bad", running: "run" };

export function RunDetail({ ctx, runId, page, onEnded }: { ctx: Ctx; runId: number; page?: boolean; onEnded?: () => void }) {
  const run = useRun(ctx, runId, onEnded);
  const [tab, setTab] = useState<keyof typeof TABS>("overview");
  if (!run) return null;
  const u = run.usage;
  const H = page ? "h1" : "h3";
  return (
    <>
      <div className="rdh">
        <div><p className="eyebrow">Run {run.run_id}</p><H className="mono">{run.project_workflow}</H></div>
        <RunTag status={run.run_status} />
        {run.run_status === "running" && <CancelRun ctx={ctx} runId={run.run_id} />}
      </div>
      <Props pairs={[["Started", when(run.started_time)], ["Ended", when(run.completed_time)], ["Started by", run.started_by_display_name]]} />
      <div className="rtabs" role="tablist" aria-label={`Run ${run.run_id}`}>
        {Object.entries(TABS).map(([k, title]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k as keyof typeof TABS)}>{title}</button>
        ))}
      </div>
      <div className="rbody">
        {tab === "overview" && (
          <>
            <Props pairs={[["Model", run.agent_model_display_name ?? "No AI"], ["Reasoning effort", run.reasoning_effort_code],
              ["Kind of Run", run.workflow_execution_mode === "tool_assisted" ? "Tool based" : run.agent_model_display_name ? "One shot" : "No AI"],
              ...(run.prompt_id ? [["Prompt", <a className="ul" href={promptHref({ prompt_id: run.prompt_id, prompt_name: run.prompt_name! })}>{run.prompt_name}</a>] as [string, ReactNode]] : []),
              ...(run.subject_area_name ? [["Subject area", run.subject_area_name] as [string, string]] : []),
              ["Extra instructions", run.extra_instructions || "None"]]} />
            <Outcome ctx={ctx} run={run} />
          </>
        )}
        {tab === "log" && (
          <ol className="rlog">
            {run.events.map((e, i) => (
              <li key={i}>
                <Tag cls={EVENT_TAG[e.run_event_status] ?? "off"}>{e.run_event_status[0].toUpperCase() + e.run_event_status.slice(1)}</Tag>
                <div><b>{e.run_event_stage}</b>{e.run_event_message && <p>{e.run_event_message}</p>}</div>
                <time>{when(e.created_time)}</time>
              </li>
            ))}
          </ol>
        )}
        {tab === "usage" && (!run.agent_model_display_name ? <p className="quiet">No AI in this Run, so no tokens and no cost.</p> : (
          <>
            <Props pairs={[["AI calls", num(u.calls)], ["Input tokens", num(Number(u.input_tokens))], ["Cached input", num(Number(u.cached_input_tokens))],
              ["Output tokens", num(Number(u.output_tokens))], ["Estimated cost", `USD ${Number(u.cost_usd ?? 0).toFixed(3)}`]]} />
            <p className="quiet sm">{run.run_status === "running" && "So far. "}Worked out from the token prices set for the model. It is an estimate, not an invoice.</p>
          </>
        ))}
        {tab === "draft" && <Outcome ctx={ctx} run={run} />}
      </div>
    </>
  );
}

// A step's Activity: its Runs, newest first, and the detail of the one picked, in a side panel.
export function ActivityPanel({ ctx, title, workflows, runId, onPick, onEnded, onClose }: {
  ctx: Ctx; title: string; workflows: string[]; runId: number | null; onPick: (id: number) => void; onEnded: () => void; onClose: () => void;
}) {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [seen, setSeen] = useState(0);
  const [state, setState] = useState("");
  const [wide, setWide] = useState(false);
  useEffect(() => {
    api<RunSummary[]>("GET", `/api/projects/${ctx.projectId}/runs?limit=500`)
      .then((all) => setRuns(all.filter((r) => workflows.includes(r.project_workflow))))
      .catch(ctx.showError);
  }, [ctx.projectId, workflows.join(), seen, runId]);
  const shown = runs.filter((r) => !state || r.run_status === state);
  const picked = runId ?? shown[0]?.run_id ?? null;
  const w = wide ? "Reduce" : "Expand";
  return (
    <Dialog label={`${title} · Activity`} cls={`side${wide ? " wide" : ""}`} onClose={onClose}>
      <div className="imp act">
        <div className="qvh">
          <div className="qvt">
            <span className="qvp">{title} · Activity</span>
            <button className="btn2" type="button" onClick={() => setSeen((n) => n + 1)}><Icon name="refresh" /><span>Refresh Runs</span></button>
            <button className="ib" type="button" aria-pressed={wide} aria-label={w} title={w} onClick={() => setWide(!wide)}><Icon name={wide ? "shrink" : "expand"} /></button>
            <button className="ib" type="button" aria-label="Close" title="Close (Esc)" onClick={onClose}><Icon name="close" /></button>
          </div>
          <h2>Runs of this step</h2>
          <div className="qvs">Newest first · {runs.length} {runs.length === 1 ? "Run" : "Runs"}</div>
        </div>
        <div className="acb">
          <div className="acl">
            <label className="sel"><span className="vh">Run state</span>
              <select value={state} onChange={(e) => setState(e.target.value)}>
                {[["", "All states"], ["running", "Running"], ["completed", "Completed"], ["stopped", "Stopped"], ["failed", "Failed"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <Icon name="down" />
            </label>
            <ol>
              {shown.map((r) => (
                <li key={r.run_id}>
                  <button type="button" aria-current={r.run_id === picked} onClick={() => onPick(r.run_id)}>
                    <span><b>Run {r.run_id}</b><small>{r.project_workflow}{r.subject_area_name && ` · ${r.subject_area_name}`}</small><small>{when(r.started_time)}</small></span>
                    <RunTag status={r.run_status} />
                  </button>
                </li>
              ))}
              {!shown.length && <li className="quiet">No Run in this state.</li>}
            </ol>
          </div>
          <div className="acd">
            {picked !== null
              ? <RunDetail key={picked} ctx={ctx} runId={picked} onEnded={() => { setSeen((n) => n + 1); onEnded(); }} />
              : <p className="quiet">No Run yet for {title}. Press Run on the page to start one.</p>}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
