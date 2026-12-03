import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Terminal } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { AgentOverviewTab } from "../components/agents/AgentOverviewTab";
import { KnowledgeTab } from "../components/agents/KnowledgeTab";
import { McpTab } from "../components/agents/McpTab";
import { SkillsTab } from "../components/agents/SkillsTab";
import { SystemPromptTab } from "../components/agents/SystemPromptTab";
import { TestChatDrawer } from "../components/agents/TestChatDrawer";
import { api } from "../lib/api";
import type {
  Agent,
  KnowledgeSource,
  ModelConfig,
  PersonalityPreset,
  Skill,
} from "../types/kaio";
import { formatDateTime, formatModelId } from "../utils/format";

type DetailTab = "overview" | "prompt" | "knowledge" | "skills" | "mcp";

const TABS: { id: DetailTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "prompt", label: "System prompt" },
  { id: "knowledge", label: "Knowledge" },
  { id: "skills", label: "Skills" },
  { id: "mcp", label: "MCP servers" },
];

function formatTemperatureLabel(agent: Agent): string {
  const preset = agent.temperature_preset.toUpperCase();
  if (agent.temperature_preset === "default") {
    return "MODEL DEFAULT";
  }
  const value = agent.temperature_value ?? 0.5;
  return `${preset} · ${value.toFixed(1)}`;
}

export function AgentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [savedAgent, setSavedAgent] = useState<Agent | null>(null);
  const [draft, setDraft] = useState<Agent | null>(null);
  const [models, setModels] = useState<ModelConfig[]>([]);
  const [knowledgeSources, setKnowledgeSources] = useState<KnowledgeSource[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [activeTab, setActiveTab] = useState<DetailTab>("overview");
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isCompact, setIsCompact] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (!id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setIsCompact(false);

    try {
      const [agentData, modelList, knowledgeList, skillList] = await Promise.all([
        api.getAgent(id),
        api.getModels(),
        api.getKnowledge(),
        api.getSkills(),
      ]);
      setSavedAgent(agentData);
      setDraft(agentData);
      setModels(modelList);
      setKnowledgeSources(knowledgeList);
      setSkills(skillList);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load agent configuration."
      );
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    const root = scrollRef.current;
    const sentinel = sentinelRef.current;
    if (!root || !sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setIsCompact(!entry.isIntersecting);
      },
      { root, threshold: 0 }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loading, draft?.id]);

  const hasUnsavedChanges = useMemo(() => {
    if (!savedAgent || !draft) return false;
    return (
      savedAgent.name !== draft.name ||
      savedAgent.description !== draft.description ||
      savedAgent.default_model_id !== draft.default_model_id ||
      savedAgent.fallback_model_id !== draft.fallback_model_id ||
      savedAgent.temperature_preset !== draft.temperature_preset ||
      savedAgent.temperature_value !== draft.temperature_value ||
      savedAgent.personality_preset !== draft.personality_preset ||
      savedAgent.system_prompt !== draft.system_prompt ||
      savedAgent.behaviors.allow_resolve_conversations !==
        draft.behaviors.allow_resolve_conversations ||
      savedAgent.behaviors.strict_rag_grounding !==
        draft.behaviors.strict_rag_grounding ||
      savedAgent.behaviors.allow_silent_replies !==
        draft.behaviors.allow_silent_replies
    );
  }, [savedAgent, draft]);

  function handleDraftChange(patch: Partial<Agent>) {
    setJustSaved(false);
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  }

  function handlePromptChange(
    personalityPreset: PersonalityPreset,
    systemPrompt: string
  ) {
    setJustSaved(false);
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            personality_preset: personalityPreset,
            system_prompt: systemPrompt,
          }
        : prev
    );
  }

  async function handleSave() {
    if (!draft || saving) return;
    if (!draft.name.trim()) {
      setError("Agent name cannot be empty.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateAgent(draft.id, {
        name: draft.name.trim(),
        description: draft.description.trim(),
        default_model_id: draft.default_model_id,
        fallback_model_id: draft.fallback_model_id,
        temperature_preset: draft.temperature_preset,
        temperature_value: draft.temperature_value,
        personality_preset: draft.personality_preset,
        system_prompt: draft.system_prompt,
        behaviors: draft.behaviors,
      });
      setSavedAgent(updated);
      setDraft(updated);
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save agent changes.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleKnowledge(knowledgeId: string, enabled: boolean) {
    if (!draft || busyToggleId) return;
    setBusyToggleId(knowledgeId);
    setError(null);
    try {
      const updated = await api.toggleAgentKnowledge(draft.id, knowledgeId, enabled);
      setSavedAgent((prev) =>
        prev
          ? {
              ...prev,
              enabled_knowledge_ids: updated.enabled_knowledge_ids,
              updated_at: updated.updated_at,
            }
          : updated
      );
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              enabled_knowledge_ids: updated.enabled_knowledge_ids,
              updated_at: updated.updated_at,
            }
          : updated
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update knowledge toggle."
      );
    } finally {
      setBusyToggleId(null);
    }
  }

  async function handleToggleSkill(skillId: string, enabled: boolean) {
    if (!draft || busyToggleId) return;
    setBusyToggleId(skillId);
    setError(null);
    try {
      const updated = await api.toggleAgentSkill(draft.id, skillId, enabled);
      setSavedAgent((prev) =>
        prev
          ? {
              ...prev,
              enabled_skill_ids: updated.enabled_skill_ids,
              updated_at: updated.updated_at,
            }
          : updated
      );
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              enabled_skill_ids: updated.enabled_skill_ids,
              updated_at: updated.updated_at,
            }
          : updated
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update skill toggle.");
    } finally {
      setBusyToggleId(null);
    }
  }

  function renderHeaderActions(compact: boolean) {
    const heightClass = compact ? "h-8" : "h-9";
    return (
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => setDrawerOpen((prev) => !prev)}
          aria-expanded={drawerOpen}
          className={`inline-flex ${heightClass} items-center gap-2 rounded-md border px-3 text-[13px] font-medium transition-colors duration-100 ${
            drawerOpen
              ? "border-active-nav-border bg-active-nav text-ink"
              : "border-outline bg-card text-ink hover:border-[#2E3648] hover:bg-elevated"
          }`}
        >
          <Terminal
            className={`h-3.5 w-3.5 ${drawerOpen ? "text-primary" : "text-ink-muted"}`}
            strokeWidth={1.5}
            aria-hidden="true"
          />
          Test Agent
        </button>

        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving}
          className={`inline-flex ${heightClass} items-center gap-1.5 rounded-md bg-primary px-3.5 text-[13px] font-medium text-white transition-colors duration-100 hover:bg-primary-hover disabled:opacity-60`}
        >
          {justSaved && (
            <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
          )}
          {saving ? "Saving..." : justSaved ? "Saved" : "Save"}
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-48px)] w-full overflow-hidden">
      <div
        ref={scrollRef}
        className="flex-1 min-w-0 h-[calc(100vh-48px)] overflow-y-auto"
      >
        {loading && (
          <div
            className="mx-auto w-full max-w-5xl space-y-4 px-5 py-6 md:px-8 md:py-7"
            aria-busy="true"
          >
            <div className="h-16 animate-pulse rounded-lg border border-outline bg-card" />
            <div className="h-20 animate-pulse rounded-lg border border-outline bg-card" />
            <div className="h-72 animate-pulse rounded-lg border border-outline bg-card" />
          </div>
        )}

        {!loading && !draft && (
          <div className="mx-auto w-full max-w-5xl space-y-6 px-5 py-6 md:px-8 md:py-7">
            <Link
              to="/agents"
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-muted transition-colors duration-100 hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              Back to AI Agents
            </Link>
            <div className="rounded-lg border border-outline bg-card p-6">
              <h1 className="text-lg font-semibold text-ink">Agent not found</h1>
              <p className="mt-1 text-[13px] text-ink-muted">
                No agent matched ID <span className="font-mono text-ink">{id}</span>.
              </p>
            </div>
          </div>
        )}

        {!loading && draft && (
          <>
            <div className="mx-auto w-full max-w-5xl space-y-5 px-5 pt-6 pb-4 md:px-8 md:pt-7">
              <div>
                <Link
                  to="/agents"
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-muted transition-colors duration-100 hover:text-ink"
                >
                  <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  Back to AI Agents
                </Link>
              </div>

              <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="min-w-0">
                  <p className="font-mono text-[11px] font-medium leading-4 tracking-[0.08em] uppercase text-ink-muted">
                    AGENT CONFIGURATION
                  </p>
                  <h1 className="mt-1 truncate text-2xl font-semibold leading-8 tracking-[-0.02em] text-ink">
                    {draft.name || "Untitled Agent"}
                  </h1>
                </div>

                {renderHeaderActions(false)}
              </div>

              <section
                aria-label="Agent metadata"
                className="grid grid-cols-1 divide-y divide-outline rounded-lg border border-outline bg-card sm:grid-cols-3 sm:divide-x sm:divide-y-0"
              >
                <div className="px-5 py-3.5 min-w-0">
                  <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
                    MODEL
                  </p>
                  <p className="mt-1 truncate font-mono text-xs font-medium text-ink">
                    {formatModelId(draft.default_model_id)}
                  </p>
                </div>

                <div className="px-5 py-3.5 min-w-0">
                  <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
                    TEMPERATURE
                  </p>
                  <p className="mt-1 truncate font-mono text-xs font-medium text-ink tabular-nums">
                    {formatTemperatureLabel(draft)}
                  </p>
                </div>

                <div className="px-5 py-3.5 min-w-0">
                  <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
                    UPDATED
                  </p>
                  <p className="mt-1 truncate font-mono text-xs font-medium text-ink tabular-nums">
                    {formatDateTime(draft.updated_at)}
                  </p>
                </div>
              </section>
            </div>

            <div ref={sentinelRef} className="h-px w-full" aria-hidden="true" />

            <div className="sticky top-0 z-20 border-b border-outline bg-surface">
              {isCompact && (
                <div className="border-b border-outline px-5 py-2.5 md:px-8">
                  <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <Link
                        to="/agents"
                        aria-label="Back to AI Agents"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline bg-card text-ink-muted transition-colors duration-100 hover:border-[#2E3648] hover:text-ink"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      </Link>

                      <span className="truncate text-sm font-semibold text-ink">
                        {draft.name || "Untitled Agent"}
                      </span>

                      <div className="hidden xl:flex min-w-0 items-center gap-1.5 font-mono text-[10px] text-ink-muted tabular-nums">
                        <span className="max-w-52 truncate rounded-sm border border-outline bg-card px-2 py-0.5">
                          {formatModelId(draft.default_model_id)}
                        </span>
                        <span className="shrink-0 rounded-sm border border-outline bg-card px-2 py-0.5">
                          {formatTemperatureLabel(draft)}
                        </span>
                        <span className="shrink-0 rounded-sm border border-outline bg-card px-2 py-0.5">
                          {formatDateTime(draft.updated_at)}
                        </span>
                      </div>
                    </div>

                    {renderHeaderActions(true)}
                  </div>
                </div>
              )}

              <div
                role="tablist"
                aria-label="Agent configuration sections"
                className="mx-auto flex w-full max-w-5xl overflow-x-auto px-5 md:px-8"
              >
                {TABS.map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(tab.id)}
                      className={`shrink-0 border-b-2 px-4 py-2.5 text-[13px] font-medium transition-colors duration-100 ${
                        active
                          ? "border-primary text-ink"
                          : "border-transparent text-ink-muted hover:text-ink"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mx-auto w-full max-w-5xl space-y-6 px-5 py-6 pb-12 md:px-8">
              {error && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-500/30 bg-card px-4 py-3 text-[13px] text-red-300"
                >
                  {error}
                </div>
              )}

              {activeTab === "overview" && (
                <AgentOverviewTab
                  agent={draft}
                  models={models}
                  onChange={handleDraftChange}
                />
              )}

              {activeTab === "prompt" && (
                <SystemPromptTab
                  personalityPreset={draft.personality_preset}
                  systemPrompt={draft.system_prompt}
                  onChange={handlePromptChange}
                />
              )}

              {activeTab === "knowledge" && (
                <KnowledgeTab
                  sources={knowledgeSources}
                  enabledIds={draft.enabled_knowledge_ids}
                  busyId={busyToggleId}
                  onToggle={(knowledgeId, enabled) =>
                    void handleToggleKnowledge(knowledgeId, enabled)
                  }
                />
              )}

              {activeTab === "skills" && (
                <SkillsTab
                  skills={skills}
                  enabledIds={draft.enabled_skill_ids}
                  busyId={busyToggleId}
                  onToggle={(skillId, enabled) =>
                    void handleToggleSkill(skillId, enabled)
                  }
                />
              )}

              {activeTab === "mcp" && <McpTab />}
            </div>
          </>
        )}
      </div>

      {!loading && draft && (
        <TestChatDrawer
          open={drawerOpen}
          agent={draft}
          hasUnsavedChanges={hasUnsavedChanges}
          onClose={() => setDrawerOpen(false)}
        />
      )}
    </div>
  );
}
