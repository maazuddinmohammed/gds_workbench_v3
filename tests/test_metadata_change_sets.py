"""Tests for metadata change sets (core/change_sets.py, kind "metadata"): a draft that changes a tenant's catalog, its
checks and its Apply, which moves the tenant's metadata version.

The catalog comes from the `cat` fixture in conftest.py: ERP owns `sap.VBAK` on its own connection `erp_db` and its
Bronze table `bronze_erp.orders` on the lake connection `gds_us` of GDS. Ben is made a Developer in ERP here.
"""

from types import SimpleNamespace

import pytest

from core import change_sets
from core.problems import Refused

VBAK = {"tenant_code": "ERP", "system_code": "ERP_DB", "connection_code": "erp_db", "object_schema": "sap", "object_name": "VBAK"}
ORDERS = {"tenant_code": "GDS", "system_code": "GDS_US", "connection_code": "gds_us", "object_schema": "bronze_erp",
          "object_name": "orders"}


@pytest.fixture
def m(cat):
    conn, demo = cat.conn, cat.demo
    conn.execute("""INSERT INTO security.tenant_principal_access (tenant_id, principal_id, tenant_role, granted_by_principal_id)
                    VALUES (%s, %s, 'developer', %s)""", (cat.erp, demo.ben, demo.sam))
    demo.lock(cat.erp, demo.ben)
    return SimpleNamespace(cat=cat, conn=conn, ben=demo.ben, erp=cat.erp)


def draft(m, documents, title="Catalog"):
    return change_sets.make_draft(m.conn, m.ben, m.erp, documents, title)


def check(m, change_set_id):
    return [(p.rule_id, p.record) for p in change_sets.validate(m.conn, m.ben, change_set_id, kind="metadata")]


def version(m):
    return m.conn.execute("SELECT tenant_metadata_version FROM core.tenant WHERE tenant_id = %s", (m.erp,)).fetchone()[0]


def test_a_metadata_draft_adds_a_column_and_describes_a_table_and_apply_moves_the_metadata_version(m):
    before = version(m)
    column = VBAK | {"attribute_name": "VBELN", "attribute_ordinal_position": 1, "attribute_data_type": "STRING",
                     "is_natural_key": True}
    table = VBAK | {"object_description": "Sales order headers."}
    change_set_id = draft(m, {"object": [table], "attribute": [column]})
    counts = change_sets.get_change_set(m.conn, m.ben, change_set_id, kind="metadata")["counts"]
    assert counts == {"object": {"added": 0, "changed": 1, "switched_off": 0, "unchanged": 0},
                      "attribute": {"added": 1, "changed": 0, "switched_off": 0, "unchanged": 0}}
    assert change_sets.apply(m.conn, m.ben, change_set_id, kind="metadata") == []
    assert version(m) == before + 1
    [saved] = change_sets.read_records(m.conn, m.ben, m.erp, "attribute")
    assert (saved["object_name"], saved["attribute_name"], saved["is_natural_key"]) == ("VBAK", "VBELN", True)
    tables = {t["object_name"]: t for t in change_sets.read_records(m.conn, m.ben, m.erp, "object")}
    assert tables["VBAK"]["object_description"] == "Sales order headers." and tables["orders"]["zone_code"] == "bronze"


def test_change_set_007_a_metadata_draft_built_on_an_older_version_is_refused(m):
    first = draft(m, {"object": [VBAK | {"object_description": "One."}]})
    second = draft(m, {"object": [ORDERS | {"object_description": "Two."}]})
    assert change_sets.apply(m.conn, m.ben, first, kind="metadata") == []
    assert [p.rule_id for p in change_sets.apply(m.conn, m.ben, second, kind="metadata")] == ["CHANGE-SET-007"]


def test_change_set_011_a_locked_catalog_takes_no_metadata_draft(m):
    m.conn.execute("UPDATE core.tenant SET is_metadata_locked = TRUE WHERE tenant_id = %s", (m.erp,))
    with pytest.raises(Refused) as info:
        draft(m, {"object": [VBAK | {"object_description": "Locked."}]})
    assert info.value.rule_id == "CHANGE-SET-011"


def test_change_set_003_a_column_of_a_table_the_tenant_does_not_own_is_unknown(m):
    shared = ORDERS | {"object_schema": "bronze_shared", "object_name": "calendar", "attribute_name": "day",
                       "attribute_ordinal_position": 1, "attribute_data_type": "DATE"}
    assert check(m, draft(m, {"attribute": [shared]})) == [("CHANGE-SET-003", 0)]


def test_catalog_002_a_new_source_table_on_another_tenants_connection_is_stopped(m):
    stray = ORDERS | {"object_schema": "sap", "object_name": "KNA1", "zone_code": "Source", "object_type_code": "table"}
    assert check(m, draft(m, {"object": [stray]})) == [("CATALOG-002", 0)]
    own = VBAK | {"object_name": "KNA1", "zone_code": "source", "object_type_code": "table"}
    assert check(m, draft(m, {"object": [own]})) == []


def test_a_draft_holds_the_parts_of_a_project_or_of_a_catalog_not_both(m):
    with pytest.raises(ValueError, match="not both"):
        change_sets.well_formed({"object": [VBAK], "project_input_scope": [VBAK]})


def prefixed(prefix, table):
    return {prefix + k: v for k, v in table.items()}


def test_lineage_from_a_source_table_to_its_bronze_copy_column_by_column(m):
    columns = [VBAK | {"attribute_name": "VBELN", "attribute_ordinal_position": 1, "attribute_data_type": "STRING"},
               ORDERS | {"attribute_name": "vbeln", "attribute_ordinal_position": 1, "attribute_data_type": "STRING"}]
    tables = prefixed("source_", VBAK) | prefixed("target_", ORDERS)
    documents = {"attribute": columns, "ingestion_object_mapping": [tables],
                 "ingestion_attribute_mapping": [tables | {"source_attribute_name": "VBELN", "target_attribute_name": "vbeln"}]}
    assert change_sets.apply(m.conn, m.ben, draft(m, documents), kind="metadata") == []
    [lineage] = change_sets.read_records(m.conn, m.ben, m.erp, "ingestion_object_mapping")
    assert (lineage["source_object_name"], lineage["target_object_name"]) == ("VBAK", "orders")
    [pair] = change_sets.read_records(m.conn, m.ben, m.erp, "ingestion_attribute_mapping")
    assert (pair["source_attribute_name"], pair["target_attribute_name"]) == ("VBELN", "vbeln")
    unknown = tables | {"source_attribute_name": "NOPE", "target_attribute_name": "vbeln"}
    assert check(m, draft(m, {"ingestion_attribute_mapping": [unknown]})) == [("CHANGE-SET-003", 0)]


def test_copy_and_member_groups_with_their_copies_and_members(m):
    for name in ("full", "append"):
        m.conn.execute("INSERT INTO reference.data_operation (data_operation_name) VALUES (%s)", (name,))
    tables = prefixed("source_", VBAK) | prefixed("target_", ORDERS)
    copy_group = {"system_code": "ERP_DB", "copy_group_name": "daily", "is_member_group_required": False}
    copy = {"system_code": "ERP_DB", "copy_group_name": "daily", **tables, "source_data_operation_name": "full",
            "target_data_operation_name": "append", "copy_source_order": 1}
    member_group = {"system_code": "ERP_DB", "member_group_name": "companies", "member_group_initial_load_date": "2026-01-01"}
    member = {"system_code": "ERP_DB", "member_group_name": "companies", "member_code": "1000", "member_name": "Main"}
    documents = {"ingestion_object_mapping": [tables], "copy_group": [copy_group], "copy": [copy],
                 "member_group": [member_group], "member": [member]}
    assert change_sets.apply(m.conn, m.ben, draft(m, documents), kind="metadata") == []
    [saved] = change_sets.read_records(m.conn, m.ben, m.erp, "copy")
    assert (saved["copy_group_name"], saved["source_object_name"], saved["target_data_operation_name"]) == ("daily", "VBAK", "append")
    [group] = change_sets.read_records(m.conn, m.ben, m.erp, "member_group")
    again = draft(m, {"member_group": [group | {"member_group_initial_load_date": "2026-01-01"}]})  # a date as text
    assert change_sets.get_change_set(m.conn, m.ben, again, kind="metadata")["counts"]["member_group"]["unchanged"] == 1
    other = member | {"member_group_name": "nobody"}
    assert check(m, draft(m, {"member": [other]})) == [("CHANGE-SET-003", 0)]


def test_a_process_group_and_its_process_name_their_group_connection_and_table(m):
    m.conn.execute("INSERT INTO reference.process_type (process_type_name) VALUES ('notebook')")
    process_group = {"system_code": "ERP_DB", "zone_code": "Bronze", "process_group_name": "load to bronze",
                     "copy_group_name": "daily", "process_group_dependency_order": 1}
    process = {"system_code": "ERP_DB", "zone_code": "bronze", "process_group_name": "load to bronze",
               "process_execution_order": 1, "process_location": "/jobs", "process_executable": "load.py",
               "process_tenant_code": "GDS", "process_system_code": "GDS_US", "process_connection_code": "gds_us",
               **prefixed("table_", ORDERS), "process_type_name": "notebook"}
    documents = {"copy_group": [{"system_code": "ERP_DB", "copy_group_name": "daily"}],
                 "process_group": [process_group], "process": [process]}
    assert change_sets.apply(m.conn, m.ben, draft(m, documents), kind="metadata") == []
    [saved] = change_sets.read_records(m.conn, m.ben, m.erp, "process")
    assert (saved["process_group_name"], saved["process_connection_code"], saved["table_object_name"]) == (
        "load to bronze", "gds_us", "orders")
    [group] = change_sets.read_records(m.conn, m.ben, m.erp, "process_group")
    assert (group["zone_code"], group["copy_group_name"]) == ("bronze", "daily")
