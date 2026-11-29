"""Smart Daily Study Agenda & Weekly Study Planning Service.

Guarantees:
- Fully deterministic: Given the same database state and target minutes, returns identical results.
- Zero LLM dependency: Priority queues and time allocations are computed deterministically.
- Canonical hierarchy & leaf-only completion isolation: Agenda computation is strictly read-only and never modifies completion.
- Elective exclusion: Unenrolled electives (is_enrolled == False) are strictly excluded from all queues.
- Time-budget discipline: Total allocated minutes strictly respects daily_target_minutes (between 30 and 360m).
- Task deduplication: Multiple triggers for the same node are consolidated into one unified task with multiple reasons.
"""

from datetime import date, datetime, timezone
import json
import logging
from typing import Any, Dict, List, Literal, Optional, Set, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.database import (
    get_active_revision_schedules,
    get_completed_leaf_ids,
    get_practice_questions,
    get_syllabus_record,
    get_target_deadlines,
)
from backend.app.exceptions import SyllabusNotFoundError
from backend.app.models import (
    MockExamAttempt,
    PracticeQuestion,
    RevisionSchedule,
    SyllabusRecord,
    TargetDeadline,
)
from backend.app.progress import is_subject_enrolled
from backend.app.schemas import (
    AgendaTaskItem,
    DailyStudyAgendaResponse,
    HierarchicalSyllabus,
    MasterAgendaTaskItem,
    MasterDailyAgendaResponse,
    PerSyllabusSummary,
)

logger = logging.getLogger(__name__)


def compute_daily_study_agenda(
    session: Session,
    syllabus_id: str,
    daily_target_minutes: int = 90,
    target_date_override: Optional[date] = None,
) -> DailyStudyAgendaResponse:
    """
    Compute a deterministic, prioritized daily study agenda for the student.
    Allocates study tasks into 25-minute Pomodoro blocks respecting daily_target_minutes.
    """
    if daily_target_minutes < 30 or daily_target_minutes > 360:
        raise ValueError(f"daily_target_minutes must be between 30 and 360, got {daily_target_minutes}")

    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)

    today = target_date_override or datetime.now(timezone.utc).date()

    # 1. Map enrolled syllabus hierarchy
    completed_leaf_ids = set(get_completed_leaf_ids(session, syllabus_id))

    enrolled_leaves: Dict[str, Dict[str, Any]] = {}
    enrolled_modules: Dict[str, Dict[str, Any]] = {}
    subject_to_leaves: Dict[str, List[str]] = {}
    semester_to_leaves: Dict[str, List[str]] = {}

    total_enrolled_leaves = 0
    completed_enrolled_leaves = 0

    for yr in syllabus.years:
        for sem in yr.semesters:
            sem_leaves: List[str] = []
            for subj in sem.subjects:
                if not is_subject_enrolled(subj):
                    continue
                subj_title = f"{subj.code} - {subj.title}" if getattr(subj, "code", None) else subj.title
                subj_leaves: List[str] = []

                for mod in subj.modules:
                    mod_leaves: List[str] = []
                    for top in mod.topics:
                        total_enrolled_leaves += 1
                        is_comp = top.id in completed_leaf_ids
                        if is_comp:
                            completed_enrolled_leaves += 1

                        leaf_info = {
                            "node_id": top.id,
                            "title": top.title,
                            "module_id": mod.id,
                            "module_title": mod.title,
                            "subject_id": subj.id,
                            "subject_title": subj_title,
                            "semester_id": sem.id,
                            "semester_title": sem.title,
                            "is_completed": is_comp,
                        }
                        enrolled_leaves[top.id] = leaf_info
                        mod_leaves.append(top.id)
                        subj_leaves.append(top.id)
                        sem_leaves.append(top.id)

                    enrolled_modules[mod.id] = {
                        "node_id": mod.id,
                        "title": mod.title,
                        "subject_id": subj.id,
                        "subject_title": subj_title,
                        "leaf_ids": mod_leaves,
                    }
                subject_to_leaves[subj.id] = subj_leaves
            semester_to_leaves[sem.id] = sem_leaves

    # 2. Priority Queue 1: Overdue & Urgent Deadlines
    deadlines = get_target_deadlines(session, syllabus_id)
    deadline_candidates: Dict[str, Dict[str, Any]] = {}
    overdue_count = 0

    for dl in deadlines:
        days_rem = (dl.target_date - today).days
        is_overdue = days_rem < 0
        is_urgent = days_rem <= 7

        if not (is_overdue or is_urgent):
            continue

        if is_overdue:
            overdue_count += 1

        # Find incomplete enrolled leaves belonging to this deadline node
        affected_leaves: List[str] = []
        if dl.node_type == "subject" and dl.node_id in subject_to_leaves:
            affected_leaves = [lid for lid in subject_to_leaves[dl.node_id] if lid not in completed_leaf_ids]
        elif dl.node_type == "semester" and dl.node_id in semester_to_leaves:
            affected_leaves = [lid for lid in semester_to_leaves[dl.node_id] if lid not in completed_leaf_ids]

        for leaf_id in affected_leaves:
            # Score: smaller days_rem is higher urgency (overdue has negative days_rem)
            urgency_score = -days_rem
            if leaf_id not in deadline_candidates or urgency_score > deadline_candidates[leaf_id]["urgency_score"]:
                deadline_candidates[leaf_id] = {
                    "leaf_id": leaf_id,
                    "target_date": dl.target_date,
                    "days_remaining": days_rem,
                    "urgency_score": urgency_score,
                    "is_overdue": is_overdue,
                }

    # 3. Priority Queue 2: Due SM-2 Reviews
    all_schedules = get_active_revision_schedules(session, syllabus_id)
    due_reviews: Dict[str, Dict[str, Any]] = {}

    for sched in all_schedules:
        if sched.leaf_id not in enrolled_leaves:
            continue
        if sched.next_review_date <= today:
            overdue_days = (today - sched.next_review_date).days
            due_reviews[sched.leaf_id] = {
                "leaf_id": sched.leaf_id,
                "next_review_date": sched.next_review_date,
                "overdue_days": overdue_days,
                "repetition_count": sched.repetition_count,
                "ease_factor": sched.ease_factor,
            }

    due_revision_count = len(due_reviews)

    # 4. Priority Queue 3: Practice Weak Spots & Unattempted Questions
    all_questions = get_practice_questions(session, syllabus_id)
    weak_candidates: Dict[str, Dict[str, Any]] = {}

    for q in all_questions:
        target_node_id = q.node_id
        # Node must be in enrolled leaves or enrolled modules
        is_leaf = target_node_id in enrolled_leaves
        is_mod = target_node_id in enrolled_modules
        if not (is_leaf or is_mod):
            continue

        if target_node_id not in weak_candidates:
            weak_candidates[target_node_id] = {
                "node_id": target_node_id,
                "node_type": "subtopic" if is_leaf else "module",
                "needs_practice_count": 0,
                "unattempted_count": 0,
                "solved_count": 0,
            }

        if q.readiness_status == "needs_practice":
            weak_candidates[target_node_id]["needs_practice_count"] += 1
        elif q.readiness_status == "unattempted":
            weak_candidates[target_node_id]["unattempted_count"] += 1
        elif q.readiness_status == "solved":
            weak_candidates[target_node_id]["solved_count"] += 1

    weak_question_count = sum(c["needs_practice_count"] for c in weak_candidates.values())

    # 5. Consolidate and Deduplicate Across Priority Queues
    # Candidate pool: union of all identified nodes
    all_candidate_node_ids: Set[str] = set()
    all_candidate_node_ids.update(deadline_candidates.keys())
    all_candidate_node_ids.update(due_reviews.keys())
    all_candidate_node_ids.update(
        nid for nid, stats in weak_candidates.items()
        if stats["needs_practice_count"] > 0 or stats["unattempted_count"] > 0
    )

    consolidated_candidates: List[Dict[str, Any]] = []

    for node_id in all_candidate_node_ids:
        is_leaf = node_id in enrolled_leaves
        meta = enrolled_leaves[node_id] if is_leaf else enrolled_modules[node_id]

        reasons: List[str] = []
        primary_priority: Literal["urgent_deadline", "sm2_due", "practice_weak_spot"] = "practice_weak_spot"
        sort_rank = 3000  # Lower rank means higher priority

        # Check Queue 1: Deadline
        dl_info = deadline_candidates.get(node_id)
        if dl_info:
            reasons.append("urgent_deadline")
            primary_priority = "urgent_deadline"
            # Rank based on days overdue (overdue items get highest rank: 0 - 500)
            sort_rank = 100 - dl_info["urgency_score"]

        # Check Queue 2: SM-2 Review
        rev_info = due_reviews.get(node_id)
        if rev_info:
            reasons.append("sm2_due")
            if primary_priority != "urgent_deadline":
                primary_priority = "sm2_due"
                sort_rank = 1000 - rev_info["overdue_days"]

        # Check Queue 3: Practice Weak Spots
        weak_info = weak_candidates.get(node_id)
        if weak_info and (weak_info["needs_practice_count"] > 0 or weak_info["unattempted_count"] > 0):
            reasons.append("practice_weak_spot")
            if primary_priority == "practice_weak_spot":
                sort_rank = 2000 - (weak_info["needs_practice_count"] * 10 + weak_info["unattempted_count"])

        # Compose informative descriptions
        desc_parts: List[str] = []
        if dl_info:
            if dl_info["is_overdue"]:
                desc_parts.append(f"Target deadline overdue by {abs(dl_info['days_remaining'])}d (target was {dl_info['target_date']})")
            else:
                desc_parts.append(f"Approaching target deadline in {dl_info['days_remaining']}d ({dl_info['target_date']})")
        if rev_info:
            desc_parts.append(f"Spaced-repetition review due ({rev_info['overdue_days']}d overdue)")
        if weak_info:
            if weak_info["needs_practice_count"] > 0:
                desc_parts.append(f"{weak_info['needs_practice_count']} question(s) need practice")
            elif weak_info["unattempted_count"] > 0:
                desc_parts.append(f"{weak_info['unattempted_count']} unattempted practice question(s)")

        full_desc = " • ".join(desc_parts) if desc_parts else "Scheduled curriculum focus topic"

        consolidated_candidates.append({
            "node_id": node_id,
            "node_type": "subtopic" if is_leaf else "module",
            "node_title": meta["title"],
            "subject_id": meta["subject_id"],
            "subject_title": meta["subject_title"],
            "module_id": meta.get("module_id"),
            "module_title": meta.get("module_title"),
            "priority": primary_priority,
            "task_reasons": reasons,
            "sort_rank": sort_rank,
            "description": full_desc,
        })

    # Sort deterministically by:
    # 1. sort_rank ascending
    # 2. subject_title ascending
    # 3. node_title ascending
    # 4. node_id ascending
    consolidated_candidates.sort(
        key=lambda c: (c["sort_rank"], c["subject_title"], c["node_title"], c["node_id"])
    )

    # 6. Allocate Time Budget (standard block: 25 minutes)
    remaining_minutes = daily_target_minutes
    allocated_items: List[AgendaTaskItem] = []

    for idx, cand in enumerate(consolidated_candidates):
        if remaining_minutes <= 0:
            break

        # Allocate up to 25 minutes or whatever is left in the budget
        allocated_block = min(25, remaining_minutes)
        if allocated_block < 10 and len(allocated_items) > 0:
            # Avoid creating tiny standalone tasks if we already have items; add to last item
            allocated_items[-1].estimated_minutes += remaining_minutes
            remaining_minutes = 0
            break

        task_item = AgendaTaskItem(
            task_id=f"task_{cand['node_id']}_{idx + 1}",
            node_id=cand["node_id"],
            node_type=cand["node_type"],
            node_title=cand["node_title"],
            subject_id=cand["subject_id"],
            subject_title=cand["subject_title"],
            module_id=cand["module_id"],
            module_title=cand["module_title"],
            priority=cand["priority"],
            task_reasons=cand["task_reasons"],
            estimated_minutes=allocated_block,
            title=f"Focus on {cand['node_title']}",
            description=cand["description"],
        )
        allocated_items.append(task_item)
        remaining_minutes -= allocated_block

    total_allocated = sum(item.estimated_minutes for item in allocated_items)

    # 7. Compute Deterministic Exam Readiness Estimate
    readiness_score: Optional[float] = None
    if total_enrolled_leaves > 0:
        completion_ratio = (completed_enrolled_leaves / total_enrolled_leaves) * 100.0

        # Question readiness ratio
        solved_q = sum(1 for q in all_questions if q.readiness_status == "solved")
        total_q = len(all_questions)
        q_ratio = (solved_q / total_q * 100.0) if total_q > 0 else completion_ratio

        # SM-2 retention ratio
        mastered_revs = sum(1 for s in all_schedules if s.repetition_count >= 3 or s.interval_days >= 21)
        tot_revs = len(all_schedules)
        rev_ratio = (mastered_revs / tot_revs * 100.0) if tot_revs > 0 else completion_ratio

        readiness_score = round(
            (0.40 * completion_ratio) + (0.30 * q_ratio) + (0.30 * rev_ratio),
            1
        )

    return DailyStudyAgendaResponse(
        date=today.isoformat(),
        daily_target_minutes=daily_target_minutes,
        allocated_minutes=total_allocated,
        overdue_deadline_count=overdue_count,
        due_revision_count=due_revision_count,
        weak_question_count=weak_question_count,
        readiness_score=readiness_score,
        items=allocated_items,
    )


def compute_master_daily_agenda(
    session: Session,
    daily_target_minutes: int = 90,
    syllabus_ids: Optional[List[str]] = None,
    target_date_override: Optional[date] = None,
    user_id: Optional[str] = None,
) -> MasterDailyAgendaResponse:
    """
    Compute a deterministic, cross-syllabus master daily study agenda.
    Unifies priorities across active syllabi into one actionable, enrollment-aware plan:
    1. Overdue & urgent deadlines (P1, <= 7 days)
    2. Due SM-2 spaced repetition reviews (P2)
    3. Recent low mock exam scores (P3, score < 70.0%)
    4. Weak / unattempted practice questions (P4)

    Enforces:
    - Canonical 5-tier syllabus hierarchy & leaf-only completion isolation (strictly read-only).
    - Elective exclusion (unenrolled courses & descendants excluded).
    - Deduplication by composite key (syllabus_id, node_id) with highest priority elevation.
    - Time-budget discipline: exactly 25m Pomodoro blocks scheduled, unscheduled tasks preserved.
    """
    if daily_target_minutes < 30 or daily_target_minutes > 360:
        raise ValueError(f"daily_target_minutes must be between 30 and 360, got {daily_target_minutes}")

    today = target_date_override or datetime.now(timezone.utc).date()

    # Query all active syllabi
    query = select(SyllabusRecord)
    if user_id is not None:
        query = query.where(SyllabusRecord.user_id == user_id)
    records = session.scalars(
        query.order_by(SyllabusRecord.created_at.desc())
    ).all()

    syl_map: Dict[str, SyllabusRecord] = {}
    for r in records:
        if r.id not in syl_map:
            syl_map[r.id] = r
    total_syllabi_count = len(syl_map)

    if syllabus_ids is not None:
        target_records: List[SyllabusRecord] = []
        for sid in syllabus_ids:
            clean_id = sid.strip()
            if not clean_id:
                continue
            if clean_id not in syl_map:
                raise SyllabusNotFoundError(clean_id)
            target_records.append(syl_map[clean_id])
    else:
        target_records = list(syl_map.values())

    syllabi_evaluated = len(target_records)

    all_candidates: List[Dict[str, Any]] = []

    for rec in target_records:
        try:
            raw_data = json.loads(str(rec.hierarchy_json))
            syllabus = HierarchicalSyllabus.model_validate(raw_data)
        except Exception as e:
            logger.warning("Failed to parse hierarchy for syllabus %s: %s", rec.id, e)
            continue

        completed_leaf_ids = set(get_completed_leaf_ids(session, rec.id))

        enrolled_leaves: Dict[str, Dict[str, Any]] = {}
        enrolled_modules: Dict[str, Dict[str, Any]] = {}
        subject_to_leaves: Dict[str, List[str]] = {}
        semester_to_leaves: Dict[str, List[str]] = {}

        for yr in syllabus.years:
            for sem in yr.semesters:
                sem_leaves: List[str] = []
                for subj in sem.subjects:
                    if not is_subject_enrolled(subj):
                        continue
                    subj_title = f"{subj.code} - {subj.title}" if getattr(subj, "code", None) else subj.title
                    subj_leaves: List[str] = []

                    for mod in subj.modules:
                        mod_leaves: List[str] = []
                        mod_breadcrumb = f"{yr.title} > {sem.title} > {subj_title}"
                        for top in mod.topics:
                            is_comp = top.id in completed_leaf_ids
                            leaf_breadcrumb = f"{yr.title} > {sem.title} > {subj_title} > {mod.title}"
                            leaf_info = {
                                "node_id": top.id,
                                "title": top.title,
                                "module_id": mod.id,
                                "module_title": mod.title,
                                "subject_id": subj.id,
                                "subject_title": subj_title,
                                "semester_id": sem.id,
                                "semester_title": sem.title,
                                "is_completed": is_comp,
                                "breadcrumb": leaf_breadcrumb,
                            }
                            enrolled_leaves[top.id] = leaf_info
                            mod_leaves.append(top.id)
                            subj_leaves.append(top.id)
                            sem_leaves.append(top.id)

                        enrolled_modules[mod.id] = {
                            "node_id": mod.id,
                            "title": mod.title,
                            "subject_id": subj.id,
                            "subject_title": subj_title,
                            "leaf_ids": mod_leaves,
                            "breadcrumb": mod_breadcrumb,
                        }
                    subject_to_leaves[subj.id] = subj_leaves
                semester_to_leaves[sem.id] = sem_leaves

        # Priority Tier 1: Overdue and Urgent Deadlines (<= 7 days)
        deadlines = get_target_deadlines(session, rec.id)
        deadline_candidates: Dict[str, Dict[str, Any]] = {}
        for dl in deadlines:
            days_rem = (dl.target_date - today).days
            is_overdue = days_rem < 0
            is_urgent = days_rem <= 7
            if not is_urgent:
                continue

            affected_leaves: List[str] = []
            if dl.node_type == "subject" and dl.node_id in subject_to_leaves:
                affected_leaves = [lid for lid in subject_to_leaves[dl.node_id] if lid not in completed_leaf_ids]
            elif dl.node_type == "semester" and dl.node_id in semester_to_leaves:
                affected_leaves = [lid for lid in semester_to_leaves[dl.node_id] if lid not in completed_leaf_ids]
            elif dl.node_type in ("module", "subtopic"):
                if dl.node_id in enrolled_leaves and dl.node_id not in completed_leaf_ids:
                    affected_leaves = [dl.node_id]
                elif dl.node_id in enrolled_modules:
                    affected_leaves = [lid for lid in enrolled_modules[dl.node_id]["leaf_ids"] if lid not in completed_leaf_ids]

            for leaf_id in affected_leaves:
                urgency_score = -days_rem
                if leaf_id not in deadline_candidates or urgency_score > deadline_candidates[leaf_id]["urgency_score"]:
                    deadline_candidates[leaf_id] = {
                        "leaf_id": leaf_id,
                        "target_date": dl.target_date,
                        "days_remaining": days_rem,
                        "urgency_score": urgency_score,
                        "is_overdue": is_overdue,
                    }

        # Priority Tier 2: Due SM-2 Spaced-Repetition Reviews
        schedules = get_active_revision_schedules(session, rec.id)
        due_reviews: Dict[str, Dict[str, Any]] = {}
        for sched in schedules:
            if sched.leaf_id not in enrolled_leaves:
                continue
            if sched.next_review_date <= today:
                overdue_days = (today - sched.next_review_date).days
                due_reviews[sched.leaf_id] = {
                    "leaf_id": sched.leaf_id,
                    "next_review_date": sched.next_review_date,
                    "overdue_days": overdue_days,
                    "repetition_count": sched.repetition_count,
                    "ease_factor": sched.ease_factor,
                }

        # Priority Tier 3: Recent Low-Scoring Mock Exam (< 70.0%)
        # Only evaluate the latest attempt per (syllabus_id, node_id)
        attempt_stmt = select(MockExamAttempt).where(
            MockExamAttempt.syllabus_id == rec.id
        ).order_by(MockExamAttempt.completed_at.desc(), MockExamAttempt.id.desc())
        recent_attempts = session.scalars(attempt_stmt).all()

        low_exam_candidates: Dict[str, Dict[str, Any]] = {}
        seen_exam_nodes: Set[str] = set()
        for att in recent_attempts:
            if att.node_id in seen_exam_nodes:
                continue
            seen_exam_nodes.add(att.node_id)
            if att.node_id not in enrolled_leaves and att.node_id not in enrolled_modules:
                continue
            if att.score_percent < 70.0:
                low_exam_candidates[att.node_id] = {
                    "node_id": att.node_id,
                    "score_percent": att.score_percent,
                    "completed_at": att.completed_at,
                    "attempt_id": att.id,
                }

        # Priority Tier 4: Weak Spots / Unattempted Questions
        all_questions = get_practice_questions(session, rec.id)
        weak_candidates: Dict[str, Dict[str, Any]] = {}
        for q in all_questions:
            target_node_id = q.node_id
            is_leaf = target_node_id in enrolled_leaves
            is_mod = target_node_id in enrolled_modules
            if not (is_leaf or is_mod):
                continue
            if target_node_id not in weak_candidates:
                weak_candidates[target_node_id] = {
                    "node_id": target_node_id,
                    "node_type": "subtopic" if is_leaf else "module",
                    "needs_practice_count": 0,
                    "unattempted_count": 0,
                    "solved_count": 0,
                }
            if q.readiness_status == "needs_practice":
                weak_candidates[target_node_id]["needs_practice_count"] += 1
            elif q.readiness_status == "unattempted":
                weak_candidates[target_node_id]["unattempted_count"] += 1
            elif q.readiness_status == "solved":
                weak_candidates[target_node_id]["solved_count"] += 1

        # Consolidate candidate nodes for this syllabus
        syl_candidate_ids: Set[str] = set()
        syl_candidate_ids.update(deadline_candidates.keys())
        syl_candidate_ids.update(due_reviews.keys())
        syl_candidate_ids.update(low_exam_candidates.keys())
        syl_candidate_ids.update(
            nid for nid, stats in weak_candidates.items()
            if stats["needs_practice_count"] > 0 or stats["unattempted_count"] > 0
        )

        for node_id in syl_candidate_ids:
            is_leaf = node_id in enrolled_leaves
            meta = enrolled_leaves[node_id] if is_leaf else enrolled_modules[node_id]

            reasons: List[str] = []
            primary_priority: Literal["urgent_deadline", "sm2_due", "low_mock_exam", "weak_question"] = "weak_question"
            priority_rank = 4

            dl_info = deadline_candidates.get(node_id)
            if dl_info:
                reasons.append("urgent_deadline")
                primary_priority = "urgent_deadline"
                priority_rank = 1

            rev_info = due_reviews.get(node_id)
            if rev_info:
                reasons.append("sm2_due")
                if priority_rank > 2:
                    primary_priority = "sm2_due"
                    priority_rank = 2

            mock_info = low_exam_candidates.get(node_id)
            if mock_info:
                reasons.append("low_mock_exam")
                if priority_rank > 3:
                    primary_priority = "low_mock_exam"
                    priority_rank = 3

            weak_info = weak_candidates.get(node_id)
            qualifying_q_count: Optional[int] = None
            if weak_info and (weak_info["needs_practice_count"] > 0 or weak_info["unattempted_count"] > 0):
                reasons.append("weak_question")
                qualifying_q_count = weak_info["needs_practice_count"] + weak_info["unattempted_count"]

            desc_parts: List[str] = []
            if dl_info:
                if dl_info["is_overdue"]:
                    desc_parts.append(f"Target deadline overdue by {abs(dl_info['days_remaining'])}d (target was {dl_info['target_date']})")
                else:
                    desc_parts.append(f"Approaching target deadline in {dl_info['days_remaining']}d ({dl_info['target_date']})")
            if rev_info:
                desc_parts.append(f"Spaced-repetition review due ({rev_info['overdue_days']}d overdue)")
            if mock_info:
                desc_parts.append(f"Recent mock exam scored {mock_info['score_percent']:.1f}% (target: >=70%)")
            if weak_info:
                if weak_info["needs_practice_count"] > 0 and weak_info["unattempted_count"] > 0:
                    desc_parts.append(f"{weak_info['needs_practice_count']} question(s) need practice, {weak_info['unattempted_count']} unattempted")
                elif weak_info["needs_practice_count"] > 0:
                    desc_parts.append(f"{weak_info['needs_practice_count']} question(s) need practice")
                elif weak_info["unattempted_count"] > 0:
                    desc_parts.append(f"{weak_info['unattempted_count']} unattempted practice question(s)")

            full_desc = " • ".join(desc_parts) if desc_parts else "Scheduled curriculum focus topic"

            # Tier-specific secondary sort keys
            if primary_priority == "urgent_deadline":
                # Earliest target date first (negative days_remaining / overdue first)
                secondary_sort = (dl_info["days_remaining"], 0, 0)
            elif primary_priority == "sm2_due":
                # Most overdue review first (earliest next_review_date / highest overdue_days)
                secondary_sort = (-rev_info["overdue_days"], 0, 0)
            elif primary_priority == "low_mock_exam":
                # Lowest score first, then most recent attempt desc
                secondary_sort = (
                    mock_info["score_percent"],
                    -int(mock_info["completed_at"].timestamp()) if mock_info["completed_at"] else 0,
                    0,
                )
            else:  # weak_question
                needs_cnt = weak_info["needs_practice_count"] if weak_info else 0
                unatt_cnt = weak_info["unattempted_count"] if weak_info else 0
                secondary_sort = (-(needs_cnt * 10 + unatt_cnt), -needs_cnt, -unatt_cnt)

            all_candidates.append({
                "syllabus_id": rec.id,
                "syllabus_title": rec.title,
                "node_id": node_id,
                "node_type": "subtopic" if is_leaf else "module",
                "node_title": meta["title"],
                "breadcrumb": meta["breadcrumb"],
                "priority": primary_priority,
                "priority_rank": priority_rank,
                "task_reasons": reasons,
                "due_date": dl_info["target_date"].isoformat() if dl_info else None,
                "next_review_date": rev_info["next_review_date"].isoformat() if rev_info else None,
                "latest_exam_score": mock_info["score_percent"] if mock_info else None,
                "latest_exam_attempt_at": mock_info["completed_at"].isoformat() if mock_info else None,
                "qualifying_question_count": qualifying_q_count,
                "description": full_desc,
                "secondary_sort": secondary_sort,
            })

    # Sort deterministically:
    # 1. priority_rank (1 -> 2 -> 3 -> 4)
    # 2. secondary_sort (tier-specific urgency)
    # 3. syllabus_title
    # 4. breadcrumb
    # 5. node_id
    all_candidates.sort(
        key=lambda c: (
            c["priority_rank"],
            c["secondary_sort"],
            c["syllabus_title"],
            c["breadcrumb"],
            c["node_id"],
        )
    )

    # Allocate time budget in complete 25m Pomodoro focus blocks
    num_blocks = daily_target_minutes // 25
    total_allocated = num_blocks * 25

    items: List[MasterAgendaTaskItem] = []
    for idx, cand in enumerate(all_candidates):
        is_scheduled = idx < num_blocks
        allocated_mins = 25 if is_scheduled else 0
        alloc_order = (idx + 1) if is_scheduled else None

        item = MasterAgendaTaskItem(
            syllabus_id=cand["syllabus_id"],
            syllabus_title=cand["syllabus_title"],
            node_id=cand["node_id"],
            node_type=cand["node_type"],
            node_title=cand["node_title"],
            breadcrumb=cand["breadcrumb"],
            priority=cand["priority"],
            priority_rank=cand["priority_rank"],
            estimated_minutes=25,
            allocated_minutes=allocated_mins,
            is_scheduled=is_scheduled,
            allocation_order=alloc_order,
            task_reasons=cand["task_reasons"],
            due_date=cand["due_date"],
            next_review_date=cand["next_review_date"],
            latest_exam_score=cand["latest_exam_score"],
            latest_exam_attempt_at=cand["latest_exam_attempt_at"],
            qualifying_question_count=cand["qualifying_question_count"],
            title=f"Focus on {cand['node_title']}",
            description=cand["description"],
        )
        items.append(item)

    # Generate per-syllabus summaries
    per_syllabus_summaries: List[PerSyllabusSummary] = []
    for rec in sorted(target_records, key=lambda r: r.title):
        s_items = [it for it in items if it.syllabus_id == rec.id]
        s_scheduled = [it for it in s_items if it.is_scheduled]
        s_allocated = sum(it.allocated_minutes for it in s_items)
        s_urgent = sum(1 for it in s_items if "urgent_deadline" in it.task_reasons)
        s_due_rev = sum(1 for it in s_items if "sm2_due" in it.task_reasons)
        s_low_exam = sum(1 for it in s_items if "low_mock_exam" in it.task_reasons)
        s_weak_q = sum(1 for it in s_items if "weak_question" in it.task_reasons)

        per_syllabus_summaries.append(
            PerSyllabusSummary(
                syllabus_id=rec.id,
                syllabus_title=rec.title,
                pending_items=len(s_items),
                scheduled_items=len(s_scheduled),
                allocated_minutes=s_allocated,
                urgent_deadline_count=s_urgent,
                due_revision_count=s_due_rev,
                low_exam_count=s_low_exam,
                weak_question_count=s_weak_q,
            )
        )

    total_pending = len(items)
    scheduled_count = sum(1 for it in items if it.is_scheduled)
    unscheduled_count = total_pending - scheduled_count
    syllabi_with_tasks = len({it.syllabus_id for it in items})
    urgent_total = sum(1 for it in items if "urgent_deadline" in it.task_reasons)
    due_rev_total = sum(1 for it in items if "sm2_due" in it.task_reasons)
    low_exam_total = sum(1 for it in items if "low_mock_exam" in it.task_reasons)
    weak_q_total = sum(1 for it in items if "weak_question" in it.task_reasons)

    return MasterDailyAgendaResponse(
        date=today.isoformat(),
        daily_target_minutes=daily_target_minutes,
        allocated_minutes=total_allocated,
        total_pending_items=total_pending,
        scheduled_items_count=scheduled_count,
        unscheduled_items_count=unscheduled_count,
        syllabi_count=total_syllabi_count,
        syllabi_evaluated=syllabi_evaluated,
        syllabi_with_tasks=syllabi_with_tasks,
        urgent_deadline_count=urgent_total,
        due_revision_count=due_rev_total,
        low_exam_count=low_exam_total,
        weak_question_count=weak_q_total,
        items=items,
        per_syllabus_summary=per_syllabus_summaries,
    )

