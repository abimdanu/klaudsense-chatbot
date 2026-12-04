import asyncio
import hashlib
import json
import logging
import math
import re

import boto3
from google import genai
from google.genai import types
from openai import AsyncOpenAI

from app.config import settings

logger = logging.getLogger(__name__)
_FALLBACK_WARNED = False


def _has_real_key(value: str) -> bool:
    cleaned = value.strip()
    if not cleaned:
        return False
    lowered = cleaned.lower()
    return not any(token in lowered for token in ("placeholder", "changeme", "your-", "xxx"))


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

    # Accumulate deterministic signed projections per token/gram so lexical overlap yields high cosine similarity.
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


def _embed_gemini_sync(texts: list[str], dim: int) -> list[list[float]]:
    client = genai.Client(api_key=settings.gemini_api_key)
    response = client.models.embed_content(
        model="gemini-embedding-001",
        contents=texts,
        config=types.EmbedContentConfig(output_dimensionality=dim),
    )
    return [list(item.values) for item in response.embeddings]


def _embed_bedrock_sync(texts: list[str], dim: int) -> list[list[float]]:
    client = boto3.client(
        "bedrock-runtime",
        region_name=settings.aws_region,
        aws_access_key_id=settings.aws_access_key_id,
        aws_secret_access_key=settings.aws_secret_access_key,
    )
    vectors: list[list[float]] = []
    for text in texts:
        body = json.dumps({"inputText": text, "dimensions": dim, "normalize": True})
        response = client.invoke_model(
            modelId="amazon.titan-embed-text-v2:0",
            body=body,
            contentType="application/json",
            accept="application/json",
        )
        payload = json.loads(response["body"].read())
        vectors.append([float(v) for v in payload["embedding"]])
    return vectors


def active_embedding_model_name() -> str:
    if _has_real_key(settings.openai_api_key):
        return "openai/text-embedding-3-small"
    if _has_real_key(settings.gemini_api_key):
        return "google/gemini-embedding-001"
    if _has_real_key(settings.aws_access_key_id) and _has_real_key(settings.aws_secret_access_key):
        return "bedrock/amazon.titan-embed-text-v2:0"
    return "local/sha256-fallback"


async def embed_texts(texts: list[str]) -> list[list[float]]:
    global _FALLBACK_WARNED
    if not texts:
        return []

    dim = settings.embedding_dim

    if _has_real_key(settings.openai_api_key):
        client = AsyncOpenAI(api_key=settings.openai_api_key)
        response = await client.embeddings.create(
            model="text-embedding-3-small",
            input=texts,
            dimensions=dim,
        )
        return [list(item.embedding) for item in response.data]

    if _has_real_key(settings.gemini_api_key):
        return await asyncio.to_thread(_embed_gemini_sync, texts, dim)

    if _has_real_key(settings.aws_access_key_id) and _has_real_key(settings.aws_secret_access_key):
        return await asyncio.to_thread(_embed_bedrock_sync, texts, dim)

    if not _FALLBACK_WARNED:
        logger.warning(
            "No embedding provider API key configured; using deterministic SHA-256 fallback embeddings."
        )
        _FALLBACK_WARNED = True

    return [_sha256_fallback_vector(text, dim) for text in texts]
