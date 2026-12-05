// The Prompts page and one prompt's page, as the prototype draws them: the prompts a tenant's Runs use, a tab for each
// step, with a quick view; then one prompt's text, version by version. A global prompt is copied into the tenant to
// change it; a tenant's own prompt is edited, and every save makes a new version at once, with no change set
// (Developers and Tenant Admins, with the lock). A Tenant Admin makes it the tenant's default. A Super Admin also
// edits a global prompt and sets the global default (PROMPT-002).

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import { TYPES } from "./ContextPage";
import { Icon } from "./icons";
import { Back, Dialog, Head, ListPage, Nil, pl, Props, Refresher, Tag } from "./List";
import type { Sheet } from "./List";
import { when, whyNoChange } from "./ui";

type PromptRow = { prompt_id: number; prompt_name: string; project_workflow: string; workflow_execution_mode: string;
  is_default: boolean; is_global: boolean; is_used: boolean; latest_version: number; updated_time: string };
type Version = { prompt_version_number: number; system_prompt: string; instruction_prompt: string; created_time: string;
  created_by_name: string | null };
type Prompt = Omit<PromptRow, "is_used" | "updated_time"> & { versions: Version[]; note_types: string[] };

// the steps in the path's order, and the tabs that group them
const STEP: Record<string, string> = {
  object_enrichment: "Object enrichment", attribute_enrichment: "Attribute enrichment", analysis: "Relationships", subject_area: "Subject areas",
  operational: "Silver model", dimensional: "Gold model", operational_mapping: "Silver mapping", dimensional_mapping: "Gold mapping",
  operational_code: "Silver code", dimensional_code: "Gold code", operational_validation: "Silver validation", dimensional_validation: "Gold validation",
};
const TABS: Record<string, string> = {
  all: "All steps", enrichment: "Enrichment", analysis: "Relationships", subject_area: "Subject areas", operational: "Silver model",
  dimensional: "Gold model", mapping: "Mapping", code: "Code", validation: "Validation",
};
const tabOf = (workflow: string) => (workflow.endsWith("_enrichment") ? "enrichment" : (/_(mapping|code|validation)$/.exec(workflow)?.[1] ?? workflow));
const KIND: Record<string, string> = { one_shot: "One shot", tool_assisted: "Tool based" };
const holes = (text: string) => [...text.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]); // the placeholders a Run fills in
const ownerOf = (ctx: Ctx, p: { is_global: boolean }) => (p.is_global ? "Global" : ctx.tenant.tenant_code);
const STEPS = Object.keys(STEP);
const order = (a: PromptRow, b: PromptRow) => STEPS.indexOf(a.project_workflow) - STEPS.indexOf(b.project_workflow) || Number(b.is_global) - Number(a.is_global) || a.prompt_id - b.prompt_id;

/** A prompt's page; its name rides along for the path bar. */
export const promptHref = (p: { prompt_id: number; prompt_name: string }) => `#/prompt/${p.prompt_id}/${encodeURIComponent(p.prompt_name)}`;

function usePrompts(ctx: Ctx, seen: number) {
  const [rows, setRows] = useState<PromptRow[]>([]);
  useEffect(() => { api<PromptRow[]>("GET", `/api/tenants/${ctx.tenant.tenant_id}/prompts`).then(setRows).catch(ctx.showError); }, [ctx.tenant.tenant_id, seen]);
  return rows;
}
function usePrompt(ctx: Ctx, id: number, seen = 0) {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  useEffect(() => { api<Prompt>("GET", `/api/tenants/${ctx.tenant.tenant_id}/prompts/${id}`).then(setPrompt).catch(ctx.showError); }, [id, seen]);
  return prompt?.prompt_id === id ? prompt : null;
}

/** Default: a tenant's own, or the global one; grey when the tenant has its own default for the step. */
function DefTag({ ctx, p, rows }: { ctx: Ctx; p: PromptRow | Prompt; rows: PromptRow[] }) {
  if (!p.is_default) return null;
  if (!p.is_global) return <Tag cls="ok">Tenant default</Tag>;
  const code = ctx.tenant.tenant_code;
  return rows.find((r) => r.prompt_id === p.prompt_id)?.is_used === false
    ? <span className="st off" title={`Not used in ${code}: ${code} has its own default for this step.`}>Global default</span>
    : <Tag cls="ok">Global default</Tag>;
}

/** Whether the tenant's Runs of the step use this prompt, or which one they use. */
function Used({ p, rows }: { p: PromptRow | Prompt; rows: PromptRow[] }) {
  const u = rows.find((r) => r.is_used && r.project_workflow === p.project_workflow && r.workflow_execution_mode === p.workflow_execution_mode);
  if (u?.prompt_id === p.prompt_id) return <>Yes, for {STEP[p.project_workflow]}</>;
  return u ? <>No. They use <a className="ul" href={promptHref(u)}>{u.prompt_name}</a></> : <>No</>;
}

/** The quick view: the latest version's first paragraph, the prompt's facts, and the inputs a Run fills in. */
function Peek({ ctx, r, rows }: { ctx: Ctx; r: PromptRow; rows: PromptRow[] }) {
  const v = usePrompt(ctx, r.prompt_id)?.versions[0];
  const inputs = v ? holes(v.instruction_prompt) : [];
  return (
    <div className="qvb">
      {v && <p className="qvd">{v.system_prompt.split("\n\n")[0].replaceAll("\n", " ")}</p>}
      <Props pairs={[["Step", STEP[r.project_workflow]], ["Workflow", r.project_workflow, true], ["Kind of Run", KIND[r.workflow_execution_mode]],
        ["Belongs to", ownerOf(ctx, r)], ["Latest version", `Version ${r.latest_version} · ${when(r.updated_time)}`],
        [`Runs in ${ctx.tenant.tenant_code}`, <Used p={r} rows={rows} />]]} />
      {v && <><h3>Inputs<small>{inputs.length}</small></h3><p className="pin">{inputs.map((h) => <code key={h} className="sv">{h}</code>)}</p></>}
    </div>
  );
}

export function PromptsPage({ ctx }: { ctx: Ctx }) {
  const [seen, setSeen] = useState(0);
  const rows = usePrompts(ctx, seen);
  const code = ctx.tenant.tenant_code;
  const sheet = (tab: string, title: string): Sheet<PromptRow> => ({
    title, one: "prompt", many: "prompts", none: "No prompts for this step.", nameKey: "prompt_name", order,
    rows: rows.filter((p) => tab === "all" || tabOf(p.project_workflow) === tab),
    id: (r) => String(r.prompt_id), find: (r) => `${r.prompt_name} ${STEP[r.project_workflow]}`,
    filters: [
      { key: "owner", label: "Belongs to", all: "Global and tenant", options: [["Global", "Global"], [code, code]], test: (r, v) => ownerOf(ctx, r) === v },
      { key: "workflow_execution_mode", label: "Kind of Run", all: "All kinds of Run", options: Object.entries(KIND) },
    ],
    cols: [
      { key: "prompt_name", label: "Prompt" },
      { key: "project_workflow", label: "Step", pri: 3, show: (r) => STEP[r.project_workflow] },
      { key: "workflow_execution_mode", label: "Kind of Run", pri: 3, show: (r) => KIND[r.workflow_execution_mode] },
      { key: "owner", label: "Belongs to", pri: 2, show: (r) => ownerOf(ctx, r) },
      { key: "latest_version", label: "Latest version", num: true, pri: 2, show: (r) => `v${r.latest_version}` },
      { key: "is_default", label: "Default", show: (r) => (r.is_default ? <DefTag ctx={ctx} p={r} rows={rows} /> : <Nil />) },
      { key: "updated_time", label: "Updated", dim: true, pri: 2, show: (r) => when(r.updated_time) },
    ],
    quick: {
      where: (r) => `${ownerOf(ctx, r)} prompt · ${KIND[r.workflow_execution_mode]} Run`, name: (r) => r.prompt_name,
      sub: (r) => <DefTag ctx={ctx} p={r} rows={rows} />, body: (r) => <Peek key={r.prompt_id} ctx={ctx} r={r} rows={rows} />, open: promptHref,
    },
  });
  return (
    <ListPage title="Prompts" refresh={<Refresher data={rows} onClick={() => setSeen((n) => n + 1)} />}
              tabs={Object.fromEntries(Object.entries(TABS).map(([k, title]) => [k, sheet(k, title)]))} />
  );
}

/** One prompt: its versions, and the text of the one shown. Typing keeps the text here until Save or Reset edits. */
export function PromptPage({ ctx, promptId }: { ctx: Ctx; promptId: number }) {
  const [seen, setSeen] = useState(0);
  const rows = usePrompts(ctx, seen);
  const prompt = usePrompt(ctx, promptId, seen);
  const [shown, setShown] = useState(0);
  const [pane, setPane] = useState<"system" | "instruction">("system");
  const [edits, setEdits] = useState<{ system: string; instruction: string } | null>(null);
  const [err, setErr] = useState("");
  const [history, setHistory] = useState(false);
  if (!prompt) return null;
  const path = `/api/tenants/${ctx.tenant.tenant_id}/prompts/${promptId}`;
  const code = ctx.tenant.tenant_code;
  const step = STEP[prompt.project_workflow];
  const v = prompt.versions[shown];
  const latest = prompt.versions[0].prompt_version_number;
  const texts = edits ?? { system: v.system_prompt, instruction: v.instruction_prompt };
  const edited = texts.system !== v.system_prompt || texts.instruction !== v.instruction_prompt;
  const superAdmin = ctx.user.is_super_admin;
  const why = prompt.is_global && !superAdmin ? "PROMPT-002: a global prompt is for every tenant. Copy it to this tenant to change it there." : whyNoChange(ctx);
  const defWhy = ctx.tenant.permissions.includes("MANAGE_TENANT") ? "" : "ACCESS-002: only a Tenant Admin sets the default.";
  const copied = prompt.is_global && rows.find((r) => !r.is_global && r.prompt_name === `${prompt.prompt_name} (${code})`);
  const inputs = holes(texts.instruction);
  const by = (x: Version, starter: string) => `${when(x.created_time)} · ${x.created_by_name ?? starter}`;

  const show = (i: number) => { setShown(i); setEdits(null); setErr(""); };
  const save = () => api<{ prompt_version_number: number }>("POST", `${path}/versions`, { system_prompt: texts.system, instruction_prompt: texts.instruction })
    .then((r) => { ctx.tell(`Saved as version ${r.prompt_version_number}. The next Run with this prompt uses it.`); show(0); setSeen((n) => n + 1); })
    .catch((e: Error) => setErr(e.message)); // refused: the text stays as typed
  const copy = () => {
    const name = `${prompt.prompt_name} (${code})`;
    api<{ prompt_id: number }>("POST", `${path}/copy`, { prompt_name: name })
      .then((r) => { ctx.tell("Copied to this tenant at version 1. Edit it here; a Tenant Admin can make it the default."); ctx.go(promptHref({ prompt_id: r.prompt_id, prompt_name: name })); })
      .catch(ctx.showError);
  };
  const setDefault = (on: boolean) => api("PUT", `${path}/default`, { is_default: on })
    .then(() => {
      ctx.tell(on ? `${prompt.prompt_name} is now ${prompt.is_global ? "the global" : `${code}’s`} default for ${step}. The next Run uses it.` : `${code}’s ${step} Runs use the global default again.`);
      setSeen((n) => n + 1);
    })
    .catch(ctx.showError);

  return (
    <div className="doc full">
      <Back to="#/prompts" label="Prompts" />
      <Head eyebrow={`${ownerOf(ctx, prompt)} prompt · ${step}`} title={prompt.prompt_name}
            tags={prompt.is_default ? <DefTag ctx={ctx} p={prompt} rows={rows} /> : <Tag cls="off">Not a default</Tag>}
            actions={<>
              <button className="btn2" type="button" onClick={() => setHistory(true)}><Icon name="history" /><span>Version history</span><small className="bct">{prompt.versions.length}</small></button>
              {prompt.is_global && (copied
                ? <a className="btn2" href={promptHref(copied)}><Icon name="right" /><span>Open {code}’s copy</span></a>
                : <button className="btn2" type="button" disabled={!!whyNoChange(ctx)} title={whyNoChange(ctx)} onClick={copy}><Icon name="copy" /><span>Copy to this tenant</span></button>)}
              {(!prompt.is_global || (superAdmin && !prompt.is_default)) && (
                <button className="btn2" type="button" disabled={!!defWhy} title={defWhy} onClick={() => setDefault(!prompt.is_default)}>{prompt.is_default ? "Use the global default" : "Make default"}</button>
              )}
            </>} />
      <dl className="kv">
        <div><dt>Workflow</dt><dd><code>{prompt.project_workflow}</code></dd></div>
        <div><dt>Kind of Run</dt><dd>{KIND[prompt.workflow_execution_mode]}</dd></div>
        <div><dt>Used by Runs in {code}</dt><dd><Used p={prompt} rows={rows} /></dd></div>
        <div><dt>Context it reads</dt><dd>{prompt.note_types.map((t) => TYPES[t]).join(", ")}</dd></div>
      </dl>
      <section className="ped" aria-labelledby="pe-h">
        <div className="pedh">
          <h2 id="pe-h">Version {v.prompt_version_number}</h2>{shown ? <Tag cls="off">Older version</Tag> : <Tag cls="ok">Latest</Tag>}
          <span className="pedw">{by(v, "Starter")}</span>
          <div className="rtabs seg" role="tablist" aria-label="Text">
            {([["system", "System"], ["instruction", "Instructions"]] as const).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={pane === k} onClick={() => setPane(k)}>{label}</button>
            ))}
          </div>
        </div>
        {why && <p className="note"><b>Read only.</b> {why}</p>}
        <label className="vh" htmlFor="pe-text">{pane === "system" ? "System text" : "Instruction text"}</label>
        <textarea id="pe-text" className="ptx" spellCheck={false} wrap="off" readOnly={!!why} value={texts[pane]}
                  onChange={(e) => setEdits({ ...texts, [pane]: e.target.value })} />
        {pane === "instruction"
          ? <><p className="quiet sm">A Run puts each input in place of its placeholder (PROMPT-001), then adds the person’s extra instructions.</p>
              <p className="pin">{inputs.map((h, i) => <code key={i} className="sv">{`{{ ${h} }}`}</code>)}</p></>
          : <p className="quiet sm">Sent as it is, as the system message. The AI reads it before the instruction.</p>}
      </section>
      {(!prompt.is_global || superAdmin) && (
        <div className="qvf page">
          <p className={`dlfn${err ? " err" : ""}`}>{err || why || `Every save makes a new version. Version ${latest} stays as it is.`}</p>
          <button className="btn2" type="button" disabled={!edited} onClick={() => show(shown)}>Reset edits</button>
          <button className="btn" type="button" disabled={!!why || !edited} onClick={save}>Save as version {latest + 1}</button>
        </div>
      )}
      {history && (
        <Dialog label="Version history" cls="side narrow" onClose={() => setHistory(false)}>
          <div className="imp">
            <div className="qvh">
              <div className="qvt">
                <span className="qvp">{prompt.prompt_name}</span>
                <button className="ib" type="button" aria-label="Close" title="Close (Esc)" onClick={() => setHistory(false)}><Icon name="close" /></button>
              </div>
              <h2>Version history</h2>
              <div className="qvs">Newest first · {pl(prompt.versions.length, "version")}. Versions never change.</div>
            </div>
            <ol className="vhist">
              {prompt.versions.map((x, i) => (
                <li key={x.prompt_version_number}>
                  <button type="button" aria-current={i === shown || undefined} onClick={() => { show(i); setHistory(false); }}>
                    <span><b>Version {x.prompt_version_number}</b><small>{by(x, "Starter, added by the install")}</small></span>
                    {i === 0 && <Tag cls="ok">Latest</Tag>}{i === shown && <span className="dim">Shown</span>}
                  </button>
                </li>
              ))}
            </ol>
          </div>
        </Dialog>
      )}
    </div>
  );
}
