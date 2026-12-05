import type { KnowledgeLibrary } from "@trail/shared";
import { useTranslation } from "react-i18next";
import { Button } from "../../../components/ui";

type VectorNoticeProps = {
  library: KnowledgeLibrary;
  onOpenSettings: () => void;
};

/**
 * Mirrors EvoFlow's "尚未向量化" card: whenever the library has documents but
 * their chunks are not (fully) embedded, the search and wiki tabs point the
 * user at library settings instead of silently falling back to keywords.
 */
export function KnowledgeVectorNotice({ library, onOpenSettings }: VectorNoticeProps) {
  const { t } = useTranslation();
  if (library.documentCount === 0) return null;
  const total = library.chunkCount;
  const embedded = library.embeddedChunkCount;
  if (total > 0 && embedded >= total) return null;
  const missing = Math.max(total - embedded, 0);

  return (
    <aside className="kw-vector-notice" role="status" aria-live="polite">
      <div className="kw-vector-notice__copy">
        <strong>
          {embedded > 0
            ? t("knowledge.workbench.vector.partialTitle")
            : t("knowledge.workbench.vector.emptyTitle")}
        </strong>
        <span>
          {embedded > 0
            ? t("knowledge.workbench.vector.partialBody", {
                embedded,
                total,
                missing,
              })
            : t("knowledge.workbench.vector.emptyBody")}
        </span>
      </div>
      <Button size="sm" variant="primary" onClick={onOpenSettings}>
        {t("knowledge.workbench.settings.open")}
      </Button>
    </aside>
  );
}
