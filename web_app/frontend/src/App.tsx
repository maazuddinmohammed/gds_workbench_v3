// The web app: which tenant and project are open, and which page shows. The frame (the sidebar with the project's path,
// and the path bar) is the Atlas prototype's (Frame.tsx). Pages are picked by the address after # (for example
// #/step/enrichment), so the browser's back button works; #/project/12 opens a project. All rules are checked by the
// backend; the pages only show what it answers.

import { useEffect, useState } from "react";
import { api, ApiError } from "./api";
import type { Kind, Lock, Project, ProjectDetail, RunSummary, Tenant, User } from "./api";
import { crumbsOf, PathBar, setTheme, Side, StartPage } from "./Frame";
import { HomePage } from "./HomePage";
import { TenantAccessPage } from "./TenantAccessPage";
import { MetadataPage } from "./MetadataPage";
import { OverviewPage, ProjectsPage, RunPage } from "./Pages";
import { ChangeSetsPage, DraftDialog, ReviewPage } from "./Review";
import { ContextPage } from "./ContextPage";
import { PromptPage, PromptsPage } from "./PromptsPage";
import { ScopePage } from "./ScopePage";
import { SettingsPage } from "./SettingsPage";
import { STEPS, StepPage } from "./StepPage";

export type Ctx = {
  user: User;
  tenant: Tenant;
  project: ProjectDetail | null;
  projectId: number | null;
  inProject: boolean;
  lock: Lock | null;
  runs: RunSummary[]; // the open project's Runs, newest first
  setLock: (lock: Lock | null) => void; // after a lock action, so every page sees it
  canChange: boolean;
  go: (hash: string) => void;
  openDraft: (changeSetId: number, kind?: Kind) => void; // the pop-up to Apply, Reject or show a draft's details
  refresh: () => void; // read the project again, after an Apply
  showError: (e: unknown) => void;
  tell: (text: string) => void; // a short note on what an action did; it goes after a few seconds
};

setTheme(localStorage.getItem("atlas-theme") ?? "navy"); // Navy until another is picked
const MOVED = ["home", "metadata", "projects", "access", "change-sets", "change-set", "prompts", "prompt", "overview", "settings", "scope", "context", "run",
  "step/profiling", "step/enrichment", "step/relationships", "step/subject-areas", "step/op-model", "step/dim-model", "step/op-mapping", "step/dim-mapping",
  "step/op-code", "step/dim-code", "step/op-validation", "step/dim-validation"]; // pages already in the prototype's design draw their own page; the rest keep v2's frame until moved

function useHash() {
  const [hash, setHash] = useState(window.location.hash || "#/home");
  useEffect(() => {
    const changed = () => setHash(window.location.hash || "#/home");
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  return hash.slice(2).split("/");
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [tenantId, setTenantId] = useState<number | null>(Number(localStorage.getItem("gds.tenant")) || null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState<number | null>(Number(localStorage.getItem("gds.project")) || null);
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [saved, setSaved] = useState(0);
  const [lock, setLock] = useState<Lock | null>(null);
  const [runs, setRuns] = useState<RunSummary[]>([]); // the open project's Runs, newest first: the path's dots and a Run going
  const [drawer, setDrawer] = useState(false); // on a phone, the sidebar slides in over the page
  const [toast, setToast] = useState<{ text: string; stop: boolean } | null>(null);
  const [draft, setDraft] = useState<{ changeSetId: number; kind: Kind } | null>(null);
  const [drafts, setDrafts] = useState(0); // the page is read afresh as a pop-up opens and closes, as leaving it for the review page did
  const [page, ...args] = useHash();

  function showError(e: unknown) {
    setToast({ text: e instanceof ApiError || e instanceof Error ? e.message : String(e), stop: true });
  }

  function tell(text: string) {
    const shown = { text, stop: false };
    setToast(shown);
    setTimeout(() => setToast((t) => (t === shown ? null : t)), 8000);
  }

  useEffect(() => {
    api<{ user: User; tenants: Tenant[] }>("GET", "/api/me")
      .then((me) => {
        setUser(me.user);
        setTenants(me.tenants);
        setTenantId((now) => (me.tenants.some((t) => t.tenant_id === now) ? now : (me.tenants[0]?.tenant_id ?? null)));
      })
      .catch(showError);
  }, [saved]); // after a change too, as Tenant Access may lock the catalog

  useEffect(() => {
    if (tenantId === null) return;
    localStorage.setItem("gds.tenant", String(tenantId));
    api<Project[]>("GET", `/api/tenants/${tenantId}/projects`)
      .then((list) => {
        setProjects(list);
        setProjectId((now) => (list.some((p) => p.project_id === now) ? now : (list[0]?.project_id ?? null)));
      })
      .catch(showError);
    api<{ lock: Lock | null }>("GET", `/api/tenants/${tenantId}/lock`).then((r) => setLock(r.lock)).catch(showError);
  }, [tenantId, saved]); // after an Apply too, as it may rename a project

  useEffect(() => {
    if (projectId === null) return setProject(null);
    localStorage.setItem("gds.project", String(projectId));
    let current = true; // an answer for a project no longer open is dropped
    api<ProjectDetail>("GET", `/api/projects/${projectId}`).then((p) => current && setProject(p)).catch(showError);
    return () => { current = false; };
  }, [projectId, saved, page]); // read again on every page, so the version is current after others' changes

  useEffect(() => {
    if (projectId === null) return setRuns([]);
    api<RunSummary[]>("GET", `/api/projects/${projectId}/runs?limit=500`).then(setRuns).catch(showError);
  }, [projectId, saved, page, args.join("/")]); // read again on every page, as on the project

  useEffect(() => setDrawer(false), [page, args.join("/")]); // a new page closes the sidebar on a phone

  useEffect(() => { // a project's link opens it, then its overview
    if (page === "project") { setProjectId(Number(args[0])); window.location.replace("#/overview"); }
  }, [page, args[0]]);

  const tenant = tenants.find((t) => t.tenant_id === tenantId);
  if (!user || !tenant) return <div className="toasts"><div className="toast">{toast?.text ?? "Loading…"}</div></div>;
  if (page === "entry")
    return <StartPage user={user} tenants={tenants} onEnter={(id) => { setTenantId(id); window.location.hash = "#/home"; }} />;
  const inProject = !["home", "metadata", "access", "projects", "change-sets", "change-set", "prompts", "prompt"].includes(page);
  const ctx: Ctx = {
    user,
    tenant,
    project,
    projectId,
    inProject,
    lock,
    runs,
    setLock,
    canChange: tenant.permissions.includes("CHANGE"),
    go: (hash) => (window.location.hash = hash),
    openDraft: (changeSetId, kind = "project") => { setDraft({ changeSetId, kind }); setDrafts((n) => n + 1); },
    refresh: () => setSaved((n) => n + 1),
    showError,
    tell,
  };
  const current = page === "step" ? `step/${args[0]}` : page;
  const pages = (
    <>
      {page === "home" && <HomePage ctx={ctx} projects={projects} />}
      {page === "metadata" && <MetadataPage ctx={ctx} args={args} />}
      {page === "access" && <TenantAccessPage ctx={ctx} projects={projects} />}
      {page === "projects" && <ProjectsPage ctx={ctx} projects={projects} creating={args[0] === "new"} onOpen={setProjectId} />}
      {page === "change-sets" && <ChangeSetsPage ctx={ctx} open={args[0]} />}
      {page === "change-set" && <ReviewPage ctx={ctx} changeSetId={Number(args.at(-1))} kind={args.length > 1 ? "metadata" : "project"} />}
      {page === "prompts" && <PromptsPage ctx={ctx} />}
      {page === "prompt" && <PromptPage key={args[0]} ctx={ctx} promptId={Number(args[0])} />}
      {inProject && projectId === null && <p className="muted">This tenant has no projects.</p>}
      {inProject && projectId !== null && (
        <>
          {page === "overview" && <OverviewPage ctx={ctx} />}
          {page === "settings" && <SettingsPage ctx={ctx} />}
          {page === "scope" && <ScopePage ctx={ctx} />}
          {page === "context" && <ContextPage ctx={ctx} group={args[0] && decodeURIComponent(args[0])} />}
          {page === "run" && <RunPage ctx={ctx} runId={Number(args[0])} />}
          {page === "step" && STEPS[args[0]] && <StepPage key={args[0]} ctx={ctx} stepKey={args[0]} detail={args[1] && decodeURIComponent(args[1])} />}
        </>
      )}
    </>
  );

  return (
    <div className="frame">
      <Side ctx={ctx} page={page} current={current} projects={projects} runs={runs} drawer={drawer} />
      {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
      <main className="panel fpanel">
        <PathBar ctx={ctx} crumbs={crumbsOf(ctx, page, args)} runs={runs} home={page === "home"} onMenu={() => setDrawer(!drawer)} />
        <div key={drafts} className={MOVED.includes(current) ? undefined : inProject ? "project-workspace" : "workspace"}>
          {pages}
        </div>
      </main>
      {draft && <DraftDialog ctx={ctx} {...draft} onClose={() => { setDraft(null); setDrafts((n) => n + 1); }} />}
      <div className="toasts" aria-live="polite">
        {toast && <div className={`toast${toast.stop ? " stop" : ""}`} role="status" onClick={() => setToast(null)}>{toast.text}</div>}
      </div>
    </div>
  );
}
