/**
 * Persisted preference for the active sidebar workbench surface.
 *
 * This layer only stores and restores the raw ref string; validating it against
 * the currently known built-in / plugin workbenches happens in the store, so a
 * plugin whose workbench disappeared falls back to the default surface there.
 */

export const WORKBENCH_PREFERENCE_KEY = "pi.desktop.workbench";

const FALLBACK_WORKBENCH = "normal";

function storage(): Storage | null {
  try {
    return typeof globalThis !== "undefined" && "localStorage" in globalThis
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

/** Read the persisted workbench ref, falling back to the default on any bad value. */
export function loadWorkbenchRef(): string {
  const store = storage();
  if (!store) return FALLBACK_WORKBENCH;
  try {
    const raw = store.getItem(WORKBENCH_PREFERENCE_KEY);
    const parsed = raw ? JSON.parse(raw) : undefined;
    return typeof parsed === "string" && parsed.trim()
      ? parsed
      : FALLBACK_WORKBENCH;
  } catch {
    return FALLBACK_WORKBENCH;
  }
}

/** Persist the active workbench ref. Best effort; never blocks the app. */
export function saveWorkbenchRef(ref: string): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(WORKBENCH_PREFERENCE_KEY, JSON.stringify(ref));
  } catch {
    // Preferences are best effort.
  }
}
