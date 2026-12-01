// GDS workbooks on the Metadata page (design/shared/gds-workbook.md): the Export menu and its dialog, and the Import
// menu and its panel. The workbook is one sheet per GDS table, named as the GDS loader expects; core/gds.py writes it,
// checks an uploaded one and moves it to a metadata draft.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api, download } from "./api";
import type { Row } from "./Records";
import { Banner } from "./Review";
import { Badge, num, whyNoChange } from "./ui";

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

type Check = {
  sheets: { sheet: string; rows: number; problems: { rule_id: string; message: string; count: number; head: string[]; items: string[][] }[] }[];
  skipped: { sheet: string; why: string }[];
};
const TABLES = "Tables and columns";
const GOES_TO: Record<string, string> = {
  ObjectSource: TABLES, ObjectBronze: TABLES, ObjectSilver: TABLES, ObjectGold: TABLES, CopyGroup: "Copy groups",
  Copy: "Copies and their table lineage", MemberGroup: "Member groups", Member: "Members", ProcessGroup: "Process groups",
  Process: "Processes",
};
const STEPS = ["Choose workbook", "Check", "Move to draft"];

/** The check of an uploaded workbook: each sheet it imports, OK or not OK with its problems folded, and the sheets it skips. */
function CheckView({ ctx, file, found, onAgain }: { ctx: Ctx; file: File; found: Check; onAgain: () => void }) {
  const [open, setOpen] = useState(new Set<string>());
  const bad = found.sheets.filter((s) => s.problems.length);
  const count = (s: Check["sheets"][number]) => s.problems.reduce((n, p) => n + p.count, 0);
  const why = bad.length ? "Every sheet must be OK first." : whyNoChange(ctx);
  const toggle = (sheet: string) => setOpen((o) => new Set(o.has(sheet) ? [...o].filter((s) => s !== sheet) : [...o, sheet]));
  const toDraft = () =>
    api<{ change_set_id: number }>("POST", `/api/tenants/${ctx.tenant.tenant_id}/gds-workbook/draft?file_name=${encodeURIComponent(file.name)}`, file)
      .then((r) => { ctx.tell(`${file.name} is a metadata draft. Review it and Apply, like any other change set.`); ctx.go(`#/change-set/metadata/${r.change_set_id}`); })
      .catch(ctx.showError);
  return (
    <>
      <div className="gds-file-line">
        <div><strong>{file.name}</strong><span>{found.sheets.length + found.skipped.length} sheets · {found.sheets.length} to import · {found.skipped.length} skipped</span></div>
        <button className="text-action" type="button" onClick={onAgain}>Choose another file</button>
      </div>
      {bad.length
        ? <Banner kind="stop"><strong>{bad.length} of {found.sheets.length} sheets are not OK</strong>, with {bad.reduce((n, s) => n + count(s), 0)} problems. Open a sheet's problems to see them. Fix them in the workbook and upload it again. Nothing is saved.</Banner>
        : <Banner kind="ok"><strong>Every sheet is OK.</strong> Move it to a draft to see what would change. Nothing is saved yet.</Banner>}
      <div className="gds-check-table">
        <table>
          <thead><tr><th>Sheet</th><th>Goes to</th><th className="is-numeric">Rows</th><th>Check</th></tr></thead>
          <tbody>
            {found.sheets.flatMap((s) => [
              <tr key={s.sheet} className={s.problems.length ? "is-bad" : ""}>
                <th scope="row">{s.sheet}</th><td>{GOES_TO[s.sheet]}</td><td className="is-numeric">{num(s.rows)}</td>
                <td>{s.problems.length ? <>
                  <Badge kind="danger">Not OK</Badge>
                  <button className="text-action gds-toggle" type="button" aria-expanded={open.has(s.sheet)} onClick={() => toggle(s.sheet)}>
                    {count(s)} problem{count(s) === 1 ? "" : "s"} {open.has(s.sheet) ? "▴" : "▾"}
                  </button>
                </> : <Badge kind="success">OK</Badge>}</td>
              </tr>,
              open.has(s.sheet) && (
                <tr key={`${s.sheet} why`} className="gds-why"><td colSpan={4}>
                  {s.problems.map((p) => (
                    <section key={p.rule_id}>
                      <p><code>{p.rule_id}</code><span>{p.message}</span></p>
                      <div className="gds-items"><table>
                        <thead><tr>{p.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
                        <tbody>{p.items.map((item, i) => <tr key={i}>{item.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody>
                      </table></div>
                    </section>
                  ))}
                </td></tr>
              ),
            ])}
          </tbody>
        </table>
      </div>
      {found.skipped.length > 0 && (
        <details className="gds-skipped">
          <summary>{found.skipped.length} sheets skipped</summary>
          <ul>{found.skipped.map((s) => <li key={s.sheet}><strong>{s.sheet}</strong><span>{s.why}</span></li>)}</ul>
        </details>
      )}
      <footer className="gds-actions">
        <p>{!bad.length && why ? why : "Row problems, such as an unknown zone, show in the draft review with their rule IDs."}</p>
        <button className="button button-primary" type="button" disabled={!!why} title={why} onClick={toDraft}>Move to draft</button>
      </footer>
    </>
  );
}

function ImportPanel({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [found, setFound] = useState<Check | null>(null);
  const [wide, setWide] = useState(false);
  const choose = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    api<Check>("POST", `/api/tenants/${ctx.tenant.tenant_id}/gds-workbook/check`, f).then(setFound).catch(ctx.showError);
  };
  const step = file && found ? 1 : 0;
  return (
    <div className="metadata-import-scrim atlas-glass-scrim" role="presentation" onClick={onClose}>
      <aside className={`metadata-import-panel atlas-glass-panel gds-import${wide ? " is-wide" : ""}`} aria-label="Import from GDS" onClick={(e) => e.stopPropagation()}>
        <header>
          <div><small>Import · GDS workbook</small><h2>Import from GDS</h2></div>
          <div className="gds-head-actions">
            <button className="button button-secondary button-small" type="button" onClick={() => setWide(!wide)}>{wide ? "Reduce" : "Expand"}</button>
            <button className="panel-close" type="button" aria-label="Close import" onClick={onClose}>×</button>
          </div>
        </header>
        <ol className="metadata-catalog-change-steps">
          {STEPS.map((s, i) => <li key={s} className={i < step ? "is-complete" : i === step ? "is-current" : ""}><b>{i + 1}</b><span>{s}</span></li>)}
        </ol>
        {file && found ? <CheckView ctx={ctx} file={file} found={found} onAgain={() => { setFile(null); setFound(null); }} /> : (
          <label className="gds-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files[0]); }}>
            <strong>Drop a GDS workbook here</strong>
            <p>An .xlsx as the GDS loader reads it. Each sheet is found by its name. Nothing is saved until you move it to a draft.</p>
            <span className="button button-primary">Choose file</span>
            <input type="file" accept=".xlsx" hidden onChange={(e) => choose(e.target.files?.[0])} />
          </label>
        )}
      </aside>
    </div>
  );
}

/** The Import menu on the Metadata page's title bar: the formats the catalog can be read from, the GDS workbook for now. */
export function ImportMenu({ ctx }: { ctx: Ctx }) {
  const [open, setOpen] = useState(false);
  if (!ctx.canChange)
    return <button className="button button-accent button-small" type="button" disabled title="ACCESS-002: a Viewer can read, not change.">Import{DOWN}</button>;
  return (
    <>
      <details className="workflow-command-menu">
        <summary className="button button-accent button-small">Import{DOWN}</summary>
        <div className="workflow-command-menu-content">
          <button className="button button-secondary button-small" type="button"
                  onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); setOpen(true); }}>
            GDS workbook (.xlsx)
          </button>
        </div>
      </details>
      {open && <ImportPanel ctx={ctx} onClose={() => setOpen(false)} />}
    </>
  );
}
