"""Comprehensive Unit and API Tests for Phase 16:
- Cycle A: AI Exam Question & Mock Paper Generator
- Cycle B: Smart Daily Study Agenda & Weekly Study Planning
"""

from datetime import date, datetime, timedelta, timezone
from unittest.mock import MagicMock, patch
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.database import (
    create_practice_question,
    delete_syllabus,
    get_completed_leaf_ids,
    get_practice_questions,
    save_syllabus,
    update_leaf_completion,
)
from backend.app.models import PracticeQuestion, RevisionSchedule, TargetDeadline
from backend.app.schemas import (
    AcademicYear,
    HierarchicalSyllabus,
    Module,
    Semester,
    Subject,
    Subtopic,
)


@pytest.fixture
def phase16_syllabus() -> HierarchicalSyllabus:
    """Fixture providing a canonical 5-tier syllabus with mandatory and unenrolled elective courses."""
    return HierarchicalSyllabus(
        id="syl_phase16_test",
        title="B.Tech Computer Science - Phase 16 Test",
        source_filename="phase16_curriculum.pdf",
        schema_version=2,
        years=[
            AcademicYear(
                id="yr_p16",
                title="Year 1",
                order_index=0,
                semesters=[
                    Semester(
                        id="sem_p16",
                        title="Semester 1",
                        order_index=0,
                        subjects=[
                            # Mandatory Subject
                            Subject(
                                id="subj_algo",
                                code="CS101",
                                title="Algorithms & Data Structures",
                                is_enrolled=True,
                                enrollment_status="mandatory",
                                modules=[
                                    Module(
                                        id="mod_dp",
                                        title="Dynamic Programming",
                                        topics=[
                                            Subtopic(
                                                id="top_dp_knapsack",
                                                title="0/1 Knapsack Problem",
                                                source_text="Dynamic programming 0/1 knapsack optimal substructure and recurrence.",
                                            ),
                                            Subtopic(
                                                id="top_dp_lcs",
                                                title="Longest Common Subsequence",
                                                source_text="LCS table computation and backtracking optimal paths.",
                                            ),
                                        ],
                                    ),
                                    Module(
                                        id="mod_graphs",
                                        title="Graph Algorithms",
                                        topics=[
                                            Subtopic(
                                                id="top_dijkstra",
                                                title="Dijkstra Shortest Path",
                                                source_text="Single-source shortest path using priority queues and greedy edge relaxation.",
                                            ),
                                        ],
                                    ),
                                ],
                            ),
                            # Unenrolled Elective Subject
                            Subject(
                                id="subj_elective_quantum",
                                code="CS401",
                                title="Quantum Computing",
                                is_enrolled=False,
                                is_elective=True,
                                enrollment_status="excluded",
                                modules=[
                                    Module(
                                        id="mod_qbits",
                                        title="Qubits & Superposition",
                                        topics=[
                                            Subtopic(
                                                id="top_hadamard",
                                                title="Hadamard Gates",
                                                source_text="Hadamard transformation matrices and quantum state superposition.",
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


@pytest.fixture(autouse=True)
def mock_offline_llm():
    """Default to offline mode to test deterministic zero-hallucination fallback safely and quickly."""
    with patch("backend.app.services.question_generator.check_provider_status", return_value=(False, "ollama", "Offline", [])):
        yield


# ==============================================================================
# Cycle A Tests: Grounded Question Generation
# ==============================================================================

def test_generate_questions_for_module(client: TestClient, db_session, phase16_syllabus):
    """Test generating grounded questions for a Tier-4 Module."""
    save_syllabus(db_session, phase16_syllabus)

    payload = {
        "node_id": "mod_dp",
        "count": 3,
        "difficulty": "medium",
        "paper_label": "Midterm Mock",
        "exam_year": 2024,
    }

    res = client.post(f"/api/syllabus/{phase16_syllabus.id}/questions/generate", json=payload)
    assert res.status_code == 201, res.text
    data = res.json()
    assert data["generated_count"] >= 1
    assert len(data["questions"]) == data["generated_count"]
    assert data["generation_mode"] in ["llm", "deterministic_fallback"]

    # Verify each generated question
    for q in data["questions"]:
        assert q["node_id"] == "mod_dp"
        assert q["exam_year"] == 2024
        assert q["paper_label"] == "Midterm Mock"
        assert q["difficulty"] in ["easy", "medium", "hard"]
        assert q["created_by"] in ["llm", "deterministic_fallback"]
        assert q["readiness_status"] == "unattempted"
        assert len(q["question_text"]) > 10


def test_generate_questions_for_leaf_subtopic(client: TestClient, db_session, phase16_syllabus):
    """Test generating questions for a Tier-5 Subtopic Leaf."""
    save_syllabus(db_session, phase16_syllabus)

    payload = {
        "node_id": "top_dp_knapsack",
        "count": 2,
        "difficulty": "hard",
    }

    res = client.post(f"/api/syllabus/{phase16_syllabus.id}/questions/generate", json=payload)
    assert res.status_code == 201, res.text
    data = res.json()
    assert data["generated_count"] >= 1
    q = data["questions"][0]
    assert q["node_id"] == "top_dp_knapsack"
    assert q["difficulty"] == "hard"


def test_generate_questions_rejects_tier1_to_3_nodes(client: TestClient, db_session, phase16_syllabus):
    """Ensure Tier 1 (Year), Tier 2 (Semester), and Tier 3 (Subject) are rejected with 422."""
    save_syllabus(db_session, phase16_syllabus)

    for invalid_id in ["yr_p16", "sem_p16", "subj_algo"]:
        payload = {"node_id": invalid_id, "count": 2}
        res = client.post(f"/api/syllabus/{phase16_syllabus.id}/questions/generate", json=payload)
        assert res.status_code == 422, f"Expected 422 for node {invalid_id}, got {res.status_code}"


def test_generate_questions_rejects_foreign_and_unenrolled(client: TestClient, db_session, phase16_syllabus):
    """Ensure foreign nodes and unenrolled elective nodes are rejected with 422."""
    save_syllabus(db_session, phase16_syllabus)

    # Foreign node
    res = client.post(
        f"/api/syllabus/{phase16_syllabus.id}/questions/generate",
        json={"node_id": "non_existent_node_xyz", "count": 2},
    )
    assert res.status_code == 422

    # Unenrolled elective module
    res = client.post(
        f"/api/syllabus/{phase16_syllabus.id}/questions/generate",
        json={"node_id": "mod_qbits", "count": 2},
    )
    assert res.status_code == 422

    # Unenrolled elective leaf
    res = client.post(
        f"/api/syllabus/{phase16_syllabus.id}/questions/generate",
        json={"node_id": "top_hadamard", "count": 2},
    )
    assert res.status_code == 422


def test_generate_questions_count_boundaries(client: TestClient, db_session, phase16_syllabus):
    """Test validation constraints on count (must be between 1 and 10)."""
    save_syllabus(db_session, phase16_syllabus)

    # Count 0 -> 422
    res = client.post(
        f"/api/syllabus/{phase16_syllabus.id}/questions/generate",
        json={"node_id": "mod_dp", "count": 0},
    )
    assert res.status_code == 422

    # Count 15 -> 422
    res = client.post(
        f"/api/syllabus/{phase16_syllabus.id}/questions/generate",
        json={"node_id": "mod_dp", "count": 15},
    )
    assert res.status_code == 422


def test_question_generation_non_destructive_progress_isolation(client: TestClient, db_session, phase16_syllabus):
    """Generate questions and verify that leaf completion progress remains 0%."""
    save_syllabus(db_session, phase16_syllabus)

    # Verify initially 0 completed leaves
    completed_before = get_completed_leaf_ids(db_session, phase16_syllabus.id)
    assert len(completed_before) == 0

    # Generate 5 questions
    res = client.post(
        f"/api/syllabus/{phase16_syllabus.id}/questions/generate",
        json={"node_id": "top_dp_knapsack", "count": 3},
    )
    assert res.status_code == 201

    # Verify completions unchanged
    completed_after = get_completed_leaf_ids(db_session, phase16_syllabus.id)
    assert len(completed_after) == 0

    # Overall progress API still returns 0%
    prog_res = client.get(f"/api/syllabus/{phase16_syllabus.id}")
    assert prog_res.status_code == 200
    assert prog_res.json()["progress"]["progress_percent"] == 0.0
    assert prog_res.json()["progress"]["completed_leaves"] == 0


def test_generate_questions_with_mock_llm(client: TestClient, db_session, phase16_syllabus):
    """Test LLM generation path with mocked instructor/client."""
    from backend.app.services.question_generator import GroundedExamQuestionBatch, GroundedExamQuestionItem

    save_syllabus(db_session, phase16_syllabus)

    mock_batch = GroundedExamQuestionBatch(
        questions=[
            GroundedExamQuestionItem(
                question_text="Derive the dynamic programming recurrence relation for the 0/1 knapsack problem.",
                answer_notes="Let DP[i][w] be max value with i items and capacity w.",
                difficulty="medium",
                marks=8.0,
                source_quote="Dynamic programming 0/1 knapsack optimal substructure and recurrence.",
            )
        ]
    )

    mock_client = MagicMock()
    mock_client.chat.completions.create.return_value = mock_batch

    with patch("backend.app.services.question_generator.check_provider_status", return_value=(True, "ollama", "Online", ["qwen2.5:7b"])), \
         patch("backend.app.services.question_generator.resolve_extraction_client", return_value=(mock_client, "qwen2.5:7b", "ollama")):

        res = client.post(
            f"/api/syllabus/{phase16_syllabus.id}/questions/generate",
            json={"node_id": "top_dp_knapsack", "count": 1, "difficulty": "medium"},
        )
        assert res.status_code == 201, res.text
        data = res.json()
        assert data["generation_mode"] == "llm"
        assert data["generated_count"] == 1
        assert data["questions"][0]["created_by"] == "llm"
        assert "knapsack" in data["questions"][0]["question_text"].lower()


def test_question_generation_deduplication(client: TestClient, db_session, phase16_syllabus):
    """Test that regenerating questions on the same node deduplicates questions without error."""
    save_syllabus(db_session, phase16_syllabus)

    # First generation
    res1 = client.post(
        f"/api/syllabus/{phase16_syllabus.id}/questions/generate",
        json={"node_id": "top_dp_knapsack", "count": 2},
    )
    assert res1.status_code == 201
    count1 = res1.json()["generated_count"]

    # Second generation on same node
    res2 = client.post(
        f"/api/syllabus/{phase16_syllabus.id}/questions/generate",
        json={"node_id": "top_dp_knapsack", "count": 2},
    )
    assert res2.status_code == 201
    # Duplicate questions should be filtered out
    all_qs = get_practice_questions(db_session, phase16_syllabus.id, node_id="top_dp_knapsack")
    # Total count in database should equal distinct questions
    unique_texts = {q.question_text.strip().lower() for q in all_qs}
    assert len(all_qs) == len(unique_texts)


# ==============================================================================
# Cycle B Tests: Smart Daily Study Agenda
# ==============================================================================

def test_fetch_daily_agenda_basic(client: TestClient, db_session, phase16_syllabus):
    """Test fetching daily study agenda with default budget."""
    save_syllabus(db_session, phase16_syllabus)

    res = client.get(f"/api/syllabus/{phase16_syllabus.id}/agenda?daily_minutes=90")
    assert res.status_code == 200, res.text
    data = res.json()
    assert "date" in data
    assert data["daily_target_minutes"] == 90
    assert data["allocated_minutes"] <= 90
    assert "items" in data
    assert isinstance(data["items"], list)


def test_fetch_daily_agenda_budget_validation(client: TestClient, db_session, phase16_syllabus):
    """Test target minutes range validation (30 to 360 min)."""
    save_syllabus(db_session, phase16_syllabus)

    # Too small (< 30) -> 422
    res = client.get(f"/api/syllabus/{phase16_syllabus.id}/agenda?daily_minutes=15")
    assert res.status_code == 422

    # Too large (> 360) -> 422
    res = client.get(f"/api/syllabus/{phase16_syllabus.id}/agenda?daily_minutes=480")
    assert res.status_code == 422


def test_daily_agenda_priority_and_deduplication(client: TestClient, db_session, phase16_syllabus):
    """Test priority queue ordering: Overdue Deadline > SM-2 Due > Weak Question,

    and verify multi-queue task deduplication into a single task with multiple reasons.
    """
    save_syllabus(db_session, phase16_syllabus)

    today = date.today()
    past_date = today - timedelta(days=2)

    # 1. Setup overdue deadline on subject 'subj_algo'
    dl = TargetDeadline(
        syllabus_id=phase16_syllabus.id,
        node_type="subject",
        node_id="subj_algo",
        target_date=past_date,
    )
    db_session.add(dl)

    # 2. Setup SM-2 due revision on 'top_dp_knapsack' (overdue by 1 day)
    sched = RevisionSchedule(
        syllabus_id=phase16_syllabus.id,
        leaf_id="top_dp_knapsack",
        repetition_count=1,
        ease_factor=2.5,
        interval_days=1,
        last_reviewed_at=datetime.now(timezone.utc) - timedelta(days=2),
        next_review_date=today - timedelta(days=1),
    )
    db_session.add(sched)

    # 3. Setup weak practice question on 'mod_graphs'
    q = PracticeQuestion(
        syllabus_id=phase16_syllabus.id,
        node_id="mod_graphs",
        question_text="Explain Dijkstra's shortest path time complexity.",
        difficulty="medium",
        readiness_status="needs_practice",
    )
    create_practice_question(db_session, q)
    db_session.commit()

    # Request agenda for 90 minutes (up to 3 Pomodoro blocks)
    res = client.get(f"/api/syllabus/{phase16_syllabus.id}/agenda?daily_minutes=90")
    assert res.status_code == 200, res.text
    data = res.json()

    assert data["overdue_deadline_count"] >= 1
    assert data["due_revision_count"] >= 1
    assert data["weak_question_count"] >= 1

    # Verify task list
    items = data["items"]
    assert len(items) > 0

    # Look for the consolidated task for 'top_dp_knapsack'
    knapsack_task = next((it for it in items if it["node_id"] == "top_dp_knapsack"), None)
    assert knapsack_task is not None
    # It must have BOTH reasons due to cross-queue deduplication:
    assert "urgent_deadline" in knapsack_task["task_reasons"]
    assert "sm2_due" in knapsack_task["task_reasons"]
    # Its primary priority must be 'urgent_deadline' (highest precedence)
    assert knapsack_task["priority"] == "urgent_deadline"

    # Verify time allocation does not exceed target
    total_allocated = sum(it["estimated_minutes"] for it in items)
    assert total_allocated <= 90
    assert data["allocated_minutes"] == total_allocated


def test_daily_agenda_excludes_unenrolled_electives(client: TestClient, db_session, phase16_syllabus):
    """Verify that unenrolled elective nodes NEVER appear in the study agenda."""
    save_syllabus(db_session, phase16_syllabus)

    # Create weak question on unenrolled elective topic
    q = PracticeQuestion(
        syllabus_id=phase16_syllabus.id,
        node_id="top_hadamard",
        question_text="Calculate the superposition state after applying a Hadamard gate.",
        difficulty="hard",
        readiness_status="needs_practice",
    )
    create_practice_question(db_session, q)
    db_session.commit()

    res = client.get(f"/api/syllabus/{phase16_syllabus.id}/agenda?daily_minutes=120")
    assert res.status_code == 200
    data = res.json()

    # None of the tasks should be from the unenrolled subject
    for task in data["items"]:
        assert task["subject_id"] != "subj_elective_quantum"
        assert task["node_id"] != "top_hadamard"
        assert task["node_id"] != "mod_qbits"
