import orchestrationModeArt from "../../assets/workbench/orchestration-mode.png";

/**
 * Brand art per bundled mode. Third-party plugins keep the monogram glyph;
 * only modes Trail ships get a real mark so marketplace cards and the detail
 * sheet match the mode hub instead of showing a leftover character.
 *
 * Kept apart from `builtin-modes.ts` so the card-building model stays pure and
 * importable without the bundler's image loader.
 */
const BUILTIN_MODE_ART: Record<string, string> = {
  "pi.shell-orchestration": orchestrationModeArt,
};

export function builtinModeArt(id: string): string | undefined {
  return BUILTIN_MODE_ART[id];
}
