"""The mapping workbook: one source system's Silver or Gold mappings as an Excel file, one sheet per mapping, in v2's
layout (design/shared/mapping-workbook.md). Each sheet is the mapping's fields, then one row per attribute with its
line. The import reads the same file back.
"""

from core import change_sets, workbook
from core.models import GOLD, SILVER, low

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
KEY_LINE = "Filled by Python"  # the surrogate key has no line: the load fills it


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
