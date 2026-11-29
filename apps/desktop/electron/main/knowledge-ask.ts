/**
 * Grounded library Q&A. Retrieval stays in host-core (`knowledge.search`); this
 * module only turns the returned passages into a numbered context, runs one
 * completion with the user's chat model, and hands the answer plus the same
 * passages back to the renderer so every citation can open its document.
 *
 * No conversation is stored: the workbench thread is per-tab, and the only
 * durable trace is the `ask` activity row host-core writes.
 */

import type { Context } from "@earendil-works/pi-ai";
import { completeOneShot, type RuntimeProviderConfig } from "@trail/agent-runtime";
import { OAUTH_AUTH_KIND, type VendorOAuth } from "./oauth";
import type { HostProcess } from "./host-process";

const MAX_QUESTION_CHARS = 2000;
const MAX_SOURCES = 6;
const MAX_SOURCE_CHARS = 600;
const MAX_ANSWER_TOKENS = 900;

const ASK_SYSTEM = [
  "You answer questions about a specific local knowledge library.",
  "The user message contains numbered passages retrieved from that library.",
  "Answer in the language of the question.",
  "Use only those passages; never add facts from outside them.",
  "Cite each claim with the passage number in square brackets, for example [2].",
  "If the passages do not answer the question, say the library does not cover it and",
  "name what is missing instead of guessing. Never cite a number that is not listed.",
].join(" ");

export type KnowledgeAskDependencies = {
  getHost: () => HostProcess | null;
  resolveAgentRuntimeLaunch: (
    sessionId: string,
    session: Record<string, unknown>,
    settings: unknown,
    overrides: Record<string, unknown>,
  ) => Promise<{
    providerId: string;
    modelId: string;
    sidecarParams: {
      provider: Record<string, unknown>;
      thinkingLevel: string;
    };
  }>;
  vendorOAuth: VendorOAuth;
};

export type KnowledgeAskInput = {
  libraryId: string;
  question: string;
  modelKey?: string;
};

type LibraryRow = { id: string; name: string };

type SearchHit = {
  documentId: string;
  documentTitle: string;
  sourcePath?: string | null;
  snippet: string;
};

type SearchResult = {
  hits?: SearchHit[];
  degraded?: boolean;
};

/**
 * Whole-sentence retrieval misses when a CJK question has no whitespace:
 * "知识库和记忆有什么区别" is one token to the index while "知识库" and
 * "记忆" both hit. These terms are only used as a fallback, so a normal
 * query keeps its full-phrase ranking.
 */
function fallbackTerms(question: string): string[] {
  const parts = question
    .split(/[\s,，。、;；:：？?！!()（）]+/)
    .flatMap((part) => part.split(/的|了|吗|呢|和|与|或|及|是|有|在|对|把|被/))
    .map((part) => part.trim())
    .filter((part) => part.length >= 2);
  return [...new Set(parts)].slice(0, 4);
}

function errorWithCode(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

function parseModelKey(value: string): { providerId: string; modelId: string } | null {
  const slash = value.indexOf("/");
  if (slash <= 0 || slash === value.length - 1) return null;
  return { providerId: value.slice(0, slash), modelId: value.slice(slash + 1) };
}

/** The prompt is built here, not by the model: passage order is the citation index. */
function buildPrompt(
  libraryName: string,
  question: string,
  sources: Array<{ index: number; documentTitle: string; sourcePath: string | null; snippet: string }>,
): string {
  const passages = sources
    .map((source) => {
      const location = source.sourcePath ? ` — ${source.sourcePath}` : "";
      return `[${source.index}] ${source.documentTitle}${location}\n${source.snippet}`;
    })
    .join("\n\n");
  return [
    `Library: ${libraryName}`,
    "",
    "Passages:",
    passages,
    "",
    `Question: ${question}`,
  ].join("\n");
}

export async function askKnowledgeLibrary(
  dependencies: KnowledgeAskDependencies,
  input: KnowledgeAskInput,
  signal?: AbortSignal,
) {
  const host = dependencies.getHost();
  if (!host) throw errorWithCode("UNSUPPORTED", "host unavailable");

  const libraryId = String(input.libraryId ?? "").trim();
  const question = String(input.question ?? "").trim();
  if (!libraryId) throw errorWithCode("INVALID_ARGUMENT", "libraryId required");
  if (!question) throw errorWithCode("INVALID_ARGUMENT", "question required");
  if (question.length > MAX_QUESTION_CHARS) {
    throw errorWithCode("INVALID_ARGUMENT", "question is too long");
  }

  const library = await host.call<{ libraries: LibraryRow[] }>("knowledge.listLibraries");
  const row = (library.libraries ?? []).find((entry) => entry.id === libraryId);
  if (!row) throw errorWithCode("INVALID_ARGUMENT", "library not found");

  const search = await host.call<SearchResult>("knowledge.search", {
    libraryId,
    query: question,
    mode: "hybrid",
    limit: MAX_SOURCES,
  });
  let hits = (search.hits ?? []).slice(0, MAX_SOURCES);
  let degraded = search.degraded === true;

  if (hits.length === 0) {
    const seen = new Set<string>();
    for (const term of fallbackTerms(question)) {
      const partial = await host.call<SearchResult>("knowledge.search", {
        libraryId,
        query: term,
        mode: "hybrid",
        limit: MAX_SOURCES,
      });
      degraded = degraded || partial.degraded === true;
      for (const hit of partial.hits ?? []) {
        if (hits.length >= MAX_SOURCES) break;
        if (seen.has(hit.documentId)) continue;
        seen.add(hit.documentId);
        hits.push(hit);
      }
      if (hits.length >= MAX_SOURCES) break;
    }
  }

  const settings = await host.call<{ defaultProviderId?: string; defaultModelId?: string }>(
    "settings.get",
  );
  const requestedKey = String(input.modelKey ?? "").trim();
  const modelKey = requestedKey || `${settings.defaultProviderId ?? ""}/${settings.defaultModelId ?? ""}`;
  const parsed = parseModelKey(modelKey);
  if (!parsed) {
    throw errorWithCode(
      "NO_MODEL",
      "No chat model is set. Choose a default model in Settings before asking the library.",
    );
  }

  const sources = hits.map((hit, index) => ({
    index: index + 1,
    documentId: hit.documentId,
    documentTitle: hit.documentTitle,
    sourcePath: hit.sourcePath ?? null,
    snippet: hit.snippet.slice(0, MAX_SOURCE_CHARS),
  }));

  const sessionId = `knowledge-ask:${crypto.randomUUID()}`;
  const launch = await dependencies.resolveAgentRuntimeLaunch(
    sessionId,
    {},
    settings,
    {
      mode: "agent",
      providerId: parsed.providerId,
      modelId: parsed.modelId,
      thinkingLevel: "off",
    },
  );
  const runtimeProvider = {
    ...launch.sidecarParams.provider,
    ...(launch.sidecarParams.provider.authKind === OAUTH_AUTH_KIND
      ? { resolveAuth: () => dependencies.vendorOAuth.resolveAuth(launch.providerId) }
      : {}),
  } as RuntimeProviderConfig;

  const context: Context = {
    systemPrompt: ASK_SYSTEM,
    messages: [
      {
        role: "user",
        content: buildPrompt(
          row.name,
          sources.length > 0
            ? question
            : `${question}\n\n(Retrieval returned no passages for this library.)`,
          sources,
        ),
        timestamp: Date.now(),
      },
    ],
  };

  const result = await completeOneShot(runtimeProvider, context, "off", {
    signal,
    sessionId,
    maxOutputTokens: MAX_ANSWER_TOKENS,
    emptyErrorCode: "EMPTY_COMPLETION",
    emptyErrorMessage: "The model returned no answer.",
  });

  return {
    answer: result.text,
    modelKey,
    sources,
    degraded,
  };
}
