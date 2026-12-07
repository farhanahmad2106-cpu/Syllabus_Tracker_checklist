"""Privacy-preserving Peer Study Groups & Opt-In Accountability Leaderboard Service (Phase 21 Cycle C).

Security & Privacy Guarantees:
- Non-members receive 404 Not Found to prevent group ID enumeration.
- Opt-in consent defaults to False (leaderboard_opt_in=False) and is never bundled with joining.
- Opted-out members' metrics and identities are never retrieved or exposed on leaderboards.
- Aggregated leaderboard metrics never expose raw emails, internal user IDs, syllabus IDs/titles,
  subject/module/subtopic titles, notes, flashcards, practice questions, or mock exam contents.
- Invitation codes use secrets.choice over a 32-character unambiguous alphabet (40 bits entropy).
- Process-local sliding-window rate limiter provides bounded single-worker protection for SQLite
  deployments (note: multi-worker / multi-instance deployments require shared external storage).
"""

from collections import OrderedDict, deque
from datetime import date, datetime, timedelta, timezone
import hashlib
import hmac
import logging
import secrets
from threading import RLock
import time
from typing import Any, Deque, Dict, List, Optional, Set, Tuple
from urllib.parse import parse_qsl, urlsplit
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.app.config import settings
from backend.app.models import (
    CompletionEvent,
    LeafCompletionRecord,
    MockExamAttempt,
    StudyGroupMemberRecord,
    StudyGroupRecord,
    StudySessionEvent,
    SyllabusRecord,
    UserRecord,
)
from backend.app.progress import get_all_leaf_ids, is_subject_enrolled
from backend.app.schemas import (
    HierarchicalSyllabus,
    StudyGroupConsentUpdateResponse,
    StudyGroupInviteRotationResponse,
    StudyGroupLeaderboardEntry,
    StudyGroupLeaderboardResponse,
    StudyGroupLeaveResponse,
    StudyGroupSummary,
)

logger = logging.getLogger(__name__)

# Canonical group limits (authoritative backend enforcement)
MIN_GROUP_MEMBERS = 2
DEFAULT_MAX_MEMBERS = 25
MAX_GROUP_MEMBERS = 50
MAX_GROUPS_PER_USER = 10
INVITE_CODE_LENGTH = 8
INVITE_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # 32 chars -> 5 bits * 8 = 40 bits entropy
INVITE_GENERATION_MAX_RETRIES = 8

# Sensitive query parameter keys rejected in avatar URLs to avoid leaking signed storage/auth tokens
_SENSITIVE_AVATAR_QUERY_PARAMS = {
    "token",
    "access_token",
    "id_token",
    "auth",
    "signature",
    "sig",
    "x-amz-signature",
    "x-amz-credential",
    "x-amz-security-token",
    "x-goog-signature",
    "x-goog-credential",
    "googleaccessid",
    "expires",
    "key",
    "secret",
    "sas",
}


class StudyGroupError(Exception):
    """Base domain exception for Study Group operations."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class StudyGroupNotFoundError(StudyGroupError):
    """Raised when a study group, membership, or invite code does not exist or is unauthorized."""

    def __init__(self, message: str = "Study group not found."):
        super().__init__(message, status_code=404)


class StudyGroupForbiddenError(StudyGroupError):
    """Raised when an active member attempts an owner-only action."""

    def __init__(self, message: str = "Only the group owner can perform this action."):
        super().__init__(message, status_code=403)


class StudyGroupFullError(StudyGroupError):
    """Raised when attempting to join a study group that is at maximum capacity."""

    def __init__(self, message: str = "This study group has reached its maximum member capacity."):
        super().__init__(message, status_code=422)


class StudyGroupLimitError(StudyGroupError):
    """Raised when a user reaches the maximum allowed owned/joined groups."""

    def __init__(
        self,
        message: str = f"You can belong to at most {MAX_GROUPS_PER_USER} study groups at a time.",
    ):
        super().__init__(message, status_code=409)


class StudyGroupRateLimitError(StudyGroupError):
    """Raised when a rate limit is exceeded for group mutations or invite attempts."""

    def __init__(self, retry_after_seconds: int = 60):
        self.retry_after_seconds = max(1, int(retry_after_seconds))
        super().__init__(
            f"Too many requests. Please wait {self.retry_after_seconds} seconds before trying again.",
            status_code=429,
        )


class SlidingWindowRateLimiter:
    """Bounded in-process sliding-window rate limiter suitable for single-process SQLite deployments.

    Limitation: Process-local state is not shared across multiple horizontal replicas/workers;
    distributed deployments would require an external shared store such as Redis.
    """

    def __init__(self, max_buckets: int = 4096):
        self._lock = RLock()
        self._max_buckets = max(64, max_buckets)
        self._buckets: OrderedDict[str, Deque[float]] = OrderedDict()

    def check_and_consume(self, key: str, limit: int, window_seconds: float) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            bucket = self._buckets.get(key)
            if bucket is None:
                while len(self._buckets) >= self._max_buckets:
                    self._buckets.popitem(last=False)
                bucket = deque()
                self._buckets[key] = bucket
            else:
                self._buckets.move_to_end(key)

            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if len(bucket) >= limit:
                oldest = bucket[0]
                retry_after = max(1, int((oldest + window_seconds) - now) + 1)
                raise StudyGroupRateLimitError(retry_after_seconds=retry_after)

            bucket.append(now)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


study_group_rate_limiter = SlidingWindowRateLimiter()
RATE_LIMIT_CREATE_PER_MIN = 15
RATE_LIMIT_JOIN_PER_MIN = 20
RATE_LIMIT_ROTATE_PER_MIN = 15
RATE_LIMIT_WINDOW_SECONDS = 60.0


def _to_utc(dt: datetime) -> datetime:
    """Normalize SQLite naive or tz-aware datetimes to timezone-aware UTC."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def generate_invite_code() -> str:
    """Generate an 8-character invitation code (>= 40 bits entropy) using secrets.choice."""
    return "".join(secrets.choice(INVITE_CODE_ALPHABET) for _ in range(INVITE_CODE_LENGTH))


def normalize_invite_code(raw_code: str) -> Optional[str]:
    """Normalize invitation code and verify membership in the 32-character allowed alphabet."""
    cleaned = raw_code.strip().upper()
    if len(cleaned) != INVITE_CODE_LENGTH:
        return None
    if any(ch not in INVITE_CODE_ALPHABET for ch in cleaned):
        return None
    return cleaned


def build_pseudonymous_fallback_name(user_id: str) -> str:
    """Generate a deterministic, non-reversible 'Student #XXXX' pseudonym from user_id."""
    secret = settings.effective_app_secret_key.encode("utf-8")
    digest = hmac.new(secret, f"study-group-alias:{user_id}".encode("utf-8"), hashlib.sha256).hexdigest()
    return f"Student #{digest[:4].upper()}"


def sanitize_public_display_name(user: UserRecord) -> str:
    """Return user's approved public display name, falling back to 'Student #XXXX' without using email."""
    candidate = (user.name or "").strip()
    user_email = (user.email or "").strip().lower()
    if not candidate or "@" in candidate or (user_email and candidate.lower() == user_email):
        return build_pseudonymous_fallback_name(user.id)
    return candidate[:80]


def sanitize_public_avatar_url(raw_url: Optional[str]) -> Optional[str]:
    """Allow only clean HTTPS avatar URLs without signed tokens or credential query parameters."""
    if not raw_url:
        return None
    trimmed = raw_url.strip()
    if not trimmed or len(trimmed) > 2048:
        return None
    try:
        parsed = urlsplit(trimmed)
    except Exception:
        return None
    if parsed.scheme.lower() != "https" or not parsed.netloc:
        return None
    if parsed.username or parsed.password:
        return None
    for key, _ in parse_qsl(parsed.query, keep_blank_values=True):
        if key.strip().lower() in _SENSITIVE_AVATAR_QUERY_PARAMS:
            return None
    return trimmed


def _build_group_summary(
    group: StudyGroupRecord,
    member: StudyGroupMemberRecord,
    member_count: int,
    include_invite_code: bool = True,
) -> StudyGroupSummary:
    """Construct safe StudyGroupSummary strictly from verified membership data."""
    return StudyGroupSummary(
        id=group.id,
        name=group.name,
        description=group.description,
        member_count=member_count,
        max_members=group.max_members,
        role=member.role,  # type: ignore[arg-type]
        leaderboard_opt_in=bool(member.leaderboard_opt_in),
        created_at=_to_utc(group.created_at),
        invite_code=group.invite_code if include_invite_code else None,
    )


def _count_group_members(session: Session, group_id: str) -> int:
    return int(
        session.scalar(
            select(func.count(StudyGroupMemberRecord.id)).where(
                StudyGroupMemberRecord.group_id == group_id
            )
        )
        or 0
    )


def _count_user_memberships(session: Session, user_id: str) -> int:
    return int(
        session.scalar(
            select(func.count(StudyGroupMemberRecord.id)).where(
                StudyGroupMemberRecord.user_id == user_id
            )
        )
        or 0
    )


def create_study_group(
    session: Session,
    user: UserRecord,
    name: str,
    description: Optional[str] = None,
    max_members: int = DEFAULT_MAX_MEMBERS,
) -> StudyGroupSummary:
    """Atomically create a private study group and assign creator as owner (default opt-out)."""
    study_group_rate_limiter.check_and_consume(
        f"create:{user.id}", RATE_LIMIT_CREATE_PER_MIN, RATE_LIMIT_WINDOW_SECONDS
    )

    clean_name = (name or "").strip()
    if not clean_name or len(clean_name) > 80:
        raise StudyGroupError("Group name must be between 1 and 80 characters.", status_code=422)

    clean_desc = description.strip() if description and description.strip() else None
    if clean_desc and len(clean_desc) > 240:
        raise StudyGroupError("Group description cannot exceed 240 characters.", status_code=422)

    if max_members < MIN_GROUP_MEMBERS or max_members > MAX_GROUP_MEMBERS:
        raise StudyGroupError(
            f"Maximum members must be between {MIN_GROUP_MEMBERS} and {MAX_GROUP_MEMBERS}.",
            status_code=422,
        )

    if _count_user_memberships(session, user.id) >= MAX_GROUPS_PER_USER:
        raise StudyGroupLimitError()

    last_err: Optional[Exception] = None
    for _ in range(INVITE_GENERATION_MAX_RETRIES):
        now_utc = datetime.now(timezone.utc)
        group = StudyGroupRecord(
            id=f"grp_{uuid4().hex[:12]}",
            name=clean_name,
            description=clean_desc,
            invite_code=generate_invite_code(),
            owner_user_id=user.id,
            max_members=max_members,
            created_at=now_utc,
            updated_at=now_utc,
        )
        owner_member = StudyGroupMemberRecord(
            group_id=group.id,
            user_id=user.id,
            role="owner",
            joined_at=now_utc,
            leaderboard_opt_in=False,
            updated_at=now_utc,
        )
        try:
            session.add(group)
            session.flush()
            session.add(owner_member)
            session.flush()

            # Re-verify user group limit inside write transaction to guard concurrent creations
            if _count_user_memberships(session, user.id) > MAX_GROUPS_PER_USER:
                session.rollback()
                raise StudyGroupLimitError()

            session.commit()
            return _build_group_summary(group, owner_member, member_count=1, include_invite_code=True)
        except IntegrityError as exc:
            session.rollback()
            last_err = exc
            continue
        except StudyGroupLimitError:
            raise

    logger.error("Failed to generate unique study group invite code after retries: %s", type(last_err).__name__)
    raise StudyGroupError("Unable to create study group due to a temporary conflict. Please try again.", status_code=409)


def join_study_group(
    session: Session,
    user: UserRecord,
    raw_invite_code: str,
) -> StudyGroupSummary:
    """Join a private study group using an invitation code, preserving opt-out default and concurrency safety."""
    study_group_rate_limiter.check_and_consume(
        f"join:{user.id}", RATE_LIMIT_JOIN_PER_MIN, RATE_LIMIT_WINDOW_SECONDS
    )

    normalized_code = normalize_invite_code(raw_invite_code)
    if not normalized_code:
        raise StudyGroupNotFoundError("Invalid or unavailable invitation code.")

    group = session.scalars(
        select(StudyGroupRecord).where(StudyGroupRecord.invite_code == normalized_code)
    ).first()
    if not group:
        raise StudyGroupNotFoundError("Invalid or unavailable invitation code.")

    existing_member = session.scalars(
        select(StudyGroupMemberRecord).where(
            StudyGroupMemberRecord.group_id == group.id,
            StudyGroupMemberRecord.user_id == user.id,
        )
    ).first()
    if existing_member:
        member_count = _count_group_members(session, group.id)
        return _build_group_summary(group, existing_member, member_count=member_count, include_invite_code=True)

    if _count_user_memberships(session, user.id) >= MAX_GROUPS_PER_USER:
        raise StudyGroupLimitError()

    if _count_group_members(session, group.id) >= group.max_members:
        raise StudyGroupFullError()

    now_utc = datetime.now(timezone.utc)
    new_member = StudyGroupMemberRecord(
        group_id=group.id,
        user_id=user.id,
        role="member",
        joined_at=now_utc,
        leaderboard_opt_in=False,
        updated_at=now_utc,
    )
    try:
        session.add(new_member)
        session.flush()
    except IntegrityError:
        session.rollback()
        existing_after_race = session.scalars(
            select(StudyGroupMemberRecord).where(
                StudyGroupMemberRecord.group_id == group.id,
                StudyGroupMemberRecord.user_id == user.id,
            )
        ).first()
        if existing_after_race:
            group_reloaded = session.get(StudyGroupRecord, group.id) or group
            member_count = _count_group_members(session, group.id)
            return _build_group_summary(
                group_reloaded,
                existing_after_race,
                member_count=member_count,
                include_invite_code=True,
            )
        raise

    # Post-flush verification inside SQLite write lock prevents capacity/user-limit races
    member_count = _count_group_members(session, group.id)
    if member_count > group.max_members:
        session.rollback()
        raise StudyGroupFullError()

    if _count_user_memberships(session, user.id) > MAX_GROUPS_PER_USER:
        session.rollback()
        raise StudyGroupLimitError()

    session.commit()
    return _build_group_summary(group, new_member, member_count=member_count, include_invite_code=True)


def list_user_study_groups(
    session: Session,
    user: UserRecord,
) -> List[StudyGroupSummary]:
    """List all study groups where the authenticated user holds an active membership."""
    rows = session.execute(
        select(StudyGroupRecord, StudyGroupMemberRecord)
        .join(StudyGroupMemberRecord, StudyGroupMemberRecord.group_id == StudyGroupRecord.id)
        .where(StudyGroupMemberRecord.user_id == user.id)
        .order_by(StudyGroupRecord.created_at.desc(), StudyGroupRecord.id.asc())
    ).all()

    if not rows:
        return []

    group_ids = [grp.id for grp, _ in rows]
    counts_rows = session.execute(
        select(StudyGroupMemberRecord.group_id, func.count(StudyGroupMemberRecord.id))
        .where(StudyGroupMemberRecord.group_id.in_(group_ids))
        .group_by(StudyGroupMemberRecord.group_id)
    ).all()
    counts_map = {gid: int(cnt) for gid, cnt in counts_rows}

    return [
        _build_group_summary(
            grp,
            mem,
            member_count=counts_map.get(grp.id, 1),
            include_invite_code=True,
        )
        for grp, mem in rows
    ]


def rotate_study_group_invite_code(
    session: Session,
    user: UserRecord,
    group_id: str,
) -> StudyGroupInviteRotationResponse:
    """Owner-only atomic invitation code rotation, immediately invalidating the old code."""
    row = session.execute(
        select(StudyGroupRecord, StudyGroupMemberRecord)
        .join(StudyGroupMemberRecord, StudyGroupMemberRecord.group_id == StudyGroupRecord.id)
        .where(
            StudyGroupRecord.id == group_id,
            StudyGroupMemberRecord.user_id == user.id,
        )
    ).first()

    if not row:
        raise StudyGroupNotFoundError()

    group, member = row
    if member.role != "owner" or group.owner_user_id != user.id:
        raise StudyGroupForbiddenError("Only the study group owner can rotate invitation codes.")

    study_group_rate_limiter.check_and_consume(
        f"rotate:{user.id}:{group_id}", RATE_LIMIT_ROTATE_PER_MIN, RATE_LIMIT_WINDOW_SECONDS
    )

    for _ in range(INVITE_GENERATION_MAX_RETRIES):
        candidate = generate_invite_code()
        if candidate == group.invite_code:
            continue
        now_utc = datetime.now(timezone.utc)
        group.invite_code = candidate
        group.updated_at = now_utc
        try:
            session.flush()
            session.commit()
            return StudyGroupInviteRotationResponse(
                group_id=group.id,
                invite_code=group.invite_code,
                updated_at=_to_utc(group.updated_at),
            )
        except IntegrityError:
            session.rollback()
            # Re-fetch in case session rolled back detached objects
            group = session.get(StudyGroupRecord, group_id)  # type: ignore[assignment]
            if not group or group.owner_user_id != user.id:
                raise StudyGroupNotFoundError()
            continue

    raise StudyGroupError("Failed to rotate invitation code. Please try again.", status_code=409)


def leave_study_group(
    session: Session,
    user: UserRecord,
    group_id: str,
) -> StudyGroupLeaveResponse:
    """Leave a study group cleanly; transfer ownership to earliest remaining member or delete if last."""
    row = session.execute(
        select(StudyGroupRecord, StudyGroupMemberRecord)
        .join(StudyGroupMemberRecord, StudyGroupMemberRecord.group_id == StudyGroupRecord.id)
        .where(
            StudyGroupRecord.id == group_id,
            StudyGroupMemberRecord.user_id == user.id,
        )
    ).first()

    if not row:
        raise StudyGroupNotFoundError()

    group, leaving_member = row
    was_owner = leaving_member.role == "owner"

    remaining_members = list(
        session.scalars(
            select(StudyGroupMemberRecord)
            .where(
                StudyGroupMemberRecord.group_id == group_id,
                StudyGroupMemberRecord.user_id != user.id,
            )
            .order_by(StudyGroupMemberRecord.joined_at.asc(), StudyGroupMemberRecord.id.asc())
        ).all()
    )

    # Delete leaving member BEFORE promoting a new owner to satisfy single-owner partial unique index
    session.delete(leaving_member)
    session.flush()

    if not remaining_members:
        session.delete(group)
        session.commit()
        return StudyGroupLeaveResponse(
            group_id=group_id,
            left=True,
            group_deleted=True,
            new_owner_promoted=False,
            message="You left the study group. Because you were the final member, the group was deleted.",
        )

    promoted = False
    if was_owner:
        now_utc = datetime.now(timezone.utc)
        next_owner = remaining_members[0]
        next_owner.role = "owner"
        next_owner.updated_at = now_utc
        group.owner_user_id = next_owner.user_id
        group.updated_at = now_utc
        promoted = True

    session.commit()
    return StudyGroupLeaveResponse(
        group_id=group_id,
        left=True,
        group_deleted=False,
        new_owner_promoted=promoted,
        message=(
            "You left the study group and ownership transferred to the longest-standing member."
            if promoted
            else "You left the study group."
        ),
    )


def update_leaderboard_consent(
    session: Session,
    user: UserRecord,
    group_id: str,
    leaderboard_opt_in: bool,
) -> StudyGroupConsentUpdateResponse:
    """Allow an active member to update strictly their own leaderboard opt-in consent."""
    member = session.scalars(
        select(StudyGroupMemberRecord).where(
            StudyGroupMemberRecord.group_id == group_id,
            StudyGroupMemberRecord.user_id == user.id,
        )
    ).first()
    if not member:
        raise StudyGroupNotFoundError()

    now_utc = datetime.now(timezone.utc)
    member.leaderboard_opt_in = bool(leaderboard_opt_in)
    member.updated_at = now_utc
    session.commit()

    return StudyGroupConsentUpdateResponse(
        group_id=group_id,
        leaderboard_opt_in=bool(member.leaderboard_opt_in),
        updated_at=_to_utc(member.updated_at),
    )


def _compute_current_streak_days(active_dates: Set[date], ref_date: date) -> int:
    """Preserve exact analytics.py current streak semantics."""
    is_active_today = ref_date in active_dates
    streak_anchor = ref_date if is_active_today else (ref_date - timedelta(days=1))
    current_streak = 0
    cur_check = streak_anchor
    while cur_check in active_dates:
        current_streak += 1
        cur_check -= timedelta(days=1)
    return current_streak


def compute_group_leaderboard(
    session: Session,
    group_id: str,
    requesting_user_id: str,
    reference_now: Optional[datetime] = None,
) -> StudyGroupLeaderboardResponse:
    """Compute privacy-preserving leaderboard exclusively for explicitly opted-in members."""
    now_utc = _to_utc(reference_now) if reference_now is not None else datetime.now(timezone.utc)
    seven_days_ago = now_utc - timedelta(days=7)
    ref_date = now_utc.date()

    # 1. Verify requester exists and holds active membership (non-members get 404 to block enumeration)
    requester_user = session.get(UserRecord, requesting_user_id)
    if not requester_user:
        raise StudyGroupNotFoundError()

    requester_row = session.execute(
        select(StudyGroupRecord, StudyGroupMemberRecord)
        .join(StudyGroupMemberRecord, StudyGroupMemberRecord.group_id == StudyGroupRecord.id)
        .where(
            StudyGroupRecord.id == group_id,
            StudyGroupMemberRecord.user_id == requesting_user_id,
        )
    ).first()
    if not requester_row:
        raise StudyGroupNotFoundError()

    group, requester_member = requester_row
    member_count = _count_group_members(session, group_id)
    group_summary = _build_group_summary(
        group,
        requester_member,
        member_count=member_count,
        include_invite_code=True,
    )

    # 2. Retrieve strictly opted-in members (never compute or fetch metrics for opted-out members)
    opted_in_rows = session.execute(
        select(StudyGroupMemberRecord, UserRecord)
        .join(UserRecord, UserRecord.id == StudyGroupMemberRecord.user_id)
        .where(
            StudyGroupMemberRecord.group_id == group_id,
            StudyGroupMemberRecord.leaderboard_opt_in == True,
        )
    ).all()

    if not opted_in_rows:
        return StudyGroupLeaderboardResponse(
            group=group_summary,
            current_user_opt_in=bool(requester_member.leaderboard_opt_in),
            opted_in_count=0,
            ranking_policy="deterministic_ordinal",
            entries=[],
        )

    opted_user_ids = [u.id for _, u in opted_in_rows]

    # 3. Bulk fetch syllabi exclusively belonging to opted-in members
    syllabi_rows = list(
        session.scalars(
            select(SyllabusRecord).where(SyllabusRecord.user_id.in_(opted_user_ids))
        ).all()
    )

    syllabus_owner_map: Dict[str, str] = {}
    syllabus_enrolled_leaves: Dict[str, Set[str]] = {}
    syllabus_enrolled_nodes: Dict[str, Set[str]] = {}
    user_total_enrolled_leaves: Dict[str, int] = {uid: 0 for uid in opted_user_ids}

    for rec in syllabi_rows:
        if not rec.user_id:
            continue
        try:
            parsed_syl = HierarchicalSyllabus.model_validate_json(rec.hierarchy_json)
        except Exception:
            continue

        enrolled_leaves = set(get_all_leaf_ids(parsed_syl, enrolled_only=True))
        enrolled_nodes: Set[str] = set()
        for yr in parsed_syl.years:
            for sem in yr.semesters:
                for subj in sem.subjects:
                    if not is_subject_enrolled(subj):
                        continue
                    for mod in subj.modules:
                        enrolled_nodes.add(mod.id)
                        for top in mod.topics:
                            enrolled_nodes.add(top.id)

        syllabus_owner_map[rec.id] = rec.user_id
        syllabus_enrolled_leaves[rec.id] = enrolled_leaves
        syllabus_enrolled_nodes[rec.id] = enrolled_nodes
        user_total_enrolled_leaves[rec.user_id] = (
            user_total_enrolled_leaves.get(rec.user_id, 0) + len(enrolled_leaves)
        )

    all_syllabus_ids = list(syllabus_owner_map.keys())
    user_completed_enrolled_leaves: Dict[str, int] = {uid: 0 for uid in opted_user_ids}
    user_weekly_focus: Dict[str, int] = {uid: 0 for uid in opted_user_ids}
    user_active_dates: Dict[str, Set[date]] = {uid: set() for uid in opted_user_ids}
    user_mock_exams: Dict[str, int] = {uid: 0 for uid in opted_user_ids}

    if all_syllabus_ids:
        # 4a. Enrolled completed leaves (weighted sum across user's syllabi)
        comp_rows = session.execute(
            select(LeafCompletionRecord.syllabus_id, LeafCompletionRecord.leaf_id).where(
                LeafCompletionRecord.syllabus_id.in_(all_syllabus_ids)
            )
        ).all()
        seen_syllabus_leaves: Dict[str, Set[str]] = {}
        for sid, lid in comp_rows:
            if lid in syllabus_enrolled_leaves.get(sid, set()):
                bucket = seen_syllabus_leaves.setdefault(sid, set())
                bucket.add(lid)
        for sid, comp_set in seen_syllabus_leaves.items():
            uid = syllabus_owner_map[sid]
            user_completed_enrolled_leaves[uid] = user_completed_enrolled_leaves.get(uid, 0) + len(comp_set)

        # 4b. Focus sessions (rolling 7-day minutes & active dates for streaks)
        focus_rows = session.execute(
            select(
                StudySessionEvent.syllabus_id,
                StudySessionEvent.node_id,
                StudySessionEvent.duration_minutes,
                StudySessionEvent.completed_at,
            ).where(StudySessionEvent.syllabus_id.in_(all_syllabus_ids))
        ).all()
        for sid, nid, mins, completed_at in focus_rows:
            if nid not in syllabus_enrolled_nodes.get(sid, set()):
                continue
            if mins is None or int(mins) <= 0:
                continue
            c_utc = _to_utc(completed_at)
            if c_utc > now_utc:
                continue
            uid = syllabus_owner_map[sid]
            c_date = c_utc.date()
            if c_date <= ref_date:
                user_active_dates[uid].add(c_date)
            if c_utc >= seven_days_ago:
                user_weekly_focus[uid] = user_weekly_focus.get(uid, 0) + int(mins)

        # 4c. Completion events (active dates for streaks, matching analytics.py semantics)
        ce_rows = session.execute(
            select(
                CompletionEvent.syllabus_id,
                CompletionEvent.leaf_id,
                CompletionEvent.recorded_at,
            ).where(
                CompletionEvent.syllabus_id.in_(all_syllabus_ids),
                CompletionEvent.action == "completed",
            )
        ).all()
        for sid, lid, recorded_at in ce_rows:
            if lid not in syllabus_enrolled_leaves.get(sid, set()):
                continue
            r_utc = _to_utc(recorded_at)
            if r_utc > now_utc:
                continue
            uid = syllabus_owner_map[sid]
            r_date = r_utc.date()
            if r_date <= ref_date:
                user_active_dates[uid].add(r_date)

        # 4d. Completed mock exam attempts (explicitly excluding in-progress/cancelled MockExamSession rows)
        exam_rows = session.execute(
            select(
                MockExamAttempt.syllabus_id,
                MockExamAttempt.node_id,
                MockExamAttempt.completed_at,
            ).where(MockExamAttempt.syllabus_id.in_(all_syllabus_ids))
        ).all()
        for sid, nid, completed_at in exam_rows:
            if nid not in syllabus_enrolled_nodes.get(sid, set()):
                continue
            c_utc = _to_utc(completed_at)
            if c_utc > now_utc:
                continue
            uid = syllabus_owner_map[sid]
            user_mock_exams[uid] = user_mock_exams.get(uid, 0) + 1

    # 5. Assemble privacy-safe metrics per opted-in participant
    sortable_rows: List[Tuple[Tuple[Any, ...], Dict[str, Any]]] = []
    for member, user in opted_in_rows:
        uid = user.id
        total_leaves = user_total_enrolled_leaves.get(uid, 0)
        comp_leaves = user_completed_enrolled_leaves.get(uid, 0)
        mastery_pct = (
            round((min(comp_leaves, total_leaves) / total_leaves) * 100.0, 2)
            if total_leaves > 0
            else 0.0
        )
        weekly_mins = user_weekly_focus.get(uid, 0)
        streak = _compute_current_streak_days(user_active_dates.get(uid, set()), ref_date)
        mocks = user_mock_exams.get(uid, 0)
        joined_utc = _to_utc(member.joined_at)

        sort_key = (
            -weekly_mins,
            -mastery_pct,
            -streak,
            joined_utc,
            member.id,  # internal deterministic tie-breaker; never exposed in output
        )
        sortable_rows.append(
            (
                sort_key,
                {
                    "display_name": sanitize_public_display_name(user),
                    "avatar_url": sanitize_public_avatar_url(user.picture_url),
                    "role": member.role,
                    "joined_at": joined_utc,
                    "weekly_focus_minutes": weekly_mins,
                    "mastery_percent": mastery_pct,
                    "streak_days": streak,
                    "mock_exams_completed": mocks,
                    "is_current_user": uid == requesting_user_id,
                },
            )
        )

    sortable_rows.sort(key=lambda item: item[0])

    entries = [
        StudyGroupLeaderboardEntry(rank=idx, **row_data)
        for idx, (_, row_data) in enumerate(sortable_rows, start=1)
    ]

    return StudyGroupLeaderboardResponse(
        group=group_summary,
        current_user_opt_in=bool(requester_member.leaderboard_opt_in),
        opted_in_count=len(entries),
        ranking_policy="deterministic_ordinal",
        entries=entries,
    )
