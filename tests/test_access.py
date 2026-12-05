"""Tests for core/access.py: the pass and fail examples of ACCESS-001 to 004 and 010, CHANGE-SET-004 and 011.

The demo rows come from the `demo` fixture in conftest.py.
"""

import pytest

from core.access import CHANGE, MANAGE_TENANT, READ, list_members, require, set_catalog_lock, set_member
from core.projects import set_project_lock
from core.problems import NotFound, Refused


def refused(rule_id, call, kind=Refused):
    """Assert the call is refused by the given rule, and return the problem."""
    with pytest.raises(kind) as info:
        call()
    assert info.value.rule_id == rule_id
    return info.value


# --- ACCESS-001 · You can only see a tenant you have access to -----------------------------------------------------


def test_access_001_member_reads_own_tenant_and_project(demo):
    access = require(demo.conn, demo.asha, demo.contoso, READ, project_id=demo.retail)
    assert access.role == "viewer"


def test_access_001_anyone_reads_a_global_tenant_as_viewer(demo):
    assert require(demo.conn, demo.olly, demo.shared, READ).role == "viewer"


def test_access_001_member_keeps_own_role_in_a_global_tenant(demo):
    assert require(demo.conn, demo.ben, demo.shared, READ).role == "developer"


def test_access_001_super_admin_is_tenant_admin_everywhere(demo):
    assert require(demo.conn, demo.sam, demo.fabrikam, READ).role == "tenant_admin"


def test_access_001_other_private_tenant_is_not_found(demo):
    refused("ACCESS-001", lambda: require(demo.conn, demo.asha, demo.fabrikam, READ), NotFound)


def test_access_001_project_of_another_tenant_is_not_found(demo):
    refused("ACCESS-001", lambda: require(demo.conn, demo.asha, demo.contoso, READ, project_id=demo.hr), NotFound)


def test_access_001_switched_off_user_is_refused(demo):
    refused("ACCESS-001", lambda: require(demo.conn, demo.ina, demo.contoso, READ))


def test_access_001_switched_off_tenant_is_not_found(demo):
    demo.conn.execute("UPDATE core.tenant SET is_active = FALSE WHERE tenant_id = %s", (demo.contoso,))
    refused("ACCESS-001", lambda: require(demo.conn, demo.sam, demo.contoso, READ), NotFound)


def test_access_001_removed_member_is_not_found(demo):
    demo.conn.execute(
        "DELETE FROM security.tenant_principal_access WHERE tenant_id = %s AND principal_id = %s",
        (demo.contoso, demo.asha),
    )
    refused("ACCESS-001", lambda: require(demo.conn, demo.asha, demo.contoso, READ), NotFound)


# --- ACCESS-002 · Every action needs a role that is allowed to do it -----------------------------------------------


def test_access_002_viewer_cannot_change(demo):
    problem = refused("ACCESS-002", lambda: require(demo.conn, demo.asha, demo.contoso, CHANGE, demo.retail))
    assert "needs Developer" in problem.message


def test_access_002_developer_cannot_manage_tenant(demo):
    problem = refused("ACCESS-002", lambda: require(demo.conn, demo.ben, demo.contoso, MANAGE_TENANT))
    assert "needs Tenant Admin" in problem.message


def test_access_002_outsider_in_global_tenant_cannot_change(demo):
    refused("ACCESS-002", lambda: require(demo.conn, demo.olly, demo.shared, CHANGE, taking_lock=True))


def test_access_002_tenant_admin_manages_without_the_lock(demo):
    assert require(demo.conn, demo.cara, demo.contoso, MANAGE_TENANT).role == "tenant_admin"


# --- ACCESS-003 · Every change needs the tenant lock, and you must hold it -----------------------------------------


def test_access_003_developer_with_the_lock_can_change(demo):
    demo.lock(demo.contoso, demo.ben)
    assert require(demo.conn, demo.ben, demo.contoso, CHANGE, project_id=demo.retail).role == "developer"


def test_access_003_no_lock_means_take_it_first(demo):
    problem = refused("ACCESS-003", lambda: require(demo.conn, demo.ben, demo.contoso, CHANGE, demo.retail))
    assert "Take the lock" in problem.message


def test_access_003_someone_else_holds_the_lock(demo):
    demo.lock(demo.contoso, demo.cara)
    problem = refused("ACCESS-003", lambda: require(demo.conn, demo.ben, demo.contoso, CHANGE, demo.retail))
    assert "locked by Cara until" in problem.message


def test_access_003_an_ended_lock_counts_as_no_lock(demo):
    demo.lock(demo.contoso, demo.ben, minutes=-5)
    refused("ACCESS-003", lambda: require(demo.conn, demo.ben, demo.contoso, CHANGE, demo.retail))


def test_access_003_super_admin_needs_the_lock_too(demo):
    refused("ACCESS-003", lambda: require(demo.conn, demo.sam, demo.contoso, CHANGE, demo.retail))


def test_access_003_taking_the_lock_does_not_need_the_lock(demo):
    assert require(demo.conn, demo.ben, demo.contoso, CHANGE, taking_lock=True).role == "developer"


def test_access_003_reading_does_not_need_the_lock(demo):
    demo.lock(demo.contoso, demo.cara)
    require(demo.conn, demo.ben, demo.contoso, READ, project_id=demo.retail)


# --- ACCESS-004 · The MCP server and the Bridge need MCP access in that tenant -------------------------------------


def test_access_004_member_with_mcp_access_can_use_mcp(demo):
    require(demo.conn, demo.ben, demo.contoso, READ, project_id=demo.retail, via_mcp=True)


def test_access_004_tenant_admin_without_mcp_access_is_refused(demo):
    refused("ACCESS-004", lambda: require(demo.conn, demo.cara, demo.contoso, READ, via_mcp=True))


def test_access_004_without_mcp_access_the_web_app_still_works(demo):
    require(demo.conn, demo.asha, demo.contoso, READ)
    refused("ACCESS-004", lambda: require(demo.conn, demo.asha, demo.contoso, READ, via_mcp=True))


def test_access_004_super_admin_always_has_mcp_access(demo):
    require(demo.conn, demo.sam, demo.contoso, READ, via_mcp=True)


def test_access_004_reader_of_a_global_tenant_has_no_mcp_access(demo):
    refused("ACCESS-004", lambda: require(demo.conn, demo.olly, demo.shared, READ, via_mcp=True))


def test_access_004_outsider_gets_not_found_before_mcp_refusal(demo):
    refused("ACCESS-001", lambda: require(demo.conn, demo.olly, demo.contoso, READ, via_mcp=True), NotFound)


# --- ACCESS-010 · Running SQL on Databricks through MCP needs SQL access in that tenant ------------------------------


def sql_access(demo, email, on):
    set_member(demo.conn, demo.cara, demo.contoso, email, sql_access_enabled=on)


def test_access_010_mcp_access_alone_does_not_run_sql(demo):
    require(demo.conn, demo.ben, demo.contoso, READ, via_mcp=True)
    refused("ACCESS-010", lambda: require(demo.conn, demo.ben, demo.contoso, READ, via_mcp=True, running_sql=True))
    sql_access(demo, "ben@contoso.com", True)
    require(demo.conn, demo.ben, demo.contoso, READ, via_mcp=True, running_sql=True)


def test_access_010_any_role_with_both_switches_runs_sql(demo):
    set_member(demo.conn, demo.cara, demo.contoso, "asha@contoso.com", mcp_access_enabled=True, sql_access_enabled=True)
    assert require(demo.conn, demo.asha, demo.contoso, READ, via_mcp=True, running_sql=True).role == "viewer"


def test_access_010_sql_access_without_mcp_access_is_refused_by_access_004(demo):
    sql_access(demo, "cara@contoso.com", True)
    refused("ACCESS-004", lambda: require(demo.conn, demo.cara, demo.contoso, READ, via_mcp=True, running_sql=True))


def test_access_010_super_admin_always_has_sql_access(demo):
    require(demo.conn, demo.sam, demo.contoso, READ, via_mcp=True, running_sql=True)


# --- CHANGE-SET-004 and 011 · Locked projects and catalogs cannot change -------------------------------------------


def test_change_set_004_locked_project_cannot_change(demo):
    demo.lock(demo.contoso, demo.ben)
    demo.conn.execute("UPDATE project.project SET is_locked = TRUE WHERE project_id = %s", (demo.retail,))
    problem = refused("CHANGE-SET-004", lambda: require(demo.conn, demo.ben, demo.contoso, CHANGE, demo.retail))
    assert "Retail is locked" in problem.message


def test_change_set_004_locked_project_can_still_be_read(demo):
    demo.conn.execute("UPDATE project.project SET is_locked = TRUE WHERE project_id = %s", (demo.retail,))
    require(demo.conn, demo.asha, demo.contoso, READ, project_id=demo.retail)


def test_change_set_011_locked_catalog_cannot_change(demo):
    demo.lock(demo.contoso, demo.ben)
    demo.conn.execute("UPDATE core.tenant SET is_metadata_locked = TRUE WHERE tenant_id = %s", (demo.contoso,))
    problem = refused("CHANGE-SET-011", lambda: require(demo.conn, demo.ben, demo.contoso, CHANGE))
    assert "Contoso's catalog is locked" in problem.message


def test_change_set_011_locked_catalog_leaves_project_work_alone(demo):
    demo.lock(demo.contoso, demo.ben)
    demo.conn.execute("UPDATE core.tenant SET is_metadata_locked = TRUE WHERE tenant_id = %s", (demo.contoso,))
    require(demo.conn, demo.ben, demo.contoso, CHANGE, project_id=demo.retail)


def test_tenant_admin_can_unlock_a_locked_project_without_the_lock(demo):
    demo.conn.execute("UPDATE project.project SET is_locked = TRUE WHERE project_id = %s", (demo.retail,))
    require(demo.conn, demo.cara, demo.contoso, MANAGE_TENANT, project_id=demo.retail)


def test_a_tenant_admin_lists_the_members_and_a_developer_is_refused(demo):
    members = list_members(demo.conn, demo.cara, demo.contoso)
    assert [(m["principal_display_name"], m["tenant_role"], m["mcp_access_enabled"], m["is_active"]) for m in members] == [
        ("Asha", "viewer", False, True), ("Ben", "developer", True, True), ("Cara", "tenant_admin", False, True), ("Ina", "developer", False, False)]
    with pytest.raises(Refused) as refused:
        list_members(demo.conn, demo.ben, demo.contoso)
    assert refused.value.rule_id == "ACCESS-002"


def test_each_member_says_who_added_them(demo):
    demo.conn.execute("UPDATE security.tenant_principal_access SET granted_by_principal_id = %s WHERE principal_id = %s",
                      (demo.cara, demo.ina))
    members = list_members(demo.conn, demo.cara, demo.contoso)
    assert [(m["principal_display_name"], m["granted_by_display_name"]) for m in members] == [
        ("Asha", "Sam"), ("Ben", "Sam"), ("Cara", "Sam"), ("Ina", "Cara")]
    assert all(m["granted_time"] is not None for m in members)



# --- Tenant Access: saved at once by a Tenant Admin, without the tenant lock (Nov 29, Maaz) --------------------------


def roles(demo):
    return {m["principal_display_name"]: (m["tenant_role"], m["mcp_access_enabled"], m["sql_access_enabled"])
            for m in list_members(demo.conn, demo.cara, demo.contoso)}


def test_a_tenant_admin_changes_a_role_and_mcp_access_without_the_lock(demo):
    set_member(demo.conn, demo.cara, demo.contoso, " BEN@contoso.com", tenant_role="viewer")
    assert roles(demo)["Ben"] == ("viewer", True, False)  # MCP and SQL access left as they were
    set_member(demo.conn, demo.cara, demo.contoso, "ben@contoso.com", mcp_access_enabled=False)
    assert roles(demo)["Ben"] == ("viewer", False, False)
    set_member(demo.conn, demo.cara, demo.contoso, "ben@contoso.com", sql_access_enabled=True)
    assert roles(demo)["Ben"] == ("viewer", False, True)
    refused("ACCESS-002", lambda: require(demo.conn, demo.ben, demo.contoso, CHANGE))  # the new role counts at once


def test_only_a_tenant_admin_changes_members_and_only_members_of_the_tenant(demo):
    refused("ACCESS-002", lambda: set_member(demo.conn, demo.ben, demo.contoso, "asha@contoso.com", tenant_role="developer"))
    refused("ACCESS-001", lambda: set_member(demo.conn, demo.cara, demo.contoso, "nobody@contoso.com", tenant_role="viewer"), NotFound)
    with pytest.raises(ValueError):
        set_member(demo.conn, demo.cara, demo.contoso, "asha@contoso.com", tenant_role="architect")
    assert roles(demo)["Asha"] == ("viewer", False, False)


def test_the_catalog_lock_stops_catalog_changes_until_a_tenant_admin_opens_it(demo):
    demo.lock(demo.contoso, demo.ben)
    set_catalog_lock(demo.conn, demo.cara, demo.contoso, True)
    refused("CHANGE-SET-011", lambda: require(demo.conn, demo.ben, demo.contoso, CHANGE))
    refused("ACCESS-002", lambda: set_catalog_lock(demo.conn, demo.ben, demo.contoso, False))
    set_catalog_lock(demo.conn, demo.cara, demo.contoso, False)
    require(demo.conn, demo.ben, demo.contoso, CHANGE)


def test_a_project_lock_stops_changes_to_the_project_until_a_tenant_admin_opens_it(demo):
    demo.lock(demo.contoso, demo.ben)
    set_project_lock(demo.conn, demo.cara, demo.retail, True)
    refused("CHANGE-SET-004", lambda: require(demo.conn, demo.ben, demo.contoso, CHANGE, project_id=demo.retail))
    refused("ACCESS-002", lambda: set_project_lock(demo.conn, demo.ben, demo.retail, False))
    set_project_lock(demo.conn, demo.cara, demo.retail, False)
    require(demo.conn, demo.ben, demo.contoso, CHANGE, project_id=demo.retail)
