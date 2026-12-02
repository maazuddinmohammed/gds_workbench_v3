# How Atlas fits together

## The chain of a project

Each step reads what the steps before it saved. All paths are in the project's snapshot folder.

| Step | What it decides | Where it is saved |
|---|---|---|
| Scope | which tables the project works on | `scope.jsonl` |
| Profiling | counts, lengths and samples per column, from the data (made by `start_profiling_run`, never edited) | `tables/<schema>/<table>.rows` |
| Enrichment | each table's definition and Grain; each column's definition, real type, key marks and PII | `tables/<schema>/<table>.jsonl` |
| Relationships | the links between source columns, and their kind | `relationships.jsonl` |
| Subject areas | which tables are modeled together | `subject-areas.jsonl` |
| Silver model | normalized entities, their attributes, sources, notes and links | `silver/<schema>/<Entity>/entity.jsonl` |
| Gold model | facts and dimensions built from Silver | `gold/<schema>/<Entity>/entity.jsonl` |
| Mapping | per entity and source system: the tables, joins, row filter and one line per attribute | `<entity folder>/mapping.jsonl` |
| Load SQL (code) | the SQL that gives the entity's rows, written from the mapping | `<entity folder>/<file>.sql` |
| Validation checks | queries that catch a wrong load, written from the mapping | `<entity folder>/validation.jsonl` |
| Tables and processes | the DDL that creates each table (the team runs it), and the table and the process that loads it in the catalog | `ddl/` in the working folder; the catalog (`catalog.md`) |

Alongside: `settings.jsonl` (the Silver and Gold schemas, naming instructions, SCD type and audit columns of each
model, whether samples may be stored) and `context_records/<type>.jsonl` (the project's requirements and rules, each
type read by the steps it is for). Read the settings and the context of a step before you do it: they win over the
defaults in these files.

## Zones

**Source** (the system's own table) → **Bronze** (the lake's copy, loaded batch by batch, with a batch column and
the lake's technical columns) → **Silver** (the operational model: one row per business thing per system) →
**Gold** (the dimensional model: facts and dimensions, read from Silver only).

A Bronze table's system is the system of the Source table it was copied from (the ingestion lineage), not the lake.
Each table's `.rows` file names it as `system_code`. A mapping is always for one entity and one system.

## The words people use

| They say | In Atlas |
|---|---|
| table, column | table and column in the catalog and enrichment; entity and attribute in a model |
| integration layer, operational, normalized | the Silver model (`operational_*` in the files) |
| mart, star schema, dimensional | the Gold model (`dimensional_*`) |
| business key; primary key, identity | natural key; surrogate key |
| foreign key, join key | a relationship (between source columns) or a link (between entities) |
| analysis (v2's name) | the relationships step (`analysis_*` in the files), with profiling first when the tables are not measured |
| domain, module, area | subject area |
| source-to-target, mapping spec | mapping |
| ETL, transformation, notebook, load SQL | code |
| data quality checks, tests, reconciliation | validation checks |
| lineage | ingestion lineage (Source to Bronze) in the catalog; past Bronze, a model's sources plus its mapping |
| SCD2, history | the SCD type of each model in the settings, and `history` entities in Silver |
| a requirement, a rule, business logic | a context record of the right type, a mapping line, or a validation check |
| pipeline, job, load | the catalog's ingestion groups and the orchestrator (`loads-and-debugging.md`) |

## Fixed conventions for every Silver and Gold entity

These hold with no exception; a project's naming instructions cannot change them.

- **One surrogate key**: `<Entity>ID` in Silver, `<Entity>Key` in Gold without the Dim or Fact prefix (DimCustomer
  has `CustomerKey`), `BIGINT`, not nullable, with no source and no link. The load fills it. A source column that
  would get the same name is renamed `Source<Entity>ID` (Silver) or `Source<Entity>Key` (Gold).
- **A natural key**: marked `is_natural_key`, made of attributes holding source values (never a link), each with a
  source and an exact note ("As is.", "Trim leading zeros."). Lookups find the entity by it, and the orchestrator
  merges on it, so it must be unique per system.
- **A link** is named after its parent's key (`CustomerID` in Silver, `CustomerKey` in Gold), `BIGINT`, with a link
  line to the parent. A second link to the same parent carries its role: `ApproverUserID`.
- **`SourceSystemID` and the audit columns** (`settings.jsonl`) are added by the load: never model them or reuse their
  names. A business column named like one gets a name of its own (`AccountCreatedDate`).
- **One row per thing per system**, unless the entity is merged (`is_merged`): then one row per thing across systems,
  and its natural key means the same in every system.
- **Types** are Databricks types: `STRING`, `INT`, `BIGINT`, `DECIMAL(p,s)`, `DOUBLE`, `BOOLEAN`, `DATE`, `TIMESTAMP`.
- **Schemas**: every entity is in one of its model's schemas from the settings.
- **Dependency order**: a parent loads before its children (`*_entity_dependency_order`, lower first).

## How the SQL is run

The SQL of an entity gives its rows; the orchestrator, outside Atlas, loads them. It replaces `:batch_id` with the
batch being loaded, reads the final SELECT, and loads it into the entity's table, usually a merge on the natural key
per system, filling the surrogate key and the audit columns (and the history columns when the model keeps history).
Silver reads Bronze one batch at a time; Silver and Gold tables are always read whole. More in
`loads-and-debugging.md`.

## What a change breaks

| You change | Also redo |
|---|---|
| a table's Grain or key marks | the relationships at that table, the natural key of the entities built from it |
| a relationship | the Silver links built on it |
| a Silver entity's natural key | each mapping that looks it up (Silver and Gold), and the Gold entity built from it |
| an attribute (added, switched off, or replaced) | its mapping lines, the SQL, the checks, the Gold attributes built from it, the DDL and the catalog's table |
| an entity added | its mapping, SQL and checks, its DDL, and its table and process in the catalog |
| a mapping | its SQL (pull after the apply for a new starter) and its checks |

## What Atlas does not do

- Run loads, deploy SQL or schedule anything: the orchestrator does. Atlas never sees a load's result.
- Create a system or a connection: an administrator does that (`catalog.md`).
- Hold the SQL that is deployed: the files a load runs may differ from the `.sql` in Atlas (`loads-and-debugging.md`).
- Run the framework's standard checks (natural key unique per system, required values filled, links holding a real
  parent key): they run outside Atlas, so validation checks never repeat them.
