// Reading the project's records (the shape core/parts.py gives every part) and its scope, for the step pages.

import { useEffect, useState } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { ScopeTable } from "./api";

export type Row = Record<string, unknown>;

/** The project's saved rows of one part, read again when the version or `version` changes. */
export function useRecords(ctx: Ctx, part: string, version: number) {
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    api<Row[]>("GET", `/api/projects/${ctx.projectId}/records/${part}`).then(setRows).catch(ctx.showError);
  }, [ctx.projectId, part, version, ctx.project?.project_version]);
  return rows;
}

/** The project's scope tables now (in scope only), with zone, batch column and column count. */
export function useScope(ctx: Ctx, version: number) {
  const [rows, setRows] = useState<ScopeTable[]>([]);
  useEffect(() => {
    api<ScopeTable[]>("GET", `/api/projects/${ctx.projectId}/scope`).then(setRows).catch(ctx.showError);
  }, [ctx.projectId, version, ctx.project?.project_version]);
  return rows;
}

export const tableKey = (r: { object_schema?: unknown; object_name?: unknown }) => `${r.object_schema}.${r.object_name}`;
