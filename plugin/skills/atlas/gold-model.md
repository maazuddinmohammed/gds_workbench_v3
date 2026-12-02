# The Gold (dimensional) model

Facts and dimensions built from Silver entities, never from Bronze. The checks it meets:
`rules/dimensional-model.md`.

## Before you start

Read the Silver entities the work covers (`silver/<schema>/<Entity>/entity.jsonl`), `gold/_entities.rows` (shared
dimensions to link to and entities to extend under their saved names), the settings (Gold schemas, naming
instructions, SCD type, audit columns), and the context types `dimensional_model_requirement`, `kpi_requirement` and
`reporting_requirement`. The KPIs and reports say which facts and measures matter: ask for them when there are none.

## How to model

1. **Fact or dimension, from the Grain**: what one row records, not the Silver type, and not whether the row has its
   own id, a status or a history.
   - A **fact** records something that happened, or something that holds between things for a time: an event, a
     transaction, a request, a response, a review; or one thing assigned to, holding or restricted by another (a
     customer's subscription, an employee's assignment to a site, a limit on a product). It stays a fact when other
     facts refer to it.
   - A **dimension** describes a thing the facts are about, which people name and filter or group by: a person, an
     organization, a place, a product, a code, a setup item such as a form or a question.
   - When unsure, ask what a report does with it: counts it or adds up its numbers over time (fact), or slices other
     facts by it (dimension).
2. **Grain**: a fact sits at the finest grain the business uses, usually the line, with the header as a second source
   for its dates and parties.
3. **One dimension per thing.** Fold a small code entity into the one dimension that uses it, as descriptive
   attributes; a code entity several entities use is a dimension of its own. Link to the shared dimensions that exist
   rather than making new ones.
4. **History**: a Silver `history` entity is not a Gold entity of its own. It is a second driving source of the Gold
   entity built from its main entity, giving that entity's past versions.
5. **Links**: every Silver link of an entity's sources becomes a Gold link to the Gold entity built from the Silver
   parent, a dimension's links to other dimensions too. Its source is the Silver link attribute, and its note says to
   find the dimension row by the Silver parent's natural key. A fact holds the keys of its dimensions, its dates and
   its measures; descriptive attributes go in dimensions.
6. **Attributes**: keep the Silver entity's business attributes. A measure's definition says what it means, its unit,
   and whether it can be summed. A ratio or a year-to-date figure is not an attribute; its parts are. Dates stay
   `DATE` or `TIMESTAMP` attributes unless the model has a date dimension.
7. **Natural key**: a dimension's is its Silver entity's natural key; a fact's is the attributes that identify a row
   at its grain.
8. **Driving source**: the Silver entity the rows come from, usually one per system; more only for a union, such as
   current rows and their history.
9. **Dependency order**: dimensions before the facts that point at them (`DIMENSIONAL-010`).
10. **History**: when the Gold SCD type is `type_2`, the orchestrator keeps each dimension row's versions, using the
    history columns among the audit columns (such as `EffectiveStartDate`, `EffectiveEndDate`, `IsCurrent`). A link to
    such a dimension then takes the row valid on the fact's date: say so in the link's note.

## Ask the person when

- A table could be a fact or a dimension and the reports do not settle it.
- The grain of a fact is in doubt (header or line, snapshot or event).
- A measure's meaning, unit or additivity is unclear.

## The file

`gold/<schema>/<Entity>/entity.jsonl`, shaped like Silver's (`silver-model.md`) with `dimensional_*` parts: the entity
(`dimensional_entity_type` is `fact` or `dimension`), its attributes, `dimensional_entity_source` and
`dimensional_attribute_source` lines naming Silver entities and attributes, and `dimensional_link` lines. The
snapshot's `README.md` lists every field.
