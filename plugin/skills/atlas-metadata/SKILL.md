---
name: atlas-metadata
description: Change an Atlas tenant's metadata, its catalog, in a pulled metadata snapshot. The catalog holds each connection's tables and columns, their descriptions, the ingestion lineage from source tables to their Bronze copies, and the copy, member and process groups. Use it to register tables, describe tables and columns, fix lineage or groups, or find tables for a project's scope.
---

# Atlas metadata

Use this with the `atlas` skill, which says how to pull, push, check and apply. The metadata is the tenant's own
catalog, shared by all its projects. A project's own definitions of a table and its columns are its enrichment (the
`atlas-steps` skill), not this.

## The files

Pull with `create_snapshot`, kind `metadata`, into `<tenant code>-metadata/`. Its `README.md` lists every file and
its fields.

- `_connections.rows`: the tenant's systems and connections, with how many tables each holds.
- `tables/<tenant>.<system>.<connection>/`: one folder per connection. Its `_tables.rows` lists the tables, and each
  `<schema>/<table>.jsonl` holds the table, its columns and the lineage that loads it (in the Bronze copy's file).
- `operational/<system>/`: the copy, member and process groups of ingestion ("operational" means ingestion here,
  not the Silver model).

## Steps

1. Read `README.md` and `_connections.rows`, then only the tables the task needs.
2. To register a table, add its file in its connection's folder, shaped like the files next to it: a first line
   naming it, the table's line, one line per column. Its Bronze copy and the lineage to it go in the Bronze table's
   file. Take names, types and definitions from what the person gives you (DDL, a spec in the working folder), never
   from a guess.
3. Describe tables and columns in business terms, and keep a description that is there unless asked to change it.
4. Push, check and apply as the `atlas` skill says, with kind `metadata` in every tool. A push built on an older
   metadata version is refused: pull again and redo the changes on top.

## Finding tables for a project's scope

Pull the metadata of the tenant and of its data lake tenant (`list_tenants` shows both), read the `_tables.rows`
files, and suggest the tables with why. A project's scope is its `scope.jsonl` (the `atlas-steps` skill): one line
per table, named by tenant, system, connection, schema and name, from the folder the table sits in.

## Ask the person when

- A table's system, connection or zone is unclear.
- A change touches tables that other projects use: say which.
