"""Tests for core/metadata.py: the tenant's catalog read as sheets for the Metadata page, on the test catalog of
conftest.py (ERP owns a Source table on its own connection and Bronze, Silver and Gold copies on the lake's)."""

import pytest

from core.metadata import read_sheet, sheets
from core.problems import NotFound


def test_a_reference_sheet_lists_codes_and_names_without_ids(cat):
    zones = read_sheet(cat.conn, cat.eve, cat.erp, "reference", "Zones")
    assert {z["zone_code"].strip().lower() for z in zones} >= {"source", "bronze", "silver", "gold"}
    assert not any(k.endswith("_id") for z in zones for k in z)


def test_connections_are_the_tenants_own_and_tables_are_the_tables_it_owns(cat):
    assert [c["connection_code"] for c in read_sheet(cat.conn, cat.eve, cat.erp, "foundational", "Connections")] == ["erp_db"]
    names = sorted(t["object_name"] for t in read_sheet(cat.conn, cat.eve, cat.erp, "tables", "All tables"))
    assert names == ["VBAK", "fact_order", "order", "orders"]
    assert [t["object_name"] for t in read_sheet(cat.conn, cat.eve, cat.erp, "tables", "Bronze")] == ["orders"]


def test_every_sheet_reads(cat):
    for group, names in sheets().items():
        for name in names:
            read_sheet(cat.conn, cat.eve, cat.erp, group, name)


def test_an_unknown_sheet_or_an_outsider_is_not_found(cat):
    with pytest.raises(NotFound):
        read_sheet(cat.conn, cat.eve, cat.erp, "reference", "Nothing")
    with pytest.raises(NotFound):
        read_sheet(cat.conn, cat.gus, cat.erp, "reference", "Zones")
