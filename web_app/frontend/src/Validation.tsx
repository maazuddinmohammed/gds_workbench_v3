// The Validation page, a group's page and a check's page, as the prototype draws them (v2's Validation page): the
// Silver and Gold switch, the validation groups (one per entity and system), then a group's checks, then one check
// with its query and the result it must give.

import { useState } from "react";
import type { Ctx } from "./App";
import { useRecords } from "./Records";
import type { Row } from "./Records";
import { LayerSwitch } from "./Mapping";
import {
  Check, CheckAll, EditDialog, FilterClear, FilterSelect, FilterToggle, Ledger, LockNote, lockWord, onOff, QuickButton, QuickView, QvDef,
  QvFacts, QvList, SelectionBar, toggled,
} from "./proto";
import type { Bar, ViewProps } from "./StepPage";
import { Badge, newest, whyNoChange } from "./ui";

type M = "operational" | "dimensional";
const NAME = { operational: "Silver", dimensional: "Gold" };
const ent = (m: M, r: Row) => `${r[`${m}_entity_schema_name`]}.${r[`${m}_entity_name`]}`;
const groupKey = (m: M, r: Row) => `${ent(m, r)}|${r.system_code}`;
const checkKey = (m: M, r: Row) => `${groupKey(m, r)}|${r[`${m}_validation_check_name`]}`;
const words = (v: unknown) => String(v ?? "").replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
const OPERATOR: Record<string, string> = { equal: "is", not_equal: "is not", greater_than: "is more than", less_than: "is less than",
  greater_than_or_equal: "is at least", less_than_or_equal: "is at most" };
const passes = (c: Row) => `Query A ${OPERATOR[String(c.validation_comparison_operator)] ?? String(c.validation_comparison_operator)} ${
  c.validation_comparison_query_sql ? "the value of Query B" : JSON.stringify(c.validation_comparison_value)}`;
const Sev = ({ c }: { c: Row }) => <Badge kind={c.validation_severity === "blocking" ? "danger" : "warning"}>{words(c.validation_severity)}</Badge>;

function Header({ ctx, m, setLayer, back, children }: { ctx: Ctx; m: M; setLayer: (m: M) => void; back?: React.ReactNode; children: React.ReactNode }) {
  return (
    <header className="workflow-commandbar validation-commandbar project-section-toolbar">
      <div className="workflow-command-context validation-command-context">
        <h1 className="project-section-title sr-only">Validation</h1>
        <LayerSwitch m={m} onChange={setLayer} />{back}<LockNote ctx={ctx} />
      </div>
      <div className="workflow-command-actions">{children}</div>
    </header>
  );
}

export function ValidationView({ ctx, detail, version, layer: m, setLayer, bar }: ViewProps) {
  const groups = useRecords(ctx, `${m}_validation_group`, version);
  const checks = useRecords(ctx, `${m}_validation_check`, version);
  const mappings = useRecords(ctx, `${m}_object_mapping`, version);
  const lines = useRecords(ctx, `${m}_attribute_mapping`, version);
  // Stale: the mapping the checks were written from changed after them.
  const stale = (g: Row) => newest([...mappings, ...lines].filter((x) => groupKey(m, x) === groupKey(m, g))) > newest([g, ...checksOf(g)]);
  const [filters, setFilters] = useState(false);
  const [f, setF] = useState({ system: "", status: "", lock: "" });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [quick, setQuick] = useState<string | null>(null);
  const checksOf = (g: Row) => checks.filter((c) => groupKey(m, c) === groupKey(m, g));
  if (detail) {
    const [entity, system, name] = detail.split("|");
    const g = groups.find((x) => groupKey(m, x) === `${entity}|${system}`);
    if (!g) return null;
    const c = name !== undefined ? checksOf(g).find((x) => x[`${m}_validation_check_name`] === name) : undefined;
    return c ? <CheckPage ctx={ctx} m={m} setLayer={setLayer} group={g} check={c} bar={bar} />
      : <GroupPage ctx={ctx} m={m} setLayer={setLayer} group={g} checks={checksOf(g)} bar={bar} />;
  }
  const systems = [...new Set(groups.map((g) => String(g.system_code)))].sort();
  const list = groups.filter((g) => (!f.system || g.system_code === f.system) && (!f.status || onOff(g.is_active) === f.status) && (!f.lock || lockWord(g.is_locked) === f.lock));
  const q = groups.find((g) => groupKey(m, g) === quick);
  return (
    <div className="mapping-workspace validation-workspace workflow-command-center">
      <Header ctx={ctx} m={m} setLayer={setLayer}>
        <FilterToggle open={filters} onClick={() => setFilters(!filters)} />
        {bar.activity}{bar.refresh}{bar.run}
      </Header>
      {bar.drafts}
      <SelectionBar ctx={ctx} part={`${m}_validation_group`} rows={groups.filter((g) => picked.has(groupKey(m, g)))} title={`${NAME[m]} validation groups`} />
      <div className="workflow-filter-panel" hidden={!filters}>
        <form className="workflow-filterbar validation-filterbar" onSubmit={(e) => e.preventDefault()}>
          <FilterSelect label="System" value={f.system} options={[["", "All systems"], ...systems.map((s): [string, string] => [s, s])]} onChange={(system) => setF({ ...f, system })} />
          <FilterSelect label="Status" value={f.status} options={[["", "All statuses"], ["Active", "Active"], ["Inactive", "Inactive"]]} onChange={(status) => setF({ ...f, status })} />
          <FilterSelect label="Lock" value={f.lock} options={[["", "All lock states"], ["Locked", "Locked"], ["Open", "Open"]]} onChange={(lock) => setF({ ...f, lock })} />
          <FilterClear onClear={() => setF({ system: "", status: "", lock: "" })} />
        </form>
      </div>
      <section className="workflow-surface validation-surface">
        <header className="validation-ledger-heading"><div><h2>Validation groups</h2></div><span>{list.length} groups · {list.reduce((n, g) => n + checksOf(g).length, 0)} checks</span></header>
        <Ledger cols={9} scroll="table-scroll ledger-grid atlas-validation" empty="No validation group yet."
                head={<>
                  <th className="validation-selection-column"><CheckAll keys={list.map((g) => groupKey(m, g))} picked={picked} onSet={setPicked} /></th>
                  <th className="validation-system-column">System</th><th className="validation-name-column">Group</th>
                  <th className="validation-description-column">What it tests</th><th className="validation-count-column">Checks</th>
                  <th>Definition</th><th>Status</th><th>Lock</th><th>Actions</th>
                </>}>
          {list.map((g) => (
            <tr key={groupKey(m, g)}>
              <td className="validation-selection-column"><Check on={picked.has(groupKey(m, g))} onChange={() => setPicked(toggled(picked, groupKey(m, g)))} /></td>
              <td>{String(g.system_code)}</td>
              <td><a className="text-action" href={`#/step/validation/${encodeURIComponent(groupKey(m, g))}`}><strong>{String(g[`${m}_entity_name`])}</strong></a></td>
              <td className="validation-description-column">{String(g[`${m}_validation_group_description`] ?? "")}</td>
              <td>{checksOf(g).length}</td>
              <td>{stale(g) ? <Badge kind="stale">Stale</Badge> : <Badge kind="success">Current</Badge>}</td>
              <td>{onOff(g.is_active)}</td>
              <td>{lockWord(g.is_locked)}</td>
              <td><QuickButton open={quick === groupKey(m, g)} label={String(g[`${m}_entity_name`])} onClick={() => setQuick(quick === groupKey(m, g) ? null : groupKey(m, g))} /></td>
            </tr>
          ))}
        </Ledger>
      </section>
      {q && (
        <QuickView title={String(q[`${m}_entity_name`])} sub={`${q.system_code} · ${NAME[m]} validation`} href={`#/step/validation/${encodeURIComponent(groupKey(m, q))}`} onClose={() => setQuick(null)}>
          <QvDef text={q[`${m}_validation_group_description`]} />
          <QvFacts pairs={[["Checks", checksOf(q).length], ["Status", onOff(q.is_active)], ["Lock", lockWord(q.is_locked)]]} />
          <QvList title="Checks" count={checksOf(q).length} head={["Check", "Severity"]}
                  rows={checksOf(q).map((c) => [String(c[`${m}_validation_check_name`]), words(c.validation_severity)])} />
        </QuickView>
      )}
    </div>
  );
}

const checkFields = (m: M) => [
  { name: `${m}_validation_check_name`, label: "Check name", type: "text" as const, required: true },
  { name: `${m}_validation_check_description`, label: "What it tests", type: "area" as const },
  { name: "validation_category_code", label: "Category", type: "select" as const,
    options: ["completeness", "referential", "transformation", "business_rule", "reconciliation"] }, // the list in core/rules.py
  { name: "validation_severity", label: "Severity", type: "select" as const, options: ["blocking", "warning", "informational"] },
  { name: "validation_query_sql", label: "Query A · gives one number", type: "code" as const, required: true },
];

function GroupPage({ ctx, m, setLayer, group: g, checks, bar }: { ctx: Ctx; m: M; setLayer: (m: M) => void; group: Row; checks: Row[]; bar: Bar }) {
  const [adding, setAdding] = useState(false);
  const [quick, setQuick] = useState<string | null>(null);
  const why = g.is_locked ? "This group is locked. Unlock it first." : whyNoChange(ctx);
  const q = checks.find((c) => checkKey(m, c) === quick);
  return (
    <div className="mapping-workspace validation-workspace workflow-command-center">
      <Header ctx={ctx} m={m} setLayer={setLayer} back={<a href="#/step/validation" className="text-action">← Back to groups</a>}>
        <span className="workflow-activity-slot" />{bar.refresh}
        <button className="button button-primary button-small" type="button" disabled={!!why} title={why} onClick={() => setAdding(true)}>Add check</button>
      </Header>
      <section className="workflow-surface validation-surface">
        <header className="validation-ledger-heading"><div><h2>{String(g[`${m}_entity_name`])} · {String(g.system_code)}</h2></div><span>{checks.length} checks</span></header>
        <p className="validation-description">{String(g[`${m}_validation_group_description`] ?? "")}</p>
        <Ledger cols={8} scroll="table-scroll ledger-grid atlas-validation"
                head={<><th>Check</th><th>What it tests</th><th>Category</th><th>Severity</th><th>Passes when</th><th>Status</th><th>Lock</th><th>Actions</th></>}>
          {checks.map((c) => (
            <tr key={checkKey(m, c)}>
              <td><a className="text-action" href={`#/step/validation/${encodeURIComponent(checkKey(m, c))}`}><strong>{String(c[`${m}_validation_check_name`])}</strong></a></td>
              <td className="validation-description-column">{String(c[`${m}_validation_check_description`] ?? "")}</td>
              <td>{words(c.validation_category_code)}</td>
              <td><Sev c={c} /></td>
              <td className="validation-assertion-column">{passes(c)}</td>
              <td>{onOff(c.is_active)}</td><td>{lockWord(c.is_locked)}</td>
              <td><QuickButton open={quick === checkKey(m, c)} label={String(c[`${m}_validation_check_name`])} onClick={() => setQuick(quick === checkKey(m, c) ? null : checkKey(m, c))} /></td>
            </tr>
          ))}
        </Ledger>
        <details className="validation-context-details" open>
          <summary>Group details</summary>
          <dl className="validation-context-facts">
            <div><dt>System</dt><dd>{String(g.system_code)}</dd></div><div><dt>Entity</dt><dd>{ent(m, g)}</dd></div><div><dt>Layer</dt><dd>{NAME[m]}</dd></div>
            <div><dt>Status</dt><dd>{onOff(g.is_active)}</dd></div><div><dt>Lock</dt><dd>{lockWord(g.is_locked)}</dd></div>
          </dl>
        </details>
      </section>
      {q && (
        <QuickView title={String(q[`${m}_validation_check_name`])} sub={String(g[`${m}_entity_name`])} href={`#/step/validation/${encodeURIComponent(checkKey(m, q))}`} onClose={() => setQuick(null)}>
          <QvDef text={q[`${m}_validation_check_description`]} />
          <QvFacts pairs={[["Category", words(q.validation_category_code)], ["Severity", words(q.validation_severity)], ["Passes when", passes(q)], ["Lock", lockWord(q.is_locked)]]} />
        </QuickView>
      )}
      {adding && (
        <EditDialog ctx={ctx} small={`${NAME[m]} validation · ${g[`${m}_entity_name`]} · ${g.system_code}`} title="Add check" part={`${m}_validation_check`}
                    hint="A check counts the rows that break it: it passes when Query A gives 0."
                    record={{ [`${m}_entity_schema_name`]: g[`${m}_entity_schema_name`], [`${m}_entity_name`]: g[`${m}_entity_name`], system_code: g.system_code,
                      validation_category_code: "completeness", validation_severity: "blocking", validation_result_data_type: "integer",
                      validation_comparison_operator: "equal", validation_comparison_value_type: "literal", validation_comparison_value: 0, is_locked: false, is_active: true }}
                    fields={checkFields(m)} draftTitle={`Add check to ${g[`${m}_entity_name`]} · ${g.system_code}`} onClose={() => setAdding(false)} />
      )}
    </div>
  );
}

function CheckPage({ ctx, m, setLayer, group: g, check: c, bar }: { ctx: Ctx; m: M; setLayer: (m: M) => void; group: Row; check: Row; bar: Bar }) {
  const [editing, setEditing] = useState(false);
  const why = g.is_locked || c.is_locked ? "This check is locked. Unlock it first." : whyNoChange(ctx);
  return (
    <div className="mapping-workspace validation-workspace workflow-command-center">
      <Header ctx={ctx} m={m} setLayer={setLayer} back={<a href={`#/step/validation/${encodeURIComponent(groupKey(m, g))}`} className="text-action">← Back to checks</a>}>
        <span className="workflow-activity-slot" />{bar.refresh}
        <button className="button button-secondary button-small" type="button" disabled={!!why} title={why} onClick={() => setEditing(true)}>Edit check</button>
      </Header>
      <section className="workflow-surface validation-surface">
        <header className="validation-ledger-heading"><div><h2>{String(c[`${m}_validation_check_name`])}</h2></div></header>
        <section className="validation-check-detail">
          <section className="validation-purpose"><p>{String(c[`${m}_validation_check_description`] ?? "")}</p></section>
          <dl className="validation-criteria">
            <div><dt>Passes when</dt><dd>{passes(c)}.</dd></div>
            <div><dt>Fails when</dt><dd>Query A gives anything else, or cannot run.</dd></div>
            <div><dt>Expected shape</dt><dd>One row and one {String(c.validation_result_data_type ?? "")} from Query A.</dd></div>
          </dl>
          <div className="validation-query-grid">
            <section className="workspace-sql"><header><h3>Query A</h3><span>Measured value</span></header><pre><code>{String(c.validation_query_sql ?? "")}</code></pre></section>
            {!!c.validation_comparison_query_sql && (
              <section className="workspace-sql"><header><h3>Query B</h3><span>Value to compare with</span></header><pre><code>{String(c.validation_comparison_query_sql)}</code></pre></section>
            )}
          </div>
          <details className="validation-context-details" open>
            <summary>Check details</summary>
            <dl className="validation-context-facts">
              <div><dt>System</dt><dd>{String(g.system_code)}</dd></div><div><dt>Group</dt><dd>{String(g[`${m}_entity_name`])}</dd></div>
              <div><dt>Category</dt><dd>{words(c.validation_category_code)}</dd></div><div><dt>Severity</dt><dd><Sev c={c} /></dd></div>
              <div><dt>Status</dt><dd>{onOff(c.is_active)}</dd></div><div><dt>Lock</dt><dd>{lockWord(c.is_locked)}</dd></div>
            </dl>
          </details>
        </section>
      </section>
      {editing && (
        <EditDialog ctx={ctx} small={`${NAME[m]} validation · ${g[`${m}_entity_name`]} · ${g.system_code}`} title="Edit check" part={`${m}_validation_check`}
                    record={c} fields={checkFields(m).filter((f) => f.name !== `${m}_validation_check_name`)}
                    draftTitle={`Edit check ${c[`${m}_validation_check_name`]}`} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}
