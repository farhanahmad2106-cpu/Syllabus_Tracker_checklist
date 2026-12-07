"""SQLite database engine, connection configuration, and session management."""

import json
import os
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, Generator, List, Optional, Set, Tuple
from uuid import uuid4

from sqlalchemy import create_engine, event, select, delete, text, func
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from backend.app.config import settings
from backend.app.exceptions import (
    HierarchyValidationError,
    InvalidLeafError,
    InvalidNodeError,
    SyllabusNotFoundError,
)
from backend.app.models import (
    Base,
    CompletionEvent,
    LeafCompletionRecord,
    MockExamAttempt,
    MockExamSession,
    PracticeQuestion,
    RemediationPlanRecord,
    RevisionEvent,
    RevisionSchedule,
    StudyFlashcard,
    StudyGroupMemberRecord,
    StudyGroupRecord,
    StudySessionEvent,
    SubjectAcademicPlan,
    SyllabusRecord,
    TargetDeadline,
    TopicNote,
    TopicResource,
    UserRecord,
)
from backend.app.schemas import (
    HierarchicalSyllabus,
    ParseReviewResponse,
    ProgressSummary,
    Subject,
    SyllabusSummary,
)
from backend.app.progress import calculate_syllabus_progress, get_all_leaf_ids


def create_db_engine(db_url: Optional[str] = None) -> Engine:
    """Create a configured SQLite engine with WAL mode and foreign key enforcement."""
    url = db_url or settings.DATABASE_URL
    is_sqlite = url.startswith("sqlite")

    if is_sqlite and ":memory:" not in url:
        clean_path = url.replace("sqlite:///", "")
        db_dir = os.path.dirname(clean_path)
        if db_dir:
            os.makedirs(db_dir, exist_ok=True)

    engine = create_engine(
        url,
        connect_args={"check_same_thread": False} if is_sqlite else {},
        echo=False,
    )

    if is_sqlite:
        @event.listens_for(engine, "connect")
        def set_sqlite_pragma(dbapi_connection, connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA busy_timeout=5000")
            # In memory databases don't use WAL
            if ":memory:" not in url:
                try:
                    cursor.execute("PRAGMA journal_mode=WAL")
                except Exception:
                    pass
            cursor.close()

    return engine


# Default engine and sessionmaker
engine = create_db_engine()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def init_db(db_engine: Optional[Engine] = None) -> None:
    """Initialize database tables and run non-destructive schema migrations."""
    target_engine = db_engine or engine
    Base.metadata.create_all(bind=target_engine)

    # Safe idempotent migration: verify content_hash column exists on syllabi table
    try:
        with target_engine.connect() as conn:
            result = conn.execute(text("PRAGMA table_info(syllabi)"))
            columns = [row[1] for row in result.fetchall()]
            if "content_hash" not in columns:
                conn.execute(text("ALTER TABLE syllabi ADD COLUMN content_hash VARCHAR(64)"))
                conn.commit()

            if "source_type" not in columns:
                conn.execute(text("ALTER TABLE syllabi ADD COLUMN source_type VARCHAR(32) DEFAULT 'upload'"))
                conn.commit()

            if "source_url" not in columns:
                conn.execute(text("ALTER TABLE syllabi ADD COLUMN source_url VARCHAR(2048)"))
                conn.commit()

            # Phase 14 Cycle A: Calendar subscription feed fields
            if "calendar_feed_token_hash" not in columns:
                conn.execute(text("ALTER TABLE syllabi ADD COLUMN calendar_feed_token_hash VARCHAR(64)"))
                conn.commit()

            if "calendar_feed_enabled" not in columns:
                conn.execute(text("ALTER TABLE syllabi ADD COLUMN calendar_feed_enabled BOOLEAN DEFAULT 0"))
                conn.commit()

            if "calendar_feed_created_at" not in columns:
                conn.execute(text("ALTER TABLE syllabi ADD COLUMN calendar_feed_created_at DATETIME"))
                conn.commit()

            try:
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_syllabi_calendar_feed_token_hash ON syllabi (calendar_feed_token_hash)"))
                conn.commit()
            except Exception:
                pass

            # Phase 15 Cycle B: Revocable Read-Only Shareable Progress Links
            if "share_token_hash" not in columns:
                conn.execute(text("ALTER TABLE syllabi ADD COLUMN share_token_hash VARCHAR(64)"))
                conn.commit()

            if "share_enabled" not in columns:
                conn.execute(text("ALTER TABLE syllabi ADD COLUMN share_enabled BOOLEAN DEFAULT 0"))
                conn.commit()

            if "share_include_resources" not in columns:
                conn.execute(text("ALTER TABLE syllabi ADD COLUMN share_include_resources BOOLEAN DEFAULT 0"))
                conn.commit()

            if "share_created_at" not in columns:
                conn.execute(text("ALTER TABLE syllabi ADD COLUMN share_created_at DATETIME"))
                conn.commit()

            try:
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_syllabi_share_token_hash ON syllabi (share_token_hash)"))
                conn.commit()
            except Exception:
                pass

            # Phase 18 Cycle B: Multi-User Identity and Syllabus Ownership
            if "user_id" not in columns:
                conn.execute(text("ALTER TABLE syllabi ADD COLUMN user_id VARCHAR(64) REFERENCES users(id) ON DELETE SET NULL"))
                conn.commit()

            try:
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_syllabi_user_id ON syllabi (user_id)"))
                conn.commit()
            except Exception:
                pass

            # Ensure target_deadlines table is created if running against existing database
            table_check = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='target_deadlines'"))
            if not table_check.fetchone():
                TargetDeadline.__table__.create(bind=conn, checkfirst=True)
                conn.commit()

            # Ensure topic_notes table is created if running against existing database
            notes_check = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='topic_notes'"))
            if not notes_check.fetchone():
                TopicNote.__table__.create(bind=conn, checkfirst=True)
                conn.commit()

            # Ensure topic_resources table is created if running against existing database
            res_check = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='topic_resources'"))
            if not res_check.fetchone():
                TopicResource.__table__.create(bind=conn, checkfirst=True)
                conn.commit()

            # Ensure completion_events table is created if running against existing database
            ce_check = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='completion_events'"))
            if not ce_check.fetchone():
                CompletionEvent.__table__.create(bind=conn, checkfirst=True)
                conn.commit()

            # Ensure revision_schedules table is created if running against existing database
            rs_check = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='revision_schedules'"))
            if not rs_check.fetchone():
                RevisionSchedule.__table__.create(bind=conn, checkfirst=True)
                conn.commit()

            # Ensure revision_events table is created if running against existing database
            re_check = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='revision_events'"))
            if not re_check.fetchone():
                RevisionEvent.__table__.create(bind=conn, checkfirst=True)
                conn.commit()

            # Ensure subject_academic_plans table is created if running against existing database
            sap_check = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='subject_academic_plans'"))
            if not sap_check.fetchone():
                SubjectAcademicPlan.__table__.create(bind=conn, checkfirst=True)
                conn.commit()

            # Ensure study_flashcards table is created if running against existing database
            sf_check = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='study_flashcards'"))
            if not sf_check.fetchone():
                StudyFlashcard.__table__.create(bind=conn, checkfirst=True)
                conn.commit()

            # Ensure study_session_events table is created if running against existing database
            sse_check = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='study_session_events'"))
            if not sse_check.fetchone():
                StudySessionEvent.__table__.create(bind=conn, checkfirst=True)
                conn.commit()
            else:
                # Ensure indexes exist
                try:
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_study_session_syllabus_node ON study_session_events (syllabus_id, node_id)"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_study_session_syllabus_completed ON study_session_events (syllabus_id, completed_at)"))
                    conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS uq_study_session_syllabus_client_session_id ON study_session_events (syllabus_id, client_session_id) WHERE client_session_id IS NOT NULL"))
                    conn.commit()
                except Exception:
                    pass

            # Phase 15 Cycle C: Practice Questions Table
            pq_check = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='practice_questions'"))
            if not pq_check.fetchone():
                PracticeQuestion.__table__.create(bind=conn, checkfirst=True)
                conn.commit()
            else:
                try:
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_practice_questions_syllabus_node ON practice_questions (syllabus_id, node_id)"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_practice_questions_syllabus_readiness ON practice_questions (syllabus_id, readiness_status)"))
                    pq_cols = [row[1] for row in conn.execute(text("PRAGMA table_info(practice_questions)")).fetchall()]
                    if "source_quote" not in pq_cols:
                        conn.execute(text("ALTER TABLE practice_questions ADD COLUMN source_quote TEXT"))
                    if "created_by" not in pq_cols:
                        conn.execute(text("ALTER TABLE practice_questions ADD COLUMN created_by TEXT DEFAULT 'manual'"))
                    conn.commit()
                except Exception:
                    pass

            # Phase 17 Cycle A: Mock Exam Sessions and Attempts Tables
            mes_check = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='mock_exam_sessions'"))
            if not mes_check.fetchone():
                MockExamSession.__table__.create(bind=conn, checkfirst=True)
                conn.commit()
            else:
                try:
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_mock_exam_sessions_syllabus_node ON mock_exam_sessions (syllabus_id, node_id)"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_mock_exam_sessions_syllabus_status ON mock_exam_sessions (syllabus_id, status)"))
                    conn.commit()
                except Exception:
                    pass

            mea_check = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='mock_exam_attempts'"))
            if not mea_check.fetchone():
                MockExamAttempt.__table__.create(bind=conn, checkfirst=True)
                conn.commit()
            else:
                try:
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_mock_exam_attempts_syllabus_node ON mock_exam_attempts (syllabus_id, node_id)"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_mock_exam_attempts_syllabus_completed ON mock_exam_attempts (syllabus_id, completed_at)"))
                    conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS uq_mock_exam_attempts_syllabus_client_attempt_id ON mock_exam_attempts (syllabus_id, client_attempt_id) WHERE client_attempt_id IS NOT NULL"))
                    conn.commit()
                except Exception:
                    pass

            # Phase 18 Cycle B: Ensure users table exists
            usr_check = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='users'"))
            if not usr_check.fetchone():
                UserRecord.__table__.create(bind=conn, checkfirst=True)
                conn.commit()
            else:
                try:
                    conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_google_sub ON users (google_sub)"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_users_email ON users (email)"))
                    conn.commit()
                except Exception:
                    pass

            # Phase 19 Cycle A: Ensure remediation_plans table exists
            rp_check = conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='remediation_plans'"))
            if not rp_check.fetchone():
                RemediationPlanRecord.__table__.create(bind=conn, checkfirst=True)
                conn.commit()
            else:
                try:
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_remediation_plans_syllabus_created ON remediation_plans (syllabus_id, created_at)"))
                    conn.commit()
                except Exception:
                    pass

            # Ensure SQLite FTS5 virtual table exists with Phase 19 Cycle B multi-source schema
            try:
                fts_cols = {
                    row[1]
                    for row in conn.execute(text("PRAGMA table_info(syllabus_retrieval_fts)")).fetchall()
                }
                required_fts_cols = {
                    "syllabus_id",
                    "leaf_id",
                    "node_tier",
                    "source_type",
                    "source_record_id",
                    "hierarchy_breadcrumb",
                    "title",
                    "content",
                    "source_page",
                }
                needs_recreate = bool(fts_cols) and not required_fts_cols.issubset(fts_cols)
                if needs_recreate:
                    conn.execute(text("DROP TABLE IF EXISTS syllabus_retrieval_fts"))
                    conn.commit()
                conn.execute(
                    text(
                        """
                        CREATE VIRTUAL TABLE IF NOT EXISTS syllabus_retrieval_fts USING fts5(
                            syllabus_id UNINDEXED,
                            leaf_id UNINDEXED,
                            node_tier UNINDEXED,
                            source_type UNINDEXED,
                            source_record_id UNINDEXED,
                            hierarchy_breadcrumb,
                            title,
                            content,
                            source_page UNINDEXED,
                            tokenize = 'unicode61'
                        )
                        """
                    )
                )
                conn.commit()
                if needs_recreate:
                    syl_ids = [
                        r[0]
                        for r in conn.execute(text("SELECT id FROM syllabi")).fetchall()
                    ]
                    if syl_ids:
                        with Session(engine) as mig_session:
                            for sid in syl_ids:
                                try:
                                    rebuild_syllabus_fts_index(mig_session, str(sid))
                                except Exception:
                                    pass
                            mig_session.commit()
            except Exception:
                pass

    except Exception:
        pass

    # Phase 21 Cycle C: Transactional idempotent migration for Peer Study Groups
    migrate_study_groups_schema(target_engine)


def migrate_study_groups_schema(target_engine: Engine) -> None:
    """Idempotently create study_groups and study_group_members tables and indexes."""
    with target_engine.begin() as conn:
        sg_check = conn.execute(
            text("SELECT name FROM sqlite_master WHERE type='table' AND name='study_groups'")
        )
        if not sg_check.fetchone():
            StudyGroupRecord.__table__.create(bind=conn, checkfirst=True)
        else:
            conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS ix_study_groups_invite_code ON study_groups (invite_code)"
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_study_groups_owner_user_id ON study_groups (owner_user_id)"
                )
            )

        sgm_check = conn.execute(
            text("SELECT name FROM sqlite_master WHERE type='table' AND name='study_group_members'")
        )
        if not sgm_check.fetchone():
            StudyGroupMemberRecord.__table__.create(bind=conn, checkfirst=True)
        else:
            sgm_cols = [
                row[1]
                for row in conn.execute(text("PRAGMA table_info(study_group_members)")).fetchall()
            ]
            if "leaderboard_opt_in" not in sgm_cols:
                conn.execute(
                    text(
                        "ALTER TABLE study_group_members ADD COLUMN leaderboard_opt_in BOOLEAN NOT NULL DEFAULT 0"
                    )
                )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_study_group_members_group_id ON study_group_members (group_id)"
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_study_group_members_user_id ON study_group_members (user_id)"
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_study_group_members_group_opt_in ON study_group_members (group_id, leaderboard_opt_in)"
                )
            )
            conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_study_group_members_group_user ON study_group_members (group_id, user_id)"
                )
            )
            conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_study_group_members_single_owner ON study_group_members (group_id) WHERE role = 'owner'"
                )
            )


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency for obtaining a database session."""
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


@contextmanager
def get_db_context(session_factory: Optional[sessionmaker] = None) -> Generator[Session, None, None]:
    """Context manager for non-FastAPI database operations."""
    factory = session_factory or SessionLocal
    session = factory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


# --- Phase 18 Cycle B: User Identity & Legacy Claiming Helpers ---

current_request_user: ContextVar[Optional[UserRecord]] = ContextVar("current_request_user", default=None)


def get_effective_user_id(explicit_user_id: Optional[str] = None) -> Optional[str]:
    """Return explicit user_id if supplied, otherwise the request-scoped authenticated user ID."""
    if explicit_user_id is not None:
        return explicit_user_id
    u = current_request_user.get()
    return u.id if u else None


def get_user_by_id(session: Session, user_id: str) -> Optional[UserRecord]:
    """Retrieve user record by local user ID."""
    return session.scalars(select(UserRecord).where(UserRecord.id == user_id)).first()


def get_user_by_google_sub(session: Session, google_sub: str) -> Optional[UserRecord]:
    """Retrieve user record by Google subject identifier."""
    return session.scalars(select(UserRecord).where(UserRecord.google_sub == google_sub)).first()


def upsert_google_user(
    session: Session,
    google_sub: str,
    email: str,
    name: str,
    picture_url: Optional[str] = None,
) -> UserRecord:
    """
    Find or create a user by Google sub identifier.
    Updates profile details on subsequent logins and updates last_login_at.
    Preserves local user ID and handles concurrency safely.
    """
    now = datetime.now(timezone.utc)
    user = session.scalars(
        select(UserRecord).where(UserRecord.google_sub == google_sub)
    ).first()

    if user:
        user.email = email
        user.name = name
        if picture_url:
            user.picture_url = picture_url
        user.last_login_at = now
        session.flush()
        return user

    new_id = f"usr_{uuid4().hex[:12]}"
    user = UserRecord(
        id=new_id,
        google_sub=google_sub,
        email=email,
        name=name,
        picture_url=picture_url,
        created_at=now,
        last_login_at=now,
    )
    session.add(user)
    session.flush()
    return user


def count_unclaimed_syllabi(session: Session) -> int:
    """Return the number of unowned legacy syllabi (user_id IS NULL)."""
    return session.scalar(
        select(func.count(SyllabusRecord.id)).where(SyllabusRecord.user_id.is_(None))
    ) or 0


def claim_unclaimed_syllabi(session: Session, user_id: str) -> int:
    """
    Transactionally associate all unowned legacy syllabi with the given user_id.
    Never overwrites already-owned records. Returns count of claimed records.
    """
    now = datetime.now(timezone.utc)
    stmt = select(SyllabusRecord).where(SyllabusRecord.user_id.is_(None))
    records = session.scalars(stmt).all()
    count = 0
    for r in records:
        r.user_id = user_id
        r.updated_at = now
        count += 1
    session.flush()
    return count


# --- Database Repository Helpers ---

def save_syllabus(
    session: Session,
    syllabus: HierarchicalSyllabus,
    warnings: Optional[List[str]] = None,
    content_hash: Optional[str] = None,
    user_id: Optional[str] = None,
) -> SyllabusRecord:
    """Persist or update a syllabus record transactionally with user ownership."""
    eff_user_id = get_effective_user_id(user_id)
    eff_hash = content_hash or syllabus.content_hash
    if not eff_hash:
        import hashlib
        eff_hash = hashlib.sha256(syllabus.model_dump_json().encode("utf-8")).hexdigest()

    existing = None
    if eff_hash:
        query = select(SyllabusRecord).where(
            SyllabusRecord.content_hash == eff_hash,
            SyllabusRecord.source_filename == syllabus.source_filename,
        )
        if eff_user_id is not None:
            query = query.where(SyllabusRecord.user_id == eff_user_id)
        else:
            query = query.where(SyllabusRecord.user_id.is_(None))
        existing = session.scalars(query).first()

    if not existing:
        existing = get_syllabus_record(session, syllabus.id, user_id=eff_user_id)

    if existing:
        # Update existing record in-place preserving its completions
        if eff_user_id is not None and existing.user_id is None:
            existing.user_id = eff_user_id
        existing.title = syllabus.title
        existing.source_filename = syllabus.source_filename
        existing.source_type = getattr(syllabus, "source_type", "upload") or "upload"
        existing.source_url = getattr(syllabus, "source_url", None)
        existing.content_hash = eff_hash
        existing.schema_version = syllabus.schema_version
        existing.hierarchy_json = syllabus.model_dump_json()
        existing.warnings_json = json.dumps(warnings or [])
        existing.updated_at = datetime.now(timezone.utc)
        session.flush()
        try:
            rebuild_syllabus_fts_index(session, syllabus.id)
        except Exception:
            pass
        return existing

    record = SyllabusRecord(
        id=syllabus.id,
        user_id=eff_user_id,
        title=syllabus.title,
        source_filename=syllabus.source_filename,
        source_type=getattr(syllabus, "source_type", "upload") or "upload",
        source_url=getattr(syllabus, "source_url", None),
        content_hash=eff_hash,
        schema_version=syllabus.schema_version,
        hierarchy_json=syllabus.model_dump_json(),
        warnings_json=json.dumps(warnings or []),
        created_at=datetime.fromisoformat(syllabus.created_at) if syllabus.created_at else datetime.now(timezone.utc),
        updated_at=datetime.fromisoformat(syllabus.updated_at) if syllabus.updated_at else datetime.now(timezone.utc),
    )
    session.add(record)
    session.flush()
    try:
        rebuild_syllabus_fts_index(session, syllabus.id)
    except Exception:
        pass
    return record


def get_syllabus_record(
    session: Session,
    syllabus_id: str,
    user_id: Optional[str] = None,
) -> Optional[SyllabusRecord]:
    """Retrieve a syllabus record by ID with optional user ownership check."""
    eff_user_id = get_effective_user_id(user_id)
    stmt = select(SyllabusRecord).where(SyllabusRecord.id == syllabus_id)
    if eff_user_id is not None:
        stmt = stmt.where(SyllabusRecord.user_id == eff_user_id)
    return session.scalars(stmt).first()


def get_syllabus_by_hash(
    session: Session,
    content_hash: str,
    user_id: Optional[str] = None,
) -> Optional[SyllabusRecord]:
    """Retrieve a syllabus record by its content hash scoped to the owner (or guest user_id IS NULL)."""
    eff_user_id = get_effective_user_id(user_id)
    stmt = select(SyllabusRecord).where(SyllabusRecord.content_hash == content_hash)
    if eff_user_id is not None:
        stmt = stmt.where(SyllabusRecord.user_id == eff_user_id)
    else:
        stmt = stmt.where(SyllabusRecord.user_id.is_(None))
    return session.scalars(stmt).first()


def list_syllabi_summaries(
    session: Session,
    user_id: Optional[str] = None,
) -> List[SyllabusSummary]:
    """List saved syllabi scoped to authenticated user_id, or guest (user_id IS NULL) when unauthenticated."""
    eff_user_id = get_effective_user_id(user_id)
    query = select(SyllabusRecord)
    if eff_user_id is not None:
        query = query.where(SyllabusRecord.user_id == eff_user_id)
    else:
        query = query.where(SyllabusRecord.user_id.is_(None))
    records = session.scalars(
        query.order_by(SyllabusRecord.created_at.desc())
    ).all()

    summaries = []
    seen_ids: Set[str] = set()
    for r in records:
        if r.id in seen_ids:
            continue
        seen_ids.add(r.id)

        try:
            raw_data = json.loads(r.hierarchy_json)
            syllabus = HierarchicalSyllabus.model_validate(raw_data)
        except Exception:
            continue

        completed_ids = get_completed_leaf_ids(session, r.id)
        prog, _ = calculate_syllabus_progress(syllabus, completed_ids)
        all_leaves = get_all_leaf_ids(syllabus)

        summaries.append(
            SyllabusSummary(
                id=r.id,
                title=r.title,
                created_at=r.created_at.isoformat(),
                updated_at=r.updated_at.isoformat(),
                source_filename=r.source_filename,
                source_type=getattr(r, "source_type", "upload") or "upload",
                source_url=getattr(r, "source_url", None),
                progress=prog,
                leaf_count=len(all_leaves),
            )
        )
    return summaries


def get_completed_leaf_ids(session: Session, syllabus_id: str) -> Set[str]:
    """Get the set of completed leaf IDs for a syllabus."""
    stmt = select(LeafCompletionRecord.leaf_id).where(
        LeafCompletionRecord.syllabus_id == syllabus_id
    )
    return set(session.scalars(stmt).all())


def update_leaf_completion(
    session: Session,
    syllabus: HierarchicalSyllabus,
    leaf_id: str,
    is_completed: bool,
    event_source: str = "user_toggle",
    idempotency_key: Optional[str] = None,
) -> Set[str]:
    """Atomically and idempotently set completion state for a single leaf, logging historical events and updating revision schedules."""
    valid_leaves = set(get_all_leaf_ids(syllabus))
    if leaf_id not in valid_leaves:
        raise InvalidLeafError(leaf_id=leaf_id)

    now = datetime.now(timezone.utc)
    existing = session.scalars(
        select(LeafCompletionRecord).where(
            LeafCompletionRecord.syllabus_id == syllabus.id,
            LeafCompletionRecord.leaf_id == leaf_id,
        )
    ).first()

    if is_completed:
        # Idempotent insert: only add if not already present
        if not existing:
            new_rec = LeafCompletionRecord(syllabus_id=syllabus.id, leaf_id=leaf_id, completed_at=now)
            session.add(new_rec)
            session.add(
                CompletionEvent(
                    syllabus_id=syllabus.id,
                    leaf_id=leaf_id,
                    action="completed",
                    recorded_at=now,
                    event_source=event_source,
                    idempotency_key=idempotency_key,
                )
            )
            # Initialize or reactivate revision schedule
            sched = session.scalars(
                select(RevisionSchedule).where(
                    RevisionSchedule.syllabus_id == syllabus.id,
                    RevisionSchedule.leaf_id == leaf_id,
                )
            ).first()
            if not sched:
                tomorrow = now.date() + timedelta(days=1)
                session.add(
                    RevisionSchedule(
                        syllabus_id=syllabus.id,
                        leaf_id=leaf_id,
                        algorithm_version="sm2-v1",
                        repetition_count=0,
                        ease_factor=2.5,
                        interval_days=1,
                        next_review_date=tomorrow,
                        is_suspended=False,
                        created_at=now,
                        updated_at=now,
                    )
                )
            elif sched.is_suspended:
                sched.is_suspended = False
                sched.updated_at = now
                if sched.next_review_date < now.date():
                    sched.next_review_date = now.date()
    else:
        # Idempotent remove: only delete if present
        if existing:
            stmt = delete(LeafCompletionRecord).where(
                LeafCompletionRecord.syllabus_id == syllabus.id,
                LeafCompletionRecord.leaf_id == leaf_id,
            )
            session.execute(stmt)
            session.add(
                CompletionEvent(
                    syllabus_id=syllabus.id,
                    leaf_id=leaf_id,
                    action="uncompleted",
                    recorded_at=now,
                    event_source=event_source,
                    idempotency_key=idempotency_key,
                )
            )
            # Suspend revision schedule if active
            sched = session.scalars(
                select(RevisionSchedule).where(
                    RevisionSchedule.syllabus_id == syllabus.id,
                    RevisionSchedule.leaf_id == leaf_id,
                )
            ).first()
            if sched and not sched.is_suspended:
                sched.is_suspended = True
                sched.updated_at = now

    # Update syllabus updated_at
    rec = get_syllabus_record(session, syllabus.id)
    if rec:
        rec.updated_at = now

    session.flush()
    return get_completed_leaf_ids(session, syllabus.id)


def update_bulk_completion(
    session: Session,
    syllabus: HierarchicalSyllabus,
    target_leaf_ids: Set[str],
    is_completed: bool,
    event_source: str = "bulk_toggle",
    idempotency_key: Optional[str] = None,
) -> Set[str]:
    """Atomically set completion for a set of resolved descendant leaf IDs, logging historical events and updating revision schedules."""
    valid_leaves = set(get_all_leaf_ids(syllabus))
    invalid = target_leaf_ids - valid_leaves
    if invalid:
        raise InvalidLeafError(
            leaf_id=next(iter(invalid)),
            message=f"Target leaf IDs include invalid IDs: {invalid}"
        )

    current_completed = get_completed_leaf_ids(session, syllabus.id)
    now = datetime.now(timezone.utc)
    tomorrow = now.date() + timedelta(days=1)

    if is_completed:
        to_add = target_leaf_ids - current_completed
        if to_add:
            existing_scheds = {
                s.leaf_id: s for s in session.scalars(
                    select(RevisionSchedule).where(
                        RevisionSchedule.syllabus_id == syllabus.id,
                        RevisionSchedule.leaf_id.in_(to_add),
                    )
                ).all()
            }
            for lid in to_add:
                session.add(LeafCompletionRecord(syllabus_id=syllabus.id, leaf_id=lid, completed_at=now))
                session.add(
                    CompletionEvent(
                        syllabus_id=syllabus.id,
                        leaf_id=lid,
                        action="completed",
                        recorded_at=now,
                        event_source=event_source,
                        idempotency_key=idempotency_key,
                    )
                )
                if lid not in existing_scheds:
                    session.add(
                        RevisionSchedule(
                            syllabus_id=syllabus.id,
                            leaf_id=lid,
                            algorithm_version="sm2-v1",
                            repetition_count=0,
                            ease_factor=2.5,
                            interval_days=1,
                            next_review_date=tomorrow,
                            is_suspended=False,
                            created_at=now,
                            updated_at=now,
                        )
                    )
                else:
                    s = existing_scheds[lid]
                    if s.is_suspended:
                        s.is_suspended = False
                        s.updated_at = now
                        if s.next_review_date < now.date():
                            s.next_review_date = now.date()
    else:
        to_remove = target_leaf_ids & current_completed
        if to_remove:
            stmt = delete(LeafCompletionRecord).where(
                LeafCompletionRecord.syllabus_id == syllabus.id,
                LeafCompletionRecord.leaf_id.in_(to_remove),
            )
            session.execute(stmt)

            existing_scheds = {
                s.leaf_id: s for s in session.scalars(
                    select(RevisionSchedule).where(
                        RevisionSchedule.syllabus_id == syllabus.id,
                        RevisionSchedule.leaf_id.in_(to_remove),
                    )
                ).all()
            }
            for lid in to_remove:
                session.add(
                    CompletionEvent(
                        syllabus_id=syllabus.id,
                        leaf_id=lid,
                        action="uncompleted",
                        recorded_at=now,
                        event_source=event_source,
                        idempotency_key=idempotency_key,
                    )
                )
                if lid in existing_scheds:
                    s = existing_scheds[lid]
                    if not s.is_suspended:
                        s.is_suspended = True
                        s.updated_at = now

    rec = get_syllabus_record(session, syllabus.id)
    if rec:
        rec.updated_at = now

    session.flush()
    return get_completed_leaf_ids(session, syllabus.id)


def update_syllabus_title(
    session: Session, syllabus_id: str, new_title: str, user_id: Optional[str] = None
) -> SyllabusRecord:
    """Update syllabus title in metadata and within hierarchy JSON with user ownership check."""
    rec = get_syllabus_record(session, syllabus_id, user_id=user_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    rec.title = new_title.strip()
    rec.updated_at = datetime.now(timezone.utc)

    # Also update title inside hierarchy JSON
    raw_data = json.loads(rec.hierarchy_json)
    raw_data["title"] = rec.title
    raw_data["updated_at"] = rec.updated_at.isoformat()
    rec.hierarchy_json = json.dumps(raw_data)

    session.flush()
    return rec


def delete_syllabus(session: Session, syllabus_id: str, user_id: Optional[str] = None) -> bool:
    """Delete a syllabus and its child entities with user ownership check."""
    rec = get_syllabus_record(session, syllabus_id, user_id=user_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    # Delete completions, deadlines, notes, and resources explicitly for absolute transactional safety
    session.execute(
        delete(LeafCompletionRecord).where(LeafCompletionRecord.syllabus_id == syllabus_id)
    )
    session.execute(
        delete(TargetDeadline).where(TargetDeadline.syllabus_id == syllabus_id)
    )
    session.execute(
        delete(TopicNote).where(TopicNote.syllabus_id == syllabus_id)
    )
    session.execute(
        delete(TopicResource).where(TopicResource.syllabus_id == syllabus_id)
    )
    session.execute(
        delete(CompletionEvent).where(CompletionEvent.syllabus_id == syllabus_id)
    )
    session.execute(
        delete(RevisionSchedule).where(RevisionSchedule.syllabus_id == syllabus_id)
    )
    session.execute(
        delete(RevisionEvent).where(RevisionEvent.syllabus_id == syllabus_id)
    )
    session.execute(
        delete(SubjectAcademicPlan).where(SubjectAcademicPlan.syllabus_id == syllabus_id)
    )
    session.execute(
        delete(StudyFlashcard).where(StudyFlashcard.syllabus_id == syllabus_id)
    )
    try:
        delete_syllabus_fts(session, syllabus_id)
    except Exception:
        pass
    session.delete(rec)

    session.flush()
    return True


def get_target_deadlines(session: Session, syllabus_id: str) -> List[TargetDeadline]:
    """Retrieve all target deadlines registered for a syllabus."""
    stmt = select(TargetDeadline).where(TargetDeadline.syllabus_id == syllabus_id)
    return list(session.scalars(stmt).all())


def get_target_deadline(
    session: Session, syllabus_id: str, node_id: str
) -> Optional[TargetDeadline]:
    """Retrieve a target deadline for a specific node in a syllabus."""
    stmt = select(TargetDeadline).where(
        TargetDeadline.syllabus_id == syllabus_id,
        TargetDeadline.node_id == node_id,
    )
    return session.scalars(stmt).first()


def upsert_target_deadline(
    session: Session,
    syllabus_id: str,
    node_id: str,
    node_type: str,
    target_date: date,
) -> TargetDeadline:
    """
    Atomically insert or update a target deadline for a syllabus node.
    Enforces unique constraint on (syllabus_id, node_id) and preserves created_at.
    """
    now = datetime.now(timezone.utc)
    stmt = sqlite_insert(TargetDeadline).values(
        syllabus_id=syllabus_id,
        node_id=node_id,
        node_type=node_type,
        target_date=target_date,
        created_at=now,
        updated_at=now,
    )
    stmt = stmt.on_conflict_do_update(
        index_elements=["syllabus_id", "node_id"],
        set_={
            "target_date": stmt.excluded.target_date,
            "node_type": stmt.excluded.node_type,
            "updated_at": stmt.excluded.updated_at,
        },
    )
    session.execute(stmt)
    session.flush()

    rec = get_target_deadline(session, syllabus_id, node_id)
    assert rec is not None
    return rec


def delete_target_deadline(
    session: Session, syllabus_id: str, node_id: str
) -> bool:
    """Idempotently delete a target deadline for a specific node in a syllabus."""
    stmt = delete(TargetDeadline).where(
        TargetDeadline.syllabus_id == syllabus_id,
        TargetDeadline.node_id == node_id,
    )
    session.execute(stmt)
    session.flush()
    return True


def get_syllabus_review(session: Session, syllabus_id: str) -> ParseReviewResponse:
    """Retrieve draft hierarchy and detected elective groups for student enrollment confirmation."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(rec.hierarchy_json)
    syllabus = HierarchicalSyllabus.model_validate(raw_data)
    warnings = json.loads(rec.warnings_json) if rec.warnings_json else []

    detected_electives: List[Subject] = []
    elective_groups: dict[str, List[Subject]] = {}

    for yr in syllabus.years:
        for sem in yr.semesters:
            for subj in sem.subjects:
                if subj.is_elective or subj.enrollment_status in ("pending", "selected", "excluded"):
                    detected_electives.append(subj)
                    grp = subj.elective_group or f"{sem.title} Electives"
                    if grp not in elective_groups:
                        elective_groups[grp] = []
                    elective_groups[grp].append(subj)

    return ParseReviewResponse(
        syllabus_id=syllabus.id,
        title=syllabus.title,
        detected_electives=detected_electives,
        elective_groups=elective_groups,
        years=syllabus.years,
        requires_enrollment_confirmation=syllabus.requires_enrollment_confirmation,
        extraction_warnings=warnings,
    )


def finalize_syllabus_enrollment(
    session: Session,
    syllabus_id: str,
    enrolled_subject_ids: List[str],
) -> HierarchicalSyllabus:
    """
    Atomically finalize or update elective enrollment for a syllabus.
    - Validates that all submitted subject IDs belong to the syllabus.
    - Mandatory courses remain enrolled.
    - Elective courses matching enrolled_subject_ids become enrolled ('selected').
    - Non-matching elective courses become excluded ('excluded').
    - Completed leaf records are strictly preserved.
    """
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(rec.hierarchy_json)
    syllabus = HierarchicalSyllabus.model_validate(raw_data)

    # Build lookup of all subjects in syllabus
    subject_map: dict[str, Subject] = {}
    for yr in syllabus.years:
        for sem in yr.semesters:
            for subj in sem.subjects:
                subject_map[subj.id] = subj

    # Validate that every submitted ID belongs to this syllabus
    submitted_set = set(enrolled_subject_ids)
    invalid_ids = submitted_set - set(subject_map.keys())
    if invalid_ids:
        raise HierarchyValidationError(
            f"Submitted subject ID(s) do not belong to syllabus '{syllabus_id}': {sorted(invalid_ids)}"
        )

    # Apply enrollment states
    for subj in subject_map.values():
        if subj.is_elective:
            if subj.id in submitted_set:
                subj.is_enrolled = True
                subj.enrollment_status = "selected"
            else:
                subj.is_enrolled = False
                subj.enrollment_status = "excluded"
        else:
            # Mandatory course: cannot be excluded
            subj.is_enrolled = True
            subj.enrollment_status = "mandatory"

    syllabus.requires_enrollment_confirmation = False
    syllabus.updated_at = datetime.now(timezone.utc).isoformat()

    rec.hierarchy_json = syllabus.model_dump_json()
    rec.updated_at = datetime.now(timezone.utc)
    session.flush()

    try:
        rebuild_syllabus_fts_index(session, syllabus_id)
    except Exception:
        pass

    return syllabus


# --- Topic Notes Helpers ---

def get_topic_note(session: Session, syllabus_id: str, leaf_id: str) -> Optional[TopicNote]:
    """Retrieve a topic note for a specific leaf subtopic in a syllabus."""
    stmt = select(TopicNote).where(
        TopicNote.syllabus_id == syllabus_id,
        TopicNote.leaf_id == leaf_id,
    )
    return session.scalars(stmt).first()


def upsert_topic_note(
    session: Session,
    syllabus_id: str,
    leaf_id: str,
    content: str,
) -> TopicNote:
    """
    Atomically insert or update a topic note for a leaf subtopic.
    Preserves created_at while updating content and updated_at.
    """
    now = datetime.now(timezone.utc)
    stmt = sqlite_insert(TopicNote).values(
        syllabus_id=syllabus_id,
        leaf_id=leaf_id,
        content=content,
        created_at=now,
        updated_at=now,
    )
    stmt = stmt.on_conflict_do_update(
        index_elements=["syllabus_id", "leaf_id"],
        set_={
            "content": stmt.excluded.content,
            "updated_at": stmt.excluded.updated_at,
        },
    )
    session.execute(stmt)
    session.flush()

    note = get_topic_note(session, syllabus_id, leaf_id)
    assert note is not None
    try:
        sync_topic_note_fts(session, syllabus_id, leaf_id, content)
    except Exception:
        pass
    return note


def delete_topic_note(session: Session, syllabus_id: str, leaf_id: str) -> bool:
    """Delete a topic note for a specific leaf subtopic in a syllabus. Returns True if deleted, False if not found."""
    existing = get_topic_note(session, syllabus_id, leaf_id)
    if not existing:
        return False
    session.delete(existing)
    session.flush()
    try:
        delete_topic_note_fts(session, syllabus_id, leaf_id)
    except Exception:
        pass
    return True


def get_all_syllabus_notes(session: Session, syllabus_id: str) -> List[TopicNote]:
    """Retrieve all topic notes saved for a syllabus."""
    stmt = select(TopicNote).where(TopicNote.syllabus_id == syllabus_id)
    return list(session.scalars(stmt).all())


# --- Topic Resources Helpers ---

def get_topic_resources(
    session: Session,
    syllabus_id: str,
    node_id: Optional[str] = None,
    node_type: Optional[str] = None,
) -> List[TopicResource]:
    """Retrieve resources for a syllabus, optionally filtered by node_id and/or node_type."""
    stmt = select(TopicResource).where(TopicResource.syllabus_id == syllabus_id)
    if node_id:
        stmt = stmt.where(TopicResource.node_id == node_id)
    if node_type:
        stmt = stmt.where(TopicResource.node_type == node_type)
    stmt = stmt.order_by(TopicResource.created_at.asc())
    return list(session.scalars(stmt).all())


def get_all_syllabus_resources(session: Session, syllabus_id: str) -> List[TopicResource]:
    """Retrieve all resources saved for a syllabus."""
    stmt = select(TopicResource).where(
        TopicResource.syllabus_id == syllabus_id
    ).order_by(TopicResource.created_at.asc())
    return list(session.scalars(stmt).all())


def add_topic_resource(
    session: Session,
    syllabus_id: str,
    node_id: str,
    node_type: str,
    title: str,
    url: str,
    resource_type: str = "link",
) -> TopicResource:
    """Add a new learning resource attached to a subtopic or module."""
    now = datetime.now(timezone.utc)
    res = TopicResource(
        syllabus_id=syllabus_id,
        node_id=node_id,
        node_type=node_type,
        title=title,
        url=url,
        resource_type=resource_type,
        created_at=now,
    )
    session.add(res)
    session.flush()
    return res


def delete_topic_resource(
    session: Session,
    syllabus_id: str,
    resource_id: int,
) -> bool:
    """Delete a learning resource by ID for a syllabus. Returns True if deleted, False if not found."""
    stmt = select(TopicResource).where(
        TopicResource.id == resource_id,
        TopicResource.syllabus_id == syllabus_id,
    )
    res = session.scalars(stmt).first()
    if not res:
        return False
    session.delete(res)
    session.flush()
    return True


def get_subject_academic_plans(
    session: Session, syllabus_id: str
) -> List[SubjectAcademicPlan]:
    """Retrieve all subject academic planning records for a syllabus."""
    stmt = select(SubjectAcademicPlan).where(SubjectAcademicPlan.syllabus_id == syllabus_id)
    return list(session.scalars(stmt).all())


def get_subject_academic_plan(
    session: Session, syllabus_id: str, subject_id: str
) -> Optional[SubjectAcademicPlan]:
    """Retrieve an academic plan record for a specific subject."""
    stmt = select(SubjectAcademicPlan).where(
        SubjectAcademicPlan.syllabus_id == syllabus_id,
        SubjectAcademicPlan.subject_id == subject_id,
    )
    return session.scalars(stmt).first()


def upsert_subject_academic_plan(
    session: Session,
    syllabus_id: str,
    subject_id: str,
    credit_override: Any = None,
    target_grade_points: Optional[float] = None,
    grade_scale: str = "10.0",
) -> SubjectAcademicPlan:
    """Create or update an academic plan record for a subject."""
    if hasattr(credit_override, "credit_override"):
        plan_obj = credit_override
        credit_override = plan_obj.credit_override
        target_grade_points = plan_obj.target_grade_points
        grade_scale = getattr(plan_obj, "grade_scale", None) or grade_scale
    elif isinstance(credit_override, dict):
        plan_dict = credit_override
        credit_override = plan_dict.get("credit_override")
        target_grade_points = plan_dict.get("target_grade_points")
        grade_scale = plan_dict.get("grade_scale", grade_scale)

    now = datetime.now(timezone.utc)
    rec = get_subject_academic_plan(session, syllabus_id, subject_id)
    if rec:
        rec.credit_override = credit_override
        rec.target_grade_points = target_grade_points
        rec.grade_scale = grade_scale
        rec.updated_at = now
    else:
        rec = SubjectAcademicPlan(
            syllabus_id=syllabus_id,
            subject_id=subject_id,
            credit_override=credit_override,
            target_grade_points=target_grade_points,
            grade_scale=grade_scale,
            created_at=now,
            updated_at=now,
        )
        session.add(rec)
    session.flush()
    return rec


# ===========================================================================
# Phase 13 Cycle B: FTS5 Local RAG Indexing & Flashcards Helpers
# ===========================================================================


def ensure_fts_table(session: Session) -> None:
    """Ensure syllabus_retrieval_fts virtual table exists with multi-source schema."""
    try:
        fts_cols = {
            row[1]
            for row in session.execute(text("PRAGMA table_info(syllabus_retrieval_fts)")).fetchall()
        }
        required_cols = {
            "syllabus_id",
            "leaf_id",
            "node_tier",
            "source_type",
            "source_record_id",
            "hierarchy_breadcrumb",
            "title",
            "content",
            "source_page",
        }
        if fts_cols and not required_cols.issubset(fts_cols):
            session.execute(text("DROP TABLE IF EXISTS syllabus_retrieval_fts"))
        session.execute(
            text(
                """
                CREATE VIRTUAL TABLE IF NOT EXISTS syllabus_retrieval_fts USING fts5(
                    syllabus_id UNINDEXED,
                    leaf_id UNINDEXED,
                    node_tier UNINDEXED,
                    source_type UNINDEXED,
                    source_record_id UNINDEXED,
                    hierarchy_breadcrumb,
                    title,
                    content,
                    source_page UNINDEXED,
                    tokenize = 'unicode61'
                )
                """
            )
        )
    except Exception:
        pass


def delete_syllabus_fts(session: Session, syllabus_id: str) -> None:
    """Remove all indexed syllabus excerpts, personal notes, and practice questions for a syllabus from FTS5."""
    ensure_fts_table(session)
    try:
        session.execute(
            text("DELETE FROM syllabus_retrieval_fts WHERE syllabus_id = :syl_id"),
            {"syl_id": syllabus_id},
        )
    except Exception:
        pass


def _build_practice_question_fts_content(question: PracticeQuestion) -> str:
    """Construct verbatim searchable text for a PracticeQuestion FTS entry."""
    parts = [f"Question: {question.question_text.strip()}"]
    if question.answer_notes and question.answer_notes.strip():
        parts.append(f"Rubric / Solution: {question.answer_notes.strip()}")
    if question.source_quote and question.source_quote.strip():
        parts.append(f"Source: {question.source_quote.strip()}")
    return "\n".join(parts)


def _get_enrolled_fts_node_map(syllabus: HierarchicalSyllabus) -> dict[str, dict[str, Any]]:
    """Map enrolled Tier-4 Module and Tier-5 Subtopic IDs to canonical FTS metadata."""
    from backend.app.progress import is_subject_enrolled

    node_meta: dict[str, dict[str, Any]] = {}
    for yr in syllabus.years:
        for sem in yr.semesters:
            for subj in sem.subjects:
                if not is_subject_enrolled(subj):
                    continue
                subj_title = f"{subj.code} - {subj.title}" if getattr(subj, "code", None) else subj.title
                for mod in subj.modules:
                    mod_breadcrumb = f"{subj_title} > {mod.title}"
                    mod_title = f"{mod.module_number}: {mod.title}" if getattr(mod, "module_number", None) else mod.title
                    node_meta[mod.id] = {
                        "tier": 4,
                        "title": mod_title,
                        "breadcrumb": mod_breadcrumb,
                        "subject_id": subj.id,
                    }
                    for top in mod.topics:
                        top_breadcrumb = f"{subj_title} > {mod.title} > {top.title}"
                        node_meta[top.id] = {
                            "tier": 5,
                            "title": top.title,
                            "breadcrumb": top_breadcrumb,
                            "subject_id": subj.id,
                        }
    return node_meta


def rebuild_syllabus_fts_index(session: Session, syllabus_id: str) -> int:
    """
    Deterministically rebuild the FTS5 index for a syllabus from scratch.
    - Purges stale FTS rows for syllabus_id.
    - Indexes enrolled Tier-4 modules and Tier-5 leaves with canonical breadcrumbs and verbatim source_text.
    - Indexes student personal notes and practice questions for enrolled Tier-4/Tier-5 nodes.
    - Excludes unenrolled electives.
    """
    from backend.app.progress import is_subject_enrolled

    ensure_fts_table(session)
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        return 0

    delete_syllabus_fts(session, syllabus_id)

    raw_data = json.loads(rec.hierarchy_json)
    syllabus = HierarchicalSyllabus.model_validate(raw_data)

    node_meta: dict[str, dict[str, Any]] = {}
    total_indexed = 0

    # Index official syllabus Tier-4 modules and Tier-5 subtopics
    for yr in syllabus.years:
        for sem in yr.semesters:
            for subj in sem.subjects:
                # Exclude unenrolled / pending / excluded electives
                if not is_subject_enrolled(subj):
                    continue
                subj_title = f"{subj.code} - {subj.title}" if getattr(subj, "code", None) else subj.title
                for mod in subj.modules:
                    mod_breadcrumb = f"{subj_title} > {mod.title}"
                    mod_title = f"{mod.module_number}: {mod.title}" if getattr(mod, "module_number", None) else mod.title
                    node_meta[mod.id] = {
                        "tier": 4,
                        "title": mod_title,
                        "breadcrumb": mod_breadcrumb,
                        "subject_id": subj.id,
                    }
                    topic_titles = ", ".join(t.title for t in mod.topics if t.title)
                    mod_content = f"{mod_title}. Topics: {topic_titles}" if topic_titles else mod_title
                    try:
                        session.execute(
                            text(
                                """
                                INSERT INTO syllabus_retrieval_fts(
                                    syllabus_id, leaf_id, node_tier, source_type, source_record_id, hierarchy_breadcrumb, title, content, source_page
                                ) VALUES (:syl_id, :leaf_id, '4', 'syllabus_excerpt', :source_record_id, :breadcrumb, :title, :content, '')
                                """
                            ),
                            {
                                "syl_id": syllabus_id,
                                "leaf_id": mod.id,
                                "source_record_id": mod.id,
                                "breadcrumb": mod_breadcrumb,
                                "title": mod_title,
                                "content": mod_content,
                            },
                        )
                        total_indexed += 1
                    except Exception:
                        pass

                    for top in mod.topics:
                        top_breadcrumb = f"{subj_title} > {mod.title} > {top.title}"
                        node_meta[top.id] = {
                            "tier": 5,
                            "title": top.title,
                            "breadcrumb": top_breadcrumb,
                            "subject_id": subj.id,
                        }
                        page_val = str(top.source_page) if getattr(top, "source_page", None) is not None else ""
                        try:
                            session.execute(
                                text(
                                    """
                                    INSERT INTO syllabus_retrieval_fts(
                                        syllabus_id, leaf_id, node_tier, source_type, source_record_id, hierarchy_breadcrumb, title, content, source_page
                                    ) VALUES (:syl_id, :leaf_id, '5', 'syllabus_excerpt', :source_record_id, :breadcrumb, :title, :content, :source_page)
                                    """
                                ),
                                {
                                    "syl_id": syllabus_id,
                                    "leaf_id": top.id,
                                    "source_record_id": top.id,
                                    "breadcrumb": top_breadcrumb,
                                    "title": top.title,
                                    "content": top.source_text or top.title,
                                    "source_page": page_val,
                                },
                            )
                            total_indexed += 1
                        except Exception:
                            pass

    # Index personal notes for enrolled nodes
    notes = get_all_syllabus_notes(session, syllabus_id)
    for note in notes:
        meta = node_meta.get(note.leaf_id)
        if not meta or not note.content.strip():
            continue
        try:
            session.execute(
                text(
                    """
                    INSERT INTO syllabus_retrieval_fts(
                        syllabus_id, leaf_id, node_tier, source_type, source_record_id, hierarchy_breadcrumb, title, content, source_page
                    ) VALUES (:syl_id, :leaf_id, :node_tier, 'student_note', :source_record_id, :breadcrumb, :title, :content, '')
                    """
                ),
                {
                    "syl_id": syllabus_id,
                    "leaf_id": note.leaf_id,
                    "node_tier": str(meta["tier"]),
                    "source_record_id": str(note.id) if note.id is not None else note.leaf_id,
                    "breadcrumb": meta["breadcrumb"],
                    "title": f"Note: {meta['title']}",
                    "content": note.content,
                },
            )
            total_indexed += 1
        except Exception:
            pass

    # Index practice questions for enrolled Tier-4 and Tier-5 nodes
    questions = get_practice_questions(session, syllabus_id)
    for q in questions:
        meta = node_meta.get(q.node_id)
        if not meta or not q.question_text.strip():
            continue
        q_title = f"{q.paper_label or 'Practice Question'}{f' ({q.exam_year})' if q.exam_year else ''}: {meta['title']}"
        try:
            session.execute(
                text(
                    """
                    INSERT INTO syllabus_retrieval_fts(
                        syllabus_id, leaf_id, node_tier, source_type, source_record_id, hierarchy_breadcrumb, title, content, source_page
                    ) VALUES (:syl_id, :leaf_id, :node_tier, 'practice_question', :source_record_id, :breadcrumb, :title, :content, '')
                    """
                ),
                {
                    "syl_id": syllabus_id,
                    "leaf_id": q.node_id,
                    "node_tier": str(meta["tier"]),
                    "source_record_id": q.id,
                    "breadcrumb": meta["breadcrumb"],
                    "title": q_title,
                    "content": _build_practice_question_fts_content(q),
                },
            )
            total_indexed += 1
        except Exception:
            pass

    return total_indexed


def sync_topic_note_fts(
    session: Session,
    syllabus_id: str,
    leaf_id: str,
    content: str,
) -> None:
    """Synchronize an updated or created topic note in FTS5 (only for enrolled nodes)."""
    ensure_fts_table(session)
    try:
        session.execute(
            text(
                "DELETE FROM syllabus_retrieval_fts WHERE syllabus_id = :syl_id AND leaf_id = :leaf_id AND source_type = 'student_note'"
            ),
            {"syl_id": syllabus_id, "leaf_id": leaf_id},
        )
        if content.strip():
            rec = get_syllabus_record(session, syllabus_id)
            if rec:
                raw_data = json.loads(rec.hierarchy_json)
                syllabus = HierarchicalSyllabus.model_validate(raw_data)
                node_meta = _get_enrolled_fts_node_map(syllabus)
                meta = node_meta.get(leaf_id)
                if meta:
                    note_rec = get_topic_note(session, syllabus_id, leaf_id)
                    src_id = str(note_rec.id) if (note_rec and note_rec.id is not None) else leaf_id
                    session.execute(
                        text(
                            """
                            INSERT INTO syllabus_retrieval_fts(
                                syllabus_id, leaf_id, node_tier, source_type, source_record_id, hierarchy_breadcrumb, title, content, source_page
                            ) VALUES (:syl_id, :leaf_id, :node_tier, 'student_note', :source_record_id, :breadcrumb, :title, :content, '')
                            """
                        ),
                        {
                            "syl_id": syllabus_id,
                            "leaf_id": leaf_id,
                            "node_tier": str(meta["tier"]),
                            "source_record_id": src_id,
                            "breadcrumb": meta["breadcrumb"],
                            "title": f"Note: {meta['title']}",
                            "content": content,
                        },
                    )
    except Exception:
        pass


def delete_topic_note_fts(session: Session, syllabus_id: str, leaf_id: str) -> None:
    """Delete a topic note row from FTS5."""
    ensure_fts_table(session)
    try:
        session.execute(
            text(
                "DELETE FROM syllabus_retrieval_fts WHERE syllabus_id = :syl_id AND leaf_id = :leaf_id AND source_type = 'student_note'"
            ),
            {"syl_id": syllabus_id, "leaf_id": leaf_id},
        )
    except Exception:
        pass


def sync_practice_question_fts(
    session: Session,
    syllabus_id: str,
    question: PracticeQuestion,
) -> None:
    """Synchronize an updated or created PracticeQuestion in FTS5 (only for enrolled Tier-4/5 nodes)."""
    ensure_fts_table(session)
    try:
        session.execute(
            text(
                "DELETE FROM syllabus_retrieval_fts WHERE syllabus_id = :syl_id AND source_record_id = :q_id AND source_type = 'practice_question'"
            ),
            {"syl_id": syllabus_id, "q_id": question.id},
        )
        if question.question_text.strip():
            rec = get_syllabus_record(session, syllabus_id)
            if rec:
                raw_data = json.loads(rec.hierarchy_json)
                syllabus = HierarchicalSyllabus.model_validate(raw_data)
                node_meta = _get_enrolled_fts_node_map(syllabus)
                meta = node_meta.get(question.node_id)
                if meta:
                    q_title = f"{question.paper_label or 'Practice Question'}{f' ({question.exam_year})' if question.exam_year else ''}: {meta['title']}"
                    session.execute(
                        text(
                            """
                            INSERT INTO syllabus_retrieval_fts(
                                syllabus_id, leaf_id, node_tier, source_type, source_record_id, hierarchy_breadcrumb, title, content, source_page
                            ) VALUES (:syl_id, :leaf_id, :node_tier, 'practice_question', :source_record_id, :breadcrumb, :title, :content, '')
                            """
                        ),
                        {
                            "syl_id": syllabus_id,
                            "leaf_id": question.node_id,
                            "node_tier": str(meta["tier"]),
                            "source_record_id": question.id,
                            "breadcrumb": meta["breadcrumb"],
                            "title": q_title,
                            "content": _build_practice_question_fts_content(question),
                        },
                    )
    except Exception:
        pass


def delete_practice_question_fts(session: Session, syllabus_id: str, question_id: str) -> None:
    """Delete a PracticeQuestion row from FTS5."""
    ensure_fts_table(session)
    try:
        session.execute(
            text(
                "DELETE FROM syllabus_retrieval_fts WHERE syllabus_id = :syl_id AND source_record_id = :q_id AND source_type = 'practice_question'"
            ),
            {"syl_id": syllabus_id, "q_id": question_id},
        )
    except Exception:
        pass


# --- Study Flashcards Persistence Helpers ---

def get_study_flashcards(
    session: Session,
    syllabus_id: str,
    leaf_id: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[StudyFlashcard]:
    """Retrieve flashcards for a syllabus, optionally filtered by leaf_id."""
    stmt = select(StudyFlashcard).where(StudyFlashcard.syllabus_id == syllabus_id)
    if leaf_id:
        stmt = stmt.where(StudyFlashcard.leaf_id == leaf_id)
    stmt = stmt.order_by(StudyFlashcard.created_at.desc()).offset(offset).limit(limit)
    return list(session.scalars(stmt).all())


def get_study_flashcard(
    session: Session,
    syllabus_id: str,
    card_id: int,
) -> Optional[StudyFlashcard]:
    """Retrieve a single flashcard by syllabus_id and card_id."""
    stmt = select(StudyFlashcard).where(
        StudyFlashcard.syllabus_id == syllabus_id,
        StudyFlashcard.id == card_id,
    )
    return session.scalars(stmt).first()


def create_study_flashcard(
    session: Session,
    card: StudyFlashcard,
) -> StudyFlashcard:
    """Save a new study flashcard."""
    session.add(card)
    session.flush()
    return card


def create_study_flashcards_batch(
    session: Session,
    cards: List[StudyFlashcard],
) -> List[StudyFlashcard]:
    """Save a batch of study flashcards."""
    for c in cards:
        session.add(c)
    session.flush()
    return cards


def delete_study_flashcard(
    session: Session,
    syllabus_id: str,
    card_id: int,
) -> bool:
    """Delete a flashcard by syllabus_id and card_id. Returns True if deleted, False otherwise."""
    card = get_study_flashcard(session, syllabus_id, card_id)
    if not card:
        return False
    session.delete(card)
    session.flush()
    return True


# ===========================================================================
# Phase 14 Cycle A: Calendar Export & Secure Subscribable Feeds Helpers
# ===========================================================================

def get_syllabus_by_feed_token_hash(
    session: Session, token_hash: str
) -> Optional[SyllabusRecord]:
    """Retrieve an active, feed-enabled syllabus record matching a SHA-256 token hash."""
    stmt = select(SyllabusRecord).where(
        SyllabusRecord.calendar_feed_token_hash == token_hash,
        SyllabusRecord.calendar_feed_enabled == True,
    )
    return session.scalars(stmt).first()


def set_syllabus_feed_token(
    session: Session, syllabus_id: str, token_hash: str
) -> SyllabusRecord:
    """Store SHA-256 hash of subscription token, enabling public calendar feed."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    rec.calendar_feed_token_hash = token_hash
    rec.calendar_feed_enabled = True
    rec.calendar_feed_created_at = datetime.now(timezone.utc)
    rec.updated_at = datetime.now(timezone.utc)
    session.flush()
    return rec


def revoke_syllabus_feed_token(
    session: Session, syllabus_id: str
) -> SyllabusRecord:
    """Revoke and disable public calendar feed for a syllabus."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    rec.calendar_feed_enabled = False
    rec.calendar_feed_token_hash = None
    rec.calendar_feed_created_at = None
    rec.updated_at = datetime.now(timezone.utc)
    session.flush()
    return rec


# ===========================================================================
# Phase 15 Cycle B: Revocable Read-Only Shareable Progress Links Helpers
# ===========================================================================

def get_syllabus_by_share_token_hash(
    session: Session, token_hash: str
) -> Optional[SyllabusRecord]:
    """Retrieve an active, share-enabled syllabus record matching a SHA-256 token hash."""
    stmt = select(SyllabusRecord).where(
        SyllabusRecord.share_token_hash == token_hash,
        SyllabusRecord.share_enabled == True,
    )
    return session.scalars(stmt).first()


def set_syllabus_share_token(
    session: Session,
    syllabus_id: str,
    token_hash: str,
    include_resources: bool = False,
) -> SyllabusRecord:
    """Store SHA-256 hash of share token, enabling read-only public progress view."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    rec.share_token_hash = token_hash
    rec.share_enabled = True
    rec.share_include_resources = include_resources
    rec.share_created_at = datetime.now(timezone.utc)
    rec.updated_at = datetime.now(timezone.utc)
    session.flush()
    return rec


def revoke_syllabus_share_token(
    session: Session, syllabus_id: str
) -> SyllabusRecord:
    """Revoke and invalidate read-only share token for a syllabus."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    rec.share_enabled = False
    rec.share_token_hash = None
    rec.share_include_resources = False
    rec.share_created_at = None
    rec.updated_at = datetime.now(timezone.utc)
    session.flush()
    return rec


def get_active_revision_schedules(
    session: Session, syllabus_id: str
) -> List[RevisionSchedule]:
    """Retrieve all non-suspended revision schedules with a valid next_review_date."""
    stmt = (
        select(RevisionSchedule)
        .where(
            RevisionSchedule.syllabus_id == syllabus_id,
            RevisionSchedule.is_suspended == False,
            RevisionSchedule.next_review_date != None,
        )
        .order_by(RevisionSchedule.next_review_date.asc())
    )
    return list(session.scalars(stmt).all())


def record_study_session(
    session: Session,
    syllabus_id: str,
    node_id: str,
    duration_minutes: int,
    mode: str = "pomodoro_25",
    client_session_id: Optional[str] = None,
    completed_at: Optional[datetime] = None,
) -> Tuple[StudySessionEvent, bool]:
    """
    Validate and transactionally record a completed study session event.
    Returns (event, is_created) where is_created is True if newly created,
    or False if an idempotent duplicate was safely returned.
    """
    from backend.app.exceptions import InvalidNodeError, SyllabusNotFoundError
    from backend.app.progress import is_subject_enrolled

    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    syllabus = HierarchicalSyllabus.model_validate_json(rec.hierarchy_json)

    # 1. Validate node existence and find node title snapshot and enrollment
    found_node = False
    node_title: Optional[str] = None
    is_enrolled = False
    is_valid_type = False

    for yr in syllabus.years:
        for sem in yr.semesters:
            for subj in sem.subjects:
                subj_enrolled = is_subject_enrolled(subj)
                for mod in subj.modules:
                    # Check Tier-4 Module
                    if mod.id == node_id:
                        found_node = True
                        is_valid_type = True
                        node_title = mod.title
                        is_enrolled = subj_enrolled
                        break
                    # Check Tier-5 Subtopic
                    for top in mod.topics:
                        if top.id == node_id:
                            found_node = True
                            is_valid_type = True
                            node_title = top.title
                            is_enrolled = subj_enrolled
                            break
                    if found_node:
                        break
                if found_node:
                    break
            if found_node:
                break
        if found_node:
            break

    if not found_node or not is_valid_type or not node_title:
        raise InvalidNodeError(node_id, f"Target node '{node_id}' is not a valid Tier-4 module or Tier-5 subtopic in syllabus '{syllabus_id}'")

    if not is_enrolled:
        raise InvalidNodeError(node_id, f"Target node '{node_id}' belongs to an unenrolled elective course")

    # 2. Validate duration and mode
    if duration_minutes < 1 or duration_minutes > 240:
        raise ValueError(f"duration_minutes must be between 1 and 240, got: {duration_minutes}")

    if mode not in ("pomodoro_25", "deep_50", "custom"):
        raise ValueError(f"mode must be one of 'pomodoro_25', 'deep_50', 'custom', got: {mode}")

    # Validate client_session_id length
    if client_session_id is not None:
        client_session_id = client_session_id.strip()
        if not client_session_id:
            client_session_id = None
        elif len(client_session_id) > 64:
            raise ValueError("client_session_id cannot exceed 64 characters")

    # 3. Handle idempotency check
    if client_session_id:
        existing = session.scalars(
            select(StudySessionEvent).where(
                StudySessionEvent.syllabus_id == syllabus_id,
                StudySessionEvent.client_session_id == client_session_id,
            )
        ).first()

        if existing:
            # Check if payload matches
            if (
                existing.node_id != node_id
                or existing.duration_minutes != duration_minutes
                or existing.mode != mode
            ):
                raise ValueError("Conflicting client_session_id with different payload")
            return existing, False

    # 4. Insert new event
    event_completed_at = completed_at or datetime.now(timezone.utc)
    new_event = StudySessionEvent(
        syllabus_id=syllabus_id,
        node_id=node_id,
        node_title=node_title,
        duration_minutes=duration_minutes,
        mode=mode,
        completed_at=event_completed_at,
        client_session_id=client_session_id,
        created_at=datetime.now(timezone.utc),
    )

    try:
        session.add(new_event)
        session.flush()
        return new_event, True
    except Exception as e:
        session.rollback()
        # If concurrency uniqueness hit:
        if client_session_id:
            existing = session.scalars(
                select(StudySessionEvent).where(
                    StudySessionEvent.syllabus_id == syllabus_id,
                    StudySessionEvent.client_session_id == client_session_id,
                )
            ).first()
            if existing:
                if (
                    existing.node_id != node_id
                    or existing.duration_minutes != duration_minutes
                    or existing.mode != mode
                ):
                    raise ValueError("Conflicting client_session_id with different payload")
                return existing, False
        raise e



def get_all_revision_schedules(
    session: Session, syllabus_id: str
) -> List[RevisionSchedule]:
    """Retrieve all revision schedules for a syllabus (including suspended)."""
    stmt = (
        select(RevisionSchedule)
        .where(RevisionSchedule.syllabus_id == syllabus_id)
        .order_by(RevisionSchedule.leaf_id.asc())
    )
    return list(session.scalars(stmt).all())


# ===========================================================================
# Phase 15 Cycle B: Revocable Read-Only Shareable Progress Link Helpers
# ===========================================================================

def set_syllabus_share_token(
    session: Session,
    syllabus_id: str,
    token_hash: str,
    include_resources: bool = False,
) -> SyllabusRecord:
    """Store SHA-256 hash of share token, enabling read-only public sharing."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    rec.share_token_hash = token_hash
    rec.share_enabled = True
    rec.share_include_resources = include_resources
    rec.share_created_at = datetime.now(timezone.utc)
    rec.updated_at = datetime.now(timezone.utc)
    session.flush()
    return rec


def revoke_syllabus_share_token(
    session: Session,
    syllabus_id: str,
) -> SyllabusRecord:
    """Revoke and invalidate the public share link for a syllabus."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    rec.share_enabled = False
    rec.share_token_hash = None
    rec.share_include_resources = False
    rec.share_created_at = None
    rec.updated_at = datetime.now(timezone.utc)
    session.flush()
    return rec


def get_syllabus_by_share_token_hash(
    session: Session,
    token_hash: str,
) -> Optional[SyllabusRecord]:
    """Retrieve an active, share-enabled syllabus record matching a SHA-256 token hash."""
    stmt = select(SyllabusRecord).where(
        SyllabusRecord.share_token_hash == token_hash,
        SyllabusRecord.share_enabled == True,
    )
    return session.scalars(stmt).first()


# ===========================================================================
# Phase 15 Cycle C: Practice Questions Helpers
# ===========================================================================

def validate_practice_question_node(
    session: Session, syllabus_id: str, node_id: str
) -> Tuple[str, str, str, bool]:
    """
    Validate that node_id belongs to syllabus_id as a Tier-4 Module or Tier-5 Subtopic.
    Returns (node_tier, node_title, subject_id, is_enrolled).
    Raises SyllabusNotFoundError if syllabus not found.
    Raises InvalidNodeError if node_id is invalid or belongs to Tier 1, 2, or 3.
    """
    from backend.app.exceptions import InvalidNodeError, SyllabusNotFoundError
    from backend.app.progress import is_subject_enrolled

    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)

    for yr in syllabus.years:
        if yr.id == node_id:
            raise InvalidNodeError(
                node_id,
                f"Target node '{node_id}' is a Tier-1 Academic Year. Practice questions may only attach to Tier-4 Modules or Tier-5 Subtopics.",
            )
        for sem in yr.semesters:
            if sem.id == node_id:
                raise InvalidNodeError(
                    node_id,
                    f"Target node '{node_id}' is a Tier-2 Semester. Practice questions may only attach to Tier-4 Modules or Tier-5 Subtopics.",
                )
            for subj in sem.subjects:
                if subj.id == node_id:
                    raise InvalidNodeError(
                        node_id,
                        f"Target node '{node_id}' is a Tier-3 Subject. Practice questions may only attach to Tier-4 Modules or Tier-5 Subtopics.",
                    )
                enrolled = is_subject_enrolled(subj)
                for mod in subj.modules:
                    if mod.id == node_id:
                        return "module", mod.title, subj.id, enrolled
                    for top in mod.topics:
                        if top.id == node_id:
                            return "subtopic", top.title, subj.id, enrolled

    raise InvalidNodeError(node_id, f"Target node '{node_id}' is not a valid Tier-4 module or Tier-5 subtopic in syllabus '{syllabus_id}'")


def get_practice_questions(
    session: Session,
    syllabus_id: str,
    node_id: Optional[str] = None,
) -> List[PracticeQuestion]:
    """Retrieve practice questions for a syllabus, optionally filtered by node_id."""
    stmt = select(PracticeQuestion).where(PracticeQuestion.syllabus_id == syllabus_id)
    if node_id:
        stmt = stmt.where(PracticeQuestion.node_id == node_id)
    stmt = stmt.order_by(PracticeQuestion.created_at.desc())
    return list(session.scalars(stmt).all())


def get_practice_question(
    session: Session,
    syllabus_id: str,
    question_id: str,
) -> Optional[PracticeQuestion]:
    """Retrieve a single practice question by ID within a syllabus."""
    stmt = select(PracticeQuestion).where(
        PracticeQuestion.syllabus_id == syllabus_id,
        PracticeQuestion.id == question_id,
    )
    return session.scalars(stmt).first()


def create_practice_question(
    session: Session,
    question: PracticeQuestion,
) -> PracticeQuestion:
    """Persist a new practice question and sync FTS5 index."""
    session.add(question)
    session.flush()
    sync_practice_question_fts(session, question.syllabus_id, question)
    return question


def update_practice_question(
    session: Session,
    question: PracticeQuestion,
    **fields: Any,
) -> PracticeQuestion:
    """Update fields on an existing practice question and sync FTS5 index."""
    for key, value in fields.items():
        if hasattr(question, key):
            setattr(question, key, value)
    question.updated_at = datetime.now(timezone.utc)
    session.flush()
    sync_practice_question_fts(session, question.syllabus_id, question)
    return question


def delete_practice_question(
    session: Session,
    syllabus_id: str,
    question_id: str,
) -> bool:
    """Delete a practice question if found and remove from FTS5 index."""
    question = get_practice_question(session, syllabus_id, question_id)
    if not question:
        return False
    session.delete(question)
    session.flush()
    delete_practice_question_fts(session, syllabus_id, question_id)
    return True


def get_practice_questions_node_counts(
    session: Session,
    syllabus_id: str,
) -> Dict[str, int]:
    """Return map of node_id to number of practice questions attached."""
    from sqlalchemy import func
    stmt = (
        select(PracticeQuestion.node_id, func.count(PracticeQuestion.id))
        .where(PracticeQuestion.syllabus_id == syllabus_id)
        .group_by(PracticeQuestion.node_id)
    )
    rows = session.execute(stmt).all()
    return {str(row[0]): int(row[1]) for row in rows}


def get_exam_readiness_analytics(
    session: Session, syllabus_id: str
) -> Dict[str, Any]:
    """
    Compute question bank readiness aggregated across enrolled subjects and broken down by subject.
    Questions attached to unenrolled electives are excluded from active rollups.
    """
    from backend.app.exceptions import SyllabusNotFoundError
    from backend.app.progress import is_subject_enrolled

    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)

    node_subject_map: Dict[str, Tuple[str, bool]] = {}
    subjects_info: Dict[str, Dict[str, Any]] = {}

    for yr in syllabus.years:
        for sem in yr.semesters:
            for subj in sem.subjects:
                enrolled = is_subject_enrolled(subj)
                subjects_info[subj.id] = {
                    "subject_id": subj.id,
                    "subject_name": subj.title,
                    "is_enrolled": enrolled,
                    "total_questions": 0,
                    "solved_questions": 0,
                    "needs_practice_questions": 0,
                    "unattempted_questions": 0,
                    "readiness_percent": 0.0,
                }
                for mod in subj.modules:
                    node_subject_map[mod.id] = (subj.id, enrolled)
                    for top in mod.topics:
                        node_subject_map[top.id] = (subj.id, enrolled)

    all_questions = session.scalars(
        select(PracticeQuestion).where(PracticeQuestion.syllabus_id == syllabus_id)
    ).all()

    overall_total = 0
    overall_solved = 0
    overall_needs_practice = 0
    overall_unattempted = 0

    for q in all_questions:
        mapping = node_subject_map.get(q.node_id)
        if not mapping:
            continue
        subj_id, enrolled = mapping
        if not enrolled:
            # Exclude unenrolled electives from active readiness rollups
            continue

        subj_stat = subjects_info[subj_id]
        subj_stat["total_questions"] += 1
        overall_total += 1

        if q.readiness_status == "solved":
            subj_stat["solved_questions"] += 1
            overall_solved += 1
        elif q.readiness_status == "needs_practice":
            subj_stat["needs_practice_questions"] += 1
            overall_needs_practice += 1
        else:
            subj_stat["unattempted_questions"] += 1
            overall_unattempted += 1

    for subj_id, s in subjects_info.items():
        t = s["total_questions"]
        sol = s["solved_questions"]
        s["readiness_percent"] = round((sol / t) * 100.0, 1) if t > 0 else 0.0

    overall_pct = round((overall_solved / overall_total) * 100.0, 1) if overall_total > 0 else 0.0

    return {
        "overall": {
            "total": overall_total,
            "solved": overall_solved,
            "needs_practice": overall_needs_practice,
            "unattempted": overall_unattempted,
            "readiness_percent": overall_pct,
        },
        "by_subject": [
            s for s in subjects_info.values() if s["is_enrolled"]
        ],
    }


# =========================================================================
# Phase 17 — Cycle A: Mock Exam Database Operations
# =========================================================================


def compute_mock_exam_payload_hash(
    session_id: str,
    results: List[Dict[str, Any]],
    time_limit_minutes: int,
    duration_seconds: int,
) -> str:
    """Compute deterministic SHA-256 fingerprint of canonical exam submission."""
    import hashlib
    normalized_results = sorted(
        [
            {
                "question_id": r["question_id"],
                "grade": r["grade"],
                "user_answer": (r.get("user_answer") or "").strip(),
            }
            for r in results
        ],
        key=lambda x: x["question_id"],
    )
    payload_str = json.dumps(
        {
            "session_id": session_id,
            "time_limit_minutes": time_limit_minutes,
            "duration_seconds": duration_seconds,
            "results": normalized_results,
        },
        sort_keys=True,
    )
    return hashlib.sha256(payload_str.encode("utf-8")).hexdigest()


def get_eligible_exam_questions(
    session: Session,
    syllabus_id: str,
    node_id: str,
    question_filter: str = "all",
    question_count: Optional[int] = None,
) -> Tuple[List[PracticeQuestion], str, str]:
    """
    Validate node and fetch eligible questions for an exam.
    Returns (questions, node_title, node_tier).
    """
    node_tier, node_title, subject_id, is_enrolled = validate_practice_question_node(
        session, syllabus_id, node_id
    )
    if not is_enrolled:
        raise InvalidNodeError(
            node_id,
            f"Node '{node_id}' belongs to an unenrolled elective course.",
        )

    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)

    eligible_nodes = [node_id]
    if node_tier == "module":
        for yr in syllabus.years:
            for sem in yr.semesters:
                for subj in sem.subjects:
                    for mod in subj.modules:
                        if mod.id == node_id:
                            eligible_nodes.extend([top.id for top in mod.topics])
                            break

    stmt = select(PracticeQuestion).where(
        PracticeQuestion.syllabus_id == syllabus_id,
        PracticeQuestion.node_id.in_(eligible_nodes),
    )

    if question_filter == "unattempted_and_needs_practice":
        stmt = stmt.where(
            PracticeQuestion.readiness_status.in_(["unattempted", "needs_practice"])
        )

    # Deterministic ordering
    stmt = stmt.order_by(PracticeQuestion.created_at.asc(), PracticeQuestion.id.asc())

    if question_count is not None and question_count > 0:
        stmt = stmt.limit(question_count)

    questions = list(session.scalars(stmt).all())
    return questions, node_title, node_tier


def create_mock_exam_session(
    session: Session,
    syllabus_id: str,
    node_id: str,
    question_filter: str = "all",
    question_count: Optional[int] = None,
    time_limit_minutes: int = 15,
) -> Tuple[MockExamSession, List[PracticeQuestion]]:
    """Persist an authoritative exam session with stable question ordering and expiration timestamp."""
    questions, node_title, _ = get_eligible_exam_questions(
        session, syllabus_id, node_id, question_filter, question_count
    )
    if not questions:
        raise ValueError("Question bank is empty for the requested scope and filter.")

    q_ids = [q.id for q in questions]
    started_at = datetime.now(timezone.utc)
    expires_at = started_at + timedelta(minutes=time_limit_minutes)

    exam_session = MockExamSession(
        id=f"mes_{uuid4().hex[:12]}",
        syllabus_id=syllabus_id,
        node_id=node_id,
        node_title=node_title,
        question_ids_json=json.dumps(q_ids),
        question_order_json=json.dumps(q_ids),
        saved_answers_json=json.dumps({}),
        time_limit_minutes=time_limit_minutes,
        started_at=started_at,
        expires_at=expires_at,
        status="active",
        created_at=started_at,
        updated_at=started_at,
    )
    session.add(exam_session)
    session.flush()
    return exam_session, questions


def get_mock_exam_session(
    session: Session,
    syllabus_id: str,
    session_id: str,
) -> Optional[MockExamSession]:
    """Retrieve an exam session by syllabus and session ID."""
    stmt = select(MockExamSession).where(
        MockExamSession.syllabus_id == syllabus_id,
        MockExamSession.id == session_id,
    )
    return session.scalars(stmt).first()


def save_mock_exam_answer(
    session: Session,
    syllabus_id: str,
    session_id: str,
    question_id: str,
    user_answer: str,
) -> MockExamSession:
    """Save user answer draft for a question in an active exam session."""
    exam_session = get_mock_exam_session(session, syllabus_id, session_id)
    if not exam_session:
        raise ValueError(f"Mock exam session '{session_id}' not found.")

    now = datetime.now(timezone.utc)
    exp = exam_session.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)

    if exam_session.status != "active" or now > exp:
        if exam_session.status == "active":
            exam_session.status = "expired"
            session.flush()
        raise ValueError("Exam session has expired or is not active; answer modifications are closed.")

    q_ids = json.loads(exam_session.question_ids_json)
    if question_id not in q_ids:
        raise ValueError(f"Question '{question_id}' does not belong to session '{session_id}'.")

    answers = json.loads(exam_session.saved_answers_json or "{}")
    answers[question_id] = user_answer
    exam_session.saved_answers_json = json.dumps(answers)
    exam_session.updated_at = now
    session.flush()
    return exam_session


def finish_mock_exam_session(
    session: Session,
    syllabus_id: str,
    session_id: str,
) -> Tuple[MockExamSession, List[PracticeQuestion]]:
    """Transition active exam session to grading or expired, returning questions with solution notes."""
    exam_session = get_mock_exam_session(session, syllabus_id, session_id)
    if not exam_session:
        raise ValueError(f"Mock exam session '{session_id}' not found.")

    now = datetime.now(timezone.utc)
    exp = exam_session.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)

    if exam_session.status == "active":
        if now > exp:
            exam_session.status = "expired"
        else:
            exam_session.status = "grading"
        exam_session.updated_at = now
        session.flush()

    q_ids = json.loads(exam_session.question_ids_json)
    stmt = select(PracticeQuestion).where(
        PracticeQuestion.syllabus_id == syllabus_id,
        PracticeQuestion.id.in_(q_ids),
    )
    questions_by_id = {q.id: q for q in session.scalars(stmt).all()}
    ordered_questions = [questions_by_id[qid] for qid in q_ids if qid in questions_by_id]
    return exam_session, ordered_questions


def submit_mock_exam_attempt(
    session: Session,
    syllabus_id: str,
    session_id: str,
    results: List[Dict[str, Any]],
    time_limit_minutes: int,
    duration_seconds: int,
    client_attempt_id: Optional[str] = None,
) -> Tuple[MockExamAttempt, Dict[str, Any], str, bool]:
    """
    Transactionally submit and grade a mock exam attempt.
    Returns (attempt, readiness_summary, session_status, is_idempotent_duplicate).
    """
    from backend.app.exceptions import SyllabusNotFoundError, InvalidNodeError

    # 1. Validate syllabus
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    # 2. Validate session
    exam_session = get_mock_exam_session(session, syllabus_id, session_id)
    if not exam_session:
        raise ValueError(f"Mock exam session '{session_id}' not found.")

    # 3. Validate node and enrollment
    node_tier, node_title, subject_id, is_enrolled = validate_practice_question_node(
        session, syllabus_id, exam_session.node_id
    )
    if not is_enrolled:
        raise InvalidNodeError(
            exam_session.node_id,
            f"Node '{exam_session.node_id}' belongs to an unenrolled elective course.",
        )

    # 4. Clean client_attempt_id
    if client_attempt_id is not None:
        client_attempt_id = client_attempt_id.strip()
        if not client_attempt_id:
            client_attempt_id = None
        elif len(client_attempt_id) > 64:
            raise ValueError("client_attempt_id cannot exceed 64 characters")

    # 5. Validate questions and results
    session_q_ids = set(json.loads(exam_session.question_ids_json))
    if not results:
        raise ValueError("Exam submission results cannot be empty.")

    submitted_q_ids = [r["question_id"] for r in results]
    if len(submitted_q_ids) != len(set(submitted_q_ids)):
        raise ValueError("Duplicate question IDs submitted in exam results.")

    for r in results:
        if r["question_id"] not in session_q_ids:
            raise ValueError(f"Question '{r['question_id']}' is not part of exam session '{session_id}'.")
        if r["grade"] not in ("correct", "partial", "incorrect"):
            raise ValueError(f"Invalid grade '{r['grade']}' for question '{r['question_id']}'.")

    # Compute payload hash
    payload_hash = compute_mock_exam_payload_hash(
        session_id=session_id,
        results=results,
        time_limit_minutes=time_limit_minutes,
        duration_seconds=duration_seconds,
    )

    # 6. Check Idempotency
    if client_attempt_id:
        existing = session.scalars(
            select(MockExamAttempt).where(
                MockExamAttempt.syllabus_id == syllabus_id,
                MockExamAttempt.client_attempt_id == client_attempt_id,
            )
        ).first()

        if existing:
            if existing.payload_hash != payload_hash:
                raise ValueError("Conflicting client_attempt_id with different payload")
            summary = get_exam_readiness_analytics(session, syllabus_id)["overall"]
            return existing, summary, exam_session.status, True

    # 7. Calculate score and marks
    correct_count = sum(1 for r in results if r["grade"] == "correct")
    partial_count = sum(1 for r in results if r["grade"] == "partial")
    incorrect_count = sum(1 for r in results if r["grade"] == "incorrect")
    total_questions = len(results)

    score_percent = round(((correct_count + 0.5 * partial_count) / total_questions) * 100.0, 2)

    # Calculate marks if questions support them
    stmt_q = select(PracticeQuestion).where(
        PracticeQuestion.syllabus_id == syllabus_id,
        PracticeQuestion.id.in_(submitted_q_ids),
    )
    db_questions = {q.id: q for q in session.scalars(stmt_q).all()}

    has_marks = all(q.marks is not None and q.marks > 0 for q in db_questions.values()) and len(db_questions) == total_questions
    if has_marks:
        total_marks = sum(db_questions[r["question_id"]].marks for r in results)
        earned_marks = 0.0
        for r in results:
            qm = db_questions[r["question_id"]].marks
            if r["grade"] == "correct":
                earned_marks += qm
            elif r["grade"] == "partial":
                earned_marks += qm * 0.5
        total_marks = round(total_marks, 2)
        earned_marks = round(earned_marks, 2)
    else:
        total_marks = None
        earned_marks = None

    # 8. Create Attempt
    completed_at = datetime.now(timezone.utc)
    attempt = MockExamAttempt(
        id=f"exam_{uuid4().hex[:12]}",
        syllabus_id=syllabus_id,
        node_id=exam_session.node_id,
        node_title=exam_session.node_title,
        total_questions=total_questions,
        correct_count=correct_count,
        partial_count=partial_count,
        incorrect_count=incorrect_count,
        score_percent=score_percent,
        total_marks=total_marks,
        earned_marks=earned_marks,
        duration_seconds=max(0, duration_seconds),
        time_limit_minutes=time_limit_minutes,
        client_attempt_id=client_attempt_id,
        payload_hash=payload_hash,
        completed_at=completed_at,
    )
    session.add(attempt)

    # 9. Update readiness statuses
    for r in results:
        q = db_questions.get(r["question_id"])
        if q:
            if r["grade"] == "correct":
                q.readiness_status = "solved"
            else:
                q.readiness_status = "needs_practice"
            q.updated_at = completed_at

    # 10. Update session status
    exam_session.status = "submitted"
    exam_session.client_attempt_id = client_attempt_id
    exam_session.updated_at = completed_at

    try:
        session.flush()
    except Exception as e:
        session.rollback()
        if client_attempt_id:
            existing = session.scalars(
                select(MockExamAttempt).where(
                    MockExamAttempt.syllabus_id == syllabus_id,
                    MockExamAttempt.client_attempt_id == client_attempt_id,
                )
            ).first()
            if existing:
                if existing.payload_hash != payload_hash:
                    raise ValueError("Conflicting client_attempt_id with different payload")
                summary = get_exam_readiness_analytics(session, syllabus_id)["overall"]
                return existing, summary, exam_session.status, True
        raise e

    # 11. Calculate updated readiness summary
    readiness_summary = get_exam_readiness_analytics(session, syllabus_id)["overall"]

    return attempt, readiness_summary, exam_session.status, False


def get_mock_exam_history(
    session: Session,
    syllabus_id: str,
    node_id: Optional[str] = None,
    limit: int = 20,
) -> List[MockExamAttempt]:
    """Retrieve recent mock exam attempts for a syllabus, newest first."""
    stmt = select(MockExamAttempt).where(MockExamAttempt.syllabus_id == syllabus_id)
    if node_id:
        stmt = stmt.where(MockExamAttempt.node_id == node_id)
    stmt = stmt.order_by(MockExamAttempt.completed_at.desc()).limit(min(max(1, limit), 100))
    return list(session.scalars(stmt).all())


# =========================================================================
# Phase 19 Cycle A: Remediation Plan Persistence Helpers
# =========================================================================

def save_remediation_plan(
    session: Session,
    syllabus_id: str,
    daily_minutes_budget: int,
    generation_mode: str,
    coach_summary: str,
    plan_json: str,
    user_id: Optional[str] = None,
    plan_id: Optional[str] = None,
) -> RemediationPlanRecord:
    """Save or update a 7-day remediation plan record transactionally."""
    eff_user_id = get_effective_user_id(user_id)
    now = datetime.now(timezone.utc)
    plan_rec = RemediationPlanRecord(
        id=plan_id or f"rem_{uuid4().hex[:12]}",
        syllabus_id=syllabus_id,
        user_id=eff_user_id,
        daily_minutes_budget=daily_minutes_budget,
        generation_mode=generation_mode,
        coach_summary=coach_summary,
        plan_json=plan_json,
        created_at=now,
        updated_at=now,
    )
    session.add(plan_rec)
    session.flush()
    return plan_rec


def get_remediation_plan(
    session: Session,
    syllabus_id: str,
    plan_id: str,
    user_id: Optional[str] = None,
) -> Optional[RemediationPlanRecord]:
    """Retrieve a remediation plan by syllabus_id and plan_id with user isolation."""
    eff_user_id = get_effective_user_id(user_id)
    stmt = select(RemediationPlanRecord).where(
        RemediationPlanRecord.syllabus_id == syllabus_id,
        RemediationPlanRecord.id == plan_id,
    )
    if eff_user_id is not None:
        stmt = stmt.where(RemediationPlanRecord.user_id == eff_user_id)
    else:
        stmt = stmt.where(RemediationPlanRecord.user_id.is_(None))
    return session.scalars(stmt).first()


def get_latest_remediation_plan(
    session: Session,
    syllabus_id: str,
    user_id: Optional[str] = None,
) -> Optional[RemediationPlanRecord]:
    """Retrieve the most recent remediation plan for a syllabus with user isolation."""
    eff_user_id = get_effective_user_id(user_id)
    stmt = select(RemediationPlanRecord).where(
        RemediationPlanRecord.syllabus_id == syllabus_id
    )
    if eff_user_id is not None:
        stmt = stmt.where(RemediationPlanRecord.user_id == eff_user_id)
    else:
        stmt = stmt.where(RemediationPlanRecord.user_id.is_(None))
    stmt = stmt.order_by(RemediationPlanRecord.created_at.desc())
    return session.scalars(stmt).first()


def toggle_remediation_task(
    session: Session,
    syllabus_id: str,
    plan_id: str,
    task_id: str,
    completed: bool,
    user_id: Optional[str] = None,
) -> RemediationPlanRecord:
    """
    Atomically toggle a remediation task's completed state within a plan.
    Recalculates completed_tasks on the day and updates updated_at.
    Raises ValueError if plan or task is not found.
    Leaf completion is strictly NOT modified.
    """
    plan = get_remediation_plan(session, syllabus_id, plan_id, user_id=user_id)
    if not plan:
        raise ValueError(f"Remediation plan '{plan_id}' not found for syllabus '{syllabus_id}'.")

    days_data = json.loads(plan.plan_json or "[]")
    task_found = False

    for day in days_data:
        tasks = day.get("tasks", [])
        for task in tasks:
            if task.get("task_id") == task_id:
                task["completed"] = completed
                task_found = True
        # Recalculate day completed_tasks and total_tasks
        day["completed_tasks"] = sum(1 for t in tasks if t.get("completed", False))
        day["total_tasks"] = len(tasks)

    if not task_found:
        raise ValueError(f"Task '{task_id}' not found in remediation plan '{plan_id}'.")

    plan.plan_json = json.dumps(days_data)
    plan.updated_at = datetime.now(timezone.utc)
    session.flush()
    return plan
