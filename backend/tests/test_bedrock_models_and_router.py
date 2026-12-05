from unittest.mock import MagicMock
from uuid import uuid4

from botocore.exceptions import BotoCoreError, ClientError
import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, settings
from app.services import llm_router


@pytest.mark.asyncio
async def test_models_endpoint_reports_nova2_lite_and_dynamic_bedrock_status(
    client: httpx.AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "aws_access_key_id", None)
    monkeypatch.setattr(settings, "aws_secret_access_key", None)
    monkeypatch.setattr(settings, "aws_bearer_token_bedrock", None)

    resp_unconfigured = await client.get("/api/models")
    assert resp_unconfigured.status_code == 200
    models = {m["id"]: m for m in resp_unconfigured.json()}
    assert "bedrock/global.amazon.nova-2-lite-v1:0" in models
    nova = models["bedrock/global.amazon.nova-2-lite-v1:0"]
    assert nova["display_name"] == "Amazon Nova 2 Lite"
    assert nova["provider"] == "bedrock"
    assert nova["is_active"] is True
    assert nova["status"] == "unconfigured"

    monkeypatch.setattr(settings, "aws_bearer_token_bedrock", "bedrock-bearer-test-token")
    resp_bearer = await client.get("/api/models")
    assert resp_bearer.status_code == 200
    bearer_nova = {m["id"]: m for m in resp_bearer.json()}[
        "bedrock/global.amazon.nova-2-lite-v1:0"
    ]
    assert bearer_nova["status"] == "connected"

    monkeypatch.setattr(settings, "aws_bearer_token_bedrock", None)
    monkeypatch.setattr(settings, "aws_access_key_id", "AKIAEXAMPLE12345")
    monkeypatch.setattr(settings, "aws_secret_access_key", "secret-example-key")
    resp_iam = await client.get("/api/models")
    assert resp_iam.status_code == 200
    iam_nova = {m["id"]: m for m in resp_iam.json()}[
        "bedrock/global.amazon.nova-2-lite-v1:0"
    ]
    assert iam_nova["status"] == "connected"


def test_settings_default_aws_region_is_jakarta() -> None:
    fresh = Settings(_env_file=None)  # type: ignore[call-arg]
    assert fresh.aws_region == "ap-southeast-3"
    assert fresh.has_bedrock_credentials is False


@pytest.mark.asyncio
async def test_call_bedrock_formats_converse_payload_and_strips_prefix(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured_client_kwargs: dict = {}
    captured_converse_kwargs: dict = {}

    class FakeBedrockClient:
        def converse(self, **kwargs):
            captured_converse_kwargs.update(kwargs)
            return {
                "output": {
                    "message": {
                        "role": "assistant",
                        "content": [{"text": "Jakarta Nova reply"}],
                    }
                }
            }

    def fake_boto3_client(service_name: str, **kwargs):
        assert service_name == "bedrock-runtime"
        captured_client_kwargs.update(kwargs)
        return FakeBedrockClient()

    monkeypatch.setattr(llm_router.boto3, "client", fake_boto3_client)
    monkeypatch.setattr(settings, "aws_region", "ap-southeast-3")
    monkeypatch.setattr(settings, "aws_access_key_id", "AKIAEXAMPLE12345")
    monkeypatch.setattr(settings, "aws_secret_access_key", "secret-example-key")

    reply = await llm_router._call_bedrock(
        model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="You are concise.",
        messages=[{"role": "user", "content": "Hello"}],
        temperature=0.2,
    )
    assert reply == "Jakarta Nova reply"
    assert captured_client_kwargs == {
        "region_name": "ap-southeast-3",
        "aws_access_key_id": "AKIAEXAMPLE12345",
        "aws_secret_access_key": "secret-example-key",
    }
    assert captured_converse_kwargs["modelId"] == "global.amazon.nova-2-lite-v1:0"
    assert captured_converse_kwargs["system"] == [{"text": "You are concise."}]
    assert captured_converse_kwargs["messages"] == [
        {"role": "user", "content": [{"text": "Hello"}]}
    ]
    assert captured_converse_kwargs["inferenceConfig"] == {
        "temperature": 0.2,
        "maxTokens": 2048,
    }

    captured_converse_kwargs.clear()
    await llm_router._call_bedrock(
        model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="   ",
        messages=[{"role": "user", "content": "No system"}],
        temperature=0.5,
    )
    assert "system" not in captured_converse_kwargs


@pytest.mark.asyncio
async def test_call_bedrock_raises_descriptive_errors_and_routes_fallback(
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_client = MagicMock()
    fake_client.converse.side_effect = ClientError(
        error_response={
            "Error": {
                "Code": "AccessDeniedException",
                "Message": "User is not authorized to invoke Nova 2 Lite",
            }
        },
        operation_name="Converse",
    )
    monkeypatch.setattr(llm_router.boto3, "client", lambda *_a, **_kw: fake_client)
    monkeypatch.setattr(settings, "aws_region", "ap-southeast-3")
    monkeypatch.setattr(settings, "aws_access_key_id", "AKIAEXAMPLE12345")
    monkeypatch.setattr(settings, "aws_secret_access_key", "secret-example-key")
    monkeypatch.setattr(settings, "gemini_api_key", "")
    monkeypatch.setattr(settings, "openai_api_key", "")

    with pytest.raises(llm_router.LLMProviderError, match="AccessDeniedException"):
        await llm_router._call_bedrock(
            model_id="bedrock/global.amazon.nova-2-lite-v1:0",
            system_prompt="Sys",
            messages=[{"role": "user", "content": "Hi"}],
            temperature=0.5,
        )

    # Configured Bedrock error with no working fallback must raise instead of returning mock text.
    with pytest.raises(llm_router.LLMProviderError, match="AccessDeniedException"):
        await llm_router.generate_chat_completion(
            model_id="bedrock/global.amazon.nova-2-lite-v1:0",
            fallback_model_id=None,
            system_prompt="Sys",
            messages=[{"role": "user", "content": "Hi"}],
            temperature=0.5,
            db=db_session,
        )

    # Fallback model succeeds if primary Bedrock fails with ClientError.
    async def fake_openai(clean_id, system_prompt, messages, temperature, max_tokens):
        return f"fallback:{clean_id}"

    monkeypatch.setattr(llm_router, "_call_openai", fake_openai)
    monkeypatch.setattr(
        llm_router,
        "_get_model_status_map",
        lambda candidates, db: _async_const({c: True for c in candidates}),
    )

    reply, used_model = await llm_router.generate_chat_completion(
        model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        fallback_model_id="openai/gpt-4o-mini",
        system_prompt="Sys",
        messages=[{"role": "user", "content": "Hi"}],
        temperature=0.5,
        db=db_session,
    )
    assert reply == "fallback:gpt-4o-mini"
    assert used_model == "openai/gpt-4o-mini"

    # BotoCoreError also raises descriptive LLMProviderError.
    fake_client.converse.side_effect = BotoCoreError()
    with pytest.raises(llm_router.LLMProviderError, match="Bedrock SDK error"):
        await llm_router._call_bedrock(
            model_id="bedrock/global.amazon.nova-2-lite-v1:0",
            system_prompt="",
            messages=[{"role": "user", "content": "Hi"}],
            temperature=0.5,
        )


async def _async_const(value):
    return value


@pytest.mark.asyncio
async def test_create_agent_defaults_to_active_nova2_lite_and_avoids_name_collision(
    client: httpx.AsyncClient,
) -> None:
    first_resp = await client.post("/api/agents", json={})
    assert first_resp.status_code == 201, first_resp.text
    first_agent = first_resp.json()
    assert first_agent["default_model_id"] == "bedrock/global.amazon.nova-2-lite-v1:0"
    assert first_agent["name"].startswith("Untitled Agent")

    second_resp = await client.post("/api/agents", json={})
    assert second_resp.status_code == 201, second_resp.text
    second_agent = second_resp.json()
    assert second_agent["default_model_id"] == "bedrock/global.amazon.nova-2-lite-v1:0"
    assert second_agent["name"] != first_agent["name"]
    assert second_agent["name"].startswith("Untitled Agent")


@pytest.mark.asyncio
async def test_patch_agent_renames_validates_and_rejects_duplicate_names(
    client: httpx.AsyncClient,
) -> None:
    suffix = uuid4().hex[:6]
    target_name = f"Kaio Solutions Specialist {suffix}"
    agent_a = (await client.post("/api/agents", json={})).json()
    agent_b = (await client.post("/api/agents", json={})).json()

    # Valid PATCH rename trims whitespace and persists
    rename_resp = await client.patch(
        f"/api/agents/{agent_a['id']}",
        json={"name": f"  {target_name}  "},
    )
    assert rename_resp.status_code == 200, rename_resp.text
    assert rename_resp.json()["name"] == target_name

    get_resp = await client.get(f"/api/agents/{agent_a['id']}")
    assert get_resp.status_code == 200
    assert get_resp.json()["name"] == target_name

    # Blank / whitespace-only rename returns 422
    empty_resp = await client.patch(
        f"/api/agents/{agent_a['id']}",
        json={"name": "   "},
    )
    assert empty_resp.status_code == 422

    # Duplicate rename (case-insensitive) returns 409 with clear detail
    dup_resp = await client.patch(
        f"/api/agents/{agent_b['id']}",
        json={"name": target_name.lower()},
    )
    assert dup_resp.status_code == 409
    assert dup_resp.json()["detail"] == "An agent with this name already exists"


@pytest.mark.asyncio
async def test_chat_response_and_history_include_created_at_timestamp(
    client: httpx.AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "aws_access_key_id", None)
    monkeypatch.setattr(settings, "aws_secret_access_key", None)
    monkeypatch.setattr(settings, "aws_bearer_token_bedrock", None)
    monkeypatch.setattr(settings, "gemini_api_key", "")
    monkeypatch.setattr(settings, "openai_api_key", "")

    agent = (await client.post("/api/agents", json={})).json()

    sandbox_resp = await client.post(
        "/api/chat",
        json={
            "agent_id": agent["id"],
            "session_id": "sandbox_ts_check",
            "message": "Hello sandbox",
            "is_sandbox": True,
        },
    )
    assert sandbox_resp.status_code == 200, sandbox_resp.text
    sandbox_data = sandbox_resp.json()
    assert sandbox_data["created_at"]

    web_resp = await client.post(
        "/api/chat",
        json={
            "agent_id": agent["id"],
            "session_id": "web_ts_check",
            "message": "Hello widget",
            "is_sandbox": False,
        },
    )
    assert web_resp.status_code == 200, web_resp.text
    assert web_resp.json()["created_at"]

    convs = (await client.get("/api/conversations")).json()
    matching = [c for c in convs if c["session_id"] == "web_ts_check"]
    assert len(matching) == 1
    msgs = (await client.get(f"/api/conversations/{matching[0]['id']}/messages")).json()
    assert len(msgs) == 2
    assert all(msg["created_at"] for msg in msgs)
