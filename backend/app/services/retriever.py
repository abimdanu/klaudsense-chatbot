from collections.abc import Mapping, Sequence
import re

from sqlalchemy import any_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import KnowledgeChunkORM, KnowledgeSourceORM
from app.schemas import SourceCitation
from app.services.embeddings import embed_query
from app.services.folder_service import get_agent_effective_source_ids

_SHORT_QUERY_WORD_LIMIT = 10
_MAX_PRIOR_USER_TURNS = 2
_REFERENTIAL_PRONOUN_RE = re.compile(
    r"\b(?:it|its|that|this|these|those|they|them|their|itu|ini|nya|tersebut)\b|[a-z0-9]+nya\b",
    re.IGNORECASE,
)


def is_context_dependent_query(query: str) -> bool:
    cleaned = query.strip()
    if not cleaned:
        return False
    words = cleaned.split()
    if len(words) < _SHORT_QUERY_WORD_LIMIT:
        return True
    return bool(_REFERENTIAL_PRONOUN_RE.search(cleaned))


def build_retrieval_query(
    query: str,
    recent_messages: Sequence[Mapping[str, str]] | None = None,
    max_user_turns: int = _MAX_PRIOR_USER_TURNS,
) -> str:
    cleaned_query = query.strip()
    if not cleaned_query or not recent_messages:
        return cleaned_query

    if not is_context_dependent_query(cleaned_query):
        return cleaned_query

    prior_user_messages: list[str] = []
    for msg in recent_messages:
        if msg.get("role") != "user":
            continue
        text = (msg.get("content") or "").strip()
        if not text:
            continue
        if not prior_user_messages or prior_user_messages[-1] != text:
            prior_user_messages.append(text)

    if prior_user_messages and prior_user_messages[-1] == cleaned_query:
        prior_user_messages.pop()

    if not prior_user_messages:
        return cleaned_query

    selected_prior = prior_user_messages[-max_user_turns:]
    return " — ".join([*selected_prior, cleaned_query])


async def retrieve_agent_context(
    db: AsyncSession,
    agent_id: str,
    query: str,
    top_k: int = 4,
    min_score: float = 0.25,
    workspace_id: str | None = None,
    recent_messages: Sequence[Mapping[str, str]] | None = None,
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

    retrieval_query = build_retrieval_query(
        query=cleaned_query,
        recent_messages=recent_messages,
    )
    query_vec = await embed_query(retrieval_query)
    if not query_vec:
        return []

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


retrieve_chunks = retrieve_agent_context
