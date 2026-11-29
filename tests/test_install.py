"""Tests for the app logins (database/install/90_roles.sql) and scripts/db_install.py (step 5d).

The apps connect as gds_web_runtime and gds_mcp_runtime on Azure. These tests run the whole scope loop as each login,
so a missing grant shows up here and not on Azure, check that 99_verify_install.sql notices a missing grant, and
install into a new empty database the way db_install.py does on Azure.
"""

import importlib.util
import sys

import psycopg
import pytest

from conftest import ROOT, local_db
from tests_helpers import apply_scope_draft, check_scope_draft, make_scope_draft
from core.projects import current_scope
from core.tenant_lock import release_lock, take_lock

_spec = importlib.util.spec_from_file_location("db_install", ROOT / "scripts" / "db_install.py")
db_install = importlib.util.module_from_spec(_spec)
sys.modules.setdefault("local_db", local_db)  # db_install imports it by name, as it does when run as a script
_spec.loader.exec_module(db_install)

SAP_VBAK = {"tenant_code": "ACME", "system_code": "SAP_ERP", "connection_code": "sap_erp",
            "object_schema": "sap", "object_name": "VBAK", "is_active": True, "is_locked": False}


@pytest.mark.parametrize("login, via_mcp", [("gds_web_runtime", False), ("gds_mcp_runtime", True)])
def test_each_app_login_can_run_the_scope_loop(demo_data, login, via_mcp):
    d = demo_data
    d.conn.execute(f"SET LOCAL ROLE {login}")

    take_lock(d.conn, d.ben, d.acme, via_mcp=via_mcp)
    draft = make_scope_draft(d.conn, d.ben, d.sales, [SAP_VBAK], "Add VBAK", via_mcp=via_mcp)
    assert apply_scope_draft(d.conn, d.ben, draft, via_mcp=via_mcp) == []
    release_lock(d.conn, d.ben, d.acme, via_mcp=via_mcp)

    assert [t.object_name for t in current_scope(d.conn, d.ben, d.sales, via_mcp=via_mcp)] == ["VBAK"]
    assert d.conn.execute("SELECT current_user").fetchone()[0] == login


def test_install_check_names_a_missing_grant(conn):
    conn.execute("REVOKE INSERT ON core.tenant FROM gds_web_runtime")

    with pytest.raises(psycopg.errors.RaiseException, match="login gds_web_runtime cannot insert core.tenant"):
        conn.execute((ROOT / "database" / "install" / "99_verify_install.sql").read_text())


def test_install_check_names_a_workflow_table_without_is_active(conn):
    conn.execute("ALTER TABLE workflow.operational_link DROP COLUMN is_active")

    with pytest.raises(psycopg.errors.RaiseException, match="missing is_active: workflow.operational_link"):
        conn.execute((ROOT / "database" / "install" / "99_verify_install.sql").read_text())


def test_db_install_fills_an_empty_database_refuses_a_second_time_and_runs_chosen_files_again(monkeypatch):
    name = "gds_install_test"
    with local_db.connect("postgres") as admin:
        admin.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
        admin.execute(f'CREATE DATABASE "{name}"')
    for variable, value in {"HOST": local_db.HOST, "PORT": local_db.PORT, "DATABASE": name, "USER": local_db.USER,
                            "SSLMODE": "disable"}.items():
        monkeypatch.setattr(db_install, variable, value)
    monkeypatch.setattr(db_install.getpass, "getpass", lambda prompt: local_db.PASSWORD)
    dsn = f"host={local_db.HOST} port={local_db.PORT} user={local_db.USER} password={local_db.PASSWORD} dbname={name}"
    try:
        db_install.main([])

        with psycopg.connect(dsn) as conn:
            zones = {row[0] for row in conn.execute("SELECT lower(btrim(zone_code)) FROM reference.zone")}
            users = conn.execute("SELECT count(*) FROM security.principal").fetchone()[0]
            providers = {row[0] for row in conn.execute("""SELECT p.agent_provider_code FROM reference.agent_model AS m
                                                         JOIN reference.agent_provider AS p USING (agent_provider_id)
                                                        WHERE m.is_active""")}
        assert zones == {"source", "bronze", "silver", "gold"}  # seed ran
        assert users == 0  # no demo data
        assert providers == {"foundry_openai"}  # the test models are switched off

        with pytest.raises(psycopg.errors.RaiseException, match="Not a clean database"):
            db_install.main([])

        with psycopg.connect(dsn, autocommit=True) as conn:
            conn.execute("DELETE FROM reference.zone WHERE lower(btrim(zone_code)) = 'gold'")
            conn.execute("DELETE FROM application.prompt_version WHERE prompt_id = (SELECT min(prompt_id) FROM application.prompt)")
        db_install.main(["04_zone.sql", "prompts"])  # no preflight: it would refuse this database

        with psycopg.connect(dsn) as conn:
            gold = conn.execute("SELECT count(*) FROM reference.zone WHERE lower(btrim(zone_code)) = 'gold'").fetchone()[0]
            without_version = conn.execute("""SELECT count(*) FROM application.prompt AS p WHERE NOT EXISTS
                                                  (SELECT 1 FROM application.prompt_version AS v
                                                    WHERE v.prompt_id = p.prompt_id)""").fetchone()[0]
        assert (gold, without_version) == (1, 0)
    finally:
        with local_db.connect("postgres") as admin:
            admin.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
