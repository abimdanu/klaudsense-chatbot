import argparse
import asyncio
from datetime import datetime, timezone
import getpass
import sys
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import AsyncSessionLocal, engine
from app.models import UserORM, WorkspaceMembershipORM, WorkspaceORM
from app.services.auth_service import hash_password, normalize_email

VALID_ROLES = ("owner", "admin", "editor", "viewer")


async def _provision_in_session(
    db: AsyncSession,
    *,
    normalized_email: str,
    password: str,
    full_name: str,
    is_superadmin: bool,
    workspace_id: str | None,
    workspace_slug: str | None,
    role: str,
) -> tuple[UserORM, WorkspaceORM, WorkspaceMembershipORM, bool]:
    workspace: WorkspaceORM | None = None
    if workspace_id:
        workspace = await db.get(WorkspaceORM, workspace_id)
    elif workspace_slug:
        workspace = (
            await db.execute(
                select(WorkspaceORM).where(WorkspaceORM.slug == workspace_slug.strip())
            )
        ).scalar_one_or_none()
    else:
        workspace = await db.get(WorkspaceORM, settings.default_workspace_id)
        if workspace is None:
            now = datetime.now(timezone.utc)
            workspace = WorkspaceORM(
                id=settings.default_workspace_id,
                name="Klaudsense Default Workspace",
                slug="default",
                plan_tier="internal",
                entitlement_overrides={},
                created_at=now,
                updated_at=now,
            )
            db.add(workspace)
            await db.flush()

    if workspace is None:
        target = workspace_id or workspace_slug or settings.default_workspace_id
        raise ValueError(f"Workspace '{target}' does not exist.")

    user = (
        await db.execute(select(UserORM).where(UserORM.email == normalized_email))
    ).scalar_one_or_none()
    created = user is None
    password_hash = hash_password(password)
    now = datetime.now(timezone.utc)

    if user is None:
        user = UserORM(
            id=f"usr_{uuid4().hex[:12]}",
            email=normalized_email,
            password_hash=password_hash,
            full_name=full_name.strip(),
            is_active=True,
            is_superadmin=is_superadmin,
            created_at=now,
        )
        db.add(user)
        await db.flush()
    else:
        user.password_hash = password_hash
        if full_name.strip():
            user.full_name = full_name.strip()
        user.is_active = True
        if is_superadmin:
            user.is_superadmin = True

    membership = (
        await db.execute(
            select(WorkspaceMembershipORM).where(
                WorkspaceMembershipORM.workspace_id == workspace.id,
                WorkspaceMembershipORM.user_id == user.id,
            )
        )
    ).scalar_one_or_none()
    if membership is None:
        membership = WorkspaceMembershipORM(
            id=f"wm_{uuid4().hex[:12]}",
            workspace_id=workspace.id,
            user_id=user.id,
            role=role,
            created_at=now,
        )
        db.add(membership)
    else:
        membership.role = role

    await db.commit()
    await db.refresh(user)
    await db.refresh(workspace)
    await db.refresh(membership)
    return user, workspace, membership, created


async def provision_admin_user(
    *,
    email: str,
    password: str,
    full_name: str,
    is_superadmin: bool = False,
    workspace_id: str | None = None,
    workspace_slug: str | None = None,
    role: str = "owner",
    db: AsyncSession | None = None,
) -> tuple[UserORM, WorkspaceORM, WorkspaceMembershipORM, bool]:
    normalized_email = normalize_email(email)
    if not normalized_email or "@" not in normalized_email:
        raise ValueError("A valid email address is required.")
    if len(password) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    if role not in VALID_ROLES:
        raise ValueError(f"Role must be one of: {', '.join(VALID_ROLES)}")

    if db is not None:
        return await _provision_in_session(
            db,
            normalized_email=normalized_email,
            password=password,
            full_name=full_name,
            is_superadmin=is_superadmin,
            workspace_id=workspace_id,
            workspace_slug=workspace_slug,
            role=role,
        )

    async with AsyncSessionLocal() as session:
        return await _provision_in_session(
            session,
            normalized_email=normalized_email,
            password=password,
            full_name=full_name,
            is_superadmin=is_superadmin,
            workspace_id=workspace_id,
            workspace_slug=workspace_slug,
            role=role,
        )


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m app.cli",
        description="Kaio Studio backend administration CLI",
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    create_admin = subparsers.add_parser(
        "create-admin",
        help="Create or update a Studio user and assign workspace membership.",
    )
    create_admin.add_argument("--email", required=True, help="User email address")
    create_admin.add_argument(
        "--password",
        default=None,
        help="User password (prompts securely if omitted)",
    )
    create_admin.add_argument(
        "--full-name",
        default="",
        help="User display name",
    )
    create_admin.add_argument(
        "--superadmin",
        action="store_true",
        help="Grant platform superadmin flag",
    )
    create_admin.add_argument(
        "--workspace-id",
        default=None,
        help=f"Target workspace ID (defaults to {settings.default_workspace_id})",
    )
    create_admin.add_argument(
        "--workspace-slug",
        default=None,
        help="Target workspace slug (alternative to --workspace-id)",
    )
    create_admin.add_argument(
        "--role",
        default="owner",
        choices=VALID_ROLES,
        help="Workspace membership role (default: owner)",
    )
    return parser


async def _run_cli(argv: list[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)

    if args.command == "create-admin":
        password = args.password
        if not password:
            password = getpass.getpass("Password: ")
            confirm = getpass.getpass("Confirm password: ")
            if password != confirm:
                print("Error: passwords do not match.", file=sys.stderr)
                return 1
        try:
            user, workspace, membership, created = await provision_admin_user(
                email=args.email,
                password=password,
                full_name=args.full_name,
                is_superadmin=args.superadmin,
                workspace_id=args.workspace_id,
                workspace_slug=args.workspace_slug,
                role=args.role,
            )
        except ValueError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1
        finally:
            await engine.dispose()

        action = "Created" if created else "Updated"
        print(
            f"{action} user {user.email} (id={user.id}, superadmin={user.is_superadmin}) "
            f"in workspace {workspace.id} ({workspace.slug}) with role={membership.role}"
        )
        return 0

    return 1


def main() -> None:
    raise SystemExit(asyncio.run(_run_cli()))


if __name__ == "__main__":
    main()
