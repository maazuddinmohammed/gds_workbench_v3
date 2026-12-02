# The Silver (operational) model

Normalized entities built from the scope tables: one per business thing, with its attributes, where each comes from,
a note on how, and the links between them. The mapping and the SQL are written from what you save here, so every
source and note must be exact enough to write the SQL from. The checks it meets: `rules/operational-model.md`.

## Before you start

Work one subject area at a time. Read the area's tables (`tables/<schema>/<table>.jsonl` for enrichment, `.rows` for
the profile), the relationships at those tables, `silver/_entities.rows` (what exists: build on it, never a second
copy under another name), the settings (Silver schemas, naming instructions, audit columns), the entity types in
`_codes.rows`, and the context types `operational_model_requirement`, `kpi_requirement` and `source_information`.

## How to model

1. **One entity per business thing**, normally fed by one main table per system. Give it a type, a definition of one
   or two sentences, and a Grain: "One row per contact per system."
2. **Let the relationships shape it.** `foreign_key` becomes a link attribute, and every column with one becomes a
   link, so the model connects everything the tables connect. `extension` makes two tables one entity.
   `same_business_key` makes one entity fed by both systems, with one natural key both fill with the same value (the
   shared business number); each system's own id is an attribute of its own. `same_code_list` makes one shared code
   entity.
3. **Codes stay attributes.** A column holding codes from a short list (a type, a status) stays an attribute of its
   entity. Make a code entity (type `reference`) only from a code table in scope, or for a list several tables share,
   with the code as its natural key; the columns holding it then link to it.
4. **Keep the columns.** Keep every business column of the source tables, also when the profile shows it empty
   today. Leave out only the lake's technical columns and columns that repeat another exactly.
5. **History and assignments.** A history or version table becomes its own `history` entity, linked to the main
   entity, keyed by the main entity's natural key plus the version or time column. A table that assigns two things to
   each other becomes an `association` entity with a link to each side.
6. **One row per system.** Mark an entity merged only for a shared code list, or when a context record asks for it;
   then its notes say which system wins.
7. **Missing parents.** When a table points at a table no entity is built from yet, make a small parent entity with
   only its surrogate key and natural key, and link to it. When you reach that table's own area, fill that entity in.
8. **Notes say how, not why**, on each entity source and attribute source: "Only rows where is_deleted is false.",
   "As is.", "Cast to DATE.", "Look up Customer by its account number."
9. **The driving source** is the table the entity takes its rows from (`is_driving_source`), usually one per system;
   more only when its rows are a union of several tables. Other sources are joined to it.
10. **Dependency order**: give parents a lower `operational_entity_dependency_order` than their children, so a
    child's lookup finds its parent loaded (`OPERATIONAL-009`).

Before you push, check that every business column of the area's tables feeds an attribute, and that each entity has
exactly one surrogate key and a natural key.

## Ask the person when

- What one row of an entity means is not clear from the Grain and the data.
- Two systems' records may be the same thing, but nothing says they share a key.
- A table could be one entity or two (a header with its own lifecycle, a type of party).
- Keeping history is in doubt: a history table nobody asked for, or an SCD type that does not fit.

## The file

`silver/<schema>/<Entity>/entity.jsonl`: a first line naming the entity, then its lines, which take that name. An
example with made-up names, a contact of a CRM, whose account it links to:

```
{"file": "entity", "operational_entity_schema_name": "crm_int", "operational_entity_name": "Contact"}
{"part": "operational_entity", "operational_entity_type_code": "core", "operational_entity_definition": "A person at a customer company.", "operational_entity_grain": "One row per contact per system.", "operational_entity_dependency_order": 2, "is_merged": false}
{"part": "operational_entity_source", "object_schema": "crm_raw", "object_name": "contact", "operational_entity_source_note": "All rows.", "is_driving_source": true}
{"part": "operational_attribute", "operational_attribute_name": "ContactID", "operational_attribute_definition": "The contact's key in Silver.", "operational_attribute_data_type": "BIGINT", "operational_attribute_ordinal_position": 1, "is_nullable": false, "is_surrogate_key": true, "is_natural_key": false}
{"part": "operational_attribute", "operational_attribute_name": "SourceContactID", "operational_attribute_definition": "The contact's id in the CRM.", "operational_attribute_data_type": "STRING", "operational_attribute_ordinal_position": 2, "is_nullable": false, "is_surrogate_key": false, "is_natural_key": true}
{"part": "operational_attribute_source", "operational_attribute_name": "SourceContactID", "object_schema": "crm_raw", "object_name": "contact", "attribute_name": "id", "operational_attribute_source_note": "As is."}
{"part": "operational_attribute", "operational_attribute_name": "CustomerID", "operational_attribute_definition": "The customer company the contact works at.", "operational_attribute_data_type": "BIGINT", "operational_attribute_ordinal_position": 3, "is_nullable": true, "is_surrogate_key": false, "is_natural_key": false}
{"part": "operational_attribute_source", "operational_attribute_name": "CustomerID", "object_schema": "crm_raw", "object_name": "contact", "attribute_name": "account_ref", "operational_attribute_source_note": "Look up Customer by its account code."}
{"part": "operational_link", "operational_attribute_name": "CustomerID", "parent_operational_entity_schema_name": "crm_int", "parent_operational_entity_name": "Customer"}
```
