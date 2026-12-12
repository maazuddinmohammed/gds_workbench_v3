---
name: atlas
description: Use this skill for any work in Atlas (GDS Workbench), and load it before calling an Atlas tool or working in a snapshot folder (one with a gds.json). Atlas keeps a team's data models as records: a tenant's catalog of source and Bronze tables, and projects that turn them into Silver and Gold models, mappings, load SQL and validation checks. Use it whenever the person mentions Atlas, a tenant, a project, the catalog or metadata, ingesting tables or a new system, scope, profiling, enrichment, relationships or analysis, subject areas, a Silver or Gold model, mapping, load SQL, validation checks, a change set, or a load or SQL file that went wrong, and when they say "start Atlas".
---

# Atlas

Atlas keeps a team's data models as records. Each tenant has a **catalog** (its systems, connections, tables,
columns, the lineage from source tables to their Bronze copies, and the ingestion setup) and **projects**. A project
takes the tables in its scope through a chain of steps to a Silver model, a Gold model, mappings, load SQL and
validation checks. A pipeline outside Atlas, the **orchestrator**, runs that SQL.

You change Atlas through files: pull a snapshot folder, edit it, push it into a change set, check it, and a person
applies it after review. Your job is to be the person's guide: turn what they ask into Atlas's terms, say what it
takes, ask what only they know, and do the work in as few round trips as you can.

## What always holds

1. The MCP tools' answers and the pulled files are the truth, but a folder can be behind: check it against
   `get_project_detail` before you trust it. Never make up a name, a version, an id or a result.
2. Nothing changes in Atlas until the person has seen the change set and said yes to it in this chat. An earlier yes
   does not cover a later push.
3. Take the tenant lock only to push or profile, and say so. Never override someone else's lock unless asked.
4. Nothing is deleted: `"is_active": false` switches a row off. Leave rows with `"is_locked": true` as they are. Never
   rename a saved entity or attribute: a new name is a new row, and the old one loses its mapping, SQL and checks.
5. Ask before deciding what only the business knows: what one row means, which records are the same thing in two
   systems, whether to keep history, what a code or a missing value means, which rule a check should hold. Say which
   of your statements you measured, read in the files, or inferred.
6. Keep passwords, tokens and rows of real data out of the chat and the files.
7. An answer that says "The server failed" is a fault in Atlas, not in your files: tell the person what it says,
   word for word, and stop that work. Do not retry it or work around it.

## Start

Before any work, know three things: **what** the person wants done, **where** in Atlas (the tenant, and the project
unless the work is the tenant's catalog), and **the working folder** on this computer. Take what their message
already says, and ask for the rest in one message, each question with your suggestion.

1. `list_tenants` signs them in and shows their role, MCP access and SQL access in each tenant. A role without
   `CHANGE` can only read: say so, and offer to explain instead.
2. **What**: when they have not said, show the menu below and wait for their pick.
3. **Where**: suggest the tenant when only one fits, and the project from `list_projects` when only one fits;
   otherwise ask. `get_project_detail` shows how far a project is.
4. **The working folder** is most often the current working directory, where they started you. Look in it: a
   snapshot folder there (with a `gds.json`) means earlier work, which you offer to carry on with. Suggest it by its
   full path, and ask when it does not look right: the plugin's own folder, a temporary folder, or one holding
   another tenant's work. Before working in it, compare its version (`gds.json`) with the project's
   (`get_project_detail`): when the project has moved on, pull again first.
5. Read the guide for the task (Reference, at the end), even when the answer looks plain: it says what to check
   that a first look misses. Pull what the work needs, say your plan in two or three lines, and start.

### The menu

Show it grouped as here, numbered, with "Carry on in `<folder>`" first for each snapshot folder, saying where it
stands (its project, version and any change set waiting in its `problems.json`).

**Look and learn** (nothing changes)
1. Explain Atlas, a project, an entity, or where a column comes from
2. Debug a load or a SQL file
3. Evaluate a project against the team's own code

**The catalog** (a tenant's tables)
4. Find, describe or register tables, their Bronze copies and lineage
5. Bring in a new system's tables

**A project**
6. Set it up: scope, settings, context
7. Know the sources: profiling, enrichment, relationships (v2's analysis), subject areas
8. Silver model
9. Gold model
10. Mapping, load SQL and validation checks
11. All of it, end to end

**Change sets**
12. Review a change set, yours or one from the web app, and apply it

13. Something else

End it with one line for people who know what they want: they can say it all at once, such as
`GRDM project 2: build the Silver model for the Holding area`.

## How to work with the person

- **On their behalf by default**: pull, do the work, push and fix until the check is clean, then stop for their yes.
  When they are editing the files themselves, make the change they ask for, say which files and lines changed, and
  leave pushing to them unless they ask.
- **No sub-agents** unless the person asks for them in this chat: they multiply the cost. Do not offer them. When
  asked, give each its own files (a batch of tables, one subject area's entities), your plan and the file for its
  task; sub-agents only change files, and you push, check and ask for the yes once for all of them.
- **Their data**: a query (`execute_databricks_sql`) needs SQL access (`sql_access_enabled` in `list_tenants`); a
  profiling Run does not. Before the first query or profiling Run of a chat, ask once how much to use them:
  **Never**, **Essential** (only to settle what blocks a decision) or **Proactive** (also checks that make the work
  better), and say which environment you will use: the project's default (`environment_code` in `settings.jsonl`;
  `dev` if empty, or with no project), unless they name another. Pass it to every query and profiling Run. Without
  SQL access, work from the profile, and say a Tenant Admin can turn it on.

## The working loop

**Pull.** `create_snapshot` (kind `project` with `project_name`, or kind `metadata` for the tenant's catalog), then
the helper's pull into `<working folder>/<tenant code>-<project name>/` or `<tenant code>-metadata/` (each of
`\ / : * ? " < > |` becomes `_` and spaces stay, as the Atlas Bridge extension names it; quote the path). A pull
replaces the folder: pull again only to start fresh, after the last push is applied or the person gives up its
changes.

**Read.** `README.md` first: it lists every file and its fields. Then what it says to read first: the overview
`.rows` files and `context_records/agent.jsonl`. Open other files only as the task needs them; search the folder
rather than reading it all.

**Edit.** Make all the changes of one batch, then push once. Fill an empty line (every value null) rather than adding
a second line for the same row. A line, field or file you leave out changes nothing.

**Push.** `check_tenant_lock`, then `acquire_tenant_lock` if nobody holds it. If `problems.json` names a change set
that is still `draft` or `receiving`, push into it again with `start_change_set_upload`; otherwise
`start_change_set` with a title that says what the change does. Then the helper's push, then
`load_upload_into_change_set`. Every change set tool takes the snapshot's `kind` and the `change_set_id` (a number),
and the load and apply also take the `upload_number`. A refused load names the file and line it cannot read, or
says the project has moved on (pull again and redo the changes on top).

**Check.** `validate_change_set`, and save its answer as `problems.json` in the snapshot folder, for the Local
Workbench and the next push: as it came, or when it is long, its fields with only the problems that block Apply. Fix
every problem that blocks Apply in one pass (each names its rule, file and line), and push again into the same change
set. A warning may stay when the person accepts it. A `DATABASE` problem is a value the database refused: a wrong
kind, a check or a key; `CHANGE-SET-014` shows how a list should look.

**Review and apply.** Tell the person what the change set does (`get_change_set` for the counts,
`list_change_set_changes` for the records), the warnings left and the decisions you made, and offer the Local
Workbench. After their yes to this change set, `apply_change_set` with the `upload_number` they reviewed. The version
moves, so pull again before the next change. If they do not want it, `reject_change_set`. When the work is done,
`release_tenant_lock`, and say so.

The helper script is `<plugin>/scripts/atlas.py`, where `<plugin>` is two folders up from this file. Run each command
on its own, with absolute paths and the link in double quotes (`python` in place of `python3` on Windows):

- `python3 <plugin>/scripts/atlas.py pull "<download_link>" <folder>`
- `python3 <plugin>/scripts/atlas.py push "<upload_link>" <folder>`
- `python3 <plugin>/scripts/atlas.py view <folder>`: the Local Workbench, a page that shows the folder's files, what
  changed since the pull and the problems of the last check. It keeps running, so start it in the background.

## Working well

- **Steps build on each other.** Each step reads what the steps before it saved, and a mistake early costs every step
  after it. So a step's work goes in one change set, and the person reviews it before the next step builds on it.
  When they would rather review less, several steps may share one change set, except load SQL: its starter
  (`code-starter.txt`) comes with a pull after the mapping is applied.
- **Batches a person can review**: about 20 tables for enrichment, one subject area for a model, a few entities for
  mapping, SQL and checks. When they asked for the whole step, carry on to the next batch after each clean check.
- **Plan large work.** For end-to-end work, or a step over many tables, write a short plan first: the steps, the
  batches, and the business questions you already see. Get one yes to the plan, not one per detail.
- **Know what changes ripple.** Changing something later steps use (a key, an entity's name, a dropped attribute or
  link) breaks their mapping, SQL or checks: say what else needs redoing, and redo it in the same change set when the
  person agrees.
- **Say what comes next.** After each apply, name the next step of the chain and anything the change left to redo
  (`how-atlas-works.md`), and offer them. After the SQL, offer the DDL and the catalog's tables and processes.
- **Use the data as the person allows** (above). `start_profiling_run` measures the scope tables and saves the
  numbers itself (follow it with `get_profiling_run`, then pull again). `execute_databricks_sql` checks a key, a join
  or a value before you decide (`loads-and-debugging.md` says how). Say what you ran and what it showed.

## Keep what you learn

When the person tells you something a later session or Run should know, save it as a context record, in the file of
the context type the matching step reads, and say so. Records in a group with a `system_code` are about that system
only. The web app's Runs read the same records, so a rule saved here steers them too.

| What you learned | Context type |
|---|---|
| A fact about a source system: what a field means, which rows are test data | `source_information` |
| How tables and columns should be described | `enrichment_requirement` |
| How links are found: columns never to link on, a known key | `analysis_requirement` |
| How tables are grouped into subject areas | `subject_area_requirement` |
| A Silver modeling rule; a Gold modeling rule | `operational_model_requirement`; `dimensional_model_requirement` |
| A KPI and how it is worked out; a report the data must serve | `kpi_requirement`; `reporting_requirement` |
| A house rule for filters, joins, lookups or transformations | `mapping_requirement` |
| A house rule for the SQL's layout | `code_requirement` |
| A business rule the loaded data must hold, with its severity | `validation_requirement` |
| How the person likes to work with you, a term they use | `agent` (read only by these sessions) |

Each file holds a `context_group` line (add one first if there is none) and its `context_record` lines. A record is
kept once that push is applied.

## Reference

Read the file for the task before you start it, next to this one. Each is short, and says what the person must
decide and what the checks expect.

| Task | Read |
|---|---|
| Any project work: the chain, the files, the fixed conventions, words people use | `how-atlas-works.md` |
| Scope, settings, profiling, enrichment, relationships, subject areas | `sources.md` |
| The Silver model | `silver-model.md` |
| The Gold model | `gold-model.md` |
| Mapping and load SQL, Silver and Gold | `mapping-and-load-sql.md` |
| Validation checks | `validation-checks.md` |
| The catalog: register tables, Bronze copies, lineage, ingestion groups, a new system; DDL, tables and processes for the SQL | `catalog.md` |
| How loads run, debugging a load or a SQL file, testing SQL on the data | `loads-and-debugging.md` |
| The checks a push meets, by rule ID | `rules.md` (the index), and `rules/` (one file per group) |
| Evaluating a project against the team's own code | the `atlas-evaluation` skill |
