import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  Cpu,
  Download,
  FileText,
  SlidersHorizontal,
} from "lucide-react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { useUnsavedNavigationGuard } from "../components/layout/UnsavedChangesContext";
import { SkillLinkedAgentsTab } from "../components/skills/SkillLinkedAgentsTab";
import { Tooltip } from "../components/Tooltip";
import { ConfirmUnsavedModal } from "../components/ui/ConfirmUnsavedModal";
import { DangerZone } from "../components/ui/DangerZone";
import { useToast } from "../components/ui/ToastProvider";
import { api } from "../lib/api";
import type { Agent, Skill } from "../types/kaio";
import { formatDateTime, formatWordCharCount } from "../utils/format";
import { downloadSkillMarkdown } from "../utils/skillMarkdown";

type SkillDetailTab = "overview" | "content" | "agents";

const VALID_TABS: SkillDetailTab[] = ["overview", "content", "agents"];

const TABS: {
  id: SkillDetailTab;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: "overview", label: "Overview", icon: SlidersHorizontal },
  { id: "content", label: "Content", icon: FileText },
  { id: "agents", label: "Linked agents", icon: Cpu },
];

export function SkillDetailPage() {
  const { skillId } = useParams<{ skillId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const { registerGuard } = useUnsavedNavigationGuard();

  const rawTab = searchParams.get("tab") as SkillDetailTab | null;
  const activeTab: SkillDetailTab =
    rawTab && VALID_TABS.includes(rawTab) ? rawTab : "overview";

  const locationState = location.state as {
    fromAgentName?: string;
    returnTo?: string;
  } | null;
  const rawReturnTo =
    searchParams.get("returnTo") ?? locationState?.returnTo ?? null;
  const safeReturnTo =
    rawReturnTo && rawReturnTo.startsWith("/agents/") ? rawReturnTo : null;
  const backTarget = safeReturnTo ?? "/skills";

  const returnAgentId = useMemo(() => {
    if (!safeReturnTo) return null;
    const match = /^\/agents\/([^/?#]+)/.exec(safeReturnTo);
    return match ? match[1] : null;
  }, [safeReturnTo]);

  const [savedSkill, setSavedSkill] = useState<Skill | null>(null);
  const [draft, setDraft] = useState<Skill | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentsLoading, setAgentsLoading] = useState(true);
  const [agentsError, setAgentsError] = useState<string | null>(null);
  const [togglingAgentId, setTogglingAgentId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unsavedModalOpen, setUnsavedModalOpen] = useState(false);

  const pendingActionRef = useRef<(() => void) | null>(null);

  const loadSkill = useCallback(async () => {
    if (!skillId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const skill = await api.getSkill(skillId);
      setSavedSkill(skill);
      setDraft(skill);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load skill.");
    } finally {
      setLoading(false);
    }
  }, [skillId]);

  const loadAgents = useCallback(async () => {
    setAgentsLoading(true);
    setAgentsError(null);
    try {
      const list = await api.listAgents();
      setAgents(list);
    } catch (err) {
      setAgentsError(
        err instanceof Error ? err.message : "Failed to load agents."
      );
    } finally {
      setAgentsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSkill();
    void loadAgents();
  }, [loadSkill, loadAgents]);

  const hasUnsavedChanges = useMemo(() => {
    if (!savedSkill || !draft) return false;
    return (
      savedSkill.name !== draft.name ||
      savedSkill.description !== draft.description ||
      savedSkill.instructions !== draft.instructions
    );
  }, [savedSkill, draft]);

  useEffect(() => {
    if (!hasUnsavedChanges) {
      registerGuard(null);
      return;
    }

    registerGuard((proceed) => {
      pendingActionRef.current = proceed;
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
    pendingActionRef.current = action;
    setUnsavedModalOpen(true);
  }

  function handleSelectTab(nextTab: SkillDetailTab) {
    if (nextTab === activeTab) return;
    guardLocalAction(() => {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set("tab", nextTab);
      setSearchParams(nextParams, { replace: true, state: location.state });
    });
  }

  function handleBackToOrigin(event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    guardLocalAction(() =>
      navigate(
        backTarget,
        safeReturnTo ? { state: { activeTab: "skills" } } : undefined
      )
    );
  }

  function updateDraft(patch: Partial<Pick<Skill, "name" | "description" | "instructions">>) {
    setJustSaved(false);
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  }

  async function handleSave(): Promise<boolean> {
    if (!draft || saving) return false;
    if (!draft.name.trim()) {
      setError("Skill name cannot be empty.");
      return false;
    }
    if (!draft.instructions.trim()) {
      setError("Instructions cannot be empty.");
      return false;
    }

    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateSkill(draft.id, {
        name: draft.name.trim(),
        description: draft.description.trim(),
        instructions: draft.instructions.trim(),
      });
      setSavedSkill(updated);
      setDraft(updated);
      setJustSaved(true);
      toast.success("Skill saved", updated.name);
      window.setTimeout(() => setJustSaved(false), 2500);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save skill.";
      setError(msg);
      toast.error("Failed to save skill", msg);
      return false;
    } finally {
      setSaving(false);
    }
  }

  function handleDiscardAndContinue() {
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    setUnsavedModalOpen(false);
    if (savedSkill) {
      setDraft(savedSkill);
    }
    action?.();
  }

  async function handleSaveAndContinue() {
    const saved = await handleSave();
    if (!saved) {
      setUnsavedModalOpen(false);
      pendingActionRef.current = null;
      return;
    }
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    setUnsavedModalOpen(false);
    action?.();
  }

  function handleOpenAgent(
    event: React.MouseEvent<HTMLAnchorElement>,
    agentId: string
  ) {
    event.preventDefault();
    guardLocalAction(() => navigate(`/agents/${agentId}?tab=skills`));
  }

  async function handleToggleAgentLink(agentId: string, enabled: boolean) {
    if (!draft || togglingAgentId !== null) return;
    setTogglingAgentId(agentId);
    setAgentsError(null);
    try {
      const result = await api.toggleAgentSkill(agentId, draft.id, enabled);
      let nextLinkedCount = 0;
      setAgents((prev) => {
        const updated = prev.map((agent) => {
          if (agent.id !== agentId) return agent;
          const nextIds = result.is_enabled
            ? Array.from(new Set([...agent.enabled_skill_ids, draft.id]))
            : agent.enabled_skill_ids.filter((id) => id !== draft.id);
          return { ...agent, enabled_skill_ids: nextIds };
        });
        nextLinkedCount = updated.filter((agent) =>
          agent.enabled_skill_ids.includes(draft.id)
        ).length;
        return updated;
      });
      setSavedSkill((prev) =>
        prev ? { ...prev, agent_count: nextLinkedCount } : prev
      );
      setDraft((prev) =>
        prev ? { ...prev, agent_count: nextLinkedCount } : prev
      );
      const agentName = agents.find((a) => a.id === agentId)?.name;
      toast.success(
        result.is_enabled ? "Skill linked" : "Skill unlinked",
        agentName
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to update agent link.";
      setAgentsError(msg);
      toast.error("Failed to update agent link", msg);
    } finally {
      setTogglingAgentId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!draft || deleting) return;
    const skillName = draft.name;
    setDeleting(true);
    setError(null);
    try {
      await api.deleteSkill(draft.id);
      registerGuard(null);
      toast.success("Skill deleted", skillName);
      navigate("/skills");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete skill.";
      setError(msg);
      toast.error("Failed to delete skill", msg);
      setDeleting(false);
    }
  }

  const returnAgentName =
    locationState?.fromAgentName?.trim() ||
    (returnAgentId
      ? agents.find((agent) => agent.id === returnAgentId)?.name
      : undefined);

  const backLabel = safeReturnTo
    ? `Back to ${returnAgentName || "Agent"}`
    : "Back to Skills";

  const saveDisabled = !hasUnsavedChanges || saving || deleting;

  return (
    <div className="h-full w-full overflow-y-auto px-4 py-4 md:px-6 md:py-5">
      <div className="mx-auto w-full max-w-6xl space-y-4">
        <div>
          <Link
            to={backTarget}
            onClick={handleBackToOrigin}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-muted transition-colors duration-100 hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            {backLabel}
          </Link>
        </div>

        {loading && (
          <div className="space-y-3" aria-busy="true">
            <div className="h-14 animate-pulse rounded-lg border border-outline bg-card" />
            <div className="h-64 animate-pulse rounded-lg border border-outline bg-card" />
          </div>
        )}

        {!loading && !draft && (
          <div className="rounded-lg border border-outline bg-card p-5">
            <h1 className="text-lg font-semibold text-ink">
              {error ? "Failed to load skill" : "Skill not found"}
            </h1>
            <p className="mt-1 text-[13px] text-ink-muted">
              {error || `No skill matched ID ${skillId ?? ""}.`}
            </p>
          </div>
        )}

        {!loading && draft && (
          <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <p className="font-mono text-[11px] font-medium leading-4 tracking-[0.08em] uppercase text-ink-muted">
                  SKILL CONFIGURATION
                </p>
                <h1 className="mt-0.5 truncate text-2xl font-semibold leading-8 tracking-[-0.02em] text-ink">
                  {draft.name || "Untitled Skill"}
                </h1>
                <span className="mt-0.5 block truncate font-mono text-xs text-slate-400">
                  {draft.slug}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Tooltip content="Export .md" side="bottom">
                  <button
                    type="button"
                    onClick={() => downloadSkillMarkdown(draft)}
                    aria-label="Export skill as Markdown"
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-outline bg-card px-3 text-[13px] font-medium text-ink transition-colors duration-100 hover:border-[#2E3650] hover:bg-elevated"
                  >
                    <Download
                      className="h-3.5 w-3.5 text-ink-muted"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    Export .md
                  </button>
                </Tooltip>
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  disabled={saveDisabled}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-md px-3.5 text-[13px] font-medium transition-all duration-100 ${
                    hasUnsavedChanges
                      ? "btn-brand"
                      : "border border-outline bg-card text-ink-muted opacity-55 cursor-not-allowed"
                  }`}
                >
                  {justSaved && !hasUnsavedChanges && (
                    <Check
                      className="h-3.5 w-3.5 text-success"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  )}
                  {saving ? "Saving..." : justSaved && !hasUnsavedChanges ? "Saved" : "Save"}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-500/30 bg-card px-4 py-3 text-[13px] text-red-300"
              >
                {error}
              </div>
            )}

            <div
              role="tablist"
              aria-label="Skill configuration sections"
              className="flex overflow-x-auto border-b border-outline"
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
                  </button>
                );
              })}
            </div>

            {activeTab === "overview" && (
              <section className="rounded-lg border border-outline bg-card p-4 space-y-4">
                <div>
                  <label
                    htmlFor="skill-detail-name"
                    className="block text-[13px] font-medium text-ink"
                  >
                    Name
                  </label>
                  <input
                    id="skill-detail-name"
                    type="text"
                    value={draft.name}
                    onChange={(event) => updateDraft({ name: event.target.value })}
                    className="mt-1.5 h-9 w-full rounded-md border border-outline bg-surface px-3 text-[13px] text-ink focus:border-primary focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="skill-detail-slug"
                      className="block text-[13px] font-medium text-ink"
                    >
                      Slug
                    </label>
                    <span className="font-mono text-[10px] uppercase text-ink-muted">
                      Read-only
                    </span>
                  </div>
                  <input
                    id="skill-detail-slug"
                    type="text"
                    value={draft.slug}
                    readOnly
                    disabled
                    className="mt-1.5 h-9 w-full cursor-not-allowed rounded-md border border-outline bg-surface/60 px-3 font-mono text-xs text-ink-muted"
                  />
                </div>

                <div>
                  <label
                    htmlFor="skill-detail-description"
                    className="block text-[13px] font-medium text-ink"
                  >
                    Description
                  </label>
                  <textarea
                    id="skill-detail-description"
                    rows={3}
                    value={draft.description}
                    onChange={(event) =>
                      updateDraft({ description: event.target.value })
                    }
                    className="mt-1.5 w-full resize-y rounded-md border border-outline bg-surface px-3 py-2 text-[13px] text-ink focus:border-primary focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 border-t border-outline pt-3.5 sm:grid-cols-2">
                  <div>
                    <p className="font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                      CREATED
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-ink tabular-nums">
                      {formatDateTime(draft.created_at)}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                      UPDATED
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-ink tabular-nums">
                      {formatDateTime(draft.updated_at)}
                    </p>
                  </div>
                </div>
              </section>
            )}

            {activeTab === "content" && (
              <section className="rounded-lg border border-outline bg-card p-4 space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-ink">Instructions</h2>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    Behavioral playbook appended to prompts for agents linked to this skill.
                  </p>
                </div>

                <div>
                  <label htmlFor="skill-detail-instructions" className="sr-only">
                    Skill instructions
                  </label>
                  <textarea
                    id="skill-detail-instructions"
                    rows={14}
                    value={draft.instructions}
                    onChange={(event) =>
                      updateDraft({ instructions: event.target.value })
                    }
                    className="min-h-72 w-full resize-y rounded-md border border-outline bg-surface p-4 font-mono text-[13px] leading-5 text-ink focus:border-primary focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-end font-mono text-[11px] text-ink-muted tabular-nums">
                  <span>{formatWordCharCount(draft.instructions)}</span>
                </div>
              </section>
            )}

            {activeTab === "agents" && (
              <SkillLinkedAgentsTab
                skillId={draft.id}
                agents={agents}
                loading={agentsLoading}
                error={agentsError}
                togglingAgentId={togglingAgentId}
                onRetry={() => void loadAgents()}
                onToggleAgent={handleToggleAgentLink}
                onOpenAgent={handleOpenAgent}
              />
            )}

            <DangerZone
              description="Deleting this skill permanently removes it and unlinks it from all agents."
              buttonLabel="Delete skill"
              targetName={savedSkill?.name || draft.name}
              busy={deleting}
              disabled={saving}
              onConfirm={handleConfirmDelete}
            />
          </>
        )}
      </div>

      <ConfirmUnsavedModal
        open={unsavedModalOpen}
        saving={saving}
        onCancel={() => {
          pendingActionRef.current = null;
          setUnsavedModalOpen(false);
        }}
        onDiscard={handleDiscardAndContinue}
        onSaveAndContinue={() => void handleSaveAndContinue()}
      />
    </div>
  );
}
