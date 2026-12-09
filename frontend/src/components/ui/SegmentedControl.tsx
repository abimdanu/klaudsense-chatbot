export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  ariaLabel: string;
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
}

export function SegmentedControl<T extends string>({
  ariaLabel,
  value,
  options,
  onChange,
  disabled = false,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      className={`inline-flex flex-wrap gap-1 rounded-md border border-outline bg-surface p-1 ${
        disabled ? "opacity-55" : ""
      }`}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => {
              if (!disabled) onChange(option.value);
            }}
            className={`h-7 rounded-sm border px-2.5 text-xs font-medium transition-colors duration-100 ${
              selected
                ? "border-active-nav-border bg-active-nav text-ink"
                : "border-transparent text-ink-muted hover:bg-elevated hover:text-ink"
            } disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-ink-muted`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
