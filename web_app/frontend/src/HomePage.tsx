// Home, as the prototype draws it: the tenant lock, the drafts waiting for review beside it, then the tenant's systems:
// those its connections reach, with or without tables (Dec 4, Maaz), with their Source tables and the Bronze tables
// loaded from them. A data store's Home lists its connections. The lock's time counts down each minute; the page asks
// the server again every 5 minutes, when you come back to the tab, and on Check now.

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { ChangeSetRow, Lock, Project } from "./api";
import { left } from "./Frame";
import { Icon } from "./icons";
import { Refresher, Table } from "./List";
import type { Col } from "./List";
import { useMinute } from "./ui";

type System = { system_code: string; system_name: string; system_type_code: string; connection_count: number; source_count: number; bronze_count: number };
type Waiting = { id: number; title: string; where: string; href: string; created_time: string };
type MetaRow = { metadata_change_set_id: number; metadata_change_set_title: string; created_time: string };

const REVIEW_COLS: Col<Waiting>[] = [
  { key: "title", label: "Change set", w: "auto" },
  { key: "where", label: "In", w: "96px" },
  { key: "id", label: "ID", num: true, w: "64px" },
  { key: "go", label: <span className="vh">Open</span>, w: "40px", cls: "te", show: () => <Icon name="right" /> },
];
const SYSTEM_COLS: Col<System>[] = [
  { key: "system_code", label: "System" },
  { key: "system_name", label: "Name" },
  { key: "system_type_code", label: "Type", pri: 2 },
  { key: "connection_count", label: "Connections", num: true, pri: 2 },
  { key: "source_count", label: "Source tables", num: true },
  { key: "bronze_count", label: "Bronze tables", num: true, pri: 2 },
];

export function HomePage({ ctx, projects }: { ctx: Ctx; projects: Project[] }) {
  const [drafts, setDrafts] = useState<Waiting[]>([]);
  const [systems, setSystems] = useState<System[]>([]);
  const t = ctx.tenant.tenant_id;
  useEffect(() => {
    api<System[]>("GET", `/api/tenants/${t}/systems`).then(setSystems).catch(ctx.showError);
    if (ctx.tenant.is_data_lake) return;
    Promise.all([
      api<ChangeSetRow[]>("GET", `/api/tenants/${t}/change-sets?status=draft`),
      api<MetaRow[]>("GET", `/api/tenants/${t}/metadata-change-sets?status=draft`),
    ]).then(([project, meta]) => setDrafts([
      ...project.map((c) => ({ id: c.project_change_set_id, title: c.project_change_set_title, where: c.project_name, href: `#/change-sets/project-${c.project_change_set_id}`, created_time: c.created_time })),
      ...meta.map((c) => ({ id: c.metadata_change_set_id, title: c.metadata_change_set_title, where: "Catalog", href: `#/change-sets/metadata-${c.metadata_change_set_id}`, created_time: c.created_time })),
    ].sort((a, b) => b.created_time.localeCompare(a.created_time)))).catch(ctx.showError);
  }, [t, projects]);

  if (ctx.tenant.is_data_lake) return (
    <div className="doc">
      <h1>The data store.</h1>
      <h2>Connections<small>{ctx.tenant.connection_codes.length}</small></h2>
      <ul className="lrows">
        {systems.map((s) => (
          <li key={s.system_code}>
            <a className="lrow" href="#/metadata"><span className="tile"><Icon name="database" /></span>
              <span className="who"><b>{s.system_name}</b><span>{s.system_code} · {s.system_type_code}</span></span><Icon name="right" /></a>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <div className="doc full home">
      <h1 className="vh">Home</h1>
      <div className="htop">
        <LockPanel ctx={ctx} />
        <section aria-labelledby="h-review">
          <div className="sh"><h2 id="h-review">Review<span className={`st ${drafts.length ? "draft" : "off"}`}>{drafts.length} waiting</span></h2></div>
          {drafts.length
            ? <Table label="Drafts to review" cols={REVIEW_COLS} rows={drafts} id={(d) => d.href} link={(d) => d.href} fixed />
            : <p className="quiet">Nothing is waiting for review.</p>}
        </section>
      </div>
      {systems.length
        ? <div className="tbox"><Table label="Systems" cols={SYSTEM_COLS} rows={systems} link={(s) => `#/metadata/system/${encodeURIComponent(s.system_code)}`} /></div>
        : <div className="empty"><b>No connections for this tenant yet.</b></div>}
    </div>
  );
}

const DURS: [number, string][] = [[30, "30 min"], [60, "1 h"], [120, "2 h"], [240, "4 h"]]; // the database allows 1 to 240 minutes
const Durations = ({ legend, pick }: { legend: string; pick: number }) => (
  <fieldset className="seg">
    <legend>{legend}</legend>
    <span>{DURS.map(([m, text]) => <label key={m}><input type="radio" name="minutes" value={m} defaultChecked={m === pick} /><span>{text}</span></label>)}</span>
  </fieldset>
);
const until = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** The tenant lock, from v3's panel: how long it has and why first, then one row of actions. Releasing your own lock and
 * ending someone else's (an override) each ask once more. */
function LockPanel({ ctx }: { ctx: Ctx }) {
  const [ask, setAsk] = useState(false);
  const lock = ctx.lock;
  const mine = lock?.locked_by_principal_id === ctx.user.principal_id;
  const path = `/api/tenants/${ctx.tenant.tenant_id}/lock`;
  const read = () => api<{ lock: Lock | null }>("GET", path).then((r) => ctx.setLock(r.lock)).catch(ctx.showError);
  useMinute();
  useEffect(() => { // every 5 minutes, and when you come back to the tab
    const t = setInterval(read, 300000);
    const back = () => { if (!document.hidden) read(); };
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, [path]);

  const done = (next: Lock | null, note: string) => { setAsk(false); ctx.setLock(next); ctx.tell(note); };
  function take(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    api<{ lock: Lock }>("POST", path, { minutes: Number(form.get("minutes")), purpose: form.get("purpose") || (mine ? lock.purpose : null) })
      .then((r) => done(r.lock, mine ? `Extended. Yours for ${left(r.lock)} from now.` : `The lock is yours for ${left(r.lock)}.`)).catch(ctx.showError);
  }
  const release = () => api("DELETE", path).then(() => done(null, `Released. Anyone who may change ${ctx.tenant.tenant_code} can take it now.`)).catch(ctx.showError);
  const override = () => api("POST", `${path}/override`)
    .then(() => done(null, `${lock!.locked_by_display_name}’s lock is ended. Take it when you are ready.`)).catch(ctx.showError);
  const confirm = (q: string, text: string, label: string, act: () => void) => (
    <div className="lacts" role="group">
      <p className="lq"><b>{q}</b> {text}</p>
      <button className="btn2" type="button" onClick={() => setAsk(false)}>Cancel</button>
      <button className="btn" type="button" onClick={act}>{label}</button>
    </div>
  );

  const minutes = lock ? (Date.parse(lock.expires_time) - Date.now()) / 60000 : 0;
  const total = lock ? (Date.parse(lock.expires_time) - Date.parse(lock.acquired_time)) / 60000 : 1;
  const acts = !ctx.canChange ? <div className="lacts"><p className="lq">A Viewer can see who holds the lock, not take it.</p></div>
    : !lock ? (
      <form className="lacts" onSubmit={take}>
        <label className="lf grow"><span>Purpose (optional)</span><input name="purpose" maxLength={500} placeholder="What you are working on" /></label>
        <Durations legend="Take it for" pick={120} />
        <button className="btn" type="submit">Take the lock</button>
      </form>
    ) : mine ? (ask ? confirm("Release your tenant lock?", "Changes will need it taken again.", "Release", release) : (
      <form className="lacts" onSubmit={take}>
        <Durations legend="Extend to" pick={60} />
        <button className="btn2" type="submit">Extend</button>
        <button className="btn2 ghost lrel" type="button" onClick={() => setAsk(true)}>Release</button>
      </form>
    )) : ask ? confirm(`End ${lock.locked_by_display_name}’s lock now?`, "It does not hand the lock to you: take it as a separate step.", "End their lock", override) : (
      <div className="lacts">
        <p className="lq">For a lock left behind. Their next change will tell them to take the lock first.</p>
        <button className="btn2" type="button" onClick={() => setAsk(true)}>End their lock</button>
      </div>
    );
  return (
    <section className="lockp" aria-labelledby="h-lock">
      <div className="sh">
        <h2 id="h-lock">Tenant lock</h2>
        <Refresher data={lock} onClick={read} />
        <span className={`pill${mine ? " on" : ""}`}>{!lock ? "Unlocked" : `Locked by ${mine ? "you" : lock.locked_by_display_name}`}</span>
      </div>
      <div className="lnow">
        {lock ? (
          <>
            <p className="lbig">{left(lock)} <span>left</span></p>
            <p className="lsub">{mine ? "Until" : `${lock.locked_by_display_name} holds it until`} {until(lock.expires_time)} · {lock.purpose || "No purpose given"}</p>
            <div className="lbar" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.round((100 * minutes) / total))}%` }} /></div>
          </>
        ) : (
          <>
            <p className="lbig">Free</p>
            <p className="lsub">Take it to change drafts and press Apply. Others wait until you release it or it runs out.</p>
          </>
        )}
      </div>
      {acts}
    </section>
  );
}
