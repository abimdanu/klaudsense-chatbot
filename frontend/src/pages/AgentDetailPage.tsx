import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  Cpu,
  Globe,
  MessageSquare,
  Pencil,
  Plug,
  SlidersHorizontal,
  Terminal,
  Users,
} from "lucide-react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { Tooltip } from "../components/Tooltip";
import { useUnsavedNavigationGuard } from "../components/layout/UnsavedChangesContext";
import { ConfirmUnsavedModal } from "../components/ui/ConfirmUnsavedModal";
import { DangerZone } from "../components/ui/DangerZone";
import { useToast } from "../components/ui/ToastProvider";
import { AgentEmbedTab } from "../components/agents/AgentEmbedTab";
import { AgentLeadsTab } from "../components/agents/AgentLeadsTab";
import { AgentOverviewTab } from "../components/agents/AgentOverviewTab";
import { KnowledgeTab } from "../components/agents/KnowledgeTab";
import { McpTab } from "../components/agents/McpTab";
import { SkillsTab } from "../components/agents/SkillsTab";
import { SystemPromptTab } from "../components/agents/SystemPromptTab";
import { TestChatDrawer } from "../components/agents/TestChatDrawer";
import { api } from "../lib/api";
import type {
  Agent,
  KnowledgeFolder,
  KnowledgeSource,
  ModelConfig,
  PersonalityPreset,
  Skill,
  WidgetLead,
} from "../types/kaio";
import {
  formatDateTime,
  formatModelId,
  resolvePresetTemperature,
} from "../utils/format";
import {
  computeEffectiveKnowledgeIds,
  getDescendantFolderIds,
} from "../utils/knowledgeTree";

type DetailTab = "overview" | "prompt" | "knowledge" | "skills" | "channels" | "leads" | "mcp";

const VALID_TABS: DetailTab[] = ["overview", "prompt", "knowledge", "skills", "channels", "leads", "mcp"];

const TABS: {
  id: DetailTab;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: "overview", label: "Overview", icon: Cpu },
  { id: "prompt", label: "System prompt", icon: MessageSquare },
  { id: "knowledge", label: "Knowledge", icon: BookOpen },
  { id: "skills", label: "Skills", icon: SlidersHorizontal },
  { id: "channels", label: "Embed / Channels", icon: Globe },
  { id: "leads", label: "Leads", icon: Users },
  { id: "mcp", label: "MCP servers", icon: Plug },
];

function formatTemperatureLabel(agent: Agent, models: ModelConfig[]): string {
  const selectedModel = models.find(
    (m) => m.id === agent.default_model_id || m.model_id === agent.default_model_id
  );
  if (selectedModel?.supports_temperature === false || agent.temperature_preset === "default") {
    return "—";
  }
  const preset = agent.temperature_preset.toUpperCase();
  const value =
    resolvePresetTemperature(agent.temperature_preset, agent.temperature_value) ?? 0.5;
  return `${preset} · ${value.toFixed(1)}`;
}

export function AgentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const { registerGuard } = useUnsavedNavigationGuard();
  const [savedAgent, setSavedAgent] = useState<Agent | null>(null);
  const [draft, setDraft] = useState<Agent | null>(null);
  const [models, setModels] = useState<ModelConfig[]>([]);
  const [knowledgeSources, setKnowledgeSources] = useState<KnowledgeSource[]>([]);
  const [knowledgeFolders, setKnowledgeFolders] = useState<KnowledgeFolder[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [leads, setLeads] = useState<WidgetLead[]>([]);
  const [leadsLoading, setLeadsLoading] = useState(false);
  const [leadsError, setLeadsError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const stateTab = (location.state as { activeTab?: DetailTab } | null)?.activeTab;
  const rawTab =
    (searchParams.get("tab") as DetailTab | null) ?? stateTab ?? null;
  const activeTab: DetailTab =
    rawTab && VALID_TABS.includes(rawTab) ? rawTab : "overview";

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isCompact, setIsCompact] = useState(false);
  const [unsavedModalOpen, setUnsavedModalOpen] = useState(false);
  const [editingHeaderName, setEditingHeaderName] = useState(false);
  const [headerNameInput, setHeaderNameInput] = useState("");
  const [renamingHeader, setRenamingHeader] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  const pendingNavActionRef = useRef<(() => void) | null>(null);
  const headerNameInputRef = useRef<HTMLInputElement | null>(null);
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
      const [agentData, modelList, knowledgeList, folderList, skillList, leadList] =
        await Promise.all([
          api.getAgent(id),
          api.getModels(true),
          api.getKnowledge(),
          api.getKnowledgeFolders(),
          api.getSkills(),
          api.getAgentLeads(id),
        ]);
      setSavedAgent(agentData);
      setDraft(agentData);
      setModels(modelList);
      setKnowledgeSources(knowledgeList);
      setKnowledgeFolders(folderList);
      setSkills(skillList);
      setLeads(leadList);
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
      (draft.temperature_preset === "custom" &&
        resolvePresetTemperature(
          savedAgent.temperature_preset,
          savedAgent.temperature_value
        ) !==
          resolvePresetTemperature(
            draft.temperature_preset,
            draft.temperature_value
          )) ||
      savedAgent.personality_preset !== draft.personality_preset ||
      savedAgent.system_prompt !== draft.system_prompt ||
      savedAgent.behaviors.allow_resolve_conversations !==
        draft.behaviors.allow_resolve_conversations ||
      savedAgent.behaviors.strict_rag_grounding !==
        draft.behaviors.strict_rag_grounding ||
      savedAgent.behaviors.allow_silent_replies !==
        draft.behaviors.allow_silent_replies ||
      Boolean(savedAgent.behaviors.auto_capture_leads) !==
        Boolean(draft.behaviors.auto_capture_leads) ||
      (savedAgent.behaviors.escalation_contact_url ?? "").trim() !==
        (draft.behaviors.escalation_contact_url ?? "").trim()
    );
  }, [savedAgent, draft]);

  useEffect(() => {
    if (!hasUnsavedChanges) {
      registerGuard(null);
      return;
    }

    registerGuard((proceed) => {
      pendingNavActionRef.current = proceed;
      setUnsavedModalOpen(true);
    });

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      registerGuard(null);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [hasUnsavedChanges, registerGuard]);

  function guardLocalAction(action: () => void) {
    if (!hasUnsavedChanges) {
      action();
      return;
    }
    pendingNavActionRef.current = action;
    setUnsavedModalOpen(true);
  }

  const refreshLeads = useCallback(async () => {
    if (!id) return;
    setLeadsLoading(true);
    setLeadsError(null);
    try {
      const nextLeads = await api.getAgentLeads(id);
      setLeads(nextLeads);
    } catch (err) {
      setLeadsError(
        err instanceof Error ? err.message : "Failed to load leads."
      );
    } finally {
      setLeadsLoading(false);
    }
  }, [id]);

  function handleSelectTab(nextTab: DetailTab) {
    if (nextTab === activeTab) return;
    guardLocalAction(() => {
      setSearchParams({ tab: nextTab }, { replace: true });
      if (nextTab === "leads") {
        void refreshLeads();
      }
    });
  }

  function handleBackToAgents(event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    guardLocalAction(() => navigate("/agents"));
  }

  function handleEditSkill(skill: Skill) {
    if (!draft) return;
    const returnTo = `/agents/${draft.id}?tab=skills`;
    const targetUrl = `/skills/${skill.id}?returnTo=${encodeURIComponent(returnTo)}`;
    guardLocalAction(() =>
      navigate(targetUrl, {
        state: {
          fromAgentName: draft.name,
          returnTo,
        },
      })
    );
  }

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

  function startHeaderRename() {
    if (!draft || renamingHeader) return;
    setRenameError(null);
    setHeaderNameInput(draft.name);
    setEditingHeaderName(true);
    window.requestAnimationFrame(() => {
      headerNameInputRef.current?.focus();
      headerNameInputRef.current?.select();
    });
  }

  function cancelHeaderRename() {
    setEditingHeaderName(false);
    setRenameError(null);
    if (savedAgent) {
      setHeaderNameInput(savedAgent.name);
    }
  }

  async function commitHeaderRename() {
    if (!draft || !editingHeaderName || renamingHeader) return;
    const trimmed = headerNameInput.trim();
    if (!trimmed) {
      setRenameError("Agent name cannot be empty.");
      return;
    }
    if (savedAgent && trimmed === savedAgent.name) {
      setEditingHeaderName(false);
      setRenameError(null);
      return;
    }

    setRenamingHeader(true);
    setRenameError(null);
    try {
      const updated = await api.updateAgent(draft.id, { name: trimmed });
      setSavedAgent((prev) =>
        prev
          ? { ...prev, name: updated.name, updated_at: updated.updated_at }
          : updated
      );
      setDraft((prev) =>
        prev
          ? { ...prev, name: updated.name, updated_at: updated.updated_at }
          : updated
      );
      setEditingHeaderName(false);
      setJustSaved(true);
      toast.success("Agent renamed", updated.name);
      window.setTimeout(() => setJustSaved(false), 2500);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to rename agent.";
      setRenameError(msg);
      toast.error("Failed to rename agent", msg);
    } finally {
      setRenamingHeader(false);
    }
  }

  function handleHeaderNameKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      void commitHeaderRename();
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancelHeaderRename();
    }
  }

  async function handleSave(): Promise<boolean> {
    if (!draft || saving) return false;
    if (!draft.name.trim()) {
      setError("Agent name cannot be empty.");
      return false;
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
        temperature_value:
          draft.temperature_preset === "custom"
            ? resolvePresetTemperature("custom", draft.temperature_value)
            : null,
        personality_preset: draft.personality_preset,
        system_prompt: draft.system_prompt,
        behaviors: {
          ...draft.behaviors,
          auto_capture_leads: Boolean(draft.behaviors.auto_capture_leads),
          escalation_contact_url:
            (draft.behaviors.escalation_contact_url ?? "").trim() || null,
        },
      });
      setSavedAgent(updated);
      setDraft(updated);
      setJustSaved(true);
      toast.success("Agent saved", updated.name);
      window.setTimeout(() => setJustSaved(false), 2500);
      return true;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to save agent changes.";
      setError(msg);
      toast.error("Failed to save agent", msg);
      return false;
    } finally {
      setSaving(false);
    }
  }

  function handleDiscardAndContinue() {
    const action = pendingNavActionRef.current;
    pendingNavActionRef.current = null;
    setUnsavedModalOpen(false);
    if (savedAgent) {
      setDraft(savedAgent);
    }
    action?.();
  }

  async function handleSaveAndContinue() {
    const saved = await handleSave();
    if (!saved) {
      setUnsavedModalOpen(false);
      pendingNavActionRef.current = null;
      return;
    }
    const action = pendingNavActionRef.current;
    pendingNavActionRef.current = null;
    setUnsavedModalOpen(false);
    action?.();
  }

  async function handleToggleKnowledge(knowledgeId: string, enabled: boolean) {
    if (!draft || busyToggleId) return;
    setBusyToggleId(knowledgeId);
    setError(null);
    try {
      const result = await api.toggleAgentKnowledge(draft.id, knowledgeId, enabled);
      const targetId = result.source_id ?? knowledgeId;
      const now = new Date().toISOString();
      const applyToggle = (prev: Agent | null): Agent | null => {
        if (!prev) return prev;
        const folderRules = prev.knowledge_folder_rules ?? {};
        const baseOverrides =
          prev.knowledge_overrides ??
          Object.fromEntries(prev.enabled_knowledge_ids.map((kid) => [kid, true]));
        const nextOverrides = {
          ...baseOverrides,
          [targetId]: result.is_enabled,
        };
        const nextIds = computeEffectiveKnowledgeIds(
          knowledgeSources,
          knowledgeFolders,
          nextOverrides,
          folderRules
        );
        return {
          ...prev,
          enabled_knowledge_ids: nextIds,
          knowledge_count: nextIds.length,
          knowledge_overrides: nextOverrides,
          updated_at: now,
        };
      };
      setSavedAgent(applyToggle);
      setDraft(applyToggle);
      const sourceTitle = knowledgeSources.find((src) => src.id === targetId)?.title;
      toast.success(
        result.is_enabled ? "Knowledge enabled" : "Knowledge disabled",
        sourceTitle
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to update knowledge toggle.";
      setError(msg);
      toast.error("Failed to update knowledge", msg);
    } finally {
      setBusyToggleId(null);
    }
  }

  async function handleToggleFolder(folderId: string, enabled: boolean) {
    if (!draft || busyToggleId) return;
    setBusyToggleId(folderId);
    setError(null);
    try {
      const result = await api.toggleAgentFolder(draft.id, folderId, enabled);
      const subtreeIds = getDescendantFolderIds(knowledgeFolders, folderId);
      const subtreeDocIds = new Set(
        knowledgeSources
          .filter((src) => src.folder_id && subtreeIds.has(src.folder_id))
          .map((src) => src.id)
      );
      const now = new Date().toISOString();
      const applyFolderRule = (prev: Agent | null): Agent | null => {
        if (!prev) return prev;
        const nextRules = { ...(prev.knowledge_folder_rules ?? {}) };
        for (const idToClear of subtreeIds) {
          delete nextRules[idToClear];
        }
        if (result.is_enabled !== null) {
          nextRules[folderId] = result.is_enabled;
        }
        const nextOverrides = {
          ...(prev.knowledge_overrides ??
            Object.fromEntries(prev.enabled_knowledge_ids.map((kid) => [kid, true]))),
        };
        for (const docId of subtreeDocIds) {
          delete nextOverrides[docId];
        }
        const nextIds = computeEffectiveKnowledgeIds(
          knowledgeSources,
          knowledgeFolders,
          nextOverrides,
          nextRules
        );
        return {
          ...prev,
          enabled_knowledge_ids: nextIds,
          knowledge_count: nextIds.length,
          knowledge_folder_rules: nextRules,
          knowledge_overrides: nextOverrides,
          updated_at: now,
        };
      };
      setSavedAgent(applyFolderRule);
      setDraft(applyFolderRule);
      const folderName = knowledgeFolders.find((f) => f.id === folderId)?.name;
      toast.success(
        enabled ? "Folder enabled" : "Folder disabled",
        folderName
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to update folder rule.";
      setError(msg);
      toast.error("Failed to update folder access", msg);
    } finally {
      setBusyToggleId(null);
    }
  }

  async function handleToggleSkill(skillId: string, enabled: boolean) {
    if (!draft || busyToggleId) return;
    setBusyToggleId(skillId);
    setError(null);
    try {
      const result = await api.toggleAgentSkill(draft.id, skillId, enabled);
      const targetId = result.skill_id ?? skillId;
      const now = new Date().toISOString();
      const applyToggle = (prev: Agent | null): Agent | null => {
        if (!prev) return prev;
        const nextIds = result.is_enabled
          ? Array.from(new Set([...prev.enabled_skill_ids, targetId]))
          : prev.enabled_skill_ids.filter((item) => item !== targetId);
        return {
          ...prev,
          enabled_skill_ids: nextIds,
          updated_at: now,
        };
      };
      setSavedAgent(applyToggle);
      setDraft(applyToggle);
      const skillName = skills.find((s) => s.id === targetId)?.name;
      toast.success(
        result.is_enabled ? "Skill attached" : "Skill detached",
        skillName
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to update skill toggle.";
      setError(msg);
      toast.error("Failed to update skill", msg);
    } finally {
      setBusyToggleId(null);
    }
  }

  async function handleConfirmDeleteAgent() {
    if (!draft || deleting) return;
    const agentName = savedAgent?.name || draft.name || "Untitled Agent";
    setDeleting(true);
    setError(null);
    try {
      await api.deleteAgent(draft.id);
      registerGuard(null);
      toast.success("Agent deleted", agentName);
      navigate("/agents");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete agent.";
      setError(msg);
      toast.error("Failed to delete agent", msg);
      setDeleting(false);
    }
  }

  function renderHeaderActions(compact: boolean) {
    const heightClass = compact ? "h-8" : "h-9";
    const saveDisabled = !hasUnsavedChanges || saving || deleting;
    return (
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => setDrawerOpen((prev) => !prev)}
          aria-expanded={drawerOpen}
          className={`inline-flex ${heightClass} items-center gap-2 rounded-md border px-3 text-[13px] font-medium transition-colors duration-100 ${
            drawerOpen
              ? "border-active-nav-border bg-active-nav text-ink"
              : "border-outline bg-card text-ink hover:border-[#2E3650] hover:bg-elevated"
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
          disabled={saveDisabled}
          className={`inline-flex ${heightClass} items-center gap-1.5 rounded-md px-3.5 text-[13px] font-medium transition-all duration-100 ${
            hasUnsavedChanges
              ? "btn-brand"
              : "border border-outline bg-card text-ink-muted opacity-55 cursor-not-allowed"
          }`}
        >
          {justSaved && !hasUnsavedChanges && (
            <Check className="h-3.5 w-3.5 text-success" strokeWidth={2} aria-hidden="true" />
          )}
          {saving ? "Saving..." : justSaved && !hasUnsavedChanges ? "Saved" : "Save"}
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
            className="mx-auto w-full max-w-6xl space-y-3 px-4 py-4 md:px-6 md:py-5"
            aria-busy="true"
          >
            <div className="h-14 animate-pulse rounded-lg border border-outline bg-card" />
            <div className="h-16 animate-pulse rounded-lg border border-outline bg-card" />
            <div className="h-64 animate-pulse rounded-lg border border-outline bg-card" />
          </div>
        )}

        {!loading && !draft && (
          <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-4 md:px-6 md:py-5">
            <Link
              to="/agents"
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-muted transition-colors duration-100 hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              Back to AI Agents
            </Link>
            <div className="rounded-lg border border-outline bg-card p-5">
              <h1 className="text-lg font-semibold text-ink">
                {error ? "Failed to load agent" : "Agent not found"}
              </h1>
              <p className="mt-1 text-[13px] text-ink-muted">
                {error ? (
                  error
                ) : (
                  <>
                    No agent matched ID <span className="font-mono text-ink">{id}</span>.
                  </>
                )}
              </p>
            </div>
          </div>
        )}

        {!loading && draft && (
          <>
            <div className="mx-auto w-full max-w-6xl space-y-3.5 px-4 pt-4 pb-3 md:px-6 md:pt-5">
              <div>
                <Link
                  to="/agents"
                  onClick={handleBackToAgents}
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-muted transition-colors duration-100 hover:text-ink"
                >
                  <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  Back to AI Agents
                </Link>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-[11px] font-medium leading-4 tracking-[0.08em] uppercase text-ink-muted">
                    AGENT CONFIGURATION
                  </p>
                  {editingHeaderName ? (
                    <div className="mt-0.5 max-w-lg">
                      <label htmlFor="agent-header-name-input" className="sr-only">
                        Agent Name
                      </label>
                      <input
                        ref={headerNameInputRef}
                        id="agent-header-name-input"
                        type="text"
                        maxLength={120}
                        value={headerNameInput}
                        disabled={renamingHeader}
                        onChange={(event) => {
                          setHeaderNameInput(event.target.value);
                          setRenameError(null);
                        }}
                        onBlur={() => void commitHeaderRename()}
                        onKeyDown={handleHeaderNameKeyDown}
                        className="h-9 w-full rounded-md border border-primary bg-surface px-3 text-lg font-semibold text-ink focus:outline-none disabled:opacity-60"
                      />
                    </div>
                  ) : (
                    <Tooltip content="Click to rename agent" side="top">
                      <button
                        type="button"
                        onClick={startHeaderRename}
                        className="group mt-0.5 inline-flex max-w-full items-center gap-2 rounded-md text-left focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <h1 className="truncate text-2xl font-semibold leading-8 tracking-[-0.02em] text-ink group-hover:text-white">
                          {draft.name || "Untitled Agent"}
                        </h1>
                        <Pencil
                          className="h-3.5 w-3.5 shrink-0 text-ink-muted opacity-60 transition-opacity group-hover:text-ink group-hover:opacity-100"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      </button>
                    </Tooltip>
                  )}
                  {renameError && (
                    <p role="alert" className="mt-1 text-xs text-red-300">
                      {renameError}
                    </p>
                  )}
                </div>

                {renderHeaderActions(false)}
              </div>

              <section
                aria-label="Agent metadata"
                className="grid grid-cols-1 divide-y divide-outline rounded-lg border border-outline bg-card sm:grid-cols-3 sm:divide-x sm:divide-y-0"
              >
                <div className="px-4 py-3 min-w-0">
                  <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
                    MODEL
                  </p>
                  <p className="mt-1 truncate font-mono text-xs font-medium text-ink">
                    {formatModelId(draft.default_model_id)}
                  </p>
                </div>

                <div className="px-4 py-3 min-w-0">
                  <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
                    TEMPERATURE
                  </p>
                  <p className="mt-1 truncate font-mono text-xs font-medium text-ink tabular-nums">
                    {formatTemperatureLabel(draft, models)}
                  </p>
                </div>

                <div className="px-4 py-3 min-w-0">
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
                <div className="border-b border-outline px-4 py-2 md:px-6">
                  <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <Tooltip content="Back to AI Agents" side="bottom">
                        <Link
                          to="/agents"
                          onClick={handleBackToAgents}
                          aria-label="Back to AI Agents"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline bg-card text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-ink"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        </Link>
                      </Tooltip>

                      <span className="truncate text-sm font-semibold text-ink">
                        {draft.name || "Untitled Agent"}
                      </span>

                      <div className="hidden xl:flex min-w-0 items-center gap-2 font-mono text-[11px] text-slate-400 tabular-nums">
                        <span className="max-w-56 truncate uppercase tracking-wider">
                          {formatModelId(draft.default_model_id)}
                        </span>
                        <span className="text-[#4B5565]" aria-hidden="true">
                          ·
                        </span>
                        <span className="shrink-0">
                          {formatTemperatureLabel(draft, models)}
                        </span>
                        <span className="text-[#4B5565]" aria-hidden="true">
                          ·
                        </span>
                        <span className="shrink-0">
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
                className="mx-auto flex w-full max-w-6xl overflow-x-auto px-4 md:px-6"
              >
                {TABS.map((tab) => {
                  const active = activeTab === tab.id;
                  const TabIcon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => handleSelectTab(tab.id)}
                      className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-[13px] font-medium transition-colors duration-100 ${
                        active
                          ? "border-primary text-ink"
                          : "border-transparent text-ink-muted hover:text-ink"
                      }`}
                    >
                      <TabIcon
                        className={`h-4 w-4 shrink-0 ${
                          active ? "text-primary" : "text-ink-muted"
                        }`}
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      {tab.label}
                      {tab.id === "leads" && (
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {leads.length}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-4 pb-10 md:px-6">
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
                  folders={knowledgeFolders}
                  folderRules={draft.knowledge_folder_rules ?? {}}
                  docOverrides={
                    draft.knowledge_overrides ??
                    Object.fromEntries(
                      draft.enabled_knowledge_ids.map((kid) => [kid, true])
                    )
                  }
                  busyId={busyToggleId}
                  onToggleSource={(knowledgeId, enabled) =>
                    void handleToggleKnowledge(knowledgeId, enabled)
                  }
                  onToggleFolder={(folderId, enabled) =>
                    void handleToggleFolder(folderId, enabled)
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
                  onEditSkill={handleEditSkill}
                />
              )}

              {activeTab === "channels" && (
                <AgentEmbedTab
                  agent={draft}
                  onAgentUpdated={(updated) => {
                    setSavedAgent(updated);
                    setDraft(updated);
                  }}
                />
              )}

              {activeTab === "leads" && (
                <AgentLeadsTab
                  agentId={draft.id}
                  leads={leads}
                  loading={leadsLoading}
                  error={leadsError}
                  onRefresh={() => void refreshLeads()}
                  onLeadDeleted={(leadId) => {
                    setLeads((prev) => prev.filter((item) => item.id !== leadId));
                    setSavedAgent((prev) =>
                      prev
                        ? {
                            ...prev,
                            lead_count: Math.max(
                              0,
                              (prev.lead_count ?? leads.length) - 1
                            ),
                          }
                        : prev
                    );
                    setDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            lead_count: Math.max(
                              0,
                              (prev.lead_count ?? leads.length) - 1
                            ),
                          }
                        : prev
                    );
                  }}
                />
              )}

              {activeTab === "mcp" && <McpTab />}

              <DangerZone
                description="Deleting this agent removes it from your active workspace and disables any linked chat widget endpoints using this agent."
                buttonLabel="Delete agent"
                targetName={savedAgent?.name || draft.name || "Untitled Agent"}
                busy={deleting}
                disabled={saving}
                onConfirm={handleConfirmDeleteAgent}
              />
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

      <ConfirmUnsavedModal
        open={unsavedModalOpen}
        saving={saving}
        onCancel={() => {
          pendingNavActionRef.current = null;
          setUnsavedModalOpen(false);
        }}
        onDiscard={handleDiscardAndContinue}
        onSaveAndContinue={() => void handleSaveAndContinue()}
      />
    </div>
  );
}
