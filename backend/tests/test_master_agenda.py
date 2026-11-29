"""Comprehensive Unit and API Tests for Phase 17 — Cycle B:
Multi-Syllabus Master Daily Agenda & Cross-Course Study Planner
"""

from datetime import date, datetime, timedelta, timezone
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.database import (
    create_practice_question,
    delete_syllabus,
    get_completed_leaf_ids,
    save_syllabus,
)
from backend.app.models import (
    LeafCompletionRecord,
    MockExamAttempt,
    PracticeQuestion,
    RevisionSchedule,
    TargetDeadline,
)
from backend.app.schemas import (
    AcademicYear,
    HierarchicalSyllabus,
    Module,
    PracticeQuestionCreate,
    Semester,
    Subject,
    Subtopic,
)


@pytest.fixture
def multi_syllabus_fixtures(db_session):
    """Fixture creating two distinct syllabi with enrolled and unenrolled courses."""
    # Syllabus 1: Computer Science
    syl_cs = HierarchicalSyllabus(
        id="syl_cs_master",
        title="B.Tech Computer Science",
        source_filename="cs_curriculum.pdf",
        schema_version=2,
        years=[
            AcademicYear(
                id="yr_cs_1",
                title="Year 1",
                order_index=0,
                semesters=[
                    Semester(
                        id="sem_cs_1",
                        title="Semester 1",
                        order_index=0,
                        subjects=[
                            Subject(
                                id="subj_cs_algo",
                                code="CS101",
                                title="Algorithms & Data Structures",
                                is_enrolled=True,
                                enrollment_status="mandatory",
                                modules=[
                                    Module(
                                        id="mod_cs_dp",
                                        title="Dynamic Programming",
                                        topics=[
                                            Subtopic(
                                                id="top_cs_knapsack",
                                                title="0/1 Knapsack Problem",
                                                source_text="Knapsack dynamic programming formulations",
                                            ),
                                            Subtopic(
                                                id="top_cs_lcs",
                                                title="Longest Common Subsequence",
                                                source_text="LCS algorithm formulations",
                                            ),
                                        ],
                                    ),
                                    Module(
                                        id="mod_cs_graphs",
                                        title="Graph Algorithms",
                                        topics=[
                                            Subtopic(
                                                id="top_cs_dijkstra",
                                                title="Dijkstra Shortest Path",
                                                source_text="Dijkstra shortest path",
                                            ),
                                        ],
                                    ),
                                ],
                            ),
                            Subject(
                                id="subj_cs_quantum",
                                code="CS401",
                                title="Quantum Computing",
                                is_enrolled=False,
                                is_elective=True,
                                enrollment_status="excluded",
                                modules=[
                                    Module(
                                        id="mod_cs_qubits",
                                        title="Qubits & Superposition",
                                        topics=[
                                            Subtopic(
                                                id="top_cs_bloch",
                                                title="Bloch Sphere",
                                                source_text="Quantum mechanics Bloch sphere representations",
                                            ),
                                        ],
                                    ),
                                ],
                            ),
                        ],
                    ),
                ],
            ),
        ],
    )

    # Syllabus 2: Mathematics
    syl_math = HierarchicalSyllabus(
        id="syl_math_master",
        title="B.Sc Mathematics",
        source_filename="math_curriculum.pdf",
        schema_version=2,
        years=[
            AcademicYear(
                id="yr_math_1",
                title="Year 1",
                order_index=0,
                semesters=[
                    Semester(
                        id="sem_math_1",
                        title="Semester 1",
                        order_index=0,
                        subjects=[
                            Subject(
                                id="subj_math_calc",
                                code="MATH101",
                                title="Calculus & Analysis",
                                is_enrolled=True,
                                enrollment_status="mandatory",
                                modules=[
                                    Module(
                                        id="mod_math_integration",
                                        title="Integral Calculus",
                                        topics=[
                                            Subtopic(
                                                id="top_math_riemann",
                                                title="Riemann Sums",
                                                source_text="Definite integrals and Riemann sums",
                                            ),
                                            Subtopic(
                                                id="top_math_ftc",
                                                title="Fundamental Theorem of Calculus",
                                                source_text="Calculus fundamental theorem",
                                            ),
                                        ],
                                    ),
                                ],
                            ),
                        ],
                    ),
                ],
            ),
        ],
    )

    save_syllabus(db_session, syl_cs)
    save_syllabus(db_session, syl_math)

    yield syl_cs, syl_math

    try:
        delete_syllabus(db_session, syl_cs.id)
    except Exception:
        pass
    try:
        delete_syllabus(db_session, syl_math.id)
    except Exception:
        pass


def test_master_daily_agenda_cross_syllabus_aggregation(client: TestClient, db_session, multi_syllabus_fixtures):
    """Test aggregation of candidates across multiple syllabi into one master agenda."""
    syl_cs, syl_math = multi_syllabus_fixtures
    now = datetime.now(timezone.utc)
    today = now.date()

    # 1. P1 in syl_cs: Urgent deadline on subj_cs_algo (due in 2 days)
    dl = TargetDeadline(
        syllabus_id=syl_cs.id,
        node_id="subj_cs_algo",
        node_type="subject",
        target_date=today + timedelta(days=2),
        created_at=now,
    )
    db_session.add(dl)

    # 2. P2 in syl_math: Due SM-2 review on top_math_riemann
    rev = RevisionSchedule(
        syllabus_id=syl_math.id,
        leaf_id="top_math_riemann",
        repetition_count=2,
        interval_days=3,
        ease_factor=2.5,
        last_reviewed_at=now - timedelta(days=5),
        next_review_date=today - timedelta(days=2),  # 2 days overdue
    )
    db_session.add(rev)

    # 3. P3 in syl_cs: Low mock exam attempt (< 70%) on mod_cs_graphs
    att = MockExamAttempt(
        id="att_cs_graphs_low",
        syllabus_id=syl_cs.id,
        node_id="mod_cs_graphs",
        node_title="Graph Algorithms",
        total_questions=5,
        correct_count=2,
        partial_count=1,
        incorrect_count=2,
        score_percent=50.0,
        total_marks=5.0,
        earned_marks=2.5,
        duration_seconds=300,
        time_limit_minutes=15,
        payload_hash="a" * 64,
        completed_at=now - timedelta(hours=3),
    )
    db_session.add(att)

    # 4. P4 in syl_math: Practice questions needing practice on top_math_ftc
    pq = PracticeQuestion(
        id="pq_math_ftc",
        syllabus_id=syl_math.id,
        node_id="top_math_ftc",
        question_text="State and prove the Fundamental Theorem of Calculus.",
        answer_notes="Derivative of integral is integrand.",
        source_quote="Calculus fundamental theorem",
        readiness_status="needs_practice",
        difficulty="medium",
        created_at=now,
    )
    db_session.add(pq)
    db_session.commit()

    # Request master agenda
    res = client.get("/api/agenda/master?daily_minutes=90")
    assert res.status_code == 200
    data = res.json()

    assert data["syllabi_evaluated"] >= 2
    assert data["daily_target_minutes"] == 90
    assert data["allocated_minutes"] == 75  # 3 * 25m Pomodoro blocks
    assert data["scheduled_items_count"] == 3
    assert data["total_pending_items"] >= 4

    items = data["items"]
    # Verify items contain both syllabi
    syllabi_in_items = {it["syllabus_id"] for it in items}
    assert syl_cs.id in syllabi_in_items
    assert syl_math.id in syllabi_in_items

    # Verify canonical priority ordering: P1 -> P2 -> P3 -> P4
    ranks = [it["priority_rank"] for it in items]
    assert ranks == sorted(ranks), f"Items not sorted by priority rank: {ranks}"

    # Verify first item is P1 (urgent deadline from CS)
    assert items[0]["priority"] == "urgent_deadline"
    assert items[0]["priority_rank"] == 1
    assert items[0]["syllabus_id"] == syl_cs.id

    # Verify per-syllabus summaries
    summaries = {s["syllabus_id"]: s for s in data["per_syllabus_summary"]}
    assert syl_cs.id in summaries
    assert syl_math.id in summaries
    assert summaries[syl_cs.id]["urgent_deadline_count"] >= 1
    assert summaries[syl_math.id]["due_revision_count"] >= 1


def test_mock_exam_score_boundary_and_latest_attempt_overriding(client: TestClient, db_session, multi_syllabus_fixtures):
    """
    Verify:
    1. A mock exam scoring exactly 70.0% does NOT qualify for P3.
    2. The latest attempt completely overrides earlier attempts for the same node.
    """
    syl_cs, _ = multi_syllabus_fixtures
    now = datetime.now(timezone.utc)

    # Node 1: mod_cs_dp scored exactly 70.0% -> should NOT qualify for P3
    att_exact_70 = MockExamAttempt(
        id="att_exact_70",
        syllabus_id=syl_cs.id,
        node_id="mod_cs_dp",
        node_title="Dynamic Programming",
        total_questions=10,
        correct_count=7,
        partial_count=0,
        incorrect_count=3,
        score_percent=70.0,
        duration_seconds=500,
        time_limit_minutes=20,
        payload_hash="a" * 64,
        completed_at=now - timedelta(hours=2),
    )
    db_session.add(att_exact_70)

    # Node 2: top_cs_dijkstra had an old attempt at 40.0% but recent attempt at 85.0% -> should NOT qualify for P3
    att_old_low = MockExamAttempt(
        id="att_old_low",
        syllabus_id=syl_cs.id,
        node_id="top_cs_dijkstra",
        node_title="Dijkstra Shortest Path",
        total_questions=5,
        correct_count=2,
        partial_count=0,
        incorrect_count=3,
        score_percent=40.0,
        duration_seconds=200,
        time_limit_minutes=10,
        payload_hash="b" * 64,
        completed_at=now - timedelta(days=2),
    )
    att_new_high = MockExamAttempt(
        id="att_new_high",
        syllabus_id=syl_cs.id,
        node_id="top_cs_dijkstra",
        node_title="Dijkstra Shortest Path",
        total_questions=5,
        correct_count=4,
        partial_count=1,
        incorrect_count=0,
        score_percent=85.0,
        duration_seconds=220,
        time_limit_minutes=10,
        payload_hash="c" * 64,
        completed_at=now - timedelta(hours=1),
    )
    db_session.add(att_old_low)
    db_session.add(att_new_high)

    # Node 3: top_cs_knapsack had an old attempt at 95.0% but recent attempt at 55.0% -> DOES qualify for P3!
    att_old_high = MockExamAttempt(
        id="att_old_high",
        syllabus_id=syl_cs.id,
        node_id="top_cs_knapsack",
        node_title="0/1 Knapsack Problem",
        total_questions=4,
        correct_count=4,
        partial_count=0,
        incorrect_count=0,
        score_percent=95.0,
        duration_seconds=180,
        time_limit_minutes=10,
        payload_hash="d" * 64,
        completed_at=now - timedelta(days=3),
    )
    att_new_low = MockExamAttempt(
        id="att_new_low",
        syllabus_id=syl_cs.id,
        node_id="top_cs_knapsack",
        node_title="0/1 Knapsack Problem",
        total_questions=4,
        correct_count=2,
        partial_count=0,
        incorrect_count=2,
        score_percent=55.0,
        duration_seconds=190,
        time_limit_minutes=10,
        payload_hash="e" * 64,
        completed_at=now - timedelta(minutes=30),
    )
    db_session.add(att_old_high)
    db_session.add(att_new_low)
    db_session.commit()

    res = client.get(f"/api/agenda/master?syllabus_ids={syl_cs.id}")
    assert res.status_code == 200
    data = res.json()

    p3_items = [it for it in data["items"] if "low_mock_exam" in it["task_reasons"]]
    p3_node_ids = {it["node_id"] for it in p3_items}

    # Exactly 70% must NOT be present as low_mock_exam
    assert "mod_cs_dp" not in p3_node_ids, "Score of exactly 70.0% should not qualify for P3"
    # Overridden old low attempt (now 85%) must NOT be present
    assert "top_cs_dijkstra" not in p3_node_ids, "Recent score >= 70% should override older low score"
    # Recent low attempt (55%) MUST be present
    assert "top_cs_knapsack" in p3_node_ids, "Recent low score < 70% must qualify for P3"

    knapsack_item = next(it for it in p3_items if it["node_id"] == "top_cs_knapsack")
    assert knapsack_item["latest_exam_score"] == 55.0


def test_elective_exclusion_in_master_agenda(client: TestClient, db_session, multi_syllabus_fixtures):
    """Verify that unenrolled elective nodes NEVER appear in master agenda."""
    syl_cs, _ = multi_syllabus_fixtures
    now = datetime.now(timezone.utc)

    # Add low mock exam attempt and needs_practice questions to unenrolled topic top_cs_bloch
    att_elective = MockExamAttempt(
        id="att_elective_low",
        syllabus_id=syl_cs.id,
        node_id="top_cs_bloch",
        node_title="Bloch Sphere",
        total_questions=5,
        correct_count=1,
        partial_count=0,
        incorrect_count=4,
        score_percent=20.0,
        duration_seconds=150,
        time_limit_minutes=10,
        payload_hash="f" * 64,
        completed_at=now,
    )
    pq_elective = PracticeQuestion(
        id="pq_elective_q",
        syllabus_id=syl_cs.id,
        node_id="top_cs_bloch",
        question_text="Derive the coordinates on the Bloch sphere.",
        answer_notes="Coordinates derive from state coefficients.",
        source_quote="Bloch sphere",
        readiness_status="needs_practice",
        difficulty="hard",
        created_at=now,
    )
    db_session.add(att_elective)
    db_session.add(pq_elective)
    db_session.commit()

    res = client.get(f"/api/agenda/master?syllabus_ids={syl_cs.id}")
    assert res.status_code == 200
    data = res.json()

    # top_cs_bloch and mod_cs_qubits must NOT appear in master agenda
    node_ids = {it["node_id"] for it in data["items"]}
    assert "top_cs_bloch" not in node_ids
    assert "mod_cs_qubits" not in node_ids
    assert "subj_cs_quantum" not in node_ids


def test_cross_queue_deduplication_and_priority_elevation(client: TestClient, db_session, multi_syllabus_fixtures):
    """
    Verify that when a single node qualifies for multiple tiers (e.g. P1, P2, P3, P4):
    1. It is deduplicated into exactly one task item.
    2. Its priority is elevated to the highest qualifying tier (P1).
    3. All qualifying reasons are preserved in task_reasons in canonical priority order.
    """
    syl_cs, _ = multi_syllabus_fixtures
    now = datetime.now(timezone.utc)
    today = now.date()
    target_node = "top_cs_knapsack"

    # 1. P1: Urgent deadline on subject
    dl = TargetDeadline(
        syllabus_id=syl_cs.id,
        node_id="subj_cs_algo",
        node_type="subject",
        target_date=today + timedelta(days=1),
        created_at=now,
    )
    db_session.add(dl)

    # 2. P2: SM-2 review due
    rev = RevisionSchedule(
        syllabus_id=syl_cs.id,
        leaf_id=target_node,
        repetition_count=1,
        interval_days=1,
        ease_factor=2.5,
        last_reviewed_at=now - timedelta(days=3),
        next_review_date=today - timedelta(days=1),
    )
    db_session.add(rev)

    # 3. P3: Low mock exam score
    att = MockExamAttempt(
        id="att_dedup_low",
        syllabus_id=syl_cs.id,
        node_id=target_node,
        node_title="0/1 Knapsack Problem",
        total_questions=5,
        correct_count=1,
        partial_count=0,
        incorrect_count=4,
        score_percent=20.0,
        duration_seconds=200,
        time_limit_minutes=10,
        payload_hash="g" * 64,
        completed_at=now - timedelta(hours=1),
    )
    db_session.add(att)

    # 4. P4: Weak practice question
    pq = PracticeQuestion(
        id="pq_dedup_weak",
        syllabus_id=syl_cs.id,
        node_id=target_node,
        question_text="Explain optimal substructure in knapsack.",
        answer_notes="Subproblems exhibit optimal substructure.",
        source_quote="Knapsack dynamic programming formulations",
        readiness_status="needs_practice",
        difficulty="medium",
        created_at=now,
    )
    db_session.add(pq)
    db_session.commit()

    res = client.get(f"/api/agenda/master?syllabus_ids={syl_cs.id}")
    assert res.status_code == 200
    data = res.json()

    # Find items for target_node
    matching = [it for it in data["items"] if it["node_id"] == target_node]
    assert len(matching) == 1, f"Expected exactly 1 deduplicated item for {target_node}, found {len(matching)}"

    item = matching[0]
    # Elevated to P1
    assert item["priority"] == "urgent_deadline"
    assert item["priority_rank"] == 1
    # All reasons preserved in canonical order
    assert item["task_reasons"] == ["urgent_deadline", "sm2_due", "low_mock_exam", "weak_question"]
    assert item["latest_exam_score"] == 20.0
    assert item["next_review_date"] is not None
    assert item["due_date"] is not None


def test_budget_allocation_and_unscheduled_retention(client: TestClient, db_session, multi_syllabus_fixtures):
    """
    Verify budget allocation:
    - 90 minutes -> 3 blocks of 25m = 75m allocated.
    - Tasks 0..2 have is_scheduled=True, allocated_minutes=25, allocation_order=1..3.
    - Remaining tasks have is_scheduled=False, allocated_minutes=0, allocation_order=None.
    - All tasks remain in items.
    """
    syl_cs, syl_math = multi_syllabus_fixtures
    now = datetime.now(timezone.utc)

    # Create 5 weak question tasks
    for i, (syl_id, node_id) in enumerate([
        (syl_cs.id, "top_cs_knapsack"),
        (syl_cs.id, "top_cs_lcs"),
        (syl_cs.id, "top_cs_dijkstra"),
        (syl_math.id, "top_math_riemann"),
        (syl_math.id, "top_math_ftc"),
    ]):
        db_session.add(
            PracticeQuestion(
                id=f"pq_budget_{i}",
                syllabus_id=syl_id,
                node_id=node_id,
                question_text=f"Question {i}",
                answer_notes="Notes",
                source_quote="Quote",
                readiness_status="needs_practice",
                difficulty="medium",
                created_at=now,
            )
        )
    db_session.commit()

    res = client.get(f"/api/agenda/master?daily_minutes=90&syllabus_ids={syl_cs.id},{syl_math.id}")
    assert res.status_code == 200
    data = res.json()

    assert data["daily_target_minutes"] == 90
    assert data["allocated_minutes"] == 75
    assert data["scheduled_items_count"] == 3
    assert data["unscheduled_items_count"] == 2
    assert data["total_pending_items"] == 5

    items = data["items"]
    assert len(items) == 5

    # Check first 3 are scheduled
    for i in range(3):
        assert items[i]["is_scheduled"] is True
        assert items[i]["allocated_minutes"] == 25
        assert items[i]["allocation_order"] == i + 1

    # Check last 2 are unscheduled but retained
    for i in range(3, 5):
        assert items[i]["is_scheduled"] is False
        assert items[i]["allocated_minutes"] == 0
        assert items[i]["allocation_order"] is None


def test_master_agenda_leaf_completion_isolation(client: TestClient, db_session, multi_syllabus_fixtures):
    """Strictly verify that computing the master agenda causes ZERO leaf completions or database mutations."""
    syl_cs, _ = multi_syllabus_fixtures
    now = datetime.now(timezone.utc)

    # Initial completion count
    init_completions = db_session.scalars(select(LeafCompletionRecord)).all()
    init_count = len(init_completions)

    # Run master agenda computation multiple times with various parameters
    res1 = client.get("/api/agenda/master?daily_minutes=60")
    assert res1.status_code == 200

    res2 = client.get(f"/api/agenda/master?daily_minutes=120&syllabus_ids={syl_cs.id}")
    assert res2.status_code == 200

    # Final completion count must be strictly identical
    final_completions = db_session.scalars(select(LeafCompletionRecord)).all()
    assert len(final_completions) == init_count, "Master agenda must never mutate leaf completions!"


def test_master_agenda_validation_and_not_found(client: TestClient, multi_syllabus_fixtures):
    """Test boundary validation on daily_minutes and handling of unknown syllabus IDs."""
    # daily_minutes < 30
    res = client.get("/api/agenda/master?daily_minutes=20")
    assert res.status_code == 422

    # daily_minutes > 360
    res = client.get("/api/agenda/master?daily_minutes=400")
    assert res.status_code == 422

    # Unknown syllabus_id
    res = client.get("/api/agenda/master?syllabus_ids=syl_does_not_exist")
    assert res.status_code == 404
