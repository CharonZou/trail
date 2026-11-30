/**
 * Vector model settings: the list plus add/probe/delete actions.
 *
 * A newly added local checkpoint is downloaded and loaded immediately so the
 * user learns the real vector width (and that the machine can run it) before
 * binding it to a knowledge library. Cloud rows are probed with one real
 * request for the same reason: a saved row is not proof the key works.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  EmbeddingModel,
  EmbeddingModelInput,
  EmbeddingModelProgress,
} from "@trail/shared";
import { api } from "../../lib/api";
import { Button } from "../ui";
import { IconPlus } from "../icons";
import { VectorModelDialog } from "./VectorModelDialog";

function kindLabelKey(kind: string): string {
  return kind === "local" ? "settings.embeddingKindLocal" : "settings.embeddingKindCloud";
}

export function VectorModelSettings() {
  const { t } = useTranslation();
  const [models, setModels] = useState<EmbeddingModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<"new" | EmbeddingModel | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [progress, setProgress] = useState<Record<string, EmbeddingModelProgress>>({});
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    try {
      const result = await api.embeddingModelsList();
      setModels(result.models);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
    return api.onEmbeddingModelProgress((event) => {
      setProgress((current) => {
        // A finished load leaves no trace: the row's dimension and the ready
        // state below already say it worked.
        if (event.stage === "ready") {
          const next = { ...current };
          delete next[event.modelId];
          return next;
        }
        return { ...current, [event.modelId]: event };
      });
    });
  }, []);

  async function prepare(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const result = await api.embeddingModelsPrepare(id);
      if (result.dimension) {
        setModels((current) =>
          current.map((model) =>
            model.id === id ? { ...model, dimension: result.dimension ?? null } : model,
          ),
        );
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusyId(null);
    }
  }

  async function save(input: EmbeddingModelInput) {
    const created =
      editing && editing !== "new"
        ? await api.embeddingModelsUpdate({ ...input, id: editing.id })
        : await api.embeddingModelsCreate(input);
    await refresh();
    // Download/load a new local checkpoint right away so the row becomes usable
    // without a second click. It runs after the dialog closes: the list reports
    // download progress per row, and a 1 GB fetch must not hold the dialog open.
    if (!editing || editing === "new") void prepare(created.model.id);
  }

  async function remove(id: string) {
    setBusyId(id);
    setError(null);
    try {
      await api.embeddingModelsDelete(id);
      setPendingDelete(null);
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusyId(null);
    }
  }

  async function makeDefault(id: string) {
    setBusyId(id);
    try {
      await api.embeddingModelsSetDefault(id);
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="settings-card-block">
      <div className="model-config-section-head">
        <div className="settings-card-heading-line">
          <h3 className="settings-card-heading">{t("settings.vectorModels")}</h3>
          {models.length > 0 ? (
            <span className="provider-section-count">{models.length}</span>
          ) : null}
        </div>
        <div className="provider-section-head-actions">
          <Button variant="primary" onClick={() => setEditing("new")}>
            <span className="model-config-btn-inner">
              <IconPlus size={14} />
              <span>{t("settings.addVectorModel")}</span>
            </span>
          </Button>
        </div>
      </div>

      <div className="settings-panel model-provider-panel">
        {loading ? (
          <div className="model-provider-empty">
            <div className="model-provider-empty-desc">{t("settings.embeddingLoading")}</div>
          </div>
        ) : models.length === 0 ? (
          <div className="model-provider-empty">
            <div className="model-provider-empty-title">{t("settings.embeddingNoModels")}</div>
            <div className="model-provider-empty-desc">
              {t("settings.embeddingNoModelsDesc")}
            </div>
            <Button variant="primary" onClick={() => setEditing("new")}>
              <span className="model-config-btn-inner">
                <IconPlus size={14} />
                <span>{t("settings.addVectorModel")}</span>
              </span>
            </Button>
          </div>
        ) : (
          models.map((model) => {
            const running = progress[model.id];
            return (
              <div key={model.id} className="settings-row">
                <div className="settings-row-copy">
                  <div className="settings-row-title">
                    {model.name}
                    {model.isDefault ? (
                      <span className="provider-section-count">
                        {t("settings.embeddingDefaultBadge")}
                      </span>
                    ) : null}
                  </div>
                  <div className="settings-row-detail">
                    {t(kindLabelKey(model.kind))}
                    {" · "}
                    {model.kind === "local"
                      ? model.localPath || model.repoId || model.model
                      : `${model.baseUrl ?? ""} · ${model.model}`}
                    {" · "}
                    {t("settings.embeddingDimensionShort", {
                      dimension: model.dimension ?? "—",
                    })}
                    {running
                      ? ` · ${t(`settings.embeddingStage_${running.stage}`, {
                          progress:
                            running.progress === undefined
                              ? ""
                              : `${Math.round(running.progress * 100)}%`,
                        })}`
                      : ""}
                  </div>
                  {running?.stage === "failed" && running.message ? (
                    <div className="settings-row-detail" role="alert">
                      {running.message}
                    </div>
                  ) : null}
                </div>
                <div className="settings-row-control">
                  {pendingDelete === model.id ? (
                    <>
                      <Button
                        variant="ghost"
                        disabled={busyId === model.id}
                        onClick={() => void remove(model.id)}
                      >
                        {t("settings.embeddingDeleteConfirm")}
                      </Button>
                      <Button variant="ghost" onClick={() => setPendingDelete(null)}>
                        {t("settings.cancel")}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        variant="ghost"
                        disabled={busyId === model.id}
                        onClick={() => void prepare(model.id)}
                      >
                        {model.kind === "local"
                          ? t("settings.embeddingPrepare")
                          : t("settings.embeddingProbe")}
                      </Button>
                      {!model.isDefault ? (
                        <Button
                          variant="ghost"
                          disabled={busyId === model.id}
                          onClick={() => void makeDefault(model.id)}
                        >
                          {t("settings.embeddingMakeDefault")}
                        </Button>
                      ) : null}
                      <Button variant="ghost" onClick={() => setEditing(model)}>
                        {t("settings.edit")}
                      </Button>
                      <Button variant="ghost" onClick={() => setPendingDelete(model.id)}>
                        {t("settings.embeddingDelete")}
                      </Button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {error ? (
        <p role="alert" className="settings-row-detail">
          {error}
        </p>
      ) : null}

      {editing ? (
        <VectorModelDialog
          model={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSave={save}
        />
      ) : null}
    </section>
  );
}
