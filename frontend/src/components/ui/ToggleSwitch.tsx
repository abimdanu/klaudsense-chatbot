interface ToggleSwitchProps {
  id?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}

export function ToggleSwitch({
  id,
  checked,
  onChange,
  disabled = false,
  label,
}: ToggleSwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-md border transition-colors duration-100 disabled:opacity-50 ${
        checked
          ? "border-primary bg-primary"
          : "border-outline bg-surface hover:border-[#2E3648]"
      }`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-4 w-4 rounded-sm transition-transform duration-100 ${
          checked
            ? "translate-x-5.5 bg-white"
            : "translate-x-1 bg-ink-muted"
        }`}
      />
    </button>
  );
}
