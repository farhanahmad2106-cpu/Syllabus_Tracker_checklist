"""Isolated E2E Backend Server Runner (Phase 20).

Launches FastAPI + Uvicorn against a disposable temporary SQLite database with
deterministic rule-based extraction and a test-only Google OAuth verification
boundary shim (never imported by production code).
"""

import atexit
import os
import shutil
import sys
import tempfile
from pathlib import Path

import jwt
import uvicorn

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

# Separate test-only signing secret representing the external Google IdP test boundary
E2E_GOOGLE_MOCK_SECRET = "e2e_google_mock_provider_secret_key_32b"


def _assert_isolated_database(db_url: str) -> None:
    """Fail immediately if the resolved database URL points to dev or prod DB paths."""
    lower = db_url.lower()
    if "syllabus_tracker.db" in lower or "prod" in lower or "railway" in lower:
        raise RuntimeError(
            f"Refusing to start E2E backend against non-isolated database URL: {db_url}"
        )


def _create_isolated_env() -> str:
    temp_dir = tempfile.mkdtemp(prefix="syllabus_tracker_e2e_")
    db_file = (Path(temp_dir) / "e2e_syllabus_tracker.sqlite3").resolve()
    db_url = f"sqlite:///{db_file.as_posix()}"
    _assert_isolated_database(db_url)

    # Always force isolated E2E settings cleanly (overriding any root .env defaults)
    os.environ["DATABASE_URL"] = db_url
    os.environ["EXTRACTION_PROVIDER"] = "rule_based"
    os.environ["ENVIRONMENT"] = "test"
    os.environ["E2E_TESTING"] = "1"
    os.environ["APP_SECRET_KEY"] = "e2e_deterministic_secret_key_for_playwright_only_32b"
    os.environ["CORS_ORIGINS"] = (
        "http://127.0.0.1:4173,http://localhost:4173,"
        "http://127.0.0.1:5173,http://localhost:5173"
    )
    os.environ["GOOGLE_CLIENT_ID"] = "e2e-google-client-id.apps.googleusercontent.com"
    os.environ["GOOGLE_ALLOWED_CLIENT_IDS"] = "e2e-google-client-id.apps.googleusercontent.com"
    return temp_dir


def _install_mock_google_boundary() -> None:
    """Replace only the external Google HTTP token verifier in test mode.

    Real JWT issuance (create_session_jwt), validation (decode_session_jwt),
    /api/auth/me, /api/auth/claim-legacy, and user ownership checks remain intact.
    """
    if os.environ.get("E2E_TESTING") != "1" or os.environ.get("ENVIRONMENT") != "test":
        raise RuntimeError("Mock Google verification boundary is strictly restricted to E2E test mode.")

    from backend.app.services import auth_service

    def _verify_e2e_google_token(token: str, _request: object, audience: object = None) -> dict:
        expected_aud = (
            audience[0]
            if isinstance(audience, list) and audience
            else (audience or "e2e-google-client-id.apps.googleusercontent.com")
        )
        claims = jwt.decode(
            token,
            E2E_GOOGLE_MOCK_SECRET,
            algorithms=["HS256"],
            audience=expected_aud,
            options={"require": ["sub", "email", "iss", "aud", "exp"]},
        )
        return claims

    auth_service.google_id_token.verify_oauth2_token = _verify_e2e_google_token


def main() -> None:
    temp_dir = _create_isolated_env()

    from backend.app.config import settings
    from backend.app.database import engine
    from backend.app.main import app

    _assert_isolated_database(settings.DATABASE_URL)
    _install_mock_google_boundary()

    def _cleanup() -> None:
        try:
            engine.dispose()
        except Exception:
            pass
        shutil.rmtree(temp_dir, ignore_errors=True)

    atexit.register(_cleanup)

    host = os.environ.get("E2E_BACKEND_HOST", "127.0.0.1")
    port = int(os.environ.get("E2E_BACKEND_PORT", "8000"))

    try:
        uvicorn.run(app, host=host, port=port, log_level="warning")
    finally:
        _cleanup()


if __name__ == "__main__":
    main()
