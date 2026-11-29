# Atlas plugin

Work on Atlas projects from VS Code with GitHub Copilot, or from Claude Code. The plugin gives the AI its skills and
its connection to the Atlas MCP server. The Atlas Bridge extension adds Pull, Push and Open Local Workbench buttons
for working by hand. Nothing changes in Atlas until a person reviews the change set and says yes.

## What you need

- VS Code with GitHub Copilot, or Claude Code.
- Python 3.9 or later, for the helper script (`python3 --version`).
- A Microsoft account with access to your Atlas tenant and MCP access turned on (Tenant Access in the web app).
- From your administrator: `plugin.zip` (this plugin) and, for VS Code, `bridge.vsix` (the Atlas Bridge extension).

## Set up VS Code with Copilot

1. Unzip `plugin.zip` into a tools folder, for example `~/Tools`. You get `~/Tools/atlas/`.
2. In VS Code, run **Chat: Install Plugin from Source** from the Command Palette and give it that folder. Or add it to
   your user settings:

   ```json
   "chat.plugins.enabled": true,
   "chat.pluginLocations": { "/Users/YOUR_NAME/Tools/atlas": true }
   ```

3. Run **Extensions: Install from VSIX** and pick `bridge.vsix`.
4. Open a working folder for your project (an empty folder is fine; your own specs can sit in it too), open the Chat
   view in Agent mode, and ask: `List my Atlas tenants.` The first time, VS Code asks you to sign in for `atlas`:
   use your Microsoft work account.

Copilot asks before it runs each terminal command, such as the helper's `pull` and `push`. You can press Allow each
time, or allow `atlas.py` once in VS Code's terminal auto-approve settings.

## Set up Claude Code

Start Claude Code in your working folder with the plugin: `claude --plugin-dir ~/Tools/atlas`. On the local server
(below) this needs no sign-in. Signing in to the MCP server on Azure from Claude Code is not set up yet.

## Use it

Ask in plain words. Some examples:

- `Pull the Sales project and tell me where it stands.`
- `Enrich the tables of the Orders subject area. Push when the check is clean.`
- `Build the Silver model for the Customer subject area.`
- `Write the mapping for SalesOrder from SAP, then its load SQL.`
- `Review change set 412 with me.` Then, after you have looked: `Yes, apply it.`
- `Describe the columns of sap.VBAK in our metadata.`
- `Remember that "GRDM" means the global regulatory data model.`

Or work by hand: **Atlas: Pull** puts a project's files in your working folder, you or the AI change them, **Atlas:
Push** sends them as a change set and saves its problems in `problems.json`, and **Atlas: Open Local Workbench** shows
the files, what changed and the problems, each linked to its line. Review and apply in the web app's Change Sets page,
or tell the AI to apply after you have looked.

## What is in the plugin

| Path | What it is |
|---|---|
| `skills/atlas/` | Start here: the rules that always hold, pull, push, check, review and apply |
| `skills/atlas-steps/` | A project's steps, from scope to validation checks, done in the files |
| `skills/atlas-metadata/` | The tenant's catalog: tables, columns, lineage and ingestion groups |
| `scripts/atlas.py` | The helper script: `pull`, `push` and `view` (the Local Workbench) |
| `scripts/workbench.html` | The Local Workbench page |
| `.mcp.json` | The Atlas MCP server's address |

## Trying it on your own computer

`uv run scripts/run_local.py` in the repo runs the MCP server on http://127.0.0.1:8001/mcp, signed in as a demo user,
with a local folder standing in for Azure storage. `uv run scripts/build.py plugin --mcp-url http://127.0.0.1:8001/mcp`
builds a `dist/plugin.zip` that points at it.
