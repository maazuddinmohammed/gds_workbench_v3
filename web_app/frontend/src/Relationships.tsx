// The Relationships page, as the prototype draws it (v2's Analysis page): which column points at which key, with the
// counts that back it. Active and switched-off ones on their own tabs; picked rows can be locked, unlocked, switched
// off or on, each as a draft.

import { ListPage, LockWord, Nil, pl, say, zero } from "./List";
import type { Sheet } from "./List";
import { recordActs } from "./Edit";
import { useRecords, useScope } from "./Records";
import type { Row } from "./Records";
import type { ViewProps } from "./StepPage";
import { num } from "./ui";

const key = (r: Row) => `${r.from_object_schema}.${r.from_object_name}.${r.from_attribute_name}>${r.to_object_schema}.${r.to_object_name}.${r.to_attribute_name}`;
const count = (v: unknown) => (v == null ? <Nil /> : num(Number(v)));
const misses = (v: unknown) => (v == null ? <Nil /> : zero(Number(v)));
const miss = (m: unknown, n: unknown) => (m == null || !n ? <Nil /> : `${Math.round((10000 * Number(m)) / Number(n)) / 100}%`);

export function RelationshipsView({ ctx, version, bar }: ViewProps) {
  const links = useRecords(ctx, "analysis_result", version);
  const scope = useScope(ctx, version);
  const sheet = (title: string, on: boolean): Sheet<Row> => ({
    title, one: "relationship", many: "relationships", rows: links.filter((r) => (r.is_active !== false) === on), id: key, nameKey: "from_object_name", x: true,
    find: (r) => `${r.from_object_name} ${r.from_attribute_name} ${r.to_object_name} ${r.to_attribute_name}`,
    cols: [
      { key: "from_object_schema", label: "From schema (A)", mono: true, dim: true },
      { key: "from_object_name", label: "From table (A)", mono: true },
      { key: "from_attribute_name", label: "From column (A)", mono: true },
      { key: "to_object_schema", label: "To schema (B)", mono: true, dim: true },
      { key: "to_object_name", label: "To table (B)", mono: true },
      { key: "to_attribute_name", label: "To column (B)", mono: true },
      { key: "relationship_kind", label: "Relationship", show: (r) => say(r.relationship_kind) },
      { key: "inferred_cardinality", label: "Cardinality", show: (r) => say(r.inferred_cardinality) },
      { key: "validation_source_non_null_count", label: "A count", num: true, show: (r) => count(r.validation_source_non_null_count) },
      { key: "validation_target_non_null_count", label: "B count", num: true, show: (r) => count(r.validation_target_non_null_count) },
      { key: "validation_source_missing_target_count", label: "A → B misses", num: true, show: (r) => misses(r.validation_source_missing_target_count) },
      { key: "validation_unused_target_count", label: "B → A misses", num: true, show: (r) => misses(r.validation_unused_target_count) },
      { key: "ab", label: "A → B miss %", num: true, show: (r) => miss(r.validation_source_missing_target_count, r.validation_source_non_null_count) },
      { key: "ba", label: "B → A miss %", num: true, show: (r) => miss(r.validation_unused_target_count, r.validation_target_non_null_count) },
      { key: "is_locked", label: "Lock", show: (r) => <LockWord on={r.is_locked} /> },
    ],
    filters: [
      { key: "table", label: "Table", all: "All tables", options: scope.map((t) => [t.object_name, t.object_name]), test: (r, v) => r.from_object_name === v || r.to_object_name === v },
      { key: "relationship_kind", label: "Relationship", all: "All kinds", options: [...new Set(links.map((r) => String(r.relationship_kind)))].map((k) => [k, say(k)]) },
      { key: "is_locked", label: "Lock", all: "All lock states", options: [["true", "Locked"], ["false", "Open"]] },
    ],
    none: on ? "No relationships yet. Run Relationships to find them." : "No relationship was switched off.",
    pick: recordActs(ctx, "analysis_result", (n) => pl(n, "relationship"), ["lock", "unlock", on ? "off" : "on"]),
  });
  return <ListPage title="Relationships" refresh={bar.refresh} actions={<>{bar.activity}{bar.run}</>} banner={bar.drafts} tabs={{ on: sheet("Active", true), off: sheet("Inactive", false) }} />;
}
