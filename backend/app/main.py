from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from sqlalchemy import text

from app.config import settings
from app.database import AsyncSessionLocal, engine
from app.routers import (
    agents,
    auth,
    channels_whatsapp,
    chat,
    conversations,
    health,
    knowledge,
    models,
    skills,
    webhooks_waha,
    widget,
    workspaces,
)
from app.seed import seed_database
from app.services.auth_service import get_workspace_context


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    async with engine.begin() as conn:
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector;"))

    async with AsyncSessionLocal() as session:
        await seed_database(session)

    yield
    await engine.dispose()


app = FastAPI(
    title="Kaio API",
    version="0.1.0",
    lifespan=lifespan,
    docs_url="/docs" if settings.docs_enabled else None,
    redoc_url="/redoc" if settings.docs_enabled else None,
    openapi_url="/openapi.json" if settings.docs_enabled else None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Requested-With"],
)


@app.middleware("http")
async def public_widget_cors_middleware(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/widget") or path == "/widget.js":
        if request.method == "OPTIONS":
            return Response(
                status_code=204,
                headers={
                    "Access-Control-Allow-Origin": "*",
                    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
                    "Access-Control-Allow-Headers": "Content-Type, Authorization",
                    "Access-Control-Max-Age": "86400",
                },
            )
        response = await call_next(request)
        response.headers["Access-Control-Allow-Origin"] = "*"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
        return response
    return await call_next(request)


# Public trust zone: health, widget loader, public widget endpoints, and auth entry points.
app.include_router(health.router)
app.include_router(health.router, prefix="/api")
app.include_router(widget.public_router)
app.include_router(widget.api_router, prefix="/api")
app.include_router(webhooks_waha.router, prefix="/api")
app.include_router(auth.router, prefix="/api")

# Protected Studio trust zone: fail-closed session + workspace membership + CSRF enforcement.
_studio_dependencies = [Depends(get_workspace_context)]
app.include_router(workspaces.router, prefix="/api", dependencies=_studio_dependencies)
app.include_router(agents.router, prefix="/api", dependencies=_studio_dependencies)
app.include_router(knowledge.router, prefix="/api", dependencies=_studio_dependencies)
app.include_router(skills.router, prefix="/api", dependencies=_studio_dependencies)
app.include_router(models.router, prefix="/api", dependencies=_studio_dependencies)
app.include_router(conversations.router, prefix="/api", dependencies=_studio_dependencies)
app.include_router(chat.router, prefix="/api", dependencies=_studio_dependencies)
app.include_router(
    channels_whatsapp.router, prefix="/api", dependencies=_studio_dependencies
)
