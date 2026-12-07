"""FastAPI entrypoint and API router implementation for the Syllabus Tracker."""

import asyncio
from datetime import date, datetime, timezone
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import shutil
import tempfile
import uuid
from urllib.parse import urlparse, urlsplit
from contextlib import asynccontextmanager
from typing import Any, Dict, List, Optional, Union

from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response, StreamingResponse
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from backend.app.config import settings
from backend.app.database import (
    SessionLocal,
    add_topic_resource,
    claim_unclaimed_syllabi,
    count_unclaimed_syllabi,
    create_mock_exam_session,
    current_request_user,
    create_practice_question,
    delete_practice_question,
    delete_study_flashcard,
    delete_syllabus,
    delete_target_deadline,
    delete_topic_note,
    delete_topic_resource,
    finalize_syllabus_enrollment,
    finish_mock_exam_session,
    get_active_revision_schedules,
    get_all_revision_schedules,
    get_all_syllabus_notes,
    get_all_syllabus_resources,
    get_completed_leaf_ids,
    get_db,
    get_exam_readiness_analytics,
    get_latest_remediation_plan,
    get_mock_exam_history,
    get_mock_exam_session,
    get_practice_question,
    get_practice_questions,
    get_practice_questions_node_counts,
    get_remediation_plan,
    get_study_flashcard,
    get_study_flashcards,
    get_syllabus_by_feed_token_hash,
    get_syllabus_by_share_token_hash,
    get_syllabus_record,
    get_syllabus_review,
    get_target_deadline,
    get_target_deadlines,
    get_user_by_id,
    get_topic_note,
    get_topic_resources,
    get_subject_academic_plan,
    get_subject_academic_plans,
    init_db,
    list_syllabi_summaries,
    record_study_session,
    revoke_syllabus_feed_token,
    revoke_syllabus_share_token,
    save_mock_exam_answer,
    set_syllabus_feed_token,
    set_syllabus_share_token,
    submit_mock_exam_attempt,
    toggle_remediation_task,
    update_bulk_completion,
    update_leaf_completion,
    update_practice_question,
    update_syllabus_title,
    upsert_google_user,
    upsert_subject_academic_plan,
    upsert_target_deadline,
    upsert_topic_note,
    validate_practice_question_node,
)
from backend.app.models import SyllabusRecord, UserRecord
from backend.app.services.auth_service import (
    create_session_jwt,
    decode_session_jwt,
    get_current_user,
    get_current_user_optional,
    verify_google_id_token,
)
from backend.app.exceptions import (
    DocumentParserError,
    ExtractionError,
    FileValidationError,
    HierarchyValidationError,
    InvalidLeafError,
    InvalidNodeError,
    ScraperError,
    SSRFProtectionError,
    SyllabusNotFoundError,
    SyllabusTrackerError,
)
from backend.app.extractor import (
    check_ollama_status,
    check_provider_status,
    get_preferred_model,
)
from backend.app.progress import (
    calculate_syllabus_progress,
    determine_bulk_toggle_action,
    get_all_leaf_ids,
    get_node_descendant_leaf_ids,
    is_subject_enrolled,
    node_exists_in_syllabus,
)
from backend.app.schemas import (
    AcademicPlanResponse,
    AddResourceRequest,
    AppConfigResponse,
    ArchiveExportRequest,
    BackupEnvelope,
    BackupRestoreRequest,
    BackupRestoreResult,
    BulkToggleRequest,
    CalendarFeedTokenResponse,
    ClaimLegacyResponse,
    DailyStudyAgendaResponse,
    DueRevisionItem,
    DueRevisionsResponse,
    EmbeddedDocumentPreview,
    ExamQuestionGradeItem,
    ExamReadinessAnalyticsResponse,
    ExportOptions,
    FinalizeEnrollmentRequest,
    FlashcardGenerationResponse,
    GeneratePracticeQuestionsRequest,
    GeneratePracticeQuestionsResponse,
    GoogleAuthRequest,
    GoogleAuthResponse,
    GroundedStudyAnswer,
    HierarchicalSyllabus,
    IngestUrlRequest,
    JobProgressResponse,
    LeafToggleRequest,
    MasterDailyAgendaResponse,
    MockExamAnswerSaveRequest,
    MockExamAttemptResponse,
    MockExamHistoryResponse,
    MockExamQuestionResponse,
    MockExamQuestionWithSolutionResponse,
    MockExamSessionCreateRequest,
    MockExamSessionResponse,
    MockExamSolutionsResponse,
    MockExamSubmitRequest,
    MockExamSubmitResponse,
    NoteResponse,
    PacingMetrics,
    ParseReviewResponse,
    PracticeQuestionCreate,
    PracticeQuestionListResponse,
    PracticeQuestionResponse,
    PracticeQuestionSummary,
    PracticeQuestionUpdate,
    ProgressReportCardResponse,
    ProgressSummary,
    RemediationDayPlan,
    RemediationGenerateRequest,
    RemediationPlanResponse,
    RemediationTaskItem,
    RemediationTaskToggleRequest,
    ResourceResponse,
    ReviewRatingRequest,
    ReviewRatingResponse,
    SaveNoteRequest,
    ScrapePreviewResponse,
    SetTargetDateRequest,
    ShareLinkCreateRequest,
    ShareLinkResponse,
    ShareLinkStatusResponse,
    SharedAcademicYear,
    SharedModule,
    SharedProgressAnalytics,
    SharedResourceItem,
    SharedSemester,
    SharedSubject,
    SharedSubtopic,
    SharedSyllabusSnapshot,
    StartUploadResponse,
    StudyAssistantRequest,
    StudyCitation,
    StudyFlashcardResponse,
    StudyGroupConsentUpdateRequest,
    StudyGroupConsentUpdateResponse,
    StudyGroupCreateRequest,
    StudyGroupInviteRotationResponse,
    StudyGroupJoinRequest,
    StudyGroupLeaderboardResponse,
    StudyGroupLeaveResponse,
    StudyGroupSummary,
    StudySessionCreate,
    StudySessionEventResponse,
    Subject,
    SubjectAcademicPlanItem,
    SubjectAcademicPlanUpdate,
    SyllabusAnalyticsResponse,
    SyllabusComparisonItem,
    SyllabusComparisonRequest,
    SyllabusComparisonResponse,
    SyllabusComparisonAnalysisRequest,
    SyllabusComparisonAnalysisResponse,
    SyllabusPacingSummaryResponse,
    SyllabusRenameRequest,
    SyllabusResponse,
    SyllabusSummary,
    UserProfileResponse,
)
from backend.app.models import PracticeQuestion
from backend.app.parser import validate_file_metadata
from backend.app.services.academic_planner import (
    compare_syllabi,
    compute_credit_and_gpa_plan,
)
from backend.app.services.curriculum_compare import analyze_curriculum_comparison
from backend.app.services.study_assistant import (
    ask_study_assistant,
    generate_topic_flashcards,
)
from backend.app.services.anki_export import (
    EmptyFlashcardExportError,
    FlashcardExportIntegrityError,
    FlashcardExportScopeError,
    FlashcardExportTooLargeError,
    export_flashcards_apkg,
    export_flashcards_csv,
)
from backend.app.services.question_generator import generate_grounded_practice_questions
from backend.app.services.study_agenda import (
    compute_daily_study_agenda,
    compute_master_daily_agenda,
)
from backend.app.services.remediation_coach import generate_7day_remediation_plan
from backend.app.services.report_card import build_semester_progress_report
from backend.app.services.study_groups import (
    StudyGroupError,
    StudyGroupRateLimitError,
    compute_group_leaderboard,
    create_study_group,
    join_study_group,
    leave_study_group,
    list_user_study_groups,
    rotate_study_group_invite_code,
    update_leaderboard_consent,
)

from backend.app.services.analytics import (
    compute_syllabus_analytics,
    get_due_revisions,
    record_revision_review,
)
from backend.app.services.archive_crypto import (
    ArchiveDecryptionError,
    decrypt_archive_payload,
    encrypt_archive_payload,
    is_encrypted_archive,
)
from backend.app.services.calendar_service import build_syllabus_ics
from backend.app.services.export_service import (
    build_json_backup,
    generate_html_report,
    generate_json_backup,
    generate_markdown_export,
)
from backend.app.services.ingestion import ingest_syllabus_document, process_ingestion_job, process_web_ingestion_job
from backend.app.services.job_manager import job_manager
from backend.app.services.pacing import calculate_node_pacing, find_node_in_syllabus
from backend.app.services.restore_service import restore_backup
from backend.app.services.web_scraper import fetch_web_content, validate_safe_url

class TokenRedactingFilter(logging.Filter):
    """Ensure sensitive share tokens in URL paths and parameters are redacted from logs."""
    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = re.sub(r"/api/shared/[A-Za-z0-9_-]+", "/api/shared/[REDACTED]", record.msg)
            record.msg = re.sub(r"[?&]share=[A-Za-z0-9_-]+", "?share=[REDACTED]", record.msg)
        return True


logging.basicConfig(level=getattr(logging, settings.LOG_LEVEL.upper(), logging.INFO))
logger = logging.getLogger(__name__)


class TokenRedactingFilter(logging.Filter):
    """Prevent sensitive bearer share tokens from appearing in log outputs."""
    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = re.sub(r"/api/shared/[A-Za-z0-9_-]+", "/api/shared/[REDACTED]", record.msg)
            record.msg = re.sub(r"[?&]share=[A-Za-z0-9_-]+", "?share=[REDACTED]", record.msg)
        return True


logging.getLogger().addFilter(TokenRedactingFilter())
logger.addFilter(TokenRedactingFilter())
logging.getLogger().addFilter(TokenRedactingFilter())
logger.addFilter(TokenRedactingFilter())


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Lifecycle events: initialize tables on startup."""
    init_db()
    logger.info("Database initialized successfully.")
    yield


app = FastAPI(
    title="Hierarchical Syllabus Tracker API",
    version="1.0.0",
    description="Production-grade, local-first hierarchical syllabus checklist and progress tracker API.",
    lifespan=lifespan,
)

# CORS setup
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

PUBLIC_PATH_PREFIXES = (
    "/health",
    "/api/health",
    "/ready",
    "/api/ready",
    "/api/config",
    "/api/auth/google",
    "/api/calendar/feed/",
    "/api/shared/",
)


@app.middleware("http")
async def auth_context_middleware(request: Request, call_next):
    token = None
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.strip():
        parts = auth_header.strip().split()
        if len(parts) == 2 and parts[0].lower() == "bearer":
            try:
                payload = decode_session_jwt(parts[1])
                user_id = payload.get("sub")
                if user_id:
                    db_factory = app.dependency_overrides.get(get_db, get_db)
                    db_gen = db_factory()
                    try:
                        db_session = next(db_gen)
                        user = get_user_by_id(db_session, user_id)
                        if user:
                            token = current_request_user.set(user)
                        else:
                            return JSONResponse(
                                status_code=status.HTTP_401_UNAUTHORIZED,
                                content={"detail": "User account associated with this session no longer exists."},
                            )
                    finally:
                        try:
                            next(db_gen)
                        except (StopIteration, Exception):
                            pass
            except HTTPException as exc:
                return JSONResponse(
                    status_code=exc.status_code,
                    content={"detail": exc.detail},
                )
            except Exception:
                return JSONResponse(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    content={"detail": "Invalid or expired session token."},
                )

    # In production or when AUTH_REQUIRED is True, protect all private API routes
    if (settings.AUTH_REQUIRED or settings.ENVIRONMENT.lower() == "production") and current_request_user.get() is None:
        path = request.url.path
        is_public = any(path == p or path.startswith(p) for p in PUBLIC_PATH_PREFIXES)
        if not is_public and path.startswith("/api/"):
            return JSONResponse(
                status_code=status.HTTP_401_UNAUTHORIZED,
                content={"detail": "Authentication required. Please provide a valid Bearer token."},
            )

    try:
        response = await call_next(request)
        return response
    finally:
        if token is not None:
            current_request_user.reset(token)


# --- Exception Handlers ---

@app.exception_handler(SyllabusNotFoundError)
async def syllabus_not_found_handler(request, exc: SyllabusNotFoundError):
    return JSONResponse(
        status_code=status.HTTP_404_NOT_FOUND,
        content={"detail": str(exc), "error_type": "SyllabusNotFoundError"},
    )


@app.exception_handler(InvalidLeafError)
async def invalid_leaf_handler(request, exc: InvalidLeafError):
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        content={"detail": str(exc), "error_type": "InvalidLeafError", "leaf_id": exc.leaf_id},
    )


@app.exception_handler(InvalidNodeError)
async def invalid_node_handler(request, exc: InvalidNodeError):
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        content={"detail": str(exc), "error_type": "InvalidNodeError", "node_id": exc.node_id},
    )


@app.exception_handler(FileValidationError)
async def file_validation_handler(request, exc: FileValidationError):
    detail = str(exc)
    status_code = status.HTTP_400_BAD_REQUEST
    if "maximum allowed size" in detail or "exceeds maximum" in detail:
        status_code = status.HTTP_413_CONTENT_TOO_LARGE
    elif "Unsupported file format" in detail:
        status_code = status.HTTP_415_UNSUPPORTED_MEDIA_TYPE

    return JSONResponse(
        status_code=status_code,
        content={"detail": detail, "error_type": "FileValidationError"},
    )


@app.exception_handler(HierarchyValidationError)
async def hierarchy_validation_handler(request, exc: HierarchyValidationError):
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        content={"detail": str(exc), "error_type": "HierarchyValidationError"},
    )


@app.exception_handler(DocumentParserError)
async def document_parser_handler(request, exc: DocumentParserError):
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        content={"detail": str(exc), "error_type": "DocumentParserError"},
    )


@app.exception_handler(ExtractionError)
async def extraction_error_handler(request, exc: ExtractionError):
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        content={"detail": str(exc), "error_type": "ExtractionError"},
    )


@app.exception_handler(SSRFProtectionError)
async def ssrf_protection_handler(request, exc: SSRFProtectionError):
    return JSONResponse(
        status_code=status.HTTP_400_BAD_REQUEST,
        content={"detail": str(exc), "error_type": "SSRFProtectionError"},
    )


@app.exception_handler(ScraperError)
async def scraper_error_handler(request, exc: ScraperError):
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        content={"detail": str(exc), "error_type": "ScraperError"},
    )


@app.exception_handler(StudyGroupError)
async def study_group_error_handler(request, exc: StudyGroupError):
    headers = {}
    if isinstance(exc, StudyGroupRateLimitError):
        headers["Retry-After"] = str(exc.retry_after_seconds)
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.message, "error_type": type(exc).__name__},
        headers=headers,
    )


# --- API Routes ---

# --- Operational & Health Routes ---

@app.get("/health")
@app.get("/api/health")
def get_health() -> Dict[str, Any]:
    """Lightweight application health check returning DB and extraction provider diagnostics."""
    is_prov_up, prov_name, prov_msg, available_models = check_provider_status()
    if settings.EXTRACTION_PROVIDER.lower() == "rule_based":
        is_ollama_up = False
        ollama_models: List[str] = []
        ollama_msg = "Disabled in rule_based extraction mode."
        preferred_model = None
    else:
        is_ollama_up, ollama_models, ollama_msg = check_ollama_status()
        preferred_model = get_preferred_model(ollama_models) if is_ollama_up else None

    return {
        "status": "healthy",
        "database": "connected",
        "active_provider": prov_name,
        "provider_status": {
            "is_reachable": is_prov_up,
            "message": prov_msg,
        },
        "ollama": {
            "is_reachable": is_ollama_up,
            "message": ollama_msg,
            "configured_model": settings.OLLAMA_MODEL,
            "configured_fallback": settings.OLLAMA_FALLBACK_MODEL,
            "resolved_model": preferred_model,
            "available_models": ollama_models,
        },
    }


@app.get("/ready")
@app.get("/api/ready")
def get_ready(session: Session = Depends(get_db)) -> Dict[str, Any]:
    """Readiness check verifying database connectivity and configuration without exposing secrets."""
    try:
        session.execute(text("SELECT 1"))
        db_ready = True
    except Exception as e:
        logger.error("Readiness check database failure: %s", e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database connectivity unavailable.",
        )

    is_prov_up, prov_name, prov_msg, _ = check_provider_status()

    return {
        "status": "ready" if db_ready else "not_ready",
        "database_connected": db_ready,
        "provider": {
            "name": prov_name,
            "is_reachable": is_prov_up,
            "message": prov_msg,
        },
    }


@app.get("/api/config", response_model=AppConfigResponse)
def get_app_config() -> AppConfigResponse:
    """Return safe frontend configuration metadata without exposing secrets."""
    is_prov_up, prov_name, _, prov_models = check_provider_status()
    if settings.EXTRACTION_PROVIDER.lower() == "rule_based":
        is_ollama_up = False
        active_model = "rule_based"
        configured_model = "rule_based"
    else:
        is_ollama_up, ollama_models, _ = check_ollama_status()
        active_model = (
            settings.OPENAI_MODEL
            if prov_name == "openai"
            else (get_preferred_model(ollama_models) if is_ollama_up else None)
        )
        configured_model = (
            settings.OPENAI_MODEL if settings.EXTRACTION_PROVIDER == "openai" else settings.OLLAMA_MODEL
        )

    return AppConfigResponse(
        max_upload_size_bytes=settings.MAX_UPLOAD_SIZE_BYTES,
        max_upload_size_mib=settings.MAX_UPLOAD_SIZE_BYTES // (1024 * 1024),
        allowed_extensions=[".pdf", ".docx", ".doc", ".txt", ".md"],
        active_provider=settings.EXTRACTION_PROVIDER,
        configured_model=configured_model,
        active_model=active_model,
        ollama_connected=is_ollama_up,
        features={
            "legacy_doc_conversion": True,
            "evidence_grounding": True,
            "tri_state_checkboxes": True,
            "leaf_only_persistence": True,
            "dual_provider_extraction": True,
            "elective_onboarding": True,
            "web_scraping": True,
            "google_auth": bool(settings.GOOGLE_CLIENT_ID or settings.google_allowed_client_ids_list),
        },
        app_version="2.0.0",
        schema_version=2,
    )


def get_verified_syllabus(
    syllabus_id: str,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
) -> SyllabusRecord:
    """Resolve and verify syllabus existence and authenticated user ownership."""
    user_id = current_user.id if current_user else None
    rec = get_syllabus_record(session, syllabus_id, user_id=user_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)
    if rec.user_id is not None and (not current_user or current_user.id != rec.user_id):
        raise SyllabusNotFoundError(syllabus_id)
    if settings.AUTH_REQUIRED and not current_user:
        raise SyllabusNotFoundError(syllabus_id)
    return rec


# =============================================================================
# Phase 18 Cycle B: Authentication REST Endpoints
# =============================================================================

@app.post("/api/auth/google", response_model=GoogleAuthResponse)
def auth_google_endpoint(
    payload: GoogleAuthRequest,
    session: Session = Depends(get_db),
):
    """
    Authenticate via Google OAuth 2.0 ID Token.
    Verifies signature and claims, upserts local user record, and issues backend session JWT.
    """
    id_info = verify_google_id_token(payload.id_token)
    user = upsert_google_user(
        session=session,
        google_sub=id_info["google_sub"],
        email=id_info["email"],
        name=id_info["name"],
        picture_url=id_info.get("picture_url"),
    )
    token = create_session_jwt(user)
    unclaimed = count_unclaimed_syllabi(session)
    session.commit()

    return GoogleAuthResponse(
        access_token=token,
        token_type="bearer",
        user=UserProfileResponse(
            id=user.id,
            email=user.email,
            name=user.name,
            picture_url=user.picture_url,
            unclaimed_syllabi_count=unclaimed,
        ),
        unclaimed_syllabi_count=unclaimed,
    )


@app.get("/api/auth/me", response_model=UserProfileResponse)
def get_auth_me_endpoint(
    current_user: UserRecord = Depends(get_current_user),
    session: Session = Depends(get_db),
):
    """Retrieve profile and unclaimed legacy syllabi count for currently authenticated user."""
    unclaimed = count_unclaimed_syllabi(session)
    return UserProfileResponse(
        id=current_user.id,
        email=current_user.email,
        name=current_user.name,
        picture_url=current_user.picture_url,
        unclaimed_syllabi_count=unclaimed,
    )


@app.post("/api/auth/claim-legacy", response_model=ClaimLegacyResponse)
def claim_legacy_syllabi_endpoint(
    current_user: UserRecord = Depends(get_current_user),
    session: Session = Depends(get_db),
):
    """
    Transactionally associate all unowned legacy syllabi with the authenticated user account.
    Never overwrites already-owned syllabi. Idempotent.
    """
    claimed = claim_unclaimed_syllabi(session, current_user.id)
    session.commit()
    return ClaimLegacyResponse(claimed_count=claimed)


@app.get("/api/syllabi", response_model=List[SyllabusSummary])
def list_syllabi(
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """List all saved syllabi with progress totals, scoped to authenticated user."""
    user_id = current_user.id if current_user else None
    return list_syllabi_summaries(session, user_id=user_id)


upload_semaphore = asyncio.Semaphore(settings.MAX_CONCURRENT_PARSING_JOBS)


@app.post("/api/upload", status_code=status.HTTP_202_ACCEPTED)
async def upload_syllabus(
    file: UploadFile = File(...),
    sync: bool = False,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """
    Accepts syllabus upload (PDF, DOCX, DOC, TXT).
    By default, stages file asynchronously and returns 202 Accepted with a unique job_id
    for real-time SSE progress tracking.
    When sync=True is passed, executes synchronously for legacy clients/tests.
    """
    if not file.filename:
        raise FileValidationError("Upload must include a valid filename.")

    ext = os.path.splitext(file.filename)[1].lower()
    from backend.app.parser import ALLOWED_EXTENSIONS
    if ext not in ALLOWED_EXTENSIONS:
        raise FileValidationError(
            f"Unsupported file format '{ext}'. Allowed formats: {', '.join(sorted(ALLOWED_EXTENSIONS))}"
        )

    # Synchronous execution mode (for testing or legacy scripts)
    if sync:
        content = await file.read()
        if len(content) > settings.MAX_UPLOAD_SIZE_BYTES:
            raise FileValidationError(
                f"File exceeds maximum allowed size of {settings.MAX_UPLOAD_SIZE_BYTES // (1024*1024)} MiB."
            )
        timeout_seconds = float(settings.PARSER_TIMEOUT_SECONDS + settings.LLM_TIMEOUT_SECONDS)
        try:
            async with upload_semaphore:
                response = await asyncio.wait_for(
                    asyncio.to_thread(
                        ingest_syllabus_document,
                        session=session,
                        file_bytes=content,
                        filename=file.filename,
                        allow_fallback_extraction=True,
                        user_id=current_user.id if current_user else None,
                    ),
                    timeout=timeout_seconds,
                )
                session.commit()
                return JSONResponse(status_code=status.HTTP_201_CREATED, content=response.model_dump())
        except asyncio.TimeoutError:
            session.rollback()
            logger.error(
                "document.processing.timeout filename=%s limit=%ds",
                file.filename,
                int(timeout_seconds),
            )
            return JSONResponse(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                content={
                    "detail": f"Processing for '{file.filename}' exceeded the server time limit of {int(timeout_seconds)}s.",
                    "error_type": "DocumentProcessingTimeout",
                    "code": "DOCUMENT_PROCESSING_TIMEOUT",
                    "retryable": True,
                },
            )
        except OSError as os_err:
            session.rollback()
            logger.error(
                "document.processing.os_error filename=%s err=%s",
                file.filename,
                os_err,
                exc_info=True,
            )
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={
                    "detail": "System resources are temporarily exhausted. Please ensure the document is a digital text-based PDF, DOCX, or TXT file.",
                    "error_type": "SystemResourceExhausted",
                    "code": "SYSTEM_RESOURCE_EXHAUSTED",
                    "retryable": True,
                },
            )
        except Exception:
            session.rollback()
            raise

    # Standard Asynchronous Job Workflow: Stream to isolated staging directory
    temp_dir = tempfile.mkdtemp(prefix="upload_job_")
    staged_path = os.path.join(temp_dir, f"staged_{uuid.uuid4().hex[:8]}{ext}")
    total_bytes = 0

    try:
        with open(staged_path, "wb") as f_out:
            while chunk := await file.read(65536):
                total_bytes += len(chunk)
                if total_bytes > settings.MAX_UPLOAD_SIZE_BYTES:
                    f_out.close()
                    shutil.rmtree(temp_dir, ignore_errors=True)
                    raise FileValidationError(
                        f"File exceeds maximum allowed size of {settings.MAX_UPLOAD_SIZE_BYTES // (1024*1024)} MiB."
                    )
                f_out.write(chunk)

        if total_bytes == 0:
            shutil.rmtree(temp_dir, ignore_errors=True)
            raise FileValidationError("Uploaded file is empty (0 bytes).")

    except Exception:
        shutil.rmtree(temp_dir, ignore_errors=True)
        raise

    # Register in job manager
    job = job_manager.create_job(
        staging_file_path=staged_path,
        staging_dir_path=temp_dir,
        initial_message=f"Upload of '{file.filename}' accepted. Queued for processing.",
        user_id=current_user.id if current_user else None,
    )

    # Schedule background worker
    async def _run_worker():
        async with upload_semaphore:
            await asyncio.to_thread(
                process_ingestion_job,
                job_id=job.job_id,
                file_path=staged_path,
                filename=file.filename,
            )

    asyncio.create_task(_run_worker())

    return JSONResponse(
        status_code=status.HTTP_202_ACCEPTED,
        content=StartUploadResponse(
            job_id=job.job_id,
            stage=job.stage,
            percent=job.percent,
            message=job.message,
        ).model_dump(),
    )


@app.get("/api/upload/progress/{job_id}")
async def stream_upload_progress(
    job_id: str,
    request: Request,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
):
    """
    Server-Sent Events (SSE) endpoint emitting real-time progress updates for an ingestion job.
    If requested with Accept: application/json without text/event-stream, returns the JSON progress snapshot.
    """
    job = job_manager.get(job_id)
    if not job or (job.user_id is not None and (not current_user or current_user.id != job.user_id)):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Upload job '{job_id}' not found.",
        )

    accept = request.headers.get("accept", "")
    if "text/event-stream" not in accept and "application/json" in accept:
        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content=JobProgressResponse(
                job_id=job.job_id,
                stage=job.stage,
                percent=job.percent,
                message=job.message,
                syllabus_id=job.syllabus_id,
                result=job.result,
                error=job.error,
            ).model_dump(),
        )

    queue = job_manager.subscribe(job_id)
    if queue is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Upload job '{job_id}' not found.",
        )

    async def event_generator():
        event_id = 1
        try:
            # 1. Send initial progress snapshot immediately
            initial_job = job_manager.get(job_id)
            if initial_job:
                payload = initial_job.model_dump_json()
                yield f"id: {event_id}\nevent: progress\ndata: {payload}\n\n"
                event_id += 1
                if initial_job.stage in {"completed", "awaiting_enrollment", "failed", "cancelled"}:
                    return

            # 2. Stream updates with client disconnection checks
            while True:
                if await request.is_disconnected():
                    break
                try:
                    snapshot = await asyncio.wait_for(queue.get(), timeout=1.0)
                    payload = snapshot.model_dump_json()
                    yield f"id: {event_id}\nevent: progress\ndata: {payload}\n\n"
                    event_id += 1
                    if snapshot.stage in {"completed", "awaiting_enrollment", "failed", "cancelled"}:
                        break
                except asyncio.TimeoutError:
                    if await request.is_disconnected():
                        break
                    curr = job_manager.get(job_id)
                    if curr and curr.stage in {"completed", "awaiting_enrollment", "failed", "cancelled"}:
                        payload = curr.model_dump_json()
                        yield f"id: {event_id}\nevent: progress\ndata: {payload}\n\n"
                        break
                    yield ": keep-alive\n\n"
        finally:
            job_manager.unsubscribe(job_id, queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/upload/jobs/{job_id}", response_model=JobProgressResponse)
def get_upload_job_status(
    job_id: str,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
):
    """Polling fallback endpoint returning current job progress snapshot."""
    job = job_manager.get(job_id)
    if not job or (job.user_id is not None and (not current_user or current_user.id != job.user_id)):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Upload job '{job_id}' not found.",
        )
    return JobProgressResponse(
        job_id=job.job_id,
        stage=job.stage,
        percent=job.percent,
        message=job.message,
        syllabus_id=job.syllabus_id,
        result=job.result,
        error=job.error,
    )


@app.post("/api/upload/jobs/{job_id}/cancel")
def cancel_upload_job(
    job_id: str,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
):
    """Explicitly request cancellation for an in-progress upload job."""
    job = job_manager.get(job_id)
    if not job or (job.user_id is not None and (not current_user or current_user.id != job.user_id)):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Upload job '{job_id}' not found.",
        )
    if job.stage in {"completed", "failed", "cancelled"}:
        return {
            "job_id": job_id,
            "status": "already_terminal",
            "stage": job.stage,
        }
    success = job_manager.request_cancel(job_id)
    return {
        "job_id": job_id,
        "status": "cancellation_requested",
        "success": success,
    }


# --- Option-C: Automated Web Scraper Endpoints ---

@app.post("/api/scrape/preview", response_model=ScrapePreviewResponse)
async def preview_scrape_url(payload: IngestUrlRequest):
    """
    Read-only preview endpoint:
    - Normalizes and validates URL against SSRF and private IP policies.
    - Connects safely and acquires HTML or direct document.
    - Discovers relevant embedded PDF/DOCX syllabus documents.
    - Generates cleaned content preview.
    - Does NOT execute LLM extraction or persist any database records.
    """
    try:
        scraped = await fetch_web_content(
            url=payload.url,
            follow_embedded_pdf=False,  # Preview does not auto-follow so user sees discovered choices
            selected_document_url=payload.selected_document_url,
        )
    except SSRFProtectionError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e),
        )
    except ScraperError as e:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(e),
        )

    # Build preview snippet (max 1200 chars)
    if scraped.source_kind in ("pdf", "docx"):
        content_preview = f"Direct downloadable {scraped.source_kind.upper()} document: {scraped.binary_filename}"
    else:
        content_preview = (scraped.html_markdown or "")[:1200]
        if len(scraped.html_markdown or "") > 1200:
            content_preview += "..."

    embedded_previews = [
        EmbeddedDocumentPreview(
            url=doc.url,
            filename=doc.filename,
            document_type=doc.document_type,
            relevance_score=doc.relevance_score,
            relevance_label=doc.relevance_label,
            display_title=doc.display_title,
        )
        for doc in scraped.embedded_documents
    ]

    import hashlib
    token_material = f"{scraped.final_url}|{payload.selected_document_url or ''}|{scraped.resolved_title}"
    preview_token = hashlib.sha256(token_material.encode("utf-8")).hexdigest()[:24]

    return ScrapePreviewResponse(
        url=scraped.requested_url,
        final_url=scraped.final_url,
        resolved_title=scraped.resolved_title,
        content_type=scraped.content_type,
        source_kind=scraped.source_kind,
        detected_embedded_files=embedded_previews,
        content_preview=content_preview,
        warnings=scraped.warnings,
        requires_document_selection=scraped.requires_document_selection,
        preview_token=preview_token,
    )


@app.post("/api/scrape/ingest", status_code=status.HTTP_202_ACCEPTED, response_model=StartUploadResponse)
async def ingest_scrape_url(
    payload: IngestUrlRequest,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
):
    """
    Asynchronous web ingestion endpoint:
    - Re-validates URL syntax and SSRF policies.
    - Registers background job with job_manager.
    - Dispatches asynchronous worker task (process_web_ingestion_job).
    - Returns 202 Accepted with job_id for real-time SSE progress tracking.
    """
    try:
        validated_url = validate_safe_url(payload.url)
        if payload.selected_document_url:
            validate_safe_url(payload.selected_document_url)
    except SSRFProtectionError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e),
        )

    display_title = payload.custom_title or payload.url
    job = job_manager.create_job(
        initial_message=f"Web syllabus ingestion accepted for '{display_title}'. Queued for processing.",
        user_id=current_user.id if current_user else None,
    )

    async def _run_web_worker():
        async with upload_semaphore:
            await asyncio.to_thread(
                process_web_ingestion_job,
                job_id=job.job_id,
                url=validated_url,
                follow_embedded_pdf=payload.follow_embedded_pdf,
                custom_title=payload.custom_title,
                selected_document_url=payload.selected_document_url,
            )

    asyncio.create_task(_run_web_worker())

    return StartUploadResponse(
        job_id=job.job_id,
        stage=job.stage,
        percent=job.percent,
        message=job.message,
    )



@app.get("/api/syllabus/{syllabus_id}/review", response_model=ParseReviewResponse)
def get_syllabus_review_endpoint(
    syllabus_id: str,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """Retrieve draft curriculum and detected elective courses for onboarding confirmation."""
    get_verified_syllabus(syllabus_id, current_user=current_user, session=session)
    return get_syllabus_review(session, syllabus_id)


@app.post("/api/syllabus/{syllabus_id}/finalize-enrollment", response_model=SyllabusResponse)
def finalize_enrollment_endpoint(
    syllabus_id: str,
    payload: FinalizeEnrollmentRequest,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """
    Atomically commit student elective course enrollment selections.
    Validates subject IDs and elective groups, preserves leaf completion records,
    and returns the finalized active hierarchy.
    """
    get_verified_syllabus(syllabus_id, current_user=current_user, session=session)
    try:
        updated_syllabus = finalize_syllabus_enrollment(
            session=session,
            syllabus_id=syllabus_id,
            enrolled_subject_ids=payload.enrolled_subject_ids,
        )
        session.commit()
    except Exception:
        session.rollback()
        raise

    rec = get_verified_syllabus(syllabus_id, current_user=current_user, session=session)
    warnings = json.loads(str(rec.warnings_json)) if rec and rec.warnings_json else []
    completed_ids = get_completed_leaf_ids(session, syllabus_id)
    prog, node_prog = calculate_syllabus_progress(updated_syllabus, completed_ids)

    return SyllabusResponse(
        syllabus=updated_syllabus,
        completed_leaf_ids=list(completed_ids),
        progress=prog,
        node_progress=node_prog,
        warnings=warnings,
    )


@app.post("/api/syllabus/{syllabus_id}/update-enrollment", response_model=SyllabusResponse)
def update_enrollment_endpoint(
    syllabus_id: str,
    payload: FinalizeEnrollmentRequest,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """Update elective enrollment after initial finalization without losing completed progress."""
    return finalize_enrollment_endpoint(syllabus_id, payload, current_user, session)


@app.get("/api/syllabus/{syllabus_id}", response_model=SyllabusResponse)
def get_syllabus(
    syllabus_id: str,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """Retrieve canonical syllabus hierarchy, completed leaves, and calculated progress."""
    rec = get_verified_syllabus(syllabus_id, current_user=current_user, session=session)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)
    warnings = json.loads(str(rec.warnings_json)) if rec.warnings_json else []

    completed_ids = get_completed_leaf_ids(session, syllabus_id)
    prog, node_prog = calculate_syllabus_progress(syllabus, completed_ids)

    return SyllabusResponse(
        syllabus=syllabus,
        completed_leaf_ids=list(completed_ids),
        progress=prog,
        node_progress=node_prog,
        warnings=warnings,
    )


@app.patch("/api/syllabus/{syllabus_id}/toggle-leaf", response_model=SyllabusResponse)
def toggle_leaf(
    syllabus_id: str,
    payload: LeafToggleRequest,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """Idempotently update completion status of a single leaf subtopic."""
    rec = get_verified_syllabus(syllabus_id, current_user=current_user, session=session)

    syllabus = HierarchicalSyllabus.model_validate(json.loads(str(rec.hierarchy_json)))
    warnings = json.loads(str(rec.warnings_json)) if rec.warnings_json else []

    target_completed = payload.target_completed

    try:
        completed_ids = update_leaf_completion(
            session=session,
            syllabus=syllabus,
            leaf_id=payload.leaf_id,
            is_completed=target_completed,
            event_source="user_toggle",
            idempotency_key=payload.idempotency_key,
        )
        session.commit()
    except Exception:
        session.rollback()
        raise

    prog, node_prog = calculate_syllabus_progress(syllabus, completed_ids)

    return SyllabusResponse(
        syllabus=syllabus,
        completed_leaf_ids=list(completed_ids),
        progress=prog,
        node_progress=node_prog,
        warnings=warnings,
    )


@app.patch("/api/syllabus/{syllabus_id}/bulk-toggle", response_model=SyllabusResponse)
def toggle_branch(
    syllabus_id: str,
    payload: BulkToggleRequest,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """
    Atomically update completion status for all descendant leaves of any node
    (academic year, semester, subject, module, or whole syllabus).
    """
    rec = get_verified_syllabus(syllabus_id, current_user=current_user, session=session)

    syllabus = HierarchicalSyllabus.model_validate(json.loads(str(rec.hierarchy_json)))
    warnings = json.loads(str(rec.warnings_json)) if rec.warnings_json else []

    explicit_target = payload.target_completed

    if payload.leaf_ids is not None:
        target_set = set(payload.leaf_ids)
        is_completed = explicit_target
    elif payload.node_id is not None:
        if not node_exists_in_syllabus(syllabus, payload.node_id):
            raise InvalidNodeError(payload.node_id)
        descendant_leaves = get_node_descendant_leaf_ids(syllabus, payload.node_id)
        target_set, is_completed = determine_bulk_toggle_action(
            descendant_leaf_ids=descendant_leaves,
            current_completed_ids=get_completed_leaf_ids(session, syllabus_id),
            explicit_target_state=explicit_target,
        )
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Either 'node_id' or 'leaf_ids' must be provided in bulk-toggle request.",
        )

    try:
        completed_ids = update_bulk_completion(
            session=session,
            syllabus=syllabus,
            target_leaf_ids=target_set,
            is_completed=is_completed,
            event_source="bulk_toggle",
            idempotency_key=payload.idempotency_key,
        )
        session.commit()
    except Exception:
        session.rollback()
        raise

    prog, node_prog = calculate_syllabus_progress(syllabus, completed_ids)

    return SyllabusResponse(
        syllabus=syllabus,
        completed_leaf_ids=list(completed_ids),
        progress=prog,
        node_progress=node_prog,
        warnings=warnings,
    )


@app.patch("/api/syllabus/{syllabus_id}", response_model=SyllabusResponse)
def rename_syllabus(
    syllabus_id: str,
    payload: SyllabusRenameRequest,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """Update user-editable syllabus title metadata."""
    get_verified_syllabus(syllabus_id, current_user=current_user, session=session)

    try:
        updated_rec = update_syllabus_title(session, syllabus_id, payload.title)
        session.commit()
    except Exception:
        session.rollback()
        raise

    syllabus = HierarchicalSyllabus.model_validate(json.loads(str(updated_rec.hierarchy_json)))
    warnings = json.loads(str(updated_rec.warnings_json)) if updated_rec.warnings_json else []
    completed_ids = get_completed_leaf_ids(session, syllabus_id)
    prog, node_prog = calculate_syllabus_progress(syllabus, completed_ids)

    return SyllabusResponse(
        syllabus=syllabus,
        completed_leaf_ids=list(completed_ids),
        progress=prog,
        node_progress=node_prog,
        warnings=warnings,
    )


@app.delete("/api/syllabus/{syllabus_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_syllabus(
    syllabus_id: str,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """Delete a syllabus and its completion records transactionally."""
    rec = get_verified_syllabus(syllabus_id, current_user=current_user, session=session)
    try:
        delete_syllabus(session, syllabus_id, user_id=rec.user_id)
        session.commit()
    except Exception:
        session.rollback()
        raise
    return None


# --- Study Pacing & Exam Deadline Engine Endpoints ---

@app.get("/api/syllabus/{syllabus_id}/pacing", response_model=SyllabusPacingSummaryResponse)
def get_syllabus_pacing_summary(
    syllabus_id: str,
    session: Session = Depends(get_db),
):
    """Retrieve pacing metrics for all active subject and semester deadlines in a syllabus."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    syllabus = HierarchicalSyllabus.model_validate(json.loads(str(rec.hierarchy_json)))
    completed_ids = get_completed_leaf_ids(session, syllabus_id)
    deadline_records = get_target_deadlines(session, syllabus_id)

    deadlines_dict: Dict[str, PacingMetrics] = {}
    for d in deadline_records:
        lookup = find_node_in_syllabus(syllabus, d.node_id)
        if lookup:
            node, _ = lookup
            deadlines_dict[d.node_id] = calculate_node_pacing(
                node=node,
                completed_leaf_ids=completed_ids,
                target_date=d.target_date,
            )

    return SyllabusPacingSummaryResponse(
        syllabus_id=syllabus_id,
        deadlines=deadlines_dict,
    )


@app.post("/api/syllabus/{syllabus_id}/deadline", response_model=PacingMetrics)
def set_or_update_target_deadline(
    syllabus_id: str,
    payload: SetTargetDateRequest,
    session: Session = Depends(get_db),
):
    """Register or atomically update a target completion deadline for a Subject or Semester."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    syllabus = HierarchicalSyllabus.model_validate(json.loads(str(rec.hierarchy_json)))

    lookup = find_node_in_syllabus(syllabus, payload.node_id)
    if not lookup:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Node '{payload.node_id}' not found in syllabus '{syllabus_id}'",
        )

    node, actual_type = lookup
    if actual_type != payload.node_type:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Node type mismatch: payload specified '{payload.node_type}', but target node '{payload.node_id}' is a '{actual_type}'",
        )

    if actual_type == "subject" and not is_subject_enrolled(node):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Cannot set deadline on non-enrolled or excluded elective subject '{payload.node_id}'",
        )

    try:
        deadline_rec = upsert_target_deadline(
            session=session,
            syllabus_id=syllabus_id,
            node_id=payload.node_id,
            node_type=payload.node_type,
            target_date=payload.target_date,
        )
        session.commit()
    except Exception:
        session.rollback()
        raise

    completed_ids = get_completed_leaf_ids(session, syllabus_id)
    return calculate_node_pacing(
        node=node,
        completed_leaf_ids=completed_ids,
        target_date=deadline_rec.target_date,
    )


@app.delete("/api/syllabus/{syllabus_id}/deadline/{node_id}")
def clear_target_deadline(
    syllabus_id: str,
    node_id: str,
    session: Session = Depends(get_db),
):
    """Idempotently clear a target completion deadline for a Subject or Semester."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    try:
        delete_target_deadline(session, syllabus_id, node_id)
        session.commit()
    except Exception:
        session.rollback()
        raise

    return {
        "status": "cleared",
        "node_id": node_id,
    }


# --- Option-B: Topic Notes Endpoints ---

@app.get("/api/syllabus/{syllabus_id}/notes", response_model=List[NoteResponse])
def get_all_notes_for_syllabus(
    syllabus_id: str,
    session: Session = Depends(get_db),
):
    """Retrieve all topic notes for a syllabus."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    notes = get_all_syllabus_notes(session, syllabus_id)
    return [
        NoteResponse(
            leaf_id=n.leaf_id,
            content=n.content,
            updated_at=n.updated_at,
        )
        for n in notes
    ]


@app.get("/api/syllabus/{syllabus_id}/notes/{leaf_id}", response_model=NoteResponse)
def get_topic_study_note(
    syllabus_id: str,
    leaf_id: str,
    session: Session = Depends(get_db),
):
    """Retrieve note for a specific topic leaf."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)
    valid_leaves = set(get_all_leaf_ids(syllabus))
    if leaf_id not in valid_leaves:
        raise InvalidLeafError(leaf_id)

    note = get_topic_note(session, syllabus_id, leaf_id)
    if not note:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No note found for topic '{leaf_id}'",
        )

    return NoteResponse(
        leaf_id=note.leaf_id,
        content=note.content,
        updated_at=note.updated_at,
    )


@app.put("/api/syllabus/{syllabus_id}/notes/{leaf_id}", response_model=NoteResponse)
def save_topic_study_note(
    syllabus_id: str,
    leaf_id: str,
    payload: SaveNoteRequest,
    session: Session = Depends(get_db),
):
    """Create or update persistent Markdown study note for a topic leaf."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)
    valid_leaves = set(get_all_leaf_ids(syllabus))
    if leaf_id not in valid_leaves:
        raise InvalidLeafError(leaf_id)

    try:
        note = upsert_topic_note(
            session=session,
            syllabus_id=syllabus_id,
            leaf_id=leaf_id,
            content=payload.content,
        )
        session.commit()
    except Exception:
        session.rollback()
        raise

    return NoteResponse(
        leaf_id=note.leaf_id,
        content=note.content,
        updated_at=note.updated_at,
    )


@app.delete("/api/syllabus/{syllabus_id}/notes/{leaf_id}")
def delete_topic_study_note(
    syllabus_id: str,
    leaf_id: str,
    session: Session = Depends(get_db),
):
    """Delete a topic study note."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    deleted = delete_topic_note(session, syllabus_id, leaf_id)
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No note found for topic '{leaf_id}'",
        )

    session.commit()
    return {"status": "deleted", "leaf_id": leaf_id}


# --- Option-B: Learning Resources Endpoints ---

@app.get("/api/syllabus/{syllabus_id}/resources", response_model=List[ResourceResponse])
def get_resources_for_syllabus(
    syllabus_id: str,
    node_id: Optional[str] = Query(default=None),
    node_type: Optional[str] = Query(default=None),
    session: Session = Depends(get_db),
):
    """Retrieve learning resources attached to subtopics or modules."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    resources = get_topic_resources(session, syllabus_id, node_id=node_id, node_type=node_type)
    return [
        ResourceResponse(
            id=r.id,
            node_id=r.node_id,
            node_type=r.node_type,
            title=r.title,
            url=r.url,
            resource_type=r.resource_type,
            created_at=r.created_at,
        )
        for r in resources
    ]


@app.post("/api/syllabus/{syllabus_id}/resources", response_model=ResourceResponse, status_code=status.HTTP_201_CREATED)
def add_resource_to_syllabus(
    syllabus_id: str,
    payload: AddResourceRequest,
    session: Session = Depends(get_db),
):
    """Attach a learning resource (YouTube, Docs, Slides, GitHub, Link) to a subtopic or module."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)

    if payload.node_type == "subtopic":
        valid_leaves = set(get_all_leaf_ids(syllabus))
        if payload.node_id not in valid_leaves:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Subtopic '{payload.node_id}' not found in syllabus",
            )
    elif payload.node_type == "module":
        valid_modules = {
            m.id
            for yr in syllabus.years
            for sem in yr.semesters
            for s in sem.subjects
            for m in s.modules
        }
        if payload.node_id not in valid_modules:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Module '{payload.node_id}' not found in syllabus",
            )
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Invalid node_type '{payload.node_type}'",
        )

    try:
        res = add_topic_resource(
            session=session,
            syllabus_id=syllabus_id,
            node_id=payload.node_id,
            node_type=payload.node_type,
            title=payload.title,
            url=payload.url,
            resource_type=payload.resource_type,
        )
        session.commit()
    except Exception:
        session.rollback()
        raise

    return ResourceResponse(
        id=res.id,
        node_id=res.node_id,
        node_type=res.node_type,
        title=res.title,
        url=res.url,
        resource_type=res.resource_type,
        created_at=res.created_at,
    )


@app.delete("/api/syllabus/{syllabus_id}/resources/{resource_id}")
def delete_resource_from_syllabus(
    syllabus_id: str,
    resource_id: int,
    session: Session = Depends(get_db),
):
    """Delete a learning resource."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    deleted = delete_topic_resource(session, syllabus_id, resource_id)
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Resource '{resource_id}' not found",
        )

    session.commit()
    return {"status": "deleted", "resource_id": resource_id}


# --- Option-B: Export, Backup & Restore Endpoints ---

@app.get("/api/syllabus/{syllabus_id}/export/markdown")
def export_syllabus_markdown(
    syllabus_id: str,
    include_notes: bool = Query(default=True),
    include_resources: bool = Query(default=True),
    include_pacing: bool = Query(default=True),
    enrolled_only: bool = Query(default=True),
    session: Session = Depends(get_db),
):
    """Export complete syllabus as a hierarchical Markdown checklist."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)
    completed_ids = get_completed_leaf_ids(session, syllabus_id)

    notes = get_all_syllabus_notes(session, syllabus_id)
    notes_map = {n.leaf_id: n.content for n in notes}

    resources = get_all_syllabus_resources(session, syllabus_id)

    deadlines = get_target_deadlines(session, syllabus_id)
    deadlines_map = {d.node_id: d for d in deadlines}

    options = ExportOptions(
        include_notes=include_notes,
        include_resources=include_resources,
        include_pacing=include_pacing,
        enrolled_only=enrolled_only,
    )

    md_content = generate_markdown_export(
        syllabus=syllabus,
        completed_leaf_ids=completed_ids,
        notes_map=notes_map,
        resources_list=resources,
        deadlines_map=deadlines_map,
        options=options,
    )

    slug = re.sub(r"[^a-zA-Z0-9_\-]", "_", syllabus.title).strip("_") or "syllabus"
    filename = f"{slug}.md"

    return Response(
        content=md_content,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/syllabus/{syllabus_id}/export/json")
def export_syllabus_json(
    syllabus_id: str,
    include_notes: bool = Query(default=True),
    include_resources: bool = Query(default=True),
    include_pacing: bool = Query(default=True),
    enrolled_only: bool = Query(default=True),
    session: Session = Depends(get_db),
):
    """Export portable, versioned JSON backup envelope (Schema 2.2)."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)
    completed_ids = get_completed_leaf_ids(session, syllabus_id)

    notes = get_all_syllabus_notes(session, syllabus_id)
    notes_map = {n.leaf_id: n.content for n in notes}

    resources = get_all_syllabus_resources(session, syllabus_id)

    deadlines = get_target_deadlines(session, syllabus_id)
    deadlines_map = {d.node_id: d for d in deadlines}

    revisions = get_all_revision_schedules(session, syllabus_id)
    academic_plans = get_subject_academic_plans(session, syllabus_id)
    flashcards = get_study_flashcards(session, syllabus_id)
    practice_questions = get_practice_questions(session, syllabus_id)

    options = ExportOptions(
        include_notes=include_notes,
        include_resources=include_resources,
        include_pacing=include_pacing,
        enrolled_only=enrolled_only,
    )

    backup_dict = build_json_backup(
        syllabus=syllabus,
        completed_leaf_ids=completed_ids,
        notes_map=notes_map,
        resources_list=resources,
        deadlines_map=deadlines_map,
        options=options,
        revision_schedules=revisions,
        academic_plans=academic_plans,
        flashcards=flashcards,
        practice_questions=practice_questions,
    )

    slug = re.sub(r"[^a-zA-Z0-9_\-]", "_", syllabus.title).strip("_") or "syllabus"
    filename = f"{slug}_backup.json"

    return Response(
        content=json.dumps(backup_dict, indent=2),
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/api/syllabus/{syllabus_id}/export/archive")
def export_syllabus_archive(
    syllabus_id: str,
    payload: Optional[ArchiveExportRequest] = None,
    session: Session = Depends(get_db),
):
    """Export complete Schema 2.2 academic archive, with optional AES-256-GCM passphrase encryption."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)
    completed_ids = get_completed_leaf_ids(session, syllabus_id)

    notes = get_all_syllabus_notes(session, syllabus_id)
    notes_map = {n.leaf_id: n.content for n in notes}

    resources = get_all_syllabus_resources(session, syllabus_id)

    deadlines = get_target_deadlines(session, syllabus_id)
    deadlines_map = {d.node_id: d for d in deadlines}

    revisions = get_all_revision_schedules(session, syllabus_id)
    academic_plans = get_subject_academic_plans(session, syllabus_id)
    flashcards = get_study_flashcards(session, syllabus_id)
    practice_questions = get_practice_questions(session, syllabus_id)

    opts = payload if payload else ArchiveExportRequest()
    options = ExportOptions(
        include_notes=opts.include_notes,
        include_resources=opts.include_resources,
        include_pacing=opts.include_pacing,
        enrolled_only=opts.enrolled_only,
    )

    backup_dict = build_json_backup(
        syllabus=syllabus,
        completed_leaf_ids=completed_ids,
        notes_map=notes_map,
        resources_list=resources,
        deadlines_map=deadlines_map,
        options=options,
        revision_schedules=revisions,
        academic_plans=academic_plans,
        flashcards=flashcards,
        practice_questions=practice_questions,
    )

    if payload and payload.passphrase and payload.passphrase.strip():
        try:
            envelope = encrypt_archive_payload(
                plaintext_json=json.dumps(backup_dict),
                passphrase=payload.passphrase,
            )
            return JSONResponse(content=envelope)
        except ValueError as ve:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(ve),
            )

    return JSONResponse(content=backup_dict)


@app.get("/api/syllabus/{syllabus_id}/export/html")
def export_syllabus_html(
    syllabus_id: str,
    include_notes: bool = Query(default=True),
    include_resources: bool = Query(default=True),
    include_pacing: bool = Query(default=True),
    enrolled_only: bool = Query(default=True),
    session: Session = Depends(get_db),
):
    """Export self-contained, printable HTML report with print styles and XSS defense."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)
    completed_ids = get_completed_leaf_ids(session, syllabus_id)

    notes = get_all_syllabus_notes(session, syllabus_id)
    notes_map = {n.leaf_id: n.content for n in notes}

    resources = get_all_syllabus_resources(session, syllabus_id)

    deadlines = get_target_deadlines(session, syllabus_id)
    deadlines_map = {d.node_id: d for d in deadlines}

    options = ExportOptions(
        include_notes=include_notes,
        include_resources=include_resources,
        include_pacing=include_pacing,
        enrolled_only=enrolled_only,
    )

    html_content = generate_html_report(
        syllabus=syllabus,
        completed_leaf_ids=completed_ids,
        notes_map=notes_map,
        resources_list=resources,
        deadlines_map=deadlines_map,
        options=options,
    )

    return Response(
        content=html_content,
        media_type="text/html; charset=utf-8",
    )


# ===========================================================================
# Phase 14 Cycle A: RFC 5545 iCalendar Export & Secure Subscribable Feeds
# ===========================================================================

@app.get("/api/syllabus/{syllabus_id}/export/ics")
def export_syllabus_ics(
    syllabus_id: str,
    include_deadlines: bool = Query(default=True),
    include_revisions: bool = Query(default=True),
    include_completed: bool = Query(default=False),
    session: Session = Depends(get_db),
):
    """Export syllabus examination deadlines and SM-2 revision schedule as RFC 5545 iCalendar."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)
    completed_ids = get_completed_leaf_ids(session, syllabus_id)
    deadlines = get_target_deadlines(session, syllabus_id)
    revisions = get_active_revision_schedules(session, syllabus_id)

    ics_content = build_syllabus_ics(
        syllabus_id=syllabus.id,
        syllabus_title=syllabus.title,
        hierarchy=syllabus,
        deadlines=deadlines,
        revisions=revisions,
        completed_leaf_ids=completed_ids,
        include_deadlines=include_deadlines,
        include_revisions=include_revisions,
        include_completed=include_completed,
    )

    slug = re.sub(r"[^a-zA-Z0-9_\-]", "_", syllabus.title).strip("_") or "syllabus"
    filename = f"{slug}_schedule.ics"

    return Response(
        content=ics_content,
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/api/syllabus/{syllabus_id}/calendar/feed-token", response_model=CalendarFeedTokenResponse)
def generate_calendar_feed_token(
    syllabus_id: str,
    request: Request,
    session: Session = Depends(get_db),
):
    """Generate or rotate a secure random 256-bit subscription token for live calendar synchronization."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()

    try:
        updated_rec = set_syllabus_feed_token(session, syllabus_id, token_hash)
        session.commit()
    except Exception:
        session.rollback()
        raise

    if settings.PUBLIC_BASE_URL:
        base_url = settings.PUBLIC_BASE_URL.rstrip("/")
    else:
        base_url = str(request.base_url).rstrip("/")

    feed_url = f"{base_url}/api/calendar/feed/{raw_token}.ics"

    return CalendarFeedTokenResponse(
        feed_url=feed_url,
        enabled=True,
        created_at=updated_rec.calendar_feed_created_at,
    )


@app.delete("/api/syllabus/{syllabus_id}/calendar/feed-token")
def revoke_calendar_feed_token(
    syllabus_id: str,
    session: Session = Depends(get_db),
):
    """Revoke and invalidate the calendar feed subscription for a syllabus."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    try:
        revoke_syllabus_feed_token(session, syllabus_id)
        session.commit()
    except Exception:
        session.rollback()
        raise

    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content={"success": True, "message": "Calendar feed subscription revoked."},
    )


@app.get("/api/calendar/feed/{token}.ics")
def get_public_calendar_feed(
    token: str,
    include_deadlines: bool = Query(default=True),
    include_revisions: bool = Query(default=True),
    include_completed: bool = Query(default=False),
    session: Session = Depends(get_db),
):
    """Public token-authenticated calendar feed for Google Calendar, Apple Calendar, and Outlook."""
    token_clean = token.strip()
    if not token_clean or len(token_clean) < 16:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Calendar feed not found or disabled.",
        )

    token_hash = hashlib.sha256(token_clean.encode("utf-8")).hexdigest()
    rec = get_syllabus_by_feed_token_hash(session, token_hash)

    if not rec or not rec.calendar_feed_enabled or not rec.calendar_feed_token_hash:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Calendar feed not found or disabled.",
        )

    if not hmac.compare_digest(rec.calendar_feed_token_hash, token_hash):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Calendar feed not found or disabled.",
        )

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)
    completed_ids = get_completed_leaf_ids(session, rec.id)
    deadlines = get_target_deadlines(session, rec.id)
    revisions = get_active_revision_schedules(session, rec.id)

    ics_content = build_syllabus_ics(
        syllabus_id=rec.id,
        syllabus_title=syllabus.title,
        hierarchy=syllabus,
        deadlines=deadlines,
        revisions=revisions,
        completed_leaf_ids=completed_ids,
        include_deadlines=include_deadlines,
        include_revisions=include_revisions,
        include_completed=include_completed,
    )

    return Response(
        content=ics_content,
        media_type="text/calendar; charset=utf-8",
        headers={
            "Cache-Control": "private, no-cache, max-age=300",
        },
    )


# ===========================================================================
# Phase 15 Cycle B: Revocable Read-Only Shareable Progress Links
# ===========================================================================

def is_safe_resource_url(url: str) -> bool:
    """Validate resource URL for public safety: strictly http/https, no userinfo, no credential query params."""
    if not url or not isinstance(url, str):
        return False
    clean = url.strip()
    try:
        parsed = urlparse(clean)
        if parsed.scheme.lower() not in ("http", "https"):
            return False
        if not parsed.netloc:
            return False
        if parsed.username or parsed.password or "@" in parsed.netloc:
            return False
        q_lower = parsed.query.lower()
        secret_keys = ["token=", "key=", "secret=", "password=", "passwd=", "api_key=", "auth=", "access_token=", "bearer="]
        if any(sk in q_lower for sk in secret_keys):
            return False
        return True
    except Exception:
        return False


def resolve_frontend_base_url(request: Request) -> str:
    """Resolve trusted frontend base URL for share link generation."""
    if settings.PUBLIC_BASE_URL:
        return settings.PUBLIC_BASE_URL.rstrip("/")
    origin = request.headers.get("origin") or ""
    if origin and origin.rstrip("/") in settings.cors_origins_list:
        return origin.rstrip("/")
    referer = request.headers.get("referer") or ""
    if referer:
        try:
            parsed = urlparse(referer)
            ref_origin = f"{parsed.scheme}://{parsed.netloc}".rstrip("/")
            if ref_origin in settings.cors_origins_list:
                return ref_origin
        except Exception:
            pass
    return str(request.base_url).rstrip("/")


@app.post("/api/syllabus/{syllabus_id}/share-link", response_model=ShareLinkResponse)
def generate_share_link(
    syllabus_id: str,
    request: Request,
    payload: Optional[ShareLinkCreateRequest] = None,
    session: Session = Depends(get_db),
):
    """Generate or rotate a secure random 256-bit token for read-only public progress sharing."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    include_resources = payload.include_resources if payload else False

    try:
        updated_rec = set_syllabus_share_token(
            session=session,
            syllabus_id=syllabus_id,
            token_hash=token_hash,
            include_resources=include_resources,
        )
        session.commit()
    except Exception:
        session.rollback()
        raise

    base_url = resolve_frontend_base_url(request)
    share_url = f"{base_url}/?share={raw_token}"

    return ShareLinkResponse(
        share_url=share_url,
        token=raw_token,
        include_resources=updated_rec.share_include_resources,
        created_at=updated_rec.share_created_at,
    )


@app.get("/api/syllabus/{syllabus_id}/share-link", response_model=ShareLinkStatusResponse)
def get_share_link_status(
    syllabus_id: str,
    session: Session = Depends(get_db),
):
    """Retrieve non-sensitive share link status information for syllabus owner."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    return ShareLinkStatusResponse(
        share_enabled=bool(rec.share_enabled),
        include_resources=bool(rec.share_include_resources),
        created_at=rec.share_created_at if rec.share_enabled else None,
    )


@app.delete("/api/syllabus/{syllabus_id}/share-link", status_code=status.HTTP_204_NO_CONTENT)
def revoke_share_link(
    syllabus_id: str,
    session: Session = Depends(get_db),
):
    """Revoke and invalidate public read-only share token for a syllabus."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    try:
        revoke_syllabus_share_token(session, syllabus_id)
        session.commit()
    except Exception:
        session.rollback()
        raise

    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get(
    "/api/shared/{token}",
    response_model=SharedSyllabusSnapshot,
    responses={
        404: {"description": "Shared syllabus progress link not found or revoked."},
    },
)
def get_shared_syllabus(
    token: str,
    response: Response,
    session: Session = Depends(get_db),
):
    """Public read-only snapshot endpoint authenticated solely by high-entropy share token."""
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
    response.headers["Referrer-Policy"] = "no-referrer"

    token_clean = token.strip()
    if not token_clean or len(token_clean) < 16:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Shared syllabus progress link not found or disabled.",
        )

    token_hash = hashlib.sha256(token_clean.encode("utf-8")).hexdigest()
    rec = get_syllabus_by_share_token_hash(session, token_hash)

    if not rec or not rec.share_enabled or not rec.share_token_hash:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Shared syllabus progress link not found or disabled.",
        )

    if not hmac.compare_digest(rec.share_token_hash, token_hash):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Shared syllabus progress link not found or disabled.",
        )

    try:
        raw_data = json.loads(str(rec.hierarchy_json))
        syllabus = HierarchicalSyllabus.model_validate(raw_data)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Shared syllabus progress link not found or disabled.",
        )

    completed_ids = get_completed_leaf_ids(session, rec.id)
    prog, node_progress = calculate_syllabus_progress(syllabus, completed_ids)
    analytics_data = compute_syllabus_analytics(session, syllabus)

    analytics_summary = SharedProgressAnalytics(
        overall_percentage=prog.progress_percent,
        completed_leaves=prog.completed_leaves,
        total_leaves=prog.total_leaves,
        total_focus_minutes=analytics_data.total_focus_minutes,
        current_streak_days=analytics_data.streak.current_streak,
    )

    enrolled_node_ids: Set[str] = set()
    shared_years: List[SharedAcademicYear] = []

    for yr in syllabus.years:
        yr_prog = node_progress.get(
            yr.id,
            ProgressSummary(total_leaves=0, completed_leaves=0, progress_percent=0.0),
        )
        shared_semesters: List[SharedSemester] = []

        for sem in yr.semesters:
            sem_prog = node_progress.get(
                sem.id,
                ProgressSummary(total_leaves=0, completed_leaves=0, progress_percent=0.0),
            )
            shared_subjects: List[SharedSubject] = []

            for subj in sem.subjects:
                if not is_subject_enrolled(subj):
                    continue

                subj_prog = node_progress.get(
                    subj.id,
                    ProgressSummary(total_leaves=0, completed_leaves=0, progress_percent=0.0),
                )
                shared_modules: List[SharedModule] = []

                for mod in subj.modules:
                    enrolled_node_ids.add(mod.id)
                    mod_prog = node_progress.get(
                        mod.id,
                        ProgressSummary(total_leaves=0, completed_leaves=0, progress_percent=0.0),
                    )
                    shared_subtopics: List[SharedSubtopic] = []

                    for top in mod.topics:
                        enrolled_node_ids.add(top.id)
                        shared_subtopics.append(
                            SharedSubtopic(
                                id=top.id,
                                title=top.title,
                                completed=(top.id in completed_ids),
                                order_index=top.order_index,
                            )
                        )

                    shared_modules.append(
                        SharedModule(
                            id=mod.id,
                            title=mod.title,
                            module_number=mod.module_number,
                            completed_leaves=mod_prog.completed_leaves,
                            total_leaves=mod_prog.total_leaves,
                            progress_percent=mod_prog.progress_percent,
                            topics=shared_subtopics,
                            order_index=mod.order_index,
                        )
                    )

                shared_subjects.append(
                    SharedSubject(
                        id=subj.id,
                        code=subj.code,
                        title=subj.title,
                        credits=subj.credits,
                        is_lab=subj.is_lab,
                        is_elective=subj.is_elective,
                        elective_group=subj.elective_group,
                        is_enrolled=subj.is_enrolled,
                        completed_leaves=subj_prog.completed_leaves,
                        total_leaves=subj_prog.total_leaves,
                        progress_percent=subj_prog.progress_percent,
                        modules=shared_modules,
                        order_index=subj.order_index,
                    )
                )

            shared_semesters.append(
                SharedSemester(
                    id=sem.id,
                    title=sem.title,
                    semester_number=sem.semester_number,
                    completed_leaves=sem_prog.completed_leaves,
                    total_leaves=sem_prog.total_leaves,
                    progress_percent=sem_prog.progress_percent,
                    subjects=shared_subjects,
                    order_index=sem.order_index,
                )
            )

        shared_years.append(
            SharedAcademicYear(
                id=yr.id,
                title=yr.title,
                year_number=yr.year_number,
                completed_leaves=yr_prog.completed_leaves,
                total_leaves=yr_prog.total_leaves,
                progress_percent=yr_prog.progress_percent,
                semesters=shared_semesters,
                order_index=yr.order_index,
            )
        )

    shared_resources: Optional[List[SharedResourceItem]] = None
    if rec.share_include_resources:
        db_resources = get_all_syllabus_resources(session, rec.id)
        valid_resources: List[SharedResourceItem] = []
        for r in db_resources:
            if r.node_id not in enrolled_node_ids:
                continue
            if not is_safe_resource_url(r.url):
                continue
            valid_resources.append(
                SharedResourceItem(
                    id=r.id,
                    node_id=r.node_id,
                    node_type=r.node_type,
                    title=r.title,
                    url=r.url,
                    resource_type=r.resource_type,
                )
            )
        shared_resources = valid_resources

    return SharedSyllabusSnapshot(
        title=syllabus.title,
        created_at=rec.created_at.isoformat() if rec.created_at else None,
        updated_at=rec.updated_at.isoformat() if rec.updated_at else None,
        years=shared_years,
        analytics=analytics_summary,
        resources=shared_resources,
    )



@app.post("/api/syllabus/restore-backup", response_model=BackupRestoreResult)
async def restore_syllabus_backup_endpoint(
    request: Request,
    session: Session = Depends(get_db),
):
    """Restore a syllabus from a portable JSON backup file or JSON payload."""
    content_type = request.headers.get("content-type", "")

    backup_payload: Dict[str, Any] = {}
    mode = "clone"
    target_syllabus_id = None
    passphrase: Optional[str] = None

    if "multipart/form-data" in content_type:
        form = await request.form()
        uploaded_file = form.get("file")
        if not uploaded_file or not hasattr(uploaded_file, "read"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Form data missing 'file' upload",
            )
        file_bytes = await uploaded_file.read()
        try:
            backup_payload = json.loads(file_bytes.decode("utf-8"))
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Uploaded file is not valid JSON",
            )
        mode = form.get("mode", "clone")
        target_syllabus_id = form.get("target_syllabus_id")
        passphrase = form.get("passphrase")
    else:
        try:
            body = await request.json()
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Request body must be valid JSON",
            )
        if "backup_data" in body:
            backup_payload = body["backup_data"]
            mode = body.get("mode", "clone")
            target_syllabus_id = body.get("target_syllabus_id")
            passphrase = body.get("passphrase")
        elif "backup" in body:
            backup_payload = body["backup"]
            mode = body.get("mode", "clone")
            target_syllabus_id = body.get("target_syllabus_id")
            passphrase = body.get("passphrase")
        else:
            backup_payload = body
            mode = body.get("mode", "clone") if "mode" in body else "clone"
            target_syllabus_id = body.get("target_syllabus_id")
            passphrase = body.get("passphrase")

    # Encrypted envelope authentication & decryption
    if is_encrypted_archive(backup_payload):
        if not passphrase or not passphrase.strip():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={
                    "code": "PASSPHRASE_REQUIRED",
                    "message": "This archive is encrypted. Enter its passphrase to continue.",
                },
            )
        try:
            plaintext_json = decrypt_archive_payload(backup_payload, passphrase)
            backup_payload = json.loads(plaintext_json)
        except ArchiveDecryptionError:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "code": "INVALID_PASSPHRASE_OR_CORRUPT_ARCHIVE",
                    "message": "Failed to decrypt archive. Invalid passphrase or corrupt archive.",
                },
            )

    try:
        result = restore_backup(
            session=session,
            backup_data=backup_payload,
            mode=mode,
            target_syllabus_id=target_syllabus_id,
        )
        session.commit()
        return result
    except (HierarchyValidationError, SyllabusNotFoundError) as e:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(e))
    except Exception as e:
        session.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to restore backup: {str(e)}",
        )


# --- Phase 12: Study Analytics & Spaced-Repetition Revision Endpoints ---

@app.get("/api/syllabus/{syllabus_id}/analytics", response_model=SyllabusAnalyticsResponse)
def get_syllabus_analytics(
    syllabus_id: str,
    reference_date: Optional[str] = Query(default=None, description="Optional YYYY-MM-DD reference date"),
    session: Session = Depends(get_db),
):
    """Retrieve comprehensive study analytics, velocity history, streak metrics, and revision queue stats."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)

    parsed_ref_date = date.fromisoformat(reference_date) if reference_date else None
    return compute_syllabus_analytics(
        session=session,
        syllabus=syllabus,
        reference_date=parsed_ref_date,
    )


@app.get("/api/syllabus/{syllabus_id}/revisions/due", response_model=DueRevisionsResponse)
def get_due_revisions_endpoint(
    syllabus_id: str,
    include_upcoming: bool = Query(default=False, description="Include upcoming reviews scheduled within 7 days"),
    limit: int = Query(default=50, ge=1, le=200),
    reference_date: Optional[str] = Query(default=None, description="Optional YYYY-MM-DD reference date"),
    session: Session = Depends(get_db),
):
    """Retrieve enrolled subtopic leaves currently due or upcoming for spaced-repetition review."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)

    parsed_ref_date = date.fromisoformat(reference_date) if reference_date else None
    return get_due_revisions(
        session=session,
        syllabus=syllabus,
        include_upcoming=include_upcoming,
        limit=limit,
        reference_date=parsed_ref_date,
    )


@app.post("/api/syllabus/{syllabus_id}/revisions/{leaf_id}/review", response_model=ReviewRatingResponse)
def submit_revision_review(
    syllabus_id: str,
    leaf_id: str,
    payload: ReviewRatingRequest,
    session: Session = Depends(get_db),
):
    """Submit a recall quality rating (1-4) for a spaced-repetition review."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    client_date = date.fromisoformat(payload.client_review_date) if payload.client_review_date else None

    try:
        response = record_revision_review(
            session=session,
            syllabus_id=syllabus_id,
            leaf_id=leaf_id,
            quality=payload.quality,
            idempotency_key=payload.idempotency_key,
            client_review_date=client_date,
        )
        session.commit()
        return response
    except HTTPException:
        session.rollback()
        raise
    except Exception:
        session.rollback()
        raise


# =========================================================================
# Phase 13 — Cycle A: Academic Planning & Multi-Syllabus Comparison Endpoints
# =========================================================================

@app.get("/api/syllabus/{syllabus_id}/academic-plan", response_model=AcademicPlanResponse)
def get_academic_plan_endpoint(
    syllabus_id: str,
    session: Session = Depends(get_db),
):
    """Retrieve full credit workload analytics, scale-specific GPA projections, and subject plans."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)
    completed_ids = set(get_completed_leaf_ids(session, syllabus_id))

    return compute_credit_and_gpa_plan(
        session=session,
        syllabus=syllabus,
        completed_leaf_ids=completed_ids,
    )


@app.put(
    "/api/syllabus/{syllabus_id}/subjects/{subject_id}/academic-plan",
    response_model=AcademicPlanResponse,
)
def update_subject_academic_plan_endpoint(
    syllabus_id: str,
    subject_id: str,
    payload: SubjectAcademicPlanUpdate,
    session: Session = Depends(get_db),
):
    """Configure or clear manual credit overrides and target grade points for a subject."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    raw_data = json.loads(str(rec.hierarchy_json))
    syllabus = HierarchicalSyllabus.model_validate(raw_data)

    # Verify subject exists in syllabus and determine enrollment status
    target_subject: Optional[Subject] = None
    for yr in syllabus.years:
        for sem in yr.semesters:
            for s in (sem.subjects or []):
                if s.id == subject_id:
                    target_subject = s
                    break
            if target_subject:
                break
        if target_subject:
            break

    if not target_subject:
        raise HTTPException(
            status_code=404,
            detail=f"Subject '{subject_id}' not found in syllabus '{syllabus_id}'",
        )

    if not is_subject_enrolled(target_subject):
        raise HTTPException(
            status_code=400,
            detail=f"Subject '{target_subject.title}' is an excluded elective and cannot be configured in the active academic plan.",
        )

    try:
        upsert_subject_academic_plan(
            session=session,
            syllabus_id=syllabus_id,
            subject_id=subject_id,
            credit_override=payload.credit_override,
            target_grade_points=payload.target_grade_points,
            grade_scale=payload.grade_scale,
        )
        session.commit()
    except Exception:
        session.rollback()
        raise

    completed_ids = set(get_completed_leaf_ids(session, syllabus_id))
    return compute_credit_and_gpa_plan(
        session=session,
        syllabus=syllabus,
        completed_leaf_ids=completed_ids,
    )


@app.post("/api/syllabi/compare", response_model=SyllabusComparisonResponse)
def compare_syllabi_endpoint(
    payload: SyllabusComparisonRequest,
    session: Session = Depends(get_db),
):
    """Compare between 2 and 4 syllabi across curriculum structure, completion, lab ratio, and credits."""
    return compare_syllabi(session=session, syllabus_ids=payload.syllabus_ids)


@app.post("/api/syllabi/compare-analysis", response_model=SyllabusComparisonAnalysisResponse)
def compare_syllabi_analysis_endpoint(
    payload: SyllabusComparisonAnalysisRequest,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """
    Phase 18 Cycle C: Directional syllabus comparison, transfer credit estimation, and prerequisite gap analyzer.
    Compares source_syllabus_id against target_syllabus_id with strict multi-tenant ownership validation.
    """
    user_id = current_user.id if current_user else None
    return analyze_curriculum_comparison(
        session=session,
        source_syllabus_id=payload.source_syllabus_id,
        target_syllabus_id=payload.target_syllabus_id,
        current_user_id=user_id,
    )


# ===========================================================================
# Phase 13 Cycle B: AI Study Assistant & Grounded Flashcards Endpoints
# ===========================================================================


@app.post(
    "/api/syllabus/{syllabus_id}/assistant/ask",
    response_model=GroundedStudyAnswer,
)
def ask_study_assistant_endpoint(
    syllabus_id: str,
    payload: StudyAssistantRequest,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """Ask a natural-language question grounded in syllabus text, personal notes, and practice questions."""
    get_verified_syllabus(syllabus_id, current_user=current_user, session=session)
    return ask_study_assistant(session=session, syllabus_id=syllabus_id, request=payload)


@app.get(
    "/api/syllabus/{syllabus_id}/flashcards",
    response_model=List[StudyFlashcardResponse],
)
def get_study_flashcards_endpoint(
    syllabus_id: str,
    leaf_id: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    session: Session = Depends(get_db),
):
    """Retrieve saved active-recall study flashcards with citation provenance."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)
    cards = get_study_flashcards(session=session, syllabus_id=syllabus_id, leaf_id=leaf_id, limit=limit, offset=offset)
    return [
        StudyFlashcardResponse(
            id=c.id or 0,
            syllabus_id=c.syllabus_id,
            leaf_id=c.leaf_id,
            front_question=c.front_question,
            back_answer=c.back_answer,
            citation_label=c.citation_label,
            source_quote=c.source_quote,
            source_type=c.source_type,  # type: ignore[arg-type]
            source_page=c.source_page,
            created_by=c.created_by,  # type: ignore[arg-type]
            created_at=c.created_at.isoformat(),
        )
        for c in cards
    ]


@app.post(
    "/api/syllabus/{syllabus_id}/topics/{leaf_id}/flashcards/generate",
    response_model=FlashcardGenerationResponse,
)
def generate_topic_flashcards_endpoint(
    syllabus_id: str,
    leaf_id: str,
    session: Session = Depends(get_db),
):
    """Generate 3 to 5 grounded active-recall flashcards for a specific Tier-5 subtopic leaf."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)
    try:
        res = generate_topic_flashcards(session=session, syllabus_id=syllabus_id, leaf_id=leaf_id)
        session.commit()
        return res
    except Exception:
        session.rollback()
        raise


@app.delete(
    "/api/syllabus/{syllabus_id}/flashcards/{card_id}",
)
def delete_study_flashcard_endpoint(
    syllabus_id: str,
    card_id: int,
    session: Session = Depends(get_db),
):
    """Delete an individual study flashcard."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)
    success = delete_study_flashcard(session=session, syllabus_id=syllabus_id, card_id=card_id)
    if not success:
        raise HTTPException(
            status_code=404,
            detail=f"Flashcard '{card_id}' not found for syllabus '{syllabus_id}'",
        )
    session.commit()
    return {"deleted": True, "card_id": card_id}


def _execute_flashcard_export(
    *,
    syllabus_id: str,
    node_id: Optional[str],
    current_user: Optional[UserRecord],
    session: Session,
    exporter_fn,
    media_type: str,
) -> Response:
    """Shared authorization, bounded export invocation, and sanitized HTTP error mapping."""
    rec = get_verified_syllabus(syllabus_id, current_user=current_user, session=session)
    user_id = current_user.id if current_user else None

    try:
        payload_bytes, filename = exporter_fn(
            session=session,
            syllabus_id=rec.id,
            node_id=node_id,
            user_id=user_id,
        )
    except SyllabusNotFoundError:
        raise
    except (FlashcardExportScopeError, EmptyFlashcardExportError) as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    except FlashcardExportTooLargeError as exc:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=str(exc),
        ) from exc
    except FlashcardExportIntegrityError as exc:
        logger.error("Flashcard export integrity failure for syllabus=%s: %s", rec.id, type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to generate flashcard export package.",
        ) from exc
    except Exception as exc:
        logger.exception("Unexpected flashcard export error for syllabus=%s: %s", rec.id, type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to export flashcards.",
        ) from exc

    return Response(
        content=payload_bytes,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/syllabus/{syllabus_id}/flashcards/export/csv")
def export_flashcards_csv_endpoint(
    syllabus_id: str,
    node_id: Optional[str] = Query(default=None),
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """Export enrolled flashcards and SM-2 metadata as UTF-8 CSV (syllabus, Subject, or Module scope)."""
    return _execute_flashcard_export(
        syllabus_id=syllabus_id,
        node_id=node_id,
        current_user=current_user,
        session=session,
        exporter_fn=export_flashcards_csv,
        media_type="text/csv; charset=utf-8",
    )


@app.get("/api/syllabus/{syllabus_id}/flashcards/export/apkg")
def export_flashcards_apkg_endpoint(
    syllabus_id: str,
    node_id: Optional[str] = Query(default=None),
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """Export enrolled flashcards as an Anki 2.1 compatible .apkg package (syllabus, Subject, or Module scope)."""
    return _execute_flashcard_export(
        syllabus_id=syllabus_id,
        node_id=node_id,
        current_user=current_user,
        session=session,
        exporter_fn=export_flashcards_apkg,
        media_type="application/octet-stream",
    )


@app.post(
    "/api/syllabus/{syllabus_id}/sessions",
    response_model=StudySessionEventResponse,
)
def create_study_session_endpoint(
    syllabus_id: str,
    payload: StudySessionCreate,
    response: Response,
    session: Session = Depends(get_db),
):
    """
    Record a completed focus study session with topic linking and idempotency protection.
    Returns HTTP 201 for newly recorded sessions, HTTP 200 for idempotent duplicates.
    """
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    try:
        event, is_created = record_study_session(
            session=session,
            syllabus_id=syllabus_id,
            node_id=payload.node_id,
            duration_minutes=payload.duration_minutes,
            mode=payload.mode,
            client_session_id=payload.client_session_id,
        )
        session.commit()
    except InvalidNodeError:
        session.rollback()
        raise
    except ValueError as e:
        session.rollback()
        err_msg = str(e)
        if "Conflicting client_session_id" in err_msg:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=err_msg,
            )
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=err_msg,
        )
    except Exception:
        session.rollback()
        raise

    if is_created:
        response.status_code = status.HTTP_201_CREATED
    else:
        response.status_code = status.HTTP_200_OK

    return StudySessionEventResponse(
        id=event.id,
        syllabus_id=event.syllabus_id,
        node_id=event.node_id,
        node_title=event.node_title,
        duration_minutes=event.duration_minutes,
        mode=event.mode,
        completed_at=event.completed_at.isoformat(),
        client_session_id=event.client_session_id,
        created_at=event.created_at.isoformat(),
        is_idempotent_duplicate=not is_created,
    )


# ===========================================================================
# Phase 15 Cycle C: Practice Question Bank Endpoints
# ===========================================================================

@app.get(
    "/api/syllabus/{syllabus_id}/questions",
    response_model=PracticeQuestionListResponse,
)
def list_practice_questions_endpoint(
    syllabus_id: str,
    node_id: Optional[str] = Query(default=None),
    session: Session = Depends(get_db),
):
    """List practice questions for a syllabus, optionally filtered by node_id."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    questions = get_practice_questions(session, syllabus_id, node_id=node_id)
    node_counts = get_practice_questions_node_counts(session, syllabus_id)

    total = len(questions)
    solved = sum(1 for q in questions if q.readiness_status == "solved")
    needs_practice = sum(1 for q in questions if q.readiness_status == "needs_practice")
    unattempted = sum(1 for q in questions if q.readiness_status == "unattempted")
    pct = round((solved / total) * 100.0, 1) if total > 0 else 0.0

    return PracticeQuestionListResponse(
        questions=[
            PracticeQuestionResponse(
                id=q.id,
                syllabus_id=q.syllabus_id,
                node_id=q.node_id,
                question_text=q.question_text,
                answer_notes=q.answer_notes,
                exam_year=q.exam_year,
                paper_label=q.paper_label,
                difficulty=q.difficulty,
                marks=q.marks,
                readiness_status=q.readiness_status,
                created_at=q.created_at,
                updated_at=q.updated_at,
            )
            for q in questions
        ],
        summary=PracticeQuestionSummary(
            total=total,
            solved=solved,
            needs_practice=needs_practice,
            unattempted=unattempted,
            readiness_percent=pct,
        ),
        node_counts=node_counts,
    )


@app.post(
    "/api/syllabus/{syllabus_id}/questions",
    response_model=PracticeQuestionResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_practice_question_endpoint(
    syllabus_id: str,
    payload: PracticeQuestionCreate,
    session: Session = Depends(get_db),
):
    """Map a new practice or past-paper question to a Tier-4 module or Tier-5 subtopic."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    # Validate that node belongs to syllabus as Tier-4 module or Tier-5 subtopic
    validate_practice_question_node(session, syllabus_id, payload.node_id)

    new_q = PracticeQuestion(
        syllabus_id=syllabus_id,
        node_id=payload.node_id,
        question_text=payload.question_text,
        answer_notes=payload.answer_notes,
        exam_year=payload.exam_year,
        paper_label=payload.paper_label,
        difficulty=payload.difficulty,
        marks=payload.marks,
        readiness_status=payload.readiness_status,
        created_at=datetime.now(timezone.utc),
        updated_at=datetime.now(timezone.utc),
    )

    try:
        created = create_practice_question(session, new_q)
        session.commit()
    except Exception:
        session.rollback()
        raise

    return PracticeQuestionResponse(
        id=created.id,
        syllabus_id=created.syllabus_id,
        node_id=created.node_id,
        question_text=created.question_text,
        answer_notes=created.answer_notes,
        exam_year=created.exam_year,
        paper_label=created.paper_label,
        difficulty=created.difficulty,
        marks=created.marks,
        readiness_status=created.readiness_status,
        created_at=created.created_at,
        updated_at=created.updated_at,
    )


@app.patch(
    "/api/syllabus/{syllabus_id}/questions/{question_id}",
    response_model=PracticeQuestionResponse,
)
def update_practice_question_endpoint(
    syllabus_id: str,
    question_id: str,
    payload: PracticeQuestionUpdate,
    session: Session = Depends(get_db),
):
    """Partially update a practice question, its solution notes, or readiness status."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    question = get_practice_question(session, syllabus_id, question_id)
    if not question:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Practice question '{question_id}' not found in syllabus '{syllabus_id}'",
        )

    update_data = payload.model_dump(exclude_unset=True)
    try:
        updated = update_practice_question(session, question, **update_data)
        session.commit()
    except Exception:
        session.rollback()
        raise

    return PracticeQuestionResponse(
        id=updated.id,
        syllabus_id=updated.syllabus_id,
        node_id=updated.node_id,
        question_text=updated.question_text,
        answer_notes=updated.answer_notes,
        exam_year=updated.exam_year,
        paper_label=updated.paper_label,
        difficulty=updated.difficulty,
        marks=updated.marks,
        readiness_status=updated.readiness_status,
        created_at=updated.created_at,
        updated_at=updated.updated_at,
    )


@app.delete(
    "/api/syllabus/{syllabus_id}/questions/{question_id}",
)
def delete_practice_question_endpoint(
    syllabus_id: str,
    question_id: str,
    session: Session = Depends(get_db),
):
    """Delete an individual practice question."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    success = delete_practice_question(session, syllabus_id, question_id)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Practice question '{question_id}' not found in syllabus '{syllabus_id}'",
        )
    session.commit()
    return {"deleted": True, "question_id": question_id}


@app.get(
    "/api/syllabus/{syllabus_id}/questions/readiness",
    response_model=ExamReadinessAnalyticsResponse,
)
def get_exam_readiness_endpoint(
    syllabus_id: str,
    session: Session = Depends(get_db),
):
    """Get exam readiness analytics aggregated across enrolled subjects and broken down by subject."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    analytics = get_exam_readiness_analytics(session, syllabus_id)
    return ExamReadinessAnalyticsResponse.model_validate(analytics)


# ===========================================================================
# Phase 16 — AI Question Generator & Smart Daily Study Agenda Endpoints
# ===========================================================================

@app.post(
    "/api/syllabus/{syllabus_id}/questions/generate",
    response_model=GeneratePracticeQuestionsResponse,
    status_code=status.HTTP_201_CREATED,
)
def generate_practice_questions_endpoint(
    syllabus_id: str,
    payload: GeneratePracticeQuestionsRequest,
    session: Session = Depends(get_db),
):
    """
    Generate grounded exam-oriented practice questions for a Tier-4 Module or Tier-5 Subtopic.
    Employs zero-hallucination source grounding with automatic deterministic offline fallback.
    """
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    created_questions, mode, warnings = generate_grounded_practice_questions(
        session=session,
        syllabus_id=syllabus_id,
        node_id=payload.node_id,
        count=payload.count,
        difficulty=payload.difficulty,
        paper_label=payload.paper_label,
        exam_year=payload.exam_year,
    )
    session.commit()

    return GeneratePracticeQuestionsResponse(
        generated_count=len(created_questions),
        questions=[
            PracticeQuestionResponse(
                id=q.id,
                syllabus_id=q.syllabus_id,
                node_id=q.node_id,
                question_text=q.question_text,
                answer_notes=q.answer_notes,
                exam_year=q.exam_year,
                paper_label=q.paper_label,
                difficulty=q.difficulty,
                marks=q.marks,
                readiness_status=q.readiness_status,
                source_quote=q.source_quote,
                created_by=q.created_by,
                created_at=q.created_at,
                updated_at=q.updated_at,
            )
            for q in created_questions
        ],
        generation_mode=mode,
        warnings=warnings,
    )


@app.get(
    "/api/agenda/master",
    response_model=MasterDailyAgendaResponse,
)
def get_master_daily_agenda_endpoint(
    daily_minutes: int = Query(default=90, ge=30, le=360),
    syllabus_ids: Optional[str] = Query(default=None),
    session: Session = Depends(get_db),
):
    """
    Compute a deterministic, prioritized multi-syllabus master daily study agenda.
    Aggregates urgent deadlines (P1), due SM-2 reviews (P2), recent low mock exam scores (P3),
    and weak practice questions (P4) across all active syllabi into 25m Pomodoro focus blocks.
    """
    s_ids: Optional[List[str]] = None
    if syllabus_ids is not None:
        parts = [s.strip() for s in syllabus_ids.split(",") if s.strip()]
        if parts:
            s_ids = parts

    return compute_master_daily_agenda(
        session=session,
        daily_target_minutes=daily_minutes,
        syllabus_ids=s_ids,
    )


@app.get(
    "/api/syllabus/{syllabus_id}/agenda",
    response_model=DailyStudyAgendaResponse,
)
def get_daily_study_agenda_endpoint(
    syllabus_id: str,
    daily_minutes: int = Query(default=90, ge=30, le=360),
    session: Session = Depends(get_db),
):
    """
    Compute a deterministic, prioritized daily study agenda.
    Integrates urgent deadlines, due SM-2 reviews, and practice weak spots within the daily target time budget.
    """
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    return compute_daily_study_agenda(
        session=session,
        syllabus_id=syllabus_id,
        daily_target_minutes=daily_minutes,
    )


# =========================================================================
# Phase 17 — Interactive Quiz & Timed Mock Exam Endpoints
# =========================================================================


@app.post(
    "/api/syllabus/{syllabus_id}/exams/start",
    response_model=MockExamSessionResponse,
    status_code=status.HTTP_201_CREATED,
)
def start_mock_exam_endpoint(
    syllabus_id: str,
    payload: MockExamSessionCreateRequest,
    session: Session = Depends(get_db),
):
    """
    Launch an authoritative timed mock exam session for an enrolled Tier-4 Module or Tier-5 Subtopic.
    Questions returned strictly omit solution notes and source citations during active exam delivery.
    """
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    try:
        exam_session, questions = create_mock_exam_session(
            session=session,
            syllabus_id=syllabus_id,
            node_id=payload.node_id,
            question_filter=payload.question_filter,
            question_count=payload.question_count,
            time_limit_minutes=payload.time_limit_minutes,
        )
        session.commit()
    except ValueError as e:
        session.rollback()
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(e),
        )
    except InvalidNodeError:
        session.rollback()
        raise

    q_ids = json.loads(exam_session.question_ids_json)
    return MockExamSessionResponse(
        session_id=exam_session.id,
        syllabus_id=syllabus_id,
        node_id=exam_session.node_id,
        node_title=exam_session.node_title,
        question_ids=q_ids,
        questions=[
            MockExamQuestionResponse(
                id=q.id,
                syllabus_id=q.syllabus_id,
                node_id=q.node_id,
                question_text=q.question_text,
                exam_year=q.exam_year,
                paper_label=q.paper_label,
                difficulty=q.difficulty,
                marks=q.marks,
                readiness_status=q.readiness_status,
                created_by=q.created_by,
                created_at=q.created_at,
            )
            for q in questions
        ],
        total_questions=len(questions),
        time_limit_minutes=exam_session.time_limit_minutes,
        started_at=exam_session.started_at,
        expires_at=exam_session.expires_at,
        status=exam_session.status,
        saved_answers=json.loads(exam_session.saved_answers_json or "{}"),
    )


@app.put(
    "/api/syllabus/{syllabus_id}/exams/{session_id}/answers",
    status_code=status.HTTP_200_OK,
)
def save_mock_exam_answer_endpoint(
    syllabus_id: str,
    session_id: str,
    payload: MockExamAnswerSaveRequest,
    session: Session = Depends(get_db),
):
    """Save an answer draft for a question during an active timed exam session."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    try:
        updated_session = save_mock_exam_answer(
            session=session,
            syllabus_id=syllabus_id,
            session_id=session_id,
            question_id=payload.question_id,
            user_answer=payload.user_answer,
        )
        session.commit()
    except ValueError as e:
        session.rollback()
        err = str(e)
        if "not found" in err:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=err)
        if "expired" in err or "not active" in err:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err)
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=err)

    return {
        "status": "saved",
        "session_id": session_id,
        "question_id": payload.question_id,
        "updated_at": updated_session.updated_at.isoformat(),
    }


@app.post(
    "/api/syllabus/{syllabus_id}/exams/{session_id}/finish",
    response_model=MockExamSolutionsResponse,
    status_code=status.HTTP_200_OK,
)
def finish_mock_exam_session_endpoint(
    syllabus_id: str,
    session_id: str,
    session: Session = Depends(get_db),
):
    """
    Transition an active exam session to the guided self-grading stage,
    revealing official solution notes and source citations.
    """
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    try:
        exam_session, questions = finish_mock_exam_session(
            session=session,
            syllabus_id=syllabus_id,
            session_id=session_id,
        )
        session.commit()
    except ValueError as e:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))

    return MockExamSolutionsResponse(
        session_id=exam_session.id,
        syllabus_id=syllabus_id,
        node_id=exam_session.node_id,
        node_title=exam_session.node_title,
        status=exam_session.status,
        questions=[
            MockExamQuestionWithSolutionResponse(
                id=q.id,
                syllabus_id=q.syllabus_id,
                node_id=q.node_id,
                question_text=q.question_text,
                answer_notes=q.answer_notes,
                source_quote=q.source_quote,
                exam_year=q.exam_year,
                paper_label=q.paper_label,
                difficulty=q.difficulty,
                marks=q.marks,
                readiness_status=q.readiness_status,
                created_by=q.created_by,
                created_at=q.created_at,
            )
            for q in questions
        ],
        saved_answers=json.loads(exam_session.saved_answers_json or "{}"),
    )


@app.get(
    "/api/syllabus/{syllabus_id}/exams/{session_id}/solutions",
    response_model=MockExamSolutionsResponse,
    status_code=status.HTTP_200_OK,
)
def get_mock_exam_solutions_endpoint(
    syllabus_id: str,
    session_id: str,
    session: Session = Depends(get_db),
):
    """Retrieve solution notes and source grounding for self-grading."""
    return finish_mock_exam_session_endpoint(
        syllabus_id=syllabus_id,
        session_id=session_id,
        session=session,
    )





@app.get(
    "/api/syllabus/{syllabus_id}/exams/history",
    response_model=MockExamHistoryResponse,
    status_code=status.HTTP_200_OK,
)
def get_mock_exam_history_endpoint(
    syllabus_id: str,
    node_id: Optional[str] = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    session: Session = Depends(get_db),
):
    """Retrieve immutable mock exam history for a syllabus or specific node."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    attempts = get_mock_exam_history(
        session=session,
        syllabus_id=syllabus_id,
        node_id=node_id,
        limit=limit,
    )

    return MockExamHistoryResponse(
        syllabus_id=syllabus_id,
        total_attempts=len(attempts),
        attempts=[
            MockExamAttemptResponse(
                id=a.id,
                syllabus_id=a.syllabus_id,
                node_id=a.node_id,
                node_title=a.node_title,
                total_questions=a.total_questions,
                correct_count=a.correct_count,
                partial_count=a.partial_count,
                incorrect_count=a.incorrect_count,
                score_percent=a.score_percent,
                total_marks=a.total_marks,
                earned_marks=a.earned_marks,
                duration_seconds=a.duration_seconds,
                time_limit_minutes=a.time_limit_minutes,
                client_attempt_id=a.client_attempt_id,
                completed_at=a.completed_at,
            )
            for a in attempts
        ],
    )


@app.get(
    "/api/syllabus/{syllabus_id}/exams/{session_id}",
    response_model=MockExamSessionResponse,
    status_code=status.HTTP_200_OK,
)
def get_mock_exam_session_endpoint(
    syllabus_id: str,
    session_id: str,
    session: Session = Depends(get_db),
):
    """Retrieve or recover an existing mock exam session."""
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    exam_session = get_mock_exam_session(session, syllabus_id, session_id)
    if not exam_session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Mock exam session '{session_id}' not found.",
        )

    now = datetime.now(timezone.utc)
    exp = exam_session.expires_at.replace(tzinfo=timezone.utc) if exam_session.expires_at.tzinfo is None else exam_session.expires_at
    if exam_session.status == "active" and now > exp:
        exam_session.status = "expired"
        exam_session.updated_at = now
        session.commit()

    q_ids = json.loads(exam_session.question_ids_json)
    from backend.app.models import PracticeQuestion
    stmt = select(PracticeQuestion).where(
        PracticeQuestion.syllabus_id == syllabus_id,
        PracticeQuestion.id.in_(q_ids),
    )
    questions_by_id = {q.id: q for q in session.scalars(stmt).all()}
    ordered_questions = [questions_by_id[qid] for qid in q_ids if qid in questions_by_id]

    return MockExamSessionResponse(
        session_id=exam_session.id,
        syllabus_id=syllabus_id,
        node_id=exam_session.node_id,
        node_title=exam_session.node_title,
        question_ids=q_ids,
        questions=[
            MockExamQuestionResponse(
                id=q.id,
                syllabus_id=q.syllabus_id,
                node_id=q.node_id,
                question_text=q.question_text,
                exam_year=q.exam_year,
                paper_label=q.paper_label,
                difficulty=q.difficulty,
                marks=q.marks,
                readiness_status=q.readiness_status,
                created_by=q.created_by,
                created_at=q.created_at,
            )
            for q in ordered_questions
        ],
        total_questions=len(ordered_questions),
        time_limit_minutes=exam_session.time_limit_minutes,
        started_at=exam_session.started_at,
        expires_at=exam_session.expires_at,
        status=exam_session.status,
        saved_answers=json.loads(exam_session.saved_answers_json or "{}"),
    )


@app.post(
    "/api/syllabus/{syllabus_id}/exams/submit",
    response_model=MockExamSubmitResponse,
)
def submit_mock_exam_endpoint(
    syllabus_id: str,
    payload: MockExamSubmitRequest,
    response: Response,
    session: Session = Depends(get_db),
):
    """
    Transactionally submit and grade a completed mock exam attempt.
    Updates question readiness and returns updated readiness metrics.
    Supports idempotent replay via client_attempt_id.
    """
    rec = get_syllabus_record(session, syllabus_id)
    if not rec:
        raise SyllabusNotFoundError(syllabus_id)

    try:
        attempt, readiness_summary, session_status, is_duplicate = submit_mock_exam_attempt(
            session=session,
            syllabus_id=syllabus_id,
            session_id=payload.session_id,
            results=[r.model_dump() for r in payload.results],
            time_limit_minutes=payload.time_limit_minutes,
            duration_seconds=payload.duration_seconds,
            client_attempt_id=payload.client_attempt_id,
        )
        session.commit()
    except ValueError as e:
        session.rollback()
        err = str(e)
        if "Conflicting client_attempt_id" in err:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=err)
        if "not found" in err:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=err)
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=err)
    except InvalidNodeError:
        session.rollback()
        raise

    if is_duplicate:
        response.status_code = status.HTTP_200_OK
    else:
        response.status_code = status.HTTP_201_CREATED

    return MockExamSubmitResponse(
        attempt=MockExamAttemptResponse(
            id=attempt.id,
            syllabus_id=attempt.syllabus_id,
            node_id=attempt.node_id,
            node_title=attempt.node_title,
            total_questions=attempt.total_questions,
            correct_count=attempt.correct_count,
            partial_count=attempt.partial_count,
            incorrect_count=attempt.incorrect_count,
            score_percent=attempt.score_percent,
            total_marks=attempt.total_marks,
            earned_marks=attempt.earned_marks,
            duration_seconds=attempt.duration_seconds,
            time_limit_minutes=attempt.time_limit_minutes,
            client_attempt_id=attempt.client_attempt_id,
            completed_at=attempt.completed_at,
            is_idempotent_duplicate=is_duplicate,
        ),
        updated_readiness_summary=PracticeQuestionSummary(
            total=readiness_summary["total"],
            unattempted=readiness_summary["unattempted"],
            needs_practice=readiness_summary["needs_practice"],
            solved=readiness_summary["solved"],
            readiness_percent=readiness_summary["readiness_percent"],
        ),
        session_status=session_status,
    )


# =========================================================================
# Phase 19 — AI Study Coach & 7-Day Remediation Plan Endpoints
# =========================================================================

@app.post(
    "/api/syllabus/{syllabus_id}/remediation/generate",
    response_model=RemediationPlanResponse,
    status_code=status.HTTP_201_CREATED,
)
def generate_remediation_plan_endpoint(
    syllabus_id: str,
    payload: RemediationGenerateRequest,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """
    Generate an authoritative 7-day personalized academic remediation plan.
    Integrates mock exam weaknesses, practice questions, SM-2 reviews, and target deadlines.
    Enforces daily study minutes budget (30 - 360m) and strict elective exclusion.
    """
    get_verified_syllabus(syllabus_id, current_user=current_user, session=session)

    try:
        user_id = current_user.id if current_user else None
        plan = generate_7day_remediation_plan(
            session=session,
            syllabus_id=syllabus_id,
            daily_minutes=payload.daily_minutes,
            user_id=user_id,
        )
        return plan
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(e),
        )


@app.get(
    "/api/syllabus/{syllabus_id}/remediation/latest",
    response_model=RemediationPlanResponse,
    status_code=status.HTTP_200_OK,
)
def get_latest_remediation_plan_endpoint(
    syllabus_id: str,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """
    Fetch the latest 7-day remediation plan for an enrolled syllabus.
    Returns 404 if no plan exists or if it belongs to another user.
    """
    get_verified_syllabus(syllabus_id, current_user=current_user, session=session)

    user_id = current_user.id if current_user else None
    plan_record = get_latest_remediation_plan(session, syllabus_id, user_id=user_id)
    if not plan_record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No remediation plan found for syllabus '{syllabus_id}'.",
        )

    days_data = json.loads(plan_record.plan_json or "[]")
    days = [RemediationDayPlan.model_validate(d) for d in days_data]

    return RemediationPlanResponse(
        id=plan_record.id,
        syllabus_id=plan_record.syllabus_id,
        daily_minutes_budget=plan_record.daily_minutes_budget,
        generation_mode=plan_record.generation_mode,  # type: ignore[arg-type]
        coach_summary=plan_record.coach_summary,
        days=days,
        created_at=plan_record.created_at,
        updated_at=plan_record.updated_at,
    )


@app.patch(
    "/api/syllabus/{syllabus_id}/remediation/{plan_id}/tasks/{task_id}",
    response_model=RemediationPlanResponse,
    status_code=status.HTTP_200_OK,
)
def toggle_remediation_task_endpoint(
    syllabus_id: str,
    plan_id: str,
    task_id: str,
    payload: RemediationTaskToggleRequest,
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """
    Toggle completion status of a remediation task within an existing plan.
    Leaf completion is strictly NOT modified (leaf-only completion isolation).
    Returns 404 if the plan or task does not exist or belongs to another user.
    """
    get_verified_syllabus(syllabus_id, current_user=current_user, session=session)

    user_id = current_user.id if current_user else None
    try:
        plan_record = toggle_remediation_task(
            session=session,
            syllabus_id=syllabus_id,
            plan_id=plan_id,
            task_id=task_id,
            completed=payload.completed,
            user_id=user_id,
        )
        session.commit()
    except ValueError as e:
        session.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(e),
        )

    days_data = json.loads(plan_record.plan_json or "[]")
    days = [RemediationDayPlan.model_validate(d) for d in days_data]

    return RemediationPlanResponse(
        id=plan_record.id,
        syllabus_id=plan_record.syllabus_id,
        daily_minutes_budget=plan_record.daily_minutes_budget,
        generation_mode=plan_record.generation_mode,  # type: ignore[arg-type]
        coach_summary=plan_record.coach_summary,
        days=days,
        created_at=plan_record.created_at,
        updated_at=plan_record.updated_at,
    )


# =============================================================================
# Phase 19 Cycle C: Semester Progress & Mastery Report Card Endpoints
# =============================================================================


def _sanitize_report_filename(syllabus_title: str, semester_label: Optional[str] = None) -> str:
    """Build a deterministic, traversal-free Markdown attachment filename."""
    clean_title = re.sub(r"[^a-zA-Z0-9_-]+", "-", (syllabus_title or "syllabus").strip()).strip("-_")
    clean_title = re.sub(r"-{2,}", "-", clean_title)[:48].strip("-_") or "syllabus"
    if semester_label:
        clean_sem = re.sub(r"[^a-zA-Z0-9_-]+", "-", semester_label.strip()).strip("-_")
        clean_sem = re.sub(r"-{2,}", "-", clean_sem)[:24].strip("-_")
        if clean_sem:
            return f"{clean_title}-{clean_sem}-progress-report.md"
    return f"{clean_title}-progress-report.md"


@app.get(
    "/api/syllabus/{syllabus_id}/report-card",
    response_model=ProgressReportCardResponse,
    status_code=status.HTTP_200_OK,
)
def get_progress_report_card_endpoint(
    syllabus_id: str,
    semester_id: Optional[str] = Query(default=None, max_length=128),
    include_notes: bool = Query(default=False),
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """
    Generate a read-only Academic Progress & Mastery Report Card in JSON + authoritative Markdown.
    Enforces multi-tenant ownership, strict elective exclusion, and privacy-by-default notes.
    """
    rec = get_verified_syllabus(syllabus_id, current_user=current_user, session=session)
    user_id = current_user.id if current_user else rec.user_id
    return build_semester_progress_report(
        session=session,
        syllabus_id=syllabus_id,
        semester_id=semester_id.strip() if semester_id and semester_id.strip() else None,
        include_notes=include_notes,
        user_id=user_id,
    )


@app.get(
    "/api/syllabus/{syllabus_id}/report-card/markdown",
    status_code=status.HTTP_200_OK,
)
def download_progress_report_card_markdown_endpoint(
    syllabus_id: str,
    semester_id: Optional[str] = Query(default=None, max_length=128),
    include_notes: bool = Query(default=False),
    current_user: Optional[UserRecord] = Depends(get_current_user_optional),
    session: Session = Depends(get_db),
):
    """
    Stream the authoritative Academic Progress & Mastery Report Card as a UTF-8 Markdown attachment.
    Zero temporary files or external object storage are used.
    """
    rec = get_verified_syllabus(syllabus_id, current_user=current_user, session=session)
    user_id = current_user.id if current_user else rec.user_id
    eff_sem_id = semester_id.strip() if semester_id and semester_id.strip() else None
    report = build_semester_progress_report(
        session=session,
        syllabus_id=syllabus_id,
        semester_id=eff_sem_id,
        include_notes=include_notes,
        user_id=user_id,
    )

    sem_label_for_name: Optional[str] = None
    if eff_sem_id:
        matched = next(
            (s.semester_title for s in report.available_semesters if s.semester_id == eff_sem_id),
            eff_sem_id,
        )
        sem_label_for_name = matched

    filename = _sanitize_report_filename(report.syllabus_title, sem_label_for_name)
    return Response(
        content=report.markdown_content,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# =============================================================================
# Phase 21 Cycle C: Peer Study Groups & Opt-In Accountability Leaderboards
# =============================================================================


@app.post(
    "/api/study-groups",
    response_model=StudyGroupSummary,
    status_code=status.HTTP_201_CREATED,
)
def create_study_group_endpoint(
    payload: StudyGroupCreateRequest,
    current_user: UserRecord = Depends(get_current_user),
    session: Session = Depends(get_db),
):
    """Create a private peer study group with authenticated user as owner (default opt-out)."""
    return create_study_group(
        session=session,
        user=current_user,
        name=payload.name,
        description=payload.description,
        max_members=payload.max_members,
    )


@app.post(
    "/api/study-groups/join",
    response_model=StudyGroupSummary,
    status_code=status.HTTP_200_OK,
)
def join_study_group_endpoint(
    payload: StudyGroupJoinRequest,
    current_user: UserRecord = Depends(get_current_user),
    session: Session = Depends(get_db),
):
    """Join a private study group via an 8-character invitation code (idempotent; default opt-out)."""
    return join_study_group(
        session=session,
        user=current_user,
        raw_invite_code=payload.invite_code,
    )


@app.get(
    "/api/study-groups",
    response_model=List[StudyGroupSummary],
    status_code=status.HTTP_200_OK,
)
def list_study_groups_endpoint(
    current_user: UserRecord = Depends(get_current_user),
    session: Session = Depends(get_db),
):
    """List only study groups in which the authenticated user holds an active membership."""
    return list_user_study_groups(session=session, user=current_user)


@app.get(
    "/api/study-groups/{group_id}/leaderboard",
    response_model=StudyGroupLeaderboardResponse,
    status_code=status.HTTP_200_OK,
)
def get_study_group_leaderboard_endpoint(
    group_id: str,
    current_user: UserRecord = Depends(get_current_user),
    session: Session = Depends(get_db),
):
    """Return privacy-preserving leaderboard of explicitly opted-in members (404 for non-members)."""
    return compute_group_leaderboard(
        session=session,
        group_id=group_id,
        requesting_user_id=current_user.id,
    )


@app.post(
    "/api/study-groups/{group_id}/rotate-code",
    response_model=StudyGroupInviteRotationResponse,
    status_code=status.HTTP_200_OK,
)
def rotate_study_group_invite_code_endpoint(
    group_id: str,
    current_user: UserRecord = Depends(get_current_user),
    session: Session = Depends(get_db),
):
    """Rotate the invitation code (owner only; non-members receive 404, non-owners receive 403)."""
    return rotate_study_group_invite_code(
        session=session,
        user=current_user,
        group_id=group_id,
    )


@app.delete(
    "/api/study-groups/{group_id}/leave",
    response_model=StudyGroupLeaveResponse,
    status_code=status.HTTP_200_OK,
)
def leave_study_group_endpoint(
    group_id: str,
    current_user: UserRecord = Depends(get_current_user),
    session: Session = Depends(get_db),
):
    """Leave a study group cleanly; promotes earliest remaining member if owner leaves, or deletes if last."""
    return leave_study_group(
        session=session,
        user=current_user,
        group_id=group_id,
    )


@app.patch(
    "/api/study-groups/{group_id}/consent",
    response_model=StudyGroupConsentUpdateResponse,
    status_code=status.HTTP_200_OK,
)
def update_study_group_consent_endpoint(
    group_id: str,
    payload: StudyGroupConsentUpdateRequest,
    current_user: UserRecord = Depends(get_current_user),
    session: Session = Depends(get_db),
):
    """Update strictly the authenticated user's own leaderboard participation consent."""
    return update_leaderboard_consent(
        session=session,
        user=current_user,
        group_id=group_id,
        leaderboard_opt_in=payload.leaderboard_opt_in,
    )
