from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.datastructures import UploadFile

from app.database import get_db
from app.models import KnowledgeChunkORM, KnowledgeSourceORM
from app.schemas import KnowledgeCreateJson, KnowledgeSourceOut
from app.services.chunker import chunk_text, extract_text
from app.services.embeddings import embed_texts

router = APIRouter(prefix="/knowledge", tags=["knowledge"])


@router.get("", response_model=list[KnowledgeSourceOut])
async def list_knowledge(db: AsyncSession = Depends(get_db)) -> list[KnowledgeSourceORM]:
    result = await db.execute(
        select(KnowledgeSourceORM).order_by(KnowledgeSourceORM.created_at.desc())
    )
    return list(result.scalars().all())


@router.post("", response_model=KnowledgeSourceOut, status_code=status.HTTP_201_CREATED)
async def create_knowledge(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> KnowledgeSourceORM:
    content_type = request.headers.get("content-type", "").lower()

    filename: str | None = None
    content_bytes: bytes | None = None
    raw_text: str | None = None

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

    record = KnowledgeSourceORM(
        id=f"ks_{uuid4().hex[:10]}",
        title=title,
        source_type=source_type,
        content_preview="",
        chunk_count=0,
        status="processing",
        created_at=datetime.now(timezone.utc),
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

        vectors = await embed_texts(chunks)
        chunk_rows = [
            KnowledgeChunkORM(
                id=f"kc_{uuid4().hex[:12]}",
                source_id=record.id,
                chunk_index=idx,
                content=chunk,
                embedding=vectors[idx],
            )
            for idx, chunk in enumerate(chunks)
        ]
        db.add_all(chunk_rows)

        record.chunk_count = len(chunk_rows)
        record.content_preview = extracted[:240]
        record.status = "ready"
        await db.commit()
        await db.refresh(record)
        return record
    except HTTPException:
        await db.delete(record)
        await db.commit()
        raise
    except Exception as exc:
        record.status = "failed"
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Knowledge ingestion failed: {exc}",
        ) from exc


@router.delete("/{source_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_knowledge(
    source_id: str,
    db: AsyncSession = Depends(get_db),
) -> Response:
    record = await db.get(KnowledgeSourceORM, source_id)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Knowledge source '{source_id}' not found",
        )
    await db.delete(record)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
