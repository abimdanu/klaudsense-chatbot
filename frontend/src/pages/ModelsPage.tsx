import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { RichSelect, type RichSelectOption } from "../components/RichSelect";
import { Tooltip } from "../components/Tooltip";
import { DELETE_ICON_BTN_CLASS } from "../components/ui/ConfirmUnsavedModal";
import { DeleteConfirmModal } from "../components/ui/DeleteConfirmModal";
import { ModelProviderIcon } from "../components/ui/ModelProviderIcon";
import { ToggleSwitch } from "../components/ui/ToggleSwitch";
import { useToast } from "../components/ui/ToastProvider";
import { api } from "../lib/api";
import type {
  DiscoveredBedrockModel,
  ModelConfig,
  ModelProvider,
} from "../types/kaio";

const PROVIDER_LABELS: Record<ModelProvider, string> = {
  bedrock: "AWS Bedrock",
  google: "Google Gemini",
  openai: "OpenAI",
};

const BASE_VENDOR_OPTIONS: RichSelectOption[] = [
  { value: "Amazon", label: "Amazon", sublabel: "AWS Bedrock runtime" },
  { value: "Anthropic", label: "Anthropic", sublabel: "AWS Bedrock Claude" },
  { value: "OpenAI", label: "OpenAI", sublabel: "OpenAI / Bedrock GPT" },
  { value: "Qwen", label: "Qwen", sublabel: "AWS Bedrock Qwen" },
  { value: "DeepSeek", label: "DeepSeek", sublabel: "AWS Bedrock DeepSeek" },
  { value: "Meta", label: "Meta", sublabel: "AWS Bedrock Llama" },
  { value: "Mistral", label: "Mistral", sublabel: "AWS Bedrock Mistral" },
  { value: "Z.AI", label: "Z.AI", sublabel: "AWS Bedrock GLM" },
  { value: "MiniMax", label: "MiniMax", sublabel: "AWS Bedrock MiniMax" },
  { value: "Moonshot AI", label: "Moonshot AI", sublabel: "AWS Bedrock Kimi" },
  { value: "xAI", label: "xAI", sublabel: "AWS Bedrock Grok" },
  { value: "Cohere", label: "Cohere", sublabel: "AWS Bedrock Cohere" },
  { value: "Google", label: "Google", sublabel: "Google Gemini API" },
  { value: "Custom", label: "Custom", sublabel: "Custom Bedrock profile ID" },
];

function matchVendorOption(rawProvider: string): string {
  const cleaned = rawProvider.trim();
  if (!cleaned) return "Amazon";
  const match = BASE_VENDOR_OPTIONS.find(
    (opt) => opt.value.toLowerCase() === cleaned.toLowerCase()
  );
  return match ? match.value : cleaned;
}

export function ModelsPage() {
  const toast = useToast();
  const [models, setModels] = useState<ModelConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<ModelConfig | null>(null);
  const [manualEntry, setManualEntry] = useState(false);
  const [selectedCatalogId, setSelectedCatalogId] = useState("");
  const [discoveredModels, setDiscoveredModels] = useState<DiscoveredBedrockModel[]>([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);

  const [nameInput, setNameInput] = useState("");
  const [modelIdInput, setModelIdInput] = useState("");
  const [vendorInput, setVendorInput] = useState("Amazon");
  const [visionInput, setVisionInput] = useState(false);
  const [supportsTemperatureInput, setSupportsTemperatureInput] = useState(true);
  const [tempOverrideTouched, setTempOverrideTouched] = useState(false);
  const [activeInput, setActiveInput] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<ModelConfig | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadModels = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.getModels();
      setModels(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load models.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadBedrockCatalog = useCallback(async (refresh = false) => {
    setDiscoverLoading(true);
    setDiscoverError(null);
    try {
      const catalog = await api.discoverBedrockModels(refresh);
      setDiscoveredModels(catalog);
    } catch (err) {
      setDiscoverError(
        err instanceof Error
          ? err.message
          : "Could not load AWS Bedrock catalog."
      );
    } finally {
      setDiscoverLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  useEffect(() => {
    if (!modalOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting) {
        setModalOpen(false);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [modalOpen, submitting]);

  const catalogOptions = useMemo<RichSelectOption[]>(
    () =>
      discoveredModels.map((item) => ({
        value: item.model_id,
        label: item.display_name,
        sublabel: `${item.provider} · ${item.model_id}`,
        icon: (
          <ModelProviderIcon
            vendor={item.provider}
            modelId={item.model_id}
            size="sm"
          />
        ),
        group:
          item.routing_type === "inference_profile"
            ? "INFERENCE PROFILES"
            : "ON-DEMAND MODELS",
        disabled: item.already_registered,
        badges: [
          ...(item.supports_vision
            ? [{ label: "Vision", tone: "accent" as const }]
            : []),
          ...(item.already_registered
            ? [{ label: "Added", tone: "muted" as const }]
            : []),
        ],
      })),
    [discoveredModels]
  );

  const vendorOptions = useMemo<RichSelectOption[]>(() => {
    const merged: RichSelectOption[] = [];
    const seen = new Set<string>();

    const addOption = (opt: RichSelectOption) => {
      const key = opt.value.trim().toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      merged.push({
        ...opt,
        icon: <ModelProviderIcon vendor={opt.value} size="sm" />,
      });
    };

    for (const opt of BASE_VENDOR_OPTIONS) {
      addOption(opt);
    }
    for (const item of discoveredModels) {
      const providerName = item.provider.trim();
      if (providerName) {
        addOption({
          value: providerName,
          label: providerName,
          sublabel: "AWS Bedrock provider",
        });
      }
    }
    for (const model of models) {
      const providerName = (model.vendor ?? "").trim();
      if (providerName) {
        addOption({
          value: providerName,
          label: providerName,
          sublabel: "AWS Bedrock provider",
        });
      }
    }
    if (vendorInput.trim()) {
      addOption({
        value: vendorInput.trim(),
        label: vendorInput.trim(),
        sublabel: "AWS Bedrock provider",
      });
    }
    return merged;
  }, [vendorInput, discoveredModels, models]);

  function openCreateModal() {
    setEditingModel(null);
    setManualEntry(false);
    setSelectedCatalogId("");
    setNameInput("");
    setModelIdInput("");
    setVendorInput("Amazon");
    setVisionInput(false);
    setSupportsTemperatureInput(true);
    setTempOverrideTouched(false);
    setActiveInput(true);
    setModalError(null);
    setModalOpen(true);
    void loadBedrockCatalog(false);
  }

  function openEditModal(model: ModelConfig) {
    setEditingModel(model);
    setManualEntry(true);
    setSelectedCatalogId("");
    setNameInput(model.display_name);
    setModelIdInput(model.model_id ?? model.id);
    setVendorInput(model.vendor ?? PROVIDER_LABELS[model.provider]);
    setVisionInput(Boolean(model.supports_vision));
    setSupportsTemperatureInput(model.supports_temperature !== false);
    setTempOverrideTouched(true);
    setActiveInput(model.is_active);
    setModalError(null);
    setModalOpen(true);
  }

  function handleSelectDiscoveredModel(selectedId: string) {
    setSelectedCatalogId(selectedId);
    const match = discoveredModels.find((item) => item.model_id === selectedId);
    if (!match) return;

    setNameInput(match.display_name);
    setModelIdInput(match.model_id);
    setVendorInput(matchVendorOption(match.provider));
    setVisionInput(match.supports_vision);
    setSupportsTemperatureInput(match.supports_temperature !== false);
    setTempOverrideTouched(false);
    setModalError(null);
  }

  async function handleModalSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;

    if (!nameInput.trim()) {
      setModalError("Display name is required.");
      return;
    }
    if (!modelIdInput.trim()) {
      setModalError("Model / Inference Profile ID is required.");
      return;
    }

    setSubmitting(true);
    setModalError(null);
    try {
      if (editingModel) {
        await api.updateModel(editingModel.id, {
          display_name: nameInput.trim(),
          model_id: modelIdInput.trim(),
          provider: vendorInput,
          supports_vision: visionInput,
          supports_temperature: supportsTemperatureInput,
          is_active: activeInput,
        });
      } else {
        await api.createModel({
          display_name: nameInput.trim(),
          model_id: modelIdInput.trim(),
          provider: vendorInput,
          supports_vision: visionInput,
          supports_temperature: supportsTemperatureInput,
          is_active: activeInput,
        });
      }
      await loadModels();
      setModalOpen(false);
      toast.success(
        editingModel ? "Model updated" : "Model registered",
        nameInput.trim()
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save model.";
      setModalError(msg);
      toast.error("Failed to save model", msg);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggle(modelId: string, nextActive: boolean) {
    if (busyId) return;
    setBusyId(modelId);
    setError(null);
    try {
      const updated = await api.toggleModel(modelId, nextActive);
      setModels((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      toast.success(
        updated.is_active ? "Model activated" : "Model deactivated",
        updated.display_name
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to update model status.";
      setError(msg);
      toast.error("Failed to update model", msg);
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return;
    const targetName = deleteTarget.display_name;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteModel(deleteTarget.id);
      setModels((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      setDeleteTarget(null);
      toast.success("Model deleted", targetName);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete model.";
      setDeleteError(msg);
      toast.error("Failed to delete model", msg);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="h-full w-full overflow-y-auto px-4 py-4 md:px-6 md:py-5">
      <div className="mx-auto w-full max-w-[1440px] space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] font-medium leading-4 tracking-[0.08em] uppercase text-ink-muted">
              AI ENGINE
            </p>
            <h1 className="mt-1 text-2xl font-semibold leading-8 tracking-[-0.02em] text-ink">
              Models
            </h1>
            <p className="mt-1.5 max-w-2xl text-[13px] leading-4.5 text-ink-muted">
              Manage AWS Bedrock, Google Gemini, and OpenAI inference endpoints. Active models appear in Agent default and fallback routing dropdowns.
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="btn-brand inline-flex h-9 items-center gap-1.5 self-start rounded-md px-3.5 text-[13px] font-medium transition-all duration-100 sm:self-auto"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Add Model
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-lg border border-red-500/30 bg-card p-5 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-[13px] text-red-300">{error}</p>
            <button
              type="button"
              onClick={() => void loadModels()}
              className="inline-flex h-8 shrink-0 items-center rounded-md border border-outline bg-elevated px-3 text-xs font-medium text-ink hover:border-[#2E3650]"
            >
              Retry
            </button>
          </div>
        )}

        {loading && !error && (
          <div className="space-y-2" aria-busy="true">
            {[0, 1, 2].map((slot) => (
              <div
                key={slot}
                className="h-16 animate-pulse rounded-lg border border-outline bg-card"
              />
            ))}
          </div>
        )}

        {!loading && !error && (
          <div className="overflow-x-auto rounded-lg border border-outline bg-card">
            <table className="w-full min-w-190 border-collapse text-left">
              <thead>
                <tr className="border-b border-outline font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                  <th className="px-5 py-3">Model</th>
                  <th className="px-4 py-3">Provider</th>
                  <th className="px-4 py-3">Modality</th>
                  <th className="px-4 py-3">Connection</th>
                  <th className="px-4 py-3 text-right">Active</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {models.map((model) => {
                  const connected = model.status === "connected";
                  const vendorLabel = model.vendor || PROVIDER_LABELS[model.provider];
                  const displayModelId = model.model_id || model.id;
                  return (
                    <tr
                      key={model.id}
                      className="transition-colors duration-100 hover:bg-elevated"
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <ModelProviderIcon
                            vendor={model.vendor ?? model.provider}
                            modelId={displayModelId}
                            size="md"
                          />
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-ink">
                              {model.display_name}
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                              {displayModelId}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-4">
                        <span className="font-mono text-xs uppercase tracking-wider text-slate-400">
                          {vendorLabel}
                        </span>
                      </td>

                      <td className="px-4 py-4">
                        <span className="font-mono text-xs uppercase tracking-wider text-slate-400">
                          {model.supports_vision ? "TEXT + IMAGE" : "TEXT"}
                          {model.supports_temperature === false ? " · FIXED TEMP" : ""}
                        </span>
                      </td>

                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-wider ${
                            connected ? "text-success" : "text-slate-400"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              connected ? "bg-success" : "bg-ink-muted"
                            }`}
                            aria-hidden="true"
                          />
                          {connected ? "Connected" : "Unconfigured"}
                        </span>
                      </td>

                      <td className="px-4 py-4">
                        <div className="flex justify-end">
                          <ToggleSwitch
                            label={`Enable ${model.display_name}`}
                            checked={model.is_active}
                            disabled={busyId === model.id}
                            onChange={(next) => void handleToggle(model.id, next)}
                          />
                        </div>
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <Tooltip content="Edit model" side="top">
                            <button
                              type="button"
                              onClick={() => openEditModal(model)}
                              aria-label={`Edit ${model.display_name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-white"
                            >
                              <Pencil
                                className="h-3.5 w-3.5"
                                strokeWidth={1.5}
                                aria-hidden="true"
                              />
                            </button>
                          </Tooltip>

                          <Tooltip content="Delete model" side="top">
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteError(null);
                                setDeleteTarget(model);
                              }}
                              aria-label={`Delete ${model.display_name}`}
                              className={`inline-flex h-8 w-8 items-center justify-center rounded-md border ${DELETE_ICON_BTN_CLASS}`}
                            >
                              <Trash2
                                className="h-3.5 w-3.5"
                                strokeWidth={1.5}
                                aria-hidden="true"
                              />
                            </button>
                          </Tooltip>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="model-modal-title"
        >
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => {
              if (!submitting) setModalOpen(false);
            }}
            aria-hidden="true"
          />

          <div className="relative z-10 w-full max-w-lg rounded-lg border border-[#23293D] bg-[#11141E]">
            <div className="flex items-center justify-between border-b border-[#23293D] px-5 py-4">
              <div>
                <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                  MODEL REGISTRY
                </p>
                <h2
                  id="model-modal-title"
                  className="mt-0.5 text-base font-semibold tracking-[-0.015em] text-white"
                >
                  {editingModel ? "Edit model" : "Add model"}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setModalOpen(false)}
                disabled={submitting}
                aria-label="Close model modal"
                className="flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-[#171B28] hover:text-white disabled:opacity-50"
              >
                <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleModalSubmit(e)} className="space-y-4 p-5">
              {!editingModel && (
                <div className="space-y-2 rounded-md border border-[#23293D] bg-[#090B11] p-3.5">
                  {!manualEntry ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="bedrock-catalog-select"
                          className="text-[13px] font-medium text-ink"
                        >
                          Select from AWS Bedrock Catalog
                        </label>
                        <Tooltip content="Refresh AWS Bedrock catalog" side="top">
                          <button
                            type="button"
                            onClick={() => void loadBedrockCatalog(true)}
                            disabled={discoverLoading}
                            aria-label="Refresh AWS Bedrock catalog"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#23293D] bg-[#11141E] text-ink-muted transition-colors hover:border-[#2E3650] hover:text-white disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${
                                discoverLoading ? "animate-spin text-primary" : ""
                              }`}
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                          </button>
                        </Tooltip>
                      </div>

                      <RichSelect
                        id="bedrock-catalog-select"
                        ariaLabel="Available on AWS Bedrock"
                        value={selectedCatalogId}
                        onChange={handleSelectDiscoveredModel}
                        options={catalogOptions}
                        searchable
                        disabled={discoverLoading && discoveredModels.length === 0}
                        placeholder={
                          discoverLoading && discoveredModels.length === 0
                            ? "Loading AWS Bedrock models..."
                            : "Choose a Bedrock model to auto-fill..."
                        }
                      />

                      {discoverError && (
                        <p className="text-xs text-amber-300">{discoverError}</p>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-slate-400">
                      Manual override enabled. Paste any cross-region profile ID, ARN, or external provider model ID below.
                    </p>
                  )}

                  <div className="flex items-center justify-between pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setManualEntry((prev) => !prev);
                        if (!manualEntry) {
                          setSelectedCatalogId("");
                        }
                      }}
                      className="font-mono text-[11px] text-primary hover:underline"
                    >
                      {manualEntry
                        ? "Select from AWS Bedrock catalog"
                        : "Enter custom model ID manually"}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="model-display-name"
                  className="block text-[13px] font-medium text-ink"
                >
                  Display Name
                </label>
                <input
                  id="model-display-name"
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="e.g., Amazon Ergo 1.0"
                  className="mt-1.5 h-9 w-full rounded-md border border-[#23293D] bg-[#090B11] px-3 text-[13px] text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="model-id-input"
                  className="block text-[13px] font-medium text-ink"
                >
                  Bedrock Model / Inference Profile ID
                </label>
                <input
                  id="model-id-input"
                  type="text"
                  value={modelIdInput}
                  onChange={(e) => {
                    const next = e.target.value;
                    setModelIdInput(next);
                    if (!tempOverrideTouched) {
                      setSupportsTemperatureInput(!next.toLowerCase().includes("ergo"));
                    }
                  }}
                  placeholder="global.amazon.ergo-1.0"
                  className="mt-1.5 h-9 w-full rounded-md border border-[#23293D] bg-[#090B11] px-3 font-mono text-[13px] text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
                />
                <p className="mt-1 text-xs text-slate-400">
                  Use cross-region inference profile ID, e.g.{" "}
                  <span className="font-mono text-slate-300">global.amazon.ergo-1.0</span>
                </p>
              </div>

              <div>
                <label
                  htmlFor="model-provider-select"
                  className="block text-[13px] font-medium text-ink"
                >
                  Provider
                </label>
                <RichSelect
                  id="model-provider-select"
                  ariaLabel="Model provider"
                  value={vendorInput}
                  onChange={(next) => setVendorInput(next)}
                  options={vendorOptions}
                  className="mt-1.5"
                />
              </div>

              <div className="space-y-2.5 pt-1">
                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-[#23293D] bg-[#090B11] px-3.5 py-2.5 text-[13px] text-ink transition-colors hover:border-[#2E3650]">
                  <span>Supports Image Inputs (Vision)</span>
                  <input
                    type="checkbox"
                    checked={visionInput}
                    onChange={(e) => setVisionInput(e.target.checked)}
                    className="h-4 w-4 shrink-0 rounded border-[#23293D] bg-[#11141E] accent-[#216CFD]"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-[#23293D] bg-[#090B11] px-3.5 py-2.5 text-[13px] text-ink transition-colors hover:border-[#2E3650]">
                  <div>
                    <span className="block">Supports Temperature</span>
                    <span className="block text-[11px] text-slate-400">
                      Uncheck for fixed-temperature models like Amazon Ergo
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={supportsTemperatureInput}
                    onChange={(e) => {
                      setTempOverrideTouched(true);
                      setSupportsTemperatureInput(e.target.checked);
                    }}
                    className="h-4 w-4 shrink-0 rounded border-[#23293D] bg-[#11141E] accent-[#216CFD]"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-[#23293D] bg-[#090B11] px-3.5 py-2.5 text-[13px] text-ink transition-colors hover:border-[#2E3650]">
                  <span>Active (available in Agent dropdowns)</span>
                  <input
                    type="checkbox"
                    checked={activeInput}
                    onChange={(e) => setActiveInput(e.target.checked)}
                    className="h-4 w-4 shrink-0 rounded border-[#23293D] bg-[#11141E] accent-[#216CFD]"
                  />
                </label>
              </div>

              {modalError && (
                <p className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {modalError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 border-t border-[#23293D] pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={submitting}
                  className="h-9 rounded-md border border-[#23293D] bg-[#171B28] px-3.5 text-[13px] font-medium text-ink hover:border-[#2E3650] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-brand h-9 rounded-md px-4 text-[13px] font-medium disabled:opacity-60"
                >
                  {submitting
                    ? "Saving..."
                    : editingModel
                      ? "Save changes"
                      : "Add model"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DeleteConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete model"
        targetName={deleteTarget?.display_name ?? ""}
        description="Deleting this model removes it from the Models registry. Models assigned to active agents must be disabled instead."
        error={deleteError}
        isDeleting={deleting}
        onCancel={() => {
          if (!deleting) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
