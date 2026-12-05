# Subject areas

The AI groups the scope tables into business areas, like Sales or HR. An area decides which tables a
Silver or Gold Run works on.

## Flow

```mermaid
flowchart TD
    START(["Run subject areas"]) --> AI["AI groups the scope tables into areas"]
    AI --> DRAFT["Draft"]
    DRAFT --> REVIEW{"Person reviews<br/>can move tables"}
    REVIEW -- Apply --> EACH{"Where is each table?"}
    EACH -- "in one area" --> ONE["Modeled in that area's Run"]
    EACH -- "in several areas" --> MANY["Modeled in each of those Runs<br/>the same entity is built on,<br/>never copied"]
    EACH -- "in no area" --> NONE["Unassigned<br/>not modeled"]
```

## Decided

### The Run (`subject_area`)

The AI groups the scope tables into subject areas. Each area then gets its own Silver and Gold Run.

**How it runs.** The person presses Run with nothing to pick. One AI call covers the whole scope, without samples.
The answer is saved to `subject_area` and `subject_area_table`.

**Table change.** `project_config` gets `subject_area_target_column_count`, a whole number that defaults to 800.

| Input | Format | What it holds | Why the AI needs it |
|---|---|---|---|
| `systems` | JSON | the tenant and every system in scope | areas often span systems |
| `context_records` | grouped | `source_information` and `subject_area_requirement` | facts about the systems, and how the tenant wants tables grouped ("keep service cases in their own area") |
| `scope_tables` | rows | every scope table with its definition, Grain, row count, column count and current areas | definitions are what areas are built from; row counts tell big business tables from small code tables; column counts let the AI keep each area near the target size; current areas show the tables in no area yet |
| `subject_area_target_column_count` | number | the project setting: about how many columns one area should hold in total (default 800) | a guide only; it keeps each area's Silver Run, which reads every column of the area, at a workable size |
| `table_relationships` | rows | one row per pair of linked tables, with the linking columns; `same_code_list` links are left out, because a shared code list is no reason to group tables | linked tables usually belong together; the columns tell a business link (Contact.AccountId) from bookkeeping (a created-by column) |
| `existing_subject_areas` | JSON | the saved areas with their tables and locks, and `locked_out_tables`: tables a person took out of an area | a rerun builds on them; an empty area a person made is a domain to fill |

**First Run.** Every business table goes into at least one area, master data and code lists included, and a table
can be in more than one area (Account in both Sales and Service). The AI keeps a lifecycle (an order, its lines and
its history) together, and tables linked by `same_business_key` too, and leaves technical tables out.

**How areas are found (Nov 29, Maaz: no fixed number, a real process).** The AI finds the anchors (tables of one row
per main business thing, such as a customer or an order), makes one area per anchor named after it in PascalCase
(`Customer`, `SalesOrder`), adds what belongs to the anchor (history, lines, assignments, reviews, its own code
tables), and puts code lists several areas use in a `Reference` area as well as in each area that uses them. A table
may be in several areas when several need it, but big tables are not repeated without need. Each area aims to stay
near the target column count: a big area splits along its anchors, and an area under a quarter of the target is
tiny and joins the neighbour it links to most, until no area but `Reference` is tiny. The target is guidance in the
prompt; nothing checks it. (Nov 29 afternoon, Maaz: the overnight version added other areas' main tables to every
area and never merged tiny ones, which made 18 areas on GRDM. The Nov 28 sentences alone still gave 17 small areas;
with the quarter of the target as "tiny" it gave 9. Maaz chose the second.)

**Reruns.** Unchanged areas are left out. A table in no area goes into an unlocked area that fits, or a new one. An
area that is given back has its full table list, and keeps its definition word for word unless its boundary
changed. A locked area is shown but never changed and gets no new tables, so a table that belongs only there stays
in no area and SUBJECT-AREA-002 shows it. To rename an area, the AI switches the old one off and gives a new one.

**What it gives back.** A list of `subject_areas`:

| Field | What it holds |
|---|---|
| `subject_area_name` | the area's name, unique in the project |
| `subject_area_definition` | the area's boundary, which the Silver Run uses as its focus |
| `tables` | the area's complete list of tables |
| `is_active` | `false` only to switch a saved area off |

```json
{"subject_areas": [{"subject_area_name": "Sales",
  "subject_area_definition": "Customer companies, their contacts, and the deals we work on with them.",
  "tables": [{"object_schema": "salesforce", "object_name": "Account"},
             {"object_schema": "salesforce", "object_name": "Contact"},
             {"object_schema": "salesforce", "object_name": "Opportunity"}],
  "is_active": true}]}
```

**Rules.** SUBJECT-AREA-001: every table of an active area is in scope. SUBJECT-AREA-002 *(Warning)*:
every scope table is in an area.

### Also decided

- The AI groups the tables. The person can change the groups: in the web app, New area and Edit area take the area's
  name, status, definition and its tables (ticking a table adds it and keeps it in its other areas), and an
  Unassigned table has Put in an area. Each is a draft.
- A table can be in more than one area.
- A table in no area is not modeled. SUBJECT-AREA-002 warns about it.
- No area is a table's "home". See [silver-model.md](silver-model.md).
- The step can be run again, with no restrictions.
- No sample values are used here.

### The order to run the areas in (Nov 30, Maaz)

- The Run Silver Model and Run Gold Model dialogs list the areas in a suggested order (`subject_areas.run_order`),
  numbered, each with its last Run of that model (Applied, Draft waiting, Rejected, No change, Failed or Not run).
  Whether entities are built says less: a Run for one area also builds entities from tables other areas share.
- The order: an area after the areas its tables point at with a foreign key (the relationships step), because a Run
  links to the entities already built and makes a placeholder for a parent that is not. When areas point at each
  other, the one the others point at most goes first; areas that could go at the same point go most pointed-at
  first, then by name. Only a suggestion: any area may be run at any time.

## Built (Nov 28)

- `core/subject_areas.py`, with the starter prompt `database/seed/prompts/subject_area.md`.
