# Plan

## Where we are

Everything but the deploy and the pipelines screens is built and tested locally (Nov 18 to 29): the database
(install, seed and starter prompts), `core/`, the web app with every page of the Atlas prototype, the MCP server with
all 20 tools, the Atlas plugin (the `atlas` skill with its own guide to Atlas since Dec 2, `atlas-evaluation`, a
guided start, the helper script and the Local Workbench), the
Atlas Bridge extension, and `scripts/build.py` for the four uploads. How each part works is in `design/`, the
decisions in `docs/design.md`, the rules in `docs/rules/`. The history of each step is in git and its pull request.

Every AI step (enrichment, relationships, subject areas, Silver and Gold models, mapping, code, validation) runs from
the web app's Run button and from VS Code through the plugin. Both GRDM projects were run end to end through the
OpenAI API, and fresh Claude Code sessions did every step on all 93 GRDM tables with only the plugin. The eight
prompts were rewritten, fixed after the plugin's full GRDM run and scored against v2's GRDM code on Nov 29
(with the evaluation guide of then, now the plugin's `atlas-evaluation` skill; run folders in the git-ignored
`atlas-kpi/`). The latest Luna run: 9 subject areas, every
scope table but one code table modeled, 0 of 93 Gold mappings invalid SQL, fact or dimension 82%, and the User entity
only partly filled in (Next, item 11). Decisions Claude made
for Maaz to check are marked "for Maaz to check" in `docs/design.md` and `design/vscode/plugin.md`.

The first deployment started Nov 29 evening from a Windows VM (`docs/deploy.md`). It fixed building and installing
on Windows (#123), the database password paste and a profiling Run that hung instead of failing (#124), and added
**Cancel run** (#125) and `database/manual/project_settings.sql`. Still not tried: profiling and
`execute_databricks_sql` on a real workspace, Foundry Runs, storage links, Copilot with the plugin.

The web app is moving to the prototype Maaz and Claude built together in December, one piece per pull request (Next,
item 0). Piece 1 is in: the prototype's stylesheet and frame (the sidebar with the project's path and its dots, the
path bar, the drag-and-fold sidebar), the start page, and five themes with a switch, Navy by default. Piece 2 adds
the shared list page (tabs, filters, table, quick view), tags and pop-ups, with Projects, Access, Create project and
the draft pop-up moved onto them. Piece 3 is Home: the drafts waiting, the tenant lock and the systems. Piece 4 is Review and the change set page.
Piece 5 is Catalog: the catalog's groups and sheets on the list page, a table's page, and the GDS Export pop-up and
Import panel in the prototype's look, so they take the theme. Piece 6 is the project's Overview and Settings, with a banner for
each draft waiting. Piece 7 is Scope and Context: rows picked for the selection bar, the Add tables pop-up, the
context groups and a group's page, and the prototype's edit pop-up. Piece 8 is the Runs panel: the Run pop-up and
menu, Activity with each Run's overview, log, AI usage and draft, and a Run's page. Piece 9 is Profiling,
Enrichment, Relationships and Subject areas: their lists, quick views, records' pages and edit pop-ups. Piece 10 is
the Silver and Gold models: areas with their last build, entities, links, an entity's page and Edit definition.
Pieces 11 to 14 (mapping, code and validation, Prompts, the cleanup) finished the move on Dec 5.

Since Dec 7 the Silver model has a **diagram** (`design/workflows/silver-model.md`): one subject area per tab, Lineage
(tables in scope, Silver, Gold) or Links (Silver by load order), by tables or columns, a side panel in words with
each system's mapping line, and Pick tables to draw only chosen tables and entities from any layer.

Since Dec 11 a project's Settings have a **default environment** (`docs/design.md`, "Default environment"):
profiling and the plugin's SQL use the tenant's data lake in it unless a Run or query names another; empty means dev.

Since Dec 12 the Silver and Gold mapping pages have a **mapping workbook** (`design/shared/mapping-workbook.md`): Export
writes one source system's mappings to Excel, one sheet per mapping in v2's layout, and Import reads the file back into
a draft that only updates saved mappings, checked by IMPORT-004 to 006. A locked mapping keeps its lines
(CHANGE-SET-005). Tried locally: export, an unchanged and an edited import, a refused name and a sheet not OK.

Since Dec 12 Scope's **Add tables** pop-up has a working Tenant filter (the project's tenant or one global tenant), and
its System list is the systems those tables come from, global tenants' included. Tried locally on both zones.

Since Dec 12 a step with no Run, such as work pushed from VS Code, shows a green dot and Completed on the Overview once
it has rows, as Scope and Context did (`docs/design.md`, "The frame").

Since Dec 12 profiling reads a table whose connection has a **foreign catalog** through it, by its names there, on the
same data lake connection (`design/workflows/analysis.md`), so Source tables in scope can be profiled.

## Next

0. Move the web app to the prototype built with Maaz (Dec 5, `docs/design.md` "The prototype built together becomes
   the app"), one pull request per piece: 1 the frame, start page and themes (done); 2 the shared list page, quick
   view, tags and pop-ups, with Projects, Access and the draft pop-up (done); 3 Home (done); 4 Review and the change set
   page (done); 5 Catalog with import and export (done); 6 the project's Overview and Settings (done); 7 Scope and
   Context (done); 8 the Runs panel (done); 9 Profiling, Enrichment, Relationships and Subject areas (done); 10 the
   Silver and Gold models (done); 11 Silver and Gold mapping (done); 12 code and validation (done); 13 Prompts (done); 14 the cleanup (done). Then Maaz picks one theme after a demo.
   Dec 7: Home's tenant lock moved to the left (#172), and the browser tab and the Bridge got the navy Atlas icon
   (Bridge 1.0.2, #173). The Silver diagram, drawn first in the artifact "Atlas prototype · Silver diagram", is in the
   app (#174 to #176): Diagram on the Silver model, Lineage on a Silver entity's page. Still to do: Maaz tries it on
   his data; a Gold diagram, and a Source to Bronze lane, wait for his call.
1. Review the decisions marked "for Maaz to check" in `design.md`, and the GRDM results in the thread summary.
2. Rate limits: Sol's biggest subject area hit OpenAI's 1M tokens per minute twice (Runs stop, as designed). Either
   lower `subject_area_target_column_count` for GRDM (Luna's 11 areas averaged about 270 columns, close to v2's 13
   submodels), or decide that a Run may wait out a rate limit (a kind of retry, so yours to approve).
3. Try `execute_databricks_sql` on a real workspace, with item 4's connection values.
4. Try profiling on a real workspace (seed the connection parameters `databricks_host_name`, `databricks_http_path`,
   `databricks_token`) and the snapshot links on the real storage account.
5. Try the Atlas plugin with Copilot in VS Code (built Nov 29, `plugin/README.md`; Claude Code with it is proven
   locally, and adds it from its `/plugins` panel since Dec 1): on the local server (build with
   `--mcp-url http://127.0.0.1:8001/mcp`), then on Azure (storage links, the extension's Microsoft sign-in). Claude
   Code on Azure signs in with its own Entra app since Dec 1 (`docs/deploy.md`), tried from the Windows VM on Dec 4
   through the company proxy (`docs/claude-code.md`).
   The plugin was rewritten on Dec 2 (one `atlas` skill with its own guide to Atlas, item 14): try it on real work,
   and check its guide against how the GDS framework really loads (`loads-and-debugging.md` is inferred from the
   metadata).
6. Tenant Access edits roles, MCP access and locks (Nov 29). Prompts (Nov 29): a tenant copies a prompt and saves versions of its own
   (Developers and Tenant Admins); a Tenant Admin sets the default. A Super Admin saves versions of a global prompt and
   sets the global default (PROMPT-002).
   Settings, name and description save through a change set (Nov 29, Maaz); the page edits all of them.
7. A tool Run stopped part way (rate limit, max turns) can leave an entity with no attributes, and its draft then
   cannot be applied until a person takes those records out. Decide whether the draft should leave out such entities.
   On Nov 29 a Silver area of 19 tables hit Luna's 2M tokens per minute, and three calls failed on a connection error:
   no retries, as designed.
8. Not built yet: splitting a mapping of more than 100 attributes, a reason column for unmapped attributes (the reason
   is in the Run log only), Apply checking the upload number.
9. Step 5e: build and deploy by hand when ready, following `docs/deploy.md`. The GRDM results live only in the local
   `gds_local` database (`load_grdm.py --fresh` wipes them).
10. The GRDM samples are made up table by table, so a column and the key it points at show different values; the
   relationships step rightly rejects such links. Tonight's test projects cleared them from the relationships step on.
   Real samples, or none, give a truer test.
11. Not tried yet (Nov 29, Maaz: add it, no rerun): the Silver prompt's check now also asks that each business
   column of an area table feeds an attribute. On the last Luna run, User, made as a keys-only parent by an earlier
   area, got only 21 of its 97 columns from its own area (Silver columns 89%).
12. The evaluation as a plugin skill (Dec 1, Maaz; `docs/design.md`, Evaluation): the facts and the counting script
   `plugin/scripts/kpis.py` (done), the skill `atlas-evaluation` (done, tried on GRDM in a fresh session: the same
   tables scored and close numbers to Nov 29), and the old `evaluation/` guide and prompt removed (done).
13. GDS export and import on the Metadata page (Dec 1, Maaz; `design/shared/gds-workbook.md`), one pull request at a
   time: the export in `core/` (`core/gds.py`, done), the export on the page (`Gds.tsx`, done), the import in `core/`
   (done: the check with rules IMPORT-001 to 003 and the draft; Reference stays export only), the import on the page
   (done).
14. The plugin as the assistant for the whole work (Dec 2, Maaz; Claude overnight, for Maaz to check): one `atlas`
   skill with a short reference file per kind of work (how Atlas works, the sources, Silver, Gold, mapping and load
   SQL, validation checks, the catalog, loads and debugging), the rules copied in at build, and the step prompts out
   of the snapshot (`design/vscode/plugin.md`). The start asks what, where and which folder, with a grouped menu; no
   sub-agents unless asked. Tried in fresh Claude Code sessions on GRDM and ACME (results in the pull request).
   Then (Dec 2, Maaz) isolated tests with Sonnet and Haiku: two new projects taken step by step from scope to Gold
   SQL, catalog requests, and requests on existing projects; the fixes are in the same pull request (#152). Then
   (Dec 2, Maaz) the process types `SQL` and `Notebook` are seeded, and every process group runs after a copy group.
15. A draft opens in a pop-up with Apply, Reject and Show details, instead of moving to the review page (Dec 4, Maaz;
   `docs/design.md`, Web app). Tried locally on Scope, the Overview banner and a GDS import (done).
16. The mapping workbook on the Silver and Gold mapping pages (Dec 11, Maaz; `design/shared/mapping-workbook.md`), one
   change at a time: the export in `core/` (`core/mapping_workbook.py`, done), the export on the page (done), the mapping's
   page showing the surrogate key's row (done), the `file_import` draft source with CHANGE-SET-005's wider wording (done), the
   import in `core/` (IMPORT-004 to 006, approved Dec 11, and the draft, done), a locked mapping's lines blocked by
   CHANGE-SET-005 (Dec 12, Maaz, done), the import on the page (done).
17. Foreign catalogs (Dec 12, Maaz): profiling reads a table through its connection's foreign catalog (done). Left for
   later (Maaz: profiling only): the plugin's project files naming each table as Databricks reads it, for
   `execute_databricks_sql`, and a global tenant's Bronze tables profiled in their own tenant's catalog, not the
   project tenant's.

## Database files (same pattern as v2: one schema per area, numbered files)

Every step that adds a schema or table also adds its drop line to `00_preflight.sql` and its name to
`99_verify_install.sql`.

| File | Schema | Holds | Step |
|---|---|---|---|
| `00_preflight.sql` | | commented-out drops for a fresh install; stops unless the database is clean | 1a |
| `01_reference.sql` | `reference` | fixed lists (system types, zones, connection types, ...) | 1b, 1c |
| `02_core.sql` | `core` | lanes, tenants, catalog, pipelines | 1a, 1b, 1c |
| `03_security.sql` | `security` | users, tenant members, tenant locks | 1a |
| `04_project.sql` | `project` | projects, settings, schemas and scope (project lock is a field) | 1d |
| `05_project_context.sql` | `project` | Notes: context groups and context records | 1d |
| `06_workflow_analysis.sql` | `workflow` | profiles, sample values, enrichment, relationships | 1d |
| `07_workflow_subject_area.sql` | `workflow` | subject areas | 1d |
| `08_workflow_operational.sql` | `workflow` | operational model (Silver) | 1e |
| `09_workflow_dimensional.sql` | `workflow` | dimensional model (Gold) | 1e |
| `10_workflow_mapping.sql` | `workflow` | operational and dimensional mapping | 1f |
| `11_workflow_code.sql` | `workflow` | operational and dimensional code | 1f |
| `12_workflow_validation.sql` | `workflow` | operational and dimensional validation groups and checks | 1f |
| `13_application_change_sets.sql` | `application` | change sets (one document per table) | 1g |
| `14_application_prompts.sql` | `application` | prompts (global or per tenant) and prompt versions | 1h |
| `15_application_runs.sql` | `application` | runs, the Run log, AI usage | 1h |
| `90_roles.sql` | | database logins for the web app and MCP server (kept if they exist), and their grants | 5d |
| `99_verify_install.sql` | | checks every expected table exists, nothing extra, every table has a primary key, no functions or triggers | 1a |

## How to run what exists

```
docker run -d --name gds-pg -p 5433:5432 -e POSTGRES_PASSWORD=local postgres:18   # once
uv run scripts/local_db.py                                                         # rebuild the local database
uv run pytest                                                                      # run the tests (own database gds_test)
(cd web_app/frontend && npm test)                                                  # the page's tests
uv run scripts/run_local.py                                                        # web app on http://127.0.0.1:5173, MCP on :8001/mcp (--fresh rebuilds gds_local)
uv run scripts/build.py mcp                                                        # dist/mcp.zip for the MCP server's App Service
uv run scripts/build.py web                                                        # dist/web/ for the Databricks App
uv run scripts/db_install.py                                                       # install into an empty database (Azure): set the variables at its top first
```

## How we work

- One small step per session or pull request. Review before the next one starts.
- Each workflow step goes: rules first (in `docs/rules.md`, approved by Maaz), then code.
- At the end of a session, update "Where we are" and "Next" above.

## Steps

- [x] **0. Setup**: CLAUDE.md, plan, terminology, architecture, design, rules.
- [x] **1. Schema**, one part at a time, tables only:
  - [x] 1a access (lanes, tenants, users, tenant members, tenant lock), plus `scripts/local_db.py`
  - [x] 1b catalog (systems, connections, tables, columns, ingestion lineage)
  - [x] 1c pipelines (copy groups, members, processes, notebooks, reference lists)
  - [x] 1d projects and scope, notes, profiles, enrichment, relationships, subject areas
  - [x] 1e models (Silver and Gold entities, columns, links)
  - [x] 1f mapping and code
  - [x] 1g change sets
  - [x] 1h prompts, runs, AI usage
  - [x] 1i seed: reference data, AI providers and models (`database/seed/`). Starter prompts move to step 6
    (each workflow), demo data (`database/demo/`) to step 4a
- [x] **2. Rules** for the first loop (access, scope, change sets) in `docs/rules.md`. Maaz approves.
- [x] **3. Core**: `require` (3a), tenant lock (3b), list tables (3c), scope draft, Apply and Reject (3d). Tests.
- [x] **4. One thin loop**, one piece at a time:
  - [x] 4a demo data (`database/demo/`: demo tenant, one user per role, small sample catalog with the
    reference rows it needs, demo project), web backend route + one web page (list tables, edit scope, review, Apply), plus
    `scripts/run_local.py` with local sign-in (pick a demo user). Split in four (Nov 21, Maaz): 4a1 demo data,
    4a2 web backend, 4a3 `run_local.py`, 4a4 the React page.
    - [x] 4a1 demo data
    - [x] 4a2 web backend
    - [x] 4a3 `run_local.py`
    - [x] 4a4a page setup, user picker, tenants and projects
    - [x] 4a4b table list, current scope, tenant lock
    - [x] 4a4c add and remove, review the draft, Apply or Reject
  - [x] 4b MCP server with one tool (4b1 find a user by object ID, 4b2 server and tool, 4b3 run locally)
  - [x] 4c Bridge: pull, check, push for scope, through the MCP tools and Azure storage, with the helper script
    (Terminal Bridge) first; the Extension Bridge after. Design decided Nov 21 (`design.md`, "Bridge").
  - [x] 4d Local Workbench: one HTML page, view only, showing the pulled project and the problems from the last load
- [ ] **5. Build and deploy by hand**: `scripts/build.py web|mcp|plugin|bridge` writes zips to `dist/`;
  `scripts/db_install.py` sets up Azure Postgres. Maaz uploads them and checks the web app's `/health` and the MCP server's `/health/live` and `/health/ready`.
- [x] **Operations tables (4-ops)** (Nov 21, Maaz; removed Nov 29 once built): what each operation does, who calls it
  (web, MCP), its `core/` function, permission and rules, and the full list of 20 MCP tools with their exact input
  and output, gone over with Maaz. Each web page and workflow step that is not built yet gets its own operations
  file, with its web routes, before it is built.
- [ ] **6. Workflow steps, one at a time** (each: rules, then core, then starter prompt, then web/MCP/Bridge;
  the design of every AI step is done, Nov 28, in `design/`):
  - [x] profiling (not tried on a real workspace)
  - [x] enrichment
  - [x] relationships
  - [x] subject areas
  - [x] Silver model
  - [x] Gold model
  - [x] Silver mapping
  - [x] Gold mapping
  - [x] code generation
  - [x] validation
  - [ ] pipelines screens
  - [x] prompts page

## Later

- Personal keys table: add when AI tools other than VS Code need MCP.
- AI budgets: add when cost control is built; `run_model_request` has the numbers.
- MCP tool call log (v2 `mcp.tool_call_log`): add with the MCP server and plugin, Nov 19, Maaz; after 4b's first tool works (Nov 21, Maaz).
  Logging of every MCP tool call is its own topic (Nov 21, Maaz): study how v2 did it first, then design it as its own step.
- SQL access switch (Nov 21, Maaz): `execute_databricks_sql` needs a per-person, per-tenant switch like MCP access
  (rule ACCESS-010, Approved Nov 21). Must be built together with that tool: the column `sql_access_enabled`, the check in
  `require`, the admin page switch. Do not build the tool without it.
- Carried over from v2 for the Databricks tools, and what is not (Nov 21, Maaz): batch IDs for profiling (required
  when a table names a batch column), `environment_code` (dev if left out), the SQL policy checked with `sqlglot`
  (approved Nov 21). Not carried over: refusing to profile columns that need masking (masking is the ingestion
  process's job). v2 had hidden checks like that one; v3 builds only Approved rules.
- Deletes and cleanup in the catalog and in projects: with extracts, in the V2 release (Nov 29, Maaz).
- Admin page per tenant: members, MCP access, catalog lock, project locks (Nov 20, Maaz).

- Page layout and navigation for many pages: its own design step before the second page is built (Nov 21, Maaz).
- Exports (Excel or CSV of mappings, analysis, the data dictionary): parked, not in v1 (Nov 28, Maaz).
- v2's Optimize (a second Run that reviews the whole model across subject areas): left out of v1 (Nov 29, Maaz).
- Making a new prompt in the web app, or only new versions of the seeded ones: decided when the Prompts page is built.
- Rename "Note" to "context record" (context group, context type) in every doc (Maaz, Nov 27): its own small step.

## Open questions

- Databricks Apps sign-in: confirm on the real app that Databricks sets `X-Forwarded-Email` itself and replaces one
  a caller sends, before anyone relies on it (step 5).

- Bridge: answered Nov 21 (`design.md`, "Bridge"): the check runs on the server; a push is one upload through Azure
  storage, loaded into one change set. Still open there: three tries on Azure.
