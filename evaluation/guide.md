# Atlas KPI guide

How an AI agent compares the model Atlas built with the one a team actually implemented from the same Bronze tables.
You turn the reference code into measurable facts, take the same facts from Atlas, and work out a few KPIs by fixed
rules, so the same extract always gives the same numbers. The reference model is the baseline, not the only valid
model: a difference is something to look at, not automatically a mistake.

It covers the operational (Silver) and the dimensional (Gold) model, and ends with a one-page report.

## How you work

- You do the extraction yourself: read each file and understand what it does. Reference code never fully follows a
  pattern a parser could read.
- When something does not follow a standard pattern or does not make sense, ask the user, write the question and the
  answer in `decisions.md`, and go on. Never guess.
- Steps 7 and 8 are mechanical: follow their steps exactly.
- Never change the user's files or the snapshot. Write only inside the run folder, so it holds everything the
  comparison used.

## Words

| Word | Meaning |
|---|---|
| Atlas output | Everything Atlas produced for one project, as pulled in its snapshot. |
| Atlas model | The operational (Silver) and dimensional (Gold) model inside the Atlas output. |
| Reference model | The model actually implemented for the tenant, given as code and, if the user has it, metadata. |
| Run folder | One folder per comparison, holding every input, extract and result. |
| Stage | Where a fact is taken from in Atlas: its model, its mapping or its code. |
| Common table | A Bronze table in both the reference scope and the Atlas scope. Only common tables are scored. |
| Driving source | What an entity takes its rows from, one per source system: a Bronze table for Silver, a Silver entity for Gold. The others are joined to it. |

## Workflow

```mermaid
flowchart TD
    ASK["1. Ask the user"] --> FOLDER["2. Make the run folder"]
    FOLDER --> REF["3. Copy the reference model"]
    FOLDER --> PULL["4. Pull the Atlas output"]
    REF --> READ["5. Understand the reference code<br/>with the user"]
    READ --> EXTRACT["6. Extract both sides"]
    PULL --> EXTRACT
    EXTRACT --> MEASURE["7. Work out the KPIs"]
    MEASURE --> REPORT["8. Write the report"]
```

## 1. Ask the user

Ask one question at a time and wait for the answer.

1. Which Atlas tenant and project should be compared?
2. What should be compared: operational, dimensional, or both?
3. Where is the reference code? Ask for one folder per model. Each file is one entity, named after the file without
   its extension. Files are `.sql`, `.py` or `.ipynb`. Dimensional also needs the operational code: it is how Gold is
   followed back to Bronze.
4. Where is the reference metadata? Ask for each model picked in question 2. It gives each entity's natural key.
   It is optional: if the user has none, skip it.

If a path does not exist, say so and ask again.

## 2. Make the run folder

Make `atlas-kpi/<tenant>-<project>-<YYYY-MM-DD-HHMM>/` in the folder you work in, using the time now. Make only the
folders for the models you were given.

```text
atlas-kpi/
└── GRDM-project1-2026-11-29-0530/
    ├── run.json                 the user's answers and the schema labels
    ├── decisions.md             every other question you asked, and its answer
    ├── input/
    │   ├── reference/
    │   │   ├── operational/
    │   │   │   ├── code/        copy of the reference code
    │   │   │   └── metadata/    copy of the reference metadata, if given
    │   │   └── dimensional/     same as operational/
    │   └── atlas/               the snapshot, unpacked
    ├── extract/                 step 6
    │   ├── reference/
    │   └── atlas/
    └── results/                 steps 7 and 8
```

`run.json` holds the answers to the four questions, and the schema labels from step 5:

```json
{"tenant": "GRDM", "project": "project1", "compare": ["operational", "dimensional"],
 "reference_code": {"operational": "/path/to/silver", "dimensional": "/path/to/gold"},
 "reference_metadata": {"operational": "/path/to/silver_keys", "dimensional": null},
 "schemas": {"gds_grdm_raw": "bronze", "gds_grdm_int": "operational", "gds_ref_int": "operational",
             "gds_grdm": "dimensional", "gds_ref": "dimensional", "gds": "other", "meta": "other"}}
```

## 3. Copy the reference model

Copy each code and metadata folder named in `run.json` into its place under `input/reference/`, as it is.

## 4. Pull the Atlas output

Pull the project's snapshot with the Atlas plugin and unpack it into `input/atlas/`. Its MCP tool `create_snapshot`,
with kind `project`, the tenant code and the project name, gives the zip's `download_link`.

## 5. Understand the reference code with the user

1. List every schema the code reads, with how many files use it. Ask the user what each one is: `bronze`,
   `operational`, `dimensional` or `other`. Several schemas can belong to one model. Always ask, even when the name
   looks obvious, and write the labels in `run.json`.
2. For dimensional, ask how a fact is told from a dimension. In GRDM the file name starts with `Fact` or `Dim`.
3. Read the files one at a time, and ask about anything that does not follow a standard pattern.

## 6. Extract

Write both sides as CSV files, one row per fact, in lower case as in the Atlas catalog. What the two sides are
matched on comes first: Bronze schema, table and column for operational, and the Silver entity and attribute for
dimensional, which step 7 follows back to Bronze. Other names come last, as labels.

```text
extract/
├── reference/
│   ├── scope.csv                 one row per Bronze table in scope
│   │     schema_name, table_name
│   ├── relationships.csv         one row per relationship between two Bronze columns
│   │     from_schema_name, from_table_name, from_column_name,
│   │     to_schema_name, to_table_name, to_column_name
│   ├── operational/
│   │   ├── entity_sources.csv    one row per entity and each Bronze table it takes rows from
│   │   │     schema_name, table_name, is_driving, entity_name
│   │   ├── attribute_sources.csv one row per attribute and each Bronze column that feeds it
│   │   │     schema_name, table_name, column_name, entity_name, attribute_name
│   │   ├── links.csv             one row per link: the child's column it joins on, and the parent's table
│   │   │     schema_name, table_name, column_name, parent_schema_name, parent_table_name,
│   │   │     entity_name, parent_entity_name
│   │   └── natural_keys.csv      one row per natural key column; only when metadata is given
│   │         schema_name, table_name, column_name, entity_name, attribute_name
│   └── dimensional/
│       ├── entity_sources.csv    one row per Gold entity and each Silver entity it takes rows from
│       │     silver_entity_name, is_driving, entity_name
│       ├── attribute_sources.csv one row per Gold attribute and each Silver attribute that feeds it
│       │     silver_entity_name, silver_attribute_name, entity_name, attribute_name
│       ├── links.csv             one row per link to a Gold dimension, with the Silver attribute it joins on
│       │     silver_entity_name, silver_attribute_name, entity_name, parent_entity_name
│       ├── entity_types.csv      one row per Gold entity: fact or dimension
│       │     entity_name, entity_type
│       └── natural_keys.csv      one row per natural key attribute; only when metadata is given
│             entity_name, attribute_name
└── atlas/                        the same files and columns, once per stage
    ├── scope.csv
    ├── relationships.csv
    ├── operational/
    │   ├── model/                entity_sources, attribute_sources, links, natural_keys
    │   ├── mapping/              entity_sources, attribute_sources, links
    │   └── code/                 entity_sources, attribute_sources, links
    └── dimensional/
        ├── model/                entity_sources, attribute_sources, links, entity_types, natural_keys
        ├── mapping/              entity_sources, attribute_sources, links
        └── code/                 entity_sources, attribute_sources, links
```

### The reference side

**Stated** means read straight off the code. **Derived** means you work it out by following the code through
aliases, CTEs, nested queries, unions and Python logic. **Given** means it comes only from the metadata.

Operational:

| File | Kind | How | Example (GRDM) |
|---|---|---|---|
| `scope.csv` | stated | Every table in a `bronze` schema that the code reads. | `gds_grdm_raw.sntl_x_country` |
| `entity_sources.csv` | stated | The Bronze tables each entity takes rows from. `is_driving` is `true` for the FROM table of each UNION branch, and `false` for tables joined for extra columns. Lookups are not entity sources. | `Entity`: `kics_entity_v1` and `sntl_x_entity` (driving), `kics_entity_security_merge_record_v1` (not driving) |
| `attribute_sources.csv` | derived | Each column of the final SELECT, and the Bronze columns that feed it. A constant has none. A lookup attribute's source is the child column the lookup joins on. | `Country.CountryISOCode` from `sntl_x_country.isocountrycode` |
| `relationships.csv` | stated and derived | A join where a column of one Bronze table equals a column of another (stated). Each lookup too, with the parent's column followed back through the parent's own file to its Bronze column (derived). | `kics_compliance_region_capability.capability_name` = `kics_default_capability.capability_name`, through `Capability` |
| `links.csv` | stated | Each lookup of another operational entity: the child's Bronze column it joins on (as for a lookup attribute's source), and the parent's driving table that feeds the column it joins to. One row per join column, so two lookups of one parent by two columns are two links. | `kics_compliance_region_capability.capability_name` to `kics_default_capability` |
| `natural_keys.csv` | given | Each natural key column in the metadata, as the Bronze column that feeds it. Never taken from the code. | |

Dimensional:

| File | Kind | How | Example (GRDM) |
|---|---|---|---|
| `entity_sources.csv` | stated | The Silver entities each Gold entity takes rows from. `is_driving` is `true` for the FROM entity of each UNION branch. Lookups of Gold dimensions are not entity sources. | `FactComplianceRegionCapability`: `ComplianceRegionCapability` and `ComplianceRegionCapabilityHistory` (driving) |
| `attribute_sources.csv` | derived | Each column of the final SELECT, and the Silver attributes that feed it. | `DimCapability.CapabilityName` from `Capability.CapabilityName` |
| `links.csv` | stated | Each lookup of a Gold dimension, with the Silver attribute it joins on (as for a lookup attribute's source). | `FactComplianceRegionCapability` to `DimCapability` by `ComplianceRegionCapability.CapabilityID` |
| `entity_types.csv` | stated | `fact` or `dimension`, as the user said in step 5. | `DimCapability` is a `dimension` |
| `natural_keys.csv` | given | Each natural key attribute in the metadata. Never taken from the code. | |

- Take wrappers such as `TRIM` and `LOWER` off the columns.
- A join to a schema labelled `other`, or on a constant (`ON SourceSystemName = 'KICS'`), is not a relationship.
- A Silver entity with no Bronze driving table, or a Gold entity with no Silver one, such as one generated in Python,
  gets no rows. Write it in `decisions.md`: it is not scored.

### The Atlas side

Read the snapshot in `input/atlas/`: `scope.jsonl`, `relationships.jsonl`, and one folder per entity under `silver/`
and `gold/`, each with `entity.jsonl`, `mapping.jsonl` and its `.sql`. Leave out every line with `"is_active": false`.

`scope.csv` comes from `scope.jsonl`, and `relationships.csv` from `relationships.jsonl`. The other files are written
once per stage, for operational from `silver/` and for dimensional from `gold/`:

| File | Model (`entity.jsonl`) | Mapping (`mapping.jsonl`) | Code (`.sql`) |
|---|---|---|---|
| `entity_sources.csv` | Each entity source. `is_driving` is its `is_driving_source`; if none of an entity's sources is marked, leave it empty for all of them. | Each item with role `source` in the table list. `is_driving` is `true` for the FROM of the sample query. | As for the reference code. |
| `attribute_sources.csv` | Each attribute source. | The sources each attribute line uses. You read them. | As for the reference code. |
| `links.csv` | Each link attribute and its parent, with the attribute's sources as the join columns. Operational: one row for each of its Bronze columns and each source table of the parent. | Each lookup join in the sample query, the same way. A sample query written partly in words gives none. | Each lookup join, the same way. |
| `entity_types.csv` | Dimensional only: each entity's `dimensional_entity_type`. | | |
| `natural_keys.csv` | The attributes marked `is_natural_key`. Operational: with the Bronze columns of their sources. | | |

When both sides are written, show the user how many rows each file has and which entities are not scored, and get
their OK before step 7.

## 7. KPIs

Work out only the models in `run.json`'s `compare`, and natural key match only for a model with metadata.

### Rules

- Everything is measured from the Bronze tables' point of view. Names are never compared.
- Only common tables count. On the reference side, an entity's driving sources decide what it is built from. On the
  Atlas side any source counts, so a different but valid model is not counted against Atlas.
- A table is **covered** at a stage when it is in that stage's `entity_sources.csv`.
- Each KPI writes one file in `results/operational/` or `results/dimensional/`, one row per item counted, with a
  `found_<stage>` column for each stage it covers: `true`, `false`, or empty when the item is not counted at that
  stage. The rows with `false` are what Atlas missed.
- Each Atlas step reads only the one before it, so the first stage where a number drops is the step to fix. Atlas
  builds each mapping's table list from its model, so in table coverage and link recall a drop at the mapping stage
  means a mapping is missing for that entity and system.

### Common tables

1. Read `extract/reference/scope.csv` and `extract/atlas/scope.csv`.
2. Write `results/scope.csv`, one row for each table in either scope:
   `schema_name, table_name, in_reference, in_atlas`.
3. The common tables are the rows where both are `true`.

### Operational KPIs

Each reads `extract/reference/operational/` and, for each stage, `extract/atlas/operational/<stage>/`.

**1. Relationship recall.** Did Atlas find the joins the real code needs? If it is low, look at the relationships step.

1. Read `relationships.csv` from both sides.
2. On each side, write each relationship with its two ends in alphabetical order (schema, table, column), so that
   A = B and B = A are the same row. Keep one row per relationship.
3. Keep the reference rows whose two tables are both common.
4. `found_relationships` is `true` when the same row is on the Atlas side.
5. Write `relationship_recall.csv`: the six Bronze columns, `found_relationships`.

**2. Table coverage.** Did Atlas use every table the real model builds an entity from? If it is low at the model,
look at subject areas first: a table in no area is never modeled.

1. Keep the reference `entity_sources.csv` rows with `is_driving` `true` whose table is common. Keep one row per table.
2. For each stage, `found_<stage>` is `true` when the table is covered at that stage.
3. Write `table_coverage.csv`: `schema_name, table_name, found_model, found_mapping, found_code`.

**3. Column coverage.** In the tables Atlas covers, did it keep the columns the real model keeps?

1. Keep the reference `attribute_sources.csv` rows whose table is common. Keep one row per column.
2. For each stage, leave `found_<stage>` empty when the column's table is not covered at that stage. Otherwise it is
   `true` when the column is in that stage's `attribute_sources.csv`.
3. Write `column_coverage.csv`: `schema_name, table_name, column_name, found_model, found_mapping, found_code`.

**4. Link recall.** Did Atlas connect the entities as the real model does? If it is low while KPI 1 is fine, the model
is not using the relationships Atlas found.

1. Keep the reference `links.csv` rows whose two tables are both common. Keep one row per child column and parent
   table, so each join column counts on its own.
2. For each stage, leave `found_<stage>` empty when either table is not covered at that stage. Otherwise it is
   `true` when the same child column and parent table are in that stage's `links.csv`.
3. Write `link_recall.csv`: `schema_name, table_name, column_name, parent_schema_name, parent_table_name,
   found_model, found_mapping, found_code`.

**5. Natural key match.** Did Atlas pick the same natural key? Only when metadata was given, at the model stage.

1. On each side, a key is the set of columns one entity has in one table: group `natural_keys.csv` by `entity_name`,
   `schema_name` and `table_name`.
2. Keep the reference keys whose table is common and covered at the model.
3. `found_model` is `true` when an Atlas key on the same table has exactly the same columns.
4. Write `natural_key_match.csv`: `schema_name, table_name, key_columns` (sorted, joined with `+`),
   `entity_name, found_model`.

### Dimensional KPIs

Gold reads Silver, so first follow each side's Gold back to Bronze through that same side's operational extract: the
reference's own, and Atlas's model stage for every Atlas stage.

1. A Gold entity's Bronze tables are the Bronze tables of the Silver entities it takes rows from. On the reference
   side, follow only driving sources, at both steps.
2. A Gold attribute's Bronze columns are the Bronze columns of the Silver attributes that feed it.
3. A link becomes one row for each Bronze column of the Silver attribute it joins on and each Bronze table of the
   parent.
4. A natural key becomes the Bronze columns of its attributes, and a kind (`fact` or `dimension`) goes to each Bronze
   table of its entity.

Then KPIs 2 to 5 above are worked out the same way on these rows, and one more:

**6. Fact or dimension match.** Did Atlas build the same kind of entity from each table? At the model stage. If it
is low, look at the Gold model step.

1. Keep the reference rows (Bronze table and kind) whose table is common and covered at the model.
2. `found_model` is `true` when an Atlas entity from the same table has the same kind. Building both kinds from one
   table is not counted against Atlas.
3. Write `entity_type_match.csv`: `schema_name, table_name, entity_type, found_model`.

### Totals

Write `results/kpis.csv`, one row per model, KPI and stage: `model, kpi, stage, found, counted, percent`.

- `counted` is the number of rows in the KPI's file with a value in `found_<stage>`, and `found` is the number that
  are `true`.
- `percent` is found divided by counted, times 100, with one decimal. Leave it empty when nothing is counted.

## 8. Report

Write `results/report.md`, one page for the user, from `kpis.csv`, `scope.csv` and the snapshot's `gds.json`. Details
stay in the result files; the report only says how good the Atlas model is and where to look.

1. Title: `# <project> (<tenant>): Atlas compared with the reference model`. Under it, the snapshot version, the
   snapshot date (the first ten characters of its id) and the models compared.
2. Scope, counted from `scope.csv`: ``Common tables scored: <n>. Only in the reference: <n>. Only in Atlas: <n>.
   The tables are listed in `scope.csv`.``
3. One section per model compared, with a table `| KPI | Model | Mapping | Code |` and one row per KPI in `kpis.csv`
   order. Each cell is the percent rounded to a whole number (half up). The first cell with a value also gives
   `(found/counted)`. A stage with nothing counted is `n/a`. A KPI with one stage has one cell.
4. **Where to look**: the three biggest losses across all models, biggest first, ties in table order. A loss is how
   far a KPI falls at a stage: from 100% at its first stage with a value, then from the last stage with a value. Only
   losses above zero count. Each line names the KPI, the stage and the Atlas step to look at, for example
   `- Operational column coverage drops from 95% to 80% at the mapping stage: look at the Silver mapping step.`
   With no loss, write `Nothing drops: every KPI is at 100%.`

Show the report to the user, and say that each KPI's file in `results/` lists what Atlas missed.
