import { useTranslation } from "react-i18next";
import {
  type AssetAffect,
  type AssetBenchmark,
  type AssetExperience,
  type AssetJournal,
  type AssetProfile,
  type AssetRecords,
} from "@trail/shared";
import { Badge } from "../../components/ui";
import type { AssetCenterTab } from "./asset-center-tabs";

type RecordView = {
  title: string;
  badge?: { label: string; tone?: "neutral" | "success" | "error" | "warning" };
  body?: string;
  meta?: string;
  tags?: string[];
};

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function profileView(record: AssetProfile): RecordView {
  return {
    title: record.title,
    badge: { label: record.scope },
    body: record.summary,
    meta: record.subjectCode
      ? `${record.subjectType}: ${record.subjectCode}`
      : record.subjectType,
  };
}

function affectView(record: AssetAffect): RecordView {
  const tone =
    record.valence === "positive"
      ? "success"
      : record.valence === "negative"
        ? "error"
        : "neutral";
  return {
    title: record.valence,
    badge: { label: `★ ${record.intensity}`, tone },
    body: record.note,
    meta: record.sourceSessionId ? `${record.subjectType}: ${record.subjectCode}` : undefined,
    tags: record.sourceSessionId ? [record.sourceSessionId] : undefined,
  };
}

function experienceView(record: AssetExperience): RecordView {
  return {
    title: record.title,
    badge: { label: record.status },
    body: record.body,
    tags: normalizeTags(record.tagsJson),
    meta: record.reuseCount > 0 ? `${record.reuseCount} 次复用` : undefined,
  };
}

function journalView(record: AssetJournal): RecordView {
  const period = record.periodStart && record.periodEnd ? `${record.periodStart} → ${record.periodEnd}` : undefined;
  return {
    title: period ?? record.createdAt,
    body: record.summary,
    tags: normalizeTags(record.improvementsJson),
    meta:
      record.relatedExperienceIdsJson.length > 0
        ? `${record.relatedExperienceIdsJson.length} 条关联经验`
        : undefined,
  };
}

function benchmarkView(record: AssetBenchmark): RecordView {
  const tone =
    record.status === "pass"
      ? "success"
      : record.status === "fail"
        ? "error"
        : "warning";
  return {
    title: record.metricLabel || record.metricKey,
    badge: { label: record.status, tone },
    meta: record.score !== null ? `${record.module}: ${record.score}` : record.module,
    tags: record.sourceRunId ? [record.sourceRunId] : undefined,
  };
}

function viewsFor(tab: AssetCenterTab, records: AssetRecords): RecordView[] {
  switch (tab) {
    case "profile":
      return records.profiles.map(profileView);
    case "affect":
      return records.affects.map(affectView);
    case "experience":
      return records.experiences.map(experienceView);
    case "journal":
      return records.journals.map(journalView);
    case "benchmark":
      return records.benchmarks.map(benchmarkView);
    default:
      return [];
  }
}

/**
 * Read-only list for the five asset center modules. The host owns the tables;
 * this panel renders whatever the list RPCs return and exposes no create or
 * edit action in stage A.
 */
export function AssetRecordsPanel({
  tab,
  records,
}: {
  tab: AssetCenterTab;
  records: AssetRecords;
}) {
  const { t } = useTranslation();
  const views = viewsFor(tab, records);

  if (views.length === 0) {
    return <div className="asset-panel-empty">{t("assets.noRecords")}</div>;
  }

  return (
    <div className="asset-record-list">
      {views.map((view, index) => (
        <article className="asset-record-card" key={`${view.title}-${index}`}>
          <div className="asset-record-card-head">
            <h3>{view.title}</h3>
            {view.badge ? <Badge tone={view.badge.tone ?? "neutral"}>{view.badge.label}</Badge> : null}
          </div>
          {view.body ? <p className="asset-record-card-body">{view.body}</p> : null}
          {view.tags && view.tags.length > 0 ? (
            <div className="asset-record-tags">
              {view.tags.map((tag) => (
                <span className="asset-record-tag" key={tag}>
                  {tag}
                </span>
              ))}
            </div>
          ) : null}
          {view.meta ? <p className="asset-record-card-meta">{view.meta}</p> : null}
        </article>
      ))}
    </div>
  );
}
