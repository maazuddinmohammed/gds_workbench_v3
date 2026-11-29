# Operations: Databricks tools

Three tools for the work that needs Databricks, which a laptop cannot reach. They take v2's ideas (batch IDs, the
environment, the SQL policy) and none of its hidden checks. They are built with the profiling step, not with the
Bridge. Columns and the rules every call gets are in the [README](README.md). Agreed with Maaz on Nov 21.

## Operations

| # | Operation | Web | MCP tool | `core/` | Needs |
|---|---|---|---|---|---|
| X1 | Start a profiling Run: measure the columns of scope tables with queries the server writes, and save the profiles through a change set | Run button on the profiling page **Built** | `start_profiling_run` **Built** | `profiling.start_run`, then `profiling.execute` **Built** | `CHANGE` |
| X2 | See a profiling Run: status, how far it is, the change set it applied and the new project version | the Run page **Built** | `get_profiling_run` **Built** | `runs.get_run` **Built** | `READ` |
| X3 | Run a person's own read-only SQL on Databricks | - | `execute_databricks_sql` **Built** | `databricks.execute_sql` **Built** | `READ` and SQL access (ACCESS-010) |

**Decided (Nov 21, Maaz)**

- **Batch IDs, as in v2.** A table can name a batch column (`core.object.batch_attribute_name`). A profiling Run
  takes one list of batch IDs, 1 to 2000 values. Every chosen table that has a batch column is measured only on rows
  in those batches; a table without one is measured whole. If any chosen table has a batch column and no batch IDs
  are given, the Run is refused. Batch IDs usually belong to one system, so systems with different batches are
  profiled in separate Runs.
- **Environment.** Both tools take `environment_code`, `dev` if left out. It picks which Databricks connection
  values are used.
- **A profiling Run applies its own change set.** When the queries are done, the Run puts the profiles into a draft
  change set and applies it itself. It uses the same Apply as everything else and the project version goes up by one,
  but there is nothing to review or click, because profiles are measurements, not proposals. If that Apply is
  refused (for example the tenant lock ran out during a long Run), the Run is marked failed with the reason and the
  draft stays, so it can be applied or rejected by hand and the measuring is not lost.
- **No masking check.** v2 refused to profile columns that need masking. v3 does not: masking is the ingestion
  process's job.
- **No cancel tool**, as decided for Runs in v3. v2 had one.
- **SQL access switch.** `execute_databricks_sql` is refused unless the person's SQL access is on in that tenant
  (`security.tenant_principal_access.sql_access_enabled`, off by default, set by a Tenant Admin; Super Admins always
  have it). Rule ACCESS-010. The tool is never built without the switch. Any role may use the tool when the switch
  is on, because the switch is the control.
- **SQL policy: one statement that reads** (changed Nov 29, Maaz). v2 took up to 25 statements with temporary views,
  in one session. v3 calls the Statement Execution API, which has no session, so a temporary view would not reach the
  next statement: one statement per call, with CTEs in place of temporary views. A query, `SHOW` or `DESCRIBE`; every
  real table written as catalog.schema.table; no secret functions; checked with the `sqlglot` library before anything
  runs (package approved Nov 21). The rules are DATABRICKS-SQL-001 to 004 (`docs/rules/databricks-sql.md`, Approved
  Nov 29). The answer is the statement's rows, at most 50.
- **Values are returned as they are.** v2 also cut long values short; that is left out to keep the code simple.

## The tools

### `start_profiling_run`

**Used for:** getting the column counts and sample values for the tables in scope, which every later step builds on.

```json
Input
{
  "tenant_code": "ACME",
  "project_name": "Sales",
  "environment_code": "dev",
  "batch_ids": ["20261120001", "20261121001"],
  "tables": [
    { "tenant_code": "GDS", "system_code": "GDS_US", "connection_code": "gds_us",
      "object_schema": "bronze_erp", "object_name": "orders" }
  ]
}

Output
{
  "run_id": 981,
  "project_workflow": "profiling",
  "run_status": "running",
  "base_project_version": 7,
  "started_time": "2026-11-21T14:30:00Z",
  "table_count": 1
}
```

- `tables` is optional. Left out, every active table in scope is profiled, which is the usual case and needs no
  list. Given, each table is named by its row key. No ids.
- `batch_ids` and `environment_code` as decided above.
- The server writes the queries. The caller sends no SQL and no numbers.
- Needs the tenant lock. Refused while another Run is running in the tenant.
- The tables, batch IDs and environment are kept on the Run in `run_request_document`. Worked out: `table_count`.

### `get_profiling_run`

**Used for:** waiting for the Run to finish, seeing how far it is or why it failed, and knowing the new project
version when it is done.

```json
Input
{ "run_id": 981 }

Output
{
  "run_id": 981,
  "tenant_code": "ACME",
  "project_name": "Sales",
  "project_workflow": "profiling",
  "run_status": "completed",
  "run_request_document": {
    "environment_code": "dev",
    "batch_ids": ["20261120001", "20261121001"],
    "tables": [
      { "tenant_code": "GDS", "system_code": "GDS_US", "connection_code": "gds_us",
        "object_schema": "bronze_erp", "object_name": "orders" }
    ]
  },
  "table_count": 1,
  "tables_done": 1,
  "base_project_version": 7,
  "started_by_display_name": "Ben",
  "started_time": "2026-11-21T14:30:00Z",
  "completed_time": "2026-11-21T14:33:10Z",
  "failure_message": null,
  "project_change_set_id": 413,
  "project_change_set_status": "applied",
  "project_version": 8
}
```

`run_status` is `running`, `completed` or `failed`. Worked out: `table_count` and `tables_done`, so the AI can say
"14 of 22 tables".

### `execute_databricks_sql`

**Used for:** looking at real data when the profile is not enough, for example to check a join or try a mapping's
query.

```json
Input
{
  "tenant_code": "ACME",
  "environment_code": "dev",
  "sql": "SELECT status, count(*) AS n FROM acme_prod.bronze_erp.orders GROUP BY status"
}

Output
{
  "tenant_code": "ACME",
  "environment_code": "dev",
  "row_limit": 50,
  "columns": ["status", "n"],
  "rows": [["OPEN", "1204"], ["CLOSED", "88031"]],
  "row_count": 2,
  "rows_truncated": false
}
```

- The SQL runs on the tenant's data lake connection, with that environment's Databricks values; the server finds
  them itself and the caller never sees a host or a token. `environment_code` is `dev` if left out. (Nov 29, Maaz:
  v2 also took a source connection, only to find the tenant; `tenant_code` does that.)
- Values are as Databricks gives them: the Statement Execution API sends every value as text, or null.
- `rows_truncated` says when there were more than 50 rows (Databricks' own `row_limit`).

## Built (Nov 28; decided by Claude overnight, for Maaz to check)

- `core/profiling.py` writes v2's kind of queries: one aggregate per 50 columns (row count, non-null, distinct,
  blank, lengths; percentages worked out in Python) and, when the project may store samples, one query for the most
  common values of every column. Batched tables are measured on the Run's batch IDs only.
- `core/databricks.py` calls the Databricks SQL Statement Execution API with Python's own urllib, so no package is
  added (v2 used `databricks-sql-connector`). The values come from the tenant's data lake connection for the
  environment: connection parameters `databricks_host_name`, `databricks_http_path` and `databricks_token`, as v2
  named them. A parameter marked `is_key_vault` holds a secret's name; each app reads the secret from its settings.
  **Not tried against a real workspace**: there is no Databricks locally, and the parameters are not seeded yet.
- `execute_databricks_sql` (Nov 29): `core/databricks.py`'s `execute_sql` checks SQL access (ACCESS-010) and the rules
  DATABRICKS-SQL-001 to 003 before it finds the Databricks values (004), then sends the one statement with
  `row_limit` 50. Tenant Access has the SQL access switch. **Not tried against a real workspace**: the tests stop
  before anything would be sent.

