import type { Snapshot } from "./model.ts";
import type { LocalPrincipal, LocalSecurity } from "./local-security.ts";
import { ACTIVE_RUN_STATUSES, type RunRecord, type RuntimeStore } from "./runtime-store.ts";
import type { ExecutionService } from "./execution.ts";
import { buildDashboard, type AgentState } from "./dashboard.ts";
import type { RunProgress } from "./run-progress.ts";

/**
 * MC-1 (docs/mission-control.md §B.3, §C.3): the start screen. What every authorized project's agents are doing, from data the
 * Cockpit already holds, without opening a conversation.
 *
 * Read-only and cheap by construction: the RuntimeStore, the display cache of discovery and in-memory counters of the
 * ExecutionService. It never connects to a provider, never lists threads or reads a provider transcript, never starts a turn
 * and never renews the HTTP session. Authorization is exactly the dashboard's (it is built from it): grants ∧ not reserved;
 * reserved and revoked projects only appear as the dashboard already shows them (content-free attention items).
 *
 * Four things that must never be confused are reported separately for every agent:
 *   vm.state     — what MSB says about the machine (running / stopped / unknown), plus "orphaned" (no project directory);
 *   agent.state  — the dashboard projection of the latest run of the focused session (working, idle, …);
 *   run.status   — the durable state of that run (running, completed, unknown, …) with its reason code;
 *   run.result   — only for a COMPLETED run: an excerpt of the last agent message. Never a claim that the task is "done".
 */
export interface MissionControlInput {
  store: RuntimeStore;
  execution: ExecutionService | undefined;
  principal: LocalPrincipal;
  security: LocalSecurity;
  snapshot: Snapshot | null;
  discoveryError: string | null;
  source: "mock" | "host";
  ignored?: { not_agent_vm: number; invalid_project_name: number } | null;
  now?: Date;
}

interface DashboardVm {
  vm_name: string; project: string | null; provider: string | null; vm_state: "running" | "stopped" | "unknown"; orphaned: boolean; runnable: boolean;
  unsupported: "reserved" | "provider" | null; state: AgentState; next_step: string; session_id: string | null; run_id: string | null;
  last_activity: string | null; sessions: number;
}
interface DashboardShape {
  source: "mock" | "host"; observed_at: string | null; discovery_error: string | null; discovery: Record<string, unknown>; projects: string[];
  vms: DashboardVm[]; attention: Array<Record<string, unknown> & { project?: string | null }>; counts: Record<string, number>;
  reliability: Record<string, number | string> | null; cursor: number;
}

/** Window of the "ended recently" counts. Stated in the payload; the UI says "últimas 24 h", never "hoje". */
export const RECENT_WINDOW_MS = 24 * 60 * 60_000;
const ACTIVE_AGENT: ReadonlySet<AgentState> = new Set(["working", "blocked", "awaiting_approval"]);
const FILES_SHOWN = 10;

function runView(store: RuntimeStore, run: RunRecord, progress: RunProgress | null): Record<string, unknown> {
  const active = ACTIVE_RUN_STATUSES.includes(run.status);
  const metrics = store.metrics(run);
  return {
    run_id: run.runId, status: run.status, reason_code: run.reasonCode, created_at: run.createdAt, started_at: run.startedAt, ended_at: run.endedAt,
    // null = no excerpt recorded (run older than the v6 migration, or beyond the retention): the UI says so, never guesses one.
    objective: progress?.objective ? { text: progress.objective.text, truncated: progress.objective.truncated } : null,
    // "current" only while the run is active: after its end (or a restart, where it becomes `unknown`) nothing is "in progress".
    current: active && progress?.current ? { kind: progress.current.kind, tool: progress.current.tool, hint: progress.current.hint, since: progress.current.since } : null,
    last: progress?.last ? { kind: progress.last.kind, tool: progress.last.tool, hint: progress.last.hint, status: progress.last.status, at: progress.last.at } : null,
    counts: progress ? { items_completed: progress.itemsCompleted, commands: progress.commands, commands_failed: progress.commandsFailed,
      file_changes: progress.fileChanges, files_total: progress.files.length } : null,
    files: progress ? progress.files.slice(0, FILES_SHOWN) : [],
    // Only a completed run has a "result"; a failed/interrupted/unknown one never shows its last message as an outcome.
    result: run.status === "completed" && progress?.result ? { text: progress.result.text, truncated: progress.result.truncated } : null,
    progress_recorded: progress !== null,
    // The run went `unknown` at some point: counts, files and the result excerpt are only what was observed before the loss.
    progress_partial: progress?.partial ?? false,
    metrics: { input_tokens: metrics.inputTokens, output_tokens: metrics.outputTokens, cached_input_tokens: metrics.cachedInputTokens,
      token_scope: metrics.tokenScope, duration_ms: metrics.durationMs },
  };
}

export function buildMissionControl(input: MissionControlInput): Record<string, unknown> {
  const dashboard = buildDashboard(input) as unknown as DashboardShape;
  const { store } = input;
  const now = input.now ?? new Date();
  const grants = [...input.principal.grants].filter(project => input.security.allows(input.principal, project));
  const since = new Date(now.getTime() - RECENT_WINDOW_MS).toISOString();

  const agents = dashboard.vms.map(vm => {
    const run = vm.run_id ? store.getRun(vm.run_id) : null;
    return {
      vm_name: vm.vm_name, provider: vm.provider, project: vm.project,
      vm: { state: vm.vm_state, orphaned: vm.orphaned, runnable: vm.runnable, unsupported: vm.unsupported },
      agent: { state: vm.state, next_step: vm.next_step, active: ACTIVE_AGENT.has(vm.state) },
      session_id: vm.session_id, sessions: vm.sessions, last_activity: vm.last_activity,
      run: run ? runView(store, run, store.runProgress(run.runId)) : null,
    };
  });
  const byProject = new Map<string, typeof agents>();
  for (const agent of agents) {
    const key = agent.project ?? "";
    if (!byProject.has(key)) byProject.set(key, []);
    byProject.get(key)!.push(agent);
  }
  const attentionByProject = new Map<string, number>();
  for (const item of dashboard.attention) {
    if (typeof item.project === "string") attentionByProject.set(item.project, (attentionByProject.get(item.project) ?? 0) + 1);
  }
  // Every AUTHORIZED project is listed, even without an observed VM or a session (e.g. while discovery is down): an authorized
  // project never silently disappears. Unauthorized/reserved ones never get a card (their VMs are not in the dashboard either).
  for (const project of grants) if (!byProject.has(project)) byProject.set(project, []);
  const projects = [...byProject].filter(([name]) => name !== "" && grants.includes(name)).sort((a, b) => a[0].localeCompare(b[0])).map(([name, members]) => ({
    name, attention: attentionByProject.get(name) ?? 0, agents: members,
  }));
  const observed = input.snapshot !== null;
  const runs = store.runCounts(grants, since);
  const reliability = dashboard.reliability;
  return {
    source: dashboard.source,
    host_verification: "not_verified",
    generated_at: now.toISOString(),
    observed_at: dashboard.observed_at,
    discovery_error: dashboard.discovery_error,
    summary: {
      // Four different things, never merged: machines on, agents with live work, runs not yet ended, runs that ended.
      // null = not observed now (discovery failed): never shown as zero.
      vms_running: observed ? agents.filter(agent => agent.vm.state === "running").length : null,
      vms_observed: observed ? agents.filter(agent => agent.vm.state !== "unknown").length : null,
      agents_active: agents.filter(agent => agent.agent.active).length,
      runs_active: runs.active,
      recent: { window_ms: RECENT_WINDOW_MS, since, completed: runs.completed, failed: runs.failed, interrupted: runs.interrupted, unknown: runs.unknown },
      attention: dashboard.attention.length,
    },
    attention: dashboard.attention,
    projects,
    health: {
      since: reliability?.since ?? null,
      reliability,
      discovery: dashboard.discovery,
    },
    cursor: dashboard.cursor,
  };
}
