// The prompts a tenant's Runs use, by step, and one prompt's versions and text, as the prototype draws them. A global
// prompt is copied into the tenant to change it; a tenant's own prompt is edited, and every save makes a new version
// (Developers and Tenant Admins, with the lock). A Tenant Admin makes it the tenant's default. A Super Admin also
// edits a global prompt and sets the global default (PROMPT-002).

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import { Badge, RefreshButton, when, whyNoChange } from "./ui";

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
  const [texts, setTexts] = useState({ system: "", instruction: "" });
  const [seen, setSeen] = useState(0);
  const path = `/api/tenants/${ctx.tenant.tenant_id}/prompts/${promptId}`;
  useEffect(() => { api<Prompt>("GET", path).then(setPrompt).catch(ctx.showError); }, [promptId, seen]);
  useEffect(() => {
    const v = prompt?.versions[shown];
    if (v) setTexts({ system: v.system_prompt, instruction: v.instruction_prompt });
  }, [prompt, shown]);
  if (!prompt) return null;
  const v = prompt.versions[shown];
  const latest = prompt.versions[0]?.prompt_version_number ?? 0;
  const superAdmin = ctx.user.is_super_admin;
  const why = prompt.is_global && !superAdmin ? "A global prompt is for every tenant. Copy it to this tenant to change it." : whyNoChange(ctx);
  const admin = ctx.tenant.permissions.includes("MANAGE_TENANT") && (!prompt.is_global || superAdmin);
  const edited = !!v && (texts.system !== v.system_prompt || texts.instruction !== v.instruction_prompt);
  const save = () => api<{ prompt_version_number: number }>("POST", `${path}/versions`, { system_prompt: texts.system, instruction_prompt: texts.instruction })
    .then((r) => { ctx.tell(`Saved as version ${r.prompt_version_number}. The next Run with this prompt uses it.`); setShown(0); setSeen((n) => n + 1); })
    .catch(ctx.showError);
  const copy = () => api<{ prompt_id: number }>("POST", `${path}/copy`, { prompt_name: `${prompt.prompt_name} (${ctx.tenant.tenant_code})` })
    .then((r) => { ctx.tell("Copied to this tenant at version 1. Edit it here; a Tenant Admin can make it the default."); ctx.go(`#/prompt/${r.prompt_id}`); })
    .catch(ctx.showError);
  const setDefault = (is_default: boolean) => api("PUT", `${path}/default`, { is_default }).then(() => setSeen((n) => n + 1)).catch(ctx.showError);
  return (
    <div className="workspace prompt-detail-workspace">
      <header className="prompt-detail-commandbar">
        <div>
          <a className="text-action" href="#/prompts">← Back to Prompts</a>
          <p className="prompt-context-line">{prompt.is_global ? "Global" : "This Tenant"} · {prompt.project_workflow} · {kindOf(prompt.workflow_execution_mode)} Run</p>
          <h1>{prompt.prompt_name}</h1>
          <p>{prompt.is_default ? `The default for its step, ${prompt.is_global ? "unless a tenant has its own" : "in this tenant"}.` : "Not a default."}</p>
        </div>
        <div className="prompt-detail-actions">
          {why ? <span className="lock-context">{why.replace(/^ACCESS-00\d: /, "")}</span> : <span className="lock-context is-held">Editing available</span>}
          <RefreshButton onClick={() => setSeen((n) => n + 1)} />
          {prompt.is_global && (
            <button className="button button-secondary button-small" type="button" disabled={!!whyNoChange(ctx)} title={whyNoChange(ctx)} onClick={copy}>Copy to this tenant</button>
          )}
          {(!prompt.is_global || (superAdmin && !prompt.is_default)) && (
            <button className="button button-secondary button-small" type="button" disabled={!admin} title={admin ? undefined : "ACCESS-002: only a Tenant Admin sets the default."}
                    onClick={() => setDefault(!prompt.is_default)}>{prompt.is_default ? "Use the global default" : "Make default"}</button>
          )}
        </div>
      </header>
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
            <form className="prompt-body-editor" onSubmit={(e) => { e.preventDefault(); save(); }}>
              <div className="prompt-body-tabs">
                {([["instruction", "Instructions"], ["system", "System"]] as const).map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={pane === key} onClick={() => setPane(key)}>{label}</button>
                ))}
              </div>
              <section className="prompt-text-editor">
                <header><label>{pane === "system" ? "System text" : "Instruction text"}</label></header>
                <textarea readOnly={!!why} rows={18} value={texts[pane]} onChange={(e) => setTexts({ ...texts, [pane]: e.target.value })} />
              </section>
              <section className="prompt-preview-section">
                <p className="prompt-editor-note">The prompt builder adds the tables and the context for the step. They are not typed here.</p>
              </section>
              {(!prompt.is_global || superAdmin) && (
                <footer className="prompt-editor-actions">
                  <span>Every save makes a new version. Version {latest} stays as it is.</span>
                  <div>
                    <button className="button button-secondary" type="button" disabled={!edited} onClick={() => setTexts({ system: v.system_prompt, instruction: v.instruction_prompt })}>Reset edits</button>
                    <button className="button button-primary" type="submit" disabled={!!why || !edited} title={why}>Save as version {latest + 1}</button>
                  </div>
                </footer>
              )}
            </form>
          </section>
        )}
      </div>
    </div>
  );
}
