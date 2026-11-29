"""Reading the tenant's catalog as sheets, for the Metadata page: read only, the way v2 shows it (the Atlas
prototype). Reference lists are the same for every tenant; the Foundational and Operational sheets show the tenant's
own rows, named by codes rather than ids. Nothing here changes the database.
"""

from psycopg.rows import dict_row

from core.access import READ, require
from core.problems import NotFound

HIDDEN = ("created_time", "created_by", "updated_time", "updated_by", "value")

REFERENCE = {
    "Zones": "zone", "System Types": "system_type", "Connection Types": "connection_type", "Object Types": "object_type",
    "Environments": "environment", "Location Types": "location_type", "Connection Parameters": "connection_parameter",
    "System Notebooks": "system_notebook", "Chunk Types": "chunk_type", "File Types": "file_type",
    "Data Operations": "data_operation", "Process Types": "process_type", "Context Types": "context_type",
    "Operational Entity Types": "operational_entity_type", "Agent Providers": "agent_provider", "Agent Models": "agent_model",
}

# The tenant's own rows; %(t)s is the tenant.
FOUNDATIONAL = {
    "Lanes": """SELECT l.lane_code, l.lane_name, l.lane_description, l.is_active
                  FROM core.lane AS l JOIN core.tenant AS t USING (lane_id) WHERE t.tenant_id = %(t)s""",
    "Tenants": """SELECT l.lane_code, t.tenant_code, t.tenant_name, t.tenant_catalog, t.tenant_visibility, t.is_data_lake,
                         t.tenant_metadata_version, t.is_metadata_locked, t.is_active
                    FROM core.tenant AS t JOIN core.lane AS l USING (lane_id) WHERE t.tenant_id = %(t)s""",
    "Systems": """SELECT DISTINCT s.system_code, s.system_name, st.system_type_code, s.is_active
                    FROM core.system AS s JOIN reference.system_type AS st USING (system_type_id)
                    JOIN core.connection AS c USING (system_id) WHERE c.tenant_id = %(t)s ORDER BY 1""",
    "System Notebook Paths": """SELECT DISTINCT s.system_code, n.system_notebook_name, p.system_notebook_path
                                  FROM core.system_notebook_path AS p JOIN core.system AS s USING (system_id)
                                  JOIN reference.system_notebook AS n USING (system_notebook_id)
                                  JOIN core.connection AS c USING (system_id) WHERE c.tenant_id = %(t)s ORDER BY 1, 2""",
    "Connections": """SELECT t.tenant_code, s.system_code, c.connection_code, c.connection_name, ct.connection_type_code,
                             c.has_foreign_catalog, c.foreign_catalog, c.is_active
                        FROM core.connection AS c JOIN core.tenant AS t USING (tenant_id) JOIN core.system AS s USING (system_id)
                        JOIN reference.connection_type AS ct USING (connection_type_id)
                       WHERE c.tenant_id = %(t)s ORDER BY 2, 3""",
    "Connection Locations": """SELECT t.tenant_code, s.system_code, c.connection_code, lt.location_type_name, e.environment_code,
                                      l.connection_location_storage_account, l.connection_location_container,
                                      l.connection_location_path, l.connection_location_secret_reference
                                 FROM core.connection_location AS l JOIN core.connection AS c USING (connection_id)
                                 JOIN core.tenant AS t USING (tenant_id) JOIN core.system AS s USING (system_id)
                                 JOIN reference.location_type AS lt USING (location_type_id)
                                 JOIN reference.environment AS e USING (environment_id)
                                WHERE c.tenant_id = %(t)s ORDER BY 2, 3, 4, 5""",
    "Connection Values": """SELECT t.tenant_code, s.system_code, c.connection_code, e.environment_code, p.connection_parameter_code,
                                   v.connection_value
                              FROM core.connection_value AS v JOIN core.connection AS c USING (connection_id)
                              JOIN core.tenant AS t USING (tenant_id) JOIN core.system AS s USING (system_id)
                              JOIN reference.environment AS e USING (environment_id)
                              JOIN reference.connection_parameter AS p USING (connection_parameter_id)
                             WHERE c.tenant_id = %(t)s ORDER BY 2, 3, 4, 5""",
}

OPERATIONAL = {
    "Copy Groups": """SELECT t.tenant_code, s.system_code, g.copy_group_name, g.copy_group_description,
                             g.is_member_group_required, g.is_active
                        FROM core.copy_group AS g JOIN core.tenant AS t USING (tenant_id) JOIN core.system AS s USING (system_id)
                       WHERE g.tenant_id = %(t)s ORDER BY 2, 3""",
    "Copies": """SELECT t.tenant_code, s.system_code, g.copy_group_name, c.copy_source_order,
                        so.object_schema || '.' || so.object_name AS source_table,
                        tobj.object_schema || '.' || tobj.object_name AS target_table, ch.chunk_type_name,
                        sd.data_operation_name AS source_data_operation_name, td.data_operation_name AS target_data_operation_name,
                        c.is_active
                   FROM core.copy AS c JOIN core.copy_group AS g USING (copy_group_id)
                   JOIN core.tenant AS t USING (tenant_id) JOIN core.system AS s USING (system_id)
                   JOIN core.ingestion_object_mapping AS m USING (ingestion_object_mapping_id)
                   JOIN core.object AS so ON so.object_id = m.source_object_id
                   JOIN core.object AS tobj ON tobj.object_id = m.target_object_id
                   LEFT JOIN reference.chunk_type AS ch USING (chunk_type_id)
                   LEFT JOIN reference.data_operation AS sd ON sd.data_operation_id = c.source_data_operation_id
                   LEFT JOIN reference.data_operation AS td ON td.data_operation_id = c.target_data_operation_id
                  WHERE g.tenant_id = %(t)s ORDER BY 2, 3, 4""",
    "Member Groups": """SELECT t.tenant_code, s.system_code, g.member_group_name, g.member_group_description,
                               g.member_group_initial_load_date, g.is_active
                          FROM core.member_group AS g JOIN core.tenant AS t USING (tenant_id) JOIN core.system AS s USING (system_id)
                         WHERE g.tenant_id = %(t)s ORDER BY 2, 3""",
    "Members": """SELECT t.tenant_code, s.system_code, g.member_group_name, m.member_code, m.member_name,
                         m.member_attribute_name, m.is_active
                    FROM core.member AS m JOIN core.member_group AS g USING (member_group_id)
                    JOIN core.tenant AS t USING (tenant_id) JOIN core.system AS s USING (system_id)
                   WHERE g.tenant_id = %(t)s ORDER BY 2, 3, 4""",
    "Process Groups": """SELECT t.tenant_code, s.system_code, g.process_group_dependency_order, g.process_group_name,
                                z.zone_code, cg.copy_group_name, g.is_active
                           FROM core.process_group AS g JOIN core.tenant AS t USING (tenant_id) JOIN core.system AS s USING (system_id)
                           JOIN reference.zone AS z USING (zone_id) LEFT JOIN core.copy_group AS cg USING (copy_group_id)
                          WHERE g.tenant_id = %(t)s ORDER BY 2, 3, 4""",
    "Processes": """SELECT t.tenant_code, s.system_code, g.process_group_name, p.process_execution_order, c.connection_code,
                           o.object_schema || '.' || o.object_name AS object_name, pt.process_type_name, p.process_location,
                           p.process_executable, p.is_active
                      FROM core.process AS p JOIN core.process_group AS g USING (process_group_id)
                      JOIN core.tenant AS t USING (tenant_id) JOIN core.system AS s ON s.system_id = g.system_id
                      JOIN core.connection AS c ON c.connection_id = p.connection_id
                      LEFT JOIN core.object AS o ON o.object_id = p.object_id
                      JOIN reference.process_type AS pt USING (process_type_id)
                     WHERE g.tenant_id = %(t)s ORDER BY 2, 3, 4""",
}

TABLE_ROWS = """SELECT ct.tenant_code, s.system_code, c.connection_code, st.tenant_code AS source_tenant_code, o.object_schema,
                        o.object_name, lower(btrim(z.zone_code)) AS zone_code, ot.object_type_code, o.batch_attribute_name,
                        o.object_description, o.is_active,
                        (SELECT count(*) FROM core.attribute AS a WHERE a.object_id = o.object_id AND a.is_active) AS attribute_count
                   FROM core.object AS o JOIN core.connection AS c USING (connection_id) JOIN core.tenant AS ct ON ct.tenant_id = c.tenant_id
                   JOIN core.system AS s ON s.system_id = c.system_id JOIN core.tenant AS st ON st.tenant_id = o.source_tenant_id
                   JOIN reference.zone AS z ON z.zone_id = o.zone_id JOIN reference.object_type AS ot ON ot.object_type_id = o.object_type_id
                  WHERE o.source_tenant_id = %(t)s {zone} ORDER BY 1, 2, 3, 4, 5, 6"""

# The tenant's own tables, wherever they sit (a Bronze copy on the lake is still the tenant's), by zone.
TABLES = {
    "All tables": TABLE_ROWS.format(zone=""),
    **{zone.title(): TABLE_ROWS.format(zone=f"AND lower(btrim(z.zone_code)) = '{zone}'") for zone in ("source", "bronze", "silver", "gold")},
    "Ingestion Lineage": """SELECT st.tenant_code AS source_tenant_code, sc.connection_code AS source_connection_code,
                                   so.object_schema AS source_schema, so.object_name AS source_table,
                                   tc.connection_code AS target_connection_code, tobj.object_schema AS target_schema,
                                   tobj.object_name AS target_table,
                                   (SELECT count(*) FROM core.ingestion_attribute_mapping AS a
                                     WHERE a.ingestion_object_mapping_id = m.ingestion_object_mapping_id) AS column_pairs,
                                   m.is_active
                              FROM core.ingestion_object_mapping AS m
                              JOIN core.object AS so ON so.object_id = m.source_object_id
                              JOIN core.object AS tobj ON tobj.object_id = m.target_object_id
                              JOIN core.connection AS sc ON sc.connection_id = so.connection_id
                              JOIN core.connection AS tc ON tc.connection_id = tobj.connection_id
                              JOIN core.tenant AS st ON st.tenant_id = so.source_tenant_id
                             WHERE so.source_tenant_id = %(t)s ORDER BY 2, 3, 4""",
}

GROUPS = {"reference": REFERENCE, "foundational": FOUNDATIONAL, "tables": TABLES, "operational": OPERATIONAL}


def sheets():
    """Each group's sheet names, in the order the page shows them."""
    return {group: list(names) for group, names in GROUPS.items()}


def read_sheet(conn, principal_id, tenant_id, group, sheet, via_mcp=False):
    """One sheet's rows, every column but ids and row history. Anyone who can read the tenant may ask (ACCESS-001)."""
    require(conn, principal_id, tenant_id, READ, via_mcp=via_mcp)
    if sheet not in GROUPS.get(group, {}):
        raise NotFound("ACCESS-001", f"There is no {group} sheet {sheet!r}.")
    with conn.cursor(row_factory=dict_row) as cur:
        if group == "reference":
            cur.execute(f"SELECT * FROM reference.{REFERENCE[sheet]} ORDER BY 2")
        else:
            cur.execute(GROUPS[group][sheet], {"t": tenant_id})
        return [{k: v for k, v in row.items() if not k.endswith("_id") and k not in HIDDEN} for row in cur.fetchall()]


def table_columns(conn, principal_id, tenant_id, object_schema, object_name, via_mcp=False):
    """One of the tenant's own tables: its columns in order, as the catalog holds them."""
    require(conn, principal_id, tenant_id, READ, via_mcp=via_mcp)
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """SELECT a.attribute_ordinal_position, a.attribute_name, a.attribute_description, a.attribute_data_type,
                      a.attribute_nullability, a.is_surrogate_key, a.is_natural_key, a.is_meta_data, a.is_masking_required,
                      a.fc_attribute_name, a.is_active
                 FROM core.attribute AS a JOIN core.object AS o USING (object_id)
                WHERE o.source_tenant_id = %s AND lower(o.object_schema) = lower(%s) AND lower(o.object_name) = lower(%s)
                ORDER BY a.attribute_ordinal_position, a.attribute_name""",
            (tenant_id, object_schema, object_name),
        )
        return cur.fetchall()
