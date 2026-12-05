import type { PersonalityPreset } from "../../types/kaio";
import { formatWordCharCount } from "../../utils/format";

interface SystemPromptTabProps {
  personalityPreset: PersonalityPreset;
  systemPrompt: string;
  onChange: (personalityPreset: PersonalityPreset, systemPrompt: string) => void;
}

const PRESET_TEMPLATES: {
  key: Exclude<PersonalityPreset, "custom">;
  label: string;
  prompt: string;
}[] = [
  {
    key: "sales",
    label: "Sales",
    prompt:
      "You are a consultative B2B advisor for PT. Klaudsense Era Solusi. Understand the visitor's cloud stack, team workflow, and deployment timeline before recommending a pilot scope. Keep replies concise, grounded in verified documentation, and guide qualified leads toward scheduling a technical walkthrough.",
  },
  {
    key: "professional",
    label: "Professional",
    prompt:
      "You are a direct, architecture-focused technical specialist for Klaudsense. Answer questions clearly using verified workspace knowledge, cite specific constraints or prerequisites when relevant, and avoid speculation when documentation does not cover an edge case.",
  },
  {
    key: "marketing",
    label: "Marketing",
    prompt:
      "You are a product specialist representing Kaio by Klaudsense. Explain capabilities in concrete operational terms, highlight multi-model flexibility and private knowledge grounding without exaggerated claims, and invite interested visitors to request a live demo.",
  },
];

export function SystemPromptTab({
  personalityPreset,
  systemPrompt,
  onChange,
}: SystemPromptTabProps) {
  function handleApplyPreset(preset: (typeof PRESET_TEMPLATES)[number]) {
    onChange(preset.key, preset.prompt);
  }

  return (
    <section className="rounded-lg border border-outline bg-card p-4 space-y-3.5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-ink">System Prompt</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Base instructions sent on every turn before active skills and knowledge context.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-muted">
            PRESET:
          </span>
          {PRESET_TEMPLATES.map((preset) => {
            const active = personalityPreset === preset.key;
            return (
              <button
                key={preset.key}
                type="button"
                onClick={() => handleApplyPreset(preset)}
                className={`h-7 rounded-md border px-2.5 text-xs font-medium transition-colors duration-100 ${
                  active
                    ? "border-active-nav-border bg-active-nav text-ink"
                    : "border-outline bg-surface text-ink-muted hover:border-[#2E3650] hover:text-ink"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label htmlFor="system-prompt-editor" className="sr-only">
          System prompt instructions
        </label>
        <textarea
          id="system-prompt-editor"
          value={systemPrompt}
          onChange={(event) => onChange("custom", event.target.value)}
          rows={14}
          placeholder="Define agent role, tone, escalation rules, and grounding instructions..."
          className="min-h-80 w-full resize-y rounded-md border border-outline bg-surface p-4 font-mono text-[13px] leading-5 text-ink placeholder-ink-muted transition-colors duration-100 focus:border-primary focus:outline-none"
        />
      </div>

      <div className="flex items-center justify-between font-mono text-[11px] text-ink-muted tabular-nums">
        <span>
          TONE <span className="text-[#4B5565]">·</span>{" "}
          <span className="uppercase text-ink">{personalityPreset}</span>
        </span>
        <span>{formatWordCharCount(systemPrompt)}</span>
      </div>
    </section>
  );
}
