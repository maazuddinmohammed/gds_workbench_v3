// The Silver validation and Gold validation pages, a group's page and a check's page, as the prototype draws them: the
// validation groups (one per entity and system) with a quick view and the selection bar; a group's checks, which can
// be picked too; then one check with when it passes, its queries and its details. A group is Stale when the mapping
// it was written from changed after it.

import { useState } from "react";
import type { Ctx } from "./App";
import { EditDialog, lockedWhy, recordActs } from "./Edit";
import type { Field } from "./Edit";
import { Icon } from "./icons";
import { ActTag, Back, Clip, Head, Lead, ListPage, LockWord, pl, Props, QvList, QvText, say, Sec, SelBar, SqlBlock, Table, Tag } from "./List";
import type { Sheet } from "./List";
import { useRecords } from "./Records";
import type { Row } from "./Records";
import type { ViewProps } from "./StepPage";
import { newest, num, stepOf, whyNoChange } from "./ui";

type M = "operational" | "dimensional";
const NAME = { operational: "Silver", dimensional: "Gold" };
const ent = (m: M, r: Row) => `${r[`${m}_entity_schema_name`]}.${r[`${m}_entity_name`]}`;
const groupKey = (m: M, r: Row) => `${ent(m, r)}|${r.system_code}`;
const groupHref = (m: M, g: Row, check = "") => `#/step/${stepOf(m, "validation")}/${encodeURIComponent(groupKey(m, g) + (check && `|${check}`))}`;
const OPERATOR: Record<string, string> = { equal: "is", not_equal: "is not", greater_than: "is more than", less_than: "is less than",
  greater_than_or_equal: "is at least", less_than_or_equal: "is at most" };
const passes = (c: Row) => `Query A ${OPERATOR[String(c.validation_comparison_operator)] ?? say(c.validation_comparison_operator).toLowerCase()} ${
  c.validation_comparison_query_sql ? "the value of Query B" : JSON.stringify(c.validation_comparison_value)}`;
const SEV: Record<string, string> = { blocking: "bad", warning: "warn", informational: "off" };
const SevTag = ({ c }: { c: Row }) => <Tag cls={SEV[String(c.validation_severity)] ?? "off"}>{say(c.validation_severity)}</Tag>;
const DefTag = ({ stale }: { stale: boolean }) => (stale ? <Tag cls="warn">Stale</Tag> : <Tag cls="ok">Current</Tag>);

export function ValidationView({ ctx, detail, version, layer: m, bar }: ViewProps) {
  const groups = useRecords(ctx, `${m}_validation_group`, version);
  const checks = useRecords(ctx, `${m}_validation_check`, version);
  const mappings = useRecords(ctx, `${m}_object_mapping`, version);
  const lines = useRecords(ctx, `${m}_attribute_mapping`, version);
  const [adding, setAdding] = useState<Row | null>(null);
  const [editing, setEditing] = useState<Row | null>(null);
  const N = NAME[m];
  const checksOf = (g: Row) => checks.filter((c) => groupKey(m, c) === groupKey(m, g));
  const stale = (g: Row) => newest([...mappings, ...lines].filter((x) => groupKey(m, x) === groupKey(m, g))) > newest([g, ...checksOf(g)]);
  const name = (g: Row) => String(g[`${m}_entity_name`]);
  const [key, system, checkName] = detail?.split("|") ?? [];
  const g = detail ? groups.find((x) => groupKey(m, x) === `${key}|${system}`) : undefined;
  const c = g && checkName !== undefined ? checksOf(g).find((x) => x[`${m}_validation_check_name`] === checkName) : undefined;
  const systems = [...new Set(groups.map((x) => String(x.system_code)))].sort();
  const sheet: Sheet<Row> = {
    title: "Validation groups", one: "group", many: "groups", rows: groups, id: (x) => groupKey(m, x), nameKey: `${m}_entity_name`,
    find: (x) => `${name(x)} ${x.system_code} ${x[`${m}_validation_group_description`] ?? ""}`,
    cols: [
      { key: "system_code", label: "System" },
      { key: `${m}_entity_name`, label: "Group", mono: true },
      { key: `${m}_validation_group_description`, label: "What it tests", pri: 2, show: (x) => <Clip text={x[`${m}_validation_group_description`] as string} /> },
      { key: "n", label: "Checks", num: true, show: (x) => num(checksOf(x).length) },
      { key: "def", label: "Definition", show: (x) => <DefTag stale={stale(x)} /> },
      { key: "is_active", label: "Status", show: (x) => <ActTag on={x.is_active} /> },
      { key: "is_locked", label: "Lock", show: (x) => <LockWord on={x.is_locked} /> },
    ],
    filters: [
      { key: "system_code", label: "System", all: "All systems", options: systems.map((s) => [s, s]) },
      { key: "is_active", label: "Status", all: "All statuses", options: [["true", "Active"], ["false", "Inactive"]] },
      { key: "is_locked", label: "Lock", all: "All lock states", options: [["true", "Locked"], ["false", "Open"]] },
    ],
    none: `No ${N} validation group yet. Run ${N} validation for the entities with a mapping.`,
    pick: recordActs(ctx, `${m}_validation_group`, (n) => pl(n, "validation group")),
    quick: {
      where: (x) => `${N} validation · ${x.system_code}`, name, mono: true, sub: (x) => <><Lead r={x} /><DefTag stale={stale(x)} /></>,
      body: (x) => (
        <div className="qvb">
          <QvText text={x[`${m}_validation_group_description`]} />
          <Props pairs={[["System", String(x.system_code)], ["Checks", checksOf(x).length]]} />
          <QvList title="Checks" n={checksOf(x).length} rows={checksOf(x)}
                  cols={[{ key: `${m}_validation_check_name`, label: "Check", mono: true }, { key: "validation_severity", label: "Severity", show: (k) => <SevTag c={k} /> }]} />
        </div>
      ),
      open: (x) => groupHref(m, x),
    },
  };
  return (
    <>
      <div hidden={!!g}>
        <ListPage title={`${N} validation`} refresh={bar.refresh} banner={bar.drafts} tabs={{ all: sheet }} actions={<>{bar.activity}{bar.run}</>} />
      </div>
      {g && (c ? <CheckPage ctx={ctx} m={m} group={g} check={c} onEdit={() => setEditing(c)} />
        : <GroupPage ctx={ctx} m={m} group={g} checks={checksOf(g)} stale={stale(g)} banner={bar.drafts} onAdd={() => setAdding(g)} />)}
      {adding && (
        <EditDialog ctx={ctx} eyebrow={`${N} validation · ${name(adding)} · ${adding.system_code}`} title="Add check" part={`${m}_validation_check`}
                    record={{ [`${m}_entity_schema_name`]: adding[`${m}_entity_schema_name`], [`${m}_entity_name`]: adding[`${m}_entity_name`], system_code: adding.system_code,
                      validation_category_code: "completeness", validation_severity: "blocking", validation_result_data_type: "integer",
                      validation_comparison_operator: "equal", validation_comparison_value_type: "literal", validation_comparison_value: 0, is_locked: false, is_active: true }}
                    fields={checkFields(m, true)} toRecord={comparison} draftTitle={(r) => `Add check ${r[`${m}_validation_check_name`]}`} onClose={() => setAdding(null)} />
      )}
      {editing && g && (
        <EditDialog ctx={ctx} eyebrow={`${N} validation · ${name(g)} · ${g.system_code}`} title="Edit check" part={`${m}_validation_check`} record={editing}
                    fields={checkFields(m, false)} toRecord={comparison} draftTitle={(r) => `Edit check ${r[`${m}_validation_check_name`]}`} onClose={() => setEditing(null)} />
      )}
    </>
  );
}

// A check's fields, as the prototype's form has them. A check passes when Query A compares to a value, or to Query B's.
const checkFields = (m: M, isNew: boolean): Field[] => [
  { name: `${m}_validation_check_name`, label: "Check name", type: "text", required: true, readOnly: !isNew },
  { name: "validation_category_code", label: "Category", type: "select",
    options: ["completeness", "referential", "transformation", "business_rule", "reconciliation"].map((x) => [x, say(x)]) }, // the list in core/rules.py
  { name: `${m}_validation_check_description`, label: "What it tests", type: "area", wide: true },
  { name: "validation_severity", label: "Severity", type: "select", options: Object.keys(SEV).map((x) => [x, say(x)]) },
  { name: "validation_comparison_operator", label: "Passes when Query A", type: "select", options: Object.entries(OPERATOR) },
  { name: "validation_comparison_value", label: "Value", type: "number", help: "Used when there is no Query B." },
  { name: "validation_query_sql", label: "Query A · gives one number", type: "code", required: true },
  { name: "validation_comparison_query_sql", label: "Query B · optional, the value to compare with", type: "code" },
];
const comparison = (r: Row): Row => (r.validation_comparison_query_sql ? { ...r, validation_comparison_value_type: "query", validation_comparison_value: null }
  : { ...r, validation_comparison_value_type: "literal" });

function GroupPage({ ctx, m, group: g, checks, stale, banner, onAdd }: { ctx: Ctx; m: M; group: Row; checks: Row[]; stale: boolean; banner: React.ReactNode; onAdd: () => void }) {
  const [picks, setPicks] = useState<Set<string>>(new Set());
  const N = NAME[m];
  const title = `${g[`${m}_entity_name`]} · ${g.system_code}`;
  const checkName = (c: Row) => String(c[`${m}_validation_check_name`]);
  const chosen = checks.filter((c) => picks.has(checkName(c)));
  const why = whyNoChange(ctx);
  return (
    <div className="doc full">
      <Back to={`#/step/${stepOf(m, "validation")}`} label={`${N} validation`} />
      <Head eyebrow={`${N} validation · ${g.system_code}`} title={title} tags={<><Lead r={g} /><DefTag stale={stale} /></>}
            actions={<button className="btn" type="button" disabled={!!why} title={why} onClick={onAdd}><Icon name="plus" /><span>Add check</span></button>} />
      {banner}
      {stale && <div className="bnr"><i aria-hidden="true" /><p><b>Stale:</b> the mapping of {title} changed after these checks were written. Run {N} validation again for it.</p></div>}
      <QvText text={g[`${m}_validation_group_description`]} />
      <Sec title="Checks" n={checks.length} />
      {chosen.length > 0 && <SelBar acts={recordActs(ctx, `${m}_validation_check`, (n) => pl(n, "validation check"))} rows={chosen} onClear={() => setPicks(new Set())} />}
      <Table label="Checks" x rows={checks} id={checkName} nameKey={`${m}_validation_check_name`} link={(c) => groupHref(m, g, checkName(c))}
             pick={{ on: picks, of: checks.map(checkName), set: setPicks }} cols={[
               { key: `${m}_validation_check_name`, label: "Check", mono: true },
               { key: `${m}_validation_check_description`, label: "What it tests", wrap: true },
               { key: "validation_category_code", label: "Category", pri: 2, show: (c) => say(c.validation_category_code) },
               { key: "validation_severity", label: "Severity", show: (c) => <SevTag c={c} /> },
               { key: "passes", label: "Passes when", pri: 3, show: passes },
               { key: "is_active", label: "Status", show: (c) => <ActTag on={c.is_active} /> },
               { key: "is_locked", label: "Lock", show: (c) => <LockWord on={c.is_locked} /> },
             ]} />
    </div>
  );
}

function CheckPage({ ctx, m, group: g, check: c, onEdit }: { ctx: Ctx; m: M; group: Row; check: Row; onEdit: () => void }) {
  const N = NAME[m];
  const why = lockedWhy(ctx, c);
  return (
    <div className="doc full">
      <Back to={groupHref(m, g)} label={`${g[`${m}_entity_name`]} · ${g.system_code}`} />
      <Head eyebrow={`${N} validation · ${g[`${m}_entity_name`]} · ${g.system_code}`} title={String(c[`${m}_validation_check_name`])} tags={<><SevTag c={c} /><Lead r={c} /></>}
            actions={<button className="btn2" type="button" disabled={!!why} title={why} onClick={onEdit}><Icon name="pen" /><span>Edit check</span></button>} />
      <QvText text={c[`${m}_validation_check_description`]} />
      <dl className="kv">
        <div><dt>Passes when</dt><dd>{passes(c)}.</dd></div>
        <div><dt>Fails when</dt><dd>Query A gives anything else, or cannot run.</dd></div>
        <div><dt>Expected shape</dt><dd>One row and one {String(c.validation_result_data_type)} from Query A.</dd></div>
      </dl>
      <Sec title="Query A" n="measured value" />
      <SqlBlock sql={String(c.validation_query_sql ?? "")} label="Query A" />
      {!!c.validation_comparison_query_sql && <><Sec title="Query B" n="value to compare with" /><SqlBlock sql={String(c.validation_comparison_query_sql)} label="Query B" /></>}
      <Sec title="Check details" />
      <Props pairs={[["System", String(g.system_code)], ["Group", String(g[`${m}_entity_name`])], ["Category", say(c.validation_category_code)],
        ["Severity", <SevTag c={c} />], ["Status", <ActTag on={c.is_active} />], ["Lock", <LockWord on={c.is_locked} />]]} />
    </div>
  );
}
