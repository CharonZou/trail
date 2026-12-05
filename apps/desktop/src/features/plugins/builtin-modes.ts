import type { MarketPluginSummary, PluginSummary } from "@trail/shared";

/**
 * Modes Trail ships inside the app. They appear in the marketplace as official
 * built-ins so a fresh install can find them there, but there is nothing to
 * download: the card enables the bundled plugin and links to the mode center.
 */
export const BUILTIN_MODE_IDS: readonly string[] = ["pi.shell-orchestration"];

export function isBuiltinModeId(id: string): boolean {
  return BUILTIN_MODE_IDS.includes(id);
}

/**
 * Build the marketplace cards for the bundled modes from the real installed
 * plugin records, so version, state and permissions always match the host.
 * A mode the host does not report is simply absent instead of fabricated.
 */
export function builtinModeCards(plugins: readonly PluginSummary[]): MarketPluginSummary[] {
  const cards: MarketPluginSummary[] = [];
  for (const id of BUILTIN_MODE_IDS) {
    const plugin = plugins.find((item) => item.id === id);
    if (!plugin) continue;
    cards.push({
      id: plugin.id,
      name: plugin.name,
      description: plugin.description ?? "",
      author: plugin.author ?? "Trail",
      latestVersion: plugin.version,
      updatedAt: plugin.updatedAt ?? "",
      categories: [],
      permissionSummary: plugin.permissions ?? [],
      // Bundled code is shipped and signed with the app; the catalog tier does
      // not apply, so no verified badge is claimed here.
      verified: false,
      installable: false,
      installed: true,
      installedVersion: plugin.version,
      updateAvailable: false,
    });
  }
  return cards;
}
