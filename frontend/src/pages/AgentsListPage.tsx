import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, RefreshCw, Search, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { AgentCard } from "../components/agents/AgentCard";
import { useToast } from "../components/ui/ToastProvider";
import { api } from "../lib/api";
import type { Agent } from "../types/kaio";

function UnpluggedCircuitGraphic() {
  return (
    <svg
      width="72"
      height="48"
      viewBox="0 0 72 48"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="4"
        y="12"
        width="20"
        height="24"
        rx="4"
        stroke="#2A3142"
        strokeWidth="1.5"
      />
      <line x1="9" y1="20" x2="19" y2="20" stroke="#2A3142" strokeWidth="1.5" />
      <line x1="9" y1="28" x2="15" y2="28" stroke="#2A3142" strokeWidth="1.5" />
      <path d="M24 24H31" stroke="#2A3142" strokeWidth="1.5" />
      <circle cx="33" cy="24" r="2.25" stroke="#2A3142" strokeWidth="1.5" />

      <path d="M40 18L44 14M40 30L44 34" stroke="#2A3142" strokeWidth="1.5" />

      <circle cx="43" cy="24" r="2.25" stroke="#216CFD" strokeWidth="1.5" />
      <path d="M45.5 24H52" stroke="#216CFD" strokeWidth="1.5" />
      <rect
        x="52"
        y="14"
        width="16"
        height="20"
        rx="4"
        stroke="#216CFD"
        strokeWidth="1.5"
      />
      <rect x="57" y="21" width="6" height="6" rx="1.5" stroke="#216CFD" strokeWidth="1.5" />
    </svg>
  );
}

export function AgentsListPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [knowledgeCount, setKnowledgeCount] = useState(0);
  const [skillsCount, setSkillsCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const hasLoadedOnce = useRef(false);

  const loadData = useCallback(async (isRefresh = false, q?: string) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setLoadError(null);

    try {
      const [agentList, knowledgeList, skillList] = await Promise.all([
        api.listAgents(q),
        api.getKnowledge(),
        api.getSkills(),
      ]);
      setAgents(agentList);
      setKnowledgeCount(knowledgeList.length);
      setSkillsCount(skillList.length);
      hasLoadedOnce.current = true;
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Failed to load agents workspace."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const trimmedQuery = searchQuery.trim();

  useEffect(() => {
    if (!hasLoadedOnce.current) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const list = await api.listAgents(trimmedQuery);
        if (!cancelled) {
          setAgents(list);
          setLoadError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Failed to search agents.");
        }
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmedQuery]);

  const filteredAgents = useMemo(() => {
    const query = trimmedQuery.toLowerCase();
    if (!query) return agents;
    return agents.filter(
      (agent) =>
        agent.name.toLowerCase().includes(query) ||
        agent.default_model_id.toLowerCase().includes(query)
    );
  }, [agents, trimmedQuery]);

  function getNextUntitledName(): string {
    const existing = new Set(agents.map((agent) => agent.name.trim().toLowerCase()));
    if (!existing.has("untitled agent")) {
      return "Untitled Agent";
    }
    let suffix = 2;
    while (existing.has(`untitled agent ${suffix}`)) {
      suffix += 1;
    }
    return `Untitled Agent ${suffix}`;
  }

  async function handleAddAgent() {
    if (creating) return;
    setCreating(true);
    setActionError(null);
    try {
      const created = await api.createAgent({ name: getNextUntitledName() });
      toast.success("Agent created", created.name);
      navigate(`/agents/${created.id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create agent.";
      setActionError(msg);
      toast.error("Failed to create agent", msg);
      setCreating(false);
    }
  }

  return (
    <div className="h-full w-full overflow-y-auto px-4 py-4 md:px-6 md:py-5">
      <div className="mx-auto w-full max-w-[1440px] space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] font-medium leading-4 tracking-[0.08em] uppercase text-ink-muted">
              CONFIGURE
            </p>
            <h1 className="mt-1 text-2xl font-semibold leading-8 tracking-[-0.02em] text-ink">
              AI Agents
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadData(true, trimmedQuery)}
              disabled={loading || refreshing}
              className="inline-flex h-9 items-center gap-2 rounded-md border border-outline bg-card px-3.5 text-[13px] font-medium text-ink transition-colors duration-100 hover:border-[#2E3650] hover:bg-elevated disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-ink-muted ${refreshing ? "animate-spin" : ""}`}
                strokeWidth={1.5}
                aria-hidden="true"
              />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => void handleAddAgent()}
              disabled={creating}
              className="btn-brand inline-flex h-9 items-center gap-1.5 rounded-md px-3.5 text-[13px] font-medium transition-all duration-100 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              {creating ? "Creating..." : "Add agent"}
            </button>
          </div>
        </div>

        <section
          aria-label="Workspace summary"
          className="grid grid-cols-1 divide-y divide-outline rounded-lg border border-outline bg-card sm:grid-cols-3 sm:divide-x sm:divide-y-0"
        >
          <div className="px-5 py-4">
            <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
              AI AGENTS
            </p>
            <p className="mt-1.5 text-[28px] font-semibold leading-8.5 tracking-[-0.02em] text-ink tabular-nums">
              {loading ? "--" : agents.length}
            </p>
          </div>

          <div className="px-5 py-4">
            <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
              KNOWLEDGE SOURCES
            </p>
            <p className="mt-1.5 text-[28px] font-semibold leading-8.5 tracking-[-0.02em] text-ink tabular-nums">
              {loading ? "--" : knowledgeCount}
            </p>
          </div>

          <div className="px-5 py-4">
            <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
              ACTIVE SKILLS
            </p>
            <p className="mt-1.5 text-[28px] font-semibold leading-8.5 tracking-[-0.02em] text-ink tabular-nums">
              {loading ? "--" : skillsCount}
            </p>
          </div>
        </section>

        <div>
          <label htmlFor="agents-search" className="sr-only">
            Search agents by name or model ID
          </label>
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3.5 h-4 w-4 text-ink-muted"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <input
              id="agents-search"
              type="text"
              role="searchbox"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search by name or model..."
              className="h-10 w-full rounded-md border border-outline bg-card pl-10 pr-9 text-[13px] text-ink placeholder-ink-muted transition-colors duration-100 focus:border-primary focus:bg-elevated focus:outline-none"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search query"
                className="absolute right-2.5 flex h-6 w-6 items-center justify-center rounded-sm text-ink-muted hover:bg-elevated hover:text-ink"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {actionError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-950/20 px-4 py-3 text-[13px] text-red-300"
          >
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              aria-label="Dismiss error"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-red-300/80 hover:bg-red-500/20 hover:text-red-200"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        )}

        {loadError && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-lg border border-red-500/30 bg-card p-5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p className="text-sm font-medium text-ink">
                Could not load AI Agents
              </p>
              <p className="mt-0.5 text-[13px] text-ink-muted">{loadError}</p>
            </div>
            <button
              type="button"
              onClick={() => void loadData(false)}
              className="inline-flex h-9 shrink-0 items-center rounded-md border border-outline bg-elevated px-3.5 text-[13px] font-medium text-ink hover:border-[#2E3650]"
            >
              Retry
            </button>
          </div>
        )}

        {loading && !loadError && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" aria-busy="true">
            {[0, 1].map((slot) => (
              <div
                key={slot}
                className="h-42 animate-pulse rounded-lg border border-outline bg-card p-5"
              >
                <div className="flex items-center gap-3">
                  <div className="h-9 w-9 rounded-md bg-elevated" />
                  <div className="space-y-2">
                    <div className="h-4 w-44 rounded bg-elevated" />
                    <div className="h-3 w-56 rounded bg-elevated" />
                  </div>
                </div>
                <div className="mt-5 h-3 w-full rounded bg-elevated" />
                <div className="mt-2 h-3 w-2/3 rounded bg-elevated" />
              </div>
            ))}
          </div>
        )}

        {!loading && !loadError && filteredAgents.length === 0 && trimmedQuery !== "" && (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <UnpluggedCircuitGraphic />
            <h2 className="mt-4 text-sm font-semibold text-ink">
              No matching agents
            </h2>
            <p className="mt-1 max-w-md text-[13px] text-ink-muted">
              No agents matched "{trimmedQuery}". Try another name or model ID.
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="mt-4 h-9 rounded-md border border-outline bg-card px-4 text-[13px] font-medium text-ink transition-colors duration-100 hover:border-[#2E3650] hover:bg-elevated"
            >
              Clear filter
            </button>
          </div>
        )}

        {!loading && !loadError && filteredAgents.length === 0 && trimmedQuery === "" && (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <UnpluggedCircuitGraphic />
            <h2 className="mt-4 text-sm font-semibold text-ink">
              No agents configured
            </h2>
            <p className="mt-1 max-w-md text-[13px] text-ink-muted">
              Create an AI agent to assign a model, system prompt, and knowledge sources.
            </p>
            <button
              type="button"
              onClick={() => void handleAddAgent()}
              disabled={creating}
              className="btn-brand mt-4 h-9 rounded-md px-4 text-[13px] font-medium transition-all duration-100 disabled:opacity-60"
            >
              Add agent
            </button>
          </div>
        )}

        {!loading && !loadError && filteredAgents.length > 0 && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {filteredAgents.map((agent) => (
              <AgentCard key={agent.id} agent={agent} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
