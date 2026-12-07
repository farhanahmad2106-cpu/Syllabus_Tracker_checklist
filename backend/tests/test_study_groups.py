"""Comprehensive tests for Phase 21 Cycle C: Peer Study Groups & Opt-In Accountability Leaderboards."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import os
import sqlite3
import tempfile
from unittest.mock import patch

import pytest
from sqlalchemy import create_engine, delete, event, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker

from backend.app.database import Base, create_db_engine, init_db, save_syllabus
from backend.app.models import (
    CompletionEvent,
    LeafCompletionRecord,
    MockExamAttempt,
    MockExamSession,
    PracticeQuestion,
    StudyFlashcard,
    StudyGroupMemberRecord,
    StudyGroupRecord,
    StudySessionEvent,
    SyllabusRecord,
    TopicNote,
    UserRecord,
)
from backend.app.schemas import (
    AcademicYear,
    HierarchicalSyllabus,
    Module,
    Semester,
    Subject,
    Subtopic,
)
from backend.app.services.auth_service import create_session_jwt
from backend.app.services.study_groups import (
    INVITE_CODE_ALPHABET,
    INVITE_CODE_LENGTH,
    MAX_GROUPS_PER_USER,
    RATE_LIMIT_CREATE_PER_MIN,
    RATE_LIMIT_JOIN_PER_MIN,
    RATE_LIMIT_ROTATE_PER_MIN,
    build_pseudonymous_fallback_name,
    compute_group_leaderboard,
    study_group_rate_limiter,
)


@pytest.fixture(autouse=True)
def _reset_rate_limiter():
    study_group_rate_limiter.reset()
    yield
    study_group_rate_limiter.reset()


def _create_user(
    session,
    user_id: str,
    name: str,
    email: str,
    picture_url: str = None,
) -> UserRecord:
    user = UserRecord(
        id=user_id,
        google_sub=f"sub_{user_id}",
        email=email,
        name=name,
        picture_url=picture_url,
    )
    session.add(user)
    session.commit()
    return user


def _auth_headers(user: UserRecord) -> dict:
    token = create_session_jwt(user)
    return {"Authorization": f"Bearer {token}"}


def _build_syllabus(
    syllabus_id: str,
    title: str = "CS Degree",
    enrolled_leaf_count: int = 2,
    excluded_leaf_count: int = 1,
    pending_leaf_count: int = 1,
    subject_title: str = "Algorithms",
) -> HierarchicalSyllabus:
    enrolled_topics = [
        Subtopic(
            id=f"{syllabus_id}_enr_{i}",
            title=f"Enrolled Topic {i}",
            source_text=f"Source {i}",
            order_index=i,
        )
        for i in range(enrolled_leaf_count)
    ]
    excluded_topics = [
        Subtopic(
            id=f"{syllabus_id}_exc_{i}",
            title=f"Excluded Topic {i}",
            source_text=f"Excluded Source {i}",
            order_index=i,
        )
        for i in range(excluded_leaf_count)
    ]
    pending_topics = [
        Subtopic(
            id=f"{syllabus_id}_pen_{i}",
            title=f"Pending Topic {i}",
            source_text=f"Pending Source {i}",
            order_index=i,
        )
        for i in range(pending_leaf_count)
    ]

    subjects = []
    if enrolled_topics:
        subjects.append(
            Subject(
                id=f"{syllabus_id}_subj_enr",
                code="CS101",
                title=subject_title,
                is_elective=False,
                is_enrolled=True,
                enrollment_status="mandatory",
                order_index=0,
                modules=[
                    Module(
                        id=f"{syllabus_id}_mod_enr",
                        title="Core Module",
                        order_index=0,
                        topics=enrolled_topics,
                    )
                ],
            )
        )
    if excluded_topics:
        subjects.append(
            Subject(
                id=f"{syllabus_id}_subj_exc",
                code="CS901",
                title="Excluded Elective",
                is_elective=True,
                is_enrolled=False,
                enrollment_status="excluded",
                order_index=1,
                modules=[
                    Module(
                        id=f"{syllabus_id}_mod_exc",
                        title="Excluded Module",
                        order_index=0,
                        topics=excluded_topics,
                    )
                ],
            )
        )
    if pending_topics:
        subjects.append(
            Subject(
                id=f"{syllabus_id}_subj_pen",
                code="CS902",
                title="Pending Elective",
                is_elective=True,
                is_enrolled=False,
                enrollment_status="pending",
                order_index=2,
                modules=[
                    Module(
                        id=f"{syllabus_id}_mod_pen",
                        title="Pending Module",
                        order_index=0,
                        topics=pending_topics,
                    )
                ],
            )
        )

    return HierarchicalSyllabus(
        id=syllabus_id,
        title=title,
        source_filename=f"{syllabus_id}.pdf",
        schema_version=2,
        years=[
            AcademicYear(
                id=f"{syllabus_id}_y1",
                title="Year 1",
                order_index=0,
                semesters=[
                    Semester(
                        id=f"{syllabus_id}_s1",
                        title="Semester 1",
                        order_index=0,
                        subjects=subjects,
                    )
                ],
            )
        ],
    )


class TestStudyGroupAuthentication:
    """Every Study Group endpoint must reject unauthenticated requests with 401."""

    def test_all_endpoints_require_authentication(self, client):
        endpoints = [
            ("POST", "/api/study-groups", {"name": "Test Group"}),
            ("POST", "/api/study-groups/join", {"invite_code": "ABCDEFGH"}),
            ("GET", "/api/study-groups", None),
            ("GET", "/api/study-groups/grp_missing/leaderboard", None),
            ("POST", "/api/study-groups/grp_missing/rotate-code", None),
            ("DELETE", "/api/study-groups/grp_missing/leave", None),
            ("PATCH", "/api/study-groups/grp_missing/consent", {"leaderboard_opt_in": True}),
        ]
        for method, url, payload in endpoints:
            if payload is not None:
                res = client.request(method, url, json=payload)
            else:
                res = client.request(method, url)
            assert res.status_code == 401, f"{method} {url} expected 401, got {res.status_code}"


class TestGroupCreationAndLimits:
    """Tests for creating groups, atomic owner creation, validation, and limits."""

    def test_create_group_success_atomic_and_default_opt_out(self, client, db_session):
        owner = _create_user(db_session, "usr_owner_1", "Alice Scholar", "alice@example.edu")
        res = client.post(
            "/api/study-groups",
            json={"name": "  Algorithms Cohort  ", "description": " Weekly accountability ", "max_members": 15},
            headers=_auth_headers(owner),
        )
        assert res.status_code == 201
        data = res.json()
        assert data["id"].startswith("grp_")
        assert data["name"] == "Algorithms Cohort"
        assert data["description"] == "Weekly accountability"
        assert data["member_count"] == 1
        assert data["max_members"] == 15
        assert data["role"] == "owner"
        assert data["leaderboard_opt_in"] is False
        assert len(data["invite_code"]) == INVITE_CODE_LENGTH
        assert all(ch in INVITE_CODE_ALPHABET for ch in data["invite_code"])
        assert "owner_user_id" not in data

        # Verify DB state synchronization
        grp_rec = db_session.get(StudyGroupRecord, data["id"])
        assert grp_rec is not None
        assert grp_rec.owner_user_id == owner.id
        mem_rec = db_session.scalars(
            select(StudyGroupMemberRecord).where(
                StudyGroupMemberRecord.group_id == data["id"],
                StudyGroupMemberRecord.user_id == owner.id,
            )
        ).first()
        assert mem_rec is not None
        assert mem_rec.role == "owner"
        assert mem_rec.leaderboard_opt_in is False

    def test_create_group_validation_and_mass_assignment_blocked(self, client, db_session):
        user = _create_user(db_session, "usr_val_1", "Bob", "bob@example.edu")
        headers = _auth_headers(user)

        # Blank name
        assert client.post("/api/study-groups", json={"name": "   "}, headers=headers).status_code == 422
        # Overlong name
        assert client.post("/api/study-groups", json={"name": "A" * 81}, headers=headers).status_code == 422
        # Overlong description
        assert (
            client.post("/api/study-groups", json={"name": "Ok", "description": "D" * 241}, headers=headers).status_code
            == 422
        )
        # Invalid max_members bounds
        assert client.post("/api/study-groups", json={"name": "Ok", "max_members": 1}, headers=headers).status_code == 422
        assert client.post("/api/study-groups", json={"name": "Ok", "max_members": 51}, headers=headers).status_code == 422
        # Mass assignment extra fields forbidden
        assert (
            client.post(
                "/api/study-groups",
                json={"name": "Ok", "owner_user_id": "other_user", "role": "member"},
                headers=headers,
            ).status_code
            == 422
        )

    def test_user_group_limit_enforced_and_invite_collision_retried(self, client, db_session):
        user = _create_user(db_session, "usr_lim_1", "Limit User", "limit@example.edu")
        headers = _auth_headers(user)

        created_codes = set()
        for idx in range(MAX_GROUPS_PER_USER):
            res = client.post("/api/study-groups", json={"name": f"Group {idx}"}, headers=headers)
            assert res.status_code == 201
            created_codes.add(res.json()["invite_code"])
        assert len(created_codes) == MAX_GROUPS_PER_USER

        # 11th group blocked with 409 Conflict
        res_11 = client.post("/api/study-groups", json={"name": "Group 11"}, headers=headers)
        assert res_11.status_code == 409

        # Collision retry test on a fresh user
        study_group_rate_limiter.reset()
        u2 = _create_user(db_session, "usr_col_2", "Collider", "col@example.edu")
        existing_code = next(iter(created_codes))
        with patch(
            "backend.app.services.study_groups.generate_invite_code",
            side_effect=[existing_code, "ZZZZ2222"],
        ):
            res_col = client.post("/api/study-groups", json={"name": "Collision Retry"}, headers=_auth_headers(u2))
            assert res_col.status_code == 201
            assert res_col.json()["invite_code"] == "ZZZZ2222"


class TestGroupJoiningAndConcurrency:
    """Tests for joining groups, code normalization, capacity enforcement, and race safety."""

    def test_join_normalization_idempotency_and_invalid_codes(self, client, db_session):
        owner = _create_user(db_session, "usr_jo_1", "Owner", "jo@example.edu")
        peer = _create_user(db_session, "usr_jo_2", "Peer", "jp@example.edu")

        create_res = client.post("/api/study-groups", json={"name": "CS Pod", "max_members": 2}, headers=_auth_headers(owner))
        code = create_res.json()["invite_code"]

        # Lowercase + surrounding whitespace normalizes properly
        join_res = client.post(
            "/api/study-groups/join",
            json={"invite_code": f"  {code.lower()}  "},
            headers=_auth_headers(peer),
        )
        assert join_res.status_code == 200
        assert join_res.json()["role"] == "member"
        assert join_res.json()["leaderboard_opt_in"] is False
        assert join_res.json()["member_count"] == 2

        # Duplicate join is idempotent
        dup_res = client.post("/api/study-groups/join", json={"invite_code": code}, headers=_auth_headers(peer))
        assert dup_res.status_code == 200
        assert dup_res.json()["member_count"] == 2

        # Unknown 8-char code -> 404
        third = _create_user(db_session, "usr_jo_3", "Third", "j3@example.edu")
        assert (
            client.post("/api/study-groups/join", json={"invite_code": "ZZZZ9999"}, headers=_auth_headers(third)).status_code
            == 404
        )
        # Ambiguous disallowed alphabet char like '1' or 'O' returns 404 without leaking
        assert (
            client.post("/api/study-groups/join", json={"invite_code": "AAAA111O"}, headers=_auth_headers(third)).status_code
            == 404
        )
        # Malformed length returns 422
        assert (
            client.post("/api/study-groups/join", json={"invite_code": "SHORT"}, headers=_auth_headers(third)).status_code
            == 422
        )

        # Full group (max_members=2) rejects third user with 422
        full_res = client.post("/api/study-groups/join", json={"invite_code": code}, headers=_auth_headers(third))
        assert full_res.status_code == 422

    def test_join_user_group_limit_enforced(self, client, db_session):
        owner = _create_user(db_session, "usr_jl_own", "Owner", "jl_own@example.edu")
        joiner = _create_user(db_session, "usr_jl_join", "Joiner", "jl_join@example.edu")
        res_target = client.post("/api/study-groups", json={"name": "Target"}, headers=_auth_headers(owner))
        target_code = res_target.json()["invite_code"]

        for idx in range(MAX_GROUPS_PER_USER):
            r = client.post("/api/study-groups", json={"name": f"Own {idx}"}, headers=_auth_headers(joiner))
            assert r.status_code == 201

        limit_res = client.post("/api/study-groups/join", json={"invite_code": target_code}, headers=_auth_headers(joiner))
        assert limit_res.status_code == 409

    def test_concurrent_joins_respect_max_members(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = os.path.join(tmpdir, "concurrent_groups.db")
            eng = create_db_engine(f"sqlite:///{db_path}")
            init_db(eng)
            SessionMaker = sessionmaker(autocommit=False, autoflush=False, bind=eng)

            from backend.app.services.study_groups import create_study_group as svc_create, join_study_group as svc_join

            peer_ids = [f"conc_p_{i}" for i in range(6)]
            try:
                with SessionMaker() as s:
                    owner = _create_user(s, "conc_owner", "Owner", "co@example.edu")
                    for uid in peer_ids:
                        _create_user(s, uid, f"Peer {uid}", f"{uid}@example.edu")
                    grp = svc_create(s, owner, "Capacity Test", max_members=3)
                    code = grp.invite_code

                def _attempt_join(uid: str) -> str:
                    with SessionMaker() as ws:
                        u = ws.get(UserRecord, uid)
                        try:
                            svc_join(ws, u, code)
                            return "joined"
                        except Exception as exc:
                            return type(exc).__name__

                with ThreadPoolExecutor(max_workers=6) as pool:
                    outcomes = list(pool.map(_attempt_join, peer_ids))
            finally:
                eng.dispose()

            assert outcomes.count("joined") == 2  # owner + 2 peers == 3 max_members
            assert outcomes.count("StudyGroupFullError") == 4


class TestAuthorizationAndPrivacy:
    """Tests for 404 anti-enumeration, strict aggregation privacy, and canary leakage prevention."""

    def test_non_member_receives_404_consistent_with_nonexistent_group(self, client, db_session):
        owner = _create_user(db_session, "usr_auth_own", "Owner", "ao@example.edu")
        outsider = _create_user(db_session, "usr_auth_out", "Outsider", "aout@example.edu")

        create_res = client.post("/api/study-groups", json={"name": "Private Pod"}, headers=_auth_headers(owner))
        gid = create_res.json()["id"]

        out_headers = _auth_headers(outsider)
        # Non-member leaderboard & rotation & leave & consent & missing group all return identical 404
        assert client.get(f"/api/study-groups/{gid}/leaderboard", headers=out_headers).status_code == 404
        assert client.get("/api/study-groups/grp_doesnotexist/leaderboard", headers=out_headers).status_code == 404
        assert client.post(f"/api/study-groups/{gid}/rotate-code", headers=out_headers).status_code == 404
        assert client.delete(f"/api/study-groups/{gid}/leave", headers=out_headers).status_code == 404
        assert (
            client.patch(
                f"/api/study-groups/{gid}/consent",
                json={"leaderboard_opt_in": True},
                headers=out_headers,
            ).status_code
            == 404
        )
        # List endpoint must not return outsider groups
        assert client.get("/api/study-groups", headers=out_headers).json() == []

    def test_privacy_canary_no_academic_or_pii_leaks_and_opt_out_exclusion(self, client, db_session):
        alice = _create_user(
            db_session,
            "usr_canary_alice_secret",
            "Alice Real",
            "alice_secret_email@university.edu",
            picture_url="https://lh3.googleusercontent.com/a/alice_safe",
        )
        bob = _create_user(
            db_session,
            "usr_canary_bob_secret",
            "bob_fallback@university.edu",  # raw email in name triggers pseudonymous fallback!
            "bob_secret_email@university.edu",
            picture_url="https://storage.example.com/avatar.png?token=SIGNED_SECRET_TOKEN_XYZ",
        )
        carol_opt_out = _create_user(
            db_session,
            "usr_canary_carol_secret",
            "Carol OptedOut",
            "carol_secret_email@university.edu",
        )

        # Insert sensitive academic canary strings across every table for Alice & Carol
        syl_alice = _build_syllabus(
            "syl_secret_alice_999",
            title="SECRET_SYLLABUS_TITLE_CANARY",
            subject_title="SECRET_SUBJECT_NAME_CANARY",
            enrolled_leaf_count=2,
            excluded_leaf_count=1,
            pending_leaf_count=0,
        )
        save_syllabus(db_session, syl_alice, user_id=alice.id)
        db_session.add(
            TopicNote(
                syllabus_id=syl_alice.id,
                leaf_id=f"{syl_alice.id}_enr_0",
                content="SECRET_TOPIC_NOTE_CONTENT_CANARY",
            )
        )
        db_session.add(
            StudyFlashcard(
                syllabus_id=syl_alice.id,
                leaf_id=f"{syl_alice.id}_enr_0",
                front_question="SECRET_FLASHCARD_FRONT_CANARY",
                back_answer="SECRET_FLASHCARD_BACK_CANARY",
                source_quote="SECRET_SOURCE_QUOTE_CANARY",
                fingerprint="fp_canary_01",
            )
        )
        db_session.add(
            PracticeQuestion(
                id="pq_canary_1",
                syllabus_id=syl_alice.id,
                node_id=f"{syl_alice.id}_mod_enr",
                question_text="SECRET_PRACTICE_QUESTION_CANARY",
                answer_notes="SECRET_PRACTICE_ANSWER_CANARY",
            )
        )
        db_session.add(
            MockExamAttempt(
                id="exam_canary_1",
                syllabus_id=syl_alice.id,
                node_id=f"{syl_alice.id}_mod_enr",
                node_title="SECRET_MOCK_NODE_TITLE_CANARY",
                total_questions=3,
                correct_count=3,
                score_percent=100.0,
                duration_seconds=120,
                time_limit_minutes=15,
                payload_hash="a" * 64,
            )
        )
        syl_carol = _build_syllabus("syl_secret_carol_888", title="CAROL_OPT_OUT_SYLLABUS", enrolled_leaf_count=2)
        save_syllabus(db_session, syl_carol, user_id=carol_opt_out.id)
        db_session.commit()

        # Create group, join Bob & Carol, Alice & Bob opt in, Carol remains opted out
        grp = client.post("/api/study-groups", json={"name": "Privacy Audit Group"}, headers=_auth_headers(alice)).json()
        code = grp["invite_code"]
        gid = grp["id"]
        assert client.post("/api/study-groups/join", json={"invite_code": code}, headers=_auth_headers(bob)).status_code == 200
        assert (
            client.post("/api/study-groups/join", json={"invite_code": code}, headers=_auth_headers(carol_opt_out)).status_code
            == 200
        )

        assert (
            client.patch(
                f"/api/study-groups/{gid}/consent",
                json={"leaderboard_opt_in": True},
                headers=_auth_headers(alice),
            ).status_code
            == 200
        )
        assert (
            client.patch(
                f"/api/study-groups/{gid}/consent",
                json={"leaderboard_opt_in": True},
                headers=_auth_headers(bob),
            ).status_code
            == 200
        )

        lb_res = client.get(f"/api/study-groups/{gid}/leaderboard", headers=_auth_headers(alice))
        assert lb_res.status_code == 200
        payload = lb_res.json()
        serialized = json.dumps(payload)

        # Canary leak assertions
        forbidden_substrings = [
            "alice_secret_email",
            "bob_secret_email",
            "bob_fallback",
            "carol_secret_email",
            "Carol OptedOut",
            "usr_canary_alice_secret",
            "usr_canary_bob_secret",
            "usr_canary_carol_secret",
            "syl_secret_alice_999",
            "syl_secret_carol_888",
            "SECRET_SYLLABUS_TITLE_CANARY",
            "SECRET_SUBJECT_NAME_CANARY",
            "SECRET_TOPIC_NOTE_CONTENT_CANARY",
            "SECRET_FLASHCARD_FRONT_CANARY",
            "SECRET_FLASHCARD_BACK_CANARY",
            "SECRET_PRACTICE_QUESTION_CANARY",
            "SECRET_PRACTICE_ANSWER_CANARY",
            "SECRET_MOCK_NODE_TITLE_CANARY",
            "SIGNED_SECRET_TOKEN_XYZ",
            "CAROL_OPT_OUT_SYLLABUS",
        ]
        for secret_val in forbidden_substrings:
            assert secret_val not in serialized, f"Leaked sensitive string: {secret_val}"

        # Bob's unsafe avatar URL with signed query token must be stripped, and email-like name uses pseudonym
        assert len(payload["entries"]) == 2
        bob_entry = next(e for e in payload["entries"] if not e["is_current_user"])
        assert bob_entry["display_name"] == build_pseudonymous_fallback_name(bob.id)
        assert bob_entry["display_name"].startswith("Student #")
        assert bob_entry["avatar_url"] is None

        alice_entry = next(e for e in payload["entries"] if e["is_current_user"])
        assert alice_entry["display_name"] == "Alice Real"
        assert alice_entry["avatar_url"] == "https://lh3.googleusercontent.com/a/alice_safe"
        assert alice_entry["mock_exams_completed"] == 1


class TestMetricAccuracyAndRanking:
    """Tests for 7-day rolling focus, weighted mastery, elective exclusion, streaks, mocks, and ranking."""

    def test_metrics_aggregation_accuracy_and_boundaries(self, client, db_session):
        now_utc = datetime(2026, 12, 6, 18, 0, 0, tzinfo=timezone.utc)

        u1 = _create_user(db_session, "usr_m_1", "Scholar One", "m1@example.edu")
        u2 = _create_user(db_session, "usr_m_2", "Scholar Two", "m2@example.edu")
        u_out = _create_user(db_session, "usr_m_out", "Opted Out", "mout@example.edu")

        # User 1 has TWO syllabi with unequal leaf counts:
        # syl1: 4 enrolled leaves (3 completed), 1 excluded, 1 pending
        # syl2: 2 enrolled leaves (0 completed), plus syl_unenrolled: 0 enrolled leaves, 3 excluded
        syl1 = _build_syllabus("syl_m1_a", enrolled_leaf_count=4, excluded_leaf_count=1, pending_leaf_count=1)
        syl2 = _build_syllabus("syl_m1_b", enrolled_leaf_count=2, excluded_leaf_count=0, pending_leaf_count=0)
        syl_unenrolled = _build_syllabus("syl_m1_un", enrolled_leaf_count=0, excluded_leaf_count=3, pending_leaf_count=1)
        for s in (syl1, syl2, syl_unenrolled):
            save_syllabus(db_session, s, user_id=u1.id)

        # Complete 3/4 in syl1 + try completing an excluded leaf & invalid leaf (should be ignored!)
        for lid in ("syl_m1_a_enr_0", "syl_m1_a_enr_1", "syl_m1_a_enr_2", "syl_m1_a_exc_0", "nonexistent_leaf"):
            db_session.add(LeafCompletionRecord(syllabus_id="syl_m1_a", leaf_id=lid, completed_at=now_utc))
        # Weighted mastery for u1 = 3 / (4 + 2) = 50.0% (unweighted average would have been (75+0)/2 = 37.5%!)

        # Focus minutes for u1:
        # - 45m today (included)
        # - 30m 6 days ago (included)
        # - 25m 8 days ago (excluded from weekly_focus_minutes, outside 7-day window)
        # - 60m tomorrow future-dated (excluded completely)
        # - 20m on excluded elective module (excluded completely)
        db_session.add(
            StudySessionEvent(
                syllabus_id="syl_m1_a",
                node_id="syl_m1_a_mod_enr",
                node_title="Core Module",
                duration_minutes=45,
                mode="pomodoro_25",
                completed_at=now_utc - timedelta(hours=1),
            )
        )
        db_session.add(
            StudySessionEvent(
                syllabus_id="syl_m1_b",
                node_id="syl_m1_b_mod_enr",
                node_title="Core Module",
                duration_minutes=30,
                mode="custom",
                completed_at=now_utc - timedelta(days=6, hours=23),
            )
        )
        db_session.add(
            StudySessionEvent(
                syllabus_id="syl_m1_a",
                node_id="syl_m1_a_mod_enr",
                node_title="Core Module",
                duration_minutes=25,
                mode="pomodoro_25",
                completed_at=now_utc - timedelta(days=8),
            )
        )
        db_session.add(
            StudySessionEvent(
                syllabus_id="syl_m1_a",
                node_id="syl_m1_a_mod_enr",
                node_title="Core Module",
                duration_minutes=60,
                mode="deep_50",
                completed_at=now_utc + timedelta(days=1),
            )
        )
        db_session.add(
            StudySessionEvent(
                syllabus_id="syl_m1_a",
                node_id="syl_m1_a_mod_exc",
                node_title="Excluded Module",
                duration_minutes=20,
                mode="pomodoro_25",
                completed_at=now_utc - timedelta(hours=2),
            )
        )

        # Streak for u1: active today (focus), yesterday (CompletionEvent, deduplicated), 2 days ago (midnight UTC) -> streak 3
        # Add an uncompleted event & future completion event (both ignored) & day-4 gap
        db_session.add(
            CompletionEvent(
                syllabus_id="syl_m1_a",
                leaf_id="syl_m1_a_enr_0",
                action="completed",
                recorded_at=datetime(2026, 12, 5, 23, 59, 0, tzinfo=timezone.utc),
            )
        )
        db_session.add(
            CompletionEvent(
                syllabus_id="syl_m1_a",
                leaf_id="syl_m1_a_enr_1",
                action="completed",
                recorded_at=datetime(2026, 12, 5, 10, 0, 0, tzinfo=timezone.utc),  # same day deduplicated
            )
        )
        db_session.add(
            CompletionEvent(
                syllabus_id="syl_m1_b",
                leaf_id="syl_m1_b_enr_0",
                action="completed",
                recorded_at=datetime(2026, 12, 4, 0, 5, 0, tzinfo=timezone.utc),  # 2 days ago UTC
            )
        )
        db_session.add(
            CompletionEvent(
                syllabus_id="syl_m1_a",
                leaf_id="syl_m1_a_enr_2",
                action="completed",
                recorded_at=datetime(2026, 12, 7, 1, 0, 0, tzinfo=timezone.utc),  # future date ignored
            )
        )
        db_session.add(
            CompletionEvent(
                syllabus_id="syl_m1_a",
                leaf_id="syl_m1_a_exc_0",
                action="completed",
                recorded_at=datetime(2026, 12, 3, 12, 0, 0, tzinfo=timezone.utc),  # excluded elective ignored
            )
        )

        # Mock exams for u1: 2 completed enrolled attempts, 1 excluded-elective attempt, 1 incomplete MockExamSession
        db_session.add(
            MockExamAttempt(
                id="ex_m1_1",
                syllabus_id="syl_m1_a",
                node_id="syl_m1_a_mod_enr",
                node_title="Core",
                total_questions=2,
                score_percent=80.0,
                time_limit_minutes=10,
                payload_hash="1" * 64,
                completed_at=now_utc - timedelta(days=1),
            )
        )
        db_session.add(
            MockExamAttempt(
                id="ex_m1_2",
                syllabus_id="syl_m1_b",
                node_id="syl_m1_b_mod_enr",
                node_title="Core",
                total_questions=2,
                score_percent=90.0,
                time_limit_minutes=10,
                payload_hash="2" * 64,
                completed_at=now_utc - timedelta(days=10),
            )
        )
        db_session.add(
            MockExamAttempt(
                id="ex_m1_exc",
                syllabus_id="syl_m1_a",
                node_id="syl_m1_a_mod_exc",
                node_title="Excluded",
                total_questions=2,
                score_percent=100.0,
                time_limit_minutes=10,
                payload_hash="3" * 64,
                completed_at=now_utc,
            )
        )
        db_session.add(
            MockExamSession(
                id="mes_incomplete",
                syllabus_id="syl_m1_a",
                node_id="syl_m1_a_mod_enr",
                node_title="Incomplete",
                expires_at=now_utc + timedelta(minutes=10),
                time_limit_minutes=10,
                status="active",
            )
        )

        # User 2 has 0 enrolled leaves, higher weekly minutes -> ranks #1 with 0.0% mastery
        syl_u2 = _build_syllabus("syl_m2_a", enrolled_leaf_count=3)
        save_syllabus(db_session, syl_u2, user_id=u2.id)
        db_session.add(LeafCompletionRecord(syllabus_id="syl_m2_a", leaf_id="syl_m2_a_enr_0", completed_at=now_utc))
        db_session.add(
            StudySessionEvent(
                syllabus_id="syl_m2_a",
                node_id="syl_m2_a_mod_enr",
                node_title="Core",
                duration_minutes=120,
                mode="deep_50",
                completed_at=now_utc - timedelta(days=1),
            )
        )
        db_session.commit()

        grp = client.post("/api/study-groups", json={"name": "Metrics Group"}, headers=_auth_headers(u1)).json()
        gid = grp["id"]
        code = grp["invite_code"]
        assert client.post("/api/study-groups/join", json={"invite_code": code}, headers=_auth_headers(u2)).status_code == 200
        assert client.post("/api/study-groups/join", json={"invite_code": code}, headers=_auth_headers(u_out)).status_code == 200

        client.patch(f"/api/study-groups/{gid}/consent", json={"leaderboard_opt_in": True}, headers=_auth_headers(u1))
        client.patch(f"/api/study-groups/{gid}/consent", json={"leaderboard_opt_in": True}, headers=_auth_headers(u2))

        lb = compute_group_leaderboard(db_session, gid, u1.id, reference_now=now_utc)
        assert lb.ranking_policy == "deterministic_ordinal"
        assert lb.opted_in_count == 2
        assert len(lb.entries) == 2

        # u2 has 120 mins -> Rank 1; u1 has 75 mins -> Rank 2
        e1, e2 = lb.entries[0], lb.entries[1]
        assert e1.rank == 1
        assert e1.display_name == "Scholar Two"
        assert e1.weekly_focus_minutes == 120
        assert e1.mastery_percent == 33.33
        assert e1.streak_days == 1
        assert e1.mock_exams_completed == 0
        assert e1.is_current_user is False

        assert e2.rank == 2
        assert e2.display_name == "Scholar One"
        assert e2.weekly_focus_minutes == 75  # 45 + 30
        assert e2.mastery_percent == 50.0  # 3 / 6 weighted
        assert e2.streak_days == 3  # Dec 6, Dec 5, Dec 4
        assert e2.mock_exams_completed == 2  # ex_m1_1 + ex_m1_2
        assert e2.is_current_user is True


class TestConsentOwnershipAndLifecycle:
    """Tests for opt-in/opt-out, owner permissions, invite rotation, ownership transfer, delete, cascade."""

    def test_opt_out_immediately_hides_member_and_owner_cannot_toggle_others(self, client, db_session):
        owner = _create_user(db_session, "usr_co_1", "Owner", "co1@example.edu")
        member = _create_user(db_session, "usr_co_2", "Member", "co2@example.edu")
        syl = _build_syllabus("syl_co_m", enrolled_leaf_count=2)
        save_syllabus(db_session, syl, user_id=member.id)
        db_session.add(LeafCompletionRecord(syllabus_id=syl.id, leaf_id=f"{syl.id}_enr_0"))
        db_session.commit()

        grp = client.post("/api/study-groups", json={"name": "Consent Pod"}, headers=_auth_headers(owner)).json()
        gid = grp["id"]
        client.post("/api/study-groups/join", json={"invite_code": grp["invite_code"]}, headers=_auth_headers(member))

        # Member opts in
        assert (
            client.patch(
                f"/api/study-groups/{gid}/consent",
                json={"leaderboard_opt_in": True},
                headers=_auth_headers(member),
            ).status_code
            == 200
        )
        lb_in = client.get(f"/api/study-groups/{gid}/leaderboard", headers=_auth_headers(owner)).json()
        assert lb_in["opted_in_count"] == 1
        assert lb_in["current_user_opt_in"] is False

        # Member opts out -> immediately disappears while remaining group member and preserving completions
        assert (
            client.patch(
                f"/api/study-groups/{gid}/consent",
                json={"leaderboard_opt_in": False},
                headers=_auth_headers(member),
            ).status_code
            == 200
        )
        lb_out = client.get(f"/api/study-groups/{gid}/leaderboard", headers=_auth_headers(member)).json()
        assert lb_out["opted_in_count"] == 0
        assert lb_out["entries"] == []
        assert lb_out["current_user_opt_in"] is False
        assert lb_out["group"]["member_count"] == 2  # still a member!
        assert len(db_session.scalars(select(LeafCompletionRecord)).all()) == 1

        # Owner updating /consent ONLY changes owner's own consent, never member's
        client.patch(f"/api/study-groups/{gid}/consent", json={"leaderboard_opt_in": True}, headers=_auth_headers(owner))
        m_row = db_session.scalars(
            select(StudyGroupMemberRecord).where(
                StudyGroupMemberRecord.group_id == gid,
                StudyGroupMemberRecord.user_id == member.id,
            )
        ).first()
        assert m_row.leaderboard_opt_in is False

    def test_rotate_code_owner_only_and_invalidates_old_code(self, client, db_session):
        owner = _create_user(db_session, "usr_rot_1", "Owner", "r1@example.edu")
        member = _create_user(db_session, "usr_rot_2", "Member", "r2@example.edu")
        newcomer = _create_user(db_session, "usr_rot_3", "Newcomer", "r3@example.edu")

        grp = client.post("/api/study-groups", json={"name": "Rotate Pod"}, headers=_auth_headers(owner)).json()
        gid = grp["id"]
        old_code = grp["invite_code"]
        client.post("/api/study-groups/join", json={"invite_code": old_code}, headers=_auth_headers(member))

        # Ordinary member forbidden (403)
        assert client.post(f"/api/study-groups/{gid}/rotate-code", headers=_auth_headers(member)).status_code == 403

        # Owner rotates -> new code generated, old code immediately 404
        rot_res = client.post(f"/api/study-groups/{gid}/rotate-code", headers=_auth_headers(owner))
        assert rot_res.status_code == 200
        new_code = rot_res.json()["invite_code"]
        assert new_code != old_code
        assert len(new_code) == INVITE_CODE_LENGTH

        assert (
            client.post("/api/study-groups/join", json={"invite_code": old_code}, headers=_auth_headers(newcomer)).status_code
            == 404
        )
        assert (
            client.post("/api/study-groups/join", json={"invite_code": new_code}, headers=_auth_headers(newcomer)).status_code
            == 200
        )

    def test_leave_transfers_ownership_and_final_leave_deletes_group_without_touching_academics(self, client, db_session):
        t0 = datetime(2026, 12, 1, 10, 0, 0, tzinfo=timezone.utc)
        u_owner = _create_user(db_session, "usr_lv_1", "Owner", "lv1@example.edu")
        u_early = _create_user(db_session, "usr_lv_2", "Early", "lv2@example.edu")
        u_late = _create_user(db_session, "usr_lv_3", "Late", "lv3@example.edu")

        syl = _build_syllabus("syl_lv_keep", enrolled_leaf_count=1)
        save_syllabus(db_session, syl, user_id=u_owner.id)
        db_session.add(LeafCompletionRecord(syllabus_id=syl.id, leaf_id=f"{syl.id}_enr_0"))
        db_session.commit()

        grp = client.post("/api/study-groups", json={"name": "Lifecycle Pod"}, headers=_auth_headers(u_owner)).json()
        gid = grp["id"]
        client.post("/api/study-groups/join", json={"invite_code": grp["invite_code"]}, headers=_auth_headers(u_early))
        client.post("/api/study-groups/join", json={"invite_code": grp["invite_code"]}, headers=_auth_headers(u_late))

        # Force deterministic join timestamps so u_early is earliest
        m_early = db_session.scalars(
            select(StudyGroupMemberRecord).where(
                StudyGroupMemberRecord.group_id == gid, StudyGroupMemberRecord.user_id == u_early.id
            )
        ).first()
        m_late = db_session.scalars(
            select(StudyGroupMemberRecord).where(
                StudyGroupMemberRecord.group_id == gid, StudyGroupMemberRecord.user_id == u_late.id
            )
        ).first()
        m_early.joined_at = t0 + timedelta(minutes=1)
        m_late.joined_at = t0 + timedelta(minutes=5)
        db_session.commit()

        # Owner leaves -> u_early becomes owner, group stays, owner's academic syllabus intact
        res_owner_leave = client.delete(f"/api/study-groups/{gid}/leave", headers=_auth_headers(u_owner))
        assert res_owner_leave.status_code == 200
        assert res_owner_leave.json()["new_owner_promoted"] is True
        assert res_owner_leave.json()["group_deleted"] is False

        db_session.expire_all()
        grp_rec = db_session.get(StudyGroupRecord, gid)
        assert grp_rec.owner_user_id == u_early.id
        assert client.get(f"/api/study-groups/{gid}/leaderboard", headers=_auth_headers(u_owner)).status_code == 404
        assert db_session.get(SyllabusRecord, syl.id) is not None

        # Non-owner u_late leaves
        res_late_leave = client.delete(f"/api/study-groups/{gid}/leave", headers=_auth_headers(u_late))
        assert res_late_leave.status_code == 200
        assert res_late_leave.json()["group_deleted"] is False

        # Final owner u_early leaves -> group deleted cleanly
        res_final_leave = client.delete(f"/api/study-groups/{gid}/leave", headers=_auth_headers(u_early))
        assert res_final_leave.status_code == 200
        assert res_final_leave.json()["group_deleted"] is True
        db_session.expire_all()
        assert db_session.get(StudyGroupRecord, gid) is None

    def test_user_deletion_cascades_cleanly(self, db_session):
        u_own = _create_user(db_session, "usr_cas_1", "Cascade Owner", "cas1@example.edu")
        u_mem = _create_user(db_session, "usr_cas_2", "Cascade Member", "cas2@example.edu")
        u_own_id = u_own.id
        u_mem_id = u_mem.id
        gid = "grp_cas_1"

        grp = StudyGroupRecord(
            id=gid,
            name="Cascade Group",
            invite_code="CASC2345",
            owner_user_id=u_own_id,
            max_members=10,
        )
        db_session.add(grp)
        db_session.flush()
        db_session.add(StudyGroupMemberRecord(group_id=gid, user_id=u_own_id, role="owner", leaderboard_opt_in=False))
        db_session.add(StudyGroupMemberRecord(group_id=gid, user_id=u_mem_id, role="member", leaderboard_opt_in=True))
        db_session.commit()

        # Deleting member removes membership but preserves group
        db_session.execute(delete(UserRecord).where(UserRecord.id == u_mem_id))
        db_session.commit()
        db_session.expire_all()
        assert db_session.get(StudyGroupRecord, gid) is not None
        assert (
            len(
                db_session.scalars(
                    select(StudyGroupMemberRecord).where(StudyGroupMemberRecord.group_id == gid)
                ).all()
            )
            == 1
        )

        # Deleting owner cascades cleanly to group and remaining memberships
        db_session.execute(delete(UserRecord).where(UserRecord.id == u_own_id))
        db_session.commit()
        db_session.expire_all()
        assert db_session.scalar(select(StudyGroupRecord).where(StudyGroupRecord.id == gid)) is None
        assert (
            db_session.scalars(
                select(StudyGroupMemberRecord).where(StudyGroupMemberRecord.group_id == gid)
            ).all()
            == []
        )


class TestRateLimitingAndMigration:
    """Tests for bounded sliding-window rate limiting and idempotent SQLite migrations."""

    def test_rate_limiting_returns_429_with_retry_after(self, client, db_session):
        u = _create_user(db_session, "usr_rl_1", "Rate Limited", "rl@example.edu")
        headers = _auth_headers(u)

        for _ in range(RATE_LIMIT_JOIN_PER_MIN):
            r = client.post("/api/study-groups/join", json={"invite_code": "ZZZZ9999"}, headers=headers)
            assert r.status_code == 404

        blocked = client.post("/api/study-groups/join", json={"invite_code": "ZZZZ9999"}, headers=headers)
        assert blocked.status_code == 429
        assert "Retry-After" in blocked.headers

        # Rotate code rate limit
        study_group_rate_limiter.reset()
        grp = client.post("/api/study-groups", json={"name": "RL Pod"}, headers=headers).json()
        gid = grp["id"]
        for _ in range(RATE_LIMIT_ROTATE_PER_MIN):
            assert client.post(f"/api/study-groups/{gid}/rotate-code", headers=headers).status_code == 200
        rot_blocked = client.post(f"/api/study-groups/{gid}/rotate-code", headers=headers)
        assert rot_blocked.status_code == 429

        # Create rate limit
        study_group_rate_limiter.reset()
        u2 = _create_user(db_session, "usr_rl_2", "Creator", "rl2@example.edu")
        h2 = _auth_headers(u2)
        for i in range(RATE_LIMIT_CREATE_PER_MIN):
            r = client.post("/api/study-groups", json={"name": f"RL {i}"}, headers=h2)
            assert r.status_code in (201, 409)  # hits user max groups (10) first, then bucket still consumes
        # Test raw bucket enforcement cleanly
        study_group_rate_limiter.reset()
        for _ in range(RATE_LIMIT_CREATE_PER_MIN):
            study_group_rate_limiter.check_and_consume("create:unit", RATE_LIMIT_CREATE_PER_MIN, 60.0)
        from backend.app.services.study_groups import StudyGroupRateLimitError
        with pytest.raises(StudyGroupRateLimitError):
            study_group_rate_limiter.check_and_consume("create:unit", RATE_LIMIT_CREATE_PER_MIN, 60.0)

    def test_existing_database_migration_and_constraints(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = os.path.join(tmpdir, "legacy_upgrade.db")
            # Simulate pre-Phase-21 SQLite database containing existing user and syllabus rows
            raw_conn = sqlite3.connect(db_path)
            raw_conn.execute(
                """
                CREATE TABLE users (
                    id VARCHAR(64) PRIMARY KEY,
                    google_sub VARCHAR(255) UNIQUE NOT NULL,
                    email VARCHAR(255) NOT NULL,
                    name VARCHAR(255) NOT NULL,
                    picture_url VARCHAR(2048),
                    created_at DATETIME NOT NULL,
                    last_login_at DATETIME NOT NULL
                )
                """
            )
            raw_conn.execute(
                """
                CREATE TABLE syllabi (
                    id VARCHAR(64) PRIMARY KEY,
                    user_id VARCHAR(64),
                    title VARCHAR(255) NOT NULL,
                    source_filename VARCHAR(255) NOT NULL,
                    hierarchy_json TEXT NOT NULL,
                    created_at DATETIME NOT NULL,
                    updated_at DATETIME NOT NULL
                )
                """
            )
            now_iso = datetime.now(timezone.utc).isoformat()
            raw_conn.execute(
                "INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, ?)",
                ("legacy_u1", "legacy_sub_1", "legacy@example.edu", "Legacy Student", None, now_iso, now_iso),
            )
            raw_conn.execute(
                "INSERT INTO syllabi VALUES (?, ?, ?, ?, ?, ?, ?)",
                ("legacy_syl_1", "legacy_u1", "Legacy Syllabus", "legacy.pdf", "{}", now_iso, now_iso),
            )
            raw_conn.commit()
            raw_conn.close()

            eng = create_db_engine(f"sqlite:///{db_path}")
            # Run init_db twice to verify idempotency and data preservation
            init_db(eng)
            init_db(eng)

            SessionMaker = sessionmaker(autocommit=False, autoflush=False, bind=eng)
            with SessionMaker() as s:
                assert s.execute(text("PRAGMA foreign_keys")).scalar() == 1
                assert s.execute(text("SELECT COUNT(*) FROM users WHERE id = 'legacy_u1'")).scalar() == 1
                assert s.execute(text("SELECT COUNT(*) FROM syllabi WHERE id = 'legacy_syl_1'")).scalar() == 1

                # Verify unique invite_code constraint
                s.add(
                    StudyGroupRecord(
                        id="grp_mig_1",
                        name="Mig 1",
                        invite_code="MIGR2345",
                        owner_user_id="legacy_u1",
                        max_members=10,
                    )
                )
                s.commit()

                s.add(
                    StudyGroupRecord(
                        id="grp_mig_2",
                        name="Mig 2",
                        invite_code="MIGR2345",
                        owner_user_id="legacy_u1",
                        max_members=10,
                    )
                )
                with pytest.raises(IntegrityError):
                    s.commit()
                s.rollback()

                # Verify unique (group_id, user_id) constraint
                s.add(StudyGroupMemberRecord(group_id="grp_mig_1", user_id="legacy_u1", role="owner"))
                s.commit()
                s.add(StudyGroupMemberRecord(group_id="grp_mig_1", user_id="legacy_u1", role="member"))
                with pytest.raises(IntegrityError):
                    s.commit()
                s.rollback()

            eng.dispose()
