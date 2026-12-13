from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import WorkspaceMembershipORM, WorkspaceORM
from app.schemas import (
    AuthSessionOut,
    AuthUserOut,
    WorkspaceMembershipItemOut,
    WorkspaceOut,
    WorkspaceSwitchIn,
)
from app.services.auth_service import WorkspaceContext, get_workspace_context
from app.services.entitlements import resolve_entitlements

router = APIRouter(prefix="/workspaces", tags=["workspaces"])


@router.get("", response_model=list[WorkspaceMembershipItemOut])
async def list_user_workspaces(
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> list[WorkspaceMembershipItemOut]:
    rows = (
        await db.execute(
            select(WorkspaceMembershipORM, WorkspaceORM)
            .join(WorkspaceORM, WorkspaceORM.id == WorkspaceMembershipORM.workspace_id)
            .where(WorkspaceMembershipORM.user_id == ctx.user.id)
            .order_by(WorkspaceORM.name.asc())
        )
    ).all()
    return [
        WorkspaceMembershipItemOut(
            workspace=WorkspaceOut.model_validate(workspace),
            role=membership.role,  # type: ignore[arg-type]
        )
        for membership, workspace in rows
    ]


@router.get("/current", response_model=AuthSessionOut)
async def get_current_workspace(
    ctx: WorkspaceContext = Depends(get_workspace_context),
) -> AuthSessionOut:
    return AuthSessionOut(
        user=AuthUserOut.model_validate(ctx.user),
        workspace=WorkspaceOut.model_validate(ctx.workspace),
        role=ctx.role,  # type: ignore[arg-type]
        entitlements=ctx.entitlements,
    )


@router.post("/switch", response_model=AuthSessionOut)
async def switch_workspace(
    payload: WorkspaceSwitchIn,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> AuthSessionOut:
    row = (
        await db.execute(
            select(WorkspaceMembershipORM, WorkspaceORM)
            .join(WorkspaceORM, WorkspaceORM.id == WorkspaceMembershipORM.workspace_id)
            .where(
                WorkspaceMembershipORM.user_id == ctx.user.id,
                WorkspaceMembershipORM.workspace_id == payload.workspace_id,
            )
        )
    ).first()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Workspace '{payload.workspace_id}' not found",
        )

    membership, workspace = row
    ctx.session.active_workspace_id = workspace.id
    await db.commit()

    entitlements = resolve_entitlements(
        workspace.plan_tier,
        workspace.entitlement_overrides,
    )
    return AuthSessionOut(
        user=AuthUserOut.model_validate(ctx.user),
        workspace=WorkspaceOut.model_validate(workspace),
        role=membership.role,  # type: ignore[arg-type]
        entitlements=entitlements,
    )
