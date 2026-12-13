from datetime import datetime, timezone
import hashlib
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import ValidationError
from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.datastructures import UploadFile

from app.database import get_db
from app.models import KnowledgeChunkORM, KnowledgeFolderORM, KnowledgeSourceORM
from app.schemas import (
    KnowledgeChunkOut,
    KnowledgeCreateJson,
    KnowledgeFolderCreate,
    KnowledgeFolderOut,
    KnowledgeFolderUpdate,
    KnowledgeSourceDetailOut,
    KnowledgeSourceMoveIn,
    KnowledgeSourceOut,
    KnowledgeUpdateIn,
    KnowledgeUrlCreateIn,
)
from app.services.auth_service import WorkspaceContext, get_workspace_context
from app.services.chunker import chunk_text, extract_text
from app.services.embeddings import active_embedding_model_name, embed_texts
from app.services.folder_service import (
    create_folder,
    delete_folder,
    list_folders,
    move_folder,
    move_knowledge_source,
    rename_folder,
)
from app.services.url_ingestion import (
    UrlIngestionError,
    crawl_website_pages,
    fetch_single_url,
)

router = APIRouter(prefix="/knowledge", tags=["knowledge"])


@router.get("/folders", response_model=list[KnowledgeFolderOut])
async def get_knowledge_folders(
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> list[KnowledgeFolderORM]:
    return await list_folders(db=db, workspace_id=ctx.workspace_id)


@router.post(
    "/folders",
    response_model=KnowledgeFolderOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_knowledge_folder(
    payload: KnowledgeFolderCreate,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeFolderORM:
    return await create_folder(
        db=db,
        workspace_id=ctx.workspace_id,
        name=payload.name,
        parent_id=payload.parent_id,
    )


@router.patch("/folders/{folder_id}", response_model=KnowledgeFolderOut)
async def update_knowledge_folder(
    folder_id: str,
    payload: KnowledgeFolderUpdate,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeFolderORM:
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        folder = await db.get(KnowledgeFolderORM, folder_id)
        if folder is None or folder.workspace_id != ctx.workspace_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Folder '{folder_id}' not found",
            )
        return folder

    if "parent_id" in updates:
        return await move_folder(
            db=db,
            workspace_id=ctx.workspace_id,
            folder_id=folder_id,
            new_parent_id=updates["parent_id"],
            new_name=updates.get("name"),
        )

    return await rename_folder(
        db=db,
        workspace_id=ctx.workspace_id,
        folder_id=folder_id,
        new_name=updates["name"],
    )


@router.delete("/folders/{folder_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_knowledge_folder(
    folder_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> Response:
    await delete_folder(
        db=db,
        workspace_id=ctx.workspace_id,
        folder_id=folder_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("", response_model=list[KnowledgeSourceOut])
async def list_knowledge(
    q: str | None = Query(default=None),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> list[KnowledgeSourceORM]:
    stmt = select(KnowledgeSourceORM).where(
        KnowledgeSourceORM.workspace_id == ctx.workspace_id
    )
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                KnowledgeSourceORM.title.ilike(pattern),
                KnowledgeSourceORM.content_preview.ilike(pattern),
                KnowledgeSourceORM.source_url.ilike(pattern),
            )
        )
    result = await db.execute(stmt.order_by(KnowledgeSourceORM.created_at.desc()))
    return list(result.scalars().all())


@router.post("", response_model=KnowledgeSourceOut, status_code=status.HTTP_201_CREATED)
async def create_knowledge(
    request: Request,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeSourceORM:
    content_type = request.headers.get("content-type", "").lower()

    filename: str | None = None
    content_bytes: bytes | None = None
    raw_text: str | None = None
    folder_id: str | None = None

    if "multipart/form-data" in content_type:
        form = await request.form()
        file_obj = form.get("file")
        if not isinstance(file_obj, UploadFile):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Multipart upload requires a 'file' field",
            )
        filename = file_obj.filename or "document.txt"
        lower_name = filename.lower()
        if not (lower_name.endswith(".txt") or lower_name.endswith(".md") or lower_name.endswith(".pdf")):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Only .pdf, .txt, and .md files are supported",
            )

        content_bytes = await file_obj.read()
        if not content_bytes:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Uploaded file is empty",
            )

        raw_title = form.get("title")
        title = (
            raw_title.strip()
            if isinstance(raw_title, str) and raw_title.strip()
            else filename.rsplit(".", 1)[0]
        )
        raw_folder = form.get("folder_id")
        if isinstance(raw_folder, str) and raw_folder.strip():
            folder_id = raw_folder.strip()
        source_type = "pdf" if lower_name.endswith(".pdf") else "text"
    else:
        try:
            body = await request.json()
            parsed = KnowledgeCreateJson.model_validate(body)
        except ValidationError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=exc.errors(),
            ) from exc
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid JSON payload",
            ) from exc
        title = parsed.title.strip()
        raw_text = parsed.content
        source_type = parsed.source_type
        folder_id = parsed.folder_id.strip() if parsed.folder_id and parsed.folder_id.strip() else None

    if folder_id is not None:
        folder = await db.get(KnowledgeFolderORM, folder_id)
        if folder is None or folder.workspace_id != ctx.workspace_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Folder '{folder_id}' not found",
            )

    now = datetime.now(timezone.utc)
    record = KnowledgeSourceORM(
        id=f"ks_{uuid4().hex[:10]}",
        workspace_id=ctx.workspace_id,
        folder_id=folder_id,
        title=title,
        source_type=source_type,
        content_preview="",
        chunk_count=0,
        status="processing",
        embedding_model=active_embedding_model_name(),
        created_at=now,
        updated_at=now,
    )
    db.add(record)
    await db.commit()
    await db.refresh(record)

    try:
        extracted = await extract_text(
            filename=filename,
            content_bytes=content_bytes,
            raw_text=raw_text,
        )
        chunks = chunk_text(extracted)
        if not chunks:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No indexable text chunks produced",
            )

        vectors = await embed_texts(chunks, input_type="search_document")
        chunk_rows = [
            KnowledgeChunkORM(
                id=f"kc_{uuid4().hex[:12]}",
                source_id=record.id,
                chunk_index=idx,
                content=chunk,
                token_count=len(chunk.split()),
                embedding=vectors[idx],
            )
            for idx, chunk in enumerate(chunks)
        ]
        db.add_all(chunk_rows)

        record.chunk_count = len(chunk_rows)
        record.content = extracted
        record.content_preview = extracted[:240]
        record.content_hash = hashlib.sha256(extracted.encode("utf-8")).hexdigest()
        record.status = "ready"
        record.error_message = None
        record.updated_at = datetime.now(timezone.utc)
        await db.commit()
        await db.refresh(record)
        return record
    except HTTPException:
        await db.delete(record)
        await db.commit()
        raise
    except Exception as exc:
        record.status = "failed"
        record.error_message = str(exc)
        record.updated_at = datetime.now(timezone.utc)
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Knowledge ingestion failed: {exc}",
        ) from exc


def _reconstruct_content_from_chunks(chunks: list[KnowledgeChunkOut]) -> str:
    if not chunks:
        return ""
    merged = chunks[0].content
    for chunk in chunks[1:]:
        nxt = chunk.content
        if not nxt:
            continue
        max_overlap = min(200, len(merged), len(nxt))
        matched = 0
        for size in range(max_overlap, 15, -1):
            if merged.endswith(nxt[:size]) and (size == len(nxt) or nxt[size] in " \n\t"):
                matched = size
                break
        if matched > 0:
            merged = f"{merged}{nxt[matched:]}"
        else:
            merged = f"{merged}\n\n{nxt}"
    return merged


def _build_knowledge_detail_out(
    record: KnowledgeSourceORM,
    chunks: list[KnowledgeChunkOut],
) -> KnowledgeSourceDetailOut:
    full_content = (
        record.content
        if record.content is not None
        else (_reconstruct_content_from_chunks(chunks) or record.content_preview or "")
    )
    return KnowledgeSourceDetailOut(
        id=record.id,
        folder_id=record.folder_id,
        title=record.title,
        source_type=record.source_type,  # type: ignore[arg-type]
        source_url=record.source_url,
        content=full_content,
        content_preview=record.content_preview,
        chunk_count=record.chunk_count,
        status=record.status,  # type: ignore[arg-type]
        last_synced_at=record.last_synced_at,
        created_at=record.created_at,
        content_hash=record.content_hash,
        embedding_model=record.embedding_model,
        error_message=record.error_message,
        updated_at=record.updated_at,
        chunks=chunks,
    )


def _build_chunk_rows(
    source_id: str,
    chunks: list[str],
    vectors: list[list[float]],
) -> list[KnowledgeChunkORM]:
    return [
        KnowledgeChunkORM(
            id=f"kc_{uuid4().hex[:12]}",
            source_id=source_id,
            chunk_index=idx,
            content=chunk,
            token_count=len(chunk.split()),
            embedding=vectors[idx],
        )
        for idx, chunk in enumerate(chunks)
    ]


async def _ingest_extracted_page(
    *,
    db: AsyncSession,
    workspace_id: str,
    folder_id: str | None,
    url: str,
    title: str,
    markdown: str,
) -> KnowledgeSourceORM:
    chunks = chunk_text(markdown)
    if not chunks:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"No indexable text chunks produced from '{url}'",
        )

    now = datetime.now(timezone.utc)
    record = KnowledgeSourceORM(
        id=f"ks_{uuid4().hex[:10]}",
        workspace_id=workspace_id,
        folder_id=folder_id,
        title=title,
        source_type="url",
        source_url=url,
        content_preview="",
        chunk_count=0,
        status="processing",
        embedding_model=active_embedding_model_name(),
        created_at=now,
        updated_at=now,
    )
    db.add(record)
    await db.flush()

    vectors = await embed_texts(chunks, input_type="search_document")
    chunk_rows = _build_chunk_rows(record.id, chunks, vectors)
    db.add_all(chunk_rows)

    synced_at = datetime.now(timezone.utc)
    record.chunk_count = len(chunk_rows)
    record.content = markdown
    record.content_preview = markdown[:240]
    record.content_hash = hashlib.sha256(markdown.encode("utf-8")).hexdigest()
    record.status = "ready"
    record.error_message = None
    record.last_synced_at = synced_at
    record.updated_at = synced_at
    return record


@router.post("/url", response_model=list[KnowledgeSourceOut], status_code=status.HTTP_201_CREATED)
async def create_knowledge_from_url(
    payload: KnowledgeUrlCreateIn,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> list[KnowledgeSourceORM]:
    folder_id = payload.folder_id.strip() if payload.folder_id and payload.folder_id.strip() else None
    if folder_id is not None:
        folder = await db.get(KnowledgeFolderORM, folder_id)
        if folder is None or folder.workspace_id != ctx.workspace_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Folder '{folder_id}' not found",
            )

    try:
        pages = await crawl_website_pages(
            raw_url=payload.url,
            custom_title=payload.title,
            crawl_subpages=payload.crawl_subpages,
            max_pages=payload.max_pages,
        )
    except UrlIngestionError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    created_records: list[KnowledgeSourceORM] = []
    try:
        for page in pages:
            record = await _ingest_extracted_page(
                db=db,
                workspace_id=ctx.workspace_id,
                folder_id=folder_id,
                url=page.url,
                title=page.title,
                markdown=page.markdown,
            )
            created_records.append(record)
        await db.commit()
        for record in created_records:
            await db.refresh(record)
        return created_records
    except HTTPException:
        await db.rollback()
        raise
    except Exception as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"URL knowledge ingestion failed: {exc}",
        ) from exc


@router.post("/{source_id}/sync", response_model=KnowledgeSourceOut)
async def sync_knowledge_url(
    source_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeSourceORM:
    record = await db.get(KnowledgeSourceORM, source_id)
    if record is None or record.workspace_id != ctx.workspace_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Knowledge source '{source_id}' not found",
        )

    if record.source_type != "url" or not record.source_url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only Website URL knowledge sources can be re-synced",
        )

    try:
        page = await fetch_single_url(record.source_url, custom_title=record.title)
        chunks = chunk_text(page.markdown)
        if not chunks:
            raise UrlIngestionError(
                f"No indexable text chunks produced from '{record.source_url}'",
                status_code=400,
            )
        vectors = await embed_texts(chunks, input_type="search_document")
    except UrlIngestionError as exc:
        record.status = "failed"
        record.error_message = str(exc)
        record.updated_at = datetime.now(timezone.utc)
        await db.commit()
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except Exception as exc:
        record.status = "failed"
        record.error_message = str(exc)
        record.updated_at = datetime.now(timezone.utc)
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to sync URL source: {exc}",
        ) from exc

    await db.execute(
        delete(KnowledgeChunkORM).where(KnowledgeChunkORM.source_id == record.id)
    )
    chunk_rows = _build_chunk_rows(record.id, chunks, vectors)
    db.add_all(chunk_rows)

    synced_at = datetime.now(timezone.utc)
    record.chunk_count = len(chunk_rows)
    record.content = page.markdown
    record.content_preview = page.markdown[:240]
    record.content_hash = hashlib.sha256(page.markdown.encode("utf-8")).hexdigest()
    record.embedding_model = active_embedding_model_name()
    record.status = "ready"
    record.error_message = None
    record.last_synced_at = synced_at
    record.updated_at = synced_at
    await db.commit()
    await db.refresh(record)
    return record


@router.get("/{source_id}", response_model=KnowledgeSourceDetailOut)
async def get_knowledge_detail(
    source_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeSourceDetailOut:
    record = await db.get(KnowledgeSourceORM, source_id)
    if record is None or record.workspace_id != ctx.workspace_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Knowledge source '{source_id}' not found",
        )

    chunks_result = await db.execute(
        select(KnowledgeChunkORM)
        .where(KnowledgeChunkORM.source_id == source_id)
        .order_by(KnowledgeChunkORM.chunk_index.asc())
    )
    chunks = [
        KnowledgeChunkOut.model_validate(chunk)
        for chunk in chunks_result.scalars().all()
    ]
    return _build_knowledge_detail_out(record, chunks)


@router.patch("/{source_id}", response_model=KnowledgeSourceDetailOut)
async def update_knowledge(
    source_id: str,
    payload: KnowledgeUpdateIn,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeSourceDetailOut:
    record = await db.get(KnowledgeSourceORM, source_id)
    if record is None or record.workspace_id != ctx.workspace_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Knowledge source '{source_id}' not found",
        )

    next_title: str | None = None
    if payload.title is not None:
        cleaned_title = payload.title.strip()
        if not cleaned_title:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Knowledge title cannot be empty",
            )
        next_title = cleaned_title

    cleaned_content: str | None = None
    if payload.content is not None:
        cleaned_content = payload.content.replace("\r\n", "\n").strip()
        if not cleaned_content:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Knowledge content cannot be empty",
            )

    existing_chunks_result = await db.execute(
        select(KnowledgeChunkORM)
        .where(KnowledgeChunkORM.source_id == source_id)
        .order_by(KnowledgeChunkORM.chunk_index.asc())
    )
    existing_chunks = [
        KnowledgeChunkOut.model_validate(chunk)
        for chunk in existing_chunks_result.scalars().all()
    ]
    existing_full_content = (
        record.content
        if record.content is not None
        else (_reconstruct_content_from_chunks(existing_chunks) or record.content_preview or "")
    )

    content_changed = (
        cleaned_content is not None and cleaned_content != existing_full_content
    )

    if content_changed and cleaned_content is not None:
        chunks = chunk_text(cleaned_content)
        if not chunks:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No indexable text chunks produced",
            )
        try:
            await db.execute(
                delete(KnowledgeChunkORM).where(KnowledgeChunkORM.source_id == record.id)
            )
            vectors = await embed_texts(chunks, input_type="search_document")
            chunk_rows = _build_chunk_rows(record.id, chunks, vectors)
            db.add_all(chunk_rows)

            if next_title is not None:
                record.title = next_title
            record.content = cleaned_content
            record.content_preview = cleaned_content[:240]
            record.content_hash = hashlib.sha256(cleaned_content.encode("utf-8")).hexdigest()
            record.chunk_count = len(chunk_rows)
            record.embedding_model = active_embedding_model_name()
            record.status = "ready"
            record.error_message = None
            record.updated_at = datetime.now(timezone.utc)
            await db.commit()
        except HTTPException:
            await db.rollback()
            raise
        except Exception as exc:
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Failed to re-index knowledge source: {exc}",
            ) from exc
    elif next_title is not None or (cleaned_content is not None and record.content is None):
        if next_title is not None:
            record.title = next_title
        if record.content is None and cleaned_content is not None:
            record.content = cleaned_content
        record.updated_at = datetime.now(timezone.utc)
        await db.commit()

    await db.refresh(record)
    refreshed_chunks_result = await db.execute(
        select(KnowledgeChunkORM)
        .where(KnowledgeChunkORM.source_id == source_id)
        .order_by(KnowledgeChunkORM.chunk_index.asc())
    )
    refreshed_chunks = [
        KnowledgeChunkOut.model_validate(chunk)
        for chunk in refreshed_chunks_result.scalars().all()
    ]
    return _build_knowledge_detail_out(record, refreshed_chunks)


@router.patch("/{source_id}/move", response_model=KnowledgeSourceOut)
async def move_knowledge(
    source_id: str,
    payload: KnowledgeSourceMoveIn,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeSourceORM:
    return await move_knowledge_source(
        db=db,
        workspace_id=ctx.workspace_id,
        source_id=source_id,
        folder_id=payload.folder_id,
    )


@router.delete("/{source_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_knowledge(
    source_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> Response:
    record = await db.get(KnowledgeSourceORM, source_id)
    if record is None or record.workspace_id != ctx.workspace_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Knowledge source '{source_id}' not found",
        )
    await db.delete(record)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
