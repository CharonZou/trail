import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  KnowledgeDocument,
  KnowledgeLibrary,
  KnowledgeSearchMode,
  KnowledgeSearchResult,
} from "@trail/shared";
import { api } from "../../../lib/api";
import { Button, Input } from "../../../components/ui";
import { IconSearch, IconX } from "../../../components/icons";
import { useAppStore } from "../../../stores/app-store";
import { KnowledgeVectorNotice } from "./KnowledgeVectorNotice";
import { catalogFolders, folderOf } from "./doc-stats";

const MODES: KnowledgeSearchMode[] = ["hybrid", "keyword", "semantic"];

type SearchProps = {
  library: KnowledgeLibrary;
  documents: KnowledgeDocument[];
  autoFocus?: boolean;
  onFinished: () => void;
  onOpenDocument: (documentId: string) => void;
  onOpenSettings: () => void;
};

/**
 * The retrieval tab, laid out like EvoFlow's SearchPanel: a mode switch, one
 * search field with the primary action inside the same card, folder tags that
 * narrow the current hits, then chunk-level results that open the source doc.
 */
export function WorkbenchSearch({
  library,
  documents,
  autoFocus,
  onFinished,
  onOpenDocument,
  onOpenSettings,
}: SearchProps) {
  const { t } = useTranslation();
  const showToast = useAppStore((state) => state.showToast);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<KnowledgeSearchMode>(
    library.semanticEnabled ? "hybrid" : "keyword",
  );
  const [tagFilter, setTagFilter] = useState("");
  const [search, setSearch] = useState<KnowledgeSearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const folderTags = useMemo(() => {
    const folders = catalogFolders(documents);
    return folders.slice(0, 20).map((folder) => ({
      path: folder.path,
      label: folder.path ? `#/${folder.path.split("/").slice(-1)[0]}` : "#/",
      count: folder.documents.length,
    }));
  }, [documents]);

  const folderByDocument = useMemo(() => {
    const map = new Map<string, string>();
    for (const document of documents) map.set(document.id, folderOf(document.sourcePath));
    return map;
  }, [documents]);

  const hits = useMemo(() => {
    if (!search) return [];
    if (!tagFilter) return search.hits;
    return search.hits.filter((hit) => folderByDocument.get(hit.documentId) === tagFilter);
  }, [folderByDocument, search, tagFilter]);

  const run = useCallback(
    async (raw: string): Promise<void> => {
      const trimmed = raw.trim();
      if (!trimmed) {
        setSearch(null);
        return;
      }
      setSearching(true);
      try {
        const result = await api.knowledgeSearch({
          query: trimmed,
          libraryId: library.id,
          mode,
          limit: 40,
        });
        setSearch(result);
        if (result.semanticError) showToast(result.semanticError, { variant: "info" });
        onFinished();
      } catch (error) {
        showToast(error instanceof Error ? error.message : String(error), { variant: "error" });
      } finally {
        setSearching(false);
      }
    },
    [library.id, mode, onFinished, showToast],
  );

  return (
    <section className="kw-search">
      <div className="kw-search__bar">
        <div className="kw-search__modes" role="group" aria-label={t("knowledge.searchMode")}>
          {MODES.map((item) => (
            <button
              key={item}
              type="button"
              className={`kw-search__mode${mode === item ? " is-active" : ""}`}
              aria-pressed={mode === item}
              disabled={item !== "keyword" && !library.semanticEnabled}
              onClick={() => setMode(item)}
            >
              {t(`knowledge.mode.${item}`)}
            </button>
          ))}
        </div>

        <div className="kw-search__input-row">
          <IconSearch size={14} aria-hidden />
          <Input
            ref={inputRef}
            type="search"
            value={query}
            placeholder={t("knowledge.workbench.searchPlaceholder")}
            aria-label={t("knowledge.workbench.searchPlaceholder")}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void run(query);
            }}
          />
          {query ? (
            <button
              type="button"
              className="kw-filter__clear"
              aria-label={t("knowledge.clearSearch")}
              onClick={() => {
                setQuery("");
                setSearch(null);
              }}
            >
              <IconX size={12} />
            </button>
          ) : null}
          <Button
            size="sm"
            variant="primary"
            disabled={searching || !query.trim()}
            onClick={() => void run(query)}
          >
            {searching ? t("knowledge.searching") : t("knowledge.search")}
          </Button>
        </div>

        {folderTags.length > 0 ? (
          <div className="kw-tags kw-tags--filter">
            {folderTags.map((tag) => (
              <button
                key={tag.path || "root"}
                type="button"
                className={`kw-tag${tagFilter === tag.path ? " is-active" : ""}`}
                aria-pressed={tagFilter === tag.path}
                title={tag.path || t("knowledge.workbench.root")}
                onClick={() => setTagFilter(tagFilter === tag.path ? "" : tag.path)}
              >
                {tag.label}
                <span className="kw-tag__count">{tag.count}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {search ? (
        <div className="kw-results" aria-live="polite">
          {search.degraded ? <p className="kw-note">{t("knowledge.degraded")}</p> : null}
          {tagFilter ? (
            <p className="kw-note">
              {t("knowledge.workbench.searchFilterHint", {
                tag: `#/${tagFilter.split("/").filter(Boolean).slice(-1)[0] || ""}`,
              })}
            </p>
          ) : null}
          {hits.length === 0 ? (
            <div className="kw-search__empty">
              <p className="kw-search__empty-title">
                {t("knowledge.workbench.searchNoMatchTitle")}
              </p>
              <p className="kw-search__empty-desc">
                {t("knowledge.workbench.searchNoMatchDesc")}
              </p>
            </div>
          ) : (
            <>
              <div className="kw-search__count">
                {t("knowledge.workbench.searchResults", { count: hits.length })}
              </div>
              {hits.map((hit) => (
                <article key={`${hit.documentId}-${hit.chunkOrdinal}`} className="kw-result">
                  <header>
                    <button
                      type="button"
                      className="kw-result__title"
                      onClick={() => onOpenDocument(hit.documentId)}
                    >
                      {hit.documentTitle}
                    </button>
                    <span className="kw-result__meta">
                      {t("knowledge.chunkLabel", { index: hit.chunkOrdinal + 1 })}
                    </span>
                  </header>
                  <p>{hit.snippet}</p>
                </article>
              ))}
            </>
          )}
        </div>
      ) : (
        <div className="kw-search__empty">
          <p className="kw-search__empty-title">{t("knowledge.workbench.searchEmptyTitle")}</p>
          <p className="kw-search__empty-desc">{t("knowledge.workbench.searchEmptyDesc")}</p>
        </div>
      )}

      <KnowledgeVectorNotice library={library} onOpenSettings={onOpenSettings} />
    </section>
  );
}
