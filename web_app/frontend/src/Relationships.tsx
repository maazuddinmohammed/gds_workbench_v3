// The Relationships page, as the prototype draws it (v2's Analysis page): every relationship between two source
// columns, with its kind, cardinality and how well the values match, picked for the bulk bar.

import { useState } from "react";
import { useRecords, useScope } from "./Records";
import type { Row } from "./Records";
import { Check, CheckAll, Commandbar, FilterClear, FilterSelect, FilterToggle, Ledger, lockWord, onOff, SelectionBar, toggled } from "./proto";
import type { ViewProps } from "./StepPage";
import { num } from "./ui";

const key = (r: Row) => `${r.from_object_schema}.${r.from_object_name}.${r.from_attribute_name}>${r.to_object_schema}.${r.to_object_name}.${r.to_attribute_name}`;
const words = (v: unknown) => String(v ?? "").replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
const count = (v: unknown) => (v === null || v === undefined ? "—" : num(Number(v)));
const share = (part: unknown, whole: unknown) =>
  part === null || part === undefined || !whole ? "—" : `${(Math.round((Number(part) / Number(whole)) * 10000) / 100).toFixed(2)}%`;

export function RelationshipsView({ ctx, version, bar }: ViewProps) {
  const links = useRecords(ctx, "analysis_result", version);
  const scope = useScope(ctx, version);
  const [filters, setFilters] = useState(false);
  const [f, setF] = useState({ table: "", lock: "", inactive: false });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const list = links.filter((r) => (f.inactive || r.is_active)
    && (!f.table || r.from_object_name === f.table || r.to_object_name === f.table) && (!f.lock || lockWord(r.is_locked) === f.lock));
  const A = (v: React.ReactNode) => <td className="analysis-number">{v}</td>;
  return (
    <div className="analysis-page workflow-command-center">
      <Commandbar title="Relationships" context={<span>{list.length} relationships between source columns</span>}>
        <FilterToggle open={filters} onClick={() => setFilters(!filters)} />
        {bar.activity}{bar.refresh}{bar.run}
      </Commandbar>
      {bar.drafts}
      <SelectionBar ctx={ctx} part="analysis_result" rows={links.filter((r) => picked.has(key(r)))} title="relationships" />
      <section className="workflow-surface">
        <div className="workflow-filter-panel" hidden={!filters}>
          <form className="workflow-filterbar analysis-filterbar" onSubmit={(e) => e.preventDefault()}>
            <FilterSelect label="Table" value={f.table} options={[["", "All tables"], ...scope.map((t): [string, string] => [t.object_name, t.object_name])]}
                          onChange={(table) => setF({ ...f, table })} />
            <FilterSelect label="Lock" value={f.lock} options={[["", "All"], ["Locked", "Locked"], ["Open", "Open"]]} onChange={(lock) => setF({ ...f, lock })} />
            <label className="inline-checkbox">
              <input type="checkbox" checked={f.inactive} onChange={(e) => setF({ ...f, inactive: e.target.checked })} /><span>Show inactive</span>
            </label>
            <FilterClear onClear={() => setF({ table: "", lock: "", inactive: false })} />
          </form>
        </div>
        <Ledger cols={17} scroll="workflow-table-scroll table-scroll analysis-results-scroll ledger-grid" label="Relationships" empty="No relationships yet. Run Relationships to find them."
                head={<>
                  <th><CheckAll keys={list.map(key)} picked={picked} onSet={setPicked} /></th>
                  <th>From schema (A)</th><th>From table (A)</th><th>From column (A)</th><th>To schema (B)</th><th>To table (B)</th><th>To column (B)</th>
                  <th>Relationship</th><th>Cardinality</th>
                  {["A count", "B count", "A → B misses", "B → A misses", "A → B miss %", "B → A miss %"].map((h) => <th key={h} className="analysis-number">{h}</th>)}
                  <th>Status</th><th>Lock</th>
                </>}>
          {list.map((r) => (
            <tr key={key(r)}>
              <td><Check on={picked.has(key(r))} onChange={() => setPicked(toggled(picked, key(r)))} /></td>
              <td>{String(r.from_object_schema)}</td><td><strong>{String(r.from_object_name)}</strong></td><td>{String(r.from_attribute_name)}</td>
              <td>{String(r.to_object_schema)}</td><td><strong>{String(r.to_object_name)}</strong></td><td>{String(r.to_attribute_name)}</td>
              <td>{words(r.relationship_kind)}</td><td>{words(r.inferred_cardinality)}</td>
              {A(count(r.validation_source_non_null_count))}{A(count(r.validation_target_non_null_count))}
              {A(count(r.validation_source_missing_target_count))}{A(count(r.validation_unused_target_count))}
              {A(share(r.validation_source_missing_target_count, r.validation_source_non_null_count))}
              {A(share(r.validation_unused_target_count, r.validation_target_non_null_count))}
              <td>{onOff(r.is_active)}</td><td>{lockWord(r.is_locked)}</td>
            </tr>
          ))}
        </Ledger>
      </section>
    </div>
  );
}
