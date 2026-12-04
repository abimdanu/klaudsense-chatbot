import { useEffect, useId, useState } from "react";
import { Trash2, X } from "lucide-react";
import { DELETE_ICON_BTN_CLASS } from "./ConfirmUnsavedModal";

interface DangerZoneProps {
  title?: string;
  description: string;
  buttonLabel: string;
  busyLabel?: string;
  targetName: string;
  busy?: boolean;
  disabled?: boolean;
  onConfirm: () => Promise<void> | void;
}

export function DangerZone({
  title = "Danger zone",
  description,
  buttonLabel,
  busyLabel = "Deleting...",
  targetName,
  busy = false,
  disabled = false,
  onConfirm,
}: DangerZoneProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!modalOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        setModalOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [modalOpen, busy]);

  async function handleConfirm() {
    if (busy) return;
    await onConfirm();
    setModalOpen(false);
  }

  return (
    <>
      <section className="rounded-lg border border-red-500/30 bg-red-950/10 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-red-300">{title}</h2>
            <p className="mt-1 text-xs text-ink-muted">{description}</p>
          </div>

          <button
            type="button"
            onClick={() => setModalOpen(true)}
            disabled={busy || disabled}
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border px-3.5 text-[13px] font-medium ${DELETE_ICON_BTN_CLASS}`}
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            {busy ? busyLabel : buttonLabel}
          </button>
        </div>
      </section>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => {
              if (!busy) setModalOpen(false);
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
                  {buttonLabel}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setModalOpen(false)}
                disabled={busy}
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

              <div className="flex items-center justify-end gap-2 border-t border-outline pt-3.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={busy}
                  className="h-8 rounded-md border border-outline bg-elevated px-3 text-xs font-medium text-ink hover:border-[#2E3648] disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirm()}
                  disabled={busy}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium ${DELETE_ICON_BTN_CLASS}`}
                >
                  <Trash2
                    className="h-3.5 w-3.5"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  {busy ? busyLabel : buttonLabel}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
