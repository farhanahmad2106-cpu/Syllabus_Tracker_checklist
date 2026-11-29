"""
Comprehensive unit and integration test suite for Curriculum Comparison,
Transfer Credit Estimation & Prerequisite Gap Analyzer (Phase 18 — Cycle C).
"""

import json
import pytest
from sqlmodel import Session, select

from backend.app.services.auth_service import create_session_jwt
from backend.app.database import (
    SyllabusRecord,
    UserRecord,
    get_completed_leaf_ids,
    save_syllabus,
    update_leaf_completion,
    upsert_google_user,
)
from backend.app.schemas import (
    AcademicYear,
    HierarchicalSyllabus,
    Module,
    Semester,
    Subject,
    Subtopic,
)
from backend.app.services.curriculum_compare import (
    DEFAULT_FULL_MATCH_THRESHOLD,
    DEFAULT_LEAF_THRESHOLD,
    DEFAULT_SUBJECT_THRESHOLD,
    character_trigram_similarity,
    compute_similarity,
    jaccard_similarity,
    normalize_academic_text,
    tokenize_academic_text,
)


# Helper to build a clean syllabus hierarchy
def make_test_syllabus(
    syllabus_id: str,
    title: str,
    subjects: list[Subject],
    user_id: str | None = None,
) -> HierarchicalSyllabus:
    return HierarchicalSyllabus(
        id=syllabus_id,
        title=title,
        years=[
            AcademicYear(
                id=f"yr_{syllabus_id}",
                title="Year 1",
                year_number=1,
                semesters=[
                    Semester(
                        id=f"sem_{syllabus_id}",
                        title="Semester 1",
                        semester_number=1,
                        subjects=subjects,
                    )
                ],
            )
        ],
        created_at="2026-01-01T00:00:00Z",
        updated_at="2026-01-01T00:00:00Z",
        source_filename=f"{syllabus_id}.pdf",
        schema_version=1,
    )


# =========================================================================
# 1. Similarity Engine Pure Unit Tests
# =========================================================================


def test_text_normalization():
    assert normalize_academic_text("  Computer Science 101: Data-Structures!  ") == "computer science 101 data structures"
    assert normalize_academic_text("Machine   Learning / AI & Deep-Learning") == "machine learning ai deep learning"
    assert normalize_academic_text("") == ""


def test_tokenization_and_technical_abbreviations():
    tokens = tokenize_academic_text("Introduction to SQL, OS Concepts and AI Fundamentals")
    # "introduction", "to", "and", "fundamentals" are stop words
    # "sql", "os", "ai" are preserved technical terms
    assert "sql" in tokens
    assert "os" in tokens
    assert "ai" in tokens
    assert "concepts" in tokens
    assert "introduction" not in tokens
    assert "to" not in tokens
    assert "and" not in tokens


def test_jaccard_and_trigram_similarity():
    # Identical
    assert jaccard_similarity(["data", "structures"], ["data", "structures"]) == 1.0
    assert character_trigram_similarity("algorithms", "algorithms") == 1.0

    # Disjoint
    assert jaccard_similarity(["history"], ["chemistry"]) == 0.0

    # Partial overlap
    j = jaccard_similarity(["data", "structures", "algorithms"], ["data", "structures"])
    assert 0.5 <= j <= 0.7


def test_compute_similarity_scoring():
    # Exact normalized title match
    assert compute_similarity("Operating Systems", "operating-systems") == 1.0

    # Exact course code match
    assert compute_similarity("Intro to CS", "Fundamentals of CS", code_a="CS-101", code_b="cs101") == 1.0

    # Substring containment boost
    sim = compute_similarity("Advanced Data Structures", "Data Structures")
    assert sim >= 0.70

    # Completely unrelated
    unrelated_sim = compute_similarity("World History", "Quantum Mechanics")
    assert unrelated_sim < 0.20


# =========================================================================
# 2. Hierarchical Matching & Overlap Mathematics Integration Tests
# =========================================================================


@pytest.fixture
def comparison_setup(db_session: Session):
    """
    Creates Source Syllabus (Prior Study) and Target Syllabus (Degree to follow).
    Source has:
      - CS101: Data Structures (4 credits) [Completed in history]
      - CS201: Web Engineering (3 credits) [Partially completed]
    Target has:
      - CS101: Data Structures & Algorithms (4 credits) -> Matches source CS101
      - CS301: Computer Networks (4 credits) -> Completely missing in source
      - ELEC1: Mobile Robotics (3 credits, elective excluded) -> Should be ignored
    """
    # 1. Source Syllabus
    src_subjects = [
        Subject(
            id="src_ds",
            code="CS101",
            title="Data Structures",
            credits=4.0,
            is_enrolled=True,
            enrollment_status="mandatory",
            modules=[
                Module(
                    id="src_mod_trees",
                    title="Binary Search Trees",
                    topics=[
                        Subtopic(id="src_leaf_bst", title="Binary Search Trees", source_text="BST note"),
                        Subtopic(id="src_leaf_avl", title="AVL Tree Rotations", source_text="AVL note"),
                    ],
                )
            ],
        ),
        Subject(
            id="src_web",
            code="CS201",
            title="Web Engineering",
            credits=3.0,
            is_enrolled=True,
            enrollment_status="mandatory",
            modules=[
                Module(
                    id="src_mod_http",
                    title="HTTP and REST APIs",
                    topics=[
                        Subtopic(id="src_leaf_http", title="HTTP Protocols", source_text="HTTP note"),
                    ],
                )
            ],
        ),
    ]
    src_syl = make_test_syllabus("syl_source", "State College Syllabus", src_subjects)
    save_syllabus(db_session, src_syl)

    # Mark Source leaves complete
    update_leaf_completion(db_session, src_syl, "src_leaf_bst", True)
    update_leaf_completion(db_session, src_syl, "src_leaf_avl", True)
    db_session.commit()
    # (src_leaf_http left uncompleted)

    # 2. Target Syllabus
    tgt_subjects = [
        Subject(
            id="tgt_dsa",
            code="CS101",
            title="Data Structures & Algorithms",
            credits=4.0,
            is_enrolled=True,
            enrollment_status="mandatory",
            modules=[
                Module(
                    id="tgt_mod_trees",
                    title="Binary Search Trees & AVL",
                    topics=[
                        Subtopic(id="tgt_leaf_bst", title="Binary Search Trees", source_text="BST target"),
                        Subtopic(id="tgt_leaf_avl", title="AVL Tree Rotations", source_text="AVL target"),
                    ],
                )
            ],
        ),
        Subject(
            id="tgt_net",
            code="CS301",
            title="Computer Networks",
            credits=4.0,
            is_enrolled=True,
            enrollment_status="mandatory",
            modules=[
                Module(
                    id="tgt_mod_tcp",
                    title="TCP/IP Architecture",
                    topics=[
                        Subtopic(id="tgt_leaf_tcp", title="TCP/IP Architecture", source_text="TCP target"),
                        Subtopic(id="tgt_leaf_routing", title="Routing Protocols", source_text="Routing target"),
                    ],
                )
            ],
        ),
        Subject(
            id="tgt_robotics_elective",
            code="ROB401",
            title="Robotics Elective",
            credits=3.0,
            is_elective=True,
            is_enrolled=False,
            enrollment_status="excluded",
            modules=[
                Module(
                    id="tgt_mod_kin",
                    title="Kinematics",
                    topics=[
                        Subtopic(id="tgt_leaf_kin", title="Kinematics", source_text="Kin target"),
                    ],
                )
            ],
        ),
    ]
    tgt_syl = make_test_syllabus("syl_target", "University B Degree Plan", tgt_subjects)
    save_syllabus(db_session, tgt_syl)

    return "syl_source", "syl_target"


def test_compare_analysis_endpoint_success(client, comparison_setup):
    src_id, tgt_id = comparison_setup
    payload = {
        "source_syllabus_id": src_id,
        "target_syllabus_id": tgt_id,
    }

    res = client.post("/api/syllabi/compare-analysis", json=payload)
    assert res.status_code == 200
    data = res.json()

    assert data["source_syllabus_id"] == src_id
    assert data["target_syllabus_id"] == tgt_id

    # Excluded elective must be omitted:
    # Target eligible subjects = 2 (CS101 DSA, CS301 Networks)
    # Total target credits = 4.0 + 4.0 = 8.0 (excluding 3.0 elective)
    assert data["eligible_target_subject_count"] == 2
    assert data["total_target_credits"] == 8.0

    # Overlap calculation:
    # Eligible target leaves = 2 (trees) + 2 (networks) = 4
    # Matched target leaves = 2 (BST and AVL)
    # 2 / 4 = 50.0%
    assert data["total_target_leaf_count"] == 4
    assert data["matched_target_leaf_count"] == 2
    assert data["overall_overlap_percent"] == 50.0

    # Transfer Credits:
    # CS101 DSA matched with 100% source completion -> 4.0 credits
    assert data["syllabus_equivalence_credits"] == 4.0
    assert data["completed_transfer_credits"] == 4.0
    assert data["estimated_transfer_credits"] == 4.0

    # Disclaimer present
    assert "Official transfer-credit decisions" in data["transfer_estimation_disclaimer"]

    # Subject Alignments
    assert len(data["subject_alignments"]) == 2
    align_dsa = next(a for a in data["subject_alignments"] if a["target_subject_id"] == "tgt_dsa")
    assert align_dsa["transfer_status"] == "full_match"
    assert align_dsa["source_subject_title"] == "Data Structures"
    assert align_dsa["source_completion_percent"] == 100.0

    align_net = next(a for a in data["subject_alignments"] if a["target_subject_id"] == "tgt_net")
    assert align_net["transfer_status"] == "missing_gap"
    assert align_net["source_subject_id"] is None

    # Curriculum Gaps
    gaps = data["curriculum_gaps"]
    assert len(gaps) >= 1
    # Missing course for Computer Networks must be high severity
    net_gap = next(g for g in gaps if g["target_subject_id"] == "tgt_net")
    assert net_gap["gap_type"] == "missing_subject"
    assert net_gap["gap_severity"] == "high"
    assert "tgt_leaf_tcp" in net_gap["missing_leaf_ids"]
    assert "tgt_leaf_routing" in net_gap["missing_leaf_ids"]


def test_compare_analysis_rejects_identical_ids(client, comparison_setup):
    src_id, _ = comparison_setup
    payload = {
        "source_syllabus_id": src_id,
        "target_syllabus_id": src_id,
    }
    res = client.post("/api/syllabi/compare-analysis", json=payload)
    assert res.status_code == 422


def test_compare_analysis_returns_404_for_nonexistent_syllabus(client, comparison_setup):
    src_id, _ = comparison_setup
    payload = {
        "source_syllabus_id": src_id,
        "target_syllabus_id": "syl_nonexistent_999",
    }
    res = client.post("/api/syllabi/compare-analysis", json=payload)
    assert res.status_code == 404


# =========================================================================
# 3. Multi-Tenant User Isolation & Guest Ownership Security Tests
# =========================================================================


def test_multi_tenant_user_isolation(client, db_session: Session):
    # Create User A and User B
    user_a = upsert_google_user(
        db_session,
        google_sub="sub_user_a",
        email="usera@uni.edu",
        name="User A",
    )
    user_b = upsert_google_user(
        db_session,
        google_sub="sub_user_b",
        email="userb@uni.edu",
        name="User B",
    )
    token_a = create_session_jwt(user_a)
    token_b = create_session_jwt(user_b)

    headers_a = {"Authorization": f"Bearer {token_a}"}
    headers_b = {"Authorization": f"Bearer {token_b}"}

    # Syllabus A1 and A2 belong to User A
    syl_a1 = make_test_syllabus("syl_a1", "Syllabus A1", [], user_id=user_a.id)
    syl_a2 = make_test_syllabus("syl_a2", "Syllabus A2", [], user_id=user_a.id)
    save_syllabus(db_session, syl_a1, user_id=user_a.id)
    save_syllabus(db_session, syl_a2, user_id=user_a.id)

    # Syllabus B1 belongs to User B
    syl_b1 = make_test_syllabus("syl_b1", "Syllabus B1", [], user_id=user_b.id)
    save_syllabus(db_session, syl_b1, user_id=user_b.id)

    # 1. User A can compare A1 and A2 -> 200 OK
    res_a = client.post(
        "/api/syllabi/compare-analysis",
        headers=headers_a,
        json={"source_syllabus_id": "syl_a1", "target_syllabus_id": "syl_a2"},
    )
    assert res_a.status_code == 200

    # 2. User A attempts to compare A1 with User B's syllabus B1 -> 404 (does not leak existence)
    res_cross = client.post(
        "/api/syllabi/compare-analysis",
        headers=headers_a,
        json={"source_syllabus_id": "syl_a1", "target_syllabus_id": "syl_b1"},
    )
    assert res_cross.status_code == 404

    # 3. User B attempts to compare A1 with B1 -> 404
    res_b_cross = client.post(
        "/api/syllabi/compare-analysis",
        headers=headers_b,
        json={"source_syllabus_id": "syl_a1", "target_syllabus_id": "syl_b1"},
    )
    assert res_b_cross.status_code == 404

    # 4. Guest user attempts to compare User A's syllabus -> 404
    res_guest = client.post(
        "/api/syllabi/compare-analysis",
        json={"source_syllabus_id": "syl_a1", "target_syllabus_id": "syl_a2"},
    )
    assert res_guest.status_code == 404


# =========================================================================
# 4. Read-Only Invariant Verification Test
# =========================================================================


def test_comparison_is_strictly_read_only(client, comparison_setup, db_session: Session):
    src_id, tgt_id = comparison_setup

    # Record database state prior to comparison
    src_rec_before = db_session.scalar(select(SyllabusRecord).where(SyllabusRecord.id == src_id))
    tgt_rec_before = db_session.scalar(select(SyllabusRecord).where(SyllabusRecord.id == tgt_id))
    assert src_rec_before is not None
    assert tgt_rec_before is not None

    src_json_before = src_rec_before.hierarchy_json
    tgt_json_before = tgt_rec_before.hierarchy_json
    src_completed_before = set(get_completed_leaf_ids(db_session, src_id))
    tgt_completed_before = set(get_completed_leaf_ids(db_session, tgt_id))

    # Execute analysis endpoint
    res = client.post(
        "/api/syllabi/compare-analysis",
        json={"source_syllabus_id": src_id, "target_syllabus_id": tgt_id},
    )
    assert res.status_code == 200

    # Refresh and assert unchanged database records
    db_session.expire_all()
    src_rec_after = db_session.scalar(select(SyllabusRecord).where(SyllabusRecord.id == src_id))
    tgt_rec_after = db_session.scalar(select(SyllabusRecord).where(SyllabusRecord.id == tgt_id))

    assert src_rec_after.hierarchy_json == src_json_before
    assert tgt_rec_after.hierarchy_json == tgt_json_before

    # Completion records must be completely untouched
    src_completed_after = set(get_completed_leaf_ids(db_session, src_id))
    tgt_completed_after = set(get_completed_leaf_ids(db_session, tgt_id))

    assert src_completed_after == src_completed_before
    assert tgt_completed_after == tgt_completed_before
    assert len(tgt_completed_after) == 0  # Target topics remain 100% unmutated
