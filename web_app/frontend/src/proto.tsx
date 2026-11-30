// The Atlas prototype's building blocks (its ui.js and overlays.js), in React: the command bar, tabs, the filter
// panel, the selection bar, a ledger table, the quick view panel, facts, and the hand edit dialog. Every hand edit and
// bulk action makes a draft change set from saved records (the shape GET /records gives), so nothing is saved until
// it is applied on the review page.

import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { Row } from "./Records";
import { Badge, whyNoChange } from "./ui";

export const lockWord = (locked: unknown) => (locked ? "Locked" : "Open");
export const onOff = (active: unknown) => (active === false ? "Inactive" : "Active");
const CHECK = <svg viewBox="0 0 16 16"><path d="m4 8 2.5 2.5L12 5" /></svg>;
/** Whether a subject area's Silver or Gold model is built, and from how many entities when `count` is given. */
export const Built = ({ built, count }: { built: boolean; count?: number }) => (
  <span className={`build-status is-${built ? "complete" : ""}`} title={built ? "Built" : "Not built yet"}>
    <span className="build-status-icon">{built ? CHECK : null}</span>
    <span className="build-status-text">{built ? (count ? `Built · ${count} entit${count === 1 ? "y" : "ies"}` : "Built") : "Not built yet"}</span>
  </span>
);
export const ActiveBadge = ({ active }: { active: unknown }) => <Badge kind={active === false ? "neutral" : "success"}>{onOff(active)}</Badge>;
export const LockBadge = ({ locked }: { locked: unknown }) => <Badge kind={locked ? "warning" : "neutral"}>{lockWord(locked)}</Badge>;
export const yn = (v: unknown) => (v === null || v === undefined ? "Unknown" : v ? "Yes" : "No");
export const quiet = (text: string) => <span className="field-help">{text}</span>;

/** Save records of one part as a draft and open it on the review page. */
export function makeDraft(ctx: Ctx, part: string, records: Row[], title: string) {
  if (!records.length) return ctx.showError(new Error("Nothing was changed, so there is no draft to make."));
  saveDraft(ctx, { [part]: records }, title);
}

/** A draft with records of several parts, which then opens on its review page. */
export function saveDraft(ctx: Ctx, documents: Record<string, Row[]>, title: string) {
  api<{ change_set_id: number }>("POST", `/api/projects/${ctx.projectId}/change-sets`, { title, documents })
    .then((r) => ctx.go(`#/change-set/${r.change_set_id}`))
    .catch(ctx.showError);
}

export function Commandbar({ title, context, cls = "", children }: { title: string; context: ReactNode; cls?: string; children: ReactNode }) {
  return (
    <header className={`workflow-commandbar project-section-toolbar ${cls}`}>
      <h1 className="project-section-title sr-only">{title}</h1>
      <div className="workflow-command-context">{context}</div>
      <div className="workflow-command-actions">{children}</div>
    </header>
  );
}

export function Tabs<K extends string>({ items, value, onChange, cls = "workflow-tabs" }: {
  items: [K, string, number?][]; value: K; onChange: (k: K) => void; cls?: string;
}) {
  return (
    <nav className={cls}>
      {items.map(([key, label, n]) => (
        <button key={key} className={value === key ? "is-active" : ""} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>
          {label}{n !== undefined && <span className="command-count" aria-hidden="true">{n}</span>}
        </button>
      ))}
    </nav>
  );
}

export const LockNote = ({ ctx }: { ctx: Ctx }) => {
  const why = whyNoChange(ctx);
  return <span className={`lock-context${why ? "" : " is-held"}`}>{why ? why.replace(/^ACCESS-00\d: /, "").replace(/^./, (c) => c.toUpperCase()) : "Tenant lock held · you can change"}</span>;
};

const FILTER_ICON = <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 6h16M7 12h10M10 18h4" /></svg>;
export const FilterToggle = ({ open, onClick, count }: { open: boolean; onClick: () => void; count?: number }) => (
  <button type="button" className="button button-secondary button-small workflow-filter-toggle" aria-expanded={open} onClick={onClick}>
    {FILTER_ICON}Filters{count ? <span className="command-count">{count}</span> : null}
  </button>
);

/** The prototype's filter fields. Filters work on the rows already read, so they apply as you type. */
export const FilterSelect = ({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) => (
  <label><span>{label}</span><select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
    {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
  </select></label>
);
export const FilterInput = ({ label, value, onChange, placeholder = "" }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) => (
  <label><span>{label}</span><input aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} /></label>
);
export const FilterClear = ({ onClear }: { onClear: () => void }) => (
  <div className="workflow-filter-actions"><button className="button button-secondary button-small" type="button" onClick={onClear}>Clear</button></div>
);

export const Check = ({ on, onChange, label = "Select", disabled }: { on: boolean; onChange: () => void; label?: string; disabled?: boolean }) => (
  <input className="project-review-checkbox" type="checkbox" aria-label={label} checked={on} disabled={disabled} onChange={onChange} />
);
export function CheckAll({ keys, picked, onSet }: { keys: string[]; picked: Set<string>; onSet: (s: Set<string>) => void }) {
  const n = keys.filter((k) => picked.has(k)).length;
  return <Check label="Select all" on={keys.length > 0 && n === keys.length} onChange={() => onSet(n === keys.length ? new Set() : new Set(keys))} />;
}
export const toggled = (set: Set<string>, key: string) => { const next = new Set(set); if (next.has(key)) next.delete(key); else next.add(key); return next; };

/** v2's selection bar, without Delete: rows are locked, unlocked, made inactive or active, each as a draft. */
export function SelectionBar({ ctx, part, rows, title, noLock }: { ctx: Ctx; part: string; rows: Row[]; title: string; noLock?: boolean }) {
  const why = whyNoChange(ctx);
  const act = (label: string, verb: string, change: Row) => {
    const records = rows.filter((r) => Object.entries(change).some(([k, v]) => r[k] !== v)).map((r) => ({ ...r, ...change }));
    return (
      <button className="button button-secondary button-small" type="button" disabled={!rows.length || !!why} title={why}
              onClick={() => makeDraft(ctx, part, records, `${verb} ${rows.length} ${title}`)}>{label}</button>
    );
  };
  return (
    <div className="review-selectionbar" tabIndex={-1} hidden={!rows.length}>
      <span>{rows.length} selected</span>
      <div className="workflow-command-actions">
        {!noLock && act("Lock selected", "Lock", { is_locked: true })}
        {!noLock && act("Unlock selected", "Unlock", { is_locked: false })}
        {act("Deactivate selected", "Deactivate", { is_active: false })}
        {act("Activate selected", "Activate", { is_active: true })}
      </div>
    </div>
  );
}

export function Ledger({ head, children, scroll = "workflow-table-scroll table-scroll ledger-grid", cls, label, empty, cols }: {
  head: ReactNode; children: ReactNode[]; scroll?: string; cls?: string; label?: string; empty?: string; cols: number;
}) {
  return (
    <div className={scroll} role="region" tabIndex={0} aria-label={label}>
      <table className={cls}>
        <thead><tr>{head}</tr></thead>
        <tbody>
          {children.length ? children : <tr><td colSpan={cols}><div className="surface-state compact">{empty ?? "Nothing here yet."}</div></td></tr>}
        </tbody>
      </table>
    </div>
  );
}

const EYE = <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.75" /></svg>;
export const QuickButton = ({ open, onClick, label }: { open: boolean; onClick: () => void; label: string }) => (
  <button className="text-action quick-view-link" type="button" aria-expanded={open} aria-label={`Quick view of ${label}`} onClick={onClick}>
    {EYE}<span>Quick view</span>
  </button>
);

/** v2's side panel with a short summary of one row. */
export function QuickView({ title, sub, href, go = "Show details", onClose, children }: {
  title: string; sub: string; href?: string; go?: string; onClose: () => void; children: ReactNode;
}) {
  const [wide, setWide] = useState(false);
  return (
    <aside className={`workflow-activity-panel entity-quick-view atlas-quick-view${wide ? " is-wide" : ""}`} aria-label={`Quick view of ${title}`}>
      <header className="workflow-activity-heading">
        <div><h2>{title}</h2><span>{sub}</span></div>
        <div className="workflow-activity-actions">
          {href && <a className="button button-primary button-small" href={href} onClick={onClose}>{go}</a>}
          <button className="button button-secondary button-small" type="button" onClick={() => setWide(!wide)}>{wide ? "Reduce" : "Expand"}</button>
          <button className="panel-close" type="button" aria-label="Close quick view" onClick={onClose}>×</button>
        </div>
      </header>
      <div className="workflow-activity-body"><div className="entity-quick-view-body">{children}</div></div>
    </aside>
  );
}
export const QvDef = ({ text }: { text: unknown }) => (
  <p className="entity-quick-view-definition">{text ? String(text) : <span className="field-help">No definition yet.</span>}</p>
);
export const QvFacts = ({ pairs }: { pairs: [string, ReactNode][] }) => (
  <dl className="drawer-facts entity-quick-view-facts">{pairs.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
);
export function QvList({ title, count, head, rows, empty = "Nothing yet." }: { title: string; count: ReactNode; head: string[]; rows: ReactNode[][]; empty?: string }) {
  return (
    <section>
      <h3>{title}<span>{count}</span></h3>
      {rows.length ? (
        <div className="table-scroll">
          <table className="entity-quick-view-attributes">
            <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{j ? v : <strong>{v}</strong>}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : <p className="detail-empty">{empty}</p>}
    </section>
  );
}
export const firstOf = (all: number, n: number) => `${Math.min(all, n)} of ${all}`;

export const Facts = ({ pairs, cls = "detail-fact-grid" }: { pairs: [string, ReactNode][]; cls?: string }) => (
  <dl className={cls}>{pairs.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
);

/** The head of a detail page: Back, the name, badges and the page's buttons. */
export function DetailHead({ back, label, title, sub, badges, children }: {
  back: string; label: string; title: string; sub?: ReactNode; badges?: ReactNode; children?: ReactNode;
}) {
  return (
    <header className="workflow-detail-header">
      <div className="workspace-record-heading">
        <a className="text-action" href={back}>← Back to {label}</a>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {(badges || children) && (
        <div className="workflow-command-actions">
          {badges && <div className="detail-badge-stack">{badges}</div>}
          {children}
        </div>
      )}
    </header>
  );
}

// The hand edit dialog: fields of one saved record (or a new one); Make draft saves the changed record as a draft.
// A "yn" field is a Yes, No or Unknown flag, saved as true, false or empty.
export type Field = { name: string; label: string; type?: "text" | "area" | "code" | "select" | "yn"; options?: (string | [string, string])[]; required?: boolean };
const shown = (f: Field, v: unknown) => (f.type === "yn" ? yn(v) : String(v ?? "").trim());
const saved = (f: Field, v: string) => (f.type === "yn" ? (v === "Unknown" ? null : v === "Yes") : v || null);
export function EditDialog({ ctx, small, title, part, record, fields, draftTitle, hint, toRecord = (r) => r, onClose }: {
  ctx: Ctx; small: string; title: string; part: string; record: Row; fields: Field[]; draftTitle: string; hint?: string;
  toRecord?: (r: Row) => Row; // turns what the form shows into the saved shape, where they differ
  onClose: () => void;
}) {
  const [error, setError] = useState("");
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const values = Object.fromEntries(fields.map((f) => [f.name, String(form.get(f.name) ?? "").trim()]));
    const missing = fields.find((f) => f.required && !values[f.name]);
    if (missing) return setError(`${missing.label} is needed.`);
    const changed = fields.filter((f) => values[f.name] !== shown(f, record[f.name]));
    if (!changed.length) return setError("Nothing was changed, so there is no draft to make.");
    makeDraft(ctx, part, [toRecord({ ...record, ...Object.fromEntries(changed.map((f) => [f.name, saved(f, values[f.name])])) })], draftTitle);
  }
  const why = whyNoChange(ctx);
  return (
    <div className="dialog-scrim" role="presentation" onClick={onClose}>
      <section className="atlas-dialog atlas-edit" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header>
          <div><small>{small}</small><h2>{title}</h2></div>
          <button className="panel-close" type="button" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <form onSubmit={submit}>
          {hint && <p className="atlas-edit-hint">{hint}</p>}
          <div className="atlas-form-grid">
            {fields.map((f) => (
              <label key={f.name} className={`atlas-field${f.type === "code" ? " is-wide is-code" : ""}`}>
                <span>{f.label}{f.required && <small> Required</small>}</span>
                {f.type === "select" || f.type === "yn" ? (
                  <select name={f.name} defaultValue={shown(f, record[f.name])}>
                    {(f.type === "yn" ? ["Unknown", "Yes", "No"] : f.options!).map((o) => {
                      const [value, label] = typeof o === "string" ? [o, o] : o; // [saved value, words shown]
                      return <option key={value} value={value}>{label}</option>;
                    })}
                  </select>
                ) : f.type === "text" ? (
                  <input name={f.name} defaultValue={String(record[f.name] ?? "")} autoComplete="off" />
                ) : (
                  <textarea name={f.name} rows={f.type === "code" ? 6 : 3} spellCheck={f.type !== "code"} defaultValue={String(record[f.name] ?? "")} />
                )}
              </label>
            ))}
          </div>
          {(error || why) && <p className="inline-error">{error || why}</p>}
          <footer>
            <p>Saving makes a draft change set. Nothing is saved until it is applied.</p>
            <div>
              <button className="button button-secondary" type="button" onClick={onClose}>Cancel</button>
              <button className="button button-primary" type="submit" disabled={!!why}>Make draft</button>
            </div>
          </footer>
        </form>
      </section>
    </div>
  );
}
