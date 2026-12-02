"""Tests for scripts/build.py (step 5b): the MCP upload works on its own, away from the repo.

The zip is unpacked in an empty folder and started there in a separate Python, the way App Service runs it from its
own folder, so a missing file or an import from outside the zip shows up here and not on Azure.
"""

import importlib.util
import json
import os
import re
import stat
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_spec = importlib.util.spec_from_file_location("build", os.path.join(ROOT, "scripts", "build.py"))
build = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(build)

START_FROM_ITS_OWN_FOLDER = """
import json, os, sys
os.environ.update(GDS_ENVIRONMENT="local", GDS_MCP_PUBLIC_URL="http://127.0.0.1:8001/mcp")
import app, core
from starlette.testclient import TestClient
with TestClient(app.create_app(), base_url="http://127.0.0.1:8001") as client:
    live = client.get("/health/live").json()
print(json.dumps({"live": live, "core": os.path.dirname(core.__file__)}))
"""


def test_mcp_zip_runs_from_its_own_folder_with_its_own_core(tmp_path):
    target = build.build_mcp(tmp_path / "dist")
    folder = tmp_path / "site"
    with zipfile.ZipFile(target) as archive:
        archive.extractall(folder)
        startup_mode = archive.getinfo("startup.sh").external_attr >> 16

    started = subprocess.run([sys.executable, "-c", START_FROM_ITS_OWN_FOLDER], cwd=folder, capture_output=True,
                             text=True, env={k: v for k, v in os.environ.items() if k != "PYTHONPATH"})

    assert started.returncode == 0, started.stderr
    answer = json.loads(started.stdout.strip().splitlines()[-1])
    assert answer["core"] == str((folder / "core").resolve())  # the zip's copy, not the repo's
    assert answer["live"]["status"] == "live"
    assert answer["live"]["version"] == (folder / "version.txt").read_text().strip()
    assert startup_mode & stat.S_IXUSR


def test_mcp_requirements_have_what_the_mcp_server_needs_and_not_the_web_app(tmp_path):
    with zipfile.ZipFile(build.build_mcp(tmp_path)) as archive:
        lines = archive.read("requirements.txt").decode().splitlines()
    names = {line.split("==")[0].split("[")[0] for line in lines if "==" in line and not line.startswith(" ")}
    hashes = sum(line.count("--hash=sha256:") for line in lines)

    assert {"mcp", "psycopg", "gunicorn", "uvicorn-worker"} <= names
    assert "fastapi" not in names
    assert hashes >= len(names)  # every package pinned by its hash, so App Service installs exactly these files


START_WEB_FROM_ITS_OWN_FOLDER = """
import json, os, re
# The settings app.yaml gives the App (only plain values; the DSN comes from a Databricks resource).
for name, value in re.findall(r"- name: (\\w+)\\n\\s+value: (\\S+)", open("app.yaml").read()):
    os.environ[name] = value
import app, core
from fastapi.testclient import TestClient
client = TestClient(app.app)
print(json.dumps({"health": client.get("/health").json(), "page": client.get("/").text,
                  "core": os.path.dirname(core.__file__)}))
"""


def test_web_folder_runs_from_its_own_folder_and_serves_the_built_page(tmp_path):
    folder = build.build_web(tmp_path)

    started = subprocess.run([sys.executable, "-c", START_WEB_FROM_ITS_OWN_FOLDER], cwd=folder, capture_output=True,
                             text=True, env={k: v for k, v in os.environ.items() if k != "PYTHONPATH"})

    assert started.returncode == 0, started.stderr
    answer = json.loads(started.stdout.strip().splitlines()[-1])
    assert answer["core"] == str((folder / "core").resolve())
    assert answer["health"]["version"] == (folder / "version.txt").read_text().strip()
    assert answer["health"]["environment"] == "production"
    assert "<title>Atlas</title>" in answer["page"]
    assert "X-Forwarded-Email" not in "".join(p.read_text() for p in (folder / "static").rglob("*.js"))


def test_web_requirements_have_what_the_web_app_needs_and_not_the_mcp_server(tmp_path):
    lines = (build.build_web(tmp_path) / "requirements.txt").read_text().splitlines()
    names = {line.split("==")[0].split("[")[0] for line in lines if "==" in line and not line.startswith(" ")}

    assert {"fastapi", "uvicorn", "psycopg"} <= names
    assert not {"mcp", "gunicorn"} & names


def test_plugin_zip_has_every_skill_named_as_its_folder_and_the_given_mcp_address(tmp_path):
    """VS Code loads a skill only when its `name` is its folder's name, with a description of at most 1024 characters."""
    target = build.build_plugin(tmp_path / "dist", mcp_url="http://127.0.0.1:8001/mcp")
    with zipfile.ZipFile(target) as archive:
        names = archive.namelist()
        mcp = json.loads(archive.read("atlas/.mcp.json"))
        skills = {name.split("/")[2]: archive.read(name).decode() for name in names if name.endswith("/SKILL.md")}
        archive_rules = {name.removeprefix("atlas/skills/atlas/") for name in names
                         if name.startswith(("atlas/skills/atlas/rules/", "atlas/skills/atlas/rules.md"))}
    assert {"atlas/.claude-plugin/plugin.json", "atlas/.claude-plugin/marketplace.json", "atlas/scripts/atlas.py",
            "atlas/scripts/workbench.html"} <= set(names)
    source = json.loads((build.ROOT / "plugin" / ".mcp.json").read_text())["mcpServers"]["atlas"]
    assert mcp["mcpServers"]["atlas"] == {**source, "url": "http://127.0.0.1:8001/mcp"}  # the sign-in stays as it is
    assert set(skills) == {"atlas", "atlas-evaluation"}
    assert archive_rules == {"rules.md"} | {f"rules/{p.name}" for p in (build.ROOT / "docs" / "rules").glob("*.md")}
    named = set(re.findall(r"`([\w./-]+\.md)`", skills["atlas"].split("## Reference")[1]))  # the files it sends the AI to
    assert "how-atlas-works.md" in named and {f"atlas/skills/atlas/{n}" for n in named} <= set(names)
    for folder, text in skills.items():
        head = dict(line.split(": ", 1) for line in text.split("---")[1].strip().splitlines())
        assert head["name"] == folder and len(head["description"]) <= 1024


def test_bridge_vsix_carries_what_the_extension_reads_next_to_it(tmp_path):
    """extension.js runs atlas.py, which serves workbench.html, and reads the address from mcp.json, all from its own
    folder; the manifest names the package's id and version, which VS Code checks on install."""
    target = build.build_bridge(tmp_path / "dist", mcp_url="http://127.0.0.1:8001/mcp")
    with zipfile.ZipFile(target) as archive:
        names = set(archive.namelist())
        manifest = archive.read("extension.vsixmanifest").decode()
        mcp = json.loads(archive.read("extension/mcp.json"))
        package = json.loads(archive.read("extension/package.json"))
    assert {"[Content_Types].xml", "extension/extension.js", "extension/atlas.py", "extension/workbench.html"} <= names
    assert f'Id="{package["name"]}" Version="{package["version"]}" Publisher="{package["publisher"]}"' in manifest
    assert f"extension/{package['icon']}" in names and f"<Icon>extension/{package['icon']}</Icon>" in manifest  # its icon
    assert mcp["mcpServers"]["atlas"]["url"] == "http://127.0.0.1:8001/mcp"
