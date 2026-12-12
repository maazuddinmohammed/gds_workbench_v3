// GDS workbooks on Catalog (design/shared/gds-workbook.md), as the prototype draws them: the Export and Import menus on
// the page header, the Export pop-up and the Import side panel. The workbook is one sheet per GDS table, named as the
// GDS loader expects; core/gds.py writes it, checks an uploaded one and moves it to a catalog draft.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api, download } from "./api";
import { Icon } from "./icons";
import { ImportPanel } from "./Import";
import type { ImportSpec } from "./Import";
import { Dialog, DialogHead, Menu } from "./List";
import type { Row } from "./Records";

const GROUPS: Record<string, [string, string]> = {
  reference: ["Reference", "Matched by name"], foundational: ["Foundational", "Export only"],
  tables: ["Tables", "One row per column"], operational: ["Operational", ""],
};

/** A box that chooses one sheet or many: ticked when all are chosen, half ticked when some are. */
const Box = ({ label, chosen, of, strong, onChange }: { label: string; chosen: number; of: number; strong?: boolean; onChange: (on: boolean) => void }) => (
  <label className="chk">
    <input type="checkbox" checked={chosen === of} ref={(el) => { if (el) el.indeterminate = chosen > 0 && chosen < of; }} onChange={(e) => onChange(e.target.checked)} />
    {strong ? <b>{label}</b> : <span>{label}</span>}
  </label>
);

function ExportDialog({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const t = ctx.tenant.tenant_id;
  const [groups, setGroups] = useState<Record<string, string[]>>({});
  const [pick, setPick] = useState(new Set<string>());
  const [envs, setEnvs] = useState(["dev"]);
  const [env, setEnv] = useState("dev");
  useEffect(() => {
    api<Record<string, string[]>>("GET", `/api/tenants/${t}/gds-workbook`)
      .then((g) => { setGroups(g); setPick(new Set(Object.values(g).flat())); })
      .catch(ctx.showError);
    api<Row[]>("GET", `/api/tenants/${t}/metadata/reference/Environments`)
      .then((rows) => {
        const codes = rows.filter((r) => r.is_active).map((r) => String(r.environment_code));
        if (codes.length) { setEnvs(codes); setEnv(codes.includes("dev") ? "dev" : codes[0]); }
      })
      .catch(ctx.showError);
  }, [t]);
  const all = Object.values(groups).flat();
  const file = `${ctx.tenant.tenant_name}_GDS_Metadata_${env}.xlsx`;
  const choose = (sheets: string[], on: boolean) => {
    const next = new Set(pick);
    sheets.forEach((s) => (on ? next.add(s) : next.delete(s)));
    setPick(next);
  };
  const save = () => {
    onClose();
    ctx.tell(`Downloading ${file}.`);
    download(`/api/tenants/${t}/gds-workbook/export`, { sheets: [...pick], environment: env }).catch(ctx.showError);
  };
  return (
    <Dialog label="Export to GDS" cls="wide" onClose={onClose}>
      <div className="gds">
        <DialogHead eyebrow="Export · GDS workbook" title="Export to GDS" onClose={onClose} />
        <p className="dlp">
          One workbook, one sheet per table, named as the GDS loader expects. It holds {ctx.tenant.tenant_name}’s metadata as saved
          (version {ctx.tenant.tenant_metadata_version}). Switched-off tables, columns, member groups and members are left out.
        </p>
        <div className="gfields">
          <label className="fld"><span>Environment</span>
            <span className="sel big"><select value={env} onChange={(e) => setEnv(e.target.value)}>{envs.map((e) => <option key={e}>{e}</option>)}</select><Icon name="down" /></span>
            <small>For connection locations and values.</small>
          </label>
          <div className="fld"><span>File name</span><output className="file">{file}</output><small>GDS loads a file only if its name holds the environment.</small></div>
        </div>
        <div className="gall">
          <Box label="All sheets" chosen={pick.size} of={all.length} strong onChange={(on) => choose(all, on)} />
          <span>{pick.size} of {all.length} chosen</span>
        </div>
        {Object.entries(groups).map(([g, sheets]) => {
          const n = sheets.filter((s) => pick.has(s)).length;
          return (
            <section key={g} className="gg">
              <header>
                <Box label={GROUPS[g][0]} chosen={n} of={sheets.length} strong onChange={(on) => choose(sheets, on)} />
                <span>{GROUPS[g][1] && `${GROUPS[g][1]} · `}{n} of {sheets.length}</span>
              </header>
              <div className="gsh">{sheets.map((s) => <Box key={s} label={s} chosen={+pick.has(s)} of={1} onChange={(on) => choose([s], on)} />)}</div>
            </section>
          );
        })}
        <div className="dlgf">
          <button className="btn2" type="button" onClick={onClose}>Cancel</button>
          <button className="btn" type="button" disabled={!pick.size} title={pick.size ? undefined : "Choose at least one sheet."} onClick={save}>Download</button>
        </div>
      </div>
    </Dialog>
  );
}

/** The Export menu on Catalog's header: the formats the catalog can be written in. */
export function ExportMenu({ ctx }: { ctx: Ctx }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Menu label="Export" icon="download" items={[["GDS workbook (.xlsx)", () => setOpen(true)]]} />
      {open && <ExportDialog ctx={ctx} onClose={() => setOpen(false)} />}
    </>
  );
}

const TABLES = "Tables and columns";
const GOES_TO: Record<string, string> = {
  ObjectSource: TABLES, ObjectBronze: TABLES, ObjectSilver: TABLES, ObjectGold: TABLES, CopyGroup: "Copy groups",
  Copy: "Copies and their table lineage", MemberGroup: "Member groups", Member: "Members", ProcessGroup: "Process groups",
  Process: "Processes",
};
const GDS_IMPORT = (ctx: Ctx): ImportSpec => ({
  title: "Import from GDS", what: "GDS workbook", url: `/api/tenants/${ctx.tenant.tenant_id}/gds-workbook`, kind: "metadata", goesTo: GOES_TO,
  hint: "An .xlsx as the GDS loader reads it. Each sheet is found by its name. Nothing is saved until you move it to a draft.",
  note: "Row problems, such as an unknown zone, show in the draft review with their rule IDs.",
});

/** The Import menu on Catalog's header: the formats the catalog can be read from. A Viewer cannot open it. */
export function ImportMenu({ ctx }: { ctx: Ctx }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Menu label="Import" icon="upload" off={ctx.canChange ? undefined : "ACCESS-002: a Viewer can read, not change."} items={[["GDS workbook (.xlsx)", () => setOpen(true)]]} />
      {open && <ImportPanel ctx={ctx} spec={GDS_IMPORT(ctx)} onClose={() => setOpen(false)} />}
    </>
  );
}
