// The project's Settings page, as the prototype draws it: name and description, the Silver and Gold schemas, each
// model's SCD type, naming instructions and audit columns, the sample settings and the subject area size. Save makes
// one draft of the name and description (part project) and the settings (part project_config), reviewed and applied
// like any change (Nov 29, Maaz: the version moves, whether the web app or VS Code changed them). The audit columns
// are shown, not edited yet.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import type { ProjectDetail } from "./api";
import { Ledger, LockNote, saveDraft } from "./proto";
import { whyNoChange } from "./ui";

type Schema = { schema_name: string; description?: string | null };
type Audit = { name: string; data_type: string; nullable: boolean; definition: string };
type M = "operational" | "dimensional";
const SCD: Record<string, string> = { "": "Not set", type_1: "SCD Type 1 · overwrite changes", type_2: "SCD Type 2 · keep history" };

// The fields this page edits, as the form holds them.
const formOf = (p: ProjectDetail | null, c: Record<string, any> = p?.project_config ?? {}) => ({
  project_name: p?.project_name ?? "",
  project_description: p?.project_description ?? "",
  operational_schemas: (c.operational_schemas ?? []) as Schema[],
  dimensional_schemas: (c.dimensional_schemas ?? []) as Schema[],
  operational_entity_scd_type: c.operational_entity_scd_type ?? "",
  dimensional_entity_scd_type: c.dimensional_entity_scd_type ?? "",
  operational_naming_instructions: c.operational_naming_instructions ?? "",
  dimensional_naming_instructions: c.dimensional_naming_instructions ?? "",
  is_sample_storage_allowed: !!c.is_sample_storage_allowed,
  sample_size: String(c.sample_size ?? 5),
  subject_area_target_column_count: String(c.subject_area_target_column_count ?? 800),
});
type Form = ReturnType<typeof formOf>;

// The records a draft carries: empty text is no value, and a schema row with no name is left out.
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
});

export function SettingsPage({ ctx }: { ctx: Ctx }) {
  const p = ctx.project;
  const c = p?.project_config ?? {};
  const [form, setForm] = useState(() => formOf(p));
  useEffect(() => setForm(formOf(p)), [ctx.projectId, p?.project_version]);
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
    const audit: Audit[] = c[`${m}_audit_columns`] ?? [];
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
          <div className="atlas-audit-head"><div><span>Audit columns</span><small>Python adds these to every entity, in this order, after the entity's own attributes.</small></div></div>
          <Ledger cols={5} scroll="table-scroll atlas-audit-scroll" cls="atlas-audit-table" label={`${name} audit columns`} empty="Using the defaults."
                  head={<><th>#</th><th>Column</th><th>Data type</th><th>Nullable</th><th>Definition</th></>}>
            {audit.map((a, i) => (
              <tr key={a.name}><td className="atlas-audit-n">{i + 1}</td><td><strong>{a.name}</strong></td><td>{a.data_type}</td><td>{a.nullable ? "Yes" : "No"}</td><td className="atlas-audit-def">{a.definition}</td></tr>
            ))}
          </Ledger>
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
          <button className="button button-secondary button-small" type="button" onClick={() => { setForm(formOf(p)); ctx.refresh(); }}>Refresh saved settings</button>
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
