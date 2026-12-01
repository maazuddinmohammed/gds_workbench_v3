"""Tests for the evaluation's counting script, plugin/scripts/kpis.py: the facts it writes from a snapshot, the KPIs it
counts from both sides' facts, and the report. One small project: Bronze tables raw.customer, raw.orders and
raw.product are in both scopes, raw.promo only in the reference and raw.web_click only in Atlas."""

import csv
import importlib.util
import json
from pathlib import Path

import pytest

_spec = importlib.util.spec_from_file_location("kpis", Path(__file__).parent.parent / "plugin" / "scripts" / "kpis.py")
kpis = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(kpis)

REFERENCE = {
    "scope.csv": ["schema_name,table_name,file",
                  "raw,customer,customer.sql", "raw,orders,orders.sql", "raw,product,product.sql",
                  "raw,promo,product.sql"],
    "operational/entity_sources.csv": [
        "schema_name,table_name,is_driving,entity_name,file",
        "raw,customer,true,Customer,customer.sql", "raw,orders,true,Order,orders.sql",
        "raw,product,true,Product,product.sql", "raw,promo,true,Product,product.sql"],
    "operational/attribute_sources.csv": [
        "schema_name,table_name,column_name,entity_name,attribute_name,file",
        "raw,customer,customer_id,Customer,CustomerID,customer.sql",
        "raw,customer,customer_id,Customer,CustomerNumber,customer.sql",
        "raw,customer,name,Customer,CustomerName,customer.sql",
        "raw,customer,name,Customer,DisplayName,customer.sql",
        "raw,customer,customer_id,Customer,DisplayName,customer.sql",
        "raw,orders,order_id,Order,OrderNumber,orders.sql",
        "raw,orders,customer_id,Order,CustomerID,orders.sql",
        "raw,orders,product_id,Order,ProductID,orders.sql",
        "raw,orders,amount,Order,NetAmount,orders.sql",
        "raw,orders,discount,Order,NetAmount,orders.sql",
        "raw,product,product_id,Product,ProductID,product.sql",
        "raw,product,product_id,Product,ProductNumber,product.sql",
        "raw,product,product_name,Product,ProductName,product.sql",
        "raw,product,product_name,Product,Label,product.sql",
        "raw,promo,promo_name,Product,Label,product.sql"],
    "operational/joins.csv": [
        "schema_name,table_name,column_name,other_schema_name,other_table_name,other_column_name,entity_name,file",
        "raw,orders,customer_id,raw,customer,customer_id,Order,orders.sql",
        "raw,customer,customer_id,raw,orders,customer_id,Customer,customer.sql",
        "raw,orders,product_id,raw,product,product_id,Order,orders.sql",
        "raw,orders,product_id,raw,promo,promo_id,Order,orders.sql"],
    "operational/natural_keys.csv": [
        "entity_name,attribute_name,file",
        "Customer,CustomerNumber,metadata/keys.csv", "Order,OrderNumber,metadata/keys.csv",
        "Product,ProductNumber,metadata/keys.csv"],
    "operational/calculated_columns.csv": [
        "entity_name,attribute_name,expression,file",
        'Order,NetAmount,"amount - COALESCE(discount, 0)",orders.sql',
        "Customer,DisplayName,\"CONCAT(name, ' #', customer_id)\",customer.sql",
        'Product,Label,"COALESCE(promo_name, product_name)",product.sql',
        "Order,LoadedAt,current_timestamp(),orders.sql"],
    "dimensional/entity_sources.csv": [
        "silver_entity_name,is_driving,entity_name,file",
        "Customer,true,DimCustomer,dim_customer.sql", "Product,true,DimProduct,dim_product.sql",
        "Order,true,FactOrder,fact_order.sql", "Customer,false,FactOrder,fact_order.sql"],
    "dimensional/attribute_sources.csv": [
        "silver_entity_name,silver_attribute_name,entity_name,attribute_name,file",
        "Customer,CustomerName,DimCustomer,Name,dim_customer.sql",
        "Product,ProductName,DimProduct,Name,dim_product.sql",
        "Order,NetAmount,FactOrder,NetAmount,fact_order.sql",
        "Order,OrderNumber,FactOrder,OrderNumber,fact_order.sql"],
    "dimensional/joins.csv": [
        "silver_entity_name,silver_attribute_name,other_silver_entity_name,other_silver_attribute_name,"
        "entity_name,file",
        "Order,CustomerID,Customer,CustomerID,FactOrder,fact_order.sql",
        "Order,ProductID,Product,ProductID,FactOrder,fact_order.sql"],
    "dimensional/entity_types.csv": [
        "entity_name,entity_type,file",
        "DimCustomer,dimension,dim_customer.sql", "DimProduct,dimension,dim_product.sql",
        "FactOrder,fact,fact_order.sql"],
}

# What the agent read from Atlas's mappings and load SQL: the mapping also joins raw.product to SalesOrder (not
# driving), and the load SQL names its tables in capitals.
SILVER_STAGE = {
    "entity_sources.csv": ["schema_name,table_name,is_driving,entity_name,file",
                           "raw,customer,true,Client,c", "raw,orders,true,SalesOrder,s"],
    "attribute_sources.csv": ["schema_name,table_name,column_name,entity_name,attribute_name,file",
                              "raw,customer,customer_id,Client,ClientNumber,c", "raw,customer,name,Client,ClientName,c",
                              "raw,orders,order_id,SalesOrder,OrderNumber,s",
                              "raw,orders,customer_id,SalesOrder,ClientID,s", "raw,orders,amount,SalesOrder,Amount,s"],
    "joins.csv": ["schema_name,table_name,column_name,other_schema_name,other_table_name,other_column_name,"
                  "entity_name,file",
                  "raw,orders,customer_id,raw,customer,customer_id,SalesOrder,s"],
}
GOLD_STAGE = {
    "entity_sources.csv": ["silver_entity_name,is_driving,entity_name,file",
                           "Client,true,DimClient,d", "SalesOrder,true,FactSalesOrder,f"],
    "attribute_sources.csv": ["silver_entity_name,silver_attribute_name,entity_name,attribute_name,file",
                              "Client,ClientName,DimClient,Name,d",
                              "SalesOrder,OrderNumber,FactSalesOrder,OrderNumber,f"],
    "joins.csv": ["silver_entity_name,silver_attribute_name,other_silver_entity_name,other_silver_attribute_name,"
                  "entity_name,file", "SalesOrder,ClientID,Client,ClientNumber,FactSalesOrder,f"],
}
ATLAS = {
    "operational/mapping": {**SILVER_STAGE, "entity_sources.csv": SILVER_STAGE["entity_sources.csv"]
                            + ["raw,product,false,SalesOrder,s"]},
    "operational/code": {name: [line.replace("raw,customer", "RAW,CUSTOMER") for line in lines]
                         for name, lines in SILVER_STAGE.items()},
    "dimensional/mapping": GOLD_STAGE,
    "dimensional/code": GOLD_STAGE,
}


def silver_entity(name, sources, attributes, links=(), keys=(), off=(), active=True):
    """An entity.jsonl of the Silver model: sources {(schema, table): is driving}, attributes {name: [Bronze
    column]}."""
    lines = [{"file": "entity", "operational_entity_schema_name": "silver_sales", "operational_entity_name": name},
             {"part": "operational_entity", "operational_entity_name": name, "is_active": active}]
    lines += [{"part": "operational_entity_source", "object_schema": s, "object_name": t, "is_driving_source": driving,
               "is_active": True} for (s, t), driving in sources.items()]
    for attribute, columns in attributes.items():
        lines.append({"part": "operational_attribute", "operational_attribute_name": attribute,
                      "is_natural_key": attribute in keys, "is_active": attribute not in off})
        lines += [{"part": "operational_attribute_source", "operational_attribute_name": attribute, "object_schema": s,
                   "object_name": t, "attribute_name": c, "is_active": True} for s, t, c in columns]
    lines += [{"part": "operational_link", "operational_attribute_name": attribute,
               "parent_operational_entity_name": parent, "is_active": True} for attribute, parent in links]
    return f"silver/silver_sales/{name}/entity.jsonl", lines


def gold_entity(name, kind, sources, attributes, links=()):
    """An entity.jsonl of the Gold model: sources {Silver entity: is driving}, attributes {name: [Silver attribute]}."""
    lines = [{"file": "entity", "dimensional_entity_schema_name": "gold_sales", "dimensional_entity_name": name},
             {"part": "dimensional_entity", "dimensional_entity_name": name, "dimensional_entity_type": kind,
              "is_active": True}]
    lines += [{"part": "dimensional_entity_source", "operational_entity_name": e, "is_driving_source": driving,
               "is_active": True} for e, driving in sources.items()]
    for attribute, columns in attributes.items():
        lines.append({"part": "dimensional_attribute", "dimensional_attribute_name": attribute,
                      "is_natural_key": False, "is_active": True})
        lines += [{"part": "dimensional_attribute_source", "dimensional_attribute_name": attribute,
                   "operational_entity_name": e, "operational_attribute_name": a, "is_active": True}
                  for e, a in columns]
    lines += [{"part": "dimensional_link", "dimensional_attribute_name": attribute,
               "parent_dimensional_entity_name": parent, "is_active": True} for attribute, parent in links]
    return f"gold/gold_sales/{name}/entity.jsonl", lines


def relationship(table, column, other, other_column, active=True):
    return {"from_object_schema": "raw", "from_object_name": table, "from_attribute_name": column,
            "to_object_schema": "raw", "to_object_name": other, "to_attribute_name": other_column, "is_active": active}


SNAPSHOT = dict([
    ("scope.jsonl", [{"object_schema": "raw", "object_name": t, "is_active": t != "promo"}
                     for t in ["customer", "orders", "product", "web_click", "promo"]]),
    ("relationships.jsonl", [relationship("orders", "customer_id", "customer", "customer_id"),
                             relationship("web_click", "customer_id", "customer", "customer_id"),
                             relationship("orders", "product_id", "product", "product_id", active=False)]),
    silver_entity("Client", {("raw", "customer"): True},
                  {"ClientNumber": [("raw", "customer", "customer_id")], "ClientName": [("raw", "customer", "name")],
                   "City": [("raw", "customer", "city")]}, keys=["ClientNumber"]),
    silver_entity("SalesOrder", {("raw", "orders"): True},
                  {"OrderNumber": [("raw", "orders", "order_id")], "ClientID": [("raw", "orders", "customer_id")],
                   "ProductID": [("raw", "orders", "product_id")], "Amount": [("raw", "orders", "amount")],
                   "Discount": [("raw", "orders", "discount")]},
                  links=[("ClientID", "Client")], keys=["OrderNumber"], off=["Discount"]),
    silver_entity("Item", {("raw", "product"): True},
                  {"ItemNumber": [("raw", "product", "product_id")], "ItemName": [("raw", "product", "product_name")]},
                  keys=["ItemNumber", "ItemName"]),
    silver_entity("WebClick", {("raw", "web_click"): True},
                  {"ClickID": [("raw", "web_click", "click_id")], "ClientID": [("raw", "web_click", "customer_id")]},
                  links=[("ClientID", "Client")]),
    silver_entity("OldThing", {("raw", "orders"): True}, {"Discount": [("raw", "orders", "discount")]}, active=False),
    gold_entity("DimClient", "dimension", {"Client": True}, {"Name": [("Client", "ClientName")]}),
    gold_entity("FactSalesOrder", "fact", {"SalesOrder": True, "Client": False},
                {"OrderNumber": [("SalesOrder", "OrderNumber")], "Amount": [("SalesOrder", "Amount")],
                 "ClientKey": [("SalesOrder", "ClientID")]}, links=[("ClientKey", "DimClient")]),
    gold_entity("FactItem", "fact", {"Item": True}, {"Name": [("Item", "ItemName")]}),
])


def write_lists(folder, lists):
    for name, lines in lists.items():
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_text("\n".join(lines) + "\n")


def rows(path):
    with path.open(newline="") as f:
        return [tuple(row) for row in csv.reader(f)][1:]


@pytest.fixture
def run(tmp_path):
    """A prepared reference and a run folder with its snapshot and the agent's mapping and code facts."""
    reference = tmp_path / "atlas-reference" / "shop"
    write_lists(reference / "facts", REFERENCE)
    (reference / "notes.md").write_text("# Notes\n\n## v_ views\n\nRead through.\n\n## Batch column\n\nLeft out.\n")
    folder = tmp_path / "atlas-evaluation" / "ACME-Sales-2026-12-01-1015"
    for path, lines in SNAPSHOT.items():
        (folder / "snapshot" / path).parent.mkdir(parents=True, exist_ok=True)
        (folder / "snapshot" / path).write_text("".join(json.dumps(line) + "\n" for line in lines))
    (folder / "snapshot" / "gds.json").write_text(json.dumps(
        {"tenant_code": "ACME", "project_name": "Sales", "project_version": 7, "snapshot_id": "2026-12-01-101500"}))
    for stage, lists in ATLAS.items():
        write_lists(folder / "facts" / stage, lists)
    (folder / "run.json").write_text(json.dumps({"reference": str(reference),
                                                 "compare": ["operational", "dimensional"]}))
    return folder


def test_each_kpi_counts_the_reference_items_atlas_has_at_each_stage(run):
    """Only raw.customer, raw.orders and raw.product are scored. Atlas misses the orders-product join (its relationship
    is switched off), orders.discount (its attribute is switched off), and the mapping and load SQL leave out Item."""
    kpis.main(run)
    assert rows(run / "results" / "kpis.csv") == [
        ("operational", "relationship_recall", "relationships", "1", "2", "50.0"),
        ("operational", "relationship_recall", "model", "1", "2", "50.0"),
        ("operational", "relationship_recall", "mapping", "1", "2", "50.0"),
        ("operational", "relationship_recall", "code", "1", "2", "50.0"),
        ("operational", "table_coverage", "model", "3", "3", "100.0"),
        ("operational", "table_coverage", "mapping", "2", "3", "66.7"),
        ("operational", "table_coverage", "code", "2", "3", "66.7"),
        ("operational", "column_coverage", "model", "8", "9", "88.9"),
        ("operational", "column_coverage", "mapping", "5", "9", "55.6"),
        ("operational", "column_coverage", "code", "5", "9", "55.6"),
        ("operational", "calculated_column_completeness", "model", "1", "2", "50.0"),
        ("operational", "calculated_column_completeness", "mapping", "1", "2", "50.0"),
        ("operational", "calculated_column_completeness", "code", "1", "2", "50.0"),
        ("operational", "natural_key_match", "model", "2", "3", "66.7"),
        ("dimensional", "relationship_recall", "relationships", "1", "2", "50.0"),
        ("dimensional", "relationship_recall", "model", "1", "2", "50.0"),
        ("dimensional", "relationship_recall", "mapping", "1", "2", "50.0"),
        ("dimensional", "relationship_recall", "code", "1", "2", "50.0"),
        ("dimensional", "table_coverage", "model", "3", "3", "100.0"),
        ("dimensional", "table_coverage", "mapping", "2", "3", "66.7"),
        ("dimensional", "table_coverage", "code", "2", "3", "66.7"),
        ("dimensional", "column_coverage", "model", "4", "5", "80.0"),
        ("dimensional", "column_coverage", "mapping", "2", "5", "40.0"),
        ("dimensional", "column_coverage", "code", "2", "5", "40.0"),
        ("dimensional", "calculated_column_completeness", "model", "0", "0", ""),
        ("dimensional", "calculated_column_completeness", "mapping", "0", "0", ""),
        ("dimensional", "calculated_column_completeness", "code", "0", "0", ""),
        ("dimensional", "fact_or_dimension_match", "model", "2", "3", "66.7"),
    ]


def test_a_kpi_file_lists_each_reference_item_and_where_atlas_has_it(run):
    """A join written both ways round is one row; a calculated column shows its inputs and its expression as written."""
    kpis.main(run)
    results = run / "results" / "operational"
    assert rows(results / "relationship_recall.csv") == [
        ("raw", "customer", "customer_id", "raw", "orders", "customer_id", "true", "true", "true", "true"),
        ("raw", "orders", "product_id", "raw", "product", "product_id", "false", "false", "false", "false")]
    assert rows(results / "calculated_column_completeness.csv") == [
        ("customer", "displayname", "raw.customer.customer_id + raw.customer.name", "CONCAT(name, ' #', customer_id)",
         "true", "true", "true"),
        ("order", "netamount", "raw.orders.amount + raw.orders.discount", "amount - COALESCE(discount, 0)",
         "false", "false", "false")]
    assert rows(run / "results" / "dimensional" / "fact_or_dimension_match.csv") == [
        ("raw", "customer", "dimension", "true"), ("raw", "orders", "fact", "true"),
        ("raw", "product", "dimension", "false")]
    assert rows(run / "results" / "scope.csv") == [
        ("raw", "customer", "true", "true"), ("raw", "orders", "true", "true"), ("raw", "product", "true", "true"),
        ("raw", "promo", "true", "false"), ("raw", "web_click", "false", "true")]


def test_the_script_writes_atlas_model_as_facts_from_the_active_records(run):
    """A link joins its attribute's Bronze column to the parent's driving table, with the other column empty; an
    entity joins its other sources to its driving one. Switched-off entities and attributes are left out."""
    kpis.main(run)
    silver, gold = run / "facts" / "operational" / "model", run / "facts" / "dimensional" / "model"
    assert rows(silver / "joins.csv") == [
        ("raw", "orders", "customer_id", "raw", "customer", "", "SalesOrder",
         "silver/silver_sales/SalesOrder/entity.jsonl"),
        ("raw", "web_click", "customer_id", "raw", "customer", "", "WebClick",
         "silver/silver_sales/WebClick/entity.jsonl")]
    assert rows(gold / "joins.csv") == [
        ("SalesOrder", "", "Client", "", "FactSalesOrder", "gold/gold_sales/FactSalesOrder/entity.jsonl"),
        ("SalesOrder", "ClientID", "Client", "", "FactSalesOrder", "gold/gold_sales/FactSalesOrder/entity.jsonl")]
    assert {r[2] for r in rows(silver / "attribute_sources.csv") if r[1] == "orders"} == {
        "order_id", "customer_id", "product_id", "amount"}
    assert {r[:2] for r in rows(silver / "natural_keys.csv")} == {
        ("Client", "ClientNumber"), ("Item", "ItemName"), ("Item", "ItemNumber"), ("SalesOrder", "OrderNumber")}
    assert rows(run / "facts" / "relationships.csv") == [
        ("raw", "orders", "customer_id", "raw", "customer", "customer_id", "relationships.jsonl"),
        ("raw", "web_click", "customer_id", "raw", "customer", "customer_id", "relationships.jsonl")]


def test_the_report_gives_the_numbers_and_the_three_biggest_losses(run):
    kpis.main(run)
    report = (run / "results" / "report.md").read_text()
    assert "# Sales (ACME): Atlas compared with the reference" in report
    assert "Reference `shop`, snapshot version 7 of 2026-12-01." in report
    assert "Tables scored: 3, the ones in both. Left out: 1 only in the reference and 1 only in Atlas" in report
    assert "Notes on how the reference code was read: 2," in report
    assert "| Column Coverage |  | 89% (8/9) | 56% | 56% |" in report
    assert "| Calculated Column Completeness |  | n/a | n/a | n/a |" in report
    assert report.split("## Where to look\n\n")[1].splitlines()[:3] == [
        "- Operational Relationship Recall is 50%: look at the relationships step.",
        "- Operational Calculated Column Completeness is 50% at the model stage: look at the Silver model step.",
        "- Dimensional Relationship Recall is 50%: look at the relationships step."]


def test_natural_keys_are_matched_only_when_the_person_gave_them(run):
    reference = Path(json.loads((run / "run.json").read_text())["reference"])
    (reference / "facts" / "operational" / "natural_keys.csv").unlink()
    kpis.main(run)
    assert "natural_key_match" not in {r[1] for r in rows(run / "results" / "kpis.csv")}
    assert not (run / "results" / "operational" / "natural_key_match.csv").exists()


def test_only_the_models_named_in_run_json_are_compared(run):
    (run / "run.json").write_text(json.dumps(
        {**json.loads((run / "run.json").read_text()), "compare": ["operational"]}))
    kpis.main(run)
    assert {r[0] for r in rows(run / "results" / "kpis.csv")} == {"operational"}
    assert "## Dimensional" not in (run / "results" / "report.md").read_text()


def test_where_names_the_atlas_step_of_the_stage_that_drops():
    assert kpis.where("dimensional", "Table Coverage", "code", 100, 50) == (
        "- Dimensional Table Coverage drops from 100% to 50% at the code stage: look at the Gold load SQL step.")
    report = kpis.report({"project_name": "Sales", "tenant_code": "ACME", "project_version": 7,
                          "snapshot_id": "2026-12-01-101500"}, "shop", 0, [("raw", "orders", "true", "true")],
                         [("operational", "table_coverage", "model", 1, 1, "100.0")])
    assert "Nothing drops: every KPI is at 100%." in report
