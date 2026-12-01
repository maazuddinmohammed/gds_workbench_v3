"""GDS workbooks: the catalog in the Excel format of the old GDS framework (the doc "GDS export and import: column
mapping"), so a tenant onboarded in Atlas can still be loaded into GDS.

GDS's loader notebook finds each sheet by its name and each column by its heading. It names a tenant and a reference
row by their names, never by a code. Each sheet is a MERGE that overwrites every column it reads and fails without
one, so a sheet carries every column the loader reads; those Atlas does not keep are left blank.
"""

from core import workbook
from core.access import READ, require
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
