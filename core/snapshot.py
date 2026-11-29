"""Snapshots and pushes: the project files the Bridge moves between VS Code and the server
(design/operations/change-sets.md, design/vscode/bridge.md). Step 4c builds the scope part first.

A snapshot is a zip: `gds.json` (the kind, tenant, project, version and snapshot id, sent back with a push),
`README.md` (the rules and the shape of each file, for the AI), `.rows` files to read (facts the AI cannot change, in
the rows format of the Run inputs, from the same `core/blocks.py`) and `.jsonl` files to edit, one record per line,
switched-off rows included. A file holds one part, or several: then each line names its part in `"part"`. A file
about one thing starts with a line naming it (`{"file": "table", ...}`), and the lines after it take their names
from it (design/vscode/bridge.md). So far: `settings.jsonl`, `scope.jsonl`, `context_records/<type>.jsonl`,
`subject-areas.jsonl`, `relationships.jsonl`, `tables/<schema>/<table>.rows` and `.jsonl`, and the Silver and Gold
folders, one per entity (`entity.jsonl`, `mapping.jsonl`, `validation.jsonl` and each code file's `.sql`). Files
starting with `_` are overviews worked out at the pull: `_overview.rows`, `_link-columns.rows` and each model's
`_entities.rows`. A push sends a zip of the same shape back; loading it replaces the change set's records with
every line it holds. A missing line, field or file changes nothing, an empty line (every value null) too, and a push
never deletes: `"is_active": false` switches a row off.
"""

import io
import json
import re
import zipfile
from datetime import datetime, timezone
from fnmatch import fnmatch

from psycopg.rows import dict_row

from core import blocks, change_sets
from core.access import CHANGE, READ, require
from core.parts import PARTS
from core.problems import NotFound, Refused

SWITCHES = ("is_active", "is_locked")


def file_name(name):
    """A name as a file or folder name: a character a file name cannot hold becomes _ and its code."""
    return re.sub(r"[^\w.-]", lambda m: f"_{ord(m.group()):x}", name)


def _context(lines, *_):
    """One file per context type: its context groups, then their context records."""
    type_of = {g["context_group_name"]: g["context_type_code"] for g in lines["context_group"]}
    files = {}
    for line in lines["context_group"] + lines["context_record"]:
        files.setdefault(f"context_records/{type_of[line['context_group_name']]}.jsonl", []).append(line)
    return files


TABLE_ROWS = ("attribute_name", "attribute_data_type", "attribute_ordinal_position", "is_meta_data", "row_count",
              "null_count", "blank_count", "distinct_count", "min_data_length", "max_data_length", "sample_values")


def _tables(lines, cur, project_id):
    """Two files per active scope table: `.rows` with its columns, profile counts and samples, and `.jsonl` with its
    enrichment: a line for the table and one per column, empty (null) where nothing is saved yet."""
    saved = {(line["object_schema"].lower(), line["object_name"].lower(), line.get("attribute_name", "").lower()): line
             for line in lines["object_enrichment"] + lines["attribute_enrichment"]}
    empty = lambda part, **names: {"part": part, **names} | {f: None for f in PARTS[part].values if f not in SWITCHES}  # noqa: E731
    files = {}
    for t in blocks.scope_tables(cur, project_id):
        schema, name = t["object_schema"], t["object_name"]
        cols = blocks.columns(cur, project_id, t["object_id"])
        path = f"tables/{file_name(schema)}/{file_name(name)}"
        head = {k: t[k] for k in ("object_schema", "object_name", "system_code", "batch_attribute_name", "row_count", "column_count")}
        files[path + ".rows"] = blocks.block("table", head, cols, TABLE_ROWS) + "\n"
        table = saved.get((schema.lower(), name.lower(), "")) or empty("object_enrichment")
        columns = [saved.get((schema.lower(), name.lower(), c["attribute_name"].lower()))
                   or empty("attribute_enrichment", attribute_name=c["attribute_name"]) for c in cols]
        files[path + ".jsonl"] = [{"file": "table", "object_schema": schema, "object_name": name}] + [
            {k: v for k, v in line.items() if k not in ("object_schema", "object_name")} for line in (table, *columns)]
    return files


MODELS = {"silver": "operational", "gold": "dimensional"}  # folder -> the model's column prefix


def _model_parts(m):
    """The parts of one model's entity folders: the entity file, the mapping file, the validation file."""
    return {"entity": (f"{m}_entity", f"{m}_attribute", f"{m}_entity_source", f"{m}_attribute_source", f"{m}_link"),
            "mapping": (f"{m}_object_mapping", f"{m}_attribute_mapping"),
            "validation": (f"{m}_validation_group", f"{m}_validation_check")}


def _models(folder):
    """One folder per entity of the model: `entity.jsonl` (the entity, its attributes, sources and links),
    `mapping.jsonl` (its mapping for each source system, with an empty line for each attribute not mapped yet),
    `validation.jsonl` (its checks for each source system) and each of its code files' SQL as a `.sql` file. Each
    `.jsonl` starts with a line naming the entity."""
    m = MODELS[folder]
    keys = (f"{m}_entity_schema_name", f"{m}_entity_name")

    def split(lines, cur, project_id):
        of = lambda line: tuple(line[k].lower() for k in keys)  # noqa: E731
        files = {}
        for e in lines[f"{m}_entity"]:
            path = f"{folder}/{file_name(e[keys[0]])}/{file_name(e[keys[1]])}"
            attributes = sorted((a for a in lines[f"{m}_attribute"] if of(a) == of(e)),
                                key=lambda a: a[f"{m}_attribute_ordinal_position"] or 0)
            mapped = {(line["system_code"].lower(), line[f"{m}_attribute_name"].lower())
                      for line in lines[f"{m}_attribute_mapping"] if of(line) == of(e)}
            empty = [{"part": f"{m}_attribute_mapping", "system_code": x["system_code"], f"{m}_attribute_name": a[f"{m}_attribute_name"],
                      f"{m}_attribute_mapping_transformation": None}
                     for x in lines[f"{m}_object_mapping"] if of(x) == of(e)
                     for a in attributes if a["is_active"] and not a["is_surrogate_key"]
                     and (x["system_code"].lower(), a[f"{m}_attribute_name"].lower()) not in mapped]
            for kind, parts in _model_parts(m).items():
                found = [line for part in parts for line in (attributes if part == f"{m}_attribute" else lines[part]) if of(line) == of(e)]
                if kind == "mapping":
                    found += empty
                files[f"{path}/{kind}.jsonl"] = [{"file": kind, keys[0]: e[keys[0]], keys[1]: e[keys[1]]}] + [
                    {k: v for k, v in line.items() if k not in keys} for line in found]
        for code in lines[f"{m}_code"]:
            files[f"{folder}/{file_name(code[keys[0]])}/{file_name(code[keys[1]])}/{file_name(code[f'{m}_file_name'])}"] = code[f"{m}_code_text"]
        return files

    return split


def _overviews(lines, cur, project_id):
    """The `_` files, to read before opening the others: every scope table and subject area, every table's key
    columns, and each model's entities, one line each."""
    active = lambda part: [line for line in lines[part] if line["is_active"]]  # noqa: E731
    areas_of = {}
    for t in active("subject_area_table"):
        areas_of.setdefault((t["object_schema"].lower(), t["object_name"].lower()), []).append(t["subject_area_name"])
    tables = [t | {"subject_areas": sorted(areas_of.get((t["object_schema"].lower(), t["object_name"].lower()), []))}
              for t in blocks.scope_tables(cur, project_id)]
    areas = [a | {"table_count": sum(a["subject_area_name"] in names for names in areas_of.values())} for a in active("subject_area")]
    keys = [c for c in active("attribute_enrichment") if c["is_natural_key"] or c["is_surrogate_key"] or c["is_foreign_key_candidate"]]
    files = {
        "_overview.rows": blocks.rows(tables, ("object_schema", "object_name", "system_code", "row_count", "column_count",
                                               "object_definition", "subject_areas")) + "\n\n"
                          + blocks.rows(areas, ("subject_area_name", "subject_area_definition", "table_count")) + "\n",
        "_link-columns.rows": blocks.rows(keys, ("object_schema", "object_name", "attribute_name", "is_natural_key",
                                                 "is_surrogate_key", "is_foreign_key_candidate")) + "\n",
    }
    for folder, m in MODELS.items():
        entities = [e | {"attribute_count": sum(a[f"{m}_entity_name"] == e[f"{m}_entity_name"]
                                                and a[f"{m}_entity_schema_name"] == e[f"{m}_entity_schema_name"]
                                                for a in active(f"{m}_attribute"))}
                    for e in active(f"{m}_entity")]
        kind = "operational_entity_type_code" if m == "operational" else "dimensional_entity_type"
        files[f"{folder}/_entities.rows"] = blocks.rows(entities, (f"{m}_entity_schema_name", f"{m}_entity_name", kind,
                                                                   f"{m}_entity_dependency_order", "attribute_count",
                                                                   f"{m}_entity_definition")) + "\n"
    return files


# Each kind of file: the paths it has, the parts its lines hold, and how the pull writes its files
# ({part: lines}, cursor, project -> {path: lines, or the text of a .rows file}). A file of one part has lines without
# "part".
FILES = [
    ("settings.jsonl", ("project", "project_config"), lambda lines, *_: {"settings.jsonl": lines["project"] + lines["project_config"]}),
    ("scope.jsonl", ("project_input_scope",), lambda lines, *_: {"scope.jsonl": lines["project_input_scope"]}),
    ("context_records/*.jsonl", ("context_group", "context_record"), _context),
    ("subject-areas.jsonl", ("subject_area", "subject_area_table"),
     lambda lines, *_: {"subject-areas.jsonl": lines["subject_area"] + lines["subject_area_table"]}),
    ("relationships.jsonl", ("analysis_result",), lambda lines, *_: {"relationships.jsonl": lines["analysis_result"]}),
    ("tables/*.jsonl", ("object_enrichment", "attribute_enrichment"), _tables),
    *[(f"{folder}/*.jsonl", tuple(p for parts in _model_parts(m).values() for p in parts) + (f"{m}_code",), _models(folder))
      for folder, m in MODELS.items()],
]

README = """# {project_name} ({tenant_code}), version {project_version}

Read first: `_overview.rows` (every scope table, then every subject area), `_link-columns.rows` (every table's key
columns) and `silver/_entities.rows` and `gold/_entities.rows` (every entity). A `.rows` file is facts to read, not to
edit: a line of field names, then one line per row, fields split by |; `none` means empty.

Files you edit (`.jsonl`), one database row per line (JSON). Each line names its row by names and codes, never by ids.
In a file of several parts, "part" says which. A file's first line may name what it is about ("file"), and its other
lines take those names. Each Silver and Gold entity's SQL is a `.sql` file in its folder.
{files}

- To add a row, add a line, or fill in an empty one (every value null). To change one, edit its values. To switch one
  off, set "is_active": false; to bring it back, set it to true. Nothing is ever deleted, and a line you leave out,
  or leave empty, changes nothing.
- Push the folder back: the server loads every line into one change set and checks it. Each problem names its rule,
  file and line. A person applies the change set after reviewing it.
- gds.json says which project version these files were taken from. A push built on an older version is refused:
  pull again and redo the changes on top.
"""


def create(conn, principal_id, project_id, via_mcp=False):
    """The project's snapshot: (snapshot id, project version, zip bytes). Anyone who can read the project may."""
    project = _project(conn, project_id)
    require(conn, principal_id, project["tenant_id"], READ, project_id=project_id, via_mcp=via_mcp)
    snapshot_id = datetime.now(timezone.utc).strftime("%Y-%m-%d-%H%M%S")
    meta = {"kind": "project", "tenant_code": project["tenant_code"], "project_name": project["project_name"],
            "project_version": project["project_version"], "snapshot_id": snapshot_id}
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("gds.json", json.dumps(meta, indent=1))
        z.writestr("README.md", README.format(files="\n".join(_shape(path, parts) for path, parts, _ in FILES), **meta))
        lines = {part: [({"part": part} if len(parts) > 1 else {}) | record
                        for record in change_sets.read_records(conn, principal_id, project_id, part, via_mcp=via_mcp)]
                 for _, parts, _ in FILES for part in parts}
        with conn.cursor(row_factory=dict_row) as cur:
            for split in [split for _, _, split in FILES] + [_overviews]:
                for name, found in split(lines, cur, project_id).items():
                    z.writestr(name, found if isinstance(found, str)
                               else "".join(json.dumps(line, ensure_ascii=False, default=str) + "\n" for line in found))
    return snapshot_id, project["project_version"], buffer.getvalue()


def _shape(name, parts):
    """The README line for one file: its parts and their fields."""
    if len(parts) == 1:
        return f"- `{name}`: {', '.join(PARTS[parts[0]].fields)}"
    return f"- `{name}`, each line with its \"part\": " + "; ".join(f"`{p}` ({', '.join(PARTS[p].fields)})" for p in parts)


def start(conn, principal_id, project_id, title, via_mcp=False):
    """Open an empty change set for a push (status receiving) on the project's version; returns its id."""
    project = _project(conn, project_id)
    require(conn, principal_id, project["tenant_id"], CHANGE, project_id=project_id, via_mcp=via_mcp)
    title = title.strip() if isinstance(title, str) else ""
    if not title:
        raise ValueError("a change set needs a title")
    with conn.transaction():
        return conn.execute(
            """INSERT INTO application.project_change_set
                   (project_id, project_change_set_status, project_change_set_title, project_change_set_source,
                    base_project_version, created_by_principal_id)
               VALUES (%s, 'receiving', %s, 'vscode_push', %s, %s) RETURNING project_change_set_id""",
            (project_id, title, project["project_version"], principal_id),
        ).fetchone()[0]


def next_upload(conn, principal_id, change_set_id, via_mcp=False):
    """The next upload number of a change set that can still take one (receiving or draft)."""
    row = _change_set(conn, change_set_id)
    require(conn, principal_id, row["tenant_id"], CHANGE, project_id=row["project_id"], via_mcp=via_mcp)
    if row["status"] not in ("receiving", "draft"):
        raise Refused("CHANGE-SET-001", f"This change set is {row['status']}, so it takes no upload.")
    return (row["upload_number"] or 0) + 1


def load(conn, principal_id, change_set_id, upload_number, zip_bytes, via_mcp=False):
    """Load an upload into the change set, all or nothing: every line becomes a record, replacing what it held.
    Refused (CHANGE-SET-002) when the files were taken from an older project version. A file that cannot be read
    stops the load, and the error names the file and line."""
    row = _change_set(conn, change_set_id)
    require(conn, principal_id, row["tenant_id"], CHANGE, project_id=row["project_id"], via_mcp=via_mcp)
    if row["status"] not in ("receiving", "draft"):
        raise Refused("CHANGE-SET-001", f"This change set is {row['status']}, so it takes no upload.")
    documents = {}
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as z:
        meta = json.loads(z.read("gds.json"))
        if meta.get("project_version") != row["project_version"]:
            raise Refused("CHANGE-SET-002", f"These files were taken at version {meta.get('project_version')}, but the "
                                            f"project is now at {row['project_version']}. Pull again and redo the "
                                            "changes on top.")
        entities = {}  # entity folder -> the entity its files are about, for its .sql files
        for name in sorted(z.namelist(), key=lambda n: n.endswith(".sql")):  # the .sql files last
            if name.endswith(".sql"):
                folder, file = name.rsplit("/", 1)
                m = MODELS.get(name.split("/", 1)[0])
                if m is None or folder not in entities:
                    raise ValueError(f"{name}: a code file sits in an entity folder of silver/ or gold/, with its entity.jsonl")
                documents.setdefault(f"{m}_code", []).append(
                    entities[folder] | {f"{m}_file_name": file, f"{m}_code_text": z.read(name).decode("utf-8")})
                continue
            if not name.endswith(".jsonl"):
                continue
            parts = next((parts for path, parts, _ in FILES if fnmatch(name, path)), None)
            if parts is None:
                raise ValueError(f"{name} is not a file the server reads. The README lists them.")
            about = {}  # what the file is about: its first line, when it has one
            for line_number, line in enumerate(z.read(name).decode("utf-8").splitlines(), 1):
                if not line.strip():
                    continue
                try:
                    record = json.loads(line)
                except ValueError as error:
                    raise ValueError(f"{name} line {line_number} is not JSON: {error}") from None
                if not isinstance(record, dict):
                    raise ValueError(f"{name} line {line_number} is not one record")
                if "file" in record:
                    about = {k: v for k, v in record.items() if k != "file"}
                    entities[name.rsplit("/", 1)[0]] = about
                    continue
                part = record.pop("part", None) if len(parts) > 1 else parts[0]
                if part not in parts:
                    raise ValueError(f"{name} line {line_number}: \"part\" is one of {', '.join(parts)}")
                record = {k: v for k, v in about.items() if k in PARTS[part].fields} | record
                values = [v for k, v in record.items() if k in PARTS[part].values and k not in SWITCHES]
                if values and all(v is None for v in values):
                    continue  # an empty line, written by the pull for the AI to fill in: it changes nothing
                documents.setdefault(part, []).append(record)
    if documents:
        change_sets.well_formed(documents)
    with conn.transaction():
        conn.execute(
            f"""UPDATE application.project_change_set
                   SET project_change_set_status = 'draft', upload_number = %s,
                       base_project_version = %s, {', '.join(f'{p}_document = %s' for p in PARTS)},
                       updated_time = CURRENT_TIMESTAMP, updated_by = CURRENT_USER
                 WHERE project_change_set_id = %s""",
            (upload_number, row["project_version"], *[change_sets.stored(p, documents.get(p, [])) for p in PARTS], change_set_id),
        )
    return change_sets.get_change_set(conn, principal_id, change_set_id, via_mcp=via_mcp)


def _project(conn, project_id):
    row = conn.execute(
        """SELECT p.tenant_id, t.tenant_code, p.project_name, p.project_version FROM project.project AS p
             JOIN core.tenant AS t USING (tenant_id) WHERE p.project_id = %s AND p.is_active""",
        (project_id,),
    ).fetchone()
    if row is None:
        raise NotFound("ACCESS-001", "Project not found.")
    return dict(zip(("tenant_id", "tenant_code", "project_name", "project_version"), row))


def _change_set(conn, change_set_id):
    row = conn.execute(
        """SELECT cs.project_id, p.tenant_id, cs.project_change_set_status, cs.upload_number, p.project_version
             FROM application.project_change_set AS cs JOIN project.project AS p USING (project_id)
            WHERE cs.project_change_set_id = %s""",
        (change_set_id,),
    ).fetchone()
    if row is None:
        raise NotFound("ACCESS-001", "Change set not found.")
    return dict(zip(("project_id", "tenant_id", "status", "upload_number", "project_version"), row))
