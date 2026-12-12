"""Change sets: the one engine every change to a project, or to a tenant's catalog, goes through (step 4c2).

A hand edit, a Run and a push all make a draft change set: for each part (core/parts.py), a list of records. The draft
changes nothing until a person applies it. Then all of it is saved in one transaction, or nothing, and the version
goes up by one. There are two kinds (`KINDS`): a project change set changes one project and moves its version; a
metadata change set changes one tenant's catalog (its tables and columns) and moves its metadata version. Both work
the same way; only the table they are kept in, what they change and their checks differ.

How a draft is worked out: its records are saved on the project as it is now, part by part, parents first, inside a
transaction. That shows what each record does (added, changed, switched off or unchanged) and what the project would
look like after Apply, so the rules of docs/rules/ can be checked on it (core/rules.py). Validating and listing the
changes then roll that transaction back; Apply keeps it when no problem blocks it. So there is one way to work out a
draft, and Apply can never save something the review did not show. Each part's lookups, and then its saves, go to
the database in one batch (Nov 30): one round trip per record made a big draft take minutes on Azure.

Nothing is ever deleted: a record with `"is_active": false` switches its row off. A record that leaves a field out
keeps the saved value. Problems are never stored; they are worked out fresh each time.
"""

import json
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from core import rules
from core.access import CHANGE, READ, require
from core.parts import METADATA_PARTS, PARTS
from core.problems import NotFound, Problem

LOCK_RESPECTING_SOURCES = ("ai_run", "vscode_push", "file_import")  # CHANGE-SET-005: these may not change a locked row
PAGE_SIZE = 50
JSON_VALUES = {"validation_comparison_value"}  # a JSONB column that may hold a plain number or text
REFUSALS = (psycopg.errors.IntegrityError, psycopg.errors.DataError)  # a record the database refuses: a DATABASE problem
LIST_FIELDS = {  # CHANGE-SET-014: each holds a list, shown as it should look
    "operational_schemas": '[{"schema_name": "silver_sales", "description": "..."}]',
    "dimensional_schemas": '[{"schema_name": "gold_sales", "description": "..."}]',
    "operational_audit_columns": '[{"name": "CreatedDate", "data_type": "TIMESTAMP", "nullable": false, "definition": "..."}]',
    "dimensional_audit_columns": '[{"name": "CreatedDate", "data_type": "TIMESTAMP", "nullable": false, "definition": "..."}]',
    "sample_values": '["A-100", "A-101"]',
    "operational_object_mapping_tables": '[{"alias": "k", "role": "source", "object_schema": "sap", "object_name": "KNA1"}]',
    "dimensional_object_mapping_tables": '[{"alias": "c", "role": "source", "operational_entity_schema_name": "silver_sales", '
                                         '"operational_entity_name": "Customer"}]',
}


@dataclass(frozen=True)
class Kind:
    """One kind of change set. It is kept in `application.{name}_change_set`, whose columns are named after it."""

    name: str  # "project" or "metadata"
    owner: str  # the change set's column naming what it changes: project_id or tenant_id
    word: str  # what it changes, in a problem: "project" or "catalog"
    parts: dict
    owner_sql: str  # (tenant_id, version) of what it changes
    bump_sql: str  # its version goes up by one
    joins: str  # from the change set to its tenant `t`, for the summary
    columns: str  # the summary's columns about what it changes


KINDS = {
    "project": Kind(
        "project", "project_id", "project", PARTS,
        "SELECT tenant_id, project_version AS version FROM project.project WHERE project_id = %s",
        """UPDATE project.project SET project_version = project_version + 1, updated_time = CURRENT_TIMESTAMP,
                  updated_by = CURRENT_USER WHERE project_id = %s""",
        "JOIN project.project AS p USING (project_id) JOIN core.tenant AS t ON t.tenant_id = p.tenant_id",
        "p.project_name, cs.base_project_version, p.project_version, p.is_locked"),
    "metadata": Kind(
        "metadata", "tenant_id", "catalog", METADATA_PARTS,
        "SELECT tenant_id, tenant_metadata_version AS version FROM core.tenant WHERE tenant_id = %s",
        """UPDATE core.tenant SET tenant_metadata_version = tenant_metadata_version + 1,
                  updated_time = CURRENT_TIMESTAMP, updated_by = CURRENT_USER WHERE tenant_id = %s""",
        "JOIN core.tenant AS t USING (tenant_id)",
        "t.tenant_name, cs.base_metadata_version, t.tenant_metadata_version, t.is_metadata_locked"),
}
ALL_PARTS = PARTS | METADATA_PARTS


def kind_of(documents):
    """The kind of change set the documents' parts belong to; a draft holds parts of one kind only."""
    kinds = {name for name, k in KINDS.items() for part in documents if part in k.parts}
    unknown = [part for part in documents if part not in ALL_PARTS]
    if unknown:
        raise ValueError(f"unknown part {unknown[0]!r}")
    if len(kinds) != 1:
        raise ValueError("a draft holds the parts of one project or of one catalog, not both")
    return KINDS[kinds.pop()]


def check_access(conn, principal_id, kind, tenant_id, owner_id, permission, via_mcp):
    """A project change set is checked on its project (CHANGE-SET-004); a metadata one on its tenant's catalog
    (CHANGE-SET-011)."""
    project_id = owner_id if kind.owner == "project_id" else None
    require(conn, principal_id, tenant_id, permission, project_id=project_id, via_mcp=via_mcp)


def _owner(conn, kind, owner_id):
    row = conn.execute(kind.owner_sql, (owner_id,)).fetchone()
    if row is None:
        raise NotFound("ACCESS-001", f"{kind.word.capitalize()} not found.")
    return {"tenant_id": row[0], "version": row[1]}


def make_draft(conn, principal_id, owner_id, documents, title, source="web_app_edit", via_mcp=False):
    """Save `documents` ({part: [records]}) as a new draft on the current version, and return its id. `owner_id` is
    the project, or for catalog parts the tenant.

    Needs CHANGE, the tenant lock, and an unlocked project or catalog. A document of the wrong shape is the caller's
    mistake (ValueError). Whether its records name real rows and keep the rules is worked out by `validate`, so a
    draft can be saved and its problems shown.
    """
    kind = kind_of(documents) if isinstance(documents, dict) and documents else KINDS["project"]
    owner = _owner(conn, kind, owner_id)
    check_access(conn, principal_id, kind, owner["tenant_id"], owner_id, CHANGE, via_mcp)
    title = title.strip() if isinstance(title, str) else ""
    if not title:
        raise ValueError("a draft needs a title")
    return save_draft(conn, owner_id, principal_id, documents, title, source, owner["version"])


def save_draft(conn, owner_id, principal_id, documents, title, source, base_version):
    """Save a draft with no access check: for a Run, which checked access when it started. Its draft is saved even
    if the tenant lock ended while it ran; Apply needs the lock."""
    documents = well_formed(documents)
    k = kind_of(documents)
    columns = [f"{part}_document" for part in documents]
    with conn.transaction():
        return conn.execute(
            f"""INSERT INTO application.{k.name}_change_set
                    ({k.owner}, {k.name}_change_set_status, {k.name}_change_set_title, {k.name}_change_set_source,
                     base_{k.name}_version, created_by_principal_id{''.join(', ' + c for c in columns)})
                VALUES (%s, 'draft', %s, %s, %s, %s{', %s' * len(columns)})
                RETURNING {k.name}_change_set_id""",
            (owner_id, title, source, base_version, principal_id,
             *[stored(part, records) for part, records in documents.items()]),
        ).fetchone()[0]


def stored(part, records):
    """A part's records as the change set keeps them: a list, or for a one-row part its one record ({} for none)."""
    if ALL_PARTS[part].one_row:
        return Jsonb(records[0] if records else {})
    return Jsonb(records)


def validate(conn, principal_id, change_set_id, via_mcp=False, kind="project"):
    """Every problem of the change set, worked out fresh, each with its rule ID. Changes nothing."""
    draft = _readable(conn, principal_id, change_set_id, via_mcp, KINDS[kind])
    return _work_out_and_undo(conn, draft)[1]


def get_change_set(conn, principal_id, change_set_id, via_mcp=False, kind="project"):
    """Where a change set stands: its status, who made it and how, the version it was built on and the version now,
    and for each part how many records add, change, switch off or leave a row unchanged."""
    draft = _readable(conn, principal_id, change_set_id, via_mcp, KINDS[kind])
    changes, _ = _work_out_and_undo(conn, draft)
    counts = {}
    for change in changes:
        part = counts.setdefault(change["part"], {"added": 0, "changed": 0, "switched_off": 0, "unchanged": 0})
        part[change["change"]] += 1
    return {**_summary(conn, change_set_id, KINDS[kind]), "counts": counts}


def list_changes(conn, principal_id, change_set_id, part, change=None, page=1, via_mcp=False, kind="project"):
    """One part's records that add, change or switch off a row, 50 per page, with what is saved now next to each
    change. `change` keeps only one kind. Unchanged records are never listed."""
    if part not in KINDS[kind].parts:
        raise ValueError(f"unknown part {part!r}")
    draft = _readable(conn, principal_id, change_set_id, via_mcp, KINDS[kind])
    changes, _ = _work_out_and_undo(conn, draft)
    listed = [c for c in changes if c["part"] == part and c["change"] != "unchanged" and change in (None, c["change"])]
    start = (page - 1) * PAGE_SIZE
    return {"part": part, "page": page, "page_size": PAGE_SIZE, "total": len(listed),
            "changes": [{k: c[k] for k in ("change", "record", "current") if k in c}
                        for c in listed[start:start + PAGE_SIZE]]}


def list_change_sets(conn, principal_id, tenant_id, project_id=None, status=None, limit=None, via_mcp=False):
    """The tenant's project change sets, newest first, optionally for one project and one status."""
    require(conn, principal_id, tenant_id, READ, project_id=project_id, via_mcp=via_mcp)
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            f"""SELECT cs.project_change_set_id, p.project_name, cs.project_change_set_title,
                       cs.project_change_set_status, cs.project_change_set_source, cs.base_project_version,
                       p.project_version, c.principal_display_name AS created_by_display_name, cs.created_time,
                       d.principal_display_name AS decided_by_display_name, cs.decided_time
                  FROM application.project_change_set AS cs JOIN project.project AS p USING (project_id)
                  JOIN security.principal AS c ON c.principal_id = cs.created_by_principal_id
                  LEFT JOIN security.principal AS d ON d.principal_id = cs.decided_by_principal_id
                 WHERE p.tenant_id = %(t)s AND (%(p)s::bigint IS NULL OR p.project_id = %(p)s)
                   AND (%(s)s::text IS NULL OR cs.project_change_set_status = %(s)s)
                 ORDER BY cs.project_change_set_id DESC {'LIMIT %(n)s' if limit else ''}""",
            {"t": tenant_id, "p": project_id, "s": status, "n": limit},
        )
        return cur.fetchall()


def list_metadata_change_sets(conn, principal_id, tenant_id, status=None, limit=None, via_mcp=False):
    """The tenant's metadata change sets, newest first, optionally of one status."""
    require(conn, principal_id, tenant_id, READ, via_mcp=via_mcp)
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            f"""SELECT cs.metadata_change_set_id, cs.metadata_change_set_title, cs.metadata_change_set_status,
                       cs.metadata_change_set_source, cs.base_metadata_version, t.tenant_metadata_version,
                       c.principal_display_name AS created_by_display_name, cs.created_time,
                       d.principal_display_name AS decided_by_display_name, cs.decided_time
                  FROM application.metadata_change_set AS cs JOIN core.tenant AS t USING (tenant_id)
                  JOIN security.principal AS c ON c.principal_id = cs.created_by_principal_id
                  LEFT JOIN security.principal AS d ON d.principal_id = cs.decided_by_principal_id
                 WHERE cs.tenant_id = %(t)s AND (%(s)s::text IS NULL OR cs.metadata_change_set_status = %(s)s)
                 ORDER BY cs.metadata_change_set_id DESC {'LIMIT %(n)s' if limit else ''}""",
            {"t": tenant_id, "s": status, "n": limit},
        )
        return cur.fetchall()


def apply(conn, principal_id, change_set_id, via_mcp=False, kind="project"):
    """Apply: save the whole draft, or nothing. Returns the problems that stopped it; empty means applied.

    Needs CHANGE, the tenant lock (ACCESS-003), and an unlocked project (CHANGE-SET-004) or catalog (CHANGE-SET-011).
    The change set and what it changes stay locked until the end, so two Applies at the same moment cannot both
    pass the version check (CHANGE-SET-002, CHANGE-SET-007). Warnings never stop it. Then the change set is marked
    applied with who and when (CHANGE-SET-008), and the version goes up by one.
    """
    k = KINDS[kind]
    draft = _readable(conn, principal_id, change_set_id, via_mcp, k)
    check_access(conn, principal_id, k, draft["tenant_id"], draft["owner_id"], CHANGE, via_mcp)
    try:
        with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
            draft = _load(cur, change_set_id, k, for_update=True)
            _, problems = _work_out(cur, draft)
            blocking = [p for p in problems if p.level == "blocks_apply"]
            if blocking:
                raise _Undo(blocking)
            _decide(cur, principal_id, change_set_id, "applied", k)
            cur.execute(k.bump_sql, (draft["owner_id"],))
    except _Undo as undone:
        return undone.result
    return []


def reject(conn, principal_id, change_set_id, via_mcp=False, kind="project"):
    """Reject: mark it rejected with who and when; nothing else changes. Returns the problems that stopped it; empty
    means rejected. A draft, or a change set still receiving, can be rejected (CHANGE-SET-001), also one built on an
    older version: that is how it is cleared."""
    k = KINDS[kind]
    draft = _readable(conn, principal_id, change_set_id, via_mcp, k)
    check_access(conn, principal_id, k, draft["tenant_id"], draft["owner_id"], CHANGE, via_mcp)
    with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
        draft = _load(cur, change_set_id, k, for_update=True)
        problem = change_set_001(draft["status"], rejecting=True)
        if problem is not None:
            return [problem]
        _decide(cur, principal_id, change_set_id, "rejected", k)
    return []


def take_out(conn, principal_id, change_set_id, part, record, via_mcp=False, kind="project"):
    """Take one record out of a draft during review (C9), such as a link the reviewer does not want. The draft keeps
    the rest. Needs what Apply needs."""
    k = KINDS[kind]
    draft = _readable(conn, principal_id, change_set_id, via_mcp, k)
    check_access(conn, principal_id, k, draft["tenant_id"], draft["owner_id"], CHANGE, via_mcp)
    if part not in k.parts:
        raise ValueError(f"unknown part {part!r}")
    with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
        draft = _load(cur, change_set_id, k, for_update=True)
        problem = change_set_001(draft["status"])
        if problem:
            return [problem]
        records = draft["documents"].get(part) or []
        if not 0 <= record < len(records):
            raise ValueError(f"{part} has no record {record}")
        left = "'{}'::jsonb" if k.parts[part].one_row else f"{part}_document - %(record)s"
        cur.execute(f"""UPDATE application.{k.name}_change_set SET {part}_document = {left},
                               updated_time = CURRENT_TIMESTAMP, updated_by = CURRENT_USER
                         WHERE {k.name}_change_set_id = %(id)s""", {"record": record, "id": change_set_id})
    return []


def read_records(conn, principal_id, owner_id, part, via_mcp=False, with_times=False):
    """The saved rows of one part, as records (the shape a draft uses), switched-off rows included: of a project, or
    for a catalog part of a tenant. With `with_times`, each also carries its row's last change (`updated_time`, which
    a draft leaves out), for the pages."""
    k = kind_of({part: None})
    owner = _owner(conn, k, owner_id)
    check_access(conn, principal_id, k, owner["tenant_id"], owner_id, READ, via_mcp)
    p = k.parts[part]
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(p.read, {k.owner: owner_id})
        rows = cur.fetchall()
        times = {}
        if with_times and rows:
            cur.execute(f"SELECT {p.id_column} AS id, updated_time FROM {p.table} WHERE {p.id_column} = ANY(%s)",
                        ([r["id"] for r in rows],))
            times = {r["id"]: r["updated_time"] for r in cur.fetchall()}
        return [{k: v for k, v in row.items() if k != "id"} | ({"updated_time": times[row["id"]]} if with_times else {})
                for row in rows]


# --- Working out a draft --------------------------------------------------------------------------------------------


class _Undo(Exception):
    """Leaves a transaction, rolling it back, and carries what was worked out inside it."""

    def __init__(self, result):
        self.result = result


def _work_out_and_undo(conn, draft):
    try:
        with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
            raise _Undo(_work_out(cur, draft))
    except _Undo as undone:
        return undone.result


def _work_out(cur, draft):
    """Save the draft's records and return (changes, problems): one change per record that names a known row, in
    part order, and every problem in order: the whole draft, the records, then the rules."""
    k, owner_id = draft["kind"], draft["owner_id"]
    version_rule = change_set_002 if k.name == "project" else change_set_007
    problems = [problem for problem in (change_set_001(draft["status"]),
                                        version_rule(draft["base_version"], draft["version"]))
                if problem is not None]
    changes, touched = [], {}
    for part in k.parts.values():
        records = draft["documents"].get(part.name) or []
        if not records:
            continue
        cur.execute(part.read, {k.owner: owner_id})
        saved = {row.pop("id"): row for row in cur.fetchall()}
        seen, found, checked = {}, [], []
        for index, record in enumerate(records):
            problem = (change_set_013(part, record, index, seen) or change_set_012(part, record, index)
                       or change_set_014(part, record, index))
            if problem:
                found.append(problem)
            else:
                checked.append((index, record))
        writes = []
        looked = _look_up(cur, part, [r for _, r in checked], {k.owner: owner_id})
        above = _locked_above(cur, k, part, looked)
        for (index, record), (ids, row_id) in zip(checked, looked):
            if ids is None:
                found.append(change_set_003(part, record, index, k.word))
                continue
            change, current = _compare(part, record, saved.get(row_id))
            under_locked = part.under is not None and ids[k.parts[part.under].id_column] in above
            locked = change_set_005(draft["source"], part, record, saved.get(row_id), change, index, under_locked)
            if locked:
                found.append(locked)
            writes.append((index, record, ids, row_id, change, current))
        for (index, record, _, _, change, current), (row_id, refused) in zip(writes, _save_all(cur, part, writes)):
            if refused is not None:
                found.append(_database_problem(part, record, index, refused))
                continue
            changes.append({"part": part.name, "index": index, "change": change, "record": record, "current": current})
            if row_id is not None:
                touched[(part.name, row_id)] = index
        problems += sorted(found, key=lambda p: p.record)  # record by record, as the part lists them
    for problem in rules.check(cur, owner_id, set(draft["documents"]), touched):
        problems.append(problem)
    return changes, problems


def _look_up(cur, part, records, owner):
    """For each record, (its key and reference ids, its row's id), or (None, None) when a name it gives is unknown
    (CHANGE-SET-003). `owner` names the project or tenant the change set changes. One query per record, all sent
    in one batch: a database a few milliseconds away would otherwise take minutes over a big draft (Nov 30)."""
    sent = []
    with cur.connection.pipeline():
        for record in records:
            columns = {**part.key, **{c: r for c, r in (part.refs or {}).items() if all(f in record for f in r[0])}}
            params = {field: record.get(field) for field in part.fields} | owner
            query = cur.connection.cursor(row_factory=dict_row)
            query.execute(f"""SELECT k.*, (SELECT t.{part.id_column} FROM {part.table} AS t
                                           WHERE {' AND '.join(f't.{c} = k.{c}' for c in part.key)}) AS row_id
                                FROM (SELECT {', '.join(f'{sql} AS {column}' for column, (_, sql) in columns.items())}) AS k""",
                          params)
            sent.append((query, columns, record))
    found = []
    for query, columns, record in sent:
        ids = query.fetchone()
        row_id = ids.pop("row_id")
        unknown = any(ids[column] is None and (column in part.key or any(record[f] is not None for f in fields))
                      for column, (fields, _) in columns.items())
        found.append((None, None) if unknown else (ids, row_id))
    return found


def _locked_above(cur, k, part, looked):
    """The ids of the locked rows that the part's records sit under (`Part.under`), such as a line's mapping."""
    if part.under is None:
        return set()
    parent = k.parts[part.under]
    cur.execute(f"SELECT {parent.id_column} AS id FROM {parent.table} WHERE {parent.id_column} = ANY(%s) AND is_locked",
                ([ids[parent.id_column] for ids, _ in looked if ids is not None],))
    return {row["id"] for row in cur.fetchall()}


def _save_all(cur, part, writes):
    """Save the part's records: for each, (its row's id, the database's refusal or None). All in one batch; when the
    database refuses one, again one by one, each in its own savepoint, so each refused record is named. A refusal is
    a broken check or key, or a value of the wrong kind, such as text where a column holds a JSON list (Nov 30: such
    a value made the review fail instead of naming the record)."""
    conn = cur.connection
    try:
        with conn.transaction(), conn.pipeline():
            sent = [_save(conn.cursor(row_factory=dict_row), part, ids, record, row_id, change)
                    for _, record, ids, row_id, change, _ in writes]
        return [(saved(), None) for saved in sent]
    except REFUSALS:
        pass
    found = []
    for _, record, ids, row_id, change, _ in writes:
        try:
            with conn.transaction():
                found.append((_save(cur, part, ids, record, row_id, change)(), None))
        except REFUSALS as error:
            found.append((None, error))
    return found


def _compare(part, record, saved):
    """(change, current): what the record does to the saved row, and the saved values it changes."""
    if saved is None:
        return ("added" if record.get("is_active", True) else "unchanged"), None
    names = {f for fields, _ in (part.refs or {}).values() for f in fields}  # names compare ignoring case
    differ = {f: saved[f] for f in record
              if f in saved and f not in part.key_fields and not _same(saved[f], record[f], f in names)}
    if not differ:
        return "unchanged", None
    if record.get("is_active") is False and saved.get("is_active"):
        return "switched_off", differ
    return "changed", differ


def _same(saved, new, is_name):
    if isinstance(saved, Decimal) and isinstance(new, (int, float)):
        return float(saved) == float(new)
    if isinstance(saved, date) and isinstance(new, str):  # a date written in a file as text, such as 2026-11-29
        return saved.isoformat() == new
    if is_name and isinstance(saved, str) and isinstance(new, str):
        return saved.strip().lower() == new.strip().lower()
    return saved == new


def _save(cur, part, ids, record, row_id, change):
    """Send the statement that writes the record's fields on its row, or adds the row when it is new. Returns a
    function giving the row's id, to call once the statement has run (in a batch, that is after the batch)."""
    if change == "unchanged":
        return lambda: row_id
    values = {c: ids[c] for c in (part.refs or {}) if c in ids}
    values |= {f: Jsonb(record[f]) if isinstance(record[f], (list, dict)) or f in JSON_VALUES else record[f]
               for f in part.values if f in record}
    if row_id is None:
        values |= {c: ids[c] for c in part.key}
        cur.execute(f"INSERT INTO {part.table} ({', '.join(values)}) VALUES ({', '.join(f'%({c})s' for c in values)})"
                    f" RETURNING {part.id_column}", values)
        return lambda: cur.fetchone()[part.id_column]
    if values:
        cur.execute(f"UPDATE {part.table} SET {', '.join(f'{c} = %({c})s' for c in values)}, "
                    f"updated_time = CURRENT_TIMESTAMP, updated_by = CURRENT_USER "
                    f"WHERE {part.id_column} = %(row_id)s", values | {"row_id": row_id})
    return lambda: row_id


def _database_problem(part, record, index, error):
    constraint = getattr(error.diag, "constraint_name", None) or "a database check"
    return Problem("DATABASE", f"The database refused {_name(part, record)} ({constraint}): "
                               f"{error.diag.message_primary}.", index, part.name)


# --- The checks on the whole draft and each record, one per rule ----------------------------------------------------


def change_set_001(status, rejecting=False):
    """CHANGE-SET-001: Apply works only on a draft; Reject on a draft or a change set that is still receiving."""
    if status == "draft" or (rejecting and status == "receiving"):
        return None
    return Problem("CHANGE-SET-001", f"This change set is {status}, not a draft.")


def change_set_002(base_version, project_version):
    """CHANGE-SET-002: a project draft applies only on the version it was built on."""
    if base_version != project_version:
        return Problem(
            "CHANGE-SET-002",
            f"The draft was built on project version {base_version}, but the project is now at {project_version}. "
            "Make a new draft from the current project.",
        )
    return None


def change_set_007(base_version, metadata_version):
    """CHANGE-SET-007: a metadata draft applies only on the metadata version it was built on."""
    if base_version != metadata_version:
        return Problem(
            "CHANGE-SET-007",
            f"The draft was built on metadata version {base_version}, but the catalog is now at {metadata_version}. "
            "Make a new draft from the current catalog.",
        )
    return None


def change_set_003(part, record, index, word="project"):
    """CHANGE-SET-003: a record that names a row, table or column which does not exist is a problem."""
    return Problem("CHANGE-SET-003", f"{_name(part, record)} names something that does not exist in this {word}.",
                   index, part.name)


def change_set_005(source, part, record, saved, change, index, under_locked=False):
    """CHANGE-SET-005: a Run, a VS Code push or a file import cannot change a locked row, or change or add a row under
    one (`under_locked`), such as a line of a locked mapping. A hand edit in the web app can."""
    if source not in LOCK_RESPECTING_SOURCES or change == "unchanged":
        return None
    if under_locked:
        return Problem("CHANGE-SET-005", f"{_name(part, record)} is under a locked {part.under}. Unlock it by hand in "
                                         "the web app first, or take this change out.", index, part.name)
    if saved is None or not saved.get("is_locked"):
        return None
    return Problem("CHANGE-SET-005", f"{_name(part, record)} is locked. Unlock it by hand in the web app first, or "
                                     "take this change out.", index, part.name)


def change_set_012(part, record, index):
    """CHANGE-SET-012: a value that comes from a list is on that list."""
    for field, allowed in rules.LISTS.items():
        if field in record and record[field] is not None and record[field] not in allowed:
            return Problem("CHANGE-SET-012", f"{_name(part, record)}: {field} is {record[field]!r}; it must be one of "
                                             f"{', '.join(allowed)}.", index, part.name)
    return None


def change_set_013(part, record, index, seen):
    """CHANGE-SET-013: a draft names each row only once. `seen` collects the row keys of the part so far."""
    key = tuple(str(record.get(f, "")).strip().lower() for f in part.key_fields)
    if key in seen:
        return Problem("CHANGE-SET-013", f"{_name(part, record)} is in the draft twice (records {seen[key]} and "
                                         f"{index}).", index, part.name)
    seen[key] = index
    return None


def change_set_014(part, record, index):
    """CHANGE-SET-014: a list field holds a list, or nothing."""
    for field, example in LIST_FIELDS.items():
        if record.get(field) is not None and not isinstance(record[field], list):
            return Problem("CHANGE-SET-014", f"{_name(part, record)}: {field} must be a list, such as {example}. It holds "
                                             f"{json.dumps(record[field])[:80]}.", index, part.name)
    return None


# --- Helpers ---------------------------------------------------------------------------------------------------------


def _readable(conn, principal_id, change_set_id, via_mcp, kind):
    with conn.cursor(row_factory=dict_row) as cur:
        draft = _load(cur, change_set_id, kind)
    check_access(conn, principal_id, kind, draft["tenant_id"], draft["owner_id"], READ, via_mcp)
    return draft


def _load(cur, change_set_id, kind, for_update=False):
    """The change set with its documents, its tenant and the current version of what it changes, or NotFound
    (ACCESS-001). With `for_update` the change set and what it changes stay locked until the transaction ends."""
    k, lock = kind, " FOR UPDATE" if for_update else ""
    cur.execute(f"SELECT * FROM application.{k.name}_change_set WHERE {k.name}_change_set_id = %s{lock}",
                (change_set_id,))
    row = cur.fetchone()
    if row is None:
        raise NotFound("ACCESS-001", "Change set not found.")
    cur.execute(k.owner_sql + lock, (row[k.owner],))
    owner = cur.fetchone()
    return {"kind": k, "owner_id": row[k.owner], "tenant_id": owner["tenant_id"], "version": owner["version"],
            "status": row[f"{k.name}_change_set_status"], "source": row[f"{k.name}_change_set_source"],
            "base_version": row[f"base_{k.name}_version"],
            "documents": {name: [doc] if part.one_row else doc
                          for name, part in k.parts.items() if (doc := row[f"{name}_document"])}}


def _summary(conn, change_set_id, kind):
    k = kind
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            f"""SELECT cs.{k.name}_change_set_id, t.tenant_code, {k.columns}, cs.{k.name}_change_set_title,
                       cs.{k.name}_change_set_status, cs.{k.name}_change_set_source,
                       c.principal_display_name AS created_by_display_name, cs.created_time,
                       d.principal_display_name AS decided_by_display_name, cs.decided_time
                  FROM application.{k.name}_change_set AS cs {k.joins}
                  JOIN security.principal AS c ON c.principal_id = cs.created_by_principal_id
                  LEFT JOIN security.principal AS d ON d.principal_id = cs.decided_by_principal_id
                 WHERE cs.{k.name}_change_set_id = %s""",
            (change_set_id,),
        )
        return cur.fetchone()


def _decide(cur, principal_id, change_set_id, status, kind):
    cur.execute(
        f"""UPDATE application.{kind.name}_change_set
               SET {kind.name}_change_set_status = %s, decided_by_principal_id = %s, decided_time = CURRENT_TIMESTAMP,
                   updated_time = CURRENT_TIMESTAMP, updated_by = CURRENT_USER
             WHERE {kind.name}_change_set_id = %s""",
        (status, principal_id, change_set_id),
    )


READ_ONLY = "updated_time"  # a record read for a page may carry it; a draft never saves it


def well_formed(documents):
    """The documents, checked for shape: known parts, each a non-empty list of records with every key field. Returns
    them without `updated_time`, which a record read back may carry."""
    if not isinstance(documents, dict) or not documents:
        raise ValueError("a draft needs at least one part with records")
    kind_of(documents)
    for part_name, records in documents.items():
        part = ALL_PARTS[part_name]
        if not isinstance(records, list) or not records:
            raise ValueError(f"{part_name}: records must be a non-empty list")
        if part.one_row and len(records) != 1:
            raise ValueError(f"{part_name}: the project has one, so give one record")
        for index, record in enumerate(records):
            if not isinstance(record, dict):
                raise ValueError(f"{part_name} record {index} must be an object")
            unknown = set(record) - set(part.fields) - {READ_ONLY}
            missing = [f for f in part.key_fields if record.get(f) is None or str(record[f]).strip() == ""]
            if unknown or missing:
                raise ValueError(f"{part_name} record {index}: unknown fields {sorted(unknown)}, missing {missing}")
    return {part: [{k: v for k, v in r.items() if k != READ_ONLY} for r in records] for part, records in documents.items()}


def _name(part, record):
    return f"{part.name} {' / '.join(str(record.get(f)) for f in part.key_fields)}"

