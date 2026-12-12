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
- **Import:** Tables and Operational only; Reference and Foundational are export only (Reference decided Dec 1: a
  draft would need a column for each of the 12 lists). Nothing is saved until Move to draft, which needs every sheet
  OK and makes a metadata change set (source `web_app_edit`, the file in its title). A field GDS has no cell for is
  left out of the record, so a new row gets Atlas's default and a saved row keeps its value. Tables, columns, member
  groups and members have no IsActive in GDS, so a new one comes in active and an import never switches one off;
  copy groups, copies, process groups and processes take GDS's IsActive.
- **The check:** IMPORT-001 (a column is missing), IMPORT-002 (rows of one table disagree) and IMPORT-003 (a row
  names another tenant), in `docs/rules/gds-import.md`. Problems come grouped by rule, each with a short table of
  where. Move to draft sends the workbook again and checks it again.
- **Cells:** names become codes by name (tenant, zone, object type), ignoring case and outer spaces; an unknown name
  stays, for the draft review to name (CHANGE-SET-003). Flags read TRUE, 1 or yes as true, anything else false.
  AttributeNullability reads Nullable, true or yes as nullable. A blank SourceDataOperation is None and a blank member
  cell NA, as in GDS. A copy's SourceSystemCode is its group's system, and its table pair comes in with it.
- **Export on the page:** the Export menu on Catalog's header (the Metadata page) has one item, GDS workbook (.xlsx). Its pop-up
  chooses sheets (all, a group or one at a time; all at first) and an environment from the Environments reference list
  (dev at first). `GET /api/tenants/{id}/gds-workbook` lists the sheets; `POST .../gds-workbook/export` sends the file.
- **Import on the page:** the Import menu (Developer and above) has one item, GDS workbook (.xlsx), which opens a
  side panel: choose or drop the file, see the check (each sheet OK or not OK, problems folded per sheet and grouped by
  rule; the skipped sheets listed), then Move to draft, which needs the tenant lock and opens the draft pop-up (Apply,
  Reject or Show details).
  `POST .../gds-workbook/check` and `POST .../gds-workbook/draft?file_name=` take the file as the request's body.
- **Code:** `core/workbook.py` writes and reads .xlsx; `core/gds.py` holds the sheets, the export, the import check
  and the draft; the page's part is `web_app/frontend/src/Gds.tsx`. Since Dec 12 the Import side panel is
  `web_app/frontend/src/Import.tsx`, shared with the mapping workbook's import; a file refused before its check says
  why in the panel, not in a message the panel covers.
