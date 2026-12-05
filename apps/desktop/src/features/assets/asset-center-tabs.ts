export type AssetCenterTab =
  | "overview"
  | "profile"
  | "affect"
  | "memory"
  | "experience"
  | "journal"
  | "manage"
  | "benchmark";

/**
 * Tabs whose panels still show a placeholder until their backing entities land
 * in host-core. The overview, memory and managed-capability panels are backed
 * by existing assets; the profile, affect, experience, journal and benchmark
 * modules now render read-only lists over the v37 asset tables.
 */
export const PLACEHOLDER_ASSET_TABS: ReadonlySet<AssetCenterTab> = new Set([]);
