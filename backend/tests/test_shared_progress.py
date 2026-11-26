"""Unit and integration tests for Phase 15 — Cycle B: Revocable Read-Only Shareable Progress Links."""

from datetime import datetime, timezone
import hashlib
import json
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from backend.app.database import (
    add_topic_resource,
    get_syllabus_record,
    init_db,
    save_syllabus,
    update_leaf_completion,
    upsert_topic_note,
)
from backend.app.models import SyllabusRecord, TopicNote, TopicResource
from backend.app.schemas import (
    AcademicYear,
    HierarchicalSyllabus,
    Module,
    Semester,
    Subject,
    Subtopic,
)


@pytest.fixture
def shared_test_syllabus() -> HierarchicalSyllabus:
    """Fixture providing a canonical 5-tier syllabus with enrolled and unenrolled subjects."""
    return HierarchicalSyllabus(
        id="syl_share_test_1",
        title="Distributed Systems & Cloud Computing",
        source_filename="distributed_systems.pdf",
        schema_version=2,
        years=[
            AcademicYear(
                id="yr_1",
                title="Year 1",
                order_index=0,
                semesters=[
                    Semester(
                        id="sem_1",
                        title="Semester 1",
                        order_index=0,
                        subjects=[
                            Subject(
                                id="subj_consensus",
                                title="Consensus Protocols",
                                code="CS401",
                                is_enrolled=True,
                                enrollment_status="mandatory",
                                modules=[
                                    Module(
                                        id="mod_raft",
                                        title="Raft Algorithm",
                                        contact_hours=10,
                                        order_index=0,
                                        topics=[
                                            Subtopic(
                                                id="top_leader_election",
                                                title="Leader Election & Heartbeats",
                                                source_text="Raft leader election with randomized election timeouts.",
                                            ),
                                            Subtopic(
                                                id="top_log_replication",
                                                title="Log Replication & Commit Index",
                                                source_text="Leader replicates log entries to follower nodes.",
                                            ),
                                        ],
                                    )
                                ],
                            ),
                            Subject(
                                id="subj_crypto_elective",
                                title="Applied Cryptography",
                                code="CS402",
                                is_elective=True,
                                is_enrolled=False,
                                enrollment_status="excluded",
                                modules=[
                                    Module(
                                        id="mod_zkp",
                                        title="Zero-Knowledge Proofs",
                                        topics=[
                                            Subtopic(
                                                id="top_snarks",
                                                title="zk-SNARKs & Circuits",
                                                source_text="Quadratic Arithmetic Programs and pairings.",
                                            )
                                        ],
                                    )
                                ],
                            ),
                        ],
                    )
                ],
            )
        ],
    )


def test_token_generation_and_hashing_security(client: TestClient, db_session: Session, shared_test_syllabus: HierarchicalSyllabus):
    """Test token generation returns plaintext bearer token once and stores only SHA-256 hash."""
    save_syllabus(db_session, shared_test_syllabus)
    db_session.commit()

    res = client.post(f"/api/syllabus/{shared_test_syllabus.id}/share-link", json={"include_resources": False})
    assert res.status_code == 200, res.text
    data = res.json()

    raw_token = data["token"]
    assert len(raw_token) >= 40
    assert data["share_url"].endswith(f"/?share={raw_token}")
    assert data["include_resources"] is False
    assert data["created_at"] is not None

    # Inspect SQLite database directly: plaintext token MUST NOT be stored
    rec = db_session.scalars(
        select(SyllabusRecord).where(SyllabusRecord.id == shared_test_syllabus.id)
    ).first()
    assert rec is not None
    assert rec.share_enabled is True
    assert rec.share_token_hash is not None
    assert rec.share_token_hash != raw_token
    assert len(rec.share_token_hash) == 64
    assert rec.share_token_hash == hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    assert rec.share_include_resources is False


def test_status_endpoint_never_leaks_tokens(client: TestClient, db_session: Session, shared_test_syllabus: HierarchicalSyllabus):
    """Test GET /api/syllabus/{id}/share-link returns safe status metadata without secrets."""
    save_syllabus(db_session, shared_test_syllabus)
    db_session.commit()

    # Before generating link
    status_res = client.get(f"/api/syllabus/{shared_test_syllabus.id}/share-link")
    assert status_res.status_code == 200
    status_data = status_res.json()
    assert status_data["share_enabled"] is False
    assert status_data["include_resources"] is False
    assert status_data["created_at"] is None
    assert "token" not in status_data
    assert "token_hash" not in status_data
    assert "share_token_hash" not in status_data

    # After generating link
    gen_res = client.post(f"/api/syllabus/{shared_test_syllabus.id}/share-link", json={"include_resources": True})
    assert gen_res.status_code == 200

    status_res2 = client.get(f"/api/syllabus/{shared_test_syllabus.id}/share-link")
    assert status_res2.status_code == 200
    status_data2 = status_res2.json()
    assert status_data2["share_enabled"] is True
    assert status_data2["include_resources"] is True
    assert status_data2["created_at"] is not None
    assert "token" not in status_data2
    assert "token_hash" not in status_data2
    assert "share_token_hash" not in status_data2


def test_token_rotation_invalidates_old_token(client: TestClient, db_session: Session, shared_test_syllabus: HierarchicalSyllabus):
    """Test generating a replacement link immediately invalidates the previously issued token."""
    save_syllabus(db_session, shared_test_syllabus)
    db_session.commit()

    # First generation
    res1 = client.post(f"/api/syllabus/{shared_test_syllabus.id}/share-link", json={"include_resources": False})
    assert res1.status_code == 200
    token1 = res1.json()["token"]

    # Public read with token 1 works
    pub_res1 = client.get(f"/api/shared/{token1}")
    assert pub_res1.status_code == 200

    # Rotate link (second generation)
    res2 = client.post(f"/api/syllabus/{shared_test_syllabus.id}/share-link", json={"include_resources": False})
    assert res2.status_code == 200
    token2 = res2.json()["token"]
    assert token1 != token2

    # Old token 1 must now return 404
    pub_res_old = client.get(f"/api/shared/{token1}")
    assert pub_res_old.status_code == 404

    # New token 2 must work
    pub_res_new = client.get(f"/api/shared/{token2}")
    assert pub_res_new.status_code == 200


def test_token_revocation(client: TestClient, db_session: Session, shared_test_syllabus: HierarchicalSyllabus):
    """Test revocation disables the link immediately and is idempotent."""
    save_syllabus(db_session, shared_test_syllabus)
    db_session.commit()

    res = client.post(f"/api/syllabus/{shared_test_syllabus.id}/share-link")
    token = res.json()["token"]

    # Confirm active
    assert client.get(f"/api/shared/{token}").status_code == 200

    # Revoke
    del_res = client.delete(f"/api/syllabus/{shared_test_syllabus.id}/share-link")
    assert del_res.status_code == 204

    # Subsequent public access must return 404
    assert client.get(f"/api/shared/{token}").status_code == 404

    # Database state check
    rec = db_session.scalars(
        select(SyllabusRecord).where(SyllabusRecord.id == shared_test_syllabus.id)
    ).first()
    assert rec.share_enabled is False
    assert rec.share_token_hash is None
    assert rec.share_include_resources is False

    # Idempotent repeated delete
    del_res2 = client.delete(f"/api/syllabus/{shared_test_syllabus.id}/share-link")
    assert del_res2.status_code == 204


def test_invalid_tokens_return_404(client: TestClient):
    """Test unknown, too short, or malformed tokens uniformly return 404."""
    assert client.get("/api/shared/short").status_code == 404
    assert client.get("/api/shared/completely_invalid_random_token_1234567890").status_code == 404


def test_privacy_notes_never_exposed(client: TestClient, db_session: Session, shared_test_syllabus: HierarchicalSyllabus):
    """Test that student TopicNote records are strictly omitted from shared responses."""
    save_syllabus(db_session, shared_test_syllabus)
    upsert_topic_note(
        db_session,
        shared_test_syllabus.id,
        "top_leader_election",
        "Confidential exam note: focus heavily on split-vote randomized timers.",
    )
    db_session.commit()

    gen_res = client.post(f"/api/syllabus/{shared_test_syllabus.id}/share-link", json={"include_resources": True})
    token = gen_res.json()["token"]

    pub_res = client.get(f"/api/shared/{token}")
    assert pub_res.status_code == 200
    body_text = pub_res.text

    assert "Confidential exam note" not in body_text
    assert "split-vote" not in body_text
    data = pub_res.json()
    assert "notes" not in data


def test_resource_sharing_policy_and_sanitization(client: TestClient, db_session: Session, shared_test_syllabus: HierarchicalSyllabus):
    """Test that resources are omitted by default, and when enabled, only safe URLs on enrolled nodes are shared."""
    save_syllabus(db_session, shared_test_syllabus)

    # 1. Safe resource on enrolled module
    add_topic_resource(
        db_session,
        shared_test_syllabus.id,
        "mod_raft",
        "module",
        "Official Raft Paper",
        "https://raft.github.io/raft.pdf",
        "documentation",
    )

    # 2. Unsafe javascript: URI
    add_topic_resource(
        db_session,
        shared_test_syllabus.id,
        "top_leader_election",
        "subtopic",
        "XSS Vector",
        "javascript:alert(1)",
        "link",
    )

    # 3. Credential-leaking URL
    add_topic_resource(
        db_session,
        shared_test_syllabus.id,
        "top_leader_election",
        "subtopic",
        "Userpass leak",
        "https://user:password@example.com/api",
        "link",
    )

    # 4. Secret query param
    add_topic_resource(
        db_session,
        shared_test_syllabus.id,
        "top_leader_election",
        "subtopic",
        "Secret token leak",
        "https://example.com/data?token=supersecret123",
        "link",
    )

    # 5. Resource attached to unenrolled elective
    add_topic_resource(
        db_session,
        shared_test_syllabus.id,
        "top_snarks",
        "subtopic",
        "ZKP Guide",
        "https://zkp.science/guide.pdf",
        "documentation",
    )
    db_session.commit()

    # Case A: share_include_resources = False (default)
    gen_default = client.post(f"/api/syllabus/{shared_test_syllabus.id}/share-link", json={"include_resources": False})
    token_default = gen_default.json()["token"]

    res_default = client.get(f"/api/shared/{token_default}")
    assert res_default.status_code == 200
    assert res_default.json()["resources"] is None

    # Case B: share_include_resources = True
    gen_optin = client.post(f"/api/syllabus/{shared_test_syllabus.id}/share-link", json={"include_resources": True})
    token_optin = gen_optin.json()["token"]

    res_optin = client.get(f"/api/shared/{token_optin}")
    assert res_optin.status_code == 200
    resources = res_optin.json()["resources"]
    assert resources is not None
    assert len(resources) == 1
    assert resources[0]["title"] == "Official Raft Paper"
    assert resources[0]["url"] == "https://raft.github.io/raft.pdf"


def test_canonical_hierarchy_and_elective_exclusion(client: TestClient, db_session: Session, shared_test_syllabus: HierarchicalSyllabus):
    """Test that canonical 5-tier hierarchy is preserved and unenrolled electives are excluded from progress and curriculum."""
    save_syllabus(db_session, shared_test_syllabus)
    # Mark 1 of 2 enrolled leaves completed
    update_leaf_completion(db_session, shared_test_syllabus, "top_leader_election", True)
    # Mark the unenrolled elective leaf completed as well (e.g. historical completion)
    update_leaf_completion(db_session, shared_test_syllabus, "top_snarks", True)
    db_session.commit()

    gen_res = client.post(f"/api/syllabus/{shared_test_syllabus.id}/share-link")
    token = gen_res.json()["token"]

    pub_res = client.get(f"/api/shared/{token}")
    assert pub_res.status_code == 200
    data = pub_res.json()

    # Analytics: Only enrolled leaves count: 1 completed out of 2 total (50.0%)
    analytics = data["analytics"]
    assert analytics["total_leaves"] == 2
    assert analytics["completed_leaves"] == 1
    assert analytics["overall_percentage"] == 50.0

    # Hierarchy verification
    years = data["years"]
    assert len(years) == 1
    semesters = years[0]["semesters"]
    assert len(semesters) == 1
    subjects = semesters[0]["subjects"]

    # Only enrolled subject must be present; unenrolled elective CS402 excluded!
    assert len(subjects) == 1
    assert subjects[0]["code"] == "CS401"
    assert subjects[0]["title"] == "Consensus Protocols"
    assert subjects[0]["completed_leaves"] == 1
    assert subjects[0]["total_leaves"] == 2
    assert subjects[0]["progress_percent"] == 50.0

    # Modules and leaf completion checkmarks
    modules = subjects[0]["modules"]
    assert len(modules) == 1
    topics = modules[0]["topics"]
    assert len(topics) == 2

    # Read-only checkmarks
    top_map = {t["id"]: t["completed"] for t in topics}
    assert top_map["top_leader_election"] is True
    assert top_map["top_log_replication"] is False


def test_zero_leaf_syllabus(client: TestClient, db_session: Session):
    """Test syllabus with no leaves does not cause division by zero in shared snapshot."""
    empty_syllabus = HierarchicalSyllabus(
        id="syl_empty_1",
        title="Empty Curriculum",
        source_filename="empty.pdf",
        schema_version=2,
        years=[],
    )
    save_syllabus(db_session, empty_syllabus)
    db_session.commit()

    gen_res = client.post(f"/api/syllabus/{empty_syllabus.id}/share-link")
    token = gen_res.json()["token"]

    pub_res = client.get(f"/api/shared/{token}")
    assert pub_res.status_code == 200
    data = pub_res.json()
    assert data["analytics"]["overall_percentage"] == 0.0
    assert data["analytics"]["total_leaves"] == 0
    assert data["analytics"]["completed_leaves"] == 0


def test_security_headers_present(client: TestClient, db_session: Session, shared_test_syllabus: HierarchicalSyllabus):
    """Test public shared endpoint responds with strict security and cache headers."""
    save_syllabus(db_session, shared_test_syllabus)
    db_session.commit()

    gen_res = client.post(f"/api/syllabus/{shared_test_syllabus.id}/share-link")
    token = gen_res.json()["token"]

    pub_res = client.get(f"/api/shared/{token}")
    assert pub_res.status_code == 200
    assert "no-store" in pub_res.headers.get("Cache-Control", "")
    assert pub_res.headers.get("Referrer-Policy") == "no-referrer"


def test_migration_idempotent(test_engine):
    """Test init_db migration runs repeatedly without duplicate column errors."""
    init_db(test_engine)
    init_db(test_engine)
    with test_engine.connect() as conn:
        result = conn.execute(text("PRAGMA table_info(syllabi)"))
        col_names = [row[1] for row in result.fetchall()]
        assert "share_token_hash" in col_names
        assert "share_enabled" in col_names
        assert "share_include_resources" in col_names
        assert "share_created_at" in col_names
