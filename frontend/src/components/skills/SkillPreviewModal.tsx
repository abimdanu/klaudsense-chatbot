import { useEffect } from "react";
import { Pencil, X } from "lucide-react";
import type { Skill } from "../../types/kaio";
import { MarkdownMessage } from "../ui/MarkdownMessage";

interface SkillPreviewModalProps {
  skill: Skill | null;
  onClose: () => void;
  onEdit: (skill: Skill) => void;
}

export function SkillPreviewModal({
  skill,
  onClose,
  onEdit,
}: SkillPreviewModalProps) {
  useEffect(() => {
    if (!skill) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [skill, onClose]);

  if (!skill) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="skill-preview-title"
    >
      <div
        className="fixed inset-0 bg-black/75"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 flex max-h-[85vh] w-full max-w-2xl flex-col rounded-lg border border-[#23293D] bg-[#11141E]">
        <div className="flex items-start justify-between gap-4 border-b border-[#23293D] px-5 py-4">
          <div className="min-w-0">
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted">
              SKILL PLAYBOOK
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
              <h2
                id="skill-preview-title"
                className="truncate text-base font-semibold tracking-[-0.015em] text-white"
              >
                {skill.name}
              </h2>
              <span className="truncate font-mono text-xs text-slate-400">
                {skill.slug}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close skill preview"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors duration-100 hover:bg-[#171B28] hover:text-white"
          >
            <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {skill.description.trim() && (
            <div>
              <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                DESCRIPTION
              </p>
              <p className="mt-1.5 text-[13px] leading-5 text-slate-300">
                {skill.description}
              </p>
            </div>
          )}

          <div>
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted">
              INSTRUCTIONS
            </p>
            <div className="mt-1.5 max-h-96 overflow-y-auto rounded-md border border-[#23293D] bg-[#090B11] p-4">
              {skill.instructions.trim() ? (
                <MarkdownMessage content={skill.instructions} />
              ) : (
                <p className="font-mono text-xs text-slate-500">
                  No instructions defined for this skill.
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-[#23293D] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-md border border-[#23293D] bg-[#171B28] px-3.5 text-[13px] font-medium text-ink transition-colors duration-100 hover:border-[#2E3650] hover:text-white"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => onEdit(skill)}
            className="btn-brand inline-flex h-9 items-center gap-1.5 rounded-md px-3.5 text-[13px] font-medium transition-all duration-100"
          >
            <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            Edit Skill
          </button>
        </div>
      </div>
    </div>
  );
}
