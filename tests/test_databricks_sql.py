"""Tests for a person's own SQL on Databricks (core/databricks.py, docs/rules/databricks-sql.md): the pass and fail
examples of DATABRICKS-SQL-001 to 004 and that SQL access (ACCESS-010) comes first. Databricks cannot be reached
locally, so every test stops before anything would be sent."""

import pytest

from core import databricks
from core.problems import Refused


def check(sql):
    statement = databricks.databricks_sql_001(sql)
    databricks.databricks_sql_002(statement)
    databricks.databricks_sql_003(statement)


def refused(rule_id, call):
    with pytest.raises(Refused) as info:
        call()
    assert info.value.rule_id == rule_id
    return info.value.message


@pytest.mark.parametrize("sql", [
    "SELECT status, count(*) AS n FROM acme_prod.bronze_erp.orders GROUP BY status",
    "WITH open_orders AS (SELECT * FROM acme_prod.bronze_erp.orders WHERE status = 'OPEN') SELECT count(*) FROM open_orders;",
    "WITH orders AS (SELECT * FROM acme_prod.bronze_erp.orders) SELECT * FROM orders",
    "SELECT * FROM acme_prod.bronze_erp.orders UNION ALL SELECT * FROM acme_prod.bronze_erp.orders_old",
    "VALUES (1, 'a')",
    "SHOW TABLES IN acme_prod.bronze_erp",
    "DESCRIBE TABLE acme_prod.bronze_erp.orders",
    "SELECT * FROM read_files('abfss://landing@lake.dfs.core.windows.net/erp/')",
])
def test_one_read_with_full_table_names_passes(sql):
    check(sql)


@pytest.mark.parametrize("sql, found", [
    ("SELECT 1; SELECT 2", "holds 2"),
    ("-- nothing", "holds 0"),
    ("SELECT * FROM (", "does not parse"),
    ("DELETE FROM acme_prod.bronze_erp.orders", "DELETE is not a read"),
    ("CREATE OR REPLACE TEMPORARY VIEW v AS SELECT * FROM acme_prod.bronze_erp.orders", "CREATE is not a read"),
    ("WITH x AS (SELECT 1) INSERT INTO acme_prod.bronze_erp.orders SELECT * FROM x", "INSERT is not a read"),
    ("SELECT * INTO acme_prod.bronze_erp.copy FROM acme_prod.bronze_erp.orders", "INTO is not a read"),
    ("SET spark.sql.ansi.enabled = false", "SET is not a read"),
    ("VACUUM acme_prod.bronze_erp.orders", "VACUUM is not a read"),
])
def test_databricks_sql_001_anything_but_one_read_is_refused(sql, found):
    assert found in refused("DATABRICKS-SQL-001", lambda: check(sql))


@pytest.mark.parametrize("sql, table", [
    ("SELECT * FROM bronze_erp.orders", "bronze_erp.orders"),
    ("SELECT * FROM acme_prod.bronze_erp.orders AS o JOIN customers AS c ON o.customer_id = c.id", "customers"),
    ("DESCRIBE orders", "orders"),
])
def test_databricks_sql_002_a_short_table_name_is_refused(sql, table):
    assert f"Write {table} as catalog.schema.table" in refused("DATABRICKS-SQL-002", lambda: check(sql))


@pytest.mark.parametrize("sql", [
    "SELECT secret('erp', 'password')",
    "SELECT TRY_SECRET('erp', 'password') AS p FROM acme_prod.bronze_erp.orders",
])
def test_databricks_sql_003_a_secret_function_is_refused(sql):
    refused("DATABRICKS-SQL-003", lambda: check(sql))


def test_databricks_sql_004_a_data_lake_without_databricks_values_is_refused(cat):
    message = refused("DATABRICKS-SQL-004", lambda: databricks.execute_sql(
        cat.conn, cat.demo.sam, cat.erp, "dev", "SELECT 1", secret=None))
    assert "databricks_host_name, databricks_http_path, databricks_token for dev" in message


def test_sql_access_is_checked_before_the_sql(cat):
    refused("ACCESS-010", lambda: databricks.execute_sql(
        cat.conn, cat.eve, cat.erp, "dev", "DELETE FROM acme_prod.bronze_erp.orders", secret=None))
