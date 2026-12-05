/**
 * Deterministic identity marks for plugins that ship no artwork.
 *
 * The marketplace deliberately does not fetch remote icons (untrusted input and
 * an extra network dependency per card), so every plugin gets a consistent,
 * locally rendered tile instead of a plain letter: a glyph chosen from the
 * plugin's own words plus a stable colour family. The choice only depends on
 * id / name / categories, so a card and its detail sheet always agree and a
 * plugin keeps the same mark across restarts.
 */

export const PLUGIN_GLYPHS = [
  "workflow",
  "sparkles",
  "flask",
  "chart",
  "note",
  "search",
  "palette",
  "terminal",
  "video",
  "image",
  "audio",
  "bot",
  "shield",
  "plug",
  "monitor",
  "globe",
  "clock",
] as const;

export type PluginGlyphId = (typeof PLUGIN_GLYPHS)[number];

/**
 * Ordered rules: the first match wins, so the more specific a capability is,
 * the earlier it must appear. `接入` sits under `plug`, but an AI plugin that
 * also says `接入` matches `sparkles` first because model work is what the
 * user recognises.
 */
const RULES: ReadonlyArray<readonly [PluginGlyphId, RegExp]> = [
  ["workflow", /编排|orchestr|工作流|workflow|自动化|automation|pipeline/i],
  ["flask", /test|warden|测试|pytest|jest|vitest|spec\b|断言/i],
  ["chart", /用量|额度|quota|usage|统计|计量|账|billing|budget|余额/i],
  ["palette", /主题|theme|配色|palette|外观|design|设计|css|样式/i],
  ["sparkles", /\bai\b|gpt|llm|模型|model|智能|agent|prompt|推理|embedding|向量/i],
  ["video", /video|视频|剪辑|剪映|字幕|capcut|ffmpeg/i],
  ["image", /image|图片|图像|截图|screenshot|\bocr\b|绘图|画布/i],
  ["audio", /音频|audio|music|音乐|语音|\btts\b|\basr\b|录音|播客/i],
  ["note", /便签|note|笔记|markdown|文档|\bdoc\b|写作|write|journal|日记|备忘/i],
  ["search", /search|搜索|检索|research|爬|scrape|crawl/i],
  ["terminal", /code|代码|vscode|终端|terminal|shell|git\b|构建|build|cli\b/i],
  ["shield", /安全|security|权限|permission|sandbox|隐私|privacy|审计/i],
  ["monitor", /桌面|desktop|系统|system|窗口|window|monitor|进程|性能/i],
  ["clock", /定时|schedule|cron|提醒|remind|闹钟|时间轴|timer/i],
  ["globe", /browser|浏览器|网页|\bweb\b|globe|http|代理|proxy|网络/i],
  ["bot", /\bbot\b|机器人|角色|role|persona|人格/i],
  ["plug", /\bmcp\b|connector|连接|接入|集成|hook|webhook|\bapi\b|网关|gateway/i],
];

/** Family hue per glyph; a per-plugin offset keeps siblings distinguishable. */
const FAMILY_HUE: Record<PluginGlyphId, number> = {
  workflow: 258,
  sparkles: 284,
  flask: 152,
  chart: 194,
  note: 34,
  search: 205,
  palette: 330,
  terminal: 222,
  video: 352,
  image: 300,
  audio: 172,
  bot: 12,
  shield: 238,
  plug: 20,
  monitor: 214,
  globe: 186,
  clock: 44,
};

const FALLBACK: readonly PluginGlyphId[] = ["sparkles", "plug", "note", "terminal"];

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function pluginGlyph(
  id: string,
  name = "",
  categories: readonly string[] = [],
): PluginGlyphId {
  const haystack = [name, id, ...categories].join(" ");
  for (const [glyph, pattern] of RULES) {
    if (pattern.test(haystack)) return glyph;
  }
  return FALLBACK[hash(id) % FALLBACK.length];
}

export interface PluginMarkPaint {
  glyph: PluginGlyphId;
  /** Inline paint for the tile; see PluginMark for why it is not a token. */
  background: string;
  color: string;
}

/**
 * Tile paint. Fixed per-plugin hues (like the recent-project tiles) rather than
 * `--ds-*` surfaces: these are identity colours, not UI chrome, and must read
 * the same in every theme while the ink stays light over them.
 */
export function pluginMark(id: string, name = "", categories: readonly string[] = []): PluginMarkPaint {
  const glyph = pluginGlyph(id, name, categories);
  const offset = (hash(`${id}:${glyph}`) % 25) - 12;
  const hue = (FAMILY_HUE[glyph] + offset + 360) % 360;
  const deep = (hue + 16) % 360;
  return {
    glyph,
    background: `linear-gradient(145deg, hsl(${hue} 62% 57%), hsl(${deep} 60% 41%))`,
    color: "hsl(0 0% 100%)",
  };
}
