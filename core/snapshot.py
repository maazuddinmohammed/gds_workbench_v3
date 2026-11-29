"""Snapshots and pushes: the files the Bridge moves between VS Code and the server, for a project or for a tenant's
catalog (design/operations/change-sets.md, design/vscode/bridge.md).

A snapshot is a zip: `gds.json` (the kind, tenant, project, version and snapshot id, sent back with a push),
`README.md` (the rules and the shape of each file, for the AI), `.rows` files to read (facts the AI cannot change, in
the rows format of the Run inputs, from the same `core/blocks.py`) and `.jsonl` files to edit, one record per line,
switched-off rows included. A file holds one part, or several: then each line names its part in `"part"`. A file
about one thing starts with a line naming it (`{"file": "table", ...}`), and the lines after it take their names
from it (design/vscode/bridge.md). So far: `settings.jsonl`, `scope.jsonl`, `context_records/<type>.jsonl`,
`subject-areas.jsonl`, `relationships.jsonl`, `tables/<schema>/<table>.rows` and `.jsonl`, and the Silver and Gold
folders, one per entity (`entity.jsonl`, `mapping.jsonl`, `validation.jsonl` and each code file's `.sql`). Files
starting with `_` are overviews worked out at the pull: `_overview.rows`, `_link-columns.rows` and each model's
`_entities.rows`. A metadata snapshot (kind "metadata") holds the tenant's catalog: one folder per connection under
`tables/` with a file per table (the table, its columns and the lineage that loads it) and an `_tables.rows`, the
copy, member and process groups under `operational/<system>/`, and `_connections.rows`. A push sends a zip of the same
shape back; loading it replaces the change set's records with every line it holds. A missing line, field or file
changes nothing, an empty line (every value null) too, and a push never deletes: `"is_active": false` switches a row
off.
"""

import io
import json
import re
import zipfile
from datetime import datetime, timezone
from fnmatch import fnmatch

from psycopg.rows import dict_row

from core import blocks, change_sets, code, mapping, prompts, runs, validation
from core.access import CHANGE, READ
from core.models import GOLD, SILVER
from core.parts import PARTS, TABLE_FIELDS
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


PROMPT = """# {title}

The prompt the web app's Run uses for this step, so that you follow the same conventions here. A Run saves its
answer through tools or a fixed answer shape; here you write the same rows as lines in this folder's files. Its
inputs (such as `{{{{ tables }}}}`) are what this folder's files hold.

Context this step reads (a file that is not there has none yet): {notes}
{in_files}
## System

{system_prompt}

## Instruction

{instruction_prompt}
"""


# What a step's Run adds by itself, which the files must say (Nov 29: found by running every step through the plugin).
IN_FILES = {
    **{f"{m}_code": "\nIn the files: each entity folder with an applied mapping has `code-starter.txt`, the starter SQL "
                    "this prompt speaks of. Complete it and save it in the folder under the name its first line gives.\n"
       for m in MODELS.values()},
    **{f"{m}_validation": "\nIn the files: every check line also gives the pass condition a Run sets by itself: "
                          f"{json.dumps(validation.PASS_CONDITION)}.\n" for m in MODELS.values()},
}


def _starters(lines, cur, project_id):
    """`code-starter.txt` in each entity folder with an applied mapping: the starter SQL a code Run completes, built by
    core/code.py from the mappings, so the AI in VS Code starts from the same layout. Never pushed."""
    files = {}
    for folder, m in MODELS.items():
        model = SILVER if m == "operational" else GOLD
        ctx = mapping.Context(cur, project_id, model)
        for key, systems in code.applied_systems(ctx).items():
            e = ctx.ledger.entities.get(key)
            if e and e["is_active"]:
                path = f"{folder}/{file_name(e[f'{m}_entity_schema_name'])}/{file_name(e[f'{m}_entity_name'])}/code-starter.txt"
                files[path] = (f"-- Complete this SQL as prompts/{m}_code.md says, and save it in this folder as "
                               f"{code.file_name(model, e, sorted(systems))}.\n{code.starter(ctx, e, sorted(systems))}\n")
    return files


def _prompts(lines, cur, project_id):
    """`prompts/<step>.md`: each step's prompt as its web Run takes it (the tenant's default, else the global one),
    naming the context files it reads, so the AI in VS Code works to the same conventions as the web app."""
    cur.execute("SELECT tenant_id FROM project.project WHERE project_id = %s", (project_id,))
    tenant_id = cur.fetchone()["tenant_id"]
    files = {}
    for workflow, step in runs.steps().items():
        prompt = prompts.default_version(cur, tenant_id, workflow, step.mode)
        if prompt:
            notes = ", ".join(f"`context_records/{t}.jsonl`" for t in prompts.NOTE_TYPES[workflow])
            files[f"prompts/{workflow}.md"] = PROMPT.format(title=step.title, notes=notes, in_files=IN_FILES.get(workflow, ""),
                                                            **prompt)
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

def _strip(line, names):
    return {k: v for k, v in line.items() if k not in names}


def _catalog_tables(lines, *_):
    """One file per table of the tenant, in its connection's folder: the table, its columns, and the lineage that
    loads it (where it is the target), with an `_tables.rows` per folder."""
    folder = lambda line, p="": "tables/" + ".".join(file_name(line[p + f]) for f in TABLE_FIELDS[:3])  # noqa: E731
    path = lambda line, p="": f"{folder(line, p)}/{file_name(line[p + 'object_schema'])}/{file_name(line[p + 'object_name'])}.jsonl"  # noqa: E731
    files, columns = {}, {}
    for t in lines["object"]:
        files[path(t)] = [{"file": "table", **{f: t[f] for f in TABLE_FIELDS}}, _strip(t, TABLE_FIELDS)]
    for a in lines["attribute"]:
        files[path(a)].append(_strip(a, TABLE_FIELDS))
        columns[path(a)] = columns.get(path(a), 0) + a["is_active"]
    for line in lines["ingestion_object_mapping"] + lines["ingestion_attribute_mapping"]:
        files.setdefault(path(line, "target_"), []).append(line)
    for t in lines["object"]:
        overview = files.setdefault(f"{folder(t)}/_tables.rows", [])
        overview.append(t | {"column_count": columns.get(path(t), 0)})
    return {name: blocks.rows(found, ("object_schema", "object_name", "zone_code", "object_type_code", "column_count",
                                      "batch_attribute_name", "object_description")) + "\n" if name.endswith(".rows") else found
            for name, found in files.items()}


def _groups(kind, names, path):
    """One file per copy, member or process group, under its system: the group, then its copies, members or
    processes. Its first line names the group by `names`."""
    def split(lines, *_):
        files = {}
        for g in lines[f"{kind}_group"]:
            files[path(g)] = [{"file": f"{kind}_group", **{n: g[n] for n in names}}, _strip(g, names)]
        for line in lines[kind]:
            files[path(line)].append(_strip(line, names))
        return files
    return split


def _connections(lines, *_):
    """`_connections.rows`: the systems and connections that hold the tenant's tables, with how many each holds."""
    count = {}
    for t in lines["object"]:
        key = tuple(t[f] for f in TABLE_FIELDS[:3])
        count[key] = count.get(key, 0) + t["is_active"]
    rows = [dict(zip(TABLE_FIELDS[:3], key)) | {"table_count": n} for key, n in sorted(count.items())]
    return {"_connections.rows": blocks.rows(rows, (*TABLE_FIELDS[:3], "table_count")) + "\n"}


METADATA_FILES = [
    ("tables/*.jsonl", ("object", "attribute", "ingestion_object_mapping", "ingestion_attribute_mapping"), _catalog_tables),
    ("operational/*/copy_groups/*.jsonl", ("copy_group", "copy"),
     _groups("copy", ("system_code", "copy_group_name"),
             lambda g: f"operational/{file_name(g['system_code'])}/copy_groups/{file_name(g['copy_group_name'])}.jsonl")),
    ("operational/*/member_groups/*.jsonl", ("member_group", "member"),
     _groups("member", ("system_code", "member_group_name"),
             lambda g: f"operational/{file_name(g['system_code'])}/member_groups/{file_name(g['member_group_name'])}.jsonl")),
    ("operational/*/process_groups/*.jsonl", ("process_group", "process"),
     _groups("process", ("system_code", "zone_code", "process_group_name"),
             lambda g: f"operational/{file_name(g['system_code'])}/process_groups/"
                       f"{file_name(g['zone_code'])}.{file_name(g['process_group_name'])}.jsonl")),
]

# The reference lists whose codes or names each kind's files use, by the column the files name them by.
CODE_LISTS = {
    "project": {"context_type": "context_type_code", "operational_entity_type": "operational_entity_type_code",
                "agent_provider": "agent_provider_code", "agent_model": "agent_model_name"},
    "metadata": {"zone": "zone_code", "object_type": "object_type_code", "location_type": "location_type_name",
                 "process_type": "process_type_name", "data_operation": "data_operation_name",
                 "file_type": "file_type_name", "chunk_type": "chunk_type_name", "system_notebook": "system_notebook_name"},
}


def _codes(kind):
    """`_codes.rows`: every code or name the files may use from a reference list, with what it means (Nov 29: so the
    AI need not guess a code, and a plugin user learns the lists from the server)."""
    def split(lines, cur, owner_id):
        rows = []
        for name, column in CODE_LISTS[kind].items():
            cur.execute(f"""SELECT '{name}' AS list, {column} AS code, {name}_description AS description
                              FROM reference.{name} WHERE is_active ORDER BY 2""")
            rows += cur.fetchall()
        return {"_codes.rows": blocks.rows(rows, ("list", "code", "description")) + "\n"}
    return split


# Per kind: its files, its overviews, and what the README says to read first.
KIND_FILES = {
    "project": (FILES, lambda *found: _overviews(*found) | _prompts(*found) | _starters(*found) | _codes("project")(*found),
                "`context_records/agent.jsonl`, if there is one (what earlier sessions learned about this project: "
                "to keep something new for the next session, add a context record there), `_overview.rows` (every "
                "scope table, then every subject area), `_link-columns.rows` (every table's key columns) and "
                "`silver/_entities.rows` and `gold/_entities.rows` (every entity). Before you work on a step, read "
                "its `prompts/<step>.md`: how the step is done, the same prompt the web app's Run uses. `_codes.rows` lists the "
                "codes the files use and what each means"),
    "metadata": (METADATA_FILES, lambda *found: _connections(*found) | _codes("metadata")(*found),
                 "`_connections.rows` (the systems and connections that hold your tables) and each connection "
                 "folder's `_tables.rows` (its tables). `_codes.rows` lists the codes and names the files use and what "
                 "each means"),
}

README = """# {title}, {word} version {version}

Read first: {read_first}. A `.rows` file is facts to read, not to edit: a line of field names, then one line per row,
fields split by |; `none` means empty.

Files you edit (`.jsonl`), one database row per line (JSON). Each line names its row by names and codes, never by ids.
In a file of several parts, "part" says which. A file's first line may name what it is about ("file"), and its other
lines take those names. Each Silver and Gold entity's SQL is a `.sql` file in its folder.
{files}

- To add a row, add a line, or fill in an empty one (every value null). To change one, edit its values. To switch one
  off, set "is_active": false; to bring it back, set it to true. Nothing is ever deleted, and a line you leave out,
  or leave empty, changes nothing.
- Push the folder back: the server loads every line into one change set and checks it. Each problem names its rule,
  file and line. A person applies the change set after reviewing it.
- gds.json says which {word} version these files were taken from. A push built on an older version is refused:
  pull again and redo the changes on top.
"""


def create(conn, principal_id, owner_id, via_mcp=False, kind="project"):
    """The snapshot of a project, or of a tenant's catalog (`kind` "metadata", `owner_id` the tenant): (snapshot id,
    version, zip bytes). Anyone who can read it may."""
    k, (files, overviews, read_first) = change_sets.KINDS[kind], KIND_FILES[kind]
    owner = _owner(conn, k, owner_id)
    change_sets.check_access(conn, principal_id, k, owner["tenant_id"], owner_id, READ, via_mcp)
    snapshot_id = datetime.now(timezone.utc).strftime("%Y-%m-%d-%H%M%S")
    meta = {"kind": kind, "tenant_code": owner["tenant_code"], **({"project_name": owner["name"]} if kind == "project" else {}),
            f"{kind}_version": owner["version"], "snapshot_id": snapshot_id}
    title = f"{owner['name']} ({owner['tenant_code']})" if kind == "project" else f"{owner['name']} ({owner['tenant_code']}) catalog"
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("gds.json", json.dumps(meta, indent=1))
        z.writestr("README.md", README.format(title=title, word=k.word, version=owner["version"], read_first=read_first,
                                              files="\n".join(_shape(path, parts) for path, parts, _ in files)))
        lines = {part: [({"part": part} if len(parts) > 1 else {}) | record
                        for record in change_sets.read_records(conn, principal_id, owner_id, part, via_mcp=via_mcp)]
                 for _, parts, _ in files for part in parts}
        with conn.cursor(row_factory=dict_row) as cur:
            for split in [split for _, _, split in files] + [overviews]:
                for name, found in split(lines, cur, owner_id).items():
                    z.writestr(name, found if isinstance(found, str)
                               else "".join(json.dumps(line, ensure_ascii=False, default=str) + "\n" for line in found))
    return snapshot_id, owner["version"], buffer.getvalue()


def _shape(name, parts):
    """The README line for one file: its parts and their fields."""
    fields = lambda p: ", ".join(change_sets.ALL_PARTS[p].fields)  # noqa: E731
    if len(parts) == 1:
        return f"- `{name}`: {fields(parts[0])}"
    return f"- `{name}`, each line with its \"part\": " + "; ".join(f"`{p}` ({fields(p)})" for p in parts)


def start(conn, principal_id, owner_id, title, via_mcp=False, kind="project"):
    """Open an empty change set for a push (status receiving) on the current version; returns its id."""
    k = change_sets.KINDS[kind]
    owner = _owner(conn, k, owner_id)
    change_sets.check_access(conn, principal_id, k, owner["tenant_id"], owner_id, CHANGE, via_mcp)
    title = title.strip() if isinstance(title, str) else ""
    if not title:
        raise ValueError("a change set needs a title")
    with conn.transaction():
        return conn.execute(
            f"""INSERT INTO application.{kind}_change_set
                   ({k.owner}, {kind}_change_set_status, {kind}_change_set_title, {kind}_change_set_source,
                    base_{kind}_version, created_by_principal_id)
               VALUES (%s, 'receiving', %s, 'vscode_push', %s, %s) RETURNING {kind}_change_set_id""",
            (owner_id, title, owner["version"], principal_id),
        ).fetchone()[0]


def next_upload(conn, principal_id, change_set_id, via_mcp=False, kind="project"):
    """The next upload number of a change set that can still take one (receiving or draft)."""
    k = change_sets.KINDS[kind]
    row = _change_set(conn, change_set_id, k)
    change_sets.check_access(conn, principal_id, k, row["tenant_id"], row["owner_id"], CHANGE, via_mcp)
    if row["status"] not in ("receiving", "draft"):
        raise Refused("CHANGE-SET-001", f"This change set is {row['status']}, so it takes no upload.")
    return (row["upload_number"] or 0) + 1


def read_upload(zip_bytes, kind="project"):
    """An upload's records, part by part, and where each one is: (gds.json, {part: [records]}, {part: [(file,
    line)]}). A file that cannot be read stops it, and the error names the file and line."""
    files = KIND_FILES[kind][0]
    documents, places = {}, {}
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as z:
        meta = json.loads(z.read("gds.json"))
        entities = {}  # entity folder -> the entity its files are about, for its .sql files
        for name in sorted(z.namelist(), key=lambda n: n.endswith(".sql")):  # the .sql files last
            if name.endswith(".sql"):
                folder, file = name.rsplit("/", 1)
                m = MODELS.get(name.split("/", 1)[0])
                if m is None or folder not in entities:
                    raise ValueError(f"{name}: a code file sits in an entity folder of silver/ or gold/, with its entity.jsonl")
                documents.setdefault(f"{m}_code", []).append(
                    entities[folder] | {f"{m}_file_name": file, f"{m}_code_text": z.read(name).decode("utf-8")})
                places.setdefault(f"{m}_code", []).append((name, None))
                continue
            if not name.endswith(".jsonl"):
                continue
            parts = next((parts for path, parts, _ in files if fnmatch(name, path)), None)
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
                fields = change_sets.ALL_PARTS[part]
                record = {f: v for f, v in about.items() if f in fields.fields} | record
                values = [v for f, v in record.items() if f in fields.values and f not in SWITCHES]
                if values and all(v is None for v in values):
                    continue  # an empty line, written by the pull for the AI to fill in: it changes nothing
                documents.setdefault(part, []).append(record)
                places.setdefault(part, []).append((name, line_number))
    return meta, documents, places


def places(zip_bytes, kind="project"):
    """Where each record of an upload is: {(part, its row key as a tuple of the key fields): (file, line)}, so a
    problem about a record can name its file and line."""
    _, documents, at = read_upload(zip_bytes, kind)
    return {(part, tuple(r.get(f) for f in change_sets.ALL_PARTS[part].key_fields)): place
            for part, records in documents.items() for r, place in zip(records, at[part])}


def load(conn, principal_id, change_set_id, upload_number, zip_bytes, via_mcp=False, kind="project"):
    """Load an upload into the change set, all or nothing: every line becomes a record, replacing what it held.
    Refused (CHANGE-SET-002, or 007 for a catalog) when the files were taken from an older version. A file that
    cannot be read stops the load, and the error names the file and line."""
    k = change_sets.KINDS[kind]
    row = _change_set(conn, change_set_id, k)
    change_sets.check_access(conn, principal_id, k, row["tenant_id"], row["owner_id"], CHANGE, via_mcp)
    if row["status"] not in ("receiving", "draft"):
        raise Refused("CHANGE-SET-001", f"This change set is {row['status']}, so it takes no upload.")
    meta = json.loads(zipfile.ZipFile(io.BytesIO(zip_bytes)).read("gds.json"))
    if meta.get(f"{kind}_version") != row["version"]:
        raise Refused("CHANGE-SET-002" if kind == "project" else "CHANGE-SET-007",
                      f"These files were taken at version {meta.get(f'{kind}_version')}, but the {k.word} is now at "
                      f"{row['version']}. Pull again and redo the changes on top.")
    _, documents, _ = read_upload(zip_bytes, kind)
    if documents:
        change_sets.well_formed(documents)
    with conn.transaction():
        conn.execute(
            f"""UPDATE application.{kind}_change_set
                   SET {kind}_change_set_status = 'draft', upload_number = %s,
                       base_{kind}_version = %s, {', '.join(f'{p}_document = %s' for p in k.parts)},
                       updated_time = CURRENT_TIMESTAMP, updated_by = CURRENT_USER
                 WHERE {kind}_change_set_id = %s""",
            (upload_number, row["version"], *[change_sets.stored(p, documents.get(p, [])) for p in k.parts], change_set_id),
        )
    return change_sets.get_change_set(conn, principal_id, change_set_id, via_mcp=via_mcp, kind=kind)


def _owner(conn, kind, owner_id):
    """The project, or the tenant of a catalog: (tenant, tenant code, name, version)."""
    sql = ("""SELECT p.tenant_id, t.tenant_code, p.project_name, p.project_version FROM project.project AS p
                JOIN core.tenant AS t USING (tenant_id) WHERE p.project_id = %s AND p.is_active"""
           if kind.name == "project" else
           """SELECT tenant_id, tenant_code, tenant_name, tenant_metadata_version FROM core.tenant
               WHERE tenant_id = %s AND is_active""")
    row = conn.execute(sql, (owner_id,)).fetchone()
    if row is None:
        raise NotFound("ACCESS-001", f"{kind.word.capitalize()} not found.")
    return dict(zip(("tenant_id", "tenant_code", "name", "version"), row))


def _change_set(conn, change_set_id, kind):
    """A change set's project or tenant, status and upload, with the tenant and the version now."""
    k = kind
    row = conn.execute(f"""SELECT {k.owner}, {k.name}_change_set_status, upload_number
                             FROM application.{k.name}_change_set WHERE {k.name}_change_set_id = %s""",
                       (change_set_id,)).fetchone()
    if row is None:
        raise NotFound("ACCESS-001", "Change set not found.")
    tenant_id, version = conn.execute(k.owner_sql, (row[0],)).fetchone()
    return {"owner_id": row[0], "status": row[1], "upload_number": row[2], "tenant_id": tenant_id, "version": version}
