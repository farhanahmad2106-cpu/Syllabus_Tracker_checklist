"""Unit, API, and Integration Tests for Phase 15 — Cycle C: Practice Question Bank Mapper."""

from datetime import datetime, timezone
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.database import (
    create_practice_question,
    delete_practice_question,
    delete_syllabus,
    get_exam_readiness_analytics,
    get_practice_question,
    get_practice_questions,
    get_practice_questions_node_counts,
    save_syllabus,
    update_leaf_completion,
    update_practice_question,
    validate_practice_question_node,
)
from backend.app.exceptions import InvalidNodeError, SyllabusNotFoundError
from backend.app.models import PracticeQuestion
from backend.app.schemas import (
    AcademicYear,
    HierarchicalSyllabus,
    Module,
    Semester,
    Subject,
    Subtopic,
)
from backend.app.services.export_service import build_json_backup
from backend.app.services.restore_service import restore_backup


@pytest.fixture
def pyq_syllabus() -> HierarchicalSyllabus:
    """Fixture providing a canonical 5-tier syllabus with mandatory and unenrolled elective courses."""
    return HierarchicalSyllabus(
        id="syl_pyq_test",
        title="B.Tech Computer Science - PYQ Test",
        source_filename="pyq_curriculum.pdf",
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
                                                source_text="Knapsack problem formulations",
                                            ),
                                            Subtopic(
                                                id="top_dp_lcs",
                                                title="Longest Common Subsequence",
                                                source_text="LCS formulations",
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
                                                source_text="Dijkstra algorithm",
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
                                                source_text="Hadamard transforms",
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


# =========================================================================
# 1. Model & Database Layer Tests
# =========================================================================

def test_practice_question_crud_and_cascade(db_session, pyq_syllabus):
    """Test PracticeQuestion persistence, updates, retrieval, and cascade deletion."""
    save_syllabus(db_session, pyq_syllabus)

    # 1. Create question attached to Tier-5 Subtopic
    q1 = PracticeQuestion(
        syllabus_id=pyq_syllabus.id,
        node_id="top_dp_knapsack",
        question_text="Explain the 0/1 knapsack dynamic programming formulation.",
        answer_notes="DP state: dp[i][w] = max(dp[i-1][w], dp[i-1][w-wt[i]] + val[i])",
        exam_year=2023,
        paper_label="End-Term Slot A",
        difficulty="hard",
        marks=10.0,
        readiness_status="unattempted",
    )
    created1 = create_practice_question(db_session, q1)
    db_session.commit()
    assert created1.id.startswith("pq_")

    # 2. Create question attached to Tier-4 Module
    q2 = PracticeQuestion(
        syllabus_id=pyq_syllabus.id,
        node_id="mod_dp",
        question_text="Compare top-down memoization vs bottom-up tabulation.",
        exam_year=2022,
        difficulty="medium",
        readiness_status="needs_practice",
    )
    create_practice_question(db_session, q2)
    db_session.commit()

    # 3. Retrieve
    questions = get_practice_questions(db_session, pyq_syllabus.id)
    assert len(questions) == 2

    filtered = get_practice_questions(db_session, pyq_syllabus.id, node_id="top_dp_knapsack")
    assert len(filtered) == 1
    assert filtered[0].question_text.startswith("Explain the 0/1")

    # 4. Update
    update_practice_question(db_session, created1, readiness_status="solved")
    db_session.commit()
    reloaded = get_practice_question(db_session, pyq_syllabus.id, created1.id)
    assert reloaded.readiness_status == "solved"

    # 5. Delete individual
    assert delete_practice_question(db_session, pyq_syllabus.id, created1.id) is True
    db_session.commit()
    assert get_practice_question(db_session, pyq_syllabus.id, created1.id) is None
    assert len(get_practice_questions(db_session, pyq_syllabus.id)) == 1

    # 6. Cascade delete on syllabus deletion
    delete_syllabus(db_session, pyq_syllabus.id)
    db_session.commit()
    remaining = db_session.scalars(select(PracticeQuestion).where(PracticeQuestion.syllabus_id == pyq_syllabus.id)).all()
    assert len(remaining) == 0


def test_practice_question_node_validation(db_session, pyq_syllabus):
    """Test strict node validation: accept Tier 4 and 5; reject Tier 1, 2, 3, and unknown nodes."""
    save_syllabus(db_session, pyq_syllabus)

    # Valid: Tier 4 Module
    tier, title, subj_id, enrolled = validate_practice_question_node(db_session, pyq_syllabus.id, "mod_dp")
    assert tier == "module"
    assert title == "Dynamic Programming"
    assert subj_id == "subj_algo"
    assert enrolled is True

    # Valid: Tier 5 Subtopic
    tier, title, subj_id, enrolled = validate_practice_question_node(db_session, pyq_syllabus.id, "top_dp_knapsack")
    assert tier == "subtopic"
    assert title == "0/1 Knapsack Problem"
    assert subj_id == "subj_algo"
    assert enrolled is True

    # Invalid: Tier 1 Academic Year
    with pytest.raises(InvalidNodeError) as exc_info:
        validate_practice_question_node(db_session, pyq_syllabus.id, "yr_1")
    assert "Tier-1 Academic Year" in str(exc_info.value)

    # Invalid: Tier 2 Semester
    with pytest.raises(InvalidNodeError) as exc_info:
        validate_practice_question_node(db_session, pyq_syllabus.id, "sem_1")
    assert "Tier-2 Semester" in str(exc_info.value)

    # Invalid: Tier 3 Subject
    with pytest.raises(InvalidNodeError) as exc_info:
        validate_practice_question_node(db_session, pyq_syllabus.id, "subj_algo")
    assert "Tier-3 Subject" in str(exc_info.value)

    # Invalid: Unknown node
    with pytest.raises(InvalidNodeError) as exc_info:
        validate_practice_question_node(db_session, pyq_syllabus.id, "non_existent_node")
    assert "not a valid Tier-4 module or Tier-5 subtopic" in str(exc_info.value)


# =========================================================================
# 2. REST API Lifecycle Tests
# =========================================================================

def test_practice_question_api_lifecycle(client, db_session, pyq_syllabus):
    """Test complete API endpoints for practice questions."""
    save_syllabus(db_session, pyq_syllabus)
    syl_id = pyq_syllabus.id

    # 1. Create a question via POST
    res = client.post(
        f"/api/syllabus/{syl_id}/questions",
        json={
            "node_id": "top_dp_knapsack",
            "question_text": "Derive the recursive state transition for 0/1 Knapsack.",
            "answer_notes": "dp[i][w] = max(dp[i-1][w], val[i-1] + dp[i-1][w - wt[i-1]])",
            "exam_year": 2021,
            "paper_label": "Mid-Term",
            "difficulty": "medium",
            "marks": 5.0,
            "readiness_status": "unattempted",
        },
    )
    assert res.status_code == 201
    q_data = res.json()
    q_id = q_data["id"]
    assert q_data["node_id"] == "top_dp_knapsack"
    assert q_data["readiness_status"] == "unattempted"

    # 2. Attempt to create with invalid node (Tier 3 Subject)
    res_bad = client.post(
        f"/api/syllabus/{syl_id}/questions",
        json={
            "node_id": "subj_algo",
            "question_text": "Invalid tier question.",
        },
    )
    assert res_bad.status_code in (400, 422)

    # 3. List questions
    res_list = client.get(f"/api/syllabus/{syl_id}/questions")
    assert res_list.status_code == 200
    list_data = res_list.json()
    assert len(list_data["questions"]) == 1
    assert list_data["summary"]["total"] == 1
    assert list_data["summary"]["unattempted"] == 1
    assert list_data["summary"]["solved"] == 0
    assert list_data["summary"]["readiness_percent"] == 0.0
    assert list_data["node_counts"]["top_dp_knapsack"] == 1

    # 4. Filter by node_id
    res_filter = client.get(f"/api/syllabus/{syl_id}/questions?node_id=top_dp_knapsack")
    assert res_filter.status_code == 200
    assert len(res_filter.json()["questions"]) == 1

    res_empty_filter = client.get(f"/api/syllabus/{syl_id}/questions?node_id=top_dijkstra")
    assert res_empty_filter.status_code == 200
    assert len(res_empty_filter.json()["questions"]) == 0

    # 5. Patch question readiness to "solved"
    res_patch = client.patch(
        f"/api/syllabus/{syl_id}/questions/{q_id}",
        json={
            "readiness_status": "solved",
            "answer_notes": "Updated solution verified.",
        },
    )
    assert res_patch.status_code == 200
    assert res_patch.json()["readiness_status"] == "solved"
    assert res_patch.json()["answer_notes"] == "Updated solution verified."

    # Verify summary updated
    res_list2 = client.get(f"/api/syllabus/{syl_id}/questions")
    summary2 = res_list2.json()["summary"]
    assert summary2["total"] == 1
    assert summary2["solved"] == 1
    assert summary2["readiness_percent"] == 100.0

    # 6. Delete question
    res_del = client.delete(f"/api/syllabus/{syl_id}/questions/{q_id}")
    assert res_del.status_code == 200
    assert res_del.json()["deleted"] is True

    # Verify 404 on subsequent get/delete
    res_del_again = client.delete(f"/api/syllabus/{syl_id}/questions/{q_id}")
    assert res_del_again.status_code == 404


# =========================================================================
# 3. Leaf-Only Completion Isolation Tests
# =========================================================================

def test_completion_isolation(client, db_session, pyq_syllabus):
    """Ensure question readiness transitions do not modify leaf completions, and vice versa."""
    save_syllabus(db_session, pyq_syllabus)
    syl_id = pyq_syllabus.id

    # Add question to top_dp_knapsack
    res = client.post(
        f"/api/syllabus/{syl_id}/questions",
        json={
            "node_id": "top_dp_knapsack",
            "question_text": "Knapsack dynamic programming algorithm.",
            "readiness_status": "unattempted",
        },
    )
    assert res.status_code == 201
    q_id = res.json()["id"]

    # Syllabus completion before question updates: 0%
    res_syl = client.get(f"/api/syllabus/{syl_id}")
    assert res_syl.status_code == 200
    assert res_syl.json()["progress"]["completed_leaves"] == 0

    # Mark question as solved
    client.patch(
        f"/api/syllabus/{syl_id}/questions/{q_id}",
        json={"readiness_status": "solved"},
    )

    # Verify syllabus completion is still 0
    res_syl_after = client.get(f"/api/syllabus/{syl_id}")
    assert res_syl_after.json()["progress"]["completed_leaves"] == 0

    # Mark leaf top_dp_knapsack as completed in syllabus checklist
    client.patch(
        f"/api/syllabus/{syl_id}/toggle-leaf",
        json={"leaf_id": "top_dp_knapsack", "target_completed": True},
    )

    # Verify syllabus completion is 1
    res_syl_checked = client.get(f"/api/syllabus/{syl_id}")
    assert res_syl_checked.json()["progress"]["completed_leaves"] == 1

    # Verify question status is unchanged (still solved)
    res_q = client.get(f"/api/syllabus/{syl_id}/questions")
    assert res_q.json()["questions"][0]["readiness_status"] == "solved"


# =========================================================================
# 4. Elective Exclusion Tests
# =========================================================================

def test_elective_exclusion_readiness(client, db_session, pyq_syllabus):
    """
    Test that questions attached to unenrolled electives:
    1. Can be created and retrieved.
    2. Are excluded from active exam readiness calculations and subject rollups.
    """
    save_syllabus(db_session, pyq_syllabus)
    syl_id = pyq_syllabus.id

    # Add 1 question to enrolled subject (CS101 -> top_dp_knapsack) marked solved
    client.post(
        f"/api/syllabus/{syl_id}/questions",
        json={
            "node_id": "top_dp_knapsack",
            "question_text": "Enrolled question.",
            "readiness_status": "solved",
        },
    )

    # Add 2 questions to unenrolled elective (CS401 -> top_hadamard)
    client.post(
        f"/api/syllabus/{syl_id}/questions",
        json={
            "node_id": "top_hadamard",
            "question_text": "Elective question 1.",
            "readiness_status": "unattempted",
        },
    )
    client.post(
        f"/api/syllabus/{syl_id}/questions",
        json={
            "node_id": "top_hadamard",
            "question_text": "Elective question 2.",
            "readiness_status": "needs_practice",
        },
    )

    # Query readiness analytics endpoint
    res = client.get(f"/api/syllabus/{syl_id}/questions/readiness")
    assert res.status_code == 200
    readiness = res.json()

    # Overall should only count the enrolled question: 1 total, 1 solved -> 100.0%
    assert readiness["overall"]["total"] == 1
    assert readiness["overall"]["solved"] == 1
    assert readiness["overall"]["readiness_percent"] == 100.0

    # by_subject should only include the enrolled subject CS101
    subj_list = readiness["by_subject"]
    assert len(subj_list) == 1
    assert subj_list[0]["subject_id"] == "subj_algo"
    assert subj_list[0]["total_questions"] == 1
    assert subj_list[0]["solved_questions"] == 1
    assert subj_list[0]["readiness_percent"] == 100.0


# =========================================================================
# 5. Backup Export and Restore Tests (Schema 2.2+)
# =========================================================================

def test_backup_export_and_restore_modes(client, db_session, pyq_syllabus):
    """Test Schema 2.2 export with practice_questions, clone restore, and merge deduplication."""
    save_syllabus(db_session, pyq_syllabus)
    syl_id = pyq_syllabus.id

    # Create questions on syllabus
    client.post(
        f"/api/syllabus/{syl_id}/questions",
        json={
            "node_id": "top_dp_knapsack",
            "question_text": "What is the optimal substructure in 0/1 knapsack?",
            "exam_year": 2022,
            "paper_label": "Shift 1",
            "readiness_status": "solved",
        },
    )
    client.post(
        f"/api/syllabus/{syl_id}/questions",
        json={
            "node_id": "mod_graphs",
            "question_text": "Compare Bellman-Ford and Dijkstra.",
            "exam_year": 2023,
            "paper_label": "Finals",
            "readiness_status": "needs_practice",
        },
    )

    # 1. Export JSON backup
    res_exp = client.get(f"/api/syllabus/{syl_id}/export/json")
    assert res_exp.status_code == 200
    backup_data = res_exp.json()
    assert "practice_questions" in backup_data
    assert len(backup_data["practice_questions"]) == 2

    # 2. Clone Mode Restore
    restore_res = restore_backup(
        session=db_session,
        backup_data=backup_data,
        mode="clone",
    )
    assert restore_res.success is True
    assert restore_res.restored_practice_questions == 2
    cloned_id = restore_res.syllabus_id
    assert cloned_id != syl_id

    # Check cloned questions exist with new IDs
    cloned_qs = get_practice_questions(db_session, cloned_id)
    assert len(cloned_qs) == 2
    for q in cloned_qs:
        assert q.syllabus_id == cloned_id
        assert q.id.startswith("pq_")

    # 3. Merge Mode Restore into original syllabus
    # Add a 3rd question to backup data to simulate 1 duplicate and 1 new question
    modified_backup = dict(backup_data)
    questions_list = list(backup_data["practice_questions"])
    questions_list.append({
        "id": "pq_temp_new",
        "node_id": "top_dp_lcs",
        "question_text": "Find length of LCS between two strings.",
        "exam_year": 2024,
        "paper_label": "Midterm",
        "readiness_status": "unattempted",
    })
    modified_backup["practice_questions"] = questions_list

    merge_res = restore_backup(
        session=db_session,
        backup_data=modified_backup,
        mode="merge",
        target_syllabus_id=syl_id,
    )
    assert merge_res.success is True
    # The 2 duplicates should be skipped, and 1 new question restored
    assert merge_res.restored_practice_questions == 1

    merged_qs = get_practice_questions(db_session, syl_id)
    assert len(merged_qs) == 3

    # 4. Backward Compatibility: restore old Schema 2.0 backup without practice_questions
    old_backup = {
        "schema_version": "2.0",
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "syllabus": pyq_syllabus.model_dump(),
        "completed_leaves": ["top_dp_knapsack"],
        "notes": {},
        "resources": [],
        "deadlines": {},
    }
    old_res = restore_backup(
        session=db_session,
        backup_data=old_backup,
        mode="clone",
    )
    assert old_res.success is True
    assert old_res.restored_practice_questions == 0
