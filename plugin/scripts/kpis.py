"""Atlas evaluation, the counting. Writes Atlas's scope, relationships and model stage as facts from a run's snapshot,
compares them, and the mapping and code facts the agent wrote, with the reference's facts, and writes `results/`,
ending with `results/report.md`. The facts and the folders are in `skills/atlas-evaluation/facts.md`.

    python3 kpis.py <run folder>

Only the Python standard library. It never reads code, so the same facts always give the same numbers.
"""

import csv
import json
import sys
from pathlib import Path

STAGES = ["model", "mapping", "code"]
KPIS = {  # each KPI's name and the stages it is counted at, in the order of the report
    "relationship_recall": ("Relationship Recall", ["relationships", *STAGES]),
    "table_coverage": ("Table Coverage", STAGES),
    "column_coverage": ("Column Coverage", STAGES),
    "calculated_column_completeness": ("Calculated Column Completeness", STAGES),
    "natural_key_match": ("Natural Key Match", ["model"]),
    "fact_or_dimension_match": ("Fact or Dimension Match", ["model"]),
}
ZONES = {"operational": "Silver", "dimensional": "Gold"}
STEPS = {"model": "model", "mapping": "mapping", "code": "load SQL"}
TABLE = ["schema_name", "table_name"]
COLUMN = TABLE + ["column_name"]
OTHER = ["other_schema_name", "other_table_name", "other_column_name"]
FILES = ["entity_sources", "attribute_sources", "joins", "natural_keys", "calculated_columns", "entity_types"]
COLUMNS = {  # the model-stage lists the script writes, without their last column, `file`
    "operational": {
        "entity_sources": TABLE + ["is_driving", "entity_name"],
        "attribute_sources": COLUMN + ["entity_name", "attribute_name"],
        "joins": COLUMN + OTHER + ["entity_name"],
        "natural_keys": ["entity_name", "attribute_name"]},
    "dimensional": {
        "entity_sources": ["silver_entity_name", "is_driving", "entity_name"],
        "attribute_sources": ["silver_entity_name", "silver_attribute_name", "entity_name", "attribute_name"],
        "joins": ["silver_entity_name", "silver_attribute_name", "other_silver_entity_name",
                  "other_silver_attribute_name", "entity_name"],
        "natural_keys": ["entity_name", "attribute_name"],
        "entity_types": ["entity_name", "entity_type"]}}
PARTS = {  # the folder of a model in the snapshot, and the fields that name a source and a column of it
    "operational": ("silver", ["object_schema", "object_name"], ["object_schema", "object_name", "attribute_name"]),
    "dimensional": ("gold", ["operational_entity_name"], ["operational_entity_name", "operational_attribute_name"])}


def read(path):
    """The rows of a CSV file, each value trimmed and in lower case (an expression keeps its case: it is only shown).
    A missing file has no rows."""
    if not path.exists():
        return []
    with path.open(newline="") as f:
        return [{k: (v or "").strip() if k == "expression" else (v or "").strip().lower() for k, v in row.items()}
                for row in csv.DictReader(f)]


def write(path, columns, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="") as f:
        out = csv.writer(f)
        out.writerow(columns)
        out.writerows(rows)


def load(folder):
    """Every fact list of one folder, by name."""
    return {name: read(folder / f"{name}.csv") for name in FILES}


def flag(value):
    return "true" if value else "false"


def table(row, prefix=""):
    return row[f"{prefix}schema_name"], row[f"{prefix}table_name"]


def column(row, prefix=""):
    return (*table(row, prefix), row[f"{prefix}column_name"])


def listed(columns):
    return " + ".join(".".join(c) for c in sorted(columns))


# --- Atlas's facts from the snapshot -------------------------------------------------------------------------------

def jsonl(path):
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


def active(records, part):
    return [r for r in records if r.get("part") == part and r["is_active"]]


def of_active_attributes(records, part, model):
    """The active rows of a part whose attribute is active too: a switched-off attribute's sources and links do not
    count."""
    names = {a[f"{model}_attribute_name"] for a in active(records, f"{model}_attribute")}
    return [r for r in active(records, part) if r[f"{model}_attribute_name"] in names]


def atlas_model(snapshot, model):
    """Atlas's Silver or Gold model as facts. A Silver source is a Bronze table and its columns are Bronze columns; a
    Gold source is a Silver entity and its columns are Silver attributes. A link joins the columns of its attribute to
    the driving sources of the parent, and an entity joins each other source to its driving sources. The model does not
    hold the column at the other end, so it is left empty; a link attribute with no column stands for the entity's
    driving sources."""
    folder, source, feed = PARTS[model]
    facts, driving, links = {name: [] for name in COLUMNS[model]}, {}, []
    for path in sorted(snapshot.glob(f"{folder}/*/*/entity.jsonl")):
        records, file = jsonl(path), path.relative_to(snapshot).as_posix()
        head = active(records, f"{model}_entity")
        if not head:
            continue
        name = records[0][f"{model}_entity_name"]
        sources = active(records, f"{model}_entity_source")
        driving[name] = [tuple(s[k] for k in source) for s in sources if s["is_driving_source"]]
        others = [tuple(s[k] for k in source) for s in sources if not s["is_driving_source"]]
        facts["entity_sources"] += [(*(s[k] for k in source), flag(s["is_driving_source"]), name, file)
                                    for s in sources]
        feeds = {}
        for s in of_active_attributes(records, f"{model}_attribute_source", model):
            feeds.setdefault(s[f"{model}_attribute_name"], []).append(tuple(s[k] for k in feed))
        facts["attribute_sources"] += [(*c, name, a, file) for a, cs in feeds.items() for c in cs]
        facts["natural_keys"] += [(name, a[f"{model}_attribute_name"], file)
                                  for a in active(records, f"{model}_attribute") if a["is_natural_key"]]
        facts["joins"] += [(*d, "", *o, "", name, file) for d in driving[name] for o in others]
        links += [(feeds.get(link[f"{model}_attribute_name"]) or [(*d, "") for d in driving[name]],
                   link[f"parent_{model}_entity_name"], name, file)
                  for link in of_active_attributes(records, f"{model}_link", model)]
        if model == "dimensional":
            facts["entity_types"].append((name, head[0]["dimensional_entity_type"], file))
    facts["joins"] += [(*c, *p, "", name, file) for columns, parent, name, file in links
                       for c in columns for p in driving.get(parent, [])]
    return facts


def atlas_facts(snapshot, facts):
    """Atlas's scope, relationships and model stage, written as facts from the snapshot's records."""
    write(facts / "scope.csv", TABLE + ["file"], sorted(
        {(r["object_schema"], r["object_name"], "scope.jsonl")
         for r in jsonl(snapshot / "scope.jsonl") if r["is_active"]}))
    write(facts / "relationships.csv", COLUMN + OTHER + ["file"], sorted(
        {(r["from_object_schema"], r["from_object_name"], r["from_attribute_name"],
          r["to_object_schema"], r["to_object_name"], r["to_attribute_name"], "relationships.jsonl")
         for r in jsonl(snapshot / "relationships.jsonl") if r["is_active"]}))
    for model in ZONES:
        for name, rows in atlas_model(snapshot, model).items():
            write(facts / model / "model" / f"{name}.csv", COLUMNS[model][name] + ["file"], sorted(set(rows)))


# --- One side's model in Bronze terms ------------------------------------------------------------------------------

def bronze(tables, columns, joins, facts):
    """One side's model at one stage in Bronze terms: `tables` holds each entity's driving tables, `columns` each
    attribute's Bronze columns, and `joins` pairs of join ends, each (schema, table, column)."""
    keys = {}
    for r in facts["natural_keys"]:
        keys.setdefault(r["entity_name"], set()).update(columns.get((r["entity_name"], r["attribute_name"]), ()))
    return {"tables_of": tables, "columns_of": columns, "joins": joins,
            "tables": set().union(*tables.values()), "columns": set().union(*columns.values()),
            "keys": {entity: frozenset(key) for entity, key in keys.items()},
            "calculations": {(r["entity_name"], r["attribute_name"]): (
                columns.get((r["entity_name"], r["attribute_name"]), set()), r["expression"])
                for r in facts["calculated_columns"]},
            "types": {(*t, r["entity_type"]) for r in facts["entity_types"] for t in tables.get(r["entity_name"], ())}}


def silver(facts):
    """Silver facts are in Bronze terms already."""
    tables, columns = {}, {}
    for r in facts["entity_sources"]:
        if r["is_driving"] == "true":
            tables.setdefault(r["entity_name"], set()).add(table(r))
    for r in facts["attribute_sources"]:
        columns.setdefault((r["entity_name"], r["attribute_name"]), set()).add(column(r))
    return bronze(tables, columns, [(column(r), column(r, "other_")) for r in facts["joins"]], facts)


def gold(facts, below):
    """Gold facts, in Silver terms, followed down to Bronze through the same side's Silver model `below`. A join end
    with no Bronze column, such as a surrogate key, stands for its Silver entity's driving tables."""
    def ends(entity, attribute):
        return below["columns_of"].get((entity, attribute)) or {(*t, "") for t in below["tables_of"].get(entity, ())}
    tables, columns = {}, {}
    for r in facts["entity_sources"]:
        if r["is_driving"] == "true":
            tables.setdefault(r["entity_name"], set()).update(below["tables_of"].get(r["silver_entity_name"], ()))
    for r in facts["attribute_sources"]:
        columns.setdefault((r["entity_name"], r["attribute_name"]), set()).update(
            below["columns_of"].get((r["silver_entity_name"], r["silver_attribute_name"]), ()))
    joins = [(a, b) for r in facts["joins"] for a in ends(r["silver_entity_name"], r["silver_attribute_name"])
             for b in ends(r["other_silver_entity_name"], r["other_silver_attribute_name"])]
    return bronze(tables, columns, joins, facts)


# --- The KPIs: each gives (columns, rows), one row for each reference item and a found_ column for each stage -------

def found(kpi):
    return [f"found_{stage}" for stage in KPIS[kpi][1]]


def scope(ref, atlas):
    """Every table in either scope, and the tables in both, which are the only ones scored."""
    ref_tables, atlas_tables = {table(r) for r in ref}, {table(r) for r in atlas}
    rows = [(*t, flag(t in ref_tables), flag(t in atlas_tables)) for t in sorted(ref_tables | atlas_tables)]
    return rows, ref_tables & atlas_tables


def meets(end, other):
    """Two join ends meet when they name the same table and, where both name a column, the same column."""
    return end[:2] == other[:2] and (not end[2] or not other[2] or end[2] == other[2])


def joined(a, b, joins):
    return any(meets(a, x) and meets(b, y) or meets(a, y) and meets(b, x) for x, y in joins)


def relationship_recall(ref, atlas, scored):
    """Each reference join between two scored tables, its ends in order so A = B and B = A are one row, and whether
    Atlas joins the same two tables on the same columns at each stage."""
    counted = sorted({tuple(sorted(j)) for j in ref["joins"] if j[0][:2] in scored and j[1][:2] in scored})
    stages = KPIS["relationship_recall"][1]
    return COLUMN + OTHER + found("relationship_recall"), [
        (*a, *b, *(flag(joined(a, b, atlas[s]["joins"])) for s in stages)) for a, b in counted]


def table_coverage(ref, atlas, scored):
    """Each scored table a reference entity takes its rows from, and whether an Atlas entity takes its rows from it."""
    return TABLE + found("table_coverage"), [
        (*t, *(flag(t in atlas[s]["tables"]) for s in STAGES)) for t in sorted(ref["tables"] & scored)]


def column_coverage(ref, atlas, scored):
    """Each Bronze column of a scored table that feeds a reference attribute, and whether any Atlas attribute uses it,
    in any entity."""
    return COLUMN + found("column_coverage"), [
        (*c, *(flag(c in atlas[s]["columns"]) for s in STAGES)) for c in sorted(ref["columns"]) if c[:2] in scored]


def calculated_column_completeness(ref, atlas, scored):
    """Each reference calculated column whose Bronze inputs are all in scored tables, and whether Atlas has every input
    at each stage. How Atlas would compute it is not judged."""
    rows = [(entity, attribute, listed(inputs), expression, *(flag(inputs <= atlas[s]["columns"]) for s in STAGES))
            for (entity, attribute), (inputs, expression) in sorted(ref["calculations"].items())
            if inputs and all(c[:2] in scored for c in inputs)]
    return ["entity_name", "attribute_name", "inputs", "expression"] + found("calculated_column_completeness"), rows


def natural_key_match(ref, atlas, scored):
    """Each reference natural key, as the Bronze columns it comes from, and whether an Atlas entity has exactly that
    key."""
    keys = set(atlas["model"]["keys"].values())
    return ["entity_name", "key_columns"] + found("natural_key_match"), [
        (entity, listed(key), flag(key in keys)) for entity, key in sorted(ref["keys"].items())
        if key and all(c[:2] in scored for c in key)]


def fact_or_dimension_match(ref, atlas, scored):
    """Each scored table a reference Gold entity takes its rows from, with the entity's kind, and whether an Atlas
    Gold entity of the same kind takes its rows from it."""
    return TABLE + ["entity_type"] + found("fact_or_dimension_match"), [
        (*k, flag(k in atlas["model"]["types"])) for k in sorted(ref["types"]) if k[:2] in scored]


def totals(kpi, columns, rows):
    """One row for each stage of a KPI: found, counted and percent."""
    out = []
    for i, name in enumerate(columns):
        if name.startswith("found_"):
            hits = sum(r[i] == "true" for r in rows)
            out.append((kpi, name[len("found_"):], hits, len(rows), f"{100 * hits / len(rows):.1f}" if rows else ""))
    return out


# --- The report ----------------------------------------------------------------------------------------------------

def report(gds, reference, notes, scope_rows, summary):
    """One page: the reference, the tables scored and left out, one table for each model, and the three biggest
    losses."""
    scored = sum(r[2] == r[3] == "true" for r in scope_rows)
    only_ref = sum(r[3] == "false" for r in scope_rows)
    only_atlas = sum(r[2] == "false" for r in scope_rows)
    lines = [f"# {gds['project_name']} ({gds['tenant_code']}): Atlas compared with the reference", "",
             f"Reference `{reference}`, snapshot version {gds['project_version']} of {gds['snapshot_id'][:10]}.", "",
             f"Tables scored: {scored}, the ones in both. Left out: {only_ref} only in the reference and {only_atlas} "
             "only in Atlas (`scope.csv`).", "",
             f"Notes on how the reference code was read: {notes}, in the reference's `notes.md`.", ""]
    losses = []
    for model in dict.fromkeys(r[0] for r in summary):
        lines += [f"## {model.capitalize()} ({ZONES[model]})", "",
                  "| KPI | Relationships | Model | Mapping | Code |", "|---|---|---|---|---|"]
        for kpi, (name, _) in KPIS.items():
            stages = {r[2]: r[3:5] for r in summary if r[:2] == (model, kpi)}
            if not stages:
                continue
            cells, before = [], None
            for stage in ["relationships", *STAGES]:
                hits, counted = stages.get(stage, (0, None))
                if counted is None:
                    cells.append("")
                elif counted == 0:
                    cells.append("n/a")
                else:
                    now = 100 * hits / counted
                    cells.append(f"{whole(now)}%" + (f" ({hits}/{counted})" if before is None else ""))
                    losses.append(((100 if before is None else before) - now, model, name, stage, before, now))
                    before = now
            lines.append(f"| {name} | " + " | ".join(cells) + " |")
        if model == "dimensional":
            lines += ["", "Gold is followed down through Silver, so what Silver misses shows here too: "
                          "fix Silver first."]
        lines.append("")
    biggest = [loss[1:] for loss in sorted(losses, key=lambda loss: -loss[0]) if loss[0] > 0][:3]
    lines += ["## Where to look", "", *([where(*loss) for loss in biggest] or ["Nothing drops: every KPI is at 100%."]),
              "", "Each KPI's file in `results/` lists what Atlas missed."]
    return "\n".join(lines) + "\n"


def whole(number):
    return int(number + 0.5)


def where(model, name, stage, before, now):
    """One line of "Where to look": the KPI, how far it falls at which stage, and the Atlas step to look at."""
    kpi = f"{model.capitalize()} {name}"
    if stage == "relationships":
        return f"- {kpi} is {whole(now)}%: look at the relationships step."
    step = f"the {ZONES[model]} {STEPS[stage]} step"
    if before is None:
        return f"- {kpi} is {whole(now)}% at the {stage} stage: look at {step}."
    return f"- {kpi} drops from {whole(before)}% to {whole(now)}% at the {stage} stage: look at {step}."


def main(run_folder):
    run = json.loads((run_folder / "run.json").read_text())
    reference, snapshot, facts, results = (Path(run["reference"]), run_folder / "snapshot", run_folder / "facts",
                                           run_folder / "results")
    atlas_facts(snapshot, facts)
    ref = reference / "facts"
    scope_rows, scored = scope(read(ref / "scope.csv"), read(facts / "scope.csv"))
    write(results / "scope.csv", TABLE + ["in_reference", "in_atlas"], scope_rows)
    relationships = {"joins": [(column(r), column(r, "other_")) for r in read(facts / "relationships.csv")]}
    ref_silver = silver(load(ref / "operational"))
    atlas_silver = {s: silver(load(facts / "operational" / s)) for s in STAGES}
    sides = {"operational": (ref_silver, atlas_silver),
             "dimensional": (gold(load(ref / "dimensional"), ref_silver),
                             {s: gold(load(facts / "dimensional" / s), atlas_silver["model"]) for s in STAGES})}
    summary = []
    for model in [m for m in ZONES if m in run["compare"]]:
        ref_view, atlas = sides[model][0], {"relationships": relationships, **sides[model][1]}
        kpis = {"relationship_recall": relationship_recall(ref_view, atlas, scored),
                "table_coverage": table_coverage(ref_view, atlas, scored),
                "column_coverage": column_coverage(ref_view, atlas, scored),
                "calculated_column_completeness": calculated_column_completeness(ref_view, atlas, scored)}
        if (ref / model / "natural_keys.csv").exists():
            kpis["natural_key_match"] = natural_key_match(ref_view, atlas, scored)
        if model == "dimensional":
            kpis["fact_or_dimension_match"] = fact_or_dimension_match(ref_view, atlas, scored)
        for kpi, (columns, rows) in kpis.items():
            write(results / model / f"{kpi}.csv", columns, rows)
            summary += [(model, *t) for t in totals(kpi, columns, rows)]
    write(results / "kpis.csv", ["model", "kpi", "stage", "found", "counted", "percent"], summary)
    gds = json.loads((snapshot / "gds.json").read_text())
    notes = sum(line.startswith("## ") for line in (reference / "notes.md").read_text().splitlines())
    (results / "report.md").write_text(report(gds, reference.name, notes, scope_rows, summary))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
