"""Reading the catalog: the tables a person can see from a tenant (step 3c).

A table belongs to its source tenant (`core.object.source_tenant_id`), whose data it is. Which connection it sits on
does not decide who sees it: a Bronze copy of ERP's table sits on the data lake connection but is listed under ERP,
and being a member of the data lake tenant does not show you everyone's Bronze tables (docs/rules/catalog.md).

From a tenant you see its own tables and the tables of every active global tenant, because those are the tables
its projects may scope (SCOPE-002). The list comes 50 tables at a time, in a fixed order (zone, schema, name), with
the total, so the web app and MCP can page through a few hundred tables. Paging is done in SQL (LIMIT and OFFSET),
so only one page of rows is read. Nothing here changes the database.
"""

from dataclasses import dataclass

from psycopg.rows import dict_row

from core.access import READ, require

PAGE_SIZE = 50
ZONE_ORDER = ("source", "bronze", "silver", "gold")  # the order zones are listed in; any other zone comes last
SCOPE_ZONES = ("source", "bronze")  # SCOPE-001


# The system a table's rows come from: a Bronze copy's is the system of the table it was ingested from (ingestion
# lineage), and the data lake's own for a copy without lineage. Joined as `src_sys` to a query whose table is `o`.
SOURCE_SYSTEM = """
  LEFT JOIN LATERAL (
       SELECT ss.system_code FROM core.ingestion_object_mapping AS m
         JOIN core.object AS so ON so.object_id = m.source_object_id
         JOIN core.connection AS sc ON sc.connection_id = so.connection_id
         JOIN core.system AS ss ON ss.system_id = sc.system_id
        WHERE m.target_object_id = o.object_id AND m.is_active
        ORDER BY m.ingestion_object_mapping_id LIMIT 1) AS src_sys ON TRUE"""


@dataclass(frozen=True)
class CatalogTable:
    """One table of the catalog, as shown in the table list."""

    object_id: int
    object_schema: str
    object_name: str
    zone_code: str
    object_type_code: str
    source_tenant_code: str
    source_tenant_name: str
    is_global: bool  # the table belongs to a global tenant, not to the tenant you asked about
    connection_tenant_code: str  # the tenant of the connection the table sits on; first field of its row key
    connection_code: str  # where the table sits
    system_code: str  # the system of the connection it sits on; part of its row key
    source_system_code: str  # the system its rows come from (SOURCE_SYSTEM): for a Bronze copy, its source's
    is_active: bool  # false if the table or its connection is switched off
    can_scope: bool  # SCOPE-001 and SCOPE-002: this tenant's projects may put it in scope


@dataclass(frozen=True)
class TablePage:
    """One page of the table list, and how many tables match in all."""

    tables: list[CatalogTable]
    page: int
    total: int
    systems: list[str]  # the systems the zone and tenant filters' tables come from, for Add tables' System box
    page_size: int = PAGE_SIZE


def is_scope_zone(zone_code):
    """Only Source and Bronze tables can be in scope (SCOPE-001, checked in core/rules.py)."""
    return zone_code.strip().lower() in SCOPE_ZONES


def is_scope_tenant(source_tenant_id, source_tenant_visibility, project_tenant_id):
    """A scope table belongs to the project's tenant or to a global tenant (SCOPE-002, checked in core/rules.py)."""
    return source_tenant_id == project_tenant_id or source_tenant_visibility == "global"


def list_tables(
    conn, principal_id, tenant_id, zones=None, scope_only=False, include_switched_off=False, page=1, search=None,
    system_code=None, source_tenant_id=None, via_mcp=False,
):
    """The tables of `tenant_id` and of every active global tenant, one page of 50 at a time.

    Anyone who can read the tenant may ask (ACCESS-001). Filters:
    - `zones`: a list of zone codes, for example ["source", "bronze"]; None for all zones;
    - `scope_only`: only the tables this tenant's projects may put in scope;
    - `include_switched_off`: also the tables that are switched off, or whose connection is;
    - `search`: only tables whose schema, name or system holds this text, case ignored;
    - `system_code`: only the tables on this system;
    - `source_tenant_id`: only the tables this tenant owns: `tenant_id` itself or one of the global tenants.
    `page` starts at 1. A page past the end is empty. `systems` lists the systems of every table the other filters
    let through, whatever system or search is asked for, so a global tenant's systems are there to pick too.
    """
    require(conn, principal_id, tenant_id, READ, via_mcp=via_mcp)
    if isinstance(page, bool) or not isinstance(page, int) or page < 1:
        raise ValueError(f"page must be a whole number from 1, not {page!r}")

    with conn.cursor(row_factory=dict_row) as cur:
        params = {
            "tenant_id": tenant_id,
            "zones": None if zones is None else _known_zones(cur, zones),
            "include_switched_off": include_switched_off,
            # Every table listed here is the tenant's own or a global tenant's, so SCOPE-002 always holds and
            # scope-only is just the SCOPE-001 zone check. If SCOPE-002 changes, change this filter with it.
            "scope_zones": list(SCOPE_ZONES) if scope_only else None,
            "search": (search or "").strip() or None,
            "system_code": system_code or None,
            "source_tenant_id": source_tenant_id,
            "zone_order": list(ZONE_ORDER),
            "limit": PAGE_SIZE,
            "offset": (page - 1) * PAGE_SIZE,
        }
        matching = (
            """
                 FROM core.object AS o
                 JOIN core.tenant AS st ON st.tenant_id = o.source_tenant_id
                 JOIN reference.zone AS z ON z.zone_id = o.zone_id
                 JOIN reference.object_type AS ot ON ot.object_type_id = o.object_type_id
                 JOIN core.connection AS c ON c.connection_id = o.connection_id
                 JOIN core.tenant AS ct ON ct.tenant_id = c.tenant_id
                 JOIN core.system AS s ON s.system_id = c.system_id"""
            + SOURCE_SYSTEM
            + """
                WHERE (st.tenant_id = %(tenant_id)s OR (st.tenant_visibility = 'global' AND st.is_active))
                  AND (%(source_tenant_id)s::bigint IS NULL OR st.tenant_id = %(source_tenant_id)s)
                  AND (%(zones)s::text[] IS NULL OR lower(btrim(z.zone_code)) = ANY(%(zones)s::text[]))
                  AND (%(scope_zones)s::text[] IS NULL OR lower(btrim(z.zone_code)) = ANY(%(scope_zones)s::text[]))
                  AND (%(include_switched_off)s OR (o.is_active AND c.is_active))
                  AND (%(system_code)s::text IS NULL
                       OR lower(coalesce(src_sys.system_code, s.system_code)) = lower(%(system_code)s))
                  AND (%(search)s::text IS NULL
                       OR strpos(lower(o.object_schema || '.' || o.object_name || ' ' || s.system_code || ' '
                                       || coalesce(src_sys.system_code, '')), lower(%(search)s)) > 0)"""
        )

        cur.execute("SELECT count(*) AS total" + matching, params)
        total = cur.fetchone()["total"]
        cur.execute(
            "SELECT DISTINCT coalesce(src_sys.system_code, s.system_code) AS system_code" + matching + " ORDER BY 1",
            {**params, "system_code": None, "search": None},
        )
        systems = [row["system_code"] for row in cur.fetchall()]
        cur.execute(
            """SELECT o.object_id, o.object_schema, o.object_name, lower(btrim(z.zone_code)) AS zone_code,
                      ot.object_type_code, st.tenant_id AS source_tenant_id, st.tenant_code AS source_tenant_code,
                      st.tenant_name AS source_tenant_name, st.tenant_visibility AS source_tenant_visibility,
                      ct.tenant_code AS connection_tenant_code, c.connection_code, s.system_code,
                      coalesce(src_sys.system_code, s.system_code) AS source_system_code,
                      o.is_active AND c.is_active AS is_active"""
            + matching
            + """
                ORDER BY coalesce(array_position(%(zone_order)s::text[], lower(btrim(z.zone_code))::text), 99),
                         lower(o.object_schema), lower(o.object_name), o.object_id
                LIMIT %(limit)s OFFSET %(offset)s""",
            params,
        )
        rows = cur.fetchall()

    return TablePage(tables=[_to_table(row, tenant_id) for row in rows], page=page, total=total, systems=systems)


def _to_table(row, tenant_id):
    return CatalogTable(
        object_id=row["object_id"],
        object_schema=row["object_schema"],
        object_name=row["object_name"],
        zone_code=row["zone_code"],
        object_type_code=row["object_type_code"],
        source_tenant_code=row["source_tenant_code"],
        source_tenant_name=row["source_tenant_name"],
        is_global=row["source_tenant_id"] != tenant_id,
        connection_tenant_code=row["connection_tenant_code"],
        connection_code=row["connection_code"],
        system_code=row["system_code"],
        source_system_code=row["source_system_code"],
        is_active=row["is_active"],
        can_scope=is_scope_zone(row["zone_code"])
        and is_scope_tenant(row["source_tenant_id"], row["source_tenant_visibility"], tenant_id),
    )


def _known_zones(cur, zones):
    """The zone codes in lower case, or ValueError naming the zones there are."""
    cur.execute("SELECT lower(zone_code) AS code FROM reference.zone WHERE is_active ORDER BY zone_id")
    known = [row["code"] for row in cur.fetchall()]
    codes = [str(zone).strip().lower() for zone in zones]
    unknown = [zone for zone, code in zip(zones, codes) if code not in known]
    if unknown:
        raise ValueError(f"unknown zone {unknown}; zones are {', '.join(known)}")
    return codes


def list_systems(conn, principal_id, tenant_id, via_mcp=False):
    """The tenant's systems, for Home and Add Tables: the systems its active connections reach, with or without
    tables. Each with its type, how many connections reach it, how many active Source tables of the tenant sit on
    them, and how many active Bronze tables of the tenant come from it (a Bronze table's system is its source table's,
    `SOURCE_SYSTEM`). Anyone who can read the tenant may ask (ACCESS-001)."""
    require(conn, principal_id, tenant_id, READ, via_mcp=via_mcp)
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """SELECT s.system_code, s.system_name, st.system_type_code, count(DISTINCT c.connection_id) AS connection_count,
                      count(DISTINCT o.object_id) FILTER (WHERE lower(btrim(z.zone_code)) = 'source') AS source_count,
                      (SELECT count(*) FROM core.object AS o
                         JOIN reference.zone AS z ON z.zone_id = o.zone_id"""
            + SOURCE_SYSTEM
            + """
                        WHERE o.source_tenant_id = %(t)s AND o.is_active AND lower(btrim(z.zone_code)) = 'bronze'
                          AND src_sys.system_code = s.system_code) AS bronze_count
                 FROM core.connection AS c
                 JOIN core.system AS s ON s.system_id = c.system_id
                 JOIN reference.system_type AS st ON st.system_type_id = s.system_type_id
                 LEFT JOIN core.object AS o
                   ON o.connection_id = c.connection_id AND o.source_tenant_id = c.tenant_id AND o.is_active
                 LEFT JOIN reference.zone AS z ON z.zone_id = o.zone_id
                WHERE c.tenant_id = %(t)s AND c.is_active
                GROUP BY s.system_code, s.system_name, st.system_type_code
                ORDER BY s.system_code""",
            {"t": tenant_id},
        )
        return cur.fetchall()
