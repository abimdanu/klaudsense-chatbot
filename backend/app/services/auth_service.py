from collections import defaultdict, deque
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import hashlib
import secrets
import time
from typing import Callable

from fastapi import Depends, HTTPException, Request, Response, status
from pwdlib import PasswordHash
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import normalize_origin, settings
from app.database import get_db
from app.models import (
    UserORM,
    UserSessionORM,
    WorkspaceMembershipORM,
    WorkspaceORM,
)
from app.services.entitlements import resolve_entitlements

_password_hasher = PasswordHash.recommended()
# Precomputed dummy hash keeps failed-login timing uniform when an email does not exist.
_DUMMY_PASSWORD_HASH = _password_hasher.hash("kaio-dummy-constant-time-secret")

_UNSAFE_HTTP_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
_LAST_SEEN_REFRESH_INTERVAL = timedelta(minutes=15)

_LOGIN_FAIL_WINDOW_SECONDS = 300.0
_LOGIN_FAIL_MAX_ATTEMPTS = 5
_FAILED_LOGINS: dict[str, deque[float]] = defaultdict(deque)


@dataclass(slots=True)
class WorkspaceContext:
    user: UserORM
    workspace: WorkspaceORM
    membership: WorkspaceMembershipORM
    session: UserSessionORM
    workspace_id: str
    user_id: str
    role: str
    entitlements: dict[str, bool | int]


def normalize_email(email: str) -> str:
    return email.strip().lower()


def hash_password(plain_password: str) -> str:
    return _password_hasher.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return bool(_password_hasher.verify(plain_password, password_hash))
    except Exception:
        return False


def verify_dummy_password(plain_password: str) -> None:
    verify_password(plain_password, _DUMMY_PASSWORD_HASH)


def generate_session_token() -> tuple[str, str]:
    raw_token = secrets.token_urlsafe(32)
    return raw_token, hash_session_token(raw_token)


def hash_session_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def set_session_cookie(response: Response, raw_token: str) -> None:
    max_age = settings.auth_session_absolute_days * 86400
    # Omit Domain so __Host-kaio_session stays host-locked per RFC 6265bis.
    response.set_cookie(
        key=settings.auth_cookie_name,
        value=raw_token,
        httponly=True,
        secure=settings.auth_cookie_secure,
        samesite="lax",
        path="/",
        max_age=max_age,
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        key=settings.auth_cookie_name,
        path="/",
        httponly=True,
        secure=settings.auth_cookie_secure,
        samesite="lax",
    )


def clear_login_throttle() -> None:
    _FAILED_LOGINS.clear()


def check_login_throttle(email: str) -> None:
    now = time.monotonic()
    bucket = _FAILED_LOGINS[email]
    cutoff = now - _LOGIN_FAIL_WINDOW_SECONDS
    while bucket and bucket[0] < cutoff:
        bucket.popleft()
    if len(bucket) >= _LOGIN_FAIL_MAX_ATTEMPTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed login attempts. Please wait before trying again.",
        )


def record_failed_login(email: str) -> None:
    _FAILED_LOGINS[email].append(time.monotonic())


def reset_failed_logins(email: str) -> None:
    _FAILED_LOGINS.pop(email, None)


def extract_client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first = forwarded.split(",", 1)[0].strip()
        if first:
            return first[:64]
    if request.client and request.client.host:
        return request.client.host[:64]
    return None


def verify_csrf(request: Request) -> None:
    if request.method.upper() not in _UNSAFE_HTTP_METHODS:
        return

    if request.headers.get("x-requested-with") != "XMLHttpRequest":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Missing or invalid X-Requested-With header",
        )

    origin_header = request.headers.get("origin")
    referer_header = request.headers.get("referer")
    candidate = (
        normalize_origin(origin_header)
        if origin_header
        else (normalize_origin(referer_header) if referer_header else None)
    )
    allowed_origins = settings.studio_origin_set
    if not candidate or candidate not in allowed_origins:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Untrusted request origin",
        )


async def get_workspace_context(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> WorkspaceContext:
    raw_token = request.cookies.get(settings.auth_cookie_name)
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
        )

    if request.method.upper() in _UNSAFE_HTTP_METHODS:
        verify_csrf(request)

    token_hash = hash_session_token(raw_token)
    now = datetime.now(timezone.utc)

    row = (
        await db.execute(
            select(UserSessionORM, UserORM, WorkspaceORM)
            .join(UserORM, UserORM.id == UserSessionORM.user_id)
            .join(WorkspaceORM, WorkspaceORM.id == UserSessionORM.active_workspace_id)
            .where(
                UserSessionORM.token_hash == token_hash,
                UserSessionORM.revoked_at.is_(None),
                UserSessionORM.expires_at > now,
                UserSessionORM.absolute_expires_at > now,
                UserORM.is_active.is_(True),
            )
        )
    ).first()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session",
        )

    session_row, user, workspace = row

    membership = (
        await db.execute(
            select(WorkspaceMembershipORM).where(
                WorkspaceMembershipORM.workspace_id == workspace.id,
                WorkspaceMembershipORM.user_id == user.id,
            )
        )
    ).scalar_one_or_none()
    if membership is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session",
        )

    # Throttle sliding-expiration DB writes to at most once every 15 minutes.
    if (now - session_row.last_seen_at) > _LAST_SEEN_REFRESH_INTERVAL:
        sliding_target = now + timedelta(hours=settings.auth_session_idle_hours)
        session_row.last_seen_at = now
        session_row.expires_at = min(sliding_target, session_row.absolute_expires_at)
        await db.commit()

    entitlements = resolve_entitlements(
        workspace.plan_tier,
        workspace.entitlement_overrides,
    )
    return WorkspaceContext(
        user=user,
        workspace=workspace,
        membership=membership,
        session=session_row,
        workspace_id=workspace.id,
        user_id=user.id,
        role=membership.role,
        entitlements=entitlements,
    )


def require_role(*allowed_roles: str) -> Callable[..., WorkspaceContext]:
    allowed = frozenset(allowed_roles)

    async def _dependency(
        ctx: WorkspaceContext = Depends(get_workspace_context),
    ) -> WorkspaceContext:
        if ctx.user.is_superadmin or ctx.role in allowed:
            return ctx
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient workspace role permissions",
        )

    return _dependency


def require_entitlement(feature_key: str) -> Callable[..., WorkspaceContext]:
    async def _dependency(
        ctx: WorkspaceContext = Depends(get_workspace_context),
    ) -> WorkspaceContext:
        if bool(ctx.entitlements.get(feature_key)):
            return ctx
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Feature '{feature_key}' is not enabled for this workspace plan",
        )

    return _dependency
