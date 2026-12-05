// The Silver code and Gold code pages and an SQL file's page, as the prototype draws them: the entities with an applied
// mapping, each with its source systems and SQL file, or the SQL files themselves with a quick view; then one file's
// stored SQL and the mappings it was written from. A file is Stale when its entity's mapping changed after it.

import { useState } from "react";
import type { Ctx } from "./App";
import { EditDialog, lockedWhy } from "./Edit";
import { Icon } from "./icons";
import { Back, Head, ListPage, Nil, pl, Props, Sec, SqlBlock, Table, Tag } from "./List";
import type { Sheet } from "./List";
import { useRecords } from "./Records";
import type { Row } from "./Records";
import type { Bar, ViewProps } from "./StepPage";
import { latest, newest, num, stepOf, whyNoChange } from "./ui";

type M = "operational" | "dimensional";
const NAME = { operational: "Silver", dimensional: "Gold" };
const ent = (m: M, r: Row) => `${r[`${m}_entity_schema_name`]}.${r[`${m}_entity_name`]}`;
const fileKey = (m: M, f: Row) => `${ent(m, f)}|${f[`${m}_file_name`]}`;
const fileHref = (m: M, f: Row) => `#/step/${stepOf(m, "code")}/${encodeURIComponent(fileKey(m, f))}`;
const StateTag = ({ file, stale }: { file?: Row; stale?: boolean }) => (!file ? <Tag cls="off">No file</Tag> : stale ? <Tag cls="warn">Stale</Tag> : <Tag cls="ok">Current</Tag>);
type Target = { key: string; schema: string; name: string; maps: Row[]; file?: Row };

export function CodeView({ ctx, detail, version, layer: m, bar }: ViewProps) {
  const entities = useRecords(ctx, `${m}_entity`, version);
  const mappings = useRecords(ctx, `${m}_object_mapping`, version).filter((x) => x.is_active);
  const lines = useRecords(ctx, `${m}_attribute_mapping`, version);
  const files = useRecords(ctx, `${m}_code`, version).filter((f) => f.is_active);
  const fileSystems = useRecords(ctx, `${m}_code_system`, version).filter((s) => s.is_active);
  const N = NAME[m];
  const mapsOf = (key: string) => mappings.filter((x) => ent(m, x) === key);
  const systemsOf = (f: Row) => fileSystems.filter((s) => fileKey(m, s) === fileKey(m, f)).map((s) => String(s.system_code));
  const size = (f: Row) => `${num(String(f[`${m}_code_text`] ?? "").length)} bytes`;
  const stale = (f: Row) => newest([...mapsOf(ent(m, f)), ...lines.filter((l) => ent(m, l) === ent(m, f))]) > newest([f]);
  const order = (key: string) => Number(entities.find((e) => ent(m, e) === key)?.[`${m}_entity_dependency_order`] ?? 1e9);
  const file = detail ? files.find((f) => fileKey(m, f) === detail) : undefined;
  function copyAll() {
    navigator.clipboard?.writeText(files.map((f) => String(f[`${m}_code_text`])).join("\n\n")).catch(() => {});
    ctx.tell(`Copied the SQL of ${pl(files.length, "file")}.`);
  }
  const targets: Target[] = [...new Set(mappings.map((x) => ent(m, x)))].sort((a, b) => order(a) - order(b) || a.localeCompare(b)).map((key) => {
    const dot = key.indexOf(".");
    return { key, schema: key.slice(0, dot), name: key.slice(dot + 1), maps: mapsOf(key), file: files.find((f) => ent(m, f) === key) };
  });
  const entitySheet: Sheet<Target> = {
    title: "Entities", one: "entity", many: "entities", rows: targets, id: (r) => r.key, nameKey: "name", find: (r) => r.name,
    link: (r) => r.file && fileHref(m, r.file), none: `No ${N} mapping is applied yet.`,
    cols: [
      { key: "schema", label: "Schema", mono: true, dim: true, pri: 2 },
      { key: "name", label: "Entity name", mono: true },
      { key: "sys", label: "Source systems", show: (r) => r.maps.map((x) => x.system_code).join(", ") },
      { key: "maps", label: "Mappings", num: true, show: (r) => num(r.maps.length) },
      { key: "fname", label: "SQL file", mono: true, pri: 2, show: (r) => (r.file ? String(r.file[`${m}_file_name`]) : <Nil />) },
      { key: "state", label: "File", show: (r) => <StateTag file={r.file} stale={r.file && stale(r.file)} /> },
    ],
    filters: [{ key: "file", label: "File", all: "All files", options: [["written", "Written"], ["none", "No file"]], test: (r, v) => !!r.file === (v === "written") }],
  };
  const fileSheet: Sheet<Row> = {
    title: "SQL files", one: "SQL file", many: "SQL files", rows: files, id: (f) => fileKey(m, f), nameKey: `${m}_file_name`, none: "No SQL file yet.",
    find: (f) => `${f[`${m}_file_name`]} ${ent(m, f)}`,
    cols: [
      { key: `${m}_file_name`, label: "File", mono: true },
      { key: `${m}_entity_name`, label: "Entity", mono: true, pri: 2 },
      { key: "systems", label: "Source systems", show: (f) => systemsOf(f).join(", ") },
      { key: "state", label: "State", show: (f) => <StateTag file={f} stale={stale(f)} /> },
      { key: "updated_time", label: "Written", dim: true, pri: 2, show: (f) => latest([f]) },
      { key: "size", label: "Size", num: true, pri: 3, show: size },
    ],
    quick: {
      where: (f) => `${N} code · ${ent(m, f)}`, name: (f) => String(f[`${m}_file_name`]), mono: true, sub: (f) => <StateTag file={f} stale={stale(f)} />,
      body: (f) => (
        <div className="qvb">
          <Props pairs={[["Source systems", systemsOf(f).join(", ")], ["Mappings", mapsOf(ent(m, f)).length], ["Written", latest([f])], ["Size", size(f)]]} />
          <h3>SQL<small>first lines</small></h3>
          <SqlBlock sql={String(f[`${m}_code_text`] ?? "").split("\n").slice(0, 6).join("\n")} />
        </div>
      ),
      open: (f) => fileHref(m, f),
    },
  };
  return (
    <>
      <div hidden={!!file}>
        <ListPage title={`${N} code`} refresh={bar.refresh} banner={bar.drafts} tabs={{ entities: entitySheet, files: fileSheet }}
                  actions={<>{bar.activity}<button className="btn2" type="button" disabled={!files.length} onClick={copyAll}><Icon name="copy" /><span>Copy all SQL</span></button>{bar.run}</>} />
      </div>
      {file && <CodeFile ctx={ctx} m={m} file={file} mappings={mapsOf(ent(m, file))} order={order(ent(m, file))} stale={stale(file)} bar={bar} />}
    </>
  );
}

function CodeFile({ ctx, m, file: f, mappings, order, stale, bar }: { ctx: Ctx; m: M; file: Row; mappings: Row[]; order: number; stale: boolean; bar: Bar }) {
  const [editing, setEditing] = useState(false);
  const N = NAME[m];
  const name = String(f[`${m}_file_name`]);
  const sql = String(f[`${m}_code_text`] ?? "");
  const why = lockedWhy(ctx, f);
  function copy() {
    navigator.clipboard?.writeText(sql).catch(() => {});
    ctx.tell(`Copied the SQL of ${name}.`);
  }
  return (
    <div className="doc full">
      <Back to={`#/step/${stepOf(m, "code")}`} label={`${N} code`} />
      <Head eyebrow={`${N} code · ${ent(m, f)}`} title={name} tags={<StateTag file={f} stale={stale} />}
            actions={<>
              <button className="btn2" type="button" onClick={copy}><Icon name="copy" /><span>Copy SQL</span></button>
              <button className="btn2" type="button" disabled={!!why} title={why} onClick={() => setEditing(true)}><Icon name="pen" /><span>Edit SQL</span></button>
              <button className="btn" type="button" disabled={!!whyNoChange(ctx)} title={whyNoChange(ctx)} onClick={() => bar.runFor([ent(m, f)])}><Icon name="spark" /><span>Run again</span></button>
            </>} />
      {bar.drafts}
      {stale && <div className="bnr"><i aria-hidden="true" /><p><b>Stale:</b> the mapping of {ent(m, f)} changed after this file was written. Run again to bring the SQL in line.</p></div>}
      <Sec title="SQL" n={`${num(sql.length)} bytes · gives the final data frame`} />
      <SqlBlock sql={sql} label="Stored SQL" />
      <Sec title="Mappings it was written from" n={mappings.length} />
      <Table label="Mappings" rows={mappings} nameKey={`${m}_entity_name`} link={(x) => `#/step/${stepOf(m, "mapping")}/${encodeURIComponent(`${ent(m, x)}|${x.system_code}`)}`} cols={[
        { key: "system_code", label: "Source system" },
        { key: `${m}_entity_schema_name`, label: "Schema", mono: true, dim: true },
        { key: `${m}_entity_name`, label: "Entity", mono: true },
        { key: "order", label: "Load order", num: true, show: () => (order === 1e9 ? <Nil /> : num(order)) },
      ]} />
      {editing && (
        <EditDialog ctx={ctx} eyebrow={`${N} code · ${ent(m, f)}`} title="Edit SQL" part={`${m}_code`} record={f}
                    fields={[{ name: `${m}_code_text`, label: "SQL", type: "code", required: true }]} draftTitle={() => `Edit SQL file ${name}`} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}
