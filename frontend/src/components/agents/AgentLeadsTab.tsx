import { useMemo, useState } from "react";
import { MessageSquare, RefreshCw, Search, Trash2, UserPlus } from "lucide-react";
import { api } from "../../lib/api";
import type { WidgetLead } from "../../types/kaio";
import { formatDateTime } from "../../utils/format";
import { Tooltip } from "../Tooltip";
import { DELETE_ICON_BTN_CLASS } from "../ui/ConfirmUnsavedModal";
import { DeleteConfirmModal } from "../ui/DeleteConfirmModal";
import { EmptyState } from "../ui/EmptyState";
import { useToast } from "../ui/ToastProvider";
import { LeadChatModal } from "./LeadChatModal";

interface AgentLeadsTabProps {
  agentId: string;
  leads: WidgetLead[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onLeadDeleted: (leadId: string) => void;
}

export function AgentLeadsTab({
  agentId,
  leads,
  loading,
  error,
  onRefresh,
  onLeadDeleted,
}: AgentLeadsTabProps) {
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [selectedLead, setSelectedLead] = useState<WidgetLead | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WidgetLead | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteAgentLead(agentId, target.id);
      if (selectedLead?.id === target.id) {
        setSelectedLead(null);
      }
      onLeadDeleted(target.id);
      setDeleteTarget(null);
      toast.success("Lead deleted", target.name);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to delete lead.";
      setDeleteError(msg);
      toast.error("Failed to delete lead", msg);
    } finally {
      setDeleting(false);
    }
  }

  const filteredLeads = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return leads;
    return leads.filter(
      (lead) =>
        lead.name.toLowerCase().includes(q) ||
        lead.contact_info.toLowerCase().includes(q) ||
        Boolean(lead.company?.toLowerCase().includes(q)) ||
        Boolean(lead.notes?.toLowerCase().includes(q))
    );
  }, [leads, query]);

  return (
    <section className="rounded-lg border border-outline bg-card">
      <div className="flex flex-col gap-3 border-b border-outline px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-ink">Captured Leads</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Leads captured from website widget forms and connected chat channels.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search leads..."
              aria-label="Search captured leads"
              className="h-8 w-56 rounded-md border border-outline bg-[#0B0E17] pl-8 pr-3 text-xs text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
            />
          </div>

          <Tooltip content="Refresh leads">
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              aria-label="Refresh leads"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-[#0B0E17] text-ink-muted transition-colors hover:border-[#2E3650] hover:text-ink disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin text-primary" : ""}`}
                strokeWidth={1.5}
                aria-hidden="true"
              />
            </button>
          </Tooltip>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="border-b border-outline bg-red-500/10 px-4 py-2.5 text-xs text-red-300"
        >
          {error}
        </div>
      )}

      {loading && leads.length === 0 ? (
        <div className="space-y-2 p-4" aria-busy="true">
          <div className="h-10 animate-pulse rounded bg-surface" />
          <div className="h-10 animate-pulse rounded bg-surface" />
        </div>
      ) : filteredLeads.length === 0 ? (
        <div className="p-6">
          <EmptyState
            illustration={
              <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-outline bg-surface text-ink-muted">
                <UserPlus className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
              </span>
            }
            title={query ? "No matching leads" : "No leads captured yet"}
            description={
              query
                ? "Try clearing your search filter."
                : "Leads from the website widget and connected chat channels will appear here."
            }
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-outline bg-[#0B0E17] font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">Notes</th>
                <th className="px-4 py-3 text-right">Submitted</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline">
              {filteredLeads.map((lead) => (
                <tr
                  key={lead.id}
                  className="transition-colors hover:bg-[#171B28]/60"
                >
                  <td className="px-4 py-3.5 align-top">
                    <span className="text-[13px] font-medium text-ink">
                      {lead.name}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <div className="space-y-1">
                      <span className="block font-mono text-xs text-slate-200 select-all">
                        {lead.contact_info}
                      </span>
                      {lead.session_id?.startsWith("wa:") ? (
                        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-emerald-300">
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-emerald-400"
                            aria-hidden="true"
                          />
                          WHATSAPP
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-slate-400">
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-primary"
                            aria-hidden="true"
                          />
                          WEB WIDGET
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <span className="text-xs text-slate-300">
                      {lead.company || "—"}
                    </span>
                  </td>
                  <td className="max-w-md px-4 py-3.5 align-top">
                    <p className="whitespace-pre-wrap text-xs leading-5 text-slate-400">
                      {lead.notes || "—"}
                    </p>
                  </td>
                  <td className="px-4 py-3.5 text-right align-top">
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                      {formatDateTime(lead.created_at)}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-right align-top">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {lead.session_id && (
                        <Tooltip content="View chat" side="top">
                          <button
                            type="button"
                            onClick={() => setSelectedLead(lead)}
                            aria-label={`View chat for ${lead.name}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-white"
                          >
                            <MessageSquare
                              className="h-3.5 w-3.5"
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                          </button>
                        </Tooltip>
                      )}
                      <Tooltip content="Delete lead" side="top">
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget(lead);
                          }}
                          disabled={deleting}
                          aria-label={`Delete lead ${lead.name}`}
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-md border ${DELETE_ICON_BTN_CLASS}`}
                        >
                          <Trash2
                            className="h-3.5 w-3.5"
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                        </button>
                      </Tooltip>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <LeadChatModal
        lead={selectedLead}
        onClose={() => setSelectedLead(null)}
      />

      <DeleteConfirmModal
        open={deleteTarget !== null}
        title="Delete lead"
        targetName={deleteTarget?.name ?? ""}
        description="This captured lead record will be permanently removed. The conversation transcript itself will remain untouched."
        confirmLabel="Delete lead"
        isDeleting={deleting}
        error={deleteError}
        onCancel={() => {
          if (!deleting) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        onConfirm={() => void handleConfirmDelete()}
      />
    </section>
  );
}
