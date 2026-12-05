import { useState } from "react";
import { Trash2 } from "lucide-react";
import { DELETE_ICON_BTN_CLASS } from "./ConfirmUnsavedModal";
import { DeleteConfirmModal } from "./DeleteConfirmModal";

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

      <DeleteConfirmModal
        open={modalOpen}
        title={buttonLabel}
        targetName={targetName}
        description={description}
        confirmLabel={buttonLabel}
        busyLabel={busyLabel}
        isDeleting={busy}
        onCancel={() => setModalOpen(false)}
        onConfirm={handleConfirm}
      />
    </>
  );
}
