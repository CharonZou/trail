import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { KnowledgeLibrary, KnowledgeWikiPage, KnowledgeWikiResult } from "@trail/shared";
import { api } from "../../../lib/api";
import { TooltipButton } from "../../../components/ui";
import { IconChevronRight, IconRefresh } from "../../../components/icons";
import { useAppStore } from "../../../stores/app-store";
import { KnowledgeVectorNotice } from "./KnowledgeVectorNotice";

type WikiProps = {
  library: KnowledgeLibrary;
  onOpenDocument: (documentId: string) => void;
  onOpenSettings: () => void;
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The wiki tab is a reading index, not a second store: pages are folder
 * groupings of the documents that are already stored, with their authored
 * headings. Reloading is cheap and picks up edits saved in the reader.
 */
export function WorkbenchWiki({ library, onOpenDocument, onOpenSettings }: WikiProps) {
  const { t } = useTranslation();
  const showToast = useAppStore((state) => state.showToast);
  const [wiki, setWiki] = useState<KnowledgeWikiResult | null>(null);
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.knowledgeWiki(library.id);
      setWiki(result);
      setActiveSlug((current) => {
        if (current && result.pages.some((page) => page.slug === current)) return current;
        return result.pages[0]?.slug ?? null;
      });
    } catch (error) {
      showToast(errorText(error), { variant: "error" });
    } finally {
      setLoading(false);
    }
  }, [library.id, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const page: KnowledgeWikiPage | null =
    wiki?.pages.find((entry) => entry.slug === activeSlug) ?? null;

  return (
    <section className="kw-wiki">
      <aside className="kw-wiki__list" aria-label={t("knowledge.workbench.wiki.pages")}>
        <header className="kw-wiki__list-head">
          <span>
            {t("knowledge.workbench.wiki.pageCount", { count: wiki?.pages.length ?? 0 })}
          </span>
          <TooltipButton
            tooltip={t("knowledge.workbench.wiki.refresh")}
            ariaLabel={t("knowledge.workbench.wiki.refresh")}
            disabled={loading}
            onClick={() => void load()}
          >
            <IconRefresh size={13} />
          </TooltipButton>
        </header>
        {(wiki?.pages ?? []).map((entry) => (
          <button
            key={entry.slug}
            type="button"
            className={`kw-wiki__page-link${entry.slug === activeSlug ? " is-active" : ""}`}
            onClick={() => setActiveSlug(entry.slug)}
          >
            <span className="kw-wiki__page-name">
              {entry.title || t("knowledge.workbench.wiki.rootPage")}
            </span>
            <span className="kw-wiki__page-count">{entry.documentCount}</span>
          </button>
        ))}
        {wiki && wiki.pages.length === 0 ? (
          <p className="kw-wiki__hint">{t("knowledge.workbench.wiki.empty")}</p>
        ) : null}
      </aside>

      <div className="kw-wiki__body">
        {loading ? (
          <div className="kw-state">{t("knowledge.loading")}</div>
        ) : page ? (
          <>
            <header className="kw-wiki__head">
              <h2>{page.title || t("knowledge.workbench.wiki.rootPage")}</h2>
              <p>
                {t("knowledge.workbench.wiki.pageMeta", {
                  folder: page.folder || t("knowledge.workbench.wiki.rootPage"),
                  count: page.documentCount,
                })}
              </p>
            </header>
            <div className="kw-wiki__docs">
              {page.documents.map((doc) => (
                <article key={doc.documentId} className="kw-wiki__doc">
                  <button
                    type="button"
                    className="kw-wiki__doc-title"
                    onClick={() => onOpenDocument(doc.documentId)}
                  >
                    <IconChevronRight size={12} aria-hidden />
                    {doc.title}
                  </button>
                  {doc.headings.length > 0 ? (
                    <ul className="kw-wiki__headings">
                      {doc.headings.map((heading, index) => (
                        <li
                          key={`${doc.documentId}-${index}`}
                          style={{ paddingLeft: `${Math.max(0, heading.level - 1) * 12}px` }}
                          className={`is-h${heading.level}`}
                        >
                          {heading.text}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="kw-wiki__no-headings">
                      {t("knowledge.workbench.wiki.noHeadings")}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </>
        ) : (
          <div className="kw-state">{t("knowledge.workbench.wiki.empty")}</div>
        )}
      </div>
      <KnowledgeVectorNotice library={library} onOpenSettings={onOpenSettings} />
    </section>
  );
}
