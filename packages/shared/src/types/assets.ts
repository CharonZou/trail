/**
 * Asset center domain wire types (schema v37).
 *
 * These mirror the `assets.*` RPC results exactly; the desktop renders them
 * without re-deriving counts or status. Cross-entity references (tasks,
 * sessions, runs) are stored as ids only.
 */

export type AssetProfileScope = "global" | "project";
export type AssetSubjectType = "user" | "role";

export type AssetProfile = {
  id: string;
  scope: AssetProfileScope | string;
  projectPath: string;
  subjectType: AssetSubjectType | string;
  subjectCode: string;
  title: string;
  basicJson: Record<string, unknown>;
  preferenceJson: Record<string, unknown>;
  habitJson: Record<string, unknown>;
  summary: string;
  createdAt: string;
  updatedAt: string;
};

export type AssetAffectValence = "positive" | "neutral" | "negative";

export type AssetAffect = {
  id: string;
  scope: string;
  projectPath: string;
  subjectType: string;
  subjectCode: string;
  valence: AssetAffectValence | string;
  /** 1 (low) to 5 (high). */
  intensity: number;
  note: string;
  sourceSessionId: string;
  recordedAt: string;
};

export type AssetExperienceStatus = "active" | "archived";

export type AssetExperience = {
  id: string;
  projectPath: string;
  title: string;
  body: string;
  sourceTaskId: string;
  sourceSessionId: string;
  tagsJson: string[];
  reuseCount: number;
  status: AssetExperienceStatus | string;
  createdAt: string;
  updatedAt: string;
};

export type AssetJournal = {
  id: string;
  projectPath: string;
  periodStart: string | null;
  periodEnd: string | null;
  summary: string;
  improvementsJson: string[];
  relatedExperienceIdsJson: string[];
  createdAt: string;
};

export type AssetBenchmarkModule =
  | "quality"
  | "performance"
  | "security"
  | "business";
export type AssetBenchmarkStatus = "pass" | "warn" | "fail";

export type AssetBenchmark = {
  id: string;
  projectPath: string;
  module: AssetBenchmarkModule | string;
  metricKey: string;
  metricLabel: string;
  score: number | null;
  status: AssetBenchmarkStatus | string;
  detailJson: Record<string, unknown>;
  sourceRunId: string;
  measuredAt: string;
};

/** Aggregated read-only collection returned by the five list RPCs. */
export type AssetRecords = {
  profiles: AssetProfile[];
  affects: AssetAffect[];
  experiences: AssetExperience[];
  journals: AssetJournal[];
  benchmarks: AssetBenchmark[];
};
