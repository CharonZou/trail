import type { ComponentType } from "react";
import { cx } from "../../components/ui";
import {
  IconActivity,
  IconAudio,
  IconBot,
  IconClock,
  IconFileText,
  IconFlask,
  IconGlobe,
  IconImage,
  IconMonitor,
  IconPalette,
  IconPlug,
  IconSearch,
  IconShield,
  IconSparkles,
  IconTerminal,
  IconVideo,
  IconWorkflow,
} from "../../components/icons";
import { builtinModeArt } from "./builtin-mode-art";
import { pluginMark, type PluginGlyphId } from "./plugin-mark";

const GLYPH_ICONS: Record<PluginGlyphId, ComponentType<{ size?: number }>> = {
  workflow: IconWorkflow,
  sparkles: IconSparkles,
  flask: IconFlask,
  chart: IconActivity,
  note: IconFileText,
  search: IconSearch,
  palette: IconPalette,
  terminal: IconTerminal,
  video: IconVideo,
  image: IconImage,
  audio: IconAudio,
  bot: IconBot,
  shield: IconShield,
  plug: IconPlug,
  monitor: IconMonitor,
  globe: IconGlobe,
  clock: IconClock,
};

/**
 * One plugin tile: the bundled mode artwork when the plugin ships real art,
 * otherwise the deterministic glyph tile from `plugin-mark`.
 *
 * The paint is inline on purpose — identity colours are fixed per plugin and
 * must not follow the theme (same rule as the recent-project tiles), so they
 * are not `--ds-*` surfaces.
 */
export function PluginMark({
  id,
  name,
  categories,
  size = 34,
  className,
}: {
  id: string;
  name?: string;
  categories?: readonly string[];
  size?: number;
  className?: string;
}) {
  const art = builtinModeArt(id);
  const paint = pluginMark(id, name ?? "", categories);
  const Glyph = GLYPH_ICONS[paint.glyph];
  return (
    <span
      className={cx("plugin-mark", art && "has-art", className)}
      aria-hidden
      style={art ? undefined : { background: paint.background, color: paint.color }}
    >
      {art ? (
        <img className="plugin-mark-art" src={art} alt="" />
      ) : (
        <Glyph size={Math.round(size * 0.55)} />
      )}
    </span>
  );
}
