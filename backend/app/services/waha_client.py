from typing import Any
from urllib.parse import quote

import httpx

from app.config import settings

VALID_WAHA_STATUSES = frozenset(
    {"STOPPED", "STARTING", "SCAN_QR_CODE", "WORKING", "FAILED"}
)


class WahaClientError(Exception):
    def __init__(self, message: str, status_code: int | None = None) -> None:
        super().__init__(message)
        self.status_code = status_code


def normalize_waha_status(raw_status: str | None) -> str:
    if not raw_status:
        return "STOPPED"
    normalized = str(raw_status).strip().upper()
    if normalized in VALID_WAHA_STATUSES:
        return normalized
    return "FAILED"


def extract_waha_identity(session_payload: dict[str, Any] | None) -> tuple[str | None, str | None]:
    if not isinstance(session_payload, dict):
        return None, None
    me = session_payload.get("me")
    if not isinstance(me, dict):
        return None, None

    raw_id = me.get("id")
    phone_number: str | None = None
    if isinstance(raw_id, str) and raw_id.strip():
        cleaned = raw_id.strip().split("@", 1)[0].split(":", 1)[0].strip()
        phone_number = cleaned[:64] or None

    raw_name = me.get("pushName")
    push_name = raw_name.strip()[:255] if isinstance(raw_name, str) and raw_name.strip() else None
    return phone_number, push_name


class WahaClient:
    def __init__(
        self,
        *,
        base_url: str | None = None,
        api_key: str | None = None,
        timeout: float = 10.0,
    ) -> None:
        self._base_url_override = base_url
        self._api_key_override = api_key
        self._timeout = timeout

    @property
    def _base_url(self) -> str:
        raw = self._base_url_override if self._base_url_override is not None else settings.waha_base_url
        return raw.rstrip("/")

    @property
    def _headers(self) -> dict[str, str]:
        api_key = self._api_key_override if self._api_key_override is not None else settings.waha_api_key
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["X-Api-Key"] = api_key
        return headers

    async def _request(
        self,
        method: str,
        path: str,
        *,
        json: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
        allow_statuses: set[int] | None = None,
    ) -> httpx.Response:
        merged_headers = {**self._headers, **(headers or {})}
        url = f"{self._base_url}{path}"
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                response = await client.request(
                    method,
                    url,
                    json=json,
                    headers=merged_headers,
                )
        except httpx.HTTPError as exc:
            raise WahaClientError(f"WAHA request failed: {exc}") from exc

        if allow_statuses and response.status_code in allow_statuses:
            return response

        if response.status_code >= 400:
            detail = response.text.strip()[:300]
            raise WahaClientError(
                f"WAHA returned HTTP {response.status_code}: {detail or response.reason_phrase}",
                status_code=response.status_code,
            )
        return response

    async def get_session(self, session_name: str) -> dict[str, Any] | None:
        response = await self._request(
            "GET",
            f"/api/sessions/{session_name}",
            allow_statuses={404},
        )
        if response.status_code == 404:
            return None
        return response.json()

    async def start_session(
        self,
        session_name: str,
        webhook_url: str,
        webhook_secret: str,
    ) -> dict[str, Any]:
        config = {
            "webhooks": [
                {
                    "url": webhook_url,
                    "events": ["message", "session.status"],
                    "hmac": {"key": webhook_secret},
                }
            ]
        }
        existing = await self.get_session(session_name)
        if existing is None:
            response = await self._request(
                "POST",
                "/api/sessions",
                json={"name": session_name, "start": True, "config": config},
            )
            return response.json()

        await self._request(
            "PUT",
            f"/api/sessions/{session_name}",
            json={"name": session_name, "config": config},
        )
        start_response = await self._request(
            "POST",
            f"/api/sessions/{session_name}/start",
            allow_statuses={422},
        )
        if start_response.status_code == 422:
            # WAHA returns 422 when start is called on an already-running session.
            current = await self.get_session(session_name)
            if current is not None:
                return current
            raise WahaClientError(
                f"WAHA rejected start for session '{session_name}': {start_response.text[:200]}",
                status_code=422,
            )
        return start_response.json()

    async def logout_and_stop_session(self, session_name: str) -> None:
        try:
            await self._request(
                "POST",
                f"/api/sessions/{session_name}/logout",
                allow_statuses={404},
            )
        except WahaClientError:
            pass
        await self._request(
            "POST",
            f"/api/sessions/{session_name}/stop",
            allow_statuses={404},
        )

    async def get_qr_base64(self, session_name: str) -> tuple[str, str] | None:
        response = await self._request(
            "GET",
            f"/api/{session_name}/auth/qr",
            headers={"Accept": "application/json"},
            allow_statuses={404, 422},
        )
        if response.status_code in {404, 422}:
            return None
        payload = response.json()
        if not isinstance(payload, dict):
            return None
        mimetype = payload.get("mimetype")
        data = payload.get("data")
        if isinstance(mimetype, str) and isinstance(data, str) and data:
            return mimetype, data
        return None

    async def resolve_lid_to_phone(self, session_name: str, lid: str) -> str | None:
        encoded_lid = quote(lid.strip(), safe="")
        response = await self._request(
            "GET",
            f"/api/{session_name}/lids/{encoded_lid}",
            allow_statuses={404},
        )
        if response.status_code == 404:
            return None
        payload = response.json()
        if not isinstance(payload, dict):
            return None
        raw_pn = payload.get("pn")
        if not isinstance(raw_pn, str) or not raw_pn.strip():
            return None
        digits = raw_pn.strip().split("@", 1)[0].split(":", 1)[0].strip()
        return f"+{digits}" if digits.isdigit() else None

    async def send_seen(self, session_name: str, chat_id: str) -> None:
        await self._request(
            "POST",
            "/api/sendSeen",
            json={"session": session_name, "chatId": chat_id},
        )

    async def start_typing(self, session_name: str, chat_id: str) -> None:
        await self._request(
            "POST",
            "/api/startTyping",
            json={"session": session_name, "chatId": chat_id},
        )

    async def stop_typing(self, session_name: str, chat_id: str) -> None:
        await self._request(
            "POST",
            "/api/stopTyping",
            json={"session": session_name, "chatId": chat_id},
        )

    async def send_text(self, session_name: str, chat_id: str, text: str) -> dict[str, Any]:
        response = await self._request(
            "POST",
            "/api/sendText",
            json={"session": session_name, "chatId": chat_id, "text": text},
        )
        return response.json()


waha_client = WahaClient()
