"""Tests for the helper script, plugin/scripts/atlas.py: what a pull leaves in the folder, what a push sends, and what
the Local Workbench's server lets the page read. Links are file:// addresses, as from the local MCP server."""

import importlib.util
import io
import json
import threading
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

import pytest

_spec = importlib.util.spec_from_file_location("atlas", Path(__file__).parent.parent / "plugin" / "scripts" / "atlas.py")
atlas = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(atlas)

SNAPSHOT = {
    "gds.json": json.dumps({"kind": "project", "tenant_code": "ACME", "project_name": "Sales", "project_version": 7}),
    "README.md": "# Sales\n",
    "scope.jsonl": '{"object_schema": "sap", "object_name": "VBAK"}\n',
    "tables/sap/VBAK.rows": "attribute_name|attribute_data_type\nVBELN|string\n",
    "silver/silver_sales/SalesOrder/entity.jsonl": '{"file": "entity"}\n',
    "silver/silver_sales/SalesOrder/sales_order.sql": "SELECT 1\n",
}


def zipped(files):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as z:
        for name, text in files.items():
            z.writestr(name, text)
    return buffer.getvalue()


@pytest.fixture
def pulled(tmp_path):
    (tmp_path / "storage.zip").write_bytes(zipped(SNAPSHOT))
    folder = tmp_path / "ACME-Sales"
    atlas.pull((tmp_path / "storage.zip").as_uri(), folder)
    return folder


def test_a_pull_unpacks_the_snapshot_and_keeps_the_zip_as_the_clean_copy(pulled):
    assert (pulled / "scope.jsonl").read_text() == SNAPSHOT["scope.jsonl"]
    assert zipfile.ZipFile(pulled / "snapshot.zip").namelist() == list(SNAPSHOT)


def test_a_push_sends_only_gds_json_and_the_jsonl_and_sql_files(pulled, tmp_path):
    (pulled / "scope.jsonl").write_text('{"object_schema": "sap", "object_name": "KNA1"}\n')
    (pulled / "problems.json").write_text("{}")
    (pulled / "notes.md").write_text("my notes")
    atlas.push((tmp_path / "push" / "upload-1.zip").as_uri(), pulled)
    with zipfile.ZipFile(tmp_path / "push" / "upload-1.zip") as z:
        assert sorted(z.namelist()) == ["gds.json", "scope.jsonl", "silver/silver_sales/SalesOrder/entity.jsonl",
                                        "silver/silver_sales/SalesOrder/sales_order.sql"]
        assert "KNA1" in z.read("scope.jsonl").decode()


def test_a_pull_replaces_an_earlier_snapshot_but_never_a_folder_of_other_files(pulled, tmp_path):
    smaller = {k: v for k, v in SNAPSHOT.items() if not k.startswith("silver/")}
    (tmp_path / "storage.zip").write_bytes(zipped(smaller))
    atlas.pull((tmp_path / "storage.zip").as_uri(), pulled)
    assert not (pulled / "silver").exists()

    work = tmp_path / "work"
    work.mkdir()
    (work / "spec.md").write_text("keep me")
    with pytest.raises(SystemExit, match="not a snapshot folder"):
        atlas.pull((tmp_path / "storage.zip").as_uri(), work)
    assert [p.name for p in work.iterdir()] == ["spec.md"]


def test_the_workbench_server_marks_changes_and_reads_nothing_outside_the_folder(pulled, tmp_path):
    (pulled / "scope.jsonl").write_text("changed\n")
    (pulled / "README.md").unlink()
    (pulled / "new.jsonl").write_text("{}\n")
    (tmp_path / "secret.txt").write_text("not for the page")
    server = atlas.serve(pulled)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}"
    read = lambda path: urllib.request.urlopen(base + path).read().decode()  # noqa: E731
    try:
        folder = json.loads(read("/api/folder"))
        states = {f["path"]: f["state"] for f in folder["files"]}
        assert (states["scope.jsonl"], states["new.jsonl"], states["gds.json"]) == ("changed", "new", "same")
        assert folder["missing"] == ["README.md"]
        assert read("/api/clean?path=scope.jsonl") == SNAPSHOT["scope.jsonl"]
        assert read("/api/file?path=scope.jsonl") == "changed\n"
        with pytest.raises(urllib.error.HTTPError, match="404"):
            read("/api/file?path=../secret.txt")
    finally:
        server.shutdown()
