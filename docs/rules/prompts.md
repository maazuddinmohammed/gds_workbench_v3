# Rules: Prompts

A prompt holds the instructions for one step. Every save makes a new version. How rules are written:
[rules.md](../rules.md).

## Checked in core/

### PROMPT-001 · Each placeholder in a prompt is one of its step's inputs, used once
*Refuses the request · Approved*

**What it means.** A placeholder such as `{{ from_table }}` must name one of the inputs of the prompt's step, and
each input appears at most once.

**Why.** Python puts each input in place of its placeholder. An unknown placeholder would stay in the prompt as text,
and an input used twice would double the prompt's size.

**What happens.** The prompt version is not saved, and the message names the placeholder.

**Example.** `{{ table }}` in an object enrichment prompt: fine. `{{ existing_operational_entities }}` in an
enrichment prompt: refused.

### PROMPT-002 · A global prompt is changed by a Super Admin only
*Refuses the request · Approved (Maaz, Nov 29)*

**What it means.** A global prompt serves every tenant. Saving a new version of it, or making it the default for its
step and kind of Run, needs a Super Admin. Anyone else changes a tenant's own copy of it instead.

**Why.** A change to a global prompt changes the Runs of every tenant, so it is not one tenant's to make.

**What happens.** The version is not saved, or the default stays as it was, and the message says to copy the prompt
into the tenant to change it there.

**Example.** Cara, a Tenant Admin in Contoso, saves a new version of the global Silver model prompt: refused. She copies
it into Contoso and saves her version of the copy: fine. Sam, a Super Admin, saves a new version of the global prompt:
fine.

## Checked by the database

Not listed yet. The non-obvious database checks for these tables come in a later small step.
