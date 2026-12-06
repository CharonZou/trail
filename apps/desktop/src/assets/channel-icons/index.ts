import type { ImChannelKind } from "@trail/shared";
import iconTelegram from "./icon-telegram.png";
import iconWeixin from "./icon-weixin.png";
import iconFeishu from "./icon-feishu.png";
import iconDingding from "./icon-dingding.png";
import iconDiscord from "./icon-discord.png";
import iconWecom from "./icon-wecom.png";

/**
 * Brand logos for messaging channels. Feishu and Lark share the Feishu mark;
 * channels without a PNG (webhook, slack) fall back to a lucide icon in the
 * UI layer.
 */
export const CHANNEL_LOGO: Partial<Record<ImChannelKind, string>> = {
  telegram: iconTelegram,
  weixin: iconWeixin,
  feishu: iconFeishu,
  lark: iconFeishu,
  dingding: iconDingding,
  discord: iconDiscord,
  wecom: iconWecom,
};
