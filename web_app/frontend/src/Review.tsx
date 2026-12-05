// Review, as the prototype draws it: every change set of the tenant, its projects' and its catalog's, newest first, the
// waiting ones on their own tab. A change set's quick view and its own page show the same: whether it can be applied,
// where it came from and the version it was built on, how many records it adds, changes or makes inactive in each
// list, and every problem with its rule ID; then Apply or Reject, each asked once more. Its page also shows the changes
// record by record, where a record that causes a problem can be taken out. The backend works everything out again on
// Apply and saves all of it or nothing. A draft made or picked on a project or the Catalog opens in a pop-up first.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api, asChangeSet } from "./api";
import type { Change, ChangeSet, Counts, Kind, Problem } from "./api";
import { Icon } from "./icons";
import { Dialog, DialogHead, ListPage, Props, Refresher, Table, Tag } from "./List";
import type { Col, Sheet } from "./List";
import { num, partName, when, whyNoChange } from "./ui";

const STATUS: Record<string, [string, string]> = { receiving: ["off", "Receiving"], draft: ["draft", "Draft"], applied: ["applied", "Applied"], rejected: ["rejected", "Rejected"] };
const SOURCE: Record<string, [string, string]> = { ai_run: ["vio", "Run"], vscode_push: ["cyan", "VS Code push"], web_app_edit: ["teal", "Web app edit"] }; // violet: made by an AI Run
const StatusTag = ({ status }: { status: string }) => <Tag cls={STATUS[status][0]}>{STATUS[status][1]}</Tag>;
const SourceTag = ({ source }: { source: string }) => <span className={`tag ${SOURCE[source]?.[0] ?? ""}`}>{SOURCE[source]?.[1] ?? source}</span>;
const keyOf = (c: ChangeSet) => `${c.kind}-${c.id}`;
const pageOf = (c: ChangeSet) => (c.kind === "project" ? `#/change-set/${c.id}` : `#/change-set/metadata/${c.id}`);
const Lead = ({ c }: { c: ChangeSet }) => <><StatusTag status={c.status} />{c.status === "draft" && "Waiting for review"}</>;
const isOpen = (c: ChangeSet) => c.status === "draft" || c.status === "receiving"; // a decision is still to come

export const Banner = ({ kind, children }: { kind: string; children: React.ReactNode }) => (
  <div className={`atlas-banner is-${kind}`}><span className="atlas-banner-dot" aria-hidden="true" /><p>{children}</p></div>
);

const COLS: Record<string, Col<ChangeSet>> = {
  title: { key: "title", label: "Change set" },
  where: { key: "where", label: "In" },
  id: { key: "id", label: "ID", num: true, dim: true, pri: 2 },
  status: { key: "status", label: "Status", show: (c) => <StatusTag status={c.status} /> },
  source: { key: "source", label: "Source", pri: 3, show: (c) => <SourceTag source={c.source} /> },
  built: { key: "base_version", label: "Built on", pri: 3, show: (c) => `v${c.base_version}` },
  by: { key: "created_by_display_name", label: "Made by", pri: 2 },
  at: { key: "created_time", label: "Made", dim: true, pri: 2, show: (c) => when(c.created_time) },
  decided: { key: "decided_by_display_name", label: "Decided by", pri: 3 },
};

/** Review: `open` is the change set whose quick view starts open (project-12 or metadata-3), as Home links to it. */
export function ChangeSetsPage({ ctx, open }: { ctx: Ctx; open?: string }) {
  const [rows, setRows] = useState<ChangeSet[]>([]);
  const [seen, setSeen] = useState(0);
  useEffect(() => {
    const t = ctx.tenant.tenant_id;
    Promise.all([api<Record<string, unknown>[]>("GET", `/api/tenants/${t}/change-sets`),
                 api<Record<string, unknown>[]>("GET", `/api/tenants/${t}/metadata-change-sets`)])
      .then(([projects, catalog]) => setRows([...projects.map((r) => asChangeSet("project", r)), ...catalog.map((r) => asChangeSet("metadata", r))]))
      .catch(ctx.showError);
  }, [ctx.tenant.tenant_id, seen]);
  const where = { key: "where", label: "In", all: "Everywhere", options: [...new Set(rows.map((c) => c.where))].sort().map((w): [string, string] => [w, w]) };
  const sheet = (title: string, list: ChangeSet[], keys: string[], more: Partial<Sheet<ChangeSet>>): Sheet<ChangeSet> => ({
    title, one: "change set", many: "change sets", none: "", rows: list, cols: keys.map((k) => COLS[k]), nameKey: "title",
    order: (a, b) => b.created_time.localeCompare(a.created_time), id: keyOf, find: (c) => `${c.title} ${c.id} ${c.created_by_display_name}`,
    quick: { where: (c) => `Change set ${c.id} · ${c.where}`, open: pageOf, name: (c) => c.title, sub: (c) => <Lead c={c} />,
      body: (c) => <ChangeSetView key={keyOf(c)} ctx={ctx} row={c} onDone={() => setSeen((n) => n + 1)} /> },
    ...more,
  });
  return (
    <ListPage title="Review" open={open} refresh={<Refresher data={rows} onClick={() => setSeen((n) => n + 1)} />} tabs={{
      waiting: sheet("Waiting", rows.filter(isOpen), ["title", "where", "id", "source", "built", "by", "at"], { filters: [where], none: "Nothing is waiting for review." }),
      all: sheet("All", rows, ["title", "where", "id", "status", "source", "by", "at", "decided"], {
        filters: [where, { key: "status", label: "Status", all: "Any status", options: Object.entries(STATUS).map(([k, [, w]]) => [k, w]) }], none: "No change sets yet." }),
    }} />
  );
}

const zero = (n: number) => (n ? num(n) : <span className="dim">0</span>);
type CountRow = Counts & { part: string };
const COUNT_COLS: Col<CountRow>[] = [
  { key: "part", label: "List", show: (r) => partName(r.part) },
  { key: "added", label: "Added", num: true, show: (r) => zero(r.added) },
  { key: "changed", label: "Changed", num: true, show: (r) => zero(r.changed) },
  { key: "switched_off", label: "Made inactive", num: true, show: (r) => zero(r.switched_off) },
  { key: "unchanged", label: "Unchanged", num: true, pri: 2, show: (r) => zero(r.unchanged) },
];
const CHANGE: Record<string, [string, string]> = { added: ["ok", "Added"], changed: ["warn", "Changed"], switched_off: ["bad", "Made inactive"] };

/** What a change set's quick view (and, with `full`, its page) shows, read afresh from the backend. */
function ChangeSetView({ ctx, row, full, onDone }: { ctx: Ctx; row: ChangeSet; full?: boolean; onDone: () => void }) {
  const [cs, setCs] = useState(row);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [changes, setChanges] = useState<Record<string, Change[]>>({});
  const [ask, setAsk] = useState<"apply" | "reject" | null>(null);
  const [seen, setSeen] = useState(0);
  const path = `/api/change-sets/${row.kind}/${row.id}`;
  useEffect(() => {
    api<Record<string, unknown>>("GET", path).then((r) => setCs(asChangeSet(row.kind, r))).catch(ctx.showError);
    api<{ problems: Problem[] }>("GET", `${path}/problems`).then((r) => setProblems(r.problems)).catch(ctx.showError);
    setChanges({});
  }, [path, seen]);

  function decide(action: "apply" | "reject") {
    setAsk(null);
    api<{ problems: Problem[] }>("POST", `${path}/${action}`)
      .then((answer) => {
        setSeen((n) => n + 1);
        if (answer.problems.length) return setProblems(answer.problems);
        ctx.tell(`Change set ${cs.id} is ${action === "apply" ? "applied" : "rejected"}.`);
        ctx.refresh();
        onDone();
      })
      .catch(ctx.showError);
  }
  function more(part: string) {
    const page = Math.floor((changes[part]?.length ?? 0) / 50) + 1;
    api<{ changes: Change[] }>("GET", `${path}/changes?part=${part}&page=${page}`)
      .then((r) => setChanges((now) => ({ ...now, [part]: [...(now[part] ?? []), ...r.changes] })))
      .catch(ctx.showError);
  }
  const takeOut = (part: string, record: number) =>
    api("POST", `${path}/take-out`, { part, record }).then(() => setSeen((n) => n + 1)).catch(ctx.showError);

  const open = isOpen(cs);
  const blocking = problems.filter((p) => p.level === "blocks_apply").length;
  const warnings = problems.length - blocking;
  const noChange = whyNoChange(ctx);
  const stale = cs.status === "draft" && cs.base_version !== cs.version;
  const versionRule = cs.kind === "project" ? "CHANGE-SET-002" : "CHANGE-SET-007";
  const noApply = noChange || (stale ? `${versionRule}: built on version ${cs.base_version}, the ${cs.kind === "project" ? "project" : "catalog"} is now on ${cs.version}. Make the draft again from the new version.` : "")
    || (blocking ? `${blocking} problem${blocking > 1 ? "s" : ""} below must be fixed first.` : "");
  const lists: CountRow[] = Object.entries(cs.counts ?? {}).map(([part, c]) => ({ part, ...c }));
  const total = (k: keyof Counts) => lists.reduce((n, c) => n + c[k], 0);

  const note = cs.status === "applied" ? <p className="note"><b>Applied.</b> Everything in it was saved in one go.</p>
    : cs.status === "rejected" ? <p className="note"><b>Rejected.</b> Nothing was saved.</p>
    : cs.status === "receiving" ? <p className="note"><b>Still receiving.</b> Nothing has been loaded into it yet, so there is nothing to review. It can be rejected.</p>
    : noApply ? <p className="note stop"><b>Apply is not available.</b> {noApply}</p>
    : <p className="note"><b>Ready to apply.</b> No problem blocks Apply{warnings ? `, ${warnings} warning${warnings > 1 ? "s" : ""} to read` : ""}.</p>;
  const facts = (
    <>
      {note}
      <Props pairs={[["In", cs.kind === "project" ? `Project ${cs.where}` : "Catalog"], ["Source", <SourceTag source={cs.source} />], ["Made by", cs.created_by_display_name],
                     ["Made", when(cs.created_time)], ["Built on", `Version ${cs.base_version}`],
                     ...(open ? [] : [["Decided by", cs.decided_by_display_name], ["Decided", when(cs.decided_time)]] as [string, string | null][])]} />
      <h3>{open ? "What it would do" : "What it did"}</h3>
      <Table label="Records by list" cols={COUNT_COLS} rows={lists} small={!full} />
      {open && (
        <>
          <h3>Problems<small>{blocking} block Apply · {warnings} warning{warnings === 1 ? "" : "s"}</small></h3>
          {problems.length ? (
            <ul className="probs">
              {problems.map((p, i) => (
                <li key={i}>
                  <span><code>{p.rule_id}</code><span className={`tag ${p.level === "blocks_apply" ? "bad" : "warn"}`}>{p.level === "blocks_apply" ? "Blocks Apply" : "Warning"}</span>
                    {p.part && <span className="dim"> · {partName(p.part)}{p.record !== null && `, record ${p.record}`}</span>}</span>
                  <p>{p.message}</p>
                  {full && cs.status === "draft" && !noChange && p.part && p.record !== null && (
                    <button className="btn2 ghost sm" type="button" onClick={() => takeOut(p.part!, p.record!)}>Take this record out of the draft</button>
                  )}
                </li>
              ))}
            </ul>
          ) : <p className="quiet">No problems. Every rule passed.</p>}
        </>
      )}
    </>
  );
  const acts = ask ? (
    <>
      <p className="lq"><b>{ask === "apply" ? "Apply" : "Reject"} change set {cs.id}?</b> {ask === "apply"
        ? `${num(total("added"))} added, ${num(total("changed"))} changed, ${num(total("switched_off"))} made inactive. The rules run once more, then it is all saved in one go, or nothing.`
        : "It closes without saving and cannot be opened again."}</p>
      <button className="btn2" type="button" onClick={() => setAsk(null)}>Cancel</button>
      <button className="btn" type="button" onClick={() => decide(ask)}>{ask === "apply" ? "Apply" : "Reject"} change set</button>
    </>
  ) : (
    <>
      <button className="btn2" type="button" disabled={!!noChange} title={noChange} onClick={() => setAsk("reject")}>Reject</button>
      {cs.status === "draft" && <button className="btn" type="button" disabled={!!noApply} title={noApply} onClick={() => setAsk("apply")}>Apply</button>}
    </>
  );
  if (!full) return <><div className="qvb">{facts}</div>{open && <div className="qvf">{acts}</div>}</>;
  const changed = lists.filter((c) => c.added + c.changed + c.switched_off);
  return (
    <div className="doc full cs">
      <a className="backl" href={`#/change-sets/${keyOf(cs)}`}><Icon name="left" /><span>Back to Review</span></a>
      <p className="qvp top">Change set {cs.id} · {cs.where}</p>
      <h1>{cs.title}</h1>
      <p className="lead stl"><Lead c={cs} /></p>
      {facts}
      <h2>Changes, record by record</h2>
      {changed.length ? changed.map((c) => {
        const n = c.added + c.changed + c.switched_off;
        const shown = changes[c.part] ?? [];
        return (
          <section key={c.part}>
            <h3>{partName(c.part)}<small>{shown.length} of {num(n)}</small></h3>
            {shown.length > 0 && (
              <Table label={partName(c.part)} small rows={shown.map((ch, i) => ({ ...ch, i }))} cols={[
                { key: "change", label: "Change", show: (ch) => <Tag cls={CHANGE[ch.change][0]}>{CHANGE[ch.change][1]}</Tag> },
                { key: "record", label: "Record", wrap: true, show: (ch) => Object.entries(ch.record).map(([field, value]) => (
                  <div key={field}><span className="dim">{field}</span> {JSON.stringify(value)}
                    {ch.current && field in ch.current && <span className="dim"> (now {JSON.stringify(ch.current[field])})</span>}</div>
                )) },
              ]} />
            )}
            {shown.length < n && <button className="btn2 sm" type="button" onClick={() => more(c.part)}>Show {shown.length ? "more" : "the changes"}</button>}
          </section>
        );
      }) : <p className="quiet">No record changes.</p>}
      {open && <div className="qvf page">{acts}</div>}
    </div>
  );
}

/** A change set's own page, behind Show details. */
export function ReviewPage({ ctx, changeSetId, kind }: { ctx: Ctx; changeSetId: number; kind: Kind }) {
  const [cs, setCs] = useState<ChangeSet | null>(null);
  useEffect(() => {
    api<Record<string, unknown>>("GET", `/api/change-sets/${kind}/${changeSetId}`).then((r) => setCs(asChangeSet(kind, r))).catch(ctx.showError);
  }, [kind, changeSetId]);
  return cs && <ChangeSetView key={keyOf(cs)} ctx={ctx} row={cs} full onDone={() => {}} />;
}

/** The pop-up a draft opens in on a project or the Metadata page (Dec 4, Maaz), so the page stays where it is: Apply
 * or Reject it here, or Show details opens its review page. No counts here; the pop-up itself is the second ask. */
export function DraftDialog({ ctx, changeSetId, kind, onClose }: { ctx: Ctx; changeSetId: number; kind: Kind; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [problems, setProblems] = useState<Problem[]>([]);
  const path = `/api/change-sets/${kind}/${changeSetId}`;
  const noChange = whyNoChange(ctx);
  useEffect(() => {
    api<Record<string, unknown>>("GET", path).then((r) => setTitle(asChangeSet(kind, r).title)).catch(ctx.showError);
  }, [path]);

  function decide(action: "apply" | "reject") {
    api<{ problems: Problem[] }>("POST", `${path}/${action}`)
      .then((answer) => {
        if (answer.problems.length) return setProblems(answer.problems);
        onClose();
        ctx.tell(`Change set ${changeSetId} is ${action === "apply" ? "applied" : "rejected"}.`);
        ctx.refresh();
      })
      .catch(ctx.showError);
  }
  const details = kind === "project" ? `#/change-set/${changeSetId}` : `#/change-set/metadata/${changeSetId}`;

  return (
    <Dialog label={`Change set ${changeSetId}`} onClose={onClose}>
      <div className="gds">
        <DialogHead eyebrow="Draft · waiting for review" title={`Change set ${changeSetId}`} onClose={onClose} />
        <p className="dlt">{title}</p>
        {problems.length ? (
          <p className="note stop">
            <b>Not applied.</b> {problems[0].rule_id}: {problems[0].message}
            {problems.length > 1 && ` And ${problems.length - 1} more; Show details lists them.`}
          </p>
        ) : <p className="dlp">Apply saves it to the {kind === "project" ? "project" : "catalog"} in one go, or nothing. Reject closes it without saving. Show details opens its review page.</p>}
        <div className="dlgf">
          <a className="btn2 ghost" href={details} onClick={onClose}>Show details</a>
          <span className="grow" />
          <button className="btn2" type="button" disabled={!!noChange} title={noChange} onClick={() => decide("reject")}>Reject</button>
          <button className="btn" type="button" disabled={!!noChange || problems.length > 0} title={noChange || (problems.length ? "Fix the problem first." : undefined)} onClick={() => decide("apply")}>Apply</button>
        </div>
      </div>
    </Dialog>
  );
}

