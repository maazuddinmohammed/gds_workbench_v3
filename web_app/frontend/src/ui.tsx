// Small pieces the pages share, in the prototype's markup (its ui.js): a status badge, the banner of a draft that
// waits for review, the refresh button, why a change is not possible now, and how numbers and times are written.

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

export const RefreshButton = ({ onClick }: { onClick: () => void }) => (
  <button className="button button-secondary button-small refresh-button" type="button" aria-label="Refresh" title="Refresh" onClick={onClick}>
    <Icon name="refresh" />
  </button>
);

/** The project's newest draft waiting for review, if any. */
export function useWaitingDraft(ctx: Ctx) {
  const [draft, setDraft] = useState<ChangeSetRow | null>(null);
  useEffect(() => {
    api<ChangeSetRow[]>("GET", `/api/tenants/${ctx.tenant.tenant_id}/change-sets?project_id=${ctx.projectId}&status=draft`)
      .then((list) => setDraft(list[0] ?? null))
      .catch(ctx.showError);
  }, [ctx.projectId, ctx.project?.project_version]);
  return draft;
}

export const DraftBanner = ({ draft }: { draft: ChangeSetRow | null }) =>
  draft && (
    <div className="atlas-banner is-draft">
      <span className="atlas-banner-dot" aria-hidden="true" />
      <p>
        <strong>Change set {draft.project_change_set_id}</strong> “{draft.project_change_set_title}” is waiting for review.
      </p>
      <a href={`#/change-set/${draft.project_change_set_id}`} className="button button-secondary button-small">Review draft</a>
    </div>
  );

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
