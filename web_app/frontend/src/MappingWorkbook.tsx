// The mapping workbook on the Silver and Gold mapping pages (design/shared/mapping-workbook.md): the Export button and
// its pop-up. The workbook is one source system's mappings of one layer, one sheet per mapping; core/mapping_workbook.py
// writes it.

import { useState } from "react";
import type { Ctx } from "./App";
import { download } from "./api";
import { Icon } from "./icons";
import { Dialog, DialogHead } from "./List";

type Layer = "Silver" | "Gold";

function ExportDialog({ ctx, layer, systems, onClose }: { ctx: Ctx; layer: Layer; systems: string[]; onClose: () => void }) {
  const [system, setSystem] = useState(systems[0]);
  const file = `${ctx.project?.project_name}_${layer}_Mapping_${system}.xlsx`;
  const save = () => {
    onClose();
    ctx.tell(`Downloading ${file}.`);
    download(`/api/projects/${ctx.projectId}/mapping-workbook/export`, { layer, system_code: system }).catch(ctx.showError);
  };
  return (
    <Dialog label={`Export ${layer} mappings`} onClose={onClose}>
      <div className="gds">
        <DialogHead eyebrow="Export · Mapping workbook" title={`Export ${layer} mappings`} onClose={onClose} />
        <p className="dlp">
          One workbook for one source system, one sheet per mapping in load order: the mapping’s fields, then each
          attribute with its line. Switched-off mappings are left out.
        </p>
        <div className="gfields">
          <label className="fld"><span>Source system</span>
            <span className="sel big"><select data-autofocus value={system} onChange={(e) => setSystem(e.target.value)}>{systems.map((s) => <option key={s}>{s}</option>)}</select><Icon name="down" /></span>
          </label>
          <div className="fld"><span>File name</span><output className="file">{file}</output><small>The import expects this name.</small></div>
        </div>
        <div className="dlgf">
          <button className="btn2" type="button" onClick={onClose}>Cancel</button>
          <button className="btn" type="button" onClick={save}>Download</button>
        </div>
      </div>
    </Dialog>
  );
}

/** The Export button: `systems` are the source systems with an active mapping in this layer. */
export function ExportButton({ ctx, layer, systems }: { ctx: Ctx; layer: Layer; systems: string[] }) {
  const [open, setOpen] = useState(false);
  const off = systems.length ? undefined : `No active ${layer} mapping to export yet.`;
  return (
    <>
      <button className="btn2" type="button" disabled={!!off} title={off} onClick={() => setOpen(true)}><Icon name="download" /><span>Export</span></button>
      {open && <ExportDialog ctx={ctx} layer={layer} systems={systems} onClose={() => setOpen(false)} />}
    </>
  );
}
