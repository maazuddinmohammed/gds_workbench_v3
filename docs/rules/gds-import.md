# Rules: GDS import

A **GDS import** reads a GDS workbook (the old GDS framework's Excel format) into a metadata draft of the tenant you're
in. Its Tables sheets (ObjectSource, ObjectBronze, ObjectSilver, ObjectGold) and Operational sheets (CopyGroup, Copy,
MemberGroup, Member, ProcessGroup, Process) are imported; every other sheet is skipped. Before anything is saved, the
check screen shows each sheet as OK or not OK, and the workbook moves to a draft only when every sheet is OK. Problems
of single rows, such as an unknown zone, show in the draft review as for any change set. The flow:
`design/shared/gds-workbook.md`; every sheet and column: the Claude doc "GDS export and import: column mapping".
How rules are written: [rules.md](../rules.md).

## Checked in core/

### IMPORT-001 · A sheet has every column the GDS loader reads
*Refuses the request · Approved (Maaz, Dec 1)*

**What it means.** Each imported sheet has a heading for every column the GDS loader reads on it: the headings a GDS
export writes, the columns Atlas does not keep included (such as IsPurge). Headings are matched exactly, after
trimming. A sheet missing one is checked no further.

**Why.** GDS's loader fails a sheet that lacks a column, so such a workbook is not a sound GDS workbook. Reading it
anyway would also leave Atlas fields empty without saying so.

**What happens.** The sheet is not OK and lists the missing columns. Nothing is saved; fix the workbook and upload
it again.

**Example.** A Process sheet with every column: fine. A Process sheet without ProcessLocation: not OK, "1 column
missing".

### IMPORT-002 · Every row of one table gives the same table cells
*Refuses the request · Approved (Maaz, Dec 1)*

**What it means.** On an Object sheet, each row is one column of a table, with the table's cells repeated:
ObjectDescription, ObjectTypeName and ZoneName. Every row of one table (the same TenantName, SystemCode,
ConnectionCode, ObjectSchema and ObjectName, ignoring case and outer spaces) must give the same values in those cells.

**Why.** GDS's loader would find two rows for one table and fail the sheet. The import would have to pick one value
without saying so.

**What happens.** The sheet is not OK and lists each such table, the cells that differ and its rows. Nothing is
saved; fix the workbook and upload it again.

**Example.** `bronze_erp.orders` with ObjectDescription "Orders" on all its rows: fine. "Orders" on row 2 and "Order
lines" on row 3: not OK.

### IMPORT-003 · A row names the tenant you're in
*Refuses the request · Approved (Maaz, Dec 1)*

**What it means.** Every tenant cell of a row names the tenant you're in, by its name, ignoring case and outer spaces.
A cell that names a table's connection (TenantName on the Object sheets and Process, SourceTenantName and
TargetTenantName on Copy) may also name a data lake tenant, where Bronze, Silver and Gold tables sit. A copy group,
member group, member or process group is always the tenant's own.

**Why.** An import changes only the catalog of the tenant you're in. A row for another tenant would quietly land in
the wrong catalog, or be dropped.

**What happens.** The sheet is not OK and lists each tenant named, with its rows. Nothing is saved; fix the workbook
and upload it again.

**Example.** In ERP, an ObjectBronze row naming Gds, the data lake tenant: fine. A CopyGroup row naming Gds, or an
ObjectSource row naming Contoso: not OK.

## Checked by the database

None. The draft that a workbook moves to is checked as every metadata change set is ([change-sets.md](change-sets.md)).
