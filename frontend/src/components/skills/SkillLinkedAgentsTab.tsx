import { useState } from "react";
import { ArrowUpRight, Cpu, Plus } from "lucide-react";
import { Link } from "react-router-dom";
import type { Agent } from "../../types/kaio";

interface SkillLinkedAgentsTabProps {
  skillId: string;
  agents: Agent[];
  loading: boolean;
  error: string | null;
  togglingAgentId: string | null;
  onRetry: () => void;
  onToggleAgent: (agentId: string, enabled: boolean) => Promise<void> | void;
  onOpenAgent: (event: React.MouseEvent<HTMLAnchorElement>, agentId: string) => void;
}

export function SkillLinkedAgentsTab({
  skillId,
  agents,
  loading,
  error,
  togglingAgentId,
  onRetry,
  onToggleAgent,
  onOpenAgent,
}: SkillLinkedAgentsTabProps) {
  const [selectedAgentId, setSelectedAgentId] = useState("");

  const linkedAgents = agents.filter((agent) =>
    agent.enabled_skill_ids.includes(skillId)
  );
  const unlinkedAgents = agents.filter(
    (agent) => !agent.enabled_skill_ids.includes(skillId)
  );
  const effectiveSelectedId = unlinkedAgents.some(
    (agent) => agent.id === selectedAgentId
  )
    ? selectedAgentId
    : "";

  async function handleLinkSelected() {
    if (!effectiveSelectedId || togglingAgentId !== null) return;
    const targetId = effectiveSelectedId;
    await onToggleAgent(targetId, true);
    setSelectedAgentId("");
  }

  return (
    <section className="rounded-lg border border-outline bg-card divide-y divide-outline">
      <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-ink">Linked agents</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Agents with this skill enabled. Link changes apply immediately.
          </p>
        </div>

        {!loading && !error && unlinkedAgents.length > 0 && (
          <div className="flex items-center gap-2">
            <label htmlFor="link-agent-select" className="sr-only">
              Select agent to link
            </label>
            <select
              id="link-agent-select"
              value={effectiveSelectedId}
              onChange={(event) => setSelectedAgentId(event.target.value)}
              disabled={togglingAgentId !== null}
              className="h-9 min-w-[190px] rounded-md border border-outline bg-surface px-3 text-[13px] text-ink focus:border-primary focus:outline-none disabled:opacity-60"
            >
              <option value="">Select agent...</option>
              {unlinkedAgents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void handleLinkSelected()}
              disabled={!effectiveSelectedId || togglingAgentId !== null}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-primary px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              {togglingAgentId && togglingAgentId === effectiveSelectedId
                ? "Linking..."
                : "Link agent"}
            </button>
          </div>
        )}

        {!loading && !error && agents.length > 0 && unlinkedAgents.length === 0 && (
          <span className="font-mono text-[11px] text-ink-muted">
            ALL AGENTS LINKED
          </span>
        )}
      </div>

      {loading && (
        <div className="space-y-3 p-4" aria-busy="true">
          <div className="h-14 animate-pulse rounded-md border border-outline bg-surface" />
          <div className="h-14 animate-pulse rounded-md border border-outline bg-surface" />
        </div>
      )}

      {!loading && error && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
          <p className="text-[13px] text-red-300">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="h-8 rounded-md border border-outline bg-elevated px-3 text-xs font-medium text-ink hover:border-[#2E3648]"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && linkedAgents.length === 0 && (
        <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted">
            <Cpu className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </span>
          <p className="mt-3 text-sm font-medium text-ink">No linked agents</p>
          <p className="mt-1 max-w-sm text-xs text-ink-muted">
            {agents.length === 0
              ? "No workspace agents exist yet."
              : "Select an agent above to link this skill to its runtime prompt."}
          </p>
        </div>
      )}

      {!loading &&
        !error &&
        linkedAgents.map((agent) => {
          const isBusy = togglingAgentId === agent.id;
          return (
            <div
              key={agent.id}
              className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted">
                  <Cpu className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                </span>

                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-ink">
                    {agent.name}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-ink-muted">
                    {agent.description || "No description provided."}
                  </p>
                  <p className="mt-1 truncate font-mono text-[11px] text-slate-400">
                    {agent.default_model_id}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Link
                  to={`/agents/${agent.id}?tab=skills`}
                  onClick={(event) => onOpenAgent(event, agent.id)}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-outline bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-[#2E3648] hover:bg-elevated"
                >
                  Open agent
                  <ArrowUpRight
                    className="h-3.5 w-3.5 text-ink-muted"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                </Link>
                <button
                  type="button"
                  onClick={() => void onToggleAgent(agent.id, false)}
                  disabled={togglingAgentId !== null}
                  className="inline-flex h-8 items-center rounded-md border border-outline bg-elevated px-2.5 text-xs font-medium text-ink-muted transition-colors hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isBusy ? "Unlinking..." : "Unlink"}
                </button>
              </div>
            </div>
          );
        })}
    </section>
  );
}
