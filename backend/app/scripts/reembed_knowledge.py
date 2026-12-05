import asyncio

from sqlalchemy import select

from app.config import settings
from app.database import AsyncSessionLocal, engine
from app.models import KnowledgeChunkORM, KnowledgeSourceORM
from app.services.embeddings import active_embedding_model_name, embed_texts


async def reembed_all_chunks() -> int:
    model_label = active_embedding_model_name()
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(KnowledgeChunkORM).order_by(
                KnowledgeChunkORM.source_id.asc(),
                KnowledgeChunkORM.chunk_index.asc(),
            )
        )
        chunks = list(result.scalars().all())
        if not chunks:
            print("No knowledge chunks found in database.")
            return 0

        vectors = await embed_texts(
            [chunk.content for chunk in chunks],
            input_type="search_document",
        )
        for chunk, vec in zip(chunks, vectors, strict=True):
            chunk.embedding = vec

        source_ids = sorted({chunk.source_id for chunk in chunks})
        sources_result = await db.execute(
            select(KnowledgeSourceORM).where(KnowledgeSourceORM.id.in_(source_ids))
        )
        for source in sources_result.scalars().all():
            source.embedding_model = model_label

        await db.commit()
        print(
            f"Re-embedded {len(chunks)} chunk(s) across {len(source_ids)} source(s) "
            f"using {model_label} (dim={settings.embedding_dimension}, region={settings.aws_region})."
        )
        return len(chunks)


async def _main() -> None:
    try:
        await reembed_all_chunks()
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(_main())
