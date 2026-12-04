import { useCallback, useEffect, useState } from "react";
import { ToggleSwitch } from "../components/ui/ToggleSwitch";
import { api } from "../lib/api";
import type { ModelConfig, ModelProvider } from "../types/kaio";

const PROVIDER_LABELS: Record<ModelProvider, string> = {
  bedrock: "AWS Bedrock",
  google: "Google Gemini",
  openai: "OpenAI",
};

export function ModelsPage() {
  const [models, setModels] = useState<ModelConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  async function handleToggle(modelId: string, nextActive: boolean) {
    if (busyId) return;
    setBusyId(modelId);
    setError(null);
    try {
      const updated = await api.toggleModel(modelId, nextActive);
      setModels((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update model status."
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="h-full w-full overflow-y-auto px-4 py-4 md:px-6 md:py-5">
      <div className="mx-auto w-full max-w-[1440px] space-y-4">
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

        {error && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-lg border border-red-500/30 bg-card p-5 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-[13px] text-red-300">{error}</p>
            <button
              type="button"
              onClick={() => void loadModels()}
              className="inline-flex h-8 shrink-0 items-center rounded-md border border-outline bg-elevated px-3 text-xs font-medium text-ink"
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
            <table className="w-full min-w-170 border-collapse text-left">
              <thead>
                <tr className="border-b border-outline font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                  <th className="px-5 py-3">Model</th>
                  <th className="px-4 py-3">Provider</th>
                  <th className="px-4 py-3">Connection</th>
                  <th className="px-5 py-3 text-right">Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {models.map((model) => {
                  const connected = model.status === "connected";
                  return (
                    <tr
                      key={model.id}
                      className="transition-colors duration-100 hover:bg-elevated"
                    >
                      <td className="px-5 py-4">
                        <p className="text-[13px] font-medium text-ink">
                          {model.display_name}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-ink-muted">
                          {model.id}
                        </p>
                      </td>

                      <td className="px-4 py-4">
                        <span className="rounded-sm border border-outline bg-surface px-2 py-0.5 font-mono text-[11px] uppercase text-ink-muted">
                          {PROVIDER_LABELS[model.provider]}
                        </span>
                      </td>

                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-sm border border-outline bg-surface px-2 py-0.5 font-mono text-[11px] uppercase ${
                            connected ? "text-success" : "text-ink-muted"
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

                      <td className="px-5 py-4">
                        <div className="flex justify-end">
                          <ToggleSwitch
                            label={`Enable ${model.display_name}`}
                            checked={model.is_active}
                            disabled={busyId === model.id}
                            onChange={(next) => void handleToggle(model.id, next)}
                          />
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
    </div>
  );
}
