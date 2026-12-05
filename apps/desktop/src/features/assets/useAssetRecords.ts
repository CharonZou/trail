import { useCallback } from "react";
import type { AssetRecords } from "@trail/shared";
import { api } from "../../lib/api";
import { useAppStore } from "../../stores/app-store";
import { useHostCollection } from "../../hooks/use-host-collection";
import type { AgentProjectOption } from "../../components/settings/AgentCapabilityLayout";

const EMPTY_RECORDS: AssetRecords = {
  profiles: [],
  affects: [],
  experiences: [],
  journals: [],
  benchmarks: [],
};

/**
 * Read-only aggregation over the five asset center modules. The page shares one
 * collection across its lazy-mounted panels; the host owns the tables, so these
 * fetches only list records and never mutate them.
 */
export function useAssetRecords(project: AgentProjectOption | null) {
  const showToast = useAppStore((state) => state.showToast);
  const projectPath = project?.path ?? undefined;

  const fetchRecords = useCallback(async () => {
    const [profiles, affects, experiences, journals, benchmarks] = await Promise.all([
      api.assetListProfiles(projectPath),
      api.assetListAffects(projectPath),
      api.assetListExperiences(projectPath),
      api.assetListJournals(projectPath),
      api.assetListBenchmarks(projectPath),
    ]);
    return {
      profiles: profiles.profiles ?? [],
      affects: affects.affects ?? [],
      experiences: experiences.experiences ?? [],
      journals: journals.journals ?? [],
      benchmarks: benchmarks.benchmarks ?? [],
    };
  }, [projectPath]);

  return useHostCollection(
    fetchRecords,
    EMPTY_RECORDS,
    (error) =>
      showToast(error instanceof Error ? error.message : String(error), { variant: "error" }),
  );
}
