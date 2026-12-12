// The frame of every page inside a tenant, as the prototype draws it (Dec 5, Maaz: the prototype becomes the app): the
// sidebar on the frame (the tenant's pages and projects, or inside a project its path of steps, each with a dot for how
// its newest Run ended, or with no Run whether it has saved rows), and on the panel the path bar (where you are, the
// tenant lock, a Run going). The sidebar can be dragged wider or narrower and folds to icons; the theme switch sits at
// its foot. Also the tenant lock with its actions (Home shows it) and the start page, where you choose a tenant.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import type { Ctx } from "./App";
import { api, DEMO_USERS, demoUser, IS_LOCAL, setDemoUser } from "./api";
import type { Lock, Project, Role, RunSummary, Tenant, User } from "./api";
import { Icon, LOGO } from "./icons";
import type { IconName } from "./icons";
import { STEPS } from "./StepPage";
import { useMinute } from "./ui";

const ROLE_NAME: Record<Role, string> = { viewer: "Viewer", developer: "Developer", tenant_admin: "Tenant Admin" };
const roleName = (user: User, tenant: Tenant) => (user.is_super_admin ? "Super Admin" : ROLE_NAME[tenant.role]);
const initials = (name: string) => name.split(" ").map((w) => w[0]).filter((c) => /[A-Za-z]/.test(c)).slice(0, 2).join("");

// A step's state, from its newest Run. A step with no Run (Scope, Context, or work pushed from VS Code) is complete once
// it has rows.
export type StepState = "complete" | "waiting" | "running" | "failed" | "stopped" | "none";
export const STATE_WORD: Record<StepState, string> = {
  complete: "Completed", waiting: "Draft waiting", running: "Running", failed: "Failed", stopped: "Stopped", none: "Not run",
};

export const workflowsOf = (key: string) => (STEPS[key.replace("step/", "")]?.actions ?? []).map((a) => a.workflow);

export function stateOf(run: RunSummary | undefined, rows = 0): StepState {
  if (!run) return rows ? "complete" : "none";
  if (run.run_status === "running") return "running";
  if (run.project_change_set_status === "draft") return "waiting";
  return run.run_status === "completed" ? "complete" : run.run_status;
}

// A project's path: four phases. Each layer, Silver then Gold, has its own model, mapping, code and validation.
export const PATH = [
  { key: "prepare", name: "Prepare", steps: ["scope", "context"] },
  { key: "understand", name: "Understand", steps: ["profiling", "enrichment", "relationships", "subject-areas"].map((k) => `step/${k}`) },
  { key: "silver", name: "Silver", steps: ["model", "mapping", "code", "validation"].map((k) => `step/op-${k}`) },
  { key: "gold", name: "Gold", steps: ["model", "mapping", "code", "validation"].map((k) => `step/dim-${k}`) },
];
// The rows that show a step has saved work: the project's row count each step's state reads when it has no Run.
export const ROWS: Record<string, string> = {
  scope: "project_input_scope", context: "context_record", "step/profiling": "attribute_profile",
  "step/enrichment": "object_enrichment", "step/relationships": "analysis_result", "step/subject-areas": "subject_area",
  "step/op-model": "operational_entity", "step/op-mapping": "operational_object_mapping",
  "step/op-code": "operational_code", "step/op-validation": "operational_validation_check",
  "step/dim-model": "dimensional_entity", "step/dim-mapping": "dimensional_object_mapping",
  "step/dim-code": "dimensional_code", "step/dim-validation": "dimensional_validation_check",
};
const titleOf = (key: string) => STEPS[key.replace("step/", "")]?.title ?? key[0].toUpperCase() + key.slice(1);
export const fullOf = (key: string) => STEPS[key.replace("step/", "")]?.full ?? titleOf(key);
// Each dot: green done, amber a draft waiting, red failed, violet running, a grey ring not run yet and no rows.
type Dot = "done" | "waiting" | "failed" | "run" | "todo" | "part";
const DOT: Record<StepState, Dot> = { complete: "done", waiting: "waiting", failed: "failed", stopped: "failed", running: "run", none: "todo" };
const SAYS: Record<Dot, string> = { done: "done", failed: "failed", waiting: "draft waiting", run: "running", todo: "not run yet", part: "partly done" };
const node = (d: Dot) => <span className={`nd ${d}`} />;

function phaseDot(dots: Dot[]): Dot { // a phase shows its most urgent step
  for (const d of ["failed", "run", "waiting"] as Dot[]) if (dots.includes(d)) return d;
  return dots.every((d) => d === "done") ? "done" : dots.includes("done") ? "part" : "todo";
}

// The sidebar's width: drag its edge (the grip) between 200 and 360px; below 140px it folds to icons. The fold button at
// its top, a double-click or Enter on the edge folds it, and opens it again at the default width. Kept in this browser.
type Width = { w: number; rail: boolean };
function savedWidth(): Width {
  try { return { w: 264, rail: false, ...JSON.parse(localStorage.getItem("atlas-side") ?? "{}") }; } catch { return { w: 264, rail: false }; }
}

function useWidth() {
  const [side, setSide] = useState(savedWidth);
  useEffect(() => {
    document.documentElement.style.setProperty("--sw", `${side.rail ? 64 : side.w}px`);
    document.documentElement.toggleAttribute("data-rail", side.rail);
    localStorage.setItem("atlas-side", JSON.stringify(side));
  }, [side]);
  const fit = (x: number) => setSide((s) => (x < 140 ? { ...s, rail: true } : { w: Math.min(360, Math.max(200, x)), rail: false }));
  const fold = () => setSide((s) => ({ w: s.rail ? 264 : s.w, rail: !s.rail }));
  return { side, fit, fold };
}

// The themes: the same tokens in KPMG's colours (app.css). Kept until Maaz picks one after a demo (Dec 5).
const THEMES: [string, string, string, string[]][] = [ // id, name, what it is, swatches: frame, panel, main, accent
  ["navy", "Navy", "KPMG Dark Blue holds the sidebar, Cobalt marks actions. A clear frame, calm work area.", ["#0c233c", "#ffffff", "#1e49e2", "#aceaff"]],
  ["cobalt", "Cobalt", "KPMG’s digital blue on cool greys. The lightest look, the brand only where you act.", ["#f2f4f8", "#ffffff", "#1e49e2", "#aceaff"]],
  ["kblue", "KPMG Blue", "The heritage blue frames the app, the work sits on white. The most KPMG at a glance.", ["#00338d", "#ffffff", "#00338d", "#aceaff"]],
  ["ice", "Ice", "A light blue world with KPMG Blue buttons. Soft, airy, gentle on long days.", ["#e6edf9", "#ffffff", "#00338d", "#cddcfe"]],
  ["grey", "Grey", "The neutral baseline. No brand colour.", ["#f3f3f1", "#ffffff", "#1c1917", "#e7e5e4"]],
];

export function setTheme(id: string) {
  const known = THEMES.some(([t]) => t === id) ? id : "navy";
  if (known === "grey") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = known;
  localStorage.setItem("atlas-theme", known);
}

/** A small panel above a button at the sidebar's foot: the theme switch, and locally the demo person. It sits on the
 * page, not in the sidebar, so it keeps the page's colours in the dark themes. */
function Pop({ icon, label, children }: { icon: IconName; label: string; children: ReactNode }) {
  const [at, setAt] = useState<DOMRect | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => { // Escape or a click elsewhere closes it
    if (!at) return;
    const close = (e: Event) => (e instanceof KeyboardEvent ? e.key === "Escape"
      : !(e.target as Element).closest(".thm") && !button.current?.contains(e.target as Node)) && setAt(null);
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("click", close); document.removeEventListener("keydown", close); };
  }, [at]);
  return (
    <>
      <button ref={button} className="ib" type="button" aria-label={label} title={label} aria-expanded={!!at}
              onClick={(e) => setAt(at ? null : e.currentTarget.getBoundingClientRect())}>
        <Icon name={icon} />
      </button>
      {at && createPortal(
        <div className="thm" role="group" aria-label={label}
             style={{ left: Math.max(8, Math.min(at.left - 8, innerWidth - 336)), bottom: innerHeight - at.top + 8 }}>
          {children}
        </div>, document.body)}
    </>
  );
}

function ThemeSwitch() {
  const [now, setNow] = useState(document.documentElement.dataset.theme ?? "grey");
  return (
    <Pop icon="palette" label="Theme">
      <p className="thh"><b>Theme</b><span>Kept in this browser</span></p>
      {THEMES.map(([id, name, say, swatches]) => (
        <button key={id} type="button" aria-pressed={now === id} onClick={() => { setTheme(id); setNow(id); }}>
          <span className="sw" aria-hidden="true">{swatches.map((c, i) => <i key={i} style={{ background: c }} />)}</span>
          <span><b>{name}</b><small>{say}</small></span>
        </button>
      ))}
    </Pop>
  );
}

// Locally there is no sign-in: pick the demo person you are.
const DemoPerson = () => (
  <Pop icon="people" label="Demo person">
    <p className="thh"><b>You are</b><span>On this computer only</span></p>
    <label className="sel big">
      <span className="vh">Demo person</span>
      <select value={demoUser()} onChange={(e) => { setDemoUser(e.target.value); window.location.reload(); }}>
        {DEMO_USERS.map((u) => <option key={u.email} value={u.email}>{u.label}</option>)}
      </select>
      <Icon name="down" />
    </label>
  </Pop>
);

function Grip({ side, fit, fold }: ReturnType<typeof useWidth>) {
  const [drag, setDrag] = useState(false);
  const keys = (e: React.KeyboardEvent) => { // the arrows move the edge 16px at a time; past the narrowest it folds
    const d = ({ ArrowLeft: -16, ArrowRight: 16 } as Record<string, number>)[e.key];
    if (d) { e.preventDefault(); fit(side.rail ? (d > 0 ? side.w : 64) : side.w === 200 && d < 0 ? 64 : side.w + d); }
    if (e.key === "Enter") fold();
  };
  return (
    <div className={`grip${drag ? " drag" : ""}`} role="separator" tabIndex={0} aria-orientation="vertical" aria-label="Sidebar width"
         aria-valuemin={64} aria-valuemax={360} aria-valuenow={side.rail ? 64 : side.w} title="Drag to resize. Double-click to fold"
         onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDrag(true); }}
         onPointerMove={(e) => drag && fit(e.clientX)} onPointerUp={() => setDrag(false)} onDoubleClick={fold} onKeyDown={keys} />
  );
}

function FoldButton({ side, fold }: ReturnType<typeof useWidth>) {
  const says = side.rail ? "Open sidebar" : "Fold sidebar";
  return (
    <button className="ib fold" type="button" aria-label={says} title={says} aria-expanded={!side.rail} onClick={fold}>
      <Icon name="sidebar" />
    </button>
  );
}

type Item = { href: string; label: string; icon: IconName; on: boolean; count?: number; ini?: string; aria?: string; end?: ReactNode };
// Every item is a link, so it can open in a new tab; trailing marks share one right edge. Each has a tooltip, for when
// the sidebar is narrow or folded; a project folds to its first letter.
const NavItem = ({ x }: { x: Item }) => (
  <a className={`ni${x.on ? " on" : ""}`} href={x.href} title={x.label} aria-current={x.on ? "page" : undefined} aria-label={x.aria}>
    <Icon name={x.icon} />{x.ini && <i className="ini" aria-hidden="true">{x.ini}</i>}<span>{x.label}</span>
    {!!x.count && <b className="ct">{x.count}</b>}{x.end}
  </a>
);

function TenantNav({ ctx, page, projects }: { ctx: Ctx; page: string; projects: Project[] }) {
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    api<unknown[]>("GET", `/api/tenants/${ctx.tenant.tenant_id}/change-sets?status=draft`).then((l) => setWaiting(l.length)).catch(ctx.showError);
  }, [ctx.tenant, page]);
  const item = (key: string, label: string, icon: IconName, count?: number) =>
    <NavItem x={{ href: `#/${key}`, label, icon, count, on: page === key || page === key.replace(/s$/, "") }} />;
  const access = ctx.tenant.permissions.includes("MANAGE_TENANT") && item("access", "Access", "shield");
  if (ctx.tenant.is_data_lake) return <>{item("home", "Home", "home")}{item("metadata", "Catalog", "database")}<div className="nl"><span>Settings</span></div>{access}</>;
  return (
    <>
      {item("home", "Home", "home")}
      {item("change-sets", "Review", "inbox", waiting)}
      {item("metadata", "Catalog", "database")}
      <div className="nl">
        <span><a href="#/projects" aria-current={page === "projects" ? "page" : undefined}>Projects</a></span>
        {ctx.canChange && <a className="nadd" href="#/projects/new" aria-label="New project" title="New project"><Icon name="plus" /></a>}
      </div>
      {projects.map((p) => (
        <NavItem key={p.project_id} x={{ href: `#/project/${p.project_id}`, label: p.project_name, icon: "folder", on: false,
          ini: p.project_name[0], aria: p.is_locked ? `${p.project_name}, locked` : undefined,
          end: p.is_locked && <span className="tr" title="Locked"><Icon name="lock" /></span> }} />
      ))}
      <div className="nl"><span>Settings</span></div>
      {item("prompts", "Prompts", "message")}
      {access}
    </>
  );
}

// Inside a project: back to Home, the project, then its path, one dot per phase on a line. An open phase shows its
// steps; a closed one folds into a count. The phase you are in, or else the first with work left, starts open.
function ProjectNav({ ctx, current, runs }: { ctx: Ctx; current: string; runs: RunSummary[] }) {
  const [fold, setFold] = useState<Record<string, boolean>>({});
  const p = ctx.project;
  const dotOf = (key: string): Dot =>
    DOT[stateOf(runs.find((r) => workflowsOf(key).includes(r.project_workflow)), p?.row_counts[ROWS[key]])];
  const phases = PATH.map((ph) => ({ ...ph, dots: ph.steps.map(dotOf) })).map((ph) => ({ ...ph, dot: phaseDot(ph.dots) }));
  const here = phases.find((ph) => ph.steps.includes(current));
  const focus = here ?? phases.find((ph) => ph.dot !== "done");
  useEffect(() => { if (here) setFold((f) => ({ ...f, [here.key]: true })); }, [here?.key]); // the phase you go into opens
  if (!p) return null;
  const item = (key: string, label: string, icon: IconName) => <NavItem x={{ href: `#/${key}`, label, icon, on: current === key }} />;
  return (
    <>
      <a className="back" href="#/home" title="Home"><Icon name="left" /><span>Home</span></a>
      <div className="proj">{p.project_name}<small>v{p.project_version}</small></div>
      {item("overview", "Overview", "grid")}
      <div className="path">
        {phases.map((ph) => {
          const open = fold[ph.key] ?? ph === focus;
          const done = ph.dots.filter((d) => d === "done").length;
          const alert = ["failed", "waiting", "run"].includes(ph.dot) ? `, ${SAYS[ph.dot]}` : "";
          return (
            <div key={ph.key} className={`pg${open ? " open" : ""}`}>
              <button className="ni ph" type="button" title={ph.name} aria-expanded={open} onClick={() => setFold({ ...fold, [ph.key]: !open })}
                      aria-label={`${ph.name}, ${done} of ${ph.steps.length} done${alert}`}>
                {node(ph.dot)}<span>{ph.name}</span><small>{done}/{ph.steps.length}</small>
              </button>
              {open && (
                <div className="subs">
                  {ph.steps.map((key, i) => (
                    <a key={key} className={`ni ss${current === key ? " on" : ""}`} href={`#/${key}`} title={titleOf(key)}
                       aria-label={`${fullOf(key)}, ${SAYS[ph.dots[i]]}`} aria-current={current === key ? "page" : undefined}>
                      {node(ph.dots[i])}<span>{titleOf(key)}</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="gap" />
      {item("settings", "Settings", "sliders")}
    </>
  );
}

export function Side({ ctx, page, current, projects, runs, drawer }: {
  ctx: Ctx; page: string; current: string; projects: Project[]; runs: RunSummary[]; drawer: boolean;
}) {
  const width = useWidth();
  return (
    <aside className={`side fside${drawer ? " open" : ""}`}>
      <div className="head">
        <a className="ws" href="#/entry" aria-label={`${ctx.tenant.tenant_code}, switch tenant`} title="Switch tenant">
          {LOGO}<b className="code">{ctx.tenant.tenant_code}</b><Icon name="updown" />
        </a>
        <FoldButton {...width} />
      </div>
      <nav className="fnav" aria-label={ctx.inProject ? `${ctx.project?.project_name ?? "Project"} steps` : "Navigation"}>
        {ctx.inProject ? <ProjectNav ctx={ctx} current={current} runs={runs} /> : <TenantNav ctx={ctx} page={page} projects={projects} />}
      </nav>
      <div className="me">
        <i className="av">{initials(ctx.user.display_name)}</i>
        <span className="who"><b>{ctx.user.display_name}</b><span>{roleName(ctx.user, ctx.tenant)}</span></span>
        <ThemeSwitch />
        {IS_LOCAL && <DemoPerson />}
      </div>
      <Grip {...width} />
    </aside>
  );
}

export const left = (lock: Lock) => { // the time a lock has left, as "58 min" or "1 h 30 min"
  const m = Math.max(0, Math.round((Date.parse(lock.expires_time) - Date.now()) / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
};

/** The path bar: where you are, then the tenant lock (its actions are on Home) and a Run going in this project. */
export function PathBar({ ctx, crumbs, runs, home, onMenu }: {
  ctx: Ctx; crumbs: [string, string?][]; runs: RunSummary[]; home: boolean; onMenu: () => void;
}) {
  useMinute(); // the lock's time left
  const lock = ctx.lock;
  const mine = lock?.locked_by_principal_id === ctx.user.principal_id;
  const says = !lock ? "Lock free" : mine ? `Yours · ${left(lock)}` : `${lock.locked_by_display_name.split(" ")[0]}’s · ${left(lock)}`;
  const going = ctx.inProject && runs.find((r) => r.run_status === "running");
  return (
    <div className="pbar">
      <button className="ib burger" type="button" aria-label="Menu" onClick={onMenu}><Icon name="menu" /></button>
      <nav className="crumbs" aria-label="Breadcrumb">
        <ol>
          {crumbs.map(([text, href], i) => (
            <li key={i}>
              {href ? <><a href={href} className={i ? undefined : "code"}>{text}</a><i aria-hidden="true">/</i></> : <b aria-current="page">{text}</b>}
            </li>
          ))}
        </ol>
      </nav>
      {!home && (
        <a className="chip" href="#/home" aria-label={`Tenant lock: ${says}`} title="The tenant lock and its actions are on Home">
          <Icon name={lock ? "lock" : "unlock"} /><span>{says}</span>
        </a>
      )}
      {going && (
        <a className="chip runp" href={`#/run/${going.run_id}`}><i className="pulse" aria-hidden="true" /><span>Run {going.run_id} running</span></a>
      )}
    </div>
  );
}

/** Where a page sits, for the path bar: the tenant, the project, the step or list, then the page itself. */
export function crumbsOf(ctx: Ctx, page: string, args: string[]): [string, string?][] {
  const tenant: [string, string] = [ctx.tenant.tenant_code, "#/home"];
  const detail = (s?: string) => (s ? decodeURIComponent(s).split("|")[0] : "");
  if (page === "change-set") return [tenant, ["Review", "#/change-sets"], [`Change set ${args.at(-1)}`]];
  if (page === "prompt") return [tenant, ["Prompts", "#/prompts"], [args[1] ? decodeURIComponent(args[1]) : `Prompt ${args[0]}`]];
  if (page === "metadata" && args[0] === "table") return [tenant, ["Catalog", "#/metadata"], [decodeURIComponent(args[1]).split("/").at(-1)!]];
  if (!ctx.inProject) {
    const title: Record<string, string> = { home: "Home", "change-sets": "Review", metadata: "Catalog", projects: "Projects", prompts: "Prompts", access: "Access" };
    return [tenant, [title[page] ?? page]];
  }
  const project: [string, string] = [ctx.project?.project_name ?? "Project", "#/overview"];
  const key = page === "step" ? `step/${args[0]}` : page;
  const table = ["profiling", "enrichment", "op-model", "dim-model"].includes(args[0]); // a table or entity page says its name, without its schema
  // a SQL file says its name; a check its name; a mapping or a validation group its entity and system
  const [what, b, c] = decodeURIComponent(args[1] ?? "").split("|");
  const short = what.split(".").at(-1)!;
  const item = page === "context" ? detail(args[0]) : page !== "step" ? ""
    : args[0] === "op-model" && what === "diagram" ? "Diagram"
    : args[0].endsWith("-code") ? b ?? what : args[0].endsWith("-validation") && c ? c : b ? `${short} · ${b}` : table ? short : what;
  if (page === "run") return [tenant, project, [`Run ${args[0]}`]];
  if (page === "overview") return [tenant, project, ["Overview"]];
  return item ? [tenant, project, [fullOf(key), `#/${key}`], [item]] : [tenant, project, [fullOf(key)]];
}

// The start page: your tenants and data stores, one row per code with your role, in two folders. Type anywhere to
// search; the arrows pick a row and Enter opens it. The sidebar is the frame's, with a word on what Atlas is for.
const GROUPS = [
  { id: "tenants", name: "Tenants", has: (t: Tenant) => !t.is_data_lake },
  { id: "stores", name: "Data stores", has: (t: Tenant) => t.is_data_lake },
];

export function StartPage({ user, tenants, onEnter }: { user: User; tenants: Tenant[]; onEnter: (id: number) => void }) {
  const width = useWidth();
  const [group, setGroup] = useState(GROUPS[0]);
  const [q, setQ] = useState("");
  const [at, setAt] = useState<number | null>(null); // the picked row, once you use the arrows or type
  const [menu, setMenu] = useState(false); // on a phone, the account menu
  const search = useRef<HTMLInputElement>(null);
  const term = q.trim().toLowerCase();
  const words = (t: Tenant) => [t.tenant_code, roleName(user, t), ...t.connection_codes].join(" ").toLowerCase(); // only what is on screen
  const inGroup = (g: typeof group) => tenants.filter(g.has);
  const list = inGroup(group).filter((t) => words(t).includes(term));
  const other = GROUPS.find((g) => g !== group)!;
  const others = inGroup(other).filter((t) => words(t).includes(term)).length;
  const pick = at === null ? null : list[Math.min(at, list.length - 1)];
  const mark = (code: string) => { // shade the part of a code that matches the search
    const i = term ? code.toLowerCase().indexOf(term) : -1;
    return i < 0 ? code : <>{code.slice(0, i)}<mark>{code.slice(i, i + term.length)}</mark>{code.slice(i + term.length)}</>;
  };
  const show = (g: typeof group) => { setGroup(g); setAt(null); setMenu(false); };
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const typing = e.target === search.current;
      if (e.key === "Escape") { if (menu) return setMenu(false); if (typing) { setQ(""); setAt(null); search.current!.blur(); } return; }
      if (e.key === "/" && !typing) { e.preventDefault(); return search.current!.focus(); }
      if (e.key.length === 1 && e.key !== " " && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) return search.current!.focus(); // type anywhere to search
      const step = ({ ArrowDown: 1, ArrowUp: -1 } as Record<string, number>)[e.key];
      if (step && list.length) { // focus stays in the search; the arrows move the picked row and wrap at the ends
        e.preventDefault(); search.current!.focus();
        setAt(pick ? (list.indexOf(pick) + step + list.length) % list.length : step > 0 ? 0 : list.length - 1);
      }
      if (e.key === "Enter" && pick && (typing || !(e.target as Element).closest("button"))) onEnter(pick.tenant_id);
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });

  return (
    <div className="start" onClick={() => menu && setMenu(false)}>
      <aside className="side">
        <div className="head">
          <div className="logo">{LOGO}<span>Atlas</span></div>
          <FoldButton {...width} />
          <button className="acct" type="button" aria-label="Account" onClick={(e) => { e.stopPropagation(); setMenu(!menu); }}>
            <i className="av">{initials(user.display_name)}</i>
          </button>
        </div>
        <nav className="tabs" aria-label="Tenant groups">
          {GROUPS.map((g) => (
            <button key={g.id} className={`tab${g === group ? " on" : ""}`} type="button" title={g.name} aria-pressed={g === group} onClick={() => show(g)}>
              <Icon name={g === group ? "folder-open" : "folder"} /><span>{g.name}</span><small>{inGroup(g).length}</small>
            </button>
          ))}
        </nav>
        <div className="say">
          <b>Where data<br />takes shape.</b>
          <span>Scope your tables, model them, map them and get the SQL, with a person reviewing every step.</span>
        </div>
        <div className="me">
          <i className="av">{initials(user.display_name)}</i>
          <span className="who"><b>{user.display_name}</b><span>{user.email}</span></span>
          <ThemeSwitch />
          {IS_LOCAL && <DemoPerson />}
        </div>
        <Grip {...width} />
      </aside>
      <main className="panel">
        <div className="pick">
          <div className="pick-in">
            <label className="find">
              <Icon name="search" />
              <input ref={search} value={q} placeholder={`Search ${group.name.toLowerCase()}`} autoComplete="off" aria-label={`Search ${group.name.toLowerCase()}`}
                     role="combobox" aria-expanded="true" aria-controls="list" aria-autocomplete="list" aria-activedescendant={pick ? `opt-${pick.tenant_code}` : ""}
                     onChange={(e) => { setQ(e.target.value); setAt(e.target.value ? 0 : null); }} />
              <span className="ct">{term ? `${list.length} of ${inGroup(group).length}` : <kbd>/</kbd>}</span>
            </label>
            <ul key={group.id} className="list enter" id="list" role="listbox" aria-label={group.name}>
              {list.map((t, i) => (
                <li key={t.tenant_id} role="none" style={{ "--d": i } as React.CSSProperties}>
                  <button className={`row${t === pick ? " on" : ""}`} id={`opt-${t.tenant_code}`} type="button" role="option" aria-selected={t === pick}
                          tabIndex={-1} onClick={() => onEnter(t.tenant_id)}>
                    <span className="fi"><Icon name="folder" className="cl" /><Icon name="folder-open" className="op" /></span>
                    <span className="code">{mark(t.tenant_code)}</span>
                    <span className="meta">
                      <span>{roleName(user, t)}</span>
                      <span>{t.is_data_lake ? t.connection_codes.join(", ") : plural(t.project_count, "project")}</span>
                    </span>
                    <span className="end"><kbd aria-hidden="true">↵</kbd></span>
                  </button>
                </li>
              ))}
              {list.length === 0 && (
                <li className="none">
                  {term ? `Nothing here matches “${q.trim()}”.` : `No ${group.name.toLowerCase()} for you yet.`}
                  {others > 0 && <> <button type="button" onClick={() => show(other)}>{others} in {other.name}</button></>}
                </li>
              )}
            </ul>
            <div className="hint"><span><kbd>↑</kbd><kbd>↓</kbd> to move</span><span><kbd>↵</kbd> to open</span><span><kbd>/</kbd> to search</span></div>
          </div>
        </div>
      </main>
      {menu && (
        <div className="menu" onClick={(e) => e.stopPropagation()}>
          <div className="mh"><b>{user.display_name}</b><span>{user.email}</span></div>
        </div>
      )}
    </div>
  );
}
