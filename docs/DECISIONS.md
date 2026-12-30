# Architecture Decision Records (Kaio)

Locked design decisions and rationale. Update this file when a decision is deliberately superseded; do not silently reverse these choices.

---

## 1. Single-Tenant Deployment, Retain `workspaces` Schema

- **Decision:** Deploy one dedicated Kaio instance per B2B client. Do not build multi-tenant UI (no workspace switcher, no superadmin tenant panel). Keep `workspaces`, `workspace_memberships`, `plan_tier`, and `entitlement_overrides` intact in PostgreSQL.
- **Rationale:** Per-client deployments isolate data and allow domain-specific customization without cross-tenant risk. Keeping `entitlement_overrides` (JSONB) lets us toggle features per client (such as gating `channels_whatsapp`) via configuration instead of deleting code or maintaining forks.

## 2. Two Trust Zones and Session Auth (`0011_auth_and_workspaces`)

- **Decision:** Split traffic across two trust zones:
  - **Studio (`studio.klaudsense.co.id`, same-origin Nginx proxy for Studio UI + `/api/*`):** Fail-closed PostgreSQL opaque sessions (`user_sessions`, SHA-256 `token_hash`), Argon2id password hashing via `pwdlib`, host-locked cookies with no `Domain` attribute (`__Host-kaio_session` when `auth_cookie_secure=True` in production; `kaio_session` locally), `Origin` (or `Referer` fallback) plus `X-Requested-With: XMLHttpRequest` CSRF checks on unsafe HTTP methods (`POST`, `PUT`, `PATCH`, `DELETE`), and workspace-scoped (BOLA-safe) queries via `get_workspace_context`. Sliding session writes are throttled to 15 minutes; failed logins are rate-limited (5 attempts / 300s).
  - **Public (`klaudsense.co.id` and webhook/health paths):** Exposes only `/widget.js` and `/api/widget/*` (no login, domain-restricted via `widget_allowed_domains`, rate-limited 30 req/60s per IP, permissive CORS scoped strictly to widget paths), plus `/health`, `/api/health`, and HMAC-verified `/api/webhooks/waha`. Auth entry points (`/api/auth/*`) stay outside the protected dependency group and enforce their own checks.
- **Rationale:** Opaque DB-backed sessions support immediate revocation and avoid JWT secret/staleness pitfalls. Host-locked `__Host-` cookies plus explicit origin and custom-header checks stop CSRF without breaking same-origin Studio traffic. Isolating widget endpoints prevents exposing Studio APIs on public marketing domains.

## 3. WhatsApp Channel via WAHA (`0012_whatsapp_waha`)

- **Decision:**
  - Run WAHA in Docker with the lightweight `GOWS` engine (`devlikeapro/waha:gows`), bound to loopback/private network only (`127.0.0.1:3000:3000`). Keep `WAHA_DASHBOARD_ENABLED="false"`, `WHATSAPP_SWAGGER_ENABLED="false"`, and `WAHA_PRINT_QR="false"`. Never expose WAHA publicly.
  - Ship MVP with one WhatsApp number per deployment (`session_name="default"` on WAHA Core). Keep `whatsapp_channels` keyed uniquely on `(workspace_id, session_name)` so upgrading to multi-number WAHA Plus requires no schema rewrite.
  - Keep MVP text-only: media-only messages (or empty text) return the static `whatsapp_unsupported_media_reply` without calling the LLM.
  - Inbound webhooks (`/api/webhooks/waha`) verify `X-Webhook-Hmac` over the raw request body using constant-time `hmac.compare_digest` (`sha512` default; `sha256` allowed). Deduplicate durably in `whatsapp_processed_messages` (PK `external_message_id`). Ignore `fromMe`, groups (`@g.us`), `status@broadcast`, and newsletters (`@newsletter`).
  - Run message handling in FastAPI `BackgroundTasks` using a fresh `AsyncSessionLocal()` inside the task (never reusing the request-scoped DB session).
  - Resolve GOWS `@lid` senders to real phone numbers by checking `_data.Info.SenderAlt` first, then falling back to `GET /api/{session}/lids/{lid}`.
  - Format outbound Markdown into WhatsApp syntax (`format_markdown_for_whatsapp`: links, unwrapped URL/email asterisks, headings, `*bold*`, `~strikethrough~`).
  - Run human-like presence (`sendSeen`, `startTyping`, minimum typing duration, `stopTyping`) concurrently with LLM generation.
- **Rationale:** `GOWS` avoids headless-browser memory overhead. Raw-body HMAC plus durable DB deduplication prevent spoofing and duplicate replies on webhook retries. Fresh background DB sessions prevent closed-session crashes after the webhook returns `200`.

## 4. Auto-Lead Capture Separation of Concerns (`chat_service.py` vs. Skills)

- **Decision:**
  - `backend/app/services/chat_service.py` injects only technical `<kaio_lead>{...}</kaio_lead>` output/stripping/upsert plumbing when `agents.behaviors.auto_capture_leads` is enabled, plus the optional `escalation_contact_url` reference URL.
  - Leads upsert per `(agent_id, session_id)` in `widget_leads`. Placeholder values (e.g., `"belum diketahui"`, `"belum diberikan"`, `"unknown"`, `"n/a"`, `"none"`, `"null"`, `"-"`) are filtered out before persistence.
  - All conversational tone, sales phrasing, qualification questions, and escalation scripts live strictly in each Agent's **System Prompt / Active Skills** configured in AI Studio, never hardcoded in `chat_service.py`.
- **Rationale:** Hardcoding sales wording in backend code breaks per-client customization and fights prompt edits made by admins. Keeping `chat_service.py` strictly technical lets teams iterate on tone and scripts in Studio without code deploys.

## 5. AWS Bedrock Reliability (`llm_router.py`)

- **Decision:**
  - Default `max_tokens = 4096`. On empty completion with `stopReason == "max_tokens"`, retry once with `maxTokens` doubled up to `8192` (covers reasoning models such as `global.amazon.ergo-1.0` that spend tokens on reasoning before emitting visible text).
  - Retry transient Bedrock errors (`ThrottlingException`, `TooManyRequestsException`, `ServiceUnavailableException`, `InternalServerException`, `ModelNotReadyException`) with backoff delays (`1.2s`, `2.5s`) before failing over to `fallback_model_id`.
  - If Bedrock rejects `temperature` with `ValidationException`, strip `temperature` and retry once.
  - Production agents should always configure a `fallback_model_id` (e.g., `bedrock/global.amazon.nova-2-lite-v1:0`).
- **Rationale:** Bedrock cross-region models experience occasional throttling and reasoning-token exhaustion. Retrying transient errors and bumping `maxTokens` before fallback prevents unnecessary errors and keeps latency bounded.

## 6. Skills Injection Strategy (V1 vs. V2)

- **Decision:** In V1, append every enabled skill (`## Active Skill: <name>`) directly into the agent system prompt in `build_agent_system_prompt()`. Defer on-demand `load_skill` tool calling to V2.
- **Rationale:** For 1 to 3 concise skills per agent, direct prompt injection is simpler, deterministic, and avoids an extra model round trip and tool-calling variance across Bedrock/Gemini/OpenAI models. Revisit for V2 when agents carry larger skill libraries.

## 7. UI Safety and Visual Standards

- **Decision:**
  - Route every destructive action (deletes and WhatsApp disconnect) through `DeleteConfirmModal` (`frontend/src/components/ui/DeleteConfirmModal.tsx`) with AWS-style type-to-confirm (`confirmKeyword = "confirm"` by default). Never use `window.confirm()`.
  - Render LLM vendor/provider logos from local SVG assets under `frontend/public/vendors/` via `ModelProviderIcon` (`frontend/src/components/ui/ModelProviderIcon.tsx`). Never hand-draw brand SVG paths or hotlink external CDNs.
- **Rationale:** Type-to-confirm prevents accidental deletes in high-density admin consoles. Local SVG assets guarantee consistent rendering, zero external runtime dependencies, and accurate brand marks.
