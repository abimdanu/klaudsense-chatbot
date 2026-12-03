import { SlidersHorizontal } from "lucide-react";
import type { Skill } from "../../types/kaio";
import { ToggleSwitch } from "../ui/ToggleSwitch";

interface SkillsTabProps {
  skills: Skill[];
  enabledIds: string[];
  busyId: string | null;
  onToggle: (skillId: string, enabled: boolean) => void;
}

export function SkillsTab({
  skills,
  enabledIds,
  busyId,
  onToggle,
}: SkillsTabProps) {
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
    <section className="rounded-lg border border-outline bg-card divide-y divide-outline">
      <div className="flex items-center justify-between px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-ink">Modular Skills</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Enable reusable prompt playbooks appended to this agent at runtime. Changes apply immediately.
          </p>
        </div>
        <span className="font-mono text-[11px] text-ink-muted tabular-nums">
          {enabledIds.length} / {skills.length} ACTIVE
        </span>
      </div>

      {skills.map((skill) => {
        const enabled = enabledIds.includes(skill.id);
        const isBusy = busyId === skill.id;

        return (
          <div
            key={skill.id}
            className="flex items-start justify-between gap-4 px-5 py-4"
          >
            <div className="flex items-start gap-3 min-w-0">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted">
                <SlidersHorizontal
                  className="h-4 w-4"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              </span>

              <div className="min-w-0">
                <span className="text-[13px] font-medium text-ink">
                  {skill.name}
                </span>
                <p className="mt-0.5 text-xs leading-4.5 text-ink-muted">
                  {skill.description}
                </p>
                <p className="mt-2 rounded-sm border border-outline bg-surface px-2.5 py-1.5 font-mono text-[11px] leading-4 text-ink-muted">
                  {skill.instructions}
                </p>
              </div>
            </div>

            <div className="pt-0.5">
              <ToggleSwitch
                label={`Toggle ${skill.name}`}
                checked={enabled}
                disabled={isBusy}
                onChange={(next) => onToggle(skill.id, next)}
              />
            </div>
          </div>
        );
      })}
    </section>
  );
}
