import type { ActivityItem } from "./provider.ts";
import { redactSecrets } from "./transcript.ts";

/**
 * MC-1 (docs/mission-control.md §C): what the Mission Control can say about a run WITHOUT opening its conversation.
 *
 *  - objective : the operator's own prompt, as an excerpt (first 200 characters, whitespace collapsed). It is what was asked,
 *                never an interpretation of what the agent understood. Recorded once, when the run is created, for every
 *                provider (P-MC2: also Codex, whose conversation otherwise stays only with the provider).
 *  - current   : the most recent activity item the provider reported as STARTED and not yet completed (command, tool, file).
 *                Shown only while the run itself is active; it is "what the agent reported doing now", not a phase N of M.
 *  - last      : the most recent activity item the provider reported as COMPLETED, with its status and time.
 *  - counts    : completed items, commands (and how many failed), file changes; the paths touched (bounded).
 *  - result    : excerpt of the last complete agent message (displayed only for a completed run).
 *
 * Nothing here is inferred: no percentage, no ETA, no "next step" of the agent (no provider declares one). Every stored
 * string passes through the transcript secret redaction and is bounded; tool OUTPUT is never stored (only the command line,
 * the tool name with its short hint, and file paths — the same rule as the E3.1 transcript).
 */
export const PROGRESS_LIMITS = Object.freeze({ objective: 200, hint: 160, result: 240, tool: 64, files: 50, path: 512, completedIds: 5000 });

export type ProgressKind = "agent_message" | "reasoning" | "command" | "file_change" | "tool" | "plan" | "other";
export const PROGRESS_KINDS: readonly ProgressKind[] = ["agent_message", "reasoning", "command", "file_change", "tool", "plan", "other"];
export type ProgressStatus = "completed" | "failed" | "declined";

export interface Excerpt { text: string; truncated: boolean }
export interface ProgressActivity { kind: ProgressKind; tool: string | null; hint: string | null }
export interface RunProgress {
  runId: string;
  objective: Excerpt | null;
  current: (ProgressActivity & { itemId: string; since: string }) | null;
  last: (ProgressActivity & { status: ProgressStatus | null; at: string }) | null;
  itemsCompleted: number;
  commands: number;
  commandsFailed: number;
  fileChanges: number;
  files: string[];
  result: Excerpt | null;
  /** The run went `unknown` at some point: what is recorded is only what the Cockpit observed before it lost the run. */
  partial: boolean;
  updatedAt: string;
}

/** Redacted, whitespace-collapsed, bounded excerpt; null for nothing to show. Redaction runs BEFORE the cut. */
export function excerpt(value: unknown, max: number): Excerpt | null {
  if (typeof value !== "string") return null;
  const flat = redactSecrets(value.replaceAll("\0", "")).replace(/\s+/g, " ").trim();
  if (!flat) return null;
  return flat.length > max ? { text: `${flat.slice(0, max - 1)}…`, truncated: true } : { text: flat, truncated: false };
}

export function objectiveExcerpt(prompt: string): Excerpt | null { return excerpt(prompt, PROGRESS_LIMITS.objective); }

function kindOf(item: ActivityItem): ProgressKind | null {
  if (item.kind === "user_message" || item.kind === "approval") return null; // the prompt is the objective; approvals have their own flow
  return (PROGRESS_KINDS as readonly string[]).includes(item.kind) ? item.kind as ProgressKind : "other";
}

/**
 * What an item says about the work, without content: the command line, the first file, or the tool with its short hint.
 * The hint of a tool comes ONLY from its started form: on completion a provider may put the tool's RESULT in `text`
 * (the E3.1 transcript has the same rule), so `phase: "completed"` never reads it.
 */
export function activityOf(item: ActivityItem, phase: "started" | "completed" = "started"): ProgressActivity | null {
  const kind = kindOf(item);
  if (!kind) return null;
  const tool = excerpt(item.tool, PROGRESS_LIMITS.tool)?.text ?? null;
  let hint: Excerpt | null = null;
  if (kind === "command") hint = excerpt(item.command, PROGRESS_LIMITS.hint);
  else if (kind === "file_change") {
    const files = item.files.filter(file => typeof file === "string" && file.length > 0);
    hint = files.length ? excerpt(files.length > 1 ? `${files[0]} (+${files.length - 1})` : files[0], PROGRESS_LIMITS.hint) : null;
  } else if (kind === "tool" && phase === "started") hint = excerpt(item.text, PROGRESS_LIMITS.hint); // pattern, path, url, description
  // agent_message / reasoning / plan / other: no hint (their text is conversation content, kept only where it already was)
  return { kind, tool, hint: hint?.text ?? null };
}

function statusOf(item: ActivityItem): ProgressStatus | null {
  return item.status === "completed" || item.status === "failed" || item.status === "declined" ? item.status : null;
}

export function emptyProgress(runId: string, at: string, objective: Excerpt | null = null): RunProgress {
  return { runId, objective, current: null, last: null, itemsCompleted: 0, commands: 0, commandsFailed: 0, fileChanges: 0, files: [], result: null, partial: false, updatedAt: at };
}

/**
 * Pure transition: the progress after one `run.item` event. `seen` holds the ids of items already counted as completed for
 * this run (a repeated completion is never counted twice). Returns null when the event changes nothing worth writing.
 */
export function applyItem(previous: RunProgress, item: ActivityItem, phase: "started" | "completed", at: string, seen: Set<string>): RunProgress | null {
  const finished = phase === "completed" || item.status === "completed" || item.status === "failed" || item.status === "declined";
  let activity = activityOf(item, finished ? "completed" : "started");
  if (!activity) return null;
  if (!finished) return { ...previous, current: { ...activity, itemId: item.id, since: at }, updatedAt: at };
  // A completed tool keeps the hint it had when it started (same item), never anything from its completed form.
  if (activity.kind === "tool" && previous.current?.itemId === item.id) activity = { ...activity, hint: previous.current.hint };
  if (seen.has(item.id)) {
    // Claude re-emits the SAME message id with the accumulated text for every text block: the newer form replaces the older
    // (last activity time, result excerpt) but is never counted again. Any other repeated completion changes nothing.
    if (activity.kind !== "agent_message" && activity.kind !== "reasoning") return null;
    const again: RunProgress = { ...previous, last: { ...activity, status: statusOf(item), at }, updatedAt: at };
    if (activity.kind === "agent_message") { const result = excerpt(item.text, PROGRESS_LIMITS.result); if (result) again.result = result; }
    return again;
  }
  if (seen.size < PROGRESS_LIMITS.completedIds) seen.add(item.id);
  const next: RunProgress = { ...previous, last: { ...activity, status: statusOf(item), at }, itemsCompleted: previous.itemsCompleted + 1, updatedAt: at };
  if (previous.current?.itemId === item.id) next.current = null;
  if (activity.kind === "command") {
    next.commands += 1;
    if (item.status === "failed" || (Number.isSafeInteger(item.exitCode) && item.exitCode !== 0)) next.commandsFailed += 1;
  }
  if (activity.kind === "file_change") {
    next.fileChanges += 1;
    const files = new Set(previous.files);
    for (const file of item.files) {
      if (files.size >= PROGRESS_LIMITS.files) break;
      const path = excerpt(file, PROGRESS_LIMITS.path)?.text;
      if (path) files.add(path);
    }
    next.files = [...files];
  }
  if (activity.kind === "agent_message") {
    const result = excerpt(item.text, PROGRESS_LIMITS.result);
    if (result) next.result = result;
  }
  return next;
}
