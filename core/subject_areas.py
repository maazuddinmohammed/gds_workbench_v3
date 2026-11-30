"""Subject areas: the AI groups the scope tables into business areas (design/workflows/subject-areas.md).

One one shot call for the whole scope, without samples. An area the AI gives back carries its complete table list:
a saved table missing from it is switched off, unless locked. Areas it leaves out stay as they are.

`run_order` suggests the order to run the Silver and Gold models in, area by area.
"""

from psycopg.rows import dict_row

from core import blocks, prompts
from core.access import READ, require
from core.enrichment import label
from core.parts import PARTS
from core.problems import NotFound
from core.relationships import saved_links
from core.runs import Step, run_005

SCOPE_FIELDS = ("object_schema", "object_name", "system_code", "object_definition", "object_grain", "row_count",
                "column_count", "subject_area_names")
WHOLE_SCOPE = "the whole scope"


def run_order(conn, principal_id, project_id, via_mcp=False):
    """The active areas' names in the order suggested for the Silver and Gold Runs (Nov 30, Maaz). An area comes
    after the areas its tables point at with a foreign key, because a Run links to the entities already built; when
    areas point at each other, the one the others point at most goes first. Areas that could go at the same point go
    most pointed-at first, then by name. A suggestion only: any area may be run at any time."""
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute("SELECT tenant_id FROM project.project WHERE project_id = %s AND is_active", (project_id,))
        project = cur.fetchone()
        if project is None:
            raise NotFound("ACCESS-001", "Project not found.")
        require(conn, principal_id, project["tenant_id"], READ, project_id=project_id, via_mcp=via_mcp)
        areas = {a["subject_area_name"]: {label(t).lower() for t in a["tables"] if t["is_active"]}
                 for a in _saved(cur, project_id).values() if a["is_active"]}
        links = [(f"{x['from_object_schema']}.{x['from_object_name']}".lower(),
                  f"{x['to_object_schema']}.{x['to_object_name']}".lower())
                 for x in saved_links(cur, project_id) if x["is_active"] and x["relationship_kind"] == "foreign_key"]
    parents = {a: {b for b in areas if b != a and any(f in areas[a] and t in areas[b] - areas[a] for f, t in links)}
               for a in areas}

    def pointed_at(a, among):  # links into the area from the tables of the other areas among these
        return sum(1 for f, t in links if t in areas[a] and f not in areas[a] and any(f in areas[b] for b in among))

    order, left = [], set(areas)
    while left:
        ready = [a for a in left if not parents[a] & left] or [max(sorted(left), key=lambda a: pointed_at(a, left))]
        ready.sort(key=lambda a: (-pointed_at(a, left), a.lower()))
        order += ready
        left -= set(ready)
    return order


def items(cur, project_id, request):
    run_005(not blocks.scope_tables(cur, project_id) and "The project has no active tables in scope.")
    return [WHOLE_SCOPE]


def _saved(cur, project_id):
    cur.execute(PARTS["subject_area"].read, {"project_id": project_id})
    areas = {a["subject_area_name"].lower(): a | {"tables": []} for a in cur.fetchall()}
    cur.execute(PARTS["subject_area_table"].read, {"project_id": project_id})
    for row in cur.fetchall():
        areas[row["subject_area_name"].lower()]["tables"].append(row)
    return areas


def prepare(cur, run, _items):
    project_id = run["project_id"]
    scope = blocks.scope_tables(cur, project_id)
    areas = _saved(cur, project_id)
    in_area = {}
    for area in areas.values():
        for t in area["tables"]:
            if area["is_active"] and t["is_active"]:
                in_area.setdefault(f"{t['object_schema']}.{t['object_name']}", []).append(area["subject_area_name"])
    rows = [t | {"subject_area_names": in_area.get(label(t), [])} for t in scope]
    pairs = {}
    for link in saved_links(cur, project_id):
        if link["is_active"] and link["relationship_kind"] != "same_code_list":
            key = (link["from_object_schema"], link["from_object_name"], link["to_object_schema"], link["to_object_name"])
            pairs.setdefault(key, []).append(
                f"{link['from_attribute_name']}->{link['to_attribute_name']} ({link['relationship_kind']})")
    links = [{"from_object_schema": k[0], "from_object_name": k[1], "to_object_schema": k[2], "to_object_name": k[3],
              "links": v} for k, v in sorted(pairs.items())]
    existing = [{"subject_area_name": a["subject_area_name"], "subject_area_definition": a["subject_area_definition"],
                 "is_locked": a["is_locked"], "is_active": a["is_active"],
                 "tables": [{"object_schema": t["object_schema"], "object_name": t["object_name"]}
                            for t in a["tables"] if t["is_active"]],
                 "locked_out_tables": [{"object_schema": t["object_schema"], "object_name": t["object_name"]}
                                       for t in a["tables"] if not t["is_active"]]}
                for a in areas.values()]
    cur.execute("SELECT subject_area_target_column_count FROM project.project_config WHERE project_id = %s",
                (project_id,))
    target = (cur.fetchone() or {}).get("subject_area_target_column_count") or 800
    run["areas"], run["scope"] = areas, {label(t).lower(): t for t in scope}
    systems = [t["system_code"] for t in scope]
    return {WHOLE_SCOPE: {
        "systems": blocks.systems(cur, project_id, systems),
        "context_records": prompts.context_records(cur, project_id, "subject_area", systems),
        "scope_tables": blocks.rows(rows, SCOPE_FIELDS),
        "subject_area_target_column_count": str(target),
        "table_relationships": blocks.rows(links, ("from_object_schema", "from_object_name", "to_object_schema",
                                                   "to_object_name", "links")),
        "existing_subject_areas": blocks.as_json(existing) if existing else blocks.NONE,
    }}, []


def records(cur, run, _name, answer):
    areas, scope = run["areas"], run["scope"]
    found_areas, found_tables, notes = [], [], []
    for given in answer["subject_areas"]:
        name = given["subject_area_name"].strip()
        saved = areas.get(name.lower())
        if saved and saved["is_locked"]:
            notes.append(f"{name} is locked, left out (RUN-007).")
            continue
        area = {"subject_area_name": saved["subject_area_name"] if saved else name}
        changed = {f: given[f] for f in ("subject_area_definition", "is_active") if not saved or saved[f] != given[f]}
        if changed:
            found_areas.append(area | changed)
        if not given["is_active"]:
            continue
        listed = {f"{t['object_schema']}.{t['object_name']}".lower(): t for t in given["tables"]}
        old = {f"{t['object_schema']}.{t['object_name']}".lower(): t for t in (saved["tables"] if saved else [])}
        for key, t in listed.items():
            table = scope.get(key)
            names = {"object_schema": table["object_schema"], "object_name": table["object_name"]} if table else \
                {"object_schema": t["object_schema"], "object_name": t["object_name"]}
            if key in old and not old[key]["is_active"]:
                notes.append(f"{key} was taken out of {name} by a person, left out.")
            elif key not in old:
                found_tables.append(area | names | {"is_active": True})
        for key, t in old.items():  # an area's list is complete: a saved table missing from it is switched off
            if key not in listed and t["is_active"] and not t["is_locked"]:
                found_tables.append(area | {"object_schema": t["object_schema"], "object_name": t["object_name"],
                                            "is_active": False})
    documents = {"subject_area": found_areas, "subject_area_table": found_tables}
    return {k: v for k, v in documents.items() if v}, notes


STEP = Step(
    workflow="subject_area",
    title="Subject areas",
    inputs=("systems", "context_records", "scope_tables", "subject_area_target_column_count", "table_relationships",
            "existing_subject_areas"),
    answer={"name": "subject_areas", "schema": {
        "type": "object", "additionalProperties": False, "required": ["subject_areas"],
        "properties": {"subject_areas": {"type": "array", "items": {
            "type": "object", "additionalProperties": False,
            "required": ["subject_area_name", "subject_area_definition", "tables", "is_active"],
            "properties": {
                "subject_area_name": {"type": "string"},
                "subject_area_definition": {"type": "string",
                                            "description": "the area's boundary: what is in it and what is not"},
                "tables": {"type": "array", "description": "the area's complete list of tables", "items": {
                    "type": "object", "additionalProperties": False, "required": ["object_schema", "object_name"],
                    "properties": {"object_schema": {"type": "string"}, "object_name": {"type": "string"}}}},
                "is_active": {"type": "boolean", "description": "false only to switch a saved area off"}}}}}}},
    items=items,
    prepare=prepare,
    records=records,
)

