// The prototype's list page (its table.js), one design for every list of records in Atlas: a page header with the
// title, when the list was last read and the page's actions; tabs; a filter row; dense rows, 25 a page, numbers on the
// right. One cell names the row. A row with more to show ends in the quick view icon: click it, or press Enter, for
// the quick view at the side, with Show details, Expand and Close. The table is one tab stop: the arrow keys move
// between rows and the quick view follows; Escape closes it. Lower-priority columns drop out first as it narrows.
// Also the small parts every page shares: tags, the pop-up (a native dialog) and a select.

import { Fragment, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { num, sqlLines, useMinute } from "./ui";

/* tags: a status in colour; a lock is a quiet outline, as it protects a row from Runs rather than warns */
export const Tag = ({ cls, children }: { cls: string; children: ReactNode }) => <span className={`st ${cls}`}>{children}</span>;
export const ActTag = ({ on }: { on: unknown }) => (on === false ? <Tag cls="off">Inactive</Tag> : <Tag cls="ok">Active</Tag>);
export const LockTag = () => <Tag cls="lk"><Icon name="lock" />Locked</Tag>;
export const Nil = () => <span className="nil">—</span>;
/** A zone: Bronze, Silver and Gold take their metals; Source stays plain. */
export const ZoneTag = ({ zone }: { zone: string }) => (
  <span className={`tag ${({ bronze: "brz", silver: "slv", gold: "gld" } as Record<string, string>)[zone] ?? ""}`}>{zone[0].toUpperCase() + zone.slice(1)}</span>
);
/** A row's lock in a table: the tag when locked, else a quiet Open. */
export const LockWord = ({ on }: { on: unknown }) => (on ? <LockTag /> : <span className="dim">Open</span>);
/** A record's tags: its status, and its lock when it has one. */
export const Lead = ({ r }: { r: { is_active?: unknown; is_locked?: unknown } }) => <><ActTag on={r.is_active} />{r.is_locked ? <LockTag /> : null}</>;
/** A yes or no flag; empty is Unknown. */
export const yn = (v: unknown) => (v == null ? <span className="dim">Unknown</span> : v ? "Yes" : "No");
export const zero = (n: number) => (n ? num(n) : <span className="dim">0</span>);
export const pl = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
/** A code as words: relationship_kind "one_to_many" says "One to many". */
export const say = (v: unknown) => String(v ?? "").replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
/** A long text in a table: one line, the rest on hover. */
export const Clip = ({ text }: { text: string | null | undefined }) => (text ? <span className="clip" title={text}>{text}</span> : <Nil />);
/** A record's facts, as the quick view and detail pages list them. */
export const Props = ({ pairs }: { pairs: [string, ReactNode, boolean?][] }) => (
  <dl className="props">
    {pairs.map(([k, v, mono]) => <Fragment key={k}><dt>{k}</dt><dd className={mono ? "mono" : undefined}>{v === "" || v == null ? <span className="nil">None</span> : v}</dd></Fragment>)}
  </dl>
);

/* a record's own page: Back, what it is, its name with the page's buttons, its tags; then sections */
export const Back = ({ to, label }: { to: string; label: string }) => <a className="backl" href={to}><Icon name="left" /><span>Back to {label}</span></a>;
export const Head = ({ eyebrow, title, actions, tags }: { eyebrow: string; title: string; actions?: ReactNode; tags?: ReactNode }) => (
  <>
    <p className="qvp top">{eyebrow}</p>
    <div className="phd"><h1>{title}</h1><div className="pha">{actions}</div></div>
    {tags && <p className="dtags">{tags}</p>}
  </>
);
export const Sec = ({ title, n }: { title: string; n?: ReactNode }) => <div className="sech"><h2>{title}{n !== undefined && <small>{n}</small>}</h2></div>;
export const Empty = ({ text }: { text: string }) => <div className="empty"><b>{text}</b></div>;
/** A definition, as the quick view and a record's page open. */
export const QvText = ({ text }: { text: unknown }) => <p className="qvd">{text ? String(text) : <span className="nil">No definition yet.</span>}</p>;
/** SQL with line numbers, its keywords, strings, comments and :placeholders marked. */
const SQ: Record<string, string> = { keyword: "sq-k", string: "sq-s", placeholder: "sq-p", comment: "sq-c" };
export const SqlBlock = ({ sql, label }: { sql: string; label?: string }) => (
  <pre className="sql" aria-label={label}>
    <code>
      {sqlLines(sql.trimEnd()).map((line, i) => (
        <span key={i} className="ln"><i>{i + 1}</i>{line.length ? line.map(([kind, text], j) => (SQ[kind] ? <span key={j} className={SQ[kind]}>{text}</span> : text)) : " "}</span>
      ))}
    </code>
  </pre>
);

export function Sel({ label, value, options, onChange, big }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void; big?: boolean }) {
  return (
    <label className={`sel${big ? " big" : ""}`}>
      <span className="vh">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>
      <Icon name="down" />
    </label>
  );
}

/** A menu on a page header: Export's formats, a step's Runs, or More. A click outside or Escape closes it. */
export function Menu({ label, icon, main, off, items }: {
  label: string; icon?: IconName; main?: boolean; off?: string;
  items: [string, () => void, string?, string?][]; // what it says, what it does, a word on it, and why it is off
}) {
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
      <button className={main ? "btn" : "btn2"} type="button" aria-haspopup="menu" aria-expanded={open} disabled={!!off} title={off} onClick={() => setOpen(!open)}>
        {icon && <Icon name={icon} />}<span>{label}</span><Icon name="down" className="cv" />
      </button>
      {open && (
        <div className="mnu" role="menu">
          {items.map(([text, pick, tip, why]) => (
            <button key={text} type="button" role="menuitem" disabled={!!why} title={why || tip} onClick={() => { setOpen(false); pick(); }}>{text}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/** When the list was last read, and Check now. `data` is what was read: a new answer starts the clock again. */
export function Refresher({ data, onClick }: { data: unknown; onClick: () => void }) {
  const [since, setSince] = useState(Date.now());
  useEffect(() => setSince(Date.now()), [data]);
  useMinute();
  const min = Math.floor((Date.now() - since) / 60000);
  return (
    <>
      <span className="lchk">{min ? `Checked ${min} min ago` : "Checked just now"}</span>
      <button className="ib lref" type="button" aria-label="Check now" title="Check now" onClick={onClick}><Icon name="refresh" /></button>
    </>
  );
}

/** The prototype's pop-up: a native modal dialog, so focus stays inside, Escape closes it and focus goes back after.
 * Focus starts on the field marked data-autofocus, if there is one. */
export function Dialog({ label, cls = "", onClose, children }: { label: string; cls?: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); ref.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus(); }, []);
  return <dialog ref={ref} className={`dlg ${cls}`} aria-label={label} onClose={onClose}>{children}</dialog>;
}
export const DialogHead = ({ eyebrow, title, onClose }: { eyebrow: string; title: string; onClose: () => void }) => (
  <div className="dlh">
    <div><p className="eyebrow">{eyebrow}</p><h2>{title}</h2></div>
    <button className="ib" type="button" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
  </div>
);

/* the table: any list of records, any columns */
export type Col<R> = {
  key: string; label: ReactNode; num?: boolean; mono?: boolean; dim?: boolean; wrap?: boolean; pri?: 2 | 3;
  show?: (r: R, i: number, rows: R[]) => ReactNode; // i: the row's place among the rows shown
  w?: string; cls?: string; // a fixed table's column width; a class of its own
  head?: ReactNode; // a control beside the heading
};
const cls = (c: Col<never>) => [c.num && "num", c.mono && "mono", c.dim && "dim", c.wrap && "wrap", c.pri && `p${c.pri}`, c.cls].filter(Boolean).join(" ") || undefined;
const valueOf = (r: object, key: string) => (r as Record<string, unknown>)[key];
function cell<R extends object>(c: Col<R>, r: R, i: number, rows: R[]): ReactNode {
  if (c.show) return c.show(r, i, rows);
  const v = valueOf(r, c.key);
  return typeof v === "number" ? num(v) : String(v ?? "");
}

/** The selection bar's actions on the picked rows, and why they are off when they are. */
export type RowActs<R> = { why?: string; acts: [string, (rows: R[]) => void][] };
export function SelBar<R>({ acts, rows, onClear }: { acts: RowActs<R>; rows: R[]; onClear: () => void }) {
  return (
    <div className="selb" role="region" aria-label="Selected rows">
      <b>{rows.length} selected</b>
      {acts.acts.map(([label, act]) => (
        <button key={label} className="btn2" type="button" disabled={!!acts.why} title={acts.why} onClick={() => { act(rows); onClear(); }}>{label}</button>
      ))}
      <button className="ib" type="button" aria-label="Clear selection" title="Clear selection" onClick={onClear}><Icon name="close" /></button>
    </div>
  );
}

export function Table<R extends object>({ label, cols, rows, nameKey, small, fixed, x, link, id, peek, at = 0, onPeek, sort, dir = 1, onSort, pick }: {
  label: string; cols: Col<R>[]; rows: R[]; nameKey?: string; small?: boolean; x?: boolean;
  fixed?: boolean; // columns keep their set widths and long text ends in …
  link?: (r: R) => string | undefined; // the name goes to the record's page, when it has one
  id?: (r: R) => string; peek?: string | null; at?: number; onPeek?: (id: string, i: number) => void; // the name opens the quick view
  sort?: string | null; dir?: number; onSort?: (key: string) => void;
  pick?: { on: Set<string>; of: string[]; set: (on: Set<string>) => void }; // rows start with a checkbox; Select all picks every row in `of`
}) {
  const ni = Math.max(0, cols.findIndex((c) => c.key === nameKey)); // the cell that names the row: the first unless the list says which
  const peeks = !link && id && onPeek;
  const n = pick ? pick.of.filter((k) => pick.on.has(k)).length : 0;
  const flip = (keys: string[], add: boolean) => { const on = new Set(pick!.on); keys.forEach((k) => (add ? on.add(k) : on.delete(k))); pick!.set(on); };
  return (
    <div className={`tw${x ? " x" : ""}`}>
      <table className={`tbl${small ? " sm" : ""}${fixed ? " fixed" : ""}`} aria-label={label}>
        {fixed && <colgroup>{cols.map((c) => <col key={c.key} style={{ width: c.w }} />)}</colgroup>}
        <thead>
          <tr>
            {pick && (
              <th className="ck">
                <input type="checkbox" className="cbx" aria-label="Select all" checked={n > 0 && n === pick.of.length}
                       ref={(el) => { if (el) el.indeterminate = n > 0 && n < pick.of.length; }} onChange={() => flip(pick.of, n < pick.of.length)} />
              </th>
            )}
            {cols.map((c) => {
              const on = sort === c.key;
              return (
                <th key={c.key} scope="col" className={cls(c)} aria-sort={on ? (dir > 0 ? "ascending" : "descending") : undefined}>
                  {onSort ? <button type="button" data-sort={c.key} onClick={() => onSort(c.key)}>{c.label}<Icon name={on ? (dir > 0 ? "up" : "down") : "updown"} className="si" /></button> : c.label}
                  {c.head}
                </th>
              );
            })}
            {peeks && <th className="te"><span className="vh">Quick view</span></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const key = id ? id(r) : String(i);
            const open = peeks && peek === key;
            return (
              <tr key={key} data-id={peeks ? key : undefined} className={open ? "on" : undefined}
                  onClick={peeks ? (e) => { if (!(e.target as Element).closest("td button, td a, td input, td select, td label")) onPeek(key, i); } : undefined}>
                {pick && (
                  <td className="ck">
                    <input type="checkbox" className="cbx" aria-label={`Select ${valueOf(r, cols[ni].key)}`} checked={pick.on.has(key)} onChange={() => flip([key], !pick.on.has(key))} />
                  </td>
                )}
                {cols.map((c, j) => (j !== ni ? <td key={c.key} className={cls(c)}>{cell(c, r, i, rows)}</td> : (
                  <th key={c.key} scope="row" className={cls(c)}>
                    {link ? (link(r) ? <a className="rn" href={link(r)} title={fixed ? String(valueOf(r, c.key)) : undefined}>{cell(c, r, i, rows)}</a> : cell(c, r, i, rows))
                      : peeks ? <button className="rn" type="button" data-peek={key} tabIndex={i === at ? 0 : -1} aria-expanded={!!open} aria-controls="qv">{cell(c, r, i, rows)}</button>
                      : cell(c, r, i, rows)}
                  </th>
                )))}
                {peeks && <td className="te"><Icon name="peek" /></td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* a list page: tabs of lists, each a Sheet */
export type Quick<R> = {
  where: (r: R) => string; name: (r: R) => ReactNode; mono?: boolean; sub?: (r: R) => ReactNode;
  body: (r: R) => ReactNode; // under the header: a .qvb, then a .qvf footer if it has one
  open?: (r: R) => string | undefined; // Show details: the record's own page, if it has one
};
export type Filter<R> = { key: string; label: string; all: string; options: [string, string][]; test?: (r: R, v: string) => boolean };
/** A short list in the quick view, under its title and count. */
export function QvList<R extends object>({ title, n, cols, rows, empty = "Nothing yet." }: { title: string; n: ReactNode; cols: Col<R>[]; rows: R[]; empty?: string }) {
  return <><h3>{title}<small>{n}</small></h3>{rows.length ? <Table label={title} small cols={cols} rows={rows} /> : <p className="quiet">{empty}</p>}</>;
}
export type Sheet<R extends object = any> = {
  title: string; one: string; many: string; none: string; rows: R[]; cols: Col<R>[]; nameKey?: string; x?: boolean;
  id: (r: R) => string; find: (r: R) => string; filters?: Filter<R>[];
  order?: (a: R, b: R) => number; // a set order: the columns do not sort
  link?: (r: R) => string | undefined; quick?: Quick<R>; // a row goes to its page, or opens the quick view
  pick?: RowActs<R>; // rows may be picked, for the selection bar's actions
};

const PER_PAGE = 25;
const START = { q: "", f: {} as Record<string, string>, sort: null as string | null, dir: 1, page: 0, peek: null as string | null, at: 0, picks: new Set<string>() };
const narrow = () => matchMedia("(max-width: 760px)").matches; // on phones the quick view covers the screen, so focus goes into it

export function ListPage({ title, refresh, actions, banner, groups, tabs, open, f = {} }: {
  title: string; refresh?: ReactNode; actions?: ReactNode; banner?: ReactNode; tabs: Record<string, Sheet>;
  groups?: { tabs: Record<string, string>; on: string; pick: (g: string) => void }; // Catalog: groups of sheets, the sheets a row under them
  open?: string; // the row whose quick view starts open, as a link from another page asks
  f?: Record<string, string>; // filters a link from another page starts with
}) {
  const keys = Object.keys(tabs);
  const [picked, setTab] = useState(keys[0]);
  const tab = tabs[picked] ? picked : keys[0]; // a new group starts on its first sheet
  const [s, setS] = useState({ ...START, peek: open ?? null, f });
  const [wide, setWide] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const focusTo = useRef<string | null>(null); // a row's name, or the quick view's Close, to focus once drawn
  const put = (o: Partial<typeof START>) => setS((now) => ({ ...now, ...o }));

  const t = tabs[tab];
  const words = s.q.trim().toLowerCase();
  const all = t.rows.filter((r) => (!words || t.find(r).toLowerCase().includes(words))
    && (t.filters ?? []).every((x) => !s.f[x.key] || (x.test ? x.test(r, s.f[x.key]) : String(valueOf(r, x.key)) === s.f[x.key])));
  const c = t.cols.find((x) => x.key === s.sort);
  if (t.order) all.sort(t.order);
  else if (c) all.sort((a, b) => s.dir * (c.num ? Number(valueOf(a, c.key)) - Number(valueOf(b, c.key)) : String(valueOf(a, c.key) ?? "").localeCompare(String(valueOf(b, c.key) ?? ""))));
  const pages = Math.ceil(all.length / PER_PAGE);
  const rows = all.slice(s.page * PER_PAGE, (s.page + 1) * PER_PAGE);
  const at = Math.max(0, Math.min(s.at, rows.length - 1));
  const peeked = t.quick && s.peek !== null ? t.rows.find((r) => t.id(r) === s.peek) : undefined; // gone after a refresh: the quick view closes
  const chosen = t.rows.filter((r) => s.picks.has(t.id(r))); // picks stay while the filters and pages change

  useEffect(() => {
    if (!focusTo.current) return;
    root.current?.querySelector<HTMLElement>(focusTo.current)?.focus();
    focusTo.current = null;
  });
  useEffect(() => { // Escape closes the quick view, unless a pop-up is open over it or a page is open in its place
    if (!peeked) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]") || !root.current?.checkVisibility()) return;
      e.preventDefault();
      focusTo.current = `.rn[data-peek="${CSS.escape(s.peek!)}"]`;
      put({ peek: null });
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });

  const pick = (k: string) => { setTab(k); setS(START); };
  const peek = (id: string, i: number) => {
    const open = s.peek !== id;
    put({ peek: open ? id : null, at: i });
    if (open && narrow()) focusTo.current = "#qv [data-close]";
  };
  function move(e: React.KeyboardEvent) { // the next or previous row; the quick view follows when it is open
    const step = ({ ArrowDown: 1, ArrowUp: -1, j: 1, k: -1, Home: -rows.length, End: rows.length } as Record<string, number>)[e.key];
    if (!step || !(e.target as Element).closest(".rn")) return;
    e.preventDefault();
    const i = Math.max(0, Math.min(rows.length - 1, at + step));
    const id = t.id(rows[i]);
    put({ at: i, peek: s.peek === null ? null : id });
    focusTo.current = `.rn[data-peek="${CSS.escape(id)}"]`;
  }
  const pickGroup = (g: string) => { groups!.pick(g); setTab(""); setS(START); };
  const arrows = (list: string[], on: string, go: (k: string) => void, id: string) => (e: React.KeyboardEvent) => { // tabs: left and right arrows move between them
    const d = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[e.key];
    if (!d) return;
    e.preventDefault();
    const k = list[(list.indexOf(on) + d + list.length) % list.length];
    go(k);
    focusTo.current = `#${CSS.escape(`${id}-${k}`)}`; // a sheet's name may hold spaces
  };
  const many = t.many;
  const from = s.page * PER_PAGE + 1;
  const one = !groups && keys.length === 1;
  const w = wide ? "Reduce" : "Expand";
  const q = t.quick;

  return (
    <div ref={root} className={`dp${peeked ? " open" : ""}${wide ? " wide" : ""}`}>
      <div className="doc full">
        <div className="phd"><h1>{title}</h1><div className="pha">{refresh}{actions}</div></div>
        {banner}
        {groups && (
          <div className="utabs" role="tablist" aria-label={title} onKeyDown={arrows(Object.keys(groups.tabs), groups.on, pickGroup, "sec")}>
            {Object.entries(groups.tabs).map(([k, name]) => (
              <button key={k} type="button" role="tab" id={`sec-${k}`} aria-selected={k === groups.on} aria-controls="tp" tabIndex={k === groups.on ? 0 : -1} onClick={() => pickGroup(k)}>{name}</button>
            ))}
          </div>
        )}
        {!one && (
          <div className={groups ? "stabs" : "utabs"} role="tablist" aria-label={groups ? `${groups.tabs[groups.on]} sheets` : title} onKeyDown={arrows(keys, tab, pick, "tab")}>
            {keys.map((k) => (
              <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={k === tab} aria-controls="tp" tabIndex={k === tab ? 0 : -1} onClick={() => pick(k)}>
                {tabs[k].title}<small>{tabs[k].rows.length}</small>
              </button>
            ))}
          </div>
        )}
        <div id="tp" role={one ? undefined : "tabpanel"} aria-labelledby={one ? undefined : `tab-${tab}`}>
          <div className="tools">
            <label className="find sm"><Icon name="search" />
              <input value={s.q} placeholder={`Filter ${many}`} autoComplete="off" aria-label={`Filter ${many}`} onChange={(e) => put({ q: e.target.value, page: 0, at: 0 })} />
            </label>
            {(t.filters ?? []).map((x) => (
              <Sel key={x.key} label={x.label} value={s.f[x.key] ?? ""} options={[["", x.all], ...x.options]} onChange={(v) => put({ f: { ...s.f, [x.key]: v }, page: 0, at: 0 })} />
            ))}
          </div>
          <div onKeyDown={move}>
            {!t.rows.length ? <div className="empty"><b>{t.none}</b></div>
              : !all.length ? (
                <div className="empty"><b>No {many} match.</b><span>Try other words{t.filters ? " or filters" : ""}.</span>
                  <button className="btn2" type="button" onClick={() => put({ q: "", f: {}, page: 0, at: 0 })}>Clear filters</button></div>
              ) : (
                <>
                  {t.pick && chosen.length > 0 && <SelBar acts={t.pick} rows={chosen} onClear={() => put({ picks: new Set() })} />}
                  <Table label={t.title} cols={t.cols} rows={rows} nameKey={t.nameKey} x={t.x} link={t.link} id={t.id} peek={s.peek} at={at}
                         pick={t.pick && { on: s.picks, of: all.map(t.id), set: (picks) => put({ picks }) }}
                         onPeek={t.quick ? peek : undefined} sort={s.sort} dir={s.dir}
                         onSort={t.order ? undefined : (k) => { put({ sort: k, dir: s.sort === k ? -s.dir : 1, page: 0, at: 0 }); focusTo.current = `[data-sort="${k}"]`; }} />
                  <div className="tfoot">
                    <span>{pages > 1 ? `${from}–${from + rows.length - 1} of ${all.length} ${many}` : `${all.length} ${all.length === 1 ? t.one : many}`}</span>
                    {pages > 1 && (
                      <span className="pager">
                        <button className="ib" type="button" aria-label="Previous page" disabled={!s.page} onClick={() => put({ page: s.page - 1, at: 0 })}><Icon name="left" /></button>
                        <button className="ib" type="button" aria-label="Next page" disabled={s.page >= pages - 1} onClick={() => put({ page: s.page + 1, at: 0 })}><Icon name="right" /></button>
                      </span>
                    )}
                  </div>
                </>
              )}
          </div>
        </div>
      </div>
      <aside className="qv" id="qv" aria-labelledby="qv-h" hidden={!peeked}>
        {peeked && q && (
          <>
            <div className="qvh">
              <div className="qvt">
                <span className="qvp">{q.where(peeked)}</span>
                {q.open?.(peeked) && <a className="btn2" href={q.open(peeked)}>Show details</a>}
                <button className="ib qvw" type="button" aria-pressed={wide} aria-label={w} title={w} onClick={() => setWide(!wide)}><Icon name={wide ? "shrink" : "expand"} /></button>
                <button className="ib" type="button" data-close aria-label="Close quick view" title="Close (Esc)"
                        onClick={() => { focusTo.current = `.rn[data-peek="${CSS.escape(s.peek!)}"]`; put({ peek: null }); }}><Icon name="close" /></button>
              </div>
              <h2 id="qv-h" className={q.mono ? "mono" : undefined}>{q.name(peeked)}</h2>
              {q.sub && <div className="qvs">{q.sub(peeked)}</div>}
            </div>
            {q.body(peeked)}
          </>
        )}
      </aside>
    </div>
  );
}
