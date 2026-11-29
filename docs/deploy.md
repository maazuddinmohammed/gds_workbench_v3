# Deploying v3

v3 goes into v2's own Azure App Service (the MCP server) and Databricks App (the web app), with their setup as it
is: the Entra app registration, App Service sign-in, the settings and the App resources stay. You install a new
database, change the database name in two connection secrets, upload two builds and share two files.

Nothing here has been tried on Azure, Databricks or Windows yet. Each part has its own checks, so do them in order and
check each one before the next.

## 0. Build

From a clean, up-to-date `main` (a build from a folder with uncommitted changes is marked `-changed`):

```
git checkout main && git pull
uv run scripts/build.py mcp      # dist/mcp.zip, for App Service
uv run scripts/build.py web      # dist/web/, a folder, for the Databricks App
uv run scripts/build.py plugin   # dist/plugin.zip, to share
uv run scripts/build.py bridge   # dist/bridge.vsix, to share
```

Each build has a `version.txt` (the commit and the build time). The MCP server shows it at `/health/live` and the web
app at `/health`, so you can see that both run the same commit.

## 1. Database (Azure Postgres)

v3 gets a new, empty database on v2's Postgres server. v2's database is not touched, so you can always go back.

1. In the Azure portal, open the Postgres server, **Databases**, **Add**, and create the new database, for example
   `gds_workbench_v3`.
2. Your computer must reach the server: your public IP address in the server's firewall rules (**Networking**), as
   for v2.
3. In `scripts/db_install.py`, set the variables at the top:

   | Variable | Set to |
   |---|---|
   | `HOST` | `<server>.postgres.database.azure.com` |
   | `PORT` | `5432` |
   | `DATABASE` | the database from step 1 |
   | `USER` | the server's admin login |
   | `SSLMODE` | leave it as `require` |

4. Run `uv run scripts/db_install.py`. It asks for the admin password, then runs every install file, the seed files
   and the starter prompts, in order. `00_preflight.sql` stops it unless the database is empty, it stops at the first
   file that fails (that file leaves nothing behind), and `99_verify_install.sql` checks the result. The last line is
   `done: installed into database ...`.
5. The app logins `gds_web_runtime` and `gds_mcp_runtime` belong to the whole server, so v2's are kept with their
   passwords. Only if the install made a new one, give it a password in psql: `ALTER ROLE gds_mcp_runtime PASSWORD '...';`
6. Load users, tenants, the catalog and connection values with your own pipeline. The web app finds a person by
   email, so each email must match their Databricks sign-in; the MCP server finds them by Microsoft object ID.

Some files only, for example new starter prompts after a prompt change: `uv run scripts/db_install.py prompts`, or
name the files, `uv run scripts/db_install.py 02_agent_provider_model.sql`. Seed files and prompts are safe to run
again; install files are not (they make tables).

The seed lists five AI models. A deployment calls only the two Foundry OpenAI models, `gpt-6.2-sol` and
`gpt-6-luna`, which must be the Foundry deployment names exactly. A full install switches off the other three (Claude
on Foundry and the two OpenAI API models, which are for testing on your computer), so the Run dialog shows only Sol
and Luna.

## 2. MCP server (App Service)

What to change:

| Where | Change |
|---|---|
| The Key Vault secret behind `GDS_DATABASE_DSN` (or the setting itself, if it holds the DSN) | `dbname=` the new database. The rest stays, login `gds_mcp_runtime` |

Everything else stays as v2 set it: Startup Command `startup.sh`, Python 3.14, `SCM_DO_BUILD_DURING_DEPLOYMENT=1`,
App Service sign-in and its excluded paths, the identity and its storage roles. The settings v3 reads are v2's, with
the values already on the portal:

| Setting | Holds |
|---|---|
| `GDS_ENVIRONMENT` | `production` |
| `GDS_DATABASE_DSN` | the DSN above |
| `GDS_MCP_PUBLIC_URL` | `https://gds-workbench-v1.goamrasedevgdsgblai001.appserviceenvironment.net/mcp` |
| `GDS_ENTRA_TENANT_ID` | your Entra tenant ID |
| `GDS_METADATA_SNAPSHOT_STORAGE_ACCOUNT_URL` | `https://<account>.blob.core.windows.net` |
| `GDS_METADATA_SNAPSHOT_STORAGE_CONTAINER` | the snapshot container |
| `GDS_METADATA_SNAPSHOT_MANAGED_IDENTITY_CLIENT_ID` | the identity's client ID; empty or not set means the App Service's own identity |

v2's other `GDS_*` settings can stay; v3 ignores them.

Deploy `dist/mcp.zip` from Cloud Shell in the portal, or your own Azure CLI:

```
az webapp deploy --resource-group <group> --name <app> --src-path dist/mcp.zip --type zip --restart true --track-status true
```

Check in a browser:

- `/health/live`: `"status": "live"`, the version from step 0 and `"environment": "production"`.
- `/health/ready`: `"status": "ready"`. A 503 means the server cannot reach the database: check the DSN, the firewall
  and the login's password.
- `/.well-known/oauth-protected-resource`: the same answer as v2 (the MCP address and its `workbench.access` scope).
- `/mcp` without signing in: 401.

## 3. Web app (Databricks App)

What to change:

| Where | Change |
|---|---|
| The secret behind the App resource `postgres-dsn` | `dbname=` the new database. The rest stays, login `gds_web_runtime` |

`app.yaml` (in `dist/web/`) uses three of v2's App resources: `postgres-dsn`, `foundry-openai-base-url` and
`foundry-api-key`. v2's other resources can stay; v3 ignores them. v3 needs no user authorization scopes: it signs
people in by the email Databricks sends.

Deploy:

1. Upload the `dist/web/` folder as it is to a workspace folder, for example with the Databricks CLI:
   `databricks workspace import-dir dist/web /Workspace/Users/<you>/gds-workbench-v3-web --overwrite`
2. Deploy the App from that folder: on the App's page, **Deploy** and pick the folder, or
   `databricks apps deploy <app name> --source-code-path /Workspace/Users/<you>/gds-workbench-v3-web`.
   The App installs `requirements.txt` and starts `python app.py`.

Check:

- `/health`: `"status": "ok"` and the same version as the MCP server.
- Open the app and see your tenants. "Not signed in" means your email is not an active user in the new database.
- Once: a request that sends its own `X-Forwarded-Email` header must still be signed in as you (Databricks should
  replace the header; the plan's open question).
- A small Run, for example one table's enrichment with Luna, reaches Foundry.

## 4. Plugin and Atlas Bridge

The plugin and the extension carry the MCP address from `plugin/.mcp.json`, v2's address, so there is nothing to
change while v3 runs there.

Share `dist/plugin.zip`, `dist/bridge.vsix` and `plugin/README.md` (setup for people) in your usual shared place.
Each person:

1. Deletes v2's plugin folder and unzips `plugin.zip` in its place. Both are called `atlas`, and unzipping over v2's
   folder would leave v2's files in it.
2. In VS Code: **Chat: Install Plugin from Source** with the `atlas` folder, then **Extensions: Install from VSIX**
   with `bridge.vsix`, which replaces v2's Atlas Bridge (same name, higher version).
3. Says `Start Atlas` in the chat and signs in with Microsoft when asked, or presses **Atlas: Pull**, which signs in
   and lists the tenants first.

v2's plugin stops working once v3 is at its address, so tell v2 users to switch that day. For every release, raise
`version` in `plugin/.claude-plugin/plugin.json` and `bridge/package.json`.

Claude Code works with the plugin the same way (`claude --plugin-dir <folder>`), but signing in to the MCP server on
Azure needs a client ID registered for Claude Code in Entra. That is not set up.

## Going back to v2

Deploy v2's MCP zip and web folder again, and put v2's database name back in the two DSN secrets. v2's database was
not touched.

## Not tried yet

- Profiling and `execute_databricks_sql` on a real workspace. They use the tenant's data lake connection values for
  the environment: `databricks_host_name`, `databricks_http_path` and `databricks_token`. When a parameter is marked
  Key Vault, its value is the name of a setting that holds the secret: add a setting of that name on App Service (a
  Key Vault reference) and, for the web app, an `env` line in `web_app/app.yaml`.
- Storage links from Azure, Foundry from the Databricks App, sign-in from the extension and from Copilot.
- Foundry: v3 has only called the OpenAI API. Microsoft's documentation says Foundry supports what it uses (the
  Responses API for both models, a strict JSON schema, chaining calls with `previous_response_id`), but v2 sent
  `store=false`. If the Silver or Gold model Run fails on its second call, stored responses are off on the Foundry
  resource, and the tool loop must carry its own history instead.
- Windows.

## Later

- Storage cleanup, with the extracts (Nov 29, Maaz): v3 saves pulls and pushes under `pull/` and `push/`, which v2's
  rule that deletes old snapshots does not cover (it covers `metadata/` and `project/`). Add the two prefixes then.
