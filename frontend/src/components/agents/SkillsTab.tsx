import { useMemo, useState } from "react";
import { Eye, Pencil, Search, X } from "lucide-react";
import type { Skill } from "../../types/kaio";
import { Tooltip } from "../Tooltip";
import { SkillPreviewModal } from "../skills/SkillPreviewModal";
import { ToggleSwitch } from "../ui/ToggleSwitch";

interface SkillsTabProps {
  skills: Skill[];
  enabledIds: string[];
  busyId: string | null;
  onToggle: (skillId: string, enabled: boolean) => void;
  onEditSkill: (skill: Skill) => void;
}

export function SkillsTab({
  skills,
  enabledIds,
  busyId,
  onToggle,
  onEditSkill,
}: SkillsTabProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [previewSkill, setPreviewSkill] = useState<Skill | null>(null);

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const filteredSkills = useMemo(() => {
    if (!trimmedQuery) return skills;
    return skills.filter(
      (skill) =>
        skill.name.toLowerCase().includes(trimmedQuery) ||
        skill.slug.toLowerCase().includes(trimmedQuery) ||
        skill.description.toLowerCase().includes(trimmedQuery)
    );
  }, [skills, trimmedQuery]);

  if (skills.length === 0) {
    return (
      <div className="rounded-lg border border-outline bg-card p-6">
        <h2 className="text-sm font-semibold text-ink">No skills configured</h2>
        <p className="mt-1 text-[13px] text-ink-muted">
          Create modular instruction playbooks in Skills to attach them to agents.
        </p>
      </div>
    );
  }

  return (
    <>
      <section className="rounded-lg border border-outline bg-card divide-y divide-outline">
        <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-ink">Modular Skills</h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Select playbooks appended to this agent at runtime. Changes apply immediately.
            </p>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
            {enabledIds.length} / {skills.length} ACTIVE
          </span>
        </div>

        <div className="px-5 py-3">
          <label htmlFor="agent-skills-search" className="sr-only">
            Search skills
          </label>
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <input
              id="agent-skills-search"
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search skills..."
              className="h-9 w-full rounded-md border border-outline bg-surface pl-9 pr-8 text-[13px] text-ink placeholder-ink-muted transition-colors duration-100 focus:border-primary focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear skill search"
                className="absolute right-2 flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:bg-elevated hover:text-ink"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {filteredSkills.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-5 py-10 text-center">
            <p className="text-sm font-medium text-ink">No matching skills</p>
            <p className="text-xs text-slate-400">
              No skills matched "{searchQuery.trim()}".
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="mt-1 h-8 rounded-md border border-outline bg-elevated px-3 text-xs font-medium text-ink transition-colors hover:border-[#2E3650]"
            >
              Reset search
            </button>
          </div>
        ) : (
          filteredSkills.map((skill) => {
            const enabled = enabledIds.includes(skill.id);
            const isBusy = busyId !== null;

            return (
              <div
                key={skill.id}
                className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors duration-100 hover:bg-elevated"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="truncate text-sm font-medium text-white">
                      {skill.name}
                    </span>
                    <span className="truncate font-mono text-xs text-slate-400">
                      {skill.slug}
                    </span>
                  </div>
                  {skill.description.trim() && (
                    <p className="mt-0.5 line-clamp-2 text-xs leading-4.5 text-slate-400">
                      {skill.description}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <Tooltip content="View skill" side="top">
                      <button
                        type="button"
                        onClick={() => setPreviewSkill(skill)}
                        aria-label={`View ${skill.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-white"
                      >
                        <Eye className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    </Tooltip>

                    <Tooltip content="Edit skill" side="top">
                      <button
                        type="button"
                        onClick={() => onEditSkill(skill)}
                        aria-label={`Edit ${skill.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-white"
                      >
                        <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    </Tooltip>
                  </div>

                  <ToggleSwitch
                    label={`Toggle ${skill.name}`}
                    checked={enabled}
                    disabled={isBusy}
                    onChange={(next) => onToggle(skill.id, next)}
                  />
                </div>
              </div>
            );
          })
        )}
      </section>

      <SkillPreviewModal
        skill={previewSkill}
        onClose={() => setPreviewSkill(null)}
        onEdit={(skill) => {
          setPreviewSkill(null);
          onEditSkill(skill);
        }}
      />
    </>
  );
}
