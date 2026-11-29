// The project's Settings page, as the prototype draws it: name and description, the Silver and Gold schemas, each
// model's SCD type, naming instructions and audit columns, the sample settings and the subject area size. Read only:
// whether settings save directly or through a change set is still Maaz's decision, so the form shows what is saved.

import type { Ctx } from "./App";
import { Ledger } from "./proto";

type Schema = { schema_name: string; description?: string | null };
type Audit = { name: string; data_type: string; nullable: boolean; definition: string };
const SCD: Record<string, string> = { "": "Not set", type_1: "SCD Type 1 · overwrite changes", type_2: "SCD Type 2 · keep history" };
const NOT_YET = "Saving settings is not built yet: it waits for the choice of saving directly or through a change set.";

export function SettingsPage({ ctx }: { ctx: Ctx }) {
  const p = ctx.project;
  if (!p) return null;
  const c = p.project_config ?? {};
  const card = (title: string, n: number | null, body: React.ReactNode, open = true) => (
    <details className="create-project-settings atlas-settings-card" open={open}>
      <summary>{title}{n !== null && <span>{n}</span>}</summary>
      <div className="create-project-fields">{body}</div>
    </details>
  );
  const schemas = (m: "operational" | "dimensional", name: string) => {
    const list: Schema[] = c[`${m}_schemas`] ?? [];
    return card(`${name} schemas`, list.length, (
      <div className="atlas-schema-list">
        {list.map((x) => (
          <div key={x.schema_name} className="atlas-schema-row"><strong>{x.schema_name}</strong><span>{x.description || <span className="field-help">No description</span>}</span></div>
        ))}
      </div>
    ));
  };
  const model = (m: "operational" | "dimensional", name: string) => {
    const audit: Audit[] = c[`${m}_audit_columns`] ?? [];
    return card(`${name} model settings`, null, (
      <>
        <label><span>SCD type</span>
          <select disabled value={c[`${m}_entity_scd_type`] ?? ""}>{Object.entries(SCD).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <small className="field-help">{m === "operational" ? "Guides the Silver model and its mapping." : "Guides dimensions and their mapping. Facts keep no history."}</small>
        </label>
        <label><span>Naming instructions</span><textarea rows={2} readOnly value={c[`${m}_naming_instructions`] ?? ""} />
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
        <div className="workflow-command-context"><span className="lock-context">Read only for now</span></div>
        <div className="workflow-command-actions"><button className="button button-secondary button-small" type="button" onClick={ctx.refresh}>Refresh saved settings</button></div>
      </header>
      <form className="project-definition-form" onSubmit={(e) => e.preventDefault()}>
        <fieldset className="create-project-fields">
          <div className="project-definition-identity atlas-settings-card">
            <label><span>Project name <small>Required</small></span><input readOnly value={p.project_name} /></label>
            <label><span>Description</span><textarea rows={2} readOnly value={p.project_description ?? ""} /></label>
          </div>
          {schemas("operational", "Silver")}{schemas("dimensional", "Gold")}
          {model("operational", "Silver")}{model("dimensional", "Gold")}
          {card("Sample values", null, (
            <>
              <label className="checkbox-field"><input type="checkbox" disabled checked={!!c.is_sample_storage_allowed} /><span>Sample values may be stored</span></label>
              <small className="field-help">Off: samples are fetched for a Run and thrown away after it.</small>
              <label><span>Sample size</span><input type="number" readOnly value={c.sample_size ?? 5} />
                <small className="field-help">Real values shown to the AI for each column. Default 5, at most 10.</small></label>
            </>
          ), false)}
          {card("Subject areas", null, (
            <label><span>Target columns per area</span><input type="number" readOnly value={c.subject_area_target_column_count ?? ""} />
              <small className="field-help">The Subject Areas Run keeps each area near this many columns.</small></label>
          ), false)}
        </fieldset>
        <footer className="dialog-actions">
          <p>Version {p.project_version}.</p>
          <div><button className="button button-primary" type="button" disabled title={NOT_YET}>Save settings</button></div>
        </footer>
      </form>
    </section>
  );
}
