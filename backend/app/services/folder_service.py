from datetime import datetime, timezone
from uuid import uuid4

from fastapi import HTTPException, status
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    AgentKnowledgeFolderORM,
    AgentKnowledgeORM,
    KnowledgeFolderORM,
    KnowledgeSourceORM,
)

MAX_FOLDER_DEPTH = 32


async def list_folders(db: AsyncSession, workspace_id: str) -> list[KnowledgeFolderORM]:
    result = await db.execute(
        select(KnowledgeFolderORM)
        .where(KnowledgeFolderORM.workspace_id == workspace_id)
        .order_by(KnowledgeFolderORM.name.asc(), KnowledgeFolderORM.created_at.asc())
    )
    return list(result.scalars().all())


async def create_folder(
    db: AsyncSession,
    workspace_id: str,
    name: str,
    parent_id: str | None = None,
) -> KnowledgeFolderORM:
    clean_name = name.strip()
    if not clean_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Folder name cannot be empty",
        )

    if parent_id is not None:
        parent = await db.get(KnowledgeFolderORM, parent_id)
        if parent is None or parent.workspace_id != workspace_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Parent folder '{parent_id}' not found",
            )

    now = datetime.now(timezone.utc)
    folder = KnowledgeFolderORM(
        id=f"fld_{uuid4().hex[:10]}",
        workspace_id=workspace_id,
        parent_id=parent_id,
        name=clean_name,
        created_at=now,
        updated_at=now,
    )
    db.add(folder)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Folder '{clean_name}' already exists in this location",
        ) from exc

    await db.refresh(folder)
    return folder


async def rename_folder(
    db: AsyncSession,
    workspace_id: str,
    folder_id: str,
    new_name: str,
) -> KnowledgeFolderORM:
    clean_name = new_name.strip()
    if not clean_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Folder name cannot be empty",
        )

    folder_result = await db.execute(
        select(KnowledgeFolderORM)
        .where(
            KnowledgeFolderORM.id == folder_id,
            KnowledgeFolderORM.workspace_id == workspace_id,
        )
        .with_for_update()
    )
    folder = folder_result.scalar_one_or_none()
    if folder is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Folder '{folder_id}' not found",
        )

    folder.name = clean_name
    folder.updated_at = datetime.now(timezone.utc)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Folder '{clean_name}' already exists in this location",
        ) from exc

    await db.refresh(folder)
    return folder


async def move_folder(
    db: AsyncSession,
    workspace_id: str,
    folder_id: str,
    new_parent_id: str | None,
    new_name: str | None = None,
) -> KnowledgeFolderORM:
    # Run lock + cycle detection + update within one transaction before commit.
    target_result = await db.execute(
        select(KnowledgeFolderORM)
        .where(
            KnowledgeFolderORM.id == folder_id,
            KnowledgeFolderORM.workspace_id == workspace_id,
        )
        .with_for_update()
    )
    folder = target_result.scalar_one_or_none()
    if folder is None:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Folder '{folder_id}' not found",
        )

    if new_parent_id == folder_id:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot move a folder into itself",
        )

    if new_parent_id is not None:
        ancestors_sql = text(
            """
            WITH RECURSIVE ancestors AS (
                SELECT id, parent_id, 1 AS depth
                FROM knowledge_folders
                WHERE id = :new_parent_id AND workspace_id = :workspace_id
                UNION ALL
                SELECT f.id, f.parent_id, a.depth + 1
                FROM knowledge_folders f
                JOIN ancestors a ON f.id = a.parent_id
                WHERE f.workspace_id = :workspace_id AND a.depth < :max_depth
            )
            SELECT id, depth FROM ancestors
            """
        )
        rows = (
            await db.execute(
                ancestors_sql,
                {
                    "new_parent_id": new_parent_id,
                    "workspace_id": workspace_id,
                    "max_depth": MAX_FOLDER_DEPTH,
                },
            )
        ).all()
        if not rows:
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Target parent folder '{new_parent_id}' not found",
            )

        ancestor_ids = {row[0] for row in rows}
        max_depth = max(int(row[1]) for row in rows)
        if folder_id in ancestor_ids:
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot move a folder into one of its descendants",
            )
        if max_depth >= MAX_FOLDER_DEPTH:
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Maximum folder nesting depth ({MAX_FOLDER_DEPTH}) exceeded",
            )

    if new_name is not None:
        clean_name = new_name.strip()
        if not clean_name:
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Folder name cannot be empty",
            )
        folder.name = clean_name

    folder.parent_id = new_parent_id
    folder.updated_at = datetime.now(timezone.utc)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A folder with this name already exists in the destination folder",
        ) from exc

    await db.refresh(folder)
    return folder


async def delete_folder(
    db: AsyncSession,
    workspace_id: str,
    folder_id: str,
) -> None:
    folder = await db.get(KnowledgeFolderORM, folder_id)
    if folder is None or folder.workspace_id != workspace_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Folder '{folder_id}' not found",
        )

    child_exists = (
        await db.execute(
            select(KnowledgeFolderORM.id)
            .where(
                KnowledgeFolderORM.workspace_id == workspace_id,
                KnowledgeFolderORM.parent_id == folder_id,
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    if child_exists is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete non-empty folder: contains subfolders",
        )

    doc_exists = (
        await db.execute(
            select(KnowledgeSourceORM.id)
            .where(
                KnowledgeSourceORM.workspace_id == workspace_id,
                KnowledgeSourceORM.folder_id == folder_id,
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    if doc_exists is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete non-empty folder: contains documents",
        )

    await db.delete(folder)
    await db.commit()


async def move_knowledge_source(
    db: AsyncSession,
    workspace_id: str,
    source_id: str,
    folder_id: str | None,
) -> KnowledgeSourceORM:
    source = await db.get(KnowledgeSourceORM, source_id)
    if source is None or source.workspace_id != workspace_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Knowledge source '{source_id}' not found",
        )

    if folder_id is not None:
        folder = await db.get(KnowledgeFolderORM, folder_id)
        if folder is None or folder.workspace_id != workspace_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Folder '{folder_id}' not found",
            )

    source.folder_id = folder_id
    source.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(source)
    return source


async def get_subtree_folder_ids(
    db: AsyncSession,
    workspace_id: str,
    root_folder_id: str,
) -> list[str]:
    subtree_sql = text(
        """
        WITH RECURSIVE subtree AS (
            SELECT id, 1 AS depth
            FROM knowledge_folders
            WHERE id = :root_folder_id AND workspace_id = :workspace_id
            UNION ALL
            SELECT f.id, s.depth + 1
            FROM knowledge_folders f
            JOIN subtree s ON f.parent_id = s.id
            WHERE f.workspace_id = :workspace_id AND s.depth < :max_depth
        )
        SELECT id FROM subtree
        """
    )
    rows = (
        await db.execute(
            subtree_sql,
            {
                "root_folder_id": root_folder_id,
                "workspace_id": workspace_id,
                "max_depth": MAX_FOLDER_DEPTH,
            },
        )
    ).all()
    return [row[0] for row in rows]


def _compute_effective_source_ids_from_maps(
    sources: list[tuple[str, str | None]],
    parent_map: dict[str, str | None],
    doc_overrides: dict[str, bool],
    folder_rules: dict[str, bool],
) -> list[str]:
    enabled_ids: list[str] = []
    for source_id, folder_id in sources:
        if source_id in doc_overrides:
            if doc_overrides[source_id]:
                enabled_ids.append(source_id)
            continue

        curr = folder_id
        seen: set[str] = set()
        inherited_enabled = False
        while curr is not None and curr not in seen and len(seen) < MAX_FOLDER_DEPTH:
            if curr in folder_rules:
                inherited_enabled = folder_rules[curr]
                break
            seen.add(curr)
            curr = parent_map.get(curr)

        if inherited_enabled:
            enabled_ids.append(source_id)

    return enabled_ids


async def get_agents_effective_source_ids(
    db: AsyncSession,
    workspace_id: str,
    agent_ids: list[str],
) -> dict[str, list[str]]:
    if not agent_ids:
        return {}

    unique_agent_ids = list(dict.fromkeys(agent_ids))
    all_folders = (
        await db.execute(
            select(KnowledgeFolderORM.id, KnowledgeFolderORM.parent_id).where(
                KnowledgeFolderORM.workspace_id == workspace_id
            )
        )
    ).all()
    parent_map = {row[0]: row[1] for row in all_folders}

    sources = (
        await db.execute(
            select(KnowledgeSourceORM.id, KnowledgeSourceORM.folder_id).where(
                KnowledgeSourceORM.workspace_id == workspace_id,
                KnowledgeSourceORM.status == "ready",
            )
        )
    ).all()

    doc_rows = (
        await db.execute(
            select(
                AgentKnowledgeORM.agent_id,
                AgentKnowledgeORM.source_id,
                AgentKnowledgeORM.is_enabled,
            ).where(AgentKnowledgeORM.agent_id.in_(unique_agent_ids))
        )
    ).all()
    overrides_by_agent: dict[str, dict[str, bool]] = {aid: {} for aid in unique_agent_ids}
    for agent_id, source_id, is_enabled in doc_rows:
        overrides_by_agent.setdefault(agent_id, {})[source_id] = bool(is_enabled)

    folder_rows = (
        await db.execute(
            select(
                AgentKnowledgeFolderORM.agent_id,
                AgentKnowledgeFolderORM.folder_id,
                AgentKnowledgeFolderORM.is_enabled,
            ).where(AgentKnowledgeFolderORM.agent_id.in_(unique_agent_ids))
        )
    ).all()
    rules_by_agent: dict[str, dict[str, bool]] = {aid: {} for aid in unique_agent_ids}
    for agent_id, folder_id, is_enabled in folder_rows:
        rules_by_agent.setdefault(agent_id, {})[folder_id] = bool(is_enabled)

    return {
        agent_id: _compute_effective_source_ids_from_maps(
            sources=sources,
            parent_map=parent_map,
            doc_overrides=overrides_by_agent.get(agent_id, {}),
            folder_rules=rules_by_agent.get(agent_id, {}),
        )
        for agent_id in unique_agent_ids
    }


async def get_agent_effective_source_ids(
    db: AsyncSession,
    workspace_id: str,
    agent_id: str,
) -> list[str]:
    result = await get_agents_effective_source_ids(
        db=db,
        workspace_id=workspace_id,
        agent_ids=[agent_id],
    )
    return result.get(agent_id, [])
