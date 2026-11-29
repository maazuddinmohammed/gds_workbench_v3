# Rules: Databricks SQL

The rules for `execute_databricks_sql`, the MCP tool that runs a person's own read-only SQL on Databricks
([design/operations/databricks.md](../../design/operations/databricks.md), X3). The tool also needs SQL access in the
tenant ([ACCESS-010](access.md)). Rules 001 to 003 are checked with `sqlglot` before anything is sent to Databricks.
How rules are written: [rules.md](../rules.md).

## Checked in core/

### DATABRICKS-SQL-001 · The SQL is one statement that only reads
*Refuses the request · Approved (Nov 29, Maaz)*

**What it means.** The tool takes one statement that parses as Databricks SQL and only reads: a query (`SELECT`,
`WITH ... SELECT`, `VALUES`, or queries joined with `UNION` and the like), a `SHOW` command or `DESCRIBE`. A query
can use CTEs (`WITH`) for its steps, where a code file would use temporary views. Nothing else runs: no `INSERT`,
`UPDATE`, `MERGE`, `DELETE`, `CREATE`, `DROP`, `ALTER`, `SET`, `OPTIMIZE` and so on, also not inside a query. One
semicolon at the end is fine.

**Why.** The tool lets an AI look at real data, and it must never change the lake outside every review. One
statement, because v3 sends SQL to Databricks through the Statement Execution API, which has no session: a temporary
view made by one call is not there for the next, so v2's batches of up to 25 statements with temporary views would
not work.

**What happens.** The call is refused with this rule's ID and what was found (it does not parse, it holds more than
one statement, or it is a kind of statement that is not a read). Nothing is sent to Databricks.

**Example.** `WITH open_orders AS (SELECT * FROM acme_prod.bronze_erp.orders WHERE status = 'OPEN') SELECT count(*)
FROM open_orders`: runs. `SELECT 1; SELECT 2` and `DELETE FROM acme_prod.bronze_erp.orders`: refused.

### DATABRICKS-SQL-002 · Every table is named as catalog.schema.table
*Refuses the request · Approved (Nov 29, Maaz)*

**What it means.** Each table or view the SQL reads is written with all three parts. A CTE's own name is fine on its
own. `SHOW` is not checked, because it names a catalog or a schema, not a table. Table functions such as
`read_files(...)` are not tables and are not checked, as in v2.

**Why.** The server sets no catalog or schema for the call, so a short name would be found through the warehouse's
own defaults, which neither the person nor the AI can see, and could read a different table than the one meant.

**What happens.** The call is refused with this rule's ID, naming the table that is not written in full.

**Example.** `FROM acme_prod.bronze_erp.orders`: runs. `FROM bronze_erp.orders` or `FROM orders`: refused.

### DATABRICKS-SQL-003 · The SQL calls no secret function
*Refuses the request · Approved (Nov 29, Maaz)*

**What it means.** The SQL does not call `secret(...)` or `try_secret(...)`, anywhere in the statement.

**Why.** They return the workspace's secrets as plain values, which would hand passwords and keys to an AI tool.

**What happens.** The call is refused with this rule's ID.

**Example.** `SELECT secret('erp', 'password')`: refused.

### DATABRICKS-SQL-004 · The tenant's data lake has Databricks values for the environment
*Refuses the request · Approved (Nov 29, Maaz)*

**What it means.** The tenant points to a data lake connection, and that connection has `databricks_host_name`,
`databricks_http_path` and `databricks_token` for the environment asked for (`dev` if left out).

**Why.** Without them the server does not know which workspace and warehouse to send the SQL to.

**What happens.** The call is refused with this rule's ID, naming the missing values and the environment. Nothing is
sent to Databricks.

**Example.** ACME points to GDS US, which has all three for `dev`: runs. The same call for `prod`, where GDS US has
no host name: refused.

This is the same check profiling makes, where it is RUN-005. It has its own ID here because this tool is not a Run.
In code it is one check, and each caller says which ID it refuses with.

## Checked by the database

None. SQL access is a column with a default (`sql_access_enabled`, ACCESS-010).
