# Agent context for VS Code

Shared knowledge for AI sessions in VS Code, kept in one central place, so a new session does not start from nothing.

## Flow

```mermaid
flowchart LR
    A["Person A in VS Code<br/>the AI learns terminology,<br/>working instructions"] -- "adds a context record<br/>to context_records/agent.jsonl,<br/>push, draft, Apply" --> CTX[("Context of the<br/>Agent type<br/>in the project")]
    CTX -- "comes with the pull" --> B["Person B<br/>new session"]
    B --> READ["the AI reads<br/>context_records/agent.jsonl first"]
```

## Decided

- Agent context uses the same tables as every other context, with its own context type, Agent.
- It serves VS Code. Examples: project terminology, or working instructions such as "always do X this way".
- Anyone starting a new session gets it out of the box.
- The same context tables serve both the web app (through the prompt builder) and VS Code.
- It arrives as `context_records/agent.jsonl` in the project snapshot; there is no tool that reads context (Nov 21,
  Maaz). The snapshot's README tells the AI to read that file first, and to add a context record there to keep
  something new for the next session. There is no separate local instructions file (Nov 29, Maaz).
- A new record goes through the push like every change: a draft that a person reviews, then applies or tells the AI
  to apply.
