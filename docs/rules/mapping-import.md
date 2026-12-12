# Rules: Mapping import

A **mapping import** reads a mapping workbook (one source system's Silver or Gold mappings, as the mapping page's
Export writes it) back into a project draft. It only updates saved mappings: each sheet gives its mapping's table
list, filter, sample query and transformation, and each row its attribute's line. Before anything is saved, the check
screen shows each sheet as OK or not OK, and the workbook moves to a draft only when every sheet is OK. The draft's
source is `file_import`, so a changed locked row blocks Apply (CHANGE-SET-005). The flow and every field:
`design/shared/mapping-workbook.md`. How rules are written: [rules.md](../rules.md).

## Checked in core/

### IMPORT-004 · A mapping sheet has what the import reads
*Refuses the request · Approved (Maaz, Dec 11)*

**What it means.** Every sheet has, in column A, the labels SystemCode, TargetLayer, TargetSchema, TargetTableName,
SourceTables, FilterCriteria, SampleQuery and TransformationLogic, and below the blank row the grid headings
TargetColumn and TransformationLogic. Labels and headings are matched exactly, after trimming; a sheet missing one is
checked no further. TargetLayer is Silver or Gold. Each SourceTables line has five parts, `schema|name|alias|role|kind`,
with role source, lookup or added and kind table, silver or gold.

**Why.** These are the cells the import reads. Without one, the import would have to guess, or quietly leave a field
as it is.

**What happens.** The sheet is not OK and lists each cell and what is wrong. Nothing is saved; fix the file and upload
it again.

**Example.** `workday|Worker|w|source|table`: fine. `workdayWorker|w|source|view`: not OK, a line has five parts.

### IMPORT-005 · The file is named for this project and layer
*Refuses the request · Approved (Maaz, Dec 11)*

**What it means.** The file's name is the one the export gives it: `<ProjectName>_Silver_Mapping_<SystemCode>.xlsx` on
the Silver mapping page (`_Gold_` on the Gold page), with this project's name and a source system that has a mapping
here. The name is matched exactly.

**Why.** The name says which project, layer and system the file is for. A file from another project or layer would
otherwise update the wrong mappings.

**What happens.** The file is refused before its sheets are checked, and the message gives the name it must have.
Nothing is saved; rename the file and upload it again.

**Example.** On the Silver page of Sales, `Sales_Silver_Mapping_SAP_ERP.xlsx`: fine. `Sales_Silver_Mapping_SAP_ERP
(1).xlsx`, a copy the browser numbered, or `Sales_Gold_Mapping_SAP_ERP.xlsx`: refused.

### IMPORT-006 · An import only updates
*Refuses the request · Approved (Maaz, Dec 11)*

**What it means.** Each sheet's SystemCode is the file name's system and its TargetLayer the page's layer. A saved
mapping matches its SystemCode, TargetSchema and TargetTableName, ignoring case and outer spaces. Each TargetColumn
is an active attribute of that entity. An import never adds a mapping or an attribute; it may add a line for an
attribute of a saved mapping that has none.

**Why.** Mappings and attributes start in the web app, from the model. An import that added them would build a model
the Silver or Gold step never made.

**What happens.** The sheet is not OK and lists each cell and why. Nothing is saved. To map a new entity in Excel, add
its mapping on the page first, even empty, then export it.

**Example.** A sheet for Account from SAP_ERP, saved in the project: fine. A sheet for an entity with no SAP_ERP
mapping, or a row for an attribute the entity does not have: not OK.

## Checked by the database

None. The draft that a workbook moves to is checked as every project change set is ([change-sets.md](change-sets.md)).
