// Turning the Scope page's picks into the records of a scope draft (core/change_sets.py).
//
// A record names a table by its row key (its connection's tenant, system and connection, then schema and name) and
// says what the project's scope row should be: is_active (in scope or taken out) and is_locked. Taking a table out
// never deletes its row; it switches it off (SCOPE-004), and a table put back switches the same row on again.
// Only real changes become records: adding a table already in scope, or locking a locked row, is nothing.
// The rules themselves (which tables may be in scope, locks, versions) are checked by the backend, not here.

import type { CatalogTable, ScopeRecord, ScopeTable } from "./api.ts";

type RowKey = Pick<ScopeRecord, "tenant_code" | "system_code" | "connection_code" | "object_schema" | "object_name">;

export function rowKey(key: RowKey): string {
  return [key.tenant_code, key.system_code, key.connection_code, key.object_schema, key.object_name].join("|");
}

export function keyOfTable(table: CatalogTable): RowKey {
  return {
    tenant_code: table.connection_tenant_code,
    system_code: table.system_code,
    connection_code: table.connection_code,
    object_schema: table.object_schema,
    object_name: table.object_name,
  };
}

const record = (key: RowKey, is_active: boolean, is_locked: boolean): ScopeRecord => {
  const { tenant_code, system_code, connection_code, object_schema, object_name } = key;
  return { tenant_code, system_code, connection_code, object_schema, object_name, is_active, is_locked };
};

/** Put catalog tables in scope. `scope` is the project's scope now, rows taken out included: a row taken out earlier
 * is switched on again with its lock kept; a new row starts unlocked. */
export function addRecords(scope: ScopeTable[], tables: CatalogTable[]): ScopeRecord[] {
  const saved = new Map(scope.map((row) => [rowKey(row), row]));
  return tables
    .map(keyOfTable)
    .filter((key) => !saved.get(rowKey(key))?.is_active)
    .map((key) => record(key, true, saved.get(rowKey(key))?.is_locked ?? false));
}

/** Switch scope rows on or off, or lock or unlock them; the other field keeps its saved value. */
export function editRecords(rows: ScopeTable[], change: { is_active?: boolean; is_locked?: boolean }): ScopeRecord[] {
  return rows
    .map((row) => record(row, change.is_active ?? row.is_active, change.is_locked ?? row.is_locked))
    .filter((r, i) => r.is_active !== rows[i].is_active || r.is_locked !== rows[i].is_locked);
}
