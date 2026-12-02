# Validation checks

Checks run after a load, on the loaded table of one entity for one source system. Each is one SELECT that counts the
rows that break it, and passes at 0. A check earns its place only if it can fail when the load is wrong: write it
from the applied mapping and the source tables, never from the SQL, or it repeats the SQL's mistakes. A few checks
that catch real mistakes beat many that cannot fail. The checks: `rules/validation.md`.

## What to check

Go through the mapping and pick what could really go wrong:

| Category | The query counts | Write one when |
|---|---|---|
| `completeness` | rows of the batch the row filter keeps that are missing from the target (Gold: Silver rows) | always, one per mapping: a join or filter that drops rows is the most common mistake |
| `referential` | rows whose parent exists, found the way the mapping line says, but whose link is null or another key | a lookup could miss: a format to fix first (padding, trimming, case), another system's key, a date range |
| `transformation` | rows whose value differs from the mapping line worked out again from the source | a line does more than copy: a cast, a rule, a code turned into a value, a fallback; and one check for all copied columns together |
| `business_rule` | rows that break a rule in a `validation_requirement` context record | the person or the context gives a rule with an exact meaning |
| `reconciliation` (Gold) | a measure's total that differs from the Silver rows it came from | a fact has measures: a join that drops or doubles rows changes the total |

Severity is `blocking`, except a `business_rule`, which takes the severity its context record gives, or `warning`.

Never write:

- the framework's standard checks, which run anyway: natural key unique per system, required values filled, links
  holding a real parent key, the surrogate key;
- a check that repeats the SQL's own logic, or compares the target with itself (`WHERE t.A <> t.A`): it cannot fail;
- a check with a made-up threshold, or for an attribute with no mapping line, or for a rule with no exact meaning.
  Say what you did not check, and why, in the group's description, and ask the person for the rules you are missing.

## The SQL

- Read source tables as the load does: Silver's driving table filtered on `:batch_id`, the other Bronze tables joined
  on their batch column too; Silver and Gold tables whole, never by batch.
- Keep to this system's rows: `JOIN meta.system AS sys ON sys.SystemCode = '<code>'` and
  `t.SourceSystemID = sys.SystemID`. For a merged entity, match on the natural key only.
- Match target rows to source rows on the natural key, built the way its mapping line says.
- Compare with `IS DISTINCT FROM`, so a null on one side counts.
- Never count target rows the row filter leaves out of this batch: an earlier batch may have loaded them.
- When Gold keeps history, compare with the current row (`IsCurrent`, or the history columns), and look up a
  dimension row valid on the fact's date.
- Read only the loaded table, the mapping's tables and lookups, and `meta.system` (`VALIDATION-002`), with the names
  the SQL uses (`schema.name`).

An example, with made-up names: every Workday worker of the batch arrives in Silver Employee.

```sql
SELECT count(*) FROM (
  SELECT w.Worker_ID FROM workday_raw.worker AS w WHERE w.gds_batch_id = :batch_id
  EXCEPT
  SELECT e.WorkerID FROM people_int.Employee AS e
  JOIN meta.system AS sys ON sys.SystemCode = 'WORKDAY_HR' WHERE e.SourceSystemID = sys.SystemID
) AS missing
```

## The file

`<entity folder>/validation.jsonl`, after the line naming the entity: one `<m>_validation_group` line per system,
whose description says what the checks cover and what was not checked and why, and one `<m>_validation_check` line
per check, with its system, a short name, a description naming the mistake it would catch, the category, the
severity, the query, and the pass condition every counting check has:
`"validation_result_data_type": "integer", "validation_comparison_operator": "equal",
"validation_comparison_value_type": "literal", "validation_comparison_value": 0`.

When the SQL policy allows, run each new query once on a loaded batch (`loads-and-debugging.md`): a check that fails
on good data is a wrong check, and one that errors will never run.
