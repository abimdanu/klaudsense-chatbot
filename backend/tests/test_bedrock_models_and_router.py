from unittest.mock import MagicMock
from uuid import uuid4

from botocore.exceptions import BotoCoreError, ClientError, ReadTimeoutError
import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, settings
from app.models import AgentORM, ModelConfigORM
from app.services import bedrock_discovery, llm_router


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
    boto_config = captured_client_kwargs.pop("config")
    assert boto_config.connect_timeout == 5
    assert boto_config.read_timeout == 18
    assert boto_config.retries == {"total_max_attempts": 1, "mode": "standard"}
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
        "maxTokens": 4096,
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


@pytest.mark.asyncio
async def test_models_crud_active_filter_duplicate_and_ergo_routing(
    client: httpx.AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    suffix = uuid4().hex[:6]
    custom_raw_id = f"qwen.qwen3-test-{suffix}:0"
    created_model_id: str | None = None
    agent_id: str | None = None

    try:
        # Verify Nova 2 Lite metadata and create Amazon Ergo 1.0 if not currently present
        list_all = await client.get("/api/models")
        assert list_all.status_code == 200
        by_id = {m["id"]: m for m in list_all.json()}
        assert by_id["bedrock/global.amazon.nova-2-lite-v1:0"]["supports_vision"] is True

        ergo_id = "bedrock/global.amazon.ergo-1.0"
        if ergo_id not in by_id:
            ergo_create = await client.post(
                "/api/models",
                json={
                    "name": "Amazon Ergo 1.0",
                    "model_id": "global.amazon.ergo-1.0",
                    "provider": "Amazon",
                    "supports_vision": False,
                    "is_active": True,
                },
            )
            assert ergo_create.status_code == 201, ergo_create.text
            ergo = ergo_create.json()
        else:
            ergo = by_id[ergo_id]
        assert "Ergo 1.0" in ergo["display_name"]
        assert ergo["model_id"] == "global.amazon.ergo-1.0"
        assert ergo["vendor"] == "Amazon"
        assert ergo["supports_vision"] is False
        assert ergo["supports_temperature"] is False
        assert ergo["is_active"] is True

        # POST /api/models creates custom model
        create_resp = await client.post(
            "/api/models",
            json={
                "name": f"Qwen Test {suffix}",
                "model_id": custom_raw_id,
                "provider": "Qwen",
                "supports_vision": False,
                "is_active": True,
            },
        )
        assert create_resp.status_code == 201, create_resp.text
        created = create_resp.json()
        created_model_id = created["id"]
        assert created["id"] == f"bedrock/{custom_raw_id}"
        assert created["model_id"] == custom_raw_id
        assert created["provider"] == "bedrock"
        assert created["vendor"] == "Qwen"
        assert created["is_active"] is True

        # Duplicate model_id (both raw and prefixed) returns 409 Conflict
        dup_raw = await client.post(
            "/api/models",
            json={
                "name": f"Duplicate {suffix}",
                "model_id": custom_raw_id,
                "provider": "Qwen",
            },
        )
        assert dup_raw.status_code == 409
        dup_prefixed = await client.post(
            "/api/models",
            json={
                "name": f"Duplicate Prefixed {suffix}",
                "model_id": created["id"],
                "provider": "bedrock",
            },
        )
        assert dup_prefixed.status_code == 409

        # PATCH /api/models/{id} disables is_active and filters out of ?active_only=true
        patch_resp = await client.patch(
            f"/api/models/{created_model_id}",
            json={
                "display_name": f"Qwen Updated {suffix}",
                "supports_vision": True,
                "is_active": False,
            },
        )
        assert patch_resp.status_code == 200, patch_resp.text
        assert patch_resp.json()["display_name"] == f"Qwen Updated {suffix}"
        assert patch_resp.json()["supports_vision"] is True
        assert patch_resp.json()["is_active"] is False

        active_resp = await client.get("/api/models?active_only=true")
        assert active_resp.status_code == 200
        active_ids = {m["id"] for m in active_resp.json()}
        assert created_model_id not in active_ids

        # Re-enable, assign to agent -> DELETE blocked with 400 until agent detached
        await client.patch(
            f"/api/models/{created_model_id}/toggle",
            json={"is_active": True},
        )
        agent_resp = await client.post(
            "/api/agents",
            json={
                "name": f"Ergo Test Agent {suffix}",
                "default_model_id": "global.amazon.ergo-1.0",
            },
        )
        assert agent_resp.status_code == 201, agent_resp.text
        agent = agent_resp.json()
        agent_id = agent["id"]
        assert agent["default_model_id"] == "bedrock/global.amazon.ergo-1.0"

        blocked_del = await client.delete("/api/models/bedrock/global.amazon.ergo-1.0")
        assert blocked_del.status_code == 400

        # Switching agent off custom model lets DELETE /api/models/{id} succeed
        await client.patch(
            f"/api/agents/{agent_id}",
            json={"default_model_id": custom_raw_id},
        )
        blocked_custom = await client.delete(f"/api/models/{created_model_id}")
        assert blocked_custom.status_code == 400

        await client.patch(
            f"/api/agents/{agent_id}",
            json={"default_model_id": "bedrock/global.amazon.ergo-1.0"},
        )
        ok_del = await client.delete(f"/api/models/{created_model_id}")
        assert ok_del.status_code == 204
        created_model_id = None

        # Verify Bedrock converse receives modelId='global.amazon.ergo-1.0'
        captured: dict = {}

        class FakeBedrockClient:
            def converse(self, **kwargs):
                captured.update(kwargs)
                return {
                    "output": {
                        "message": {
                            "role": "assistant",
                            "content": [{"text": "Ergo response"}],
                        }
                    }
                }

        monkeypatch.setattr(llm_router.boto3, "client", lambda *_a, **_kw: FakeBedrockClient())
        monkeypatch.setattr(settings, "aws_bearer_token_bedrock", "test-token")

        chat_resp = await client.post(
            "/api/chat",
            json={
                "agent_id": agent_id,
                "session_id": f"ergo_sess_{suffix}",
                "message": "Hello Ergo",
                "is_sandbox": True,
            },
        )
        assert chat_resp.status_code == 200, chat_resp.text
        assert chat_resp.json()["reply"] == "Ergo response"
        assert captured["modelId"] == "global.amazon.ergo-1.0"
    finally:
        if agent_id:
            await client.delete(f"/api/agents/{agent_id}")
        if created_model_id:
            await client.delete(f"/api/models/{created_model_id}")


@pytest.mark.asyncio
async def test_models_discover_merges_profiles_and_foundation_models(
    client: httpx.AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    bedrock_discovery.clear_discovery_cache()
    monkeypatch.setattr(settings, "aws_bearer_token_bedrock", "test-bedrock-token")

    class FakeBedrockControlClient:
        def __init__(self) -> None:
            self.calls = 0

        def list_inference_profiles(self, **kwargs):
            self.calls += 1
            if "nextToken" not in kwargs:
                return {
                    "inferenceProfileSummaries": [
                        {
                            "inferenceProfileId": "global.amazon.ergo-1.0",
                            "inferenceProfileName": "Amazon Ergo 1.0",
                            "status": "ACTIVE",
                            "models": [
                                {
                                    "modelArn": "arn:aws:bedrock:ap-southeast-3::foundation-model/amazon.ergo-1.0"
                                }
                            ],
                        },
                        {
                            "inferenceProfileId": "apac.amazon.nova-pro-v1:0",
                            "inferenceProfileName": "APAC Amazon Nova Pro",
                            "status": "ACTIVE",
                            "models": [
                                {
                                    "modelArn": "arn:aws:bedrock:ap-southeast-3::foundation-model/amazon.nova-pro-v1:0"
                                }
                            ],
                        },
                        {
                            "inferenceProfileId": "us.amazon.disabled-profile",
                            "inferenceProfileName": "Inactive Profile",
                            "status": "INACTIVE",
                            "models": [],
                        },
                    ],
                    "nextToken": "page-2",
                }
            return {
                "inferenceProfileSummaries": [
                    {
                        "inferenceProfileId": "global.amazon.nova-2-lite-v1:0",
                        "inferenceProfileName": "Global Amazon Nova 2 Lite",
                        "status": "ACTIVE",
                        "models": [
                            {
                                "modelArn": "arn:aws:bedrock:ap-southeast-3::foundation-model/amazon.nova-2-lite-v1:0"
                            }
                        ],
                    }
                ]
            }

        def list_foundation_models(self):
            return {
                "modelSummaries": [
                    {
                        "modelId": "amazon.ergo-1.0",
                        "modelArn": "arn:aws:bedrock:ap-southeast-3::foundation-model/amazon.ergo-1.0",
                        "modelName": "Ergo 1.0",
                        "providerName": "Amazon",
                        "inputModalities": ["TEXT"],
                        "outputModalities": ["TEXT"],
                        "inferenceTypesSupported": ["INFERENCE_PROFILE"],
                    },
                    {
                        "modelId": "amazon.nova-pro-v1:0",
                        "modelArn": "arn:aws:bedrock:ap-southeast-3::foundation-model/amazon.nova-pro-v1:0",
                        "modelName": "Nova Pro",
                        "providerName": "Amazon",
                        "inputModalities": ["TEXT", "IMAGE"],
                        "outputModalities": ["TEXT"],
                        "inferenceTypesSupported": ["INFERENCE_PROFILE", "ON_DEMAND"],
                    },
                    {
                        "modelId": "amazon.nova-2-lite-v1:0",
                        "modelArn": "arn:aws:bedrock:ap-southeast-3::foundation-model/amazon.nova-2-lite-v1:0",
                        "modelName": "Nova 2 Lite",
                        "providerName": "Amazon",
                        "inputModalities": ["TEXT", "IMAGE"],
                        "outputModalities": ["TEXT"],
                        "inferenceTypesSupported": ["INFERENCE_PROFILE"],
                    },
                    {
                        "modelId": "cohere.embed-v4:0",
                        "modelArn": "arn:aws:bedrock:ap-southeast-3::foundation-model/cohere.embed-v4:0",
                        "modelName": "Embed v4",
                        "providerName": "Cohere",
                        "inputModalities": ["TEXT", "IMAGE"],
                        "outputModalities": ["EMBEDDING"],
                        "inferenceTypesSupported": ["ON_DEMAND"],
                    },
                    {
                        "modelId": "qwen.qwen3-32b-v1:0",
                        "modelArn": "arn:aws:bedrock:ap-southeast-3::foundation-model/qwen.qwen3-32b-v1:0",
                        "modelName": "Qwen3 32B",
                        "providerName": "Qwen",
                        "inputModalities": ["TEXT"],
                        "outputModalities": ["TEXT"],
                        "inferenceTypesSupported": ["ON_DEMAND"],
                    },
                ]
            }

    fake_bedrock = FakeBedrockControlClient()
    monkeypatch.setattr(
        bedrock_discovery.boto3,
        "client",
        lambda service_name, **_kw: fake_bedrock if service_name == "bedrock" else None,
    )

    resp = await client.get("/api/models/discover")
    assert resp.status_code == 200, resp.text
    items = resp.json()
    by_id = {item["model_id"]: item for item in items}

    # Global inference profiles prioritized ahead of apac.* and inactive skipped
    assert "us.amazon.disabled-profile" not in by_id
    assert "cohere.embed-v4:0" not in by_id
    assert "amazon.nova-pro-v1:0" not in by_id

    ergo = by_id["global.amazon.ergo-1.0"]
    assert ergo["display_name"] == "Amazon Ergo 1.0"
    assert ergo["provider"] == "Amazon"
    assert ergo["supports_vision"] is False
    assert ergo["supports_temperature"] is False
    assert ergo["routing_type"] == "inference_profile"

    nova_lite = by_id["global.amazon.nova-2-lite-v1:0"]
    assert nova_lite["supports_vision"] is True
    assert nova_lite["supports_temperature"] is True
    assert nova_lite["already_registered"] is True

    nova_pro = by_id["apac.amazon.nova-pro-v1:0"]
    assert nova_pro["supports_vision"] is True
    assert nova_pro["routing_type"] == "inference_profile"
    assert nova_pro["already_registered"] is False

    qwen = by_id["qwen.qwen3-32b-v1:0"]
    assert qwen["routing_type"] == "on_demand"
    assert qwen["provider"] == "Qwen"
    assert qwen["supports_vision"] is False
    assert qwen["already_registered"] is False

    # Registering qwen updates already_registered dynamically even while catalog cache is warm
    reg_qwen = await client.post(
        "/api/models",
        json={
            "name": "Qwen3 32B",
            "model_id": "qwen.qwen3-32b-v1:0",
            "provider": "Qwen",
            "supports_vision": False,
        },
    )
    assert reg_qwen.status_code == 201, reg_qwen.text
    after_reg = {item["model_id"]: item for item in (await client.get("/api/models/discover")).json()}
    assert after_reg["qwen.qwen3-32b-v1:0"]["already_registered"] is True
    assert fake_bedrock.calls == 2
    await client.get("/api/models/discover?refresh=true")
    assert fake_bedrock.calls == 4

    # IAM AccessDenied returns clear 403 error
    bedrock_discovery.clear_discovery_cache()

    class DeniedClient:
        def list_inference_profiles(self, **_kw):
            raise ClientError(
                {"Error": {"Code": "AccessDeniedException", "Message": "Not allowed"}},
                "ListInferenceProfiles",
            )

    monkeypatch.setattr(
        bedrock_discovery.boto3,
        "client",
        lambda *_a, **_kw: DeniedClient(),
    )
    denied_resp = await client.get("/api/models/discover")
    assert denied_resp.status_code == 403
    assert "ListInferenceProfiles" in denied_resp.json()["detail"]


def test_resolve_temperature_returns_none_for_default_and_unset_custom() -> None:
    default_agent = AgentORM(
        id="ag_default_temp",
        name="Default Temp",
        default_model_id="bedrock/global.amazon.ergo-1.0",
        temperature_preset="default",
        temperature_value=None,
    )
    assert llm_router.resolve_temperature(default_agent) is None

    balanced_agent = AgentORM(
        id="ag_balance_temp",
        name="Balanced Temp",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        temperature_preset="balance",
        temperature_value=None,
    )
    assert llm_router.resolve_temperature(balanced_agent) == 0.5

    custom_agent = AgentORM(
        id="ag_custom_temp",
        name="Custom Temp",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        temperature_preset="custom",
        temperature_value=0.3,
    )
    assert llm_router.resolve_temperature(custom_agent) == 0.3


@pytest.mark.asyncio
async def test_bedrock_omits_temperature_when_none_or_unsupported_and_retries_on_validation_error(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "aws_access_key_id", "AKIA_TEST_KEY")
    monkeypatch.setattr(settings, "aws_secret_access_key", "SECRET_TEST_KEY")

    converse_calls: list[dict] = []

    class FakeConverseClient:
        def __init__(self, fail_once_on_temperature: bool = False) -> None:
            self.fail_once = fail_once_on_temperature
            self.calls = 0

        def converse(self, **kwargs):
            self.calls += 1
            converse_calls.append(kwargs)
            if self.fail_once and "temperature" in kwargs.get("inferenceConfig", {}):
                self.fail_once = False
                raise ClientError(
                    {
                        "Error": {
                            "Code": "ValidationException",
                            "Message": "This model doesn't support the temperature field.",
                        }
                    },
                    "Converse",
                )
            return {
                "output": {
                    "message": {
                        "role": "assistant",
                        "content": [{"text": "Ergo response OK"}],
                    }
                }
            }

    fake_client = FakeConverseClient(fail_once_on_temperature=False)
    monkeypatch.setattr(
        llm_router.boto3,
        "client",
        lambda service_name, **_kwargs: fake_client if service_name == "bedrock-runtime" else None,
    )

    # Direct call with temperature=None omits temperature completely
    reply_none = await llm_router._call_bedrock(
        model_id="bedrock/global.amazon.ergo-1.0",
        system_prompt="Be helpful",
        messages=[{"role": "user", "content": "Hello"}],
        temperature=None,
    )
    assert reply_none == "Ergo response OK"
    assert converse_calls[-1]["inferenceConfig"] == {"maxTokens": 4096}

    # Register Ergo model (defaults supports_temperature=False) and verify routing omits temperature
    ergo_model_id = f"global.amazon.ergo-{uuid4().hex[:6]}"
    created_model_id: str | None = None
    created_agent_id: str | None = None
    try:
        create_model_resp = await client.post(
            "/api/models",
            json={
                "display_name": "Amazon Ergo Test",
                "model_id": ergo_model_id,
                "provider": "Amazon",
                "supports_vision": False,
            },
        )
        assert create_model_resp.status_code == 201, create_model_resp.text
        created_model = create_model_resp.json()
        created_model_id = created_model["id"]
        assert created_model["supports_temperature"] is False

        # Assigning agent to Ergo normalizes temperature_preset to "default" & temperature_value to None
        create_agent_resp = await client.post(
            "/api/agents",
            json={
                "name": f"Ergo Agent {uuid4().hex[:6]}",
                "default_model_id": created_model_id,
                "temperature_preset": "creative",
            },
        )
        assert create_agent_resp.status_code == 201, create_agent_resp.text
        ergo_agent = create_agent_resp.json()
        created_agent_id = ergo_agent["id"]
        assert ergo_agent["temperature_preset"] == "default"
        assert ergo_agent["temperature_value"] is None

        # Even if non-None temperature reaches generate_chat_completion for a supports_temperature=False model,
        # it strips temperature before calling Bedrock
        converse_calls.clear()
        routed_reply, used_model = await llm_router.generate_chat_completion(
            model_id=created_model_id,
            fallback_model_id=None,
            system_prompt="",
            messages=[{"role": "user", "content": "Hi"}],
            temperature=0.7,
            db=db_session,
        )
        assert routed_reply == "Ergo response OK"
        assert used_model == created_model_id
        assert converse_calls[-1]["inferenceConfig"] == {"maxTokens": 4096}
    finally:
        if created_agent_id:
            await client.delete(f"/api/agents/{created_agent_id}")
        if created_model_id:
            await client.delete(f"/api/models/{created_model_id}")

    # Automatic retry fallback: if a model with supports_temperature=True raises ValidationException
    # mentioning temperature, _call_bedrock retries once without temperature and succeeds.
    converse_calls.clear()
    retry_client = FakeConverseClient(fail_once_on_temperature=True)
    monkeypatch.setattr(
        llm_router.boto3,
        "client",
        lambda service_name, **_kwargs: retry_client if service_name == "bedrock-runtime" else None,
    )
    retry_reply = await llm_router._call_bedrock(
        model_id="bedrock/global.amazon.custom-reasoning",
        system_prompt="",
        messages=[{"role": "user", "content": "Retry check"}],
        temperature=0.5,
    )
    assert retry_reply == "Ergo response OK"
    assert len(converse_calls) == 2
    assert converse_calls[0]["inferenceConfig"] == {"temperature": 0.5, "maxTokens": 4096}
    assert converse_calls[1]["inferenceConfig"] == {"maxTokens": 4096}

    # Non-temperature ValidationException still raises without retrying
    class OtherValidationClient:
        def __init__(self) -> None:
            self.calls = 0

        def converse(self, **_kwargs):
            self.calls += 1
            raise ClientError(
                {
                    "Error": {
                        "Code": "ValidationException",
                        "Message": "maxTokens exceeds limit",
                    }
                },
                "Converse",
            )

    other_client = OtherValidationClient()
    monkeypatch.setattr(
        llm_router.boto3,
        "client",
        lambda service_name, **_kwargs: other_client if service_name == "bedrock-runtime" else None,
    )
    with pytest.raises(llm_router.LLMProviderError, match="maxTokens exceeds limit"):
        await llm_router._call_bedrock(
            model_id="bedrock/global.amazon.nova-2-lite-v1:0",
            system_prompt="",
            messages=[{"role": "user", "content": "Hi"}],
            temperature=0.5,
        )
    assert other_client.calls == 1


@pytest.mark.asyncio
async def test_bedrock_empty_completion_retries_once_and_succeeds(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    monkeypatch.setattr(settings, "aws_access_key_id", "AKIA_TEST_KEY")
    monkeypatch.setattr(settings, "aws_secret_access_key", "SECRET_TEST_KEY")

    sleep_delays: list[float] = []
    monkeypatch.setattr(llm_router.time, "sleep", lambda s: sleep_delays.append(s))

    class FlakyEmptyClient:
        def __init__(self) -> None:
            self.calls = 0

        def converse(self, **_kwargs):
            self.calls += 1
            if self.calls == 1:
                return {
                    "stopReason": "max_tokens",
                    "usage": {"inputTokens": 24, "outputTokens": 10},
                    "output": {
                        "message": {
                            "role": "assistant",
                            "content": [
                                {"reasoningContent": {"reasoningText": {"text": "internal"}}}
                            ],
                        }
                    },
                }
            return {
                "stopReason": "end_turn",
                "output": {
                    "message": {
                        "role": "assistant",
                        "content": [{"text": "Recovered answer"}],
                    }
                },
            }

    flaky_client = FlakyEmptyClient()
    monkeypatch.setattr(
        llm_router.boto3,
        "client",
        lambda service_name, **_kwargs: flaky_client if service_name == "bedrock-runtime" else None,
    )

    with caplog.at_level("WARNING", logger=llm_router.__name__):
        reply = await llm_router._call_bedrock(
            model_id="bedrock/global.amazon.ergo-1.0",
            system_prompt="",
            messages=[{"role": "user", "content": "Halo"}],
            temperature=None,
        )

    assert reply == "Recovered answer"
    assert flaky_client.calls == 2
    assert sleep_delays == [0.5]
    assert any(
        "attempt 1/2" in rec.message
        and "stopReason=max_tokens" in rec.message
        and "reasoningContent" in rec.message
        for rec in caplog.records
    )


@pytest.mark.asyncio
async def test_bedrock_persistent_empty_completion_logs_and_triggers_fallback(
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    monkeypatch.setattr(settings, "aws_access_key_id", "AKIA_TEST_KEY")
    monkeypatch.setattr(settings, "aws_secret_access_key", "SECRET_TEST_KEY")
    monkeypatch.setattr(settings, "openai_api_key", "sk-live-test-key")
    monkeypatch.setattr(llm_router.time, "sleep", lambda _s: None)

    class AlwaysEmptyClient:
        def __init__(self) -> None:
            self.calls = 0

        def converse(self, **_kwargs):
            self.calls += 1
            return {
                "stopReason": "content_filtered",
                "usage": {"inputTokens": 15, "outputTokens": 0},
                "output": {"message": {"role": "assistant", "content": []}},
            }

    empty_client = AlwaysEmptyClient()
    monkeypatch.setattr(
        llm_router.boto3,
        "client",
        lambda service_name, **_kwargs: empty_client if service_name == "bedrock-runtime" else None,
    )

    with caplog.at_level("WARNING", logger=llm_router.__name__):
        with pytest.raises(llm_router.LLMProviderError, match="stopReason=content_filtered"):
            await llm_router._call_bedrock(
                model_id="bedrock/global.amazon.ergo-1.0",
                system_prompt="",
                messages=[{"role": "user", "content": "Test"}],
                temperature=None,
            )

    assert empty_client.calls == 2
    assert any("attempt 2/2" in rec.message and "content_filtered" in rec.message for rec in caplog.records)

    async def fake_openai(clean_id, system_prompt, messages, temperature, max_tokens):
        return f"fallback:{clean_id}"

    monkeypatch.setattr(llm_router, "_call_openai", fake_openai)
    monkeypatch.setattr(
        llm_router,
        "_get_model_status_map",
        lambda candidates, db: _async_const({c: True for c in candidates}),
    )
    empty_client.calls = 0
    reply, used_model = await llm_router.generate_chat_completion(
        model_id="bedrock/global.amazon.ergo-1.0",
        fallback_model_id="openai/gpt-4o-mini",
        system_prompt="",
        messages=[{"role": "user", "content": "Hi"}],
        temperature=None,
        db=db_session,
    )
    assert empty_client.calls == 2
    assert reply == "fallback:gpt-4o-mini"
    assert used_model == "openai/gpt-4o-mini"


@pytest.mark.asyncio
async def test_bedrock_max_tokens_empty_completion_doubles_budget_up_to_cap(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "aws_access_key_id", "AKIA_TEST_KEY")
    monkeypatch.setattr(settings, "aws_secret_access_key", "SECRET_TEST_KEY")
    monkeypatch.setattr(llm_router.time, "sleep", lambda _s: None)

    seen_max_tokens: list[int] = []

    class ReasoningClient:
        def __init__(self) -> None:
            self.calls = 0

        def converse(self, **kwargs):
            self.calls += 1
            seen_max_tokens.append(kwargs["inferenceConfig"]["maxTokens"])
            if self.calls == 1:
                return {
                    "stopReason": "max_tokens",
                    "usage": {"inputTokens": 120, "outputTokens": 4096},
                    "output": {
                        "message": {
                            "role": "assistant",
                            "content": [
                                {"reasoningContent": {"reasoningText": {"text": "thinking..."}}}
                            ],
                        }
                    },
                }
            return {
                "stopReason": "end_turn",
                "output": {
                    "message": {
                        "role": "assistant",
                        "content": [{"text": "Finished after bumping maxTokens"}],
                    }
                },
            }

    reasoning_client = ReasoningClient()
    monkeypatch.setattr(
        llm_router.boto3,
        "client",
        lambda service_name, **_kwargs: reasoning_client if service_name == "bedrock-runtime" else None,
    )

    reply = await llm_router._call_bedrock(
        model_id="bedrock/global.amazon.ergo-1.0",
        system_prompt="",
        messages=[{"role": "user", "content": "Explain deeply"}],
        temperature=None,
    )
    assert reply == "Finished after bumping maxTokens"
    assert seen_max_tokens == [4096, 8192]

    # When starting above half the cap, doubling is capped at 8192
    seen_max_tokens.clear()
    reasoning_client.calls = 0
    reply_capped = await llm_router._call_bedrock(
        model_id="bedrock/global.amazon.ergo-1.0",
        system_prompt="",
        messages=[{"role": "user", "content": "Explain deeply"}],
        temperature=None,
        max_tokens=6000,
    )
    assert reply_capped == "Finished after bumping maxTokens"
    assert seen_max_tokens == [6000, 8192]


def test_bedrock_throttling_retries_twice_and_succeeds(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    monkeypatch.setattr(settings, "aws_access_key_id", "AKIA_TEST_KEY")
    monkeypatch.setattr(settings, "aws_secret_access_key", "SECRET_TEST_KEY")
    monkeypatch.setattr(llm_router, "_BEDROCK_TRANSIENT_RETRY_DELAYS", (0.0, 0.0))

    sleeps: list[float] = []
    monkeypatch.setattr(llm_router.time, "sleep", lambda s: sleeps.append(s))

    class ThrottledThenOkClient:
        def __init__(self) -> None:
            self.calls = 0

        def converse(self, **_kwargs):
            self.calls += 1
            if self.calls <= 2:
                raise ClientError(
                    {
                        "Error": {
                            "Code": "ThrottlingException",
                            "Message": "Too many requests, please wait before trying again.",
                        }
                    },
                    "Converse",
                )
            return {
                "stopReason": "end_turn",
                "output": {
                    "message": {
                        "role": "assistant",
                        "content": [{"text": "Recovered after throttling"}],
                    }
                },
            }

    fake_client = ThrottledThenOkClient()
    monkeypatch.setattr(
        llm_router.boto3,
        "client",
        lambda service_name, **_kwargs: fake_client if service_name == "bedrock-runtime" else None,
    )

    with caplog.at_level("WARNING", logger=llm_router.__name__):
        reply = llm_router._invoke_bedrock_converse(
            clean_model_id="global.amazon.ergo-1.0",
            system_prompt="",
            messages=[{"role": "user", "content": "Halo"}],
            temperature=None,
            max_tokens=4096,
        )

    assert reply == "Recovered after throttling"
    assert fake_client.calls == 3
    assert sleeps == [0.0, 0.0]
    assert sum("ThrottlingException" in rec.message for rec in caplog.records) == 2


@pytest.mark.asyncio
async def test_bedrock_persistent_throttling_raises_and_triggers_fallback(
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "aws_access_key_id", "AKIA_TEST_KEY")
    monkeypatch.setattr(settings, "aws_secret_access_key", "SECRET_TEST_KEY")
    monkeypatch.setattr(settings, "openai_api_key", "sk-live-test-key")
    monkeypatch.setattr(llm_router, "_BEDROCK_TRANSIENT_RETRY_DELAYS", (0.0, 0.0))
    monkeypatch.setattr(llm_router.time, "sleep", lambda _s: None)

    class AlwaysThrottledClient:
        def __init__(self) -> None:
            self.calls = 0

        def converse(self, **_kwargs):
            self.calls += 1
            raise ClientError(
                {
                    "Error": {
                        "Code": "ThrottlingException",
                        "Message": "Too many requests, please wait before trying again.",
                    }
                },
                "Converse",
            )

    fake_client = AlwaysThrottledClient()
    monkeypatch.setattr(
        llm_router.boto3,
        "client",
        lambda service_name, **_kwargs: fake_client if service_name == "bedrock-runtime" else None,
    )

    with pytest.raises(llm_router.LLMProviderError, match="ThrottlingException"):
        llm_router._invoke_bedrock_converse(
            clean_model_id="global.amazon.ergo-1.0",
            system_prompt="",
            messages=[{"role": "user", "content": "Halo"}],
            temperature=None,
            max_tokens=4096,
        )
    assert fake_client.calls == 3

    async def fake_openai(clean_id, system_prompt, messages, temperature, max_tokens):
        return f"fallback:{clean_id}"

    monkeypatch.setattr(llm_router, "_call_openai", fake_openai)
    monkeypatch.setattr(
        llm_router,
        "_get_model_status_map",
        lambda candidates, db: _async_const({c: True for c in candidates}),
    )

    fake_client.calls = 0
    reply, used_model = await llm_router.generate_chat_completion(
        model_id="bedrock/global.amazon.ergo-1.0",
        fallback_model_id="openai/gpt-4o-mini",
        system_prompt="",
        messages=[{"role": "user", "content": "Halo"}],
        temperature=None,
        db=db_session,
    )
    assert fake_client.calls == 3
    assert reply == "fallback:gpt-4o-mini"
    assert used_model == "openai/gpt-4o-mini"


def test_invoke_bedrock_converse_applies_strict_boto_config(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured_kwargs: dict = {}

    class FakeBedrockClient:
        def converse(self, **_kwargs):
            return {
                "stopReason": "end_turn",
                "output": {
                    "message": {
                        "role": "assistant",
                        "content": [{"text": "OK"}],
                    }
                },
            }

    def fake_boto3_client(service_name: str, **kwargs):
        assert service_name == "bedrock-runtime"
        captured_kwargs.update(kwargs)
        return FakeBedrockClient()

    monkeypatch.setattr(llm_router.boto3, "client", fake_boto3_client)
    monkeypatch.setattr(settings, "aws_region", "ap-southeast-3")
    monkeypatch.setattr(settings, "aws_access_key_id", "AKIA_TEST_KEY")
    monkeypatch.setattr(settings, "aws_secret_access_key", "SECRET_TEST_KEY")

    reply = llm_router._invoke_bedrock_converse(
        clean_model_id="global.amazon.ergo-1.0",
        system_prompt="",
        messages=[{"role": "user", "content": "Ping"}],
        temperature=None,
        max_tokens=4096,
    )

    assert reply == "OK"
    config = captured_kwargs["config"]
    assert config.connect_timeout == 5
    assert config.read_timeout == 18
    assert config.retries == {"total_max_attempts": 1, "mode": "standard"}


@pytest.mark.asyncio
async def test_bedrock_read_timeout_fails_over_to_fallback_model(
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "aws_region", "ap-southeast-3")
    monkeypatch.setattr(settings, "aws_access_key_id", "AKIA_TEST_KEY")
    monkeypatch.setattr(settings, "aws_secret_access_key", "SECRET_TEST_KEY")
    monkeypatch.setattr(settings, "openai_api_key", "sk-live-test-key")

    class TimeoutBedrockClient:
        def __init__(self) -> None:
            self.calls = 0

        def converse(self, **_kwargs):
            self.calls += 1
            raise ReadTimeoutError(
                endpoint_url="https://bedrock-runtime.ap-southeast-3.amazonaws.com"
            )

    timeout_client = TimeoutBedrockClient()
    monkeypatch.setattr(
        llm_router.boto3,
        "client",
        lambda service_name, **_kwargs: timeout_client if service_name == "bedrock-runtime" else None,
    )

    async def fake_openai(clean_id, system_prompt, messages, temperature, max_tokens):
        return f"fallback:{clean_id}"

    monkeypatch.setattr(llm_router, "_call_openai", fake_openai)
    monkeypatch.setattr(
        llm_router,
        "_get_model_status_map",
        lambda candidates, db: _async_const({c: True for c in candidates}),
    )

    reply, used_model = await llm_router.generate_chat_completion(
        model_id="bedrock/global.amazon.ergo-1.0",
        fallback_model_id="openai/gpt-4o-mini",
        system_prompt="",
        messages=[{"role": "user", "content": "Halo"}],
        temperature=None,
        db=db_session,
    )

    assert timeout_client.calls == 1
    assert reply == "fallback:gpt-4o-mini"
    assert used_model == "openai/gpt-4o-mini"
