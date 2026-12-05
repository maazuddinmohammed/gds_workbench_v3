"""Who may read and change what.

Every web route, MCP tool and Bridge call starts with `require(...)`. It makes the access checks in a fixed order
and stops at the first one that fails. The rules are in docs/rules/access.md and docs/rules/change-sets.md, and the
flow is in design/shared/access.md.

Each check is one small function named after its rule ID (for example `access_001`), so a failing check is easy to
find from the problem it shows. `core/` never opens a database connection itself: the caller passes one in.
"""

from dataclasses import dataclass

from psycopg.rows import dict_row

from core.problems import NotFound, Refused

# The three permissions.
READ = "READ"
CHANGE = "CHANGE"
MANAGE_TENANT = "MANAGE_TENANT"

# What each role may do. Changing a role means changing this map only; no route changes.
ROLE_PERMISSIONS = {
    "viewer": {READ},
    "developer": {READ, CHANGE},
    "tenant_admin": {READ, CHANGE, MANAGE_TENANT},
}

# How each role is named to people, for messages such as "needs Developer".
ROLE_NAMES = {"viewer": "Viewer", "developer": "Developer", "tenant_admin": "Tenant Admin"}


@dataclass(frozen=True)
class Access:
    """What `require` found out: who is asking, in which tenant (and project), with which role."""

    principal_id: int
    tenant_id: int
    role: str
    project_id: int | None = None


def require(conn, principal_id, tenant_id, permission, project_id=None, via_mcp=False, taking_lock=False,
            outside_catalog=False, running_sql=False):
    """Check that a user may do something in a tenant, or raise `NotFound` / `Refused` naming the rule.

    - `permission` is READ, CHANGE or MANAGE_TENANT.
    - `project_id` is given when the action is about one project. It must belong to the tenant.
    - `via_mcp` is True only in the MCP server's code (MCP tools and the Bridge), never read from the request.
    - `taking_lock` is True only when the call is taking the tenant lock itself, which cannot need the lock.
    - `outside_catalog` is True for a change that is neither a project's nor the catalog's (creating a project,
      saving a tenant's prompt), so no read-only switch applies.
    - `running_sql` is True only for the tool that runs a person's own SQL on Databricks (ACCESS-010).

    Returns an `Access` with the user's role in the tenant.
    """
    if permission not in (READ, CHANGE, MANAGE_TENANT):
        raise ValueError(f"unknown permission: {permission}")

    with conn.cursor(row_factory=dict_row) as cur:
        user = _load_user(cur, principal_id)
        tenant = _load_tenant(cur, tenant_id)
        member = _load_membership(cur, tenant_id, principal_id)
        project = _load_project(cur, project_id) if project_id is not None else None

        # 1 and 2. The user is active and can read the tenant (and the project is in it).
        role = access_001(user, tenant, member, project)
        # 3. MCP access, only for calls through the MCP server.
        if via_mcp:
            access_004(user, tenant, member)
        # 4. The role has the permission.
        access_002(role, permission)

        if permission == CHANGE and not taking_lock:
            # 5. You hold the tenant lock.
            access_003(_load_tenant_lock(cur, tenant_id), principal_id, tenant)
            # 6. The project, or the catalog, is not switched to read-only.
            if project is not None:
                change_set_004(project)
            elif not outside_catalog:
                change_set_011(tenant)

        # 7. SQL access, only for running a person's own SQL on Databricks.
        if running_sql:
            access_010(user, tenant, member)

    return Access(principal_id=principal_id, tenant_id=tenant_id, role=role, project_id=project_id)


# --- Who you are and where you can go ------------------------------------------------------------------------------


@dataclass(frozen=True)
class User:
    """A signed-in person, as the apps show them."""

    principal_id: int
    email: str
    display_name: str
    is_super_admin: bool


@dataclass(frozen=True)
class MyTenant:
    """A tenant you can read, and your role in it."""

    tenant_id: int
    tenant_code: str
    tenant_name: str
    tenant_description: str | None
    tenant_catalog: str  # the Databricks catalog
    tenant_visibility: str
    is_data_lake: bool
    data_lake_connection: dict | None  # row key of the lake connection its Bronze, Silver and Gold land in
    tenant_metadata_version: int
    is_metadata_locked: bool  # catalog lock (CHANGE-SET-011)
    project_count: int  # its active projects, for the start page
    connection_codes: list[str]  # its active connections; the start page lists a data store's
    role: str
    mcp_access_enabled: bool  # your MCP access in this tenant (ACCESS-004); Super Admins always have it
    sql_access_enabled: bool  # your SQL access in this tenant (ACCESS-010); Super Admins always have it
    permissions: list[str]  # what the role may do (ROLE_PERMISSIONS), so the apps can offer only what you may do


def find_user(conn, email):
    """The active user with this email (any upper or lower case), or None.

    This is how the web app turns the email from the Databricks sign-in into a user. It checks nothing else: what
    the user may do is decided by `require` on every call.
    """
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """SELECT principal_id, principal_email, principal_display_name, is_super_admin
                 FROM security.principal WHERE principal_email = lower(btrim(%s)) AND is_active""",
            (email or "",),
        )
        row = cur.fetchone()
    if row is None:
        return None
    return User(row["principal_id"], row["principal_email"], row["principal_display_name"], row["is_super_admin"])


def find_user_by_object_id(conn, entra_object_id):
    """The active user with this Microsoft (Entra) object ID, or None.

    This is how the MCP server turns the object ID from the App Service sign-in into a user, the same way
    `find_user` does for the web app's email. It checks nothing else: what the user may do is decided by `require`.
    """
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """SELECT principal_id, principal_email, principal_display_name, is_super_admin
                 FROM security.principal WHERE entra_object_id = %s AND is_active""",
            (entra_object_id,),
        )
        row = cur.fetchone()
    if row is None:
        return None
    return User(row["principal_id"], row["principal_email"], row["principal_display_name"], row["is_super_admin"])

def find_tenant(conn, principal_id, tenant_code, via_mcp=False):
    """The id of the tenant with this code, if you can read it; otherwise "not found" (ACCESS-001).

    The MCP tools name a tenant by its code; this turns it into the id every other core/ function takes.
    """
    row = conn.execute(
        "SELECT tenant_id FROM core.tenant WHERE lower(btrim(tenant_code)) = lower(btrim(%s))", (tenant_code or "",)
    ).fetchone()
    if row is None:
        raise NotFound("ACCESS-001", "Tenant not found.")
    require(conn, principal_id, row[0], READ, via_mcp=via_mcp)
    return row[0]


def my_tenants(conn, principal_id):
    """Every active tenant you can read (ACCESS-001), by name, with your role in each.

    That is your memberships and every global tenant; a Super Admin reads every tenant. Your role in each comes
    from `require`, so the role rules exist once. A user that is switched off is refused (ACCESS-001).
    """
    with conn.cursor(row_factory=dict_row) as cur:
        _active(_load_user(cur, principal_id))
        cur.execute(
            """SELECT t.tenant_id, t.tenant_code, t.tenant_name, t.tenant_description, t.tenant_catalog,
                      t.tenant_visibility, t.is_data_lake, t.tenant_metadata_version, t.is_metadata_locked,
                      CASE WHEN c.connection_id IS NOT NULL THEN jsonb_build_object(
                          'tenant_code', ct.tenant_code, 'system_code', s.system_code,
                          'connection_code', c.connection_code) END AS data_lake_connection,
                      coalesce(u.is_super_admin OR a.mcp_access_enabled, FALSE) AS mcp_access_enabled,
                      coalesce(u.is_super_admin OR a.sql_access_enabled, FALSE) AS sql_access_enabled,
                      (SELECT count(*) FROM project.project AS p WHERE p.tenant_id = t.tenant_id AND p.is_active)
                          AS project_count,
                      ARRAY(SELECT tc.connection_code FROM core.connection AS tc
                             WHERE tc.tenant_id = t.tenant_id AND tc.is_active ORDER BY tc.connection_code)
                          AS connection_codes
                 FROM core.tenant AS t
                 JOIN security.principal AS u ON u.principal_id = %(p)s
                 LEFT JOIN security.tenant_principal_access AS a
                   ON a.tenant_id = t.tenant_id AND a.principal_id = %(p)s
                 LEFT JOIN core.connection AS c ON c.connection_id = t.data_lake_connection_id
                 LEFT JOIN core.tenant AS ct ON ct.tenant_id = c.tenant_id
                 LEFT JOIN core.system AS s ON s.system_id = c.system_id
                WHERE t.is_active AND (t.tenant_visibility = 'global' OR a.principal_id IS NOT NULL OR u.is_super_admin)
                ORDER BY lower(t.tenant_name), t.tenant_id""",
            {"p": principal_id},
        )
        rows = cur.fetchall()
    tenants = []
    for row in rows:
        role = require(conn, principal_id, row["tenant_id"], READ).role
        tenants.append(MyTenant(**row, role=role, permissions=sorted(ROLE_PERMISSIONS[role])))
    return tenants


# --- The checks, one per rule --------------------------------------------------------------------------------------


def access_001(user, tenant, member, project):
    """ACCESS-001: you can only see a tenant you have access to. Returns your role in it.

    A user that is switched off is refused. A tenant you cannot read, or a project that is not in the tenant,
    gives "not found", so an outsider cannot tell that it exists.
    """
    _active(user)
    if tenant is None or not tenant["is_active"]:
        raise NotFound("ACCESS-001", "Tenant not found.")

    if user["is_super_admin"]:
        role = "tenant_admin"  # a Super Admin counts as a Tenant Admin in every tenant
    elif member is not None:
        role = member["tenant_role"]  # a member keeps their own role, in a global tenant too
    elif tenant["tenant_visibility"] == "global":
        role = "viewer"  # anyone signed in is a Viewer in a global tenant
    else:
        raise NotFound("ACCESS-001", "Tenant not found.")

    if project is not None and project["tenant_id"] != tenant["tenant_id"]:
        raise NotFound("ACCESS-001", "Project not found.")
    return role


def _active(user):
    """Part of ACCESS-001: a user that is switched off, or does not exist, may do nothing."""
    if user is None or not user["is_active"]:
        raise Refused("ACCESS-001", "Your user is switched off or does not exist.")


def access_002(role, permission):
    """ACCESS-002: every action needs a role that is allowed to do it."""
    if permission not in ROLE_PERMISSIONS[role]:
        needed = next(r for r, perms in ROLE_PERMISSIONS.items() if permission in perms)
        raise Refused("ACCESS-002", f"This needs {ROLE_NAMES[needed]}. You are {ROLE_NAMES[role]}.")


def access_003(lock, principal_id, tenant):
    """ACCESS-003: every change needs the tenant lock, and you must hold it.

    `lock` is the tenant's lock row if it has not ended yet, otherwise None. Super Admins follow this too.
    """
    if lock is None:
        raise Refused("ACCESS-003", f"Take the lock on {tenant['tenant_name']} first.")
    if lock["locked_by_principal_id"] != principal_id:
        until = lock["tenant_lock_expires_time"].strftime("%Y-%m-%d %H:%M %Z")
        raise Refused(
            "ACCESS-003",
            f"{tenant['tenant_name']} is locked by {lock['locked_by_display_name']} until {until}.",
        )


def access_004(user, tenant, member):
    """ACCESS-004: the MCP server and the Bridge need MCP access in that tenant.

    Every role needs the switch on its membership. Super Admins always have it. Someone who reads a global tenant
    without being a member has no membership, so no switch.
    """
    if user["is_super_admin"]:
        return
    if member is None or not member["mcp_access_enabled"]:
        raise Refused(
            "ACCESS-004",
            f"You do not have MCP access in {tenant['tenant_name']}. Ask a Tenant Admin, or use the web app.",
        )


def access_010(user, tenant, member):
    """ACCESS-010: running your own SQL on Databricks through MCP needs SQL access in that tenant. Super Admins always
    have it."""
    if user["is_super_admin"]:
        return
    if member is None or not member["sql_access_enabled"]:
        raise Refused("ACCESS-010", f"You do not have SQL access in {tenant['tenant_name']}. Ask a Tenant Admin.")


def change_set_004(project):
    """CHANGE-SET-004: a locked project cannot change."""
    if project["is_locked"]:
        raise Refused("CHANGE-SET-004", f"{project['project_name']} is locked. Ask a Tenant Admin to unlock it.")


def change_set_011(tenant):
    """CHANGE-SET-011: a locked catalog cannot change."""
    if tenant["is_metadata_locked"]:
        raise Refused(
            "CHANGE-SET-011", f"{tenant['tenant_name']}'s catalog is locked. Ask a Tenant Admin to unlock it."
        )


# --- Reading the rows the checks need ------------------------------------------------------------------------------


def _load_user(cur, principal_id):
    cur.execute(
        "SELECT principal_id, is_active, is_super_admin FROM security.principal WHERE principal_id = %s",
        (principal_id,),
    )
    return cur.fetchone()


def _load_tenant(cur, tenant_id):
    cur.execute(
        """SELECT tenant_id, tenant_name, tenant_visibility, is_metadata_locked, is_active
             FROM core.tenant WHERE tenant_id = %s""",
        (tenant_id,),
    )
    return cur.fetchone()


def _load_membership(cur, tenant_id, principal_id):
    cur.execute(
        """SELECT tenant_role, mcp_access_enabled, sql_access_enabled FROM security.tenant_principal_access
            WHERE tenant_id = %s AND principal_id = %s""",
        (tenant_id, principal_id),
    )
    return cur.fetchone()


def _load_project(cur, project_id):
    cur.execute(
        "SELECT project_id, tenant_id, project_name, is_locked FROM project.project WHERE project_id = %s",
        (project_id,),
    )
    return cur.fetchone()


def _load_tenant_lock(cur, tenant_id):
    """The tenant's lock if it has not ended yet. A lock past its end time counts as no lock."""
    cur.execute(
        """SELECT l.locked_by_principal_id, l.tenant_lock_expires_time, p.principal_display_name AS locked_by_display_name
             FROM security.tenant_lock AS l
             JOIN security.principal AS p ON p.principal_id = l.locked_by_principal_id
            WHERE l.tenant_id = %s AND l.tenant_lock_expires_time > CURRENT_TIMESTAMP""",
        (tenant_id,),
    )
    return cur.fetchone()


def list_members(conn, principal_id, tenant_id, via_mcp=False):
    """The tenant's people for Tenant Access: each member with role, MCP and SQL access, whether they are active, and
    when and by whom they were added, by name. Super Admins are left out: they reach every tenant. Needs MANAGE_TENANT
    (ACCESS-002), as the page does."""
    require(conn, principal_id, tenant_id, MANAGE_TENANT, via_mcp=via_mcp)
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """SELECT p.principal_display_name, p.principal_email, a.tenant_role, a.mcp_access_enabled,
                      a.sql_access_enabled, p.is_active, a.granted_time, g.principal_display_name AS granted_by_display_name
                 FROM security.tenant_principal_access AS a JOIN security.principal AS p USING (principal_id)
                 JOIN security.principal AS g ON g.principal_id = a.granted_by_principal_id
                WHERE a.tenant_id = %s AND NOT p.is_super_admin ORDER BY lower(p.principal_display_name)""",
            (tenant_id,),
        )
        return cur.fetchall()


# --- Tenant Access: what a Tenant Admin changes, saved at once (Nov 29, Maaz) ----------------------------------------
# Each needs MANAGE_TENANT and not the tenant lock (ACCESS-002), so a Tenant Admin can always unlock. The user load
# adds the people; here a member's role, MCP access and SQL access change, and the catalog lock switches.


def set_member(conn, principal_id, tenant_id, principal_email, tenant_role=None, mcp_access_enabled=None,
               sql_access_enabled=None, via_mcp=False):
    """Change a member's role, MCP access or SQL access; a value left as None stays. The member is named by email."""
    require(conn, principal_id, tenant_id, MANAGE_TENANT, via_mcp=via_mcp)
    if tenant_role is not None and tenant_role not in ROLE_PERMISSIONS:
        raise ValueError(f"A role is one of {', '.join(ROLE_PERMISSIONS)}.")
    cur = conn.execute(
        """UPDATE security.tenant_principal_access AS a
              SET tenant_role = coalesce(%s, a.tenant_role), mcp_access_enabled = coalesce(%s, a.mcp_access_enabled),
                  sql_access_enabled = coalesce(%s, a.sql_access_enabled), updated_time = CURRENT_TIMESTAMP, updated_by = CURRENT_USER
             FROM security.principal AS p
            WHERE p.principal_id = a.principal_id AND a.tenant_id = %s AND NOT p.is_super_admin
              AND lower(btrim(p.principal_email)) = lower(btrim(%s))""",
        (tenant_role, mcp_access_enabled, sql_access_enabled, tenant_id, principal_email),
    )
    if cur.rowcount == 0:
        raise NotFound("ACCESS-001", f"{principal_email} is not a member of this tenant.")


def set_catalog_lock(conn, principal_id, tenant_id, is_locked, via_mcp=False):
    """Lock or unlock the tenant's metadata catalog (CHANGE-SET-011 then stops or lets metadata changes)."""
    require(conn, principal_id, tenant_id, MANAGE_TENANT, via_mcp=via_mcp)
    conn.execute("""UPDATE core.tenant SET is_metadata_locked = %s, updated_time = CURRENT_TIMESTAMP,
                           updated_by = CURRENT_USER WHERE tenant_id = %s""", (is_locked, tenant_id))
