"""The Atlas helper script: moves a snapshot folder between this computer and the server's storage, and shows it in
the Local Workbench (design/vscode/plugin.md). One file using only what comes with Python: no rules, no sign-in.

    python3 atlas.py pull "<download link>" <folder>   download a snapshot and unpack it into the folder
    python3 atlas.py push "<upload link>" <folder>     upload the folder's gds.json, .jsonl and .sql files
    python3 atlas.py view <folder>                     show the folder in the Local Workbench, in the browser

The links come from the MCP tools: create_snapshot gives the download link, start_change_set and
start_change_set_upload give an upload link. A link is an Azure storage link, or on a local server a file:// address.
"""

import argparse
import io
import json
import shutil
import sys
import urllib.request
import webbrowser
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from urllib.request import url2pathname

CLEAN_COPY = "snapshot.zip"  # the pulled zip, kept as it came: the clean copy, never pushed
PAGE = Path(__file__).with_name("workbench.html")


def fetch(link):
    with urllib.request.urlopen(link, timeout=300) as response:  # urllib reads file:// addresses too
        return response.read()


def send(link, data):
    if link.startswith("file:"):
        path = Path(url2pathname(urlparse(link).path))
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return
    request = urllib.request.Request(link, data=data, method="PUT",
                                     headers={"x-ms-blob-type": "BlockBlob", "Content-Type": "application/zip"})
    urllib.request.urlopen(request, timeout=300).close()


def pull(link, folder):
    """Replace the folder with the snapshot, keeping the zip as the clean copy. Only an empty folder or an earlier
    snapshot folder (one with gds.json) is replaced, so a working folder is never wiped by mistake."""
    folder = Path(folder)
    if folder.is_dir() and any(folder.iterdir()) and not (folder / "gds.json").exists():
        sys.exit(f"{folder} holds files but no gds.json, so it is not a snapshot folder. Pull into a new folder.")
    data = fetch(link)
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    (folder / CLEAN_COPY).write_bytes(data)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        z.extractall(folder)
        count = len(z.namelist())
    meta = json.loads((folder / "gds.json").read_text(encoding="utf-8"))
    version = meta.get("project_version", meta.get("metadata_version"))
    print(f"Pulled {count} files into {folder}: {meta['kind']} {meta['tenant_code']} {meta.get('project_name', '')} "
          f"at version {version}. Read its README.md first.")


def pushed(folder):
    """The files a push sends, the ones the server reads: gds.json and every .jsonl and .sql file."""
    return sorted(p for p in folder.rglob("*")
                  if p.is_file() and (p.suffix in (".jsonl", ".sql") or p == folder / "gds.json"))


def push(link, folder):
    folder = Path(folder)
    if not (folder / "gds.json").exists():
        sys.exit(f"{folder} has no gds.json, so it is not a snapshot folder.")
    buffer = io.BytesIO()
    files = pushed(folder)
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
        for path in files:
            z.write(path, path.relative_to(folder).as_posix())
    send(link, buffer.getvalue())
    print(f"Pushed {len(files)} files from {folder}. Next: load_upload_into_change_set, then validate_change_set.")


def listing(folder):
    """The folder's files, each marked against the clean copy: same, changed or new; and those it no longer has."""
    clean = {}
    if (folder / CLEAN_COPY).exists():
        with zipfile.ZipFile(folder / CLEAN_COPY) as z:
            clean = {name: z.read(name) for name in z.namelist()}
    files = []
    paths = (p for p in folder.rglob("*") if p.is_file() and p.name != CLEAN_COPY)
    for path in sorted(paths, key=lambda p: (p.parent != folder, p.parent.as_posix(), p.name)):  # the top files first
        name = path.relative_to(folder).as_posix()
        was = clean.get(name)
        files.append({"path": name, "state": "new" if was is None and name != "problems.json"
                      else "changed" if was is not None and was != path.read_bytes() else "same"})
    gone = sorted(name for name in clean if not (folder / name).exists())
    return {"folder": str(folder), "files": files, "missing": gone}


def serve(folder, port=0):
    """The Local Workbench's server for one folder, on this computer only. It only reads: the page, the list of
    files, a file as it is on disk, and a file as it is in the clean copy."""
    folder = Path(folder).resolve()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            url = urlparse(self.path)
            name = parse_qs(url.query).get("path", [""])[0]
            if url.path == "/":
                return self.answer(PAGE.read_bytes(), "text/html; charset=utf-8")
            if url.path == "/api/folder":
                return self.answer(json.dumps(listing(folder)).encode(), "application/json")
            path = (folder / name).resolve()
            if not path.is_relative_to(folder):
                return self.send_error(404)
            if url.path == "/api/file" and path.is_file():
                return self.answer(path.read_bytes(), "text/plain; charset=utf-8")
            if url.path == "/api/clean" and (folder / CLEAN_COPY).exists():
                with zipfile.ZipFile(folder / CLEAN_COPY) as z:
                    if name in z.namelist():
                        return self.answer(z.read(name), "text/plain; charset=utf-8")
            self.send_error(404)

        def answer(self, body, content_type):
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    return ThreadingHTTPServer(("127.0.0.1", port), Handler)


def view(folder, open_page=True):
    if not (Path(folder) / "gds.json").exists():
        sys.exit(f"{folder} has no gds.json, so it is not a snapshot folder.")
    server = serve(folder)
    address = f"http://127.0.0.1:{server.server_address[1]}/"
    print(f"Local Workbench for {folder}: {address}  (Ctrl+C stops it)", flush=True)
    if open_page:
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


def main():
    parser = argparse.ArgumentParser(description="Pull, push and view an Atlas snapshot folder.")
    commands = parser.add_subparsers(dest="command", required=True)
    for command in ("pull", "push"):
        sub = commands.add_parser(command)
        sub.add_argument("link")
        sub.add_argument("folder")
    sub = commands.add_parser("view")
    sub.add_argument("folder")
    sub.add_argument("--no-open", action="store_true", help="print the address without opening the browser")
    args = parser.parse_args()
    if args.command == "view":
        view(args.folder, not args.no_open)
    else:
        (pull if args.command == "pull" else push)(args.link, args.folder)


if __name__ == "__main__":
    main()
