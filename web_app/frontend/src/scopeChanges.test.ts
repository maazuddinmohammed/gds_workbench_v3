// Run with: npm test (Node's own test runner; no extra package).

import { test } from "node:test";
import assert from "node:assert/strict";
import type { CatalogTable, ScopeTable } from "./api.ts";
import { addRecords, editRecords } from "./scopeChanges.ts";

function table(schema: string, name: string, connectionTenant: string, connection: string, system: string): CatalogTable {
  return {
    object_id: 1, object_schema: schema, object_name: name, zone_code: "bronze", object_type_code: "TABLE",
    source_tenant_code: "ACME", source_tenant_name: "Acme Retail", is_global: false,
    connection_tenant_code: connectionTenant, connection_code: connection, system_code: system,
    is_active: true, can_scope: true,
  };
}

function scopeRow(schema: string, name: string, active: boolean, locked: boolean): ScopeTable {
  return {
    tenant_code: "ACME", system_code: "SAP_ERP", connection_code: "sap_erp", object_schema: schema,
    object_name: name, zone_code: "source", source_tenant_code: "ACME", is_active: active, is_locked: locked,
    table_is_active: true,
  };
}

const VBAK = table("sap", "VBAK", "ACME", "sap_erp", "SAP_ERP");
const BRONZE = table("bronze_sap", "vbak", "GDS", "gds_us", "GDS_US");

test("adding a table not in scope makes a record named by its connection's tenant", () => {
  assert.deepEqual(addRecords([], [BRONZE]), [{
    tenant_code: "GDS", system_code: "GDS_US", connection_code: "gds_us", object_schema: "bronze_sap",
    object_name: "vbak", is_active: true, is_locked: false,
  }]);
});

test("adding a table already in scope makes no record", () => {
  assert.deepEqual(addRecords([scopeRow("sap", "VBAK", true, false)], [VBAK]), []);
});

test("putting back a row taken out earlier switches it on and keeps its lock", () => {
  const [r] = addRecords([scopeRow("sap", "VBAK", false, true)], [VBAK]);
  assert.equal(r.is_active, true);
  assert.equal(r.is_locked, true);
});

test("taking out a locked row switches it off and keeps its lock", () => {
  const [r] = editRecords([scopeRow("sap", "VBAK", true, true)], { is_active: false });
  assert.equal(r.is_active, false);
  assert.equal(r.is_locked, true);
});

test("locking rows changes only the open ones and keeps them in scope", () => {
  const rows = [scopeRow("sap", "VBAK", true, false), scopeRow("sap", "VBAP", true, true)];
  assert.deepEqual(editRecords(rows, { is_locked: true }).map((r) => [r.object_name, r.is_active, r.is_locked]),
    [["VBAK", true, true]]);
});
