# The Atlas plugin and the Bridge

How a person works on a project from VS Code: the plugin gives the AI its skills and the MCP connection, the helper
script and the extension move the files, and the Local Workbench shows them. The snapshot folder itself is in
[bridge.md](bridge.md).

## Flow

```mermaid
flowchart LR
    subgraph LAPTOP["Laptop: the working folder"]
        AI["AI in VS Code<br/>(Copilot, Claude Code)<br/>skills of the plugin"]
        EXT["Atlas Bridge extension<br/>Pull, Push, Open Local Workbench"]
        HELPER["helper script atlas.py<br/>pull, push, view"]
        FOLDER["snapshot folder<br/>ACME-Sales/"]
        LW["Local Workbench<br/>view only"]
    end
    MCP["MCP server<br/>20 tools"]
    STORE[("storage<br/>Azure, or a local folder")]
    AI -- "tools" --> MCP
    EXT -- "the same tools,<br/>signed in through VS Code" --> MCP
    AI -- "runs" --> HELPER
    EXT -- "runs" --> HELPER
    HELPER -- "download, upload" --> STORE
    MCP -- "snapshot in, upload out" --> STORE
    HELPER --> FOLDER
    FOLDER --> LW
```

## Decided (Nov 29, Claude, overnight; for Maaz to check)

**Two ways to work, one path.** Hands-on: the person presses Pull and Push in the extension, edits files or asks the
AI for one change at a time, and looks at the Local Workbench. Autonomous: the person gives the AI an outcome, and it
pulls, works, pushes and fixes problems until the check is clean, then stops for the yes to apply. Both use the same
MCP tools, the same helper script and the same files, so a person can switch between them in the middle of a task.

**The guided start** (Nov 29, Maaz asked for it; Claude shaped it; reworked Dec 2, Maaz). Before any work the AI
knows three things: what the person wants done, where in Atlas (the tenant, and the project unless the work is the
catalog), and the working folder. It takes what their message says and asks for the rest in one message, each
question with a suggestion:

```mermaid
flowchart LR
    A["Start Atlas,<br/>or any Atlas ask"] --> B["list_tenants<br/>signs in; role,<br/>MCP and SQL access"]
    B --> C{"Said what<br/>they want?"}
    C -- no --> D["The menu, grouped,<br/>or carry on in<br/>a pulled folder"]
    C -- yes --> E["Ask only what is missing:<br/>tenant, project,<br/>working folder"]
    D --> E
    E --> F["Pull what the work needs,<br/>say the plan in a few lines,<br/>then start"]
```

- **The menu is grouped** (Dec 2, Maaz: a new person learns what Atlas can do, and someone who knows it sees what to
  ask): Look and learn (explain; debug a load or a SQL file; evaluate against the team's code), The catalog (find,
  describe or register tables; bring in a new system's tables), A project (set it up; know the sources; Silver model;
  Gold model; mapping, load SQL and validation checks; end to end), Change sets (review and apply), and something
  else. "Carry on in `<folder>`" comes first for each snapshot folder in the working folder. The menu ends with one
  line showing how to say it all at once.
- **The working folder** is most often the current working directory, where the person started the AI. The AI judges
  it and asks only when it does not look right (the plugin's folder, a temporary folder, another tenant's work).
- **No sub-agents unless the person asks** (Dec 2, Maaz: their cost goes wild). The AI does not offer them and there
  is no sub-agent question. When a person asks for them, each gets its own files, and the main AI pushes, checks and
  asks for the yes once.
- **On their behalf by default**: the AI pulls, works, pushes and fixes until the check is clean, then stops for the
  yes. When the person edits files themselves or asks for one change, it makes that change and leaves pushing to
  them. No question about it.
- **SQL access and the SQL policy are two things.** SQL access, switched on per person by a Tenant Admin, says whether
  the person's SQL may run at all (ACCESS-010); `list_tenants` shows it. The SQL policy says how much the AI uses it in
  this chat: **Never** (no SQL, no profiling), **Essential** (only to settle what blocks a decision) or **Proactive**
  (also checks that make the work better). The environment is the project's default (`environment_code` in
  `settings.jsonl`, `dev` if empty) unless they name another (Dec 11, Maaz). Since Dec 2 it is asked before the first
  query or profiling Run of a chat, not at the start, and only when SQL access is on; without it, the AI says a Tenant
  Admin can turn it on and works from the profile.
- The answers hold for one chat and are not saved anywhere (v2 kept them in `.atlas/session.json`): a new chat asks
  again.

**The plugin** is one folder, `plugin/`, read by GitHub Copilot in VS Code (first target) and Claude Code (second).
It uses the Claude Code layout, which VS Code also reads, so there is one manifest and nothing written twice.

```text
plugin/
├── .claude-plugin/
│   ├── plugin.json              name, version, description
│   └── marketplace.json         lists this folder's plugin, for Claude Code
├── .mcp.json                    the MCP server's address ("atlas")
├── README.md                    setup and use, for people
├── skills/
│   ├── atlas/                   all Atlas work (Dec 2)
│   │   ├── SKILL.md             start here: what always holds, the guided start, working with the person, the
│   │   │                        working loop, working well, keeping what you learn, which file to read for a task
│   │   ├── how-atlas-works.md   the chain, zones, the words people use, fixed conventions, what a change breaks
│   │   ├── sources.md           scope, profiling, enrichment, relationships, subject areas
│   │   ├── silver-model.md      the Silver model
│   │   ├── gold-model.md        the Gold model
│   │   ├── mapping-and-load-sql.md  mapping and load SQL, Silver and Gold
│   │   ├── validation-checks.md checks that can fail when the load is wrong
│   │   ├── catalog.md           the catalog: tables, Bronze copies, lineage, ingestion groups, a new system
│   │   ├── loads-and-debugging.md  how loads run (from the metadata), debugging a load, testing SQL on the data
│   │   └── rules.md, rules/     docs/rules.md and docs/rules/, copied in by the build, never kept here
│   └── atlas-evaluation/        evaluating a project against a reference (evaluation.md): SKILL.md, facts.md
└── scripts/
    ├── atlas.py                 the helper script
    ├── kpis.py                  the evaluation's counting
    └── workbench.html           the Local Workbench page
```

- **Two skills** (Dec 2; before that `atlas`, `atlas-steps`, `atlas-metadata` and, from Dec 1, `atlas-evaluation`).
  `atlas` holds everything an agent needs for Atlas work, with short reference files it reads per task;
  `atlas-evaluation` is its own task. The file shapes are in the snapshot's README and never repeated in a skill.
- **The plugin has its own guide to Atlas** (Dec 2, Maaz: "the plugin and the prompts are inherently different"). The
  web app's Runs are one structured step with fixed inputs; the plugin is an assistant for the whole work, so it
  needs to know how the pieces fit, the conventions each step keeps, what the checks expect, how loads run and what to
  ask the person. That guide is in `skills/atlas/`, written for an agent working in the files. It replaces the step
  prompts in the snapshot (`prompts/<step>.md`, Nov 29). The rules stay in one place: the build copies `docs/rules.md`
  and `docs/rules/` into the skill, so the agent knows the checks a push meets before it pushes.
- **After each apply, the agent names the next step** of the chain and what the change left to redo. After the SQL it
  offers the DDL (the team runs it; Atlas holds none) and the entity's table and load process in the catalog.
- **The MCP server's instructions point to the skill**, and the skill's description says to load it before any Atlas
  tool: without both, Haiku called the tools straight away and skipped the skill.
- **The MCP address** is the App Service's `/mcp`: v2's address, where Maaz deploys the v3 MCP server (confirmed Nov 29). `scripts/build.py
  plugin --mcp-url <url>` builds the zip for another server, such as the local one. VS Code signs in with Microsoft
  by itself, as in v2.
- **Versions start at 1.0.0** (Nov 29): v2's plugin is also named `atlas` (0.5.0) and v2's extension has the same ID,
  `gds-workbench.atlas-bridge` (0.4.0), so v3's must be higher to replace them. Raise both with every release.
- **Claude Code adds the plugin from its folder** (Dec 1, Maaz): its `/plugins` panel, and `claude plugin marketplace
  add`, take only a marketplace, so the plugin folder is its own one-plugin marketplace (`marketplace.json`, source
  `./`). Claude Code reads the plugin where it was unzipped, so a newer zip needs only `/reload-plugins`.

**The helper script**, `scripts/atlas.py`, is one Python file using only what comes with Python. It moves files and
shows them; it has no rules and no sign-in.

| Command | Does |
|---|---|
| `pull <link> <folder>` | Downloads the snapshot, replaces the folder with it, and keeps the zip as `snapshot.zip`, the clean copy. It only replaces an empty folder or an earlier snapshot folder (one with `gds.json`), so it never wipes a working folder by mistake |
| `push <link> <folder>` | Packs `gds.json` and every `.jsonl` and `.sql` file, the files the server reads, and uploads them |
| `view <folder>` | Serves the Local Workbench for the folder on this computer only (127.0.0.1) and opens it in the browser |

A link is an Azure link, or locally a `file://` address in the folder that stands in for storage. The helper treats
both the same way, so Azure slots in with no change.

**The folder.** The AI and the extension pull into the working folder, as `<tenant>-<project>/`, or
`<tenant>-metadata/` for a tenant's catalog. The extension's working folder is the folder open in VS Code; the AI
suggests the current working directory at the start, by its full path, and the person confirms it or names another
(Nov 30, Maaz: it had pulled into a folder of its own choosing). `problems.json` is the last answer of `validate_change_set`, saved by
the AI or the extension, and it names the change set the folder pushes into: the next push loads into the same
change set with `start_change_set_upload`, until that change set is applied or rejected.

**Problems name their file and line.** For a change set that came from a push, `validate_change_set` and
`apply_change_set` fill in each problem's `file` and `line`, worked out from the upload by the same code that loads
it.

**The Local Workbench**, `scripts/workbench.html`, is one page with no packages. It lists the folder's files, marks
the ones changed since the pull (against `snapshot.zip`), shows a `.rows` or `.jsonl` file as a table and a `.sql` or
`.md` file as text, and lists the problems from `problems.json`, each linked to its file and line and to the same line
in VS Code. It shows the files as they are on disk; Refresh reads them again. It never changes a file.

**The Atlas Bridge extension**, `bridge/`, is plain JavaScript with no packages and no build step. It signs in through
VS Code (the Microsoft sign-in, as v2's extension did) and calls the same MCP tools as the AI.

| Command | Does |
|---|---|
| Atlas: Pull | Pick a tenant and a project (or the tenant's metadata), then `create_snapshot` and the helper's `pull` |
| Atlas: Push | `start_change_set` (or `start_change_set_upload` into the folder's change set), the helper's `push`, `load_upload_into_change_set`, then `validate_change_set`, saved as `problems.json`; it says how many records change and how many problems there are |
| Atlas: Open Local Workbench | The helper's `view` for the folder |

- Check is part of Push: the check runs on the server, so it needs the upload, and a separate Check would do the same
  work (this replaces the three buttons of Nov 21).
- When Push is refused because the person does not hold the tenant lock, it asks before taking it. It never
  overrides someone else's lock.
- Apply stays in the web app's review page, or in chat after the person says yes, as before.

## Decided when we build it

- Claude Code on Azure (Dec 1, Maaz): Entra has no dynamic registration, so Claude Code signs in with its own app
  registration, `gds-atlas-claude-code` (setup in `docs/deploy.md`). `.mcp.json` carries its client ID and a fixed
  callback port, 8765, to match its redirect URI `http://localhost:8765/callback`. VS Code's client ID is not reused:
  Entra returns only to VS Code's own addresses, and Claude Code would pose as VS Code. Locally the MCP server needs
  no sign-in. Signed in from the Windows VM on Dec 4: behind the company proxy, Claude Code needs `HTTPS_PROXY` in its
  settings, because it ignores Windows' proxy setting and the tenant's Conditional Access refuses the token from any
  other address (error 53003). Its setup is in `docs/claude-code.md`, not in the plugin (Dec 4, Maaz).
- Copilot asks before each terminal command; the README says how a person can allow `atlas.py` once.

## Built (Nov 29, overnight)

- `plugin/` (skills, `.mcp.json`, `scripts/atlas.py`, `scripts/workbench.html`, README) and `bridge/` (`package.json`,
  `extension.js`). `uv run scripts/build.py plugin` and `uv run scripts/build.py bridge` write `dist/plugin.zip` and
  `dist/bridge.vsix` (both take `--mcp-url`); the extension carries the plugin's `atlas.py`, `workbench.html` and MCP
  address, so each exists once in the repo.
- Tried on this Mac against a local MCP server: the helper's pull, push and view on GRDM project 1 (895 files, 179
  problems each with its file and line, the Local Workbench in a browser); the skills' steps from pull to Apply on
  ACME Sales; the extension's Pull, Push (a broken line, then a fixed push into the same change set) and Open Local
  Workbench inside VS Code 1.148; `claude plugin validate`, and Claude Code loading the three skills and the MCP
  server. VS Code 1.148's own code reads `.claude-plugin/plugin.json`, `skills/` and an `http` server in `.mcp.json`.
- Every step run through the plugin (Nov 29, afternoon), from scope to validation checks, on the ten Holding tables of
  GRDM, then scored with `evaluation/guide.md`: as good as the prompt work's web Runs on the same tables or better
  (relationships 85% against 68%, Silver links 100% against 94%). The run found two things a web Run adds by itself,
  now in the files: the code step's starter SQL (`code-starter.txt`) and the validation checks' pass condition.
- Fresh Claude Code sessions (Sonnet), each with only the plugin and a plain request (Nov 29, afternoon): all nine steps
  on the ten Holding tables, each applied with a clean check in 1 to 4 minutes, and also explaining the model, adding
  Context and an Agent note, changing settings, describing a catalog table and registering a new table with its Bronze
  copy and lineage. What the fields and codes mean comes with each pull too: `_codes.rows` lists the codes the files
  use from the reference lists, with their descriptions, in both kinds of snapshot.
- The guided start (Nov 29, evening): fresh Claude Code sessions that were only told "start Atlas", then answered
  like a person would, on GRDM and ACME in a local database. Each signed in and showed the list; picking "end to end"
  brought one message of questions (project, scope, hands-on or not, SQL policy, sub-agent policy) with suggestions;
  after "go with your suggestions" it pulled the project, had five sub-agents enrich the 93 tables, pushed one change
  set with a clean check and stopped for the yes. A catalog question pulled only the metadata; a tenant without SQL
  access got no SQL question and was told a Tenant Admin can turn it on; a folder with earlier work was offered first,
  with its change set waiting for the yes; a message naming the tenant, project and task skipped the list.
- Not tried: Copilot itself using the plugin (it needs a person signed in to Copilot), a Claude Code model run (its
  CLI was not signed in), and everything on Azure (sign-in from the extension, storage links).
