import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bot, Download, Plus, Search, Trash2, Upload, X } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { ImportSkillsModal } from "../components/skills/ImportSkillsModal";
import { Tooltip } from "../components/Tooltip";
import { DELETE_ICON_BTN_CLASS } from "../components/ui/ConfirmUnsavedModal";
import { DeleteConfirmModal } from "../components/ui/DeleteConfirmModal";
import { EmptyState } from "../components/ui/EmptyState";
import { useToast } from "../components/ui/ToastProvider";
import { api } from "../lib/api";
import type { Skill } from "../types/kaio";
import { formatShortDate, toKebabSlug } from "../utils/format";
import { downloadSkillMarkdown } from "../utils/skillMarkdown";

function SkillsEmptyGraphic() {
  return (
    <svg
      width="72"
      height="48"
      viewBox="0 0 72 48"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <line x1="12" y1="15" x2="60" y2="15" stroke="#2A3142" strokeWidth="1.5" />
      <circle cx="28" cy="15" r="4" fill="#10131A" stroke="#216CFD" strokeWidth="1.5" />
      <line x1="12" y1="26" x2="60" y2="26" stroke="#2A3142" strokeWidth="1.5" />
      <circle cx="46" cy="26" r="4" fill="#10131A" stroke="#2A3142" strokeWidth="1.5" />
      <line x1="12" y1="37" x2="60" y2="37" stroke="#2A3142" strokeWidth="1.5" />
      <circle cx="22" cy="37" r="4" fill="#10131A" stroke="#2A3142" strokeWidth="1.5" />
    </svg>
  );
}

export function SkillsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [allSkills, setAllSkills] = useState<Skill[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Skill | null>(null);
  const hasLoadedOnce = useRef(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [slugInput, setSlugInput] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadSkills = useCallback(async (q?: string) => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.getSkills(q);
      setSkills(list);
      if (!q) {
        setAllSkills(list);
      }
      hasLoadedOnce.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load skills.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSkills();
  }, [loadSkills]);

  const trimmedQuery = searchQuery.trim();

  useEffect(() => {
    if (!hasLoadedOnce.current) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const list = await api.getSkills(trimmedQuery);
        if (!cancelled) {
          setSkills(list);
          if (!trimmedQuery) {
            setAllSkills(list);
          }
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to search skills.");
        }
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmedQuery]);

  useEffect(() => {
    if (!modalOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setModalOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [modalOpen]);

  const normalizedSlug = useMemo(() => toKebabSlug(slugInput), [slugInput]);

  const isDuplicateSlug = useMemo(() => {
    if (!normalizedSlug) return false;
    return allSkills.some(
      (item) => item.slug.toLowerCase() === normalizedSlug.toLowerCase()
    );
  }, [allSkills, normalizedSlug]);

  const filteredSkills = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    if (!q) return skills;
    return skills.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q)
    );
  }, [skills, trimmedQuery]);

  function openCreateModal() {
    setName("");
    setSlugInput("");
    setSlugTouched(false);
    setDescription("");
    setInstructions("");
    setModalError(null);
    setModalOpen(true);
  }

  function handleNameChange(nextName: string) {
    setName(nextName);
    if (!slugTouched) {
      setSlugInput(toKebabSlug(nextName));
    }
  }

  function handleSlugChange(raw: string) {
    setSlugTouched(true);
    setSlugInput(raw.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+/, ""));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;

    if (!name.trim()) {
      setModalError("Skill name is required.");
      return;
    }
    if (!normalizedSlug) {
      setModalError("Slug must contain lowercase letters or digits.");
      return;
    }
    if (isDuplicateSlug) {
      setModalError("This slug already exists.");
      return;
    }
    if (!instructions.trim()) {
      setModalError("Instructions are required.");
      return;
    }

    setSubmitting(true);
    setModalError(null);
    try {
      const created = await api.createSkill({
        name: name.trim(),
        slug: normalizedSlug,
        description: description.trim(),
        instructions: instructions.trim(),
      });
      setAllSkills((prev) => [created, ...prev]);
      setSkills((prev) => [created, ...prev]);
      setModalOpen(false);
      toast.success("Skill created", created.name);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save skill.";
      setModalError(msg);
      toast.error("Failed to create skill", msg);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deletingId) return;
    const targetId = deleteTarget.id;
    const targetName = deleteTarget.name;
    setDeletingId(targetId);
    setError(null);
    try {
      await api.deleteSkill(targetId);
      setAllSkills((prev) => prev.filter((item) => item.id !== targetId));
      setSkills((prev) => prev.filter((item) => item.id !== targetId));
      setDeleteTarget(null);
      toast.success("Skill deleted", targetName);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete skill.";
      setError(msg);
      setDeleteTarget(null);
      toast.error("Failed to delete skill", msg);
    } finally {
      setDeletingId(null);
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
            <h1 className="mt-0.5 text-2xl font-semibold leading-8 tracking-[-0.02em] text-ink">
              Skills
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-outline bg-card px-3.5 text-[13px] font-medium text-ink transition-colors duration-100 hover:border-[#2E3650] hover:bg-elevated"
            >
              <Upload className="h-4 w-4 text-ink-muted" strokeWidth={1.5} aria-hidden="true" />
              Import .md
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="btn-brand inline-flex h-9 items-center gap-1.5 rounded-md px-3.5 text-[13px] font-medium transition-all duration-100"
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Add skill
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="skills-search" className="sr-only">
            Search skills by name or slug
          </label>
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3.5 h-4 w-4 text-ink-muted"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <input
              id="skills-search"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search skills by name or slug..."
              className="h-9 w-full rounded-md border border-outline bg-card pr-9 pl-10 text-[13px] text-ink placeholder-ink-muted transition-colors duration-100 focus:border-primary focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:text-ink"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            )}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-lg border border-red-500/30 bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-[13px] text-red-300">{error}</p>
            <button
              type="button"
              onClick={() => void loadSkills(trimmedQuery)}
              className="inline-flex h-8 shrink-0 items-center rounded-md border border-outline bg-elevated px-3 text-xs font-medium text-ink"
            >
              Retry
            </button>
          </div>
        )}

        {loading && !error && (
          <div
            className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3"
            aria-busy="true"
          >
            {[0, 1, 2].map((slot) => (
              <div
                key={slot}
                className="h-36 animate-pulse rounded-lg border border-outline bg-card"
              />
            ))}
          </div>
        )}

        {!loading && !error && filteredSkills.length === 0 && trimmedQuery.length > 0 && (
          <div className="flex flex-col items-start justify-between gap-4 rounded-lg border border-outline bg-card p-5 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                No skills matching "{trimmedQuery}"
              </h2>
              <p className="mt-1 text-xs text-ink-muted">
                Clear your search filter to view all workspace skills.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="h-8 rounded-md border border-outline bg-elevated px-3 text-xs font-medium text-ink"
            >
              Reset search
            </button>
          </div>
        )}

        {!loading && !error && filteredSkills.length === 0 && trimmedQuery.length === 0 && (
          <EmptyState
            illustration={<SkillsEmptyGraphic />}
            title="No skills created"
            description="Create modular prompt playbooks to toggle across agents without duplicating system instructions."
            action={
              <button
                type="button"
                onClick={openCreateModal}
                className="btn-brand h-9 rounded-md px-4 text-[13px] font-medium transition-all duration-100"
              >
                Add skill
              </button>
            }
          />
        )}

        {!loading && !error && filteredSkills.length > 0 && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {filteredSkills.map((skill) => (
              <article
                key={skill.id}
                onClick={() => navigate(`/skills/${skill.id}`)}
                className="group flex h-full cursor-pointer flex-col rounded-lg border border-outline bg-card transition-colors duration-100 hover:border-[#2E3650] hover:bg-elevated"
              >
                <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3">
                  <div className="flex min-w-0 flex-col gap-1">
                    <Link
                      to={`/skills/${skill.id}`}
                      onClick={(event) => event.stopPropagation()}
                      className="block truncate text-sm font-semibold leading-5 tracking-[-0.015em] text-ink group-hover:text-white focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      {skill.name}
                    </Link>
                    <span className="block truncate font-mono text-xs text-slate-400">
                      {skill.slug}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <Tooltip content="Export .md" side="top">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          downloadSkillMarkdown(skill);
                        }}
                        aria-label={`Export ${skill.name}`}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:bg-elevated hover:text-ink"
                      >
                        <Download
                          className="h-3.5 w-3.5"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      </button>
                    </Tooltip>

                    <Tooltip content="Delete skill" side="top">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setDeleteTarget(skill);
                        }}
                        disabled={deletingId === skill.id}
                        aria-label={`Delete ${skill.name}`}
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${DELETE_ICON_BTN_CLASS}`}
                      >
                        <Trash2
                          className="h-3.5 w-3.5"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      </button>
                    </Tooltip>
                  </div>
                </div>

                <div className="flex-1 border-y border-slate-800/80 px-4 py-3">
                  <p className="line-clamp-2 text-xs leading-4.5 text-ink-muted">
                    {skill.description || "No description provided."}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-4 px-4 py-2.5 font-mono text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Bot
                      className="h-3.5 w-3.5 shrink-0"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    {skill.agent_count} {skill.agent_count === 1 ? "agent" : "agents"}
                  </span>
                  <span className="text-[11px] tabular-nums">
                    Updated {formatShortDate(skill.updated_at || skill.created_at)}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="skill-modal-title"
        >
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => setModalOpen(false)}
            aria-hidden="true"
          />

          <div className="relative z-10 w-full max-w-lg rounded-lg border border-outline bg-card">
            <div className="flex items-center justify-between border-b border-outline px-4 py-3.5">
              <div>
                <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
                  SKILL PLAYBOOK
                </p>
                <h2
                  id="skill-modal-title"
                  className="mt-0.5 text-base font-semibold tracking-[-0.015em] text-ink"
                >
                  Create skill
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-elevated hover:text-ink"
              >
                <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-4">
              <div>
                <label
                  htmlFor="skill-name-input"
                  className="block text-[13px] font-medium text-ink"
                >
                  Name
                </label>
                <input
                  id="skill-name-input"
                  type="text"
                  value={name}
                  onChange={(event) => handleNameChange(event.target.value)}
                  placeholder="e.g., Enterprise Discovery"
                  autoFocus
                  className="mt-1.5 h-9 w-full rounded-md border border-outline bg-surface px-3 text-[13px] text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="skill-slug-input"
                    className="block text-[13px] font-medium text-ink"
                  >
                    Slug
                  </label>
                  <span className="font-mono text-[10px] uppercase text-ink-muted">
                    Creation only
                  </span>
                </div>
                <input
                  id="skill-slug-input"
                  type="text"
                  value={slugInput}
                  onChange={(event) => handleSlugChange(event.target.value)}
                  onBlur={() => setSlugInput(normalizedSlug)}
                  placeholder="e.g., enterprise-discovery"
                  className={`mt-1.5 h-9 w-full rounded-md border bg-surface px-3 font-mono text-xs text-ink placeholder-ink-muted focus:outline-none ${
                    isDuplicateSlug
                      ? "border-red-500/60 focus:border-red-500"
                      : "border-outline focus:border-primary"
                  }`}
                />
                {isDuplicateSlug ? (
                  <p role="alert" className="mt-1 text-xs text-red-300">
                    This slug already exists
                  </p>
                ) : (
                  <p className="mt-1 font-mono text-[11px] text-ink-muted">
                    Normalized: {normalizedSlug || "none"}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="skill-description-input"
                  className="block text-[13px] font-medium text-ink"
                >
                  Description
                </label>
                <input
                  id="skill-description-input"
                  type="text"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Short summary of when this playbook applies."
                  className="mt-1.5 h-9 w-full rounded-md border border-outline bg-surface px-3 text-[13px] text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="skill-instructions-input"
                  className="block text-[13px] font-medium text-ink"
                >
                  Instructions
                </label>
                <textarea
                  id="skill-instructions-input"
                  rows={5}
                  value={instructions}
                  onChange={(event) => setInstructions(event.target.value)}
                  placeholder="Write exact behavioral directives appended when enabled for an agent..."
                  className="mt-1.5 w-full resize-y rounded-md border border-outline bg-surface px-3 py-2 font-mono text-xs leading-5 text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
                />
              </div>

              {modalError && (
                <p className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {modalError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 border-t border-outline pt-3.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-9 rounded-md border border-outline bg-elevated px-3.5 text-[13px] font-medium text-ink hover:border-[#2E3650]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || isDuplicateSlug || !normalizedSlug}
                  className="btn-brand h-9 rounded-md px-4 text-[13px] font-medium disabled:opacity-50"
                >
                  {submitting ? "Saving..." : "Create skill"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ImportSkillsModal
        open={importModalOpen}
        existingSkills={allSkills}
        onClose={() => setImportModalOpen(false)}
        onImported={async () => {
          await loadSkills(trimmedQuery);
          if (trimmedQuery) {
            try {
              setAllSkills(await api.getSkills());
            } catch {
              // Non-blocking refresh of the full duplicate-check cache.
            }
          }
        }}
      />
      <DeleteConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete skill"
        targetName={deleteTarget?.name ?? ""}
        description="Deleting this skill permanently removes it and unlinks it from all agents."
        confirmLabel="Delete skill"
        isDeleting={Boolean(deletingId)}
        onCancel={() => {
          if (!deletingId) setDeleteTarget(null);
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
