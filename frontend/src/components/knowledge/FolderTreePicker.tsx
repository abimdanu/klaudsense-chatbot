import { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
} from "lucide-react";
import type { KnowledgeFolder } from "../../types/kaio";
import { buildKnowledgeTree, type FolderTreeNode } from "../../utils/knowledgeTree";

interface FolderTreePickerProps {
  folders: KnowledgeFolder[];
  selectedFolderId: string;
  currentFolderId?: string | null;
  blockedFolderIds?: Set<string>;
  rootLabel?: string;
  ariaLabel?: string;
  onSelect: (folderId: string) => void;
}

function getAncestorExpandedState(
  folderById: Map<string, KnowledgeFolder>,
  targetId?: string | null
): Record<string, boolean> {
  const expanded: Record<string, boolean> = {};
  let cursor = targetId ?? null;
  const visited = new Set<string>();
  while (cursor && !visited.has(cursor)) {
    visited.add(cursor);
    const folder = folderById.get(cursor);
    if (!folder?.parent_id) break;
    expanded[folder.parent_id] = true;
    cursor = folder.parent_id;
  }
  return expanded;
}

export function FolderTreePicker({
  folders,
  selectedFolderId,
  currentFolderId,
  blockedFolderIds,
  rootLabel = "Root (No folder)",
  ariaLabel = "Destination folder",
  onSelect,
}: FolderTreePickerProps) {
  const { roots, folderById } = useMemo(
    () => buildKnowledgeTree(folders, []),
    [folders]
  );

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() => ({
    ...getAncestorExpandedState(folderById, currentFolderId),
    ...getAncestorExpandedState(folderById, selectedFolderId || null),
  }));

  function toggleExpand(folderId: string) {
    setExpandedIds((prev) => ({
      ...prev,
      [folderId]: !prev[folderId],
    }));
  }

  function handleRowKeyDown(
    event: React.KeyboardEvent<HTMLDivElement>,
    folderId: string,
    blocked: boolean
  ) {
    if (blocked) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(folderId);
    }
  }

  function renderNode(node: FolderTreeNode): React.ReactNode {
    const hasChildren = node.children.length > 0;
    const isExpanded = Boolean(expandedIds[node.folder.id]);
    const isCurrent = (currentFolderId ?? "") === node.folder.id;
    const isSelected = selectedFolderId === node.folder.id;
    const isBlocked = Boolean(blockedFolderIds?.has(node.folder.id));
    const indentPx = 12 + node.depth * 20;

    return (
      <div key={node.folder.id}>
        <div
          role="radio"
          tabIndex={isBlocked ? -1 : 0}
          aria-checked={isSelected}
          aria-disabled={isBlocked || undefined}
          style={{ paddingLeft: `${indentPx}px` }}
          onClick={() => {
            if (!isBlocked) onSelect(node.folder.id);
          }}
          onKeyDown={(event) => handleRowKeyDown(event, node.folder.id, isBlocked)}
          className={`flex w-full items-center justify-between gap-3 pr-3.5 py-2.5 text-left text-[13px] transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-primary ${
            isBlocked
              ? "cursor-not-allowed opacity-40 text-ink-muted"
              : isSelected
                ? "cursor-pointer bg-active-nav text-ink"
                : "cursor-pointer text-ink-muted hover:bg-elevated hover:text-ink"
          }`}
        >
          <span className="flex min-w-0 items-center gap-2">
            {hasChildren ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  toggleExpand(node.folder.id);
                }}
                aria-label={`${isExpanded ? "Collapse" : "Expand"} ${node.folder.name}`}
                className="flex h-5 w-4 shrink-0 items-center justify-center rounded text-ink-muted hover:bg-card hover:text-ink"
              >
                {isExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.5} />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                )}
              </button>
            ) : (
              <span className="h-5 w-4 shrink-0" aria-hidden="true" />
            )}

            {hasChildren && isExpanded ? (
              <FolderOpen
                className={`h-3.5 w-3.5 shrink-0 ${
                  isSelected ? "text-primary" : "text-ink-muted"
                }`}
                strokeWidth={1.5}
                aria-hidden="true"
              />
            ) : (
              <Folder
                className={`h-3.5 w-3.5 shrink-0 ${
                  isSelected ? "text-primary" : "text-ink-muted"
                }`}
                strokeWidth={1.5}
                aria-hidden="true"
              />
            )}

            <span className="truncate font-medium">{node.folder.name}</span>
          </span>

          <span className="flex shrink-0 items-center gap-2">
            {isCurrent && (
              <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-slate-400">
                CURRENT
              </span>
            )}
            {isSelected && (
              <Check
                className="h-3.5 w-3.5 text-primary"
                strokeWidth={2}
                aria-hidden="true"
              />
            )}
          </span>
        </div>

        {hasChildren && isExpanded && (
          <div className="divide-y divide-outline border-t border-outline">
            {node.children.map((child) => renderNode(child))}
          </div>
        )}
      </div>
    );
  }

  const isRootCurrent = (currentFolderId ?? "") === "";
  const isRootSelected = selectedFolderId === "";

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="max-h-64 overflow-y-auto rounded-md border border-outline bg-surface divide-y divide-outline"
    >
      <div
        role="radio"
        tabIndex={0}
        aria-checked={isRootSelected}
        style={{ paddingLeft: "12px" }}
        onClick={() => onSelect("")}
        onKeyDown={(event) => handleRowKeyDown(event, "", false)}
        className={`flex w-full cursor-pointer items-center justify-between gap-3 pr-3.5 py-2.5 text-left text-[13px] transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-primary ${
          isRootSelected
            ? "bg-active-nav text-ink"
            : "text-ink-muted hover:bg-elevated hover:text-ink"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="h-5 w-4 shrink-0" aria-hidden="true" />
          <Folder
            className={`h-3.5 w-3.5 shrink-0 ${
              isRootSelected ? "text-primary" : "text-ink-muted"
            }`}
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span className="truncate font-medium">{rootLabel}</span>
        </span>

        <span className="flex shrink-0 items-center gap-2">
          {isRootCurrent && (
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-slate-400">
              CURRENT
            </span>
          )}
          {isRootSelected && (
            <Check
              className="h-3.5 w-3.5 text-primary"
              strokeWidth={2}
              aria-hidden="true"
            />
          )}
        </span>
      </div>

      {roots.map((rootNode) => renderNode(rootNode))}
    </div>
  );
}
