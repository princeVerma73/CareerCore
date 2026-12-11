"""
CareerCore — Request user identity & workspace isolation dependency.

Reads the ``X-User-ID`` request header and defaults to ``"default_user"``
when omitted so existing single-user calls and offline tests remain compatible.
"""
from __future__ import annotations

import hashlib
import re
from typing import Optional

from fastapi import Header, HTTPException

DEFAULT_USER_ID = "default_user"
_SAFE_USER_RE = re.compile(r"[^a-zA-Z0-9._@-]+")


def normalize_user_id(raw_user_id: Optional[str]) -> str:
    """Normalize raw user identifier, falling back to DEFAULT_USER_ID."""
    if raw_user_id is None:
        return DEFAULT_USER_ID
    cleaned = raw_user_id.strip()
    if not cleaned:
        return DEFAULT_USER_ID
    if len(cleaned) > 128:
        raise HTTPException(status_code=400, detail="X-User-ID exceeds maximum length (128).")
    return cleaned


def safe_user_slug(user_id: str) -> str:
    """Convert a user_id into a filesystem-safe directory slug without path traversal."""
    cleaned = normalize_user_id(user_id)
    if cleaned in (".", "..") or "/" in cleaned or "\\" in cleaned or ".." in cleaned:
        digest = hashlib.sha256(cleaned.encode("utf-8")).hexdigest()[:12]
        sanitized = _SAFE_USER_RE.sub("_", cleaned).strip("._") or "user"
        return f"{sanitized}_{digest}"
    sanitized = _SAFE_USER_RE.sub("_", cleaned)
    if sanitized in ("", ".", ".."):
        return DEFAULT_USER_ID
    return sanitized


def get_current_user_id(
    x_user_id: Optional[str] = Header(default=None, alias="X-User-ID"),
) -> str:
    """
    FastAPI dependency returning the active workspace ``user_id``.

    Reads ``X-User-ID`` from request headers and defaults to ``"default_user"``
    if omitted or blank.
    """
    return normalize_user_id(x_user_id)
