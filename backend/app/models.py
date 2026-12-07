"""SQLAlchemy / SQLModel persistence models for SQLite storage."""

from datetime import date, datetime, timezone
from typing import Optional
from uuid import uuid4
from sqlalchemy import Column, String, Text, DateTime, ForeignKey, Integer, Boolean, UniqueConstraint, CheckConstraint, Index, text
from sqlalchemy.orm import DeclarativeBase, relationship, Mapped, mapped_column
from sqlmodel import SQLModel, Field as DBField, Relationship

class Base(DeclarativeBase):
    metadata = SQLModel.metadata


class TargetDeadline(SQLModel, table=True):
    """Tracks target completion/exam deadlines for subjects and semesters."""
    __tablename__ = "target_deadlines"
    __table_args__ = (
        UniqueConstraint("syllabus_id", "node_id", name="uq_target_deadlines_syllabus_node"),
        CheckConstraint("node_type IN ('subject', 'semester')", name="ck_target_deadlines_node_type"),
    )

    id: Optional[int] = DBField(
        default=None,
        primary_key=True,
    )

    syllabus_id: str = DBField(
        index=True,
        foreign_key="syllabi.id",
        ondelete="CASCADE",
    )

    node_id: str = DBField(
        index=True,
    )

    node_type: str = DBField(
        description="subject or semester",
    )

    target_date: date

    created_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
    )

    updated_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
    )


class TopicNote(SQLModel, table=True):
    """Topic-specific Markdown study notes for Tier-5 subtopics."""
    __tablename__ = "topic_notes"
    __table_args__ = (
        UniqueConstraint("syllabus_id", "leaf_id", name="uq_topic_notes_syllabus_leaf"),
    )

    id: Optional[int] = DBField(
        default=None,
        primary_key=True,
    )

    syllabus_id: str = DBField(
        index=True,
        foreign_key="syllabi.id",
        ondelete="CASCADE",
    )

    leaf_id: str = DBField(
        index=True,
    )

    content: str = DBField(
        default="",
    )

    created_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
    )

    updated_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
    )


class TopicResource(SQLModel, table=True):
    """Learning resources and bookmarks attached to Subtopics (Tier 5) or Modules (Tier 4)."""
    __tablename__ = "topic_resources"
    __table_args__ = (
        Index("ix_topic_resources_syllabus_node", "syllabus_id", "node_id"),
        CheckConstraint("node_type IN ('subtopic', 'module')", name="ck_topic_resources_node_type"),
        CheckConstraint("resource_type IN ('youtube', 'documentation', 'slides', 'github', 'link')", name="ck_topic_resources_resource_type"),
    )

    id: Optional[int] = DBField(
        default=None,
        primary_key=True,
    )

    syllabus_id: str = DBField(
        index=True,
        foreign_key="syllabi.id",
        ondelete="CASCADE",
    )

    node_id: str = DBField(
        index=True,
    )

    node_type: str = DBField(
        description="subtopic or module",
    )

    title: str = DBField(
        max_length=200,
    )

    url: str = DBField(
        max_length=2048,
    )

    resource_type: str = DBField(
        default="link",
    )

    created_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
    )


class CompletionEvent(SQLModel, table=True):
    """Immutable audit log of topic completion state transitions."""
    __tablename__ = "completion_events"
    __table_args__ = (
        Index("ix_completion_events_syllabus_recorded", "syllabus_id", "recorded_at"),
        Index("ix_completion_events_syllabus_leaf_recorded", "syllabus_id", "leaf_id", "recorded_at"),
        CheckConstraint("action IN ('completed', 'uncompleted')", name="ck_completion_events_action"),
    )

    id: Optional[int] = DBField(
        default=None,
        primary_key=True,
    )

    syllabus_id: str = DBField(
        index=True,
        foreign_key="syllabi.id",
        ondelete="CASCADE",
    )

    leaf_id: str = DBField(
        index=True,
    )

    action: str = DBField(
        description="completed or uncompleted",
    )

    recorded_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
        index=True,
    )

    idempotency_key: Optional[str] = DBField(
        default=None,
        index=True,
    )

    event_source: str = DBField(
        default="user_toggle",
        description="user_toggle, bulk_toggle, sync_replay, etc.",
    )


class RevisionSchedule(SQLModel, table=True):
    """Spaced-repetition revision state for individual Tier-5 subtopic leaves."""
    __tablename__ = "revision_schedules"
    __table_args__ = (
        UniqueConstraint("syllabus_id", "leaf_id", name="uq_revision_schedules_syllabus_leaf"),
        Index("ix_revision_schedules_syllabus_due", "syllabus_id", "is_suspended", "next_review_date"),
        CheckConstraint("ease_factor >= 1.3", name="ck_revision_schedules_ease_factor"),
        CheckConstraint("interval_days >= 1", name="ck_revision_schedules_interval_days"),
        CheckConstraint("repetition_count >= 0", name="ck_revision_schedules_repetition_count"),
    )

    id: Optional[int] = DBField(
        default=None,
        primary_key=True,
    )

    syllabus_id: str = DBField(
        index=True,
        foreign_key="syllabi.id",
        ondelete="CASCADE",
    )

    leaf_id: str = DBField(
        index=True,
    )

    algorithm_version: str = DBField(
        default="sm2-v1",
        description="Versioned algorithm tag",
    )

    repetition_count: int = DBField(
        default=0,
        description="Consecutive successful recall reviews",
    )

    ease_factor: float = DBField(
        default=2.5,
        description="SM-2 ease factor, minimum 1.3",
    )

    interval_days: int = DBField(
        default=1,
        description="Interval in days until next review",
    )

    next_review_date: date = DBField(
        index=True,
        description="Calendar date of scheduled review",
    )

    last_reviewed_at: Optional[datetime] = DBField(
        default=None,
        description="Timestamp of most recent review submission",
    )

    last_quality: Optional[int] = DBField(
        default=None,
        description="Most recent rating 1-4",
    )

    is_suspended: bool = DBField(
        default=False,
        index=True,
        description="True if topic was uncompleted or explicitly paused",
    )

    created_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
    )

    updated_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
    )


class RevisionEvent(SQLModel, table=True):
    """Immutable history of spaced-repetition review ratings and schedule transitions."""
    __tablename__ = "revision_events"
    __table_args__ = (
        Index("ix_revision_events_syllabus_reviewed", "syllabus_id", "reviewed_at"),
        Index("ix_revision_events_syllabus_leaf_reviewed", "syllabus_id", "leaf_id", "reviewed_at"),
        CheckConstraint("quality >= 1 AND quality <= 4", name="ck_revision_events_quality"),
    )

    id: Optional[int] = DBField(
        default=None,
        primary_key=True,
    )

    syllabus_id: str = DBField(
        index=True,
        foreign_key="syllabi.id",
        ondelete="CASCADE",
    )

    leaf_id: str = DBField(
        index=True,
    )

    quality: int = DBField(
        description="Rating from 1 (Again) to 4 (Easy)",
    )

    interval_before: int = DBField(
        description="Interval in days before review",
    )

    interval_after: int = DBField(
        description="Interval in days after review",
    )

    ease_factor_before: float = DBField(
        description="Ease factor before review",
    )

    ease_factor_after: float = DBField(
        description="Ease factor after review",
    )

    algorithm_version: str = DBField(
        default="sm2-v1",
    )

    reviewed_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
        index=True,
    )

    idempotency_key: Optional[str] = DBField(
        default=None,
        index=True,
    )


class SubjectAcademicPlan(SQLModel, table=True):
    """Subject-level academic planning: credit overrides and target grade points."""
    __tablename__ = "subject_academic_plans"
    __table_args__ = (
        UniqueConstraint("syllabus_id", "subject_id", name="uq_subject_academic_plans_syllabus_subject"),
        Index("ix_subject_academic_plans_syllabus_subject", "syllabus_id", "subject_id"),
        CheckConstraint("grade_scale IN ('10.0', '4.0')", name="ck_subject_academic_plans_grade_scale"),
    )

    id: Optional[int] = DBField(
        default=None,
        primary_key=True,
    )

    syllabus_id: str = DBField(
        index=True,
        foreign_key="syllabi.id",
        ondelete="CASCADE",
    )

    subject_id: str = DBField(
        index=True,
    )

    credit_override: Optional[float] = DBField(
        default=None,
    )

    target_grade_points: Optional[float] = DBField(
        default=None,
    )

    grade_scale: str = DBField(
        default="10.0",
        description="10.0 or 4.0",
    )

    created_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
    )

    updated_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
    )


class StudyFlashcard(SQLModel, table=True):
    """Grounded active-recall flashcard generated from official syllabus or personal notes."""
    __tablename__ = "study_flashcards"
    __table_args__ = (
        Index("ix_study_flashcards_syllabus_leaf", "syllabus_id", "leaf_id"),
        CheckConstraint("source_type IN ('official_syllabus', 'personal_note')", name="ck_study_flashcards_source_type"),
        CheckConstraint("created_by IN ('ai_grounded', 'deterministic_fallback', 'manual')", name="ck_study_flashcards_created_by"),
    )

    id: Optional[int] = DBField(
        default=None,
        primary_key=True,
    )

    syllabus_id: str = DBField(
        index=True,
        foreign_key="syllabi.id",
        ondelete="CASCADE",
    )

    leaf_id: str = DBField(
        index=True,
    )

    front_question: str = DBField(
        nullable=False,
    )

    back_answer: str = DBField(
        nullable=False,
    )

    citation_label: str = DBField(
        default="Syllabus Excerpt",
        nullable=False,
    )

    source_quote: str = DBField(
        nullable=False,
    )

    source_type: str = DBField(
        default="official_syllabus",
        description="official_syllabus or personal_note",
    )

    source_page: Optional[int] = DBField(
        default=None,
        nullable=True,
    )

    created_by: str = DBField(
        default="ai_grounded",
        description="ai_grounded, deterministic_fallback, or manual",
    )

    fingerprint: Optional[str] = DBField(
        default=None,
        index=True,
    )

    created_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
    )

    updated_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
    )


class StudySessionEvent(SQLModel, table=True):
    """Immutable study session event record representing completed focus sessions."""
    __tablename__ = "study_session_events"
    __table_args__ = (
        CheckConstraint("duration_minutes >= 1 AND duration_minutes <= 240", name="ck_study_session_duration"),
        CheckConstraint("mode IN ('pomodoro_25', 'deep_50', 'custom')", name="ck_study_session_mode"),
        Index("ix_study_session_syllabus_node", "syllabus_id", "node_id"),
        Index("ix_study_session_syllabus_completed", "syllabus_id", "completed_at"),
        Index(
            "uq_study_session_syllabus_client_session_id",
            "syllabus_id",
            "client_session_id",
            unique=True,
            sqlite_where=Column("client_session_id").is_not(None),
        ),
    )

    id: Optional[int] = DBField(
        default=None,
        primary_key=True,
    )

    syllabus_id: str = DBField(
        index=True,
        foreign_key="syllabi.id",
        ondelete="CASCADE",
        nullable=False,
    )

    node_id: str = DBField(
        index=True,
        nullable=False,
    )

    node_title: str = DBField(
        nullable=False,
    )

    duration_minutes: int = DBField(
        nullable=False,
        description="Duration in minutes (1 - 240)",
    )

    mode: str = DBField(
        default="pomodoro_25",
        nullable=False,
        description="pomodoro_25, deep_50, or custom",
    )

    completed_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
        index=True,
        nullable=False,
    )

    client_session_id: Optional[str] = DBField(
        default=None,
        max_length=64,
        nullable=True,
        index=True,
    )

    created_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class PracticeQuestion(SQLModel, table=True):
    """Past-paper or practice question mapped to a Tier-4 Module or Tier-5 Subtopic Leaf."""
    __tablename__ = "practice_questions"
    __table_args__ = (
        Index("ix_practice_questions_syllabus_node", "syllabus_id", "node_id"),
        Index("ix_practice_questions_syllabus_readiness", "syllabus_id", "readiness_status"),
        CheckConstraint("readiness_status IN ('unattempted', 'needs_practice', 'solved')", name="ck_practice_questions_readiness_status"),
        CheckConstraint("difficulty IN ('easy', 'medium', 'hard')", name="ck_practice_questions_difficulty"),
        CheckConstraint("marks IS NULL OR (marks > 0 AND marks <= 500)", name="ck_practice_questions_marks"),
        CheckConstraint("exam_year IS NULL OR (exam_year >= 1990 AND exam_year <= 2100)", name="ck_practice_questions_exam_year"),
    )

    id: str = DBField(
        default_factory=lambda: f"pq_{uuid4().hex[:12]}",
        primary_key=True,
    )

    syllabus_id: str = DBField(
        index=True,
        foreign_key="syllabi.id",
        ondelete="CASCADE",
        nullable=False,
    )

    node_id: str = DBField(
        index=True,
        nullable=False,
    )

    question_text: str = DBField(
        nullable=False,
    )

    answer_notes: Optional[str] = DBField(
        default=None,
        nullable=True,
    )

    exam_year: Optional[int] = DBField(
        default=None,
        nullable=True,
    )

    paper_label: Optional[str] = DBField(
        default=None,
        nullable=True,
        max_length=80,
    )

    difficulty: str = DBField(
        default="medium",
        nullable=False,
    )

    marks: Optional[float] = DBField(
        default=None,
        nullable=True,
    )

    readiness_status: str = DBField(
        default="unattempted",
        nullable=False,
        index=True,
    )

    source_quote: Optional[str] = DBField(
        default=None,
        nullable=True,
    )

    created_by: Optional[str] = DBField(
        default="manual",
        nullable=True,
        description="manual, llm, or deterministic_fallback",
    )

    created_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    updated_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class MockExamAttempt(SQLModel, table=True):
    """Immutable record of a completed or expired mock exam attempt."""
    __tablename__ = "mock_exam_attempts"
    __table_args__ = (
        Index("ix_mock_exam_attempts_syllabus_node", "syllabus_id", "node_id"),
        Index("ix_mock_exam_attempts_syllabus_completed", "syllabus_id", "completed_at"),
        Index(
            "uq_mock_exam_attempts_syllabus_client_attempt_id",
            "syllabus_id",
            "client_attempt_id",
            unique=True,
            sqlite_where=Column("client_attempt_id").is_not(None),
        ),
        CheckConstraint("total_questions >= 1", name="ck_mock_exam_attempts_total_questions"),
        CheckConstraint("correct_count >= 0", name="ck_mock_exam_attempts_correct_count"),
        CheckConstraint("partial_count >= 0", name="ck_mock_exam_attempts_partial_count"),
        CheckConstraint("incorrect_count >= 0", name="ck_mock_exam_attempts_incorrect_count"),
        CheckConstraint("score_percent >= 0.0 AND score_percent <= 100.0", name="ck_mock_exam_attempts_score_percent"),
        CheckConstraint("time_limit_minutes >= 1 AND time_limit_minutes <= 240", name="ck_mock_exam_attempts_time_limit"),
        CheckConstraint("duration_seconds >= 0", name="ck_mock_exam_attempts_duration_seconds"),
    )

    id: str = DBField(
        default_factory=lambda: f"exam_{uuid4().hex[:12]}",
        primary_key=True,
    )

    syllabus_id: str = DBField(
        index=True,
        foreign_key="syllabi.id",
        ondelete="CASCADE",
        nullable=False,
    )

    node_id: str = DBField(
        index=True,
        nullable=False,
    )

    node_title: str = DBField(
        nullable=False,
    )

    total_questions: int = DBField(
        nullable=False,
    )

    correct_count: int = DBField(
        default=0,
        nullable=False,
    )

    partial_count: int = DBField(
        default=0,
        nullable=False,
    )

    incorrect_count: int = DBField(
        default=0,
        nullable=False,
    )

    score_percent: float = DBField(
        nullable=False,
    )

    total_marks: Optional[float] = DBField(
        default=None,
        nullable=True,
    )

    earned_marks: Optional[float] = DBField(
        default=None,
        nullable=True,
    )

    duration_seconds: int = DBField(
        default=0,
        nullable=False,
    )

    time_limit_minutes: int = DBField(
        nullable=False,
    )

    client_attempt_id: Optional[str] = DBField(
        default=None,
        max_length=64,
        nullable=True,
        index=True,
    )

    payload_hash: str = DBField(
        max_length=64,
        nullable=False,
    )

    completed_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class MockExamSession(SQLModel, table=True):
    """Persisted examination session tracking question scope, expiration, and answer drafts."""
    __tablename__ = "mock_exam_sessions"
    __table_args__ = (
        Index("ix_mock_exam_sessions_syllabus_node", "syllabus_id", "node_id"),
        Index("ix_mock_exam_sessions_syllabus_status", "syllabus_id", "status"),
        CheckConstraint("status IN ('active', 'grading', 'expired', 'submitted', 'cancelled')", name="ck_mock_exam_sessions_status"),
        CheckConstraint("time_limit_minutes >= 1 AND time_limit_minutes <= 240", name="ck_mock_exam_sessions_time_limit"),
    )

    id: str = DBField(
        default_factory=lambda: f"mes_{uuid4().hex[:12]}",
        primary_key=True,
    )

    syllabus_id: str = DBField(
        index=True,
        foreign_key="syllabi.id",
        ondelete="CASCADE",
        nullable=False,
    )

    node_id: str = DBField(
        index=True,
        nullable=False,
    )

    node_title: str = DBField(
        nullable=False,
    )

    question_ids_json: str = DBField(
        default="[]",
        nullable=False,
        description="Serialized list of question IDs in exam order",
    )

    question_order_json: str = DBField(
        default="[]",
        nullable=False,
        description="Serialized list of question IDs in order",
    )

    saved_answers_json: str = DBField(
        default="{}",
        nullable=False,
        description="Serialized map of question_id -> user_answer",
    )

    time_limit_minutes: int = DBField(
        nullable=False,
    )

    started_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    expires_at: datetime = DBField(
        nullable=False,
    )

    status: str = DBField(
        default="active",
        nullable=False,
        index=True,
    )

    client_attempt_id: Optional[str] = DBField(
        default=None,
        max_length=64,
        nullable=True,
    )

    created_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    updated_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class RemediationPlanRecord(SQLModel, table=True):
    """Persistent 7-day personalized academic recovery and remediation plan (Phase 19 Cycle A)."""
    __tablename__ = "remediation_plans"
    __table_args__ = (
        Index("ix_remediation_plans_syllabus_created", "syllabus_id", "created_at"),
        CheckConstraint("daily_minutes_budget >= 30 AND daily_minutes_budget <= 360", name="ck_remediation_plans_daily_budget"),
        CheckConstraint("generation_mode IN ('llm', 'deterministic_fallback')", name="ck_remediation_plans_generation_mode"),
    )

    id: str = DBField(
        default_factory=lambda: f"rem_{uuid4().hex[:12]}",
        primary_key=True,
    )

    syllabus_id: str = DBField(
        index=True,
        foreign_key="syllabi.id",
        ondelete="CASCADE",
        nullable=False,
    )

    user_id: Optional[str] = DBField(
        default=None,
        index=True,
        foreign_key="users.id",
        ondelete="SET NULL",
        nullable=True,
    )

    daily_minutes_budget: int = DBField(
        default=90,
        nullable=False,
        description="Daily study budget in minutes (30-360)",
    )

    generation_mode: str = DBField(
        default="deterministic_fallback",
        nullable=False,
        description="llm or deterministic_fallback",
    )

    coach_summary: str = DBField(
        default="",
        nullable=False,
        description="Diagnostic analysis and educational recovery strategy",
    )

    plan_json: str = DBField(
        default="[]",
        nullable=False,
        description="Serialized validated 7-day remediation plan JSON",
    )

    created_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    updated_at: datetime = DBField(
        default_factory=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class UserRecord(Base):
    """User identity record for authenticated accounts (Phase 18 Cycle B)."""
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, index=True)
    google_sub: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    email: Mapped[str] = mapped_column(String(255), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    picture_url: Mapped[Optional[str]] = mapped_column(String(2048), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
    last_login_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    syllabi = relationship(
        "SyllabusRecord",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    owned_study_groups = relationship(
        "StudyGroupRecord",
        back_populates="owner",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    study_group_memberships = relationship(
        "StudyGroupMemberRecord",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class SyllabusRecord(Base):
    """Stores the canonical syllabus metadata and serialized hierarchy JSON."""
    __tablename__ = "syllabi"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, index=True)
    user_id: Mapped[Optional[str]] = mapped_column(
        String(64),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    source_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    source_type: Mapped[str] = mapped_column(String(32), default="upload", nullable=False)
    source_url: Mapped[Optional[str]] = mapped_column(String(2048), nullable=True)
    content_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    schema_version: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    hierarchy_json: Mapped[str] = mapped_column(Text, nullable=False)
    warnings_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True, default="[]")
    calendar_feed_token_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    calendar_feed_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    calendar_feed_created_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    share_token_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    share_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    share_include_resources: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    share_created_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    user = relationship("UserRecord", back_populates="syllabi")

    completions = relationship(
        "LeafCompletionRecord",
        back_populates="syllabus",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    deadlines = relationship(
        TargetDeadline,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    notes = relationship(
        TopicNote,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    resources = relationship(
        TopicResource,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    completion_events = relationship(
        CompletionEvent,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    revision_schedules = relationship(
        RevisionSchedule,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    revision_events = relationship(
        RevisionEvent,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    academic_plans = relationship(
        SubjectAcademicPlan,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    flashcards = relationship(
        StudyFlashcard,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    study_sessions = relationship(
        StudySessionEvent,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    practice_questions = relationship(
        PracticeQuestion,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    mock_exam_attempts = relationship(
        MockExamAttempt,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    mock_exam_sessions = relationship(
        MockExamSession,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    remediation_plans = relationship(
        RemediationPlanRecord,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )



class LeafCompletionRecord(Base):
    """Tracks completed leaf subtopics for a syllabus."""
    __tablename__ = "leaf_completions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    syllabus_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("syllabi.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    leaf_id: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    completed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    syllabus = relationship("SyllabusRecord", back_populates="completions")

    __table_args__ = (
        UniqueConstraint("syllabus_id", "leaf_id", name="uq_syllabus_leaf"),
    )


class StudyGroupRecord(Base):
    """Private peer study group (Phase 21 Cycle C)."""
    __tablename__ = "study_groups"

    id: Mapped[str] = mapped_column(
        String(64),
        primary_key=True,
        default=lambda: f"grp_{uuid4().hex[:12]}",
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(String(240), nullable=True)
    invite_code: Mapped[str] = mapped_column(String(8), unique=True, index=True, nullable=False)
    owner_user_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    max_members: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    owner = relationship("UserRecord", back_populates="owned_study_groups")
    members = relationship(
        "StudyGroupMemberRecord",
        back_populates="group",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    __table_args__ = (
        CheckConstraint(
            "length(trim(name)) >= 1 AND length(name) <= 80",
            name="ck_study_groups_name_length",
        ),
        CheckConstraint(
            "description IS NULL OR length(description) <= 240",
            name="ck_study_groups_description_length",
        ),
        CheckConstraint(
            "length(invite_code) = 8",
            name="ck_study_groups_invite_code_length",
        ),
        CheckConstraint(
            "max_members >= 2 AND max_members <= 50",
            name="ck_study_groups_max_members",
        ),
    )


class StudyGroupMemberRecord(Base):
    """Membership & explicit leaderboard consent record for a peer study group."""
    __tablename__ = "study_group_members"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    group_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("study_groups.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    user_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    role: Mapped[str] = mapped_column(String(16), default="member", nullable=False)
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
    leaderboard_opt_in: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default=text("0"),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    group = relationship("StudyGroupRecord", back_populates="members")
    user = relationship("UserRecord", back_populates="study_group_memberships")

    __table_args__ = (
        UniqueConstraint("group_id", "user_id", name="uq_study_group_members_group_user"),
        Index("ix_study_group_members_group_opt_in", "group_id", "leaderboard_opt_in"),
        Index(
            "uq_study_group_members_single_owner",
            "group_id",
            unique=True,
            sqlite_where=Column("role") == "owner",
        ),
        CheckConstraint(
            "role IN ('owner', 'member')",
            name="ck_study_group_members_role",
        ),
    )




