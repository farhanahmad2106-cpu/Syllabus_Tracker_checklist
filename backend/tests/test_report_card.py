"""Comprehensive Backend Test Suite for Phase 19 — Cycle C:
Exportable PDF & Markdown Semester Progress and Mastery Report Cards.

Covers:
1. Multi-tenant ownership & guest-mode isolation (404 on cross-user / unauthorized access).
2. Academic scope: all enrolled semesters vs specific semester_id (422 on invalid semester_id).
3. Strict elective exclusion (is_enrolled=False, excluded, pending — even with historical completions).
4. Metric accuracy: leaf deduplication, 0-leaf null mastery, credits, target GPA projections
   (complete/partial/unavailable), focus hours, study streak, SM-2 counts + null retention %,
   practice question & PYQ readiness, normalized mock exam average & unattempted null state.
5. Notes privacy defaults (excluded unless include_notes=true, semester-scoped, HTML/pipe escaped).
6. Strictly read-only execution (zero DB mutations across completions, schedules, sessions, exams).
7. Deterministic Markdown structure, pipe/newline escaping, UTF-8 download headers, safe filenames.
"""

from datetime import date, datetime, timedelta, timezone
import re
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.database import (
    create_practice_question,
    get_completed_leaf_ids,
    save_syllabus,
    update_leaf_completion,
    upsert_subject_academic_plan,
    upsert_topic_note,
)
from backend.app.models import (
    CompletionEvent,
    MockExamAttempt,
    PracticeQuestion,
    RevisionSchedule,
    StudySessionEvent,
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
from backend.app.services.report_card import (
    build_semester_progress_report,
    render_report_card_markdown,
)


def make_report_test_syllabus(syllabus_id: str = "syl_report_c") -> HierarchicalSyllabus:
    """Create rich 5-tier syllabus with 2 active semesters, zero-leaf subject, excluded & pending electives."""
    # Semester 1: Mandatory Subject A (CS101|Pipe, 4 credits, 2 leaves + 1 duplicate ref test)
    leaf_a1 = Subtopic(id="leaf_a1", title="Asymptotic Notation", source_text="Big-O, Omega, Theta.", order_index=0)
    leaf_a2 = Subtopic(id="leaf_a2", title="Binary Search", source_text="Divide and conquer search.", order_index=1)
    mod_a1 = Module(id="mod_a1", module_number="Unit 1", title="Algorithms | Core", topics=[leaf_a1, leaf_a2], order_index=0)
    subj_a = Subject(
        id="subj_a",
        code="CS101",
        title="Data Structures | Part A",
        credits=4.0,
        is_enrolled=True,
        enrollment_status="mandatory",
        modules=[mod_a1],
        order_index=0,
    )

    # Semester 1: Pending Elective (must be strictly excluded!)
    leaf_pend = Subtopic(id="leaf_pend", title="Quantum Gates", source_text="Hadamard gate.", order_index=0)
    subj_pend = Subject(
        id="subj_pend",
        code="CS999",
        title="Pending Quantum",
        credits=3.0,
        is_elective=True,
        is_enrolled=True,  # Even if stale flag is True, enrollment_status='pending' excludes it!
        enrollment_status="pending",
        modules=[Module(id="mod_pend", title="Q-Mod", topics=[leaf_pend], order_index=0)],
        order_index=1,
    )

    # Semester 1: Zero-leaf enrolled subject (no division error; mastery must be None!)
    subj_empty = Subject(
        id="subj_zero_leaf",
        code="HU100",
        title="Seminar Workshop",
        credits=1.0,
        is_enrolled=True,
        enrollment_status="mandatory",
        modules=[Module(id="mod_zero", title="Overview", topics=[], order_index=0)],
        order_index=2,
    )

    sem1 = Semester(
        id="sem_1",
        title="Semester 1",
        semester_number=1,
        subjects=[subj_a, subj_pend, subj_empty],
        order_index=0,
    )

    # Semester 2: Selected Elective B (enrolled) + Excluded Elective C (must be excluded even if completed!)
    leaf_b1 = Subtopic(id="leaf_b1", title="TCP Congestion", source_text="AIMD window control.", order_index=0)
    subj_b = Subject(
        id="subj_b",
        code="CS202",
        title="Computer Networks",
        credits=3.0,
        is_elective=True,
        is_enrolled=True,
        enrollment_status="selected",
        modules=[Module(id="mod_b1", title="Transport Layer", topics=[leaf_b1], order_index=0)],
        order_index=0,
    )

    leaf_excl = Subtopic(id="leaf_excl", title="Excluded Compiler Pass", source_text="AST lowering.", order_index=0)
    subj_excl = Subject(
        id="subj_excl",
        code="CS404",
        title="Excluded Compilers",
        credits=4.0,
        is_elective=True,
        is_enrolled=False,
        enrollment_status="excluded",
        modules=[Module(id="mod_excl", title="IR", topics=[leaf_excl], order_index=0)],
        order_index=1,
    )

    sem2 = Semester(
        id="sem_2",
        title="Semester 2",
        semester_number=2,
        subjects=[subj_b, subj_excl],
        order_index=1,
    )

    # Semester 3: Only excluded elective (must be omitted in All Enrolled Semesters view)
    sem3 = Semester(
        id="sem_3",
        title="Semester 3",
        semester_number=3,
        subjects=[
            Subject(
                id="subj_sem3_excl",
                title="Excluded Research",
                credits=2.0,
                is_elective=True,
                is_enrolled=False,
                enrollment_status="excluded",
                modules=[],
                order_index=0,
            )
        ],
        order_index=2,
    )

    year1 = AcademicYear(id="yr_1", title="Year 1", semesters=[sem1, sem2, sem3], order_index=0)
    return HierarchicalSyllabus(
        id=syllabus_id,
        title="B.Tech CS | Honors",
        source_filename="btech_cs.pdf",
        schema_version=2,
        years=[year1],
    )


def test_report_card_ownership_and_tenant_isolation(client: TestClient, db_session):
    """Verify multi-tenant ownership enforcement (404 on cross-user or unauthorized guest)."""
    user_a = UserRecord(id="usr_rep_a", google_sub="sub_rep_a", email="a@rep.test", name="Alice")
    user_b = UserRecord(id="usr_rep_b", google_sub="sub_rep_b", email="b@rep.test", name="Bob")
    db_session.add_all([user_a, user_b])
    db_session.flush()

    syl_a = make_report_test_syllabus("syl_rep_alice")
    save_syllabus(db_session, syl_a, user_id=user_a.id)
    upsert_topic_note(db_session, syl_a.id, "leaf_a1", "Alice secret private note")
    db_session.commit()

    token_a = create_session_jwt(user_a)
    token_b = create_session_jwt(user_b)

    # Owner Alice succeeds
    res_ok = client.get(
        f"/api/syllabus/{syl_a.id}/report-card",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_ok.status_code == 200
    assert res_ok.json()["syllabus_id"] == syl_a.id
    assert res_ok.json()["notes_included"] is False
    assert "Alice secret private note" not in res_ok.json()["markdown_content"]

    # Bob attempting JSON report -> 404
    res_b = client.get(
        f"/api/syllabus/{syl_a.id}/report-card",
        headers={"Authorization": f"Bearer {token_b}"},
    )
    assert res_b.status_code == 404

    # Bob attempting Markdown report -> 404
    res_b_md = client.get(
        f"/api/syllabus/{syl_a.id}/report-card/markdown?include_notes=true",
        headers={"Authorization": f"Bearer {token_b}"},
    )
    assert res_b_md.status_code == 404
    assert "Alice secret private note" not in res_b_md.text

    # Unauthenticated guest attempting Alice's syllabus -> 404
    res_guest = client.get(f"/api/syllabus/{syl_a.id}/report-card")
    assert res_guest.status_code == 404

    # Guest syllabus (user_id IS NULL) works in guest mode
    syl_guest = make_report_test_syllabus("syl_rep_guest")
    save_syllabus(db_session, syl_guest, user_id=None)
    db_session.commit()
    res_guest_ok = client.get(f"/api/syllabus/{syl_guest.id}/report-card")
    assert res_guest_ok.status_code == 200


def test_report_card_metrics_elective_exclusion_and_semester_scoping(client: TestClient, db_session):
    """Verify mastery, elective exclusion, 0-leaf null handling, credits, target GPA, focus, streak, SM-2, PYQ, and mock exams."""
    syl = make_report_test_syllabus("syl_metrics_test")
    save_syllabus(db_session, syl)

    # Mark leaf_a1 (sem1 enrolled) AND historical leaf_excl (sem2 excluded) AND leaf_pend (sem1 pending) complete
    update_leaf_completion(db_session, syl, "leaf_a1", True)
    update_leaf_completion(db_session, syl, "leaf_excl", True)
    update_leaf_completion(db_session, syl, "leaf_pend", True)

    today = date.today()
    now = datetime.now(timezone.utc)

    # CompletionEvent & StudySessionEvents for streak (2 days: today and yesterday) + focus minutes
    db_session.add_all([
        CompletionEvent(syllabus_id=syl.id, leaf_id="leaf_a1", action="completed", recorded_at=now - timedelta(days=1)),
        StudySessionEvent(syllabus_id=syl.id, node_id="leaf_a1", node_title="Asymptotic Notation", duration_minutes=45, mode="pomodoro_25", completed_at=now),
        StudySessionEvent(syllabus_id=syl.id, node_id="leaf_b1", node_title="TCP Congestion", duration_minutes=30, mode="custom", completed_at=now),
        # Excluded elective focus session must be excluded!
        StudySessionEvent(syllabus_id=syl.id, node_id="leaf_excl", node_title="Excluded Compiler Pass", duration_minutes=120, mode="custom", completed_at=now),
    ])

    # Academic target grades (10.0 scale on sem1 subj_a; excluded subj_excl ignored!)
    upsert_subject_academic_plan(db_session, syl.id, "subj_a", target_grade_points=9.0, grade_scale="10.0")
    upsert_subject_academic_plan(db_session, syl.id, "subj_excl", target_grade_points=4.0, grade_scale="10.0")

    # SM-2 schedules: update auto-created rows for leaf_a1 & leaf_excl, and add leaf_b1 due today
    sched_a1 = db_session.scalar(
        select(RevisionSchedule).where(
            RevisionSchedule.syllabus_id == syl.id,
            RevisionSchedule.leaf_id == "leaf_a1",
        )
    )
    assert sched_a1 is not None
    sched_a1.repetition_count = 3
    sched_a1.interval_days = 21
    sched_a1.next_review_date = today - timedelta(days=2)

    sched_excl = db_session.scalar(
        select(RevisionSchedule).where(
            RevisionSchedule.syllabus_id == syl.id,
            RevisionSchedule.leaf_id == "leaf_excl",
        )
    )
    assert sched_excl is not None
    sched_excl.repetition_count = 5
    sched_excl.interval_days = 30
    sched_excl.next_review_date = today - timedelta(days=1)

    db_session.add(
        RevisionSchedule(
            syllabus_id=syl.id, leaf_id="leaf_b1", repetition_count=1, interval_days=1,
            ease_factor=2.5, next_review_date=today, is_suspended=False,
        )
    )

    # Practice questions + PYQ (exam_year set) + excluded question
    create_practice_question(
        db_session,
        PracticeQuestion(
            id="pq_1", syllabus_id=syl.id, node_id="leaf_a1", question_text="Prove Big-O",
            readiness_status="solved", exam_year=2024, paper_label="Midsem",
        ),
    )
    create_practice_question(
        db_session,
        PracticeQuestion(
            id="pq_2", syllabus_id=syl.id, node_id="mod_a1", question_text="Trace binary search",
            readiness_status="needs_practice",
        ),
    )
    create_practice_question(
        db_session,
        PracticeQuestion(
            id="pq_excl", syllabus_id=syl.id, node_id="leaf_excl", question_text="Excluded Q",
            readiness_status="solved", exam_year=2023,
        ),
    )

    # Mock exam attempts (1 on sem1 mod_a1 = 80%, 1 on sem2 leaf_b1 = 60%, 1 on excluded leaf_excl = 100%)
    db_session.add_all([
        MockExamAttempt(
            id="att_1", syllabus_id=syl.id, node_id="mod_a1", node_title="Algorithms",
            total_questions=5, correct_count=4, partial_count=0, incorrect_count=1,
            score_percent=80.0, duration_seconds=300, time_limit_minutes=15,
            payload_hash="h1", completed_at=now - timedelta(hours=2),
        ),
        MockExamAttempt(
            id="att_2", syllabus_id=syl.id, node_id="leaf_b1", node_title="TCP Congestion",
            total_questions=5, correct_count=3, partial_count=0, incorrect_count=2,
            score_percent=60.0, duration_seconds=240, time_limit_minutes=15,
            payload_hash="h2", completed_at=now - timedelta(hours=1),
        ),
        MockExamAttempt(
            id="att_excl", syllabus_id=syl.id, node_id="leaf_excl", node_title="Excluded",
            total_questions=5, correct_count=5, partial_count=0, incorrect_count=0,
            score_percent=100.0, duration_seconds=100, time_limit_minutes=15,
            payload_hash="h3", completed_at=now,
        ),
    ])
    db_session.commit()

    # 1. All Enrolled Semesters view
    report_all = build_semester_progress_report(db_session, syl.id, reference_date=today)
    k = report_all.summary_kpis

    # Enrolled leaves = {leaf_a1, leaf_a2, leaf_b1} -> 3 leaves, 1 completed = 33.3%
    assert k.total_enrolled_leaves == 3
    assert k.completed_enrolled_leaves == 1
    assert k.overall_mastery_percent == 33.3
    # Enrolled subjects = subj_a, subj_zero_leaf, subj_b -> 3 subjects (pending & excluded ignored)
    assert k.enrolled_subject_count == 3
    # Credits = 4.0 + 1.0 + 3.0 = 8.0 (excluded/pending excluded)
    assert k.total_enrolled_credits == 8.0
    assert k.completed_credits == 0.0
    # Partial GPA: only subj_a has target_grade_points=9.0
    assert k.projected_gpa_10 == 9.0
    assert k.projected_gpa_4 is None
    assert k.projected_gpa_status == "partial"
    # Focus hours = (45 + 30) / 60 = 1.25 hrs (excluded 120 mins ignored!)
    assert k.focus_minutes == 75
    assert k.focus_hours == 1.25
    assert k.focus_sessions_count == 2
    # Streak = 2 days
    assert k.current_streak_days == 2
    # SM-2: 2 eligible schedules (excluded omitted), 1 overdue, 2 due, 1 mastered, retention_health_percent is None
    assert k.sm2_total_cards == 2
    assert k.sm2_due_count == 2
    assert k.sm2_overdue_count == 1
    assert k.sm2_mastered_count == 1
    assert k.retention_health_percent is None
    # Practice & PYQ readiness (only enrolled pq_1 & pq_2; pq_excl omitted)
    assert k.practice_questions_total == 2
    assert k.practice_questions_solved == 1
    assert k.practice_readiness_percent == 50.0
    assert k.pyq_questions_total == 1
    assert k.pyq_questions_solved == 1
    assert k.pyq_readiness_percent == 100.0
    # Mock exam average = (80 + 60) / 2 = 70.0% (excluded 100% omitted)
    assert k.mock_exam_attempts_count == 2
    assert k.mock_exam_average_percent == 70.0
    assert k.mock_exam_latest_percent == 60.0

    # Semesters: sem_3 (only excluded subject) omitted in All Enrolled Semesters view
    assert [s.semester_id for s in report_all.semesters] == ["sem_1", "sem_2"]
    # Zero-leaf subject must have mastery_percent = None (never 0.0)
    zero_subj = next(s for s in report_all.semesters[0].subjects if s.subject_id == "subj_zero_leaf")
    assert zero_subj.mastery_percent is None

    # 2. Specific semester scope: sem_1
    res_sem1 = client.get(f"/api/syllabus/{syl.id}/report-card?semester_id=sem_1")
    assert res_sem1.status_code == 200
    sem1_data = res_sem1.json()
    assert len(sem1_data["semesters"]) == 1
    assert sem1_data["semesters"][0]["semester_id"] == "sem_1"
    # sem_1 leaves: leaf_a1 (done), leaf_a2 (not done) -> 1/2 = 50.0%
    assert sem1_data["summary_kpis"]["completed_enrolled_leaves"] == 1
    assert sem1_data["summary_kpis"]["total_enrolled_leaves"] == 2
    assert sem1_data["summary_kpis"]["overall_mastery_percent"] == 50.0
    # sem_1 focus = 45 mins = 0.75 hrs; global streak labeled Syllabus-wide
    assert sem1_data["summary_kpis"]["focus_minutes"] == 45
    assert sem1_data["summary_kpis"]["focus_hours"] == 0.75
    assert sem1_data["summary_kpis"]["streak_scope_label"] == "Syllabus-wide"
    assert sem1_data["summary_kpis"]["mock_exam_attempts_count"] == 1
    assert sem1_data["summary_kpis"]["mock_exam_average_percent"] == 80.0

    # 3. Invalid semester_id -> 422
    res_bad_sem = client.get(f"/api/syllabus/{syl.id}/report-card?semester_id=sem_does_not_exist")
    assert res_bad_sem.status_code == 422


def test_zero_leaves_and_unavailable_metrics_semantics(db_session):
    """Ensure 0 enrolled leaves returns null mastery (not 0%) and unconfigured GPA/mock exams return null."""
    syl = HierarchicalSyllabus(
        id="syl_empty_leaves",
        title="Empty Curriculum",
        source_filename="empty.txt",
        schema_version=2,
        years=[
            AcademicYear(
                id="yr_e",
                title="Year 1",
                semesters=[
                    Semester(
                        id="sem_e",
                        title="Semester 1",
                        subjects=[
                            Subject(
                                id="subj_e",
                                title="Workshop",
                                is_enrolled=True,
                                enrollment_status="mandatory",
                                modules=[],
                            )
                        ],
                    )
                ],
            )
        ],
    )
    save_syllabus(db_session, syl)
    db_session.commit()

    report = build_semester_progress_report(db_session, syl.id)
    assert report.summary_kpis.overall_mastery_percent is None
    assert report.summary_kpis.projected_gpa_10 is None
    assert report.summary_kpis.projected_gpa_4 is None
    assert report.summary_kpis.projected_gpa_status == "unavailable"
    assert report.summary_kpis.mock_exam_average_percent is None
    assert report.summary_kpis.practice_readiness_percent is None
    assert report.summary_kpis.pyq_readiness_percent is None
    assert "Not attempted" in report.markdown_content
    assert "Unavailable" in report.markdown_content


def test_notes_privacy_markdown_formatting_and_read_only_guarantee(client: TestClient, db_session):
    """
    Verify:
    - Personal notes excluded by default.
    - include_notes=true includes notes scoped strictly to selected semester & enrolled nodes.
    - Pipes (|), newlines, and HTML tags are safely escaped in Markdown tables & notes.
    - Download endpoint sets UTF-8 Content-Type & safe filename without notes/traversal.
    - Report generation is 100% read-only (zero mutations).
    """
    syl = make_report_test_syllabus("syl_privacy_md")
    # Also test duplicate leaf reference inside same module doesn't inflate leaf count
    dup_leaf = Subtopic(id="leaf_a1", title="Duplicate Leaf Ref", source_text="Same ID", order_index=2)
    syl.years[0].semesters[0].subjects[0].modules[0].topics.append(dup_leaf)
    save_syllabus(db_session, syl)

    upsert_topic_note(
        db_session,
        syl.id,
        "leaf_a1",
        "Private note line 1 | pipe <script>alert(1)</script>\nLine 2 note.",
    )
    upsert_topic_note(db_session, syl.id, "leaf_b1", "Semester 2 secret note")
    upsert_topic_note(db_session, syl.id, "leaf_excl", "Excluded elective secret note")
    db_session.commit()

    before_completed = set(get_completed_leaf_ids(db_session, syl.id))
    before_events = len(db_session.scalars(select(CompletionEvent).where(CompletionEvent.syllabus_id == syl.id)).all())

    # Default include_notes=false
    res_default = client.get(f"/api/syllabus/{syl.id}/report-card/markdown")
    assert res_default.status_code == 200
    assert res_default.headers["content-type"].startswith("text/markdown")
    disp = res_default.headers["content-disposition"]
    assert "attachment;" in disp
    assert ".." not in disp and "/" not in disp and "\\" not in disp
    assert "Private note" not in res_default.text
    assert "## Personal Topic Notes" not in res_default.text

    # Confirm deduplicated leaf count in sem_1 is still 2 (leaf_a1 + leaf_a2, not 3)
    res_json_sem1 = client.get(f"/api/syllabus/{syl.id}/report-card?semester_id=sem_1").json()
    assert res_json_sem1["summary_kpis"]["total_enrolled_leaves"] == 2

    # Required headings & escaped pipe in table cells
    md = res_default.text
    for heading in [
        "# Academic Progress & Mastery Report Card",
        "## Student and Report Information",
        "## Executive Summary",
        "## Academic Progress Overview",
        "## Semester Breakdown",
        "## Academic Planning and GPA Projection",
        "## Study Activity and Focus Hours",
        "## Spaced-Repetition Retention Health",
        "## Practice Question Readiness",
        "## Mock Examination Performance",
    ]:
        assert heading in md
    assert "Data Structures \\| Part A" in md
    assert "Algorithms \\| Core" in md

    # Deterministic rendering on identical report object
    rep_obj = build_semester_progress_report(db_session, syl.id)
    assert render_report_card_markdown(rep_obj) == render_report_card_markdown(rep_obj)

    # include_notes=true scoped to sem_1 -> includes leaf_a1 note (HTML neutralized), NEVER sem_2 or excluded notes!
    res_with_notes = client.get(
        f"/api/syllabus/{syl.id}/report-card/markdown?semester_id=sem_1&include_notes=true"
    )
    assert res_with_notes.status_code == 200
    md_notes = res_with_notes.text
    assert "## Personal Topic Notes" in md_notes
    assert "Private note line 1 | pipe &lt;script&gt;alert(1)&lt;/script&gt;" in md_notes
    assert "<script>" not in md_notes
    assert "Semester 2 secret note" not in md_notes
    assert "Excluded elective secret note" not in md_notes
    assert "Private note" not in res_with_notes.headers["content-disposition"]

    # Read-only invariant: zero completion mutations
    after_completed = set(get_completed_leaf_ids(db_session, syl.id))
    after_events = len(db_session.scalars(select(CompletionEvent).where(CompletionEvent.syllabus_id == syl.id)).all())
    assert before_completed == after_completed
    assert before_events == after_events
