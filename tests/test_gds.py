"""Tests for core/gds.py: the GDS export and import, on the test catalog of conftest.py (ERP owns Source table sap.VBAK
on its own connection erp_db, and Bronze, Silver and Gold tables on the lake tenant GDS's connection gds_us)."""

from io import BytesIO

import pytest
from openpyxl import load_workbook

from core import change_sets, workbook
from core.gds import IMPORTED, check, draft, export
from core.problems import NotFound


def read(data):
    """Each sheet of a workbook: (headings, rows as dicts)."""
    book = {}
    for sheet in load_workbook(BytesIO(data)).worksheets:
        headings, *rows = sheet.iter_rows(values_only=True)
        book[sheet.title] = (list(headings), [dict(zip(headings, row)) for row in rows])
    return book


def one(conn, sql, params=()):
    return conn.execute(sql, params).fetchone()[0]


@pytest.fixture
def ben(cat):
    """Ben, a Developer in ERP holding its tenant lock, who may move a workbook to a draft."""
    cat.conn.execute("""INSERT INTO security.tenant_principal_access (tenant_id, principal_id, tenant_role, granted_by_principal_id)
                        VALUES (%s, %s, 'developer', %s)""", (cat.erp, cat.demo.ben, cat.demo.sam))
    cat.demo.lock(cat.erp, cat.demo.ben)
    return cat.demo.ben


def column(conn, table, name, position, nullable=True, active=True):
    conn.execute(
        """INSERT INTO core.attribute (object_id, attribute_name, attribute_ordinal_position, attribute_data_type,
                                       attribute_nullability, is_active)
           VALUES (%s, %s, %s, 'string', %s, %s)""",
        (table, name, position, nullable, active),
    )


def test_tables_go_to_the_sheet_of_their_zone_one_row_per_active_column(cat):
    conn = cat.conn
    column(conn, cat.erp_source, "VBELN", 1, nullable=False)
    column(conn, cat.erp_source, "ERDAT", 2)
    column(conn, cat.erp_source, "OLD", 3, active=False)
    cat.table(cat.erp_db, cat.erp, "source", "sap", "VBUK", active=False)

    name, data = export(conn, cat.eve, cat.erp, ["ObjectSource", "ObjectBronze"])
    book = read(data)

    source = book["ObjectSource"][1]
    assert [(r["ObjectName"], r["AttributeName"], r["AttributeNullability"]) for r in source] == [
        ("VBAK", "VBELN", "Not Nullable"), ("VBAK", "ERDAT", "Nullable")]
    assert (source[0]["TenantName"], source[0]["ZoneName"], source[0]["IsPurge"]) == ("Erp", "Source", False)
    # A table without columns is one row with blank column cells, on its connection's tenant, the lake.
    bronze = book["ObjectBronze"][1]
    assert [(r["TenantName"], r["ObjectName"], r["AttributeName"]) for r in bronze] == [("Gds", "orders", None)]


def test_connection_locations_are_the_chosen_environments_and_the_file_name_says_which(cat):
    conn = cat.conn
    adls = one(conn, "INSERT INTO reference.location_type (location_type_name) VALUES ('ADLS') RETURNING location_type_id")
    for env in ("dev", "prod"):
        env_id = one(conn, """INSERT INTO reference.environment (environment_code, environment_name)
                              VALUES (%s, %s) RETURNING environment_id""", (env, env.title()))
        conn.execute(
            """INSERT INTO core.connection_location (connection_id, location_type_id, environment_id,
                   connection_location_storage_account, connection_location_secret_reference,
                   connection_location_container, connection_location_path)
               VALUES (%s, %s, %s, 'acct', 'secret', 'raw', %s)""",
            (cat.erp_db, adls, env_id, f"/{env}"),
        )

    name, data = export(conn, cat.eve, cat.erp, ["ConnectionLocation", "Connection"], "prod")
    book = read(data)

    assert name == "Erp_GDS_Metadata_prod.xlsx"
    assert list(book) == ["Connection", "ConnectionLocation"]
    assert [r["ConnectionLocationPath"] for r in book["ConnectionLocation"][1]] == ["/prod"]
    # Columns only GDS keeps are there, blank, so the loader's merge finds every column it reads.
    connection = book["Connection"][1][0]
    assert (connection["ConnectionCode"], connection["ConnectionStartHour"]) == ("erp_db", None)


def pipeline(cat, member_group_active=True):
    """ERP's copy of VBAK to Bronze orders in copy group daily, a process loading Silver order, and member group
    plants with one member."""
    conn = cat.conn
    op = one(conn, "INSERT INTO reference.data_operation (data_operation_name) VALUES ('Append') RETURNING data_operation_id")
    notebook = one(conn, "INSERT INTO reference.process_type (process_type_name) VALUES ('Notebook') RETURNING process_type_id")
    erp_system, silver_zone = conn.execute(
        """SELECT c.system_id, (SELECT zone_id FROM reference.zone WHERE lower(zone_code) = 'silver')
             FROM core.connection AS c WHERE c.connection_id = %s""", (cat.erp_db,)).fetchone()
    group = one(conn, """INSERT INTO core.copy_group (tenant_id, system_id, copy_group_name)
                         VALUES (%s, %s, 'daily') RETURNING copy_group_id""", (cat.erp, erp_system))
    pair = one(conn, """INSERT INTO core.ingestion_object_mapping (source_object_id, target_object_id)
                        VALUES (%s, %s) RETURNING ingestion_object_mapping_id""", (cat.erp_source, cat.erp_bronze))
    conn.execute("""INSERT INTO core.copy (copy_group_id, ingestion_object_mapping_id, source_data_operation_id,
                                           target_data_operation_id) VALUES (%s, %s, %s, %s)""", (group, pair, op, op))
    process_group = one(conn, """INSERT INTO core.process_group (tenant_id, system_id, zone_id, copy_group_id, process_group_name)
                                 VALUES (%s, %s, %s, %s, 'silver load') RETURNING process_group_id""",
                        (cat.erp, erp_system, silver_zone, group))
    conn.execute("""INSERT INTO core.process (process_group_id, connection_id, object_id, process_type_id,
                                              process_execution_order, process_location, process_executable)
                    VALUES (%s, %s, %s, %s, 1, '/notebooks', 'load_order')""",
                 (process_group, cat.gds_us, cat.erp_silver, notebook))
    members = one(conn, """INSERT INTO core.member_group (tenant_id, system_id, member_group_name,
                                                          member_group_initial_load_date, is_active)
                           VALUES (%s, %s, 'plants', '2024-01-31', %s) RETURNING member_group_id""",
                  (cat.erp, erp_system, member_group_active))
    conn.execute("""INSERT INTO core.member (member_group_id, member_code, member_name, member_description,
                                             member_attribute_name) VALUES (%s, '1000', 'Hamburg', 'NA', 'WERKS')""",
                 (members,))


def test_copies_and_processes_name_their_tables_and_an_empty_sheet_keeps_its_headings(cat):
    pipeline(cat, member_group_active=False)

    _, data = export(cat.conn, cat.eve, cat.erp, ["Copy", "Process", "MemberGroup"])
    book = read(data)

    copy = book["Copy"][1][0]
    assert [copy[f"Source{c}"] for c in ("TenantName", "ConnectionCode", "ObjectSchema", "ObjectName")] == [
        "Erp", "erp_db", "sap", "VBAK"]
    assert [copy[f"Target{c}"] for c in ("TenantName", "ConnectionCode", "ObjectSchema", "ObjectName")] == [
        "Gds", "gds_us", "bronze_erp", "orders"]
    process = book["Process"][1][0]
    assert (process["ProcessGroupTenantName"], process["ProcessGroupZoneName"]) == ("Erp", "Silver")
    assert (process["TenantName"], process["ConnectionCode"], process["ObjectName"]) == ("Gds", "gds_us", "order")
    # The only member group is switched off, so the sheet has no rows, but still every heading.
    headings, rows = book["MemberGroup"]
    assert rows == [] and "MemberGroupInitialLoadDate" in headings


def test_reference_sheets_name_rows_by_name(cat):
    book = read(export(cat.conn, cat.eve, cat.erp, ["Zone", "ObjectType"])[1])
    assert {"Source", "Bronze", "Silver", "Gold"} <= {r["ZoneName"] for r in book["Zone"][1]}
    assert book["ObjectType"][0] == ["ObjectTypeName", "ObjectTypeDescription"]  # GDS keeps no IsActive here


def test_someone_outside_the_tenant_cannot_export_it(cat):
    with pytest.raises(NotFound):
        export(cat.conn, cat.gus, cat.erp, ["Tenant"])


# --- Import ---------------------------------------------------------------------------------------------------------

def sheet(headings, *rows):
    """A sheet for workbook.write: each row given as {heading: cell}, the other cells blank."""
    return headings, [[row.get(h) for h in headings] for row in rows]


def headings(cat, *sheets):
    """The headings of the sheets, as an export writes them."""
    return {name: h for name, (h, _) in read(export(cat.conn, cat.eve, cat.erp, sheets)[1]).items()}


ORDERS = {"TenantName": "Gds", "SystemCode": "GDS_US", "ConnectionCode": "gds_us", "ObjectSchema": "bronze_erp",
          "ObjectName": "orders", "ObjectTypeName": "Table", "ZoneName": "Bronze"}


def test_an_exported_workbook_imports_as_a_draft_that_changes_nothing(cat, ben):
    column(cat.conn, cat.erp_source, "VBELN", 1, nullable=False)
    column(cat.conn, cat.erp_source, "ERDAT", 2)
    pipeline(cat)

    name, data = export(cat.conn, ben, cat.erp, list(IMPORTED))
    assert all(not s["problems"] for s in check(cat.conn, ben, cat.erp, data)["sheets"])
    change_set_id = draft(cat.conn, ben, cat.erp, name, data)

    found = change_sets.get_change_set(cat.conn, ben, change_set_id, kind="metadata")
    assert found["metadata_change_set_title"] == "GDS import · Erp_GDS_Metadata_dev.xlsx"
    assert {part: (c["unchanged"], c["added"] + c["changed"] + c["switched_off"]) for part, c in found["counts"].items()} == {
        "object": (4, 0), "attribute": (2, 0), "ingestion_object_mapping": (1, 0), "copy_group": (1, 0), "copy": (1, 0),
        "member_group": (1, 0), "member": (1, 0), "process_group": (1, 0), "process": (1, 0)}


def test_the_check_names_each_rule_and_skips_the_sheets_it_does_not_import(cat, ben):
    h = headings(cat, "ObjectBronze", "CopyGroup", "Member")
    data = workbook.write({
        "Zone": sheet(["ZoneName"], {"ZoneName": "Bronze"}),
        "ObjectBronze": sheet(h["ObjectBronze"], ORDERS | {"ObjectDescription": "Orders", "AttributeName": "ID"},
                              ORDERS | {"ObjectDescription": "Order lines", "AttributeName": "LINE"},
                              ORDERS | {"TenantName": "Contoso", "ObjectName": "items", "AttributeName": "ID"},
                              ORDERS | {"TenantName": "Contoso", "ObjectName": "items", "AttributeName": "QTY"}),
        "CopyGroup": sheet(h["CopyGroup"], {"TenantName": "Gds", "SystemCode": "ERP_DB", "CopyGroupName": "daily"}),
        "Member": sheet([c for c in h["Member"] if c != "MemberAttributeName"]),
        "Purge": sheet(["PurgeGroupName"]),
    })

    found = check(cat.conn, cat.eve, cat.erp, data)

    assert found["skipped"] == [{"sheet": "Zone", "why": "Reference is export only"},
                                {"sheet": "Purge", "why": "Not an Atlas table"}]
    assert {s["sheet"]: [(p["rule_id"], p["count"], p["items"]) for p in s["problems"]] for s in found["sheets"]} == {
        "ObjectBronze": [("IMPORT-002", 1, [["bronze_erp.orders", "ObjectDescription", "2 and 3"]]),
                         ("IMPORT-003", 2, [["Contoso", "4 and 5"]])],
        # A copy group is the tenant's own, so the data lake tenant is another tenant here.
        "CopyGroup": [("IMPORT-003", 1, [["Gds", "2"]])],
        "Member": [("IMPORT-001", 1, [["MemberAttributeName"]])],
    }
    with pytest.raises(ValueError):
        draft(cat.conn, ben, cat.erp, "Erp_GDS_Metadata_dev.xlsx", data)
    assert one(cat.conn, "SELECT count(*) FROM application.metadata_change_set") == 0


def test_cells_written_the_gds_way_come_in_as_atlas_keeps_them(cat, ben):
    pipeline(cat)
    cat.conn.execute("INSERT INTO reference.object_type (object_type_code, object_type_name) VALUES ('vw', 'View')")
    h = headings(cat, "ObjectBronze", "Member")
    items = ORDERS | {"ObjectName": "items", "ObjectTypeName": " view ", "ZoneName": "BRONZE", "AttributeDataType": "int"}
    data = workbook.write({
        "ObjectBronze": sheet(h["ObjectBronze"],
                              items | {"AttributeName": "ID", "AttributeOrdinalPosition": "1",
                                       "AttributeNullability": "NOT NULLABLE", "IsNaturalKey": "yes"},
                              items | {"AttributeName": "QTY", "AttributeOrdinalPosition": 2.0,
                                       "AttributeNullability": "true"},
                              ORDERS | {"AttributeName": "NA"}),  # a table without columns
        "Member": sheet(h["Member"], {"TenantName": "Erp", "SystemCode": "ERP_DB", "MemberGroupName": "plants",
                                      "MemberCode": "2000"}),
    })

    change_set_id = draft(cat.conn, ben, cat.erp, "Erp_GDS_Metadata_dev.xlsx", data)
    assert change_sets.apply(cat.conn, ben, change_set_id, kind="metadata") == []

    columns = cat.conn.execute(
        """SELECT o.object_name, t.object_type_code, a.attribute_name, a.attribute_ordinal_position,
                  a.attribute_nullability, a.is_natural_key
             FROM core.attribute AS a JOIN core.object AS o USING (object_id) JOIN reference.zone AS z USING (zone_id)
             JOIN reference.object_type AS t USING (object_type_id)
            WHERE o.object_schema = 'bronze_erp' AND lower(z.zone_code) = 'bronze' ORDER BY 1, 4""").fetchall()
    assert columns == [("items", "vw", "ID", 1, False, True), ("items", "vw", "QTY", 2, True, False)]
    member = cat.conn.execute("SELECT member_name, member_description, is_active FROM core.member "
                              "WHERE member_code = '2000'").fetchone()
    assert member == ("NA", "NA", True)
