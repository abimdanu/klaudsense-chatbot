import asyncio
from collections import deque
from dataclasses import dataclass
import ipaddress
import re
import socket
from urllib.parse import urljoin, urlparse, urlunparse
import xml.etree.ElementTree as ET

from bs4 import BeautifulSoup
import httpx
from markdownify import markdownify

MAX_CRAWL_PAGES = 15
DEFAULT_CRAWL_PAGES = 10
REQUEST_TIMEOUT_SECONDS = 20.0
_MIN_PRUNED_TEXT_CHARS = 80

_BLOCKED_HOSTNAMES = {
    "localhost",
    "localhost.localdomain",
    "metadata.google.internal",
    "metadata",
}

_SKIPPED_EXTENSIONS = {
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".svg",
    ".ico",
    ".bmp",
    ".tiff",
    ".pdf",
    ".zip",
    ".tar",
    ".gz",
    ".rar",
    ".7z",
    ".css",
    ".js",
    ".mjs",
    ".cjs",
    ".map",
    ".json",
    ".xml",
    ".woff",
    ".woff2",
    ".ttf",
    ".otf",
    ".eot",
    ".mp4",
    ".mp3",
    ".wav",
    ".avi",
    ".mov",
    ".webm",
}

_NOISE_TAGS = ("script", "style", "noscript", "svg", "iframe", "template", "canvas")
_CHROME_TAGS = ("nav", "header", "footer", "aside")


class UrlIngestionError(RuntimeError):
    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass(slots=True)
class ExtractedPage:
    url: str
    title: str
    markdown: str
    discovered_links: list[str]


def _normalize_host_key(hostname: str) -> str:
    return hostname.strip().lower().rstrip(".").removeprefix("www.")


def _is_blocked_ip(ip_text: str) -> bool:
    clean_ip = ip_text.split("%", 1)[0].strip()
    try:
        addr = ipaddress.ip_address(clean_ip)
    except ValueError:
        return True
    return bool(
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
        or not addr.is_global
    )


def normalize_url(raw_url: str) -> str:
    candidate = raw_url.strip()
    parsed = urlparse(candidate)
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.hostname:
        raise UrlIngestionError(
            "URL must start with http:// or https:// and include a valid host",
            status_code=422,
        )

    scheme = parsed.scheme.lower()
    netloc = parsed.netloc
    path = parsed.path or "/"
    if path != "/" and path.endswith("/"):
        path = path.rstrip("/")
    return urlunparse((scheme, netloc, path, "", parsed.query, ""))


async def validate_public_url(raw_url: str) -> str:
    normalized = normalize_url(raw_url)
    parsed = urlparse(normalized)
    hostname = (parsed.hostname or "").strip().lower().rstrip(".")

    if (
        not hostname
        or hostname in _BLOCKED_HOSTNAMES
        or hostname.endswith(".local")
        or hostname.endswith(".internal")
    ):
        raise UrlIngestionError(
            f"Blocked local or internal host: {hostname or raw_url}",
            status_code=400,
        )

    try:
        ipaddress.ip_address(hostname)
        is_ip_literal = True
    except ValueError:
        is_ip_literal = False

    if is_ip_literal:
        if _is_blocked_ip(hostname):
            raise UrlIngestionError(
                f"Blocked private, loopback, or metadata IP address: {hostname}",
                status_code=400,
            )
        return normalized

    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    try:
        addr_infos = await asyncio.to_thread(
            socket.getaddrinfo, hostname, port, 0, socket.SOCK_STREAM
        )
    except socket.gaierror as exc:
        raise UrlIngestionError(
            f"Could not resolve hostname '{hostname}': {exc}",
            status_code=400,
        ) from exc

    resolved_ips = [info[4][0] for info in addr_infos if info[4]]
    if not resolved_ips:
        raise UrlIngestionError(
            f"Hostname '{hostname}' returned no IP addresses",
            status_code=400,
        )

    for resolved_ip in resolved_ips:
        if _is_blocked_ip(resolved_ip):
            raise UrlIngestionError(
                f"Blocked private, loopback, or metadata IP target for '{hostname}'",
                status_code=400,
            )

    return normalized


def _is_crawlable_html_url(url: str, root_host_key: str) -> bool:
    parsed = urlparse(url)
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.hostname:
        return False
    if _normalize_host_key(parsed.hostname) != root_host_key:
        return False
    lower_path = parsed.path.lower()
    return not any(lower_path.endswith(ext) for ext in _SKIPPED_EXTENSIONS)


def _discover_same_domain_links(
    soup: BeautifulSoup,
    base_url: str,
    root_host_key: str,
) -> list[str]:
    links: list[str] = []
    seen: set[str] = set()
    for tag in soup.find_all("a", href=True):
        raw_href = str(tag.get("href", "")).strip()
        if not raw_href or raw_href.startswith(("#", "mailto:", "tel:", "javascript:")):
            continue
        absolute = urljoin(base_url, raw_href)
        try:
            normalized = normalize_url(absolute)
        except UrlIngestionError:
            continue
        if not _is_crawlable_html_url(normalized, root_host_key):
            continue
        if normalized not in seen:
            seen.add(normalized)
            links.append(normalized)
    return links


def _absolutize_links(fragment: BeautifulSoup, base_url: str) -> None:
    for tag in fragment.find_all("a", href=True):
        raw_href = str(tag.get("href", "")).strip()
        if not raw_href or raw_href.startswith(("mailto:", "tel:")):
            continue
        if raw_href.startswith(("#", "javascript:")):
            tag.unwrap()
            continue
        tag["href"] = urljoin(base_url, raw_href)


def _html_fragment_to_markdown(html_fragment: str, base_url: str) -> str:
    frag = BeautifulSoup(html_fragment, "html.parser")
    _absolutize_links(frag, base_url)
    raw_md = markdownify(
        str(frag),
        heading_style="ATX",
        bullets="-",
        strip=["img"],
    )
    cleaned = re.sub(r"[ \t]+\n", "\n", raw_md)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned


def extract_page_content(
    html: str,
    page_url: str,
    custom_title: str | None = None,
) -> ExtractedPage:
    soup = BeautifulSoup(html, "html.parser")
    root_host_key = _normalize_host_key(urlparse(page_url).hostname or "")
    discovered_links = _discover_same_domain_links(soup, page_url, root_host_key)

    html_title = ""
    if soup.title and soup.title.string:
        html_title = " ".join(soup.title.string.split()).strip()
    if not html_title:
        h1 = soup.find("h1")
        if h1:
            html_title = " ".join(h1.get_text(" ", strip=True).split()).strip()

    parsed_url = urlparse(page_url)
    fallback_title = f"{parsed_url.netloc}{parsed_url.path}".rstrip("/")
    resolved_title = (custom_title or "").strip() or html_title or fallback_title
    resolved_title = resolved_title[:255]

    for tag_name in _NOISE_TAGS:
        for el in soup.find_all(tag_name):
            el.decompose()

    main_container = soup.find("main") or soup.find("article") or soup.body or soup
    pruned_soup = BeautifulSoup(str(main_container), "html.parser")
    for chrome_tag in _CHROME_TAGS:
        for el in pruned_soup.find_all(chrome_tag):
            el.decompose()

    markdown = _html_fragment_to_markdown(str(pruned_soup), page_url)
    if len(markdown) < _MIN_PRUNED_TEXT_CHARS:
        fallback_root = soup.body or soup
        fallback_md = _html_fragment_to_markdown(str(fallback_root), page_url)
        if len(fallback_md) > len(markdown):
            markdown = fallback_md

    if not markdown.strip():
        raise UrlIngestionError(
            f"No readable text content found at '{page_url}'",
            status_code=400,
        )

    return ExtractedPage(
        url=page_url,
        title=resolved_title,
        markdown=markdown,
        discovered_links=discovered_links,
    )


def build_http_client(
    transport: httpx.AsyncBaseTransport | None = None,
) -> httpx.AsyncClient:
    async def _ssrf_request_hook(request: httpx.Request) -> None:
        await validate_public_url(str(request.url))

    kwargs: dict[str, object] = {
        "follow_redirects": True,
        "timeout": REQUEST_TIMEOUT_SECONDS,
        "headers": {
            "User-Agent": "KaioKnowledgeBot/1.0 (+https://klaudsense.co.id)",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        "event_hooks": {"request": [_ssrf_request_hook]},
    }
    if transport is not None:
        kwargs["transport"] = transport
    return httpx.AsyncClient(**kwargs)  # type: ignore[arg-type]


async def _fetch_html_page(
    client: httpx.AsyncClient,
    url: str,
    custom_title: str | None = None,
) -> ExtractedPage:
    try:
        response = await client.get(url)
    except UrlIngestionError:
        raise
    except httpx.HTTPError as exc:
        raise UrlIngestionError(
            f"Failed to reach '{url}': {exc}",
            status_code=400,
        ) from exc

    if response.status_code >= 400:
        raise UrlIngestionError(
            f"HTTP {response.status_code} while fetching '{url}'",
            status_code=400,
        )

    content_type = response.headers.get("content-type", "").lower()
    if content_type and not any(
        allowed in content_type
        for allowed in ("text/html", "application/xhtml+xml", "text/plain")
    ):
        raise UrlIngestionError(
            f"Unsupported content type '{content_type}' at '{url}'",
            status_code=400,
        )

    final_url = normalize_url(str(response.url))
    return extract_page_content(
        html=response.text,
        page_url=final_url,
        custom_title=custom_title,
    )


async def _fetch_sitemap_urls(
    client: httpx.AsyncClient,
    seed_url: str,
    root_host_key: str,
) -> list[str]:
    parsed = urlparse(seed_url)
    sitemap_url = urlunparse((parsed.scheme, parsed.netloc, "/sitemap.xml", "", "", ""))
    try:
        response = await client.get(sitemap_url)
        if response.status_code >= 400:
            return []
        root = ET.fromstring(response.text)
    except Exception:
        return []

    urls: list[str] = []
    for loc in root.iter():
        if not loc.tag.endswith("loc") or not loc.text:
            continue
        try:
            normalized = normalize_url(loc.text)
        except UrlIngestionError:
            continue
        if _is_crawlable_html_url(normalized, root_host_key):
            urls.append(normalized)
    return urls


async def fetch_single_url(
    raw_url: str,
    custom_title: str | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> ExtractedPage:
    safe_url = await validate_public_url(raw_url)
    async with build_http_client(transport=transport) as client:
        return await _fetch_html_page(client, safe_url, custom_title=custom_title)


async def crawl_website_pages(
    raw_url: str,
    custom_title: str | None = None,
    crawl_subpages: bool = False,
    max_pages: int = DEFAULT_CRAWL_PAGES,
    transport: httpx.AsyncBaseTransport | None = None,
) -> list[ExtractedPage]:
    safe_seed = await validate_public_url(raw_url)
    limit = min(max(max_pages, 1), MAX_CRAWL_PAGES) if crawl_subpages else 1
    root_host_key = _normalize_host_key(urlparse(safe_seed).hostname or "")

    async with build_http_client(transport=transport) as client:
        first_page = await _fetch_html_page(
            client, safe_seed, custom_title=custom_title
        )
        pages: list[ExtractedPage] = [first_page]
        if limit == 1:
            return pages

        visited: set[str] = {safe_seed, first_page.url}
        queued_set: set[str] = set(visited)
        queue: deque[str] = deque()

        for candidate in first_page.discovered_links:
            if candidate not in queued_set:
                queued_set.add(candidate)
                queue.append(candidate)

        sitemap_urls = await _fetch_sitemap_urls(client, first_page.url, root_host_key)
        for candidate in sitemap_urls:
            if candidate not in queued_set:
                queued_set.add(candidate)
                queue.append(candidate)

        while queue and len(pages) < limit:
            next_url = queue.popleft()
            if next_url in visited:
                continue
            visited.add(next_url)
            try:
                page = await _fetch_html_page(client, next_url)
            except UrlIngestionError:
                continue

            if page.url in visited and page.url != next_url:
                continue
            visited.add(page.url)
            pages.append(page)

            for candidate in page.discovered_links:
                if candidate not in queued_set and len(visited) + len(queue) < limit * 3:
                    queued_set.add(candidate)
                    queue.append(candidate)

        return pages
