from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models import AgentORM, WhatsAppChannelORM
from app.schemas import (
    WhatsAppChannelOut,
    WhatsAppChannelUpdateIn,
    WhatsAppQrOut,
)
from app.services.auth_service import WorkspaceContext, require_entitlement
from app.services.waha_client import (
    WahaClientError,
    extract_waha_identity,
    normalize_waha_status,
    waha_client,
)

router = APIRouter(
    prefix="/channels/whatsapp",
    tags=["whatsapp"],
    dependencies=[Depends(require_entitlement("channels_whatsapp"))],
)


async def _get_or_create_channel(
    workspace_id: str,
    db: AsyncSession,
) -> WhatsAppChannelORM:
    session_name = settings.waha_default_session
    channel = (
        await db.execute(
            select(WhatsAppChannelORM).where(
                WhatsAppChannelORM.workspace_id == workspace_id,
                WhatsAppChannelORM.session_name == session_name,
            )
        )
    ).scalar_one_or_none()
    if channel is not None:
        return channel

    now = datetime.now(timezone.utc)
    channel = WhatsAppChannelORM(
        id=f"wa_{uuid4().hex[:12]}",
        workspace_id=workspace_id,
        session_name=session_name,
        is_enabled=False,
        status="STOPPED",
        created_at=now,
        updated_at=now,
    )
    db.add(channel)
    await db.commit()
    await db.refresh(channel)
    return channel


async def _get_workspace_agent(
    agent_id: str,
    workspace_id: str,
    db: AsyncSession,
) -> AgentORM | None:
    return (
        await db.execute(
            select(AgentORM).where(
                AgentORM.id == agent_id,
                AgentORM.workspace_id == workspace_id,
                AgentORM.archived_at.is_(None),
            )
        )
    ).scalar_one_or_none()


async def _serialize_channel(
    channel: WhatsAppChannelORM,
    db: AsyncSession,
    *,
    waha_reachable: bool = True,
) -> WhatsAppChannelOut:
    agent_name: str | None = None
    if channel.agent_id:
        agent = await _get_workspace_agent(channel.agent_id, channel.workspace_id, db)
        if agent is not None:
            agent_name = agent.name

    return WhatsAppChannelOut(
        id=channel.id,
        session_name=channel.session_name,
        agent_id=channel.agent_id,
        agent_name=agent_name,
        is_enabled=channel.is_enabled,
        status=normalize_waha_status(channel.status),  # type: ignore[arg-type]
        phone_number=channel.phone_number,
        push_name=channel.push_name,
        last_error=channel.last_error,
        waha_reachable=waha_reachable,
        updated_at=channel.updated_at,
    )


def _apply_session_payload(channel: WhatsAppChannelORM, payload: dict | None) -> None:
    if payload is None:
        channel.status = "STOPPED"
        channel.phone_number = None
        channel.push_name = None
        return

    channel.status = normalize_waha_status(payload.get("status"))
    phone_number, push_name = extract_waha_identity(payload)
    if channel.status in {"STOPPED", "FAILED"}:
        channel.phone_number = None
        channel.push_name = None
    else:
        if phone_number is not None:
            channel.phone_number = phone_number
        if push_name is not None:
            channel.push_name = push_name


@router.get("", response_model=WhatsAppChannelOut)
async def get_whatsapp_channel(
    ctx: WorkspaceContext = Depends(require_entitlement("channels_whatsapp")),
    db: AsyncSession = Depends(get_db),
) -> WhatsAppChannelOut:
    channel = await _get_or_create_channel(ctx.workspace_id, db)
    waha_reachable = True
    try:
        session_payload = await waha_client.get_session(channel.session_name)
        _apply_session_payload(channel, session_payload)
        channel.last_error = None
        channel.updated_at = datetime.now(timezone.utc)
        await db.commit()
        await db.refresh(channel)
    except WahaClientError:
        waha_reachable = False

    return await _serialize_channel(channel, db, waha_reachable=waha_reachable)


@router.patch("", response_model=WhatsAppChannelOut)
async def update_whatsapp_channel(
    payload: WhatsAppChannelUpdateIn,
    ctx: WorkspaceContext = Depends(require_entitlement("channels_whatsapp")),
    db: AsyncSession = Depends(get_db),
) -> WhatsAppChannelOut:
    channel = await _get_or_create_channel(ctx.workspace_id, db)
    updates = payload.model_dump(exclude_unset=True)

    if "agent_id" in updates:
        agent_id = updates["agent_id"]
        if agent_id is not None:
            agent = await _get_workspace_agent(agent_id, ctx.workspace_id, db)
            if agent is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Agent '{agent_id}' not found",
                )
        channel.agent_id = agent_id

    if "is_enabled" in updates and updates["is_enabled"] is not None:
        channel.is_enabled = updates["is_enabled"]

    channel.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(channel)
    return await _serialize_channel(channel, db)


@router.post("/connect", response_model=WhatsAppChannelOut)
async def connect_whatsapp_channel(
    payload: WhatsAppChannelUpdateIn | None = Body(default=None),
    ctx: WorkspaceContext = Depends(require_entitlement("channels_whatsapp")),
    db: AsyncSession = Depends(get_db),
) -> WhatsAppChannelOut:
    channel = await _get_or_create_channel(ctx.workspace_id, db)

    if payload is not None and payload.agent_id is not None:
        agent = await _get_workspace_agent(payload.agent_id, ctx.workspace_id, db)
        if agent is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Agent '{payload.agent_id}' not found",
            )
        channel.agent_id = payload.agent_id

    if not channel.agent_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Assign an AI agent before connecting WhatsApp.",
        )

    assigned_agent = await _get_workspace_agent(channel.agent_id, ctx.workspace_id, db)
    if assigned_agent is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Assigned agent is no longer available. Select another agent.",
        )

    try:
        session_payload = await waha_client.start_session(
            channel.session_name,
            settings.waha_webhook_url,
            settings.waha_webhook_secret,
        )
    except WahaClientError as exc:
        channel.status = "FAILED"
        channel.last_error = str(exc)
        channel.updated_at = datetime.now(timezone.utc)
        await db.commit()
        await db.refresh(channel)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed to start WhatsApp session: {exc}",
        ) from exc

    channel.is_enabled = True
    channel.last_error = None
    _apply_session_payload(channel, session_payload)
    if channel.status == "STOPPED":
        channel.status = "STARTING"
    channel.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(channel)
    return await _serialize_channel(channel, db, waha_reachable=True)


@router.get("/qr", response_model=WhatsAppQrOut)
async def get_whatsapp_qr(
    ctx: WorkspaceContext = Depends(require_entitlement("channels_whatsapp")),
    db: AsyncSession = Depends(get_db),
) -> WhatsAppQrOut:
    channel = await _get_or_create_channel(ctx.workspace_id, db)
    try:
        session_payload = await waha_client.get_session(channel.session_name)
    except WahaClientError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"WAHA service is unreachable: {exc}",
        ) from exc

    _apply_session_payload(channel, session_payload)
    channel.updated_at = datetime.now(timezone.utc)
    await db.commit()

    current_status = normalize_waha_status(channel.status)
    if current_status != "SCAN_QR_CODE":
        return WhatsAppQrOut(status=current_status, mimetype=None, data=None)  # type: ignore[arg-type]

    try:
        qr = await waha_client.get_qr_base64(channel.session_name)
    except WahaClientError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed to fetch QR code from WAHA: {exc}",
        ) from exc

    if qr is None:
        return WhatsAppQrOut(status=current_status, mimetype=None, data=None)  # type: ignore[arg-type]
    mimetype, data = qr
    return WhatsAppQrOut(status=current_status, mimetype=mimetype, data=data)  # type: ignore[arg-type]


@router.post("/disconnect", response_model=WhatsAppChannelOut)
async def disconnect_whatsapp_channel(
    ctx: WorkspaceContext = Depends(require_entitlement("channels_whatsapp")),
    db: AsyncSession = Depends(get_db),
) -> WhatsAppChannelOut:
    channel = await _get_or_create_channel(ctx.workspace_id, db)
    waha_reachable = True
    try:
        await waha_client.logout_and_stop_session(channel.session_name)
    except WahaClientError:
        waha_reachable = False

    channel.status = "STOPPED"
    channel.is_enabled = False
    channel.phone_number = None
    channel.push_name = None
    channel.last_error = None
    channel.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(channel)
    return await _serialize_channel(channel, db, waha_reachable=waha_reachable)
