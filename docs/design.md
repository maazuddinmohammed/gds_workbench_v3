# Design decisions

Short list of what we decided and why. Add to it when something new is decided.
The full design page from the planning thread has more detail; this file is the source of truth.

## Pieces

- **core/**: one Python folder with all the logic: reading and writing Postgres, checks, change sets, Apply,
  SQL generation. Everything else is a thin door into it.
- **Web app**: FastAPI backend + React pages, deployed as a **Databricks App**. Step-by-step workflows with
  a Run button. Also where AI cost is controlled.
- **MCP server**: deployed on **Azure App Service**, because VS Code can sign in there with Microsoft and
  no client ID on laptops. Also serves the Bridge's pull, check and push as MCP tools.
- **Plugin**: skills (text) and the MCP address.
- **Bridge**: pull, check, push. Moves big data without passing it through the AI, which keeps AI cost down. Two
  ways in: the Terminal Bridge (helper script in a terminal) and the Extension Bridge (VS Code buttons).
- **Local Workbench**: one HTML page that shows the pulled project and the server's problems. View only.
- **Postgres** (Azure): data only. No functions holding logic.

## Bridge (decided Nov 21, Maaz, in the Bridge design discussion)

- Two ways in, using the same MCP tools and the same storage path: the **Terminal Bridge** (the AI runs short
  commands of the helper script in a terminal; works with any AI tool that has the MCP connection) and the
  **Extension Bridge** (a lean VS Code extension with Pull, Check and Push buttons).
- **Pull** stays as v2: the server puts a zip in Azure storage and returns a short-lived download link.
- **Push**: the files go to Azure storage through a short-lived upload link; then a signed-in tool call loads the
  upload into one change set, all or nothing, and returns every problem with its rule ID. A new upload replaces
  everything in that change set; there is never a second draft for the same push.
- Storage path: `push` or `pull`, then tenant, project, date (for a push, the day its change set started) and id, for example
  `push/ACME/Sales/2026-11-21/<change set id>/upload-1.zip`. Old files are deleted automatically.
- Local files use names and codes, never ids; SQL is a real `.sql` file. The AI edits the pulled files in place; the
  pull's zip stays on the laptop as the clean copy, for undo.
- **Snapshot folder** (Nov 28, Maaz; `design/vscode/bridge.md`): the AI reads `.rows` files (the web Run input format)
  and edits `.jsonl` files, one database row per line, plus `.sql`. Two files per scope table, one folder per entity
  (entity, mapping, validation, SQL), one file per context type, relationships in one file. Empty lines to fill in for
  enrichment and mapping; switched-off rows stay in the snapshot so the AI can bring one back. A missing line never
  removes anything. In metadata, copy, member and process groups go under `operational/`. Inside a project a table is
  named by schema and name; no two scope tables share them (SCOPE-005, Approved Nov 28).
- **Locally a folder stands in for Azure storage** (Nov 29, Maaz, until the storage account is set up): the MCP
  server's `GDS_LOCAL_STORAGE_FOLDER` (`run_local.py` sets `.local_storage/`), and the links are `file://` addresses of
  the files in it. Production keeps Azure, so nothing changes for it.
- **Problems name their file and line** (Nov 29): for a change set that came from a push, `validate_change_set` and
  `apply_change_set` read the upload again with the code that loads it (`snapshot.read_upload`) and give each
  problem the file and line of its record. A load that stops at a line the server cannot read says which, as the
  tool's error.
- **The plugin, the helper script, the Local Workbench and the extension** (Nov 29, Claude overnight, for Maaz to
  check): `design/vscode/plugin.md`.
- **The guided start** (Nov 29, Maaz; reworked Dec 2, Maaz): before any work the plugin knows what the person wants
  (a grouped menu when they have not said), the tenant and project, and the working folder, and asks only what their
  message leaves open. SQL access (a Tenant Admin's switch) says whether SQL may run; the SQL policy (Never,
  Essential, Proactive) says how much the AI uses it in that chat, asked before the first query, only when SQL access
  is on, and not saved. No sub-agents unless the person asks (Dec 2, Maaz: their cost goes wild). Details in
  `design/vscode/plugin.md`.
- **Claude Code adds the plugin from its folder** (Dec 1, Maaz): the plugin folder is also its own marketplace
  (`.claude-plugin/marketplace.json`), because Claude Code's `/plugins` panel adds only marketplaces. Details in
  `design/vscode/plugin.md`.
- **Claude Code signs in with its own Entra app** (Dec 1, Maaz): `gds-atlas-claude-code`, with no secret; its client
  ID is in `plugin/.mcp.json`, and the API registration and App Service sign-in allow it next to VS Code's. Details in
  `design/vscode/plugin.md`, setup in `docs/deploy.md` (Entra, once) and `docs/claude-code.md` (each computer, kept
  out of the plugin on Dec 4, Maaz).
- **The plugin has its own guide to Atlas** (Dec 2, Maaz: the plugin is the assistant for the whole work, and it and
  the web Runs' prompts are inherently different; written by Claude overnight, for Maaz to check). One `atlas` skill
  with a short reference file per task: how Atlas fits together, each step, the catalog, and how loads run with
  debugging. The step prompts left the project snapshot (`prompts/`, added Nov 29), as decided on Nov 21: VS Code does
  not read the Runs' prompts. The build copies `docs/rules.md` and `docs/rules/` into the skill, so the rules stay in
  one place. Details in `design/vscode/plugin.md`.
- **The team runs the DDL; the plugin offers to write it** (Dec 2, Maaz). Atlas holds no DDL. Once an entity's SQL is
  applied, the agent offers a `CREATE TABLE` per entity in the working folder (an `ALTER TABLE` after a model change),
  and the entity's table and its load process in the catalog. After each apply it names the next step.
- **Check runs on the server** (rules exist once, in `core/`). The laptop runs no rules for now; a local check can
  come later if real use asks for it.
- The **Local Workbench** stays, lean: one HTML page that reads the project folder, the same with either bridge. It
  only views and shows the problems the server sent back at the last load.
- A small **helper script** ships with the plugin: two commands, pull and push, no rules and no sign-in. It is one
  Python file that uses only what comes with Python, so there is nothing to install (Nov 21, Maaz).
- The problems reach the Local Workbench as a file (Nov 21, Maaz): the AI saves the server's answer as
  `problems.json` in the project folder, and the Extension Bridge saves the same file itself. The page reads it.
- The AI may apply after the person reviews and says yes in chat (see "How work happens").
- The tools were settled in the Operations tables step (Nov 21): see "Operations and MCP tools" below. The extension
  calls the helper script (Nov 29), so packing and uploading exist once, in `atlas.py`. To try on Azure: the server
  handing out upload links, Claude Code signing in to the MCP server, one upload of the biggest real project.
- How the Local Workbench page reaches the folder is decided with the helper script and the Extension Bridge, when
  they are built, since the three go together (Nov 29, Maaz).
- **Agent context** (Nov 29, Maaz): what AI sessions in VS Code learn is kept as context of the Agent type, pulled as
  `context_records/agent.jsonl`. The snapshot's README tells the AI to read it first and to add a context record
  there to keep something new; the push makes it a draft like any change. No separate instructions file.

## Operations and MCP tools (Nov 21, Maaz)

- The full list of operations, 37 web routes and 20 MCP tools in six groups, was agreed on Nov 28 (Maaz). Creating a project is web only and saved directly. The web review page also lists a
  change set's changes, through the same `core/` function as `list_change_set_changes`.

The operations tables (`design/operations/`, Nov 21 to 28) were removed on Nov 29 (Maaz): the code and each MCP
tool's own description say the same. What was decided:

- **20 MCP tools in three groups**: 7 for tenants, projects and the tenant lock, 10 for snapshots and change sets, 3 for
  Databricks. v2 had about 45.
- **Exact names.** A tool's inputs and outputs use the name of the column they are matched against (`tenant_code`,
  `project_name`, `project_change_set_status`), never a short alias. Names and codes, never ids; only a change set and
  a Run are named by their id.
- **Explicit over clever.** A tool never guesses from a missing input, and actions that differ in intent are separate
  tools. Each tool's answer carries what the AI needs for its job and next step, checked against the table it reads.
- **One set of change set tools for both kinds**, with a required first input `kind`: `project` or `metadata`. The
  word is metadata, not catalog, because "catalog" already means the Databricks catalog (`tenant_catalog`).
- **Snapshot** is the zip a pull downloads; the tool is `create_snapshot`.
- **Load and validate are two tools.** `load_upload_into_change_set` loads the uploaded file into the change set and
  returns the counts; `validate_change_set` runs the rules. A push carries the version of the snapshot it was built
  on, so a push built on an old snapshot is refused at load.
- **No reading tools.** No tool lists tables, describes a table, or reads scope, records, Notes or prompts: a snapshot
  holds them as files, which the AI can search without tool calls. A project snapshot therefore carries each scope
  table's columns, enrichment and profile. `see_project_scope` (step 4b) goes away once `create_snapshot` exists.
- **Tenant lock tools as in v2**: check, acquire (acquiring again renews), release (your own) and override (someone
  else's).
- **Profiling**: one list of batch IDs per Run for the tables that name a batch column, `environment_code` (the
  project's default environment if left out, then `dev`), and the Run applies its own change set at the end. No masking check; that is ingestion's job.
  Any error fails the Run with its reason, as AI Runs do (Nov 30, first deployment: an error it did not expect left a
  Run "running" after its first log line). A Key Vault value whose app setting is missing names the parameter, never
  its value, which may be the secret itself.
- **`execute_databricks_sql`**: one statement that reads (Nov 29, Maaz; v2 took 25, see `databricks.md`), checked
  with `sqlglot` (package approved), named by `tenant_code` and `environment_code` only, at most 50 rows, values
  returned as they are, and its own per-person switch (ACCESS-010, Approved). Its answer is one line of compact JSON,
  the column names once and each row a list (Dec 11, Maaz): the MCP library pretty-printed a dict with one value per
  line, about 60% bigger, and a text table would blur null and empty text.
- **Default environment** (Dec 11, Maaz): a project setting names the environment profiling and SQL use on the
  tenant's data lake (`project_config.default_environment_id`, named in a record by `environment_code`; empty: `dev`).
  A profiling Run that names none uses it, and the Run dialog starts on it. `execute_databricks_sql` stays a tenant
  tool with no project, so the plugin passes the project's default, from `settings.jsonl` or `get_project_detail`.
  It sits on the project, not the tenant, because a project already has a settings page and a save path. GDS export
  keeps its own pick. The column is in the `CREATE TABLE`, not an `ALTER`, because the next deployment is a fresh
  install.
- **Foreign catalogs** (Dec 12, Maaz): profiling reads a table whose connection has a foreign catalog through it, by
  its names there, on the tenant's data lake connection as before (`design/workflows/analysis.md`). A blank name
  there is the table's or column's own: a GDS import leaves them blank, and federated catalogs usually keep the
  source's names. No new rule: a person puts a Source table in scope because it has a foreign catalog. Only
  profiling for now (Maaz); the plugin's SQL and a global tenant's catalog stay as they are (`docs/plan.md`, Next).
- **No hidden checks from v2.** When v2 is read for how something worked, its ideas are taken, not its unasked guards.
- **New columns, each added with the step that uses it**: `upload_number` on both change set tables (step 4c) and
  `security.tenant_principal_access.sql_access_enabled` (with the SQL tool).
- **Logging of MCP tool calls** is its own topic, to study from v2 and design separately.
- Web route names for pages that are not built yet are settled when each page is designed.

## Building and deploying

- No GitHub Actions and no automatic deploy. Claude has no access to the live apps.
- `scripts/build.py` makes files in `dist/`: the `web/` folder (web app + core) for the Databricks App, `mcp.zip`
  (MCP server + core) for App Service, `plugin.zip` and `bridge.vsix` to share. Maaz uploads them by hand, following
  `docs/deploy.md`.
- The Databricks App takes a folder, not a zip: upload the `web` folder to the workspace and point the App at it,
  as in v2.
- `core/` is a folder, not a deployment. The build copies it into both server uploads. Rebuild both when it changes.
- Each upload has a `version.txt` (git commit and build time), shown on the web app's `/health` and the MCP server's
  `/health/live`. This replaces v2's manifests, checksums and diagnostic SQL files.
- `scripts/db_install.py` runs the install and seed scripts and the starter prompts against a database you name
  (Nov 29): host, port, database and login are variables at the top of the file, the password is asked for
  when it runs, and named files (or `prompts`) run only those.
- `database/manual/project_settings.sql` (Nov 30, Maaz) sets the Silver and Gold naming instructions, SCD types and
  audit columns of the projects it names by tenant code and project name, replacing what they had, and moves each to
  a new version. Run by hand, never by the install. Its values are the GRDM projects' settings, with ID and key naming
  examples that follow the Silver and Gold prompts' own conventions (`<Entity>ID`, `<Name>Key`), and no tenant names.
- `database/manual/project_cleanup.sql` (Nov 30, Maaz) deletes a project's work from one step on, with everything
  built from it, by tenant code, project name and step, for a clean rerun. The only place rows are deleted rather than
  switched off: a reset Maaz runs by hand, locked rows included. Scope, settings, context records, change sets and
  Runs stay; the project moves to a new version. Silver mapping takes its code and checks but not Gold, whose
  systems come from the Silver model.
- The build and the install also run on Windows (Nov 29, first deployment): the scripts read the repo's files as
  UTF-8 (the starter prompts are not plain ASCII), find `npm` by its full path, and `.gitattributes` keeps `.sh` files
  with Linux line endings, because App Service cannot run `startup.sh` with Windows ones.

## How the apps use core/ (Nov 21, Maaz)

- `core/` is a plain Python folder at the repo root. `scripts/build.py` copies it next to each app's `app.py` in
  `dist/` (the web folder for the Databricks App, `mcp.zip` for App Service), so both apps write
  `from core.access import require`. Tests and local runs start from the repo root, where the same import works.
- `core/` never imports from `web_app/` or `mcp_server/`, and never reads settings or secrets. Each app opens its
  own database connection from its own settings and passes it to `core/`.
- `core/`'s Python packages go into both apps' `requirements.txt`. In `pyproject.toml` they are the main
  `dependencies`; each app has its own group (`web`, `mcp`), and `scripts/build.py` writes each upload's
  `requirements.txt` from `uv.lock` (exact versions with hashes) with only core's packages and that app's group (step 5b).
- `core/` never commits. It writes inside `conn.transaction()`, so each call saves all of its changes or none. The
  apps pass an autocommit connection, which makes each call its own transaction; tests pass one that is rolled back.
- Tenant lock (step 3b, changed Nov 21, Maaz): you choose how long when you take it, 1 minute to 4 hours, 60 minutes
  if you do not say. Taking it again while you hold it starts your time over, and an ended lock is replaced by the
  next person who takes it. Anyone with `CHANGE` (Developer, Tenant Admin, Super Admin) can end anyone's lock,
  as in v2. Since Nov 21 (Maaz) these are two actions: release for your own lock, override for someone else's
  (`release_lock` and `override_lock`, step 4c1). An override ends the lock whoever holds it. Asking "are you sure?" first is
  a web app and plugin job, not `core/`'s. Releasing is never implicit (Nov 21, Maaz): no Run, push, Apply,
  MCP tool or `take_lock` call releases a lock on the side; they are refused while someone else holds it. The web
  app gets a separate Release button and the MCP server a separate release tool.
- Tests never only repeat the code back (Nov 21, Maaz): each test checks saved rows, a refusal, or a returned value
  the code could get wrong.
- **The MCP server keeps v2's App Service settings exactly** (Nov 21, Maaz): the same `GDS_*` names already set on
  the portal (`GDS_ENVIRONMENT`, `GDS_DATABASE_DSN`, `GDS_ENTRA_TENANT_ID`, `GDS_ENTRA_API_CLIENT_ID`,
  `GDS_MCP_PUBLIC_URL`, `GDS_CURSOR_SIGNING_KEY`, `GDS_LOCAL_PRINCIPAL_OBJECT_ID`, `GDS_DATABRICKS_SQL_MAX_ROWS`,
  `GDS_DATABRICKS_SQL_TIMEOUT_SECONDS`, `GDS_METADATA_SNAPSHOT_*`) and the same `startup.sh` start command. v3 adds
  no new required setting, and does not refuse a v2 setting it no longer uses (v2 refused unknown `GDS_*` names).
  Built in step 4b.
- MCP server (step 4b2, Nov 21, Maaz): the official `mcp` library (`MCPServer`), stateless with JSON answers like v2.
  Each tool finds the user, calls one `core/` function with `via_mcp=True` and returns its answer; a refusal is a tool
  error starting with its rule ID. Sign-in: on Azure, App Service sign-in checks the token and sends the claims in
  `X-MS-CLIENT-PRINCIPAL`; the server takes the object ID and refuses another Microsoft tenant than
  `GDS_ENTRA_TENANT_ID`. Locally, `GDS_LOCAL_PRINCIPAL_OBJECT_ID` names the user (demo IDs in `database/demo/`). The
  server answers only to the host in `GDS_MCP_PUBLIC_URL` (and this computer when local). It reads `GDS_ENVIRONMENT`,
  `GDS_DATABASE_DSN`, `GDS_MCP_PUBLIC_URL`, `GDS_ENTRA_TENANT_ID` and `GDS_LOCAL_PRINCIPAL_OBJECT_ID` so far.
- v3 goes into v2's own App Service and Databricks App (Nov 21, Maaz): the Entra app registration, App Service sign-in
  and its settings stay as they are; Maaz installs a new database and changes only the DSN value. Any change to the
  deploy setup needs a reason told to Maaz first. So the MCP server keeps v2's addresses that App Service sign-in lets
  through without a token: `/health/live` (up, which build), `/health/ready` (can reach the database, else 503) and
  `/.well-known/oauth-protected-resource` (and `/mcp` after it), which tells VS Code to sign in with Microsoft for
  `GDS_MCP_PUBLIC_URL` and the `workbench.access` scope, exactly as v2 (step 5a). It has no `/health`, because App
  Service sign-in would answer it with 401.

- Web app sign-in (step 4a2, Nov 21, Maaz): Databricks Apps send the signed-in person's email in the
  `X-Forwarded-Email` header; the web app finds the user with `core.access.find_user` and every call then goes
  through `require`. Locally, the page's "pick a demo user" sets the same header, so there is no separate local
  sign-in code. (v2 resolved users through Databricks with the forwarded access token; not needed.)
- The web app keeps v2's `GDS_WEB_*` setting names (`GDS_WEB_DATABASE_DSN`, `GDS_WEB_ENVIRONMENT`,
  `GDS_WEB_STATIC_DIR`) and adds none.
- Web app on Databricks (step 5c, Nov 21): the upload is the folder `dist/web/`. Its `app.yaml` (kept in
  `web_app/app.yaml`) starts `python app.py` and maps `GDS_WEB_DATABASE_DSN`, `GDS_WEB_FOUNDRY_OPENAI_BASE_URL` and
  `GDS_WEB_FOUNDRY_API_KEY` to v2's App resources `postgres-dsn`, `foundry-openai-base-url` and `foundry-api-key`, so
  nothing changes on the Databricks App itself. The App installs `requirements.txt` (v2 used `uv run` with its own
  packages; v3 has no package to install, so plain `requirements.txt` is simpler). v2's other App resources stay but
  are not used yet. The backend serves the built page from `static/`; locally Vite serves it instead.

- Web routes (step 4a2): each route finds the user, calls one `core/` function and returns its answer as JSON. Not
  signed in or switched off: 401. "Not found" (ACCESS-001): 404. Any other refusal: 403. Wrong shape: 422. Each
  refusal carries its rule ID. Apply and Reject answer `{"applied"|"rejected": bool, "problems": [...]}`. One
  autocommit connection per request for now; a pool can come later if needed.

- Web page (step 4a4, Nov 21, Maaz): React, Vite and TypeScript only; any other library is added when a page needs it,
  after asking Maaz. Locally Vite serves the page on 127.0.0.1:5173 and passes `/api` to the backend on 8000. The
  page sends `X-Forwarded-Email` itself only in the local dev build, from the "Signed in as" picker; the built page
  never does. The layout for many pages gets its own design step before the second page.

- How we plan and build (Nov 21, Maaz): each workflow gets an Operations table before it is built, reviewed by
  Maaz; then it is built vertically (rules, `core/`, web route and
  MCP tool together). Shared code is pulled out when a pattern repeats, not designed ahead.

## Local testing

- Throwaway Postgres with install, seed and demo data (`database/demo/`, never sent to Azure).
- Web app and MCP server run on localhost. Local sign-in: pick a demo user, so each role can be tried.
- No fake AI and no fake Databricks (Nov 21, Maaz): they bloated v2 and pointed the wrong way. How Runs and
  profiling are tried locally is decided when those steps are built.
- Demo data (step 4a1, Nov 21, Maaz): everything demo in one folder, `database/demo/` (its `README.md` lists the
  files), apart from install and seed, loaded by `scripts/local_db.py` into `gds_local` only. Metadata only. Tenant
  ACME (private) has three made-up systems in the style of real products, about 22 Source tables: SAP-style ERP,
  Salesforce-style CRM and Workday-style HR, with names from each product's public naming. They overlap on purpose
  (a Salesforce account carries its SAP customer number, a Salesforce user its Workday worker ID). GDS (global data
  lake) holds ACME's Bronze copies and one Silver table on gds_us, plus two tables of its own. Users Asha (Viewer),
  Ben (Developer), Cara (Tenant Admin) in ACME with MCP access, and Sam (Super Admin); project Sales with an empty
  scope. v2's GRDM sample was not used: too big (126 Bronze tables), one system, and a real company schema. Only the
  reference rows the demo needs are in it. The test database is built without it (`local_db.main(with_demo=False)`), because
  test fixtures make their own rows; `tests/test_demo_data.py` loads it inside each test's transaction.
- `90_roles.sql` (database logins for the apps) moves to step 5: locally the apps connect as the Postgres owner.
- App logins (step 5d, Nov 21): `gds_web_runtime` and `gds_mcp_runtime`, v2's names, each with read and write on
  every table and nothing else (no new tables). Logins belong to the whole Postgres server, so `90_roles.sql` keeps an
  existing login and its password and only grants; a new one gets its password by hand, never in a file. The preflight
  does not drop them. `99_verify_install.sql` checks both can read and write every table.
- Works on Maaz's laptop and in Claude's cloud session (web app and MCP only; no VS Code there).
- `uv run pytest` runs the tests against their own database, `gds_test`, rebuilt once per run, so `gds_local`
  is never touched. Each test runs in a transaction that is rolled back.

## How work happens

- Every AI step: **Run** makes a draft change set, you **review and adjust**, you press **Apply**.
- Apply saves the whole change set in one transaction, or nothing. A person reviews the draft, then presses Apply or
  tells the AI in chat to apply it, as in v2; the AI never applies without that yes (Nov 21, Maaz, from the Bridge
  discussion).
- Scope and profiling don't use AI. Code generation does: the AI writes the SQL from the mapping.
- Two kinds of Run in the web app, one shot and tool based. No automatic re-prompting or repair loops.
- The workflow flows (what each step reads and writes, and how a Run works) are in `design/`.
- No chat in the first version.

## Access tables (step 1a)

- One schema per area and numbered install files, the same pattern as v2 (file list in `plan.md`).
  Tables have an `id` column. No functions, no triggers.
- `00_preflight.sql` holds commented-out drops for a fresh install and stops unless the database is clean.
  `99_verify_install.sql` checks the install: expected tables, nothing extra, primary keys, no functions or
  triggers. Both use a short `DO` block; that is install checking, not app logic.
- `security.principal` (one person) holds email (lower case, how the web app finds you) and Microsoft object ID
  (how MCP finds you). Users, with both, are loaded by Maaz's own data load, like reference and foundational data;
  the apps never fill the object ID (Nov 21, Maaz).
  v2's separate identity table is folded in.
- No service principals for now; add them if something automated needs to sign in.
- `tenant_principal_access`: one row per person and tenant, with role, MCP access, who granted it.
  No end date (Nov 20, Maaz): access lasts until a Tenant Admin removes it, which deletes the row (no `is_active`
  flag). To shut a person out of every tenant at once, switch off their user (`principal.is_active`).
- `tenant_lock`: at most one per tenant, up to 4 hours. No lock history table.
- `tenant.tenant_visibility` is `global` or `private` (as in v2): every signed-in user can read a global tenant.

## Database patterns (every install file; the install scripts are the source of truth)

- Table names are singular and use the v2 names (`core.tenant`, `core.object`, `core.attribute`,
  `security.principal`).
- Column names are the v2 names. Every table has `<table>_id` (BIGINT identity) as its primary key, and its
  own fields carry the table name (`core.lane` has `lane_id`, `lane_code`, `lane_name`, `lane_description`;
  `core.attribute` has `attribute_id`, `attribute_name`). A foreign key column has the same name as the key
  it points at (`tenant.lane_id`, `object.zone_id`).
- Audit columns as in v2 on every table: `created_time`, `created_by`, `updated_time`, `updated_by`
  (`*_by` defaults to the database login). No triggers: `core/` sets `updated_time` and `updated_by`.
  `99_verify_install.sql` checks every table has them.
- The `value` JSONB column stays on every table that had it in v2.
- Named keys and checks: `pk_`, `fk_`, `uq_`, `ck_`; `ux_` unique indexes ignore upper/lower case and outer
  spaces; `ix_` indexes on foreign keys to other core/security tables. v2's extra keys that prove an
  attribute belongs to its object (lineage) and an object to its connection (process) are kept.

## Catalog, pipelines and reference lists (steps 1b and 1c)

- **Who a table belongs to, and the data lake** (Nov 21, Maaz): a table's owner is `object.source_tenant_id`. It
  decides who sees the table, scope and locks. Not a source connection: Silver and Gold come from many systems, so
  a source connection would have no single answer, and where a Bronze table came from is ingestion lineage. The data
  lake flag is on the tenant only (`is_data_lake`); `connection.is_global_data_store` is dropped so the two can
  never disagree, and `gds_connection_id` is renamed `data_lake_connection_id` (CATALOG-001).
  Locks follow the source tenant too (Nov 21, Maaz): changing ERP's Bronze table needs ERP's tenant lock and is
  blocked by ERP's catalog lock, never the data lake tenant's.
- **What tables you see from a tenant** (step 3c, Nov 21): `core.catalog.list_tables` lists the tables whose source
  tenant is that tenant, plus those of every active global tenant (marked `is_global`), because those are the tables
  its projects may scope (SCOPE-002). Never by the connection's tenant, so a member of the data lake tenant does not
  see other tenants' Bronze tables. Switched-off tables, and tables on a switched-off connection, are left out unless
  asked for. Each row says whether it can go into scope (`scope_001` and `scope_002`, the same functions 3d uses).
  Fixed order (zone, schema, name), 50 per page with the total, paged in SQL (Nov 21, Maaz). The scope-only filter
  in SQL is the SCOPE-001 zone check, using the same Python zone list; SCOPE-002 always holds for listed tables.

- Reference lists (`<list>_id`, `<list>_code`, `<list>_name`, `<list>_description`, `is_active`; as in v2,
  location type and the pipeline lists have no code, and their name is unique instead): system type, connection type,
  object type, zone, environment, location type, connection parameter, system notebook, chunk type,
  file type, data operation, process type.
- **Process types are seeded** (Dec 2, Maaz): `SQL` (a SQL file) and `Notebook` (a Databricks notebook, for a step SQL
  cannot do), named as in GDS, in `database/seed/05_process_type.sql`. The GDS import skips reference lists, so
  without the seed no process could be saved. Mostly SQL.
- **Every process group runs after a copy group** (Dec 2, Maaz). A copy group is a system's tables that load
  together; most systems have one. A load names the tenant, its systems and copy groups (all by default), copies
  each copy group's tables, then runs its process groups. A second copy group is for tables on another schedule,
  such as two tables daily and all of them on the weekend.
- Not carried over: domain, currency, purge policy, pipeline and job type (nothing in v2 used them).
- Moved to later steps: context types (1d), Silver entity types (1e); Gold fact types were dropped later.
- Dropped flags: `attribute.is_mapped`, `attribute.is_purge`, `attribute.is_locked`, `object.is_locked`.
- Connections keep values per environment (`connection_value` + `connection_parameter`), as in v2.
  Foreign catalog fields stay.
- `copy_group_control` is not kept: it holds run state (last run time), not setup.
- Databricks will read the pipeline tables in future, not yet.

## Projects, workflow and change set tables (steps 1d to 1g)

- Same tables as v2, with the v3 patterns (`<table>_id` keys, named keys and checks, audit columns, no
  functions or triggers). Files `04` to `12` in `database/install/`; Notes have their own file (`05_project_context.sql`).
- The models keep the v2 words, operational and dimensional (Nov 18, Maaz): `operational_entity`,
  `operational_attribute`, `operational_entity_source`, `operational_attribute_source`, `operational_link`, and the
  same five with `dimensional_`. Mapping and code follow: `operational_object_mapping` + `operational_attribute_mapping`,
  `operational_code` + `operational_code_system`, and the same with `dimensional_`. The operational model builds
  the Silver zone and the dimensional model builds the Gold zone.
- Only top rows have `project_id` (Nov 18, Maaz): the project's own tables, entities, subject areas, validation
  groups, and analysis rows about a scope table. Child rows (Note, subject area table, mapping, code, code system,
  validation check, and the model rows below) point at their parent by id alone. New rules for what this gives up:
  SUBJECT-AREA-001, MAPPING-001, CODE-001 (Proposed).
- Operational and dimensional models (Nov 18, Maaz): only the entity has `project_id`. Attributes, entity sources,
  attribute sources and links point at their parent by id alone. An attribute source stores just the two attributes;
  a link stores just the child attribute and the parent entity. The cross checks this gives up (source table in
  scope, source column from one of the entity's source tables, same project) are rules in core/,
  OPERATIONAL-001 to 003 and DIMENSIONAL-001 to 003 in `docs/rules.md` (Approved Nov 18).
- Analysis rows about a scope table point at the scope row `(project_id, object_id)`, so they can only be about a
  table in the project's scope.
- Nothing is deleted by a push, a Run or a hand edit (Nov 21, Maaz): they switch a row off (`is_active` false).
  Every workflow table has `is_active`, like projects, scope rows, Note groups and Notes, and most have `is_locked`.
  A switched-off row keeps its row key, so switching it on again brings the same row back, never a second copy.
  Deleting for good is a separate process on the management screen, designed later. (This replaces the Nov 18
  decision that workflow rows had no `is_active` and were deleted in an Apply.)
- `project.project_config`, one row per project, holds the settings v2 kept on the project row: the schema lists,
  SCD type per model (type 1 or type 2), naming instructions per model (free text; key names are fixed conventions
  in core/, not naming instructions, Nov 28), audit columns per model (a JSON list of the columns the load adds to
  every entity; with type 2 it includes the history columns RecordStartTime, RecordEndTime, IsCurrentRecord), the
  two sample settings (`is_sample_storage_allowed`, default false; `sample_size`, default 5, maximum 10 in core/),
  `subject_area_target_column_count` (default 800, Nov 28), and the default AI settings (model, reasoning effort,
  max turns; the model points at `reference.agent_model`; the validation retry count was dropped Nov 28). Empty
  naming or audit columns mean the defaults in core/, the same as v2 (core/ offers the type 1 or type 2 audit
  defaults). v2's technical columns template is folded into naming and audit columns (Nov 18, Maaz).
- The schemas a project's entities live in are two JSON lists on `project_config` (`operational_schemas`,
  `dimensional_schemas`, several each, as in v2). Each entity keeps its schema name as text.
- Coverage thresholds are left out until a check uses them.
- `project_version` replaces v2 `project_revision`. Project lock is `project.is_locked`.
- Sample values are one column on the profile, `attribute_profile.sample_values`, a JSON list of text (Nov 18,
  Maaz; no position or count). Profiling fetches and stores them, so they exist once a table is profiled.
  Profiling keeps v2's counts and percentages.
- Enrichment has `object_definition` and `object_grain` (v2 `object_description`) and `attribute_definition`.
- Entities have a definition and a Grain. Attributes mark the generated key with `is_surrogate_key` and the
  natural key with `is_natural_key`. Dimensional entities have `dimensional_entity_type` fact or dimension
  (no fact type: nothing downstream changes with it, Nov 18, Maaz). Operational entities have an optional entity type.
- Sources are tables (operational) or operational entities (dimensional) only; v2's Note as a source is gone. The
  note for mapping is `*_source_note`. A link is a child attribute pointing at a parent entity; any link is allowed.
- Entities store `*_entity_dependency_order` (load order, parents first). A separate step without AI works it out
  from the links when a person runs it, and writes a draft; it is empty until then. A person can edit it, and a
  locked entity keeps its order (Nov 28, Maaz; this replaces "nobody types it by hand").
- Dropped from v2: link cardinality, basis and role name,
  bridge kind, mapping JSON documents and templates, code artifact type and git fields,
  digests, run ids (runs come in step 1h), project lock and event logs.
- Code: a source system of an entity is usually in only one of its code files; core/ warns, never blocks (CODE-001, Nov 20, Maaz).
- Note types are `reference.context_type`, filled by `database/seed/01_context_type.sql` (MERGE, safe to rerun).
  v2's `context_type_workflow` is gone: the prompt builder decides which types go to which step.
- Validation groups and checks are back, as in v2 (Nov 18, Maaz), split like mapping and code:
  `operational_validation_group` / `_check` and `dimensional_validation_group` / `_check` in
  `12_workflow_validation.sql`. A group belongs to one entity and one source system and keeps its project; it has
  no name (Nov 28, Maaz; it belonged to a project and a system, with a name). Postgres checks only that values
  are from their lists; which operator needs which value lives in core/ (v2 had it as long Postgres checks).
- Change sets keep v2's horizontal shape (Nov 18, Maaz), with one JSON list per table, one to one: every project and
  workflow table a person or VS Code can change has its own `*_document` in `application.project_change_set`
  (plus `project_config_document`, one record), and every catalog and pipeline table VS Code can change has its own
  document in `application.metadata_change_set` (`object`, `attribute`, ingestion mappings, copy groups, copies,
  member groups, members, process groups, processes). A new editable table gets its document in the same pull
  request. Status is receiving, draft, applied or rejected; project change sets record the project version they
  were built on. Apply saves every document in one transaction, parents first, or nothing.
- A push from VS Code is one upload through Azure storage, loaded into its change set in one go (see "Bridge"). The
  change set is receiving until the upload is loaded; Apply refuses a change set that is still receiving. The two
  chunk tables for pushes in pieces (`project_stage_chunk`, `metadata_stage_chunk`) and rules CHANGE-SET-006 and 010
  were dropped (Nov 21, Maaz): nothing uses them, and they can come back if a real need shows up.

- **Scope drafts** (step 3d1, Nov 21, Maaz): a draft holds only the changes, one record per table. A record names its
  table by row key only, in words: the connection's tenant code, system code, connection code, schema and name
  (compared like the `ux_` indexes, ignoring case and outer spaces). `is_active` and `is_locked` are the values to
  set on the scope row, not part of the key. Nothing is ever deleted; taking a table out switches its row off.
  Deleting is its own feature on the management page, later. Only the project's tenant lock counts, even for a
  table that sits in the lake or belongs to a global tenant. A record of the wrong shape is the caller's mistake
  (ValueError); a table that does not exist or may not be in scope is a problem in the saved draft. Checking a draft
  returns every problem at once, each with its rule ID and record number; Apply (3d2) refuses if any is found.
  SCOPE-001 and 002 are checked only for records that put a table in scope (`is_active` true); switching a table
  off is always allowed. CHANGE-SET-005 flags a Run or push only when it would change a locked row's values.
- **Applying a scope draft** (step 3d2, Nov 21): `apply_scope_draft` needs CHANGE, the project's tenant lock and an
  unlocked project. In one transaction it locks the project and change set rows (`FOR UPDATE`), so two Applies at
  the same moment cannot both pass the version check, then runs the same rule functions as `check_scope_draft`
  (one copy). Any problem: nothing is saved and the problems come back. Otherwise each record updates the
  project's scope row for its table or adds one (a switched-off row is switched back on, never duplicated); a
  record that switches off a table with no scope row does nothing; the change set is marked applied with who and
  when; the project version goes up by one. It returns the list of problems, empty when applied.
  `tests/test_apply_concurrent.py` proves the row lock with two real connections: the second Apply waits, then gets
  CHANGE-SET-002. Without `FOR UPDATE` both drafts were applied, so the version check alone is not enough.
- **Rejecting a scope draft** (step 3d3, Nov 21): `reject_scope_draft` needs the same as Apply (CHANGE, the project's
  tenant lock, an unlocked project) and works on a draft, or on a change set still receiving (CHANGE-SET-001, changed Nov 21, Maaz). It marks the change set rejected
  with who and when; the project, its scope and its version do not change. An out-of-date draft (CHANGE-SET-002)
  can still be rejected, which is how it is cleared. Like Apply, it returns the problems that stopped it.

## Kept from v2

- Change sets (metadata and project) with review and all-or-nothing Apply.
- Tenants, users from Microsoft sign-in, roles (Viewer, Developer, Tenant Admin; v2's Architect is dropped, Nov 20), Super Admin,
  MCP access switch, project lock, **tenant lock**.
- Metadata catalog in Postgres, including ingestion and processing pipeline tables.
- Bridge and Local Workbench.

## Dropped from v2

- Logic in Postgres functions.
- Copies of rules in JavaScript and PowerShell; PowerShell twins.
- Snapshots, staging chunks, digests, receipts.
- Worker queue, claims, heartbeats, retries.
- Prompt Studio and the layers around prompts (variables, readers, assignments).
- Configurable mapping templates. Mapping has one fixed shape.

## Prompts

- Two tables in `14_application_prompts.sql` (Nov 18, Maaz): `application.prompt` (v2 `prompt_template`) and
  `application.prompt_version` (v2 `prompt_template_version`; every save is a new row, rows never change).
- A prompt is for one step (`project_workflow`) and one kind of Run (`workflow_execution_mode`, `one_shot` or
  `tool_assisted`). Steps: object enrichment, attribute enrichment, analysis, subject area, operational, dimensional,
  operational and dimensional mapping, code and validation. Profiling has no prompt (no AI).
- Prompts are global (`tenant_id` empty) or belong to one tenant (Nov 18, Maaz). One default per step and kind of
  Run among the global prompts, and one per tenant. A Run uses the tenant's default if there is one, otherwise the
  global default (core/ decides). Starter prompts are seeded as global prompts, so a new tenant works at once.
- A version has two texts, `system_prompt` and `instruction_prompt`. A tool based prompt explains its tools in its
  system prompt (v2's separate tool instructions are dropped, Nov 18, Maaz).
- A Run uses the latest version unless the person picks another. No publish or retire step.
- Saving a prompt writes a new version directly, not through a change set: prompts are app settings, not project data.
- Dropped from v2: prompt code, workflow stage tables, ownership scope column, publish and retire status, digest,
  agent tool names (the tools come from the code for each step), prompt assignments.
- At Run you pick a prompt version and can add extra instructions for that run. Each run records both.
- **A prompt is sent as it is written** (Nov 29, Maaz: inputs were not in tags and not explained). The system text
  explains each input under `### Inputs`, and the instruction puts each input in a tag of its name around its
  placeholder. `core/prompts.py` adds nothing else but the person's extra instructions in `<extra_instructions>`: the
  hidden guide to the inputs and fields is gone, and a step's `inputs` are only its names (for PROMPT-001).
- **The starter prompts were rewritten** (Nov 29, Claude overnight, for Maaz to check) to one shape: the task, the
  inputs, how to do it as numbered steps, rules, reruns, the answer with an example. They were tried on GRDM with
  Luna and scored with `evaluation/guide.md`; the results are in the thread summary.
- **No tenant names in the prompts** (Nov 29, Maaz, a strict rule): a starter prompt's examples use neutral names
  (customer, order, product, employee), never a tenant's tables, columns or business words. The lake's own load
  columns (`gds_batch_id`, `is_data_valid`, `<table>_bz_id`) may be named.
- **Fact or dimension, the history union and small subject areas** (Nov 29 afternoon, Maaz's go-ahead): the Gold
  prompt decides fact or dimension from what one row records, with general definitions; a Gold mapping with several
  driving sources writes them as a valid union, one `UNION ALL SELECT *` branch each; and the subject area prompt
  again does not repeat big tables without need, and joins an area under a quarter of the target column count into
  the neighbour it links to most (Maaz chose this over the Nov 28 wording, which left 17 small areas on GRDM). Details in `design/workflows/`.
- **Link recall counts each join column** (Nov 29, Maaz): a link is the child's Bronze column it joins on and the
  parent's table, so one Atlas link from Holding to ListCode no longer stands for every Holding link to a list code.
  Replaced on Dec 1 by Relationship Recall (Evaluation, below).
- VS Code does not read these prompts (Nov 21, Maaz, replacing the Nov 18 note): there the plugin's skills are the
  instructions. The prompts are written for Runs in the web app.

## Runs (step 1h, Nov 19, Maaz)

- Three tables in `15_application_runs.sql`: `application.run` (v2 `workflow_run`), `application.run_event` (the Run
  log, v2 `project_event_log`) and `application.run_model_request` (AI usage, one row per AI call, v2
  `workflow_run_model_request`). Cost per tenant or project is a join through the Run.
- **One Run at a time per tenant**; Runs in different tenants run at the same time. Per tenant, not per project,
  because metadata is per tenant and VS Code can link projects. `run` has `tenant_id` so a unique index on running
  Runs can enforce it, even when two people press Run at once. RUN-001 (Approved) checks it is the project's tenant.
- If the server stops in the middle of a Run, its row stays running. core/ marks a Run whose Run log has not moved
  for 30 minutes as failed before starting the next one (Nov 28, Maaz; it was 4 hours, then 2 hours on Nov 22). That
  frees the tenant; it is not a retry.
- Status is running, completed, stopped or failed (`stopped` added Nov 28: a tool based Run at its turn limit, or
  whose model call failed, keeps its draft and says why). No queue, claims, heartbeats, recovery, digests or cancel.
- What the person picked goes in one JSON column, `run_request_document`, instead of v2's six selection tables.
  The prompt version is stored on the Run; versions never change, so no prompt snapshot is needed.
- The AI settings are copied onto the Run from `project_config` (or changed for that Run). Profiling has no AI,
  no prompt and no kind of Run.
- The Run points at the draft it made (`run.project_change_set_id`); change sets know nothing about Runs (Nov 19, Maaz),
  so VS Code pushes and hand edits are unchanged and step 1g's change set tables stay as they were (source `ai_run`).
  The review page finds the Run that made a draft with one lookup. Workflow rows have no run id (v2 had one on every
  row): the applied change set and its Run say who made them.
- Left out for now: budgets (add with cost control) and the MCP tool call log (decide at step 4b).
- **AI providers and models are lists** (Nov 19, Maaz): `reference.agent_provider` and `reference.agent_model`, filled by
  the seed and changeable later. A provider is the calling code in core/ (v2's SDK and provider are one thing now):
  `foundry_openai` and `foundry_anthropic` are two providers because their code differs, and a custom API would be a
  third. A new model of a known provider is just a new row. A model has the name the API expects (exactly the
  Foundry name), a display name for the web app, its reasoning efforts (a JSON list of codes)
  and its prices per million tokens (input, cached input, cache write, output; reasoning is billed as output).
  Endpoints and keys are app settings, not in these tables.
- The seed `database/seed/02_agent_provider_model.sql` (MERGE, safe to rerun) holds v2's three Foundry models with their
  Global Standard prices (Nov 19). A model with no price gives an empty cost.
- Every seed file is a MERGE: running it again updates existing rows and never adds duplicates (Nov 19, Maaz).
- `project_config` and `run` point at the model (`default_agent_model_id`, `agent_model_id`); the provider comes from the
  model. core/ works out each AI call's cost from the model's prices and stores it in `run_model_request.cost_usd`,
  so a later price change does not change past Runs. RUN-002 (Approved) checks the reasoning effort is one the model allows.

## Mapping

- Separate steps for Silver mapping (Source or Bronze to Silver) and Gold mapping (Silver to Gold).
- One mapping per target entity and source system, in two parts: an entity part (tables, rows to keep,
  sample query, transformation) and one free-text line per attribute.
- A mapping uses only the model as context, never another mapping. A lookup's facts about the parent come from the model.
- The AI writes the SQL from the applied mapping, completing a starter SQL that core/ builds (Nov 28).
- The SQL only gives the final data frame. The orchestrator loads it, usually a merge on the natural key.

## Path review (Nov 18)

Decisions from the review of the path from subject areas to code. The flows are in `design/`.

- The user controls, not the system. Few rules, checks and tests.
- Definition and Grain are two separate fields, on enriched source tables and on entities.
- Sample values per column, stored only if the project allows it. Two project settings: may samples be stored, and sample size.
- A table can be in more than one subject area. No area is an entity's "home": every Run builds as completely
  as it can, and the next Run builds on top.
- Related tables outside the area are given to a Run, one step out, marked as related.
- Silver and Gold models are two sets of tables with the same shape. Gold reads Silver only. Any Gold link is allowed.
- Notes for mapping sit on the entity source and attribute source rows. They say how, not why.
- Every entity marks its natural key.
- Code is stored like v2: a code file belongs to an entity and lists the systems it covers.
- Notes keep the v2 tables (`context_group`, `context_record`) plus `context_type` from the seed. The prompt builder
  decides which types go to which step. An Agent type serves VS Code. House standards are starter Notes.
- Scope and profiling stay as v2.
- Left for when each workflow is built: exactly what each Run is given, tools, prompts, Excel export and import of
  mappings. All but the prompt texts and Excel were settled on Nov 28 (see "AI Runs").

## Rules and checks

- Every rule lives in its group file under `docs/rules/` (index `docs/rules.md`) with an ID, what it means, why,
  what happens and an example. Only Approved rules get built. Every problem shown to a user names its rule ID.
- Non-obvious database checks are listed in the same group files, with their constraint names (Nov 20, Maaz).

## Access and rules review (Nov 20)

- Three roles: Viewer, Developer, Tenant Admin. v2's Architect is dropped; Developers change the catalog and projects.
- Three permissions in code, not in tables: `READ`, `CHANGE` (includes taking the tenant lock), `MANAGE_TENANT`.
  One function, `require`, makes every access check in a fixed order (`design/shared/access.md`).
- Membership has no end date; a Tenant Admin removes it (deletes the row), or the user is switched off.
- MCP access, the project lock and the proposed catalog lock are switches on the row they control, set by a Tenant
  Admin. The tenant lock stays a hold of at most 4 hours.
- Change sets never carry database ids. Records name rows by row key, looked up only inside the change set's
  project or tenant catalog. The database enforces a row key on every table people write
  (`docs/rules/row-keys.md`). "Row key" (our own tables) is kept apart from "natural key" (the source data's id). A link stays one per attribute.
- A relationship is keyed by project + from column + to column; its kind is a field.
- CODE-001 is a Warning, not a block: rare special cases are allowed.
- Nov 21 (Maaz): MCP access is needed by every role, Tenant Admins included; Super Admins always have it.
  SCOPE-002 approved (own tenant or global tenant only). A tenant has a metadata version
  (`tenant_metadata_version`, with `base_metadata_version` on metadata change sets) and a catalog lock
  (`is_metadata_locked`); named "metadata" because `tenant_catalog` already means the Databricks catalog.
  The process key stays as it is. A Note's row key is a small Note number in its group (`context_record_number`), not a title.
- Nov 21 (Maaz): a Silver entity can be built from any Source or Bronze table in the project's scope, not only Bronze.

## AI Runs (step 6 design, Nov 28, Maaz)

The AI steps, from enrichment to validation, were designed together. The flows and details are in
`design/overview/run.md`, `design/overview/path.md` and the files in `design/workflows/`; the rules are Proposed in
`docs/rules/`. The prompt texts come later.

- **One engine** (`core/runs.py`) for every step; a step adds only its inputs, its answer shape and how it is saved.
  Every step is one shot except the Silver and Gold models, which are tool based. Each step has one kind of Run.
- **The ledger.** A tool based Run works in a copy of the saved project that Python builds in memory when the Run
  starts. The AI reads it and writes its answer into it through tools, one entity at a time, so no reply hits the
  output limit. Python turns its changes into the draft at the end. It is never saved or reused, so it never becomes
  a second copy of the truth.
- **Stopped Runs.** At its turn limit (`default_max_turns`, suggested 100) or when a model call fails, a tool based Run
  stops and keeps its draft. To carry on, the person applies it and runs again; the new Run starts from what is saved.
- **Items are matched by name (D2).** An item the AI leaves out stays as it is, so a rerun gives only what changes.
  Short lists (an area's tables, an entity's or attribute's sources) are always complete.
- **Changes to locked rows are left out of the draft (D8)**, instead of blocking it; the log says so, and a tool
  refuses the write at once.
- **Inputs** are named, never given by id, with the database's column names, in four formats: rows, blocks, JSON and
  text. Counts, not percentages. Samples are cut at 60 characters and never shown for a column marked `is_pii`.
- **Fixed conventions for Silver and Gold** (`design/overview/path.md`): `SourceSystemID` is a number and the last
  column, filled by the code's SQL from `meta.system`; one surrogate key, an identity column named `<Entity>ID` in
  Silver and `<Entity>Key` in Gold; a clashing source column becomes `Source<Entity>ID`; a link is named after its
  parent's key. Naming instructions cannot change them.
- **Merged entities** (`is_merged`): one row per real thing across all systems, only when a Note asks for it or for
  a shared code list. They still get one mapping per system, and the code combines them.
- **Load order** is a separate step without AI; a person can edit it.
- **Mapping** is one shot with no tools: Python builds the table list with aliases, the person can change it, and an
  entity with more than 100 attributes is split into calls of 100. The table list is stored as JSON.
- **Code**: core/ builds a starter SQL from every field of the mappings, and the AI completes it. The person picks the
  systems a file covers. Fixed rules: `SourceSystemID` last, the driving table filtered with `:batch_id`, other Source
  or Bronze tables joined on their batch column too, Silver and Gold tables joined on the natural key only, a CAST
  only when the mapping asks, and a NOT MAPPED placeholder only when the AI cannot write a column.
- **Validation (D4)** reads the mapping, never the code, so a check can fail when the code is wrong. One group per
  entity and system. Every check counts the rows that break it and passes at 0. A separate framework runs the
  standard checks (natural key unique per system, required attributes not null, links that hold a real parent key),
  so the AI never writes them. Checks may use `:batch_id`, which the framework fills in.
- **New Note types**, seeded: `source_information`, `enrichment_requirement`, `analysis_requirement`,
  `subject_area_requirement`, `code_requirement` and `validation_requirement`. Each step reads a fixed list of types
  (`design/shared/notes-and-prompt-builder.md`).
- **Table changes:** `attribute_enrichment` gets `is_surrogate_key` and `is_foreign_key_candidate` and drops
  `is_primary_key`; `core.attribute` drops its inferred type; `project_config` gets
  `subject_area_target_column_count` and drops `default_validation_retry_count`; `run` drops
  `validation_retry_count` and gets the status `stopped`; entities get `is_merged`; attributes drop
  `is_audit_column`; a mapping's table list becomes JSON; a validation group gets its entity and drops its name.
- **Settled along the way:** the AI never renames (a person renames in the web app); attribute enrichment keeps
  the inferred data type; relationship counts come from a separate, optional relationship validation Run with no
  AI; the area dependency order is dropped; enrichment stays two Runs; `same_code_list` stays a link kind; each table
  is assumed to be in scope once; a code file covers the systems the person picks (D7 dropped).
- **Open points, as suggested:** mapping lines stay one text field; a draft is still saved if the tenant lock ends
  during a Run, and Apply needs the lock; tests feed one real saved answer per step to `save_draft` (no fake AI); the
  official `openai` and `anthropic` packages, no agent framework, SDK retries off; a second Run may start while a
  draft waits (CHANGE-SET-002 refuses the older one at Apply); one function in core/ decides the SQL names of tables;
  one `sample_size` setting; Import from metadata fills empty enrichment from the catalog, never nullability; the
  batch token is `:batch_id`.

## Change set engine (step 4c2, Nov 28; decided by Claude overnight, for Maaz to check)

- **One engine for every part** (`core/change_sets.py`). Each part is described in data in `core/parts.py`: the
  columns that identify a row and the SQL that works each out from names, the names it looks up (such as a link's
  parent entity), the plain value columns, and the SQL that reads the saved rows back as records. No per-part code.
- **A draft is worked out by saving it, then rolling back.** Validate, the counts and the changes list save the
  draft's records inside a transaction and roll it back; Apply keeps it when nothing blocks. So the rules always run
  on the project as it would be after Apply (as `docs/rules.md` says), and the review shows exactly what Apply saves.
- **A record may leave fields out** to keep the saved values; a missing record changes nothing (as the Bridge
  decided). Records are compared field by field with the saved row, so the review says added, changed, switched off
  or unchanged, with the saved value next to each change. Names (codes, parents) compare ignoring case.
- **Rules on the whole project run only for the parts a draft touches** (`core/rules.py`, `RULE_PARTS`), and a problem
  points at the record that touched the row, when one did. Warnings never block Apply.
- **When the database refuses a row** (for example a required field missing on a new row), the problem's rule ID is
  `DATABASE` and the message names the constraint. Those checks are the database's own, listed in the rule files only
  when they are not obvious.
- The catalog's helpers for SCOPE-001 and 002 are now `is_scope_zone` and `is_scope_tenant`, so each rule ID names one
  function (in `core/rules.py`).

## AI Runs as built (step 6, Nov 28; decided by Claude overnight, for Maaz to check)

- **One engine** in `core/runs.py`; each step is a `Step` in its own module (`core/enrichment.py` holds object and
  attribute enrichment, and is where their context is prepared). The prompt builder is `core/prompts.py`, the input
  formats and the one piece of code that describes a table are in `core/blocks.py`, the calling code in `core/ai.py`.
- **Calls run four at a time** within a one shot Run, instead of one after another: a scope of 93 tables took over
  an hour one by one. Answers are still turned into the draft in order, and everything else is unchanged. Eight at a
  time hit OpenAI's limit of tokens per minute for Sol on the relationships Run (52 of 93 tables skipped, rerun by
  hand); Foundry deployments have such limits too. A refused call is skipped and named in the log, never retried.
- **The system message is the same for every call of a Run** (its field list comes from the inputs of all the
  Run's calls), so the provider can cache it and the shared inputs that follow it. Before that, Sol's relationship
  calls cached almost nothing and cost about five times as much.
- **Model Runs may call several tools in one turn** (they run in the order given), so an entity and its attributes
  can be saved in one turn: Sol saving one thing per turn needed about 70 turns for an area of 27 tables.
- **Providers:** `foundry_openai` (production) and `openai` (the OpenAI API, for testing) use the same code, the
  official `openai` package and its Responses API, streamed, strict JSON schema, no retries. The web app reads
  v2's `GDS_WEB_FOUNDRY_OPENAI_BASE_URL` and `GDS_WEB_FOUNDRY_API_KEY`, and one new setting,
  `GDS_WEB_OPENAI_API_KEY`, which `scripts/run_local.py` fills from `OPEN_AI_KEY` in `.env`. The seed adds the
  `openai` provider with GPT-6.2 Sol and GPT-6 Luna (prices as on Foundry, cached input at a tenth); a deployment's
  install (`scripts/db_install.py`) switches off every model but Foundry's OpenAI ones (Nov 29, Maaz). With no model
  set on the project, a Run uses the first active model of a provider core/ can call.
- **Suggested order of the subject areas** (Nov 30, Maaz): the Silver and Gold Run dialogs list the areas parents
  first, from the foreign keys between them, each with its last Run; see `design/workflows/subject-areas.md`.
- **Working out a draft in batches** (Nov 30, first deployment): `core/change_sets.py` sends each part's lookups,
  and then its saves, in one batch (psycopg's pipeline mode), not one round trip per record. A 2,352-record
  attribute enrichment draft took 77 s per review call over a link 2 ms each way (past the Databricks App's request
  limit), now 1.7 s. If the database refuses a save, that part's records are saved again one by one, each in a
  savepoint, so the problem names the refused record as before.
- **Cancel a Run** (Nov 30, Maaz): `runs.cancel_run` and **Cancel run** in the web app; see `design/overview/run.md`.
  No new status, rule or table: a cancelled Run is `failed` with "Cancelled by <name>.", and `finish` ends only a
  Run that is still running, so nothing overwrites that end. VS Code has no cancel tool.
- **When the server fails** (Nov 30, Maaz: an agent that is not told what is wrong can never fix it): a failure that
  is not a problem or a refusal answers "The server failed: <error type>: <message>". The MCP tools add "This is not
  in your files: tell the person" (the MCP library would otherwise send only "Error executing tool <name>"), and the
  plugin skill tells the agent to report it and stop. The web page shows the same message instead of a bare Internal
  Server Error. The logs keep the whole error.
- **Why a model call failed** (Nov 30, first deployment): the SDK only says "Didn't receive a response.completed
  event" when a streamed answer ends any other way. `core/ai.py` now reads the event the stream ended with and says
  why: cut off (max_output_tokens, content_filter), the provider's error code and message, or the connection closed.
  What such a call cost is still saved.
- **Starter prompts are files**, one per step in `database/seed/prompts/`, loaded by `scripts/local_db.py` and
  `scripts/db_install.py` after the seed (a changed text becomes a new version; nothing is removed). A starter version
  has no author: `prompt_version.created_by_principal_id` may now be empty.
- **The guide to the inputs** that follows each system prompt lists the step's inputs, the formats and the meaning of
  the fields that appear (`FIELDS` in `core/prompts.py`), so the prompt texts stay short.
- **A Run fails** when no item was answered. A Run whose answers change nothing completes with no draft.
- **Tests use real answers** saved from a model on the demo data (`tests/answers/`), as decided on Nov 28.
- Added route: `GET /api/projects/{p}/runs`, the latest Runs of a project.

## Web app layout (Nov 28; decided by Claude overnight, for Maaz to check)

- **The Atlas prototype is the design** (Nov 28, Maaz; its frame replaced on Dec 5 by the prototype built with Maaz,
  see "The prototype built together becomes the app" below): the app takes its two stylesheets as they are, v2's own
  (`v2.css`, fonts inside) and the Atlas glass layer (`atlas.css`), and its markup and class names, page by page.
  The frame is first: the top bar (tenant, project, Switch Tenant, the person's menu), the sidebar (Projects, Change
  Sets, Prompts, the open project), and for a project its header (version, the tenant lock panel) and the ribbon of
  steps, each showing how its newest Run ended. "Choose a Tenant" leaves out data lake tenants (Nov 21). The ribbon
  says Notes where the prototype says Context (`docs/terminology.md`). Locally, the person's menu picks the demo
  person. Still React, Vite and TypeScript only. Until a page takes the prototype's markup, `styles.css` keeps its
  old look.
- **Overview** is the prototype's step coverage: per step a count, how its newest Run ended, and a link on (to the
  draft when one waits). For it the project detail also counts Notes, column profiles, code files and validation
  checks (`ROW_COUNTS` in `core/projects.py`).
- **Scope** is the prototype's: In scope and Inactive tabs, pick rows to lock, unlock, deactivate or activate them,
  and Add Tables (Source or Bronze, the prototype's Tenant and System pickers, a search on schema, table or system,
  50 a page, picks kept across pages). The Tenant picker narrows the list to the tables one tenant owns: the
  project's tenant or one global tenant, all of them to start (Dec 12, Maaz; it was a greyed-out box that filtered
  nothing). The System picker lists the systems the tables of that zone and tenant come from (`systems` in the table
  list), so a global tenant's systems are there too, on Source and Bronze; a Bronze copy's is the system it was
  ingested from. Each row says its tenant, and the pop-up is wide enough that nothing is cut off. Each makes a draft
  that opens in the draft pop-up; the old list of changes not saved yet (with Undo) is gone. The quick view came with
  piece 7.
- **Each step page is the prototype's own page** (Nov 29, Maaz: "exactly the same"), with its columns, filters,
  quick view, bulk bar and hand edits; every hand edit and bulk action makes a draft from the saved records. The
  shared pieces are in `proto.tsx`. Enrichment first: for it, the scope list also gives each table's batch column and
  column count, and `GET /api/projects/{p}/columns` gives one scope table's catalog columns. The prototype's "Primary
  key" column is v3's surrogate key. Left out: More (Import from Metadata, Export; exports are parked).
- **The Run dialog chooses what a Run works on**, as the prototype's does: scope tables (all chosen to start; for
  enrichment a locked table is left out), one subject area for a model Run, or entities for mapping, code and
  validation. The prototype picks one entity and system (or one system) for those three; here several entities may be
  chosen, because the backend takes a list and GRDM has about 90 entities. The page's own checkboxes are for the bulk
  bar only. **Profiling** is the prototype's results ledger and a table's column profiles with its sample values; the
  prototype's Environment and Last profiled columns are left out, because a profile does not store them yet.
- **Updated, Written and Stale** (Nov 29): records read for a page carry their row's last change
  (`read_records(with_times=True)`, used by the web app only); a draft never saves it (`well_formed` drops
  `updated_time`). A code file or validation group is Stale when its entity's mapping changed after it.
  **Add mapping** starts a new mapping by hand: the entity, the source system, then the editor with the model's
  sources as its tables. Since Nov 30 (Maaz: one long dropdown of entities was hard to get around) the dialog lists
  every entity and source system that has no mapping yet, with a search box and a box to show the mapped ones too
  (each with an Open link), instead of two dropdowns.
- **A mapping line's Source attributes** (Nov 29, Maaz: "same as prototype") are the model's attribute sources that
  come from the mapping's own tables, shown by the table's alias (`kata.entity_id`); nothing new is stored. Each line
  has Edit, which opens the mapping editor. The prototype's Default record is not a field of its own: the default
  stays in the line's transformation logic, as the AI writes it today (Nov 29, Maaz).
- **The pages for features not built yet are the prototype's, read only** (Nov 29): Metadata shows the tenant's
  catalog as sheets (`core/metadata.py`), and Tenant Access (Tenant Admins only, `access.list_members`) shows the
  people, the catalog lock and the project locks.
- **Also decided Nov 29 (Maaz):** adding and removing people stays in the separate user load, not in the app; so
  does creating lanes and tenants. Deleting and cleaning up in the catalog and in projects comes with extracts in the
  V2 release, not now; until then rows are switched off. A new project gets no starter Context. v2's Optimize Run is
  left out of v1. Excel import and export stay parked (apart from the catalog's GDS export and import, decided Dec 1, and the mapping
  workbook, decided Dec 11). A driving source is usually one per source system, but more
  are allowed (for a union, say), so no rule checks it.
- **Decided Nov 29 (Maaz), built one by one:** Tenant Access is edited in the app, as the prototype draws it: a
  member's role, MCP access, the catalog lock and the project locks (`MANAGE_TENANT`, no tenant lock, ACCESS-002;
  the user load still adds the people). Built: `access.set_member` (by email), `access.set_catalog_lock`,
  `projects.set_project_lock`, each saved at once; SQL access waits for the SQL tool (ACCESS-010), and adding or
  removing a person is left to the user load. Creating a project saves directly, because a new project has no version for
  a draft to build on. Developers and Tenant Admins save a new prompt version (`CHANGE`); only Tenant Admins set a
  step's default prompt (`MANAGE_TENANT`). A tenant changes a global prompt by copying it into the tenant (version 1 =
  its latest text), so no tenant changes another's Runs. A global prompt itself, its versions and which one is the
  global default, is changed by a Super Admin only (Nov 29, Maaz; PROMPT-002). The Settings page also edits the audit columns and the default AI
  settings, in the same draft.
- **Project settings save through a change set** (Nov 29, Maaz: "definitely draft", because the version moves
  whether the web app or VS Code changed them). They are the part `project_config`, the first part a draft saves. A
  project has one settings row, so the change set keeps the one record as an object (CHANGE-SET-009) and `core/`
  reads it as a list of one, like every part. PROJECT-001 and the schema and audit column checks of OPERATIONAL-004,
  OPERATIONAL-007, DIMENSIONAL-004 and DIMENSIONAL-007 also run when the settings change. The Settings page edits the
  schemas, SCD types, naming instructions, sample settings and subject area size. The name and description are the
  part `project` (its own section, `project_document`, one record), so Save makes one draft of both parts; a name
  another project of the tenant has is refused by the database (`ux_project_tenant_name`). The page also edits the
  audit columns (add, change, move up, remove, or back to the core/ defaults) and the default AI settings: the model,
  named in the record by `agent_provider_code` and `agent_model_name` (both null: the app's defaults), its reasoning
  effort (only the efforts the model allows) and the maximum turns. Its Data lake card picks the default environment
  (Dec 11, Maaz), named in the record by `environment_code` (null: dev).
- **Home** is the prototype's first page: four tiles (projects, drafts waiting, the Run going, the metadata
  version), the tenant lock with its actions, and the tenant's systems (`catalog.list_systems`,
  `GET /api/tenants/{t}/systems`). The sidebar counts the drafts waiting.
- **A tenant's systems come from its connections** (Dec 4, Maaz): the systems its active connections reach, with or
  without tables, never the systems its tables sit on. Home lists them (Add Tables did until Dec 12). The data
  lake's connection belongs to the data lake tenant, so an ordinary tenant does not list it; tables count only the
  tenant's own, so the data lake tenant does not count other tenants' copies.
- **Context** (Nov 29): the app uses the prototype's word for what was called Notes: context, context group, context
  type (`docs/terminology.md`; the tables were always `context_record` and `context_group`). The page is the
  prototype's: the context groups (Create group), then one group's context (Add context, Edit, Edit group, the bulk
  bar), each a draft. Older design files still say Notes; they mean the same thing. The group list leads with the
  context type, written once for all its groups, in the order the steps read them (Nov 29, Maaz); a group's page
  calls each row a Record.
- **Step pages** take the prototype's frame: a command bar (the lock note, or the Silver and Gold switch; Activity,
  refresh and Run), the banner of a waiting draft, and the records as ledger tables. **Run** opens the prototype's
  Run dialog (model, effort, extra instructions; batch IDs and environment for profiling), which warns when a draft
  already waits. **Activity** is the side panel of the step's Runs, newest first, with the prototype's Run state
  filter and each Run's overview, log, AI usage and draft; it opens on a Run just started and follows it until it ends. A Run's own page shows the same
  detail. Detail pages have a Back link. Still to come: each list's own columns and filters as the prototype draws
  them, quick views, and editing by hand.
- **A Bronze table's System is its source system** (Nov 29, Maaz; the prototype shows it so): the system of the Source
  table it was ingested from, by the ingestion lineage (`SOURCE_SYSTEM` in `core/catalog.py`, the one piece of SQL the
  catalog list, the scope list and the prompts share). A copy with no lineage keeps the data lake's. The row key still
  names the connection's system (`system_code`), so drafts are unchanged; the lists carry `source_system_code`.
- **Tables** (Nov 29, Maaz): each column is as wide as its content needs, and nothing runs into the next column. Codes
  never break; a long name may split once, at the underscore nearest its middle; text wraps; a table still too wide
  scrolls sideways. Every heading has a capital on each word ("Entity Name"), Metadata's too ("Tenant Code"), and the
  owning tenant's column is called Tenant.
- **Pages are picked by the address after `#`**, such as `#/step/enrichment` or `#/change-set/12`, so the back button
  works without a router library.
- **One frame for every step page** (`StepPage.tsx`): what the step does, a Run panel (model, effort and extra
  instructions for this Run, the Run log while it runs), the step's latest Runs with their drafts, and the step's own
  view of what is saved, where you pick what to run. Each step adds only that view.
- **The review page shows any change set**, as the prototype draws it: status and a banner saying whether Apply is
  possible and why not, where it came from and the version it was built on next to the version now, counts per list
  in plain words, and every problem with its rule ID (only while it waits for a decision). Apply and Reject each ask
  once more. As Maaz chose on Nov 21, the record by record list is not shown by default: it sits folded under the
  counts, loaded on demand, and a record that causes a problem can be taken out from the problem itself.
- **A draft opens in a pop-up, not on the review page** (Dec 4, Maaz), because moving to the review page jumped
  between sections. Every button on a project or the Metadata page that makes a draft (hand edits, bulk actions, Add
  Tables, the load order, a GDS import) or reviews one (Review draft) opens the draft pop-up: Apply, Reject, or Show
  details, which opens the review page. No counts in it, and Apply and Reject are not asked again: the pop-up is that
  second ask. A problem that stops Apply shows in it with its rule ID. The page under it is read afresh as it opens
  and closes, as leaving it did. The Change Sets page still opens the review page.
- **Prompts** is the prototype's: tabs by step, the ledger (belongs to, step and kind of Run, latest version,
  default), and a prompt's own page with its version history and the text of each version, read only for now.
  **Notes** is the prototype's Context page under v3's word: the Note groups, then one group's Notes; Add Note makes
  a draft. `styles.css` keeps only the few layouts the two stylesheets do not draw.
- **Projects and Change Sets** are the prototype's ledgers. Change Sets has Waiting and All tabs; the prototype's
  Project and Metadata tabs come with metadata change sets.
- **Tool based Runs** (Silver and Gold, `core/models.py`): one `Ledger` class serves both models. Nothing is stored
  at the provider (`store=false`, Nov 29, Maaz, as in v2), so each call sends the conversation so far, with the
  reasoning the provider hands back encrypted; the tools may be called several at once in one turn. A turn
  is one round of tool calls; the log notes every fifth. The tools follow `design/overview/run.md`, and a refused write
  answers with a short error. When the Run ends, only real differences from what is saved become the draft; a new
  attribute takes the next position in the order it was saved. Starter prompts ask for the surrogate key first.
- **Mapping, code and validation** (`core/mapping.py`, `core/code.py`, `core/validation.py`): one `Context` reads the
  scope, both models, the links and the saved mappings once per Run, and plans each mapping's table list with its
  aliases (`alias_for`: the initials of the name). Code and validation reuse it, so all three see the same aliases.
  A Run may pick whole entities: a mapping or validation Run then covers each system the entity has a source in (or
  an applied mapping for), and a code Run writes one file per entity covering all its applied systems.
- **Not built yet:** splitting a mapping of more than 100 attributes into several calls (none of the demo or GRDM
  entities reached 100); the reasons for attributes left unmapped go into the Run log, not into the draft.
- **The batch filter** goes on the driving table only when it has a batch column; a table without one is read whole.
- **Taking one record out of a draft** during review (C9, part of it): `change_sets.take_out`, the button comes with
  the review page. Changing a record's values in review is not built.
- **A Gold mapping also lists the Silver parent behind each Gold link** (role `added`): a Gold link is built from a
  Silver link, which holds the Silver parent's surrogate key, so finding the Gold parent by its natural key needs the
  Silver parent's row. Without it, the GRDM Runs left most Gold links unmapped, rightly.

## Evaluation (Dec 1, Maaz)

- **An evaluation compares Atlas with a reference**: one good model of the same Bronze tables, usually a team's own
  code. It is a skill of the Atlas plugin (`atlas-evaluation`). It replaced `evaluation/guide.md` and `prompt.md`,
  which were removed once it was tried on GRDM. Without reference code there is no evaluation. A low number is a place to look, not proof that
  Atlas is wrong. The build skills do not read it; teaching them what the KPIs measure is for later.
- **Facts are compared, not code.** The agent reads all code with understanding (the reference's, and Atlas's mappings
  and load SQL) and writes what it finds in one fixed shape (`plugin/skills/atlas-evaluation/facts.md`), noting each
  quirk of the reference code in its `notes.md`. The script `plugin/scripts/kpis.py` (standard library only, no SQL
  parser) writes Atlas's model facts from the snapshot and does all the counting. A project's quirks, such as views or
  table prefixes, stay with the agent, so the script works for every project.
- **The reference is prepared once**, checked by the person, and reused for every Atlas run.
- **Only Bronze tables and columns are compared**, never entity or attribute names. The scored tables are the ones in
  both Atlas's scope and the tables the reference code reads in any way; the report says how many were left out on
  each side.
- **Recall from the reference's view**: every reference item in scored tables is counted at every stage, with no
  exceptions. What Atlas has beyond the reference never counts for or against it.
- **Stages**: relationships, model, mapping, code. The first stage where a KPI drops names the step to fix.
- **Gold is followed down through the same side's Silver to Bronze**, so a Silver loss shows in Gold too: fix Silver
  first. A join end with no Bronze column (a surrogate key) stands for its entity's driving tables.
- **Six KPIs.** Relationship Recall: every reference join between two scored tables, direct or through a Silver or Gold
  table followed one hop to Bronze; it replaces relationship recall and link recall. In Atlas's model a join is a link,
  or two tables of one entity, at table level. Table Coverage: driving tables only, on both sides, or it would always
  be near 100%. Column Coverage: any Atlas attribute in any entity counts, so normalizing differently still counts.
  Calculated Column Completeness: a reference column computed from Bronze columns is complete when Atlas has all its
  inputs; how Atlas would compute it is not judged. Natural Key Match: only from keys the person gives, never read from
  code; the exact Bronze columns; model stage. Fact or Dimension Match: Gold, model stage; the person says how to tell
  a fact from a dimension in the reference; one table built both ways is not counted against Atlas.
- **The skill** (`plugin/skills/atlas-evaluation/SKILL.md`, Dec 1, Maaz: "test it with a session that has none of
  this chat") puts the principles first, then two jobs: prepare a reference once, evaluate a project. Reading rules
  it adds: a table that is not Bronze (a list of source systems) is left out and noted; a condition on a constant or
  one that only lines up the lake's load columns (`gds_batch_id`) is a filter, not a join; Gold is written in Silver
  terms, a join to another Gold table followed one hop to the Silver entity behind it. The report points to the
  reference's `notes.md` without counting its notes, since sub-agents' merged notes made the count misleading.
- **Tried in fresh sessions with only the plugin** (Dec 1): a small made-up project with an answer key (its facts
  matched on every list but one join, which the session rightly left out because a `WEB-` prefix means it can never
  match), a request with no reference code (it stopped and asked for it), and all of GRDM (241 files, sub-agents,
  about 20 minutes): 84 tables scored as on Nov 29, Column Coverage 89% Silver and 83% Gold at the model stage as on
  Nov 29, Fact or Dimension Match 79% against 82%.

## GDS export and import (Nov 30 to Dec 1, Maaz)

- The Metadata page exports the tenant's catalog as a GDS workbook and imports one into a metadata draft, until every
  project is onboarded to Atlas. The flow and what is decided: `design/shared/gds-workbook.md`. Every sheet and column,
  and what each side does with it: the Claude doc "GDS export and import: column mapping".
- Web app only, not the MCP server or the Bridge. Export and Import are menus of formats, so an Atlas export or
  mapping exports join them later.
- Built in four steps, one pull request each: the export in `core/`, the export on the page, the import in `core/`,
  the import on the page.
- The import takes the Tables and Operational sheets only. Reference stays export only (Dec 1, Maaz): a metadata
  draft keeps each part in its own column, so importing the 12 lists would add 12 columns, and these lists are shared
  by every tenant.

## Mapping workbook (Dec 11, Maaz)

- Each mapping page exports one source system's mappings as an Excel file, one sheet per mapping, in v2's layout, and
  imports the same file back into a draft. v2 had only the export. The flow and what is decided:
  `design/shared/mapping-workbook.md`; every field: the Claude doc "Mapping export and import: field by field".
- The import is a merge on the natural keys that only updates: it never adds a mapping or an attribute. A mapping
  starts on the page, even empty, and is exported before it is filled in Excel.
- SourceColumns is left out: the line names its columns by alias, and the code reads only the line. The model's list
  of attribute sources stays the model's, changed in the model.
- A locked mapping or line cannot change through an import: its draft has its own source, `file_import`, which
  CHANGE-SET-005 covers with Runs and VS Code pushes. Rules IMPORT-004 to 006 check the file (approved Dec 11,
  `docs/rules/mapping-import.md`).
- CHANGE-SET-005 also stops a changed, switched-off or new line under a locked mapping, from a Run, a push or an
  import (Dec 12, Maaz). The check reads which rows each record sits under through `Part.under`; only the mapping's
  lines name one so far. A model Run's tools already refuse a write under a locked entity (RUN-007).
- The import's draft holds a record for every sheet and row, so an unchanged file gives only unchanged records. A
  blank line is a record that switches the line off, which leaves an attribute with no line as it is. IMPORT-005
  matches the name exactly against the export's name for each system mapped here, so a browser's " (1)" is refused.
  The check screen's problem shape and its count words are shared with the GDS import (`core/workbook.py`), and so
  is the page's side panel (`Import.tsx`). A sheet missing a label or heading is checked no further; otherwise
  IMPORT-004 and 006 both show, so every problem shows at once.
- Built in six steps, one change each (`design/shared/mapping-workbook.md`).

## The prototype built together becomes the app (Dec 5, Maaz)

- The prototype Maaz and Claude built in December ("Atlas prototype · grey, built together") becomes the web app's
  front end, in pieces, one pull request each (Maaz: "One piece per pull request"): the frame, the shared table,
  Home, Review, Catalog, the project pages, the step pages, Prompts and Access, then a cleanup. Its stylesheet is the
  app's own (`web_app/frontend/src/styles/app.css`); `v2.css` and `atlas.css` still draw the pages not moved yet and
  go with the cleanup. The markup and class names are the prototype's, so a page looks and feels as it did there.
- **The frame** (piece 1): the sidebar sits on the frame and the page on a white panel flush to the window. In a tenant
  the sidebar has Home, Review (the change sets, with the drafts waiting), Catalog (the Metadata page), the projects
  with New project, and Settings (Prompts; Access for a Tenant Admin). A data store has Home, Catalog and Access. In a
  project it shows the path in four phases, Prepare, Understand, Silver and Gold, a dot per step from its newest Run
  (green done, amber a draft waiting, red failed or stopped, violet running, a grey ring not run yet). A step with no
  Run, such as Scope, Context or work pushed from VS Code, is green once it has rows (Dec 12, Maaz: for VS Code, green
  when complete is enough), and the Overview says Completed for it (Ready for Scope and Context). The phase you are
  in, or else the first with work left, starts open. The path bar on the panel says where you are, the tenant lock
  (its actions stay on Home) and a Run going. The top bar, the project header and the ribbon of steps are gone.
- **Silver and Gold have their own steps** (`#/step/op-mapping`, `#/step/dim-mapping`, ...), so Mapping, Code and
  Validation lost their Silver and Gold switch. `#/project/{id}` opens a project, so a project in the sidebar is a link.
- **The sidebar's width**: drag its edge between 200 and 360px; below 140px it folds to icons, each with its name as
  a tooltip, a project as its first letter, the path as dots on its line. The button at its top, a double-click or
  Enter on the edge folds it and opens it at 264px. Kept in the browser. On a phone it slides in from a menu button.
- **Themes**: Navy (the default), Cobalt, KPMG Blue, Ice and Grey, each one block of the same colour tokens in
  `app.css`, checked for WCAG AA contrast. The switch is at the sidebar's foot and kept in the browser. Maaz picks one
  after a demo; then the other blocks and the switch go.
- **The Atlas icon** on the browser tab and on the Bridge in VS Code is the mark as Navy's sidebar draws it: white,
  the A in Dark Blue (Dec 7, Maaz). The Bridge's `atlas.png` is that mark at 512px; Bridge version 1.0.2.
- **The start page**: Tenants and Data stores, one row per code with your role and the number of projects (a data
  store: its connections). Type anywhere to search; the arrows pick a row and Enter opens it. Data stores are listed
  again (Nov 21 left them off). `access.my_tenants` adds `project_count` and `connection_codes` for it.
- Geist and Geist Mono come from npm (`@fontsource-variable`), bundled with the page, so nothing is fetched from
  Google. Every checkbox is drawn by `app.css`: an empty box, brand-filled once ticked.
- Left out of the prototype: its search (there is nothing to search across yet), Sign out (Databricks signs people
  in) and the Orchestrator page (not built). Locally, the people button beside the theme switch picks the demo person.
- **The list page** (piece 2, `List.tsx`): one design for every list of records, the prototype's: the title, when it
  was last read with Check now, and the page's actions; tabs; a filter row; 25 rows a page; a row that has more to
  show opens the quick view at the side (Show details, Expand, Close), and the arrow keys move it from row to row.
  Pop-ups are native dialogs (focus stays inside, Escape closes). Projects, Access, Create project and the draft
  pop-up are the first on them; a page moved over draws its own page (`MOVED` in `App.tsx`), the rest keep v2's.
  Projects leaves out the prototype's Owner and Updated columns: a project keeps no owner. Access's Added is when the
  membership was granted and by whom (`list_members` adds `granted_time` and `granted_by_display_name`).
- **Home** (piece 3): the tenant lock on the left and the drafts waiting for review on its right (Dec 7, Maaz; project
  and catalog drafts, newest first), then the systems with their Source tables and the Bronze tables loaded from them
  (`list_systems` now gives `source_count` and `bronze_count`; a Bronze table's system is its source table's). The
  four tiles are gone. The lock panel says how long the lock has and why, with one row of actions: take it (purpose,
  30 min to 4 h), extend or release your own, or end someone else's (each of the last two asks once more); a Viewer
  only sees it. Its time counts down each minute; it asks the server again every 5 minutes and when you come back to
  the tab. A data store's Home lists its connections. atlas.css's own drawing of checkboxes is gone, so every checkbox
  takes the theme.
- **Review** (piece 4): a list page of every change set, project and catalog, newest first, with Waiting (drafts and
  those still receiving) and All, filtered by where it is and its status. A change set's quick view and its own page
  show the same: Ready to apply or why Apply is not available (with the rule ID), its facts, what it would do per list
  and its problems; Apply and Reject each ask once more in the footer. Its page adds the changes record by record,
  where a record that causes a problem can be taken out. A draft on Home opens Review with its quick view
  (`#/change-sets/project-12`); a change set's page goes back there. The Source is a coloured tag: violet a Run,
  cyan a VS Code push, teal a web app edit.
- **Catalog** (piece 5): the Metadata page on the list page. Its four groups are tabs and each group's sheets a row
  under them, with their counts; a group's sheets are read when it opens. Column headings are the catalog's column
  names in words, values as stored. A sheet with many columns opens a row in the quick view. The table sheets fold
  Tenant, System and Source Tenant Code into Connection Code's button, filter by system, and open a table's quick view
  with its first 10 columns; Show details opens the table's page (`#/metadata/table/...`) with the list kept behind
  it. A system on Home opens its tables (`#/metadata/system/ERP`). Export is a pop-up and Import a side panel on the
  prototype's parts, so Choose file, the boxes and the buttons take the theme; Move to draft opens the draft pop-up.
- **Overview and Settings** (piece 6): Overview lists every step on the path with its coverage, its state as a tag,
  its newest Run and when, and Review draft when that Run's draft waits; each row opens its step. Settings is the
  prototype's form of cards. Every project page shows one banner per draft waiting for review, saying what made it
  (a Run, a VS Code push or a web app edit, and by whom), with Review draft. Unlike the prototype, a step shows all of
  the project's drafts, not only those that touch it: the change set list does not say which lists a draft touches.
  Piece 6 was the plan's Overview, Settings, Scope and Context; it is split in two, so Scope and Context are piece 7.
- **Scope and Context** (piece 7): both on the list page. A list can let rows be picked: a box starts each row, Select
  all takes every row the filters show (half ticked when some are), and the selection bar offers the page's actions,
  each a draft of the picked rows it changes. Scope's quick view gives the table's definition (the scope list now
  carries it), connection, columns and batch column, and Show details opens the table in the Catalog, for the
  tenant's own tables. Add tables is the prototype's pop-up on the real catalog search. Context lists its groups under
  their type tags; a group's own page has its context with the selection bar and Edit. The edit pop-up
  (`Edit.tsx`) is the prototype's: Create group and Edit group take a Status, the group name cannot change once made,
  and a group's Source system is one of the tenant's systems (it was the systems in scope). The pages still on
  `proto.tsx` move in pieces 9 to 11.
- **The Runs panel** (piece 8): the prototype's Run pop-up (the model, effort and extra instructions, or for a no AI
  step the batch IDs and environment, then the tables to run), its Activity panel (Runs of this step with a state
  filter, and the picked Run's overview, Run log, AI usage and draft as tabs) and a Run's page. A step with more than
  one kind of Run has a Run menu (`Menu` in `List.tsx`, also the GDS Export button). A Run's overview names the prompt
  it used (`get_run` now joins it), linked to its page. Piece 8 was the plan's four Understand steps and the Runs
  panel; the panel goes first, so those steps are piece 9.
- **Profiling, Enrichment, Relationships and Subject areas** (piece 9): the four Understand steps on the list page,
  their records' pages in the prototype's look (Back, what it is, the name with its buttons and tags, then sections),
  and their hand edits on the edit pop-up, which can now carry more of the form (a subject area's tables) and save
  records of more than one part. A measured table links to its profiles; Enrichment and a table's columns can be
  locked or unlocked; relationships can also be switched off and on; areas can be all four. Unlike the prototype, a
  table can be in more than one area (design/workflows/subject-areas.md), so the area pop-up adds a table without
  moving it, and an area's definition is required, as the database has it. A table's page lists every column of the
  catalog once any is enriched, so one not enriched yet can still be edited by hand.
- **The Silver and Gold models** (piece 10): each model's list page has Subject Areas (each area's last build: the
  state of its newest Run of the model and that Run's draft), Entities (with a quick view and the selection bar) and
  Links, and More with Update load order. An entity's page has More (Lock or Unlock, Deactivate or Activate) and Edit
  definition, which now also takes the load order; its attributes can be picked to lock or unlock them; each source
  opens to its column sources. The plan's piece 10, Silver and Gold, is split in three: the models, the mappings,
  then code and validation.
- **The Silver diagram** (Dec 7, Maaz, from the prototype "Atlas prototype · Silver diagram"): Diagram on the Silver
  model opens `#/step/op-model/diagram|<subject area>`, one tab per area. Lineage draws the tables in scope that feed
  the area's Silver entities, then the Gold entities that read them; a table of another area is faded. Tables shows a
  box per table or entity, Columns a line from each column to each attribute it feeds. Pointing lights where a box or
  row comes from and what reads it; a click keeps it lit. All from the records the model pages already read, worked
  out in `modelGraph.ts`: no new API and no layout library. Built in three pull requests: this page, then the side
  panel, Links and the entity page's Lineage, then Pick tables (an area may hold 25 or more entities). A click opens
  the side panel, which says the same in words (what it comes from, what reads it, its links, and for a Silver
  attribute each system's mapping line); a name there picks it on the diagram. Links draws the area's Silver entities
  by load order, each foreign key to its parent, a parent from another area faded with its keys only; pointing there
  lights one step each way. Lineage on a Silver entity's page opens its first area with Columns, the entity picked
  and in view (`diagram|<area>|<schema.entity>`). A column's panel has no data type or definition: the diagram reads
  no catalog columns. **Pick tables** lists every table in scope and every Silver and Gold entity in three lists,
  narrowed by subject area (the open tab's to start with) and a search, with a box per list that picks all it shows;
  the **Picked** tab (`diagram|picked`) draws the picks with their lineage (up from each pick and down from it, not
  sideways, the rest faded and each pick marked) or only these. **Focus** in the side panel picks one box and opens
  Picked. The picks last while the page is open, not across visits.
- **Silver and Gold mapping** (piece 11): each layer's mapping list has a tab per source system, each mapping with its
  load order and attribute lines, a quick view, the selection bar and Add mapping. A mapping's page shows its entity
  transformation (source tables, transformation logic, filter criteria), the sample query with line numbers, and its
  attribute transformations with their source attributes; Open the code shows when the entity has a SQL file. Edit
  mapping is a page of its own, as in the prototype: Save as draft goes back to the mapping and opens the draft. A
  table's role keeps core's three (Source, Lookup, Added) where the prototype shows two. A radio in a table is drawn
  as the checkbox's round twin, so it takes the theme's colour like the checkboxes.
- **Code and validation** (piece 12): each layer's code page lists the entities with an applied mapping (each with its
  source systems and SQL file, Current, Stale or No file) and the SQL files with a quick view of their first lines, and
  Copy all SQL. A file's page has Copy SQL, Edit SQL and Run again, says why it is Stale, and lists the mappings it was
  written from. Each layer's validation page lists the groups with a quick view and the selection bar; a group's page
  says why it is Stale and lists its checks, which can be picked too; a check's page shows when it passes, Query A and
  Query B with line numbers, and its details. Add check and Edit check now take the pass condition as the prototype
  has it: Query A against a value, or against Query B's value when Query B is filled (VALIDATION-001 checks they fit).
  As in the prototype, a locked group still takes a new check by hand, and only a check's own lock stops Edit check.
- **Prompts** (piece 13): the list has a tab per step, with each prompt's step, kind of Run, owner, latest version, when
  it was saved, and a quick view of its first paragraph and inputs. A global default the tenant has replaced is grey.
  A prompt's page shows which prompt the tenant's Runs use, the Note types its step reads, and one version's System or
  Instructions text; Version history is a side panel and says who saved each version. PROMPT-001 is said in the
  footer and the text stays as typed. core's prompt list now says when the latest version was saved and which prompt
  the tenant's Runs use (the same order as `default_version`), and a prompt says who saved each version and which Note
  types its step reads, so the page holds no copy of those rules. A Super Admin still edits a global prompt and makes
  it the global default, which the prototype leaves out.
- **The cleanup** (piece 14): every page draws the prototype's markup, so `v2.css`, `atlas.css`, `styles.css` and
  `proto.tsx` are gone, with the unused helpers in `ui.tsx` and the list of pages already moved in `App.tsx`. Headings
  the old stylesheets still sized now take the prototype's sizes. A hidden table heading no longer makes the window
  itself scroll on Settings (the prototype has the same slip; `.vh` sits at the top now).

