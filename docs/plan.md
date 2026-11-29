# Plan

## Where we are

Step 0 is done: `CLAUDE.md`, `docs/plan.md`, `docs/terminology.md`, `docs/architecture.md`, `docs/design.md`
and `docs/rules.md` exist. Deploys are by hand from zips (no GitHub Actions), and testing is local with demo
data (no fake AI or fake Databricks, Nov 21, Maaz).

Steps 1a, 1b and 1c are written and tested locally, **waiting for Maaz's review**: `00_preflight.sql`,
`01_reference.sql` (12 lists), `02_core.sql` (lane, tenant, catalog and pipeline tables, v2 names),
`03_security.sql` (principal, tenant_principal_access, tenant_lock), `99_verify_install.sql`,
`scripts/local_db.py`. Patterns are in `design.md` under "Database patterns". Reference rows come with the
seed in 1i.

Steps 1d to 1g were reviewed with Maaz on Nov 18 and are done: `04_project.sql`, `05_project_context.sql`,
`06_workflow_analysis.sql`, `07_workflow_subject_area.sql`, `08_workflow_operational.sql`, `09_workflow_dimensional.sql`,
`10_workflow_mapping.sql`, `11_workflow_code.sql`, `12_workflow_validation.sql`, `13_application_change_sets.sql`, two new reference lists
(context type, operational entity type) and the first seed file `database/seed/01_context_type.sql`.
`scripts/local_db.py` now also runs the seed files. Decisions are in `design.md` under "Projects, workflow and
change set tables". Rules OPERATIONAL-001 to 003, DIMENSIONAL-001 to 003, SUBJECT-AREA-001,
MAPPING-001 and CODE-001 are Approved. Apply stays in Python in `core/` (one transaction), not a stored procedure.

Step 1h, part 1 (prompts) was reviewed with Maaz on Nov 18 and is done: `14_application_prompts.sql` with
`application.prompt` (global or per tenant, one default per step and kind of Run) and `application.prompt_version`.
Decisions are in `design.md` under "Prompts".

Step 1h, part 2 (runs) was reviewed with Maaz on Nov 19 and is done: `15_application_runs.sql` with
`application.run` (one running Run per tenant), `application.run_event` (the Run log) and
`application.run_model_request` (AI usage, one row per AI call). A Run points at the draft change set it made.
AI providers and models are two new lists in `01_reference.sql` (`agent_provider`, `agent_model` with reasoning
efforts and prices); `project_config` and `run` point at the model. Decisions are in `design.md` under "Runs".
Seed `database/seed/02_agent_provider_model.sql` adds v2's three Foundry models with Global Standard prices.
Rules RUN-001 and RUN-002 are Approved (Nov 19).

Step 1i is done (Nov 19): seed files are MERGE statements, safe to rerun. `02_agent_provider_model.sql` (v2's three
Foundry models with Global Standard prices), `03_operational_entity_type.sql` (v2's 14 types), `04_zone.sql` (source,
bronze, silver, gold; v2 had them only in its demo seed). The other reference lists had only demo rows in v2, so
they come with the demo data.

The path from subject areas to code was reviewed with Maaz on Nov 18. The decisions are in `docs/design.md`
under "Path review", and the flows are in the new `design/` folder, one short file with a diagram per workflow
and shared part. Details left open on purpose are listed in each file under "Decided when we build it".

Step 2 was reviewed with Maaz on Nov 20. Rules now live in one file per group under `docs/rules/` (index:
`docs/rules.md`), each rule written as what it means, why, what happens and an example, with the non-obvious
database checks listed too. Roles, permissions and the one `require` check function are in
`design/shared/access.md`. Architect is dropped (three roles: Viewer, Developer, Tenant Admin), membership has no
end date (`access_expires_time` removed), relationships are keyed by project + from column + to column, and every
table's row key is listed in `docs/rules/row-keys.md`. CODE-001 is now a Warning. Decisions are in
`design.md` under "Access and rules review (Nov 20)".

The step 6 design (the AI Runs) was done with Maaz on Nov 28: one engine for every AI step, the ledger and its
tools for the Silver and Gold models, what each step is given and gives back, the fixed conventions for Silver and
Gold, and validation that reads the mapping, never the code. It is in `design/overview/run.md`,
`design/overview/path.md` and `design/workflows/` (new `validation.md`), and the decisions are in `design.md` under
"AI Runs". 34 new rules are in `docs/rules/`, all Approved on Nov 28 (new groups: prompts, project settings, enrichment and
relationships, validation), and five Approved rules have new wording. The table changes are in the install scripts,
six new Note types are seeded, and the demo data has ingestion lineage for its Bronze copies. Prompt texts come with
each workflow.

**Nov 28, overnight build (Claude, while Maaz slept; every step merged as its own PR, #4 to #23):** every Proposed
rule Approved; step 4c1 and 4c2 (the tenant lock as four actions, one change set engine for every project part);
step 6 complete: the Run engine and every AI step (enrichment, relationships, subject areas, Silver and Gold models,
mapping, code, validation) with their rules, starter prompts and web pages, plus profiling (not tried on Databricks),
the load order step, Notes and a read-only Prompts page; 19 of the 20 MCP tools (all but `execute_databricks_sql`);
the scope part of snapshot and push (not tried on Azure). The web app has the prototype's layout. Both GRDM projects
were run end to end, project 1 with GPT-6.2 Sol and project 2 with GPT-6 Luna, through the OpenAI API. Decisions made
on Maaz's behalf are in `design.md` (sections from "Change set engine" on), marked "for Maaz to check".

**Nov 28, afternoon (PRs #24 to #30):** the web app now looks like the Atlas prototype (Maaz: the prototype is the
design): its two stylesheets as they are, then the frame, Overview, Scope (with Add Tables), every step page (Run
dialog, Activity panel), Projects, Change Sets, the review page, Prompts and Notes, each in the prototype's markup.
Still to come on the web pages: each step list's own columns and filters as the prototype draws them, quick views,
editing by hand, and the pages of features not built yet (Home, Metadata, Settings, Tenant Access).

**Nov 29 (PRs #32 to #43):** every page is now the prototype's own (Maaz: "exactly the same"): Home, Metadata,
Projects, Change Sets, Prompts and Tenant Access in the sidebar; Overview, Settings, Scope, Context and every step page
on the ribbon, each with its columns, filters, quick view, bulk bar, detail pages and hand edits (each a draft), and
the Run dialog choosing what a Run works on. Notes is now Context. Settings, Metadata and Tenant Access are read only
until saving them is decided. What the prototype shows that v3 does not store yet is left out (listed in
`design.md`: Updated times, related tables, a mapping line's default record and source attributes).

**Nov 29, Maaz's review (PRs #47 to #55):** Home leaves the data lake out of Systems; every table's columns fit their
content (long names split once at an underscore), headings have a capital on each word, and Source tenant is Tenant;
a Bronze table's System is its source system, from the ingestion lineage (`SOURCE_SYSTEM`); the load order gives
entities that can load together the same number (More → Update load order); attribute sources open in their own row;
a mapping line shows its Source attributes and Edit; the code prompts leave the starter's comments out. The review
drafts were applied (as 97, 102, 103 and 104).

**Nov 29, Maaz's decisions (PRs #57 to #64):** Context lists groups under their type; Settings, the project's name and
description, audit columns and AI defaults save through a change set; Create Project saves directly; a tenant copies
a prompt and saves versions of its own, and a Tenant Admin sets the default; Tenant Access changes roles, MCP access
and the locks. The Default record stays in the transformation logic.

**Nov 29, the project snapshot (PRs #65 to #70):** every file of `design/vscode/bridge.md`: `settings.jsonl`,
`scope.jsonl`, `context_records/<type>.jsonl`, `subject-areas.jsonl`, `relationships.jsonl`, each table's `.rows` and
`.jsonl`, each Silver and Gold entity's folder (`entity`, `mapping`, `validation` and `.sql`), the `_` overviews and
the README. A push reads every `.jsonl` and `.sql` back; GRDM project 1 goes round with no change. Open: who edits
global prompts; whether Tenant Access adds and removes people.

**Nov 29, driving source and the metadata snapshot (PRs #73 to #82):** `is_driving_source` on Silver and Gold entity
sources, set by the model step and read by mapping and code (a rule "one per system" is not Proposed yet). Metadata
change sets use the project engine (`change_sets.KINDS`): the tenant's tables, columns, lineage, and copy, member and
process groups (`METADATA_PARTS`), with CHANGE-SET-007 and CATALOG-002. The metadata snapshot (`snapshot.create(...,
kind="metadata")`) pulls the catalog as files per connection and pushes back; GRDM's catalog goes round with no
change. Every MCP change set and snapshot tool takes `kind` "metadata"; Change Sets and the review page show both
kinds.

**Nov 29, overnight: the Atlas plugin and the Bridge (Claude, PRs #96 to #104; decisions for Maaz to check are in
`design/vscode/plugin.md`):** `plugin/` is the Atlas plugin in the Claude Code layout, which VS Code also reads: three
skills (`atlas`, `atlas-steps`, `atlas-metadata`), the MCP address, the helper script `scripts/atlas.py` (pull, push,
view) and the Local Workbench `scripts/workbench.html`. `bridge/` is the Atlas Bridge extension (Pull, Push with the
check, Open Local Workbench), plain JavaScript. `scripts/build.py plugin` and `bridge` write `dist/plugin.zip` and
`dist/bridge.vsix`. Locally a folder stands in for Azure storage. The project snapshot carries each step's prompt
(`prompts/<step>.md`), so the skills hold no modeling rules of their own. Problems name their file and line; change
set answers list only the parts that change. Tried end to end on this Mac against a local MCP server; Copilot itself, a
Claude Code model run and everything on Azure are not tried.
Nov 29, afternoon: every step was run through the plugin on a ten-table GRDM project (scope to validation checks)
and scored with the KPI guide, as good as the prompt work on the same tables or better; the code starter and the
validation pass condition are now in the snapshot. Then fresh Claude Code sessions (Sonnet), each with only the plugin
and a plain request, did every step on the ten tables and on all 93 GRDM tables (about 80 minutes), plus explaining
the model, Context, settings and metadata (describe and register a table); each pull now carries `_codes.rows`. Full
GRDM, against the prompt work's full run: relationships 79% (64%), Silver links 86% (71%), Gold columns 99% (89%);
weaker on fact or dimension (69%, 80%) and Gold links at the mapping stage (28%, 49%), where a history union is
written as two FROM blocks that are not SQL. Both come from the shared prompts.
Nov 29, evening: the plugin's guided start (Maaz): "start Atlas" signs in, lists what Atlas can help with (or carrying
on in a pulled folder), asks only what the pick needs in one message (tenant and project, the work, hands-on or not,
the SQL policy when the person has SQL access, the sub-agent policy for large work), pulls what the work needs and
starts. `list_tenants` now shows `sql_access_enabled`, as `design/operations/shared.md` already said. Proven with fresh
Claude Code sessions told only "start Atlas" (`design/vscode/plugin.md`).
Nov 29, afternoon: the KPI extraction was checked by hand against v2's code and the snapshots. Four small extraction
fixes moved the scores by a few points at most. Link recall now counts each link by the column it joins on, not by
pair of tables (Maaz), which had flattered the prompt work. Rescored, the prompt work's Silver links are 71% (was 81%),
Gold links 67% (was 78%) and relationships 64% (was 60%); the ten-table plugin run has Silver links 96% and Gold links
88%. Rescored run folders end in `-recheck`.

**Nov 29, overnight: the eight AI steps' prompts rewritten and scored (Claude; decisions for Maaz to check are in
`design.md`, "Prompts", and in the design files of each step):** a prompt is now sent as it is written: its system
text explains every input under `### Inputs`, and its instruction puts each input in a tag of its name. The builder
adds only the person's extra instructions. Every starter prompt has the same shape (task, inputs, how to do it,
rules, reruns, answer). Subject areas are found from anchors and named in PascalCase; the Silver model keeps every
business column, makes a link of every link and a code entity of every code column with no code table; the Gold model
makes a history entity a second source of its main entity's Gold entity and links dimensions to dimensions. Scored with
`evaluation/guide.md` against v2's GRDM code (first run on real data; run folders and `decisions.md` in the git-ignored
`atlas-kpi/`): with Luna, Silver links went from 46% to 81%, Gold links from 31% to 78%, Silver columns from 77% to
99%, relationships from 44% to 60%, fact or dimension from 70% to 80%. No SQL was run (no Databricks, no rows).

**Nov 29, afternoon: prompt fixes after the plugin's full GRDM run (Maaz's go-ahead):** no tenant names in the
prompts, a strict rule (examples use customer, order, product, employee; the lake's own load columns may be named).
Subject areas: the Nov 28 sentences are back (do not repeat big tables without need, join tiny areas), and an area
under a quarter of the target column count counts as tiny (Maaz chose this over the Nov 28 wording alone, which left
17 small areas). The Gold model decides fact or dimension from what one row records, and a Gold mapping writes
current rows plus history as a valid union. Tried with Luna on GRDM prompts 5 and scored against last night's
rescored run: 9 areas instead of 18, and only small code tables sit in several; 0 of 77 Gold mappings are invalid SQL
(5 of 90 before), and Gold links now lose 6 points from model to mapping (18 before); holdings, firm actions,
restrictions, devices and submissions are facts. Fact or dimension is 76% (80%); 8 of its misses are GRDM's setup
tables, kept as dimensions on purpose. Weaker: Luna left 5 tables unmodeled, 4 history tables of the 21-table Employee
area and 1 response table, so Silver table coverage is 94% (100%) and Silver columns 93% (99%).

## Next

Nov 21: ACCESS-004, SCOPE-002, CHANGE-SET-007 and CHANGE-SET-011 approved; the metadata version and catalog lock
columns are on `core.tenant` and `application.metadata_change_set`. CHANGE-SET-006 waits for the VS Code push design
(step 4c). Notes get a Note number as their row key, "row key" now names what identifies our own rows (kept apart from natural key), and a
Silver entity can use any Source or Bronze table in scope (Nov 21). Then **step 3: core**.
Starter prompts come with each workflow in step 6 and demo data with step 4a, where each is first used (Nov 19, Maaz).

Step 3 is split into four small pieces (Nov 21, Maaz): 3a `require`, 3b take and release the tenant lock,
3c list the catalog tables a person can see, 3d the scope draft, Apply and Reject.
3a is done (Nov 21): `core/access.py` with `require` and one function per rule (ACCESS-001 to 004,
CHANGE-SET-004 and 011), `core/problems.py` (`Refused`, `NotFound`), tests in `tests/` against a separate
`gds_test` database, and a test that every rule check in `core/` is Approved in `docs/rules/`.
3b is done (Nov 21): `core/tenant_lock.py` with `take_lock` (you choose 1 minute to 4 hours, 60 by default; taking
it again starts your time over; an ended lock is replaced), `release_lock` (anyone with `CHANGE` releases anyone's
lock) and `current_lock` (who holds it, for anyone who can read the tenant).
The data lake schema change is done (Nov 21): `core.tenant.is_data_lake` and `data_lake_connection_id` (was
`gds_connection_id`); `connection.is_global_data_store` dropped; rules CATALOG-001 and 002 (Approved, built in step 4)
in `docs/rules/catalog.md`.
3c is done (Nov 21): `core/catalog.py` with `list_tables` (a tenant's own tables and every active global tenant's,
by source tenant, all zones; filters for zones, scope-only and switched-off rows; 50 per page with the total) and
`scope_001` / `scope_002`, ready for 3d.
3d is split in three (Nov 21, Maaz): 3d1 make and check a scope draft, 3d2 Apply, 3d3 Reject.
3d1 is done (Nov 21): `core/project_change_sets.py` with `make_scope_draft` (saves a draft on the project's current
version; needs CHANGE, the project's tenant lock and an unlocked project) and `check_scope_draft` (every problem at
once: CHANGE-SET-001, 002, 003, 005, SCOPE-001 and 002), and `Problem` in `core/problems.py`.
3d2 is done (Nov 21): `apply_scope_draft` saves the whole draft in one transaction or nothing, using the same
checks as `check_scope_draft`; it returns the problems that stopped it (empty means applied).
3d3 is done (Nov 21): `reject_scope_draft` marks a draft rejected with who and when; nothing in the project
changes. **Step 3 is complete.**
Step 4a is split in four (Nov 21, Maaz): 4a1 demo data, 4a2 web backend, 4a3 `scripts/run_local.py`, 4a4 the
React page. No fake AI or fake Databricks (Nov 21, Maaz). `90_roles.sql` moves to step 5.
4a1 is done (Nov 21): `database/demo/` (its own folder, see its README): tenant ACME with SAP-style ERP,
Salesforce-style CRM and Workday-style HR (22 Source tables), the global data lake tenant GDS, Asha, Ben, Cara and Sam,
project Sales; loaded by `scripts/local_db.py`; `tests/test_demo_data.py`.
4a2 is in two commits (Nov 21, Maaz): first the reads the page needs in `core/`, then the routes.
4a2 part 1 is done (Nov 21): `core/access.py` `find_user` (email to active user) and `my_tenants` (tenants you can read,
role from `require`), `core/projects.py` `list_projects` and `current_scope` (scope rows named by row key, the same
shape as a draft record). All read only, all through `require`.
4a2 part 2 is done (Nov 21): `web_app/backend/app.py` (FastAPI) with `/health`, `/api/me`, and routes for the table
list, the project list, the tenant lock (see, take, release), the project's scope and the scope draft (make, read with
its problems, Apply, Reject); `core.project_change_sets.read_scope_draft` for the review. `tests/test_web_app.py` calls
every route as someone not signed in (401), an outsider (404, ACCESS-001) and a Viewer (403, ACCESS-002 for changes),
and checks every `/api` route is in its list.
4a3 is done (Nov 21): `scripts/run_local.py` starts the web backend on 127.0.0.1:8000 against `gds_local` (builds it
if missing; `--fresh` rebuilds it), restarting on code changes. It listens on this computer only, because locally
anyone who can reach it can claim any user through the sign-in header.
4a4 is split in three (Nov 21, Maaz): 4a4a setup, demo user picker, tenants and projects; 4a4b table list, current
scope and the lock; 4a4c add and remove tables, review the draft, Apply or Reject.
4a4a is done (Nov 21): `web_app/frontend/` with React, Vite and TypeScript only (no other library until a page needs
it, asked first, Maaz). `run_local.py` starts the backend (8000) and the page (http://127.0.0.1:5173, passing `/api`
to the backend). The "Signed in as" picker and the sign-in header exist only in the local dev build.
4a4b is done (Nov 21): the page shows the table list (zone, scope-only and switched-off filters, 50 per page), the
project's current scope, and the tenant lock (take for 15 minutes to 4 hours, start your time over, release; releasing
someone else's asks first). `my_tenants` now also sends each tenant's permissions, so the page offers only what your
role may do without copying the role rules.
4a4c is done (Nov 21): Add and Remove on the page, the changes not saved yet (with Undo), Make draft, and a review
of the draft with each record's problems and rule IDs, then Apply or Reject. Turning clicks into draft records is in
`web_app/frontend/src/scopeChanges.ts`, tested with Node's own test runner (`npm test`, no extra package). The table
list now also names each table's connection tenant, the first part of its row key. **Step 4a is complete.**
How we plan the rest (Nov 21, Maaz): neither every function up front nor one step at a time blind. Before a
workflow is built, it gets an **Operations table**: one line per operation (what it does, who calls it: web, MCP tool
or Bridge, the `core/` function, the permission, the rules), in its own file under `design/operations/`, not in
`docs/design.md`. Maaz reviews it, then the step is built vertically (rules, `core/`, the web route and MCP tool
together). Shared code is pulled out when a pattern repeats, not before (for example the draft, check, Apply and
Reject engine once a second workflow needs it).
Order changed (Nov 21, Maaz): step 4 is finished first, in the plan's order (4b, 4c, 4d), then step 5; the Operations
tables (4-ops) come after step 5, before step 6. They include the full list of MCP tools (for example list tenants,
and list projects in a tenant) and web routes.
**Next: 4b**, the MCP server with one tool (keeping v2's App Service settings, see "How the apps use core/"). Split in
three (Nov 21, Maaz): 4b1 find a user by Microsoft object ID, with made-up IDs for the demo users; 4b2 `mcp_server/`
with `/health` and the tool "see the project's scope" (official `mcp` library, v2's sign-in through App Service);
4b3 run and test it locally. The MCP tool call log waits until the first tool works.
4b1 is done (Nov 21): `core.access.find_user_by_object_id` (active user with that Microsoft object ID), and the demo
users have made-up object IDs ending in their number (Sam 1, Asha 2, Ben 3, Cara 4). Rebuild `gds_local` to get them
(`uv run scripts/local_db.py`).
4b2 is done (Nov 21): `mcp_server/app.py` with the official `mcp` library (added Nov 21, Maaz): `/health`, `/mcp`
(stateless, JSON answers) and one tool, `see_project_scope`, calling `core.projects.current_scope` with
`via_mcp=True`. Sign-in as in v2: App Service's `X-MS-CLIENT-PRINCIPAL` header on Azure (object ID, and the Microsoft
tenant must be `GDS_ENTRA_TENANT_ID`), `GDS_LOCAL_PRINCIPAL_OBJECT_ID` locally. `mcp_server/startup.sh` is v2's,
unchanged. `tests/test_mcp_server.py` calls the tool over HTTP.
4b3 is done (Nov 21): `scripts/run_local.py` also starts the MCP server on http://127.0.0.1:8001/mcp, signed in as Ben
(`--mcp-user sam|asha|ben|cara` to change). Tried by hand: a scope applied on the web shows through the tool; an
unknown project (ACCESS-001), MCP access off (ACCESS-004) and another host (421) are refused. **Step 4b is complete.**
4c and 4d wait (Nov 21, Maaz): the Bridge's design is still being discussed, so the Bridge (4c) and the Local Workbench
inside it (4d) are built later, after that discussion.
**Next: step 5**, build and deploy by hand, in five pieces (Nov 21, Maaz): 5a the MCP server ready for v2's Azure setup,
5b `scripts/build.py mcp` (`dist/mcp.zip`), 5c `scripts/build.py web` (`dist/web/`), 5d `90_roles.sql` and
`scripts/db_install.py`, 5e Maaz uploads and checks. v3 goes into v2's App Service and Databricks App with their setup
unchanged (see `design.md`). `gunicorn` and `uvicorn-worker` may be added for `startup.sh` (Nov 21, Maaz). The plugin
zip waits for the tool list (after step 5).
5a is done (Nov 21): the MCP server answers at v2's `/health/live`, `/health/ready` and
`/.well-known/oauth-protected-resource` (the sign-in page for VS Code, same answer as v2); `/health` is gone.
5b is done (Nov 21): `uv run scripts/build.py mcp` writes `dist/mcp.zip` (`app.py`, `startup.sh`, a copy of `core/`,
`requirements.txt` with exact versions and hashes, `version.txt`). `pyproject.toml` now has one group per app (`web`,
`mcp`), so each upload lists only what it uses. Tried by hand: the zip, installed on Python 3.14 and started with
`startup.sh` (gunicorn), answered `/health/live`, `/health/ready` and the tool against `gds_local`.
5c is done (Nov 21): `uv run scripts/build.py web` writes the folder `dist/web/` (`app.py`, `app.yaml`, a copy of
`core/`, `static/` with the built page, `requirements.txt`, `version.txt`). The backend serves the built page at `/`
when `GDS_WEB_STATIC_DIR` is set, and `python app.py` listens on `DATABRICKS_APP_PORT`. `web_app/app.yaml` keeps v2's
setting names and its `postgres-dsn` App resource. Tried by hand on Python 3.14: `/health`, the page and the scope route
against `gds_local`.
5d is done (Nov 21): `90_roles.sql` gives the app logins `gds_web_runtime` and `gds_mcp_runtime` (v2's names) read and
write on every table; existing logins are kept with their passwords, so only the database name in each DSN changes.
`99_verify_install.sql` checks both logins can read and write every table. `scripts/db_install.py` installs into an
empty database you name (install and seed, never demo data), password from `PGPASSWORD`.
5e waits (Nov 21, Maaz): Maaz installs the database on Azure, uploads `mcp.zip` and `dist/web/`, and checks them later
(checklist: build from a clean main; `db_install.py` into the new database; change only the database name in the App
Service's `GDS_DATABASE_DSN` and the Databricks `postgres-dsn` secret; `az webapp deploy` the zip; check
`/health/live`, `/health/ready`, `/.well-known/oauth-protected-resource`; upload `dist/web/` and check `/health`; try
the tool from VS Code).
The Bridge design discussion is finished (Nov 21, Maaz); its decisions are in `design.md` under "Bridge".
Decided in the Operations tables discussion (Nov 21, Maaz): a push, a Run or a hand edit never deletes; every workflow
table has `is_active` (28 tables in files `06` to `12`, checked by `99_verify_install.sql`). CHANGE-SET-001 now lets a
change set that is still receiving be rejected.
Dropped (Nov 21, Maaz, in the Operations tables discussion): rules CHANGE-SET-006 and 010 and the two chunk tables
(`project_stage_chunk`, `metadata_stage_chunk`), because a push is one upload through Azure storage.
The Operations tables step is done for everything the MCP server and the Bridge need (Nov 21, Maaz): the operations
and the exact input and output of all **20 MCP tools** are in `design/operations/` (README, `shared.md`,
`change-sets.md`, `databricks.md`, `scope.md`), and the decisions are in `design.md` under "Operations and MCP tools".
Rule ACCESS-010 (SQL access switch) is Approved. Operations files for the web pages and workflow steps that are not
built yet are written with each of them, and their web route names are settled then.
**Next: step 4c**, in small steps, each one its own commit after Maaz's OK:
1. The tenant lock as four actions (check, acquire, release your own, override someone else's) in `core/` and on the
   web page, then the seven tools of `shared.md` on the MCP server (`get_project_detail` is the only new read).
2. The scope draft functions become the shared change set engine (no new behaviour), the web routes are renamed from
   `/scope-drafts` to `/project-change-sets`, and "list change sets" is added.
3. `create_snapshot` for a project with scope only, Azure storage links, and the helper script's `pull`.
4. `start_change_set`, `start_change_set_upload` and `load_upload_into_change_set` with the new `upload_number` column,
   and the helper script's `push`.
5. `validate_change_set`, `get_change_set`, `list_change_set_changes`, `list_change_sets`, `apply_change_set` and
   `reject_change_set` as MCP tools; `see_project_scope` is removed.
   The web review page gets the same changes list (`GET /api/change-sets/{kind}/{change_set_id}/changes`).
Then 4d (the Local Workbench page), the Extension Bridge, and step 6.
The full list of operations (37 web routes, 20 MCP tools) is agreed (Nov 28, Maaz): `design/operations/README.md`.
4c1 is done (Nov 28): the tenant lock is four actions (check, take, release your own, override someone else's)
in `core/tenant_lock.py`, on the web page (Release and Override buttons, `POST /api/tenants/{t}/lock/override`) and as
the seven tools of `shared.md` on the MCP server (`list_tenants`, `list_projects`, `get_project_detail`, and the four
lock tools). `access.find_tenant` and `projects.find_project` turn the codes the tools take into ids.
4c2 is done (Nov 28): `core/change_sets.py` is the one change set engine for every project part (`core/parts.py`
describes the 30 parts, `core/rules.py` holds the rules run on the project as it would be after Apply). The web routes
are `/api/projects/{p}/change-sets`, `/api/change-sets/{kind}/{c}` (+ `/changes`, `/problems`, `/apply`, `/reject`),
`/api/tenants/{t}/change-sets` and `/api/projects/{p}/records/{part}`; the review page shows any part. SCOPE-005 is
checked. Decisions in `design.md`, "Change set engine".
Step 6, the Run engine and enrichment (Nov 28): `core/runs.py` (start, execute in the background, the Run log,
AI usage and cost), `core/ai.py` (Foundry and the OpenAI API through one piece of code), `core/prompts.py` (the
prompt builder and Notes), `core/blocks.py` (input formats, table details), `core/enrichment.py` (object and attribute
enrichment), starter prompts in `database/seed/prompts/`, routes in `design/operations/runs.md`. Tried on GRDM with
both test models.
The web app has the prototype's layout (Nov 28): sidebar, top bar with the lock, project ribbon, Overview, Scope,
Enrichment (pick tables, Run, the Run log, drafts, columns of a table), Change sets and the review of any draft.
Step 6, relationships and subject areas (Nov 28): `core/relationships.py` (one call per table, every table's keys
shared), `core/subject_areas.py` (one call for the whole scope; an area's table list is complete), their prompts,
rules ENRICHMENT-001, RELATIONSHIP-001 and 002, SUBJECT-AREA-001 and 002 (warning), and their step pages.
Step 6, the Silver and Gold models (Nov 28): `core/models.py`, tool based Runs on the ledger with the eight tools
of `design/overview/run.md`, the rules OPERATIONAL-001 to 009, DIMENSIONAL-001 to 010 and PROJECT-001, their prompts
and pages. The demo project Sales has settings now (`database/demo/07_sales_settings.sql`).
Step 6, mapping, code and validation (Nov 28): `core/mapping.py`, `core/code.py`, `core/validation.py` for Silver and
Gold, their prompts, rules MAPPING-001 to 003, CODE-001 to 004, VALIDATION-001 and 002, and pages with a Silver/Gold
switch. A reviewer can take one record out of a draft (C9, `POST /api/change-sets/{kind}/{c}/take-out`).
**Every AI step of step 6 is built.** Left: profiling, the Databricks and change set MCP tools, snapshot and push.
Profiling and the MCP change set tools (Nov 28): `core/profiling.py` and `core/databricks.py` (not tried on a real
workspace), the profiling page and route, and the MCP tools `validate_change_set`, `get_change_set`,
`list_change_set_changes`, `list_change_sets`, `apply_change_set`, `reject_change_set`, `start_profiling_run`,
`get_profiling_run`. Left of the 20 tools: `create_snapshot`, `start_change_set`, `start_change_set_upload`,
`load_upload_into_change_set` (they need Azure storage) and `execute_databricks_sql` (its rules are not written).
Snapshot and push for scope (4c3, 4c4, Nov 28): `core/snapshot.py`, `core/storage.py` (not tried on Azure) and the MCP
tools `create_snapshot`, `start_change_set`, `start_change_set_upload`, `load_upload_into_change_set`; 19 of the 20
tools are built, all but `execute_databricks_sql`.
`execute_databricks_sql` (Nov 29): one statement that reads, rules DATABRICKS-SQL-001 to 004 (Approved Nov 29) and the
SQL access switch (ACCESS-010) on Tenant Access. All 20 MCP tools are built; this one is not tried on Databricks.
The snapshot folder is decided (Nov 28, Maaz): `design/vscode/bridge.md`. Step 4c's `create_snapshot` and `push`
follow it. The step 6 design is done (Nov 28, see "Where we are"). When each workflow is built, it still gets its Operations
file, its rules approved, `core/`, its starter prompt, and its web, MCP and Bridge parts.

**Next (after the overnight build, for Maaz to pick from):**
1. Review the decisions marked "for Maaz to check" in `design.md`, and the GRDM results in the thread summary.
2. Rate limits: Sol's biggest subject area hit OpenAI's 1M tokens per minute twice (Runs stop, as designed). Either
   lower `subject_area_target_column_count` for GRDM (Luna's 11 areas averaged about 270 columns, close to v2's 13
   submodels), or decide that a Run may wait out a rate limit (a kind of retry, so yours to approve).
3. Try `execute_databricks_sql` on a real workspace, with item 4's connection values.
4. Try profiling on a real workspace (seed the connection parameters `databricks_host_name`, `databricks_http_path`,
   `databricks_token`) and the snapshot links on the real storage account.
5. Try the Atlas plugin with Copilot in VS Code (built Nov 29, `plugin/README.md`; Claude Code with it is proven
   locally): on the local server (build with `--mcp-url http://127.0.0.1:8001/mcp`), then on Azure (storage links,
   the extension's Microsoft sign-in). Claude Code on Azure needs a client ID registered for it in Entra; decide
   whether that is wanted. Prompt fixes the plugin runs point at: how a mapping writes a union of current rows and
   history as SQL, and the Gold prompt's fact or dimension judgment.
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
11. For Maaz to decide: in a 21-table subject area, Luna finished the Silver Run without modeling 4 history tables.
   One line in the Silver prompt, "before you answer, check that every area table feeds an entity", may fix it.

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
- [ ] **1. Schema**, one part at a time, tables only:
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
- [ ] **4. One thin loop**, one piece at a time:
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
  - [ ] 4c Bridge: pull, check, push for scope, through the MCP tools and Azure storage, with the helper script
    (Terminal Bridge) first; the Extension Bridge after. Design decided Nov 21 (`design.md`, "Bridge"); the tools
    are in `design/operations/` and the five small steps are listed under "Next".
  - [ ] 4d Local Workbench: one HTML page, view only, showing the pulled project and the problems from the last load
- [ ] **5. Build and deploy by hand**: `scripts/build.py web|mcp|plugin|bridge` writes zips to `dist/`;
  `scripts/db_install.py` sets up Azure Postgres. Maaz uploads them and checks the web app's `/health` and the MCP server's `/health/live` and `/health/ready`.
- [x] **Operations tables (4-ops)** (Nov 21, Maaz) (`design/operations/`): what each operation does, who calls it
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
  - [ ] prompts page (read only so far)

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
