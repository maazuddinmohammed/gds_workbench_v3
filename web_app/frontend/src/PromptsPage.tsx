// The prompts a tenant's Runs use, by step, and one prompt's versions and text, as the prototype draws them. Read
// only for now: who may save a version, and whether a tenant may change a global prompt, wait for Maaz's decision.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import { Badge, DetailHeader, RefreshButton, when } from "./ui";

type PromptRow = { prompt_id: number; prompt_name: string; project_workflow: string; workflow_execution_mode: string;
  is_default: boolean; is_global: boolean; latest_version: number };
type Version = { prompt_version_number: number; system_prompt: string; instruction_prompt: string; created_time: string };
type Prompt = PromptRow & { versions: Version[] };

const STEP_TABS: [string, string][] = [
  ["all", "All steps"], ["enrichment", "Enrichment"], ["analysis", "Relationships"], ["subject_area", "Subject areas"],
  ["operational", "Silver model"], ["dimensional", "Gold model"], ["mapping", "Mapping"], ["code", "Code"], ["validation", "Validation"],
];
const tabOf = (workflow: string) =>
  workflow.endsWith("_enrichment") ? "enrichment" : (/_(mapping|code|validation)$/.exec(workflow)?.[1] ?? workflow);
const kindOf = (mode: string) => (mode === "tool_assisted" ? "Tool based" : "One shot");

export function PromptsPage({ ctx }: { ctx: Ctx }) {
  const [rows, setRows] = useState<PromptRow[]>([]);
  const [tab, setTab] = useState("all");
  const [seen, setSeen] = useState(0);
  useEffect(() => {
    api<PromptRow[]>("GET", `/api/tenants/${ctx.tenant.tenant_id}/prompts`).then(setRows).catch(ctx.showError);
  }, [ctx.tenant.tenant_id, seen]);
  const order = (p: PromptRow) => STEP_TABS.findIndex(([k]) => k === tabOf(p.project_workflow)) * 10 + (p.project_workflow.startsWith("dimensional") ? 5 : 0);
  const list = rows.filter((p) => tab === "all" || tabOf(p.project_workflow) === tab).sort((a, b) => order(a) - order(b) || a.prompt_id - b.prompt_id);
  return (
    <div className="prompts-library workflow-command-center">
      <header className="prompts-commandbar">
        <div><h1>Prompts</h1></div>
        <div className="prompts-command-actions">
          <span className="lock-context">Read only for now</span>
          <RefreshButton onClick={() => setSeen((n) => n + 1)} />
        </div>
      </header>
      <nav className="metadata-sheet-tabs prompt-step-tabs" aria-label="Steps">
        {STEP_TABS.map(([key, label]) => (
          <button key={key} type="button" aria-current={tab === key ? "page" : undefined} onClick={() => setTab(key)}>{label}</button>
        ))}
      </nav>
      <section className="prompt-ledger">
        <div className="table-scroll prompt-table-scroll ledger-grid" role="region" tabIndex={0}>
          <table>
            <thead><tr><th>Prompt</th><th>Belongs to</th><th>Step / kind of Run</th><th>Latest version</th><th>Default</th></tr></thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.prompt_id}>
                  <td><a className="text-action prompt-template-name" href={`#/prompt/${p.prompt_id}`}><strong>{p.prompt_name}</strong></a></td>
                  <td><span className={`prompt-ownership ${p.is_global ? "is-global" : "is-tenant"}`}>{p.is_global ? "Global" : "Tenant"}</span></td>
                  <td><span className="prompt-stage-cell"><strong>{p.project_workflow}</strong><small>{kindOf(p.workflow_execution_mode)} Run</small></span></td>
                  <td><span className="prompt-version-cell"><strong>v{p.latest_version}</strong></span></td>
                  <td>{p.is_default ? <Badge kind="success">{p.is_global ? "Global default" : "Tenant default"}</Badge> : "—"}</td>
                </tr>
              ))}
              {list.length === 0 && <tr><td colSpan={5}><div className="surface-state compact">No prompts for this step.</div></td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function PromptPage({ ctx, promptId }: { ctx: Ctx; promptId: number }) {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [shown, setShown] = useState(0);
  const [pane, setPane] = useState<"instruction" | "system">("instruction");
  useEffect(() => {
    api<Prompt>("GET", `/api/tenants/${ctx.tenant.tenant_id}/prompts/${promptId}`).then(setPrompt).catch(ctx.showError);
  }, [promptId]);
  if (!prompt) return null;
  const v = prompt.versions[shown];
  return (
    <div className="workspace prompt-detail-workspace">
      <DetailHeader back="#/prompts" label="Prompts" title={prompt.prompt_name}
                    sub={`${prompt.project_workflow} · ${kindOf(prompt.workflow_execution_mode)} Run${prompt.is_default ? " · the default for its step" : ""}`} />
      <div className="prompt-detail-layout">
        <aside className="prompt-history-panel">
          <details open>
            <summary>Version history <span>{prompt.versions.length}</span></summary>
            <ol>
              {prompt.versions.map((x, i) => (
                <li key={x.prompt_version_number}>
                  <button className={i === shown ? "is-active" : ""} type="button" onClick={() => setShown(i)}>
                    <span><strong>Version {x.prompt_version_number}</strong><small>{when(x.created_time)}</small></span>
                    {i === 0 && <Badge kind="success">Latest</Badge>}
                  </button>
                </li>
              ))}
            </ol>
          </details>
        </aside>
        {v && (
          <section className="prompt-version-panel">
            <header className="prompt-version-header">
              <div><h2>Version {v.prompt_version_number}</h2></div>
              <div>{shown === 0 && <Badge kind="success">Latest</Badge>}</div>
            </header>
            <div className="prompt-body-editor">
              <div className="prompt-body-tabs">
                {([["instruction", "Instructions"], ["system", "System"]] as const).map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={pane === key} onClick={() => setPane(key)}>{label}</button>
                ))}
              </div>
              <section className="prompt-text-editor">
                <header><label>{pane === "system" ? "System text" : "Instruction text"}</label></header>
                <textarea readOnly rows={18} value={pane === "system" ? v.system_prompt : v.instruction_prompt} />
              </section>
              <section className="prompt-preview-section">
                <p className="prompt-editor-note">The prompt builder adds the step's inputs, the guide to them and the Notes. They are not typed here.</p>
              </section>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
