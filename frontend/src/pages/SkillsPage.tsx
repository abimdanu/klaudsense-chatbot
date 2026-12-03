import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { EmptyState } from "../components/ui/EmptyState";
import { api } from "../lib/api";
import type { Skill } from "../types/kaio";
import { formatShortDate } from "../utils/format";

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
  const [skills, setSkills] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingSkill, setEditingSkill] = useState<Skill | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadSkills = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.getSkills();
      setSkills(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load skills.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSkills();
  }, [loadSkills]);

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

  function openCreateModal() {
    setEditingSkill(null);
    setName("");
    setDescription("");
    setInstructions("");
    setModalError(null);
    setModalOpen(true);
  }

  function openEditModal(skill: Skill) {
    setEditingSkill(skill);
    setName(skill.name);
    setDescription(skill.description);
    setInstructions(skill.instructions);
    setModalError(null);
    setModalOpen(true);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;

    if (!name.trim()) {
      setModalError("Skill name is required.");
      return;
    }
    if (!instructions.trim()) {
      setModalError("Instructions are required.");
      return;
    }

    setSubmitting(true);
    setModalError(null);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        instructions: instructions.trim(),
      };

      if (editingSkill) {
        const updated = await api.updateSkill(editingSkill.id, payload);
        setSkills((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
      } else {
        const created = await api.createSkill(payload);
        setSkills((prev) => [created, ...prev]);
      }
      setModalOpen(false);
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Failed to save skill."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    if (deletingId) return;
    setDeletingId(id);
    setError(null);
    try {
      await api.deleteSkill(id);
      setSkills((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete skill.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="h-full w-full overflow-y-auto px-5 py-6 md:px-8 md:py-7">
      <div className="mx-auto w-full max-w-7xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] font-medium leading-4 tracking-[0.08em] uppercase text-ink-muted">
              AI ENGINE
            </p>
            <h1 className="mt-1 text-2xl font-semibold leading-8 tracking-[-0.02em] text-ink">
              Skills
            </h1>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-9 items-center gap-1.5 self-start rounded-md bg-primary px-3.5 text-[13px] font-medium text-white transition-colors duration-100 hover:bg-primary-hover sm:self-auto"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Add skill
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
              onClick={() => void loadSkills()}
              className="inline-flex h-8 shrink-0 items-center rounded-md border border-outline bg-elevated px-3 text-xs font-medium text-ink"
            >
              Retry
            </button>
          </div>
        )}

        {loading && !error && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" aria-busy="true">
            {[0, 1].map((slot) => (
              <div
                key={slot}
                className="h-44 animate-pulse rounded-lg border border-outline bg-card"
              />
            ))}
          </div>
        )}

        {!loading && !error && skills.length === 0 && (
          <EmptyState
            illustration={<SkillsEmptyGraphic />}
            title="No skills created"
            description="Create modular prompt playbooks to toggle across agents without duplicating system instructions."
            action={
              <button
                type="button"
                onClick={openCreateModal}
                className="h-9 rounded-md bg-primary px-4 text-[13px] font-medium text-white transition-colors duration-100 hover:bg-primary-hover"
              >
                Add skill
              </button>
            }
          />
        )}

        {!loading && !error && skills.length > 0 && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {skills.map((skill) => (
              <article
                key={skill.id}
                className="flex flex-col justify-between rounded-lg border border-outline bg-card p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-semibold leading-5.5 tracking-[-0.015em] text-ink">
                        {skill.name}
                      </h2>
                      <p className="mt-1 text-[13px] leading-4.5 text-ink-muted">
                        {skill.description || "No description provided."}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(skill)}
                        aria-label={`Edit ${skill.name}`}
                        title="Edit skill"
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted transition-colors duration-100 hover:border-[#2E3648] hover:text-ink"
                      >
                        <Pencil
                          className="h-3.5 w-3.5"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDelete(skill.id)}
                        disabled={deletingId === skill.id}
                        aria-label={`Delete ${skill.name}`}
                        title="Delete skill"
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted transition-colors duration-100 hover:border-red-500/40 hover:text-red-300 disabled:opacity-50"
                      >
                        <Trash2
                          className="h-3.5 w-3.5"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                  </div>

                  <p className="mt-3 line-clamp-3 rounded-md border border-outline bg-surface px-3 py-2 font-mono text-xs leading-4.5 text-ink-muted">
                    {skill.instructions}
                  </p>
                </div>

                <div className="mt-4 border-t border-outline pt-3 font-mono text-[11px] leading-4 tracking-[0.04em] text-ink-muted tabular-nums">
                  UPDATED <span className="text-[#4B5565]">·</span>{" "}
                  <span className="text-ink">{formatShortDate(skill.updated_at)}</span>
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
            <div className="flex items-center justify-between border-b border-outline px-5 py-4">
              <div>
                <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
                  SKILL PLAYBOOK
                </p>
                <h2
                  id="skill-modal-title"
                  className="mt-0.5 text-base font-semibold tracking-[-0.015em] text-ink"
                >
                  {editingSkill ? "Edit skill" : "Create skill"}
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

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5">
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
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g., Enterprise Discovery"
                  autoFocus
                  className="mt-1.5 h-9 w-full rounded-md border border-outline bg-surface px-3 text-[13px] text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
                />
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
                  rows={6}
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

              <div className="flex items-center justify-end gap-2.5 border-t border-outline pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-9 rounded-md border border-outline bg-elevated px-3.5 text-[13px] font-medium text-ink hover:border-[#2E3648]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-9 rounded-md bg-primary px-4 text-[13px] font-medium text-white hover:bg-primary-hover disabled:opacity-60"
                >
                  {submitting
                    ? "Saving..."
                    : editingSkill
                      ? "Save changes"
                      : "Create skill"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
