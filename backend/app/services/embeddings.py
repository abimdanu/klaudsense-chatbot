import asyncio
import hashlib
import json
import logging
import math
import re
from typing import Literal

import boto3
from botocore.exceptions import BotoCoreError, ClientError
from google import genai
from google.genai import types
from openai import AsyncOpenAI

from app.config import is_configured_secret, settings

logger = logging.getLogger(__name__)
_FALLBACK_WARNED = False

EmbedInputType = Literal["search_document", "search_query"]
_COHERE_BATCH_SIZE = 32


def _sha256_fallback_vector(text: str, dim: int) -> list[float]:
    vec = [0.0] * dim
    tokens = re.findall(r"[a-z0-9]+", text.lower())
    features = list(tokens)
    for token in tokens:
        if len(token) >= 4:
            for idx in range(len(token) - 3):
                features.append(token[idx : idx + 4])
    if not features:
        features = [text or "empty"]

    for feature in features:
        digest = hashlib.sha256(feature.encode("utf-8")).digest()
        for slot in range(0, 32, 4):
            raw = int.from_bytes(digest[slot : slot + 4], "big")
            index = raw % dim
            sign = 1.0 if (raw & 1) == 0 else -1.0
            vec[index] += sign

    norm = math.sqrt(sum(v * v for v in vec))
    if norm == 0.0:
        vec[0] = 1.0
        return vec
    return [v / norm for v in vec]


def _embed_gemini_sync(
    texts: list[str], dim: int, input_type: EmbedInputType
) -> list[list[float]]:
    client = genai.Client(api_key=settings.gemini_api_key)
    task_type = (
        "RETRIEVAL_QUERY" if input_type == "search_query" else "RETRIEVAL_DOCUMENT"
    )
    response = client.models.embed_content(
        model="gemini-embedding-001",
        contents=texts,
        config=types.EmbedContentConfig(
            output_dimensionality=dim,
            task_type=task_type,
        ),
    )
    return [list(item.values) for item in response.embeddings]


def _embed_bedrock_cohere_sync(
    texts: list[str],
    dim: int,
    input_type: EmbedInputType,
) -> list[list[float]]:
    client = boto3.client("bedrock-runtime", **settings.bedrock_client_kwargs())
    vectors: list[list[float]] = []

    for start in range(0, len(texts), _COHERE_BATCH_SIZE):
        batch = texts[start : start + _COHERE_BATCH_SIZE]
        body = json.dumps(
            {
                "texts": batch,
                "input_type": input_type,
                "embedding_types": ["float"],
                "output_dimension": dim,
                "truncate": "RIGHT",
            }
        )
        try:
            response = client.invoke_model(
                modelId=settings.bedrock_embedding_model_id,
                body=body,
                contentType="application/json",
                accept="application/json",
            )
        except ClientError as exc:
            err = exc.response.get("Error", {})
            code = err.get("Code", "ClientError")
            msg = err.get("Message", str(exc))
            raise RuntimeError(
                f"Bedrock embedding error ({code}) for '{settings.bedrock_embedding_model_id}' "
                f"in {settings.aws_region}: {msg}"
            ) from exc
        except BotoCoreError as exc:
            raise RuntimeError(
                f"Bedrock embedding SDK error for '{settings.bedrock_embedding_model_id}' "
                f"in {settings.aws_region}: {exc}"
            ) from exc

        payload = json.loads(response["body"].read())
        batch_vectors = payload.get("embeddings", {}).get("float")
        if not isinstance(batch_vectors, list) or len(batch_vectors) != len(batch):
            raise RuntimeError(
                f"Unexpected Bedrock embedding response from '{settings.bedrock_embedding_model_id}'"
            )
        vectors.extend([float(v) for v in vec] for vec in batch_vectors)

    return vectors


def active_embedding_model_name() -> str:
    if is_configured_secret(settings.openai_api_key):
        return "openai/text-embedding-3-small"
    if is_configured_secret(settings.gemini_api_key):
        return "google/gemini-embedding-001"
    if settings.has_bedrock_credentials:
        return f"bedrock/{settings.bedrock_embedding_model_id}"
    return "local/sha256-fallback"


async def embed_texts(
    texts: list[str],
    input_type: EmbedInputType = "search_document",
) -> list[list[float]]:
    global _FALLBACK_WARNED
    if not texts:
        return []

    dim = settings.embedding_dimension

    if is_configured_secret(settings.openai_api_key):
        client = AsyncOpenAI(api_key=settings.openai_api_key)
        response = await client.embeddings.create(
            model="text-embedding-3-small",
            input=texts,
            dimensions=dim,
        )
        return [list(item.embedding) for item in response.data]

    if is_configured_secret(settings.gemini_api_key):
        return await asyncio.to_thread(_embed_gemini_sync, texts, dim, input_type)

    if settings.has_bedrock_credentials:
        return await asyncio.to_thread(
            _embed_bedrock_cohere_sync, texts, dim, input_type
        )

    if not _FALLBACK_WARNED:
        logger.warning(
            "No embedding provider API key configured; using deterministic SHA-256 fallback embeddings."
        )
        _FALLBACK_WARNED = True

    return [_sha256_fallback_vector(text, dim) for text in texts]


async def embed_document(text: str) -> list[float]:
    return (await embed_texts([text], input_type="search_document"))[0]


async def embed_query(text: str) -> list[float]:
    return (await embed_texts([text], input_type="search_query"))[0]
