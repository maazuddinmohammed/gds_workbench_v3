"""Running read-only SQL on Databricks: profiling's own queries, and a person's own SQL through MCP
(docs/rules/databricks-sql.md).

One piece of calling code, like core/ai.py: the Databricks SQL Statement Execution API over HTTPS, with Python's own
urllib, so no package is needed. The connection values come from the tenant's data lake connection for an
environment (`core.connection_value`): `databricks_host_name`, `databricks_http_path` and `databricks_token`, as in
v2. A parameter marked `is_key_vault` holds a secret's name, never the secret: the app passes `secret(name)`, which
reads it from its own settings (App Service and Databricks Apps put Key Vault secrets there), or None when there is
no such setting. core/ never reads settings itself.

A person's own SQL (`execute_sql`) is checked first with the rules in docs/rules/databricks-sql.md, one function per
rule ID, and runs only when it is one statement that reads.

Not tried against a real workspace yet (Nov 28): there is no Databricks locally.
"""

import json
import time
import urllib.request

import sqlglot
from psycopg.rows import dict_row
from sqlglot import exp

from core.access import READ, require
from core.problems import Refused

PARAMETERS = ("databricks_host_name", "databricks_http_path", "databricks_token")
WAIT_SECONDS = 600
ROW_LIMIT = 50
SECRET_FUNCTIONS = ("secret", "try_secret")


def execute_sql(conn, principal_id, tenant_id, environment_code, sql, secret, via_mcp=False):
    """Run a person's own SQL on the tenant's data lake (X3): the rows of one statement that reads, at most 50.

    Needs SQL access (ACCESS-010). Values come back as Databricks gives them: text, or null.
    """
    require(conn, principal_id, tenant_id, READ, via_mcp=via_mcp, running_sql=True)
    statement = databricks_sql_001(sql)
    databricks_sql_002(statement)
    databricks_sql_003(statement)
    values = lake_values(conn, tenant_id, environment_code, "DATABRICKS-SQL-004")
    answer = _statement(values, secret, sql, row_limit=ROW_LIMIT)
    rows = answer.get("result", {}).get("data_array") or []
    return {"row_limit": ROW_LIMIT, "columns": [c["name"] for c in answer["manifest"]["schema"]["columns"]],
            "rows": rows, "row_count": len(rows), "rows_truncated": answer["manifest"].get("truncated", False)}


def databricks_sql_001(sql):
    """DATABRICKS-SQL-001: the SQL is one statement that only reads (a query, SHOW or DESCRIBE). Returns it parsed."""
    try:
        statements = [s for s in sqlglot.parse(sql, read="databricks")
                      if s is not None and not isinstance(s, exp.Semicolon)]  # a comment after the last semicolon
    except sqlglot.errors.ParseError as error:
        raise Refused("DATABRICKS-SQL-001", f"The SQL does not parse as Databricks SQL ({str(error).splitlines()[0]}).")
    if len(statements) != 1:
        raise Refused("DATABRICKS-SQL-001", f"Send one statement; the SQL holds {len(statements)}. Use CTEs in place "
                                            "of temporary views.")
    statement = statements[0]
    if isinstance(statement, exp.Command):  # sqlglot keeps SHOW, and statements it does not know, as a Command
        if statement.this.upper() != "SHOW":
            raise Refused("DATABRICKS-SQL-001", f"{statement.this.upper()} is not a read. Only a query, SHOW or "
                                                "DESCRIBE runs.")
        return statement
    writes = next((n for n in statement.walk() if isinstance(n, (exp.DDL, exp.DML, exp.Into))), None)
    if writes or not isinstance(statement, (exp.Query, exp.Values, exp.Describe)):
        raise Refused("DATABRICKS-SQL-001", f"{(writes or statement).key.upper()} is not a read. Only a query, SHOW or "
                                            "DESCRIBE runs.")
    return statement


def databricks_sql_002(statement):
    """DATABRICKS-SQL-002: every table is named as catalog.schema.table; a CTE's own name is fine."""
    ctes = {c.alias_or_name.lower() for c in statement.find_all(exp.CTE)}
    for t in statement.find_all(exp.Table):
        if not isinstance(t.this, exp.Identifier) or (not t.db and t.name.lower() in ctes):
            continue  # a table function such as read_files(...), or a CTE
        if not (t.catalog and t.db):
            name = ".".join(filter(None, (t.db, t.name)))
            raise Refused("DATABRICKS-SQL-002", f"Write {name} as catalog.schema.table.")


def databricks_sql_003(statement):
    """DATABRICKS-SQL-003: the SQL calls no secret function."""
    for f in statement.find_all(exp.Func):
        if (f.name if isinstance(f, exp.Anonymous) else f.sql_name()).lower() in SECRET_FUNCTIONS:
            raise Refused("DATABRICKS-SQL-003", "The SQL calls a secret function, which would show a secret.")


def lake_values(conn, tenant_id, environment_code, rule_id):
    """The Databricks values of the tenant's data lake connection for an environment ({parameter: (value, is_secret)}).

    Missing values refuse the call with `rule_id`: RUN-005 for profiling, DATABRICKS-SQL-004 for a person's own SQL.
    """
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """SELECT p.connection_parameter_code, v.connection_value, p.is_key_vault
                 FROM core.tenant AS t
                 JOIN core.connection_value AS v ON v.connection_id = t.data_lake_connection_id
                 JOIN reference.connection_parameter AS p USING (connection_parameter_id)
                 JOIN reference.environment AS e USING (environment_id)
                WHERE t.tenant_id = %s AND lower(e.environment_code) = lower(%s)""",
            (tenant_id, environment_code),
        )
        values = {r["connection_parameter_code"]: (r["connection_value"], r["is_key_vault"]) for r in cur.fetchall()}
    missing = [p for p in PARAMETERS if not (values.get(p) or (None,))[0]]
    if missing:
        raise Refused(rule_id, f"The tenant's data lake connection has no {', '.join(missing)} for {environment_code}.")
    return values


def run(values, secret, sql, parameters=None):
    """Run one statement and return its rows as dicts. `parameters` are named (`:b0` in the SQL)."""
    answer = _statement(values, secret, sql, parameters)
    names = [c["name"] for c in answer["manifest"]["schema"]["columns"]]
    return [dict(zip(names, row)) for row in answer.get("result", {}).get("data_array") or []]


def _statement(values, secret, sql, parameters=None, row_limit=None):
    """Run one statement and return Databricks' answer once it has succeeded. `row_limit` cuts the rows and sets
    `manifest.truncated` when there were more."""
    def value(name):
        raw, is_secret = values[name]
        found = secret(raw) if is_secret else raw
        if not found:  # named by the parameter, never by its value, which may be the secret itself
            raise RuntimeError(f"{name} is a Key Vault value, and the app has no setting of the name it holds.")
        return found

    host, token = value("databricks_host_name"), value("databricks_token")
    warehouse = value("databricks_http_path").rstrip("/").rsplit("/", 1)[-1]
    body = {"warehouse_id": warehouse, "statement": sql, "wait_timeout": "30s", "on_wait_timeout": "CONTINUE",
            "format": "JSON_ARRAY", "disposition": "INLINE",
            "parameters": [{"name": k, "value": str(v)} for k, v in (parameters or {}).items()]}
    if row_limit:
        body["row_limit"] = row_limit
    answer = _call(host, token, "POST", "/api/2.0/sql/statements", body)
    waited = 0
    while answer["status"]["state"] in ("PENDING", "RUNNING") and waited < WAIT_SECONDS:
        time.sleep(2)
        waited += 2
        answer = _call(host, token, "GET", f"/api/2.0/sql/statements/{answer['statement_id']}")
    if answer["status"]["state"] != "SUCCEEDED":
        error = answer["status"].get("error", {}).get("message", answer["status"]["state"])
        raise RuntimeError(f"Databricks: {error}")
    return answer


def _call(host, token, method, path, body=None):
    request = urllib.request.Request(f"https://{host}{path}", method=method,
                                     data=json.dumps(body).encode() if body is not None else None,
                                     headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.loads(response.read())
