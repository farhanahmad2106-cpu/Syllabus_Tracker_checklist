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
from backend.app.models import PracticeQuestion, RevisionSchedule, TargetDeadline
from backend.app.progress import is_subject_enrolled
from backend.app.schemas import (
    AgendaTaskItem,
    DailyStudyAgendaResponse,
    HierarchicalSyllabus,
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
