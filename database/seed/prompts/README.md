# Starter prompts

One file per step: the global default prompt a new install starts with (design/overview/run.md). `scripts/local_db.py`
(and `scripts/db_install.py`) load them after the seed files: a prompt that is not there yet is added as the global
default, and a text that differs from the prompt's latest version becomes its next version. Nothing is ever changed or
removed, so a person's own versions stay.

Each file has a title line, a `mode:` line (`one_shot` or `tool_assisted`), then a `## System` and an `## Instruction`
section. The two texts are sent as they are: nothing is added but the person's extra instructions (Nov 29, Maaz). So
the system text says what each input holds under `### Inputs`, and the instruction puts each input in a tag of its
name around its placeholder, `<table>{{ table }}</table>` on three lines (PROMPT-001: only the step's own inputs, once
each). Sections inside the system text use `###`.
