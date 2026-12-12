# Terminology

Use these words, with these meanings, in code, docs and conversation.
If a new term comes up, add it here.

## The product and its pieces

| Term | Meaning |
|---|---|
| GDS Workbench (v3) | This product. The tool for scoping tables, building models, mapping and code. |
| v2 | The old project (`gds_workbench`). Reference only, never changed. v2 called the product "Atlas". |
| core | The Python folder `core/` with all the logic. Everything else calls it. |
| Web app | Browser pages plus the FastAPI backend. Runs as a Databricks App. |
| MCP server | Server that gives AI tools (Copilot and others) their tools. Runs on Azure App Service. Also serves the Bridge. |
| Plugin | The Atlas plugin: skills (text instructions for the AI), the MCP address, the helper script and the Local Workbench, in `plugin/`. Installed in VS Code for Copilot, or in Claude Code. |
| Skill | One instruction file in the plugin, `skills/<name>/SKILL.md`, with the reference files it sends the AI to: `atlas` (all Atlas work, with a short guide per task) and `atlas-evaluation` (scoring a project against a team's own code). |
| Guided start | What the plugin does before any work: signs in, and learns what the person wants (showing a grouped menu when they have not said), the tenant and project, and the working folder, asking only what their message leaves open. Then it pulls what the work needs. |
| Bridge | How project files move between laptop and server without passing through the AI: **pull**, **check**, **push**. There are two ways in, using the same MCP tools and the same storage path: the Terminal Bridge and the Extension Bridge. |
| Terminal Bridge | The AI runs short commands in a terminal (the helper script) to pull and push. Works with any AI tool that has the MCP connection. |
| Extension Bridge | The Atlas Bridge extension for VS Code (`bridge/`): Pull, Push (which checks) and Open Local Workbench, signed in through VS Code. |
| Start page | The web app's first page: your tenants and data stores, one row per code, to open one. |
| Sidebar | The web app's left column. In a tenant: Home, Review (the change sets), Catalog (the Metadata page), the projects and Settings (Prompts, Access). In a project: its path. Drag its edge to make it wider or narrower; it folds to icons. |
| Path bar | The bar at the top of every page in a tenant: where you are, the tenant lock and a Run going. |
| List page | A page that lists records the same way: tabs, a filter row, a table of 25 rows a page, and the quick view. Projects, Access, Review, Catalog, Scope, Context, the Understand steps, Silver and Gold, and Prompts. A list may let rows be picked for the selection bar. |
| Selection bar | The bar over a list when rows are picked: how many, and the page's actions on them (lock, unlock, deactivate, activate), each a draft of the rows it changes. |
| Quick view | The panel at the side of a list page with one record's facts. Show details opens the record's own page; Expand makes it wider. |
| Tag | A small coloured label for a status, such as Active, Inactive, Locked or Draft. |
| Theme | One set of the web app's colours: Navy (the default), Cobalt, KPMG Blue, Ice or Grey. Picked at the sidebar's foot and kept in the browser. |
| Helper script | `atlas.py`, shipped with the plugin: pull, push and view (the Local Workbench). It only moves and shows files; no rules and no sign-in of its own. |
| Upload link, download link | Short-lived signed links to Azure storage that the MCP server hands out, so files go between laptop and storage directly. Pull gives a download link, push an upload link. |
| Local Workbench | One HTML page that shows the pulled project folder and the problems the server sent back at the last load. View only; no rules of its own. |
| Snapshot | The zip a pull downloads: one project's files, or one tenant's metadata, at one version. The MCP tool `create_snapshot` makes it. |
| Local files | The snapshot unpacked on the laptop: `.rows` files to read, `.jsonl` files (one database row per line) and `.sql` files to edit. Layout in `design/vscode/bridge.md`. |
| Snapshot folder | The folder a pull fills, `<tenant>-<project>/` or `<tenant>-metadata/`, inside the working folder. Holds `snapshot.zip` (the clean copy) and `problems.json` (the last check, which also names the change set the folder pushes into). |
| Working folder | The folder a person opens in VS Code to work with Atlas. Its snapshot folders sit in it, next to the person's own files. |
| Step runner | The part of the web app that does a Run: prepares the context, calls the AI (one shot or tool based), checks, makes a draft. |
| Prompt builder | The one place in `core/` that puts a prompt together, including which context goes into it. |
| Foundry | Azure AI Foundry, where the web app's AI models come from. |

## People and access

| Term | Meaning |
|---|---|
| Lane | A group of tenants. |
| Tenant | Owns metadata and projects. Access is given per tenant. |
| User | One person, from Microsoft (Entra) sign-in (table `security.principal`). |
| Role | Per tenant: **Viewer**, **Developer**, **Tenant Admin**. Each includes the one before. (v2 also had Architect; dropped Nov 20.) |
| Permission | What a role may do: `READ`, `CHANGE`, `MANAGE_TENANT`. Table in `design/shared/access.md`. |
| Super Admin | A user with access to all tenants. Still follows locks. |
| Tenant member | A user's role in one tenant (table `security.tenant_principal_access`). |
| `core` schema | Postgres schema for lanes, tenants, catalog and pipelines (same name as v2). Not the `core/` Python folder. |
| Global tenant | A tenant every signed-in user can read, without being a member. |
| MCP access | A switch on a user's tenant membership that allows using the MCP server and the Bridge. Every role needs it; Super Admins always have it. |
| SQL access | A second switch on a user's tenant membership that allows running their own SQL on Databricks through MCP (`execute_databricks_sql`). Off by default; Super Admins always have it (ACCESS-010). |
| SQL policy | How much the AI may use SQL access in one chat with the plugin: Never (no SQL, no profiling), Essential (only to settle what blocks a decision) or Proactive (also checks that make the work better). Asked before the first query or profiling Run of a chat, only when the person has SQL access; not saved. |
| Tenant lock | A timed lock one user holds on a tenant, for 1 minute to 4 hours as they choose. Needed to change drafts and Apply. Others see who holds it. |
| Release the lock | End your own tenant lock now. |
| Override the lock | End someone else's tenant lock, as its own explicit action. Anyone who may change the tenant can, after confirming. It does not hand the lock over; you take it as a separate step. |
| Project lock | Makes a whole project read-only. Set by a Tenant Admin. |
| Catalog lock | Makes a tenant's catalog read-only (`core.tenant.is_metadata_locked`). Set by a Tenant Admin. |
| Personal key | A key a user makes in the web app so an AI tool without Microsoft sign-in can use MCP. |

## Catalog (metadata)

| Term | Meaning |
|---|---|
| Catalog | All registered metadata: systems, connections, tables, columns, lineage, pipelines. |
| System | Where data comes from, for example SAP or Workday. |
| Connection | How to reach one Databricks workspace and catalog. Stores the secret's name, never the secret. |
| Foreign catalog | A Databricks catalog that shows another system's tables (Lakehouse Federation), named on that system's connection (`has_foreign_catalog`, `foreign_catalog`). A table and its columns may have other names there (`fc_object_schema`, `fc_object_name`, `fc_attribute_name`). Profiling reads a table through it. |
| Zone | **Source** (original system), **Bronze** (ingested), **Silver** (modeled), **Gold** (dimensional). |
| Table / Column | A registered physical table and its columns (tables `core.object` / `core.attribute`, as in v2). |
| Source tenant | The tenant a table belongs to: whose data it is (`core.object.source_tenant_id`). Decides who sees it, scope and locks. A Bronze copy of ERP's table is ERP's even though it sits in the lake. |
| Data lake tenant | A tenant with `is_data_lake`. All its connections are lake instances, such as GDS US or GDS Canada. The start page calls it a **data store**. |
| Data lake connection | The lake instance a tenant's Bronze, Silver and Gold tables land in (`core.tenant.data_lake_connection_id`). |
| Default environment | A project setting: the environment (dev, test, prod) whose data lake connection values profiling and SQL use, unless a Run or query names another. Empty: dev. |
| Ingestion lineage | Which Bronze table and column came from which Source table and column. |
| Pipeline tables | Ingestion and processing setup: copy groups, members, processes, notebooks and their reference lists. |
| Copy group | A system's tables that load together (`core.copy_group`). Most systems have one. A load names the tenant, its systems and copy groups (all by default), copies each copy group's tables, then runs its process groups. |
| Process group / Process | The steps that build one system's tables in one zone after its copy group; each process builds one table by running a file. Every process group has a copy group (Dec 2). |
| Process type | What a process runs: `SQL` (a SQL file, mostly) or `Notebook` (a Databricks notebook, for a step SQL cannot do). From the seed (Dec 2). |
| GDS framework | The old ingestion framework. Its loader notebook reads the catalog from Excel workbooks into its own tables. Not this product. |
| GDS workbook | An Excel file in the GDS framework's format: one sheet per table, named as its loader expects (`ObjectSource`, `CopyGroup`), with tenants and reference rows named by their names. |
| GDS export | The Metadata page's Export > GDS workbook: the tenant's catalog as a GDS workbook, for one environment. |
| GDS import | The Metadata page's Import > GDS workbook: each sheet of an uploaded GDS workbook is checked, then the workbook is moved into a metadata draft. |

## Projects and workflow steps

| Term | Meaning |
|---|---|
| Project | One modeling effort inside a tenant. |
| Scope | The tables a project works on (v2: Project Input Scope). |
| Step | One part of the workflow: profiling, object and attribute enrichment, relationships, subject areas, Silver model, Gold model, Silver and Gold mapping, code and validation. |
| Path | A project's steps in order, in four phases: **Prepare** (Scope, Context), **Understand** (Profiling, Enrichment, Relationships, Subject areas), **Silver** and **Gold** (each Model, Mapping, Code, Validation). The sidebar shows it inside a project, a dot per step: green done, amber a draft waiting, red failed, violet running, a grey ring not run yet. |
| Run | Pressing Run on a step. It ends in a draft. Two kinds in the web app: **one shot** and **tool based**. Only one Run at a time per tenant. |
| Run log | The stages of a Run, shown while it runs (`application.run_event`). |
| Activity | A step's panel of its Runs, newest first: pick one to see its overview, Run log, AI usage and draft. |
| Provider | How the app calls a group of AI models: one piece of calling code in `core/`, for example `foundry_openai`. Replaces v2's SDK. |
| Model | One AI model of a provider: the name its API expects, a display name,  the reasoning efforts it allows and its prices per million tokens. |
| AI usage | Tokens and cost of each AI call in a Run (`application.run_model_request`). |
| One shot Run | A Run with one AI call. Everything the AI needs is in the prompt. |
| Tool based Run | A Run where the AI works with tools, reading and writing the ledger. Only the Silver and Gold models. |
| Stopped Run | A tool based Run that reached its turn limit, or whose model call failed. It keeps the draft it made so far and says why. |
| Cancelled Run | A running Run a person ended with **Cancel run**. It fails at once, naming who cancelled it, and saves nothing. |
| Ledger | The working copy of the saved project that Python builds in memory when a tool based Run starts. The AI reads and writes it through tools, and Python turns its changes into the draft. Never saved or reused. |
| Ledger status | What a Run did to an entity or attribute in its ledger: `unchanged`, `changed`, `new` or `switched_off`. Only in the ledger, never in the database. |
| Block | How a table with its columns, or an entity with its attributes, goes into a prompt: one JSON line, then one row per column. |
| Sample values | A few real values per column (default 5), shown to the AI. Stored only if the project allows it. |
| Project settings | Per project, in `project.project_config`: schemas, SCD type per model, naming instructions and audit columns per model, sample settings (may samples be stored, sample size), the default environment, and default AI settings. |
| Project schema | A database schema a project's operational or dimensional entities live in. A project can have several (lists on `project.project_config`). |
| Profiling | Measuring columns with queries (counts, nulls, distinct values). No AI. |
| Enrichment | AI-written descriptions, keys and PII flags for tables and columns, owned by the project. |
| Relationship | A link between two source columns, found by the relationships step (v2: Analysis Result). |
| Subject area | A business group of tables, like Sales. Decides which tables a Silver or Gold Run works on. A table can be in more than one. |
| Suggested order | The order the Silver and Gold Run dialogs list the subject areas in: an area after the areas its tables point at. A suggestion only. |
| Related table | A table outside the subject area at the other end of a link from one of the area's tables. Given to the Run with only its keys and linking columns, marked as related. |
| Related entity | An entity outside the area's own that the area's entities link to, or that is built from a related table. Given to a model Run as one short line. |
| Foreign key candidate | A column that points at another record, such as Contact.AccountId. Marked in attribute enrichment (`is_foreign_key_candidate`). |
| Context | A requirement, rule or decision written for a project (v2: Context Record; table `context_record`). Each has a number (`#3`), unique in its context group; it stays a number, not a short code (Nov 29, Maaz). Called Note until Nov 29, when Maaz chose the prototype's words. |
| Context group | A named set of context with one type, for one system or the whole project (table `context_group`). |
| Context type | What context is for, like Silver model requirements or Agent. Decides which steps read it (table `context_type`, from the seed). |
| House standards | How this project writes things: trim text, how a lookup is joined, the batch filter. Kept as starter context. Naming and audit columns are project settings. |

## Models, mapping and code

| Term | Meaning |
|---|---|
| Operational model | Normalized model built from the Source and Bronze tables in scope, loaded into the Silver zone. Tables `operational_*`. Also called the Silver model. |
| Dimensional model | Facts and dimensions built from the operational model, loaded into the Gold zone. Tables `dimensional_*`. Also called the Gold model. |
| Entity | A modeled table in the Silver or Gold model. |
| Attribute | A column of an entity. |
| Link | A child entity's foreign-key attribute pointing at a parent entity (v2: relationship between entities). |
| Definition | A normal data dictionary description of a table, column, entity or attribute. Separate from Grain. |
| Grain | What one row means. Its own field on enriched source tables and on entities. |
| Key | The column that identifies a row. Every entity has one surrogate key, an identity column the load fills. |
| Natural key | The source's own identifier for a row, for example UserNumber. Every entity marks it. Lookups match on it and the orchestrator merges on it. |
| Entity source | A Source or Bronze table in scope (operational) or operational entity (dimensional) that feeds an entity (table `operational_entity_source` / `dimensional_entity_source`; v2: entity source mapping). |
| Driving source | The entity source an entity takes its rows from, usually one for each source system, more when the rows come from several (a union); its other sources are joined to it (`is_driving_source`, Nov 29). The model step marks it; mapping and code read it. |
| Attribute source | A column of one of those tables (operational) or operational attribute (dimensional) that feeds an attribute (table `operational_attribute_source` / `dimensional_attribute_source`). |
| Silver key | The surrogate key of an operational entity, marked `is_surrogate_key`: an identity column the load fills, named `<Entity>ID`. Dimensional entities have one the same way, named `<Entity>Key`. |
| Fixed conventions | The naming and key rules every Silver and Gold entity follows, built into `core/`: `SourceSystemID` last, one surrogate key, and how keys and links are named. Listed in `design/overview/path.md`. |
| Merged entity | An entity with one row per real thing across all systems (`is_merged`), such as Country. Other entities keep one row per system. |
| Link parent | The entity a link points at. A lookup finds its surrogate key by its natural key. |
| Note for mapping | A short instruction on an entity source or attribute source, saying how to map it (v2: rationale). |
| Audit columns | Standard columns the load adds to every entity: the code's SQL fills SourceSystemID, and the orchestrator adds the rest (CreatedDate and so on). |
| Mapping | Where each attribute of one target entity comes from, for one source system. Two parts: an entity part (tables, rows to keep, sample query, transformation) and one free-text line per attribute. **Silver mapping** reads Bronze; **Gold mapping** reads Silver. They are stored apart. |
| Mapping workbook | An Excel file of one source system's Silver or Gold mappings, one sheet per mapping in v2's layout: the mapping's fields, then one row per attribute with its line. The mapping pages export it and import it back as a draft that only updates (`design/shared/mapping-workbook.md`). |
| Source system | The system a table's rows come from: a Source table's own system; for a Bronze copy, the system of the Source table it was ingested from (ingestion lineage), not the data lake. Pages show it as System. A mapping reads from one source system: one mapping per target entity and source system. |
| Row key | What names a row of the Workbench's own tables in a change set, for example an entity by project, schema and name. Change sets use it instead of ids. Not the same as a natural key. List in `docs/rules/row-keys.md`. |
| Lookup | Finding a parent's key by its natural key, for example CustomerID from CustomerNumber. The facts about the parent come from the model, never from the parent's mapping. |
| Code | SQL that the AI writes from applied mappings, completing the starter SQL. It only gives the final data frame; the orchestrator loads it. |
| DDL | The `CREATE TABLE` (or `ALTER TABLE`) for a Silver or Gold table. Atlas holds none: the team runs it, and the plugin offers to write it in the working folder (Dec 2). |
| Starter SQL | The SQL `core/` builds from every field of a code file's mappings, before the AI completes it. |
| Batch token | `:batch_id` in code and checks. It is replaced with the batch being loaded when they run. |
| Orchestrator | The pipeline framework outside the Workbench. It runs the code by tenant and system, replaces the batch ID, and decides how to load the result. |
| Load order | The order entities must load in, parents before children. Entities with the same number can load at the same time. A separate step (Update load order) works it out from the links and stores it (`*_entity_dependency_order`); a person can edit it. |

## Changes and rules

| Term | Meaning |
|---|---|
| Validation group | The checks that test one entity's loaded table for one source system, in Silver or Gold. |
| Validation check | One query in a validation group. It counts the rows that break a rule, and passes at 0. |
| Standard check | A check a separate framework runs on every entity: natural key unique per system, required attributes not null, links that hold a real parent key. The AI never writes these. |
| Change set | A group of changes that are reviewed together and saved together. Two kinds: **metadata** (catalog) and **project**. |
| Draft | A change set that is not saved yet. Runs, pushes and hand edits all make drafts. |
| Draft pop-up | The small window a draft opens in on a project or the Metadata page: Apply, Reject, or Show details (its review page). |
| Section | One part of a change set: the JSON list of records for one table (for example `operational_object_mapping`). |
| Apply | Saving a whole draft to Postgres in one go, or nothing if something fails. A person applies, or tells the AI in chat to apply after reviewing the draft. |
| Reject | Closing a change set without saving it: a draft, or one that is still receiving. |
| Validate | Running the rules on a change set and listing its problems. Changes nothing. The Bridge's word for it is check. |
| Kind | Which of the two a snapshot or a change set is: `project` or `metadata`. Always said out loud in an MCP tool call, never guessed. |
| Project version | A number that goes up on every Apply (`project.project_version`; v2: project revision). Apply refuses a draft built on an older version. |
| Metadata version | The same for a tenant's catalog: goes up on every metadata Apply (`core.tenant.tenant_metadata_version`). |
| Rule | One check, written in its group file under `docs/rules/` with an ID like `SILVER-001`. |
| Level | **Blocks Apply** (must be fixed), **Warning** (shown, Apply still allowed), **Refuses the request** (the action is not done), **Skips the item** or **Leaves the change out** (a Run carries on without it), or **Database** (Postgres refuses the row). |
| Status | **Proposed** (waiting for Maaz) or **Approved** (may be built). |
| Problem | A rule that failed on a draft. Always shown with its rule ID. |

## Prompts

| Term | Meaning |
|---|---|
| Prompt | Instructions for one step, for example "Silver model – standard". One per step is the default. |
| Prompt version | One saved text of a prompt. Every save makes a new version. |
| Global prompt | A prompt for every tenant. Starter prompts are global. |
| Tenant prompt | A prompt that belongs to one tenant. The tenant's default comes before the global default. |
| Extra instructions | Text added for one Run only, without changing the prompt. |

## Evaluation

| Term | Meaning |
|---|---|
| Evaluation | Comparing an Atlas project with a reference, to see where Atlas misses what the reference has (the plugin's `atlas-evaluation` skill, Dec 1). |
| Reference | One good model of the same Bronze tables, usually a team's own Silver and Gold code. Prepared once into facts, checked by a person, reused for every run. No reference, no evaluation. |
| Facts | The fixed-shape lists both sides are written in, such as entity sources, attribute sources and joins (`plugin/skills/atlas-evaluation/facts.md`). The agent reads code into facts; the script `plugin/scripts/kpis.py` counts them. |
| Scored tables | The Bronze tables in both Atlas's scope and the reference's. Only they count; the report says how many were left out on each side. |
| Stage | Where a KPI is measured: relationships, model, mapping, code. The first stage where a KPI drops names the step to look at. |
| KPI | One of the six numbers: Relationship Recall, Table Coverage, Column Coverage, Calculated Column Completeness, Natural Key Match, Fact or Dimension Match. Each is the share of the reference's items that Atlas has at a stage. |
| Calculated column | A reference column computed from Bronze columns, not copied. Those columns are its inputs. |

## Deployment

| Term | Meaning |
|---|---|
| Databricks App | Where the web app runs. |
| App Service | Azure App Service, where the MCP server runs. |
| Key Vault | Azure Key Vault, where secrets live. |
| Build | Running `scripts/build.py` to make the files in `dist/`. Done by hand, no GitHub Actions. |
| `dist/` | Build output: the `web/` folder, `mcp.zip`, `plugin.zip`, `bridge.vsix`. Not saved in git. |
| Deploy | Maaz uploading by hand: the `web/` folder to the Databricks App, `mcp.zip` to App Service (`docs/deploy.md`). |
| `version.txt` | Git commit and build time inside each upload, shown on `/health` (web) and `/health/live` (MCP). |
| Local database | A throwaway Postgres on the laptop or in Claude's cloud session, for development and tests only. |
| Seed data | Data every install needs: reference lists and starter prompts (`database/seed/`). |
| Demo data | Made-up tenants, users, catalog (three systems) and project for local testing only, all in `database/demo/`. Never goes to Azure. |
| Local sign-in | When running locally, you pick a demo user instead of signing in with Microsoft or Databricks. |

## Old v2 words and their v3 words

| v2 | v3 |
|---|---|
| Atlas, Atlas Platform, Atlas MCP | GDS Workbench, web app, MCP server |
| Object / Attribute (physical) | Table / Column (table names stay `object` / `attribute`) |
| Context Record, Context Group | Context, context group |
| Analysis Result | Relationship |
| Project Input Scope | Scope |
| Snapshot | Snapshot (the zip); getting it is a Pull |
| Stage | Push |
| Workflow Run | Run |
| Output Template | (gone: mapping has one fixed shape) |
| Prompt Studio, Prompt Template, Prompt Assignment | Prompts page, Prompt, default prompt |
