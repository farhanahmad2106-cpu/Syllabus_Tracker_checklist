"""Unit, API, and concurrency tests for Phase 15 Pomodoro Focus Sessions & Focus Analytics."""

from datetime import date, datetime, timedelta, timezone
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.database import (
    init_db,
    record_study_session,
    save_syllabus,
    update_leaf_completion,
)
from backend.app.exceptions import InvalidNodeError, SyllabusNotFoundError
from backend.app.main import app
from backend.app.models import StudySessionEvent, SyllabusRecord
from backend.app.schemas import (
    AcademicYear,
    HierarchicalSyllabus,
    Module,
    Semester,
    Subject,
    Subtopic,
)
from backend.app.services.analytics import (
    compute_syllabus_analytics,
    get_study_session_summary,
)


@pytest.fixture
def pomodoro_syllabus() -> HierarchicalSyllabus:
    """Fixture providing a canonical 5-tier syllabus with mandatory and unenrolled elective courses."""
    return HierarchicalSyllabus(
        id="syl_pomodoro_test",
        title="B.Tech Computer Science",
        source_filename="cs_curriculum.pdf",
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

def test_study_session_creation_and_cascade(db_session, pomodoro_syllabus):
    """Test StudySessionEvent persists correctly and cascades upon syllabus deletion."""
    save_syllabus(db_session, pomodoro_syllabus)

    event, is_created = record_study_session(
        session=db_session,
        syllabus_id=pomodoro_syllabus.id,
        node_id="top_dp_knapsack",
        duration_minutes=25,
        mode="pomodoro_25",
        client_session_id="sess_test_101",
    )
    db_session.commit()

    assert is_created is True
    assert event.id is not None
    assert event.syllabus_id == pomodoro_syllabus.id
    assert event.node_id == "top_dp_knapsack"
    assert event.node_title == "0/1 Knapsack Problem"
    assert event.duration_minutes == 25
    assert event.mode == "pomodoro_25"
    assert event.client_session_id == "sess_test_101"

    # Verify cascade deletion
    syl_rec = db_session.get(SyllabusRecord, pomodoro_syllabus.id)
    db_session.delete(syl_rec)
    db_session.commit()

    events = db_session.scalars(
        select(StudySessionEvent).where(StudySessionEvent.syllabus_id == pomodoro_syllabus.id)
    ).all()
    assert len(events) == 0


def test_database_init_idempotency(test_engine):
    """Verify init_db can be called repeatedly without errors or duplicate table crashes."""
    init_db(test_engine)
    init_db(test_engine)


# =========================================================================
# 2. Validation & Elective Enforcement Tests
# =========================================================================

def test_validation_duration_and_mode_bounds(db_session, pomodoro_syllabus):
    """Ensure duration (1-240) and valid preset modes are strictly enforced."""
    save_syllabus(db_session, pomodoro_syllabus)

    # Duration < 1
    with pytest.raises(ValueError, match="duration_minutes must be between 1 and 240"):
        record_study_session(db_session, pomodoro_syllabus.id, "top_dp_knapsack", duration_minutes=0)

    # Duration > 240
    with pytest.raises(ValueError, match="duration_minutes must be between 1 and 240"):
        record_study_session(db_session, pomodoro_syllabus.id, "top_dp_knapsack", duration_minutes=241)

    # Invalid mode
    with pytest.raises(ValueError, match="mode must be one of"):
        record_study_session(
            db_session,
            pomodoro_syllabus.id,
            "top_dp_knapsack",
            duration_minutes=25,
            mode="invalid_preset",
        )


def test_validation_reject_missing_or_cross_syllabus_node(db_session, pomodoro_syllabus):
    """Reject nonexistent node IDs and foreign nodes."""
    save_syllabus(db_session, pomodoro_syllabus)

    # Nonexistent node
    with pytest.raises(InvalidNodeError):
        record_study_session(db_session, pomodoro_syllabus.id, "nonexistent_node_id", duration_minutes=25)

    # Unknown syllabus
    with pytest.raises(SyllabusNotFoundError):
        record_study_session(db_session, "syl_ghost_404", "top_dp_knapsack", duration_minutes=25)


def test_validation_reject_unenrolled_elective_node(db_session, pomodoro_syllabus):
    """Reject focus sessions linked to topics in unenrolled elective courses."""
    save_syllabus(db_session, pomodoro_syllabus)

    # Node in excluded elective
    with pytest.raises(InvalidNodeError, match="unenrolled elective"):
        record_study_session(db_session, pomodoro_syllabus.id, "top_hadamard", duration_minutes=25)

    # Module in excluded elective
    with pytest.raises(InvalidNodeError, match="unenrolled elective"):
        record_study_session(db_session, pomodoro_syllabus.id, "mod_qbits", duration_minutes=25)


def test_module_level_targeting_allowed_without_marking_complete(db_session, pomodoro_syllabus):
    """Tier-4 modules can be targeted directly for focus sessions without marking topics complete."""
    save_syllabus(db_session, pomodoro_syllabus)

    event, is_created = record_study_session(
        session=db_session,
        syllabus_id=pomodoro_syllabus.id,
        node_id="mod_dp",
        duration_minutes=50,
        mode="deep_50",
    )
    db_session.commit()

    assert is_created is True
    assert event.node_id == "mod_dp"
    assert event.node_title == "Dynamic Programming"
    assert event.duration_minutes == 50


# =========================================================================
# 3. Idempotency & Conflict Tests
# =========================================================================

def test_idempotency_identical_retry(db_session, pomodoro_syllabus):
    """Identical retries return the same event with is_created=False."""
    save_syllabus(db_session, pomodoro_syllabus)

    event1, is_created1 = record_study_session(
        session=db_session,
        syllabus_id=pomodoro_syllabus.id,
        node_id="top_dp_knapsack",
        duration_minutes=25,
        mode="pomodoro_25",
        client_session_id="sess_idemp_alpha",
    )
    db_session.commit()
    assert is_created1 is True

    # Retry same payload
    event2, is_created2 = record_study_session(
        session=db_session,
        syllabus_id=pomodoro_syllabus.id,
        node_id="top_dp_knapsack",
        duration_minutes=25,
        mode="pomodoro_25",
        client_session_id="sess_idemp_alpha",
    )
    assert is_created2 is False
    assert event1.id == event2.id


def test_idempotency_conflicting_payload_rejected(db_session, pomodoro_syllabus):
    """Reusing client_session_id with a different duration or node raises 409/ValueError."""
    save_syllabus(db_session, pomodoro_syllabus)

    record_study_session(
        session=db_session,
        syllabus_id=pomodoro_syllabus.id,
        node_id="top_dp_knapsack",
        duration_minutes=25,
        mode="pomodoro_25",
        client_session_id="sess_conflict_beta",
    )
    db_session.commit()

    # Conflicting duration
    with pytest.raises(ValueError, match="Conflicting client_session_id"):
        record_study_session(
            session=db_session,
            syllabus_id=pomodoro_syllabus.id,
            node_id="top_dp_knapsack",
            duration_minutes=50,
            mode="deep_50",
            client_session_id="sess_conflict_beta",
        )


# =========================================================================
# 4. REST API Endpoint Tests
# =========================================================================

def test_rest_api_create_study_session(client, db_session, pomodoro_syllabus):
    """Test POST /api/syllabus/{id}/sessions endpoint returns 201 then 200 on identical retry."""
    save_syllabus(db_session, pomodoro_syllabus)
    db_session.commit()

    payload = {
        "node_id": "top_dp_knapsack",
        "duration_minutes": 25,
        "mode": "pomodoro_25",
        "client_session_id": "sess_api_101",
    }

    # 1. First request -> 201 Created
    res1 = client.post(f"/api/syllabus/{pomodoro_syllabus.id}/sessions", json=payload)
    assert res1.status_code == 201
    data1 = res1.json()
    assert data1["node_id"] == "top_dp_knapsack"
    assert data1["node_title"] == "0/1 Knapsack Problem"
    assert data1["is_idempotent_duplicate"] is False

    # 2. Duplicate retry -> 200 OK
    res2 = client.post(f"/api/syllabus/{pomodoro_syllabus.id}/sessions", json=payload)
    assert res2.status_code == 200
    data2 = res2.json()
    assert data2["id"] == data1["id"]
    assert data2["is_idempotent_duplicate"] is True

    # 3. Conflicting retry -> 409 Conflict
    conflict_payload = {**payload, "duration_minutes": 50}
    res3 = client.post(f"/api/syllabus/{pomodoro_syllabus.id}/sessions", json=conflict_payload)
    assert res3.status_code == 409

    # 4. Unenrolled elective target -> 422
    elective_payload = {**payload, "node_id": "top_hadamard", "client_session_id": "sess_api_elect"}
    res4 = client.post(f"/api/syllabus/{pomodoro_syllabus.id}/sessions", json=elective_payload)
    assert res4.status_code == 422


# =========================================================================
# 5. Analytics & Study Streak Integration Tests
# =========================================================================

def test_analytics_and_streak_focus_integration(db_session, pomodoro_syllabus):
    """Verify total focus time, 14-day series, and study streak qualification."""
    save_syllabus(db_session, pomodoro_syllabus)
    today = date.today()

    # Log 2 sessions today (25m + 50m = 75m)
    record_study_session(
        session=db_session,
        syllabus_id=pomodoro_syllabus.id,
        node_id="top_dp_knapsack",
        duration_minutes=25,
        mode="pomodoro_25",
        client_session_id="sess_today_1",
        completed_at=datetime.combine(today, datetime.min.time(), tzinfo=timezone.utc),
    )
    record_study_session(
        session=db_session,
        syllabus_id=pomodoro_syllabus.id,
        node_id="top_dp_lcs",
        duration_minutes=50,
        mode="deep_50",
        client_session_id="sess_today_2",
        completed_at=datetime.combine(today, datetime.min.time(), tzinfo=timezone.utc),
    )

    # Log 1 session yesterday (25m) to establish streak of 2 days
    yesterday = today - timedelta(days=1)
    record_study_session(
        session=db_session,
        syllabus_id=pomodoro_syllabus.id,
        node_id="top_dp_knapsack",
        duration_minutes=25,
        mode="pomodoro_25",
        client_session_id="sess_yest_1",
        completed_at=datetime.combine(yesterday, datetime.min.time(), tzinfo=timezone.utc),
    )
    db_session.commit()

    analytics = compute_syllabus_analytics(db_session, pomodoro_syllabus, reference_date=today)

    assert analytics.total_focus_minutes == 100
    assert analytics.total_focus_sessions == 3
    assert len(analytics.daily_focus_minutes) == 14

    # Today's focus point
    today_point = next((p for p in analytics.daily_focus_minutes if p.date == today.isoformat()), None)
    assert today_point is not None
    assert today_point.minutes == 75

    # Streak validation: 2 consecutive active days from study sessions alone
    assert analytics.streak.is_active_today is True
    assert analytics.streak.current_streak == 2
    assert analytics.streak.longest_streak == 2
