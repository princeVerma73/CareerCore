"""Workspace & Supabase Auth routes."""
from __future__ import annotations

import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.core.auth import get_current_user_id, normalize_user_id
from backend.core.config import get_settings
from backend.core.db import get_supabase_client
from backend.core.persistence import get_storage_backend_label

logger = logging.getLogger(__name__)
router = APIRouter()


class LoginRequest(BaseModel):
    identifier: str
    password: str = ""
    mode: Literal["workspace", "supabase"] = "workspace"


class SignupRequest(BaseModel):
    email: str
    password: str


@router.get("/config")
def get_auth_config(user_id: str = Depends(get_current_user_id)) -> dict:
    """Expose non-secret auth capabilities and current workspace identity."""
    settings = get_settings()
    return {
        "supabase_auth_enabled": settings.supabase_configured,
        "storage_backend": get_storage_backend_label(),
        "active_user_id": user_id,
    }


@router.post("/login")
def login_workspace(request: LoginRequest) -> dict:
    """
    Sign in with either a custom workspace handle/email or Supabase Auth.
    Returns ``user_id`` to send via ``X-User-ID`` on subsequent API calls.
    """
    identifier = (request.identifier or "").strip()
    if not identifier:
        raise HTTPException(status_code=422, detail="Email or workspace handle is required.")

    if request.mode == "supabase":
        settings = get_settings()
        if not settings.supabase_configured:
            raise HTTPException(
                status_code=400,
                detail="Supabase Auth is not configured on this server. Use Workspace Handle mode instead.",
            )
        if not request.password:
            raise HTTPException(status_code=422, detail="Password is required for Supabase Auth sign-in.")
        try:
            client = get_supabase_client(use_anon_key=True)
            auth_res = client.auth.sign_in_with_password({
                "email": identifier,
                "password": request.password,
            })
            user = getattr(auth_res, "user", None)
            session = getattr(auth_res, "session", None)
            if not user:
                raise HTTPException(status_code=401, detail="Invalid email or password.")
            return {
                "status": "authenticated",
                "auth_mode": "supabase",
                "user_id": user.id,
                "email": user.email or identifier,
                "display_name": user.email or identifier,
                "access_token": getattr(session, "access_token", None),
            }
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=401, detail=f"Supabase sign-in failed: {exc}")

    # Workspace handle / email mode
    user_id = normalize_user_id(identifier)
    return {
        "status": "authenticated",
        "auth_mode": "workspace",
        "user_id": user_id,
        "email": user_id if "@" in user_id else None,
        "display_name": user_id,
    }


@router.post("/signup")
def signup_supabase(request: SignupRequest) -> dict:
    """Create a Supabase Auth account when Supabase Auth is configured."""
    settings = get_settings()
    if not settings.supabase_configured:
        raise HTTPException(
            status_code=400,
            detail="Supabase Auth is not configured on this server.",
        )
    email = (request.email or "").strip()
    if not email or "@" not in email:
        raise HTTPException(status_code=422, detail="A valid email address is required.")
    if len(request.password or "") < 6:
        raise HTTPException(status_code=422, detail="Password must be at least 6 characters.")

    try:
        client = get_supabase_client(use_anon_key=True)
        res = client.auth.sign_up({"email": email, "password": request.password})
        user = getattr(res, "user", None)
        session = getattr(res, "session", None)
        if not user:
            raise HTTPException(status_code=400, detail="Could not create account.")
        return {
            "status": "created",
            "user_id": user.id,
            "email": user.email or email,
            "display_name": user.email or email,
            "access_token": getattr(session, "access_token", None),
            "requires_email_confirmation": session is None,
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Signup failed: {exc}")
