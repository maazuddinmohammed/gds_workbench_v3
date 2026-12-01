# The facts

An evaluation compares facts, not code. The facts are short lists in one fixed shape. The agent reads code and writes
what it finds into these lists; the script `scripts/kpis.py` writes the lists it can read from Atlas's records and does
all the counting. Both sides fill the same lists, so they compare one to one, and the same facts always give the same
numbers.

## The folders

```
<working folder>/
  atlas-reference/<name>/                 one reference: prepared once, checked by the person, reused for every run
    reference.json                        what the reference is (below)
    notes.md                              each quirk met in the reference code, one `## ` heading each
    code/operational/                     the reference's Silver code, as the person gave it
    code/dimensional/                     the reference's Gold code
    metadata/                             what the person gave besides code, such as natural keys
    facts/                                the reference's facts, written by the agent
  atlas-evaluation/<tenant>-<project>-<YYYY-MM-DD-HHMM>/   one run
    run.json                              which reference, which models
    snapshot/                             the Atlas project, pulled here
    facts/                                Atlas's facts: the script writes the model stage, the agent mapping and code
    results/                              written by the script: kpis.csv, one file for each KPI, report.md
```

`reference.json`:

```json
{"name": "grdm", "code": "where the code came from", "fact_or_dimension": "how a Gold table is told to be a fact or a dimension, for example by its Fact or Dim prefix", "checked": "2026-12-01"}
```

`checked` is the day the person checked the facts; empty until then. `run.json`:

```json
{"reference": "/full/path/to/atlas-reference/grdm", "compare": ["operational", "dimensional"]}
```

`compare` names the models the reference has code for. Run the script with `python3 kpis.py <run folder>`.

## The lists

Every list is a CSV file with a header row, written with a CSV writer so that a value with a comma is quoted. The last
column, `file`, is the file the row was read from (relative to `code/` or `snapshot/`), so anyone can check it. A list
that has nothing to say is left out: a missing list is an empty one. Case and spaces around a value do not matter.

Silver lists are in **Bronze terms**: tables and columns of the Bronze tables (the project's scope). Gold lists are in
**Silver terms**: entities and attributes of the same side's Silver model. The script follows Gold down through that
Silver model to Bronze. Silver and Gold names are each side's own and are never compared with the other side's: only
Bronze tables and columns are.

| List | One row for | Columns, then `file` |
|---|---|---|
| `scope.csv` | each Bronze table the code reads in any way: rows from it, a join to it, a lookup in it | `schema_name, table_name` |
| `relationships.csv` | each relationship in Atlas's relationships list | `schema_name, table_name, column_name, other_schema_name, other_table_name, other_column_name` |
| `operational/entity_sources.csv` | each Bronze table an entity reads; `is_driving` is `true` when the entity takes its rows from it (the `FROM` table of the file, or of each `UNION` branch), `false` when it is joined to it | `schema_name, table_name, is_driving, entity_name` |
| `operational/attribute_sources.csv` | each Bronze column that reaches an attribute, copied or used in an expression; for an attribute looked up through a join, the column the lookup joins on | `schema_name, table_name, column_name, entity_name, attribute_name` |
| `operational/joins.csv` | each join, as its two columns in Bronze terms (below) | `schema_name, table_name, column_name, other_schema_name, other_table_name, other_column_name, entity_name` |
| `operational/natural_keys.csv` | each attribute of an entity's natural key | `entity_name, attribute_name` |
| `operational/calculated_columns.csv` | each attribute that is computed, not copied; its inputs are its rows in `attribute_sources.csv` | `entity_name, attribute_name, expression` |
| `dimensional/entity_sources.csv` | each Silver entity a Gold entity reads; `is_driving` as above | `silver_entity_name, is_driving, entity_name` |
| `dimensional/attribute_sources.csv` | each Silver attribute that reaches a Gold attribute | `silver_entity_name, silver_attribute_name, entity_name, attribute_name` |
| `dimensional/joins.csv` | each join, as its two columns in Silver terms; the attribute is empty when the column is not a Silver attribute, such as a surrogate key made in Gold | `silver_entity_name, silver_attribute_name, other_silver_entity_name, other_silver_attribute_name, entity_name` |
| `dimensional/entity_types.csv` | each Gold entity, `fact` or `dimension` | `entity_name, entity_type` |
| `dimensional/natural_keys.csv` | as for Silver | `entity_name, attribute_name` |
| `dimensional/calculated_columns.csv` | as for Silver | `entity_name, attribute_name, expression` |

A Silver join in Bronze terms: a join to another Silver or Gold table is followed one hop to the Bronze table and column
behind it. When that column has no Bronze column behind it (a surrogate key), write the Bronze table the parent entity
takes its rows from, with the column left empty. A column joined to itself is not a join.

## Who writes which list

| List | Reference `facts/` | Atlas `facts/`, model stage | Atlas `facts/`, mapping and code stages |
|---|---|---|---|
| `scope.csv` | agent, from the code | script, from `scope.jsonl` | |
| `relationships.csv` | | script, from `relationships.jsonl` | |
| `entity_sources`, `attribute_sources`, `joins` | agent, from the code | script, from each `entity.jsonl` | agent, from each `mapping.jsonl` and `.sql` file |
| `natural_keys.csv` | agent, from the person's metadata only, never from code | script | |
| `calculated_columns.csv` | agent, from the code | | |
| `entity_types.csv` (Gold) | agent, by the person's rule in `reference.json` | script | |

Atlas's lists go under a stage folder: `facts/operational/model/`, `facts/operational/mapping/`,
`facts/operational/code/`, and the same under `facts/dimensional/`. The reference's lists sit straight under
`facts/operational/` and `facts/dimensional/`.

How the script reads Atlas's model: a link joins the Bronze columns of its attribute to the tables the parent entity
takes its rows from, and an entity joins each table it joins to the tables it takes its rows from. The model does not
hold the column at the other end, so that column is left empty, and an empty column meets any column of the same table.
Only active records count.

## What the script writes

- `facts/scope.csv`, `facts/relationships.csv` and each model's `facts/<model>/model/` lists, from the snapshot.
- `results/scope.csv`: every table in either scope, and whether it is in the reference and in Atlas. Only the tables in
  both are scored.
- `results/<model>/<kpi>.csv`: one row for each reference item, with `found_<stage>` true or false at each stage. A
  row with false is what Atlas missed.
- `results/kpis.csv`: each KPI's found, counted and percent at each stage.
- `results/report.md`: one page for the person.
