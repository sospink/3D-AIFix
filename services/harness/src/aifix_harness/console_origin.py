"""Explicit public origin for a directly deployed read-only console."""
import os
from urllib.parse import urlsplit

LOCAL_ORIGINS = frozenset((
    "http://localhost:3000", "http://127.0.0.1:3000",
    "http://localhost:8091", "http://127.0.0.1:8091",
))


def console_origins():
    public = os.environ.get("HARNESS_PUBLIC_ORIGIN", "").strip()
    if not public:
        return LOCAL_ORIGINS
    parsed = urlsplit(public)
    try:
        port = parsed.port
    except ValueError:
        raise ValueError("INVALID_HARNESS_PUBLIC_ORIGIN") from None
    if (parsed.scheme not in ("http", "https") or not parsed.hostname
            or parsed.username is not None or parsed.password is not None
            or parsed.path not in ("", "/") or parsed.query or parsed.fragment
            or "*" in parsed.netloc or any(char.isspace() for char in public)
            or port == 0):
        raise ValueError("INVALID_HARNESS_PUBLIC_ORIGIN")
    return LOCAL_ORIGINS | {parsed.scheme + "://" + parsed.netloc.lower()}


def console_hosts():
    return frozenset(urlsplit(origin).netloc for origin in console_origins())
