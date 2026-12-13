from collections import defaultdict, deque
import logging
from pathlib import Path
import time
from urllib.parse import urlparse
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models import AgentORM, WidgetLeadORM
from app.schemas import (
    WidgetChatRequest,
    WidgetChatResponse,
    WidgetConfigOut,
    WidgetLeadCreateIn,
    WidgetLeadCreateOut,
)
from app.services.chat_service import execute_agent_chat

public_router = APIRouter(tags=["widget"])
api_router = APIRouter(prefix="/widget", tags=["widget"])

logger = logging.getLogger(__name__)

_WIDGET_JS_PATH = Path(__file__).resolve().parent.parent / "static" / "widget.js"
_LOCAL_DEV_HOSTS = {"localhost", "127.0.0.1", "::1"}
_RATE_LIMIT_MAX_REQUESTS = 30
_RATE_LIMIT_WINDOW_SECONDS = 60.0
_RATE_LIMIT_BUCKETS: dict[str, deque[float]] = defaultdict(deque)


def clear_widget_rate_limits() -> None:
    _RATE_LIMIT_BUCKETS.clear()


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first = forwarded.split(",", 1)[0].strip()
        if first:
            return first
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def _enforce_rate_limit(request: Request, bucket_prefix: str) -> None:
    now = time.monotonic()
    key = f"{bucket_prefix}:{_client_ip(request)}"
    bucket = _RATE_LIMIT_BUCKETS[key]
    cutoff = now - _RATE_LIMIT_WINDOW_SECONDS
    while bucket and bucket[0] < cutoff:
        bucket.popleft()
    if len(bucket) >= _RATE_LIMIT_MAX_REQUESTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Please wait a moment before sending more requests.",
        )
    bucket.append(now)


def _extract_request_hostname(request: Request) -> str | None:
    origin = (request.headers.get("origin") or "").strip()
    if origin and origin.lower() != "null":
        parsed = urlparse(origin)
        if parsed.hostname:
            return parsed.hostname.lower()

    referer = (request.headers.get("referer") or "").strip()
    if referer:
        parsed = urlparse(referer)
        if parsed.hostname:
            return parsed.hostname.lower()

    return None


def _hostname_allowed(hostname: str, allowed_domains_raw: str) -> bool:
    if hostname in _LOCAL_DEV_HOSTS:
        return True
    allowed = [
        item.strip().lower()
        for item in allowed_domains_raw.split(",")
        if item.strip()
    ]
    if not allowed:
        return True
    for pattern in allowed:
        if pattern.startswith("*."):
            suffix = pattern[1:]
            if hostname.endswith(suffix) and hostname != suffix.lstrip("."):
                return True
        elif hostname == pattern:
            return True
    return False


def _validate_widget_origin(request: Request, agent: AgentORM) -> None:
    allowed_raw = (agent.widget_allowed_domains or "").strip()
    if not allowed_raw:
        return
    hostname = _extract_request_hostname(request)
    if hostname is None:
        return
    if not _hostname_allowed(hostname, allowed_raw):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Domain '{hostname}' is not allowed for this widget",
        )


async def _get_agent_by_widget_key(
    widget_key: str,
    db: AsyncSession,
    require_enabled: bool = True,
) -> AgentORM:
    cleaned_key = widget_key.strip()
    result = await db.execute(
        select(AgentORM).where(
            AgentORM.widget_key == cleaned_key,
            AgentORM.archived_at.is_(None),
        )
    )
    agent = result.scalar_one_or_none()
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Widget key not found",
        )
    if require_enabled and not agent.widget_enabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Widget is disabled for this agent",
        )
    return agent


@public_router.get("/widget.js")
async def serve_widget_js() -> Response:
    content = _WIDGET_JS_PATH.read_text(encoding="utf-8")
    return Response(
        content=content,
        media_type="application/javascript; charset=utf-8",
        headers={"Cache-Control": "public, max-age=60"},
    )


@api_router.get("/config", response_model=WidgetConfigOut)
async def get_widget_config(
    request: Request,
    key: str = Query(min_length=1, max_length=64),
    db: AsyncSession = Depends(get_db),
) -> WidgetConfigOut:
    agent = await _get_agent_by_widget_key(key, db, require_enabled=False)
    _validate_widget_origin(request, agent)
    return WidgetConfigOut(
        enabled=bool(agent.widget_enabled),
        title=(agent.widget_title or agent.name or "Kaio Assistant").strip(),
        subtitle=(agent.widget_subtitle or "AI, Cloud & Cybersecurity Advisory").strip(),
        accent_color=(agent.widget_accent_color or "#216CFD").strip(),
        welcome_message=(
            agent.widget_welcome_message
            or f"Hi! Ask me anything about {agent.name} or request a discovery session."
        ).strip(),
    )


@api_router.post("/chat", response_model=WidgetChatResponse)
async def widget_chat(
    request: Request,
    payload: WidgetChatRequest,
    db: AsyncSession = Depends(get_db),
) -> WidgetChatResponse:
    _enforce_rate_limit(request, "widget")
    agent = await _get_agent_by_widget_key(payload.key, db, require_enabled=True)
    _validate_widget_origin(request, agent)

    session_id = (payload.session_id or "").strip() or f"w_sess_{uuid4().hex[:14]}"
    try:
        result = await execute_agent_chat(
            db=db,
            agent=agent,
            session_id=session_id,
            message=payload.message,
            is_sandbox=False,
            history=None,
            channel="web_widget",
        )
    except HTTPException as exc:
        if exc.status_code >= 500:
            logger.error(
                "Public widget chat upstream error for agent=%s session=%s: %s",
                agent.id,
                session_id,
                exc.detail,
            )
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={
                    "error_code": "UPSTREAM_UNAVAILABLE",
                    "message": "Assistant is temporarily unavailable. Please try again.",
                },
            ) from exc
        raise HTTPException(
            status_code=exc.status_code,
            detail={
                "error_code": "INVALID_REQUEST",
                "message": "Unable to process this message.",
            },
        ) from exc
    except Exception as exc:
        logger.exception(
            "Unexpected public widget chat error for agent=%s session=%s",
            agent.id,
            session_id,
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "error_code": "UPSTREAM_UNAVAILABLE",
                "message": "Assistant is temporarily unavailable. Please try again.",
            },
        ) from exc

    return WidgetChatResponse(
        reply=result.reply,
        session_id=result.session_id,
        created_at=result.created_at,
    )


@api_router.post("/leads", response_model=WidgetLeadCreateOut, status_code=status.HTTP_201_CREATED)
async def create_widget_lead(
    request: Request,
    payload: WidgetLeadCreateIn,
    db: AsyncSession = Depends(get_db),
) -> WidgetLeadCreateOut:
    _enforce_rate_limit(request, "widget")
    agent = await _get_agent_by_widget_key(payload.key, db, require_enabled=True)
    _validate_widget_origin(request, agent)

    cleaned_name = payload.name.strip()
    cleaned_contact = payload.contact_info.strip()
    if not cleaned_name or not cleaned_contact:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Both name and contact_info are required",
        )

    lead = WidgetLeadORM(
        id=f"lead_{uuid4().hex[:10]}",
        agent_id=agent.id,
        session_id=(payload.session_id or "").strip() or None,
        name=cleaned_name,
        contact_info=cleaned_contact,
        company=(payload.company or "").strip() or None,
        notes=(payload.notes or "").strip() or None,
    )
    try:
        db.add(lead)
        await db.commit()
    except Exception as exc:
        await db.rollback()
        logger.exception(
            "Unexpected public widget lead error for agent=%s session=%s",
            agent.id,
            payload.session_id,
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "error_code": "SERVICE_UNAVAILABLE",
                "message": "Unable to submit request right now. Please try again.",
            },
        ) from exc
    return WidgetLeadCreateOut(status="ok", id=lead.id)
