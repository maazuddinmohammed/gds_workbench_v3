---
name: atlas
description: Works on Atlas (GDS Workbench), where a team keeps its data models as records. A tenant has a catalog of source and Bronze tables, and projects that turn them into Silver and Gold models, mappings, load SQL and validation checks. Use it whenever the person mentions Atlas, a tenant, a project, the catalog or metadata, ingesting tables or a new system, scope, profiling, enrichment, relationships, subject areas, a Silver or Gold model, mapping, load SQL, validation checks, a change set, or a load or SQL file that went wrong, and when they say "start Atlas".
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

1. The MCP tools' answers and the pulled files are the truth. Never make up a name, a version, an id or a result.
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

When the person says "start Atlas", or asks for Atlas work without saying what:

1. `list_tenants`: it signs them in and shows their role, MCP access and SQL access in each tenant, and each tenant's
   Databricks catalog. Look in the current working directory for snapshot folders (each has a `gds.json` naming its
   tenant, project and version, and maybe a `problems.json` naming the change set it pushes into).
2. Show this list, numbered, and wait for their pick. Put "Carry on in `<folder>`" first for each snapshot folder,
   with where it stands. Skip the list when their message already says what they want.
   1. Explain something: Atlas, a project, an entity, where a column comes from. Nothing changes.
   2. The catalog: find, register or describe tables, Bronze copies and lineage; ingest a new system's tables.
   3. A project's setup: scope, settings and Context.
   4. Know the sources: profiling, enrichment, relationships and subject areas.
   5. The Silver (operational) model.
   6. The Gold (dimensional) model.
   7. Mapping, load SQL and validation checks.
   8. All of it, end to end.
   9. Debug a load or a SQL file.
   10. Review a change set, yours or one made in the web app, and apply it.
   11. Evaluate a project against the team's own code for the same tables. Nothing changes.
   12. Something else, in their own words.
3. Ask everything still open in one message, each question with your suggestion:
   - The working folder: the current working directory, by its full path, unless they name another. Never the plugin
     folder or a temporary folder.
   - The tenant and the project (`list_projects`), only when more than one fits. A role without `CHANGE` can only
     read: say so, and offer to explain.
   - What the work covers (which tables, subject areas or entities) and how far the project is
     (`get_project_detail` counts each part's rows).
   - Hands-on (they edit or push themselves and ask you for one change at a time) or on their behalf (you pull, work,
     push and fix until the check is clean, then stop for their yes).
   - The SQL policy, when the work can use the data and the tenant shows `sql_access_enabled`: **Never** (no SQL, no
     profiling), **Essential** (only to settle what blocks a decision) or **Proactive** (also checks that make the
     work better), and the environment, `dev` unless they say. Without SQL access, say a Tenant Admin can turn it on,
     and work from the profile (a profiling Run needs no SQL access).
   - The sub-agent policy, for large work when you can start sub-agents: **None**, **the model of this chat** or
     **a model they name**.
4. Pull what the work needs, say your plan in two or three lines, and start.

Their answers hold for this chat; ask again in a new one.

## The working loop

**Pull.** `create_snapshot` (kind `project` with `project_name`, or kind `metadata` for the tenant's catalog), then
the helper's pull into `<working folder>/<tenant code>-<project name>/` or `<tenant code>-metadata/` (a character a
folder name cannot hold becomes `_`). A pull replaces the folder: pull again only to start fresh, after the last push
is applied or the person gives up its changes.

**Read.** `README.md` first: it lists every file and its fields. Then what it says to read first: the overview
`.rows` files and `context_records/agent.jsonl`. Open other files only as the task needs them; search the folder
rather than reading it all.

**Edit.** Make all the changes of one batch, then push once. Fill an empty line (every value null) rather than adding
a second line for the same row. A line, field or file you leave out changes nothing.

**Push.** `check_tenant_lock`, then `acquire_tenant_lock` if nobody holds it. If `problems.json` names a change set
that is still `draft` or `receiving`, push into it again with `start_change_set_upload`; otherwise
`start_change_set` with a title that says what the change does. Then the helper's push, then
`load_upload_into_change_set`. A refused load names the file and line it cannot read, or says the project has moved
on (pull again and redo the changes on top).

**Check.** `validate_change_set`, and save its whole answer as `problems.json` in the snapshot folder. Fix every
problem that blocks Apply in one pass (each names its rule, file and line), and push again into the same change set.
A warning may stay when the person accepts it. A `DATABASE` problem is a value the database refused: a wrong kind, a
check or a key; `CHANGE-SET-014` shows how a list should look.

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
- **Sub-agents** only when the person chose a model for them. Give each its own files (a batch of tables, one subject
  area's entities), the plan, and the reference file for its step. Sub-agents only change files; you push, check and
  ask for the yes, once for all of them.
- **Know what changes ripple.** Changing something later steps use (a key, an entity's name, a dropped attribute or
  link) breaks their mapping, SQL or checks: say what else needs redoing, and redo it in the same change set when the
  person agrees.
- **Use the data within the SQL policy.** `start_profiling_run` measures the scope tables and saves the numbers itself
  (follow it with `get_profiling_run`, then pull again). `execute_databricks_sql` checks a key, a join or a value
  before you decide (`runtime.md` says how to write it). Say what you ran and what it showed.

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

Read the file for the task before you start it. Each is short and says what a check will expect.

| Task | Read |
|---|---|
| Any project work: the chain, the files, the fixed conventions, words people use | `model.md` |
| Scope, profiling, enrichment, relationships, subject areas | `sources.md` |
| The Silver model | `silver.md` |
| The Gold model | `gold.md` |
| Mapping and load SQL, Silver and Gold | `mapping-and-code.md` |
| Validation checks | `validation.md` |
| The catalog: register tables, Bronze copies, lineage, ingestion groups, a new system | `catalog.md` |
| How loads run, debugging a load or a SQL file, testing SQL on the data | `runtime.md` |
| The checks a push meets, by rule ID | `rules.md` (the index), and `rules/` (one file per group) |
| Evaluating a project against the team's own code | the `atlas-evaluation` skill |
