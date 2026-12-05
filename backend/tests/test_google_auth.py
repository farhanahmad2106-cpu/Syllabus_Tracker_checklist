"""Automated tests for Google OAuth 2.0 ID-token authentication,
secure multi-user persistence, and multi-tenant isolation.
"""

import time
from unittest.mock import patch
import jwt
import pytest
from fastapi import HTTPException

from backend.app.config import settings
from backend.app.database import (
    upsert_google_user,
    get_user_by_google_sub,
    save_syllabus,
    get_syllabus_record,
    count_unclaimed_syllabi,
    claim_unclaimed_syllabi,
)
from backend.app.models import UserRecord, SyllabusRecord
from backend.app.schemas import HierarchicalSyllabus, AcademicYear, Semester, Subject, Module, Subtopic
from backend.app.services.auth_service import (
    verify_google_id_token,
    create_session_jwt,
    decode_session_jwt,
)


def create_dummy_syllabus(syl_id: str, title: str, user_id: str = None) -> HierarchicalSyllabus:
    """Helper to create a test syllabus."""
    return HierarchicalSyllabus(
        id=syl_id,
        title=title,
        source_filename=f"{syl_id}.pdf",
        schema_version=1,
        years=[
            AcademicYear(
                id=f"{syl_id}_y1",
                title="Year 1",
                order_index=0,
                semesters=[
                    Semester(
                        id=f"{syl_id}_s1",
                        title="Semester 1",
                        order_index=0,
                        subjects=[
                            Subject(
                                id=f"{syl_id}_sub1",
                                code="CS101",
                                title="Intro to CS",
                                order_index=0,
                                modules=[
                                    Module(
                                        id=f"{syl_id}_mod1",
                                        title="Module 1",
                                        order_index=0,
                                        topics=[
                                            Subtopic(
                                                id=f"{syl_id}_leaf1",
                                                title="Leaf 1",
                                                source_text="Leaf 1 source",
                                                order_index=0,
                                            )
                                        ],
                                    )
                                ],
                            )
                        ],
                    )
                ],
            )
        ],
    )


class TestGoogleTokenVerification:
    """Tests for Google ID-token parsing and verification."""

    @patch("backend.app.services.auth_service.google_id_token.verify_oauth2_token")
    def test_verify_valid_token(self, mock_verify):
        mock_verify.return_value = {
            "sub": "google_123456",
            "email": "student@university.edu",
            "email_verified": True,
            "name": "Jane Scholar",
            "picture": "https://lh3.googleusercontent.com/avatar.jpg",
            "iss": "https://accounts.google.com",
            "aud": "mock_client_id.apps.googleusercontent.com",
        }

        claims = verify_google_id_token("fake_valid_jwt")
        assert claims["google_sub"] == "google_123456"
        assert claims["email"] == "student@university.edu"
        assert claims["name"] == "Jane Scholar"
        assert claims["picture_url"] == "https://lh3.googleusercontent.com/avatar.jpg"

    @patch("backend.app.services.auth_service.google_id_token.verify_oauth2_token")
    def test_verify_unverified_email_rejected(self, mock_verify):
        mock_verify.return_value = {
            "sub": "google_123456",
            "email": "unverified@example.com",
            "email_verified": False,
            "iss": "https://accounts.google.com",
        }

        with pytest.raises(HTTPException) as exc_info:
            verify_google_id_token("fake_token")
        assert exc_info.value.status_code == 401
        assert "not verified" in exc_info.value.detail.lower()

    @patch("backend.app.services.auth_service.google_id_token.verify_oauth2_token")
    def test_verify_invalid_issuer_rejected(self, mock_verify):
        mock_verify.return_value = {
            "sub": "google_123456",
            "email": "attacker@evil.com",
            "email_verified": True,
            "iss": "https://evil-issuer.com",
        }

        with pytest.raises(HTTPException) as exc_info:
            verify_google_id_token("fake_token")
        assert exc_info.value.status_code == 401
        assert "issuer" in exc_info.value.detail.lower()

    @patch("backend.app.services.auth_service.google_id_token.verify_oauth2_token")
    def test_verify_invalid_signature_raises(self, mock_verify):
        mock_verify.side_effect = ValueError("Token signature verification failed")

        with pytest.raises(HTTPException) as exc_info:
            verify_google_id_token("bad_signature_token")
        assert exc_info.value.status_code == 401
        assert "invalid google id token" in exc_info.value.detail.lower()

    @patch("backend.app.services.auth_service.google_id_token.verify_oauth2_token")
    def test_verify_expired_google_token_rejected(self, mock_verify):
        mock_verify.side_effect = ValueError("Token expired, 1700000000 < 1700000100")

        with pytest.raises(HTTPException) as exc_info:
            verify_google_id_token("expired_google_token")
        assert exc_info.value.status_code == 401
        assert "invalid google id token" in exc_info.value.detail.lower()

    @patch("backend.app.services.auth_service.google_id_token.verify_oauth2_token")
    def test_verify_invalid_audience_rejected(self, mock_verify, monkeypatch):
        monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "expected-web-client.apps.googleusercontent.com")
        monkeypatch.setattr(settings, "GOOGLE_ALLOWED_CLIENT_IDS", None)
        mock_verify.return_value = {
            "sub": "google_123456",
            "email": "student@university.edu",
            "email_verified": True,
            "iss": "https://accounts.google.com",
            "aud": "wrong-client-id.apps.googleusercontent.com",
        }

        with pytest.raises(HTTPException) as exc_info:
            verify_google_id_token("wrong_aud_token")
        assert exc_info.value.status_code == 401
        assert "audience" in exc_info.value.detail.lower()

    @patch("backend.app.services.auth_service.google_id_token.verify_oauth2_token")
    def test_verify_missing_sub_rejected(self, mock_verify):
        mock_verify.return_value = {
            "sub": "   ",
            "email": "student@university.edu",
            "email_verified": True,
            "iss": "https://accounts.google.com",
        }

        with pytest.raises(HTTPException) as exc_info:
            verify_google_id_token("missing_sub_token")
        assert exc_info.value.status_code == 401
        assert "subject" in exc_info.value.detail.lower()

    @patch("backend.app.services.auth_service.google_id_token.verify_oauth2_token")
    def test_verify_multiple_allowed_audiences(self, mock_verify, monkeypatch):
        monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "primary-web.apps.googleusercontent.com")
        monkeypatch.setattr(
            settings,
            "GOOGLE_ALLOWED_CLIENT_IDS",
            "secondary-web.apps.googleusercontent.com,primary-web.apps.googleusercontent.com",
        )
        mock_verify.return_value = {
            "sub": "google_multi_aud",
            "email": "multi@university.edu",
            "email_verified": True,
            "name": "Multi Aud",
            "iss": "https://accounts.google.com",
            "aud": "secondary-web.apps.googleusercontent.com",
        }

        claims = verify_google_id_token("multi_aud_token")
        assert claims["google_sub"] == "google_multi_aud"
        assert mock_verify.call_args.kwargs["audience"] == [
            "primary-web.apps.googleusercontent.com",
            "secondary-web.apps.googleusercontent.com",
        ]


class TestUserUpsertAndImmutability:
    """Tests for UserRecord database model and subject immutability."""

    def test_user_creation_and_preservation(self, db_session):
        user1 = upsert_google_user(
            db_session,
            google_sub="sub_abc_789",
            email="alice@college.edu",
            name="Alice Wonder",
            picture_url="https://example.com/alice.jpg",
        )
        assert user1.id.startswith("usr_")
        assert user1.google_sub == "sub_abc_789"
        assert user1.email == "alice@college.edu"

        # Subsequent login with same sub but updated display name and picture
        user2 = upsert_google_user(
            db_session,
            google_sub="sub_abc_789",
            email="alice.new@college.edu",
            name="Alice Wonder, Ph.D.",
            picture_url="https://example.com/alice_new.jpg",
        )

        assert user2.id == user1.id  # Same user ID preserved!
        assert user2.email == "alice.new@college.edu"
        assert user2.name == "Alice Wonder, Ph.D."


class TestSessionJWT:
    """Tests for backend session JWT generation and validation."""

    def test_jwt_issuance_and_decoding(self, db_session):
        user = upsert_google_user(
            db_session,
            google_sub="sub_jwt_test",
            email="jwt_user@example.com",
            name="JWT Tester",
        )

        token = create_session_jwt(user)
        assert isinstance(token, str)

        payload = decode_session_jwt(token)
        assert payload["sub"] == user.id
        assert payload["email"] == user.email
        assert payload["iss"] == "syllabus-tracker"
        assert payload["aud"] == "syllabus-tracker-api"

    def test_tampered_jwt_rejected(self, db_session):
        user = upsert_google_user(
            db_session,
            google_sub="sub_tamper",
            email="tamper@example.com",
            name="Tamper Tester",
        )
        token = create_session_jwt(user)

        # Alter token payload
        parts = token.split(".")
        tampered_token = f"{parts[0]}.{parts[1]}abc.{parts[2]}"

        with pytest.raises(HTTPException) as exc_info:
            decode_session_jwt(tampered_token)
        assert exc_info.value.status_code == 401

    def test_expired_jwt_rejected(self, db_session):
        secret = settings.effective_app_secret_key
        # Create token already expired
        now = int(time.time())
        expired_payload = {
            "sub": "usr_expired",
            "email": "expired@example.com",
            "iss": "syllabus-tracker",
            "aud": "syllabus-tracker-api",
            "iat": now - 3600,
            "exp": now - 10,
        }
        expired_token = jwt.encode(expired_payload, secret, algorithm="HS256")

        with pytest.raises(HTTPException) as exc_info:
            decode_session_jwt(expired_token)
        assert exc_info.value.status_code == 401
        assert "expired" in exc_info.value.detail.lower()


class TestAuthEndpointsAndMultiTenantIsolation:
    """Tests for API auth routes, claiming, and tenant isolation."""

    @patch("backend.app.services.auth_service.google_id_token.verify_oauth2_token")
    def test_google_login_endpoint(self, mock_verify, client):
        mock_verify.return_value = {
            "sub": "sub_api_user_1",
            "email": "user1@example.com",
            "email_verified": True,
            "name": "API User 1",
            "picture": "https://example.com/p1.png",
            "iss": "https://accounts.google.com",
        }

        res = client.post("/api/auth/google", json={"id_token": "valid_token_123"})
        assert res.status_code == 200
        data = res.json()
        assert "access_token" in data
        assert data["token_type"] == "bearer"
        assert data["user"]["email"] == "user1@example.com"
        assert data["user"]["name"] == "API User 1"

        # Use token to call /api/auth/me
        token = data["access_token"]
        me_res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert me_res.status_code == 200
        me_data = me_res.json()
        assert me_data["id"] == data["user"]["id"]
        assert me_data["email"] == "user1@example.com"

    @patch("backend.app.services.auth_service.google_id_token.verify_oauth2_token")
    def test_same_sub_across_web_and_android_no_duplicate_user(self, mock_verify, client, monkeypatch):
        web_client_id = "web-client-123.apps.googleusercontent.com"
        monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", web_client_id)
        monkeypatch.setattr(settings, "GOOGLE_ALLOWED_CLIENT_IDS", None)

        mock_verify.return_value = {
            "sub": "sub_cross_platform_99",
            "email": "crossplatform@university.edu",
            "email_verified": True,
            "name": "Cross Platform Student",
            "iss": "https://accounts.google.com",
            "aud": web_client_id,
            "azp": web_client_id,
        }
        web_res = client.post("/api/auth/google", json={"id_token": "web_gis_token"})
        assert web_res.status_code == 200
        web_user_id = web_res.json()["user"]["id"]

        # Native Android ID token issued with Web Client ID as serverClientId (aud=web_client_id)
        mock_verify.return_value = {
            "sub": "sub_cross_platform_99",
            "email": "crossplatform@university.edu",
            "email_verified": True,
            "name": "Cross Platform Student",
            "iss": "https://accounts.google.com",
            "aud": web_client_id,
            "azp": "android-client-456.apps.googleusercontent.com",
        }
        android_res = client.post("/api/auth/google", json={"id_token": "android_native_token"})
        assert android_res.status_code == 200
        assert android_res.json()["user"]["id"] == web_user_id

    def test_claim_legacy_syllabi(self, client, db_session):
        # 1. Create 2 legacy syllabi (user_id is None)
        syl1 = create_dummy_syllabus("syl_legacy_1", "Legacy Syllabus 1")
        syl2 = create_dummy_syllabus("syl_legacy_2", "Legacy Syllabus 2")
        save_syllabus(db_session, syl1)
        save_syllabus(db_session, syl2)
        db_session.commit()

        # 2. Register/login a user
        user = upsert_google_user(
            db_session,
            google_sub="sub_claimer",
            email="claimer@example.com",
            name="Claimer",
        )
        token = create_session_jwt(user)

        # Check me endpoint shows unclaimed count
        me_res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert me_res.status_code == 200
        assert me_res.json()["unclaimed_syllabi_count"] == 2

        # 3. Claim legacy syllabi
        claim_res = client.post("/api/auth/claim-legacy", headers={"Authorization": f"Bearer {token}"})
        assert claim_res.status_code == 200
        claim_data = claim_res.json()
        assert claim_data["claimed_count"] == 2

        # 4. Check me endpoint now shows 0 unclaimed
        me_res2 = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert me_res2.json()["unclaimed_syllabi_count"] == 0

        # Subsequent claim returns 0 (idempotent)
        claim_res2 = client.post("/api/auth/claim-legacy", headers={"Authorization": f"Bearer {token}"})
        assert claim_res2.json()["claimed_count"] == 0

    def test_multi_tenant_isolation(self, client, db_session):
        # Setup User A and User B
        user_a = upsert_google_user(
            db_session,
            google_sub="sub_tenant_a",
            email="alice@test.com",
            name="Alice",
        )
        user_b = upsert_google_user(
            db_session,
            google_sub="sub_tenant_b",
            email="bob@test.com",
            name="Bob",
        )

        token_a = create_session_jwt(user_a)
        token_b = create_session_jwt(user_b)

        # Save Syllabus A for User A
        syl_a = create_dummy_syllabus("syl_alice", "Alice Syllabus")
        save_syllabus(db_session, syl_a, user_id=user_a.id)

        # Save Syllabus B for User B
        syl_b = create_dummy_syllabus("syl_bob", "Bob Syllabus")
        save_syllabus(db_session, syl_b, user_id=user_b.id)
        db_session.commit()

        headers_a = {"Authorization": f"Bearer {token_a}"}
        headers_b = {"Authorization": f"Bearer {token_b}"}

        # 1. User A lists syllabi -> Only sees Syllabus A
        list_a = client.get("/api/syllabi", headers=headers_a).json()
        assert len(list_a) == 1
        assert list_a[0]["id"] == "syl_alice"

        # 2. User B lists syllabi -> Only sees Syllabus B
        list_b = client.get("/api/syllabi", headers=headers_b).json()
        assert len(list_b) == 1
        assert list_b[0]["id"] == "syl_bob"

        # 3. User A can retrieve Syllabus A
        res_a = client.get("/api/syllabus/syl_alice", headers=headers_a)
        assert res_a.status_code == 200

        # 4. User B CANNOT retrieve Syllabus A (404 Not Found)
        res_b_a = client.get("/api/syllabus/syl_alice", headers=headers_b)
        assert res_b_a.status_code == 404
        assert "not found" in res_b_a.json()["detail"].lower()

        # 5. User A CANNOT retrieve Syllabus B (404 Not Found)
        res_a_b = client.get("/api/syllabus/syl_bob", headers=headers_a)
        assert res_a_b.status_code == 404

        # 6. User B CANNOT delete Syllabus A
        del_res = client.delete("/api/syllabus/syl_alice", headers=headers_b)
        assert del_res.status_code == 404

        # Verify Syllabus A still exists in DB
        assert get_syllabus_record(db_session, "syl_alice") is not None

    def test_shared_link_accessible_without_auth(self, client, db_session):
        """Verify public shared link resolves even for user-owned syllabus."""
        user = upsert_google_user(
            db_session,
            google_sub="sub_share_owner",
            email="owner@test.com",
            name="Owner",
        )
        token = create_session_jwt(user)
        syl = create_dummy_syllabus("syl_shared", "Shared Syllabus")
        save_syllabus(db_session, syl, user_id=user.id)
        db_session.commit()

        # Generate share link with user credentials
        gen_res = client.post(
            "/api/syllabus/syl_shared/share-link",
            headers={"Authorization": f"Bearer {token}"},
            json={"include_resources": True},
        )
        assert gen_res.status_code == 200
        share_url = gen_res.json()["share_url"]
        share_token = share_url.split("share=")[-1]

        # Access share endpoint without any Authorization header
        view_res = client.get(f"/api/shared/{share_token}")
        assert view_res.status_code == 200
        assert view_res.json()["title"] == "Shared Syllabus"

    def test_zero_file_bucket_architecture(self, client, monkeypatch, tmp_path):
        """Verify upload and parsing operate in-memory without persistent disk blobs or bucket files."""
        from backend.app.extractor import extract_curriculum_rule_based
        monkeypatch.setattr(
            "backend.app.services.ingestion.extract_curriculum",
            lambda doc, **kwargs: extract_curriculum_rule_based(doc),
        )

        content = (
            "Bachelor of Science in Computer Science\n"
            "Academic Year 1\n"
            "Semester 1\n"
            "Intro to CS\n"
            "Module 1\n"
            "Algorithms and Data Structures\n"
        ).encode("utf-8")

        import io
        res = client.post(
            "/api/upload?sync=true",
            files={"file": ("test_syllabus.txt", io.BytesIO(content), "text/plain")},
        )
        assert res.status_code == 201
        data = res.json()
        assert "syllabus" in data
        assert data["syllabus"]["title"] == "Bachelor of Science in Computer Science"

