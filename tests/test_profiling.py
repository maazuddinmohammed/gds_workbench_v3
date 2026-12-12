"""Tests for profiling (core/profiling.py): the queries it writes and how their numbers become profiles. Databricks
cannot be reached locally, so the queries are checked as text and the numbers as a result row would give them."""

import pytest
import sqlglot
from psycopg.rows import dict_row
from sqlglot import exp

from core import blocks, profiling
from core.problems import Refused
from core.tenant_lock import take_lock

TABLE = {"object_schema": "sales", "object_name": "orders", "batch_attribute_name": "batch_id", "has_foreign_catalog": False}
COLUMNS = [{"attribute_name": "order_id", "attribute_data_type": "STRING"},
           {"attribute_name": "amount", "attribute_data_type": "DECIMAL(16,2)"},
           {"attribute_name": "tags", "attribute_data_type": "ARRAY<STRING>"}]


def test_one_aggregate_query_per_fifty_columns_measured_on_the_batches():
    many = [{"attribute_name": f"c{i}", "attribute_data_type": "INT"} for i in range(120)]
    queries = list(profiling.aggregate_queries("acme", TABLE, many, ["7", "8"]))
    assert [len(chunk) for chunk, _, _ in queries] == [50, 50, 20]
    chunk, sql, params = queries[0]
    assert sql.endswith("FROM `acme`.`sales`.`orders` WHERE `batch_id` IN (:b0, :b1)") and params == {"b0": "7", "b1": "8"}


def test_lengths_and_blanks_only_for_text_and_no_distinct_for_lists():
    [(chunk, sql, params)] = profiling.aggregate_queries("acme", TABLE | {"batch_attribute_name": None}, COLUMNS, [])
    assert "LENGTH(`order_id`)" in sql and "TRIM(`order_id`)" in sql and "LENGTH(`amount`)" not in sql
    assert "COUNT(DISTINCT `tags`)" not in sql and "COUNT(DISTINCT `amount`)" in sql
    assert params == {} and "WHERE" not in sql


def test_samples_scan_the_table_once_and_rank_values_already_counted():
    sql, params = profiling.sample_query("acme", TABLE, COLUMNS, ["7"], 5)
    tree = sqlglot.parse_one(sql, dialect="databricks")
    assert [t.sql("databricks") for t in tree.find_all(exp.Table)] == ["`acme`.`sales`.`orders`"]  # once, for all columns
    assert tree.find(exp.Window).find(exp.Count) is None  # Databricks refuses a count inside the ranking: MISSING_GROUP_BY
    assert "stack(3, 0, CAST(`order_id` AS STRING), 1, CAST(`amount` AS STRING)" in sql and params == {"b0": "7"}


def test_a_result_row_becomes_counts_and_percentages():
    row = {"row_count": 200, "c0_non_null": 200, "c0_distinct": 200, "c0_blank": 0, "c0_min_length": 8,
           "c0_max_length": 8, "c0_avg_length": 8.0, "c1_non_null": 150, "c1_distinct": 30, "c2_non_null": 0}
    records = profiling.profile_records(TABLE, COLUMNS, [(COLUMNS, row)], {"order_id": ["A-1", "A-2"]})
    order, amount, tags = records
    assert (order["null_count"], order["percent_distinct"], order["sample_values"]) == (0, 100.0, ["A-1", "A-2"])
    assert (amount["null_count"], amount["percent_null"], amount["percent_duplicates"]) == (50, 25.0, 80.0)
    assert (tags["distinct_count"], tags["percent_distinct"], tags["sample_values"]) == (None, None, [])


def kna1_with_names_in_a_foreign_catalog(d, has_foreign_catalog):
    """KNA1 (zone Source) in scope, its connection naming the foreign catalog sap_fc, where KNA1 is kna1 and its
    columns KUNNR and ERDAT (the batch column) are kunnr and erdat; its schema and other columns have no name there.
    Returns the table and its columns as profiling reads them."""
    d.conn.execute("""INSERT INTO project.project_input_scope (project_id, object_id)
                      SELECT %s, object_id FROM core.object WHERE object_name = 'KNA1'""", (d.sales,))
    d.conn.execute("UPDATE core.connection SET has_foreign_catalog = %s, foreign_catalog = 'sap_fc' "
                   "WHERE connection_code = 'sap_erp'", (has_foreign_catalog,))
    d.conn.execute("UPDATE core.object SET fc_object_name = 'kna1', batch_attribute_name = 'ERDAT' WHERE object_name = 'KNA1'")
    d.conn.execute("""UPDATE core.attribute SET fc_attribute_name = lower(attribute_name) WHERE attribute_name IN ('KUNNR', 'ERDAT')
                        AND object_id = (SELECT object_id FROM core.object WHERE object_name = 'KNA1')""")
    cur = d.conn.cursor(row_factory=dict_row)
    table = next(t for t in blocks.scope_tables(cur, d.sales) if t["object_name"] == "KNA1")
    return profiling.foreign_names(cur, table, blocks.columns(cur, d.sales, table["object_id"]))


def test_a_table_whose_connection_has_a_foreign_catalog_is_read_there_by_its_names_there(demo_data):
    table, columns = kna1_with_names_in_a_foreign_catalog(demo_data, True)
    [(chunk, sql, params)] = profiling.aggregate_queries("acme", table, columns, ["7"])
    assert sql.endswith("FROM `sap_fc`.`sap`.`kna1` WHERE `erdat` IN (:b0)")  # no schema name there: its own
    assert "COUNT(`kunnr`) AS c0_non_null" in sql and "COUNT(`NAME1`) AS c1_non_null" in sql
    sql, params = profiling.sample_query("acme", table, columns, ["7"], 5)
    assert "CAST(`kunnr` AS STRING)" in sql and "FROM `sap_fc`.`sap`.`kna1` WHERE `erdat` IN (:b0)" in sql
    row = {"row_count": 10} | {f"c{i}_non_null": 10 for i in range(len(chunk))}
    records = profiling.profile_records(table, columns, [(chunk, row)], None)
    assert [(r["object_name"], r["attribute_name"]) for r in records[:2]] == [("KNA1", "KUNNR"), ("KNA1", "NAME1")]


def test_without_a_foreign_catalog_a_table_is_read_in_the_tenant_s_catalog_by_its_own_names(demo_data):
    table, columns = kna1_with_names_in_a_foreign_catalog(demo_data, False)
    [(chunk, sql, params)] = profiling.aggregate_queries("acme", table, columns, ["7"])
    assert sql.endswith("FROM `acme`.`sap`.`KNA1` WHERE `ERDAT` IN (:b0)") and "COUNT(`KUNNR`) AS c0_non_null" in sql


def test_a_batched_table_needs_batch_ids(demo_data):
    d = demo_data
    take_lock(d.conn, d.ben, d.acme)
    d.conn.execute("""INSERT INTO project.project_input_scope (project_id, object_id)
                      SELECT %s, object_id FROM core.object WHERE object_name = 'KNA1'""", (d.sales,))
    d.conn.execute("UPDATE core.object SET batch_attribute_name = 'batch_id' WHERE object_name = 'KNA1'")
    with pytest.raises(Refused) as info:
        profiling.start_run(d.conn, d.ben, d.sales, {})
    assert info.value.rule_id == "RUN-005" and "batch IDs" in info.value.message
    run_id = profiling.start_run(d.conn, d.ben, d.sales, {"batch_ids": ["1"]})
    cur = d.conn.cursor(row_factory=dict_row)
    cur.execute("SELECT project_workflow, run_request_document FROM application.run WHERE run_id = %s", (run_id,))
    assert cur.fetchone() == {"project_workflow": "profiling",
                              "run_request_document": {"environment_code": "dev", "batch_ids": ["1"]}}
    assert blocks.scope_tables(cur, d.sales)[0]["batch_attribute_name"] == "batch_id"


def test_a_run_uses_the_project_s_default_environment_unless_it_names_one(demo_data):
    d = demo_data
    take_lock(d.conn, d.ben, d.acme)
    d.conn.execute("""INSERT INTO project.project_input_scope (project_id, object_id)
                      SELECT %s, object_id FROM core.object WHERE object_name = 'KNA1'""", (d.sales,))
    d.conn.execute("INSERT INTO reference.environment (environment_code, environment_name) VALUES ('prod', 'Prod')")
    d.conn.execute("""UPDATE project.project_config SET default_environment_id = environment_id
                        FROM reference.environment WHERE environment_code = 'prod' AND project_id = %s""", (d.sales,))

    def environment(request):
        run_id = profiling.start_run(d.conn, d.ben, d.sales, request)
        d.conn.execute("""UPDATE application.run SET run_status = 'failed', completed_time = CURRENT_TIMESTAMP,
                                                   failure_message = 'Ended by the test.' WHERE run_id = %s""", (run_id,))
        return d.conn.execute("SELECT run_request_document ->> 'environment_code' FROM application.run WHERE run_id = %s",
                              (run_id,)).fetchone()[0]

    assert environment({}) == "prod"
    assert environment({"environment_code": None}) == "prod"  # the MCP tool's environment left out
    assert environment({"environment_code": "dev"}) == "dev"


def profiling_run_with_a_key_vault_token(d):
    """A profiling Run of KNA1 in ACME, whose data lake holds the token itself in a value marked Key Vault."""
    take_lock(d.conn, d.ben, d.acme)
    d.conn.execute("""INSERT INTO project.project_input_scope (project_id, object_id)
                      SELECT %s, object_id FROM core.object WHERE object_name = 'KNA1'""", (d.sales,))
    d.conn.execute("INSERT INTO reference.environment (environment_code, environment_name) VALUES ('dev', 'Dev')")
    for code, value, is_key_vault in (("databricks_host_name", "adb-1.example.invalid", False),
                                      ("databricks_http_path", "/sql/1.0/warehouses/abc", False),
                                      ("databricks_token", "dapi-the-token-itself", True)):
        d.conn.execute("""INSERT INTO reference.connection_parameter
                              (connection_parameter_code, connection_parameter_name, is_key_vault)
                          VALUES (%s, %s, %s)""", (code, code, is_key_vault))
        d.conn.execute("""INSERT INTO core.connection_value (connection_id, environment_id, connection_parameter_id,
                                                             connection_value)
                          SELECT t.data_lake_connection_id, e.environment_id, p.connection_parameter_id, %s
                            FROM core.tenant AS t, reference.environment AS e, reference.connection_parameter AS p
                           WHERE t.tenant_id = %s AND e.environment_code = 'dev' AND p.connection_parameter_code = %s""",
                       (value, d.acme, code))
    return profiling.start_run(d.conn, d.ben, d.sales, {})


def run_end(d, run_id):
    return d.conn.execute("SELECT run_status, failure_message FROM application.run WHERE run_id = %s",
                          (run_id,)).fetchone()


def test_a_key_vault_token_with_no_app_setting_fails_the_run_naming_the_parameter_not_its_value(demo_data):
    run_id = profiling_run_with_a_key_vault_token(demo_data)
    profiling.execute(demo_data.conn, run_id, secret=lambda name: None)  # the app has no setting of that name
    assert run_end(demo_data, run_id) == (
        "failed", "databricks_token is a Key Vault value, and the app has no setting of the name it holds.")


def test_an_unexpected_error_fails_the_run_instead_of_leaving_it_running(demo_data):
    run_id = profiling_run_with_a_key_vault_token(demo_data)
    profiling.execute(demo_data.conn, run_id, secret={}.__getitem__)  # raises KeyError, which nothing expects
    assert run_end(demo_data, run_id)[0] == "failed"
