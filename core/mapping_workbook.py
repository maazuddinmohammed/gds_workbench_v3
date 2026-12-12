"""The mapping workbook: one source system's Silver or Gold mappings as an Excel file, one sheet per mapping, in v2's
layout (design/shared/mapping-workbook.md). Each sheet is the mapping's fields, then one row per attribute with its
line. The import reads the same file back into a draft that only updates saved mappings.
"""

from core import change_sets, workbook
from core.access import CHANGE, READ, require
from core.models import GOLD, SILVER, low
from core.problems import NotFound, Refused

LAYERS = {"Silver": SILVER, "Gold": GOLD}
FIELDS = ("ProjectName", "TenantName", "SystemCode", "TargetLayer", "TargetSchema", "TargetTableName", "DependencyOrder",
          "SourceTables", "FilterCriteria", "SampleQuery", "TransformationLogic")
COLUMNS = ("Index", "TargetColumn", "DataType", "NotNull", "IsNaturalKey", "IsSurrogateKey", "TransformationLogic")
WIDTHS = (22, 30, 14, 10, 13, 15, 70)
# How a table list item is named, by its kind: a table in scope, or a Silver or Gold entity.
KINDS = {"table": ("object_schema", "object_name"),
         "silver": ("operational_entity_schema_name", "operational_entity_name"),
         "gold": ("dimensional_entity_schema_name", "dimensional_entity_name")}
TABLES_NOTE = "One line per table: schema|name|alias|role|kind. Role: source, lookup or added. Kind: table, silver or gold."
ROLES = ("source", "lookup", "added")
KEY_LINE = "Filled by Python"  # the surrogate key has no line: the load fills it
READ_FIELDS = ("SystemCode", "TargetLayer", "TargetSchema", "TargetTableName", "SourceTables", "FilterCriteria",
               "SampleQuery", "TransformationLogic")  # what the import reads; the other cells are for the reader
READ_COLUMNS = ("TargetColumn", "TransformationLogic")


def file_name(project_name, layer, system_code):
    return f"{project_name}_{layer}_Mapping_{system_code}.xlsx"


def export(conn, principal_id, project_id, layer, system_code):
    """The project's active mappings of one layer (Silver or Gold) and one source system as a workbook: (file name,
    .xlsx bytes). Anyone who can read the project may export it (ACCESS-001)."""
    model = LAYERS[layer]
    m = model.m
    records = {part: change_sets.read_records(conn, principal_id, project_id, f"{m}_{part}")
               for part in ("entity", "attribute", "object_mapping", "attribute_mapping")}
    project_name, tenant_name = conn.execute(
        """SELECT p.project_name, t.tenant_name FROM project.project AS p JOIN core.tenant AS t USING (tenant_id)
            WHERE p.project_id = %s""", (project_id,)).fetchone()
    entities = {model.key(e): e for e in records["entity"]}
    lines = {model.key(line) + low(line[f"{m}_attribute_name"]): line[f"{m}_attribute_mapping_transformation"]
             for line in records["attribute_mapping"] if line["system_code"] == system_code and line["is_active"]}
    mappings = [x for x in records["object_mapping"] if x["system_code"] == system_code and x["is_active"]]
    if not mappings:
        raise ValueError(f"{system_code} has no active {layer} mapping to export.")
    order = lambda x: entities[model.key(x)][f"{m}_entity_dependency_order"]
    mappings.sort(key=lambda x: (order(x) is None, order(x) or 0, model.key(x)))
    sheets, taken = {}, set()
    for x in mappings:
        key = model.key(x)
        fields = [("ProjectName", project_name), ("TenantName", tenant_name), ("SystemCode", system_code),
                  ("TargetLayer", layer), ("TargetSchema", x[f"{m}_entity_schema_name"]),
                  ("TargetTableName", x[f"{m}_entity_name"]), ("DependencyOrder", order(x)),
                  ("SourceTables", source_tables(x[f"{m}_object_mapping_tables"]), TABLES_NOTE),
                  ("FilterCriteria", x[f"{m}_object_mapping_row_filter"]),
                  ("SampleQuery", x[f"{m}_object_mapping_sample_query"]),
                  ("TransformationLogic", x[f"{m}_object_mapping_transformation"])]
        attributes = sorted((a for a in records["attribute"] if model.key(a) == key and a["is_active"]),
                            key=lambda a: a[f"{m}_attribute_ordinal_position"])
        rows = [(a[f"{m}_attribute_ordinal_position"], a[f"{m}_attribute_name"], a[f"{m}_attribute_data_type"],
                 not a["is_nullable"], a["is_natural_key"], a["is_surrogate_key"],
                 KEY_LINE if a["is_surrogate_key"] else lines.get(key + low(a[f"{m}_attribute_name"])))
                for a in attributes]
        sheets[sheet_name(x[f"{m}_entity_name"], taken)] = (fields, COLUMNS, rows)
    return file_name(project_name, layer, system_code), workbook.write_documents(sheets, WIDTHS)


def source_tables(tables):
    """A mapping's table list as the SourceTables cell: one line per table, schema|name|alias|role|kind."""
    lines = []
    for t in tables or []:
        kind = next(k for k, (_, name) in KINDS.items() if name in t)
        schema, name = KINDS[kind]
        lines.append(f"{t[schema]}|{t[name]}|{t['alias']}|{t['role']}|{kind}")
    return "\n".join(lines) or None


def sheet_name(name, taken):
    """A sheet's name: the entity's name cut to Excel's 31 characters, numbered when another sheet has it (Excel
    ignores case)."""
    title, n = name[:31], 1
    while title.lower() in taken:
        n += 1
        title = f"{name[:30 - len(str(n))]}_{n}"
    taken.add(title.lower())
    return title


# --- Import: the workbook back into a project draft that only updates saved mappings --------------------------------

def check(conn, principal_id, project_id, layer, file_name, data):
    """What importing the workbook on the `layer` mapping page would do, saving nothing: each sheet with its rows and
    problems (IMPORT-004 and 006). A file not named for this project and layer is refused (IMPORT-005). Anyone who
    can read the project may check."""
    sheets, _, _ = _check(conn, principal_id, project_id, layer, file_name, data, READ)
    return {"sheets": sheets}


def draft(conn, principal_id, project_id, layer, file_name, data):
    """The workbook as a new draft from a file import, titled with the file's name; returns its id. Every sheet must
    be OK first (`check`). Each sheet gives its mapping's table list, filter, sample query and transformation, and
    each row its attribute's line; a blank cell empties a field or switches the line off. The key's row is skipped,
    since Python fills the key."""
    sheets, book, attributes = _check(conn, principal_id, project_id, layer, file_name, data, CHANGE)
    if any(sheet["problems"] for sheet in sheets):
        raise ValueError("Every sheet must be OK before the workbook moves to a draft. Check it again.")
    m = LAYERS[layer].m
    mappings, lines = [], []
    for fields, _, rows in book.values():
        owner = {f"{m}_entity_schema_name": fields["TargetSchema"], f"{m}_entity_name": fields["TargetTableName"],
                 "system_code": fields["SystemCode"]}
        mappings.append(owner | {f"{m}_object_mapping_tables": tables_of(fields["SourceTables"]),
                                 f"{m}_object_mapping_row_filter": fields["FilterCriteria"],
                                 f"{m}_object_mapping_sample_query": fields["SampleQuery"],
                                 f"{m}_object_mapping_transformation": fields["TransformationLogic"]})
        entity = low(fields["TargetSchema"], fields["TargetTableName"])
        for row in rows:
            if attributes[entity + low(row["TargetColumn"])]["is_surrogate_key"]:
                continue
            line = row["TransformationLogic"]
            lines.append(owner | {f"{m}_attribute_name": row["TargetColumn"], "is_active": bool(line)}
                         | ({f"{m}_attribute_mapping_transformation": line} if line else {}))
    documents = {f"{m}_object_mapping": mappings} | ({f"{m}_attribute_mapping": lines} if lines else {})
    return change_sets.make_draft(conn, principal_id, project_id, documents, f"Mapping import · {file_name}",
                                  source="file_import")


def _check(conn, principal_id, project_id, layer, file_name, data, permission):
    """([each sheet with its rows and problems], the workbook, the layer's active attributes by entity and name).
    Needs `permission` (READ to check, CHANGE to make the draft) before anything is read."""
    project = conn.execute("SELECT tenant_id, project_name FROM project.project WHERE project_id = %s AND is_active",
                           (project_id,)).fetchone()
    if project is None:
        raise NotFound("ACCESS-001", "Project not found.")
    require(conn, principal_id, project[0], permission, project_id=project_id)
    model = LAYERS[layer]
    m = model.m
    saved = {part: change_sets.read_records(conn, principal_id, project_id, f"{m}_{part}")
             for part in ("attribute", "object_mapping")}
    system = import_005(file_name, project[1], layer, {x["system_code"] for x in saved["object_mapping"]})
    mapped = {model.key(x) + low(x["system_code"]) for x in saved["object_mapping"]}
    attributes = {model.key(a) + low(a[f"{m}_attribute_name"]): a for a in saved["attribute"] if a["is_active"]}
    book = workbook.read_documents(data)
    sheets = []
    for name, (fields, headings, rows) in book.items():
        problems = [import_004(fields, headings)]
        if set(READ_FIELDS) <= set(fields) and set(READ_COLUMNS) <= set(headings):  # else checked no further
            problems.append(import_006(fields, rows, system, layer, mapped, attributes))
        sheets.append({"sheet": name, "rows": len(rows), "problems": [p for p in problems if p]})
    return sheets, book, attributes


def tables_of(cell):
    """The SourceTables cell as a mapping's table list: each line schema|name|alias|role|kind (`source_tables`)."""
    return [{"alias": alias, "role": role, KINDS[kind][0]: schema, KINDS[kind][1]: name}
            for schema, name, alias, role, kind in _lines(cell)]


def _lines(cell):
    """The SourceTables cell's lines, each split into its trimmed parts. Blank lines are left out."""
    return [[part.strip() for part in line.split("|")] for line in (cell or "").splitlines() if line.strip()]


def import_004(fields, headings):
    """IMPORT-004: a mapping sheet has what the import reads: its labels and grid headings, TargetLayer Silver or
    Gold, and each SourceTables line in five parts with a role and kind the import knows. A sheet missing a label or
    heading is checked no further."""
    found = [[label, "The label is missing."] for label in READ_FIELDS if label not in fields]
    found += [[heading, "The heading is missing."] for heading in READ_COLUMNS if heading not in headings]
    if not found:
        if fields["TargetLayer"] not in LAYERS:
            found.append(["TargetLayer", f"{fields['TargetLayer'] or '(blank)'}: it must be Silver or Gold."])
        for line in _lines(fields["SourceTables"]):
            text = "|".join(line)
            if len(line) != 5:
                found.append(["SourceTables", f"{text}: a line has five parts, schema|name|alias|role|kind."])
            elif line[3] not in ROLES:
                found.append(["SourceTables", f"{text}: the role must be source, lookup or added."])
            elif line[4] not in KINDS:
                found.append(["SourceTables", f"{text}: the kind must be table, silver or gold."])
    if found:
        return workbook.problem("IMPORT-004", f"{workbook.count(len(found), 'cell')} the import cannot read. A mapping "
                                "sheet keeps the export's labels, headings and table lines.", ["Cell", "Why"], found)
    return None


def import_005(name, project_name, layer, systems):
    """IMPORT-005: the file is named for this project and layer as the export names it, for a source system mapped
    here: <ProjectName>_<Layer>_Mapping_<SystemCode>.xlsx. Returns that system."""
    for system in systems:
        if name == file_name(project_name, layer, system):
            return system
    raise Refused("IMPORT-005", f"The file must be named {file_name(project_name, layer, '<SystemCode>')}, for a "
                                "source system mapped here, as the export names it. Take out any number your "
                                "browser added, such as \" (1)\".")


def import_006(fields, rows, system, layer, mapped, attributes):
    """IMPORT-006: an import only updates: the sheet is for the file's system and the page's layer, its mapping is
    saved, and each TargetColumn is an active attribute of its entity."""
    entity = low(fields["TargetSchema"], fields["TargetTableName"])
    name = f"{fields['TargetSchema']}.{fields['TargetTableName']}"
    found = []
    if fields["SystemCode"] != system:
        found.append(["SystemCode", f"{fields['SystemCode'] or '(blank)'}: the file is for {system}."])
    if fields["TargetLayer"] in LAYERS and fields["TargetLayer"] != layer:  # another value is IMPORT-004's
        found.append(["TargetLayer", f"{fields['TargetLayer']}: this is the {layer} mapping page."])
    if not found and entity + low(system) not in mapped:
        found.append(["TargetTableName", f"{name} has no {system} mapping. Add it on the page first, then export it."])
    if not found:
        found = [[row["TargetColumn"] or "(blank)", f"Not an attribute of {name}."] for row in rows
                 if entity + low(row["TargetColumn"]) not in attributes]
    if found:
        return workbook.problem("IMPORT-006", f"{workbook.count(len(found), 'cell')} the import cannot update. An "
                                "import changes saved mappings only; it never adds a mapping or an attribute.",
                                ["Cell", "Why"], found)
    return None
