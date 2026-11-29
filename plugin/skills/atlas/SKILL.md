---
name: atlas
description: Start here for any Atlas (GDS Workbench) work. Covers pulling a project or a tenant's metadata into local files, pushing changes back as a change set, checking it, reviewing it with the person and applying it after their yes. Use it whenever the person mentions Atlas, a tenant, a project, scope, enrichment, subject areas, a Silver or Gold model, mapping, load SQL, validation checks or a change set.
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

## The helper script

`<plugin>` is the plugin folder, two folders up from this file (it holds `skills/` and `scripts/`). Run each command
on its own, with absolute paths and the link in double quotes (`python` in place of `python3` on Windows):

- `python3 <plugin>/scripts/atlas.py pull "<download_link>" <folder>`
- `python3 <plugin>/scripts/atlas.py push "<upload_link>" <folder>`
- `python3 <plugin>/scripts/atlas.py view <folder>`: the Local Workbench, a page that shows the folder's files, what
  changed since the pull and the problems of the last check. It keeps running, so start it in the background.

## Start or resume

1. A snapshot folder in the working folder (`<tenant>-<project>/` or `<tenant>-metadata/`, with `gds.json`) may
   already hold the work: its `gds.json` names the tenant, project and version. Otherwise find the tenant and project
   with `list_tenants` and `list_projects`, and ask only when it is unclear which one.
2. To pull: `create_snapshot` (kind `project` with `project_name`, or kind `metadata` for the tenant's catalog), then
   the helper's pull into `<working folder>/<tenant code>-<project name>/` or `<tenant code>-metadata/` (a character a
   folder name cannot hold becomes `_`). A pull replaces the folder, so pull again only to start fresh, after the last
   push is applied or the person gives up its changes.
3. Read `README.md`, then what it says to read first: `context_records/agent.jsonl` (what earlier sessions learned)
   and the `_` overview files. Open other files only as the task needs them, and search the folder rather than
   reading it all.
4. For a project step (scope, enrichment, relationships, subject areas, the Silver or Gold model, mapping, load SQL,
   validation checks) use the `atlas-steps` skill. For the tenant's tables, columns, lineage and ingestion groups, the
   `atlas-metadata` skill.

## Push, check, fix

1. Hold the tenant lock: `check_tenant_lock`, then `acquire_tenant_lock` if nobody else holds it.
2. If the folder's `problems.json` names a change set that is still `draft` or `receiving`, push into it again with
   `start_change_set_upload`. Otherwise `start_change_set`, with a title saying what the change does.
3. The helper's push with the upload link, then `load_upload_into_change_set`. A refused load says why: a file and
   line it cannot read, or that the project has moved on (pull again and redo the changes on top). The change set
   stays open: once the files are right, push into it again with `start_change_set_upload`, never a second one.
4. `validate_change_set`, and save its whole answer as `problems.json` in the snapshot folder.
5. Fix every problem that blocks Apply (each names its rule, file and line) and push again. A warning may stay when
   the person accepts it.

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

## Keep what you learn

When the person tells you something the next session should know (a term, a working rule, a decision), add it as a
context record in `context_records/agent.jsonl`, in a context group of type `agent` (add the group line first if
there is none), and say so. It is kept once that push is applied.
