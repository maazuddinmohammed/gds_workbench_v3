// A change set's review page, as the prototype draws it: its status, where it came from and the version it was built
// on, how many records it adds, changes or switches off in each list, and every problem with its rule ID. Then Apply
// or Reject, each asked once more. The record by record changes sit folded under the counts, where a record that
// causes a problem can be taken out. The backend works everything out again on Apply and saves all of it or nothing.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { Change, ChangeSet, Problem } from "./api";
import { Badge, partName, when, whyNoChange } from "./ui";
import type { BadgeKind } from "./ui";

const STATUS: Record<string, [string, BadgeKind]> = {
  receiving: ["Receiving", "neutral"], draft: ["Draft", "warning"], applied: ["Applied", "success"], rejected: ["Rejected", "danger"],
};
const SOURCE: Record<string, string> = { ai_run: "Run", vscode_push: "VS Code push", web_app_edit: "Web app edit" };
export const StatusBadge = ({ status }: { status: string }) => <Badge kind={STATUS[status][1]}>{STATUS[status][0]}</Badge>;
export const sourceName = (source: string) => SOURCE[source] ?? source;

const Banner = ({ kind, children }: { kind: string; children: React.ReactNode }) => (
  <div className={`atlas-banner is-${kind}`}><span className="atlas-banner-dot" aria-hidden="true" /><p>{children}</p></div>
);

export function ReviewPage({ ctx, changeSetId }: { ctx: Ctx; changeSetId: number }) {
  const [cs, setCs] = useState<ChangeSet | null>(null);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [changes, setChanges] = useState<Record<string, Change[]>>({});
  const [asking, setAsking] = useState<"apply" | "reject" | null>(null);
  const [seen, setSeen] = useState(0);
  const path = `/api/change-sets/project/${changeSetId}`;

  useEffect(() => {
    api<ChangeSet>("GET", path).then(setCs).catch(ctx.showError);
    api<{ problems: Problem[] }>("GET", `${path}/problems`).then((r) => setProblems(r.problems)).catch(ctx.showError);
    setChanges({});
  }, [path, seen]);

  function more(part: string) {
    const page = Math.floor((changes[part]?.length ?? 0) / 50) + 1;
    api<{ changes: Change[] }>("GET", `${path}/changes?part=${part}&page=${page}`)
      .then((r) => setChanges((now) => ({ ...now, [part]: [...(now[part] ?? []), ...r.changes] })))
      .catch(ctx.showError);
  }
  const takeOut = (part: string, record: number) =>
    api("POST", `${path}/take-out`, { part, record }).then(() => setSeen((n) => n + 1)).catch(ctx.showError);

  function decide(action: "apply" | "reject") {
    setAsking(null);
    api<{ problems: Problem[] }>("POST", `${path}/${action}`)
      .then((answer) => {
        if (answer.problems.length) setProblems(answer.problems);
        setSeen((n) => n + 1);
        ctx.refresh();
      })
      .catch(ctx.showError);
  }

  if (!cs) return null;
  const blocking = problems.filter((p) => p.level === "blocks_apply").length;
  const warnings = problems.length - blocking;
  const stale = cs.project_change_set_status === "draft" && cs.base_project_version !== cs.project_version;
  const noChange = whyNoChange(ctx);
  const noApply = cs.project_change_set_status !== "draft" ? "CHANGE-SET-001: only a draft can be applied."
    : noChange || (stale ? `CHANGE-SET-002: built on version ${cs.base_project_version}, the version is now ${cs.project_version}.` : "")
      || (blocking ? `${blocking} problem${blocking > 1 ? "s" : ""} must be fixed before Apply.` : "");
  const noReject = !["draft", "receiving"].includes(cs.project_change_set_status)
    ? "CHANGE-SET-001: only a draft, or one still receiving, can be rejected." : noChange;
  const lists = Object.entries(cs.counts);
  const total = (k: "added" | "changed" | "switched_off" | "unchanged") => lists.reduce((n, [, c]) => n + c[k], 0);
  const open = ["draft", "receiving"].includes(cs.project_change_set_status); // problems only matter before a decision
  const canTakeOut = cs.project_change_set_status === "draft" && !noChange;

  return (
    <article className="workflow-detail-page atlas-review workflow-command-center">
      <header className="workflow-detail-header">
        <div>
          <a className="text-action" href="#/change-sets">← Back to Change Sets</a>
          <p className="atlas-context-line">Change set {cs.project_change_set_id} · Project {cs.project_name}</p>
          <h1>{cs.project_change_set_title}</h1>
        </div>
        <div className="workflow-command-actions">
          <div className="detail-badge-stack"><StatusBadge status={cs.project_change_set_status} /><span className="zone-badge">project</span></div>
          <div className="project-detail-tools">
            <div className="workflow-command-actions">
              <button className="button button-secondary button-small" type="button" disabled={!!noReject} title={noReject} onClick={() => setAsking("reject")}>Reject</button>
              <button className="button button-primary button-small" type="button" disabled={!!noApply} title={noApply} onClick={() => setAsking("apply")}>Apply</button>
            </div>
          </div>
        </div>
      </header>
      {cs.project_change_set_status === "applied" ? <Banner kind="ok"><strong>Applied</strong> by {cs.decided_by_display_name} on {when(cs.decided_time)}. Everything in it was saved in one go.</Banner>
        : cs.project_change_set_status === "rejected" ? <Banner kind="info"><strong>Rejected</strong> by {cs.decided_by_display_name} on {when(cs.decided_time)}. Nothing was saved.</Banner>
        : cs.project_change_set_status === "receiving" ? <Banner kind="info">This change set is still <strong>receiving</strong>. Nothing has been loaded into it yet, so there is nothing to review. It can be rejected.</Banner>
        : noApply ? <Banner kind={blocking || stale ? "stop" : "draft"}><strong>Apply is not available.</strong> {noApply}</Banner>
        : <Banner kind="ok"><strong>Ready to apply.</strong> No problem blocks Apply{warnings ? `, ${warnings} warning${warnings > 1 ? "s" : ""} to read` : ""}. Apply saves everything in one go, or nothing.</Banner>}
      <section className="detail-section detail-primary">
        <header><h2>About this change set</h2></header>
        <dl className="detail-fact-grid">
          <div><dt>Source</dt><dd>{sourceName(cs.project_change_set_source)}</dd></div>
          <div><dt>Made by</dt><dd>{cs.created_by_display_name} · {when(cs.created_time)}</dd></div>
          <div><dt>Built on</dt><dd>Project version {cs.base_project_version}</dd></div>
          <div><dt>Version now</dt><dd>{cs.project_version}{stale ? " · moved on" : ""}</dd></div>
        </dl>
      </section>
      <section className="detail-section">
        <header><h2>{open ? "What it would do" : "Its records next to the project now"}</h2><span>{total("added")} added · {total("changed")} changed · {total("switched_off")} made inactive</span></header>
        <section className="workflow-draft-review atlas-glass-card">
          <div className="workflow-draft-review-scroll">
            <table className="atlas-counts" aria-label="What this change set would do">
              <thead><tr><th>List of records</th><th>Added</th><th>Changed</th><th>Made inactive</th><th>Unchanged</th></tr></thead>
              <tbody>
                {lists.map(([part, c]) => (
                  <tr key={part}>
                    <td title={part}>{partName(part)}</td>
                    {([["added", "add"], ["changed", "chg"], ["switched_off", "off"]] as const).map(([k, cls]) => (
                      <td key={k} className={c[k] ? `has-value is-${cls}` : ""}>{c[k]}</td>
                    ))}
                    <td>{c.unchanged}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td>All lists</td><td>{total("added")}</td><td>{total("changed")}</td><td>{total("switched_off")}</td><td>{total("unchanged")}</td></tr></tfoot>
            </table>
          </div>
        </section>
      </section>
      {open && <section className="detail-section">
        <header><h2>Problems</h2><span>{blocking} block Apply · {warnings} warning{warnings === 1 ? "" : "s"}</span></header>
        {problems.length ? (
          <ol className="workflow-draft-errors atlas-problems">
            {problems.map((p, i) => (
              <li key={i} className={`is-${p.level}`}>
                <div>
                  <code>{p.rule_id}</code>
                  <Badge kind={p.level === "blocks_apply" ? "danger" : "warning"}>{p.level === "blocks_apply" ? "Blocks Apply" : "Warning"}</Badge>
                  {p.part && <strong>{partName(p.part)}{p.record !== null && ` · record ${p.record}`}</strong>}
                </div>
                <p>{p.message}</p>
                {canTakeOut && p.part && p.record !== null && (
                  <button className="text-action" type="button" onClick={() => takeOut(p.part!, p.record!)}>Take this record out of the draft</button>
                )}
              </li>
            ))}
          </ol>
        ) : <p className="atlas-quiet">No problems. Every rule passed.</p>}
      </section>}
      <details className="detail-section atlas-record-changes">
        <summary>Changes, record by record</summary>
        {lists.map(([part, c]) => {
          const n = c.added + c.changed + c.switched_off;
          const shown = changes[part] ?? [];
          return n === 0 ? null : (
            <section key={part}>
              <h3>{partName(part)} <span className="muted">{shown.length} of {n} shown</span></h3>
              {shown.length > 0 && (
                <div className="workflow-table-scroll table-scroll ledger-grid">
                  <table>
                    <thead><tr><th>Change</th><th>Record</th></tr></thead>
                    <tbody>
                      {shown.map((ch, i) => (
                        <tr key={i}>
                          <td><Badge kind={ch.change === "switched_off" ? "danger" : ch.change === "added" ? "success" : "warning"}>{ch.change.replace("_", " ")}</Badge></td>
                          <td>
                            {Object.entries(ch.record).map(([field, value]) => (
                              <div key={field}>
                                <span className="muted">{field}</span> {JSON.stringify(value)}
                                {ch.current && field in ch.current && <span className="muted"> (now {JSON.stringify(ch.current[field])})</span>}
                              </div>
                            ))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {shown.length < n && <button className="button button-secondary button-small" type="button" onClick={() => more(part)}>Show {shown.length ? "more" : "the changes"}</button>}
            </section>
          );
        })}
      </details>
      {asking && (
        <div className="dialog-scrim" role="presentation" onClick={() => setAsking(null)}>
          <section className="atlas-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <header>
              <div><small>{asking === "apply" ? "Apply" : "Reject"}</small><h2>{asking === "apply" ? "Apply" : "Reject"} change set {cs.project_change_set_id}?</h2></div>
              <button className="panel-close" type="button" aria-label="Close" onClick={() => setAsking(null)}>×</button>
            </header>
            {asking === "apply" ? (
              <>
                <p>“{cs.project_change_set_title}” will be saved to the project {cs.project_name} under your tenant lock: {total("added")} added, {total("changed")} changed, {total("switched_off")} made inactive.</p>
                <p>The rules run once more first. Then everything is saved in one go, or nothing. The project version goes from {cs.project_version} to {cs.project_version + 1}.</p>
              </>
            ) : (
              <p>“{cs.project_change_set_title}” is closed without saving. It is marked rejected with your name and the time. Nothing else changes, and it cannot be opened again.</p>
            )}
            <footer>
              <button className="button button-secondary" type="button" onClick={() => setAsking(null)}>Cancel</button>
              <button className={`button ${asking === "apply" ? "button-primary" : "tenant-lock-destructive-button"}`} type="button" onClick={() => decide(asking)}>
                {asking === "apply" ? "Apply change set" : "Reject change set"}
              </button>
            </footer>
          </section>
        </div>
      )}
    </article>
  );
}
