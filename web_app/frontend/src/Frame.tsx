// The frame of every page, as the Atlas prototype draws it (Nov 22) with v2's stylesheet and the Atlas layer: the top
// bar, the sidebar, and for a project its header (name, version, the tenant lock) and the ribbon of steps. Also the
// tenant lock panel, the person's menu and the page for choosing a tenant. The markup and class names are the
// prototype's, so the stylesheets draw them.

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Ctx } from "./App";
import { api, DEMO_USERS, demoUser, IS_LOCAL, setDemoUser } from "./api";
import type { Lock, Role, RunSummary, Tenant, User } from "./api";
import { Icon, LOGO, MARKS } from "./icons";
import { STEPS } from "./StepPage";

const ROLE_NAME: Record<Role, string> = { viewer: "Viewer", developer: "Developer", tenant_admin: "Tenant Admin" };
const roleName = (user: User, tenant: Tenant) => (user.is_super_admin ? "Super Admin" : ROLE_NAME[tenant.role]);
const initials = (name: string) => name.split(" ").map((w) => w[0]).filter((c) => /[A-Za-z]/.test(c)).slice(0, 2).join("");
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export function Topbar({ ctx, menuOpen, onMenu }: { ctx: Ctx; menuOpen: boolean; onMenu: () => void }) {
  const p = ctx.inProject ? ctx.project : null;
  return (
    <header className="topbar">
      <div className="brand is-compact" aria-label="Atlas">
        {LOGO}
        <strong>ATLAS</strong>
      </div>
      <dl className="tenant-context" aria-label="Current workspace">
        <div className="tenant-context-item">
          <dt>Tenant</dt>
          <dd><strong className="tenant-context-name">{ctx.tenant.tenant_name}</strong></dd>
        </div>
        {p && (
          <div className="tenant-context-item project-context">
            <dt>Project</dt>
            <dd>
              <strong className="project-context-name">{p.project_name}</strong>
              <span className="tenant-code-badge">v{p.project_version}</span>
            </dd>
          </div>
        )}
      </dl>
      <div className="topbar-actions">
        <a href="#/entry" className="button button-secondary switch-tenant">Switch Tenant</a>
        <span className="role-badge">{roleName(ctx.user, ctx.tenant)}</span>
        <button className="avatar atlas-avatar" type="button" aria-label="Your menu" aria-expanded={menuOpen} onClick={onMenu}>
          {initials(ctx.user.display_name)}
        </button>
      </div>
    </header>
  );
}

const NAV = [
  ["home", "Home", "Home", "home"],
  ["metadata", "Metadata", "Metadata", "metadata"],
  ["projects", "Projects", "Projects", "projects"],
  ["change-sets", "Change Sets", "Changes", "changes"],
  ["prompts", "Prompts", "Prompts", "prompts"],
  ["access", "Tenant Access", "Access", "access"],
] as const;

export function Sidebar({ ctx, page, collapsed, onToggle }: { ctx: Ctx; page: string; collapsed: boolean; onToggle: () => void }) {
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    api<unknown[]>("GET", `/api/tenants/${ctx.tenant.tenant_id}/change-sets?status=draft`).then((l) => setWaiting(l.length)).catch(ctx.showError);
  }, [ctx.tenant.tenant_id, page, ctx.project?.project_version]);
  return (
    <aside className="sidebar" aria-label="Workspace navigation" data-collapsed={collapsed}>
      <div className="sidebar-header">
        <button className="sidebar-toggle" type="button" aria-expanded={!collapsed} onClick={onToggle}>
          <Icon name="collapse" />
          <span>Hide</span>
        </button>
      </div>
      <nav id="workspace-navigation-links">
        {NAV.filter(([key]) => key !== "access" || ctx.tenant.permissions.includes("MANAGE_TENANT")).map(([key, label, short, icon]) => (
          <a key={key} aria-label={label} data-short-label={short} title={label} href={`#/${key}`}
             className={`nav-item${page === key || page === key.replace(/s$/, "") ? " is-active active" : ""}`}>
            <Icon name={icon} />
            <span className="nav-item-label">{label}</span>
            {key === "change-sets" && waiting > 0 && <span className="atlas-nav-count" title={`${waiting} drafts waiting for review`}>{waiting}</span>}
          </a>
        ))}
      </nav>
      {ctx.project && (
        <div className="open-project">
          <small>Open Project</small>
          <strong>{ctx.project.project_name}</strong>
          <a href="#/overview" className={ctx.inProject ? "active" : ""}>Project overview →</a>
        </div>
      )}
    </aside>
  );
}

// The ribbon: the project's pages, then one per step. A step's circle shows how its newest Run ended.
export type StepState = "complete" | "waiting" | "running" | "failed" | "stopped" | "none" | "neutral";
export const STATE_WORD: Record<StepState, string> = {
  complete: "Completed", waiting: "Draft waiting", running: "Running", failed: "Failed", stopped: "Stopped", none: "Not run", neutral: "",
};
const CIRCLE: Record<StepState, string> = {
  complete: "complete", waiting: "waiting", running: "running", failed: "failed", stopped: "failed", none: "neutral", neutral: "neutral",
};
const RIBBON: [string, string, boolean?][] = [
  ["overview", "Overview"], ["settings", "Settings"], ["scope", "Scope"], ["context", "Context", true],
  ...Object.entries(STEPS).map(([key, s]): [string, string, boolean] =>
    [`step/${key}`, s.title, ["relationships", "gold"].includes(key)]),
];

export function workflowsOf(key: string) {
  const step = STEPS[key.replace("step/", "")];
  return (step?.actions ?? []).flatMap((a) =>
    a.workflow.includes("{layer}") ? ["operational", "dimensional"].map((l) => a.workflow.replace("{layer}", l)) : [a.workflow]);
}

export function stateOf(run: RunSummary | undefined): StepState {
  if (!run) return "none";
  if (run.run_status === "running") return "running";
  if (run.project_change_set_status === "draft") return "waiting";
  return run.run_status === "completed" ? "complete" : run.run_status;
}

export function ProjectHeader({ ctx, current, onLock }: { ctx: Ctx; current: string; onLock: () => void }) {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [seen, setSeen] = useState(0);
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => {
    api<RunSummary[]>("GET", `/api/projects/${ctx.projectId}/runs?limit=500`).then(setRuns).catch(ctx.showError);
  }, [ctx.projectId, ctx.project?.project_version, current, seen]);
  const p = ctx.project;
  if (!p) return null;
  const going = runs.find((r) => r.run_status === "running");
  return (
    <>
      <header className="project-identity">
        <div className="project-identity-main">
          <span className="project-identity-symbol"><Icon name="projects" /></span>
          <div>
            <strong className="project-identity-name">{p.project_name}</strong>
            <p>{p.project_description}</p>
          </div>
        </div>
        <div className="project-identity-status">
          {going && (
            <a className="atlas-run-pill" href={`#/run/${going.run_id}`}>
              <span className="atlas-pulse" aria-hidden="true" />
              Run {going.run_id} · {going.project_workflow}
            </a>
          )}
          {p.is_locked && <span>Project locked</span>}
          <span>Version {p.project_version}</span>
          <LockControl ctx={ctx} onClick={onLock} />
          <button className="project-status-refresh" type="button" aria-label="Refresh step status" title="Refresh step status"
                  onClick={() => { setSeen((n) => n + 1); ctx.refresh(); }}>
            <Icon name="refresh" />
          </button>
        </div>
      </header>
      <div className="project-navigation">
        <button className="project-navigation-scroll" type="button" aria-label="Scroll steps left"
                onClick={() => tabs.current?.scrollBy({ left: -320, behavior: "smooth" })}>
          <Icon name="left" />
        </button>
        <nav aria-label="Project steps" className="project-tabs" ref={tabs}>
          {RIBBON.map(([key, label, groupEnd]) => {
            const workflows = workflowsOf(key);
            const state = workflows.length ? stateOf(runs.find((r) => workflows.includes(r.project_workflow))) : "neutral";
            const on = current === key;
            return (
              <a key={key} aria-label={label} href={`#/${key}`} aria-current={on ? "page" : undefined}
                 className={`project-tab${on ? " is-active active" : ""}${groupEnd ? " is-group-end" : ""}`}>
                <span className={`project-stage-circle is-${CIRCLE[state]}`} aria-hidden="true">
                  {CIRCLE[state] in MARKS && MARKS[CIRCLE[state] as keyof typeof MARKS]}
                </span>
                <span className="project-stage-label">{label}</span>
                <span className={`project-stage-status is-${CIRCLE[state]}`}>{STATE_WORD[state]}</span>
              </a>
            );
          })}
        </nav>
        <button className="project-navigation-scroll" type="button" aria-label="Scroll steps right"
                onClick={() => tabs.current?.scrollBy({ left: 320, behavior: "smooth" })}>
          <Icon name="right" />
        </button>
      </div>
    </>
  );
}

function LockControl({ ctx, onClick }: { ctx: Ctx; onClick: () => void }) {
  const lock = ctx.lock;
  const mine = lock?.locked_by_principal_id === ctx.user.principal_id;
  const label = mine ? "Tenant lock held by you" : lock ? `Tenant lock held by ${lock.locked_by_display_name.split(" ")[0]}` : "Tenant lock is free";
  return (
    <button type="button" className={`project-lock project-lock-control ${mine ? "is-held" : lock ? "is-other" : "is-free"}`}
            aria-haspopup="dialog" onClick={onClick}>
      <Icon name={lock ? "lock" : "unlock"} />
      {label}
      <span aria-hidden="true">⌄</span>
    </button>
  );
}

// The tenant lock panel: take it, start your time over, release your own, or end someone else's (ACCESS-003).
export function LockDialog({ ctx, onLock, onClose }: { ctx: Ctx; onLock: (lock: Lock | null) => void; onClose: () => void }) {
  return (
    <div className="dialog-scrim" role="presentation" onClick={onClose}>
      <div className="tenant-lock-dialog" role="dialog" aria-modal="true" aria-label="Manage Tenant Lock" onClick={(e) => e.stopPropagation()}>
        <button className="panel-close" type="button" aria-label="Close Tenant Lock" onClick={onClose}>×</button>
        <LockFocus ctx={ctx} onLock={onLock} />
      </div>
    </div>
  );
}

/** The tenant lock: who holds it, until when and why, and the actions this person may take. Home shows it too. */
export function LockFocus({ ctx, onLock }: { ctx: Ctx; onLock: (lock: Lock | null) => void }) {
  const [confirm, setConfirm] = useState(false);
  const lock = ctx.lock;
  const mine = lock?.locked_by_principal_id === ctx.user.principal_id;
  const canChange = ctx.tenant.permissions.includes("CHANGE");
  const path = `/api/tenants/${ctx.tenant.tenant_id}/lock`;
  const done = (next: Lock | null) => { setConfirm(false); onLock(next); };

  function take(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    api<{ lock: Lock }>("POST", path, { minutes: Number(form.get("minutes")), purpose: form.get("purpose") || null })
      .then((r) => done(r.lock)).catch(ctx.showError);
  }
  const release = () => api("DELETE", path).then(() => done(null)).catch(ctx.showError);
  const override = () => api("POST", `${path}/override`).then(() => done(null)).catch(ctx.showError);

  const confirmBox = (title: string, text: string, label: string, act: () => void) => (
    <div className="tenant-lock-release-confirmation" role="group">
      <p><strong>{title}</strong><span> {text}</span></p>
      <div>
        <button className="button button-secondary" type="button" onClick={() => setConfirm(false)}>Cancel</button>
        <button className="button tenant-lock-destructive-button" type="button" onClick={act}>{label}</button>
      </div>
    </div>
  );

  let actions;
  if (!canChange) {
    actions = <p>No Tenant Lock action is available. A Viewer can see who holds the lock, not take it.</p>;
  } else if (!lock || mine) {
    actions = (
      <>
        <form className={`tenant-lock-form ${mine ? "tenant-lock-renew-form" : "tenant-lock-acquire-form"}`} onSubmit={take}>
          <label className={mine ? "tenant-lock-renew-field" : "tenant-lock-duration-field"}>
            <span>{mine ? "Extend duration (minutes)" : "Duration (minutes)"}</span>
            <input name="minutes" type="number" min="1" max="240" step="1" required defaultValue={mine ? 60 : 120} />
          </label>
          {!mine && (
            <label className="tenant-lock-purpose-field">
              <span>Purpose (optional)</span>
              <input name="purpose" type="text" maxLength={500} placeholder="What you are working on" />
            </label>
          )}
          <small className={mine ? "tenant-lock-renew-help" : "tenant-lock-acquire-help"}>1–240 minutes{mine ? " from now" : ""}.</small>
          <button className="button button-primary" type="submit">{mine ? "Extend Tenant Lock" : "Acquire Tenant Lock"}</button>
        </form>
        {mine && (
          <div className="tenant-lock-release-action">
            {confirm
              ? confirmBox("Release your Tenant Lock?", "Changes will need the lock to be taken again.", "Confirm release", release)
              : <button className="button button-secondary" type="button" onClick={() => setConfirm(true)}>Release Tenant Lock</button>}
          </div>
        )}
      </>
    );
  } else {
    const owner = lock.locked_by_display_name;
    actions = (
      <div className="tenant-lock-override-action">
        <div className="tenant-lock-override-warning" role="note">
          <strong>Override {owner}’s Tenant Lock?</strong>
          <span>This ends their lock now. It does not hand the lock to you: take it as a separate step.</span>
        </div>
        {confirm
          ? confirmBox(`End ${owner}’s lock now?`, "Their next change will tell them to take the lock first.", "Confirm override", override)
          : <button className="button tenant-lock-destructive-button" type="button" onClick={() => setConfirm(true)}>Override Tenant Lock</button>}
      </div>
    );
  }

  return (
        <section className="tenant-lock-focus" aria-labelledby="tenant-lock-heading">
          <header className="lock-heading">
            <div>
              <h1 id="tenant-lock-heading">Tenant Lock</h1>
              <p>{ctx.tenant.tenant_name}</p>
            </div>
            <span className={`lock-status ${lock ? "is-locked" : "is-open"}`}>
              {!lock ? "Tenant is unlocked" : mine ? "Locked by you" : `Locked by ${lock.locked_by_display_name}`}
            </span>
          </header>
          <div className="lock-details">
            <div className="lock-owner">
              <span className="avatar is-large">{lock ? initials(lock.locked_by_display_name) : ctx.tenant.tenant_code.slice(0, 2)}</span>
              <span>
                <span className="detail-label">Current owner</span>
                <strong>{lock ? lock.locked_by_display_name : "No current owner"}</strong>
                <span>{lock ? "Changes are open to the owner only" : "Available to acquire"}</span>
              </span>
            </div>
            {lock && (
              <>
                <span className="lock-detail"><span className="detail-label">Expires</span><strong>{time(lock.expires_time)}</strong></span>
                <span className="lock-detail"><span className="detail-label">Purpose</span><strong>{lock.purpose || "—"}</strong></span>
              </>
            )}
          </div>
          <div className="lock-actions">{actions}</div>
        </section>
  );
}

// The person's menu. Locally, with no sign-in, it is also where you pick which demo person you are.
export function UserMenu({ ctx }: { ctx: Ctx }) {
  return (
    <div className="atlas-menu" role="dialog" aria-label="Your menu" onClick={(e) => e.stopPropagation()}>
      <div className="atlas-menu-who">
        <span className="avatar">{initials(ctx.user.display_name)}</span>
        <div>
          <strong>{ctx.user.display_name}</strong>
          <span>{roleName(ctx.user, ctx.tenant)} · {ctx.user.email}</span>
        </div>
      </div>
      <a className="atlas-menu-item" href="#/entry">Switch Tenant</a>
      {IS_LOCAL && (
        <div className="atlas-menu-proto">
          <small>On this computer only</small>
          <p>There is no sign-in locally. Pick the demo person you are.</p>
          <label className="atlas-field">
            <span>You are</span>
            <select value={demoUser()} onChange={(e) => { setDemoUser(e.target.value); window.location.reload(); }}>
              {DEMO_USERS.map((u) => <option key={u.email} value={u.email}>{u.label}</option>)}
            </select>
          </label>
        </div>
      )}
    </div>
  );
}

// Choose a Tenant: the tenants you can open and your role in each, with v2's search by name or code, in a box that
// scrolls when there are many (Nov 29, Maaz). Data lake tenants are left off (Nov 21, Maaz).
export function EntryPage({ user, tenants, current, onEnter }: { user: User; tenants: Tenant[]; current: number | null; onEnter: (id: number) => void }) {
  const all = tenants.filter((t) => !t.is_data_lake);
  const [search, setSearch] = useState("");
  const [picked, setPick] = useState(all.find((t) => t.tenant_id === current) ?? all[0]);
  const term = search.trim().toLowerCase();
  const list = all.filter((t) => `${t.tenant_name} ${t.tenant_code}`.toLowerCase().includes(term));
  const pick = list.includes(picked) ? picked : list[0];
  return (
    <div className="entry-shell">
      <header className="entry-topbar">
        <div className="brand" aria-label="Atlas">{LOGO}<strong>ATLAS</strong></div>
        <div className="signed-in">
          <div className="signed-in-identity">
            <span>Signed in as</span>
            <strong>{user.display_name}</strong>
            <span className="signed-in-email">{user.email}</span>
          </div>
        </div>
      </header>
      <main className="tenant-entry">
        <section className="tenant-entry-heading">
          <p className="eyebrow">Available workspaces</p>
          <h1>Choose a Tenant</h1>
        </section>
        <div className="tenant-search-row">
          <label className="search-field">
            <Icon name="search" />
            <input type="search" aria-label="Search Tenants" placeholder="Search Tenants by name or code" value={search}
                   autoComplete="off" onChange={(e) => setSearch(e.target.value)} />
          </label>
          <span className="result-count">{list.length} available</span>
        </div>
        {list.length === 0 ? <div className="empty-state">No Tenants match this search.</div> : (
        <section className="tenant-grid tenant-grid-box" aria-label="Available Tenants">
          {list.map((t) => (
            <button key={t.tenant_id} className="tenant-card" type="button" aria-pressed={t === pick} onClick={() => setPick(t)}>
              <span className="tenant-code-mark">{t.tenant_code.slice(0, 2)}</span>
              <span className="tenant-card-copy">
                <span className="tenant-name-line"><strong>{t.tenant_name}</strong></span>
                <span className="tenant-visibility">{t.tenant_visibility === "global" ? "Global" : "Private"}</span>
                <span className="tenant-card-meta">{roleName(user, t)}</span>
              </span>
              <span className="tenant-card-indicator" aria-hidden="true">{t === pick ? "✓" : "→"}</span>
            </button>
          ))}
        </section>
        )}
        {pick && (
          <footer className="tenant-entry-footer">
            <div><strong>{pick.tenant_name}</strong><span>{roleName(user, pick)}</span></div>
            <button className="button button-primary button-enter" type="button" onClick={() => onEnter(pick.tenant_id)}>
              Enter ATLAS<span aria-hidden="true">→</span>
            </button>
          </footer>
        )}
      </main>
    </div>
  );
}
