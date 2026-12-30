from datetime import datetime, timedelta, timezone
import json
import logging
import re
import time
from typing import Any
from uuid import uuid4

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    AgentORM,
    AgentSkillORM,
    ConversationORM,
    MessageORM,
    SkillORM,
    WidgetLeadORM,
)
from app.schemas import ChatHistoryMessage, ChatResponse, SourceCitation
from app.services.llm_router import (
    LLMProviderError,
    generate_chat_completion,
    resolve_temperature,
)
from app.services.retriever import retrieve_chunks

logger = logging.getLogger(__name__)

_LEAD_TAG_RE = re.compile(
    r"(?:```[a-zA-Z0-9_-]*\s*)?<kaio_lead>\s*(.*?)\s*</kaio_lead>(?:\s*```)?",
    re.IGNORECASE | re.DOTALL,
)
_UNCLOSED_LEAD_TAG_RE = re.compile(
    r"(?:```[a-zA-Z0-9_-]*\s*)?<kaio_lead>.*$",
    re.IGNORECASE | re.DOTALL,
)
_CLOSING_LEAD_TAG_RE = re.compile(r"</kaio_lead>", re.IGNORECASE)
_VISITOR_TAG_RE = re.compile(
    r"(?:```[a-zA-Z0-9_-]*\s*)?<kaio_visitor>\s*(.*?)\s*</kaio_visitor>(?:\s*```)?",
    re.IGNORECASE | re.DOTALL,
)
_UNCLOSED_VISITOR_TAG_RE = re.compile(
    r"(?:```[a-zA-Z0-9_-]*\s*)?<kaio_visitor>.*$",
    re.IGNORECASE | re.DOTALL,
)
_CLOSING_VISITOR_TAG_RE = re.compile(r"</kaio_visitor>", re.IGNORECASE)
_VISITOR_ALNUM_RE = re.compile(r"[A-Za-z0-9\u00C0-\u024F]")
_EXCESS_NEWLINES_RE = re.compile(r"\n{3,}")
_GENERIC_LEAD_NAMES = frozenset(
    {"whatsapp visitor", "chat visitor", "visitor", "unknown", "n/a", "none", "-"}
)
_PLACEHOLDER_LEAD_VALUES = frozenset(
    {
        "belum diberikan",
        "belum diketahui",
        "tidak diketahui",
        "tidak diberikan",
        "belum ada",
        "via chat session",
        "unknown",
        "not provided",
        "not specified",
        "not mentioned",
        "none",
        "null",
        "n/a",
        "na",
        "-",
        "—",
    }
)
_LEAD_FALLBACK_REPLY = (
    "Terima kasih! Detail Anda sudah saya catat dan tim kami akan segera menindaklanjuti."
)


def _clean_lead_field(value: object, max_length: int | None = None) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    return cleaned[:max_length] if max_length is not None else cleaned


def _clean_lead_value(value: object, max_length: int | None = None) -> str | None:
    cleaned = _clean_lead_field(value, max_length)
    if cleaned is None:
        return None
    if cleaned.lower() in _PLACEHOLDER_LEAD_VALUES:
        return None
    return cleaned


def _sanitize_visitor_name(raw: object) -> str | None:
    cleaned = _clean_lead_value(raw, 120)
    if cleaned is None:
        return None
    if cleaned.lower() in _GENERIC_LEAD_NAMES:
        return None
    if len(_VISITOR_ALNUM_RE.findall(cleaned)) < 2:
        return None
    return cleaned


def extract_visitor_payload(raw_reply: str) -> tuple[str, str | None]:
    visitor_name: str | None = None

    for match in _VISITOR_TAG_RE.finditer(raw_reply):
        json_text = match.group(1).strip()
        try:
            parsed = json.loads(json_text)
        except json.JSONDecodeError as exc:
            logger.warning("Failed to parse <kaio_visitor> JSON payload: %s", exc)
            continue
        if isinstance(parsed, dict):
            candidate = _sanitize_visitor_name(parsed.get("name"))
            if candidate is not None:
                visitor_name = candidate
        else:
            logger.warning(
                "Ignoring non-object <kaio_visitor> payload: %r",
                type(parsed).__name__,
            )

    cleaned = _VISITOR_TAG_RE.sub("", raw_reply)
    cleaned = _UNCLOSED_VISITOR_TAG_RE.sub("", cleaned)
    cleaned = _CLOSING_VISITOR_TAG_RE.sub("", cleaned)
    cleaned = _EXCESS_NEWLINES_RE.sub("\n\n", cleaned).strip()
    return cleaned, visitor_name


def extract_lead_payload(raw_reply: str) -> tuple[str, dict[str, Any] | None]:
    lead_data: dict[str, Any] | None = None
    had_lead_tag = False

    matches = list(_LEAD_TAG_RE.finditer(raw_reply))
    if matches:
        had_lead_tag = True
        for match in matches:
            json_text = match.group(1).strip()
            try:
                parsed = json.loads(json_text)
            except json.JSONDecodeError as exc:
                logger.warning("Failed to parse <kaio_lead> JSON payload: %s", exc)
                continue
            if isinstance(parsed, dict):
                lead_data = parsed
            else:
                logger.warning("Ignoring non-object <kaio_lead> payload: %r", type(parsed).__name__)

    cleaned = _LEAD_TAG_RE.sub("", raw_reply)
    if _UNCLOSED_LEAD_TAG_RE.search(cleaned):
        had_lead_tag = True
        cleaned = _UNCLOSED_LEAD_TAG_RE.sub("", cleaned)
    if _CLOSING_LEAD_TAG_RE.search(cleaned):
        had_lead_tag = True
        cleaned = _CLOSING_LEAD_TAG_RE.sub("", cleaned)

    cleaned = _EXCESS_NEWLINES_RE.sub("\n\n", cleaned).strip()
    if had_lead_tag and not cleaned:
        cleaned = _LEAD_FALLBACK_REPLY
    return cleaned, lead_data


async def _upsert_widget_lead(
    *,
    db: AsyncSession,
    agent_id: str,
    session_id: str,
    channel: str,
    lead_payload: dict[str, Any],
    sender_name: str | None = None,
    sender_contact: str | None = None,
) -> None:
    extracted_name = _clean_lead_value(lead_payload.get("name"), 120)
    extracted_contact = _clean_lead_value(lead_payload.get("contact_info"), 160)
    extracted_company = _clean_lead_value(lead_payload.get("company"), 160)
    extracted_notes = _clean_lead_field(lead_payload.get("notes"))

    default_name = "WhatsApp Visitor" if channel == "whatsapp" else "Chat Visitor"
    resolved_sender_name = _clean_lead_field(sender_name, 120)
    resolved_sender_contact = _clean_lead_value(sender_contact, 160)

    contact_info = extracted_contact or resolved_sender_contact or ""
    if not contact_info:
        return

    name = extracted_name or resolved_sender_name or default_name

    existing = (
        await db.execute(
            select(WidgetLeadORM)
            .where(
                WidgetLeadORM.agent_id == agent_id,
                WidgetLeadORM.session_id == session_id,
            )
            .order_by(WidgetLeadORM.created_at.desc(), WidgetLeadORM.id.desc())
            .limit(1)
        )
    ).scalar_one_or_none()

    if existing is not None:
        if extracted_name and extracted_name.lower() not in _GENERIC_LEAD_NAMES:
            existing.name = extracted_name
        elif resolved_sender_name and existing.name.lower() in _GENERIC_LEAD_NAMES:
            existing.name = resolved_sender_name
        if contact_info:
            existing.contact_info = contact_info
        if extracted_company:
            existing.company = extracted_company
        if extracted_notes:
            existing.notes = extracted_notes
        return

    db.add(
        WidgetLeadORM(
            id=f"lead_{uuid4().hex[:10]}",
            agent_id=agent_id,
            session_id=session_id,
            name=name,
            contact_info=contact_info,
            company=extracted_company,
            notes=extracted_notes,
        )
    )


def build_agent_system_prompt(
    agent: AgentORM,
    enabled_skills: list[SkillORM],
    sources_used: list[SourceCitation],
    *,
    channel: str | None = None,
    sender_name: str | None = None,
    sender_contact: str | None = None,
) -> str:
    sections: list[str] = []
    if agent.system_prompt.strip():
        sections.append(agent.system_prompt.strip())

    for skill in enabled_skills:
        sections.append(f"## Active Skill: {skill.name}\n{skill.instructions.strip()}")

    if sources_used:
        excerpts = "\n\n".join(
            f"[{item.source_title} #{item.chunk_index}]\n{item.snippet}"
            for item in sources_used
        )
        sections.append(
            "## Retrieved Knowledge Context\n"
            "Use the following verified workspace excerpts when relevant and ground your answer in them.\n\n"
            f"{excerpts}"
        )
    elif agent.behaviors.get("strict_rag_grounding", True):
        sections.append(
            "## Retrieved Knowledge Context\n"
            "No matching workspace knowledge chunks were retrieved. Do not fabricate unverified facts."
        )

    if agent.behaviors.get("auto_capture_leads", False):
        lead_lines = [
            "## Lead Capture & Escalation",
            "- Follow the tone, phrasing, and escalation flow defined in the System Prompt and Active Skills above.",
        ]
        escalation_url = _clean_lead_field(agent.behaviors.get("escalation_contact_url"), 500)
        if escalation_url:
            lead_lines.append(
                f"- Reference escalation URL (use only when appropriate per System Prompt/Active Skills; never wrap URLs or emails in markdown asterisks): {escalation_url}"
            )
        if channel == "whatsapp" and sender_contact:
            known_label = (
                f"WhatsApp number {sender_contact} (name: {sender_name})"
                if sender_name
                else f"WhatsApp number {sender_contact}"
            )
            lead_lines.append(
                f"- Known WhatsApp sender context: {known_label}. Do not ask for their WhatsApp phone number."
            )
        lead_lines.extend(
            [
                "- Technical output contract: emit a single hidden tag at the very end of your response ONLY after the visitor explicitly agrees to be contacted by the team, explicitly requests a meeting/quote/sales handoff, or voluntarily provides their contact info (email, phone, or WhatsApp):",
                '<kaio_lead>{"name":"","contact_info":"","company":"","notes":""}</kaio_lead>',
                "- NEVER emit <kaio_lead> merely because the visitor described a problem, incident, or general interest before agreeing to a handoff.",
                "- On non-WhatsApp channels (e.g., Web Widget), do not emit <kaio_lead> until the visitor has actually shared a real contact method (email, phone, or WhatsApp).",
                "- Never mention, quote, or explain the <kaio_lead> tag to the user.",
                "- Leave unknown fields as empty string or null—never write placeholder text such as 'belum diketahui', 'belum diberikan', or 'unknown'.",
                "- Put a concise summary of the visitor's needs and any stated preferences in notes. Never emit <kaio_lead> on casual greetings or general FAQ questions.",
            ]
        )
        sections.append("\n".join(lead_lines))

    if sections:
        sections.append(
            "## Visitor Name Extraction\n"
            '- Whenever the visitor explicitly states or corrects their own name (e.g., "saya Muhammad", "I\'m Yunus"), append a single hidden tag at the very end of your reply: '
            '<kaio_visitor>{"name":""}</kaio_visitor>\n'
            "- Never mention or explain the <kaio_visitor> tag. Omit it if no name was stated in this turn or if the same name was already captured."
        )

    return "\n\n".join(sections)


async def execute_agent_chat(
    *,
    db: AsyncSession,
    agent: AgentORM,
    session_id: str,
    message: str,
    is_sandbox: bool = False,
    history: list[ChatHistoryMessage] | None = None,
    channel: str = "web_widget",
    sender_name: str | None = None,
    sender_contact: str | None = None,
    retrieve_fn=None,
    completion_fn=None,
) -> ChatResponse:
    started = time.perf_counter()
    user_created_at = datetime.now(timezone.utc)
    user_text = message.strip()
    if not user_text:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Message cannot be empty",
        )

    skills_result = await db.execute(
        select(SkillORM)
        .join(AgentSkillORM, AgentSkillORM.skill_id == SkillORM.id)
        .where(
            AgentSkillORM.agent_id == agent.id,
            SkillORM.workspace_id == agent.workspace_id,
        )
        .order_by(AgentSkillORM.position.asc(), SkillORM.name.asc())
    )
    enabled_skills = list(skills_result.scalars().all())

    conversation: ConversationORM | None = None
    prior_messages: list[dict[str, str]] = []
    if not is_sandbox:
        conv_result = await db.execute(
            select(ConversationORM).where(
                ConversationORM.workspace_id == agent.workspace_id,
                ConversationORM.agent_id == agent.id,
                ConversationORM.session_id == session_id,
            )
        )
        conversation = conv_result.scalar_one_or_none()
        if conversation is not None:
            prior_result = await db.execute(
                select(MessageORM)
                .where(MessageORM.conversation_id == conversation.id)
                .order_by(MessageORM.created_at.desc(), MessageORM.id.desc())
                .limit(20)
            )
            for msg in reversed(list(prior_result.scalars().all())):
                if msg.role in {"user", "assistant"}:
                    prior_messages.append({"role": msg.role, "content": msg.content})

    if not prior_messages and history:
        for item in history[-20:]:
            cleaned = item.content.strip()
            if cleaned:
                prior_messages.append({"role": item.role, "content": cleaned})

    sources_used = await (retrieve_fn or retrieve_chunks)(
        db=db,
        agent_id=agent.id,
        query=user_text,
        workspace_id=agent.workspace_id,
        recent_messages=prior_messages[-8:],
    )

    effective_system_prompt = build_agent_system_prompt(
        agent=agent,
        enabled_skills=enabled_skills,
        sources_used=sources_used,
        channel=channel,
        sender_name=sender_name,
        sender_contact=sender_contact,
    )
    history_messages = [*prior_messages, {"role": "user", "content": user_text}]

    temperature = resolve_temperature(agent)
    try:
        raw_reply, model_used = await (completion_fn or generate_chat_completion)(
            model_id=agent.default_model_id,
            fallback_model_id=agent.fallback_model_id,
            system_prompt=effective_system_prompt,
            messages=history_messages,
            temperature=temperature,
            db=db,
        )
    except LLMProviderError as exc:
        logger.error(
            "Chat completion failed for agent=%s model=%s: %s",
            agent.id,
            agent.default_model_id,
            exc,
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    stripped_reply, extracted_visitor_name = extract_visitor_payload(raw_reply)
    reply, lead_payload = extract_lead_payload(stripped_reply)
    latency_ms = max(1, int((time.perf_counter() - started) * 1000))
    assistant_created_at = max(
        datetime.now(timezone.utc),
        user_created_at + timedelta(microseconds=1),
    )

    if not is_sandbox:
        sanitized_push_name = _sanitize_visitor_name(sender_name)
        if conversation is None:
            conversation = ConversationORM(
                id=f"conv_{uuid4().hex[:10]}",
                workspace_id=agent.workspace_id,
                session_id=session_id,
                agent_id=agent.id,
                agent_name=agent.name,
                channel=channel,
                visitor_name=extracted_visitor_name or sanitized_push_name,
                status="open",
                last_message_preview=reply[:240],
                last_message_at=assistant_created_at,
                created_at=user_created_at,
                updated_at=assistant_created_at,
            )
            db.add(conversation)
            await db.flush()
        else:
            if extracted_visitor_name:
                conversation.visitor_name = extracted_visitor_name
            elif not conversation.visitor_name and sanitized_push_name:
                conversation.visitor_name = sanitized_push_name
            conversation.last_message_preview = reply[:240]
            conversation.last_message_at = assistant_created_at
            conversation.updated_at = assistant_created_at

        db.add(
            MessageORM(
                id=f"msg_{uuid4().hex[:10]}",
                conversation_id=conversation.id,
                role="user",
                content=user_text,
                sources_used=[],
                created_at=user_created_at,
            )
        )
        db.add(
            MessageORM(
                id=f"msg_{uuid4().hex[:10]}",
                conversation_id=conversation.id,
                role="assistant",
                content=reply,
                sources_used=[item.model_dump() for item in sources_used],
                model_used=model_used,
                latency_ms=latency_ms,
                created_at=assistant_created_at,
            )
        )
        if lead_payload is not None and agent.behaviors.get("auto_capture_leads", False):
            await _upsert_widget_lead(
                db=db,
                agent_id=agent.id,
                session_id=session_id,
                channel=channel,
                lead_payload=lead_payload,
                sender_name=sender_name,
                sender_contact=sender_contact,
            )
        await db.commit()

    return ChatResponse(
        session_id=session_id,
        reply=reply,
        sources_used=sources_used,
        model_used=model_used,
        latency_ms=latency_ms,
        created_at=assistant_created_at,
    )
