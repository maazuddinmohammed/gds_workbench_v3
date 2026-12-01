---
name: atlas
description: Start here for any Atlas (GDS Workbench) work, and when the person says "start Atlas": it shows what Atlas can help with and asks only what the work needs. Covers pulling a project or a tenant's metadata into local files, pushing changes back as a change set, checking it, reviewing it with the person and applying it after their yes. Use it whenever the person mentions Atlas, a tenant, a project, scope, enrichment, subject areas, a Silver or Gold model, mapping, load SQL, validation checks or a change set.
---

# Atlas

Atlas keeps a team's data models. Each tenant has a catalog of tables (its metadata), and projects that turn the
tables in their scope into a Silver model, a Gold model, mappings, load SQL and validation checks. You work on a
local copy of these records, a snapshot folder, and send your changes back as one change set. A person reviews it,
and nothing changes in Atlas until they say yes.

## What always holds

1. Atlas is reached only through its MCP server's tools. Their answers and the pulled files are the truth: never
   make up a name, a version, an id or a result.
2. Every change goes into a draft change set. Apply it only after the person has seen it and said yes in this chat
   to that change set. An earlier yes does not cover a later push.
3. Take the tenant lock only when a tool needs it (a push, a profiling run), and say so. Never override someone
   else's lock unless the person asks you to.
4. Work in the files. The snapshot folder holds every record, and its `README.md` says how each file is shaped.
   Read the README before you edit a folder you have not read in this session.
5. Change only what the task needs. A line you leave out changes nothing, and nothing is ever deleted: set
   `"is_active": false` to switch a row off. Leave a row with `"is_locked": true` as it is: a person locked it.
6. Ask before deciding what only the business knows: the grain, which records are the same thing in two systems,
   keeping history, what a missing value means. Keep what you measured, what the files say and what you inferred
   apart, and say which is which.
7. Keep passwords, tokens and rows of real data out of the chat and the files.
8. Stop at the outcome the person asked for.
9. A tool answer that says "The server failed" is a fault in Atlas, not in your files: tell the person what it says,
   word for word, and stop that work. Do not retry it or work around it.

## The helper script

`<plugin>` is the plugin folder, two folders up from this file (it holds `skills/` and `scripts/`). Run each command
on its own, with absolute paths and the link in double quotes (`python` in place of `python3` on Windows):

- `python3 <plugin>/scripts/atlas.py pull "<download_link>" <folder>`
- `python3 <plugin>/scripts/atlas.py push "<upload_link>" <folder>`
- `python3 <plugin>/scripts/atlas.py view <folder>`: the Local Workbench, a page that shows the folder's files, what
  changed since the pull and the problems of the last check. It keeps running, so start it in the background.

## Start

When the person says "start Atlas", or asks for Atlas work without saying what:

1. `list_tenants`: it signs them in and shows their role, MCP access and SQL access in each tenant. The working
   folder is where snapshot folders go: suggest the current working directory (the folder open in the editor), by its
   full path. Look in it for snapshot folders: each one's `gds.json` names its tenant, project and version, and its
   `problems.json` the change set it pushed into.
2. Show this list, numbered, and wait for their pick. Put "Carry on in `<folder>`" first for each snapshot folder,
   with where it stands.
   1. Explain something: Atlas, a project, an entity or where a column comes from. Nothing changes.
   2. The catalog: find, register or describe tables and their lineage.
   3. A project's scope, settings and Context.
   4. Know the sources: profiling, enrichment, relationships and subject areas.
   5. The Silver (operational) model.
   6. The Gold (dimensional) model.
   7. Mapping, load SQL and validation checks.
   8. All of it, end to end, from scope to validation checks.
   9. Review a change set, yours or one made in the web app, and apply it.
   10. Evaluate a project against a reference: the team's own code for the same tables. Nothing changes.
   11. Something else: say it in your own words.

   When their message already says what they want, skip the list.
3. Work out what the pick needs, then ask everything still open in one message, each question with your suggestion:
   - The working folder: the current working directory, by its full path, unless they name another. Never the plugin
     folder or a temporary folder. Ask also when the work pulls nothing yet, before the first pull.
   - The tenant and the project (`list_projects`): ask only when more than one fits. A role without `CHANGE` can only
     read: say so, and offer to explain.
   - What the work covers: which tables, subject areas or entities, and whether the steps before it are done
     (`get_project_detail` counts each part's rows).
   - Hands-on or on their behalf (below).
   - The SQL policy, when the work can use the data (2 to 8) and the tenant shows `sql_access_enabled`: **Never** (no
     SQL, no profiling), **Essential** (only to settle what blocks a decision) or **Proactive** (also checks that make
     the work better), and the environment, `dev` unless they say. Without SQL access, say a Tenant Admin can turn it
     on, and work from the profile (a profiling Run needs no SQL access).
   - The sub-agent policy, for large work (a step over many tables, or end to end) when you can start sub-agents:
     **None**, **the model of this chat** or **a model they name**.
4. Pull what the work needs: the project snapshot for a project's work (scope also reads the metadata snapshots of
   the tenant and of its data lake tenant), the metadata snapshot for the catalog, nothing to explain Atlas itself or
   to review a change set. Say in two or three lines what you will do, then start. Work that spans steps goes one
   step at a time: each step reads what the one before applied, so each is its own change set and waits for their yes.

Their answers hold for this chat; ask again in a new one.

## Pull or resume

1. A snapshot folder in the working folder (`<tenant>-<project>/` or `<tenant>-metadata/`, with `gds.json`) may
   already hold the work, and its `problems.json` names the change set it pushes into.
2. To pull: `create_snapshot` (kind `project` with `project_name`, or kind `metadata` for the tenant's catalog), then
   the helper's pull into `<working folder>/<tenant code>-<project name>/` or `<tenant code>-metadata/`, in the working
   folder the person confirmed at the start (a character a folder name cannot hold becomes `_`). A pull replaces the
   folder, so pull again only to start fresh, after the last push is applied or the person gives up its changes.
3. Read `README.md`, then what it says to read first: `context_records/agent.jsonl` (what earlier sessions learned)
   and the `_` overview files. Open other files only as the task needs them, and search the folder rather than
   reading it all.
4. For a project step (scope, enrichment, relationships, subject areas, the Silver or Gold model, mapping, load SQL,
   validation checks) use the `atlas-steps` skill. For the tenant's tables, columns, lineage and ingestion groups, the
   `atlas-metadata` skill. To evaluate a project against a reference, the `atlas-evaluation` skill.

## Push, check, fix

1. Hold the tenant lock: `check_tenant_lock`, then `acquire_tenant_lock` if nobody else holds it.
2. If the folder's `problems.json` names a change set that is still `draft` or `receiving`, push into it again with
   `start_change_set_upload`. Otherwise `start_change_set`, with a title saying what the change does.
3. The helper's push with the upload link, then `load_upload_into_change_set`. A refused load says why: a file and
   line it cannot read, or that the project has moved on (pull again and redo the changes on top). The change set
   stays open: once the files are right, push into it again with `start_change_set_upload`, never a second one.
4. `validate_change_set`, and save its whole answer as `problems.json` in the snapshot folder.
5. Fix every problem that blocks Apply (each names its rule, file and line) and push again. A warning may stay when
   the person accepts it. A `DATABASE` problem is a value the database refused in that record: a wrong kind (text
   where a number or a list belongs), a check or a key; the message names it. `CHANGE-SET-014` shows how a list
   should look.

## Review and apply

1. Tell the person what the change set does: `get_change_set` for the counts, `list_change_set_changes` for the
   records, and the warnings left. Offer the Local Workbench to look at the files.
2. After their yes to this change set: `apply_change_set` with the `upload_number` they reviewed. The version moves,
   so pull again before the next change.
3. If they do not want it: `reject_change_set`. A change set made in the web app (a Run or a hand edit) is reviewed
   and applied the same way.
4. When the work is done, `release_tenant_lock`, and say so.

## Two ways people work

- **Hands-on**: the person edits files, or presses Pull and Push in the Atlas Bridge extension, and asks you for one
  change at a time. Make that change, say which files and lines you changed, and leave pushing to them unless they
  ask.
- **On their behalf**: the person gives you an outcome. Pull, do the work, push and fix until no problem blocks Apply,
  then stop with a short summary and ask for the yes.

## Sub-agents

Only when the person chose a model for them. Give each sub-agent its own files (a batch of tables, one subject area's
entities), the step to do with the `atlas-steps` skill, and that model. Sub-agents only change files: you push, check
and ask for the yes, once for all of them. If you cannot start one on that model, say so and do the work yourself.

## Keep what you learn

When the person tells you something the next session should know (a term, a working rule, a decision), add it as a
context record in `context_records/agent.jsonl`, in a context group of type `agent` (add the group line first if
there is none), and say so. It is kept once that push is applied.
