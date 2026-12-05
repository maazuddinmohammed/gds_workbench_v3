// One page per workflow step. The frame owns what every step shares (the Run dialog, the Activity panel, banners of
// waiting drafts) and hands the pieces to the step's own page, which draws itself as the prototype does.

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { Ctx } from "./App";
import { api } from "./api";
import type { RunSummary } from "./api";
import { EnrichmentView } from "./Enrichment";
import { ProfilingView } from "./Profiling";
import { RelationshipsView } from "./Relationships";
import { SubjectAreasView } from "./SubjectAreas";
import { modelView } from "./Models";
import { MappingView } from "./Mapping";
import { CodeView } from "./Code";
import { ValidationView } from "./Validation";
import { ActivityPanel, RunDialog } from "./RunPanel";
import type { Pick } from "./RunPick";
import { RefreshButton, whyNoChange } from "./ui";

type Layer = "operational" | "dimensional";
type Action = { workflow: string; label: string; short?: string; title?: string };
/** The pieces of a step's command bar that the frame owns: Activity, refresh, Run, and banners of waiting drafts. */
export type Bar = { activity: ReactNode; refresh: ReactNode; run: ReactNode; drafts: ReactNode;
  runFor: (keys: string[]) => void; // opens the Run dialog with only these chosen (a row's "Run again")
};
export type ViewProps = {
  ctx: Ctx; detail?: string; picks: Set<string>; setPicks: (p: Set<string>) => void; version: number; layer: Layer;
  setLayer: (l: Layer) => void; bar: Bar;
};

type StepDef = {
  title: string;
  about: string;
  noAI?: boolean; // profiling: queries only
  actions: Action[]; // in a layered step, {layer} in a workflow is the layer; short is its name in the Run menu
  pick: Pick; // what a Run works on, chosen in the Run dialog
  View: (props: ViewProps) => React.ReactNode;
};

export const STEPS: Record<string, StepDef> = {
  profiling: {
    title: "Profiling",
    about: "Measures the scope tables' columns on Databricks with queries (counts, nulls, distinct values, lengths, samples). No AI. The Run applies its own change set.",
    noAI: true,
    actions: [{ workflow: "profiling", label: "Run Profiling" }],
    pick: { kind: "tables" },
    View: ProfilingView,
  },
  enrichment: {
    title: "Enrichment",
    about: "The AI defines each table (definition and Grain), then its columns: definition, real type, keys, nullability and personal data. Run tables first, review and apply, then columns.",
    actions: [
      { workflow: "object_enrichment", label: "Run Enrichment · Tables", short: "Tables", title: "Definition and Grain for each table" },
      { workflow: "attribute_enrichment", label: "Run Enrichment · Columns", short: "Columns", title: "Definition, keys and PII flags for each column" },
    ],
    pick: { kind: "tables", lockPart: "object_enrichment" },
    View: EnrichmentView,
  },
  relationships: {
    title: "Relationships",
    about: "The AI finds the links between scope tables, table by table: which column points at which key. It needs columns marked as keys by column enrichment.",
    actions: [{ workflow: "analysis", label: "Run Relationships" }],
    pick: { kind: "tables" },
    View: RelationshipsView,
  },
  "subject-areas": {
    title: "Subject Areas",
    about: "The AI groups the scope tables into business areas. Each area then gets its own Silver and Gold Run.",
    actions: [{ workflow: "subject_area", label: "Run Subject Areas" }],
    pick: { kind: "none" },
    View: SubjectAreasView,
  },
  silver: {
    title: "Silver Model",
    about: "The AI builds the operational model for one subject area, working with tools: entities, attributes, where each comes from, and links. Apply one area before running the next.",
    actions: [{ workflow: "operational", label: "Run Silver Model" }],
    pick: { kind: "area", model: "operational" },
    View: modelView("operational"),
  },
  gold: {
    title: "Gold Model",
    about: "The AI builds facts and dimensions for one subject area from its Silver entities, working with tools.",
    actions: [{ workflow: "dimensional", label: "Run Gold Model" }],
    pick: { kind: "area", model: "dimensional" },
    View: modelView("dimensional"),
  },
  mapping: {
    title: "Mapping",
    about: "The AI writes how each source system loads each entity: rows to keep, joins, and one line per attribute. One Run maps the picked entities for every system they have a source in.",
    actions: [{ workflow: "{layer}_mapping", label: "Run {Layer} Mapping" }],
    pick: { kind: "entities", field: "mappings", done: "object_mapping", doneWord: "Mappings now" },
    View: MappingView,
  },
  code: {
    title: "Code",
    about: "The AI completes the SQL of one code file per entity from its applied mappings: one temporary view per system, then one final SELECT.",
    actions: [{ workflow: "{layer}_code", label: "Run {Layer} Code" }],
    pick: { kind: "entities", field: "code_files", done: "code", doneWord: "SQL files now" },
    View: CodeView,
  },
  validation: {
    title: "Validation",
    about: "The AI writes checks on each entity's loaded table for each system, from the applied mapping, never from the code. Each check counts the rows that break it.",
    actions: [{ workflow: "{layer}_validation", label: "Run {Layer} Validation" }],
    pick: { kind: "entities", field: "mappings", done: "validation_group", doneWord: "Check groups now" },
    View: ValidationView,
  },
};

const CLOCK = <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" /><path d="M12 7v5l3 2" /></svg>;
const DOWN = <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m7 10 5 5 5-5" /></svg>;

export function StepPage({ ctx, stepKey, detail }: { ctx: Ctx; stepKey: string; detail?: string }) {
  const step = STEPS[stepKey];
  const [picks, setPicks] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [layer, setLayer] = useState<Layer>("operational");
  const [starting, setStarting] = useState<Action | null>(null);
  const [preset, setPreset] = useState<string[] | undefined>();
  const [activity, setActivity] = useState(false);
  const [watched, setWatched] = useState<number | null>(null);
  const actions = step.actions.map((a) => ({ ...a, workflow: a.workflow.replace("{layer}", layer),
                                              label: a.label.replace("{Layer}", layer === "operational" ? "Silver" : "Gold") }));
  const workflows = actions.map((a) => a.workflow);
  const why = whyNoChange(ctx);

  useEffect(() => {
    api<RunSummary[]>("GET", `/api/projects/${ctx.projectId}/runs?limit=500`)
      .then((all) => setRuns(all.filter((r) => workflows.includes(r.project_workflow))))
      .catch(ctx.showError);
  }, [ctx.projectId, version, ctx.project?.project_version, layer]);

  const waiting = runs.filter((r) => r.project_change_set_status === "draft");
  const runButton = (a: Action, cls: string, text: string) => (
    <button key={a.workflow} className={cls} type="button" disabled={!!why} title={why || a.title}
            onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); setPreset(undefined); setStarting(a); }}>
      {text}
    </button>
  );
  const bar: Bar = {
    activity: (
      <span className="workflow-activity-slot">
        <button type="button" className="button button-secondary button-small workflow-activity-toggle" onClick={() => setActivity(!activity)}>
          {CLOCK}Activity
        </button>
      </span>
    ),
    refresh: <RefreshButton onClick={() => setVersion((v) => v + 1)} />,
    run: actions.length === 1 ? runButton(actions[0], "button button-primary button-small", actions[0].label) : (
      why ? <button className="button button-primary button-small" type="button" disabled title={why}>Run {step.title}{DOWN}</button> : (
        <details className="workflow-command-menu">
          <summary className="button button-primary button-small">Run {step.title}{DOWN}</summary>
          <div className="workflow-command-menu-content">{actions.map((a) => runButton(a, "button button-secondary button-small", a.short ?? a.label))}</div>
        </details>
      )),
    runFor: (keys) => { setPreset(keys); setStarting(actions[0]); },
    drafts: waiting.map((r) => (
      <div key={r.run_id} className="atlas-banner is-draft">
        <span className="atlas-banner-dot" aria-hidden="true" />
        <p><strong>Change set {r.project_change_set_id}</strong> from Run {r.run_id} ({r.project_workflow}) is waiting for review.</p>
        <button className="button button-secondary button-small" type="button" onClick={() => ctx.openDraft(r.project_change_set_id!)}>Review draft</button>
      </div>
    )),
  };
  return (
    <>
      <step.View ctx={ctx} detail={detail} picks={picks} setPicks={setPicks} version={version} layer={layer} setLayer={setLayer} bar={bar} />
      {starting && (
        <RunDialog ctx={ctx} workflow={starting.workflow} label={starting.label} about={step.about} noAI={step.noAI}
                   pick={step.pick} layer={layer} preset={preset}
                   waitingDraft={waiting[0]?.project_change_set_id ?? null}
                   onClose={() => setStarting(null)}
                   onStarted={(id) => { setStarting(null); setWatched(id); setActivity(true); setVersion((v) => v + 1); }} />
      )}
      {activity && (
        <ActivityPanel ctx={ctx} title={step.title} workflows={workflows} runId={watched} onPick={setWatched}
                       onEnded={() => setVersion((v) => v + 1)} onClose={() => setActivity(false)} />
      )}
    </>
  );
}
