"""Tests for database/manual/project_settings.sql, the file Maaz runs by hand to set the naming instructions, SCD types
and audit columns of the projects it names. Run here on the demo data, with the demo project in place of the first
placeholder line; the second placeholder line matches no project."""

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SQL = (ROOT / "database" / "manual" / "project_settings.sql").read_text(encoding="utf-8")


def test_the_named_project_gets_the_settings_and_a_new_version_each_time(demo_data):
    d = demo_data
    sql = SQL.replace("('<tenant code>', '<project name>')", "('acme', ' sales ')")  # matched as the app matches names
    assert d.conn.execute(sql).fetchall() == [("Sales", 2)]
    assert d.conn.execute(sql).fetchall() == [("Sales", 3)]  # safe to run again
    saved = d.conn.execute(
        """SELECT operational_entity_scd_type, dimensional_entity_scd_type, operational_naming_instructions,
                  dimensional_naming_instructions, jsonb_array_length(operational_audit_columns),
                  jsonb_array_length(dimensional_audit_columns), dimensional_audit_columns -> 10 ->> 'name'
             FROM project.project_config WHERE project_id = %s""", (d.sales,)).fetchone()
    assert saved[:2] == ("type_1", "type_2") and saved[4:] == (8, 11, "IsCurrent")
    assert "<Entity>ID (CustomerID in Customer)" in saved[2] and "<Name>Key (CustomerKey in DimCustomer" in saved[3]
