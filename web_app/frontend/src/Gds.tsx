// GDS workbooks on the Metadata page (design/shared/gds-workbook.md): the Export menu and its dialog. The workbook is
// one sheet per GDS table, named as the GDS loader expects, and core/gds.py writes it.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api, download } from "./api";
import type { Row } from "./Records";

const DOWN = <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m7 10 5 5 5-5" /></svg>;
const GROUPS: Record<string, [string, string]> = {
  reference: ["Reference", "Matched by name"], foundational: ["Foundational", "Export only"],
  tables: ["Tables", "One row per column"], operational: ["Operational", ""],
};

/** A box that chooses many sheets at once: ticked when all are chosen, half ticked when some are. */
function AllBox({ label, chosen, of, onChange }: { label: string; chosen: number; of: number; onChange: (on: boolean) => void }) {
  return (
    <label className="gds-check">
      <input type="checkbox" checked={chosen === of} ref={(el) => { if (el) el.indeterminate = chosen > 0 && chosen < of; }}
             onChange={(e) => onChange(e.target.checked)} />
      <strong>{label}</strong>
    </label>
  );
}

function ExportDialog({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const t = ctx.tenant.tenant_id;
  const [groups, setGroups] = useState<Record<string, string[]>>({});
  const [pick, setPick] = useState(new Set<string>());
  const [envs, setEnvs] = useState(["dev"]);
  const [env, setEnv] = useState("dev");
  useEffect(() => {
    api<Record<string, string[]>>("GET", `/api/tenants/${t}/gds-workbook`)
      .then((g) => { setGroups(g); setPick(new Set(Object.values(g).flat())); })
      .catch(ctx.showError);
    api<Row[]>("GET", `/api/tenants/${t}/metadata/reference/Environments`)
      .then((rows) => {
        const codes = rows.filter((r) => r.is_active).map((r) => String(r.environment_code));
        if (codes.length) { setEnvs(codes); setEnv(codes.includes("dev") ? "dev" : codes[0]); }
      })
      .catch(ctx.showError);
  }, [t]);
  const all = Object.values(groups).flat();
  const choose = (sheets: string[], on: boolean) => {
    const next = new Set(pick);
    sheets.forEach((s) => (on ? next.add(s) : next.delete(s)));
    setPick(next);
  };
  const save = () =>
    download(`/api/tenants/${t}/gds-workbook/export`, { sheets: [...pick], environment: env })
      .then(onClose)
      .catch(ctx.showError);
  return (
    <div className="dialog-scrim" role="presentation" onClick={onClose}>
      <section className="atlas-dialog is-large gds-dialog" role="dialog" aria-modal="true" aria-label="Export to GDS" onClick={(e) => e.stopPropagation()}>
        <header>
          <div><small>Export · GDS workbook</small><h2>Export to GDS</h2></div>
          <button className="panel-close" type="button" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <p>
          One workbook, one sheet per table, named as the GDS loader expects. It holds {ctx.tenant.tenant_name}'s metadata as
          saved (version {ctx.tenant.tenant_metadata_version}). Switched-off tables, columns, member groups and members are left out.
        </p>
        <div className="gds-fields">
          <label className="atlas-field"><span>Environment</span>
            <select value={env} onChange={(e) => setEnv(e.target.value)}>{envs.map((e) => <option key={e}>{e}</option>)}</select>
            <small>For connection locations and values.</small>
          </label>
          <div className="atlas-field"><span>File name</span>
            <output className="gds-file">{ctx.tenant.tenant_name}_GDS_Metadata_{env}.xlsx</output>
            <small>GDS loads a file only if its name holds the environment.</small>
          </div>
        </div>
        <div className="gds-all">
          <AllBox label="All sheets" chosen={pick.size} of={all.length} onChange={(on) => choose(all, on)} />
          <span>{pick.size} of {all.length} chosen</span>
        </div>
        <div className="gds-groups">
          {Object.entries(groups).map(([g, sheets]) => {
            const chosen = sheets.filter((s) => pick.has(s)).length;
            return (
              <section key={g} className="gds-group">
                <header>
                  <AllBox label={GROUPS[g][0]} chosen={chosen} of={sheets.length} onChange={(on) => choose(sheets, on)} />
                  <span>{GROUPS[g][1] && `${GROUPS[g][1]} · `}{chosen} of {sheets.length}</span>
                </header>
                <div className="gds-sheets">
                  {sheets.map((s) => (
                    <label key={s} className="gds-check">
                      <input type="checkbox" checked={pick.has(s)} onChange={(e) => choose([s], e.target.checked)} /><span>{s}</span>
                    </label>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
        <footer>
          <button className="button button-secondary" type="button" onClick={onClose}>Cancel</button>
          <button className="button button-primary" type="button" disabled={!pick.size} title={pick.size ? "" : "Choose at least one sheet."} onClick={save}>Download</button>
        </footer>
      </section>
    </div>
  );
}

/** The Export menu on the Metadata page's title bar: the formats the catalog can be written in, the GDS workbook for now. */
export function ExportMenu({ ctx }: { ctx: Ctx }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <details className="workflow-command-menu">
        <summary className="button button-secondary button-small">Export{DOWN}</summary>
        <div className="workflow-command-menu-content">
          <button className="button button-secondary button-small" type="button"
                  onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); setOpen(true); }}>
            GDS workbook (.xlsx)
          </button>
        </div>
      </details>
      {open && <ExportDialog ctx={ctx} onClose={() => setOpen(false)} />}
    </>
  );
}
