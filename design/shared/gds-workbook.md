# GDS workbooks

The catalog to and from the old GDS framework's Excel workbooks, which its loader notebook reads one sheet per table.
Every sheet and column, and what each side does with it: the Claude doc "GDS export and import: column mapping".

## Flow

```mermaid
flowchart TD
    subgraph Export
        PICK["Pick sheets and an environment<br/>dev by default"] --> READ["Read the tenant's catalog<br/>one query per sheet"]
        READ --> FILE["TenantName_GDS_Metadata_env.xlsx"]
    end
    subgraph Import
        UP["Upload a GDS workbook"] --> CHECK{"Every sheet OK?<br/>IMPORT-001 to 003"}
        CHECK -- no --> FIX["Fix the workbook, upload again"]
        CHECK -- yes --> DRAFT["Move to draft: a metadata change set"]
        DRAFT --> REVIEW["Review and Apply, as every change set"]
    end
```

## Decided (Nov 30 to Dec 1, Maaz)

- **On the Metadata page only.** Export and Import are menus of formats, GDS workbook for now.
- **29 GDS sheets have an Atlas table:** 12 Reference, 7 Foundational, 4 Tables (`ObjectSource`, `ObjectBronze`,
  `ObjectSilver`, `ObjectGold`) and 6 Operational. The other 33 are left out of an export and skipped by an import.
- **Names, not codes.** GDS names a tenant and a reference row by its name. Atlas's names are spelled as GDS's, the
  data lake tenant included.
- **Every column the loader reads is in its sheet.** Its MERGE fails without one and overwrites every column it reads,
  so the columns only GDS keeps are written blank (IsPurge and IsMapped false), and loading an export clears them.
- **Export:** anyone who can read the tenant. One workbook named `<TenantName>_GDS_Metadata_<env>.xlsx`, because the
  loader takes only a file whose name holds its environment; connection locations and values are that environment's.
  Tables are one row per column, on the sheet of the table's zone. Switched-off tables, columns, member groups and
  members are left out: GDS has no IsActive for them. AttributeNullability is `Nullable` or `Not Nullable`.
- **Import:** Reference, Tables and Operational, never Foundational. Nothing is saved until Move to draft, which needs
  every sheet OK and makes a metadata change set (source `web_app_edit`, the file in its title). A new row comes in
  active; an existing row keeps what GDS has no column for. An import never switches a row off.
- **Export on the page:** the Export menu on the Metadata title bar has one item, GDS workbook (.xlsx). Its dialog
  chooses sheets (all, a group or one at a time; all at first) and an environment from the Environments reference list
  (dev at first). `GET /api/tenants/{id}/gds-workbook` lists the sheets; `POST .../gds-workbook/export` sends the file.
- **Code:** `core/workbook.py` writes sheets to .xlsx; `core/gds.py` holds the sheets and the export; the page's part
  is `web_app/frontend/src/Gds.tsx`.

## Decided when we build it

- The import check, its rules and the draft (`core/gds.py`).
- The import's routes and panel.
