from sqlalchemy import any_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import KnowledgeChunkORM, KnowledgeSourceORM
from app.schemas import SourceCitation
from app.services.embeddings import embed_texts
from app.services.folder_service import get_agent_effective_source_ids


async def retrieve_agent_context(
    db: AsyncSession,
    agent_id: str,
    query: str,
    top_k: int = 4,
    min_score: float = 0.25,
    workspace_id: str | None = None,
) -> list[SourceCitation]:
    cleaned_query = query.strip()
    if not cleaned_query:
        return []

    target_workspace_id = workspace_id or settings.default_workspace_id
    allowed_source_ids = await get_agent_effective_source_ids(
        db=db,
        workspace_id=target_workspace_id,
        agent_id=agent_id,
    )
    if not allowed_source_ids:
        return []

    vectors = await embed_texts([cleaned_query])
    if not vectors:
        return []
    query_vec = vectors[0]

    distance_expr = KnowledgeChunkORM.embedding.cosine_distance(query_vec)
    stmt = (
        select(
            KnowledgeChunkORM.source_id,
            KnowledgeSourceORM.title,
            KnowledgeChunkORM.chunk_index,
            KnowledgeChunkORM.content,
            distance_expr.label("distance"),
        )
        .join(
            KnowledgeSourceORM,
            KnowledgeChunkORM.source_id == KnowledgeSourceORM.id,
        )
        .where(
            KnowledgeChunkORM.source_id == any_(allowed_source_ids),
            KnowledgeSourceORM.status == "ready",
            KnowledgeChunkORM.embedding.is_not(None),
            distance_expr <= (1.0 - min_score),
        )
        .order_by(distance_expr.asc())
        .limit(top_k)
    )

    rows = (await db.execute(stmt)).all()
    results: list[SourceCitation] = []
    for row in rows:
        score = round(1.0 - float(row.distance), 4)
        if score < min_score:
            continue
        results.append(
            SourceCitation(
                source_id=row.source_id,
                source_title=row.title,
                chunk_index=row.chunk_index,
                score=score,
                snippet=row.content[:240],
            )
        )
    return results
