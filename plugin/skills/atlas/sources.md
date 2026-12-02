# Set up and know the sources: scope, settings, profiling, enrichment, relationships, subject areas

These steps decide what every later step stands on. A wrong Grain or key here shows up as a wrong natural key, a
missing link or a broken lookup three steps later, so take the time here.

## Scope (`scope.jsonl`)

One line per table the project works on, named by tenant, system, connection, schema and name, as the table's
folder in the catalog names it. To suggest tables, pull the tenant's metadata snapshot (its Bronze copies sit in the
folder of its data lake connection, which `list_tenants` names), read the `_tables.rows` files, and suggest tables
with why. Only Source and Bronze tables can be in scope, of the project's tenant or a global tenant, and no two with
the same schema and name (`rules/scope.md`). The load SQL filters its driving table by batch, so scope normally holds
the Bronze copies, which carry the batch column.

Leave out technical tables (load logs, audit trails, backups such as `*_bk`, helper tables), and say which you left
out and why.

## Settings and context

A new project has only its schemas. Before the Silver model it needs the rest of `settings.jsonl`: the naming
instructions, the SCD type and the audit columns of each model, and whether samples may be stored. Ask for them in
one message, suggesting another project's settings when the tenant has one (pull it to read them). Ask too for the
team's rules (naming, keys, history, code lists), and save them as context records (Keep what you learn, in the
skill).

## Profiling

`start_profiling_run` measures each scope table's columns: row, null, blank and distinct counts, lengths, and sample
values when the project allows storing them. It needs the tenant lock and applies its own change set (no review),
then pull again. A table with a batch column is measured only on the batches you give: ask the person which, and
prefer a full load over an incremental one, whose rows are only what changed. Say which batches the numbers are from.

In `tables/<schema>/<table>.rows`, look for: the key (no nulls, `distinct_count` equal to `row_count`), code lists (a
handful of distinct values), flags and dates kept as text, numbers with leading zeros, and columns that are always
empty. An empty column is still kept in Silver: it may fill later.

## Enrichment (`tables/<schema>/<table>.jsonl`)

For each table, an `object_enrichment` line:

- `object_definition`: one or two plain sentences on the real things the rows are about, as a data dictionary says
  it: "Customer companies: each company we sell to or work with." No column lists, no system name, nothing about
  loading.
- `object_grain`: "One row per <thing> (<key columns as the table spells them>)." A history or version table's key
  adds its time or version column: "One row per account per change (acct_id, valid_from)." When no single column is
  unique, name the smallest set that is.

For each column, an `attribute_enrichment` line:

- `attribute_definition`: what it holds in business terms ("The company the contact works at."), never "AccountId
  column" or "Foreign key to Account".
- `attribute_inferred_data_type`: the Databricks type its values really have. Text holding `2024-01-31` is `DATE`;
  `0`/`1` or `Y`/`N` is `BOOLEAN`; codes with leading zeros stay `STRING`.
- `is_natural_key`: every column the Grain names. `is_surrogate_key`: a running number the source assigns with no
  business meaning.
- `is_foreign_key_candidate`: holds another record's id, code or key. Look past role words: `ship_to_customer_id`
  points at a customer, `created_by` and `approved_user` at a user. A status word, a name or free text is not one.
- `is_nullable`: true when any null or blank is counted, or the meaning allows it. `is_pii`: personal data about a
  person (name, email, phone, address, birth date, national id, free text about them); an id alone is not.

The lake's technical columns (marked `is_meta_data`, or named like a batch id, a lake row id such as `<table>_bz_id`,
an ingestion time or a validity flag) get a definition and false for the three key marks. With no profile, work from
the names and say only what they support; give `null` when you cannot tell. Keep a saved definition that is good.

## Relationships (`relationships.jsonl`)

A relationship links a column of one scope table to the column it refers to. Its kind decides the Silver model:

| Kind | Means | Becomes in Silver |
|---|---|---|
| `foreign_key` | a row refers to another record, or to a row of its own table (a manager id) | a link attribute |
| `extension` | the table only adds columns to another table's rows, one for one, same key | one entity from both |
| `same_business_key` | both rows are the same real thing kept in two systems | one entity fed by both systems |
| `same_code_list` | two columns hold codes from the same list, and no code table for it is in scope | one shared code entity |

How to find them, table by table:

1. Candidates: the columns marked `is_foreign_key_candidate`, and others named like a reference (`_id`, `_code`,
   `_key`, `_number`, `_by`) or naming a thing another table is about.
2. The target is the table with one row per that thing (its Grain says so), at its key column; the main table, not
   its history.
3. Check the evidence: names and definitions agree, types fit, samples look alike (`0000012345` against `12345` still
   matches). A column that can hold two kinds of record gets a link to each.
4. A table's own key points nowhere, except: a history table's key points at its main table (`foreign_key`); a table
   that extends another (`extension`); the same thing in another system (`same_business_key`).
5. Never link on technical columns or free text. A reference made of two columns gets one link per column. A link
   between two keys, and a `same_code_list` link, is written once, from the table whose `schema.name` sorts first.
6. `inferred_cardinality` from this column to the target: `many_to_one`, `one_to_one`, or `unknown` when a side is
   not profiled.

When the SQL policy allows, settle a doubtful link with one query: count the source values with no match in the
target. Record what you found in the link's `validation_*` fields (`validation_result` is `supported`,
`inconclusive` or `unsupported`); the Silver step reads it.

## Subject areas (`subject-areas.jsonl`)

An area is a set of tables modeled together. It decides what one Silver batch covers, nothing more.

1. Find the anchors: tables with one row per main business thing that people create, change and track (a customer,
   an order, an employee), which many tables refer to. Code tables, histories, lines and assignments are not anchors.
2. One area per anchor, named after the thing, PascalCase, singular, in full words: `SalesOrder`. The same thing in
   two systems is one anchor.
3. Add what belongs to it: its history, lines, details, assignments, events, and the code tables only it uses. A
   table that refers to several anchors goes with the one it describes.
4. Code tables several areas use go in an area named `Reference`, and also in each area that uses them.
5. Keep each area near the project's `subject_area_target_column_count` in total columns: split a big area along its
   anchors, and join an area under a quarter of the target into the neighbour it links to most.

Every business table goes in at least one area (`SUBJECT-AREA-002` warns otherwise). Model the areas in an order
where an area comes after the areas its tables point at, so parents exist before their children.
