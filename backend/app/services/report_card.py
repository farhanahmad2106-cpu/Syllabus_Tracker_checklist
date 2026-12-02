"""Exportable Semester Progress & Mastery Report Card Builder (Phase 19 Cycle C).

Guarantees:
- Read-only analytical projection: never mutates leaf completions, revision schedules,
  mock exams, practice questions, academic plans, or focus sessions.
- Zero-file-bucket / stateless generation: derives JSON & Markdown strictly in memory.
- Multi-tenant ownership & strict elective exclusion: excluded/pending electives contribute 0.
- Privacy by default: personal TopicNote entries are excluded unless include_notes=True.
- Reuses canonical analytics (compute_syllabus_analytics) and academic planner
  (compute_credit_and_gpa_plan) engines without duplicating business logic.
"""

from datetime import date, datetime, timezone
import json
from typing import Dict, List, Optional, Set, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.database import (
    get_all_syllabus_notes,
    get_completed_leaf_ids,
    get_mock_exam_history,
    get_practice_questions,
    get_syllabus_record,
)
from backend.app.exceptions import InvalidNodeError, SyllabusNotFoundError
from backend.app.models import (
    MockExamAttempt,
    PracticeQuestion,
    RevisionSchedule,
    StudySessionEvent,
)
from backend.app.progress import is_subject_enrolled
from backend.app.schemas import (
    HierarchicalSyllabus,
    ProgressReportCardResponse,
    ReportMockAttemptItem,
    ReportModuleRow,
    ReportPersonalNoteItem,
    ReportSemesterOption,
    ReportSemesterSection,
    ReportSubjectRow,
    ReportSummaryKpis,
)
from backend.app.services.academic_planner import compute_credit_and_gpa_plan
from backend.app.services.analytics import compute_syllabus_analytics


def _pct_or_none(completed: int, total: int) -> Optional[float]:
    """Compute completion/readiness percentage without silent zero on empty denominator."""
    if total <= 0:
        return None
    return round((completed / total) * 100.0, 1)


def _fmt_pct(val: Optional[float], empty_label: str = "Unavailable") -> str:
    if val is None:
        return empty_label
    return f"{val:.1f}%"


def _fmt_num(val: Optional[float], decimals: int = 2, empty_label: str = "Unavailable") -> str:
    if val is None:
        return empty_label
    return f"{val:.{decimals}f}"


def _sanitize_md_text(text: str) -> str:
    """Neutralize raw HTML angle brackets while preserving readable Markdown text."""
    return (text or "").replace("<", "&lt;").replace(">", "&gt;")


def _escape_md_cell(text: Optional[str]) -> str:
    """Escape Markdown table pipe delimiters and normalize line breaks for safe single-line cells."""
    if not text:
        return ""
    cleaned = _sanitize_md_text(str(text))
    cleaned = cleaned.replace("\r\n", " ").replace("\n", " ").replace("\r", " ")
    cleaned = cleaned.replace("|", "\\|")
    return " ".join(cleaned.split()).strip()


def render_report_card_markdown(report: ProgressReportCardResponse) -> str:
    """
    Deterministic UTF-8 Markdown formatter rendering ONLY from the validated report object.
    Does not query the database or mutate external state.
    """
    kpis = report.summary_kpis
    lines: List[str] = []

    lines.append("# Academic Progress & Mastery Report Card")
    lines.append("")

    # 1. Student and Report Information
    lines.append("## Student and Report Information")
    lines.append("")
    lines.append(f"- **Syllabus:** {_escape_md_cell(report.syllabus_title)}")
    lines.append(f"- **Source Document:** `{_escape_md_cell(report.source_filename)}`")
    lines.append(f"- **Report Scope:** {_escape_md_cell(report.scope_label)}")
    lines.append(f"- **Generated At:** `{report.generated_at}`")
    lines.append(
        f"- **Personal Topic Notes:** {'Included (authorized user scope)' if report.notes_included else 'Excluded (privacy default)'}"
    )
    lines.append("")

    # 2. Executive Summary
    lines.append("## Executive Summary")
    lines.append("")
    lines.append("| Metric | Value | Scope / Availability |")
    lines.append("| :--- | :--- | :--- |")
    lines.append(
        f"| Overall Mastery | {_fmt_pct(kpis.overall_mastery_percent, 'Unavailable (0 leaves)')} "
        f"({kpis.completed_enrolled_leaves}/{kpis.total_enrolled_leaves} leaves) | Enrolled curriculum |"
    )
    lines.append(
        f"| Enrolled Subjects | {kpis.enrolled_subject_count} | Excluded/pending electives omitted |"
    )
    lines.append(
        f"| Enrolled Credits | {kpis.total_enrolled_credits:.2f} total ({kpis.completed_credits:.2f} completed) | Enrolled courses |"
    )

    gpa_parts: List[str] = []
    if kpis.projected_gpa_10 is not None:
        gpa_parts.append(f"{kpis.projected_gpa_10:.2f} / 10.0")
    if kpis.projected_gpa_4 is not None:
        gpa_parts.append(f"{kpis.projected_gpa_4:.2f} / 4.0")
    gpa_str = ", ".join(gpa_parts) if gpa_parts else "Unavailable"
    gpa_note = kpis.projected_gpa_reason or f"Target projection ({kpis.projected_gpa_status})"
    lines.append(f"| Projected Target GPA | {gpa_str} | {_escape_md_cell(gpa_note)} |")

    lines.append(
        f"| Focus Hours | {kpis.focus_hours:.2f} hrs ({kpis.focus_minutes} mins across {kpis.focus_sessions_count} sessions) | {_escape_md_cell(kpis.focus_scope_label)} |"
    )
    lines.append(
        f"| Study Streak | {kpis.current_streak_days} days (longest: {kpis.longest_streak_days} days) | {_escape_md_cell(kpis.streak_scope_label)} |"
    )
    lines.append(
        f"| SM-2 Retention Health | {kpis.sm2_mastered_count}/{kpis.sm2_total_cards} mastered ({kpis.sm2_due_count} due, {kpis.sm2_overdue_count} overdue) | Retention %: Unavailable (counts only) |"
    )
    lines.append(
        f"| Practice Question Readiness | {_fmt_pct(kpis.practice_readiness_percent, 'Unavailable (0 questions)')} "
        f"({kpis.practice_questions_solved}/{kpis.practice_questions_total} solved) | Enrolled question bank |"
    )
    lines.append(
        f"| PYQ Readiness | {_fmt_pct(kpis.pyq_readiness_percent, 'Not tracked / 0 PYQs')} "
        f"({kpis.pyq_questions_solved}/{kpis.pyq_questions_total} solved) | Past-paper questions |"
    )
    lines.append(
        f"| Mock Examination Performance | {_fmt_pct(kpis.mock_exam_average_percent, 'Not attempted')} "
        f"({kpis.mock_exam_attempts_count} attempts) | Normalized percentage avg |"
    )
    lines.append("")

    # 3. Academic Progress Overview
    lines.append("## Academic Progress Overview")
    lines.append("")
    if kpis.total_enrolled_leaves > 0:
        lines.append(
            f"Completed **{kpis.completed_enrolled_leaves}** of **{kpis.total_enrolled_leaves}** canonical enrolled subtopic leaves "
            f"(**{_fmt_pct(kpis.overall_mastery_percent)}** overall mastery across **{kpis.enrolled_subject_count}** enrolled subject(s))."
        )
    else:
        lines.append("No measurable enrolled subtopic leaves are present in the selected academic scope.")
    lines.append("")

    # 4. Semester Breakdown
    lines.append("## Semester Breakdown")
    lines.append("")
    if not report.semesters:
        lines.append("No enrolled semesters available for the selected scope.")
        lines.append("")
    else:
        for sem in report.semesters:
            lines.append(f"### {_escape_md_cell(sem.semester_title)} ({_escape_md_cell(sem.year_title)})")
            lines.append("")
            lines.append(
                f"- **Enrolled Subjects:** {sem.enrolled_subject_count}  "
                f"| **Semester Mastery:** {_fmt_pct(sem.mastery_percent, 'Unavailable')} ({sem.completed_leaves}/{sem.total_leaves} leaves)  "
                f"| **Credits:** {sem.completed_credits:.2f}/{sem.total_enrolled_credits:.2f} completed"
            )
            lines.append("")

            # Subject Mastery Table
            lines.append("#### Subject Mastery")
            lines.append("")
            if sem.subjects:
                lines.append("| Code | Subject | Credits | Leaves | Mastery | Target Grade |")
                lines.append("| :--- | :--- | :---: | :---: | :---: | :--- |")
                for subj in sem.subjects:
                    code_str = _escape_md_cell(subj.subject_code or "-")
                    title_str = _escape_md_cell(subj.subject_title)
                    if subj.is_elective:
                        title_str += " *(Elective)*"
                    cred_str = _fmt_num(subj.effective_credits, 1, "Unassigned")
                    leaf_str = f"{subj.completed_leaves}/{subj.total_leaves}"
                    mastery_str = _fmt_pct(subj.mastery_percent, "Unavailable")
                    tg_str = (
                        f"{subj.target_grade_points:.2f} ({subj.grade_scale})"
                        if subj.target_grade_points is not None
                        else "Not configured"
                    )
                    lines.append(
                        f"| {code_str} | {title_str} | {cred_str} | {leaf_str} | {mastery_str} | {tg_str} |"
                    )
            else:
                lines.append("*No enrolled subjects in this semester.*")
            lines.append("")

            # Module Completion Table
            lines.append("#### Module Completion")
            lines.append("")
            has_modules = any(s.modules for s in sem.subjects)
            if has_modules:
                lines.append("| Subject | Module | Leaves | Mastery |")
                lines.append("| :--- | :--- | :---: | :---: |")
                for subj in sem.subjects:
                    for mod in subj.modules:
                        mod_label = (
                            f"{mod.module_number}: {mod.module_title}"
                            if mod.module_number
                            else mod.module_title
                        )
                        lines.append(
                            f"| {_escape_md_cell(subj.subject_title)} | {_escape_md_cell(mod_label)} | "
                            f"{mod.completed_leaves}/{mod.total_leaves} | {_fmt_pct(mod.mastery_percent, 'Unavailable')} |"
                        )
            else:
                lines.append("*No modules recorded for enrolled subjects in this semester.*")
            lines.append("")

            # Examination and PYQ Readiness Table
            lines.append("#### Examination and PYQ Readiness")
            lines.append("")
            if sem.subjects:
                lines.append("| Subject | Practice Question Readiness | PYQ Readiness |")
                lines.append("| :--- | :--- | :--- |")
                for subj in sem.subjects:
                    pq_str = (
                        f"{subj.exam_readiness_percent:.1f}% ({subj.exam_questions_solved}/{subj.exam_questions_total} solved)"
                        if subj.exam_readiness_percent is not None
                        else "No questions"
                    )
                    pyq_str = (
                        f"{subj.pyq_readiness_percent:.1f}% ({subj.pyq_questions_solved}/{subj.pyq_questions_total} solved)"
                        if subj.pyq_readiness_percent is not None
                        else "Not tracked"
                    )
                    lines.append(
                        f"| {_escape_md_cell(subj.subject_title)} | {pq_str} | {pyq_str} |"
                    )
            else:
                lines.append("*No enrolled subjects in this semester.*")
            lines.append("")

    # 5. Academic Planning and GPA Projection
    lines.append("## Academic Planning and GPA Projection")
    lines.append("")
    lines.append(f"- **Total Declared Enrolled Credits:** {kpis.total_enrolled_credits:.2f}")
    lines.append(f"- **Completed Credits (100% leaf completion):** {kpis.completed_credits:.2f}")
    lines.append(f"- **Projected Target GPA Status:** `{kpis.projected_gpa_status}`")
    if kpis.projected_gpa_10 is not None:
        lines.append(f"- **Projected Target GPA (10.0 Scale):** {kpis.projected_gpa_10:.2f}")
    if kpis.projected_gpa_4 is not None:
        lines.append(f"- **Projected Target GPA (4.0 Scale):** {kpis.projected_gpa_4:.2f}")
    if kpis.projected_gpa_10 is None and kpis.projected_gpa_4 is None:
        lines.append(
            f"- **Projected Target GPA:** Unavailable ({_escape_md_cell(kpis.projected_gpa_reason or 'Insufficient target grade/credit data')})"
        )
    elif kpis.projected_gpa_reason:
        lines.append(f"- **Projection Note:** {_escape_md_cell(kpis.projected_gpa_reason)}")
    lines.append("")

    # 6. Study Activity and Focus Hours
    lines.append("## Study Activity and Focus Hours")
    lines.append("")
    lines.append(
        f"- **Completed Focus Time ({_escape_md_cell(kpis.focus_scope_label)}):** {kpis.focus_hours:.2f} hours "
        f"({kpis.focus_minutes} minutes across {kpis.focus_sessions_count} session(s))"
    )
    lines.append(
        f"- **Active Study Streak ({_escape_md_cell(kpis.streak_scope_label)}):** {kpis.current_streak_days} days "
        f"(Longest: {kpis.longest_streak_days} days)"
    )
    lines.append("")

    # 7. Spaced-Repetition Retention Health
    lines.append("## Spaced-Repetition Retention Health")
    lines.append("")
    lines.append(f"- **Total Eligible SM-2 Cards:** {kpis.sm2_total_cards}")
    lines.append(f"- **Due Reviews (incl. overdue):** {kpis.sm2_due_count} ({kpis.sm2_overdue_count} overdue)")
    lines.append(f"- **Mastered / Mature Cards (reps >= 3 or interval >= 21d):** {kpis.sm2_mastered_count}")
    lines.append(
        f"- **Retention Percentage:** {_fmt_pct(kpis.retention_health_percent, 'Unavailable (repository tracks SM-2 schedule states without synthetic retention %) ')}"
    )
    lines.append("")

    # 8. Practice Question Readiness
    lines.append("## Practice Question Readiness")
    lines.append("")
    if kpis.practice_readiness_percent is not None:
        lines.append(
            f"- **Question Bank Readiness:** {kpis.practice_readiness_percent:.1f}% "
            f"({kpis.practice_questions_solved}/{kpis.practice_questions_total} solved)"
        )
    else:
        lines.append("- **Question Bank Readiness:** Unavailable (0 practice questions mapped to enrolled scope)")
    if kpis.pyq_readiness_percent is not None:
        lines.append(
            f"- **Past-Paper (PYQ) Readiness:** {kpis.pyq_readiness_percent:.1f}% "
            f"({kpis.pyq_questions_solved}/{kpis.pyq_questions_total} solved)"
        )
    else:
        lines.append("- **Past-Paper (PYQ) Readiness:** Not tracked / 0 year-tagged PYQs in enrolled scope")
    lines.append("")

    # 9. Mock Examination Performance
    lines.append("## Mock Examination Performance")
    lines.append("")
    if report.recent_mock_attempts:
        lines.append(
            f"- **Eligible Attempts:** {kpis.mock_exam_attempts_count}  "
            f"| **Average Score:** {_fmt_pct(kpis.mock_exam_average_percent)}  "
            f"| **Latest Score:** {_fmt_pct(kpis.mock_exam_latest_percent)}"
        )
        lines.append("")
        lines.append("| Scope / Node | Score | Correct | Partial | Incorrect | Completed At |")
        lines.append("| :--- | :---: | :---: | :---: | :---: | :--- |")
        for att in report.recent_mock_attempts:
            lines.append(
                f"| {_escape_md_cell(att.node_title)} | {att.score_percent:.1f}% | "
                f"{att.correct_count} | {att.partial_count} | {att.incorrect_count} | {att.completed_at} |"
            )
    else:
        lines.append("Not attempted — no completed mock examination attempts in this academic scope.")
    lines.append("")

    # 10. Personal Topic Notes (ONLY when explicitly requested)
    if report.notes_included and report.personal_notes:
        lines.append("## Personal Topic Notes")
        lines.append("")
        for note in report.personal_notes:
            lines.append(
                f"### {_escape_md_cell(note.topic_title)} "
                f"*({_escape_md_cell(note.semester_title)} &rsaquo; {_escape_md_cell(note.subject_title)} &rsaquo; {_escape_md_cell(note.module_title)})*"
            )
            lines.append("")
            for nline in _sanitize_md_text(note.content.strip()).splitlines():
                lines.append(f"> {nline}")
            lines.append("")

    return "\n".join(lines).strip() + "\n"


def build_semester_progress_report(
    session: Session,
    syllabus_id: str,
    semester_id: Optional[str] = None,
    include_notes: bool = False,
    user_id: Optional[str] = None,
    reference_date: Optional[date] = None,
) -> ProgressReportCardResponse:
    """
    Build a read-only Semester Progress & Mastery Report Card for an authorized syllabus.

    Enforces:
    - Multi-tenant ownership isolation (404 when syllabus does not exist or belongs to another user).
    - Strict semester validation (InvalidNodeError -> 422 when semester_id is invalid).
    - Strict elective exclusion across leaves, credits, GPA, focus, SM-2, questions, and mock exams.
    - Default notes privacy (TopicNotes omitted unless include_notes=True).
    """
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)
    if rec.user_id is not None and user_id != rec.user_id:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)

    ref_date = reference_date or date.today()
    now_utc = datetime.now(timezone.utc)

    # Validate semester_id if supplied & collect available semester selector options
    available_semesters: List[ReportSemesterOption] = []
    matched_semester_meta: Optional[Tuple[str, str]] = None  # (year_title, sem_title)

    for yr in syllabus.years:
        for sem in yr.semesters:
            enrolled_subjs_in_sem = [s for s in sem.subjects if is_subject_enrolled(s)]
            available_semesters.append(
                ReportSemesterOption(
                    semester_id=sem.id,
                    semester_title=sem.title,
                    year_title=yr.title,
                    enrolled_subject_count=len(enrolled_subjs_in_sem),
                )
            )
            if semester_id and sem.id == semester_id:
                matched_semester_meta = (yr.title, sem.title)

    if semester_id is not None and matched_semester_meta is None:
        raise InvalidNodeError(
            semester_id,
            f"Semester '{semester_id}' does not belong to syllabus '{syllabus_id}'.",
        )

    # Collect canonical leaf completions (deduplicated set)
    completed_set: Set[str] = get_completed_leaf_ids(session, syllabus_id)

    # Reuse authoritative analytics & academic planner engines
    syllabus_analytics = compute_syllabus_analytics(session, syllabus, reference_date=ref_date)
    academic_plan = compute_credit_and_gpa_plan(session, syllabus, completed_leaf_ids=completed_set)
    subject_plan_map = {sp.subject_id: sp for sp in academic_plan.subject_plans}
    semester_plan_map = {sp.semester_id: sp for sp in academic_plan.semester_summaries}

    # Fetch PracticeQuestions & index by node_id
    all_questions: List[PracticeQuestion] = get_practice_questions(session, syllabus_id)
    questions_by_node: Dict[str, List[PracticeQuestion]] = {}
    for q in all_questions:
        questions_by_node.setdefault(q.node_id, []).append(q)

    # Traverse semesters in canonical order, filtering to selected semester & enrolled subjects
    semester_sections: List[ReportSemesterSection] = []
    scope_leaf_ids: List[str] = []
    scope_node_ids: Set[str] = set()
    enrolled_leaf_lineage: Dict[str, Tuple[str, str, str, str]] = {}  # leaf_id -> (sem_title, subj_title, mod_title, top_title)

    total_enrolled_subjects = 0
    total_enrolled_credits = 0.0
    total_completed_credits = 0.0
    gpa_eligible_subjects_in_scope = 0

    for yr in syllabus.years:
        for sem in yr.semesters:
            if semester_id and sem.id != semester_id:
                continue

            enrolled_subjects = [s for s in sem.subjects if is_subject_enrolled(s)]
            # When viewing All Enrolled Semesters, omit semesters with 0 enrolled subjects
            if semester_id is None and not enrolled_subjects:
                continue

            if semester_id is not None:
                scope_node_ids.add(sem.id)
            else:
                scope_node_ids.add(sem.id)

            sem_leaf_ids: List[str] = []
            subject_rows: List[ReportSubjectRow] = []

            for subj in enrolled_subjects:
                total_enrolled_subjects += 1
                scope_node_ids.add(subj.id)

                subj_leaf_ids: List[str] = []
                subj_node_ids: Set[str] = {subj.id}
                module_rows: List[ReportModuleRow] = []

                for mod in subj.modules:
                    scope_node_ids.add(mod.id)
                    subj_node_ids.add(mod.id)
                    mod_leaf_ids = list(dict.fromkeys(t.id for t in mod.topics))
                    for top in mod.topics:
                        scope_node_ids.add(top.id)
                        subj_node_ids.add(top.id)
                        enrolled_leaf_lineage.setdefault(
                            top.id, (sem.title, subj.title, mod.title, top.title)
                        )
                    subj_leaf_ids.extend(mod_leaf_ids)
                    mod_total = len(mod_leaf_ids)
                    mod_comp = sum(1 for lid in mod_leaf_ids if lid in completed_set)
                    module_rows.append(
                        ReportModuleRow(
                            module_id=mod.id,
                            module_number=mod.module_number,
                            module_title=mod.title,
                            completed_leaves=mod_comp,
                            total_leaves=mod_total,
                            mastery_percent=_pct_or_none(mod_comp, mod_total),
                        )
                    )

                unique_subj_leaves = list(dict.fromkeys(subj_leaf_ids))
                subj_total = len(unique_subj_leaves)
                subj_comp = sum(1 for lid in unique_subj_leaves if lid in completed_set)
                sem_leaf_ids.extend(unique_subj_leaves)

                # Subject plan credits & target grade
                sp = subject_plan_map.get(subj.id)
                eff_credits = sp.effective_credits if sp else subj.credits
                grade_scale = sp.grade_scale if sp else "10.0"
                target_grade = sp.target_grade_points if sp else None
                if sp and sp.is_gpa_eligible:
                    gpa_eligible_subjects_in_scope += 1

                # Subject exam & PYQ readiness
                subj_qs: List[PracticeQuestion] = []
                for nid in subj_node_ids:
                    subj_qs.extend(questions_by_node.get(nid, []))
                q_total = len(subj_qs)
                q_solved = sum(1 for q in subj_qs if q.readiness_status == "solved")
                pyq_qs = [q for q in subj_qs if q.exam_year is not None]
                pyq_total = len(pyq_qs)
                pyq_solved = sum(1 for q in pyq_qs if q.readiness_status == "solved")

                subject_rows.append(
                    ReportSubjectRow(
                        subject_id=subj.id,
                        subject_code=subj.code,
                        subject_title=subj.title,
                        is_elective=subj.is_elective,
                        is_lab=subj.is_lab,
                        effective_credits=eff_credits,
                        completed_leaves=subj_comp,
                        total_leaves=subj_total,
                        mastery_percent=_pct_or_none(subj_comp, subj_total),
                        grade_scale=grade_scale,
                        target_grade_points=target_grade,
                        exam_readiness_percent=_pct_or_none(q_solved, q_total),
                        exam_questions_solved=q_solved,
                        exam_questions_total=q_total,
                        pyq_readiness_percent=_pct_or_none(pyq_solved, pyq_total),
                        pyq_questions_solved=pyq_solved,
                        pyq_questions_total=pyq_total,
                        modules=module_rows,
                    )
                )

            unique_sem_leaves = list(dict.fromkeys(sem_leaf_ids))
            scope_leaf_ids.extend(unique_sem_leaves)
            sem_total = len(unique_sem_leaves)
            sem_comp = sum(1 for lid in unique_sem_leaves if lid in completed_set)

            sem_plan = semester_plan_map.get(sem.id)
            sem_credits = sem_plan.total_declared_credits if sem_plan else 0.0
            sem_comp_credits = sem_plan.completed_credits if sem_plan else 0.0
            total_enrolled_credits += sem_credits
            total_completed_credits += sem_comp_credits

            semester_sections.append(
                ReportSemesterSection(
                    semester_id=sem.id,
                    year_title=yr.title,
                    semester_title=sem.title,
                    enrolled_subject_count=len(enrolled_subjects),
                    total_enrolled_credits=round(sem_credits, 2),
                    completed_credits=round(sem_comp_credits, 2),
                    completed_leaves=sem_comp,
                    total_leaves=sem_total,
                    mastery_percent=_pct_or_none(sem_comp, sem_total),
                    projected_sgpa_10=sem_plan.target_sgpa_10 if sem_plan else None,
                    projected_sgpa_4=sem_plan.target_sgpa_4 if sem_plan else None,
                    subjects=subject_rows,
                )
            )

    if semester_id is None:
        scope_node_ids.add(syllabus.id)

    unique_scope_leaves = list(dict.fromkeys(scope_leaf_ids))
    scope_leaf_set = set(unique_scope_leaves)
    total_leaves_in_scope = len(unique_scope_leaves)
    completed_leaves_in_scope = sum(1 for lid in unique_scope_leaves if lid in completed_set)
    overall_mastery = _pct_or_none(completed_leaves_in_scope, total_leaves_in_scope)

    # GPA projection strictly in active scope
    if semester_id is not None and semester_id in semester_plan_map:
        sp_sem = semester_plan_map[semester_id]
        proj_10 = sp_sem.target_sgpa_10
        proj_4 = sp_sem.target_sgpa_4
    else:
        proj_10 = academic_plan.program_credit_summary.target_cgpa_10
        proj_4 = academic_plan.program_credit_summary.target_cgpa_4

    if proj_10 is None and proj_4 is None:
        gpa_status = "unavailable"
        gpa_reason = (
            "No enrolled subjects in this scope have both credits and target grades configured."
        )
    elif total_enrolled_subjects > 0 and gpa_eligible_subjects_in_scope == total_enrolled_subjects:
        gpa_status = "complete"
        gpa_reason = f"All {total_enrolled_subjects} enrolled subjects have credits and target grades configured."
    else:
        gpa_status = "partial"
        gpa_reason = (
            f"Projected from {gpa_eligible_subjects_in_scope} of {total_enrolled_subjects} "
            f"enrolled subject(s) with both credits and target grades."
        )

    # Focus hours scoped strictly to enrolled nodes in scope
    focus_stmt = (
        select(StudySessionEvent)
        .where(StudySessionEvent.syllabus_id == syllabus_id)
        .order_by(StudySessionEvent.completed_at.asc())
    )
    all_sessions = list(session.scalars(focus_stmt).all())
    scoped_sessions = [s for s in all_sessions if s.node_id in scope_node_ids]
    focus_minutes = sum(s.duration_minutes for s in scoped_sessions)
    focus_hours = round(focus_minutes / 60.0, 2)
    focus_sessions_count = len(scoped_sessions)
    focus_scope_label = (
        f"{matched_semester_meta[1]} ({matched_semester_meta[0]})"
        if matched_semester_meta
        else "All enrolled topics"
    )

    # SM-2 Retention counts scoped to active enrolled leaves
    sm2_due_count = 0
    sm2_overdue_count = 0
    sm2_mastered_count = 0
    sm2_total_cards = 0
    if scope_leaf_set:
        sched_stmt = select(RevisionSchedule).where(
            RevisionSchedule.syllabus_id == syllabus_id,
            RevisionSchedule.is_suspended == False,
            RevisionSchedule.leaf_id.in_(list(scope_leaf_set)),
        )
        scoped_schedules = list(session.scalars(sched_stmt).all())
        sm2_total_cards = len(scoped_schedules)
        sm2_due_count = sum(1 for s in scoped_schedules if s.next_review_date <= ref_date)
        sm2_overdue_count = sum(1 for s in scoped_schedules if s.next_review_date < ref_date)
        sm2_mastered_count = sum(
            1 for s in scoped_schedules if s.repetition_count >= 3 or s.interval_days >= 21
        )

    # Practice questions & PYQs scoped strictly to active enrolled nodes
    scoped_questions = [q for q in all_questions if q.node_id in scope_node_ids]
    pq_total = len(scoped_questions)
    pq_solved = sum(1 for q in scoped_questions if q.readiness_status == "solved")
    practice_readiness = _pct_or_none(pq_solved, pq_total)

    scoped_pyqs = [q for q in scoped_questions if q.exam_year is not None]
    pyq_total = len(scoped_pyqs)
    pyq_solved = sum(1 for q in scoped_pyqs if q.readiness_status == "solved")
    pyq_readiness = _pct_or_none(pyq_solved, pyq_total)

    # Mock examination attempts filtered strictly to active enrolled nodes
    raw_attempts: List[MockExamAttempt] = get_mock_exam_history(session, syllabus_id, limit=100)
    eligible_attempts = [a for a in raw_attempts if a.node_id in scope_node_ids]
    attempts_count = len(eligible_attempts)
    mock_avg = (
        round(sum(a.score_percent for a in eligible_attempts) / attempts_count, 1)
        if attempts_count > 0
        else None
    )
    mock_latest = round(eligible_attempts[0].score_percent, 1) if eligible_attempts else None
    recent_attempt_items = [
        ReportMockAttemptItem(
            attempt_id=a.id,
            node_title=a.node_title,
            score_percent=round(a.score_percent, 1),
            total_questions=a.total_questions,
            correct_count=a.correct_count,
            partial_count=a.partial_count,
            incorrect_count=a.incorrect_count,
            completed_at=a.completed_at.astimezone(timezone.utc).isoformat()
            if a.completed_at.tzinfo
            else a.completed_at.replace(tzinfo=timezone.utc).isoformat(),
        )
        for a in eligible_attempts[:10]
    ]

    # Personal notes (strictly excluded by default; filtered to active enrolled leaves)
    personal_notes_items: List[ReportPersonalNoteItem] = []
    if include_notes and scope_leaf_set:
        all_notes = get_all_syllabus_notes(session, syllabus_id)
        notes_by_leaf = {n.leaf_id: n.content for n in all_notes if n.content and n.content.strip()}
        for lid in unique_scope_leaves:
            if lid in notes_by_leaf:
                sem_t, subj_t, mod_t, top_t = enrolled_leaf_lineage[lid]
                personal_notes_items.append(
                    ReportPersonalNoteItem(
                        node_id=lid,
                        semester_title=sem_t,
                        subject_title=subj_t,
                        module_title=mod_t,
                        topic_title=top_t,
                        content=notes_by_leaf[lid].strip(),
                    )
                )

    scope_label = (
        f"{matched_semester_meta[1]} ({matched_semester_meta[0]})"
        if matched_semester_meta
        else "All Enrolled Semesters"
    )

    summary_kpis = ReportSummaryKpis(
        overall_mastery_percent=overall_mastery,
        completed_enrolled_leaves=completed_leaves_in_scope,
        total_enrolled_leaves=total_leaves_in_scope,
        enrolled_subject_count=total_enrolled_subjects,
        total_enrolled_credits=round(total_enrolled_credits, 2),
        completed_credits=round(total_completed_credits, 2),
        projected_gpa_10=proj_10,
        projected_gpa_4=proj_4,
        projected_gpa_status=gpa_status,  # type: ignore[arg-type]
        projected_gpa_reason=gpa_reason,
        focus_hours=focus_hours,
        focus_minutes=focus_minutes,
        focus_sessions_count=focus_sessions_count,
        focus_scope_label=focus_scope_label,
        current_streak_days=syllabus_analytics.streak.current_streak,
        longest_streak_days=syllabus_analytics.streak.longest_streak,
        streak_scope_label="Syllabus-wide",
        sm2_due_count=sm2_due_count,
        sm2_overdue_count=sm2_overdue_count,
        sm2_mastered_count=sm2_mastered_count,
        sm2_total_cards=sm2_total_cards,
        retention_health_percent=None,
        practice_readiness_percent=practice_readiness,
        practice_questions_solved=pq_solved,
        practice_questions_total=pq_total,
        pyq_readiness_percent=pyq_readiness,
        pyq_questions_solved=pyq_solved,
        pyq_questions_total=pyq_total,
        mock_exam_average_percent=mock_avg,
        mock_exam_latest_percent=mock_latest,
        mock_exam_attempts_count=attempts_count,
    )

    metric_availability = {
        "overall_mastery": "available" if overall_mastery is not None else "unavailable",
        "projected_gpa": gpa_status,
        "retention_health": "counts_only",
        "practice_readiness": "available" if practice_readiness is not None else "unavailable",
        "pyq_readiness": "available" if pyq_readiness is not None else "not_tracked",
        "mock_exams": "available" if attempts_count > 0 else "not_attempted",
    }

    report = ProgressReportCardResponse(
        syllabus_id=syllabus.id,
        syllabus_title=syllabus.title,
        source_filename=syllabus.source_filename,
        generated_at=now_utc.isoformat(),
        scope_label=scope_label,
        semester_id=semester_id,
        available_semesters=available_semesters,
        summary_kpis=summary_kpis,
        semesters=semester_sections,
        recent_mock_attempts=recent_attempt_items,
        personal_notes=personal_notes_items,
        notes_included=include_notes,
        metric_availability=metric_availability,
        markdown_content="",
    )
    report.markdown_content = render_report_card_markdown(report)
    return report
