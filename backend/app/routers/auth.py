from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models import (
    UserORM,
    UserSessionORM,
    WorkspaceMembershipORM,
    WorkspaceORM,
)
from app.schemas import AuthLoginIn, AuthSessionOut, AuthUserOut, WorkspaceOut
from app.services.auth_service import (
    WorkspaceContext,
    check_login_throttle,
    clear_session_cookie,
    extract_client_ip,
    generate_session_token,
    get_workspace_context,
    hash_session_token,
    normalize_email,
    record_failed_login,
    reset_failed_logins,
    set_session_cookie,
    verify_csrf,
    verify_dummy_password,
    verify_password,
)
from app.services.entitlements import resolve_entitlements

router = APIRouter(prefix="/auth", tags=["auth"])

_INVALID_CREDENTIALS_DETAIL = "Invalid email or password"


def _build_session_response(
    user: UserORM,
    workspace: WorkspaceORM,
    role: str,
    entitlements: dict[str, bool | int],
) -> AuthSessionOut:
    return AuthSessionOut(
        user=AuthUserOut.model_validate(user),
        workspace=WorkspaceOut.model_validate(workspace),
        role=role,  # type: ignore[arg-type]
        entitlements=entitlements,
    )


@router.post("/login", response_model=AuthSessionOut)
async def login(
    payload: AuthLoginIn,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> AuthSessionOut:
    email = normalize_email(payload.email)
    check_login_throttle(email)

    user = (
        await db.execute(select(UserORM).where(UserORM.email == email))
    ).scalar_one_or_none()

    if user is None:
        verify_dummy_password(payload.password)
        record_failed_login(email)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=_INVALID_CREDENTIALS_DETAIL,
        )

    password_ok = verify_password(payload.password, user.password_hash)
    if not password_ok or not user.is_active:
        record_failed_login(email)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=_INVALID_CREDENTIALS_DETAIL,
        )

    memberships = (
        await db.execute(
            select(WorkspaceMembershipORM, WorkspaceORM)
            .join(WorkspaceORM, WorkspaceORM.id == WorkspaceMembershipORM.workspace_id)
            .where(WorkspaceMembershipORM.user_id == user.id)
            .order_by(WorkspaceMembershipORM.created_at.asc())
        )
    ).all()
    if not memberships:
        record_failed_login(email)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=_INVALID_CREDENTIALS_DETAIL,
        )

    selected_membership, selected_workspace = next(
        (
            (m, w)
            for m, w in memberships
            if w.id == settings.default_workspace_id
        ),
        memberships[0],
    )

    reset_failed_logins(email)
    raw_token, token_hash = generate_session_token()
    now = datetime.now(timezone.utc)

    session_row = UserSessionORM(
        id=f"sess_{uuid4().hex[:14]}",
        user_id=user.id,
        active_workspace_id=selected_workspace.id,
        token_hash=token_hash,
        expires_at=now + timedelta(hours=settings.auth_session_idle_hours),
        absolute_expires_at=now + timedelta(days=settings.auth_session_absolute_days),
        ip_address=extract_client_ip(request),
        user_agent=(request.headers.get("user-agent") or "")[:512] or None,
        created_at=now,
        last_seen_at=now,
    )
    user.last_login_at = now
    db.add(session_row)
    await db.commit()
    await db.refresh(user)

    set_session_cookie(response, raw_token)
    entitlements = resolve_entitlements(
        selected_workspace.plan_tier,
        selected_workspace.entitlement_overrides,
    )
    return _build_session_response(
        user=user,
        workspace=selected_workspace,
        role=selected_membership.role,
        entitlements=entitlements,
    )


@router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    raw_token = request.cookies.get(settings.auth_cookie_name)
    if raw_token:
        verify_csrf(request)
        token_hash = hash_session_token(raw_token)
        session_row = (
            await db.execute(
                select(UserSessionORM).where(
                    UserSessionORM.token_hash == token_hash,
                    UserSessionORM.revoked_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        if session_row is not None:
            session_row.revoked_at = datetime.now(timezone.utc)
            await db.commit()

    clear_session_cookie(response)
    return {"status": "ok"}


@router.get("/me", response_model=AuthSessionOut)
async def get_current_session(
    ctx: WorkspaceContext = Depends(get_workspace_context),
) -> AuthSessionOut:
    return _build_session_response(
        user=ctx.user,
        workspace=ctx.workspace,
        role=ctx.role,
        entitlements=ctx.entitlements,
    )
