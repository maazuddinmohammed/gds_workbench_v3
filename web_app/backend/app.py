"""The web app's backend (FastAPI), deployed as a Databricks App (step 4a2).

Every route is a thin door into core/: it finds who you are, calls one core/ function, and returns its answer as
JSON. No route checks roles or locks itself; the core/ function calls `require` first. The route test in
tests/test_web_app.py calls every route as an outsider and as a Viewer to prove none can skip it.

Who you are: Databricks Apps send the signed-in person's email in the `X-Forwarded-Email` header. Locally, the page's
"pick a demo user" sets the same header (scripts/run_local.py, step 4a3).

Answers when core/ says no: 401 when nobody is signed in or the email is not an active user, 404 for "not found"
(ACCESS-001), 403 for any other refusal, 422 for a request of the wrong shape. Each says the rule ID.

Settings (v2's names): GDS_WEB_DATABASE_DSN (required), GDS_WEB_ENVIRONMENT, GDS_WEB_STATIC_DIR (the built page, which
this app serves at / on Databricks; locally Vite serves it instead, so it is not set). For Runs: GDS_WEB_FOUNDRY_OPENAI_BASE_URL
and GDS_WEB_FOUNDRY_API_KEY (v2's names, for Foundry), and GDS_WEB_OPENAI_API_KEY (new, Nov 28: the OpenAI API, for
testing; scripts/run_local.py sets it from OPEN_AI_KEY in .env).

On Databricks the App starts `python app.py` (web_app/app.yaml), which listens on DATABRICKS_APP_PORT (step 5c).
"""

import os
import threading
from pathlib import Path
from typing import Literal

import psycopg
from fastapi import Depends, FastAPI, Header, Query, Request
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from core import (access, catalog, change_sets, gds, load_order, mapping_workbook, metadata, profiling, projects,
                  prompts, runs, subject_areas, tenant_lock)
from core.problems import NotFound, Refused

HERE = Path(__file__).resolve().parent

app = FastAPI(title="GDS Workbench")


# --- Connection and sign-in ----------------------------------------------------------------------------------------


def database():
    """One autocommit connection per request, so each core/ call is its own transaction (docs/design.md)."""
    dsn = os.environ.get("GDS_WEB_DATABASE_DSN")
    if not dsn:
        raise RuntimeError("GDS_WEB_DATABASE_DSN is not set")
    with psycopg.connect(dsn, autocommit=True) as conn:
        yield conn


class NotSignedIn(Exception):
    pass


def signed_in(conn=Depends(database), x_forwarded_email: str | None = Header(default=None)):
    """The signed-in user, from the email Databricks Apps send. What they may do is decided by `require`."""
    user = access.find_user(conn, x_forwarded_email or "")
    if user is None:
        raise NotSignedIn()
    return user


@app.exception_handler(NotSignedIn)
def _not_signed_in(request: Request, exc: NotSignedIn):
    return JSONResponse(status_code=401, content={"message": "You are not signed in, or your user is switched off."})


@app.exception_handler(NotFound)
def _not_found(request: Request, exc: NotFound):
    return JSONResponse(status_code=404, content={"rule_id": exc.rule_id, "message": exc.message})


@app.exception_handler(Refused)
def _refused(request: Request, exc: Refused):
    return JSONResponse(status_code=403, content={"rule_id": exc.rule_id, "message": exc.message})


@app.exception_handler(Exception)
def _failed(request: Request, exc: Exception):
    """Anything else is the server's fault: the page shows what failed (Nov 30: a bare Internal Server Error sent the
    person to the App's logs). The log still keeps the whole error."""
    return JSONResponse(status_code=500, content={"message": f"The server failed: {type(exc).__name__}: {exc}"})


@app.exception_handler(ValueError)
def _bad_request(request: Request, exc: ValueError):
    return JSONResponse(status_code=422, content={"message": str(exc)})


# --- Routes --------------------------------------------------------------------------------------------------------


@app.get("/health")
def health():
    """Up, and which build: version.txt is written by scripts/build.py (step 5); running from the repo it is 'local'."""
    version_file = HERE / "version.txt"
    version = version_file.read_text().strip() if version_file.exists() else "local"
    return {"status": "ok", "version": version, "environment": os.environ.get("GDS_WEB_ENVIRONMENT", "local")}


@app.get("/api/me")
def me(user=Depends(signed_in), conn=Depends(database)):
    return {"user": user, "tenants": access.my_tenants(conn, user.principal_id)}


@app.get("/api/tenants/{tenant_id}/tables")
def tables(
    tenant_id: int,
    zones: list[str] | None = Query(default=None),
    scope_only: bool = False,
    include_switched_off: bool = False,
    page: int = 1,
    search: str | None = None,
    system_code: str | None = None,
    source_tenant_id: int | None = None,
    user=Depends(signed_in),
    conn=Depends(database),
):
    return catalog.list_tables(
        conn, user.principal_id, tenant_id, zones=zones, scope_only=scope_only,
        include_switched_off=include_switched_off, page=page, search=search, system_code=system_code,
        source_tenant_id=source_tenant_id,
    )


@app.get("/api/tenants/{tenant_id}/systems")
def systems(tenant_id: int, user=Depends(signed_in), conn=Depends(database)):
    return catalog.list_systems(conn, user.principal_id, tenant_id)


@app.get("/api/tenants/{tenant_id}/metadata")
def metadata_sheets(tenant_id: int, user=Depends(signed_in), conn=Depends(database)):
    """The Metadata page's groups and their sheets."""
    access.require(conn, user.principal_id, tenant_id, access.READ)
    return metadata.sheets()


@app.get("/api/tenants/{tenant_id}/metadata/{group}/{sheet}")
def metadata_sheet(tenant_id: int, group: str, sheet: str, user=Depends(signed_in), conn=Depends(database)):
    return metadata.read_sheet(conn, user.principal_id, tenant_id, group, sheet)


@app.get("/api/tenants/{tenant_id}/metadata-columns")
def metadata_columns(tenant_id: int, object_schema: str, object_name: str, user=Depends(signed_in), conn=Depends(database)):
    return metadata.table_columns(conn, user.principal_id, tenant_id, object_schema, object_name)


@app.get("/api/tenants/{tenant_id}/gds-workbook")
def gds_sheets(tenant_id: int, user=Depends(signed_in), conn=Depends(database)):
    """The GDS workbook's sheets by group, for the export dialog (design/shared/gds-workbook.md)."""
    access.require(conn, user.principal_id, tenant_id, access.READ)
    return gds.sheets()


class GdsExport(BaseModel):
    sheets: list[str]
    environment: str = "dev"


@app.post("/api/tenants/{tenant_id}/gds-workbook/export")
def gds_export(tenant_id: int, body: GdsExport, user=Depends(signed_in), conn=Depends(database)):
    """The chosen sheets as one GDS workbook, sent as a file to download."""
    name, data = gds.export(conn, user.principal_id, tenant_id, body.sheets, body.environment)
    return Response(data, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


async def upload(request: Request):
    """The request's body: a file the page sends as it is, such as a GDS workbook."""
    return await request.body()


@app.post("/api/tenants/{tenant_id}/gds-workbook/check")
def gds_check(tenant_id: int, user=Depends(signed_in), data: bytes = Depends(upload), conn=Depends(database)):
    """What importing the workbook would do, sheet by sheet. Nothing is saved."""
    return gds.check(conn, user.principal_id, tenant_id, data)


@app.post("/api/tenants/{tenant_id}/gds-workbook/draft", status_code=201)
def gds_draft(tenant_id: int, file_name: str, user=Depends(signed_in), data: bytes = Depends(upload),
              conn=Depends(database)):
    """The workbook, checked again, as a new metadata draft."""
    return {"change_set_id": gds.draft(conn, user.principal_id, tenant_id, file_name, data)}


@app.get("/api/tenants/{tenant_id}/members")
def members(tenant_id: int, user=Depends(signed_in), conn=Depends(database)):
    return access.list_members(conn, user.principal_id, tenant_id)


class MemberChange(BaseModel):
    principal_email: str
    tenant_role: str | None = None
    mcp_access_enabled: bool | None = None
    sql_access_enabled: bool | None = None


@app.put("/api/tenants/{tenant_id}/members")
def change_member(tenant_id: int, body: MemberChange, user=Depends(signed_in), conn=Depends(database)):
    """A member's role, MCP access or SQL access, saved at once (Tenant Access; MANAGE_TENANT, no tenant lock)."""
    access.set_member(conn, user.principal_id, tenant_id, body.principal_email, body.tenant_role, body.mcp_access_enabled,
                      body.sql_access_enabled)
    return {"changed": True}


class LockSwitch(BaseModel):
    is_locked: bool


@app.put("/api/tenants/{tenant_id}/catalog-lock")
def catalog_lock(tenant_id: int, body: LockSwitch, user=Depends(signed_in), conn=Depends(database)):
    access.set_catalog_lock(conn, user.principal_id, tenant_id, body.is_locked)
    return {"is_locked": body.is_locked}


@app.put("/api/projects/{project_id}/lock")
def project_lock(project_id: int, body: LockSwitch, user=Depends(signed_in), conn=Depends(database)):
    projects.set_project_lock(conn, user.principal_id, project_id, body.is_locked)
    return {"is_locked": body.is_locked}


@app.get("/api/tenants/{tenant_id}/projects")
def tenant_projects(tenant_id: int, user=Depends(signed_in), conn=Depends(database)):
    return projects.list_projects(conn, user.principal_id, tenant_id)


class NewProject(BaseModel):
    project_name: str
    project_description: str | None = None
    operational_schemas: list[dict] = []
    dimensional_schemas: list[dict] = []


@app.post("/api/tenants/{tenant_id}/projects", status_code=201)
def create_project(tenant_id: int, body: NewProject, user=Depends(signed_in), conn=Depends(database)):
    """A new project at version 1, saved directly (no draft: it has no version yet)."""
    return {"project_id": projects.create_project(conn, user.principal_id, tenant_id, body.project_name,
                                                  body.project_description, body.operational_schemas,
                                                  body.dimensional_schemas)}


@app.get("/api/tenants/{tenant_id}/lock")
def get_lock(tenant_id: int, user=Depends(signed_in), conn=Depends(database)):
    return {"lock": tenant_lock.current_lock(conn, user.principal_id, tenant_id)}


class TakeLock(BaseModel):
    minutes: int = tenant_lock.DEFAULT_MINUTES
    purpose: str | None = None


@app.post("/api/tenants/{tenant_id}/lock")
def take_lock(tenant_id: int, body: TakeLock, user=Depends(signed_in), conn=Depends(database)):
    return {"lock": tenant_lock.take_lock(conn, user.principal_id, tenant_id, body.minutes, body.purpose)}


@app.delete("/api/tenants/{tenant_id}/lock")
def release_lock(tenant_id: int, user=Depends(signed_in), conn=Depends(database)):
    """Release your own lock. Someone else's is refused (ACCESS-003): that is an override."""
    return {"released": tenant_lock.release_lock(conn, user.principal_id, tenant_id)}


@app.post("/api/tenants/{tenant_id}/lock/override")
def override_lock(tenant_id: int, user=Depends(signed_in), conn=Depends(database)):
    """End someone else's lock. The page asks "are you sure?" first."""
    return {"overridden": tenant_lock.override_lock(conn, user.principal_id, tenant_id)}


@app.get("/api/projects/{project_id}")
def project_detail(project_id: int, user=Depends(signed_in), conn=Depends(database)):
    return projects.get_project_detail(conn, user.principal_id, project_id)


@app.get("/api/projects/{project_id}/scope")
def scope(project_id: int, include_switched_off: bool = False, user=Depends(signed_in), conn=Depends(database)):
    return projects.current_scope(conn, user.principal_id, project_id, include_switched_off=include_switched_off)


@app.get("/api/projects/{project_id}/columns")
def table_columns(project_id: int, object_schema: str, object_name: str, user=Depends(signed_in), conn=Depends(database)):
    """The catalog columns of one scope table, for the enrichment and profiling detail pages."""
    return projects.table_columns(conn, user.principal_id, project_id, object_schema, object_name)


@app.get("/api/projects/{project_id}/records/{part}")
def records(project_id: int, part: str, user=Depends(signed_in), conn=Depends(database)):
    """The project's saved rows of one part (core/parts.py), as records."""
    return change_sets.read_records(conn, user.principal_id, project_id, part, with_times=True)


# --- Change sets: kind "project" or "metadata" (a tenant's catalog) ---------------------------------------------------


class NewDraft(BaseModel):
    title: str
    documents: dict[str, list[dict]]


@app.post("/api/projects/{project_id}/change-sets", status_code=201)
def make_draft(project_id: int, body: NewDraft, user=Depends(signed_in), conn=Depends(database)):
    """A hand edit: the records typed or clicked on a page, saved as a draft."""
    return {"change_set_id": change_sets.make_draft(conn, user.principal_id, project_id, body.documents, body.title)}


@app.get("/api/tenants/{tenant_id}/change-sets")
def list_change_sets(tenant_id: int, project_id: int | None = None, status: str | None = None,
                     user=Depends(signed_in), conn=Depends(database)):
    return change_sets.list_change_sets(conn, user.principal_id, tenant_id, project_id, status)


@app.get("/api/tenants/{tenant_id}/metadata-change-sets")
def list_metadata_change_sets(tenant_id: int, status: str | None = None, user=Depends(signed_in),
                              conn=Depends(database)):
    return change_sets.list_metadata_change_sets(conn, user.principal_id, tenant_id, status)


def known_kind(kind: str):
    if kind not in change_sets.KINDS:
        raise ValueError('A change set is of kind "project" or "metadata".')
    return kind


@app.get("/api/change-sets/{kind}/{change_set_id}")
def get_change_set(kind: str, change_set_id: int, user=Depends(signed_in), conn=Depends(database)):
    known_kind(kind)
    return change_sets.get_change_set(conn, user.principal_id, change_set_id, kind=kind)


@app.get("/api/change-sets/{kind}/{change_set_id}/changes")
def list_changes(kind: str, change_set_id: int, part: str, change: str | None = None, page: int = 1,
                 user=Depends(signed_in), conn=Depends(database)):
    known_kind(kind)
    return change_sets.list_changes(conn, user.principal_id, change_set_id, part, change, page, kind=kind)


@app.get("/api/change-sets/{kind}/{change_set_id}/problems")
def problems(kind: str, change_set_id: int, user=Depends(signed_in), conn=Depends(database)):
    known_kind(kind)
    found = change_sets.validate(conn, user.principal_id, change_set_id, kind=kind)
    return {"can_apply": not any(p.level == "blocks_apply" for p in found), "problems": found}


class TakeOut(BaseModel):
    part: str
    record: int


@app.post("/api/change-sets/{kind}/{change_set_id}/take-out")
def take_out(kind: str, change_set_id: int, body: TakeOut, user=Depends(signed_in), conn=Depends(database)):
    """Take one record out of a draft during review (C9)."""
    known_kind(kind)
    return {"problems": change_sets.take_out(conn, user.principal_id, change_set_id, body.part, body.record, kind=kind)}


@app.post("/api/change-sets/{kind}/{change_set_id}/apply")
def apply(kind: str, change_set_id: int, user=Depends(signed_in), conn=Depends(database)):
    known_kind(kind)
    found = change_sets.apply(conn, user.principal_id, change_set_id, kind=kind)
    return {"applied": not found, "problems": found}


@app.post("/api/change-sets/{kind}/{change_set_id}/reject")
def reject(kind: str, change_set_id: int, user=Depends(signed_in), conn=Depends(database)):
    known_kind(kind)
    found = change_sets.reject(conn, user.principal_id, change_set_id, kind=kind)
    return {"rejected": not found, "problems": found}


class MappingExport(BaseModel):
    layer: Literal["Silver", "Gold"]
    system_code: str


@app.post("/api/projects/{project_id}/mapping-workbook/export")
def mapping_export(project_id: int, body: MappingExport, user=Depends(signed_in), conn=Depends(database)):
    """One source system's mappings of one layer as a workbook, sent as a file to download
    (design/shared/mapping-workbook.md)."""
    name, data = mapping_workbook.export(conn, user.principal_id, project_id, body.layer, body.system_code)
    return Response(data, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


@app.post("/api/projects/{project_id}/mapping-workbook/check")
def mapping_check(project_id: int, layer: Literal["Silver", "Gold"], file_name: str, user=Depends(signed_in),
                  data: bytes = Depends(upload), conn=Depends(database)):
    """What importing the workbook on the layer's mapping page would do, sheet by sheet. Nothing is saved."""
    return mapping_workbook.check(conn, user.principal_id, project_id, layer, file_name, data)


@app.post("/api/projects/{project_id}/mapping-workbook/draft", status_code=201)
def mapping_draft(project_id: int, layer: Literal["Silver", "Gold"], file_name: str, user=Depends(signed_in),
                  data: bytes = Depends(upload), conn=Depends(database)):
    """The workbook, checked again, as a new project draft from a file import."""
    return {"change_set_id": mapping_workbook.draft(conn, user.principal_id, project_id, layer, file_name, data)}


@app.post("/api/projects/{project_id}/load-order/{model}", status_code=201)
def work_out_load_order(project_id: int, model: str, user=Depends(signed_in), conn=Depends(database)):
    """A draft with the model's load order, parents first, worked out from the links (no AI)."""
    if model not in ("operational", "dimensional"):
        raise ValueError("model is operational or dimensional")
    change_set_id, loop = load_order.make_draft(conn, user.principal_id, project_id, model)
    return {"change_set_id": change_set_id, "loop": loop}


@app.get("/api/tenants/{tenant_id}/prompts")
def list_prompts(tenant_id: int, user=Depends(signed_in), conn=Depends(database)):
    return prompts.list_prompts(conn, user.principal_id, tenant_id)


@app.get("/api/tenants/{tenant_id}/prompts/{prompt_id}")
def get_prompt(tenant_id: int, prompt_id: int, user=Depends(signed_in), conn=Depends(database)):
    """One prompt with its versions."""
    return prompts.get_prompt(conn, user.principal_id, tenant_id, prompt_id)


class PromptCopy(BaseModel):
    prompt_name: str


@app.post("/api/tenants/{tenant_id}/prompts/{prompt_id}/copy", status_code=201)
def copy_prompt(tenant_id: int, prompt_id: int, body: PromptCopy, user=Depends(signed_in), conn=Depends(database)):
    """A prompt of the tenant's own, starting from this one's latest text."""
    return {"prompt_id": prompts.copy_prompt(conn, user.principal_id, tenant_id, prompt_id, body.prompt_name)}


class PromptTexts(BaseModel):
    system_prompt: str
    instruction_prompt: str


@app.post("/api/tenants/{tenant_id}/prompts/{prompt_id}/versions", status_code=201)
def save_prompt_version(tenant_id: int, prompt_id: int, body: PromptTexts, user=Depends(signed_in),
                        conn=Depends(database)):
    return {"prompt_version_number": prompts.save_version(conn, user.principal_id, tenant_id, prompt_id,
                                                          body.system_prompt, body.instruction_prompt)}


class PromptDefault(BaseModel):
    is_default: bool


@app.put("/api/tenants/{tenant_id}/prompts/{prompt_id}/default")
def set_prompt_default(tenant_id: int, prompt_id: int, body: PromptDefault, user=Depends(signed_in),
                       conn=Depends(database)):
    prompts.set_default(conn, user.principal_id, tenant_id, prompt_id, body.is_default)
    return {"is_default": body.is_default}


# --- Runs (design/overview/run.md) ---------------------------------------------------------------------------------


def ai_credentials():
    """Where each AI provider is reached, from the app's settings (core/ never reads settings)."""
    return {
        "foundry_openai": {"base_url": os.environ.get("GDS_WEB_FOUNDRY_OPENAI_BASE_URL"),
                           "api_key": os.environ.get("GDS_WEB_FOUNDRY_API_KEY")},
        "openai": {"api_key": os.environ.get("GDS_WEB_OPENAI_API_KEY")},
    }


def secret(name):
    """A Key Vault secret's value, or None: Databricks Apps put the App's secrets in its settings, by name."""
    return os.environ.get(name)


def execute_in_background(run_id, workflow):
    """A Run works in the background, on a connection of its own, so the page can follow its log."""
    def work():
        with psycopg.connect(os.environ["GDS_WEB_DATABASE_DSN"], autocommit=True) as conn:
            if workflow == "profiling":
                profiling.execute(conn, run_id, secret)
            else:
                runs.execute(conn, run_id, ai_credentials())

    threading.Thread(target=work, daemon=True).start()


class NewRun(BaseModel):
    project_workflow: str
    request: dict = {}
    prompt_version_id: int | None = None
    agent_model_id: int | None = None
    reasoning_effort_code: str | None = None
    max_turns: int | None = None
    extra_instructions: str | None = None


@app.post("/api/projects/{project_id}/runs", status_code=201)
def start_run(project_id: int, body: NewRun, user=Depends(signed_in), conn=Depends(database)):
    if body.project_workflow == "profiling":
        run_id = profiling.start_run(conn, user.principal_id, project_id, body.request)
    else:
        run_id = runs.start_run(conn, user.principal_id, project_id, body.project_workflow, body.request,
                                body.prompt_version_id, body.agent_model_id, body.reasoning_effort_code, body.max_turns,
                                body.extra_instructions)
    execute_in_background(run_id, body.project_workflow)
    return {"run_id": run_id}


@app.get("/api/projects/{project_id}/runs")
def project_runs(project_id: int, limit: int = 20, user=Depends(signed_in), conn=Depends(database)):
    return runs.list_runs(conn, user.principal_id, project_id, limit)


@app.get("/api/projects/{project_id}/subject-areas/run-order")
def subject_area_run_order(project_id: int, user=Depends(signed_in), conn=Depends(database)):
    return subject_areas.run_order(conn, user.principal_id, project_id)


@app.get("/api/runs/{run_id}")
def get_run(run_id: int, user=Depends(signed_in), conn=Depends(database)):
    return runs.get_run(conn, user.principal_id, run_id)


@app.post("/api/runs/{run_id}/cancel")
def cancel_run(run_id: int, user=Depends(signed_in), conn=Depends(database)):
    return {"cancelled": runs.cancel_run(conn, user.principal_id, run_id)}


@app.get("/api/runs/{run_id}/events")
def run_events(run_id: int, user=Depends(signed_in), conn=Depends(database)):
    return runs.get_run(conn, user.principal_id, run_id)["events"]


@app.get("/api/models")
def models(user=Depends(signed_in), conn=Depends(database)):
    return runs.list_models(conn)


# --- The built page and the start on Databricks (step 5c) ---------------------------------------------------------

# Last, so every /api and /health route above is matched first.
if os.environ.get("GDS_WEB_STATIC_DIR"):
    app.mount("/", StaticFiles(directory=HERE / os.environ["GDS_WEB_STATIC_DIR"], html=True), name="page")


if __name__ == "__main__":
    import uvicorn

    # 0.0.0.0: Databricks Apps reach the app through their own proxy, which does the sign-in.
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("DATABRICKS_APP_PORT", "8000")))
