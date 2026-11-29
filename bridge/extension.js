// The Atlas Bridge (design/vscode/plugin.md): Pull, Push and Open Local Workbench, for a person working by hand.
// It signs in through VS Code, calls the same MCP tools as the AI, and leaves moving and showing the files to the
// helper script that comes with it (atlas.py, the same file as in the plugin). Plain JavaScript, no packages.

const vscode = require("vscode");
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");

const views = new Map(); // snapshot folder -> its running Local Workbench {child, address}

const setting = (name) => vscode.workspace.getConfiguration("atlas").get(name);
const python = () => setting("python") || (process.platform === "win32" ? "python" : "python3");
const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null);
const folderName = (name) => name.replace(/[\\/:*?"<>|]/g, "_");

function mcpUrl() {
  return setting("mcpUrl") || readJson(path.join(__dirname, "mcp.json")).mcpServers.atlas.url;
}

// A local server (http://) needs no sign-in. Otherwise VS Code's Microsoft sign-in, for the scope and Entra tenant
// the server names at /.well-known/oauth-protected-resource, as v2's extension did.
async function bearer(url) {
  if (new URL(url).protocol === "http:") return {};
  const resource = await (await fetch(new URL("/.well-known/oauth-protected-resource", url))).json();
  const tenant = new URL(resource.authorization_servers[0]).pathname.split("/")[1];
  const session = await vscode.authentication.getSession(
    "microsoft", [resource.scopes_supported[0], `VSCODE_TENANT:${tenant}`], { createIfNone: true });
  return { Authorization: `Bearer ${session.accessToken}` };
}

async function tool(name, args) {
  const url = mcpUrl();
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(await bearer(url)) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  if (!response.ok) throw new Error(`Atlas answered ${response.status} ${response.statusText} at ${url}`);
  const { result, error } = await response.json();
  if (error) throw new Error(error.message);
  const text = result.content[0].text;
  if (result.isError) throw new Error(text.replace(/^Error executing tool \w+: /, ""));
  return result.structuredContent?.result ?? JSON.parse(text);
}

function helper(...args) {
  return new Promise((resolve, reject) => childProcess.execFile(
    python(), [path.join(__dirname, "atlas.py"), ...args], { maxBuffer: 1 << 20 },
    (error, stdout, stderr) => (error ? reject(new Error((stderr || error.message).trim())) : resolve(stdout.trim()))));
}

async function pick(title, items) {
  return (await vscode.window.showQuickPick(items, { title: `Atlas: Pull: ${title}` }))?.label;
}

// The snapshot folder to work on: the one holding the open file, the only one in the working folder, or a pick.
async function snapshotFolder() {
  const roots = (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
  const open = vscode.window.activeTextEditor?.document.uri.fsPath;
  for (let dir = open && path.dirname(open); dir && roots.some((r) => dir.startsWith(r)); dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, "gds.json"))) return dir;
    if (dir === path.dirname(dir)) break;
  }
  const found = roots.flatMap((root) => fs.readdirSync(root).map((name) => path.join(root, name)))
    .filter((dir) => fs.existsSync(path.join(dir, "gds.json")));
  if (found.length < 2) {
    if (!found.length) throw new Error("There is no snapshot folder in the working folder yet. Run Atlas: Pull first.");
    return found[0];
  }
  return (await vscode.window.showQuickPick(found.map((dir) => ({ label: path.basename(dir), dir }))))?.dir;
}

async function pull(choice = {}) {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!root) throw new Error("Open your working folder first.");
  const kind = choice.kind || (await vscode.window.showQuickPick(
    [{ label: "Project", kind: "project" }, { label: "Metadata", description: "the tenant's catalog", kind: "metadata" }],
    { title: "Atlas: Pull" }))?.kind;
  const tenant = kind && (choice.tenant_code || await pick("Tenant", (await tool("list_tenants", {})).tenants
    .map((t) => ({ label: t.tenant_code, description: t.tenant_name }))));
  const project = kind === "project" && tenant && (choice.project_name || await pick("Project",
    (await tool("list_projects", { tenant_code: tenant })).projects.map((p) => ({ label: p.project_name }))));
  if (!tenant || (kind === "project" && !project)) return;
  const folder = path.join(root, folderName(`${tenant}-${kind === "project" ? project : "metadata"}`));
  if (!choice.kind && fs.existsSync(path.join(folder, "gds.json")) && await vscode.window.showWarningMessage(
    `Replace ${path.basename(folder)} with a fresh pull? Changes in it that are not pushed are lost.`,
    { modal: true }, "Replace") !== "Replace") return;
  const snapshot = await tool("create_snapshot", { kind, tenant_code: tenant, ...(project ? { project_name: project } : {}) });
  vscode.window.showInformationMessage(await helper("pull", snapshot.download_link, folder));
  return folder;
}

// Push into the folder's change set (the one problems.json names, while it takes uploads), or a new one; load it,
// check it, and save the check as problems.json. A load that stops is saved there too, as the one problem.
async function push(choice = {}) {
  const folder = choice.folder || await snapshotFolder();
  if (!folder) return;
  const meta = readJson(path.join(folder, "gds.json"));
  const kind = meta.kind, owner = { tenant_code: meta.tenant_code, ...(kind === "project" ? { project_name: meta.project_name } : {}) };
  const lock = await tool("check_tenant_lock", { tenant_code: meta.tenant_code });
  if (lock.is_locked && !lock.is_yours) {
    throw new Error(`${meta.tenant_code} is locked by ${lock.locked_by_display_name} until ${lock.tenant_lock_expires_time}.`);
  }
  if (!lock.is_locked) {
    if (await vscode.window.showInformationMessage(`Pushing needs the tenant lock on ${meta.tenant_code}. Take it for 60 minutes?`,
      { modal: true }, "Take the lock") !== "Take the lock") return;
    await tool("acquire_tenant_lock", { tenant_code: meta.tenant_code, tenant_lock_purpose: "Push from VS Code" });
  }
  const id = readJson(path.join(folder, "problems.json"))?.[`${kind}_change_set_id`];
  let upload = id && await tool("start_change_set_upload", { kind, change_set_id: id }).catch(() => null);
  if (!upload) {
    const title = choice.title || await vscode.window.showInputBox({ title: "Atlas: Push", prompt: "What does this change do?" });
    if (!title) return;
    upload = await tool("start_change_set", { kind, ...owner, title });
  }
  const changeSetId = upload[`${kind}_change_set_id`];
  await helper("push", upload.upload_link, folder);
  let answer, said;
  try {
    const loaded = await tool("load_upload_into_change_set", { kind, change_set_id: changeSetId, upload_number: upload.upload_number });
    answer = await tool("validate_change_set", { kind, change_set_id: changeSetId });
    const total = (what) => Object.values(loaded.counts).reduce((n, c) => n + c[what], 0);
    said = `${total("added")} added, ${total("changed")} changed, ${total("switched_off")} switched off`;
  } catch (error) {
    const at = error.message.match(/^(\S+) line (\d+)/);
    answer = { kind, [`${kind}_change_set_id`]: changeSetId, can_apply: false, problems: [{
      rule_id: error.message.match(/^[A-Z]+(-[A-Z]+)*-\d+/)?.[0] ?? null, level: "blocks_apply", message: error.message,
      part: null, record: null, row_key: null, file: at?.[1] ?? null, line: at ? Number(at[2]) : null }] };
    said = "the load stopped";
  }
  fs.writeFileSync(path.join(folder, "problems.json"), JSON.stringify(answer, null, 1) + "\n");
  const problems = answer.problems.length;
  vscode.window.showInformationMessage(`Change set ${changeSetId}: ${said}; ${problems ? `${problems} problems` : "no problems"}${
    answer.can_apply ? ", ready to review and apply in the web app." : "."}`, "Open Local Workbench")
    .then((button) => button && openWorkbench({ folder }));
  return answer;
}

// The helper's `view` for the folder, started once and kept while VS Code runs; opened in the browser.
async function openWorkbench(choice = {}) {
  const folder = choice.folder || await snapshotFolder();
  if (!folder) return;
  if (!views.has(folder)) {
    const child = childProcess.spawn(python(), [path.join(__dirname, "atlas.py"), "view", folder, "--no-open"]);
    const address = await new Promise((resolve, reject) => {
      child.stdout.on("data", (data) => { const found = String(data).match(/http:\/\/127\.0\.0\.1:\d+\//); if (found) resolve(found[0]); });
      child.on("error", reject);
      child.on("exit", () => { views.delete(folder); reject(new Error("The Local Workbench stopped. Is Python 3.9 or later installed?")); });
    });
    views.set(folder, { child, address });
  }
  const { address } = views.get(folder);
  if (choice.open !== false) await vscode.env.openExternal(vscode.Uri.parse(address));
  return address;
}

function activate(context) {
  const command = (name, run) => vscode.commands.registerCommand(name, async (choice) => {
    try {
      return await run(choice);
    } catch (error) {
      vscode.window.showErrorMessage(`Atlas: ${error.message}`);
    }
  });
  context.subscriptions.push(command("atlas.pull", pull), command("atlas.push", push),
    command("atlas.openWorkbench", openWorkbench));
}

function deactivate() {
  for (const { child } of views.values()) child.kill();
}

module.exports = { activate, deactivate };
