import { useEffect } from "react";
import { X } from "lucide-react";

export const DELETE_ICON_BTN_CLASS =
  "border-red-500/30 bg-red-500/10 text-red-400 transition-all duration-150 hover:bg-red-500/20 hover:border-red-500/60 hover:text-red-300 disabled:opacity-50";

interface ConfirmUnsavedModalProps {
  open: boolean;
  saving?: boolean;
  onCancel: () => void;
  onDiscard: () => void;
  onSaveAndContinue: () => void;
}

export function ConfirmUnsavedModal({
  open,
  saving = false,
  onCancel,
  onDiscard,
  onSaveAndContinue,
}: ConfirmUnsavedModalProps) {
  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onCancel();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unsaved-changes-title"
    >
      <div
        className="fixed inset-0 bg-black/75"
        onClick={onCancel}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-md rounded-lg border border-outline bg-card">
        <div className="flex items-center justify-between border-b border-outline px-4 py-3.5">
          <div>
            <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
              CONFIRM NAVIGATION
            </p>
            <h2
              id="unsaved-changes-title"
              className="mt-0.5 text-base font-semibold tracking-[-0.015em] text-ink"
            >
              Unsaved changes
            </h2>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Stay on page"
            className="flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-elevated hover:text-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <p className="text-[13px] leading-5 text-ink-muted">
            Unsaved changes: save or discard before leaving?
          </p>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-outline pt-3.5">
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="h-8 rounded-md border border-outline bg-elevated px-3 text-xs font-medium text-ink hover:border-[#2E3648] disabled:opacity-60"
            >
              Stay
            </button>
            <button
              type="button"
              onClick={onDiscard}
              disabled={saving}
              className="h-8 rounded-md border border-red-500/30 bg-red-500/10 px-3 text-xs font-medium text-red-400 transition-all duration-150 hover:border-red-500/60 hover:bg-red-500/20 hover:text-red-300 disabled:opacity-60"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={onSaveAndContinue}
              disabled={saving}
              className="h-8 rounded-md bg-primary px-3.5 text-xs font-medium text-white hover:bg-primary-hover disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save & leave"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
