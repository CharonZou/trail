/**
 * Workbench registry: the top-level surfaces the user can switch between from
 * the sidebar.
 *
 * The host owns only the built-in default surface. Every other workbench is
 * contributed by a loaded plugin through `contributes.workbenches`; the host
 * lists and mounts them but does not hard-code their UI here.
 */

import type { PluginWorkbenchMeta } from "@trail/shared";

/**
 * A sidebar-switchable surface address. The built-in home surface is
 * `"normal"`; plugin workbenches use the global ref `<pluginId>/<workbenchId>`.
 */
export type WorkbenchRef = string;

export const DEFAULT_WORKBENCH: WorkbenchRef = "normal";

export type BuiltinWorkbench = {
  ref: WorkbenchRef;
  /** i18n key for the built-in label. */
  titleKey: string;
  order: number;
  builtin: true;
};

export type WorkbenchEntry = {
  ref: WorkbenchRef;
  /** i18n key for built-in workbenches; absent for plugin workbenches. */
  titleKey?: string;
  /** Already-localized label for plugin workbenches. */
  title?: string;
  /** Already-localized summary for the hub card / detail dialog. */
  description?: string;
  pluginId?: string;
  workbenchId?: string;
  /** Display name of the owning plugin, for the hub detail source line. */
  pluginName?: string;
  icon?: string;
  order: number;
  builtin: boolean;
  /** Id of the plugin session source this workbench's sessions hang under. */
  sessionSource?: string;
  /** Host-owned React surface; no plugin HTML entry is mounted. */
  native?: boolean;
  /** Declared capability tags: orchestration / approval / im / knowledge ... */
  capabilities: string[];
  /** Optional default secondary route inside the workbench entry. */
  defaultRoute?: string;
  /**
   * True when the workbench ships a whole front-end bundle and covers the
   * entire application surface, leaving the host only a way back to the hub.
   */
  shell?: boolean;
};

export const BUILTIN_WORKBENCHES: readonly BuiltinWorkbench[] = [
  { ref: DEFAULT_WORKBENCH, titleKey: "workbench.normal", order: 10, builtin: true },
];

/** Merge built-in surfaces with plugin-contributed ones, stable ordered. */
export function mergeWorkbenches(
  plugins: readonly PluginWorkbenchMeta[],
): WorkbenchEntry[] {
  const entries: WorkbenchEntry[] = BUILTIN_WORKBENCHES.map((builtin) => ({
    ref: builtin.ref,
    titleKey: builtin.titleKey,
    order: builtin.order,
    builtin: true,
    capabilities: [],
  }));

  for (const plugin of plugins) {
    entries.push({
      ref: plugin.ref,
      title: plugin.title,
      description: plugin.description,
      pluginId: plugin.pluginId,
      workbenchId: plugin.workbenchId,
      pluginName: plugin.pluginName,
      icon: plugin.icon,
      order: plugin.order,
      builtin: false,
      sessionSource: plugin.sessionSource,
      native: plugin.native === true,
      capabilities: plugin.capabilities,
      defaultRoute: plugin.defaultRoute,
      shell: plugin.shell === true,
    });
  }

  return entries.sort((a, b) => {
    // The built-in default surface always leads the switcher; plugin
    // workbenches then follow their declared order, then ref for stability.
    if (a.builtin !== b.builtin) return a.builtin ? -1 : 1;
    return a.order - b.order || a.ref.localeCompare(b.ref);
  });
}

/**
 * How a mode can be taken away from the hub.
 *
 * A plugin the user installed can be uninstalled for real. A bundled build
 * plugin cannot (ADR 0241): removing it means disabling it, which drops it
 * from the contributed list and hands the app back to the default surface.
 */
export type WorkbenchRemoval = "uninstall" | "disable" | null;

export function workbenchRemoval(
  plugin: { bundled?: boolean; source?: string } | undefined,
): WorkbenchRemoval {
  if (!plugin) return null;
  if (!plugin.bundled && plugin.source !== "builtin") return "uninstall";
  return "disable";
}

/** Look up a known entry by ref, or undefined when absent. */
export function findWorkbench(
  ref: WorkbenchRef,
  known: readonly WorkbenchEntry[],
): WorkbenchEntry | undefined {
  return known.find((entry) => entry.ref === ref);
}

/**
 * The orchestration mode is a Trail-owned set of routes, stores and React
 * modules. The plugin contributes the mode and its lifecycle, never a second
 * application shell or router.
 */
export const ORCHESTRATION_WORKBENCH_REF = "pi.shell-orchestration/orchestration";

export function isOrchestrationWorkbench(entry: WorkbenchEntry | undefined): boolean {
  return entry?.ref === ORCHESTRATION_WORKBENCH_REF && entry.native === true;
}

/**
 * Normalize an untrusted persisted / raw ref against the known entries,
 * falling back to the default surface on any miss.
 */
export function resolveWorkbenchRef(
  value: unknown,
  known: readonly WorkbenchEntry[],
): WorkbenchRef {
  if (typeof value !== "string") return DEFAULT_WORKBENCH;
  return findWorkbench(value, known) ? value : DEFAULT_WORKBENCH;
}
