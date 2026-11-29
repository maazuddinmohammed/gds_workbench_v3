// The project's Settings page, as the prototype draws it: name and description, the Silver and Gold schemas, each
// model's SCD type, naming instructions and audit columns, the sample settings and the subject area size. Save makes
// one draft of the name and description (part project) and the settings (part project_config), reviewed and applied
// like any change (Nov 29, Maaz: the version moves, whether the web app or VS Code changed them). The form starts
// from the two parts' saved records, which name the default AI model by provider and name.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { Model } from "./api";
import { Ledger, LockNote, saveDraft } from "./proto";
import { useRecords } from "./Records";
import type { Row } from "./Records";
import { whyNoChange } from "./ui";

type Schema = { schema_name: string; description?: string | null };
type Audit = { name: string; data_type: string; nullable: boolean; definition: string };
type M = "operational" | "dimensional";
const SCD: Record<string, string> = { "": "Not set", type_1: "SCD Type 1 · overwrite changes", type_2: "SCD Type 2 · keep history" };

// The fields this page edits, as the form holds them. Audit columns stay null (the core/ defaults) until edited.
const formOf = (p: Row = {}, c: Record<string, any> = {}) => ({
  project_name: String(p.project_name ?? ""),
  project_description: String(p.project_description ?? ""),
  operational_schemas: (c.operational_schemas ?? []) as Schema[],
  dimensional_schemas: (c.dimensional_schemas ?? []) as Schema[],
  operational_entity_scd_type: c.operational_entity_scd_type ?? "",
  dimensional_entity_scd_type: c.dimensional_entity_scd_type ?? "",
  operational_naming_instructions: c.operational_naming_instructions ?? "",
  dimensional_naming_instructions: c.dimensional_naming_instructions ?? "",
  is_sample_storage_allowed: !!c.is_sample_storage_allowed,
  sample_size: String(c.sample_size ?? 5),
  subject_area_target_column_count: String(c.subject_area_target_column_count ?? 800),
  operational_audit_columns: (c.operational_audit_columns ?? null) as Audit[] | null,
  dimensional_audit_columns: (c.dimensional_audit_columns ?? null) as Audit[] | null,
  model: c.agent_model_name ? `${c.agent_provider_code}|${c.agent_model_name}` : "",
  default_reasoning_effort_code: c.default_reasoning_effort_code ?? "",
  default_max_turns: c.default_max_turns ? String(c.default_max_turns) : "",
});
type Form = ReturnType<typeof formOf>;

// The records a draft carries: empty text is no value, and a schema or audit row with no name is left out.
const documentsOf = (f: Form) => ({
  project: [{ project_name: f.project_name.trim(), project_description: f.project_description.trim() || null }],
  project_config: [settingsOf(f)],
});
const settingsOf = (f: Form) => ({
  operational_schemas: f.operational_schemas.filter((s) => s.schema_name.trim()),
  dimensional_schemas: f.dimensional_schemas.filter((s) => s.schema_name.trim()),
  operational_entity_scd_type: f.operational_entity_scd_type || null,
  dimensional_entity_scd_type: f.dimensional_entity_scd_type || null,
  operational_naming_instructions: f.operational_naming_instructions.trim() || null,
  dimensional_naming_instructions: f.dimensional_naming_instructions.trim() || null,
  is_sample_storage_allowed: f.is_sample_storage_allowed,
  sample_size: Number(f.sample_size),
  subject_area_target_column_count: Number(f.subject_area_target_column_count),
  operational_audit_columns: f.operational_audit_columns?.filter((a) => a.name.trim()) ?? null,
  dimensional_audit_columns: f.dimensional_audit_columns?.filter((a) => a.name.trim()) ?? null,
  agent_provider_code: f.model ? f.model.split("|")[0] : null,
  agent_model_name: f.model ? f.model.split("|")[1] : null,
  default_reasoning_effort_code: f.default_reasoning_effort_code || null,
  default_max_turns: f.default_max_turns ? Number(f.default_max_turns) : null,
});

export function SettingsPage({ ctx }: { ctx: Ctx }) {
  const p = ctx.project;
  const [seen, setSeen] = useState(0);
  const [project] = useRecords(ctx, "project", seen);
  const [config] = useRecords(ctx, "project_config", seen);
  const [form, setForm] = useState(() => formOf());
  const [models, setModels] = useState<Model[]>([]);
  useEffect(() => setForm(formOf(project, config)), [project, config]);
  useEffect(() => { api<Model[]>("GET", "/api/models").then(setModels).catch(ctx.showError); }, []);
  if (!p) return null;
  const why = whyNoChange(ctx);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });
  const card = (title: string, n: number | null, body: React.ReactNode, open = true) => (
    <details className="create-project-settings atlas-settings-card" open={open}>
      <summary>{title}{n !== null && <span>{n}</span>}</summary>
      <div className="create-project-fields">{body}</div>
    </details>
  );
  const schemas = (m: M, name: string) => {
    const k = `${m}_schemas` as const;
    const list = form[k];
    const edit = (i: number, s: Partial<Schema>) => set(k, list.map((x, j) => (j === i ? { ...x, ...s } : x)));
    return card(`${name} schemas`, list.length, (
      <>
        <div className="atlas-schema-list">
          {list.map((x, i) => (
            <div key={i} className="atlas-schema-row">
              <input aria-label={`${name} schema name`} placeholder="Schema name" value={x.schema_name} readOnly={!!why} onChange={(e) => edit(i, { schema_name: e.target.value })} />
              <input aria-label={`${name} schema description`} placeholder="Description" value={x.description ?? ""} readOnly={!!why} onChange={(e) => edit(i, { description: e.target.value })} />
              <button className="text-action" type="button" disabled={!!why} onClick={() => set(k, list.filter((_, j) => j !== i))}>Remove</button>
            </div>
          ))}
        </div>
        <div className="project-schema-add">
          <button className="button button-secondary button-small" type="button" disabled={!!why} title={why}
                  onClick={() => set(k, [...list, { schema_name: "", description: "" }])}>Add schema</button>
        </div>
      </>
    ));
  };
  const model = (m: M, name: string) => {
    const k = `${m}_audit_columns` as const;
    const audit = form[k];
    const edit = (i: number, a: Partial<Audit>) => set(k, (audit ?? []).map((x, j) => (j === i ? { ...x, ...a } : x)));
    const move = (i: number) => set(k, (audit ?? []).map((x, j, all) => (j === i - 1 ? all[i] : j === i ? all[i - 1] : x)));
    return card(`${name} model settings`, null, (
      <>
        <label><span>SCD type</span>
          <select disabled={!!why} title={why} value={form[`${m}_entity_scd_type`]} onChange={(e) => set(`${m}_entity_scd_type`, e.target.value)}>
            {Object.entries(SCD).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <small className="field-help">{m === "operational" ? "Guides the Silver model and its mapping." : "Guides dimensions and their mapping. Facts keep no history."}</small>
        </label>
        <label><span>Naming instructions</span>
          <textarea rows={2} readOnly={!!why} value={form[`${m}_naming_instructions`]} onChange={(e) => set(`${m}_naming_instructions`, e.target.value)} />
          <small className="field-help">Read by every {name} model Run. Key names come from here.</small>
        </label>
        <div className="atlas-audit">
          <div className="atlas-audit-head">
            <div><span>Audit columns</span><small>Python adds these to every entity, in this order, after the entity's own attributes.</small></div>
            <button className="button button-secondary button-small" type="button" disabled={!!why} title={why}
                    onClick={() => set(k, [...(audit ?? []), { name: "", data_type: "STRING", nullable: true, definition: "" }])}>Add column</button>
          </div>
          <Ledger cols={6} scroll="table-scroll atlas-audit-scroll" cls="atlas-audit-table" label={`${name} audit columns`} empty="Using the defaults."
                  head={<><th>#</th><th>Column</th><th>Data type</th><th>Nullable</th><th>Definition</th><th>Actions</th></>}>
            {(audit ?? []).map((a, i) => (
              <tr key={i}>
                <td className="atlas-audit-n">{i + 1}</td>
                <td><input aria-label="Column" value={a.name} readOnly={!!why} onChange={(e) => edit(i, { name: e.target.value })} /></td>
                <td><input aria-label="Data type" value={a.data_type} readOnly={!!why} onChange={(e) => edit(i, { data_type: e.target.value })} /></td>
                <td><input type="checkbox" aria-label="Nullable" checked={a.nullable} disabled={!!why} onChange={(e) => edit(i, { nullable: e.target.checked })} /></td>
                <td className="atlas-audit-def"><input aria-label="Definition" value={a.definition} readOnly={!!why} onChange={(e) => edit(i, { definition: e.target.value })} /></td>
                <td>
                  <button className="text-action" type="button" disabled={!!why || i === 0} onClick={() => move(i)}>Up</button>{" "}
                  <button className="text-action" type="button" disabled={!!why} onClick={() => set(k, (audit ?? []).filter((_, j) => j !== i))}>Remove</button>
                </td>
              </tr>
            ))}
          </Ledger>
          {audit && <button className="text-action" type="button" disabled={!!why} onClick={() => set(k, null)}>Use the defaults</button>}
        </div>
      </>
    ));
  };
  return (
    <section className="project-settings-page atlas-settings-page">
      <h1 className="project-section-title sr-only">Settings</h1>
      <header className="workspace-toolbar">
        <div className="workflow-command-context"><LockNote ctx={ctx} /></div>
        <div className="workflow-command-actions">
          <button className="button button-secondary button-small" type="button" onClick={() => { setSeen((n) => n + 1); ctx.refresh(); }}>Refresh saved settings</button>
        </div>
      </header>
      <form className="project-definition-form" onSubmit={(e) => { e.preventDefault(); saveDraft(ctx, documentsOf(form), "Settings"); }}>
        <fieldset className="create-project-fields">
          <div className="project-definition-identity atlas-settings-card">
            <label><span>Project name <small>Required</small></span><input required readOnly={!!why} value={form.project_name} onChange={(e) => set("project_name", e.target.value)} /></label>
            <label><span>Description</span><textarea rows={2} readOnly={!!why} value={form.project_description} onChange={(e) => set("project_description", e.target.value)} /></label>
          </div>
          {schemas("operational", "Silver")}{schemas("dimensional", "Gold")}
          {model("operational", "Silver")}{model("dimensional", "Gold")}
          {card("Sample values", null, (
            <>
              <label className="checkbox-field"><input type="checkbox" disabled={!!why} checked={form.is_sample_storage_allowed} onChange={(e) => set("is_sample_storage_allowed", e.target.checked)} /><span>Sample values may be stored</span></label>
              <small className="field-help">Off: samples are fetched for a Run and thrown away after it.</small>
              <label><span>Sample size</span><input type="number" min={1} max={10} readOnly={!!why} value={form.sample_size} onChange={(e) => set("sample_size", e.target.value)} />
                <small className="field-help">Real values shown to the AI for each column. Default 5, at most 10.</small></label>
            </>
          ), false)}
          {card("AI defaults", null, (
            <>
              <label><span>Model</span>
                <select disabled={!!why} title={why} value={form.model}
                        onChange={(e) => setForm({ ...form, model: e.target.value, default_reasoning_effort_code: "" })}>
                  <option value="">Use the app's defaults</option>
                  {models.map((x) => <option key={x.agent_model_id} value={`${x.agent_provider_code}|${x.agent_model_name}`}>{x.agent_model_display_name}</option>)}
                </select>
              </label>
              {form.model ? (
                <>
                  <label><span>Reasoning effort</span>
                    <select disabled={!!why} value={form.default_reasoning_effort_code} onChange={(e) => set("default_reasoning_effort_code", e.target.value)}>
                      <option value="">The model's default</option>
                      {(models.find((x) => `${x.agent_provider_code}|${x.agent_model_name}` === form.model)?.reasoning_effort_codes ?? [])
                        .map((code) => <option key={code} value={code}>{code}</option>)}
                    </select>
                    <small className="field-help">Only the efforts this model allows (RUN-002).</small>
                  </label>
                  <label><span>Maximum turns</span><input type="number" min={1} readOnly={!!why} value={form.default_max_turns} placeholder="100" onChange={(e) => set("default_max_turns", e.target.value)} />
                    <small className="field-help">For Runs that use tools. Empty: 100.</small></label>
                </>
              ) : <small className="field-help">Each Run picks its own model and effort.</small>}
            </>
          ), false)}
          {card("Subject areas", null, (
            <label><span>Target columns per area</span><input type="number" min={1} readOnly={!!why} value={form.subject_area_target_column_count} onChange={(e) => set("subject_area_target_column_count", e.target.value)} />
              <small className="field-help">The Subject Areas Run keeps each area near this many columns.</small></label>
          ), false)}
        </fieldset>
        <footer className="dialog-actions">
          <p>Editing version {p.project_version}. Save makes a draft to review and apply.</p>
          <div><button className="button button-primary" type="submit" disabled={!!why} title={why}>Save settings</button></div>
        </footer>
      </form>
    </section>
  );
}
