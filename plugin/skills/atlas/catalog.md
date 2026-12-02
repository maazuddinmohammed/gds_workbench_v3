# The catalog (metadata)

The tenant's own record of its data, shared by all its projects: systems, connections, tables and columns in each
zone, the ingestion lineage from Source tables to their Bronze copies, and the ingestion setup (copy, member and
process groups). A project's own descriptions of a table are its enrichment (`sources.md`), not this. The checks:
`rules/catalog.md`.

Pull it with `create_snapshot`, kind `metadata`, into `<tenant code>-metadata/`, and use kind `metadata` in every
tool. A push built on an older catalog version is refused: pull again and redo the changes on top.

## The files

- `_connections.rows`: the tenant's systems and connections, with how many tables each holds. Read only.
- `tables/<tenant>.<system>.<connection>/`: one folder per connection, with `_tables.rows` listing its tables, and
  one `<schema>/<table>.jsonl` per table: a first line naming it, an `object` line (zone, type, description, batch
  column), then one `attribute` line per column.
- A table's Bronze copy sits in the data lake connection's folder (a connection of the data lake tenant), and its
  file also holds the lineage that loads it: one `ingestion_object_mapping` line from its Source table, and one
  `ingestion_attribute_mapping` line per copied column.
- `operational/<system>/`: the ingestion setup. Here "operational" means ingestion, not the Silver model.
  - `copy_groups/`: a system's tables that load together. Most systems have one; a second is for tables loaded on
    another schedule. A load names the tenant, its systems and copy groups (all by default), copies each copy
    group's tables, then runs its process groups. Each `copy` line copies one Source table into its Bronze table
    (data operations, full or incremental scripts, chunking, file settings, order).
  - `member_groups/`: named members (such as company codes) that split a copy group's loads.
  - `process_groups/`: processing steps for one system and zone, each run after its copy group (every process group
    has one); each `process` line builds one table by running a SQL file or a Databricks notebook
    (`process_type_name`, `process_location`, `process_executable`), in `process_execution_order`.

## Ingesting a new system's tables

Gather from the person, in one message:

1. **The system.** Is it in `_connections.rows`? If not, an administrator must add the system and its connection
   first: neither the plugin nor the web app can create them. Ask them to, with what is needed: a system code and
   name, its type (`ERP`, `CRM`, `HR`, `APPLICATION`), and how the lake reaches it (`JDBC`, `REST_API`,
   `DATABRICKS`). The other tables can wait for it.
2. **The tables.** DDL, an export of the source's catalog, a spec or a list in the working folder. Take names, types
   and descriptions from what they give you, never from a guess, and ask for each table's key when it does not show.
3. **How each loads**: full or incremental, and for incremental the column that says what changed.

Then register, in one change set:

1. Each **Source table** in its system's connection folder, shaped like the files next to it: zone `source`, every
   column with its type, nullability and key marks.
2. Its **Bronze copy** in the data lake connection's folder, named and shaped like the system's other Bronze tables:
   the same columns, plus the lake's technical columns those tables have (such as a lake row id and the batch column,
   marked as they are), and `batch_attribute_name`.
3. The **lineage** in the Bronze table's file: the object mapping line and one attribute mapping line per column.
4. A **copy** line in the system's copy group, when the tenant keeps its ingestion setup here, with the values its
   other copies use. Values from a list (data operations, chunk types, file types) must be on that list
   (`CHANGE-SET-012`): ask when no copy shows which to use.

After it is applied and the first load has run, the Bronze tables can go into a project's scope and be profiled.

## After the load SQL: the tables and their processes

The tables a project's SQL loads need a DDL to create them, which the team runs, and in the catalog the table and the
process that loads it. Offer both once an entity's SQL is applied, and do what the person wants:

1. **DDL** (Atlas holds none): one `CREATE TABLE` per entity in `<working folder>/ddl/<schema>/<Entity>.sql`, outside
   the snapshot folder. Its columns: the surrogate key, the attributes in the SQL's order, `SourceSystemID`, then the
   model's audit columns from `settings.jsonl`, each with its type and nullability. Ask for one of the team's DDL
   files and follow its layout (table format, how the key is generated, comments); without one, write a plain
   `CREATE TABLE IF NOT EXISTS <schema>.<Entity> (...)`. A later model change needs an `ALTER TABLE`.
2. **The table** in the data lake connection's folder, next to the Bronze tables: zone `silver` or `gold`, one
   attribute line per DDL column.
3. **Its process**: a `process` line in the process group of the source system and zone, with the table's names,
   the order of the entities' dependency order, `process_type_name` `SQL` (`Notebook` only for a step SQL cannot
   do), and `process_location` and `process_executable`: the folder the SQL is deployed to and the file name (ask).
   When there is no process group yet, add one after the system's copy group: ask for its name, and for the copy
   group only when the system has several. A system with no copy group needs its ingestion setup first.

## Describing tables and columns

Describe in business terms, and keep a description that is there unless asked to change it. A change here reaches
every project of the tenant: when it touches tables that projects use, say which.

## Ask the person when

- A table's system, connection or zone is unclear.
- A name or type in what they gave you does not match what is registered.
- Ingestion values (data operations, scripts, groups) are not shown by an existing copy of the same system.
