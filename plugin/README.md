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

1. **Unzip** `plugin.zip` into any folder, for example `~/Tools`. You get `~/Tools/atlas/`.
2. **Add the folder.** Type `/plugins` in the Claude Code prompt box. On the **Marketplaces** tab, enter the path of
   the `atlas` folder. On the **Plugins** tab, install **atlas**. In a terminal instead:
   `claude plugin marketplace add ~/Tools/atlas`, then `claude plugin install atlas@atlas`.
3. **Behind a company proxy only.** If your computer reaches the internet through a proxy (on Windows: **Settings →
   Network & internet → Proxy**), Claude Code must use it for the sign-in too, or Microsoft refuses it. Add this to
   `~/.claude/settings.json` (`C:\Users\<you>\.claude\settings.json` on Windows) with your proxy's address and
   port, then close and reopen VS Code. `NO_PROXY` keeps Claude Code itself, the Atlas server and your computer off
   the proxy, as today.

   ```json
   {
     "env": {
       "HTTPS_PROXY": "http://<address>:<port>",
       "NO_PROXY": "localhost,127.0.0.1,.appserviceenvironment.net,.anthropic.com,.claude.ai,.claude.com"
     }
   }
   ```

4. **Sign in.** Type `/mcp`, pick **atlas**, choose **Authenticate** and sign in with your Microsoft work account.
   `/mcp` then shows atlas as connected. On the local server (below) there is no sign-in.

After you unzip a newer `plugin.zip` over the same folder, run `/reload-plugins`. If you move the folder, remove the
`atlas` marketplace and add the folder again. If `/mcp` still says atlas needs authentication, the **Sign-in logs** of
the `gds-atlas-claude-code` app in Entra (tab **User sign-ins (non-interactive)**) say why.

## Use it

Say `Start Atlas`. It signs you in and asks what you want to work on, with a menu grouped by kind of work: look and
learn (explain, debug a load, evaluate against your team's code), the catalog (tables, Bronze copies, lineage, a new
system's tables), a project (setup, knowing the sources, Silver model, Gold model, mapping, load SQL and validation
checks, or all of it end to end) and change sets (review and apply). Then it asks only what your message left open:
the tenant, the project, and the working folder (most often the folder you started in).

It works on your behalf until the change set is checked and clean, then stops for your yes. Each step's work is its
own change set, because the next step builds on what you applied. Two more things you can say:

- **SQL on your data**: when you have SQL access in the tenant (a Tenant Admin turns it on), it asks once, before its
  first query, how much to use it: **Never** (no SQL, no profiling), **Essential** (only to settle what blocks a
  decision) or **Proactive** (also checks that make the work better), and the environment, `dev` unless you say.
- **Sub-agents**: never, unless you ask for them. They cost much more.

To skip the questions, say it all at once:
`Start Atlas. Tenant: Acme. Project: Sales. Build the Silver model for Customer. SQL: Essential.`

Or ask in plain words. Some examples:

- `Pull the Sales project and tell me where it stands.`
- `Enrich the tables of the Orders subject area. Push when the check is clean.`
- `Build the Silver model for the Customer subject area.`
- `Write the mapping for SalesOrder from SAP, then its load SQL.`
- `Review change set 412 with me.` Then, after you have looked: `Yes, apply it.`
- `Describe the columns of sap.VBAK in our metadata.`
- `We are ingesting two new SAP tables; the DDL is in ./ddl. Register them with their Bronze copies.`
- `The Silver SalesOrder load leaves CustomerID empty for SAP rows. Find out why.`
- `Write validation checks for the Gold facts of the Orders area.`
- `Remember that "GL" means the general ledger.`
- `Evaluate the Sales project against our team's code in ./team-code.`

Or work by hand: **Atlas: Pull** puts a project's files in your working folder, you or the AI change them, **Atlas:
Push** sends them as a change set and saves its problems in `problems.json`, and **Atlas: Open Local Workbench** shows
the files, what changed and the problems, each linked to its line. Review and apply in the web app's Change Sets page,
or tell the AI to apply after you have looked.

## What is in the plugin

| Path | What it is |
|---|---|
| `skills/atlas/` | All Atlas work: the guided start, what always holds, the pull, push, check and apply loop, and a short guide per task (how Atlas fits together, each step from scope to validation checks, the catalog, how loads run and debugging them). `rules.md` and `rules/` are the checks a push meets, added by the build |
| `skills/atlas-evaluation/` | Evaluate a project against a reference, the team's own code for the same tables; `facts.md` is the shape of what it compares |
| `scripts/atlas.py` | The helper script: `pull`, `push` and `view` (the Local Workbench) |
| `scripts/workbench.html` | The Local Workbench page |
| `scripts/kpis.py` | The evaluation's counting: compares an Atlas project's facts with a reference's (`skills/atlas-evaluation/facts.md`) |
| `.mcp.json` | The Atlas MCP server's address, and the client ID Claude Code signs in with |
| `.claude-plugin/marketplace.json` | Lists this folder's plugin, so Claude Code can add the folder (Claude Code adds only marketplaces) |

## Trying it on your own computer

`uv run scripts/run_local.py` in the repo runs the MCP server on http://127.0.0.1:8001/mcp, signed in as a demo user,
with a local folder standing in for Azure storage. `uv run scripts/build.py plugin --mcp-url http://127.0.0.1:8001/mcp`
builds a `dist/plugin.zip` that points at it.
