import asyncio
from contextlib import suppress
from datetime import datetime, timezone
import hashlib
import hmac
import json
import logging
import time
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import AsyncSessionLocal, get_db
from app.models import AgentORM, WhatsAppChannelORM, WhatsAppProcessedMessageORM
from app.services.chat_service import execute_agent_chat
from app.services.waha_client import (
    WahaClientError,
    extract_waha_identity,
    normalize_waha_status,
    waha_client,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/webhooks/waha", tags=["webhooks"])

_ALLOWED_HMAC_ALGORITHMS = {
    "sha512": hashlib.sha512,
    "sha256": hashlib.sha256,
}


def _verify_waha_hmac(raw_body: bytes, request: Request) -> None:
    provided = request.headers.get("x-webhook-hmac")
    if not provided or not provided.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing X-Webhook-Hmac signature",
        )

    algorithm_name = (request.headers.get("x-webhook-hmac-algorithm") or "sha512").strip().lower()
    digestmod = _ALLOWED_HMAC_ALGORITHMS.get(algorithm_name)
    if digestmod is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Unsupported webhook HMAC algorithm",
        )

    expected = hmac.new(
        settings.waha_webhook_secret.encode("utf-8"),
        raw_body,
        digestmod,
    ).hexdigest()
    if not hmac.compare_digest(provided.strip().lower(), expected.lower()):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid webhook signature",
        )


def _extract_external_message_id(payload: dict[str, Any]) -> str | None:
    raw_id = payload.get("id")
    if isinstance(raw_id, str) and raw_id.strip():
        return raw_id.strip()[:255]
    if isinstance(raw_id, dict):
        serialized = raw_id.get("_serialized") or raw_id.get("id")
        if isinstance(serialized, str) and serialized.strip():
            return serialized.strip()[:255]
    return None


async def _safe_send_seen(session_name: str, chat_id: str) -> bool:
    try:
        await waha_client.send_seen(session_name, chat_id)
        return True
    except WahaClientError as exc:
        logger.warning(
            "WAHA send_seen failed for session=%s chat_id=%s: %s",
            session_name,
            chat_id,
            exc,
        )
        return False


async def _safe_start_typing(session_name: str, chat_id: str) -> bool:
    try:
        await waha_client.start_typing(session_name, chat_id)
        return True
    except WahaClientError as exc:
        logger.warning(
            "WAHA start_typing failed for session=%s chat_id=%s: %s",
            session_name,
            chat_id,
            exc,
        )
        return False


async def _safe_stop_typing(session_name: str, chat_id: str) -> None:
    try:
        await waha_client.stop_typing(session_name, chat_id)
    except WahaClientError as exc:
        logger.warning(
            "WAHA stop_typing failed for session=%s chat_id=%s: %s",
            session_name,
            chat_id,
            exc,
        )


async def _process_inbound_message(
    *,
    workspace_id: str,
    agent_id: str,
    session_name: str,
    chat_id: str,
    message_text: str,
    has_media: bool,
) -> None:
    try:
        if not message_text or (has_media and not message_text):
            if settings.whatsapp_typing_delay_seconds > 0:
                await asyncio.sleep(settings.whatsapp_typing_delay_seconds)
            await _safe_send_seen(session_name, chat_id)
            if settings.whatsapp_seen_to_typing_delay_seconds > 0:
                await asyncio.sleep(settings.whatsapp_seen_to_typing_delay_seconds)
            typing_started = await _safe_start_typing(session_name, chat_id)
            try:
                if settings.whatsapp_min_typing_duration_seconds > 0:
                    await asyncio.sleep(settings.whatsapp_min_typing_duration_seconds)
            finally:
                if typing_started:
                    await _safe_stop_typing(session_name, chat_id)
            await waha_client.send_text(
                session_name,
                chat_id,
                settings.whatsapp_unsupported_media_reply,
            )
            return

        async def _generate_reply() -> str | None:
            async with AsyncSessionLocal() as bg_db:
                agent = (
                    await bg_db.execute(
                        select(AgentORM).where(
                            AgentORM.id == agent_id,
                            AgentORM.workspace_id == workspace_id,
                            AgentORM.archived_at.is_(None),
                        )
                    )
                ).scalar_one_or_none()
                if agent is None:
                    logger.warning(
                        "Skipping WAHA reply: agent=%s missing or archived for workspace=%s",
                        agent_id,
                        workspace_id,
                    )
                    return None

                response = await execute_agent_chat(
                    db=bg_db,
                    agent=agent,
                    session_id=f"wa:{chat_id}",
                    message=message_text,
                    is_sandbox=False,
                    channel="whatsapp",
                )
                return response.reply

        chat_task = asyncio.create_task(_generate_reply())
        typing_started = False
        typing_started_at: float | None = None
        reply_text: str | None = None
        try:
            if settings.whatsapp_typing_delay_seconds > 0:
                await asyncio.sleep(settings.whatsapp_typing_delay_seconds)
            await _safe_send_seen(session_name, chat_id)
            if settings.whatsapp_seen_to_typing_delay_seconds > 0:
                await asyncio.sleep(settings.whatsapp_seen_to_typing_delay_seconds)
            typing_started = await _safe_start_typing(session_name, chat_id)
            if typing_started:
                typing_started_at = time.monotonic()

            reply_text = await chat_task
            if reply_text is None:
                return

            if (
                typing_started_at is not None
                and settings.whatsapp_min_typing_duration_seconds > 0
            ):
                elapsed = time.monotonic() - typing_started_at
                remaining = settings.whatsapp_min_typing_duration_seconds - elapsed
                if remaining > 0:
                    await asyncio.sleep(remaining)
        finally:
            if not chat_task.done():
                chat_task.cancel()
                with suppress(asyncio.CancelledError):
                    await chat_task
            if typing_started:
                await _safe_stop_typing(session_name, chat_id)

        await waha_client.send_text(session_name, chat_id, reply_text)
    except WahaClientError as exc:
        logger.error(
            "Failed to send WAHA reply for session=%s chat_id=%s: %s",
            session_name,
            chat_id,
            exc,
        )
    except Exception:
        logger.exception(
            "Unhandled error processing WAHA message for session=%s chat_id=%s",
            session_name,
            chat_id,
        )


@router.post("")
async def receive_waha_webhook(
    request: Request,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    raw_body = await request.body()
    _verify_waha_hmac(raw_body, request)

    try:
        body = json.loads(raw_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid JSON payload",
        ) from exc

    if not isinstance(body, dict):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Webhook payload must be a JSON object",
        )

    event = body.get("event")
    session_name = str(body.get("session") or settings.waha_default_session).strip()
    payload = body.get("payload")
    if not isinstance(payload, dict):
        payload = {}

    if event == "session.status":
        channels = list(
            (
                await db.execute(
                    select(WhatsAppChannelORM).where(
                        WhatsAppChannelORM.session_name == session_name
                    )
                )
            )
            .scalars()
            .all()
        )
        if channels:
            next_status = normalize_waha_status(payload.get("status"))
            phone_number, push_name = extract_waha_identity(body.get("me") and {"me": body.get("me")} or payload)
            now = datetime.now(timezone.utc)
            for channel in channels:
                channel.status = next_status
                if next_status in {"STOPPED", "FAILED"}:
                    channel.phone_number = None
                    channel.push_name = None
                else:
                    if phone_number is not None:
                        channel.phone_number = phone_number
                    if push_name is not None:
                        channel.push_name = push_name
                channel.updated_at = now
            await db.commit()
        return {"status": "ok"}

    if event != "message":
        return {"status": "ignored"}

    if payload.get("fromMe"):
        return {"status": "ignored"}

    raw_from = payload.get("from")
    chat_id = raw_from.strip() if isinstance(raw_from, str) else ""
    if (
        not chat_id
        or chat_id == "status@broadcast"
        or chat_id.endswith("@g.us")
        or chat_id.endswith("@newsletter")
    ):
        return {"status": "ignored"}

    external_message_id = _extract_external_message_id(payload)
    if not external_message_id:
        return {"status": "ignored"}

    row = (
        await db.execute(
            select(WhatsAppChannelORM, AgentORM)
            .join(AgentORM, AgentORM.id == WhatsAppChannelORM.agent_id)
            .where(
                WhatsAppChannelORM.session_name == session_name,
                WhatsAppChannelORM.is_enabled.is_(True),
                AgentORM.workspace_id == WhatsAppChannelORM.workspace_id,
                AgentORM.archived_at.is_(None),
            )
            .limit(1)
        )
    ).first()
    if row is None:
        return {"status": "ignored"}

    channel, agent = row

    db.add(
        WhatsAppProcessedMessageORM(
            external_message_id=external_message_id,
            session_name=session_name,
            chat_id=chat_id,
        )
    )
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        return {"status": "duplicate"}

    raw_body_text = payload.get("body")
    message_text = raw_body_text.strip() if isinstance(raw_body_text, str) else ""
    has_media = bool(payload.get("hasMedia"))

    background_tasks.add_task(
        _process_inbound_message,
        workspace_id=channel.workspace_id,
        agent_id=agent.id,
        session_name=session_name,
        chat_id=chat_id,
        message_text=message_text,
        has_media=has_media,
    )
    return {"status": "accepted"}
