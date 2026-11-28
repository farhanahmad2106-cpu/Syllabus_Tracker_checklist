"""Unit, API, and Integration Tests for Phase 17 — Cycle A: Interactive Timed Mock Exams."""

from datetime import datetime, timedelta, timezone
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text

from backend.app.database import (
    create_practice_question,
    create_mock_exam_session,
    delete_syllabus,
    get_mock_exam_history,
    get_mock_exam_session,
    get_practice_question,
    init_db,
    save_mock_exam_answer,
    save_syllabus,
    submit_mock_exam_attempt,
)
from backend.app.exceptions import InvalidNodeError, SyllabusNotFoundError
from backend.app.main import app
from backend.app.models import (
    LeafCompletionRecord,
    MockExamAttempt,
    MockExamSession,
    PracticeQuestion,
)
from backend.app.schemas import (
    AcademicYear,
    HierarchicalSyllabus,
    Module,
    Semester,
    Subject,
    Subtopic,
)


@pytest.fixture
def exam_test_syllabus() -> HierarchicalSyllabus:
    """Canonical 5-tier syllabus with mandatory and unenrolled elective courses."""
    return HierarchicalSyllabus(
        id="syl_exam_test",
        title="B.Tech Computer Science - Mock Exam Suite",
        source_filename="exam_curriculum.pdf",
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
                                                id="top_knapsack",
                                                title="0/1 Knapsack",
                                                source_text="Knapsack dynamic programming formulations",
                                            ),
                                            Subtopic(
                                                id="top_lcs",
                                                title="Longest Common Subsequence",
                                                source_text="LCS algorithm formulations",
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
                                                source_text="Dijkstra algorithm details",
                                            ),
                                        ],
                                    ),
                                ],
                            ),
                            Subject(
                                id="subj_elective_quantum",
                                code="CS401",
                                title="Quantum Computing",
                                is_enrolled=False,
                                is_elective=True,
                                enrollment_status="excluded",
                                modules=[
                                    Module(
                                        id="mod_qubits",
                                        title="Qubits and Superposition",
                                        topics=[
                                            Subtopic(
                                                id="top_bloch_sphere",
                                                title="Bloch Sphere",
                                                source_text="Bloch sphere geometry",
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


def test_session_creation_scope_validation(db_session, client, exam_test_syllabus):
    """Verify enrolled node validation: Tier 4/5 allowed; Tier 1, 2, 3, unenrolled, foreign rejected with 422."""
    save_syllabus(db_session, exam_test_syllabus)
    syl_id = exam_test_syllabus.id

    # Create 3 questions on top_knapsack
    for i in range(3):
        create_practice_question(
            db_session,
            PracticeQuestion(
                syllabus_id=syl_id,
                node_id="top_knapsack",
                question_text=f"Question {i+1} on Knapsack",
                answer_notes=f"Answer {i+1} secret notes",
                source_quote=f"Quote {i+1}",
                difficulty="medium",
                marks=5.0,
            ),
        )
    db_session.commit()

    # 1. Valid Tier-5 Subtopic
    res = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={"node_id": "top_knapsack", "question_filter": "all", "time_limit_minutes": 15},
    )
    assert res.status_code == 201
    data = res.json()
    assert data["node_id"] == "top_knapsack"
    assert data["total_questions"] == 3
    # Solutions must NOT be returned during active exam
    for q in data["questions"]:
        assert "answer_notes" not in q or q.get("answer_notes") is None
        assert "source_quote" not in q or q.get("source_quote") is None

    # 2. Valid Tier-4 Module (includes descendant top_knapsack questions)
    res_mod = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={"node_id": "mod_dp", "question_filter": "all", "time_limit_minutes": 20},
    )
    assert res_mod.status_code == 201
    assert res_mod.json()["total_questions"] == 3

    # 3. Invalid Tier-1 Year
    res_yr = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={"node_id": "yr_1", "question_filter": "all", "time_limit_minutes": 15},
    )
    assert res_yr.status_code == 422

    # 4. Invalid Tier-2 Semester
    res_sem = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={"node_id": "sem_1", "question_filter": "all", "time_limit_minutes": 15},
    )
    assert res_sem.status_code == 422

    # 5. Invalid Tier-3 Subject
    res_subj = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={"node_id": "subj_algo", "question_filter": "all", "time_limit_minutes": 15},
    )
    assert res_subj.status_code == 422

    # 6. Unenrolled Elective Module & Subtopic
    res_elec_mod = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={"node_id": "mod_qubits", "question_filter": "all", "time_limit_minutes": 15},
    )
    assert res_elec_mod.status_code == 422

    res_elec_top = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={"node_id": "top_bloch_sphere", "question_filter": "all", "time_limit_minutes": 15},
    )
    assert res_elec_top.status_code == 422

    # 7. Foreign / Nonexistent Node
    res_non = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={"node_id": "nonexistent_node", "question_filter": "all", "time_limit_minutes": 15},
    )
    assert res_non.status_code == 422

    # 8. Empty Question Bank
    res_empty = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={"node_id": "top_dijkstra", "question_filter": "all", "time_limit_minutes": 15},
    )
    assert res_empty.status_code == 422
    assert "empty" in res_empty.json()["detail"].lower()


def test_question_count_and_filters(db_session, client, exam_test_syllabus):
    """Verify question count bounds (using available count) and filter behavior."""
    save_syllabus(db_session, exam_test_syllabus)
    syl_id = exam_test_syllabus.id

    # Create 4 questions: 2 unattempted, 1 needs_practice, 1 solved
    create_practice_question(
        db_session,
        PracticeQuestion(syllabus_id=syl_id, node_id="top_knapsack", question_text="Q1", readiness_status="unattempted"),
    )
    create_practice_question(
        db_session,
        PracticeQuestion(syllabus_id=syl_id, node_id="top_knapsack", question_text="Q2", readiness_status="unattempted"),
    )
    create_practice_question(
        db_session,
        PracticeQuestion(syllabus_id=syl_id, node_id="top_knapsack", question_text="Q3", readiness_status="needs_practice"),
    )
    create_practice_question(
        db_session,
        PracticeQuestion(syllabus_id=syl_id, node_id="top_knapsack", question_text="Q4", readiness_status="solved"),
    )
    db_session.commit()

    # Request unattempted_and_needs_practice -> should return exactly 3 (excluding solved Q4)
    res_filt = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={
            "node_id": "top_knapsack",
            "question_filter": "unattempted_and_needs_practice",
            "question_count": 10,  # requested 10, only 3 available
            "time_limit_minutes": 10,
        },
    )
    assert res_filt.status_code == 201
    assert res_filt.json()["total_questions"] == 3

    # Request question_count = 2
    res_count = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={
            "node_id": "top_knapsack",
            "question_filter": "all",
            "question_count": 2,
            "time_limit_minutes": 10,
        },
    )
    assert res_count.status_code == 201
    assert res_count.json()["total_questions"] == 2


def test_exam_session_answers_and_expiration(db_session, client, exam_test_syllabus):
    """Verify draft answer saving and strict rejection once session expires."""
    save_syllabus(db_session, exam_test_syllabus)
    syl_id = exam_test_syllabus.id

    q = create_practice_question(
        db_session,
        PracticeQuestion(
            syllabus_id=syl_id,
            node_id="top_knapsack",
            question_text="Sample Q",
            answer_notes="Sample solution notes",
            source_quote="Verbatim quote",
        ),
    )
    db_session.commit()

    start_res = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={"node_id": "top_knapsack", "question_filter": "all", "time_limit_minutes": 15},
    )
    assert start_res.status_code == 201
    session_id = start_res.json()["session_id"]

    # Save answer draft
    ans_res = client.put(
        f"/api/syllabus/{syl_id}/exams/{session_id}/answers",
        json={"question_id": q.id, "user_answer": "My dynamic programming approach"},
    )
    assert ans_res.status_code == 200
    assert ans_res.json()["status"] == "saved"

    # Recover session -> verify answer draft preserved
    rec_res = client.get(f"/api/syllabus/{syl_id}/exams/{session_id}")
    assert rec_res.status_code == 200
    assert rec_res.json()["saved_answers"][q.id] == "My dynamic programming approach"
    # Ensure answer_notes are hidden in session recovery
    for q_item in rec_res.json()["questions"]:
        assert "answer_notes" not in q_item or q_item.get("answer_notes") is None

    # Simulate expired session in DB
    db_sess = get_mock_exam_session(db_session, syl_id, session_id)
    db_sess.expires_at = datetime.now(timezone.utc) - timedelta(minutes=5)
    db_session.commit()

    # Attempting to save draft after expiration must be rejected (HTTP 400)
    ans_expired_res = client.put(
        f"/api/syllabus/{syl_id}/exams/{session_id}/answers",
        json={"question_id": q.id, "user_answer": "Late draft modification"},
    )
    assert ans_expired_res.status_code == 400


def test_transition_to_grading_reveals_solutions(db_session, client, exam_test_syllabus):
    """Verify that transitioning to grading via finish endpoint reveals official solution notes."""
    save_syllabus(db_session, exam_test_syllabus)
    syl_id = exam_test_syllabus.id

    q = create_practice_question(
        db_session,
        PracticeQuestion(
            syllabus_id=syl_id,
            node_id="top_knapsack",
            question_text="What is optimal substructure?",
            answer_notes="Optimal substructure means optimal solution of problem contains optimal solutions of subproblems.",
            source_quote="CLRS Chapter 15",
            difficulty="medium",
            marks=10.0,
        ),
    )
    db_session.commit()

    start_res = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={"node_id": "top_knapsack", "question_filter": "all", "time_limit_minutes": 15},
    )
    session_id = start_res.json()["session_id"]

    # Transition to grading
    finish_res = client.post(f"/api/syllabus/{syl_id}/exams/{session_id}/finish")
    assert finish_res.status_code == 200
    sol_data = finish_res.json()
    assert sol_data["status"] in ("grading", "expired")
    assert len(sol_data["questions"]) == 1
    assert sol_data["questions"][0]["answer_notes"] == "Optimal substructure means optimal solution of problem contains optimal solutions of subproblems."
    assert sol_data["questions"][0]["source_quote"] == "CLRS Chapter 15"

    # GET /solutions endpoint returns the same
    sol_get_res = client.get(f"/api/syllabus/{syl_id}/exams/{session_id}/solutions")
    assert sol_get_res.status_code == 200
    assert sol_get_res.json()["questions"][0]["answer_notes"] is not None


def test_scoring_marks_and_readiness_updates(db_session, client, exam_test_syllabus):
    """
    Verify score formula: ((correct + 0.5 * partial) / total) * 100
    Marks formula: Correct = 100%, Partial = 50%, Incorrect = 0%
    Readiness mapping: Correct -> solved, Partial -> needs_practice, Incorrect -> needs_practice.
    Leaf-only completion isolation: leaf_completions table is never touched!
    """
    save_syllabus(db_session, exam_test_syllabus)
    syl_id = exam_test_syllabus.id

    q1 = create_practice_question(
        db_session,
        PracticeQuestion(syllabus_id=syl_id, node_id="top_knapsack", question_text="Q1", marks=10.0, readiness_status="unattempted"),
    )
    q2 = create_practice_question(
        db_session,
        PracticeQuestion(syllabus_id=syl_id, node_id="top_knapsack", question_text="Q2", marks=20.0, readiness_status="unattempted"),
    )
    q3 = create_practice_question(
        db_session,
        PracticeQuestion(syllabus_id=syl_id, node_id="top_knapsack", question_text="Q3", marks=10.0, readiness_status="unattempted"),
    )
    db_session.commit()

    start_res = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={"node_id": "top_knapsack", "question_filter": "all", "time_limit_minutes": 15},
    )
    session_id = start_res.json()["session_id"]

    # Submit: Q1 correct (10/10), Q2 partial (10/20), Q3 incorrect (0/10)
    # Score percent = ((1 + 0.5 * 1) / 3) * 100 = (1.5 / 3) * 100 = 50.0%
    # Total marks = 40.0, Earned marks = 10 + 10 + 0 = 20.0
    submit_payload = {
        "session_id": session_id,
        "client_attempt_id": "attempt_101",
        "time_limit_minutes": 15,
        "duration_seconds": 600,
        "results": [
            {"question_id": q1.id, "grade": "correct", "user_answer": "ans 1"},
            {"question_id": q2.id, "grade": "partial", "user_answer": "ans 2"},
            {"question_id": q3.id, "grade": "incorrect", "user_answer": "ans 3"},
        ],
    }
    sub_res = client.post(f"/api/syllabus/{syl_id}/exams/submit", json=submit_payload)
    assert sub_res.status_code == 201
    body = sub_res.json()
    attempt = body["attempt"]

    assert attempt["correct_count"] == 1
    assert attempt["partial_count"] == 1
    assert attempt["incorrect_count"] == 1
    assert attempt["total_questions"] == 3
    assert attempt["score_percent"] == 50.0
    assert attempt["total_marks"] == 40.0
    assert attempt["earned_marks"] == 20.0

    # Verify database readiness status updates
    db_q1 = get_practice_question(db_session, syl_id, q1.id)
    db_q2 = get_practice_question(db_session, syl_id, q2.id)
    db_q3 = get_practice_question(db_session, syl_id, q3.id)

    assert db_q1.readiness_status == "solved"
    assert db_q2.readiness_status == "needs_practice"
    assert db_q3.readiness_status == "needs_practice"

    # Critical Invariant: Leaf completion records must remain 0
    leaf_completions = db_session.scalars(
        select(LeafCompletionRecord).where(LeafCompletionRecord.syllabus_id == syl_id)
    ).all()
    assert len(leaf_completions) == 0


def test_idempotent_retry_and_conflict_handling(db_session, client, exam_test_syllabus):
    """Verify that retrying with same client_attempt_id and identical payload is idempotent (200 OK), while conflicting payload returns 409."""
    save_syllabus(db_session, exam_test_syllabus)
    syl_id = exam_test_syllabus.id

    q = create_practice_question(
        db_session,
        PracticeQuestion(syllabus_id=syl_id, node_id="top_knapsack", question_text="Q1", readiness_status="unattempted"),
    )
    db_session.commit()

    start_res = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={"node_id": "top_knapsack", "question_filter": "all", "time_limit_minutes": 15},
    )
    session_id = start_res.json()["session_id"]

    payload = {
        "session_id": session_id,
        "client_attempt_id": "idemp_attempt_1",
        "time_limit_minutes": 15,
        "duration_seconds": 300,
        "results": [
            {"question_id": q.id, "grade": "correct", "user_answer": "Perfect solution"},
        ],
    }

    # First attempt -> 201 Created
    res1 = client.post(f"/api/syllabus/{syl_id}/exams/submit", json=payload)
    assert res1.status_code == 201
    assert res1.json()["attempt"]["is_idempotent_duplicate"] is False

    # Second attempt with IDENTICAL payload -> 200 OK, is_idempotent_duplicate = True
    res2 = client.post(f"/api/syllabus/{syl_id}/exams/submit", json=payload)
    assert res2.status_code == 200
    assert res2.json()["attempt"]["is_idempotent_duplicate"] is True
    assert res2.json()["attempt"]["id"] == res1.json()["attempt"]["id"]

    # Third attempt with SAME client_attempt_id but DIFFERENT payload (e.g. grade changed to incorrect) -> 409 Conflict
    conflict_payload = dict(payload)
    conflict_payload["results"] = [
        {"question_id": q.id, "grade": "incorrect", "user_answer": "Different answer"},
    ]
    res3 = client.post(f"/api/syllabus/{syl_id}/exams/submit", json=conflict_payload)
    assert res3.status_code == 409


def test_submission_validation_rejects_malformed_results(db_session, client, exam_test_syllabus):
    """Verify backend rejects duplicate question IDs, questions outside session, and empty results."""
    save_syllabus(db_session, exam_test_syllabus)
    syl_id = exam_test_syllabus.id

    q1 = create_practice_question(db_session, PracticeQuestion(syllabus_id=syl_id, node_id="top_knapsack", question_text="Q1"))
    q2 = create_practice_question(db_session, PracticeQuestion(syllabus_id=syl_id, node_id="top_knapsack", question_text="Q2"))
    foreign_q = create_practice_question(db_session, PracticeQuestion(syllabus_id=syl_id, node_id="top_dijkstra", question_text="Foreign Q"))
    db_session.commit()

    # Start session targeting top_knapsack only (contains q1, q2)
    start_res = client.post(
        f"/api/syllabus/{syl_id}/exams/start",
        json={"node_id": "top_knapsack", "question_filter": "all", "time_limit_minutes": 15},
    )
    session_id = start_res.json()["session_id"]

    # 1. Reject empty results
    res_empty = client.post(
        f"/api/syllabus/{syl_id}/exams/submit",
        json={"session_id": session_id, "time_limit_minutes": 15, "duration_seconds": 100, "results": []},
    )
    assert res_empty.status_code == 422

    # 2. Reject duplicate question IDs in results
    res_dup = client.post(
        f"/api/syllabus/{syl_id}/exams/submit",
        json={
            "session_id": session_id,
            "time_limit_minutes": 15,
            "duration_seconds": 100,
            "results": [
                {"question_id": q1.id, "grade": "correct"},
                {"question_id": q1.id, "grade": "partial"},
            ],
        },
    )
    assert res_dup.status_code == 422
    assert "duplicate" in res_dup.json()["detail"].lower()

    # 3. Reject question outside session
    res_outside = client.post(
        f"/api/syllabus/{syl_id}/exams/submit",
        json={
            "session_id": session_id,
            "time_limit_minutes": 15,
            "duration_seconds": 100,
            "results": [
                {"question_id": foreign_q.id, "grade": "correct"},
            ],
        },
    )
    assert res_outside.status_code == 422
    assert "not part of exam session" in res_outside.json()["detail"].lower()


def test_mock_exam_history_and_cascade_deletion(db_session, client, exam_test_syllabus):
    """Verify history endpoint returns ordered attempts and cascade deletes on syllabus removal."""
    save_syllabus(db_session, exam_test_syllabus)
    syl_id = exam_test_syllabus.id

    q = create_practice_question(db_session, PracticeQuestion(syllabus_id=syl_id, node_id="top_knapsack", question_text="Q1"))
    db_session.commit()

    # Create two exam attempts
    for i in range(2):
        s_res = client.post(
            f"/api/syllabus/{syl_id}/exams/start",
            json={"node_id": "top_knapsack", "question_filter": "all", "time_limit_minutes": 15},
        )
        sess_id = s_res.json()["session_id"]
        client.post(
            f"/api/syllabus/{syl_id}/exams/submit",
            json={
                "session_id": sess_id,
                "client_attempt_id": f"hist_attempt_{i}",
                "time_limit_minutes": 15,
                "duration_seconds": 120 + i * 30,
                "results": [{"question_id": q.id, "grade": "correct"}],
            },
        )

    # Verify history
    hist_res = client.get(f"/api/syllabus/{syl_id}/exams/history")
    assert hist_res.status_code == 200
    hist_data = hist_res.json()
    assert hist_data["total_attempts"] == 2
    assert len(hist_data["attempts"]) == 2
    assert hist_data["attempts"][0]["score_percent"] == 100.0

    # Node filtering
    hist_filtered = client.get(f"/api/syllabus/{syl_id}/exams/history?node_id=top_knapsack")
    assert hist_filtered.status_code == 200
    assert len(hist_filtered.json()["attempts"]) == 2

    hist_other = client.get(f"/api/syllabus/{syl_id}/exams/history?node_id=other_node")
    assert hist_other.status_code == 200
    assert len(hist_other.json()["attempts"]) == 0

    # Cascade deletion check: deleting syllabus must delete attempts and sessions
    delete_syllabus(db_session, syl_id)
    db_session.commit()

    remaining_attempts = db_session.scalars(
        select(MockExamAttempt).where(MockExamAttempt.syllabus_id == syl_id)
    ).all()
    remaining_sessions = db_session.scalars(
        select(MockExamSession).where(MockExamSession.syllabus_id == syl_id)
    ).all()
    assert len(remaining_attempts) == 0
    assert len(remaining_sessions) == 0
