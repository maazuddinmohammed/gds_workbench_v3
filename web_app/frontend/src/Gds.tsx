// GDS workbooks on Catalog (design/shared/gds-workbook.md), as the prototype draws them: the Export and Import menus on
// the page header, the Export pop-up and the Import side panel. The workbook is one sheet per GDS table, named as the
// GDS loader expects; core/gds.py writes it, checks an uploaded one and moves it to a catalog draft.

import { Fragment, useEffect, useRef, useState } from "react";
import type { Ctx } from "./App";
import { api, download } from "./api";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Dialog, DialogHead, Table, Tag } from "./List";
import type { Row } from "./Records";
import { num, whyNoChange } from "./ui";

const GROUPS: Record<string, [string, string]> = {
  reference: ["Reference", "Matched by name"], foundational: ["Foundational", "Export only"],
  tables: ["Tables", "One row per column"], operational: ["Operational", ""],
};

/** A menu of the formats on the page header, the GDS workbook for now. A click outside or Escape closes it. */
function Menu({ label, icon, off, onPick }: { label: string; icon: IconName; off?: string; onPick: () => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const click = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); root.current?.querySelector("button")?.focus(); } };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("click", click); document.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div ref={root} className="mnw">
      <button className="btn2" type="button" aria-haspopup="menu" aria-expanded={open} disabled={!!off} title={off} onClick={() => setOpen(!open)}>
        <Icon name={icon} /><span>{label}</span><Icon name="down" className="cv" />
      </button>
      {open && <div className="mnu" role="menu"><button type="button" role="menuitem" onClick={() => { setOpen(false); onPick(); }}>GDS workbook (.xlsx)</button></div>}
    </div>
  );
}

/** A box that chooses one sheet or many: ticked when all are chosen, half ticked when some are. */
const Box = ({ label, chosen, of, strong, onChange }: { label: string; chosen: number; of: number; strong?: boolean; onChange: (on: boolean) => void }) => (
  <label className="chk">
    <input type="checkbox" checked={chosen === of} ref={(el) => { if (el) el.indeterminate = chosen > 0 && chosen < of; }} onChange={(e) => onChange(e.target.checked)} />
    {strong ? <b>{label}</b> : <span>{label}</span>}
  </label>
);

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
  const file = `${ctx.tenant.tenant_name}_GDS_Metadata_${env}.xlsx`;
  const choose = (sheets: string[], on: boolean) => {
    const next = new Set(pick);
    sheets.forEach((s) => (on ? next.add(s) : next.delete(s)));
    setPick(next);
  };
  const save = () => {
    onClose();
    ctx.tell(`Downloading ${file}.`);
    download(`/api/tenants/${t}/gds-workbook/export`, { sheets: [...pick], environment: env }).catch(ctx.showError);
  };
  return (
    <Dialog label="Export to GDS" cls="wide" onClose={onClose}>
      <div className="gds">
        <DialogHead eyebrow="Export · GDS workbook" title="Export to GDS" onClose={onClose} />
        <p className="dlp">
          One workbook, one sheet per table, named as the GDS loader expects. It holds {ctx.tenant.tenant_name}’s metadata as saved
          (version {ctx.tenant.tenant_metadata_version}). Switched-off tables, columns, member groups and members are left out.
        </p>
        <div className="gfields">
          <label className="fld"><span>Environment</span>
            <span className="sel big"><select value={env} onChange={(e) => setEnv(e.target.value)}>{envs.map((e) => <option key={e}>{e}</option>)}</select><Icon name="down" /></span>
            <small>For connection locations and values.</small>
          </label>
          <div className="fld"><span>File name</span><output className="file">{file}</output><small>GDS loads a file only if its name holds the environment.</small></div>
        </div>
        <div className="gall">
          <Box label="All sheets" chosen={pick.size} of={all.length} strong onChange={(on) => choose(all, on)} />
          <span>{pick.size} of {all.length} chosen</span>
        </div>
        {Object.entries(groups).map(([g, sheets]) => {
          const n = sheets.filter((s) => pick.has(s)).length;
          return (
            <section key={g} className="gg">
              <header>
                <Box label={GROUPS[g][0]} chosen={n} of={sheets.length} strong onChange={(on) => choose(sheets, on)} />
                <span>{GROUPS[g][1] && `${GROUPS[g][1]} · `}{n} of {sheets.length}</span>
              </header>
              <div className="gsh">{sheets.map((s) => <Box key={s} label={s} chosen={+pick.has(s)} of={1} onChange={(on) => choose([s], on)} />)}</div>
            </section>
          );
        })}
        <div className="dlgf">
          <button className="btn2" type="button" onClick={onClose}>Cancel</button>
          <button className="btn" type="button" disabled={!pick.size} title={pick.size ? undefined : "Choose at least one sheet."} onClick={save}>Download</button>
        </div>
      </div>
    </Dialog>
  );
}

/** The Export menu on Catalog's header: the formats the catalog can be written in. */
export function ExportMenu({ ctx }: { ctx: Ctx }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Menu label="Export" icon="download" onPick={() => setOpen(true)} />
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
function CheckView({ ctx, file, found, onAgain, onDraft }: { ctx: Ctx; file: File; found: Check; onAgain: () => void; onDraft: (id: number) => void }) {
  const [open, setOpen] = useState(new Set<string>());
  const bad = found.sheets.filter((s) => s.problems.length);
  const count = (s: Check["sheets"][number]) => s.problems.reduce((n, p) => n + p.count, 0);
  const why = bad.length ? "Every sheet must be OK first." : whyNoChange(ctx);
  const toggle = (sheet: string) => setOpen((o) => new Set(o.has(sheet) ? [...o].filter((s) => s !== sheet) : [...o, sheet]));
  const toDraft = () =>
    api<{ change_set_id: number }>("POST", `/api/tenants/${ctx.tenant.tenant_id}/gds-workbook/draft?file_name=${encodeURIComponent(file.name)}`, file)
      .then((r) => onDraft(r.change_set_id))
      .catch(ctx.showError);
  return (
    <>
      <div className="qvb">
        <div className="imf">
          <Icon name="file" />
          <div><b>{file.name}</b><span>{found.sheets.length + found.skipped.length} sheets · {found.sheets.length} to import · {found.skipped.length} skipped</span></div>
          <button className="btn2" type="button" onClick={onAgain}>Choose another file</button>
        </div>
        {bad.length
          ? <div className="note stop"><b>{bad.length} of {found.sheets.length} sheets are not OK</b>, with {bad.reduce((n, s) => n + count(s), 0)} problems. Open a sheet’s problems to see them. Fix them in the workbook and upload it again. Nothing is saved.</div>
          : <div className="note"><b>Every sheet is OK.</b> Move it to a draft to see what would change. Nothing is saved yet.</div>}
        <div className="tw x">
          <table className="tbl chkt" aria-label="Sheets to import">
            <thead><tr><th scope="col">Sheet</th><th scope="col" className="p2">Goes to</th><th scope="col" className="num">Rows</th><th scope="col">Check</th></tr></thead>
            <tbody>
              {found.sheets.map((s) => {
                const n = count(s);
                const o = open.has(s.sheet);
                return (
                  <Fragment key={s.sheet}>
                    <tr className={n ? "bad" : undefined}>
                      <th scope="row">{s.sheet}</th><td className="p2">{GOES_TO[s.sheet]}</td><td className="num">{num(s.rows)}</td>
                      <td>{n ? <>
                        <Tag cls="rejected">Not OK</Tag>
                        <button className="lnk" type="button" aria-expanded={o} onClick={() => toggle(s.sheet)}>{n} problem{n === 1 ? "" : "s"}<Icon name={o ? "up" : "down"} className="cv" /></button>
                      </> : <Tag cls="applied">OK</Tag>}</td>
                    </tr>
                    {o && (
                      <tr className="why"><td colSpan={4}>
                        {s.problems.map((p) => (
                          <Fragment key={p.rule_id}>
                            <p><code>{p.rule_id}</code><span>{p.message}</span></p>
                            <Table label={p.rule_id} cols={p.head.map((h, i) => ({ key: String(i), label: h }))} rows={p.items} small />
                          </Fragment>
                        ))}
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {found.skipped.length > 0 && (
          <details className="skip">
            <summary>{found.skipped.length} sheets skipped</summary>
            <ul>{found.skipped.map((s) => <li key={s.sheet}><b>{s.sheet}</b><span>{s.why}</span></li>)}</ul>
          </details>
        )}
      </div>
      <div className="qvf">
        <p>{!bad.length && why ? why : "Row problems, such as an unknown zone, show in the draft review with their rule IDs."}</p>
        <button className="btn" type="button" disabled={!!why} title={why || undefined} onClick={toDraft}>Move to draft</button>
      </div>
    </>
  );
}

/** Import: a side panel. Choose a workbook, see its check, move it to a draft, which opens in the draft pop-up. */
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
  const w = wide ? "Reduce" : "Expand";
  return (
    <Dialog label="Import from GDS" cls={`side${wide ? " wide" : ""}`} onClose={onClose}>
      <div className="imp">
        <div className="qvh">
          <div className="qvt">
            <span className="qvp">Import · GDS workbook</span>
            <button className="ib qvw" type="button" aria-pressed={wide} aria-label={w} title={w} onClick={() => setWide(!wide)}><Icon name={wide ? "shrink" : "expand"} /></button>
            <button className="ib" type="button" aria-label="Close import" title="Close (Esc)" onClick={onClose}><Icon name="close" /></button>
          </div>
          <h2>Import from GDS</h2>
          <ol className="steps">
            {STEPS.map((s, i) => <li key={s} className={i < step ? "done" : i === step ? "on" : undefined}><b>{i < step ? <Icon name="check" /> : i + 1}</b><span>{s}</span></li>)}
          </ol>
        </div>
        {file && found ? (
          <CheckView ctx={ctx} file={file} found={found} onAgain={() => { setFile(null); setFound(null); }}
                     onDraft={(id) => { onClose(); ctx.openDraft(id, "metadata"); }} />
        ) : (
          <div className="qvb">
            <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files[0]); }}>
              <input type="file" accept=".xlsx" onChange={(e) => choose(e.target.files?.[0])} />
              <b>Drop a GDS workbook here</b>
              <span>An .xlsx as the GDS loader reads it. Each sheet is found by its name. Nothing is saved until you move it to a draft.</span>
              <span className="btn">Choose file</span>
            </label>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** The Import menu on Catalog's header: the formats the catalog can be read from. A Viewer cannot open it. */
export function ImportMenu({ ctx }: { ctx: Ctx }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Menu label="Import" icon="upload" off={ctx.canChange ? undefined : "ACCESS-002: a Viewer can read, not change."} onPick={() => setOpen(true)} />
      {open && <ImportPanel ctx={ctx} onClose={() => setOpen(false)} />}
    </>
  );
}
