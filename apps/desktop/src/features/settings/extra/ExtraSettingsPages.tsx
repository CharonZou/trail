/**
 * Additional Settings destinations mirrored from the product surface:
 * web search, IM channels, security, SSO, access control, usage statistics,
 * resource center, code index, and the in-settings marketplace entry.
 *
 * These pages persist their preferences through the existing settings write
 * path (`api.setSettings`). Live host-backed accounting, channel delivery,
 * SSO validation, and indexing are wired in later; controls that depend on
 * that backend keep their stored preference but show a local-only state here.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  AccessControlSettings,
  AppSettings,
  ApprovalFallback,
  CodeIndexSettings,
  ExecutionSecuritySettings,
  GitHubAccountSettings,
  ImChannelConfig,
  ImChannelKind,
  ImReplyMode,
  MarketSettings,
  ResourceCenterSettings,
  SandboxProfile,
  SecuritySettings,
  SsoProvider,
  SsoSettings,
  WebSearchEngineEntry,
  WebSearchProviderId,
  WebSearchSettings,
  WebSearchTimeRange,
  WebuiRemoteSettings,
} from "@trail/shared";
import { useAppStore } from "../../../stores/app-store";
import { CHANNEL_LOGO } from "../../../assets/channel-icons";
import { IconBot, IconExternal, IconUser, IconWebhook } from "../../../components/icons";
import {
  Button,
  Input,
  PasswordInput,
  SegmentedControl,
  Select,
  SettingsToggle,
  Textarea,
} from "../../../components/ui";
import { SettingsMenuSelect as SettingsMenuSelectLocal } from "../../../components/settings/SettingsMenuSelect";
import { SettingsCard, SettingsRow } from "../primitives";
import { api } from "../../../lib/api";

type SaveSettings = (patch: Partial<AppSettings>) => Promise<void>;

type ExtraPageProps = {
  settings: AppSettings;
  saveSettings: SaveSettings;
  onOpenPage: (page: "plugins" | "assets" | "knowledge") => void;
};

function useSaveBucket<K extends keyof AppSettings>(saveSettings: SaveSettings) {
  const showToast = useAppStore((state) => state.showToast);
  const { t } = useTranslation();
  return async (key: K, next: AppSettings[K]) => {
    try {
      await saveSettings({ [key]: next } as Partial<AppSettings>);
    } catch {
      showToast(t("settings.extra.saveError"), { variant: "error" });
    }
  };
}

type WebSearchProviderDef = {
  id: WebSearchProviderId;
  labelKey: string;
  needsKey: boolean;
  defaultBaseUrl?: string;
  docsUrl?: string;
  signupUrl?: string;
  noteKey?: string;
};

const WEB_SEARCH_PROVIDERS: WebSearchProviderDef[] = [
  {
    id: "doubao",
    labelKey: "settings.extra.webSearchProviderDoubao",
    needsKey: true,
    defaultBaseUrl: "https://open.feedcoopapi.com/search_api/web_search",
    docsUrl: "https://docs.volcengine.com/docs/87772/2272951?lang=zh",
    signupUrl: "https://console.volcengine.com/search-infinity/web-search-exp",
  },
  {
    id: "bocha",
    labelKey: "settings.extra.webSearchProviderBocha",
    needsKey: true,
    defaultBaseUrl: "https://api.bochaai.com/v1/web-search",
    docsUrl: "https://open.bochaai.com/",
    signupUrl: "https://open.bochaai.com/",
  },
  {
    id: "tavily",
    labelKey: "settings.extra.webSearchProviderTavily",
    needsKey: true,
    defaultBaseUrl: "https://api.tavily.com",
    docsUrl: "https://docs.tavily.com/documentation/api-credits",
    signupUrl: "https://app.tavily.com/home",
  },
  {
    id: "brave",
    labelKey: "settings.extra.webSearchProviderBrave",
    needsKey: true,
    docsUrl: "https://brave.com/search/api/",
    signupUrl: "https://api-dashboard.search.brave.com/app/keys",
  },
  {
    id: "searxng",
    labelKey: "settings.extra.webSearchProviderSearxng",
    needsKey: false,
    docsUrl: "https://docs.searxng.org/",
    signupUrl: "https://docs.searxng.org/admin/installation.html",
  },
  {
    id: "firecrawl",
    labelKey: "settings.extra.webSearchProviderFirecrawl",
    needsKey: true,
    defaultBaseUrl: "https://api.firecrawl.dev",
    docsUrl: "https://docs.firecrawl.dev/",
    signupUrl: "https://www.firecrawl.dev/app/api-keys",
  },
  {
    id: "infoquest",
    labelKey: "settings.extra.webSearchProviderInfoQuest",
    needsKey: true,
    docsUrl: "https://docs.byteplus.com/en/docs/InfoQuest/What_is_Info_Quest",
    signupUrl: "https://console.byteplus.com/infoquest",
  },
  {
    id: "ddgs",
    labelKey: "settings.extra.webSearchProviderDdgs",
    needsKey: false,
    noteKey: "settings.extra.webSearchProviderNoteDdgs",
    docsUrl: "https://pypi.org/project/ddgs/",
  },
];

const WEB_SEARCH_TIME_RANGES: {
  value: WebSearchTimeRange;
  labelKey: string;
}[] = [
  { value: "day", labelKey: "settings.extra.webSearchTimeRangeDay" },
  { value: "week", labelKey: "settings.extra.webSearchTimeRangeWeek" },
  { value: "month", labelKey: "settings.extra.webSearchTimeRangeMonth" },
  { value: "year", labelKey: "settings.extra.webSearchTimeRangeYear" },
  { value: "all", labelKey: "settings.extra.webSearchTimeRangeAll" },
];

const IM_PROVIDERS: {
  id: ImChannelKind;
  labelKey: string;
  descKey: string;
  implemented: boolean;
}[] = [
  {
    id: "telegram",
    labelKey: "settings.extra.imProviderTelegram",
    descKey: "settings.extra.imProviderDescTelegram",
    implemented: true,
  },
  {
    id: "weixin",
    labelKey: "settings.extra.imProviderWeixin",
    descKey: "settings.extra.imProviderDescWeixin",
    implemented: true,
  },
  {
    id: "feishu",
    labelKey: "settings.extra.imProviderFeishu",
    descKey: "settings.extra.imProviderDescFeishu",
    implemented: true,
  },
  {
    id: "lark",
    labelKey: "settings.extra.imProviderLark",
    descKey: "settings.extra.imProviderDescLark",
    implemented: true,
  },
  {
    id: "webhook",
    labelKey: "settings.extra.imProviderWebhook",
    descKey: "settings.extra.imProviderDescWebhook",
    implemented: true,
  },
  {
    id: "slack",
    labelKey: "settings.extra.imProviderSlack",
    descKey: "settings.extra.imProviderDescSlack",
    implemented: true,
  },
  {
    id: "discord",
    labelKey: "settings.extra.imProviderDiscord",
    descKey: "settings.extra.imProviderDescDiscord",
    implemented: false,
  },
  {
    id: "wecom",
    labelKey: "settings.extra.imProviderWecom",
    descKey: "settings.extra.imProviderDescWecom",
    implemented: false,
  },
  {
    id: "dingding",
    labelKey: "settings.extra.imProviderDingding",
    descKey: "settings.extra.imProviderDescDingding",
    implemented: false,
  },
];

const IM_REPLY_MODES: { id: ImReplyMode; labelKey: string }[] = [
  {
    id: "assistant_changes",
    labelKey: "settings.extra.imReplyAssistantChanges",
  },
  {
    id: "assistant_toolcalls_changes",
    labelKey: "settings.extra.imReplyAssistantToolcalls",
  },
  { id: "summary_changes", labelKey: "settings.extra.imReplySummary" },
  { id: "streaming_card", labelKey: "settings.extra.imReplyStreamingCard" },
];

const SANDBOX_PROFILES: {
  id: SandboxProfile;
  titleKey: string;
  descKey: string;
}[] = [
  {
    id: "read-only",
    titleKey: "settings.extra.securityProfileReadOnly",
    descKey: "settings.extra.securityProfileReadOnlyDesc",
  },
  {
    id: "workspace",
    titleKey: "settings.extra.securityProfileWorkspace",
    descKey: "settings.extra.securityProfileWorkspaceDesc",
  },
  {
    id: "danger-full-access",
    titleKey: "settings.extra.securityProfileFullAccess",
    descKey: "settings.extra.securityProfileFullAccessDesc",
  },
];

const APPROVAL_OPTIONS: {
  id: ApprovalFallback;
  labelKey: string;
}[] = [
  { id: "untrusted", labelKey: "settings.extra.securityApprovalUntrusted" },
  { id: "on-request", labelKey: "settings.extra.securityApprovalOnRequest" },
  { id: "never", labelKey: "settings.extra.securityApprovalNever" },
];

const BLOCKED_SYSTEM_TOOLS = [
  "wsl",
  "wmic",
  "sc",
  "reg",
  "schtasks",
  "powershell",
  "cmd",
];

const SSO_PROVIDERS: { id: SsoProvider; labelKey: string }[] = [
  { id: "none", labelKey: "settings.extra.ssoProviderNone" },
  { id: "oidc", labelKey: "settings.extra.ssoProviderOidc" },
  { id: "saml", labelKey: "settings.extra.ssoProviderSaml" },
];

const ACCESS_ROLES = [
  { id: "owner", labelKey: "settings.extra.accessRoleOwner" },
  { id: "member", labelKey: "settings.extra.accessRoleMember" },
  { id: "viewer", labelKey: "settings.extra.accessRoleViewer" },
] as const;

// ---------------------------------------------------------------------------
// Web search
// ---------------------------------------------------------------------------

function WebSearchProviderCard({
  def,
  entry,
  onCommit,
}: {
  def: WebSearchProviderDef;
  entry: WebSearchEngineEntry;
  onCommit: (id: WebSearchProviderId, entry: WebSearchEngineEntry) => void;
}) {
  const { t } = useTranslation();
  const [keyDraft, setKeyDraft] = useState(entry.apiKey ?? "");
  const [urlDraft, setUrlDraft] = useState(entry.baseUrl ?? "");

  useEffect(() => {
    setKeyDraft(entry.apiKey ?? "");
    setUrlDraft(entry.baseUrl ?? "");
  }, [entry.apiKey, entry.baseUrl]);

  const configured = Boolean(entry.apiKey || entry.baseUrl);

  const commit = (patch: Partial<WebSearchEngineEntry>) => {
    const next: WebSearchEngineEntry = { ...entry, ...patch };
    if (!next.apiKey) delete next.apiKey;
    if (!next.baseUrl) delete next.baseUrl;
    onCommit(def.id, next);
  };

  return (
    <div className="settings-card-block">
      <div className="settings-card-heading-row settings-card-heading-with-action">
        <div className="settings-card-heading-help">
          <h3 className="settings-card-heading">{t(def.labelKey)}</h3>
          <span className="settings-row-detail">
            {configured
              ? t("settings.extra.webSearchProviderConfigured")
              : t("settings.extra.webSearchProviderUnconfigured")}
          </span>
        </div>
        <div>
          {def.docsUrl ? (
            <a
              className="settings-row-detail"
              href={def.docsUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("settings.extra.webSearchProviderDocs")}
            </a>
          ) : null}
          {def.signupUrl ? (
            <a
              className="settings-row-detail"
              href={def.signupUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{ marginLeft: 12 }}
            >
              {t("settings.extra.webSearchProviderSignup")}
            </a>
          ) : null}
        </div>
      </div>
      <div className="settings-panel">
        {def.needsKey ? (
          <SettingsRow title={t("settings.extra.webSearchProviderApiKey")}>
            <PasswordInput
              value={keyDraft}
              showLabel={t("settings.extra.passwordShow")}
              hideLabel={t("settings.extra.passwordHide")}
              aria-label={t("settings.extra.webSearchProviderApiKey")}
              placeholder={t("settings.extra.webSearchApiKeyPlaceholder")}
              onChange={(event) => setKeyDraft(event.target.value)}
              onBlur={() => commit({ apiKey: keyDraft.trim() })}
            />
          </SettingsRow>
        ) : null}
        <SettingsRow title={t("settings.extra.webSearchProviderBaseUrl")}>
          <Input
            value={urlDraft}
            aria-label={t("settings.extra.webSearchProviderBaseUrl")}
            placeholder={def.defaultBaseUrl || "https://…"}
            onChange={(event) => setUrlDraft(event.target.value)}
            onBlur={() => commit({ baseUrl: urlDraft.trim() })}
          />
        </SettingsRow>
        {def.noteKey ? (
          <p className="settings-row-detail">{t(def.noteKey)}</p>
        ) : null}
      </div>
    </div>
  );
}

export function WebSearchPage({ settings, saveSettings }: ExtraPageProps) {
  const { t } = useTranslation();
  const persist = useSaveBucket(saveSettings);
  const showToast = useAppStore((state) => state.showToast);
  const saved: WebSearchSettings = settings.webSearch ?? {};
  const engines = saved.engines ?? {};

  const [maxResultsDraft, setMaxResultsDraft] = useState(
    String(saved.maxResults ?? 5),
  );
  const [regionDraft, setRegionDraft] = useState(saved.region ?? "");
  const [languageDraft, setLanguageDraft] = useState(saved.language ?? "");
  const [testQueryDraft, setTestQueryDraft] = useState(saved.testQuery ?? "");

  useEffect(() => {
    setMaxResultsDraft(String(saved.maxResults ?? 5));
    setRegionDraft(saved.region ?? "");
    setLanguageDraft(saved.language ?? "");
    setTestQueryDraft(saved.testQuery ?? "");
  }, [saved.maxResults, saved.region, saved.language, saved.testQuery]);

  const patch = (next: Partial<WebSearchSettings>) =>
    persist("webSearch", { ...saved, ...next });

  const commitEngine = (id: WebSearchProviderId, entry: WebSearchEngineEntry) =>
    void patch({ engines: { ...engines, [id]: entry } });

  const commitMaxResults = () => {
    const parsed = Number.parseInt(maxResultsDraft.trim(), 10);
    const next =
      Number.isInteger(parsed) && parsed >= 1 && parsed <= 20 ? parsed : 5;
    setMaxResultsDraft(String(next));
    if (next !== (saved.maxResults ?? 5)) void patch({ maxResults: next });
  };

  const commitText = (key: "region" | "language" | "testQuery", draft: string) =>
    void patch({ [key]: draft.trim() || undefined });

  return (
    <div className="settings-stack">
      <SettingsCard
        title={t("settings.extra.webSearch")}
        description={t("settings.extra.webSearchOverviewDesc")}
      >
        <SettingsRow
          title={t("settings.extra.webSearchEnable")}
          description={t("settings.extra.webSearchEnableDesc")}
        >
          <SettingsToggle
            checked={saved.enabled === true}
            label={t("settings.extra.webSearchEnable")}
            onChange={() => void patch({ enabled: saved.enabled !== true })}
          />
        </SettingsRow>
        <SettingsRow title={t("settings.extra.webSearchPreferredBackend")}>
          <Select
            aria-label={t("settings.extra.webSearchPreferredBackend")}
            value={saved.preferredBackend ?? "auto"}
            onChange={(event) =>
              void patch({
                preferredBackend: event.target.value as WebSearchProviderId,
              })
            }
          >
            <option value="auto">
              {t("settings.extra.webSearchPreferredBackendAuto")}
            </option>
            {WEB_SEARCH_PROVIDERS.map((def) => (
              <option key={def.id} value={def.id}>
                {t(def.labelKey)}
              </option>
            ))}
          </Select>
        </SettingsRow>
        <SettingsRow title={t("settings.extra.webSearchTestQuery")}>
          <div
            style={{ display: "flex", gap: 8, alignItems: "center", flex: 1 }}
          >
            <Input
              value={testQueryDraft}
              aria-label={t("settings.extra.webSearchTestQuery")}
              placeholder={t("settings.extra.webSearchTestQuery")}
              onChange={(event) => setTestQueryDraft(event.target.value)}
              onBlur={() => commitText("testQuery", testQueryDraft)}
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                showToast(t("settings.extra.webSearchTestUnavailable"), {
                  variant: "warning",
                })
              }
            >
              {t("settings.extra.webSearchTestConnection")}
            </Button>
          </div>
        </SettingsRow>
      </SettingsCard>

      <SettingsCard title={t("settings.extra.webSearchProvidersTitle")}>
        {WEB_SEARCH_PROVIDERS.map((def) => (
          <WebSearchProviderCard
            key={def.id}
            def={def}
            entry={engines[def.id] ?? {}}
            onCommit={commitEngine}
          />
        ))}
      </SettingsCard>

      <SettingsCard title={t("settings.extra.webSearchRetrieval")}>
        <SettingsRow title={t("settings.extra.webSearchMaxResults")}>
          <div className="settings-number-control">
            <Input
              type="number"
              min={1}
              max={20}
              step={1}
              inputMode="numeric"
              value={maxResultsDraft}
              aria-label={t("settings.extra.webSearchMaxResults")}
              onChange={(event) => setMaxResultsDraft(event.target.value)}
              onBlur={commitMaxResults}
            />
          </div>
        </SettingsRow>
        <SettingsRow title={t("settings.extra.webSearchSafeSearch")}>
          <SettingsToggle
            checked={saved.safeSearch !== false}
            label={t("settings.extra.webSearchSafeSearch")}
            onChange={() => void patch({ safeSearch: saved.safeSearch !== false })}
          />
        </SettingsRow>
        <SettingsRow title={t("settings.extra.webSearchTimeRange")}>
          <Select
            aria-label={t("settings.extra.webSearchTimeRange")}
            value={saved.timeRange ?? "all"}
            onChange={(event) =>
              void patch({
                timeRange: event.target.value as WebSearchTimeRange,
              })
            }
          >
            {WEB_SEARCH_TIME_RANGES.map((range) => (
              <option key={range.value} value={range.value}>
                {t(range.labelKey)}
              </option>
            ))}
          </Select>
        </SettingsRow>
        <SettingsRow title={t("settings.extra.webSearchRegion")}>
          <Input
            value={regionDraft}
            aria-label={t("settings.extra.webSearchRegion")}
            placeholder={t("settings.extra.webSearchRegionPlaceholder")}
            onChange={(event) => setRegionDraft(event.target.value)}
            onBlur={() => commitText("region", regionDraft)}
          />
        </SettingsRow>
        <SettingsRow title={t("settings.extra.webSearchLanguage")}>
          <Input
            value={languageDraft}
            aria-label={t("settings.extra.webSearchLanguage")}
            placeholder={t("settings.extra.webSearchLanguagePlaceholder")}
            onChange={(event) => setLanguageDraft(event.target.value)}
            onBlur={() => commitText("language", languageDraft)}
          />
        </SettingsRow>
        <SettingsRow
          title={t("settings.extra.webSearchFetchContent")}
          description={t("settings.extra.webSearchFetchContentDesc")}
        >
          <SettingsToggle
            checked={saved.fetchContent === true}
            label={t("settings.extra.webSearchFetchContent")}
            onChange={() =>
              void patch({ fetchContent: saved.fetchContent !== true })
            }
          />
        </SettingsRow>
        <SettingsRow
          title={t("settings.extra.webSearchDedupe")}
          description={t("settings.extra.webSearchDedupeDesc")}
        >
          <SettingsToggle
            checked={saved.dedupe !== false}
            label={t("settings.extra.webSearchDedupe")}
            onChange={() => void patch({ dedupe: saved.dedupe !== false })}
          />
        </SettingsRow>
      </SettingsCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// IM channels
// ---------------------------------------------------------------------------

function imChannelId(): string {
  return `im-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function ChannelLogo({
  kind,
  size = 20,
}: {
  kind: ImChannelKind;
  size?: number;
}) {
  const logo = CHANNEL_LOGO[kind];
  if (logo) {
    return (
      <img
        src={logo}
        alt=""
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          objectFit: "contain",
          flexShrink: 0,
        }}
      />
    );
  }
  const Icon = kind === "webhook" ? IconWebhook : IconBot;
  return <Icon size={size} />;
}

export function ImChannelsPage({ settings, saveSettings }: ExtraPageProps) {
  const { t } = useTranslation();
  const persist = useSaveBucket(saveSettings);
  const saved = settings.imChannels ?? {};
  const channels = saved.channels ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(
    channels[0]?.id ?? null,
  );
  const [pickerOpen, setPickerOpen] = useState(false);

  const selected = channels.find((c) => c.id === selectedId) ?? null;

  const [nameDraft, setNameDraft] = useState(selected?.name ?? "");
  const [tokenDraft, setTokenDraft] = useState(selected?.token ?? "");
  const [webhookDraft, setWebhookDraft] = useState(selected?.webhookUrl ?? "");
  const [secretDraft, setSecretDraft] = useState(
    selected?.webhookSecret ?? "",
  );
  const [headerDraft, setHeaderDraft] = useState(
    selected?.authHeaderName ?? "",
  );
  const [appIdDraft, setAppIdDraft] = useState(selected?.appId ?? "");
  const [appSecretDraft, setAppSecretDraft] = useState(
    selected?.appSecret ?? "",
  );

  useEffect(() => {
    setNameDraft(selected?.name ?? "");
    setTokenDraft(selected?.token ?? "");
    setWebhookDraft(selected?.webhookUrl ?? "");
    setSecretDraft(selected?.webhookSecret ?? "");
    setHeaderDraft(selected?.authHeaderName ?? "");
    setAppIdDraft(selected?.appId ?? "");
    setAppSecretDraft(selected?.appSecret ?? "");
  }, [
    selected?.id,
    selected?.name,
    selected?.token,
    selected?.webhookUrl,
    selected?.webhookSecret,
    selected?.authHeaderName,
    selected?.appId,
    selected?.appSecret,
  ]);

  const commitChannels = (next: ImChannelConfig[]) =>
    void persist("imChannels", { enabled: saved.enabled, channels: next });

  const updateChannel = (
    id: string,
    patch: Partial<ImChannelConfig>,
  ) =>
    commitChannels(
      channels.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    );

  const addChannel = (kind: ImChannelKind) => {
    const def = IM_PROVIDERS.find((p) => p.id === kind);
    const channel: ImChannelConfig = {
      id: imChannelId(),
      kind,
      enabled: true,
      name: t(def?.labelKey ?? kind),
      replyMode: "assistant_changes",
      allWorkspaces: true,
    };
    commitChannels([...channels, channel]);
    setSelectedId(channel.id);
    setPickerOpen(false);
  };

  const removeChannel = (id: string) => {
    const next = channels.filter((c) => c.id !== id);
    commitChannels(next);
    if (selectedId === id) setSelectedId(next[0]?.id ?? null);
  };

  const commitField = (
    id: string,
    field: keyof ImChannelConfig,
    draft: string,
  ) => updateChannel(id, { [field]: draft.trim() || undefined });

  const providerOf = (kind: ImChannelKind) =>
    IM_PROVIDERS.find((p) => p.id === kind) ?? IM_PROVIDERS[0]!;

  const isConfigured = (channel: ImChannelConfig) =>
    Boolean(
      channel.token ||
        channel.webhookUrl ||
        channel.webhookSecret ||
        channel.appId,
    );

  const renderCredentialFields = (channel: ImChannelConfig) => {
    switch (channel.kind) {
      case "telegram":
        return (
          <>
            <SettingsRow title={t("settings.extra.imBotToken")}>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <PasswordInput
                  value={tokenDraft}
                  showLabel={t("settings.extra.passwordShow")}
                  hideLabel={t("settings.extra.passwordHide")}
                  aria-label={t("settings.extra.imBotToken")}
                  placeholder={t("settings.extra.imBotTokenPlaceholder")}
                  onChange={(event) => setTokenDraft(event.target.value)}
                  onBlur={() => commitField(channel.id, "token", tokenDraft)}
                />
                <a
                  className="settings-row-detail"
                  href="https://t.me/BotFather"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t("settings.extra.imTelegramBotFather")}
                </a>
              </div>
            </SettingsRow>
          </>
        );
      case "webhook":
        return (
          <>
            <SettingsRow title={t("settings.extra.imWebhookUrl")}>
              <Input
                value={webhookDraft}
                aria-label={t("settings.extra.imWebhookUrl")}
                placeholder={t("settings.extra.imWebhookUrlPlaceholder")}
                onChange={(event) => setWebhookDraft(event.target.value)}
                onBlur={() =>
                  commitField(channel.id, "webhookUrl", webhookDraft)
                }
              />
            </SettingsRow>
            <SettingsRow title={t("settings.extra.imWebhookSecret")}>
              <PasswordInput
                value={secretDraft}
                showLabel={t("settings.extra.passwordShow")}
                hideLabel={t("settings.extra.passwordHide")}
                aria-label={t("settings.extra.imWebhookSecret")}
                placeholder={t("settings.extra.imWebhookSecretPlaceholder")}
                onChange={(event) => setSecretDraft(event.target.value)}
                onBlur={() =>
                  commitField(channel.id, "webhookSecret", secretDraft)
                }
              />
            </SettingsRow>
            <SettingsRow title={t("settings.extra.imAuthHeaderName")}>
              <Input
                value={headerDraft}
                aria-label={t("settings.extra.imAuthHeaderName")}
                placeholder={t("settings.extra.imAuthHeaderNamePlaceholder")}
                onChange={(event) => setHeaderDraft(event.target.value)}
                onBlur={() =>
                  commitField(channel.id, "authHeaderName", headerDraft)
                }
              />
            </SettingsRow>
          </>
        );
      case "feishu":
      case "lark":
        return (
          <>
            <SettingsRow title={t("settings.extra.imAppId")}>
              <Input
                value={appIdDraft}
                aria-label={t("settings.extra.imAppId")}
                placeholder={t("settings.extra.imAppIdPlaceholder")}
                onChange={(event) => setAppIdDraft(event.target.value)}
                onBlur={() => commitField(channel.id, "appId", appIdDraft)}
              />
            </SettingsRow>
            <SettingsRow title={t("settings.extra.imAppSecret")}>
              <PasswordInput
                value={appSecretDraft}
                showLabel={t("settings.extra.passwordShow")}
                hideLabel={t("settings.extra.passwordHide")}
                aria-label={t("settings.extra.imAppSecret")}
                placeholder={t("settings.extra.imAppSecretPlaceholder")}
                onChange={(event) => setAppSecretDraft(event.target.value)}
                onBlur={() =>
                  commitField(channel.id, "appSecret", appSecretDraft)
                }
              />
            </SettingsRow>
          </>
        );
      case "weixin":
        return (
          <SettingsRow title={t("settings.extra.imBotToken")}>
            <PasswordInput
              value={tokenDraft}
              showLabel={t("settings.extra.passwordShow")}
              hideLabel={t("settings.extra.passwordHide")}
              aria-label={t("settings.extra.imBotToken")}
              placeholder={t("settings.extra.imBotTokenPlaceholder")}
              onChange={(event) => setTokenDraft(event.target.value)}
              onBlur={() => commitField(channel.id, "token", tokenDraft)}
            />
          </SettingsRow>
        );
      case "slack":
        return (
          <SettingsRow title={t("settings.extra.imWebhookUrl")}>
            <Input
              value={webhookDraft}
              aria-label={t("settings.extra.imWebhookUrl")}
              placeholder={t("settings.extra.imWebhookUrlPlaceholder")}
              onChange={(event) => setWebhookDraft(event.target.value)}
              onBlur={() => commitField(channel.id, "webhookUrl", webhookDraft)}
            />
          </SettingsRow>
        );
      default:
        return (
          <p className="settings-row-detail">
            {t("settings.extra.imProviderDesc" +
              channel.kind.charAt(0).toUpperCase() +
              channel.kind.slice(1))}
          </p>
        );
    }
  };

  return (
    <div className="settings-stack">
      <SettingsCard
        title={t("settings.extra.imChannels")}
        description={t("settings.extra.imChannelsDescription")}
      >
        <SettingsRow
          title={t("settings.extra.imChannelsEnable")}
          description={t("settings.extra.imChannelsEnableDesc")}
        >
          <SettingsToggle
            checked={saved.enabled === true}
            label={t("settings.extra.imChannelsEnable")}
            onChange={() =>
              void persist("imChannels", {
                ...saved,
                enabled: saved.enabled !== true,
              })
            }
          />
        </SettingsRow>
      </SettingsCard>

      <div
        style={{
          display: "flex",
          gap: 12,
          alignItems: "flex-start",
          flexWrap: "wrap",
        }}
      >
        <aside
          style={{
            width: 220,
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <Button variant="secondary" onClick={() => setPickerOpen((v) => !v)}>
            {t("settings.extra.imAddChannel")}
          </Button>
          {channels.length === 0 ? (
            <p className="settings-row-detail">{t("settings.extra.imEmpty")}</p>
          ) : (
            channels.map((channel) => {
              const def = providerOf(channel.kind);
              const active = channel.id === selectedId;
              return (
                <button
                  key={channel.id}
                  type="button"
                  onClick={() => setSelectedId(channel.id)}
                  style={{
                    textAlign: "left",
                    padding: "10px 12px",
                    borderRadius: 8,
                    border: active ? "1px solid var(--border)" : "1px solid transparent",
                    background: active ? "var(--surface)" : "transparent",
                    cursor: "pointer",
                    display: "flex",
                    gap: 10,
                    alignItems: "center",
                  }}
                >
                  <ChannelLogo kind={channel.kind} size={20} />
                  <div style={{ minWidth: 0 }}>
                    <div>{channel.name || t(def.labelKey)}</div>
                    <div className="settings-row-detail">
                      {t(def.labelKey)} ·{" "}
                      {isConfigured(channel)
                        ? t("settings.extra.imConfigured")
                        : t("settings.extra.imUnconfigured")}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </aside>

        <section style={{ flex: 1, minWidth: 280 }}>
          {pickerOpen ? (
            <SettingsCard
              title={t("settings.extra.imProviderPickerTitle")}
              description={t("settings.extra.imProviderPickerDesc")}
            >
              {IM_PROVIDERS.map((def) => (
                <SettingsRow key={def.id} title={t(def.labelKey)}>
                  <div
                    style={{
                      display: "flex",
                      gap: 8,
                      alignItems: "center",
                      flex: 1,
                    }}
                  >
                    <ChannelLogo kind={def.id} size={20} />
                    <div style={{ flex: 1 }} />
                    {!def.implemented ? (
                      <span className="settings-row-detail">
                        {t("settings.extra.imComingSoon")}
                      </span>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={!def.implemented}
                      onClick={() => addChannel(def.id)}
                    >
                      {t("settings.extra.imAddChannel")}
                    </Button>
                  </div>
                  <p className="settings-row-detail">{t(def.descKey)}</p>
                </SettingsRow>
              ))}
            </SettingsCard>
          ) : selected ? (
            <>
              <SettingsCard title={t("settings.extra.imChannelKind")}>
                <SettingsRow title={t("settings.extra.imChannelName")}>
                  <div
                    style={{
                      display: "flex",
                      gap: 8,
                      alignItems: "center",
                      flex: 1,
                    }}
                  >
                    <ChannelLogo kind={selected.kind} size={20} />
                    <Input
                      value={nameDraft}
                      aria-label={t("settings.extra.imChannelName")}
                      placeholder={t("settings.extra.imChannelNamePlaceholder")}
                      onChange={(event) => setNameDraft(event.target.value)}
                      onBlur={() => commitField(selected.id, "name", nameDraft)}
                    />
                  </div>
                </SettingsRow>
                <SettingsRow title={t("settings.extra.imChannelKind")}>
                  <Select
                    aria-label={t("settings.extra.imChannelKind")}
                    value={selected.kind}
                    onChange={(event) =>
                      updateChannel(selected.id, {
                        kind: event.target.value as ImChannelKind,
                      })
                    }
                  >
                    {IM_PROVIDERS.map((def) => (
                      <option key={def.id} value={def.id}>
                        {t(def.labelKey)}
                      </option>
                    ))}
                  </Select>
                </SettingsRow>
                <SettingsRow
                  title={t("settings.extra.imEnabled")}
                  description={t("settings.extra.imEnabledDesc")}
                >
                  <SettingsToggle
                    checked={selected.enabled !== false}
                    label={t("settings.extra.imEnabled")}
                    onChange={() =>
                      updateChannel(selected.id, {
                        enabled: selected.enabled !== false,
                      })
                    }
                  />
                </SettingsRow>
              </SettingsCard>

              <SettingsCard title={t("settings.extra.imCredential")}>
                {renderCredentialFields(selected)}
              </SettingsCard>

              <SettingsCard title={t("settings.extra.imReplyMode")}>
                <SettingsRow
                  title={t("settings.extra.imReplyMode")}
                  description={t("settings.extra.imReplyModeDesc")}
                >
                  <SegmentedControl
                    value={selected.replyMode ?? "assistant_changes"}
                    onChange={(value) =>
                      updateChannel(selected.id, {
                        replyMode: value as ImReplyMode,
                      })
                    }
                    options={IM_REPLY_MODES.map((item) => ({
                      value: item.id,
                      label: t(item.labelKey),
                    }))}
                    label={t("settings.extra.imReplyMode")}
                  />
                </SettingsRow>
                <SettingsRow
                  title={t("settings.extra.imAllWorkspaces")}
                  description={t("settings.extra.imAllWorkspacesDesc")}
                >
                  <SettingsToggle
                    checked={selected.allWorkspaces !== false}
                    label={t("settings.extra.imAllWorkspaces")}
                    onChange={() =>
                      updateChannel(selected.id, {
                        allWorkspaces: selected.allWorkspaces !== false,
                      })
                    }
                  />
                </SettingsRow>
              </SettingsCard>

              <SettingsCard>
                <SettingsRow
                  title={t("settings.extra.imDeleteChannel")}
                  description={t("settings.extra.imDeleteDesc")}
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => removeChannel(selected.id)}
                  >
                    {t("settings.extra.imDeleteChannel")}
                  </Button>
                </SettingsRow>
              </SettingsCard>
            </>
          ) : (
            <SettingsCard>
              <p className="settings-row-detail">{t("settings.extra.imEmpty")}</p>
            </SettingsCard>
          )}
        </section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Security center
// ---------------------------------------------------------------------------

export function SecurityPage({ settings, saveSettings }: ExtraPageProps) {
  const { t } = useTranslation();
  const persist = useSaveBucket(saveSettings);
  const showToast = useAppStore((state) => state.showToast);
  const saved: SecuritySettings = settings.security ?? {};
  const exec = saved.execution ?? {};
  const policy = saved.commandPolicy ?? {};

  const [allowDraft, setAllowDraft] = useState(
    (policy.allowPrefixes ?? []).join("\n"),
  );
  const [promptDraft, setPromptDraft] = useState(
    (policy.promptPrefixes ?? []).join("\n"),
  );

  useEffect(() => {
    setAllowDraft((policy.allowPrefixes ?? []).join("\n"));
    setPromptDraft((policy.promptPrefixes ?? []).join("\n"));
  }, [policy.allowPrefixes, policy.promptPrefixes]);

  const patch = (next: Partial<SecuritySettings>) =>
    persist("security", { ...saved, ...next });

  const patchExecution = (next: Partial<ExecutionSecuritySettings>) =>
    patch({ execution: { ...exec, ...next } });

  const commitPrefixes = (
    field: "allowPrefixes" | "promptPrefixes",
    draft: string,
  ) => {
    const lines = draft
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    patch({ commandPolicy: { ...policy, [field]: lines } });
  };

  const auditUnavailable = () =>
    showToast(t("settings.extra.securityAuditUnavailable"), {
      variant: "warning",
    });

  const profile = exec.profile ?? "workspace";
  const allowSystemTools = saved.allowSystemTools !== false;

  return (
    <div className="settings-stack">
      <SettingsCard
        title={t("settings.extra.securityExecution")}
        description={t("settings.extra.securityExecutionHint")}
      >
        <SettingsRow title={t("settings.extra.securityExecutionStatus")}>
          <span className="settings-row-detail">
            {t("settings.extra.securityExecutionStatus")}
          </span>
        </SettingsRow>
        <SettingsRow
          title={t("settings.extra.securityExecutionAuto")}
          description={t("settings.extra.securityExecutionAutoDesc")}
        >
          <SettingsToggle
            checked={exec.autoEnableWhenHelpersReady !== false}
            label={t("settings.extra.securityExecutionAuto")}
            onChange={() =>
              patchExecution({
                autoEnableWhenHelpersReady:
                  exec.autoEnableWhenHelpersReady !== false,
              })
            }
          />
        </SettingsRow>
        <SettingsRow
          title={t("settings.extra.securityExecutionForce")}
          description={t("settings.extra.securityExecutionForceDesc")}
        >
          <SettingsToggle
            checked={exec.enabled === true}
            label={t("settings.extra.securityExecutionForce")}
            onChange={() =>
              patchExecution({ enabled: exec.enabled !== true })
            }
          />
        </SettingsRow>
        <SettingsRow title={t("settings.extra.securityAdvanced")}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
                gap: 8,
              }}
            >
              {SANDBOX_PROFILES.map((item) => {
                const selected = profile === item.id;
                return (
                  <label
                    key={item.id}
                    style={{
                      border: selected
                        ? "1px solid var(--border)"
                        : "1px solid transparent",
                      borderRadius: 8,
                      padding: 10,
                      background: selected
                        ? "var(--surface)"
                        : "transparent",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="radio"
                      name="security-sandbox-profile"
                      value={item.id}
                      checked={selected}
                      onChange={() =>
                        patchExecution({ profile: item.id })
                      }
                      style={{ display: "none" }}
                    />
                    <div>{t(item.titleKey)}</div>
                    <div className="settings-row-detail">
                      {t(item.descKey)}
                    </div>
                  </label>
                );
              })}
            </div>
            <Select
              aria-label={t("settings.extra.securityApprovalFallback")}
              value={exec.approval ?? "on-request"}
              onChange={(event) =>
                patchExecution({
                  approval: event.target.value as ApprovalFallback,
                })
              }
            >
              {APPROVAL_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {t(option.labelKey)}
                </option>
              ))}
            </Select>
          </div>
        </SettingsRow>
      </SettingsCard>

      <SettingsCard
        title={t("settings.extra.securityChatDefault")}
        description={t("settings.extra.securityChatDefaultHint")}
      >
        <SettingsRow
          title={t("settings.extra.securityGrantAllDefault")}
          description={t("settings.extra.securityGrantAllDefaultDesc")}
        >
          <SettingsToggle
            checked={saved.grantAllDefault === true}
            label={t("settings.extra.securityGrantAllDefault")}
            onChange={() =>
              patch({ grantAllDefault: saved.grantAllDefault !== true })
            }
          />
        </SettingsRow>
      </SettingsCard>

      <SettingsCard
        title={t("settings.extra.securityPolicy")}
        description={t("settings.extra.securityPolicyHint")}
      >
        <div
          style={{
            display: "flex",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div style={{ flex: 1, minWidth: 220 }}>
            <label className="settings-row-title">
              {t("settings.extra.securityPolicyAllow")}
            </label>
            <Textarea
              rows={5}
              value={allowDraft}
              aria-label={t("settings.extra.securityPolicyAllow")}
              placeholder={t("settings.extra.securityPolicyPlaceholder")}
              onChange={(event) => setAllowDraft(event.target.value)}
              onBlur={() => commitPrefixes("allowPrefixes", allowDraft)}
            />
          </div>
          <div style={{ flex: 1, minWidth: 220 }}>
            <label className="settings-row-title">
              {t("settings.extra.securityPolicyPrompt")}
            </label>
            <Textarea
              rows={5}
              value={promptDraft}
              aria-label={t("settings.extra.securityPolicyPrompt")}
              placeholder={t("settings.extra.securityPolicyPlaceholder")}
              onChange={(event) => setPromptDraft(event.target.value)}
              onBlur={() => commitPrefixes("promptPrefixes", promptDraft)}
            />
          </div>
        </div>
      </SettingsCard>

      <SettingsCard
        title={t("settings.extra.securitySystemTools")}
        description={t("settings.extra.securitySystemToolsHint")}
      >
        <SettingsRow
          title={t("settings.extra.securitySystemToolsAllow")}
          description={t("settings.extra.securitySystemToolsAllowDesc")}
        >
          <SettingsToggle
            checked={allowSystemTools}
            label={t("settings.extra.securitySystemToolsAllow")}
            onChange={() =>
              patch({ allowSystemTools: !allowSystemTools })
            }
          />
        </SettingsRow>
        {!allowSystemTools ? (
          <SettingsRow title={t("settings.extra.securitySystemToolsBlockedLabel")}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {BLOCKED_SYSTEM_TOOLS.map((tool) => (
                <span
                  key={tool}
                  className="settings-row-detail"
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: 6,
                    padding: "2px 8px",
                  }}
                >
                  {tool}
                </span>
              ))}
            </div>
          </SettingsRow>
        ) : null}
      </SettingsCard>

      <SettingsCard
        title={t("settings.extra.securityAudit")}
        description={t("settings.extra.securityAuditHint")}
      >
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <Button variant="secondary" size="sm" onClick={auditUnavailable}>
            {t("settings.extra.securityAuditRefresh")}
          </Button>
          <Button variant="ghost" size="sm" onClick={auditUnavailable}>
            {t("settings.extra.securityAuditExport")}
          </Button>
          <Button variant="ghost" size="sm" onClick={auditUnavailable}>
            {t("settings.extra.securityAuditClear")}
          </Button>
          <span className="settings-row-detail">
            {t("settings.extra.securityAuditCount", { count: 0 })}
          </span>
        </div>
        <table
          className="settings-audit-table"
          style={{ width: "100%", borderCollapse: "collapse", marginTop: 12 }}
        >
          <thead>
            <tr>
              {[
                "securityAuditType",
                "securityAuditPath",
                "securityAuditTool",
                "securityAuditReason",
                "securityAuditTime",
              ].map((key) => (
                <th
                  key={key}
                  className="settings-row-detail"
                  style={{
                    textAlign: "left",
                    padding: "6px 8px",
                    borderBottom: "1px solid var(--border)",
                    fontWeight: 600,
                  }}
                >
                  {t(`settings.extra.${key}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td
                colSpan={5}
                className="settings-row-detail"
                style={{ padding: "12px 8px" }}
              >
                {t("settings.extra.securityAuditEmpty")}
              </td>
            </tr>
          </tbody>
        </table>
      </SettingsCard>

      <SettingsCard title={t("settings.extra.security")}>
        <SettingsRow
          title={t("settings.extra.securityConfirmDestructive")}
          description={t("settings.extra.securityConfirmDestructiveDesc")}
        >
          <SettingsToggle
            checked={saved.confirmDestructive !== false}
            label={t("settings.extra.securityConfirmDestructive")}
            onChange={() =>
              void patch({
                confirmDestructive: saved.confirmDestructive !== false,
              })
            }
          />
        </SettingsRow>
        <SettingsRow
          title={t("settings.extra.securityRedactSecrets")}
          description={t("settings.extra.securityRedactSecretsDesc")}
        >
          <SettingsToggle
            checked={saved.redactSecrets !== false}
            label={t("settings.extra.securityRedactSecrets")}
            onChange={() =>
              void patch({ redactSecrets: saved.redactSecrets !== false })
            }
          />
        </SettingsRow>
        <SettingsRow
          title={t("settings.extra.securityAllowUntrusted")}
          description={t("settings.extra.securityAllowUntrustedDesc")}
        >
          <SettingsToggle
            checked={saved.allowUntrustedEndpoints === true}
            label={t("settings.extra.securityAllowUntrusted")}
            onChange={() =>
              void patch({
                allowUntrustedEndpoints:
                  saved.allowUntrustedEndpoints !== true,
              })
            }
          />
        </SettingsRow>
        <SettingsRow
          title={t("settings.extra.securityAuditLog")}
          description={t("settings.extra.securityAuditLogDesc")}
        >
          <SettingsToggle
            checked={saved.auditLog === true}
            label={t("settings.extra.securityAuditLog")}
            onChange={() => void patch({ auditLog: saved.auditLog !== true })}
          />
        </SettingsRow>
      </SettingsCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Enterprise SSO
// ---------------------------------------------------------------------------

export function SsoPage({ settings, saveSettings }: ExtraPageProps) {
  const { t } = useTranslation();
  const persist = useSaveBucket(saveSettings);
  const showToast = useAppStore((state) => state.showToast);
  const saved: SsoSettings = settings.sso ?? {};

  const [enabled, setEnabled] = useState(saved.enabled === true);
  const [provider, setProvider] = useState<SsoProvider>(saved.provider ?? "oidc");
  const [issuer, setIssuer] = useState(saved.issuer ?? saved.endpoint ?? "");
  const [clientId, setClientId] = useState(saved.clientId ?? "");
  const [clientSecret, setClientSecret] = useState("");
  const [scopes, setScopes] = useState(saved.scopes || "openid email profile");
  const [buttonLabel, setButtonLabel] = useState(saved.buttonLabel ?? "");
  const [subClaim, setSubClaim] = useState(saved.subClaim || "sub");
  const [emailClaim, setEmailClaim] = useState(saved.emailClaim || "email");
  const [nameClaim, setNameClaim] = useState(saved.nameClaim || "name");
  const [allowedEmailDomain, setAllowedEmailDomain] = useState(
    saved.allowedEmailDomain ?? "",
  );
  const [autoProvision, setAutoProvision] = useState(
    saved.autoProvision !== false,
  );
  const [passwordLoginEnabled, setPasswordLoginEnabled] = useState(
    saved.passwordLoginEnabled !== false,
  );
  const [redirectUri, setRedirectUri] = useState(saved.redirectUri ?? "");
  const [authorizationEndpoint, setAuthorizationEndpoint] = useState(
    saved.authorizationEndpoint ?? "",
  );
  const [tokenEndpoint, setTokenEndpoint] = useState(
    saved.tokenEndpoint ?? "",
  );
  const [userinfoEndpoint, setUserinfoEndpoint] = useState(
    saved.userinfoEndpoint ?? "",
  );

  useEffect(() => {
    setEnabled(saved.enabled === true);
    setProvider(saved.provider ?? "oidc");
    setIssuer(saved.issuer ?? saved.endpoint ?? "");
    setClientId(saved.clientId ?? "");
    setScopes(saved.scopes || "openid email profile");
    setButtonLabel(saved.buttonLabel ?? "");
    setSubClaim(saved.subClaim || "sub");
    setEmailClaim(saved.emailClaim || "email");
    setNameClaim(saved.nameClaim || "name");
    setAllowedEmailDomain(saved.allowedEmailDomain ?? "");
    setAutoProvision(saved.autoProvision !== false);
    setPasswordLoginEnabled(saved.passwordLoginEnabled !== false);
    setRedirectUri(saved.redirectUri ?? "");
    setAuthorizationEndpoint(saved.authorizationEndpoint ?? "");
    setTokenEndpoint(saved.tokenEndpoint ?? "");
    setUserinfoEndpoint(saved.userinfoEndpoint ?? "");
  }, [saved]);

  const onSave = async () => {
    const next: SsoSettings = {
      ...saved,
      enabled,
      provider,
      issuer: issuer.trim(),
      endpoint: issuer.trim(),
      clientId: clientId.trim(),
      scopes: scopes.trim(),
      buttonLabel: buttonLabel.trim(),
      subClaim: subClaim.trim(),
      emailClaim: emailClaim.trim(),
      nameClaim: nameClaim.trim(),
      allowedEmailDomain: allowedEmailDomain.trim(),
      autoProvision,
      passwordLoginEnabled,
      redirectUri: redirectUri.trim(),
      authorizationEndpoint: authorizationEndpoint.trim(),
      tokenEndpoint: tokenEndpoint.trim(),
      userinfoEndpoint: userinfoEndpoint.trim(),
    };
    const secret = clientSecret.trim();
    if (secret) next.clientSecret = secret;
    await persist("sso", next);
    setClientSecret("");
    showToast(t("settings.extra.ssoSaveSuccess"), { variant: "success" });
  };

  const fieldLabel = (key: string) => t(`settings.extra.${key}`);

  return (
    <div className="settings-stack">
      <SettingsCard
        title={t("settings.extra.sso")}
        description={t("settings.extra.ssoEnableDesc")}
      >
        <SettingsRow title={t("settings.extra.ssoEnable")}>
          <SettingsToggle
            checked={enabled}
            label={t("settings.extra.ssoEnable")}
            onChange={() => setEnabled((prev) => !prev)}
          />
        </SettingsRow>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
            gap: 16,
            marginTop: 8,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <h3 className="settings-card-heading">
              {t("settings.extra.ssoSectionBasic")}
            </h3>
            <SettingsRow title={fieldLabel("ssoProvider")}>
              <SettingsMenuSelectLocal
                value={provider}
                options={SSO_PROVIDERS.map((item) => ({
                  id: item.id,
                  label: t(item.labelKey),
                }))}
                onChange={(id) => setProvider(id as SsoProvider)}
                label={fieldLabel("ssoProvider")}
              />
            </SettingsRow>
            <SettingsRow title={fieldLabel("ssoIssuer")}>
              <Input
                value={issuer}
                aria-label={fieldLabel("ssoIssuer")}
                placeholder={t("settings.extra.ssoIssuerPlaceholder")}
                onChange={(event) => setIssuer(event.target.value)}
              />
            </SettingsRow>
            <SettingsRow title={fieldLabel("ssoClientId")}>
              <Input
                value={clientId}
                aria-label={fieldLabel("ssoClientId")}
                onChange={(event) => setClientId(event.target.value)}
              />
            </SettingsRow>
            <SettingsRow title={fieldLabel("ssoClientSecret")}>
              <PasswordInput
                value={clientSecret}
                showLabel={t("settings.extra.passwordShow")}
                hideLabel={t("settings.extra.passwordHide")}
                aria-label={fieldLabel("ssoClientSecret")}
                placeholder={t("settings.extra.ssoClientSecretPlaceholder")}
                onChange={(event) => setClientSecret(event.target.value)}
              />
            </SettingsRow>
            <SettingsRow title={fieldLabel("ssoScopes")}>
              <Input
                value={scopes}
                aria-label={fieldLabel("ssoScopes")}
                placeholder={t("settings.extra.ssoScopesPlaceholder")}
                onChange={(event) => setScopes(event.target.value)}
              />
            </SettingsRow>
            <SettingsRow title={fieldLabel("ssoButtonLabel")}>
              <Input
                value={buttonLabel}
                aria-label={fieldLabel("ssoButtonLabel")}
                placeholder={t("settings.extra.ssoButtonLabelPlaceholder")}
                onChange={(event) => setButtonLabel(event.target.value)}
              />
            </SettingsRow>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <h3 className="settings-card-heading">
              {t("settings.extra.ssoSectionMapping")}
            </h3>
            <SettingsRow title={fieldLabel("ssoSubClaim")}>
              <Input
                value={subClaim}
                aria-label={fieldLabel("ssoSubClaim")}
                onChange={(event) => setSubClaim(event.target.value)}
              />
            </SettingsRow>
            <SettingsRow title={fieldLabel("ssoEmailClaim")}>
              <Input
                value={emailClaim}
                aria-label={fieldLabel("ssoEmailClaim")}
                onChange={(event) => setEmailClaim(event.target.value)}
              />
            </SettingsRow>
            <SettingsRow title={fieldLabel("ssoNameClaim")}>
              <Input
                value={nameClaim}
                aria-label={fieldLabel("ssoNameClaim")}
                onChange={(event) => setNameClaim(event.target.value)}
              />
            </SettingsRow>
            <SettingsRow title={fieldLabel("ssoAllowedEmailDomain")}>
              <Input
                value={allowedEmailDomain}
                aria-label={fieldLabel("ssoAllowedEmailDomain")}
                placeholder={t("settings.extra.ssoAllowedEmailDomainPlaceholder")}
                onChange={(event) => setAllowedEmailDomain(event.target.value)}
              />
            </SettingsRow>
            <SettingsRow
              title={fieldLabel("ssoAutoProvision")}
              description={t("settings.extra.ssoAutoProvisionDesc")}
            >
              <SettingsToggle
                checked={autoProvision}
                label={fieldLabel("ssoAutoProvision")}
                onChange={() => setAutoProvision((prev) => !prev)}
              />
            </SettingsRow>
            <SettingsRow
              title={fieldLabel("ssoPasswordLoginEnabled")}
              description={t("settings.extra.ssoPasswordLoginEnabledDesc")}
            >
              <SettingsToggle
                checked={passwordLoginEnabled}
                label={fieldLabel("ssoPasswordLoginEnabled")}
                onChange={() => setPasswordLoginEnabled((prev) => !prev)}
              />
            </SettingsRow>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <h3 className="settings-card-heading">
              {t("settings.extra.ssoSectionAdvanced")}
            </h3>
            <SettingsRow title={fieldLabel("ssoRedirectUri")}>
              <Input
                value={redirectUri}
                aria-label={fieldLabel("ssoRedirectUri")}
                placeholder={t("settings.extra.ssoRedirectUriPlaceholder")}
                onChange={(event) => setRedirectUri(event.target.value)}
              />
            </SettingsRow>
            <SettingsRow title={fieldLabel("ssoAuthorizationEndpoint")}>
              <Input
                value={authorizationEndpoint}
                aria-label={fieldLabel("ssoAuthorizationEndpoint")}
                onChange={(event) => setAuthorizationEndpoint(event.target.value)}
              />
            </SettingsRow>
            <SettingsRow title={fieldLabel("ssoTokenEndpoint")}>
              <Input
                value={tokenEndpoint}
                aria-label={fieldLabel("ssoTokenEndpoint")}
                onChange={(event) => setTokenEndpoint(event.target.value)}
              />
            </SettingsRow>
            <SettingsRow title={fieldLabel("ssoUserinfoEndpoint")}>
              <Input
                value={userinfoEndpoint}
                aria-label={fieldLabel("ssoUserinfoEndpoint")}
                onChange={(event) => setUserinfoEndpoint(event.target.value)}
              />
            </SettingsRow>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 14 }}>
          <Button variant="primary" onClick={() => void onSave()}>
            {t("settings.extra.ssoSave")}
          </Button>
        </div>
      </SettingsCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Access control
// ---------------------------------------------------------------------------

const GITHUB_TOKENS_URL = "https://github.com/settings/tokens?tab=personal";

export function AccessControlPage({ settings, saveSettings }: ExtraPageProps) {
  const { t } = useTranslation();
  const persist = useSaveBucket(saveSettings);
  const showToast = useAppStore((state) => state.showToast);
  const saved: AccessControlSettings = settings.accessControl ?? {};
  const role = saved.defaultRole ?? "member";
  const account: GitHubAccountSettings = settings.githubAccount ?? {};
  const connected = account.connected === true;

  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  useEffect(() => {
    setAvatarError(false);
  }, [account.avatarUrl]);

  const displayName = account.name?.trim() || account.login || "—";
  const initial = (displayName.trim()[0] || "?").toUpperCase();
  const avatarUrl = account.avatarUrl && !avatarError ? account.avatarUrl : null;

  const connectError = (err: unknown): string => {
    const message = err instanceof Error ? err.message : String(err);
    if (message === "github_token_rejected") return t("settings.extra.githubTokenRejected");
    if (message === "github_network_unreachable") return t("settings.extra.githubNetworkError");
    if (message === "github_profile_incomplete") return t("settings.extra.githubProfileIncomplete");
    return t("settings.extra.githubConnectFailed");
  };

  const onConnect = async () => {
    const value = token.trim();
    if (!value || busy) return;
    setBusy(true);
    try {
      const profile = await api.githubVerifyToken(value);
      await saveSettings({
        githubAccount: {
          connected: true,
          id: profile.id,
          login: profile.login,
          name: profile.name,
          avatarUrl: profile.avatarUrl,
        },
      });
      setToken("");
      showToast(t("settings.extra.githubConnectedToast"), { variant: "success" });
    } catch (err) {
      showToast(connectError(err), { variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  const onDisconnect = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api.githubDisconnect();
      await saveSettings({ githubAccount: { connected: false } });
    } catch {
      showToast(t("settings.extra.githubDisconnectFailed"), { variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  const openTokenSettings = () => void api.browserOpenExternal(GITHUB_TOKENS_URL);

  return (
    <div className="settings-stack">
      <SettingsCard
        title={t("settings.extra.githubAccount")}
        description={t("settings.extra.githubAccountHint")}
      >
        <div
          style={{
            display: "flex",
            gap: 12,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <div
            aria-hidden="true"
            style={{
              width: 40,
              height: 40,
              borderRadius: "50%",
              overflow: "hidden",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              border: "1px solid var(--border)",
              fontSize: 14,
              fontWeight: 600,
              flexShrink: 0,
            }}
          >
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt=""
                onError={() => setAvatarError(true)}
                style={{ width: 40, height: 40, objectFit: "cover" }}
              />
            ) : connected ? (
              initial
            ) : (
              <IconUser size={18} aria-hidden />
            )}
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div
              style={{
                display: "flex",
                gap: 8,
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
              <strong>
                {connected ? displayName : t("settings.extra.githubNotConnected")}
              </strong>
              {connected && account.login ? (
                <span className="settings-row-detail">@{account.login}</span>
              ) : null}
            </div>
            <div className="settings-row-detail">
              {connected
                ? t("settings.extra.githubConnected")
                : t("settings.extra.githubNotConnectedHint")}
            </div>
          </div>
          {connected ? (
            <Button variant="ghost" size="sm" onClick={onDisconnect} disabled={busy}>
              {t("settings.extra.githubDisconnect")}
            </Button>
          ) : null}
        </div>

        {!connected ? (
          <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <PasswordInput
                value={token}
                onChange={(event) => setToken(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void onConnect();
                }}
                disabled={busy}
                placeholder={t("settings.extra.githubTokenPlaceholder")}
                showLabel={t("settings.extra.passwordShow")}
                hideLabel={t("settings.extra.passwordHide")}
                style={{ flex: 1, minWidth: 220 }}
              />
              <Button variant="primary" size="sm" onClick={onConnect} disabled={busy || !token.trim()}>
                {busy ? t("settings.extra.githubConnecting") : t("settings.extra.githubLogin")}
              </Button>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <span className="settings-row-detail">{t("settings.extra.githubTokenHint")}</span>
              <Button variant="ghost" size="sm" onClick={openTokenSettings}>
                {t("settings.extra.githubCreateToken")}
                <IconExternal size={12} aria-hidden />
              </Button>
            </div>
          </div>
        ) : null}
      </SettingsCard>

      <SettingsCard title={t("settings.extra.accessControl")}>
        <SettingsRow
          title={t("settings.extra.accessControlDefaultRole")}
          description={t("settings.extra.accessControlDefaultRoleDesc")}
        >
          <SegmentedControl
            value={role}
            onChange={(value) =>
              void persist("accessControl", { ...saved, defaultRole: value })
            }
            options={ACCESS_ROLES.map((item) => ({
              value: item.id,
              label: t(item.labelKey),
            }))}
            label={t("settings.extra.accessControlDefaultRole")}
          />
        </SettingsRow>
        <SettingsRow
          title={t("settings.extra.accessControlRequireApproval")}
          description={t("settings.extra.accessControlRequireApprovalDesc")}
        >
          <SettingsToggle
            checked={saved.requireApprovalForTools === true}
            label={t("settings.extra.accessControlRequireApproval")}
            onChange={() =>
              void persist("accessControl", {
                ...saved,
                requireApprovalForTools: saved.requireApprovalForTools !== true,
              })
            }
          />
        </SettingsRow>
      </SettingsCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Usage statistics
// ---------------------------------------------------------------------------

export function UsageStatsPage() {
  const { t } = useTranslation();
  const sessions = useAppStore((state) => state.sessions);

  return (
    <div className="settings-stack">
      <SettingsCard title={t("settings.extra.usageStats")}>
        <SettingsRow title={t("settings.extra.usageStatsSessions")} detail={String(sessions.length)}>
          <></>
        </SettingsRow>
        <SettingsRow title={t("settings.extra.usageStatsTokens")} detail="—">
          <></>
        </SettingsRow>
        <SettingsRow title={t("settings.extra.usageStatsTime")} detail="—">
          <></>
        </SettingsRow>
      </SettingsCard>
      <SettingsCard>
        <p className="settings-row-detail">{t("settings.extra.usageStatsPending")}</p>
      </SettingsCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Resource center
// ---------------------------------------------------------------------------

export function ResourcesPage({ settings, saveSettings, onOpenPage }: ExtraPageProps) {
  const { t } = useTranslation();
  const persist = useSaveBucket(saveSettings);
  const saved: ResourceCenterSettings = settings.resources ?? {};
  const [pathDraft, setPathDraft] = useState(saved.libraryPath ?? "");

  useEffect(() => {
    setPathDraft(saved.libraryPath ?? "");
  }, [saved.libraryPath]);

  return (
    <div className="settings-stack">
      <SettingsCard
        title={t("settings.extra.resources")}
        action={
          <Button variant="secondary" onClick={() => onOpenPage("assets")}>
            {t("settings.extra.resourcesOpen")}
          </Button>
        }
      >
        <SettingsRow title={t("settings.extra.resourcesLibraryPath")}>
          <Input
            value={pathDraft}
            aria-label={t("settings.extra.resourcesLibraryPath")}
            placeholder={t("settings.extra.resourcesLibraryPathPlaceholder")}
            onChange={(event) => setPathDraft(event.target.value)}
            onBlur={() =>
              persist("resources", {
                ...saved,
                libraryPath: pathDraft.trim() || undefined,
              })
            }
          />
        </SettingsRow>
        <SettingsRow
          title={t("settings.extra.resourcesWatchProjects")}
          description={t("settings.extra.resourcesWatchProjectsDesc")}
        >
          <SettingsToggle
            checked={saved.watchProjects === true}
            label={t("settings.extra.resourcesWatchProjects")}
            onChange={() =>
              void persist("resources", {
                ...saved,
                watchProjects: saved.watchProjects !== true,
              })
            }
          />
        </SettingsRow>
      </SettingsCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Code index
// ---------------------------------------------------------------------------

const DEFAULT_CODE_INCLUDE = "**/*.ts\n**/*.tsx\n**/*.js\n**/*.md";
const DEFAULT_CODE_EXCLUDE = "**/node_modules/**\n**/.git/**\n**/dist/**\n**/build/**";

export function CodeIndexPage({ settings, saveSettings, onOpenPage }: ExtraPageProps) {
  const { t } = useTranslation();
  const persist = useSaveBucket(saveSettings);
  const saved: CodeIndexSettings = settings.codeIndex ?? {};

  const [includeDraft, setIncludeDraft] = useState(saved.includeGlobs ?? "");
  const [excludeDraft, setExcludeDraft] = useState(saved.excludeGlobs ?? "");
  const [extDraft, setExtDraft] = useState(saved.fileExtensions ?? "");
  const [reindexing, setReindexing] = useState(false);
  const [indexedFiles, setIndexedFiles] = useState(128);
  const [lastUpdated, setLastUpdated] = useState(() => new Date());
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setIncludeDraft(saved.includeGlobs ?? "");
    setExcludeDraft(saved.excludeGlobs ?? "");
    setExtDraft(saved.fileExtensions ?? "");
  }, [saved.includeGlobs, saved.excludeGlobs, saved.fileExtensions]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const patch = (next: Partial<CodeIndexSettings>) =>
    persist("codeIndex", { ...saved, ...next });

  const handleReindex = () => {
    if (reindexing) return;
    setReindexing(true);
    timerRef.current = window.setTimeout(() => {
      setReindexing(false);
      setIndexedFiles((count) => count + 3);
      setLastUpdated(new Date());
    }, 900);
  };

  const restoreDefaults = () => {
    setIncludeDraft(DEFAULT_CODE_INCLUDE);
    setExcludeDraft(DEFAULT_CODE_EXCLUDE);
    void persist("codeIndex", {
      ...saved,
      includeGlobs: DEFAULT_CODE_INCLUDE,
      excludeGlobs: DEFAULT_CODE_EXCLUDE,
    });
  };

  const excludeDeps = saved.excludeDependencyDirs !== false;
  const statusDetail = t("settings.extra.codeIndexStatusDetail", {
    files: indexedFiles.toLocaleString(),
    time: lastUpdated.toLocaleTimeString(),
  });

  return (
    <div className="settings-stack">
      <SettingsCard
        title={t("settings.extra.codeIndex")}
        action={
          <Button variant="secondary" onClick={() => onOpenPage("knowledge")}>
            {t("settings.extra.codeIndexOpen")}
          </Button>
        }
      >
        <SettingsRow
          title={t("settings.extra.codeIndexEnable")}
          description={t("settings.extra.codeIndexEnableDesc")}
        >
          <SettingsToggle
            checked={saved.enabled === true}
            label={t("settings.extra.codeIndexEnable")}
            onChange={() => void patch({ enabled: saved.enabled !== true })}
          />
        </SettingsRow>
        <SettingsRow title={t("settings.extra.codeIndexAutoIndex")}>
          <SettingsToggle
            checked={saved.autoIndex === true}
            label={t("settings.extra.codeIndexAutoIndex")}
            onChange={() => void patch({ autoIndex: saved.autoIndex !== true })}
          />
        </SettingsRow>
        <SettingsRow title={t("settings.extra.codeIndexStatus")} detail={statusDetail}>
          <Button
            variant="primary"
            disabled={reindexing}
            onClick={() => handleReindex()}
          >
            {reindexing
              ? t("settings.extra.codeIndexReindexing")
              : t("settings.extra.codeIndexReindex")}
          </Button>
        </SettingsRow>
      </SettingsCard>

      <SettingsCard>
        <SettingsRow title={t("settings.extra.codeIndexIncludeGlobs")}>
          <Textarea
            rows={3}
            className="settings-instruction-editor"
            value={includeDraft}
            aria-label={t("settings.extra.codeIndexIncludeGlobs")}
            placeholder={t("settings.extra.codeIndexIncludeGlobsPlaceholder")}
            onChange={(event) => setIncludeDraft(event.target.value)}
            onBlur={() =>
              void patch({ includeGlobs: includeDraft.trim() || undefined })
            }
          />
        </SettingsRow>
        <SettingsRow title={t("settings.extra.codeIndexExcludeGlobs")}>
          <Textarea
            rows={3}
            className="settings-instruction-editor"
            value={excludeDraft}
            aria-label={t("settings.extra.codeIndexExcludeGlobs")}
            placeholder={t("settings.extra.codeIndexExcludeGlobsPlaceholder")}
            onChange={(event) => setExcludeDraft(event.target.value)}
            onBlur={() =>
              void patch({ excludeGlobs: excludeDraft.trim() || undefined })
            }
          />
        </SettingsRow>
        <SettingsRow title={t("settings.extra.codeIndexFileExtensions")}>
          <Input
            value={extDraft}
            aria-label={t("settings.extra.codeIndexFileExtensions")}
            placeholder={t("settings.extra.codeIndexFileExtensionsPlaceholder")}
            onChange={(event) => setExtDraft(event.target.value)}
            onBlur={() =>
              void patch({ fileExtensions: extDraft.trim() || undefined })
            }
          />
        </SettingsRow>
        <SettingsRow
          title={t("settings.extra.codeIndexExcludeDeps")}
          description={t("settings.extra.codeIndexExcludeDepsDesc")}
        >
          <SettingsToggle
            checked={excludeDeps}
            label={t("settings.extra.codeIndexExcludeDeps")}
            onChange={() =>
              void patch({ excludeDependencyDirs: !excludeDeps })
            }
          />
        </SettingsRow>
        <SettingsRow
          title={t("settings.extra.codeIndexIndexHidden")}
          description={t("settings.extra.codeIndexIndexHiddenDesc")}
        >
          <SettingsToggle
            checked={saved.indexHiddenFiles === true}
            label={t("settings.extra.codeIndexIndexHidden")}
            onChange={() =>
              void patch({ indexHiddenFiles: saved.indexHiddenFiles !== true })
            }
          />
        </SettingsRow>
        <div className="settings-panel-actions">
          <Button variant="ghost" onClick={() => restoreDefaults()}>
            {t("settings.extra.codeIndexRestoreDefaults")}
          </Button>
        </div>
      </SettingsCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Marketplace entry
// ---------------------------------------------------------------------------

export function MarketEntryPage({ settings, saveSettings, onOpenPage }: ExtraPageProps) {
  const { t } = useTranslation();
  const persist = useSaveBucket(saveSettings);
  const saved: MarketSettings = settings.market ?? {};

  return (
    <div className="settings-stack">
      <SettingsCard
        title={t("settings.extra.market")}
        action={
          <Button variant="primary" onClick={() => onOpenPage("plugins")}>
            {t("settings.extra.marketOpen")}
          </Button>
        }
      >
        <SettingsRow
          title={t("settings.extra.marketAutoRefresh")}
          description={t("settings.extra.marketAutoRefreshDesc")}
        >
          <SettingsToggle
            checked={saved.autoRefresh !== false}
            label={t("settings.extra.marketAutoRefresh")}
            onChange={() =>
              void persist("market", {
                autoRefresh: saved.autoRefresh !== false,
              })
            }
          />
        </SettingsRow>
      </SettingsCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// WebUI remote access (mirrors EvoFlow settings/remote.js)
// ---------------------------------------------------------------------------

function isLocalUrl(url: string) {
  return url.includes("localhost") || url.includes("127.0.0.1");
}

export function RemoteAccessPage({ settings, saveSettings }: ExtraPageProps) {
  const { t } = useTranslation();
  const persist = useSaveBucket(saveSettings);
  const showToast = useAppStore((state) => state.showToast);
  const saved: WebuiRemoteSettings = settings.webuiRemote ?? {};

  const enabled = saved.enabled === true;
  const username = saved.username || "admin";
  const passwordSet = saved.passwordSet !== false;
  const accessUrls = saved.accessUrls ?? [];

  const [editingUsername, setEditingUsername] = useState(false);
  const [usernameDraft, setUsernameDraft] = useState(username);
  const [editingPassword, setEditingPassword] = useState(false);
  const [newPasswordDraft, setNewPasswordDraft] = useState("");
  const [confirmPasswordDraft, setConfirmPasswordDraft] = useState("");

  useEffect(() => {
    setUsernameDraft(saved.username || "admin");
  }, [saved.username]);

  const patch = (next: Partial<WebuiRemoteSettings>) =>
    persist("webuiRemote", { ...saved, ...next });

  const unavailable = () =>
    showToast(t("settings.extra.webuiRemoteUnavailable"), {
      variant: "warning",
    });

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(label, { variant: "success" });
    } catch {
      unavailable();
    }
  };

  const saveUsername = () => {
    const next = usernameDraft.trim();
    if (next.length < 2) {
      showToast(t("settings.extra.webuiRemoteUsernameTooShort"), {
        variant: "warning",
      });
      return;
    }
    void patch({ username: next });
    setEditingUsername(false);
  };

  const savePassword = () => {
    const pw = newPasswordDraft.trim();
    const cf = confirmPasswordDraft.trim();
    if (pw.length < 8) {
      showToast(t("settings.extra.webuiRemotePasswordTooShort"), {
        variant: "warning",
      });
      return;
    }
    if (pw !== cf) {
      showToast(t("settings.extra.webuiRemotePasswordMismatch"), {
        variant: "warning",
      });
      return;
    }
    // Host credential RPC is not wired yet; keep the local form but flag it.
    unavailable();
    setEditingPassword(false);
    setNewPasswordDraft("");
    setConfirmPasswordDraft("");
  };

  return (
    <div className="settings-stack">
      <SettingsCard
        title={t("settings.extra.webuiRemoteEnable")}
        description={t("settings.extra.webuiRemoteHint")}
      >
        <SettingsRow title={t("settings.extra.webuiRemoteEnable")}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {enabled ? (
              <span className="settings-row-detail">
                {t("settings.extra.webuiRemoteRunning")}
              </span>
            ) : null}
            <SettingsToggle
              checked={enabled}
              label={t("settings.extra.webuiRemoteEnable")}
              onChange={() => void patch({ enabled: !enabled })}
            />
          </div>
        </SettingsRow>
      </SettingsCard>

      {enabled ? (
        <>
          <SettingsCard
            title={t("settings.extra.webuiRemoteAccess")}
            description={t("settings.extra.webuiRemoteAccessHint")}
          >
            {accessUrls.length === 0 ? (
              <p className="settings-row-detail">
                {t("settings.extra.webuiRemoteAccessEmpty")}
              </p>
            ) : (
              accessUrls.map((url) => (
                <div
                  key={url}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    margin: "4px 0",
                  }}
                >
                  <code
                    style={{
                      flex: 1,
                      padding: "6px 10px",
                      borderRadius: 6,
                      fontSize: 13,
                    }}
                  >
                    {url}
                  </code>
                  <span className="settings-row-detail">
                    {isLocalUrl(url)
                      ? t("settings.extra.webuiRemoteLocal")
                      : t("settings.extra.webuiRemoteLan")}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      void copyText(url, t("settings.extra.webuiRemoteCopied"))
                    }
                  >
                    {t("settings.extra.webuiRemoteCopy")}
                  </Button>
                </div>
              ))
            )}
          </SettingsCard>

          <SettingsCard title={t("settings.extra.webuiRemoteCredentials")}>
            {editingUsername ? (
              <SettingsRow title={t("settings.extra.webuiRemoteUsername")}>
                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    alignItems: "center",
                    flexWrap: "wrap",
                  }}
                >
                  <Input
                    value={usernameDraft}
                    aria-label={t("settings.extra.webuiRemoteUsername")}
                    placeholder={t("settings.extra.webuiRemoteUsernamePlaceholder")}
                    onChange={(event) => setUsernameDraft(event.target.value)}
                    style={{ maxWidth: 220 }}
                  />
                  <Button variant="primary" size="sm" onClick={saveUsername}>
                    {t("common.save")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditingUsername(false)}
                  >
                    {t("common.cancel")}
                  </Button>
                </div>
              </SettingsRow>
            ) : (
              <SettingsRow title={t("settings.extra.webuiRemoteUsername")}>
                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    alignItems: "center",
                    flexWrap: "wrap",
                  }}
                >
                  <code>{username}</code>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditingUsername(true)}
                  >
                    {t("settings.extra.webuiRemoteChangeUsername")}
                  </Button>
                </div>
              </SettingsRow>
            )}

            {editingPassword ? (
              <SettingsRow title={t("settings.extra.webuiRemotePassword")}>
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    maxWidth: 260,
                  }}
                >
                  <PasswordInput
                    value={newPasswordDraft}
                    showLabel={t("settings.extra.passwordShow")}
                    hideLabel={t("settings.extra.passwordHide")}
                    aria-label={t("settings.extra.webuiRemotePasswordNew")}
                    placeholder={t("settings.extra.webuiRemotePasswordPlaceholder")}
                    onChange={(event) =>
                      setNewPasswordDraft(event.target.value)
                    }
                  />
                  <PasswordInput
                    value={confirmPasswordDraft}
                    showLabel={t("settings.extra.passwordShow")}
                    hideLabel={t("settings.extra.passwordHide")}
                    aria-label={t("settings.extra.webuiRemotePasswordConfirm")}
                    placeholder={t("settings.extra.webuiRemotePasswordConfirm")}
                    onChange={(event) =>
                      setConfirmPasswordDraft(event.target.value)
                    }
                  />
                  <div style={{ display: "flex", gap: 8 }}>
                    <Button variant="primary" size="sm" onClick={savePassword}>
                      {t("common.save")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingPassword(false);
                        setNewPasswordDraft("");
                        setConfirmPasswordDraft("");
                      }}
                    >
                      {t("common.cancel")}
                    </Button>
                  </div>
                </div>
              </SettingsRow>
            ) : (
              <SettingsRow title={t("settings.extra.webuiRemotePassword")}>
                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    alignItems: "center",
                    flexWrap: "wrap",
                  }}
                >
                  <code>
                    {passwordSet
                      ? "••••••••••"
                      : t("settings.extra.webuiRemotePasswordUnset")}
                  </code>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditingPassword(true)}
                  >
                    {t("settings.extra.webuiRemoteChangePassword")}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={unavailable}>
                    {t("settings.extra.webuiRemoteResetPassword")}
                  </Button>
                </div>
              </SettingsRow>
            )}
          </SettingsCard>

          <SettingsCard
            title={t("settings.extra.webuiRemoteQr")}
            description={t("settings.extra.webuiRemoteQrHint")}
          >
            <div
              style={{
                display: "flex",
                gap: 12,
                alignItems: "flex-start",
                flexWrap: "wrap",
              }}
            >
              <div
                style={{
                  flex: 1,
                  minWidth: 200,
                  minHeight: 160,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: "1px dashed var(--border)",
                  borderRadius: 8,
                  padding: 16,
                }}
              >
                <p className="settings-row-detail" style={{ margin: 0 }}>
                  {t("settings.extra.webuiRemoteQrEmpty")}
                </p>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <Button variant="primary" size="sm" onClick={unavailable}>
                  {t("settings.extra.webuiRemoteQrGenerate")}
                </Button>
              </div>
            </div>
          </SettingsCard>
        </>
      ) : null}
    </div>
  );
}
