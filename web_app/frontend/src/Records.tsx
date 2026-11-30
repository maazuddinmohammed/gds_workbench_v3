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

const entityKey = (m: string, r: Row) => `${r[`${m}_entity_schema_name`]}.${r[`${m}_entity_name`]}`;

/** The entities built from a subject area's tables, as schema.name: the Silver ones with a source among the tables,
 * and the Gold ones built from those. */
export function builtFrom(tables: Row[], silverSources: Row[], goldSources: Row[]) {
  const keys = new Set(tables.map(tableKey));
  const silver = new Set(silverSources.filter((x) => x.is_active && keys.has(tableKey(x))).map((x) => entityKey("operational", x)));
  const gold = new Set(goldSources.filter((x) => x.is_active && silver.has(entityKey("operational", x))).map((x) => entityKey("dimensional", x)));
  return { silver, gold };
}
