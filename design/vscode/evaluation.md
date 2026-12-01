# Evaluating a project against a reference

How Atlas is measured: a team's own code for the same Bronze tables (the reference) is read into facts once, Atlas's
project is read into the same facts, and a script counts what Atlas has of the reference at each step. It is the
plugin's `atlas-evaluation` skill and `scripts/kpis.py`; the shape of the facts is the skill's `facts.md`.

## Flow

```mermaid
flowchart LR
    subgraph REF["atlas-reference/name/ (once)"]
        CODE["reference code<br/>Silver and Gold SQL"]
        META["metadata<br/>natural keys"]
        RFACTS["facts<br/>Bronze terms"]
    end
    subgraph RUN["atlas-evaluation/tenant-project-time/"]
        SNAP["snapshot<br/>pulled project"]
        AFACTS["facts<br/>model, mapping, code"]
        RESULTS["results<br/>KPI files, report.md"]
    end
    AGENT["agent<br/>reads code"]
    SCRIPT["kpis.py<br/>counts"]
    CODE --> AGENT
    META --> AGENT
    AGENT --> RFACTS
    SNAP -- "mappings, load SQL" --> AGENT
    AGENT --> AFACTS
    SNAP -- "scope, relationships, model" --> SCRIPT
    SCRIPT --> AFACTS
    RFACTS --> SCRIPT
    AFACTS --> SCRIPT
    SCRIPT --> RESULTS
```

## Decided (Dec 1, Maaz)

- **No reference code, no evaluation.** The reference is one good answer: a low number is a place to look.
- **The agent reads, the script counts.** The agent reads all code with understanding and notes each quirk in the
  reference's `notes.md`; the script never reads code, so the same facts give the same numbers for every project.
- **The reference is prepared once**, checked by the person, and reused for every run. A run never changes it.
- **Only Bronze tables and columns are compared**, on the tables in both scopes, and every reference item is counted
  at every stage. Gold is followed down through the same side's Silver.
- **Six KPIs** at the stages relationships, model, mapping and code: Relationship Recall, Table Coverage, Column
  Coverage, Calculated Column Completeness, Natural Key Match and Fact or Dimension Match (`docs/design.md`,
  Evaluation).
- **An evaluation only reads Atlas.** It pulls and never pushes.
- **The build skills do not read it.** Teaching them what the KPIs measure is for later.
