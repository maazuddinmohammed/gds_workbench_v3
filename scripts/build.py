"""Build the uploads for the apps into dist/ (step 5). Maaz uploads them by hand; nothing here deploys.

    uv run scripts/build.py mcp      # dist/mcp.zip for the MCP server's App Service (step 5b)
    uv run scripts/build.py web      # dist/web/, the folder for the Databricks App (step 5c)
    uv run scripts/build.py plugin   # dist/plugin.zip, the Atlas plugin (add --mcp-url for another server)
    uv run scripts/build.py bridge   # dist/bridge.vsix, the Atlas Bridge extension for VS Code (--mcp-url too)

Each upload carries its own copy of core/ next to its app.py, so the app's `from core import ...` works the same as
from the repo root. It also carries:
- requirements.txt: exact versions, with hashes, of what core/ needs plus the app's own group in pyproject.toml,
  written by `uv export` from uv.lock. App Service installs them when the zip is deployed
  (SCM_DO_BUILD_DURING_DEPLOYMENT=1, v2's setting); a Databricks App installs requirements.txt when it starts.
- version.txt: the git commit and the build time (UTC), shown by the app's health address. "-changed" after the commit
  means the folder had changes that were not committed.
"""

import argparse
import json
import shutil
import stat
import subprocess
import sys
import zipfile
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True, text=True).stdout.strip()


def version_text():
    commit = git("rev-parse", "--short", "HEAD")
    changed = "-changed" if git("status", "--porcelain") else ""
    return f"{commit}{changed} built {datetime.now(UTC).strftime('%Y-%m-%d %H:%M UTC')}\n"


def requirements(group):
    """Pinned versions with hashes: core/'s dependencies plus one app's group, from uv.lock."""
    return subprocess.run(
        ["uv", "export", "--frozen", "--no-default-groups", "--group", group, "--no-emit-project",
         "--format", "requirements-txt"],
        cwd=ROOT, check=True, capture_output=True, text=True,
    ).stdout


def python_files(folder):
    """Every .py file in a folder, as (path in the zip, file), without caches."""
    return [(path.relative_to(folder.parent).as_posix(), path) for path in sorted(folder.rglob("*.py"))
            if "__pycache__" not in path.parts]


def add(archive, name, content, executable=False):
    info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = (stat.S_IFREG | (0o755 if executable else 0o644)) << 16
    archive.writestr(info, content)


def build_mcp(dist=DIST):
    """dist/mcp.zip: app.py, startup.sh, core/, requirements.txt and version.txt at the top, as App Service expects."""
    dist.mkdir(parents=True, exist_ok=True)
    target = dist / "mcp.zip"
    target.unlink(missing_ok=True)
    with zipfile.ZipFile(target, "w") as archive:
        add(archive, "app.py", (ROOT / "mcp_server" / "app.py").read_bytes())
        add(archive, "startup.sh", (ROOT / "mcp_server" / "startup.sh").read_bytes(), executable=True)
        for name, path in python_files(ROOT / "core"):
            add(archive, name, path.read_bytes())
        add(archive, "requirements.txt", requirements("mcp"))
        add(archive, "version.txt", version_text())
    return target


def build_web(dist=DIST):
    """dist/web/: app.py, app.yaml, core/, static/ (the built page), requirements.txt and version.txt.

    A folder, not a zip: the Databricks App takes a folder uploaded to the workspace (docs/design.md).
    """
    frontend = ROOT / "web_app" / "frontend"
    npm = shutil.which("npm")  # the full path, so Windows finds npm.cmd too
    if not (frontend / "node_modules").exists():
        subprocess.run([npm, "ci"], cwd=frontend, check=True)
    subprocess.run([npm, "run", "build"], cwd=frontend, check=True, capture_output=True)
    target = dist / "web"
    shutil.rmtree(target, ignore_errors=True)
    target.mkdir(parents=True)
    shutil.copy(ROOT / "web_app" / "backend" / "app.py", target / "app.py")
    shutil.copy(ROOT / "web_app" / "app.yaml", target / "app.yaml")
    for name, path in python_files(ROOT / "core"):
        (target / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(path, target / name)
    shutil.copytree(frontend / "dist", target / "static")
    (target / "requirements.txt").write_text(requirements("web"))
    (target / "version.txt").write_text(version_text())
    return target


def mcp_json(mcp_url=None):
    """The plugin's MCP address, or `mcp_url` in its place."""
    config = json.loads((ROOT / "plugin" / ".mcp.json").read_text())
    if mcp_url:
        config["mcpServers"]["atlas"]["url"] = mcp_url
    return json.dumps(config, indent=2) + "\n"


def build_plugin(dist=DIST, mcp_url=None):
    """dist/plugin.zip: the plugin folder as `atlas/` (people unzip it and point VS Code or Claude Code at it), with
    version.txt, the rules (docs/rules.md and docs/rules/, as the atlas skill's `rules.md` and `rules/`, so the AI knows
    the checks a push meets from their one copy), and the MCP address swapped for `mcp_url` when one is given (such as
    the local server)."""
    dist.mkdir(parents=True, exist_ok=True)
    target = dist / "plugin.zip"
    target.unlink(missing_ok=True)
    plugin = ROOT / "plugin"
    with zipfile.ZipFile(target, "w") as archive:
        for path in sorted(p for p in plugin.rglob("*") if p.is_file() and "__pycache__" not in p.parts):
            content = mcp_json(mcp_url) if path.name == ".mcp.json" else path.read_bytes()
            add(archive, f"atlas/{path.relative_to(plugin).as_posix()}", content)
        add(archive, "atlas/skills/atlas/rules.md", (ROOT / "docs" / "rules.md").read_bytes())
        for path in sorted((ROOT / "docs" / "rules").glob("*.md")):
            add(archive, f"atlas/skills/atlas/rules/{path.name}", path.read_bytes())
        add(archive, "atlas/version.txt", version_text())
    return target


VSIX_MANIFEST = """<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="{name}" Version="{version}" Publisher="{publisher}"/>
    <DisplayName>{displayName}</DisplayName>
    <Description xml:space="preserve">{description}</Description>
    <Categories>Other</Categories>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="{engine}"/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace"/>
    </Properties>
    <Icon>extension/{icon}</Icon>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/{icon}" Addressable="true"/>
  </Assets>
</PackageManifest>
"""

CONTENT_TYPES = """<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension=".json" ContentType="application/json"/><Default Extension=".js" ContentType="application/javascript"/>
  <Default Extension=".py" ContentType="text/plain"/><Default Extension=".html" ContentType="text/html"/>
  <Default Extension=".txt" ContentType="text/plain"/><Default Extension=".vsixmanifest" ContentType="text/xml"/>
  <Default Extension=".png" ContentType="image/png"/>
</Types>
"""


def build_bridge(dist=DIST, mcp_url=None):
    """dist/bridge.vsix: the Atlas Bridge extension, packed the way VS Code installs it (Extensions: Install from
    VSIX), with the plugin's helper script, Local Workbench page and MCP address next to extension.js, and the Atlas
    icon VS Code shows for it. Written here with zipfile, so no packaging tool is needed."""
    dist.mkdir(parents=True, exist_ok=True)
    target = dist / "bridge.vsix"
    target.unlink(missing_ok=True)
    package = json.loads((ROOT / "bridge" / "package.json").read_text())
    with zipfile.ZipFile(target, "w") as archive:
        add(archive, "extension.vsixmanifest", VSIX_MANIFEST.format(**package, engine=package["engines"]["vscode"]))
        add(archive, "[Content_Types].xml", CONTENT_TYPES)
        for path in (ROOT / "bridge" / "package.json", ROOT / "bridge" / "extension.js", ROOT / "bridge" / package["icon"],
                     ROOT / "plugin" / "scripts" / "atlas.py", ROOT / "plugin" / "scripts" / "workbench.html"):
            add(archive, f"extension/{path.name}", path.read_bytes())
        add(archive, "extension/mcp.json", mcp_json(mcp_url))
        add(archive, "extension/version.txt", version_text())
    return target


def main():
    parser = argparse.ArgumentParser(description="Build the uploads into dist/.")
    parser.add_argument("app", choices=["mcp", "web", "plugin", "bridge"])
    parser.add_argument("--mcp-url", help="plugin and bridge: the MCP server's address, such as http://127.0.0.1:8001/mcp")
    args = parser.parse_args()
    if args.app in ("plugin", "bridge"):
        target = {"plugin": build_plugin, "bridge": build_bridge}[args.app](mcp_url=args.mcp_url)
    else:
        target = {"mcp": build_mcp, "web": build_web}[args.app]()
    print(f"Built {target.relative_to(ROOT)}")


if __name__ == "__main__":
    sys.exit(main())
