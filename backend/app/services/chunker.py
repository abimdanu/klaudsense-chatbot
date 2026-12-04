import asyncio
import io
import re

from fastapi import HTTPException, status
from pypdf import PdfReader


def _extract_pdf_bytes(content_bytes: bytes) -> str:
    try:
        reader = PdfReader(io.BytesIO(content_bytes))
        pages = [page.extract_text() or "" for page in reader.pages]
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Could not read PDF file: {exc}",
        ) from exc

    text = "\n\n".join(part.strip() for part in pages if part.strip()).strip()
    if not text:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="PDF file contains no extractable text",
        )
    return text


async def extract_text(
    filename: str | None,
    content_bytes: bytes | None,
    raw_text: str | None,
) -> str:
    if raw_text is not None:
        cleaned = raw_text.strip()
        if not cleaned:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Text content cannot be empty",
            )
        return cleaned

    if content_bytes is not None:
        if not content_bytes:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Uploaded file is empty",
            )

        lower_name = (filename or "document.txt").lower()
        if lower_name.endswith(".pdf"):
            return await asyncio.to_thread(_extract_pdf_bytes, content_bytes)

        if lower_name.endswith(".txt") or lower_name.endswith(".md"):
            decoded = content_bytes.decode("utf-8", errors="replace").strip()
            if not decoded:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Uploaded text file contains no readable content",
                )
            return decoded

        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only .pdf, .txt, and .md files are supported",
        )

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Provide either text content or a supported file",
    )


def _split_long_unit(unit: str, chunk_size: int) -> list[str]:
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", unit) if s.strip()]
    parts: list[str] = []
    for sentence in sentences:
        if len(sentence) <= chunk_size:
            parts.append(sentence)
            continue
        words = sentence.split()
        current = ""
        for word in words:
            candidate = f"{current} {word}".strip() if current else word
            if len(candidate) <= chunk_size:
                current = candidate
            else:
                if current:
                    parts.append(current)
                while len(word) > chunk_size:
                    parts.append(word[:chunk_size])
                    word = word[chunk_size:]
                current = word
        if current:
            parts.append(current)
    return parts


def chunk_text(text: str, chunk_size: int = 800, overlap: int = 120) -> list[str]:
    normalized = re.sub(r"\n{3,}", "\n\n", text.replace("\r\n", "\n").strip())
    if not normalized:
        return []

    safe_overlap = max(0, min(overlap, chunk_size - 1))
    paragraphs = [p.strip() for p in normalized.split("\n\n") if p.strip()]

    units: list[str] = []
    for para in paragraphs:
        if len(para) <= chunk_size:
            units.append(para)
        else:
            units.extend(_split_long_unit(para, chunk_size))

    chunks: list[str] = []
    current = ""

    for unit in units:
        separator = "\n\n" if current else ""
        candidate = f"{current}{separator}{unit}"
        if len(candidate) <= chunk_size:
            current = candidate
            continue

        if current:
            chunks.append(current.strip())
            tail = current[-safe_overlap:].strip() if safe_overlap > 0 else ""
            # Snap overlap tail to a word boundary so fragments stay readable.
            if tail and len(current) > safe_overlap and " " in tail:
                tail = tail.split(" ", 1)[1].strip()
            current = f"{tail} {unit}".strip() if tail and len(f"{tail} {unit}") <= chunk_size else unit
        else:
            current = unit

    if current.strip():
        chunks.append(current.strip())

    return [c for c in chunks if c]
