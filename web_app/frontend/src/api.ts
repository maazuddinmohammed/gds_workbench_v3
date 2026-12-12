// Talking to the web backend. Every call goes to /api/...; the backend answers with JSON, or with
// {rule_id, message} when core/ refuses (401 not signed in, 403 refused, 404 not found, 422 wrong shape).
//
// Sign-in: on Databricks, the Databricks Apps proxy adds the signed-in person's email to every request
// (X-Forwarded-Email). Locally there is no proxy, so the page adds that header itself with the demo user picked in
// the "Signed in as" picker, Sam (Super Admin) until another is picked (Nov 29, Maaz: he tests as a Super Admin, so
// Tenant Access shows too). Only the local dev build does this (import.meta.env.DEV); the built page never does.

export const DEMO_USERS = [
  { email: "asha@demo.local", label: "Asha (Viewer)" },
  { email: "ben@demo.local", label: "Ben (Developer)" },
  { email: "cara@demo.local", label: "Cara (Tenant Admin)" },
  { email: "sam@demo.local", label: "Sam (Super Admin)" },
];

export const IS_LOCAL = import.meta.env.DEV;
const DEMO_USER_KEY = "gds.demoUser.v2"; // a new key, so a browser that saved Ben before starts as Sam

export function demoUser(): string {
  return localStorage.getItem(DEMO_USER_KEY) ?? DEMO_USERS[3].email;
}

export function setDemoUser(email: string) {
  localStorage.setItem(DEMO_USER_KEY, email);
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly ruleId: string | null,
    message: string,
  ) {
    super(ruleId ? `${ruleId}: ${message}` : message);
  }
}

// A body is sent as JSON, or a file (Blob) as it is.
async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = {};
  if (body !== undefined && !(body instanceof Blob)) headers["Content-Type"] = "application/json";
  if (IS_LOCAL) headers["X-Forwarded-Email"] = demoUser();
  const response = await fetch(path, {
    method,
    headers,
    body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(response.status, data.rule_id ?? null, data.message ?? response.statusText);
  }
  return response;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  return (await send(method, path, body)).json().catch(() => ({})) as Promise<T>;
}

/** A file the backend sends, such as a GDS workbook, saved by the browser under the name the backend gives it. */
export async function download(path: string, body: unknown) {
  const response = await send("POST", path, body);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await response.blob());
  link.download = /filename="(.+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? "";
  link.click();
  URL.revokeObjectURL(link.href);
}

// The shapes the backend sends (from the dataclasses in core/).
export type User = { principal_id: number; email: string; display_name: string; is_super_admin: boolean };
export type Role = "viewer" | "developer" | "tenant_admin";
export type Tenant = {
  tenant_id: number;
  tenant_code: string;
  tenant_name: string;
  tenant_visibility: "global" | "private";
  is_data_lake: boolean;
  tenant_metadata_version: number;
  data_lake_connection: { system_code: string; tenant_code: string; connection_code: string } | null;
  is_metadata_locked: boolean;
  project_count: number;
  connection_codes: string[];
  role: Role;
  permissions: Permission[];
};
export type Project = {
  project_id: number;
  project_name: string;
  project_description: string | null;
  project_version: number;
  is_locked: boolean;
};
export type Permission = "READ" | "CHANGE" | "MANAGE_TENANT";
export type Lock = {
  tenant_id: number;
  locked_by_principal_id: number;
  locked_by_display_name: string;
  acquired_time: string;
  expires_time: string;
  purpose: string | null;
};
export type CatalogTable = {
  object_id: number;
  object_schema: string;
  object_name: string;
  zone_code: string;
  object_type_code: string;
  source_tenant_code: string;
  source_tenant_name: string;
  is_global: boolean;
  connection_tenant_code: string;
  connection_code: string;
  system_code: string; // the connection's system: part of the row key
  source_system_code: string; // the system its rows come from: for a Bronze copy, its source's (ingestion lineage)
  is_active: boolean;
  can_scope: boolean;
};
export type TablePage = { tables: CatalogTable[]; page: number; total: number; systems: string[]; page_size: number };
export type ScopeTable = {
  tenant_code: string;
  system_code: string;
  connection_code: string;
  object_schema: string;
  object_name: string;
  zone_code: string;
  source_tenant_code: string;
  is_active: boolean;
  is_locked: boolean;
  table_is_active: boolean;
  batch_attribute_name: string | null;
  column_count: number;
  source_system_code: string; // the system its rows come from: for a Bronze copy, its source's (ingestion lineage)
  object_description: string | null; // the table's definition in the catalog
};
export type ScopeRecord = {
  tenant_code: string;
  system_code: string;
  connection_code: string;
  object_schema: string;
  object_name: string;
  is_active: boolean;
  is_locked: boolean;
};
export type Problem = {
  rule_id: string;
  message: string;
  record: number | null;
  part: string | null;
  level: "blocks_apply" | "warning";
};
export type Counts = { added: number; changed: number; switched_off: number; unchanged: number };
export type Kind = "project" | "metadata";
/** A change set of either kind (a project's, or a tenant's catalog), in the words the pages use. */
export type ChangeSet = {
  kind: Kind;
  id: number;
  title: string;
  status: "receiving" | "draft" | "applied" | "rejected";
  source: string;
  base_version: number;
  version: number;
  where: string; // the project's name, or Catalog
  created_by_display_name: string;
  created_time: string;
  decided_by_display_name: string | null;
  decided_time: string | null;
  counts?: Record<string, Counts>;
};
/** The view of a change set as the backend sends it, whose fields are named after its kind. */
export function asChangeSet(kind: Kind, r: Record<string, any>): ChangeSet {
  return {
    kind, id: r[`${kind}_change_set_id`], title: r[`${kind}_change_set_title`], status: r[`${kind}_change_set_status`],
    source: r[`${kind}_change_set_source`], base_version: r[`base_${kind}_version`],
    version: kind === "project" ? r.project_version : r.tenant_metadata_version,
    where: kind === "project" ? r.project_name : "Catalog",
    created_by_display_name: r.created_by_display_name, created_time: r.created_time,
    decided_by_display_name: r.decided_by_display_name, decided_time: r.decided_time, counts: r.counts,
  };
}
export type Change = {
  change: "added" | "changed" | "switched_off";
  record: Record<string, unknown>;
  current?: Record<string, unknown> | null;
};
export type ProjectDetail = {
  tenant_code: string;
  project_name: string;
  project_description: string | null;
  project_version: number;
  is_locked: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  project_config: Record<string, any> | null;
  row_counts: Record<string, number>;
};
export type Model = {
  agent_model_id: number;
  agent_model_name: string;
  agent_model_display_name: string;
  agent_provider_code: string;
  reasoning_effort_codes: string[];
};
export type RunSummary = {
  run_id: number;
  project_workflow: string;
  run_status: "running" | "completed" | "stopped" | "failed";
  started_time: string;
  completed_time: string | null;
  failure_message: string | null;
  project_change_set_id: number | null;
  project_change_set_status: string | null;
  subject_area_name: string | null; // a Silver or Gold model Run's area
  agent_model_display_name: string | null;
  cost_usd: number | null;
};
export type Run = RunSummary & {
  workflow_execution_mode: string;
  extra_instructions: string | null;
  reasoning_effort_code: string | null;
  started_by_display_name: string;
  prompt_id: number | null; // the prompt it used, with its name; none for profiling
  prompt_name: string | null;
  events: { run_event_stage: string; run_event_status: string; run_event_message: string | null; created_time: string }[];
  usage: { calls: number; input_tokens: number; cached_input_tokens: number; output_tokens: number; cost_usd: number | null };
};
export type ChangeSetRow = {
  project_change_set_id: number;
  project_name: string;
  project_change_set_title: string;
  project_change_set_status: string;
  project_change_set_source: string;
  base_project_version: number;
  project_version: number;
  created_by_display_name: string;
  created_time: string;
  decided_by_display_name: string | null;
  decided_time: string | null;
};
