/**
 * Add/edit dialog for a vector model.
 *
 * Cloud: an OpenAI-compatible `/embeddings` endpoint with its own base URL,
 * key and model id. Local: a sentence-transformers checkpoint, either one of
 * the one-click presets, an arbitrary Hugging Face repository, or a directory
 * the user already downloaded.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LOCAL_EMBEDDING_PRESETS,
  type EmbeddingModel,
  type EmbeddingModelInput,
  type EmbeddingModelKind,
} from "@trail/shared";
import { api } from "../../lib/api";
import { Button, Field, Input, OverlayBackdrop, Select, portalOverlay } from "../ui";

export type VectorModelDialogProps = {
  model?: EmbeddingModel | null;
  onClose: () => void;
  onSave: (input: EmbeddingModelInput) => Promise<void>;
};

export function VectorModelDialog({ model, onClose, onSave }: VectorModelDialogProps) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<EmbeddingModelKind>(model?.kind ?? "cloud");
  const [name, setName] = useState(model?.name ?? "");
  const [baseUrl, setBaseUrl] = useState(model?.baseUrl ?? "");
  const [modelId, setModelId] = useState(
    model?.kind === "cloud" ? model.model : "",
  );
  const [apiKey, setApiKey] = useState("");
  const [dimension, setDimension] = useState(
    model?.dimension ? String(model.dimension) : "",
  );
  const [repoId, setRepoId] = useState(model?.repoId ?? "");
  const [localPath, setLocalPath] = useState(model?.localPath ?? "");
  const [dtype, setDtype] = useState(model?.dtype ?? "fp32");
  const [setDefault, setSetDefault] = useState(model?.isDefault ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preset = LOCAL_EMBEDDING_PRESETS.find((entry) => entry.repoId === repoId);

  async function browse() {
    const directory = await api.embeddingModelsPickDirectory();
    if (directory) setLocalPath(directory);
  }

  async function submit() {
    setError(null);
    const trimmedName = name.trim();
    const trimmedModel = modelId.trim();
    // A free-text dimension would otherwise travel as NaN and be dropped
    // silently, leaving the row with no width while the checkpoint disagrees.
    const parsedDimension = dimension.trim() ? Number(dimension.trim()) : null;
    if (
      parsedDimension !== null &&
      (!Number.isInteger(parsedDimension) ||
        parsedDimension < 1 ||
        parsedDimension > 32_768)
    ) {
      setError(t("settings.embeddingDimensionInvalid"));
      return;
    }
    if (kind === "cloud" && (!trimmedModel || !baseUrl.trim())) {
      setError(t("settings.embeddingCloudRequired"));
      return;
    }
    if (kind === "local" && !repoId.trim() && !localPath.trim()) {
      setError(t("settings.embeddingLocalRequired"));
      return;
    }
    if (!trimmedName && !trimmedModel && !repoId && !localPath) {
      setError(t("settings.embeddingNameRequired"));
      return;
    }
    setSaving(true);
    try {
      await onSave({
        kind,
        name: trimmedName || preset?.label || trimmedModel || repoId,
        baseUrl: kind === "cloud" ? baseUrl.trim() : null,
        model: kind === "cloud" ? trimmedModel : repoId || localPath,
        apiKey: kind === "cloud" && apiKey.trim() ? apiKey.trim() : null,
        dimension: parsedDimension,
        repoId: kind === "local" ? repoId.trim() || null : null,
        localPath: kind === "local" ? localPath.trim() || null : null,
        dtype: kind === "local" ? dtype : null,
        setDefault,
      });
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setSaving(false);
    }
  }

  return portalOverlay(
    <OverlayBackdrop
      className="overlay provider-setup-overlay"
      role="presentation"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        className="dialog provider-setup-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="vector-model-dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="provider-setup-head">
          <h3 id="vector-model-dialog-title" className="provider-setup-title">
            {model ? t("settings.editVectorModel") : t("settings.addVectorModel")}
          </h3>
          <div className="provider-setup-head-actions">
            <Button variant="ghost" size="sm" disabled={saving} onClick={onClose}>
              {t("settings.cancel")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={saving}
              onClick={() => void submit()}
            >
              {saving ? t("settings.embeddingSaving") : t("settings.embeddingSaveAdd")}
            </Button>
          </div>
        </div>

        <div className="provider-setup-body">
          <p className="settings-row-detail">{t("settings.addVectorModelDesc")}</p>

          <div className="settings-segment" role="radiogroup">
            {(["cloud", "local"] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={kind === option}
                className="settings-segment-item"
                data-active={kind === option ? "true" : "false"}
                disabled={!!model}
                onClick={() => setKind(option)}
              >
                {option === "cloud"
                  ? t("settings.embeddingKindCloud")
                  : t("settings.embeddingKindLocal")}
              </button>
            ))}
          </div>

          {kind === "cloud" ? (
            <div className="space-y-3">
              <Field label={t("settings.embeddingBaseUrl")}>
                <Input
                  value={baseUrl}
                  placeholder="https://api.openai.com/v1"
                  onChange={(event) => setBaseUrl(event.target.value)}
                />
              </Field>
              <Field label={t("settings.embeddingModelId")}>
                <Input
                  value={modelId}
                  placeholder="text-embedding-3-small"
                  onChange={(event) => setModelId(event.target.value)}
                />
              </Field>
              <Field
                label={t("settings.apiKey")}
                hint={model?.hasSecret ? t("settings.embeddingApiKeyKeep") : undefined}
              >
                <Input
                  type="password"
                  value={apiKey}
                  autoComplete="off"
                  onChange={(event) => setApiKey(event.target.value)}
                />
              </Field>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <div className="settings-row-title">{t("settings.embeddingPresets")}</div>
                <div className="max-h-56 space-y-1 overflow-y-auto pt-2">
                  {LOCAL_EMBEDDING_PRESETS.map((entry) => (
                    <label
                      key={entry.repoId}
                      className="settings-row cursor-pointer"
                    >
                      <div className="settings-row-copy">
                        <div className="settings-row-title">
                          {entry.label}
                          {entry.recommended ? (
                            <span className="provider-section-count">
                              {t("settings.embeddingRecommended")}
                            </span>
                          ) : null}
                        </div>
                        <div className="settings-row-detail">
                          {t("settings.embeddingPresetMeta", {
                            size: entry.sizeLabel,
                            dimension: entry.dimension,
                          })}
                        </div>
                      </div>
                      <div className="settings-row-control">
                        <input
                          type="radio"
                          name="embedding-preset"
                          checked={repoId === entry.repoId}
                          onChange={() => {
                            setRepoId(entry.repoId);
                            setLocalPath("");
                            if (!name.trim()) setName(entry.label);
                            // The preset knows its width; filling it keeps the
                            // row honest before the first download finishes.
                            if (!dimension.trim()) {
                              setDimension(String(entry.dimension));
                            }
                          }}
                        />
                      </div>
                    </label>
                  ))}
                </div>
              </div>
              <Field label={t("settings.embeddingCustomRepo")}>
                <Input
                  value={localPath ? "" : repoId}
                  placeholder="BAAI/bge-small-zh-v1.5"
                  onChange={(event) => {
                    setRepoId(event.target.value);
                    setLocalPath("");
                  }}
                />
              </Field>
              <Field label={t("settings.embeddingLocalDir")} hint={t("settings.embeddingLocalDirHint")}>
                <div className="flex gap-2">
                  <Input
                    value={localPath}
                    placeholder="D:\\models\\bge-small-zh-v1.5"
                    onChange={(event) => {
                      setLocalPath(event.target.value);
                      if (event.target.value) setRepoId("");
                    }}
                  />
                  <Button
                    variant="ghost"
                    className="shrink-0 whitespace-nowrap"
                    onClick={() => void browse()}
                  >
                    {t("settings.embeddingBrowse")}
                  </Button>
                </div>
              </Field>
              <Field label={t("settings.embeddingDtype")}>
                <Select value={dtype} onChange={(event) => setDtype(event.target.value)}>
                  <option value="fp32">{t("settings.embeddingDtypeFp32")}</option>
                  <option value="fp16">{t("settings.embeddingDtypeFp16")}</option>
                  <option value="q8">{t("settings.embeddingDtypeQ8")}</option>
                </Select>
              </Field>
            </div>
          )}

          <Field label={t("settings.embeddingName")}>
            <Input
              value={name}
              placeholder={preset?.label ?? ""}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>

          <Field
            label={t("settings.embeddingDimension")}
            hint={t("settings.embeddingDimensionHint")}
          >
            <Input
              value={dimension}
              inputMode="numeric"
              placeholder="512"
              onChange={(event) => setDimension(event.target.value)}
            />
          </Field>

          <label className="settings-row cursor-pointer">
            <div className="settings-row-copy">
              <div className="settings-row-title">{t("settings.embeddingSetDefault")}</div>
            </div>
            <div className="settings-row-control">
              <input
                type="checkbox"
                checked={setDefault}
                onChange={(event) => setSetDefault(event.target.checked)}
              />
            </div>
          </label>

          {error ? (
            <p role="alert" className="provider-setup-field-error">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </OverlayBackdrop>,
  );
}
