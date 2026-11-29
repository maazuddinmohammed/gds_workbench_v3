// The Code page and an SQL file's page, as the prototype draws them (v2's Code generation page): the Silver and Gold
// switch, the target entities with their source systems, mappings and SQL file, or the SQL files themselves; then one
// file's stored SQL, its details and the mappings it was written from.

import { useState } from "react";
import type { Ctx } from "./App";
import { useRecords } from "./Records";
import type { Row } from "./Records";
import { LayerSwitch } from "./Mapping";
import { EditDialog, Facts, FilterClear, FilterInput, FilterSelect, FilterToggle, Ledger, QuickButton, QuickView, QvFacts, Tabs } from "./proto";
import type { ViewProps } from "./StepPage";
import { Badge, brk, latest, newest, whyNoChange } from "./ui";

const State = ({ stale }: { stale: boolean }) => <Badge kind={stale ? "stale" : "success"}>{stale ? "Stale" : "Current"}</Badge>;

type M = "operational" | "dimensional";
const NAME = { operational: "Silver", dimensional: "Gold" };
const DOWN = <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m7 10 5 5 5-5" /></svg>;
const ent = (m: M, r: Row) => `${r[`${m}_entity_schema_name`]}.${r[`${m}_entity_name`]}`;
const fileKey = (m: M, f: Row) => `${ent(m, f)}|${f[`${m}_file_name`]}`;
const copy = (text: string) => navigator.clipboard.writeText(text);

export function CodeView({ ctx, detail, version, layer: m, setLayer, bar }: ViewProps) {
  const entities = useRecords(ctx, `${m}_entity`, version);
  const mappings = useRecords(ctx, `${m}_object_mapping`, version).filter((x) => x.is_active);
  const lines = useRecords(ctx, `${m}_attribute_mapping`, version);
  const files = useRecords(ctx, `${m}_code`, version).filter((f) => f.is_active);
  const fileSystems = useRecords(ctx, `${m}_code_system`, version).filter((s) => s.is_active);
  const [tab, setTab] = useState<"entities" | "files">("entities");
  const [filters, setFilters] = useState(false);
  const [f, setF] = useState({ name: "", file: "" });
  const [quick, setQuick] = useState<string | null>(null);
  const mapsOf = (key: string) => mappings.filter((x) => ent(m, x) === key);
  const filesOf = (key: string) => files.filter((x) => ent(m, x) === key);
  const systemsOf = (file: Row) => fileSystems.filter((s) => fileKey(m, s) === fileKey(m, file)).map((s) => String(s.system_code));
  // Stale: the entity's mapping changed after the file was written.
  const stale = (file: Row) => newest([...mapsOf(ent(m, file)), ...lines.filter((l) => ent(m, l) === ent(m, file))]) > newest([file]);
  if (detail) {
    const file = files.find((x) => fileKey(m, x) === detail);
    return file ? <CodeFile ctx={ctx} m={m} file={file} systems={systemsOf(file)} mappings={mapsOf(ent(m, file))} entities={entities} bar={bar} stale={stale(file)} /> : null;
  }
  const order = new Map(entities.map((e) => [ent(m, e), Number(e[`${m}_entity_dependency_order`] ?? 1e9)]));
  const targets = [...new Set(mappings.map((x) => ent(m, x)))].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0) || a.localeCompare(b))
    .filter((k) => k.toLowerCase().includes(f.name.toLowerCase()) && (!f.file || (f.file === "none") === (filesOf(k).length === 0)));
  const q = files.find((x) => fileKey(m, x) === quick);
  return (
    <div className="mapping-workspace code-generation-workspace workflow-command-center">
      <header className="workflow-commandbar code-generation-commandbar project-section-toolbar">
        <div className="workflow-command-context code-generation-command-context">
          <h1 className="project-section-title sr-only">Code</h1>
          <LayerSwitch m={m} onChange={setLayer} />
          <Tabs items={[["entities", "Entities"], ["files", "SQL files", files.length]]} value={tab} onChange={setTab} />
        </div>
        <div className="workflow-command-actions code-generation-command-actions">
          <FilterToggle open={filters} onClick={() => setFilters(!filters)} />
          {bar.activity}
          <details className="workflow-command-menu">
            <summary className="button button-secondary button-small">More{DOWN}</summary>
            <div className="workflow-command-menu-content">
              <button className="button button-secondary button-small" type="button"
                      onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); copy(files.map((x) => String(x[`${m}_code_text`])).join("\n\n")); }}>
                Copy all SQL
              </button>
            </div>
          </details>
          {bar.refresh}{bar.run}
        </div>
      </header>
      {bar.drafts}
      <section className="workflow-surface code-generation-surface">
        <div className="workflow-filter-panel" hidden={!filters}>
          <form className="workflow-filterbar code-generation-filterbar" onSubmit={(e) => e.preventDefault()}>
            <FilterInput label="Entity name" value={f.name} onChange={(name) => setF({ ...f, name })} />
            <FilterSelect label="File" value={f.file} options={[["", "All"], ["written", "Written"], ["none", "No file"]]} onChange={(file) => setF({ ...f, file })} />
            <FilterClear onClear={() => setF({ name: "", file: "" })} />
          </form>
        </div>
        <header className="code-generation-ledger-heading">
          <div><h2>{tab === "entities" ? "Target entities" : "SQL files"}</h2></div>
          <span>{tab === "entities" ? `${targets.length} entities` : `${files.length} files`}</span>
        </header>
        {tab === "entities" ? (
          <Ledger cols={7} scroll="workflow-table-scroll code-generation-table-scroll ledger-grid" empty={`No ${NAME[m]} mapping is applied yet.`}
                  head={<><th>Schema</th><th>Entity name</th><th>Source systems</th><th>Mappings</th><th>SQL file</th><th>File</th><th>Actions</th></>}>
            {targets.map((k) => {
              const [schema, name] = [k.split(".")[0], k.split(".").slice(1).join(".")];
              const fs = filesOf(k);
              return (
                <tr key={k}>
                  <td>{schema}</td>
                  <td><strong>{brk(name)}</strong></td>
                  <td><span className="code-source-systems"><span className="chip-list">{mapsOf(k).map((x) => <span key={String(x.system_code)}>{String(x.system_code)}</span>)}</span></span></td>
                  <td><span className="code-mapping-count"><strong>{mapsOf(k).length}</strong><span>{mapsOf(k).length === 1 ? "mapping" : "mappings"}</span></span></td>
                  <td>{fs.length ? <span className="code-artifact-cell"><State stale={fs.some(stale)} /><small>{fs.length} {fs.length === 1 ? "file" : "files"} · {latest(fs)}</small></span> : <Badge kind="neutral">No file</Badge>}</td>
                  <td>{fs.length ? fs.map((x) => <a key={fileKey(m, x)} className="code-artifact-links text-action" href={`#/step/code/${encodeURIComponent(fileKey(m, x))}`}>{brk(x[`${m}_file_name`])}</a>)
                    : <span className="unavailable-action">Not written yet</span>}</td>
                  <td><span className="row-actions">
                    {fs[0] && <QuickButton open={quick === fileKey(m, fs[0])} label={String(fs[0][`${m}_file_name`])} onClick={() => setQuick(quick === fileKey(m, fs[0]) ? null : fileKey(m, fs[0]))} />}
                    <button className="generation-text-action text-action" type="button" disabled={!!whyNoChange(ctx)} title={whyNoChange(ctx)} onClick={() => bar.runFor([k])}>
                      {fs.length ? "Run again" : "Run"}
                    </button>
                  </span></td>
                </tr>
              );
            })}
          </Ledger>
        ) : (
          <Ledger cols={6} scroll="workflow-table-scroll code-generation-table-scroll ledger-grid" empty="No SQL file yet."
                  head={<><th>File</th><th>Source systems</th><th>State</th><th>Written</th><th>Size</th><th>Actions</th></>}>
            {files.map((x) => (
              <tr key={fileKey(m, x)}>
                <td><a className="text-action" href={`#/step/code/${encodeURIComponent(fileKey(m, x))}`}><strong>{brk(x[`${m}_file_name`])}</strong></a></td>
                <td>{systemsOf(x).join(", ")}</td>
                <td><State stale={stale(x)} /></td>
                <td>{latest([x])}</td>
                <td>{String(x[`${m}_code_text`] ?? "").length} bytes</td>
                <td><QuickButton open={quick === fileKey(m, x)} label={String(x[`${m}_file_name`])} onClick={() => setQuick(quick === fileKey(m, x) ? null : fileKey(m, x))} /></td>
              </tr>
            ))}
          </Ledger>
        )}
      </section>
      {q && (
        <QuickView title={String(q[`${m}_file_name`])} sub={ent(m, q)} href={`#/step/code/${encodeURIComponent(fileKey(m, q))}`} onClose={() => setQuick(null)}>
          <QvFacts pairs={[["Source systems", systemsOf(q).join(", ")], ["Mappings", mapsOf(ent(m, q)).length], ["Written", latest([q])],
            ["Size", `${String(q[`${m}_code_text`] ?? "").length} bytes`]]} />
          <section><h3>SQL<span>first lines</span></h3><pre className="atlas-quick-code">{String(q[`${m}_code_text`] ?? "").split("\n").slice(0, 6).join("\n")}</pre></section>
        </QuickView>
      )}
    </div>
  );
}

function CodeFile({ ctx, m, file, systems, mappings, entities, bar, stale }: {
  ctx: Ctx; m: M; file: Row; systems: string[]; mappings: Row[]; entities: Row[]; bar: ViewProps["bar"]; stale: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const sql = String(file[`${m}_code_text`] ?? "");
  const why = file.is_locked ? "This file is locked. Unlock it first." : whyNoChange(ctx);
  const order = entities.find((e) => ent(m, e) === ent(m, file))?.[`${m}_entity_dependency_order`];
  return (
    <div className="mapping-workspace code-generation-workspace">
      <article className="workflow-detail-page code-generation-detail-page">
        <header className="workflow-detail-header code-generation-detail-header workspace-entity-heading">
          <div className="workspace-record-heading">
            <a href="#/step/code" className="text-action">← Back to {NAME[m]} Code</a>
            <h1>{String(file[`${m}_file_name`])}</h1>
          </div>
          <div className="code-generation-detail-actions">
            <div className="detail-badge-stack"><State stale={stale} /></div>
            <div>
              <button className="button button-secondary button-small" type="button" onClick={() => copy(sql)}>Copy SQL</button>
              <button className="button button-secondary button-small" type="button" disabled={!!why} title={why} onClick={() => setEditing(true)}>Edit SQL</button>
              <button className="button button-primary button-small" type="button" disabled={!!whyNoChange(ctx)} title={whyNoChange(ctx)} onClick={() => bar.runFor([ent(m, file)])}>Run again</button>
            </div>
          </div>
        </header>
        {stale && <div className="code-mapping-warning"><strong>Stale:</strong> the mapping of {ent(m, file)} changed after this file was written. Run again to bring the SQL in line.</div>}
        <section className="workspace-sql generated-sql-section atlas-sql">
          <header><h2>Stored SQL</h2><span>{sql.length} bytes · gives the final data frame</span></header>
          <pre><code>{sql}</code></pre>
        </section>
        <details className="workspace-detail-disclosure" open>
          <summary><h2>SQL details</h2></summary>
          <Facts pairs={[["Schema", String(file[`${m}_entity_schema_name`])], ["Entity", String(file[`${m}_entity_name`])], ["Source systems", systems.join(", ")],
            ["Layer", NAME[m]], ["Written", latest([file])], ["Placeholders", ":batch_id is replaced by the orchestrator"]]} />
        </details>
        <details className="workspace-detail-disclosure">
          <summary><h2>Mappings it was written from</h2><span>{mappings.length}</span></summary>
          <Ledger cols={5} scroll="table-scroll code-generation-support-scroll ledger-grid" head={<><th>Source system</th><th>Schema</th><th>Entity</th><th>Load order</th><th>Actions</th></>}>
            {mappings.map((x) => (
              <tr key={String(x.system_code)}>
                <td>{String(x.system_code)}</td><td>{String(x[`${m}_entity_schema_name`])}</td><td>{String(x[`${m}_entity_name`])}</td><td>{String(order ?? "—")}</td>
                <td><a className="text-action" href={`#/step/mapping/${encodeURIComponent(`${ent(m, x)}|${x.system_code}`)}`}>Show mapping</a></td>
              </tr>
            ))}
          </Ledger>
        </details>
      </article>
      {editing && (
        <EditDialog ctx={ctx} small={`${NAME[m]} code · ${ent(m, file)}`} title={`Edit ${String(file[`${m}_file_name`])}`} part={`${m}_code`} record={file}
                    hint="The SQL only gives the final rows. Python checks it is read only and keeps every attribute." draftTitle={`Edit ${String(file[`${m}_file_name`])}`}
                    fields={[{ name: `${m}_code_text`, label: "SQL", type: "code" }]} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}
