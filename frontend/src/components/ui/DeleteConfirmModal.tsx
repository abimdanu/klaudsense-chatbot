import { useEffect, useId, useState } from "react";
import { Trash2, X } from "lucide-react";
import { DELETE_ICON_BTN_CLASS } from "./ConfirmUnsavedModal";

export interface DeleteConfirmModalProps {
  open: boolean;
  title: string;
  targetName: string;
  description: string;
  confirmLabel?: string;
  confirmKeyword?: string | false;
  busyLabel?: string;
  isDeleting?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
}

export function DeleteConfirmModal({
  open,
  title,
  targetName,
  description,
  confirmLabel = title,
  confirmKeyword = "confirm",
  busyLabel = "Deleting...",
  isDeleting = false,
  error = null,
  onCancel,
  onConfirm,
}: DeleteConfirmModalProps) {
  const titleId = useId();
  const confirmInputId = useId();
  const [typedValue, setTypedValue] = useState("");

  useEffect(() => {
    setTypedValue("");
  }, [open, targetName]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isDeleting) {
        onCancel();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, isDeleting, onCancel]);

  if (!open) return null;

  const normalizedKeyword =
    typeof confirmKeyword === "string" ? confirmKeyword.trim() : "";
  const requiresKeyword = normalizedKeyword.length > 0;
  const isConfirmed =
    !requiresKeyword ||
    typedValue.trim().toLowerCase() === normalizedKeyword.toLowerCase();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        className="fixed inset-0 bg-black/75"
        onClick={() => {
          if (!isDeleting) onCancel();
        }}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-md rounded-lg border border-outline bg-card">
        <div className="flex items-center justify-between border-b border-outline px-4 py-3.5">
          <div>
            <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-red-400">
              DANGER ZONE
            </p>
            <h2
              id={titleId}
              className="mt-0.5 text-base font-semibold tracking-[-0.015em] text-ink"
            >
              {title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            aria-label="Cancel deletion"
            className="flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-elevated hover:text-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          <p className="text-[13px] leading-5 text-ink-muted">
            Delete <span className="font-medium text-ink">{targetName}</span>?{" "}
            {description}
          </p>

          {requiresKeyword && (
            <div className="space-y-1.5">
              <label
                htmlFor={confirmInputId}
                className="block text-xs text-ink-muted"
              >
                Type{" "}
                <span className="font-mono text-ink">{normalizedKeyword}</span>{" "}
                to proceed
              </label>
              <input
                id={confirmInputId}
                type="text"
                autoComplete="off"
                spellCheck={false}
                autoFocus
                disabled={isDeleting}
                value={typedValue}
                onChange={(event) => setTypedValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && isConfirmed && !isDeleting) {
                    event.preventDefault();
                    void onConfirm();
                  }
                }}
                placeholder={normalizedKeyword}
                className="h-9 w-full rounded-md border border-outline bg-surface px-3 font-mono text-xs text-ink placeholder-ink-muted focus:border-red-500/60 focus:outline-none disabled:opacity-60"
              />
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-outline pt-3.5">
            <button
              type="button"
              onClick={onCancel}
              disabled={isDeleting}
              className="h-8 rounded-md border border-outline bg-elevated px-3 text-xs font-medium text-ink hover:border-[#2E3650] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void onConfirm()}
              disabled={isDeleting || !isConfirmed}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed ${DELETE_ICON_BTN_CLASS}`}
            >
              <Trash2
                className="h-3.5 w-3.5"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              {isDeleting ? busyLabel : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
