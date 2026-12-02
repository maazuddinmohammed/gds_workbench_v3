# Mapping and load SQL

A **mapping** says, for one entity and one source system, which tables the rows come from, how they join, which rows
to keep, and how each attribute is built: a document a developer could write the SQL from. The **load SQL** (code)
turns applied mappings into SQL. Silver mapping reads that system's Bronze tables; Gold mapping reads Silver
entities. The checks: `rules/mapping.md` and `rules/code.md`.

## The mapping file

`<entity folder>/mapping.jsonl`, after the line naming the entity:

- one `<m>_object_mapping` line per source system (`<m>` is `operational` or `dimensional`), with:
  - `<m>_object_mapping_tables`: every table or entity the mapping uses, each with an alias used once and a role:
    `[{"alias": "w", "role": "source", "object_schema": "workday_raw", "object_name": "worker"},
    {"alias": "jp", "role": "lookup", "operational_entity_schema_name": "people_int", "operational_entity_name": "JobProfile"}]`.
    In Silver: the entity's sources of this system (driving source first), then one `lookup` per link parent. In
    Gold: the Silver sources, then for each link its Silver parent (role `added`, giving the natural key) and the Gold
    parent (role `lookup`; names are `dimensional_entity_schema_name` and `dimensional_entity_name`). Every name must
    be an active scope table or entity.
  - `<m>_object_mapping_row_filter`: which source rows to keep, in words or SQL on the aliases
    (`w.is_deleted = false`), or null for all.
  - `<m>_object_mapping_sample_query`: the query from `FROM` on, with those aliases: `FROM <driving source> AS
    <alias>`, the other sources joined on their keys, then `LEFT JOIN meta.system AS sys ON sys.SystemCode =
    '<system code>'`, then each lookup. No SELECT list and no batch filter: the SQL step adds those.
  - `<m>_object_mapping_transformation`: how the kept rows become the entity's rows, in a sentence: "One row per
    Workday worker." For a merged entity: "Merged: rows from every system are combined by CountryCode."
- one `<m>_attribute_mapping` line per attribute and system, except the surrogate key, whose
  `<m>_attribute_mapping_transformation` says how it is built. A pull gives an empty line for each attribute not
  mapped yet: fill it.

## Writing the lines

- Name each source column as `alias.column`, and every format the SQL needs, in words, SQL or both: "w.Hire_Date, as
  is.", "Trim, then upper case: UPPER(TRIM(a.code)).", "CAST(c.amount AS DECIMAL(16,2))."
- Follow each attribute's sources and notes in the model: they are what the model decided. A mapping that needs
  another source means the model needs it first.
- Compare formats before you join or look up: the samples of both columns show whether a value needs trimming,
  padding or a cast before it matches (`0000012345` against `12345`).
- An attribute this system has no source for: "Null: this system has no source for it."
- When a line's meaning is unknown (which code means "closed", which of two columns is current), do not guess: leave
  the line empty, and ask the person. `MAPPING-003` warns about it until it is filled.

**A Silver lookup** finds the parent by its natural key, built from this system's column the way the parent's natural
key note says, and takes its surrogate key, or null when not found. A parent kept per system also matches
`SourceSystemID = sys.SystemID`; a merged parent matches on the natural key only.

```
LEFT JOIN meta.system AS sys ON sys.SystemCode = 'WORKDAY_HR'
LEFT JOIN people_int.JobProfile AS jp ON jp.SourceJobProfileID = p.Job_Profile_ID AND jp.SourceSystemID = sys.SystemID
-- JobProfileID: look up JobProfile by p.Job_Profile_ID in this system, and take jp.JobProfileID.
```

**A Gold lookup** starts from the Silver link: join the Silver parent on it, then find the Gold parent by the Silver
parent's natural key. When the Gold parent keeps history, take the row valid on the fact's date, with the history
columns of the audit columns (here `EffectiveStartDate` and `EffectiveEndDate`).

```
LEFT JOIN sales_int.Customer AS c ON c.CustomerID = so.CustomerID
LEFT JOIN sales.DimCustomer AS dc ON dc.CustomerNumber = c.CustomerNumber AND dc.SourceSystemID = sys.SystemID
    AND so.OrderDate >= dc.EffectiveStartDate AND (dc.EffectiveEndDate IS NULL OR so.OrderDate < dc.EffectiveEndDate)
-- CustomerKey: the order's customer so.CustomerID: find DimCustomer by c.CustomerNumber, and take dc.CustomerKey.
```

**Several driving sources** (Gold current rows and their history) are a union, never a join: one sample query branch
per driving source, each next one after `UNION ALL` as `SELECT * FROM <its driving source>` with the same joins, and
each line names its source in every branch: "Current rows: e.HireDate. Past versions: eh.HireDate."

## The load SQL

1. After the mapping is applied, pull again. Each entity folder with an applied mapping then has `code-starter.txt`:
   the SQL laid out from every field of its mappings, one temporary view per system, the column list in load order
   with each type as a comment, the joins, the row filter and the batch filter. Its first line names the file to
   save.
2. Turn each `[bracketed]` mapping text into SQL, and save the file in the entity folder under that name. Change
   nothing else the starter fixes: the views, their names, the column list and its order, the aliases.
3. Fixed rules:
   - `SourceSystemID` is the last column: `sys.SystemID AS SourceSystemID`.
   - Silver: the driving table is filtered on `:batch_id`; every other Bronze table with a batch column is joined on
     it too (`AND p.gds_batch_id = w.gds_batch_id`). Silver and Gold tables are joined on keys only, never on a batch.
   - Gold reads Silver whole and keeps this system's rows by `SourceSystemID`. For `UNION ALL SELECT *` branches,
     write the same column list in place of each `*`, and the row filter in every branch.
   - A lookup is a `LEFT JOIN`, so a row with no parent still arrives, with a null key.
   - A CAST only where the mapping line asks for one.
   - A column you cannot write from its line becomes `CAST(NULL AS <type>) AS <name> -- NOT MAPPED: <reason>`, and
     say so. A column you can write never gets one.
   - Only temporary views and one final SELECT, nothing that writes (`CODE-002`).
   - Leave out the starter's `--` comments except `-- NOT MAPPED`; add one only where the SQL is hard to follow.
4. When a mapping changes later, pull after its apply and update the `.sql` to the new starter, keeping hand changes
   that still fit.

Before you push SQL, test it on the data when the SQL policy allows (`loads-and-debugging.md`).
