# Mapping workbook

One source system's Silver or Gold mappings to and from an Excel file, one sheet per mapping, in v2's layout. Every
field and what each side does with it: the Claude doc "Mapping export and import: field by field".

## Flow

```mermaid
flowchart TD
    subgraph Export
        PICK["Silver or Gold mapping page:<br/>pick a source system"] --> READ["Read the system's active mappings<br/>with their entities, attributes and lines"]
        READ --> FILE["ProjectName_Silver_Mapping_SYSTEM.xlsx<br/>one sheet per mapping"]
    end
    subgraph Import
        UP["Upload the file<br/>on the page of its layer"] --> CHECK{"Every sheet OK?<br/>IMPORT-004 to 006"}
        CHECK -- no --> FIX["Fix the file, upload again"]
        CHECK -- yes --> DRAFT["Move to draft: a project change set<br/>source file_import"]
        DRAFT --> REVIEW["Review and Apply, as every change set<br/>a changed locked row blocks Apply (CHANGE-SET-005)"]
    end
```

## Decided (Dec 11, Maaz)

- **On the Silver mapping and Gold mapping pages,** an Export and an Import button. v2 had only the export.
- **Export:** anyone who can read the project. One workbook per layer and source system, picked in the pop-up (the
  systems with an active mapping in the layer; the button is off when there is none), named
  `<ProjectName>_Silver_Mapping_<SystemCode>.xlsx` (or `_Gold_`). One sheet per active mapping, in load order, named
  after the entity (cut to Excel's 31 characters, numbered when taken). Switched-off mappings are left out.
- **A sheet:** the mapping's fields, one label and value a row: ProjectName, TenantName, SystemCode, TargetLayer,
  TargetSchema, TargetTableName, DependencyOrder, SourceTables, FilterCriteria, SampleQuery, TransformationLogic.
  Then a blank row and one row per active attribute in position order, the surrogate key included: Index,
  TargetColumn, DataType, NotNull, IsNaturalKey, IsSurrogateKey, TransformationLogic. The key's line reads "Filled by
  Python"; an attribute with no active line is blank.
- **Left out of v2's layout:** TargetTableDescription, EntityType, DefaultRecord (v3 has none) and SourceColumns (the
  model's list; the line names its columns by alias, and the code reads only the line). TransformationLogic in the
  fields is new: v2 had no entity transformation.
- **SourceTables:** one line per table, `schema|name|alias|role|kind`. Role is source, lookup or added; kind is
  table (a table in scope), silver or gold (an entity). A note beside it says so on every sheet.
- **Look:** labels and headings bold on a shade, thin borders, wrapped text, set widths, a filter on the attributes,
  printed one page wide.
- **Import:** a merge on the natural keys that only updates. A sheet matches a saved mapping by SystemCode,
  TargetLayer, TargetSchema and TargetTableName; a row matches its line by those and TargetColumn. It never adds a
  mapping or an attribute: a mapping starts on the page, even empty, then is exported. A saved mapping's attribute
  with no line gets one.
- **What it changes:** SourceTables, FilterCriteria, SampleQuery and TransformationLogic of each mapping, and each
  line. A blank cell empties a field or switches a line off. The other cells are not read. Mappings and lines not on
  the file stay as they are, and an unchanged file makes a draft with no changes.
- **Locks:** a locked mapping or line cannot change, as on the edit page. The import's draft has its own source,
  `file_import`, which CHANGE-SET-005 covers with Runs and VS Code pushes. A locked mapping's lines cannot be changed,
  switched off or added either (Dec 12, Maaz): the line part names its mapping as the row it sits under
  (`Part.under`).
- **The check** (approved Dec 11): IMPORT-004 (a mapping sheet has what the import reads), IMPORT-005 (the file is
  named for this project and layer), IMPORT-006 (an import only updates: the sheet's mapping is saved and each
  TargetColumn is an attribute of its entity). The other layer's sheets are refused by IMPORT-006. IMPORT-005 refuses
  the whole file before its sheets are checked; the name must be the export's, for a system mapped here. Each
  problem lists the cells and why ([mapping-import.md](../../docs/rules/mapping-import.md)).
- **Built in six steps,** one change each: the export in `core/` (done), the export on the page (done), the mapping's page
  showing the surrogate key's row (done), the `file_import` source (done), the import in `core/` (done), the import on the page (done).

## Code

- `core/mapping_workbook.py` writes the workbook (`export`) and reads it back (`check`, then `draft`, which makes the
  `file_import` draft); `core/workbook.py` writes and reads its sheets (`write_documents`, `read_documents`). A blank
  SourceTables gives an empty table list, as the edit page saves one.
- `POST /api/projects/{id}/mapping-workbook/export` sends the file, for the layer and system in the body.
  `POST .../mapping-workbook/check` and `POST .../mapping-workbook/draft`, each with `?layer=&file_name=`, take the
  file as the request's body.
- The page's part is `web_app/frontend/src/MappingWorkbook.tsx`: the Export button and its pop-up, and the Import
  button (Developer and above), which opens the import side panel shared with the GDS import
  (`web_app/frontend/src/Import.tsx`). A file refused before its check, such as a wrong name (IMPORT-005), says why in
  the panel.
