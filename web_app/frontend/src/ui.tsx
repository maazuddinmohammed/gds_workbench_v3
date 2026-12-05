// Small pieces the pages share, in the prototype's markup (its ui.js): a status badge, the banners of the drafts that
// wait for review, the refresh button, why a change is not possible now, and how numbers and times are written.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { ChangeSetRow } from "./api";
import { Icon } from "./icons";

export type BadgeKind = "success" | "warning" | "danger" | "neutral" | "stale";

export const Badge = ({ kind, children }: { kind: BadgeKind; children: React.ReactNode }) => (
  <span className={`status-badge is-${kind}`}>{children}</span>
);

/** Why this person cannot change the project now, or "" when they can (the backend checks it again). */
export function whyNoChange(ctx: Ctx) {
  if (!ctx.canChange) return "ACCESS-002: a Viewer can read, not change.";
  if (!ctx.lock) return "ACCESS-003: take the tenant lock first.";
  if (ctx.lock.locked_by_principal_id !== ctx.user.principal_id)
    return `ACCESS-003: ${ctx.lock.locked_by_display_name} holds the lock on ${ctx.tenant.tenant_name}.`;
  return "";
}

export const num = (n: number) => n.toLocaleString("en-US");

/** A Silver or Gold step's key, as the sidebar's path names them (Dec 5, Maaz: each layer has its own steps). */
export const stepOf = (m: "operational" | "dimensional", part: string) => `${m === "operational" ? "op" : "dim"}-${part}`;

/** A long name in a table may go onto two lines, split at the underscore or dot nearest its middle, never inside a
 * word; a short name stays on one line (Nov 29, Maaz). */
export function brk(name: unknown) {
  const s = String(name);
  const cuts = [...s.matchAll(/[_.]/g)].map((m) => m.index + 1);
  if (s.length <= 24 || !cuts.length) return s;
  const at = cuts.reduce((a, b) => (Math.abs(b - s.length / 2) < Math.abs(a - s.length / 2) ? b : a));
  return <>{s.slice(0, at)}<wbr />{s.slice(at)}</>;
}

/** The newest last change among records read with their times (ISO text, so they sort), or "". */
export const newest = (rows: { updated_time?: unknown }[]) => rows.map((r) => String(r.updated_time ?? "")).sort().at(-1) ?? "";
/** The same, written as a time, or "—". */
export const latest = (rows: { updated_time?: unknown }[]) => when(newest(rows) || null) || "—";

export const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";

/** Draws the component again every minute, for a time that counts down or says how long ago. */
export function useMinute() {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 60000); return () => clearInterval(t); }, []);
}

export const RefreshButton = ({ onClick }: { onClick: () => void }) => (
  <button className="button button-secondary button-small refresh-button" type="button" aria-label="Refresh" title="Refresh" onClick={onClick}>
    <Icon name="refresh" />
  </button>
);

/** The project's drafts waiting for review, newest first. */
export function useDrafts(ctx: Ctx) {
  const [drafts, setDrafts] = useState<ChangeSetRow[]>([]);
  useEffect(() => {
    api<ChangeSetRow[]>("GET", `/api/tenants/${ctx.tenant.tenant_id}/change-sets?project_id=${ctx.projectId}&status=draft`)
      .then(setDrafts)
      .catch(ctx.showError);
  }, [ctx.projectId, ctx.project?.project_version]);
  return drafts;
}

const MADE_BY: Record<string, string> = { ai_run: "a Run", vscode_push: "VS Code push", web_app_edit: "Web app edit" };

/** A banner for each draft waiting for review: what made it, and Review draft, which opens the draft pop-up. */
export const Banners = ({ ctx, drafts }: { ctx: Ctx; drafts: ChangeSetRow[] }) => drafts.map((d) => {
  const run = ctx.runs.find((r) => r.project_change_set_id === d.project_change_set_id);
  return (
    <div key={d.project_change_set_id} className="bnr">
      <i aria-hidden="true" />
      <p>
        <b>Change set {d.project_change_set_id}</b> “{d.project_change_set_title}”{" "}
        {run ? `from Run ${run.run_id}` : `from ${MADE_BY[d.project_change_set_source] ?? d.project_change_set_source} by ${d.created_by_display_name}`} is waiting for review.
      </p>
      <button className="btn2" type="button" onClick={() => ctx.openDraft(d.project_change_set_id)}>Review draft</button>
    </div>
  );
});

/** The head of a detail page: a link back to the list, and what this page shows. */
export const DetailHeader = ({ back, label, title, sub }: { back: string; label: string; title: string; sub?: string }) => (
  <header className="workflow-detail-header">
    <div className="workspace-record-heading">
      <a className="text-action" href={back}>← Back to {label}</a>
      <h1>{title}</h1>
      {sub && <p>{sub}</p>}
    </div>
  </header>
);

// Plain words for a list of records (a part), so a count reads without knowing the table names (the prototype's).
const PART_WORDS: Record<string, string> = {
  project: "Project", project_input_scope: "Scope tables", project_config: "Project settings", context_group: "Context groups", context_record: "Context",
  object_enrichment: "Table enrichment", attribute_enrichment: "Column enrichment", attribute_profile: "Column profiles",
  analysis_result: "Relationships", subject_area: "Subject areas", subject_area_table: "Tables of subject areas",
  object: "Tables", attribute: "Columns", ingestion_object_mapping: "Table lineage", ingestion_attribute_mapping: "Column lineage",
  copy_group: "Copy groups", copy: "Copies", member_group: "Member groups", member: "Members", process_group: "Process groups",
  process: "Processes",
};
const MODEL_WORDS: Record<string, string> = {
  entity: "entities", attribute: "attributes", entity_source: "entity sources", attribute_source: "attribute sources", link: "links",
  object_mapping: "mappings", attribute_mapping: "mapping lines", code: "SQL files", code_system: "SQL file systems",
  validation_group: "validation groups", validation_check: "validation checks",
};
export function partName(part: string) {
  const m = /^(operational|dimensional)_(.+)$/.exec(part);
  if (m) return `${m[1] === "operational" ? "Silver" : "Gold"} ${MODEL_WORDS[m[2]] ?? m[2].replaceAll("_", " ")}`;
  return PART_WORDS[part] ?? part.replaceAll("_", " ");
}

// SQL as an editor shows it (Nov 29, Maaz): line numbers, keywords, strings, comments, numbers and :placeholders in
// colour, and a Copy button. A small tokenizer here, no library.
const SQL_TOKENS = new RegExp([
  "(--[^\\n]*|/\\*[\\s\\S]*?\\*/)", // comment
  "('(?:[^']|'')*')", // string
  "(:\\w+)", // placeholder
  "\\b(\\d+(?:\\.\\d+)?)\\b", // number
  "\\b(SELECT|FROM|WHERE|AND|OR|NOT|AS|ON|JOIN|LEFT|RIGHT|INNER|OUTER|FULL|CROSS|USING|CASE|WHEN|THEN|ELSE|END|CAST|IN|IS|NULL|" +
    "LIKE|BETWEEN|EXISTS|WITH|UNION|ALL|DISTINCT|GROUP|BY|ORDER|HAVING|QUALIFY|OVER|PARTITION|LIMIT|ASC|DESC|CREATE|" +
    "REPLACE|TEMPORARY|VIEW|TABLE|TRUE|FALSE|INT|BIGINT|STRING|DATE|TIMESTAMP|BOOLEAN|DECIMAL|DOUBLE)\\b", // keyword
].join("|"), "gi");
const SQL_KINDS = ["comment", "string", "placeholder", "number", "keyword"];

export function sqlLines(sql: string) {
  const lines: [string, string][][] = [[]];
  const add = (kind: string, text: string) => text.split("\n").forEach((part, i) => {
    if (i > 0) lines.push([]);
    if (part) lines[lines.length - 1].push([kind, part]);
  });
  let at = 0;
  for (const m of sql.matchAll(SQL_TOKENS)) {
    add("", sql.slice(at, m.index));
    add(SQL_KINDS[m.slice(1).findIndex((g) => g !== undefined)], m[0]);
    at = m.index + m[0].length;
  }
  add("", sql.slice(at));
  return lines;
}

export function SqlView({ title, note, sql }: { title: string; note?: string; sql: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(sql).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  return (
    <section className="workspace-sql atlas-sql">
      <header>
        <h2>{title}</h2>
        <span>{note}</span>
        <button className="text-action" type="button" onClick={copy}>{copied ? "Copied" : "Copy SQL"}</button>
      </header>
      <pre className="sql-view"><code>
        {sqlLines(sql.trimEnd()).map((line, i) => (
          <span key={i} className="sql-line">{line.map(([kind, text], j) => kind ? <span key={j} className={`sql-${kind}`}>{text}</span> : text)}{"\n"}</span>
        ))}
      </code></pre>
    </section>
  );
}
