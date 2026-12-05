import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { KnowledgeAskSource, KnowledgeLibrary } from "@trail/shared";
import { api } from "../../../lib/api";
import { Button } from "../../../components/ui";
import { IconArrowUp, IconChat } from "../../../components/icons";
import { useAppStore } from "../../../stores/app-store";

type ThreadMessage =
  | { role: "user"; text: string }
  | {
      role: "assistant";
      text: string;
      sources: KnowledgeAskSource[];
      modelKey: string;
      failed?: boolean;
    };

const SUGGESTIONS = ["ask.suggest1", "ask.suggest2", "ask.suggest3"] as const;

type AskProps = {
  library: KnowledgeLibrary;
  onOpenDocument: (documentId: string) => void;
  onFinished: () => void;
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Grounded Q&A: the question goes to host-core retrieval, the passages go to
 * the user's chat model, and the answer comes back with the same passage list
 * so every `[n]` in the text can open the document it came from. The thread is
 * tab-local; the only durable record is the `ask` activity row.
 */
export function WorkbenchAsk({ library, onOpenDocument, onFinished }: AskProps) {
  const { t } = useTranslation();
  const showToast = useAppStore((state) => state.showToast);
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setMessages([]);
    setInput("");
  }, [library.id]);

  useEffect(() => {
    const node = threadRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, busy]);

  const ask = async (raw: string): Promise<void> => {
    const question = raw.trim();
    if (!question || busy) return;
    setInput("");
    setMessages((previous) => [...previous, { role: "user", text: question }]);
    setBusy(true);
    try {
      const result = await api.knowledgeAsk({
        libraryId: library.id,
        question,
      });
      setMessages((previous) => [
        ...previous,
        {
          role: "assistant",
          text: result.answer,
          sources: result.sources,
          modelKey: result.modelKey,
        },
      ]);
      // The activity rail is a trail, not a transcript: record the question
      // after a successful answer so a refused call leaves no trace.
      void api.knowledgeRecordAsk({ libraryId: library.id, question }).catch(() => undefined);
      onFinished();
      if (result.degraded) showToast(t("knowledge.degraded"), { variant: "info" });
    } catch (error) {
      setMessages((previous) => [
        ...previous,
        {
          role: "assistant",
          text: errorText(error),
          sources: [],
          modelKey: "",
          failed: true,
        },
      ]);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const canSend = !busy && Boolean(input.trim());

  return (
    <section className="kw-ask">
      <header className="kw-ask__head">
        <div>
          <h2>{t("knowledge.workbench.tabs.ask")}</h2>
          <p>{t("knowledge.workbench.ask.hint", { name: library.name })}</p>
        </div>
        <span className="kw-ask__scope">{t("knowledge.workbench.ask.citeHint")}</span>
      </header>

      <div className="kw-ask__thread" ref={threadRef} aria-live="polite">
        {messages.length === 0 && !busy ? (
          <div className="kw-ask__empty">
            <span className="kw-ask__empty-icon" aria-hidden>
              <IconChat size={18} />
            </span>
            <p className="kw-ask__empty-title">{t("knowledge.workbench.ask.emptyTitle")}</p>
            <p className="kw-ask__empty-desc">{t("knowledge.workbench.ask.emptyDesc")}</p>
            <div className="kw-ask__chips">
              {SUGGESTIONS.map((key) => (
                <button
                  key={key}
                  type="button"
                  className="kw-ask__chip"
                  onClick={() => void ask(t(`knowledge.workbench.${key}`))}
                >
                  {t(`knowledge.workbench.${key}`)}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {messages.map((message, index) =>
          message.role === "user" ? (
            <article key={index} className="kw-ask__msg is-user">
              <div className="kw-ask__body">{message.text}</div>
            </article>
          ) : (
            <article
              key={index}
              className={`kw-ask__msg is-assistant${message.failed ? " is-error" : ""}`}
            >
              <span className="kw-ask__role">
                {message.failed ? t("knowledge.workbench.ask.failed") : t("knowledge.workbench.ask.answer")}
              </span>
              <div className="kw-ask__body">{message.text}</div>
              {message.sources.length > 0 ? (
                <div className="kw-ask__refs">
                  {message.sources.map((source) => (
                    <button
                      key={`${source.documentId}-${source.index}`}
                      type="button"
                      className="kw-ask__ref"
                      title={source.sourcePath ?? source.documentTitle}
                      onClick={() => onOpenDocument(source.documentId)}
                    >
                      <span className="kw-ask__ref-index">{source.index}</span>
                      {source.documentTitle}
                    </button>
                  ))}
                </div>
              ) : null}
              {message.modelKey && !message.failed ? (
                <span className="kw-ask__model">{message.modelKey}</span>
              ) : null}
            </article>
          ),
        )}

        {busy ? (
          <article className="kw-ask__msg is-assistant is-pending">
            <span className="kw-ask__role">{t("knowledge.workbench.ask.answering")}</span>
            <span className="kw-ask__dots" aria-hidden>
              <i />
              <i />
              <i />
            </span>
          </article>
        ) : null}
      </div>

      <form
        className="kw-ask__composer"
        onSubmit={(event) => {
          event.preventDefault();
          void ask(input);
        }}
      >
        <textarea
          ref={inputRef}
          value={input}
          rows={2}
          className="kw-ask__input"
          placeholder={t("knowledge.workbench.ask.placeholder")}
          aria-label={t("knowledge.workbench.ask.placeholder")}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void ask(input);
            }
          }}
        />
        <Button type="submit" variant="primary" disabled={!canSend} aria-label={t("knowledge.workbench.ask.send")}>
          <IconArrowUp size={14} />
        </Button>
      </form>
    </section>
  );
}
