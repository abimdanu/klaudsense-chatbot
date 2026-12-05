import io
import json

from botocore.exceptions import BotoCoreError, ClientError
import pytest

from app.config import Settings, settings
from app.services import embeddings


def test_embedding_settings_defaults() -> None:
    fresh = Settings(_env_file=None)  # type: ignore[call-arg]
    assert fresh.bedrock_embedding_model_id == "global.cohere.embed-v4:0"
    assert fresh.embedding_dimension in (256, 512, 1024, 1536)


@pytest.mark.asyncio
async def test_cohere_embed_v4_document_query_and_batching(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[dict] = []

    class FakeBedrockRuntime:
        def invoke_model(self, **kwargs):
            payload = json.loads(kwargs["body"])
            calls.append(
                {
                    "modelId": kwargs["modelId"],
                    "payload": payload,
                }
            )
            vectors = [[float(idx + 1)] * payload["output_dimension"] for idx, _ in enumerate(payload["texts"])]
            return {
                "body": io.BytesIO(
                    json.dumps({"embeddings": {"float": vectors}}).encode("utf-8")
                )
            }

    monkeypatch.setattr(
        embeddings.boto3,
        "client",
        lambda service, **_kw: FakeBedrockRuntime(),
    )
    monkeypatch.setattr(settings, "openai_api_key", "")
    monkeypatch.setattr(settings, "gemini_api_key", "")
    monkeypatch.setattr(settings, "aws_access_key_id", "AKIAEXAMPLE12345")
    monkeypatch.setattr(settings, "aws_secret_access_key", "secret-example-key")
    monkeypatch.setattr(settings, "aws_region", "ap-southeast-3")
    monkeypatch.setattr(settings, "bedrock_embedding_model_id", "global.cohere.embed-v4:0")
    monkeypatch.setattr(settings, "embedding_dimension", 1536)

    doc_vec = await embeddings.embed_document("Apples are crisp red fruits.")
    assert len(doc_vec) == 1536
    assert calls[-1]["modelId"] == "global.cohere.embed-v4:0"
    assert calls[-1]["payload"] == {
        "texts": ["Apples are crisp red fruits."],
        "input_type": "search_document",
        "embedding_types": ["float"],
        "output_dimension": 1536,
        "truncate": "RIGHT",
    }

    query_vec = await embeddings.embed_query("What fruit is red?")
    assert len(query_vec) == 1536
    assert calls[-1]["payload"]["input_type"] == "search_query"
    assert calls[-1]["payload"]["output_dimension"] == 1536

    calls.clear()
    many_texts = [f"chunk-{i}" for i in range(40)]
    batched_vecs = await embeddings.embed_texts(many_texts, input_type="search_document")
    assert len(batched_vecs) == 40
    assert len(calls) == 2
    assert len(calls[0]["payload"]["texts"]) == 32
    assert len(calls[1]["payload"]["texts"]) == 8


@pytest.mark.asyncio
async def test_cohere_embed_v4_propagates_bedrock_errors_without_fallback(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FailingBedrockRuntime:
        def invoke_model(self, **_kwargs):
            raise ClientError(
                error_response={
                    "Error": {
                        "Code": "ValidationException",
                        "Message": "Invalid embedding model configuration",
                    }
                },
                operation_name="InvokeModel",
            )

    monkeypatch.setattr(
        embeddings.boto3,
        "client",
        lambda *_a, **_kw: FailingBedrockRuntime(),
    )
    monkeypatch.setattr(settings, "openai_api_key", "")
    monkeypatch.setattr(settings, "gemini_api_key", "")
    monkeypatch.setattr(settings, "aws_access_key_id", "AKIAEXAMPLE12345")
    monkeypatch.setattr(settings, "aws_secret_access_key", "secret-example-key")
    monkeypatch.setattr(settings, "aws_region", "ap-southeast-3")

    with pytest.raises(RuntimeError, match="ValidationException"):
        await embeddings.embed_document("test document")

    class SdkFailingBedrockRuntime:
        def invoke_model(self, **_kwargs):
            raise BotoCoreError()

    monkeypatch.setattr(
        embeddings.boto3,
        "client",
        lambda *_a, **_kw: SdkFailingBedrockRuntime(),
    )
    with pytest.raises(RuntimeError, match="Bedrock embedding SDK error"):
        await embeddings.embed_query("test query")
