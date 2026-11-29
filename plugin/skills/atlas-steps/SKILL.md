---
name: atlas-steps
description: Do an Atlas project's steps in its pulled files. The steps are scope, table and column enrichment, relationships, subject areas, the Silver (operational) model, the Gold (dimensional) model, Silver and Gold mapping, load SQL and validation checks. Use it to build, improve, fix or explain any of them, and to profile the scope tables or check facts in the data with Databricks SQL.
---

# Atlas project steps

Use this with the `atlas` skill, which says how to pull, push, check and apply. Here: which files each step reads and
writes, and how to do it so that it matches what the web app's Runs do.

## The steps and their files

In this order: each step builds on what the steps before it saved.

| Step | How it is done | Reads | Writes |
|---|---|---|---|
| Scope | (no prompt) | the metadata snapshots of the tenant and of the data lake tenant | `scope.jsonl` |
| Enrichment | `prompts/object_enrichment.md`, `prompts/attribute_enrichment.md` | `tables/<schema>/<table>.rows` | `tables/<schema>/<table>.jsonl` |
| Relationships | `prompts/analysis.md` | `tables/`, `_link-columns.rows` | `relationships.jsonl` |
| Subject areas | `prompts/subject_area.md` | `_overview.rows`, `tables/` | `subject-areas.jsonl` |
| Silver model | `prompts/operational.md` | an area's tables, `relationships.jsonl`, `silver/` | `silver/<schema>/<Entity>/entity.jsonl` |
| Gold model | `prompts/dimensional.md` | `silver/`, `gold/` | `gold/<schema>/<Entity>/entity.jsonl` |
| Mapping | `prompts/operational_mapping.md`, `prompts/dimensional_mapping.md` | the entity's `entity.jsonl` and its sources | the entity's `mapping.jsonl` |
| Load SQL | `prompts/operational_code.md`, `prompts/dimensional_code.md` | the entity's `code-starter.txt` and `mapping.jsonl` | the entity's `.sql` file |
| Validation checks | `prompts/operational_validation.md`, `prompts/dimensional_validation.md` | the entity's `mapping.jsonl` | the entity's `validation.jsonl` |

A new entity gets its own folder, like the others: its first line names it, as in any other `entity.jsonl`.

## How to do a step

1. Read the step's prompt in `prompts/` first. It is the prompt the web app's Run uses for the step, kept by the
   team, so it holds the conventions to follow: names, keys, types, notes, what to leave out. Where it says to save
   with a tool, write the same rows as lines in the files instead.
2. Read the context files named at the top of that prompt: they are this project's own requirements for the step.
   Read `settings.jsonl` too (schemas, naming instructions, audit columns, history type).
3. Fill an empty line (every value null) rather than adding a second line for the same row.
4. Work in batches a person can review: about 20 tables for enrichment, one subject area for a model, a few entities
   for mapping, SQL and checks. Push after each batch and get the check clean. When the person asked for the whole
   step, carry on to the next batch.
5. A step reads what earlier steps saved. When it needs a change that is still in a draft, ask the person to apply
   that draft first, then pull again.
6. Changing something later steps already use (renaming an entity, dropping an attribute) breaks their mapping, SQL
   or checks. Say what else needs redoing, and redo it in the same change set when the person agrees.

## Evidence from the data

Follow the SQL policy the person chose (the `atlas` skill, Start): with **Never**, neither of these; with
**Essential**, only to settle what blocks a decision; with **Proactive**, also checks that make the work better. If
they have not chosen one, ask before the first.

- `start_profiling_run` measures the scope tables (counts, lengths, samples where the project allows them) and saves
  them itself; follow it with `get_profiling_run`, then pull again to read the new numbers.
- `execute_databricks_sql` runs one statement that only reads, when the person has SQL access. Use it to check a key,
  a join or a value before you decide, not to copy data out. Say what you ran and what it showed.

## Done when

- Every item the person asked for is done, or named as blocked, with why.
- No problem blocks Apply, and you have told the person the warnings left and the decisions you made.

## Ask the person when

- The prompt and the context leave a business decision open (the `atlas` skill, rule 6).
- Two ways are both right and the choice changes the model, such as one entity or two.
