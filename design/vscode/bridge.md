# Bridge: the snapshot folder

What the AI in VS Code pulls, reads, edits and pushes: one folder of files for a project, or for a tenant's metadata.
How pull and push move the files is in `docs/design.md` ("Bridge") and `design/operations/change-sets.md`.

## Flow

```mermaid
flowchart LR
    PULL["pull"] --> FOLDER["snapshot folder<br/>.rows to read<br/>.jsonl and .sql to edit"]
    FOLDER -- "AI edits in place" --> FOLDER
    FOLDER -- "push" --> LOAD["load: each .jsonl line<br/>becomes one record"]
    LOAD --> DRAFT[("draft change set")]
    DRAFT -- "check" --> PROBLEMS["problems.json<br/>rule, file, line"]
    PROBLEMS --> LW["Local Workbench"]
    FOLDER --> LW
```

## Decided (Nov 28, Maaz)

**Three kinds of file.**

| File | The AI | Holds |
|---|---|---|
| `.rows` | reads | Facts it cannot change: columns, profile counts, samples, overviews. Same rows format as the web Run inputs, built by the same `core/` code |
| `.jsonl` | edits | What it can change, one database row per line |
| `.sql` | edits | SQL code |
| `.md` | reads | The README, and each step's prompt in `prompts/` |

The push reads only `.jsonl` and `.sql`. Files starting with `_` are overviews, worked out at the pull.

**Project snapshot.** In the examples ACME is the tenant, Sales the project, SALES_APP a source system and
`sales.orders` one of its tables.

```text
ACME-Sales/
├── gds.json                    project and version, sent back with the push
├── README.md                   the rules, for the AI
├── _overview.rows              every table and subject area, one line each
├── _link-columns.rows          every table's key columns
├── _codes.rows                the codes the files use (context types, entity types, ...), with what each means
├── settings.jsonl              the project's name and description, and its settings
├── scope.jsonl                 the tables in scope
├── subject-areas.jsonl         subject areas and their tables
├── relationships.jsonl         relationships between tables, one file for the project
├── context_records/
│   └── agent.jsonl             one file per context type: its context groups and context records
├── prompts/
│   └── operational.md          one file per step: the prompt its web Run uses, to read (Nov 29)
├── tables/
│   └── sales/
│       ├── orders.rows         columns, counts, samples
│       └── orders.jsonl        definition, Grain, one line per column
├── silver/
│   ├── _entities.rows          every Silver entity, one line each
│   └── silver_sales/
│       └── SalesOrder/         one folder per entity
│           ├── entity.jsonl      the entity, its sources, attributes and links
│           ├── mapping.jsonl     its mapping for each source system
│           ├── validation.jsonl  its validation checks for each source system
│           ├── code-starter.txt  the starter SQL a code Run completes, from the mapping, to read (Nov 29)
│           └── sales_order.sql
├── gold/                       same as silver/
├── snapshot.zip                clean copy, never pushed
└── problems.json               the last check's problems, never pushed
```

**Metadata snapshot.**

```text
ACME-metadata/
├── gds.json
├── README.md
├── _connections.rows                  systems and connections, read only
├── tables/
│   └── ACME.SALES_APP.sales_prod/     one folder per connection
│       ├── _tables.rows               every table, one line each
│       └── sales/
│           └── orders.jsonl           the table, its columns and its lineage
└── operational/                       as in the web app
    └── SALES_APP/
        ├── copy_groups/daily_load.jsonl
        ├── member_groups/companies.jsonl
        └── process_groups/bronze.load_to_bronze.jsonl
```

In metadata the catalog itself is edited, so a table has only a `.jsonl` file. "Operational" here means the copy,
member and process groups, not the Silver model; the README says so.

**An edit file** (`tables/sales/orders.jsonl`, shortened):

```text
{"file":"table","object_schema":"sales","object_name":"orders"}
{"part":"object_enrichment","object_definition":"Orders placed by customers.","object_grain":"One row per order.","is_active":true}
{"part":"attribute_enrichment","attribute_name":"order_number","attribute_definition":"The order's number.","is_pii":false,"is_active":true}
{"part":"attribute_enrichment","attribute_name":"order_date","attribute_definition":null,"is_pii":null,"is_active":true}
```

- Line 1 says what the file is about. Every other line is one database row: `part` is its table, the other fields
  are its exact column names, and other rows are named by names and codes, never ids.
- The pull writes empty lines (`null`) for columns not yet enriched and attributes not yet mapped, for the AI to
  fill in. An empty line changes nothing.
- Removed rows are in the snapshot with `"is_active": false`, so the AI sees them and can bring one back.

**Changes.** A push only creates, updates or switches off; it never removes anything.

| To | The AI |
|---|---|
| Add | adds a line, or fills in an empty one |
| Change | edits the values on the line |
| Switch off | sets `"is_active": false` |
| Bring back | sets `"is_active": true` |

A missing line, field or file changes nothing, everywhere, including an area's tables and an entity's sources
(where web Runs switch missing rows off). So a line a small model drops by mistake loses nothing.

**Names.** Inside a project a table is named by schema and name only. No two scope tables share a schema and name
(SCOPE-005, Approved Nov 28). File names come from the names; a character
a file name cannot hold becomes `_` plus a short code. The server goes by the names inside the files.

**Push.** The load reads every `.jsonl` line as one change set record and takes a code file's SQL from its `.sql`
file. A line it cannot read stops the load, and the error names the file and line. Each problem from the check names
its rule, file and line.

**Local Workbench.** Shows every `.rows` and `.jsonl` file as a table, and the problems from `problems.json`, each
linked to its file and line, as the files are on disk.

## Decided when we build it

- How the Local Workbench reaches the folder. Decided together with the helper script and the Extension Bridge, when
  they are built, since the three go together (Nov 29, Maaz).
- Step 4c builds the scope part first: `gds.json`, `README.md`, `scope.jsonl` and the metadata snapshot.
- Built so far (Nov 29): `settings.jsonl` (parts `project` and `project_config`), `scope.jsonl`,
  `context_records/<context type>.jsonl` (its groups, then their records), `subject-areas.jsonl` (areas, then their
  tables), `relationships.jsonl`, and for each active scope table `tables/<schema>/<table>.rows` (the table and its
  columns with type, position, meta data mark, profile counts and samples, as `core/blocks.py` writes them for Runs)
  and `.jsonl` (its first line names the table; then the table's enrichment and one line per column), and the
  Silver and Gold folders, one per entity: `entity.jsonl` (the entity, its attributes in order, its entity and
  attribute sources, its links), `mapping.jsonl` (each source system's mapping, its lines, and an empty line for each
  attribute not mapped yet), `validation.jsonl` (each system's group and checks) and each code file's `.sql`. Each
  `.jsonl` starts with a line naming the entity; a `.sql` takes its entity from the folder's files and its file name
  from its own. Which systems a code file covers is not in the folder: a Run sets it. On a push the lines after a
  file's first line take its names, and an empty line (every value null) is skipped. GRDM project 1 pulled and
  pushed back unchanged: 879 files, 30 parts, no change.
- The overviews (Nov 29): `_overview.rows` is every active scope table (schema, name, system, rows, columns,
  definition, subject areas) and then, after a blank line, every subject area (name, definition, table count);
  `_link-columns.rows` is every column marked natural key, surrogate key or foreign key candidate; each model's
  `_entities.rows` is every active entity (schema, name, type, load order, attribute count, definition). The README
  says to read them first, and lists every `.jsonl` file with its parts and fields from `core/parts.py`.
- Each step's prompt (Nov 29, Claude overnight, for Maaz to check): `prompts/<step>.md` is the prompt the step's web
  Run takes (the tenant's default, else the global one, `prompts.default_version`), headed by the context files the
  step reads (`prompts.NOTE_TYPES`). The plugin's skills send the AI there, so VS Code and the web app follow the same
  conventions and a tenant's own prompt changes both (`design/vscode/plugin.md`).
- What a Run adds by itself is in the files too (Nov 29, found by running every step through the plugin): each entity
  folder with an applied mapping has `code-starter.txt`, the starter SQL `core/code.py` builds for a code Run, and the
  validation prompts' files name the pass condition a Run gives every check (`validation.PASS_CONDITION`). Neither is
  pushed.
- The metadata snapshot (Nov 29): `snapshot.create(..., kind="metadata")` for a tenant. `tables/<tenant>.<system>.<connection>/`
  holds a `.jsonl` per table of the tenant (its first line names the table; then the `object` line, its `attribute`
  lines, and the `ingestion_object_mapping` and `ingestion_attribute_mapping` lines that load it, with their `source_`
  and `target_` names) and an `_tables.rows`; `operational/<system>/copy_groups/<name>.jsonl`, `member_groups/` and
  `process_groups/<zone>.<name>.jsonl` hold each group with its copies, members or processes; `_connections.rows`
  lists the connections and their table counts. gds.json carries `metadata_version`; a push built on an older one is
  CHANGE-SET-007. GRDM's catalog (228 tables, 5,403 columns, 114 lineages, 2,643 column pairs) pulls in 0.2 s and
  pushes back with no change. A file of several parts names each line's
  part in `"part"`; a file of one part does not. A push stops at a `.jsonl` file the server does not read.
