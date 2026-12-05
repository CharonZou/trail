import type { OrchestrationAutomationRun, OrchestrationTask } from "@trail/shared";
import { fromTrailStatus, toUnifiedTaskStatus } from "./task-status";

export type OrchestrationTrendPoint = {
  key: string;
  label: string;
  created: number;
  completed: number;
  failed: number;
};

export type OrchestrationSourcePoint = {
  id: "manual" | "automation" | "agent";
  count: number;
};

function localDayKey(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDay(value: string): string | null {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? localDayKey(new Date(timestamp)) : null;
}

/** Seven local calendar days ending at `now`, populated from authoritative tasks. */
export function buildOrchestrationTrend(
  tasks: readonly OrchestrationTask[],
  now = new Date(),
  locale = "zh-CN",
): OrchestrationTrendPoint[] {
  const points: OrchestrationTrendPoint[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    points.push({
      key: localDayKey(date),
      label: new Intl.DateTimeFormat(locale, { month: "2-digit", day: "2-digit" }).format(date),
      created: 0,
      completed: 0,
      failed: 0,
    });
  }
  const byDay = new Map(points.map((point) => [point.key, point]));
  for (const task of tasks) {
    const createdDay = parseDay(task.createdAt);
    if (createdDay && byDay.has(createdDay)) byDay.get(createdDay)!.created += 1;
    const status = toUnifiedTaskStatus(fromTrailStatus(task.status));
    if (status !== "completed" && status !== "failed") continue;
    const finishedDay = parseDay(task.updatedAt);
    if (finishedDay && byDay.has(finishedDay)) {
      byDay.get(finishedDay)![status] += 1;
    }
  }
  return points;
}

/** Task sources retain their original meaning instead of being demo percentages. */
export function buildOrchestrationSources(
  tasks: readonly OrchestrationTask[],
): OrchestrationSourcePoint[] {
  const result: OrchestrationSourcePoint[] = [
    { id: "manual", count: 0 },
    { id: "automation", count: 0 },
    { id: "agent", count: 0 },
  ];
  for (const task of tasks) {
    const source = task.source.trim().toLowerCase();
    const id = /automation|workflow|cron|webhook/.test(source)
      ? "automation"
      : /agent|employee|bot|role/.test(source) || Boolean(task.roleCode)
        ? "agent"
        : "manual";
    result.find((item) => item.id === id)!.count += 1;
  }
  return result;
}

export function automationSuccessRate(runs: readonly OrchestrationAutomationRun[]): number | null {
  if (!runs.length) return null;
  const succeeded = runs.filter((run) => run.status === "completed" || run.status === "succeeded").length;
  return Math.round((succeeded / runs.length) * 100);
}
