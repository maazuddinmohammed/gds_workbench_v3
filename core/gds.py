"""GDS workbooks: the catalog in the Excel format of the old GDS framework (the doc "GDS export and import: column
mapping"), so a tenant onboarded in Atlas can still be loaded into GDS.

GDS's loader notebook finds each sheet by its name and each column by its heading. It names a tenant and a reference
row by their names, never by a code. Each sheet is a MERGE that overwrites every column it reads and fails without
one, so a sheet carries every column the loader reads; those Atlas does not keep are left blank.

An import reads the Tables and Operational sheets of a GDS workbook into a metadata draft (design/shared/gds-workbook.md).
"""

from core import change_sets, workbook
from core.access import CHANGE, READ, require
from core.parts import lineage_joins

# Reference lists by GDS sheet: <Sheet>Name, <Sheet>Description and IsActive, as Atlas keeps them for every tenant.
REFERENCE = {
    "ChunkType": "chunk_type", "ConnectionParameter": "connection_parameter", "ConnectionType": "connection_type",
    "DataOperation": "data_operation", "Environment": "environment", "FileType": "file_type",
    "LocationType": "location_type", "ObjectType": "object_type", "ProcessType": "process_type",
    "SystemNotebook": "system_notebook", "SystemType": "system_type", "Zone": "zone",
}


def _reference(sheet, table):
    columns = [f'{table}_name AS "{sheet}Name"', f'{table}_description AS "{sheet}Description"']
    if table == "connection_parameter":
        columns.append('is_key_vault AS "IsKeyVault"')
    if table != "object_type":  # GDS keeps no IsActive for object types
        columns.append('is_active AS "IsActive"')
    return f"SELECT {', '.join(columns)} FROM reference.{table} ORDER BY 1"


def _table(alias, prefix=""):
    """A table's names as GDS writes them, from `lineage_joins(alias, ...)`: its connection's tenant by name, system,
    connection, schema and name, each heading with `prefix`."""
    return (f'{alias}t.tenant_name AS "{prefix}TenantName", {alias}s.system_code AS "{prefix}SystemCode", '
            f'{alias}c.connection_code AS "{prefix}ConnectionCode", {alias}o.object_schema AS "{prefix}ObjectSchema", '
            f'{alias}o.object_name AS "{prefix}ObjectName"')


# The tenant's own rows; %(t)s is the tenant. Loading these into GDS clears the columns left blank (agreed Nov 30).
FOUNDATIONAL = {
    "Lane": """SELECT l.lane_code AS "LaneCode", l.lane_name AS "LaneName", l.lane_description AS "LaneDescription"
                 FROM core.lane AS l JOIN core.tenant AS t USING (lane_id) WHERE t.tenant_id = %(t)s""",
    "Tenant": """SELECT tenant_name AS "TenantName", tenant_description AS "TenantDescription",
                        NULL AS "TenantMasterNotebookPath", NULL AS "TenantExecutableNotebookPath",
                        NULL AS "TenantCommonFunctionsNotebookPath"
                   FROM core.tenant WHERE tenant_id = %(t)s""",
    "System": """SELECT s.system_code AS "SystemCode", s.system_name AS "SystemName", st.system_type_name AS "SystemTypeName",
                        NULL AS "HasPostIngestionBronzeLoad", NULL AS "IsPostIngestionBusinessRuleValidation",
                        NULL AS "IsPostIngestionDataQuality", NULL AS "IsPostLoadReconciliation", s.is_active AS "IsActive"
                   FROM core.system AS s JOIN reference.system_type AS st USING (system_type_id)
                  WHERE s.system_id IN (SELECT system_id FROM core.connection WHERE tenant_id = %(t)s) ORDER BY 1""",
    "SystemNotebookPath": """SELECT s.system_code AS "SystemCode", n.system_notebook_name AS "SystemNotebookName",
                                    p.system_notebook_path AS "SystemNotebookPathValue"
                               FROM core.system_notebook_path AS p JOIN core.system AS s USING (system_id)
                               JOIN reference.system_notebook AS n USING (system_notebook_id)
                              WHERE p.system_id IN (SELECT system_id FROM core.connection WHERE tenant_id = %(t)s)
                              ORDER BY 1, 2""",
    "Connection": """SELECT t.tenant_name AS "TenantName", s.system_code AS "SystemCode", c.connection_code AS "ConnectionCode",
                            c.connection_name AS "ConnectionName", ct.connection_type_name AS "ConnectionType",
                            NULL AS "ConnectionStartHour", NULL AS "ConnectionEndHour", NULL AS "TimeZone",
                            c.is_active AS "IsActive"
                       FROM core.connection AS c JOIN core.tenant AS t USING (tenant_id) JOIN core.system AS s USING (system_id)
                       JOIN reference.connection_type AS ct USING (connection_type_id)
                      WHERE c.tenant_id = %(t)s ORDER BY 2, 3""",
    # GDS keeps one location and one set of values per connection: those of the environment exported.
    "ConnectionLocation": """SELECT t.tenant_name AS "TenantName", s.system_code AS "SystemCode",
                                    c.connection_code AS "ConnectionCode", lt.location_type_name AS "LocationType",
                                    l.connection_location_storage_account AS "ConnectionLocationStorageAccount",
                                    l.connection_location_secret_reference AS "ConnectionLocationSecret",
                                    l.connection_location_container AS "ConnectionLocationContainer",
                                    l.connection_location_path AS "ConnectionLocationPath"
                               FROM core.connection_location AS l JOIN core.connection AS c USING (connection_id)
                               JOIN core.tenant AS t USING (tenant_id) JOIN core.system AS s USING (system_id)
                               JOIN reference.location_type AS lt USING (location_type_id)
                               JOIN reference.environment AS e USING (environment_id)
                              WHERE c.tenant_id = %(t)s AND lower(btrim(e.environment_code)) = lower(btrim(%(environment)s))
                              ORDER BY 2, 3, 4""",
    "ConnectionValue": """SELECT t.tenant_name AS "TenantName", s.system_code AS "SystemCode", c.connection_code AS "ConnectionCode",
                                 p.connection_parameter_name AS "ConnectionParameterName", v.connection_value AS "ConnectionValue"
                            FROM core.connection_value AS v JOIN core.connection AS c USING (connection_id)
                            JOIN core.tenant AS t USING (tenant_id) JOIN core.system AS s USING (system_id)
                            JOIN reference.connection_parameter AS p USING (connection_parameter_id)
                            JOIN reference.environment AS e USING (environment_id)
                           WHERE c.tenant_id = %(t)s AND lower(btrim(e.environment_code)) = lower(btrim(%(environment)s))
                           ORDER BY 2, 3, 4""",
}

# The tenant's tables of one zone, one row per column with the table's cells on each. A table without columns is one
# row with blank column cells, which the loader reads as the table alone. GDS has no IsActive for tables and columns,
# so switched-off ones are left out. IsPurge and IsMapped are not kept in Atlas: always false.
OBJECT = """SELECT t.tenant_name AS "TenantName", s.system_code AS "SystemCode", c.connection_code AS "ConnectionCode",
                   o.object_schema AS "ObjectSchema", o.object_name AS "ObjectName", o.object_description AS "ObjectDescription",
                   ot.object_type_name AS "ObjectTypeName", z.zone_name AS "ZoneName", FALSE AS "IsPurge",
                   a.attribute_name AS "AttributeName", a.attribute_ordinal_position AS "AttributeOrdinalPosition",
                   a.attribute_description AS "AttributeDescription", a.attribute_data_type AS "AttributeDataType",
                   CASE a.attribute_nullability WHEN TRUE THEN 'Nullable' WHEN FALSE THEN 'Not Nullable' END
                       AS "AttributeNullability",
                   a.attribute_custom_code AS "AttributeCustomCode", a.is_surrogate_key AS "IsSurrogateKey",
                   a.is_natural_key AS "IsNaturalKey", a.is_meta_data AS "IsMetadata",
                   a.is_masking_required AS "IsMaskingRequired", FALSE AS "IsMapped"
              FROM core.object AS o JOIN core.connection AS c ON c.connection_id = o.connection_id
              JOIN core.tenant AS t ON t.tenant_id = c.tenant_id JOIN core.system AS s ON s.system_id = c.system_id
              JOIN reference.zone AS z ON z.zone_id = o.zone_id
              JOIN reference.object_type AS ot ON ot.object_type_id = o.object_type_id
              LEFT JOIN core.attribute AS a ON a.object_id = o.object_id AND a.is_active
             WHERE o.source_tenant_id = %(t)s AND o.is_active AND lower(btrim(z.zone_code)) = '{zone}'
             ORDER BY 2, 3, 4, 5, a.attribute_ordinal_position"""
TABLES = {f"Object{zone.title()}": OBJECT.format(zone=zone) for zone in ("source", "bronze", "silver", "gold")}

OPERATIONAL = {
    "CopyGroup": """SELECT t.tenant_name AS "TenantName", s.system_code AS "SystemCode", g.copy_group_name AS "CopyGroupName",
                           g.copy_group_description AS "CopyGroupDescription",
                           g.is_member_group_required AS "IsMemberGroupRequired", g.is_active AS "IsActive"
                      FROM core.copy_group AS g JOIN core.tenant AS t USING (tenant_id) JOIN core.system AS s USING (system_id)
                     WHERE g.tenant_id = %(t)s ORDER BY 2, 3""",
    # The copy's own table pair, and the columns only GDS keeps left blank.
    "Copy": f"""SELECT {_table('src', 'Source')}, {_table('tgt', 'Target')}, g.copy_group_name AS "CopyGroupName",
                       so.data_operation_name AS "SourceDataOperation", tgo.data_operation_name AS "TargetDataOperation",
                       x.copy_source_record_limit AS "CopySourceRecordLimit",
                       x.copy_source_record_limit_attribute AS "CopySourceRecordLimitAttribute",
                       ch.chunk_type_name AS "CopySourceChunkType",
                       x.copy_source_initial_sql_script AS "CopySourceSQLInitialScript",
                       x.copy_source_incremental_sql_script AS "CopySourceSQLIncrementalScript",
                       x.copy_source_file_pattern AS "CopySourceFilePattern",
                       x.copy_source_file_delimiter AS "CopySourceFileDelimiter", x.copy_source_file_name AS "CopySourceFile",
                       ft.file_type_name AS "SourceFileType", x.copy_source_order AS "CopySourceOrder", x.is_active AS "IsActive",
                       NULL AS "IsCustomQuery", NULL AS "IsIncremental", NULL AS "TargetFilePattern",
                       NULL AS "TargetFileDelimiter", NULL AS "TargetFile", NULL AS "TargetFileType",
                       NULL AS "IsTargetFileCompressed"
                  FROM core.copy AS x JOIN core.copy_group AS g USING (copy_group_id)
                  JOIN core.ingestion_object_mapping AS m USING (ingestion_object_mapping_id)
                  {lineage_joins('src', 'm.source_object_id')} {lineage_joins('tgt', 'm.target_object_id')}
                  LEFT JOIN reference.chunk_type AS ch ON ch.chunk_type_id = x.chunk_type_id
                  LEFT JOIN reference.file_type AS ft ON ft.file_type_id = x.source_file_type_id
                  JOIN reference.data_operation AS so ON so.data_operation_id = x.source_data_operation_id
                  JOIN reference.data_operation AS tgo ON tgo.data_operation_id = x.target_data_operation_id
                 WHERE g.tenant_id = %(t)s ORDER BY g.copy_group_name, x.copy_source_order""",
    # GDS has no IsActive for member groups and members, so switched-off ones are left out.
    "MemberGroup": """SELECT t.tenant_name AS "TenantName", s.system_code AS "SystemCode",
                             g.member_group_name AS "MemberGroupName", g.member_group_description AS "MemberGroupDescription",
                             g.member_group_initial_load_date AS "MemberGroupInitialLoadDate"
                        FROM core.member_group AS g JOIN core.tenant AS t USING (tenant_id) JOIN core.system AS s USING (system_id)
                       WHERE g.tenant_id = %(t)s AND g.is_active ORDER BY 2, 3""",
    "Member": """SELECT t.tenant_name AS "TenantName", s.system_code AS "SystemCode", g.member_group_name AS "MemberGroupName",
                        m.member_code AS "MemberCode", m.member_name AS "MemberName", m.member_description AS "MemberDescription",
                        m.member_attribute_name AS "MemberAttributeName"
                   FROM core.member AS m JOIN core.member_group AS g USING (member_group_id)
                   JOIN core.tenant AS t USING (tenant_id) JOIN core.system AS s USING (system_id)
                  WHERE g.tenant_id = %(t)s AND g.is_active AND m.is_active ORDER BY 2, 3, 4""",
    "ProcessGroup": """SELECT t.tenant_name AS "TenantName", s.system_code AS "SystemCode", z.zone_name AS "ZoneName",
                              g.process_group_name AS "ProcessGroupName",
                              g.process_group_description AS "ProcessGroupDescription",
                              cg.copy_group_name AS "CopyGroupName", g.is_active AS "IsActive"
                         FROM core.process_group AS g JOIN core.tenant AS t ON t.tenant_id = g.tenant_id
                         JOIN core.system AS s ON s.system_id = g.system_id JOIN reference.zone AS z ON z.zone_id = g.zone_id
                         JOIN core.copy_group AS cg ON cg.copy_group_id = g.copy_group_id
                        WHERE g.tenant_id = %(t)s ORDER BY 2, g.process_group_dependency_order, 4""",
    # A process runs on its table's connection (fk_process_object), which is how GDS finds the table.
    "Process": f"""SELECT t.tenant_name AS "ProcessGroupTenantName", s.system_code AS "ProcessGroupSystemCode",
                          z.zone_name AS "ProcessGroupZoneName", g.process_group_name AS "ProcessGroupName",
                          p.process_execution_order AS "ProcessExecutionOrder", p.process_location AS "ProcessLocation",
                          p.process_executable AS "ProcessExecutable", ty.process_type_name AS "ProcessType",
                          {_table('tbl')}, p.is_active AS "IsActive"
                     FROM core.process AS p JOIN core.process_group AS g USING (process_group_id)
                     JOIN core.tenant AS t ON t.tenant_id = g.tenant_id JOIN core.system AS s ON s.system_id = g.system_id
                     JOIN reference.zone AS z ON z.zone_id = g.zone_id {lineage_joins('tbl', 'p.object_id')}
                     JOIN reference.process_type AS ty ON ty.process_type_id = p.process_type_id
                    WHERE g.tenant_id = %(t)s ORDER BY 2, 4, 5""",
}

GROUPS = {
    "reference": {sheet: _reference(sheet, table) for sheet, table in REFERENCE.items()},
    "foundational": FOUNDATIONAL,
    "tables": TABLES,
    "operational": OPERATIONAL,
}
SHEETS = {sheet: sql for group in GROUPS.values() for sheet, sql in group.items()}


def sheets():
    """Each group's GDS sheet names, in the order the export dialog shows them."""
    return {group: list(names) for group, names in GROUPS.items()}


def export(conn, principal_id, tenant_id, chosen, environment="dev"):
    """The chosen sheets of the tenant's catalog as one GDS workbook: (file name, .xlsx bytes). Anyone who can read the
    tenant may export (ACCESS-001). The loader takes only a file whose name holds its environment, so the file is
    named for `environment`, whose connection locations and values it carries."""
    require(conn, principal_id, tenant_id, READ)
    params = {"t": tenant_id, "environment": environment}
    found = {}
    with conn.cursor() as cur:
        for sheet in (s for s in SHEETS if s in chosen):
            cur.execute(SHEETS[sheet], params)
            found[sheet] = ([column.name for column in cur.description], cur.fetchall())
        cur.execute("SELECT tenant_name FROM core.tenant WHERE tenant_id = %s", (tenant_id,))
        tenant_name = cur.fetchone()[0]
    return f"{tenant_name}_GDS_Metadata_{environment}.xlsx", workbook.write(found)


# --- Import: the Tables and Operational sheets of a GDS workbook into a metadata draft ------------------------------

IMPORTED = TABLES | OPERATIONAL
SKIPPED = {sheet: "Reference is export only" for sheet in REFERENCE} | {
    sheet: "Foundational is export only" for sheet in FOUNDATIONAL}

# Each imported sheet's tenant cells: True where the cell names a table's connection, which may be a data lake
# tenant's; otherwise it names the tenant you're in (IMPORT-003).
TENANT_CELLS = {sheet: {"TenantName": True} for sheet in TABLES} | {
    "CopyGroup": {"TenantName": False}, "Copy": {"SourceTenantName": True, "TargetTenantName": True},
    "MemberGroup": {"TenantName": False}, "Member": {"TenantName": False}, "ProcessGroup": {"TenantName": False},
    "Process": {"ProcessGroupTenantName": False, "TenantName": True},
}
TABLE_KEY = ("TenantName", "SystemCode", "ConnectionCode", "ObjectSchema", "ObjectName")
TABLE_CELLS = ("ObjectDescription", "ObjectTypeName", "ZoneName")  # the table's other cells, the same on its every row


def check(conn, principal_id, tenant_id, data):
    """What importing the workbook would do, saving nothing: each sheet it imports, with its rows and its problems
    (IMPORT-001 to 003, grouped by rule), and each sheet it skips, with why. Anyone who can read the tenant may check."""
    require(conn, principal_id, tenant_id, READ)
    sheets, skipped = _check(conn, tenant_id, workbook.read(data))
    return {"sheets": sheets, "skipped": skipped}


def draft(conn, principal_id, tenant_id, file_name, data):
    """The workbook's Tables and Operational sheets as a new metadata draft titled with the file's name; returns its
    id. Every sheet must be OK first (`check`). A field GDS has no cell for is left out of its record, so a new row
    gets Atlas's default (active, for one) and a saved row keeps its value."""
    require(conn, principal_id, tenant_id, CHANGE)
    book = workbook.read(data)
    sheets, _ = _check(conn, tenant_id, book)
    if any(sheet["problems"] for sheet in sheets):
        raise ValueError("Every sheet must be OK before the workbook moves to a draft. Check it again.")
    code = _codes(conn)
    documents = {}
    for sheet, (_, rows) in book.items():
        if sheet not in IMPORTED:
            continue
        for row in rows:
            for part, record in RECORDS[sheet](row, code) if any(row.values()) else []:
                documents.setdefault(part, {})[tuple(record.items())] = record  # a table's many rows give it once
    if not documents:
        raise ValueError("The workbook has no rows on its Tables and Operational sheets.")
    return change_sets.make_draft(conn, principal_id, tenant_id, {part: list(records.values())
                                                                  for part, records in documents.items()},
                                  f"GDS import · {file_name}")


def _check(conn, tenant_id, book):
    """([each imported sheet with its rows and problems], [each skipped sheet with why]), in the workbook's order. A
    sheet missing a column is checked no further."""
    own = conn.execute("SELECT tenant_name FROM core.tenant WHERE tenant_id = %s", (tenant_id,)).fetchone()[0]
    lakes = {name.strip().lower() for name, in conn.execute("SELECT tenant_name FROM core.tenant WHERE is_data_lake")}
    sheets, skipped = [], []
    with conn.cursor() as cur:
        for sheet, (headings, rows) in book.items():
            if sheet not in IMPORTED:
                skipped.append({"sheet": sheet, "why": SKIPPED.get(sheet, "Not an Atlas table")})
                continue
            cur.execute(IMPORTED[sheet], {"t": None})  # no tenant, so no rows: only the export's headings
            rows = [(number, row) for number, row in enumerate(rows, 2) if any(row.values())]  # Excel's row numbers
            missing = import_001(headings, [column.name for column in cur.description])
            problems = [missing] if missing else [import_002(rows) if sheet in TABLES else None,
                                                  import_003(rows, TENANT_CELLS[sheet], own, lakes)]
            sheets.append({"sheet": sheet, "rows": len(rows), "problems": [p for p in problems if p]})
    return sheets, skipped


def import_001(headings, needed):
    """IMPORT-001: a sheet has every column the GDS loader reads, the columns a GDS export writes."""
    missing = [heading for heading in needed if heading not in headings]
    if missing:
        return _problem("IMPORT-001", f"{_count(len(missing), 'column')} missing. A sheet needs every column the GDS "
                                      "loader reads.", ["Missing column"], [[m] for m in missing])
    return None


def import_002(rows):
    """IMPORT-002: every row of one table gives the same table cells. GDS would find two rows for one table and fail
    the sheet, and the import picks neither quietly."""
    tables = {}
    for number, row in rows:
        tables.setdefault(tuple((row[c] or "").strip().lower() for c in TABLE_KEY), []).append((number, row))
    found = []
    for table_rows in tables.values():
        differ = [c for c in TABLE_CELLS if len({row[c] for _, row in table_rows}) > 1]
        if differ:
            first = table_rows[0][1]
            found.append([f"{first['ObjectSchema']}.{first['ObjectName']}", ", ".join(differ),
                          _rows([number for number, _ in table_rows])])
    if found:
        return _problem("IMPORT-002", f"{_count(len(found), 'table')} with rows that give different table cells. Every "
                                      "row of a table must give the same table cells.",
                        ["Table", "Cells that differ", "Rows"], found)
    return None


def import_003(rows, cells, own, lakes):
    """IMPORT-003: a row names the tenant you're in, `own`, or for a table's connection a data lake tenant."""
    named = {}
    for number, row in rows:
        for cell, connection in cells.items():
            name = (row[cell] or "").strip()
            if name.lower() != own.strip().lower() and not (connection and name.lower() in lakes):
                named.setdefault(name, set()).add(number)
    if named:
        count = len(set().union(*named.values()))
        return _problem("IMPORT-003", f"{_count(count, 'row')} naming another tenant. A row names {own}; a table's "
                                      "connection may also be a data lake tenant's.",
                        ["Tenant named", "Rows"], [[name or "(blank)", _rows(sorted(n))] for name, n in named.items()], count)
    return None


def _problem(rule_id, message, head, items, count=None):
    """A problem of a sheet as the check screen shows it: one rule, what it found, how many (`items` unless said),
    and a short table of where."""
    return {"rule_id": rule_id, "message": message, "count": count or len(items), "head": head, "items": items}


def _count(number, noun):
    return f"{number} {noun}" if number == 1 else f"{number} {noun}s"


def _rows(numbers):
    """Row numbers as a person finds them in Excel: 4, 5 and 9 to 13."""
    runs = []
    for number in numbers:
        if runs and number == runs[-1][1] + 1:
            runs[-1][1] = number
        else:
            runs.append([number, number])
    words = [w for a, b in runs for w in ([str(a)] if a == b else [str(a), str(b)] if b == a + 1 else [f"{a} to {b}"])]
    return words[0] if len(words) == 1 else f"{', '.join(words[:-1])} and {words[-1]}"


def _codes(conn):
    """code(kind, name): the code of the tenant, zone or object type with that name, ignoring case and outer spaces.
    An unknown name comes back as it is, so the draft review names it (CHANGE-SET-003)."""
    codes = {kind: {name.strip().lower(): code for name, code in conn.execute(sql)} for kind, sql in (
        ("tenant", "SELECT tenant_name, tenant_code FROM core.tenant"),
        ("zone", "SELECT zone_name, zone_code FROM reference.zone"),
        ("object_type", "SELECT object_type_name, object_type_code FROM reference.object_type"))}
    return lambda kind, name: codes[kind].get((name or "").strip().lower(), name)


def _flag(cell):
    """A GDS flag as a boolean: TRUE, 1 or yes is true; anything else, blank included, is false."""
    return (cell or "").strip().lower() in ("true", "1", "yes")


def _number(cell):
    """A whole number, or the cell as it is, which the draft review then refuses with its record."""
    return int(cell) if cell and cell.strip().isdigit() else cell


def _table(row, code, gds="", atlas=""):
    """A table's names in a draft record (`table_fields(atlas)` in core/parts.py), from the row's cells headed `gds`."""
    return {f"{atlas}tenant_code": code("tenant", row[f"{gds}TenantName"]), f"{atlas}system_code": row[f"{gds}SystemCode"],
            f"{atlas}connection_code": row[f"{gds}ConnectionCode"], f"{atlas}object_schema": row[f"{gds}ObjectSchema"],
            f"{atlas}object_name": row[f"{gds}ObjectName"]}


# Each imported sheet's row as draft records, (part, record). GDS's IsPurge, IsMapped and Copy's target file cells
# have no place in Atlas and are not read.
def _object(row, code):
    """A row of an Object sheet: its table, and its column unless the row is the table alone (AttributeName blank or
    NA). AttributeNullability reads Nullable, true or yes as nullable; anything else is not."""
    table = _table(row, code)
    yield "object", table | {"object_description": row["ObjectDescription"], "zone_code": code("zone", row["ZoneName"]),
                             "object_type_code": code("object_type", row["ObjectTypeName"])}
    if (row["AttributeName"] or "NA").strip() != "NA":
        yield "attribute", table | {
            "attribute_name": row["AttributeName"], "attribute_ordinal_position": _number(row["AttributeOrdinalPosition"]),
            "attribute_description": row["AttributeDescription"], "attribute_data_type": row["AttributeDataType"],
            "attribute_nullability": (row["AttributeNullability"] or "").strip().lower() in ("nullable", "true", "yes"),
            "attribute_custom_code": row["AttributeCustomCode"], "is_surrogate_key": _flag(row["IsSurrogateKey"]),
            "is_natural_key": _flag(row["IsNaturalKey"]), "is_meta_data": _flag(row["IsMetadata"]),
            "is_masking_required": _flag(row["IsMaskingRequired"])}


def _copy_group(row, code):
    yield "copy_group", {"system_code": row["SystemCode"], "copy_group_name": row["CopyGroupName"],
                         "copy_group_description": row["CopyGroupDescription"],
                         "is_member_group_required": _flag(row["IsMemberGroupRequired"]), "is_active": _flag(row["IsActive"])}


def _copy(row, code):
    """A row of Copy: its table pair (added when Atlas does not have it) and the copy, in the group of the source's
    system. A blank SourceDataOperation is the data operation None, as in GDS."""
    pair = _table(row, code, "Source", "source_") | _table(row, code, "Target", "target_")
    yield "ingestion_object_mapping", pair
    yield "copy", pair | {
        "system_code": row["SourceSystemCode"], "copy_group_name": row["CopyGroupName"],
        "source_data_operation_name": row["SourceDataOperation"] or "None",
        "target_data_operation_name": row["TargetDataOperation"], "chunk_type_name": row["CopySourceChunkType"],
        "source_file_type_name": row["SourceFileType"], "copy_source_record_limit": _number(row["CopySourceRecordLimit"]),
        "copy_source_record_limit_attribute": row["CopySourceRecordLimitAttribute"],
        "copy_source_initial_sql_script": row["CopySourceSQLInitialScript"],
        "copy_source_incremental_sql_script": row["CopySourceSQLIncrementalScript"],
        "copy_source_file_name": row["CopySourceFile"], "copy_source_file_pattern": row["CopySourceFilePattern"],
        "copy_source_file_delimiter": row["CopySourceFileDelimiter"], "copy_source_order": _number(row["CopySourceOrder"]),
        "is_active": _flag(row["IsActive"])}


def _member_group(row, code):
    yield "member_group", {"system_code": row["SystemCode"], "member_group_name": row["MemberGroupName"],
                           "member_group_description": row["MemberGroupDescription"],
                           "member_group_initial_load_date": row["MemberGroupInitialLoadDate"]}


def _member(row, code):
    """A row of Member. A blank member cell is NA, as in GDS."""
    yield "member", {"system_code": row["SystemCode"], "member_group_name": row["MemberGroupName"],
                     "member_code": row["MemberCode"] or "NA", "member_name": row["MemberName"] or "NA",
                     "member_description": row["MemberDescription"] or "NA",
                     "member_attribute_name": row["MemberAttributeName"] or "NA"}


def _process_group(row, code):
    yield "process_group", {"system_code": row["SystemCode"], "zone_code": code("zone", row["ZoneName"]),
                            "process_group_name": row["ProcessGroupName"],
                            "process_group_description": row["ProcessGroupDescription"],
                            "copy_group_name": row["CopyGroupName"], "is_active": _flag(row["IsActive"])}


def _process(row, code):
    """A row of Process. It runs on its table's connection, which GDS names once for both."""
    table = _table(row, code, atlas="table_")
    yield "process", {"system_code": row["ProcessGroupSystemCode"], "zone_code": code("zone", row["ProcessGroupZoneName"]),
                      "process_group_name": row["ProcessGroupName"],
                      "process_execution_order": _number(row["ProcessExecutionOrder"]),
                      "process_location": row["ProcessLocation"], "process_executable": row["ProcessExecutable"],
                      "process_tenant_code": table["table_tenant_code"], "process_system_code": table["table_system_code"],
                      "process_connection_code": table["table_connection_code"], **table,
                      "process_type_name": row["ProcessType"], "is_active": _flag(row["IsActive"])}


RECORDS = {sheet: _object for sheet in TABLES} | {
    "CopyGroup": _copy_group, "Copy": _copy, "MemberGroup": _member_group, "Member": _member,
    "ProcessGroup": _process_group, "Process": _process,
}
