"""Tests for core/catalog.py: which tables a person sees from a tenant (step 3c, SCOPE-001, SCOPE-002).

The catalog follows the example agreed with Maaz: ERP owns a Source table on its own connection, and its Bronze,
Silver and Gold tables sit on the GDS US connection of the data lake tenant GDS, still owned by ERP. Shared is a
global tenant with one Bronze table; Fabrikam is another private tenant. The catalog is the `cat` fixture and the
people the `demo` fixture, both in conftest.py; Eve is a member of ERP only, Gus of GDS only.
"""

import pytest

from core.catalog import is_scope_tenant, is_scope_zone, list_systems, list_tables
from core.problems import NotFound, Refused


def ids(page):
    return [t.object_id for t in page.tables]


def by_id(page):
    return {t.object_id: t for t in page.tables}


def test_member_sees_their_tenants_tables_in_every_zone_including_those_in_the_lake(cat):
    page = list_tables(cat.conn, cat.eve, cat.erp)
    assert ids(page) == [cat.erp_source, cat.erp_bronze, cat.shared_bronze, cat.erp_silver, cat.erp_gold]
    assert by_id(page)[cat.erp_bronze].source_tenant_code == "ERP"
    assert by_id(page)[cat.erp_bronze].connection_code == "gds_us"
    assert by_id(page)[cat.erp_bronze].connection_tenant_code == "GDS"  # the lake's connection, ERP's table
    assert by_id(page)[cat.erp_source].connection_tenant_code == "ERP"


def test_member_of_the_lake_tenant_does_not_see_other_tenants_tables(cat):
    page = list_tables(cat.conn, cat.gus, cat.gds)
    assert ids(page) == [cat.shared_bronze]  # GDS owns no tables; only the global one shows


def test_global_tables_are_listed_and_marked(cat):
    page = by_id(list_tables(cat.conn, cat.eve, cat.erp))
    assert page[cat.shared_bronze].is_global is True
    assert page[cat.shared_bronze].source_tenant_name == "Shared"
    assert page[cat.erp_bronze].is_global is False


def test_another_private_tenants_tables_never_appear(cat):
    for who, tenant in [(cat.eve, cat.erp), (cat.gus, cat.gds), (cat.demo.sam, cat.erp)]:
        page = list_tables(cat.conn, who, tenant, include_switched_off=True)
        assert cat.fabrikam_bronze not in ids(page)


def test_an_inactive_global_tenants_tables_do_not_appear(cat):
    cat.conn.execute("UPDATE core.tenant SET is_active = FALSE WHERE tenant_id = %s", (cat.demo.shared,))
    assert cat.shared_bronze not in ids(list_tables(cat.conn, cat.eve, cat.erp))


def test_zone_filter(cat):
    page = list_tables(cat.conn, cat.eve, cat.erp, zones=["Bronze", "gold"])
    assert ids(page) == [cat.erp_bronze, cat.shared_bronze, cat.erp_gold]


def test_search_finds_a_schema_name_or_system_ignoring_case(cat):
    assert ids(list_tables(cat.conn, cat.eve, cat.erp, search="vbak")) == [cat.erp_source]
    assert ids(list_tables(cat.conn, cat.eve, cat.erp, search="BRONZE_ERP.ord")) == [cat.erp_bronze]
    assert ids(list_tables(cat.conn, cat.eve, cat.erp, search="erp_db")) == [cat.erp_source]


def test_system_filter(cat):
    assert ids(list_tables(cat.conn, cat.eve, cat.erp, system_code="erp_db")) == [cat.erp_source]
    assert cat.erp_source not in ids(list_tables(cat.conn, cat.eve, cat.erp, system_code="GDS_US"))


def test_tenant_filter_keeps_the_tables_one_tenant_owns(cat):
    assert ids(list_tables(cat.conn, cat.eve, cat.erp, source_tenant_id=cat.demo.shared)) == [cat.shared_bronze]
    assert ids(list_tables(cat.conn, cat.eve, cat.erp, source_tenant_id=cat.erp)) == [
        cat.erp_source, cat.erp_bronze, cat.erp_silver, cat.erp_gold]


def test_systems_are_those_the_zone_and_tenant_filters_tables_come_from(cat):
    """Shared's calendar sits on the lake with no lineage, so its system is GDS_US, though Shared has no connection.
    A system or a search does not narrow the systems, so the System box keeps every one to pick."""
    assert list_tables(cat.conn, cat.eve, cat.erp).systems == ["ERP_DB", "GDS_US"]
    assert list_tables(cat.conn, cat.eve, cat.erp, zones=["source"]).systems == ["ERP_DB"]
    assert list_tables(cat.conn, cat.eve, cat.erp, source_tenant_id=cat.demo.shared).systems == ["GDS_US"]
    assert list_tables(cat.conn, cat.eve, cat.erp, system_code="erp_db", search="vbak").systems == ["ERP_DB", "GDS_US"]


def test_a_bronze_copy_comes_from_its_sources_system_once_the_lineage_says_so(cat):
    assert by_id(list_tables(cat.conn, cat.eve, cat.erp))[cat.erp_bronze].source_system_code == "GDS_US"
    cat.conn.execute("INSERT INTO core.ingestion_object_mapping (source_object_id, target_object_id) VALUES (%s, %s)",
                     (cat.erp_source, cat.erp_bronze))
    bronze = by_id(list_tables(cat.conn, cat.eve, cat.erp))[cat.erp_bronze]
    assert (bronze.system_code, bronze.source_system_code) == ("GDS_US", "ERP_DB")  # the row key keeps the lake's
    assert ids(list_tables(cat.conn, cat.eve, cat.erp, system_code="erp_db")) == [cat.erp_source, cat.erp_bronze]


def test_unknown_zone_is_refused(cat):
    with pytest.raises(ValueError, match="platinum"):
        list_tables(cat.conn, cat.eve, cat.erp, zones=["platinum"])


def test_can_scope_follows_scope_001_and_002(cat):
    page = by_id(list_tables(cat.conn, cat.eve, cat.erp))
    assert {object_id: t.can_scope for object_id, t in page.items()} == {
        cat.erp_source: True,
        cat.erp_bronze: True,
        cat.shared_bronze: True,  # a global tenant's Bronze table (SCOPE-002)
        cat.erp_silver: False,  # SCOPE-001
        cat.erp_gold: False,
    }


def test_scope_only_filter(cat):
    page = list_tables(cat.conn, cat.eve, cat.erp, scope_only=True)
    assert ids(page) == [cat.erp_source, cat.erp_bronze, cat.shared_bronze]
    assert page.total == 3


def test_switched_off_table_is_hidden_unless_asked_for(cat):
    old = cat.table(cat.gds_us, cat.erp, "bronze", "bronze_erp", "old_orders", active=False)
    assert old not in ids(list_tables(cat.conn, cat.eve, cat.erp))
    page = by_id(list_tables(cat.conn, cat.eve, cat.erp, include_switched_off=True))
    assert page[old].is_active is False
    assert page[cat.erp_bronze].is_active is True


def test_table_on_a_switched_off_connection_is_hidden_unless_asked_for(cat):
    cat.conn.execute("UPDATE core.connection SET is_active = FALSE WHERE connection_id = %s", (cat.erp_db,))
    assert cat.erp_source not in ids(list_tables(cat.conn, cat.eve, cat.erp))
    page = by_id(list_tables(cat.conn, cat.eve, cat.erp, include_switched_off=True))
    assert page[cat.erp_source].is_active is False


def test_paging_50_at_a_time_in_a_stable_order(cat):
    for n in range(115):  # with ERP's 4 and Shared's 1, 120 tables in all
        cat.table(cat.erp_db, cat.erp, "source", "sap", f"T{n:03d}")
    pages = [list_tables(cat.conn, cat.eve, cat.erp, page=n) for n in (1, 2, 3, 4)]
    assert [len(p.tables) for p in pages] == [50, 50, 20, 0]
    assert {p.total for p in pages} == {120}
    listed = [t for p in pages for t in p.tables]
    assert len({t.object_id for t in listed}) == 120
    zones = ("source", "bronze", "silver", "gold")
    order = [(zones.index(t.zone_code), t.object_schema.lower(), t.object_name.lower()) for t in listed]
    assert order == sorted(order)
    assert ids(list_tables(cat.conn, cat.eve, cat.erp, page=2)) == ids(pages[1])


@pytest.mark.parametrize("page", [0, -1, 1.5, True])
def test_bad_page_is_refused(cat, page):
    with pytest.raises(ValueError):
        list_tables(cat.conn, cat.eve, cat.erp, page=page)


def test_outsider_gets_not_found(cat):
    with pytest.raises(NotFound) as info:
        list_tables(cat.conn, cat.gus, cat.erp)
    assert info.value.rule_id == "ACCESS-001"


def test_mcp_without_mcp_access_is_refused(cat):
    with pytest.raises(Refused) as info:
        list_tables(cat.conn, cat.eve, cat.erp, via_mcp=True)
    assert info.value.rule_id == "ACCESS-004"


# --- The two scope rules on their own, with the examples from docs/rules/scope.md ------------------------------------


@pytest.mark.parametrize(("zone", "allowed"), [("source", True), ("Bronze", True), ("silver", False), ("gold", False)])
def test_scope_001_only_source_and_bronze(zone, allowed):
    assert is_scope_zone(zone) is allowed


def test_scope_002_own_tenant_or_global_only():
    contoso, shared, fabrikam = 1, 2, 3
    assert is_scope_tenant(contoso, "private", project_tenant_id=contoso) is True  # Retail scopes a Contoso table
    assert is_scope_tenant(shared, "global", project_tenant_id=contoso) is True  # or a table of the global tenant Shared
    assert is_scope_tenant(fabrikam, "private", project_tenant_id=contoso) is False  # never another private tenant's


def test_a_tenants_systems_come_from_its_connections_with_or_without_tables(cat):
    """ERP's systems are those its active connections reach: CRM_API has no tables yet and still shows. The lake's
    GDS_US is the GDS tenant's connection, so it is not ERP's, and a switched-off connection's system is left out."""
    cat.connection(cat.erp, "crm_api")
    old = cat.connection(cat.erp, "old_db")
    cat.conn.execute("UPDATE core.connection SET is_active = FALSE WHERE connection_id = %s", (old,))
    assert [(s["system_code"], s["connection_count"], s["source_count"]) for s in list_systems(cat.conn, cat.eve, cat.erp)] == [
        ("CRM_API", 1, 0), ("ERP_DB", 1, 1)]


def test_a_system_counts_the_tenants_bronze_tables_that_come_from_it(cat):
    """ERP's Bronze orders is loaded from its Source VBAK on erp_db, so it counts for ERP_DB. Shared's Bronze calendar
    is loaded from VBAK too but belongs to Shared, and ERP's Silver order is not Bronze: neither counts."""
    lineage = "INSERT INTO core.ingestion_object_mapping (source_object_id, target_object_id) VALUES (%s, %s)"
    cat.conn.execute(lineage, (cat.erp_source, cat.erp_bronze))
    cat.conn.execute(lineage, (cat.erp_source, cat.shared_bronze))
    cat.conn.execute(lineage, (cat.erp_source, cat.erp_silver))
    assert [(s["system_code"], s["source_count"], s["bronze_count"]) for s in list_systems(cat.conn, cat.eve, cat.erp)] == [
        ("ERP_DB", 1, 1)]


def test_the_data_lake_tenant_lists_its_lake_without_counting_other_tenants_tables(cat):
    """ERP's, Shared's and Fabrikam's tables sit on gds_us but belong to them, so GDS counts none."""
    assert [(s["system_code"], s["source_count"], s["bronze_count"]) for s in list_systems(cat.conn, cat.gus, cat.gds)] == [
        ("GDS_US", 0, 0)]
