---
name: atlas-evaluation
description: Evaluate an Atlas project against a reference, a team's own Silver and Gold code for the same Bronze tables, and say where Atlas misses what the reference has and at which step. It prepares the reference once into facts, reads Atlas's mappings and load SQL into the same facts, and a script counts six KPIs at each stage. Use it only when the person asks to evaluate, score or compare an Atlas project with existing code. It needs the reference code; without it there is no evaluation.
---

# Atlas evaluation

## What it measures, and why

An evaluation answers one question: **of what a good model of these tables has, how much did Atlas find, and at which
step did it lose the rest?** The good model is the **reference**: a team's own Silver and Gold code for the same Bronze
tables. The reference is one good answer, not the only one, so a low number is a place to look, not proof that Atlas
is wrong.

Five ideas hold it up:

1. **Compare Bronze, never names.** Each side names its entities and attributes its own way. Both are traced back to
   the Bronze tables and columns they come from, and only those are compared. Gold is followed down through the same
   side's Silver to Bronze.
2. **Count from the reference's side.** Every reference item in the scored tables is counted at every stage, found or
   missed. What Atlas has beyond the reference never counts for or against it.
3. **Score only the tables both have.** The scored tables are the Bronze tables in Atlas's scope that the reference
   code also reads. The report says how many were left out on each side.
4. **Measure at each stage.** Atlas builds in steps: relationships, model, mapping, load SQL (code). Each item is looked
   for at each stage, and the first stage where a number drops is the step to fix. A Silver loss shows in Gold too, so
   fix Silver first.
5. **You read, the script counts.** You read all code with understanding and write what you find in one fixed shape,
   the facts (`facts.md`, next to this file). The script reads Atlas's model from its records, compares and counts. It
   never reads code, so the same facts always give the same numbers, and a project's quirks stay with you, written in
   the reference's `notes.md`.

## The six KPIs

Each is a share: the reference items Atlas has, out of the reference items counted.

| KPI | The question | One item is | Stages |
|---|---|---|---|
| Relationship Recall | Does Atlas join the tables the reference joins? | a join between two scored tables in the reference code, direct or through a Silver or Gold table | relationships, model, mapping, code |
| Table Coverage | Does Atlas build an entity from each table the reference builds one from? | a scored table a reference entity takes its rows from | model, mapping, code |
| Column Coverage | Does Atlas use each column the reference uses? | a Bronze column that reaches a reference attribute | model, mapping, code |
| Calculated Column Completeness | Does Atlas have what it needs to compute what the reference computes? | a reference column computed from Bronze columns | model, mapping, code |
| Natural Key Match | Does Atlas identify rows the way the team does? | a natural key the person gave | model |
| Fact or Dimension Match | Does Atlas make a fact where the reference makes a fact? | a scored table behind a reference Gold entity, with its kind | model, Gold only |

How each is matched:

- **Relationship Recall.** Found when Atlas joins the same two tables on the same columns, either way round. Atlas's
  model holds no column at the parent's end of a link, so there an empty column meets any column of that table, and
  two tables of one Atlas entity count as joined. Whether it is a link or a join inside one entity is not judged.
- **Table Coverage.** Only the tables an entity takes its rows from (driving tables) count, on both sides. A table that
  is only joined in does not count, or the number would always be near 100%.
- **Column Coverage.** Found when any Atlas attribute uses the column, in any entity: a column Atlas puts in another
  entity still counts.
- **Calculated Column Completeness.** Atlas cannot compute what it was never given. Complete at a stage when Atlas uses
  every Bronze input there. How Atlas would compute it is not judged; the results show the reference's expression.
- **Natural Key Match.** Only from keys the person gives, never read from code. Found when an Atlas entity's natural key
  comes from exactly the same Bronze columns.
- **Fact or Dimension Match.** Found when an Atlas Gold entity of the same kind takes its rows from the same table. When
  Atlas builds both a fact and a dimension from one table, the one that matches counts.

## Job 1: prepare a reference, once

Every later evaluation reuses it, so take the time to get it right.

1. Ask for the reference code: the SQL that loads Silver and Gold. **Without it, stop and say so**: there is no
   evaluation without a reference.
2. Ask for a short name. Make `atlas-reference/<name>/` in the working folder as `facts.md` shows, and copy the code
   into `code/operational/` and `code/dimensional/` unchanged.
3. Ask once, together:
   - Natural keys: do they have, for each Silver or Gold table, its natural key columns? If so, keep what they give in
     `metadata/` and write `natural_keys.csv` from it. If not, Natural Key Match is left out.
   - Fact or dimension (when there is Gold code): how to tell them apart, for example a `Fact` or `Dim` prefix. Write
     it in `reference.json`.
4. Read every file and write the reference's facts (Reading code into facts, below). Note each quirk in `notes.md`.
   For a large reference, follow the sub-agent policy of the `atlas` skill: each sub-agent reads a batch of files with
   this skill and `facts.md` and writes its lists and notes in a folder of its own; you put them together, check that
   each list parses, and keep one `## ` heading per note.
5. Check your work: every file read, and every column of each final `SELECT` either in `attribute_sources.csv` or
   explained in a note.
6. Show the person what you wrote: how many entities, tables, columns, joins and calculated columns, the notes, and a
   few rows to spot-check. When they say it is right, write the day in `reference.json` as `checked`.

## Job 2: evaluate a project

1. Ask which reference (a folder in `atlas-reference/`) and which tenant and project, unless it is plain. A reference
   not yet checked goes through Job 1's step 6 first, unless the person wants the numbers now: then go on, and say
   with the numbers that the reference is not checked yet.
2. Make the run folder `atlas-evaluation/<tenant>-<project>-<YYYY-MM-DD-HHMM>/` and write `run.json`: the reference's
   full path, and in `compare` the models the reference has code for.
3. Pull the project into the run folder's `snapshot/` with the `atlas` skill's pull, or copy a snapshot folder the
   person already pulled. An evaluation only reads: never push from it.
4. Read every entity's mapping and load SQL and write the mapping and code facts (below). Read them all: the script
   keeps only the scored tables.
5. Run `python3 <plugin>/scripts/kpis.py <run folder>`, with `<plugin>` as in the `atlas` skill. It writes the model
   facts and `results/`.
6. Tell the person (below).

## Reading code into facts

This is where an evaluation goes right or wrong. Read code as a person would, with understanding, not by matching
patterns. `facts.md` gives each list's columns.

For any code, the reference's or Atlas's:

- **Follow every name to a Bronze table.** Bronze tables are the lake's raw tables, the kind the Atlas project has in
  its scope. Aliases, CTEs, subqueries, temporary views and views over Bronze tables are followed until you reach the
  Bronze table and column. A join to a Silver or Gold table is followed one hop to the Bronze table and column behind
  it. A table that is neither, such as a list of source systems, is not Bronze: leave it out and note it.
- **Driving tables.** The table in the `FROM` of the final query, or of each `UNION` branch, is driving. The tables
  joined to it are not.
- **Columns.** Every Bronze column that reaches an attribute counts: copied, in an expression, in a `CASE`. Wrappers
  such as `TRIM`, `LOWER` or `CAST` do not matter, and neither does case. For an attribute looked up through a join,
  such as a parent's key, write the column the lookup joins on.
- **Joins.** Write each join condition as its two columns, one row per pair of columns. A column joined to itself is not
  a join, and neither is a condition on a constant or one that only lines up the lake's load columns (such as
  `gds_batch_id`): those are filters. When the other end is a surrogate key with no Bronze column behind it, write the
  table the parent takes its rows from, with the column empty.
- **Account for every column of the final `SELECT`**: it has rows in `attribute_sources.csv`, or a note says why not
  (no Bronze column, such as a load time).
- **Leave nothing out to tidy up.** A technical-looking column, such as a batch id, is written like any other. The
  counting decides what matters, not you.
- **Note each quirk** in `notes.md`, one `## ` heading each: a view read as its table, a prefix, a file you could not
  read with confidence and how you read it.

The reference:

- An entity is the table the file loads, named as the reference names it.
- `scope.csv` lists every Bronze table the code reads in any way.
- `calculated_columns.csv` lists each attribute computed rather than copied (an expression, a `CASE`, several columns
  combined), with its expression as written. Its inputs are its rows in `attribute_sources.csv`. A constant or a load
  time has none: list it all the same.
- Gold facts are in Silver terms: the Silver tables and columns the Gold code reads. A join to another Gold table, or
  a Gold column taken from one, is followed one hop to the Silver entity and attribute behind it; a Gold attribute
  looked up through a join is written as the Silver attribute the lookup joins on.

Atlas's mapping (each entity's `mapping.jsonl`) and load SQL (its `.sql` files):

- In the mapping, the driving tables come from the sample query's `FROM` and the tables list, the joins from the sample
  query's join conditions, and the columns from each attribute line, which is written in words, such as
  `kata.acknowledgement_heading, as is.` or `Look up Language by kata.language_id`. A part of the sample query written
  in words gives no joins: note it.
- Read the load SQL like the reference code.
- A join to an Atlas Silver entity is followed one hop through Atlas's own model: the Bronze column behind an attribute
  is in its entity's `entity.jsonl` (`operational_attribute_source`).
- Gold mappings and load SQL are in Silver terms already; a join to a Gold entity is followed one hop to the Silver
  entity and attribute behind it, as for the reference.

## Telling the person

Lead with the report's table and its "Where to look" lines. For the biggest loss, open its file in `results/` and say in
a sentence or two what Atlas missed and why, with two or three examples. Point to `results/` for the full lists, and
mention any note that matters for the numbers. Do not round a number up or explain it away; if one looks wrong, check
the facts behind it first.

## What always holds

- No reference code, no evaluation.
- The facts are the only input to the numbers. Never change a number by hand, and never change the script for one
  project.
- The reference is prepared once and checked by the person. A run never changes it; if a run shows a reference fact is
  wrong, tell the person, and fix it in the reference only with their yes.
- An evaluation only reads Atlas: it never pushes or changes the project.

## Ask the person when

- There is no reference code, or it is not clear which files are Silver and which are Gold.
- You need the natural keys or the fact or dimension rule (once, in Job 1).
- You cannot read part of the reference with confidence, such as a view whose definition is not in the code: ask for
  it once; if the person has none, read it as the table it plainly stands for, and note it.
