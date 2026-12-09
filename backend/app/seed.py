from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import is_configured_secret, settings
from app.models import (
    AgentKnowledgeORM,
    AgentORM,
    AgentSkillORM,
    ConversationORM,
    KnowledgeChunkORM,
    KnowledgeSourceORM,
    MessageORM,
    ModelConfigORM,
    SkillORM,
    WorkspaceORM,
)
from app.services.chunker import chunk_text
from app.services.embeddings import embed_texts

SEED_KNOWLEDGE_CORPUS: dict[str, str] = {
    "ks_klaudsense_overview": (
        "PT. Klaudsense Era Solusi builds enterprise cloud systems, AI customer operations "
        "tooling, and AWS integration pipelines for Southeast Asian B2B teams.\n\n"
        "Kaio is Klaudsense's model-agnostic AI studio supporting AWS Bedrock (Claude Haiku 4.5 "
        "and Amazon Nova Pro), Google Gemini 2.5 Flash, and OpenAI GPT-4o Mini with automatic "
        "fallback routing and per-agent knowledge and skill toggles."
    ),
    "ks_deployment_sla": (
        "Standard VPC onboarding takes 2 to 4 weeks with dedicated AWS Bedrock endpoints, "
        "audit logging, and private knowledge indexing.\n\n"
        "Production deployments run inside the customer's regional AWS VPC (such as ap-southeast-1) "
        "with PostgreSQL and pgvector HNSW cosine retrieval, strict RAG grounding controls, and "
        "automated health monitoring."
    ),
    "ks_pricing_faq": (
        "Pilot engagements cover one production web widget, custom RAG ingestion up to 500 "
        "documents, and weekly engineering syncs.\n\n"
        "Teams can embed the floating website chat widget with a single deferred script tag "
        "configured in the Channels console and inspect visitor transcripts in Conversations."
    ),
}


def dt(iso: str) -> datetime:
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone(timezone.utc)


async def _backfill_seeded_chunks(db: AsyncSession) -> None:
    sources_result = await db.execute(
        select(KnowledgeSourceORM).where(KnowledgeSourceORM.status == "ready")
    )
    sources = list(sources_result.scalars().all())
    if not sources:
        return

    counts_result = await db.execute(
        select(KnowledgeChunkORM.source_id, func.count(KnowledgeChunkORM.id))
        .group_by(KnowledgeChunkORM.source_id)
    )
    existing_counts = {row[0]: int(row[1]) for row in counts_result.all()}

    modified = False
    for source in sources:
        if existing_counts.get(source.id, 0) > 0:
            continue
        corpus = SEED_KNOWLEDGE_CORPUS.get(source.id) or source.content_preview
        chunks = chunk_text(corpus)
        if not chunks:
            continue
        vectors = await embed_texts(chunks, input_type="search_document")
        for idx, chunk in enumerate(chunks):
            db.add(
                KnowledgeChunkORM(
                    id=f"kc_{uuid4().hex[:12]}",
                    source_id=source.id,
                    chunk_index=idx,
                    content=chunk,
                    embedding=vectors[idx],
                )
            )
        source.chunk_count = len(chunks)
        source.content_preview = corpus[:240]
        modified = True

    if modified:
        await db.commit()


async def seed_database(db: AsyncSession) -> None:
    ws_id = settings.default_workspace_id
    if await db.get(WorkspaceORM, ws_id) is None:
        db.add(
            WorkspaceORM(
                id=ws_id,
                name="Default Workspace",
                slug="default",
            )
        )
        await db.flush()

    count_result = await db.execute(select(func.count()).select_from(ModelConfigORM))
    if (count_result.scalar() or 0) == 0:
        bedrock_status = "connected" if settings.has_bedrock_credentials else "unconfigured"
        gemini_status = "connected" if is_configured_secret(settings.gemini_api_key) else "unconfigured"
        openai_status = "connected" if is_configured_secret(settings.openai_api_key) else "unconfigured"
        models = [
            ModelConfigORM(
                id="bedrock/global.amazon.ergo-1.0",
                model_id="global.amazon.ergo-1.0",
                provider="bedrock",
                vendor="Amazon",
                display_name="Amazon Ergo 1.0",
                supports_vision=False,
                supports_temperature=False,
                is_active=True,
                status=bedrock_status,
            ),
            ModelConfigORM(
                id="bedrock/global.amazon.nova-2-lite-v1:0",
                model_id="global.amazon.nova-2-lite-v1:0",
                provider="bedrock",
                vendor="Amazon",
                display_name="Amazon Nova 2 Lite",
                supports_vision=True,
                supports_temperature=True,
                is_active=True,
                status=bedrock_status,
            ),
            ModelConfigORM(
                id="google/gemini-2.5-flash",
                model_id="gemini-2.5-flash",
                provider="google",
                vendor="Google",
                display_name="Gemini 2.5 Flash (Google)",
                supports_vision=False,
                supports_temperature=True,
                is_active=True,
                status=gemini_status,
            ),
            ModelConfigORM(
                id="openai/gpt-4o-mini",
                model_id="gpt-4o-mini",
                provider="openai",
                vendor="OpenAI",
                display_name="GPT-4o Mini (OpenAI)",
                supports_vision=False,
                supports_temperature=True,
                is_active=True,
                status=openai_status,
            ),
        ]

        knowledge_sources = [
            KnowledgeSourceORM(
                id="ks_klaudsense_overview",
                workspace_id=ws_id,
                title="Klaudsense Company & Service Catalog",
                source_type="pdf",
                content=SEED_KNOWLEDGE_CORPUS["ks_klaudsense_overview"],
                content_preview=SEED_KNOWLEDGE_CORPUS["ks_klaudsense_overview"][:240],
                chunk_count=1,
                status="ready",
                created_at=dt("2026-11-28T09:15:00Z"),
                updated_at=dt("2026-11-28T09:15:00Z"),
            ),
            KnowledgeSourceORM(
                id="ks_deployment_sla",
                workspace_id=ws_id,
                title="Enterprise Deployment & SLA Guide",
                source_type="pdf",
                content=SEED_KNOWLEDGE_CORPUS["ks_deployment_sla"],
                content_preview=SEED_KNOWLEDGE_CORPUS["ks_deployment_sla"][:240],
                chunk_count=1,
                status="ready",
                created_at=dt("2026-11-30T14:20:00Z"),
                updated_at=dt("2026-11-30T14:20:00Z"),
            ),
            KnowledgeSourceORM(
                id="ks_pricing_faq",
                workspace_id=ws_id,
                title="Commercial Licensing & Pilot Terms",
                source_type="text",
                content=SEED_KNOWLEDGE_CORPUS["ks_pricing_faq"],
                content_preview=SEED_KNOWLEDGE_CORPUS["ks_pricing_faq"][:240],
                chunk_count=1,
                status="ready",
                created_at=dt("2026-12-01T11:05:00Z"),
                updated_at=dt("2026-12-01T11:05:00Z"),
            ),
        ]

        skills = [
            SkillORM(
                id="sk_enterprise_discovery",
                workspace_id=ws_id,
                slug="enterprise-discovery",
                name="Enterprise Discovery",
                description=(
                    "Qualifies B2B prospects by capturing team size, cloud stack, and deployment "
                    "timeline before recommending a scope."
                ),
                instructions=(
                    "Ask concise discovery questions one at a time: current cloud provider, monthly "
                    "support volume, and target go-live window. Summarize requirements before proposing next steps."
                ),
                created_at=dt("2026-11-27T08:30:00Z"),
                updated_at=dt("2026-12-01T10:00:00Z"),
            ),
            SkillORM(
                id="sk_objection_handling",
                workspace_id=ws_id,
                slug="objection-handling",
                name="Objection Handling",
                description=(
                    "Addresses security, data residency, and multi-model vendor lock-in questions "
                    "using grounded Klaudsense architecture facts."
                ),
                instructions=(
                    "When a visitor raises data privacy or vendor lock-in concerns, explain Kaio's "
                    "model-agnostic routing and private knowledge isolation without making unverified compliance claims."
                ),
                created_at=dt("2026-11-28T10:45:00Z"),
                updated_at=dt("2026-12-01T16:10:00Z"),
            ),
            SkillORM(
                id="sk_meeting_booking",
                workspace_id=ws_id,
                slug="meeting-booking",
                name="Meeting Booking",
                description=(
                    "Guides qualified visitors to schedule a technical scoping session with the "
                    "Klaudsense solutions team."
                ),
                instructions=(
                    "Once scope and timeline are clear, offer a 30-minute technical walkthrough and "
                    "collect work email, company name, and preferred time zone."
                ),
                created_at=dt("2026-11-29T13:00:00Z"),
                updated_at=dt("2026-12-02T09:15:00Z"),
            ),
        ]

        agents = [
            AgentORM(
                id="ag_klaudsense_sales",
                workspace_id=ws_id,
                name="Klaudsense Sales Advisor",
                description=(
                    "Primary website advisor handling B2B service inquiries, pilot scoping, "
                    "and technical consultation booking."
                ),
                default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
                fallback_model_id=None,
                temperature_preset="balance",
                temperature_value=None,
                personality_preset="sales",
                system_prompt=(
                    "You are the Klaudsense Sales Advisor on the official PT. Klaudsense Era Solusi "
                    "website. Answer technical and commercial questions accurately using verified "
                    "knowledge sources, keep replies concise, and guide qualified visitors toward a scoping call."
                ),
                behaviors={
                    "allow_resolve_conversations": True,
                    "strict_rag_grounding": True,
                    "allow_silent_replies": False,
                },
                created_at=dt("2026-11-26T09:00:00Z"),
                updated_at=dt("2026-12-02T14:30:00Z"),
            ),
            AgentORM(
                id="ag_solutions_desk",
                workspace_id=ws_id,
                name="Technical Solutions Desk",
                description=(
                    "Architecture-focused assistant for cloud integration questions, AWS Bedrock "
                    "routing, and SLA documentation lookup."
                ),
                default_model_id="google/gemini-2.5-flash",
                fallback_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
                temperature_preset="precise",
                temperature_value=None,
                personality_preset="professional",
                system_prompt=(
                    "You are the Technical Solutions Desk for Klaudsense. Provide direct, "
                    "architecture-level answers grounded strictly in ingested deployment guides. "
                    "Avoid speculation when documentation does not cover an edge case."
                ),
                behaviors={
                    "allow_resolve_conversations": False,
                    "strict_rag_grounding": True,
                    "allow_silent_replies": False,
                },
                created_at=dt("2026-11-29T11:20:00Z"),
                updated_at=dt("2026-12-02T17:45:00Z"),
            ),
        ]

        agent_knowledge_links = [
            AgentKnowledgeORM(agent_id="ag_klaudsense_sales", source_id="ks_klaudsense_overview", is_enabled=True),
            AgentKnowledgeORM(agent_id="ag_klaudsense_sales", source_id="ks_deployment_sla", is_enabled=True),
            AgentKnowledgeORM(agent_id="ag_klaudsense_sales", source_id="ks_pricing_faq", is_enabled=True),
            AgentKnowledgeORM(agent_id="ag_solutions_desk", source_id="ks_klaudsense_overview", is_enabled=True),
            AgentKnowledgeORM(agent_id="ag_solutions_desk", source_id="ks_deployment_sla", is_enabled=True),
        ]

        agent_skill_links = [
            AgentSkillORM(agent_id="ag_klaudsense_sales", skill_id="sk_enterprise_discovery", position=0),
            AgentSkillORM(agent_id="ag_klaudsense_sales", skill_id="sk_objection_handling", position=1),
            AgentSkillORM(agent_id="ag_klaudsense_sales", skill_id="sk_meeting_booking", position=2),
            AgentSkillORM(agent_id="ag_solutions_desk", skill_id="sk_objection_handling", position=0),
        ]

        conversations = [
            ConversationORM(
                id="conv_web_01",
                workspace_id=ws_id,
                session_id="sess_9f21c8a4",
                agent_id="ag_klaudsense_sales",
                agent_name="Klaudsense Sales Advisor",
                channel="web_widget",
                status="open",
                last_message_preview=(
                    "Standard VPC onboarding takes 2 to 4 weeks with dedicated AWS Bedrock endpoints."
                ),
                last_message_at=dt("2026-12-02T16:12:00Z"),
                created_at=dt("2026-12-02T16:10:00Z"),
                updated_at=dt("2026-12-02T16:12:00Z"),
            ),
            ConversationORM(
                id="conv_web_02",
                workspace_id=ws_id,
                session_id="sess_4b80d1e2",
                agent_id="ag_solutions_desk",
                agent_name="Technical Solutions Desk",
                channel="web_widget",
                status="open",
                last_message_preview=(
                    "Yes. Primary calls route through Bedrock with automatic fallback to Gemini 2.5 Flash."
                ),
                last_message_at=dt("2026-12-02T15:04:00Z"),
                created_at=dt("2026-12-02T15:02:00Z"),
                updated_at=dt("2026-12-02T15:04:00Z"),
            ),
        ]

        messages = [
            MessageORM(
                id="msg_01",
                conversation_id="conv_web_01",
                role="user",
                content="How long does it take to deploy Kaio inside our AWS VPC?",
                sources_used=[],
                created_at=dt("2026-12-02T16:10:00Z"),
            ),
            MessageORM(
                id="msg_02",
                conversation_id="conv_web_01",
                role="assistant",
                content=(
                    "Standard VPC onboarding takes 2 to 4 weeks with dedicated AWS Bedrock "
                    "endpoints, audit logging, and private knowledge indexing."
                ),
                sources_used=["Enterprise Deployment & SLA Guide"],
                model_used="bedrock/global.amazon.nova-2-lite-v1:0",
                latency_ms=420,
                created_at=dt("2026-12-02T16:12:00Z"),
            ),
            MessageORM(
                id="msg_03",
                conversation_id="conv_web_02",
                role="user",
                content="Can we route fallback inference to Gemini if our primary Bedrock region throttles?",
                sources_used=[],
                created_at=dt("2026-12-02T15:02:00Z"),
            ),
            MessageORM(
                id="msg_04",
                conversation_id="conv_web_02",
                role="assistant",
                content=(
                    "Yes. Primary calls route through Bedrock with automatic fallback to "
                    "Gemini 2.5 Flash when throttling occurs."
                ),
                sources_used=[
                    "Klaudsense Company & Service Catalog",
                    "Enterprise Deployment & SLA Guide",
                ],
                model_used="google/gemini-2.5-flash",
                latency_ms=318,
                created_at=dt("2026-12-02T15:04:00Z"),
            ),
        ]

        db.add_all(models)
        db.add_all(knowledge_sources)
        db.add_all(skills)
        db.add_all(agents)
        await db.flush()
        db.add_all(agent_knowledge_links)
        db.add_all(agent_skill_links)
        db.add_all(conversations)
        await db.flush()
        db.add_all(messages)
        await db.commit()

    await _backfill_seeded_chunks(db)
