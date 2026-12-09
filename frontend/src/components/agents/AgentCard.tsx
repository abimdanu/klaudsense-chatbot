import { Link } from "react-router-dom";
import type { Agent } from "../../types/kaio";
import { formatModelId, formatShortDate } from "../../utils/format";

interface AgentCardProps {
  agent: Agent;
}

function getMonogram(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "AG";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function AgentCard({ agent }: AgentCardProps) {
  return (
    <Link
      to={`/agents/${agent.id}`}
      className="group flex flex-col justify-between rounded-lg border border-outline bg-card p-4 transition-colors duration-100 hover:border-[#2E3650] hover:bg-elevated"
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-active-nav-border bg-active-nav font-mono text-xs font-semibold tracking-[0.04em] text-primary"
              aria-hidden="true"
            >
              {getMonogram(agent.name)}
            </span>

            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold leading-5.5 tracking-[-0.015em] text-ink group-hover:text-white">
                {agent.name}
              </h2>
              <p className="mt-0.5 truncate font-mono text-xs font-medium uppercase leading-4 tracking-wider text-slate-400">
                {formatModelId(agent.default_model_id)}
              </p>
            </div>
          </div>

          {agent.behaviors.strict_rag_grounding && (
            <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[#C4B5FD]">
              <span className="h-1.5 w-1.5 rounded-full bg-secondary" aria-hidden="true" />
              GROUNDED
            </span>
          )}
        </div>

        <p className="mt-3 line-clamp-2 text-[13px] leading-4.5 text-ink-muted">
          {agent.description || "No description provided."}
        </p>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-outline pt-3.5 font-mono text-[11px] leading-4 tracking-[0.04em] tabular-nums">
        <span className="text-ink-muted">
          UPDATED <span className="text-[#4B5565]">·</span>{" "}
          <span className="text-ink">{formatShortDate(agent.updated_at)}</span>
        </span>
        <span className="text-ink-muted">
          KNOWLEDGE <span className="text-[#4B5565]">·</span>{" "}
          <span className="text-ink">
            {agent.knowledge_count ?? agent.enabled_knowledge_ids.length}
          </span>
        </span>
        <span className="text-ink-muted">
          SKILLS <span className="text-[#4B5565]">·</span>{" "}
          <span className="text-ink">{agent.enabled_skill_ids.length}</span>
        </span>
      </div>
    </Link>
  );
}
