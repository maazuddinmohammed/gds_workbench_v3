// Run with: npm test (Node's own test runner; no extra package).

import { test } from "node:test";
import assert from "node:assert/strict";
import type { ScopeTable } from "./api.ts";
import { areaBoxes, graphOf, lineage, links, pickedBoxes, readersOf, trace } from "./modelGraph.ts";

type Row = Record<string, unknown>;
const table = (schema: string, name: string, columns: number) => ({ object_schema: schema, object_name: name, column_count: columns, is_active: true }) as ScopeTable;
const silver = (name: string, order: number) => ({ operational_entity_schema_name: "silver", operational_entity_name: name, operational_entity_dependency_order: order, is_active: true });
const gold = (name: string) => ({ dimensional_entity_schema_name: "gold", dimensional_entity_name: name, is_active: true });
const sAttr = (entity: string, name: string, at: number, key?: "sk" | "nk") =>
  ({ operational_entity_schema_name: "silver", operational_entity_name: entity, operational_attribute_name: name, operational_attribute_ordinal_position: at,
     is_surrogate_key: key === "sk", is_natural_key: key === "nk", is_active: true });
const sSource = (entity: string, schema: string, t: string, driving: boolean) =>
  ({ operational_entity_schema_name: "silver", operational_entity_name: entity, object_schema: schema, object_name: t, is_driving_source: driving, is_active: true });
const sCol = (entity: string, attr: string, schema: string, t: string, col: string, active = true) =>
  ({ operational_entity_schema_name: "silver", operational_entity_name: entity, operational_attribute_name: attr, object_schema: schema, object_name: t, attribute_name: col, is_active: active });
const gAttr = (entity: string, name: string, at: number) =>
  ({ dimensional_entity_schema_name: "gold", dimensional_entity_name: entity, dimensional_attribute_name: name, dimensional_attribute_ordinal_position: at, is_active: true });
const gSource = (entity: string, from: string) =>
  ({ dimensional_entity_schema_name: "gold", dimensional_entity_name: entity, operational_entity_schema_name: "silver", operational_entity_name: from, is_driving_source: true, is_active: true });
const gCol = (entity: string, attr: string, from: string, fromAttr: string) =>
  ({ dimensional_entity_schema_name: "gold", dimensional_entity_name: entity, dimensional_attribute_name: attr, operational_entity_schema_name: "silver",
     operational_entity_name: from, operational_attribute_name: fromAttr, is_active: true });

// Customer is built from SAP's KNA1 (driving) and the CRM's Account (joined, another area), and links to Country;
// Country is built from T005, which left scope; Product from MARA. DimCustomer reads Customer, DimProduct reads Product.
const G = graphOf({
  scope: [table("sap", "KNA1", 10), table("crm", "Account", 8), table("sap", "MARA", 5)],
  silver: {
    entities: [silver("Customer", 2), silver("Country", 1), silver("Product", 1)],
    attributes: [sAttr("Customer", "CustomerID", 1, "sk"), sAttr("Customer", "CustomerNumber", 2, "nk"), sAttr("Customer", "Name", 3), sAttr("Customer", "AccountName", 4),
      sAttr("Customer", "CountryID", 5), sAttr("Country", "CountryID", 0, "sk"), sAttr("Country", "CountryCode", 1, "nk"), sAttr("Country", "Name", 2),
      sAttr("Product", "ProductNumber", 1, "nk")],
    sources: [sSource("Customer", "sap", "KNA1", true), sSource("Customer", "crm", "Account", false), sSource("Country", "sap", "T005", true), sSource("Product", "sap", "MARA", true)],
    attrSources: [sCol("Customer", "CustomerNumber", "sap", "KNA1", "KUNNR"), sCol("Customer", "Name", "sap", "KNA1", "NAME1"), sCol("Customer", "Name", "sap", "KNA1", "OLD", false),
      sCol("Customer", "AccountName", "crm", "Account", "Name"), sCol("Country", "CountryCode", "sap", "T005", "LAND1"), sCol("Product", "ProductNumber", "sap", "MARA", "MATNR")],
    links: [{ operational_entity_schema_name: "silver", operational_entity_name: "Customer", operational_attribute_name: "CountryID",
      parent_operational_entity_schema_name: "silver", parent_operational_entity_name: "Country", is_active: true }] as Row[],
  },
  gold: {
    entities: [gold("DimCustomer"), gold("DimProduct")],
    attributes: [gAttr("DimCustomer", "CustomerNumber", 1), gAttr("DimCustomer", "Name", 2), gAttr("DimProduct", "ProductNumber", 1)],
    sources: [gSource("DimCustomer", "Customer"), gSource("DimProduct", "Product")],
    attrSources: [gCol("DimCustomer", "CustomerNumber", "Customer", "CustomerNumber"), gCol("DimCustomer", "Name", "Customer", "Name"), gCol("DimProduct", "ProductNumber", "Product", "ProductNumber")],
  },
});
const names = (lanes: { boxes: { node: { id: string } }[] }[]) => lanes.map((l) => l.boxes.map((b) => b.node.id));

test("an area draws the Silver built from its tables, every table they read, and the Gold that reads them", () => {
  const { ids, out } = areaBoxes(G, ["sap.KNA1"]);
  assert.deepEqual([...ids].sort(), ["G|gold.DimCustomer", "S|silver.Customer", "T|crm.Account", "T|sap.KNA1"]);
  assert.equal(out("T|crm.Account"), "other area");
  assert.equal(out("T|sap.KNA1"), "");
});

test("by tables: a line from each source to its entity, a joined source dashed, then Silver to Gold", () => {
  const { ids, out } = areaBoxes(G, ["sap.KNA1"]);
  const { edges } = lineage(G, ids, false, out);
  assert.deepEqual(edges, [
    { from: "T|sap.KNA1", to: "S|silver.Customer", dash: false },
    { from: "T|crm.Account", to: "S|silver.Customer", dash: true },
    { from: "S|silver.Customer", to: "G|gold.DimCustomer", dash: false },
  ]);
});

test("by columns: a line from each column to the attribute it feeds; a table lists only the active columns read here", () => {
  const { ids, out } = areaBoxes(G, ["sap.KNA1"]);
  const { lanes, edges } = lineage(G, ids, true, out);
  assert.deepEqual(edges.map((e) => `${e.from} > ${e.to}`), [
    "T|sap.KNA1|KUNNR > S|silver.Customer|CustomerNumber", "T|sap.KNA1|NAME1 > S|silver.Customer|Name", "T|crm.Account|Name > S|silver.Customer|AccountName",
    "S|silver.Customer|CustomerNumber > G|gold.DimCustomer|CustomerNumber", "S|silver.Customer|Name > G|gold.DimCustomer|Name",
  ]);
  const kna1 = lanes[0].boxes.find((b) => b.node.id === "T|sap.KNA1")!;
  assert.deepEqual(kna1.rows.map((r) => r.name), ["KUNNR", "NAME1"]);
  assert.equal(kna1.hidden, 8); // 10 columns in scope, 2 read here
});

test("Silver follows the load order; a table follows the first entity it feeds, driving before joined", () => {
  const { ids, out } = areaBoxes(G, ["sap.KNA1", "sap.T005"]);
  const { lanes } = lineage(G, ids, false, out);
  assert.deepEqual(names(lanes), [["T|sap.T005", "T|sap.KNA1", "T|crm.Account"], ["S|silver.Country", "S|silver.Customer"], ["G|gold.DimCustomer"]]);
});

test("pointing at a column lights what it feeds all the way to Gold, and nothing beside it", () => {
  const { ids, out } = areaBoxes(G, ["sap.KNA1"]);
  const { lanes, edges } = lineage(G, ids, true, out);
  const rows = new Map(lanes.flatMap((l) => l.boxes.map((b) => [b.node.id, b.rows.map((r) => r.id)] as [string, string[]])));
  const lit = trace(edges, rows, "T|sap.KNA1|KUNNR", true);
  assert.deepEqual([...lit].sort(), ["G|gold.DimCustomer", "G|gold.DimCustomer|CustomerNumber", "S|silver.Customer", "S|silver.Customer|CustomerNumber", "T|sap.KNA1", "T|sap.KNA1|KUNNR"]);
  const near = trace(edges, rows, "G|gold.DimCustomer|Name", false); // one step back only
  assert.deepEqual([...near].sort(), ["G|gold.DimCustomer", "G|gold.DimCustomer|Name", "S|silver.Customer", "S|silver.Customer|Name"]);
});

test("links: parents first by load order, a parent from outside faded with its keys only, each key to the parent's surrogate key", () => {
  const { ids } = areaBoxes(G, ["sap.KNA1"]);
  const { lanes, edges } = links(G, ids, true, () => "another area");
  assert.deepEqual(lanes.map((l) => [l.order, l.boxes.map((b) => [b.node.name, b.out, b.rows.map((r) => r.name), b.hidden])]), [
    [1, [["Country", "another area", ["CountryID", "CountryCode"], 1]]],
    [2, [["Customer", "", ["CustomerID", "CustomerNumber", "Name", "AccountName", "CountryID"], 0]]],
  ]);
  assert.deepEqual(edges, [{ from: "S|silver.Customer|CountryID", to: "S|silver.Country|CountryID" }]);
  assert.deepEqual(links(G, ids, false, () => "").edges, [{ from: "S|silver.Customer", to: "S|silver.Country" }]);
});

test("readers: a column is read by the attribute built from it, an entity by the Gold entity built from it", () => {
  const r = readersOf(G);
  assert.deepEqual(r.get("T|sap.KNA1|KUNNR"), ["S|silver.Customer|CustomerNumber"]);
  assert.deepEqual(r.get("S|silver.Customer"), ["G|gold.DimCustomer"]);
  assert.equal(r.get("T|sap.KNA1|OLD"), undefined); // its attribute source is switched off
});

test("picked with their lineage: up and down from the picks, not sideways; only these: the picks alone", () => {
  const r = readersOf(G);
  const sorted = (ids: Set<string>) => [...ids].sort();
  assert.deepEqual(sorted(pickedBoxes(G, r, ["S|silver.Customer"], true)), ["G|gold.DimCustomer", "S|silver.Customer", "T|crm.Account", "T|sap.KNA1"]);
  assert.deepEqual(sorted(pickedBoxes(G, r, ["T|sap.KNA1"], true)), ["G|gold.DimCustomer", "S|silver.Customer", "T|sap.KNA1"]); // not Account, Customer's other source
  assert.deepEqual(sorted(pickedBoxes(G, r, ["T|sap.KNA1", "G|gold.DimProduct"], false)), ["G|gold.DimProduct", "T|sap.KNA1"]);
});

test("a picked table on its own lists the columns the model reads, when told whose", () => {
  const ids = new Set(["T|sap.KNA1"]);
  const rows = (usedBy?: Parameters<typeof lineage>[4]) => lineage(G, ids, true, () => "", usedBy).lanes[0].boxes[0].rows.map((x) => x.name);
  assert.deepEqual(rows(), []); // no Silver drawn
  assert.deepEqual(rows([...G.values()].filter((n) => n.layer === "S")), ["KUNNR", "NAME1"]);
});
