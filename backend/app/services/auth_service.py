"""
Authentication Service (Phase 18 Cycle B).

Provides:
  - Google OAuth 2.0 ID Token verification using official google-auth libraries.
  - Strict claim validation (iss, aud, sub, email, email_verified).
  - Cryptographically secure backend session JWT issuance (HS256, 30 days).
  - Backend session JWT decoding and validation.
  - FastAPI authentication dependencies for route protection.
"""

from datetime import datetime, timedelta, timezone
import logging
from typing import Any, Dict, List, Optional
from uuid import uuid4

import jwt
from fastapi import Depends, Header, HTTPException, status
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from sqlalchemy.orm import Session

from backend.app.config import settings
from backend.app.database import get_db, get_user_by_id
from backend.app.models import UserRecord

logger = logging.getLogger(__name__)

JWT_ALGORITHM = "HS256"
JWT_ISSUER = "syllabus-tracker"
JWT_AUDIENCE = "syllabus-tracker-api"
SESSION_DURATION_DAYS = 30
VALID_GOOGLE_ISSUERS = {"accounts.google.com", "https://accounts.google.com"}


def verify_google_id_token(token_str: str) -> Dict[str, Any]:
    """
    Verify Google OAuth 2.0 ID Token against allowed client IDs.
    Returns payload claims dict with validated sub, email, name, and picture.
    Raises HTTPException(401) on invalid signature, expiration, audience, or unverified email.
    """
    if not token_str or not token_str.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or empty Google ID token.",
        )

    allowed_audiences = settings.google_allowed_client_ids_list
    request_transport = google_requests.Request()

    try:
        # If audiences configured, verify against allowlist; otherwise verify generally
        target_aud = allowed_audiences[0] if len(allowed_audiences) == 1 else (allowed_audiences or None)
        id_info = google_id_token.verify_oauth2_token(
            token_str.strip(),
            request_transport,
            audience=target_aud,
        )
    except Exception as exc:
        logger.warning("Google ID token verification failed: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Google ID token signature, expiration, or format.",
        ) from exc

    # Validate Issuer
    token_iss = id_info.get("iss")
    if token_iss not in VALID_GOOGLE_ISSUERS:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid Google ID token issuer '{token_iss}'.",
        )

    # Validate Audience if multiple allowed audiences configured
    token_aud = id_info.get("aud")
    if allowed_audiences and token_aud not in allowed_audiences:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google ID token audience does not match configured client IDs.",
        )

    # Validate Subject (Immutable user identifier)
    google_sub = id_info.get("sub")
    if not google_sub or not str(google_sub).strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google ID token missing valid subject identifier ('sub').",
        )

    # Validate Email presence and verification status
    email = id_info.get("email")
    if not email or not str(email).strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google ID token missing email claim.",
        )

    email_verified = id_info.get("email_verified")
    if email_verified is not True:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google account email is not verified.",
        )

    name = id_info.get("name") or str(email).split("@")[0]
    picture_url = id_info.get("picture")

    return {
        "google_sub": str(google_sub).strip(),
        "email": str(email).strip().lower(),
        "name": str(name).strip(),
        "picture_url": picture_url,
    }


def create_session_jwt(user: UserRecord) -> str:
    """
    Issue a signed backend session JWT (HS256, 30 days expiration).
    Identifies the authenticated user by local user ID (sub=user.id).
    """
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(days=SESSION_DURATION_DAYS)

    payload = {
        "sub": user.id,
        "email": user.email,
        "name": user.name,
        "iss": JWT_ISSUER,
        "aud": JWT_AUDIENCE,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
        "jti": uuid4().hex,
    }

    secret_key = settings.effective_app_secret_key
    token = jwt.encode(payload, secret_key, algorithm=JWT_ALGORITHM)
    return token


def decode_session_jwt(token_str: str) -> Dict[str, Any]:
    """
    Decode and validate a backend session JWT.
    Enforces algorithm allowlist (HS256 only), signature, issuer, audience, and expiration.
    """
    secret_key = settings.effective_app_secret_key

    try:
        payload = jwt.decode(
            token_str,
            secret_key,
            algorithms=[JWT_ALGORITHM],
            issuer=JWT_ISSUER,
            audience=JWT_AUDIENCE,
            options={"require": ["sub", "iss", "aud", "exp", "iat"]},
        )
        return payload
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session token has expired. Please sign in again.",
        ) from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or malformed session token.",
        ) from exc


def get_current_user_optional(
    authorization: Optional[str] = Header(None),
    session: Session = Depends(get_db),
) -> Optional[UserRecord]:
    """
    FastAPI dependency resolving the current user.
    - If Bearer token provided, decodes and validates session JWT against database.
    - If no token provided:
        * In production or when AUTH_REQUIRED=True: raises 401 Unauthorized.
        * In development/testing mode: returns None (allowing unauthenticated legacy paths).
    """
    if authorization and authorization.strip():
        parts = authorization.strip().split()
        if len(parts) != 2 or parts[0].lower() != "bearer":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid Authorization header format. Expected 'Bearer <token>'.",
            )
        token = parts[1]
        payload = decode_session_jwt(token)
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session token missing subject.",
            )

        user = get_user_by_id(session, user_id)
        if not user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="User account associated with this session no longer exists.",
            )
        return user

    # No token provided
    if settings.AUTH_REQUIRED or settings.ENVIRONMENT.lower() == "production":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please provide a valid Bearer token.",
        )

    return None


def get_current_user(
    user: Optional[UserRecord] = Depends(get_current_user_optional),
) -> UserRecord:
    """
    FastAPI dependency requiring an authenticated user.
    Always raises 401 Unauthorized if the user is not authenticated.
    """
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please sign in.",
        )
    return user
