"""Tests for core/projects.py: a tenant's projects and a project's current scope (step 4a2).

People from the `demo` fixture and the catalog from the `cat` fixture in conftest.py. Project Orders belongs to ERP;
Eve is a Viewer in ERP, Gus a Viewer in GDS only.
"""

import pytest

from core.problems import NotFound, Refused
from tests_helpers import apply_scope_draft, check_scope_draft, make_scope_draft
from core.projects import create_project, current_scope, get_project_detail, list_projects, table_columns


def test_projects_of_a_tenant_by_name_without_switched_off_ones(demo):
    demo.conn.execute("INSERT INTO project.project (tenant_id, project_name) VALUES (%s, 'Billing')", (demo.contoso,))
    demo.conn.execute(
        "INSERT INTO project.project (tenant_id, project_name, is_active) VALUES (%s, 'Old', FALSE)", (demo.contoso,)
    )
    assert [p.project_name for p in list_projects(demo.conn, demo.asha, demo.contoso)] == ["Billing", "Retail"]


def test_projects_of_a_tenant_you_cannot_read_are_not_found(demo):
    with pytest.raises(NotFound):
        list_projects(demo.conn, demo.olly, demo.contoso)


@pytest.fixture
def orders(cat):
    conn = cat.conn
    project = conn.execute(
        "INSERT INTO project.project (tenant_id, project_name) VALUES (%s, 'Orders') RETURNING project_id", (cat.erp,)
    ).fetchone()[0]
    for object_id, active in [(cat.shared_bronze, True), (cat.erp_source, True), (cat.erp_bronze, False)]:
        conn.execute(
            "INSERT INTO project.project_input_scope (project_id, object_id, is_active) VALUES (%s, %s, %s)",
            (project, object_id, active),
        )
    return project


def test_scope_lists_active_rows_in_zone_order_named_by_row_key(cat, orders):
    scope = current_scope(cat.conn, cat.eve, orders)
    assert [(t.zone_code, t.object_schema, t.object_name) for t in scope] == [
        ("source", "sap", "VBAK"),
        ("bronze", "bronze_shared", "calendar"),
    ]
    shared = scope[1]
    # The row key names the connection's tenant (GDS owns gds_us); the table itself belongs to Shared.
    assert (shared.tenant_code, shared.system_code, shared.connection_code, shared.source_tenant_code) == (
        "GDS", "GDS_US", "gds_us", "SHARED"
    )


def test_a_bronze_scope_table_names_the_system_its_rows_come_from(cat, orders):
    cat.conn.execute("INSERT INTO core.ingestion_object_mapping (source_object_id, target_object_id) VALUES (%s, %s)",
                     (cat.erp_source, cat.erp_bronze))
    scope = {t.object_name: t for t in current_scope(cat.conn, cat.eve, orders, include_switched_off=True)}
    assert (scope["orders"].system_code, scope["orders"].source_system_code) == ("GDS_US", "ERP_DB")  # lineage
    assert scope["calendar"].source_system_code == "GDS_US"  # a copy with no lineage keeps the lake's
    assert scope["VBAK"].source_system_code == "ERP_DB"  # a source table, its own


def test_scope_rows_taken_out_show_only_when_asked_for(cat, orders):
    scope = current_scope(cat.conn, cat.eve, orders, include_switched_off=True)
    assert [(t.object_name, t.is_active) for t in scope] == [("VBAK", True), ("orders", False), ("calendar", True)]


def test_scope_of_a_project_you_cannot_read_is_not_found(cat, orders):
    with pytest.raises(NotFound):
        current_scope(cat.conn, cat.gus, orders)
    with pytest.raises(NotFound):
        current_scope(cat.conn, cat.eve, 999_999)


def test_a_scope_row_can_be_sent_back_as_a_draft_record_without_problems(cat, orders):
    demo = cat.demo
    cat.conn.execute(
        """INSERT INTO security.tenant_principal_access (tenant_id, principal_id, tenant_role, granted_by_principal_id)
           VALUES (%s, %s, 'developer', %s)""",
        (cat.erp, demo.ben, demo.sam),
    )
    demo.lock(cat.erp, demo.ben)
    keys = ("tenant_code", "system_code", "connection_code", "object_schema", "object_name", "is_active", "is_locked")
    records = [{k: getattr(t, k) for k in keys} | {"is_locked": True} for t in current_scope(cat.conn, demo.ben, orders)]

    change_set_id = make_scope_draft(cat.conn, demo.ben, orders, records, "Lock the scope")
    assert check_scope_draft(cat.conn, demo.ben, change_set_id) == []


def test_a_scope_table_carries_its_batch_column_column_count_and_definition_and_its_columns_come_in_order(demo_data):
    d = demo_data
    d.conn.execute("INSERT INTO project.project_input_scope (project_id, object_id) "
                   "SELECT %s, object_id FROM core.object WHERE object_name = 'VBAK'", (d.sales,))
    d.conn.execute("UPDATE core.object SET batch_attribute_name = 'ERDAT' WHERE object_name = 'VBAK'")
    d.conn.execute("UPDATE core.attribute SET is_active = FALSE WHERE attribute_name = 'WAERK'")
    vbak = next(t for t in current_scope(d.conn, d.ben, d.sales) if t.object_name == "VBAK")
    assert (vbak.batch_attribute_name, vbak.column_count, vbak.object_description) == ("ERDAT", 6, "Sales order headers.")
    columns = table_columns(d.conn, d.ben, d.sales, "SAP", "vbak")
    assert [(c["attribute_name"], c["attribute_ordinal_position"]) for c in columns][:3] == [("VBELN", 1), ("AUART", 2), ("ERDAT", 3)]
    assert len(columns) == 6 and "WAERK" not in [c["attribute_name"] for c in columns]


# --- Creating a project: saved directly, at version 1 ----------------------------------------------------------------


def test_a_developer_with_the_lock_creates_a_project_with_its_schemas(demo):
    demo.lock(demo.contoso, demo.ben)
    project_id = create_project(demo.conn, demo.ben, demo.contoso, " Billing ", "Invoices and payments.",
                                [{"schema_name": "silver_billing", "description": None}], [{"schema_name": "gold_billing"}])
    project = get_project_detail(demo.conn, demo.ben, project_id)
    assert (project["project_name"], project["project_description"], project["project_version"]) == (
        "Billing", "Invoices and payments.", 1)
    assert project["project_config"]["operational_schemas"] == [{"schema_name": "silver_billing", "description": None}]
    assert "Billing" in [p.project_name for p in list_projects(demo.conn, demo.ben, demo.contoso)]


def test_creating_a_project_needs_the_lock_and_a_developer(demo):
    with pytest.raises(Refused) as no_lock:
        create_project(demo.conn, demo.ben, demo.contoso, "Billing")
    assert no_lock.value.rule_id == "ACCESS-003"
    with pytest.raises(Refused) as viewer:
        create_project(demo.conn, demo.asha, demo.contoso, "Billing")
    assert viewer.value.rule_id == "ACCESS-002"


def test_a_locked_catalog_does_not_stop_a_new_project(demo):
    demo.lock(demo.contoso, demo.ben)
    demo.conn.execute("UPDATE core.tenant SET is_metadata_locked = TRUE WHERE tenant_id = %s", (demo.contoso,))
    assert create_project(demo.conn, demo.ben, demo.contoso, "Billing") > 0


def test_a_name_the_tenant_has_or_a_silver_and_gold_schema_alike_is_refused_and_nothing_is_saved(demo):
    demo.lock(demo.contoso, demo.ben)
    with pytest.raises(ValueError, match="already has a project called retail"):
        create_project(demo.conn, demo.ben, demo.contoso, "retail")
    with pytest.raises(Refused) as same:
        create_project(demo.conn, demo.ben, demo.contoso, "Billing", None, [{"schema_name": "billing"}], [{"schema_name": "Billing"}])
    assert same.value.rule_id == "PROJECT-001"
    assert [p.project_name for p in list_projects(demo.conn, demo.ben, demo.contoso)] == ["Retail"]
