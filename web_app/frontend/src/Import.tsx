// An import's side panel, as the prototype draws it for GDS: choose or drop a workbook, see each sheet OK or not OK
// with its problems, then move it to a draft, which opens in the draft pop-up. The GDS workbook on Catalog and the
// mapping workbook on the mapping pages use it; core/ checks the file and makes the draft.

import { Fragment, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { Kind } from "./api";
import { Icon } from "./icons";
import { Dialog, Table, Tag } from "./List";
import { num, whyNoChange } from "./ui";

type Check = {
  sheets: { sheet: string; rows: number; problems: { rule_id: string; message: string; count: number; head: string[]; items: string[][] }[] }[];
  skipped?: { sheet: string; why: string }[];
};

/** One import: its title, what it reads, the hint on the drop, where core/ checks the file and makes the draft
 * (`url`/check and `url`/draft, each with the file's name and `query`), the draft's kind, where each sheet goes (a
 * column shown when given) and the note beside Move to draft. */
export type ImportSpec = { title: string; what: string; hint: string; url: string; query?: string; kind: Kind; goesTo?: Record<string, string>; note: string };

const STEPS = ["Choose workbook", "Check", "Move to draft"];
const at = (spec: ImportSpec, step: string, file: File) => `${spec.url}/${step}?file_name=${encodeURIComponent(file.name)}${spec.query ?? ""}`;

/** The check of an uploaded workbook: each sheet it imports, OK or not OK with its problems folded, and the sheets it skips. */
function CheckView({ ctx, spec, file, found, onAgain, onDraft }: { ctx: Ctx; spec: ImportSpec; file: File; found: Check; onAgain: () => void; onDraft: (id: number) => void }) {
  const [open, setOpen] = useState(new Set<string>());
  const skipped = found.skipped ?? [];
  const bad = found.sheets.filter((s) => s.problems.length);
  const count = (s: Check["sheets"][number]) => s.problems.reduce((n, p) => n + p.count, 0);
  const why = bad.length ? "Every sheet must be OK first." : whyNoChange(ctx);
  const toggle = (sheet: string) => setOpen((o) => new Set(o.has(sheet) ? [...o].filter((s) => s !== sheet) : [...o, sheet]));
  const toDraft = () =>
    api<{ change_set_id: number }>("POST", at(spec, "draft", file), file)
      .then((r) => onDraft(r.change_set_id))
      .catch(ctx.showError);
  return (
    <>
      <div className="qvb">
        <div className="imf">
          <Icon name="file" />
          <div><b>{file.name}</b><span>{found.sheets.length + skipped.length} sheets · {found.sheets.length} to import{found.skipped && ` · ${skipped.length} skipped`}</span></div>
          <button className="btn2" type="button" onClick={onAgain}>Choose another file</button>
        </div>
        {bad.length
          ? <div className="note stop"><b>{bad.length} of {found.sheets.length} sheets are not OK</b>, with {bad.reduce((n, s) => n + count(s), 0)} problems. Open a sheet’s problems to see them. Fix them in the workbook and upload it again. Nothing is saved.</div>
          : <div className="note"><b>Every sheet is OK.</b> Move it to a draft to see what would change. Nothing is saved yet.</div>}
        <div className="tw x">
          <table className="tbl chkt" aria-label="Sheets to import">
            <thead><tr><th scope="col">Sheet</th>{spec.goesTo && <th scope="col" className="p2">Goes to</th>}<th scope="col" className="num">Rows</th><th scope="col">Check</th></tr></thead>
            <tbody>
              {found.sheets.map((s) => {
                const n = count(s);
                const o = open.has(s.sheet);
                return (
                  <Fragment key={s.sheet}>
                    <tr className={n ? "bad" : undefined}>
                      <th scope="row">{s.sheet}</th>{spec.goesTo && <td className="p2">{spec.goesTo[s.sheet]}</td>}<td className="num">{num(s.rows)}</td>
                      <td>{n ? <>
                        <Tag cls="rejected">Not OK</Tag>
                        <button className="lnk" type="button" aria-expanded={o} onClick={() => toggle(s.sheet)}>{n} problem{n === 1 ? "" : "s"}<Icon name={o ? "up" : "down"} className="cv" /></button>
                      </> : <Tag cls="applied">OK</Tag>}</td>
                    </tr>
                    {o && (
                      <tr className="why"><td colSpan={spec.goesTo ? 4 : 3}>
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
        {skipped.length > 0 && (
          <details className="skip">
            <summary>{skipped.length} sheets skipped</summary>
            <ul>{skipped.map((s) => <li key={s.sheet}><b>{s.sheet}</b><span>{s.why}</span></li>)}</ul>
          </details>
        )}
      </div>
      <div className="qvf">
        <p>{!bad.length && why ? why : spec.note}</p>
        <button className="btn" type="button" disabled={!!why} title={why || undefined} onClick={toDraft}>Move to draft</button>
      </div>
    </>
  );
}

/** Import: a side panel. Choose a workbook, see its check, move it to a draft, which opens in the draft pop-up. A
 * file refused before its check (such as a wrong name, IMPORT-005) says why above the drop, where the panel does not
 * cover it. */
export function ImportPanel({ ctx, spec, onClose }: { ctx: Ctx; spec: ImportSpec; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [found, setFound] = useState<Check | null>(null);
  const [refused, setRefused] = useState("");
  const [wide, setWide] = useState(false);
  const choose = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setRefused("");
    api<Check>("POST", at(spec, "check", f), f).then(setFound).catch((e: Error) => setRefused(e.message));
  };
  const step = file && found ? 1 : 0;
  const w = wide ? "Reduce" : "Expand";
  return (
    <Dialog label={spec.title} cls={`side${wide ? " wide" : ""}`} onClose={onClose}>
      <div className="imp">
        <div className="qvh">
          <div className="qvt">
            <span className="qvp">Import · {spec.what}</span>
            <button className="ib qvw" type="button" aria-pressed={wide} aria-label={w} title={w} onClick={() => setWide(!wide)}><Icon name={wide ? "shrink" : "expand"} /></button>
            <button className="ib" type="button" aria-label="Close import" title="Close (Esc)" onClick={onClose}><Icon name="close" /></button>
          </div>
          <h2>{spec.title}</h2>
          <ol className="steps">
            {STEPS.map((s, i) => <li key={s} className={i < step ? "done" : i === step ? "on" : undefined}><b>{i < step ? <Icon name="check" /> : i + 1}</b><span>{s}</span></li>)}
          </ol>
        </div>
        {file && found ? (
          <CheckView ctx={ctx} spec={spec} file={file} found={found} onAgain={() => { setFile(null); setFound(null); }}
                     onDraft={(id) => { onClose(); ctx.openDraft(id, spec.kind); }} />
        ) : (
          <div className="qvb">
            {refused && <div className="note stop"><b>{file?.name}</b> was not checked. {refused}</div>}
            <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files[0]); }}>
              <input type="file" accept=".xlsx" onChange={(e) => choose(e.target.files?.[0])} />
              <b>Drop a {spec.what} here</b>
              <span>{spec.hint}</span>
              <span className="btn">Choose file</span>
            </label>
          </div>
        )}
      </div>
    </Dialog>
  );
}
