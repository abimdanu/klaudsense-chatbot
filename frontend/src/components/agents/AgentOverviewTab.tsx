import type { Agent, ModelConfig, TemperaturePreset } from "../../types/kaio";
import { resolvePresetTemperature } from "../../utils/format";
import { SegmentedControl, type SegmentedOption } from "../ui/SegmentedControl";
import { ToggleSwitch } from "../ui/ToggleSwitch";

interface AgentOverviewTabProps {
  agent: Agent;
  models: ModelConfig[];
  onChange: (patch: Partial<Agent>) => void;
}

const TEMPERATURE_OPTIONS: SegmentedOption<TemperaturePreset>[] = [
  { value: "default", label: "Model default" },
  { value: "precise", label: "Precise" },
  { value: "balance", label: "Balance" },
  { value: "creative", label: "Creative" },
  { value: "custom", label: "Custom" },
];

export function AgentOverviewTab({
  agent,
  models,
  onChange,
}: AgentOverviewTabProps) {
  const activeModels = models.filter((model) => model.is_active);

  function handleTemperaturePresetChange(preset: TemperaturePreset) {
    if (preset === "custom") {
      const currentEffective = resolvePresetTemperature(
        agent.temperature_preset,
        agent.temperature_value
      );
      onChange({
        temperature_preset: "custom",
        temperature_value: resolvePresetTemperature("custom", currentEffective),
      });
      return;
    }
    onChange({
      temperature_preset: preset,
      temperature_value: null,
    });
  }

  function handleCustomTemperatureChange(raw: string) {
    if (raw.trim() === "") {
      onChange({ temperature_value: 0 });
      return;
    }
    const parsed = Number(raw);
    if (Number.isNaN(parsed)) return;
    const clamped = Math.min(1, Math.max(0, Math.round(parsed * 10) / 10));
    onChange({ temperature_value: clamped });
  }

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-outline bg-card p-4 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-ink">Identity</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Display name and operational scope shown across Kaio and conversation logs.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4">
          <div>
            <label
              htmlFor="overview-agent-name"
              className="block text-[13px] font-medium text-ink"
            >
              Name
            </label>
            <input
              id="overview-agent-name"
              type="text"
              value={agent.name}
              onChange={(event) => onChange({ name: event.target.value })}
              placeholder="e.g., Klaudsense Sales Advisor"
              className="mt-1.5 h-9 w-full rounded-md border border-outline bg-surface px-3 text-[13px] text-ink placeholder-ink-muted transition-colors duration-100 focus:border-primary focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="overview-agent-description"
              className="block text-[13px] font-medium text-ink"
            >
              Description
            </label>
            <textarea
              id="overview-agent-description"
              rows={3}
              value={agent.description}
              onChange={(event) => onChange({ description: event.target.value })}
              placeholder="Summarize what this agent handles and its escalation boundaries."
              className="mt-1.5 w-full resize-y rounded-md border border-outline bg-surface px-3 py-2 text-[13px] text-ink placeholder-ink-muted transition-colors duration-100 focus:border-primary focus:outline-none"
            />
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-outline bg-card p-4 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-ink">Model Routing</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Assign the primary inference model and an optional fallback provider.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label
              htmlFor="overview-default-model"
              className="block text-[13px] font-medium text-ink"
            >
              Default Model
            </label>
            <select
              id="overview-default-model"
              value={
                activeModels.some((m) => m.id === agent.default_model_id)
                  ? agent.default_model_id
                  : ""
              }
              onChange={(event) =>
                onChange({ default_model_id: event.target.value })
              }
              className="mt-1.5 h-9 w-full rounded-md border border-outline bg-surface px-3 text-[13px] text-ink transition-colors duration-100 focus:border-primary focus:outline-none"
            >
              {activeModels.length === 0 ? (
                <option value="" disabled>
                  No active models enabled
                </option>
              ) : (
                !activeModels.some((m) => m.id === agent.default_model_id) && (
                  <option value="" disabled>
                    Select an active model...
                  </option>
                )
              )}
              {activeModels.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.display_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="overview-fallback-model"
              className="block text-[13px] font-medium text-ink"
            >
              Fallback Model
            </label>
            <select
              id="overview-fallback-model"
              value={
                agent.fallback_model_id &&
                activeModels.some((m) => m.id === agent.fallback_model_id)
                  ? agent.fallback_model_id
                  : ""
              }
              onChange={(event) =>
                onChange({
                  fallback_model_id:
                    event.target.value === "" ? null : event.target.value,
                })
              }
              className="mt-1.5 h-9 w-full rounded-md border border-outline bg-surface px-3 text-[13px] text-ink transition-colors duration-100 focus:border-primary focus:outline-none"
            >
              <option value="">None (disabled)</option>
              {activeModels.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.display_name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="border-t border-outline pt-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span className="block text-[13px] font-medium text-ink">
                Temperature
              </span>
              <span className="block text-xs text-ink-muted">
                Lower values yield deterministic responses; higher values increase variation.
              </span>
            </div>

            <SegmentedControl
              ariaLabel="Temperature preset"
              value={agent.temperature_preset}
              options={TEMPERATURE_OPTIONS}
              onChange={handleTemperaturePresetChange}
            />
          </div>

          {agent.temperature_preset === "custom" && (
            <div className="mt-3 flex items-center gap-3 rounded-md border border-outline bg-surface px-3.5 py-2.5">
              <label
                htmlFor="overview-custom-temp"
                className="text-xs font-medium text-ink-muted"
              >
                Custom value (0.0 to 1.0)
              </label>
              <input
                id="overview-custom-temp"
                type="number"
                min={0}
                max={1}
                step={0.1}
                value={
                  resolvePresetTemperature("custom", agent.temperature_value) ?? 0.5
                }
                onChange={(event) =>
                  handleCustomTemperatureChange(event.target.value)
                }
                className="h-8 w-24 rounded-md border border-outline bg-card px-2.5 font-mono text-xs text-ink tabular-nums focus:border-primary focus:outline-none"
              />
            </div>
          )}
        </div>
      </section>

      <section className="rounded-lg border border-outline bg-card divide-y divide-outline">
        <div className="px-5 py-4">
          <h2 className="text-sm font-semibold text-ink">Behavior Controls</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Runtime guardrails enforced during both widget and sandbox turns.
          </p>
        </div>

        <div className="flex items-center justify-between gap-4 px-5 py-4">
          <div className="min-w-0">
            <label
              htmlFor="behavior-resolve"
              className="block text-[13px] font-medium text-ink"
            >
              Allow this agent to resolve conversations
            </label>
            <p className="mt-0.5 text-xs text-ink-muted">
              Mark sessions resolved when the visitor confirms their issue or booking is complete.
            </p>
          </div>
          <ToggleSwitch
            id="behavior-resolve"
            label="Allow this agent to resolve conversations"
            checked={agent.behaviors.allow_resolve_conversations}
            onChange={(next) =>
              onChange({
                behaviors: {
                  ...agent.behaviors,
                  allow_resolve_conversations: next,
                },
              })
            }
          />
        </div>

        <div className="flex items-center justify-between gap-4 px-5 py-4">
          <div className="min-w-0">
            <label
              htmlFor="behavior-strict-rag"
              className="block text-[13px] font-medium text-ink"
            >
              Enable strict RAG grounding
            </label>
            <p className="mt-0.5 text-xs text-ink-muted">
              Restrict factual claims to active Knowledge sources and cite source titles.
            </p>
          </div>
          <ToggleSwitch
            id="behavior-strict-rag"
            label="Enable strict RAG grounding"
            checked={agent.behaviors.strict_rag_grounding}
            onChange={(next) =>
              onChange({
                behaviors: {
                  ...agent.behaviors,
                  strict_rag_grounding: next,
                },
              })
            }
          />
        </div>

        <div className="flex items-center justify-between gap-4 px-5 py-4">
          <div className="min-w-0">
            <label
              htmlFor="behavior-silent-replies"
              className="block text-[13px] font-medium text-ink"
            >
              Allow silent replies
            </label>
            <p className="mt-0.5 text-xs text-ink-muted">
              Permit the agent to withhold output when an incoming message requires no response.
            </p>
          </div>
          <ToggleSwitch
            id="behavior-silent-replies"
            label="Allow silent replies"
            checked={agent.behaviors.allow_silent_replies}
            onChange={(next) =>
              onChange({
                behaviors: {
                  ...agent.behaviors,
                  allow_silent_replies: next,
                },
              })
            }
          />
        </div>
      </section>
    </div>
  );
}
