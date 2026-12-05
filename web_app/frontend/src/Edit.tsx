// Hand edits on the step pages, as the prototype draws them: the edit pop-up and the selection bar's actions. Every
// one saves records (the shape GET /records gives) as a draft change set and opens it in the draft's pop-up, so
// nothing is saved until it is applied.

import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import { Icon } from "./icons";
import { Dialog, DialogHead } from "./List";
import type { RowActs } from "./List";
import type { Row } from "./Records";
import { whyNoChange } from "./ui";

/** Save records of one part as a draft and open it in the draft's pop-up. */
export function makeDraft(ctx: Ctx, part: string, records: Row[], title: string) {
  if (!records.length) return ctx.showError(new Error("Nothing was changed, so there is no draft to make."));
  saveDraft(ctx, { [part]: records }, title);
}

/** A draft with records of several parts, which then opens in the draft's pop-up. */
export function saveDraft(ctx: Ctx, documents: Record<string, Row[]>, title: string) {
  api<{ change_set_id: number }>("POST", `/api/projects/${ctx.projectId}/change-sets`, { title, documents })
    .then((r) => ctx.openDraft(r.change_set_id))
    .catch(ctx.showError);
}

const ACTS = {
  lock: ["Lock selected", "Lock", { is_locked: true }], unlock: ["Unlock selected", "Unlock", { is_locked: false }],
  off: ["Deactivate selected", "Deactivate", { is_active: false }], on: ["Activate selected", "Activate", { is_active: true }],
} as const;

/** The selection bar's actions on saved records of a part: lock, unlock, deactivate, activate, or those named. Each
 * makes a draft of the picked rows it changes, titled by what was picked. `rec` gives a list row's saved record, when the row is more than that. */
export function recordActs<R = Row>(ctx: Ctx, part: string, title: (n: number) => string, keys: (keyof typeof ACTS)[] = ["lock", "unlock", "off", "on"],
                                    rec: (r: R) => Row | undefined = (r) => r as Row): RowActs<R> {
  return {
    why: whyNoChange(ctx),
    acts: keys.map((k) => {
      const [label, verb, change] = ACTS[k];
      return [label, (rows: R[]) => makeDraft(ctx, part, rows.map(rec).filter((r) => r && Object.entries(change).some(([f, v]) => r[f] !== v))
        .map((r) => ({ ...r, ...change })), `${verb} ${title(rows.length)}`)];
    }),
  };
}

/** Why a row's Edit is off: no change allowed, or the row is locked. */
export const lockedWhy = (ctx: Ctx, r: Row) => whyNoChange(ctx) || (r.is_locked ? "Locked. Unlock it first." : "");

// The edit pop-up: fields of one saved record (or a new one); Make draft saves the changed record as a draft.
// A "yn" field is a Yes, No or Unknown flag, saved as true, false or empty; a "status" field is Active or Inactive.
export type Field = {
  name: string; label: string; type?: "text" | "number" | "area" | "code" | "select" | "yn" | "status"; options?: (string | [string, string])[];
  required?: boolean; readOnly?: boolean; wide?: boolean; help?: string;
};
const yn = (v: unknown) => (v === null || v === undefined ? "Unknown" : v ? "Yes" : "No");
const shown = (f: Field, v: unknown) => (f.type === "yn" ? yn(v) : f.type === "status" ? (v === false ? "Inactive" : "Active") : String(v ?? "").trim());
const saved = (f: Field, v: string) => (f.type === "yn" ? (v === "Unknown" ? null : v === "Yes") : f.type === "status" ? v === "Active"
  : f.type === "number" && v ? Number(v) : v || null);
const OPTIONS = { yn: ["Unknown", "Yes", "No"], status: ["Active", "Inactive"] };

export function EditDialog({ ctx, eyebrow, title, part, record, fields, draftTitle, hint, toRecord = (r) => r, more, onClose, children }: {
  ctx: Ctx; eyebrow: string; title: string; part: string; record: Row; fields: Field[]; hint?: string;
  draftTitle: (r: Row) => string; // the draft's title, from the record it saves
  toRecord?: (r: Row) => Row; // turns what the form shows into the saved shape, where they differ
  more?: (values: Record<string, string>) => Record<string, Row[]>; // records of other parts that `children` change
  onClose: () => void; children?: ReactNode; // more of the form, under the fields
}) {
  const [error, setError] = useState("");
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const values = Object.fromEntries(fields.map((f) => [f.name, String(form.get(f.name) ?? "").trim()]));
    const missing = fields.find((f) => f.required && !values[f.name]);
    if (missing) return setError(`${missing.label} is needed.`);
    const changed = fields.filter((f) => values[f.name] !== shown(f, record[f.name]));
    const r = toRecord({ ...record, ...Object.fromEntries(changed.map((f) => [f.name, saved(f, values[f.name])])) });
    const docs = Object.fromEntries(Object.entries({ [part]: changed.length ? [r] : [], ...more?.(values) }).filter(([, rs]) => rs.length));
    if (!Object.keys(docs).length) return setError("Nothing was changed, so there is no draft to make.");
    saveDraft(ctx, docs, draftTitle(r));
  }
  const why = whyNoChange(ctx);
  return (
    <Dialog label={title} cls="wide" onClose={onClose}>
      <form className="gds" noValidate onSubmit={submit}>
        <DialogHead eyebrow={eyebrow} title={title} onClose={onClose} />
        {hint && <p className="dlp">{hint}</p>}
        <div className="efields">
          {fields.map((f) => {
            const v = shown(f, record[f.name]);
            return (
              <label key={f.name} className={`fld${f.wide || f.type === "code" ? " wide" : ""}`}>
                <span>{f.label}{f.required && <> <i>Required</i></>}</span>
                {f.type === "select" || f.type === "yn" || f.type === "status" ? (
                  <span className="sel big">
                    <select name={f.name} defaultValue={v}>
                      {(f.type === "select" ? f.options! : OPTIONS[f.type]).map((o) => {
                        const [value, label] = typeof o === "string" ? [o, o] : o; // [saved value, words shown]
                        return <option key={value} value={value}>{label}</option>;
                      })}
                    </select>
                    <Icon name="down" />
                  </span>
                ) : f.type === "text" || f.type === "number" ? (
                  <input name={f.name} type={f.type} defaultValue={v} autoComplete="off" readOnly={f.readOnly} />
                ) : (
                  <textarea name={f.name} rows={f.type === "code" ? 8 : 3} className={f.type === "code" ? "code" : undefined} spellCheck={f.type !== "code"} defaultValue={v} />
                )}
                {f.help && <small>{f.help}</small>}
              </label>
            );
          })}
        </div>
        {children}
        {error && <p className="err"><Icon name="alert" />{error}</p>}
        <div className="dlgf">
          <p className="dlfn">Saving makes a draft change set. Nothing is saved until it is applied.</p>
          <button className="btn2" type="button" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={!!why} title={why}>Make draft</button>
        </div>
      </form>
    </Dialog>
  );
}
