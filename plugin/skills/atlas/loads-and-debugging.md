# How loads run, debugging a load, testing SQL

## How a load runs

The orchestrator runs the loads, outside Atlas, and its code is not available. What follows is what Atlas's metadata
says about it. When an answer depends on how it really behaves, say that it is inferred, and ask the person.

1. A load starts for a tenant and its systems, maybe for one copy group or member group.
2. **Ingestion**: each copy in the system's copy groups (catalog, `operational/<system>/copy_groups/`) copies a Source
   table into its Bronze table. Each load is a batch, and its id is written into the Bronze table's batch column
   (`batch_attribute_name`, such as `gds_batch_id`). A full load brings every row, an incremental one only the rows
   that changed. A member group splits the loads by member, such as a company code.
3. **Processing**: the process groups linked to that copy group run after it, Silver before Gold, in
   `process_group_dependency_order`, and within a group each process in `process_execution_order`. A process runs one
   file (`process_location`, `process_executable`) that builds one table.
4. For an Atlas SQL file, it replaces `:batch_id` with the batch, runs the temporary views and the final SELECT, and
   loads the rows into the entity's table, usually a merge on the natural key per system. It fills the surrogate key
   and the audit columns: the project's `settings.jsonl` defines each (such as a hash to find changed rows, an active
   flag for rows gone from the source, the batch id, and for SCD type 2 the validity columns).
5. Then the checks run with the same batch id: the framework's standard checks and the entity's validation checks.

SQL names tables `schema.name`; the load runs them in the tenant's Databricks catalog (`tenant_catalog` in
`list_tenants`).

## Debugging a load or a SQL file

1. **Pin the symptom.** Which table or entity, column, system and batch; the error, or the natural key of a row that
   is wrong. Ask for what is missing, in one message.
2. **Find the SQL that ran.** Atlas holds the SQL it wrote (the `.sql` in the entity's folder of the project
   snapshot). The file that ran is the process's `process_location` and `process_executable` (in the catalog). It
   may have been changed after it left Atlas: ask the person for the file, or the path of the repo that holds it, and
   compare. If they differ, say so first: a fix in Atlas does not reach a file changed by hand.
3. **Trace back** from the wrong column: the SQL → its mapping line → the model attribute and its source note → the
   source column's enrichment and profile → the Bronze table → its lineage to the Source table. The first place where
   the meaning was lost is the step to fix.
4. **Check the usual causes:**

| Symptom | Look at |
|---|---|
| rows missing | the row filter; an inner join where a LEFT JOIN belongs; another Bronze table joined on the batch whose rows came in another batch; an incremental batch that holds only changed rows |
| rows doubled | a join to a table with several rows per key (a history, lines); a natural key that is not unique per system |
| a link is null | the lookup key's format (padding, trimming, case, type); the wrong system; a merged parent matched by system, or the other way round; the parent loaded after the child (its dependency order, or its process order) |
| a wrong value | the mapping line, a cast, the meaning of a code |
| a fact tied to the wrong dimension version | a lookup of a history dimension not bounded by the fact's date |
| the SQL fails | a name the catalog does not know, a type that does not compare, `:batch_id` left in |

5. **Test** the cause on the data, when the SQL policy allows (below).
6. **Fix it where it went wrong**: in the mapping or the model, then redo the steps after it (`how-atlas-works.md`),
   so the fix survives the next time the SQL is written. Atlas does not deploy: tell the person which file to
   replace.

## Testing SQL on the data

`execute_databricks_sql` runs one statement that only reads, on the tenant's data lake, for a person with SQL access,
within the SQL policy of this chat.

- Write every table as `catalog.schema.table`, `meta.system` too. The catalog is the tenant's `tenant_catalog`; when a
  name is not found, `SHOW SCHEMAS IN <catalog>` and `SHOW TABLES IN <catalog>.<schema>` show where it is.
- One statement: turn each temporary view into a CTE (`WITH temp_x AS (...)`), with the final SELECT after them.
- Replace `:batch_id` with a real batch: ask the person, or take the latest from the driving table
  (`SELECT max(gds_batch_id) FROM ...`).
- Ask for counts, not rows: at most 50 rows come back, and real data stays out of the chat. Useful counts: rows out
  against rows of the batch in the driving table, nulls in each link, natural keys that repeat, and each check's own
  count.
- Say what you ran and what it showed.
