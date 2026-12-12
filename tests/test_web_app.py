"""Tests for the web backend, web_app/backend/app.py (step 4a2), on the demo data (database/demo/).

The routes are thin doors into core/, so these tests check what only the door can get wrong: that every route is
refused for someone without access (proving it goes through `require`), that refusals come back with the right HTTP
status and rule ID, and that the whole scope loop works through HTTP. The database connection is the test's own,
rolled back at the end.
"""

from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook

from tests_helpers import apply_scope_draft, check_scope_draft, make_scope_draft
from core import change_sets, gds, runs, workbook
from core.tenant_lock import take_lock
from web_app.backend.app import app, database

SAP_VBAK = {"tenant_code": "ACME", "system_code": "SAP_ERP", "connection_code": "sap_erp",
            "object_schema": "sap", "object_name": "VBAK", "is_active": True, "is_locked": False}
SF_ACCOUNT = {"tenant_code": "ACME", "system_code": "SALESFORCE_CRM", "connection_code": "salesforce_crm",
              "object_schema": "salesforce", "object_name": "Account", "is_active": True, "is_locked": False}
SCOPE_DOC = {"project_input_scope": [SAP_VBAK]}
WORKBOOK = workbook.write({"Zone": (["ZoneName"], [])})  # a file a route takes as it is, sent as the body
SILVER = {"tenant_code": "GDS", "system_code": "GDS_US", "connection_code": "gds_us",
          "object_schema": "silver_sales", "object_name": "sales_order", "is_active": True, "is_locked": False}


@pytest.fixture
def web(demo_data):
    """A client for the app on the test's connection, and a way to call it as a given demo email."""
    d = demo_data
    d.conn.execute("INSERT INTO security.principal (principal_email, principal_display_name) "
                   "VALUES ('olly@demo.local', 'Olly (no access)')")
    take_lock(d.conn, d.ben, d.acme)
    d.draft = make_scope_draft(d.conn, d.ben, d.sales, [SAP_VBAK], "A draft")
    assert apply_scope_draft(d.conn, d.ben, make_scope_draft(d.conn, d.ben, d.sales, [SAP_VBAK], "VBAK")) == []
    d.run = runs.start_run(d.conn, d.ben, d.sales, "object_enrichment")
    d.prompt = d.conn.execute("SELECT min(prompt_id) FROM application.prompt").fetchone()[0]
    entity = d.conn.execute("""INSERT INTO workflow.operational_entity (project_id, operational_entity_schema_name,
                                                                        operational_entity_name)
                               VALUES (%s, 'silver_sales', 'SalesOrder') RETURNING operational_entity_id""",
                            (d.sales,)).fetchone()[0]
    d.conn.execute("""INSERT INTO workflow.operational_object_mapping (operational_entity_id, system_id,
                                                                       operational_object_mapping_tables)
                      SELECT %s, system_id, '[]' FROM core.system WHERE system_code = 'SAP_ERP'""", (entity,))  # to export
    d.conn.execute("UPDATE application.run SET run_status = 'failed', completed_time = now(), "
                   "failure_message = 'Test.' WHERE run_id = %s", (d.run,))

    def use_test_connection():
        yield d.conn

    app.dependency_overrides[database] = use_test_connection
    client = TestClient(app)

    def call(email, method, path, **kwargs):
        if isinstance(kwargs.get("json"), bytes):  # a file, sent as it is
            kwargs["content"] = kwargs.pop("json")
        return client.request(method, path, headers={"X-Forwarded-Email": email}, **kwargs)

    d.call = call
    yield d
    app.dependency_overrides.clear()


# Every /api route as the app names it, with an example body. `change` routes need CHANGE; the rest need READ.
ROUTES = [
    ("GET", "/api/me", None, "me"),
    ("GET", "/api/tenants/{tenant_id}/tables", None, "read"),
    ("GET", "/api/tenants/{tenant_id}/projects", None, "read"),
    ("POST", "/api/tenants/{tenant_id}/projects", {"project_name": "New"}, "change"),
    ("GET", "/api/tenants/{tenant_id}/systems", None, "read"),
    ("GET", "/api/tenants/{tenant_id}/members", None, "manage"),
    ("PUT", "/api/tenants/{tenant_id}/members", {"principal_email": "asha@demo.local", "tenant_role": "viewer"}, "manage"),
    ("PUT", "/api/tenants/{tenant_id}/catalog-lock", {"is_locked": False}, "manage"),
    ("PUT", "/api/projects/{project_id}/lock", {"is_locked": False}, "manage"),
    ("GET", "/api/tenants/{tenant_id}/metadata", None, "read"),
    ("GET", "/api/tenants/{tenant_id}/metadata/{group}/{sheet}", None, "read"),
    ("GET", "/api/tenants/{tenant_id}/metadata-columns", None, "read"),
    ("GET", "/api/tenants/{tenant_id}/gds-workbook", None, "read"),
    ("POST", "/api/tenants/{tenant_id}/gds-workbook/export", {"sheets": ["Zone"]}, "read"),
    ("POST", "/api/tenants/{tenant_id}/gds-workbook/check", WORKBOOK, "read"),
    ("POST", "/api/tenants/{tenant_id}/gds-workbook/draft", WORKBOOK, "change"),
    ("GET", "/api/tenants/{tenant_id}/lock", None, "read"),
    ("POST", "/api/tenants/{tenant_id}/lock", {}, "change"),
    ("DELETE", "/api/tenants/{tenant_id}/lock", None, "change"),
    ("POST", "/api/tenants/{tenant_id}/lock/override", None, "change"),
    ("GET", "/api/projects/{project_id}", None, "read"),
    ("GET", "/api/projects/{project_id}/scope", None, "read"),
    ("GET", "/api/projects/{project_id}/columns", None, "read"),
    ("GET", "/api/projects/{project_id}/records/{part}", None, "read"),
    ("POST", "/api/projects/{project_id}/change-sets", {"title": "x", "documents": SCOPE_DOC}, "change"),
    ("GET", "/api/tenants/{tenant_id}/change-sets", None, "read"),
    ("GET", "/api/tenants/{tenant_id}/metadata-change-sets", None, "read"),
    ("GET", "/api/change-sets/{kind}/{change_set_id}", None, "read"),
    ("GET", "/api/change-sets/{kind}/{change_set_id}/changes", None, "read"),
    ("GET", "/api/change-sets/{kind}/{change_set_id}/problems", None, "read"),
    ("POST", "/api/change-sets/{kind}/{change_set_id}/take-out", {"part": "project_input_scope", "record": 0}, "change"),
    ("POST", "/api/change-sets/{kind}/{change_set_id}/apply", None, "change"),
    ("POST", "/api/change-sets/{kind}/{change_set_id}/reject", None, "change"),
    ("POST", "/api/projects/{project_id}/runs", {"project_workflow": "object_enrichment"}, "change"),
    ("GET", "/api/projects/{project_id}/runs", None, "read"),
    ("GET", "/api/projects/{project_id}/subject-areas/run-order", None, "read"),
    ("GET", "/api/runs/{run_id}", None, "read"),
    ("GET", "/api/runs/{run_id}/events", None, "read"),
    ("POST", "/api/runs/{run_id}/cancel", None, "change"),
    ("GET", "/api/models", None, "me"),
    ("GET", "/api/tenants/{tenant_id}/prompts", None, "read"),
    ("GET", "/api/tenants/{tenant_id}/prompts/{prompt_id}", None, "read"),
    ("POST", "/api/tenants/{tenant_id}/prompts/{prompt_id}/copy", {"prompt_name": "Mine"}, "change"),
    ("POST", "/api/tenants/{tenant_id}/prompts/{prompt_id}/versions", {"system_prompt": "S", "instruction_prompt": "I"}, "change"),
    ("PUT", "/api/tenants/{tenant_id}/prompts/{prompt_id}/default", {"is_default": True}, "manage"),
    ("POST", "/api/projects/{project_id}/load-order/{model}", None, "change"),
    ("POST", "/api/projects/{project_id}/mapping-workbook/export", {"layer": "Silver", "system_code": "SAP_ERP"}, "read"),
    ("POST", "/api/projects/{project_id}/mapping-workbook/check", WORKBOOK, "read"),
    ("POST", "/api/projects/{project_id}/mapping-workbook/draft", WORKBOOK, "change"),
]


def routes(d):
    """The routes with the demo's ids filled in: tenant ACME, project Sales, and Ben's draft."""
    filled = []
    for method, path, body, kind in ROUTES:
        path = path.format(tenant_id=d.acme, project_id=d.sales, change_set_id=d.draft, kind="project",
                           part="project_input_scope", run_id=d.run, model="operational",
                           prompt_id=d.prompt, group="reference", sheet="Zones")
        query = {"/changes": "?part=project_input_scope", "/columns": "?object_schema=sap&object_name=VBAK",
                 "/gds-workbook/draft": "?file_name=Acme.xlsx",
                 "/mapping-workbook/check": "?layer=Silver&file_name=Sales_Silver_Mapping_SAP_ERP.xlsx"}
        query["/mapping-workbook/draft"] = query["/mapping-workbook/check"]
        query["/metadata-columns"] = query["/columns"]
        filled.append((method, path + next((q for end, q in query.items() if path.endswith(end)), ""), body, kind))
    return filled


def test_every_api_route_is_in_the_route_list():
    """A new route must be added to ROUTES above, so the refusal tests below cover it."""
    in_app = {(method, route.path) for route in app.routes if route.path.startswith("/api")
              for method in route.methods}
    assert in_app == {(method, path) for method, path, _, _ in ROUTES}


def test_every_api_route_refuses_someone_not_signed_in(web):
    for method, path, body, _ in routes(web):
        for email in ("", "nobody@demo.local"):
            assert web.call(email, method, path, json=body).status_code == 401, (method, path, email)


def test_every_tenant_route_is_not_found_for_someone_without_access(web):
    for method, path, body, kind in routes(web):
        if kind == "me":
            continue
        answer = web.call("olly@demo.local", method, path, json=body)
        assert (answer.status_code, answer.json()["rule_id"]) == (404, "ACCESS-001"), (method, path)


def test_every_change_route_is_refused_for_a_viewer(web):
    for method, path, body, kind in routes(web):
        if kind != "change":
            continue
        answer = web.call("asha@demo.local", method, path, json=body)
        assert (answer.status_code, answer.json()["rule_id"]) == (403, "ACCESS-002"), (method, path)


def test_a_viewer_can_use_every_read_route(web):
    for method, path, body, kind in routes(web):
        if kind in ("read", "me"):
            assert web.call("asha@demo.local", method, path, json=body).status_code == 200, (method, path)


def test_someone_elses_lock_is_refused_with_who_holds_it(web):
    answer = web.call("cara@demo.local", "POST", f"/api/projects/{web.sales}/change-sets",
                      json={"title": "x", "documents": SCOPE_DOC})
    assert answer.status_code == 403
    assert answer.json()["rule_id"] == "ACCESS-003"
    assert "Ben (Developer)" in answer.json()["message"]


def test_a_record_of_the_wrong_shape_is_422(web):
    answer = web.call("ben@demo.local", "POST", f"/api/projects/{web.sales}/change-sets",
                      json={"title": "x", "documents": {"project_input_scope": [{"object_name": "VBAK"}]}})
    assert answer.status_code == 422


def test_me_shows_the_user_and_their_tenants(web):
    body = web.call("BEN@demo.local", "GET", "/api/me").json()
    assert body["user"]["display_name"] == "Ben (Developer)"
    assert [(t["tenant_code"], t["role"]) for t in body["tenants"]] == [("ACME", "developer"), ("GDS", "viewer")]


def test_a_gds_export_comes_as_a_file_named_for_its_tenant_and_environment(web):
    answer = web.call("asha@demo.local", "POST", f"/api/tenants/{web.acme}/gds-workbook/export",
                      json={"sheets": ["Zone", "Tenant"], "environment": "prod"})
    assert answer.headers["content-disposition"] == 'attachment; filename="Acme Retail_GDS_Metadata_prod.xlsx"'
    assert load_workbook(BytesIO(answer.content)).sheetnames == ["Zone", "Tenant"]


def test_a_mapping_export_comes_as_a_file_named_for_its_project_layer_and_system(web):
    path = f"/api/projects/{web.sales}/mapping-workbook/export"
    answer = web.call("asha@demo.local", "POST", path, json={"layer": "Silver", "system_code": "SAP_ERP"})
    assert answer.headers["content-disposition"] == 'attachment; filename="Sales_Silver_Mapping_SAP_ERP.xlsx"'
    assert load_workbook(BytesIO(answer.content)).sheetnames == ["SalesOrder"]
    answer = web.call("asha@demo.local", "POST", path, json={"layer": "Gold", "system_code": "SAP_ERP"})
    assert (answer.status_code, answer.json()["message"]) == (422, "SAP_ERP has no active Gold mapping to export.")


def test_a_mapping_export_imported_through_http_is_a_draft_that_changes_nothing(web):
    export = web.call("ben@demo.local", "POST", f"/api/projects/{web.sales}/mapping-workbook/export",
                      json={"layer": "Silver", "system_code": "SAP_ERP"})
    path = f"/api/projects/{web.sales}/mapping-workbook"
    params = {"layer": "Silver", "file_name": "Sales_Silver_Mapping_SAP_ERP.xlsx"}
    found = web.call("ben@demo.local", "POST", f"{path}/check", params=params, content=export.content).json()
    assert found == {"sheets": [{"sheet": "SalesOrder", "rows": 0, "problems": []}]}
    answer = web.call("ben@demo.local", "POST", f"{path}/draft", params=params, content=export.content)
    assert answer.status_code == 201
    counts = change_sets.get_change_set(web.conn, web.ben, answer.json()["change_set_id"])["counts"]
    assert counts == {"operational_object_mapping": {"added": 0, "changed": 0, "switched_off": 0, "unchanged": 1}}
    copy = params | {"file_name": "Sales_Silver_Mapping_SAP_ERP (1).xlsx"}
    answer = web.call("ben@demo.local", "POST", f"{path}/check", params=copy, content=export.content)
    assert (answer.status_code, answer.json()["rule_id"]) == (403, "IMPORT-005")


def test_the_demo_catalog_exported_and_imported_through_http_is_a_draft_that_changes_nothing(web):
    export = web.call("ben@demo.local", "POST", f"/api/tenants/{web.acme}/gds-workbook/export",
                      json={"sheets": list(gds.IMPORTED)})
    answer = web.call("ben@demo.local", "POST", f"/api/tenants/{web.acme}/gds-workbook/draft",
                      params={"file_name": "Acme Retail_GDS_Metadata_dev.xlsx"}, content=export.content)
    assert answer.status_code == 201
    counts = change_sets.get_change_set(web.conn, web.ben, answer.json()["change_set_id"], kind="metadata")["counts"]
    assert counts["attribute"]["unchanged"] > 0
    assert sum(c["added"] + c["changed"] + c["switched_off"] for c in counts.values()) == 0, counts


def test_the_project_runs_newest_first_as_many_as_asked(web):
    newer = runs.start_run(web.conn, web.ben, web.sales, "object_enrichment")
    path = f"/api/projects/{web.sales}/runs"
    assert [r["run_id"] for r in web.call("ben@demo.local", "GET", path).json()] == [newer, web.run]
    assert [r["run_id"] for r in web.call("ben@demo.local", "GET", path, params={"limit": 1}).json()] == [newer]


def test_the_scope_loop_through_http(web):
    ben = lambda method, path, **kw: web.call("ben@demo.local", method, path, **kw)  # noqa: E731

    tables = ben("GET", f"/api/tenants/{web.acme}/tables", params={"scope_only": True}).json()
    assert tables["total"] == 28

    made = ben("POST", f"/api/projects/{web.sales}/change-sets",
               json={"title": "Sales scope", "documents": {"project_input_scope": [SAP_VBAK, SF_ACCOUNT, SILVER]}})
    assert made.status_code == 201
    draft_id = made.json()["change_set_id"]
    review = f"/api/change-sets/project/{draft_id}"

    draft = ben("GET", review).json()
    assert (draft["project_change_set_title"], draft["project_change_set_status"]) == ("Sales scope", "draft")
    # VBAK is in scope already (the fixture applied it), so its record changes nothing
    assert draft["counts"] == {"project_input_scope": {"added": 2, "changed": 0, "switched_off": 0, "unchanged": 1}}
    changes = ben("GET", f"{review}/changes", params={"part": "project_input_scope"}).json()
    assert [c["record"]["object_name"] for c in changes["changes"]] == ["Account", "sales_order"]
    problems = ben("GET", f"{review}/problems").json()
    assert problems["can_apply"] is False
    # silver_sales.sales_order is a Silver table, and silver_sales is also the project's Silver schema
    assert [(p["rule_id"], p["record"]) for p in problems["problems"]] == [("SCOPE-001", 2), ("PROJECT-001", 2)]

    refused = ben("POST", f"{review}/apply").json()
    assert refused["applied"] is False and refused["problems"][0]["rule_id"] == "SCOPE-001"
    assert ben("POST", f"{review}/reject").json() == {"rejected": True, "problems": []}

    draft_id = ben("POST", f"/api/projects/{web.sales}/change-sets",
                   json={"title": "Sales scope",
                         "documents": {"project_input_scope": [SAP_VBAK, SF_ACCOUNT]}}).json()["change_set_id"]
    assert ben("POST", f"/api/change-sets/project/{draft_id}/apply").json() == {"applied": True, "problems": []}
    assert len(ben("GET", f"/api/projects/{web.sales}/records/project_input_scope").json()) == 2

    scope = ben("GET", f"/api/projects/{web.sales}/scope").json()
    assert [(t["object_schema"], t["object_name"]) for t in scope] == [("salesforce", "Account"), ("sap", "VBAK")]

    assert ben("DELETE", f"/api/tenants/{web.acme}/lock").json() == {"released": True}
    assert ben("GET", f"/api/tenants/{web.acme}/lock").json() == {"lock": None}


def test_health_needs_no_sign_in(web):
    answer = TestClient(app).get("/health")
    assert answer.status_code == 200
    assert answer.json()["status"] == "ok"


def test_a_failure_of_the_server_tells_the_page_what_failed(web, monkeypatch):
    def broken(*args, **kwargs):
        raise RuntimeError("the database refused it")

    monkeypatch.setattr("web_app.backend.app.change_sets.get_change_set", broken)
    answer = TestClient(app, raise_server_exceptions=False).get(f"/api/change-sets/project/{web.draft}",
                                                               headers={"X-Forwarded-Email": "ben@demo.local"})
    assert (answer.status_code, answer.json()) == (500, {"message": "The server failed: RuntimeError: the database refused it"})
