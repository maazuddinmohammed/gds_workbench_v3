# Rules: Change sets

Every change (a Run, a VS Code push, a file import, a hand edit) first becomes a draft change set. A person reviews it and
presses Apply or Reject, or tells the AI in chat to apply it (Nov 21, Maaz). Apply saves the whole draft in one transaction, or nothing. Project change sets change
one project; metadata change sets change one tenant's catalog. How rules are written: [rules.md](../rules.md).

## Checked in core/

### CHANGE-SET-001 · Only a draft can be applied; a draft or one still receiving can be rejected
*Blocks Apply · Approved (changed Nov 21, Maaz: one still receiving can be rejected)*

**What it means.** Apply works only on a change set whose status is draft. Reject works on a draft, or on a change
set that is still receiving. One already applied or rejected cannot be applied or rejected again.

**Why.** The database knows the four statuses but not which moves between them are allowed. Without this rule a
push that was started but never loaded could be applied, or the same draft applied twice. Reject is allowed on one
still receiving so that an upload that was started and given up can be cleared away.

**What happens.** The Apply or Reject is refused and the person sees the change set's current status.

**Example.** Ben clicks Apply twice. The first click applies the draft; the second finds it already applied and
does nothing. Ben starts a push and gives up before loading it; he rejects that change set, which was still
receiving.

### CHANGE-SET-002 · A project draft applies only on the version it was built on
*Blocks Apply · Approved*

**What it means.** Every project has a version number that goes up by one on each Apply. A draft records the
version it was built on. It can be applied only if the project is still at that version.

**Why.** A draft built on old data would quietly undo changes that were applied after it was made.

**What happens.** The Apply is refused. The person makes a new draft from the current project (a new Run, or
pull and push again). The old draft can be rejected.

**Example.** Ben and Asha both have Retail drafts built on version 7. Asha applies hers, so Retail is at 8.
Ben's Apply is refused, because his draft does not know about Asha's changes.

### CHANGE-SET-003 · A change set changes only its own project, or its own tenant's catalog
*Blocks Apply · Approved*

**What it means.** Only the change set itself knows its project (project change sets) or tenant (metadata change
sets). Its records carry no database ids: each names its row by row key (see
[row-keys.md](row-keys.md)). `core/` looks every row key up only inside that project, or that
tenant's catalog. A key that matches a row there changes that row; a key that matches nothing adds a new row there.

**Why.** A push from the wrong local folder, or a mistake in a Run, must never change another project's or
tenant's rows.

**What happens.** A record can only ever reach rows of its own project or catalog. A record that points at
something outside it (for example a source table the tenant cannot see) is a problem, and the draft cannot be
applied until it is fixed.

**Example.** A Retail draft has entity `silver.Customer`. If Retail has that entity, the draft updates it; if
not, it adds it to Retail. Project HR's `silver.Customer` is never looked at.

### CHANGE-SET-004 · A locked project cannot change
*Refuses the request · Approved*

**What it means.** When a project is locked, nobody can press Run, push from VS Code, edit by hand or apply a
draft for it. A Tenant Admin locks and unlocks a project on the admin page; that is not a project change.

**Why.** The project lock makes a whole project read-only, for example once it has been handed over.

**What happens.** The request is refused with "Retail is locked", and the person asks a Tenant Admin to unlock
it. Drafts made before the lock stay, but cannot be applied until the project is unlocked.

**Example.** Retail is locked. Ben presses Run and is refused. A draft he made yesterday cannot be applied either.

### CHANGE-SET-005 · A Run, a VS Code push or a file import cannot change a locked row, or add a row under it
*Blocks Apply · Approved (wording Nov 21, Maaz: nothing is deleted, so "switch off" replaces "delete"; Nov 28: rows under a locked row too; Dec 11: a file import too; Dec 12: a locked mapping's lines)*

**What it means.** Rows such as a scope table, an entity or a mapping can be locked one by one. A draft made by
a Run, a VS Code push or a file import (such as a mapping workbook) cannot change a locked row, switch it off, or
add a row under it, such as an attribute under a locked entity. A locked mapping keeps its lines too: none can be
changed, switched off or added (Dec 12, Maaz). A hand edit in the web app can, which is how a row is unlocked.

**Why.** A person locks a row to keep it exactly as it is, while Runs, pushes and imports keep working on the rest.

**What happens.** The draft cannot be applied while it touches a locked row. Remove that change from the draft,
or unlock the row by hand first.

**Example.** Entity Customer is locked. A Silver model Run's draft that leaves Customer alone and adds entity
Order is fine. A VS Code push that renames Customer or switches it off is stopped, and so is one that adds an
attribute to Customer. Customer's SAP_ERP mapping is locked: a mapping workbook that changes one of its lines is
stopped, and one that leaves its lines as they are is fine.

### CHANGE-SET-007 · A metadata draft applies only on the metadata version it was built on
*Blocks Apply · Approved*

**What it means.** The same as CHANGE-SET-002, for a tenant's catalog. The tenant has a metadata version
(`core.tenant.tenant_metadata_version`) that goes up by one on each metadata Apply, and a metadata draft records
the version it was built on (`application.metadata_change_set.base_metadata_version`). The draft can be applied
only if the tenant is still at that version.

**Why.** Without it, an old catalog draft could quietly undo catalog changes applied after it was made. The
tenant lock lowers the risk but does not remove it, because drafts outlive the lock.

**What happens.** The same as CHANGE-SET-002: the Apply is refused and the person makes a new draft.

**Example.** Contoso's metadata is at version 3 and Ben pushes a catalog change. Asha applies hers first, so it
is at 4. Ben's draft, built on 3, is refused.

### CHANGE-SET-011 · A locked catalog cannot change
*Refuses the request · Approved*

**What it means.** A Tenant Admin can lock a tenant's catalog on the admin page. While it is locked, nobody can
push, hand edit or apply a metadata change set for that tenant. Project work goes on as usual.

**Why.** The catalog changes rarely, and a mistaken change there affects every project in the tenant. Locking it
means nobody changes it by accident.

**What happens.** The request is refused with "Contoso's catalog is locked", and the person asks a Tenant Admin
to unlock it. Metadata drafts made before the lock stay, but cannot be applied until it is unlocked. The switch is
`core.tenant.is_metadata_locked`.

**Example.** Contoso's catalog is locked. Ben pushes new columns for `bronze.orders` from VS Code and is refused.
He can still Run and apply drafts for project Retail.

### CHANGE-SET-012 · A value that comes from a list is on that list
*Blocks Apply · Approved*

**What it means.** A field whose values come from a fixed list holds one of them: a relationship's kind and
cardinality, an operational entity's type code, a dimensional entity's type (`fact` or `dimension`), and a
validation check's category and severity. The lists are in `core/` or in the reference tables.

**Why.** The AI writes these fields as text. A value off the list would be saved and break every step that reads it.

**What happens.** The draft cannot be applied, and the problem names the field and the allowed values.

**Example.** A relationship with cardinality `many_to_one`: fine. With `"many-to-one"`: stopped.

### CHANGE-SET-013 · A draft names each row only once
*Blocks Apply · Approved*

**What it means.** Within one draft, no two records name the same row by its row key. Names compare ignoring upper
and lower case and spaces around them, as the row keys do.

**Why.** Two records for one row would leave it unclear which change wins, and Apply would fail on the row key.

**What happens.** The draft cannot be applied, and the problem names both records.

**Example.** A subject area Run's draft with areas Sales and Service: fine. With "Sales" and "sales": stopped.

### CHANGE-SET-014 · A list field holds a list
*Blocks Apply · Approved (Nov 30, Maaz)*

**What it means.** A field that holds a list holds a list, or nothing: a project's Silver and Gold schemas and audit
columns, a profile's sample values, and a mapping's table list.

**Why.** A plain text or a single number is valid JSON, so the database may take it, and every step that reads the
list then breaks on it. On the first deployment an agent pushed a mapping's table list as text, and the change set
could not be opened.

**What happens.** The draft cannot be applied, and the problem names the field, shows what it should look like and
starts what it holds.

**Example.** A mapping whose table list is `[{"alias": "k", "role": "source", "object_schema": "sap", "object_name":
"KNA1"}]`: fine. With `"sap.kna1 k"`: stopped.

## Checked by the database

Obvious checks (required fields, values from a fixed list such as status and source, keys) are not listed.

### CHANGE-SET-008 · An applied or rejected change set says who decided and when
*Database (`ck_project_change_set_decided`, `ck_metadata_change_set_decided`) · In the schema*

Who pressed Apply or Reject, and when, are filled in exactly when the status is applied or rejected, and empty
otherwise. Every decision has a name and a time on it.

### CHANGE-SET-009 · Every section of a change set is a list
*Database (`ck_project_change_set_documents`, `ck_metadata_change_set_documents`) · In the schema*

Each section holds a JSON list of records, one list per table. The project section (name and description) and the
project settings section are each a single record, because a project has one of each. `core/` can then read every
section the same way.

CHANGE-SET-006 (a push arriving in pieces) and CHANGE-SET-010 (its database checks) were dropped on Nov 21 with the
two chunk tables: a push is one upload through Azure storage. Their numbers are not used again.
