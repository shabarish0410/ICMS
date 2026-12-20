import re
from typing import Any, Optional
from urllib.parse import urlparse


# Control characters excluding tab, LF, CR
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
# Matches HTML/XML tags (e.g. <script>, <img src=...>, </p>)
_HTML_TAG_RE = re.compile(r"</?[a-zA-Z][^>]*>")
# Dangerous active script/URI patterns
_DANGEROUS_XSS_RE = re.compile(
    r"(?:javascript|vbscript)\s*:|data\s*:\s*text/html|on[a-z]+\s*=|<\s*(?:script|iframe|object|embed|svg|math)",
    re.IGNORECASE,
)
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def sanitize_text(
    value: Optional[str],
    *,
    max_length: int = 2000,
    allow_newlines: bool = True,
    strip_tags: bool = True,
) -> Optional[str]:
    """Normalize whitespace, strip control chars/HTML tags, and block active XSS payloads."""
    if value is None:
        return None

    text = str(value).replace("\x00", "")
    text = _CONTROL_CHARS_RE.sub("", text)
    if not allow_newlines:
        text = text.replace("\r", " ").replace("\n", " ").replace("\t", " ")
    text = text.strip()

    if strip_tags:
        text = _HTML_TAG_RE.sub("", text).strip()

    if _DANGEROUS_XSS_RE.search(text):
        raise ValueError("Input contains disallowed script or unsafe markup")

    if len(text) > max_length:
        raise ValueError(f"Input exceeds maximum length of {max_length} characters")

    return text


def sanitize_optional_text(
    value: Optional[str],
    *,
    max_length: int = 2000,
    allow_newlines: bool = True,
) -> Optional[str]:
    """Sanitize optional text fields; turns whitespace-only values into None."""
    if value is None:
        return None
    cleaned = sanitize_text(value, max_length=max_length, allow_newlines=allow_newlines)
    return cleaned if cleaned else None


def validate_safe_url(value: Optional[str], *, max_length: int = 500) -> Optional[str]:
    """Allow only http(s) URLs or safe relative upload paths; reject javascript:/data: URIs."""
    if value is None:
        return None
    url = str(value).replace("\x00", "").strip()
    if not url:
        return None

    if len(url) > max_length:
        raise ValueError(f"URL exceeds maximum length of {max_length} characters")

    if any(ch in url for ch in ("<", ">", '"', "'", "\n", "\r", "\t")):
        raise ValueError("URL contains invalid characters")

    # Allow safe backend-served upload paths
    if url.startswith("/api/uploads/") or url.startswith("/uploads/"):
        if ".." in url or "//" in url:
            raise ValueError("Invalid relative upload path")
        return url

    parsed = urlparse(url)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
        raise ValueError("URL must use http:// or https://")

    return url


def escape_postgrest_like(value: str) -> str:
    """Escape LIKE wildcards and PostgREST filter delimiters in user search terms."""
    cleaned = (value or "").replace("\x00", "").strip()
    cleaned = cleaned.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    # Strip PostgREST .or_() DSL punctuation so terms cannot inject extra filter clauses
    cleaned = re.sub(r"[(),]", " ", cleaned)
    return cleaned[:100]


def escape_csv_cell(value: Any) -> Any:
    """Neutralize CSV/Excel formula injection (CWE-1236) on string outputs."""
    if not isinstance(value, str) or not value:
        return value
    stripped = value.lstrip(" ")
    if value.startswith(_FORMULA_PREFIXES) or (stripped and stripped.startswith(_FORMULA_PREFIXES)):
        return "'" + value
    return value
