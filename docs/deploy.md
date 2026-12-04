# Deploying v3

v3 goes into v2's own Azure App Service (the MCP server) and Databricks App (the web app), with their setup as it
is: the Entra app registration, App Service sign-in, the settings and the App resources all stay. A deployment is five
steps, in this order. Each step ends with a check; do not start the next step until it passes.

| Step | What | v2 users |
|---|---|---|
| 1 | Build the four uploads from a clean `main` | not affected |
| 2 | Install a new database on v2's Postgres server | not affected: v2 keeps its own database |
| 3 | Deploy the MCP server | v2's plugin stops working here |
| 4 | Deploy the web app | v2's web app is replaced here |
| 5 | Share the plugin and the Atlas Bridge | people switch to v3 |

Do steps 3 to 5 on the same day. Nothing here has been tried on Azure, Databricks or Windows yet (see "Not tried
yet" at the end).

## Before you start

- This repo on your computer, with `uv` and Node.js (the web build runs `npm`).
- The Azure portal, and the Azure CLI or Cloud Shell in the portal (`az`).
- The Databricks CLI (`databricks`), signed in to the workspace of v2's App.
- The Postgres server's admin login and password.

## 1. Build

1. Get the latest `main`, with no changes of your own in the folder (a build from a changed folder is marked
   `-changed`):

   ```
   git checkout main
   git pull
   git status
   ```

   On a computer without the repo, clone it (a zip download has no commit for `version.txt`). On Windows keep Linux
   line endings, which the App Service needs:

   ```
   git clone -c core.autocrlf=false https://github.com/maazuddinmohammed/gds_workbench_v3.git
   ```

2. Build the four uploads into `dist/`:

   ```
   uv run scripts/build.py mcp      # dist/mcp.zip, for App Service
   uv run scripts/build.py web      # dist/web/, a folder, for the Databricks App
   uv run scripts/build.py plugin   # dist/plugin.zip, to share
   uv run scripts/build.py bridge   # dist/bridge.vsix, to share
   ```

**Check:** `dist/` has `mcp.zip`, `web/`, `plugin.zip` and `bridge.vsix`. Each has a `version.txt` with the commit;
later the MCP server shows it at `/health/live` and the web app at `/health`, so you can see both run this build.

## 2. Database (Azure Postgres)

1. In the Azure portal, open v2's Postgres server, then **Databases**, **Add**, and create the new database, for
   example `gds_workbench_v3`.
2. Under **Networking**, make sure your computer's public IP address is in the firewall rules, as it was for v2.
3. Open `scripts/db_install.py` and set the variables at the top:

   | Variable | Set to |
   |---|---|
   | `HOST` | `<server>.postgres.database.azure.com` |
   | `PORT` | `5432` |
   | `DATABASE` | the database from 2.1 |
   | `USER` | the server's admin login |
   | `SSLMODE` | leave it as `require` |

4. Run it and give the admin password when it asks:

   ```
   uv run scripts/db_install.py
   ```

   It runs every install file (`00` to `99`), the seed files and the starter prompts, in order, then switches off the
   AI models a deployment cannot call (below). `00_preflight.sql` stops it unless the database is empty, it stops at
   the first file that fails (that file leaves nothing behind), and `99_verify_install.sql` checks the result.

   In a Windows cmd window, paste the password with a right-click: the hidden prompt takes Ctrl+V as a character, and
   the server then answers "password authentication failed".
5. The app logins `gds_web_runtime` and `gds_mcp_runtime` belong to the whole server, so v2's are kept with their
   passwords and there is nothing to do. Only on a server without them would the install make them, with no password;
   then give each one in psql: `ALTER ROLE gds_mcp_runtime PASSWORD '...';`
6. Load users, tenants, the catalog and the connection values with your own pipeline. The web app finds a person by
   email, so each email must match their Databricks sign-in; the MCP server finds them by Microsoft object ID.
7. Set `scripts/db_install.py` back (`git checkout scripts/db_install.py`), so the folder stays clean.

**Check:** the script's last line is `done: database ... on ...`, and your own user is in `security.principal`.

The AI models: a deployment calls only the two Foundry OpenAI models, `gpt-6.2-sol` and `gpt-6-luna`, which are the
Foundry deployment names exactly. The seed also lists Claude on Foundry and two OpenAI API models for testing on your
computer; the install switches those three off, so the Run dialog shows only Sol and Luna.

Later, to load new starter prompts after a prompt change, run `uv run scripts/db_install.py prompts`, or name the
files to run, `uv run scripts/db_install.py 02_agent_provider_model.sql`. Seed files and prompts are safe to run
again; install files are not (they make tables).

## 3. MCP server (App Service)

1. Change the database name in the MCP server's connection: in Key Vault, open the secret behind `GDS_DATABASE_DSN`,
   add a new version with `dbname=` the new database and everything else as it was (login `gds_mcp_runtime`). If the
   App Service setting points at one secret version, point it at the new one. If the setting holds the DSN itself,
   change it there.
2. Leave everything else as v2 set it: Startup Command `startup.sh`, Python 3.14, `SCM_DO_BUILD_DURING_DEPLOYMENT=1`,
   App Service sign-in and its excluded paths, the identity and its storage roles. The settings v3 reads are v2's,
   with the values already on the portal; v2's other `GDS_*` settings can stay, v3 ignores them:

   | Setting | Holds |
   |---|---|
   | `GDS_ENVIRONMENT` | `production` |
   | `GDS_DATABASE_DSN` | the DSN from 3.1 |
   | `GDS_MCP_PUBLIC_URL` | `https://gds-workbench-v1.goamrasedevgdsgblai001.appserviceenvironment.net/mcp` |
   | `GDS_ENTRA_TENANT_ID` | your Entra tenant ID |
   | `GDS_METADATA_SNAPSHOT_STORAGE_ACCOUNT_URL` | `https://<account>.blob.core.windows.net` |
   | `GDS_METADATA_SNAPSHOT_STORAGE_CONTAINER` | the snapshot container |
   | `GDS_METADATA_SNAPSHOT_MANAGED_IDENTITY_CLIENT_ID` | the identity's client ID; empty or not set means the App Service's own identity |

3. Deploy `dist/mcp.zip`, from your own Azure CLI or from Cloud Shell after uploading the zip there. It restarts the
   app, which also reads the new DSN:

   ```
   az webapp deploy --resource-group <group> --name <app> --src-path dist/mcp.zip --type zip --restart true --track-status true
   ```

**Check**, in a browser on the MCP address without `/mcp`:

- `/health/live`: `"status": "live"`, the version from step 1 and `"environment": "production"`.
- `/health/ready`: `"status": "ready"`. A 503 means the server cannot reach the database: check the DSN, the firewall
  and the login's password.
- `/.well-known/oauth-protected-resource`: the same answer as v2 (the MCP address and its `workbench.access` scope).
- `/mcp`: 401, because you are not signed in there.

## 4. Web app (Databricks App)

1. Change the database name in the web app's connection: update the secret behind the App resource `postgres-dsn`
   (in its secret scope, for example `databricks secrets put-secret <scope> <key>`) with `dbname=` the new database
   and everything else as it was (login `gds_web_runtime`).
2. Check that the App still has the resources `foundry-openai-base-url` and `foundry-api-key`, as v2 set them up.
   `app.yaml` (in `dist/web/`) reads those three resources; v2's other resources can stay, v3 ignores them. v3 needs
   no user authorization scopes: it signs people in by the email Databricks sends.
3. Upload the `dist/web/` folder as it is to a workspace folder:

   ```
   databricks workspace import-dir dist/web /Workspace/Users/<you>/gds-workbench-v3-web --overwrite
   ```

4. Deploy the App from that folder, on the App's page with **Deploy**, or:

   ```
   databricks apps deploy <app name> --source-code-path /Workspace/Users/<you>/gds-workbench-v3-web
   ```

   The App installs `requirements.txt` and starts `python app.py`.

**Check:**

- `/health`: `"status": "ok"` and the same version as the MCP server.
- Open the app and see your tenants. "Not signed in" means your email is not an active user in the new database.
- A request that sends its own `X-Forwarded-Email` header must still be signed in as you (Databricks should replace
  the header; the plan's open question).
- A one-table enrichment Run with Luna completes: Foundry is reached.
- A Silver model Run on a small subject area completes: Foundry takes the whole conversation in each call (see "Not
  tried yet").

## 5. Plugin and Atlas Bridge

The plugin and the extension carry the MCP address from `plugin/.mcp.json`, v2's address, so nothing changes in
them. Try them yourself first, then share.

1. Delete v2's plugin folder and unzip `dist/plugin.zip` in its place. Both are called `atlas`, and unzipping over
   v2's folder would leave v2's files in it.
2. In VS Code, run **Chat: Install Plugin from Source** with the `atlas` folder, then **Extensions: Install from
   VSIX** with `dist/bridge.vsix`, which replaces v2's Atlas Bridge (same name, higher version).
3. In a new working folder, say `Start Atlas` in the chat and sign in with Microsoft when asked.
4. Share `dist/plugin.zip`, `dist/bridge.vsix` and `plugin/README.md` (setup for people) in your usual shared place,
   and tell v2 users to do 5.1 to 5.3 that day.

**Check:** `Start Atlas` lists your tenants, and **Atlas: Pull** puts a project's files in your folder.

For every release, raise `version` in `plugin/.claude-plugin/plugin.json` and `bridge/package.json`.

Claude Code adds the same plugin from its `/plugins` panel (`docs/claude-code.md`) and signs in with its own Entra app
registration, `gds-atlas-claude-code`, whose client ID is in `plugin/.mcp.json` (set up Dec 1). To set it up again:

1. A new app registration, this tenant only, with the redirect URI `http://localhost:8765/callback` on the **Public
   client/native (mobile & desktop)** platform. No secret.
2. On the API registration (App Service **Authentication**, the Microsoft provider's app), **Expose an API →
   Authorized client applications**: the new client ID with `workbench.access`.
3. On the App Service, **Authentication → Microsoft → Edit → Allowed client applications**: the new client ID next to
   VS Code's.

## Going back to v2

Deploy v2's MCP zip and web folder again, and put v2's database name back in the two DSN secrets. v2's database was
not touched.

## Not tried yet

- Foundry: v3 has only called the OpenAI API. Nothing is stored at the provider (`store=false`, as in v2): a Silver
  or Gold model Run sends its whole conversation, with the encrypted reasoning, in each call. Microsoft's
  documentation says Foundry supports all of it: the Responses API for both models, a strict JSON schema, and
  `store=false` with encrypted reasoning.
- Profiling and `execute_databricks_sql` on a real workspace. They use the tenant's data lake connection values for
  the environment: `databricks_host_name`, `databricks_http_path` and `databricks_token`. When a parameter is marked
  Key Vault, its value is the name of a setting that holds the secret: add a setting of that name on App Service (a
  Key Vault reference) and, for the web app, an `env` line in `web_app/app.yaml`.
- Storage links from Azure, sign-in from the extension and from Copilot.
- Windows.

## Later

- Storage cleanup, with the extracts (Nov 29, Maaz): v3 saves pulls and pushes under `pull/` and `push/`, which v2's
  rule that deletes old snapshots does not cover (it covers `metadata/` and `project/`). Add the two prefixes then.
