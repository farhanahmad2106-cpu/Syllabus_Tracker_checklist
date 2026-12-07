"""Canonical Pydantic v2 schemas and data contracts.

Enforces the five-tier academic hierarchy:
Document Root (HierarchicalSyllabus)
  Tier 1: AcademicYear
    Tier 2: Semester
      Tier 3: Subject
        Tier 4: Module
          Tier 5: Subtopic (Completion Leaf)
"""

from datetime import date, datetime, timezone
from typing import Any, Dict, List, Literal, Optional, Union
from urllib.parse import urlparse
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


GroundingStatusType = Literal["verified", "needs_review", "unverified", "review_required"]
EnrollmentStatusType = Literal["mandatory", "selected", "excluded", "pending"]


class Subtopic(BaseModel):
    """Tier 5: Leaf checklist item representing a granular course concept or lecture topic."""
    model_config = ConfigDict(strict=False, extra="forbid")

    id: str = Field(..., min_length=1, description="Stable unique ID within syllabus")
    title: str = Field(..., min_length=1, description="Non-empty title of subtopic")
    source_text: str = Field(..., min_length=1, description="Verbatim source text snippet")
    source_page: Optional[int] = Field(default=None, description="1-based page number if available")
    source_location: Optional[Union[str, Dict[str, Any]]] = Field(default=None, description="Section, heading, or paragraph location")
    source_document_id: Optional[str] = Field(default=None, description="Reference to ingestion document")
    evidence_status: GroundingStatusType = Field(
        default="verified", description="Grounding verification status"
    )
    grounding_status: Optional[GroundingStatusType] = Field(
        default=None, description="Grounding verification status alias"
    )
    source_start_offset: Optional[int] = Field(default=None, description="Start char offset in canonical document")
    source_end_offset: Optional[int] = Field(default=None, description="End char offset in canonical document")
    order_index: int = Field(default=0, ge=0)

    @field_validator("grounding_status", mode="before")
    @classmethod
    def populate_grounding_status(cls, v: Any) -> Any:
        return v

    def model_post_init(self, __context: Any) -> None:
        if self.grounding_status is None:
            self.grounding_status = self.evidence_status
        elif self.evidence_status is None:
            self.evidence_status = self.grounding_status

    @field_validator("id", "title", "source_text")
    @classmethod
    def validate_non_blank(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("Field must not be empty or whitespace only")
        return s

    @field_validator("source_page")
    @classmethod
    def validate_positive_page(cls, v: Optional[int]) -> Optional[int]:
        if v is not None and v < 1:
            raise ValueError("source_page must be a positive 1-based integer")
        return v

    @field_validator("source_start_offset", "source_end_offset")
    @classmethod
    def validate_non_negative_offset(cls, v: Optional[int]) -> Optional[int]:
        if v is not None and v < 0:
            raise ValueError("Offset must be non-negative")
        return v


class Module(BaseModel):
    """Tier 4: Module or Unit within a Subject."""
    model_config = ConfigDict(strict=False, extra="forbid")

    id: str = Field(..., min_length=1)
    module_number: Optional[str] = Field(default=None)
    title: str = Field(..., min_length=1)
    contact_hours: Optional[int] = Field(default=None, ge=0, description="Informational contact hours")
    topics: List[Subtopic] = Field(default_factory=list)
    order_index: int = Field(default=0, ge=0)

    @model_validator(mode="before")
    @classmethod
    def handle_subtopics_alias(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if "subtopics" in data and "topics" not in data:
                data["topics"] = data.pop("subtopics")
        return data

    @field_validator("id", "title")
    @classmethod
    def validate_non_blank(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("Field must not be empty or whitespace only")
        return s

    @property
    def subtopics(self) -> List[Subtopic]:
        return self.topics


class Subject(BaseModel):
    """Tier 3: Course or Subject within a Semester."""
    model_config = ConfigDict(strict=False, extra="forbid")

    id: str = Field(..., min_length=1)
    code: Optional[str] = Field(default=None)
    title: str = Field(..., min_length=1)
    credits: Optional[float] = Field(
        default=None,
        ge=0.0,
        le=30.0,
        description="Declared academic credit weight if explicitly stated in the source syllabus.",
    )
    ltp: Optional[str] = Field(
        default=None,
        description="Explicit Lecture-Tutorial-Practical breakdown, e.g. 3-1-0.",
    )
    is_lab: bool = Field(default=False, description="Laboratory, practical, workshop, or sessional course")
    is_elective: bool = Field(default=False, description="Whether this is an elective course")
    elective_group: Optional[str] = Field(default=None, description="Category or group label for elective course")
    is_enrolled: bool = Field(default=True, description="Whether student is actively enrolled in this course")
    enrollment_status: EnrollmentStatusType = Field(
        default="mandatory",
        description="Enrollment classification: mandatory, selected, excluded, pending",
    )
    modules: List[Module] = Field(default_factory=list)
    order_index: int = Field(default=0, ge=0)

    @field_validator("id", "title")
    @classmethod
    def validate_non_blank(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("Field must not be empty or whitespace only")
        return s

    @field_validator("credits")
    @classmethod
    def validate_credits_finite(cls, v: Optional[float]) -> Optional[float]:
        if v is not None:
            import math
            if math.isnan(v) or math.isinf(v):
                raise ValueError("credits must be a finite numerical value")
            if v < 0.0 or v > 30.0:
                raise ValueError("credits must be between 0.0 and 30.0")
        return v

    @field_validator("ltp")
    @classmethod
    def validate_and_normalize_ltp(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        import re
        s = v.strip()
        if not s:
            return None
        # Match L-T-P or L:T:P or L/T/P, e.g., 3-1-0, 3-0-0, 0-0-2
        m = re.match(r"^(\d+)\s*[-–:/]\s*(\d+)\s*[-–:/]\s*(\d+)$", s)
        if m:
            return f"{m.group(1)}-{m.group(2)}-{m.group(3)}"
        # Match L-T-P-C format if 4 digits like 3-1-0-4
        m4 = re.match(r"^(\d+)\s*[-–:/]\s*(\d+)\s*[-–:/]\s*(\d+)\s*[-–:/]\s*(\d+)$", s)
        if m4:
            return f"{m4.group(1)}-{m4.group(2)}-{m4.group(3)}-{m4.group(4)}"
        # Invalid format
        raise ValueError(f"Invalid L-T-P format: '{v}'. Expected integer breakdown like '3-1-0'")



class Topic(Module):
    """Course topic/module representation supporting backward compatibility."""
    pass


class Semester(BaseModel):
    """Tier 2: Semester within an Academic Year."""
    model_config = ConfigDict(strict=False, extra="forbid")

    id: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    semester_number: Optional[int] = Field(default=None, ge=1)
    subjects: List[Subject] = Field(default_factory=list)
    order_index: int = Field(default=0, ge=0)

    @model_validator(mode="before")
    @classmethod
    def migrate_legacy_topics(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if "subjects" in data and data["subjects"]:
                return data
            if "topics" in data and data["topics"]:
                legacy_topics = data.pop("topics")
                subjects = []
                for idx, t in enumerate(legacy_topics):
                    if isinstance(t, dict):
                        t_id = t.get("id", f"top_{idx}")
                        t_title = t.get("title", f"Subject {idx + 1}")
                        subtopics_raw = t.get("subtopics", t.get("topics", []))
                        mod = Module(
                            id=t_id,
                            module_number=str(idx + 1),
                            title=f"Module: {t_title}",
                            topics=[Subtopic.model_validate(s) if isinstance(s, dict) else s for s in subtopics_raw],
                            order_index=0,
                        )
                        subj = Subject(
                            id=f"{t_id}_subj",
                            title=t_title,
                            modules=[mod],
                            order_index=idx,
                        )
                        subjects.append(subj)
                    elif isinstance(t, Module):
                        subj = Subject(
                            id=f"{t.id}_subj",
                            title=t.title,
                            modules=[t],
                            order_index=idx,
                        )
                        subjects.append(subj)
                data["subjects"] = subjects
        return data

    @field_validator("id", "title")
    @classmethod
    def validate_non_blank(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("Field must not be empty or whitespace only")
        return s

    @property
    def topics(self) -> List[Module]:
        return [m for s in self.subjects for m in s.modules]


class AcademicYear(BaseModel):
    """Tier 1: Academic Year grouping."""
    model_config = ConfigDict(strict=False, extra="forbid")

    id: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    year_number: Optional[int] = Field(default=None, ge=1)
    semesters: List[Semester] = Field(default_factory=list)
    order_index: int = Field(default=0, ge=0)

    @field_validator("id", "title")
    @classmethod
    def validate_non_blank(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("Field must not be empty or whitespace only")
        return s


Year = AcademicYear


class HierarchicalSyllabus(BaseModel):
    """Root Document Container representing a degree, program, or course curriculum."""
    model_config = ConfigDict(strict=False, extra="forbid")

    id: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    years: List[AcademicYear] = Field(default_factory=list)
    content_hash: Optional[str] = Field(default=None)
    source_file_hash: Optional[str] = Field(default=None)
    source_filename: str = Field(..., min_length=1)
    source_file_type: str = Field(default="pdf")
    source_type: Optional[str] = Field(default="upload", description="'upload' or 'url'")
    source_url: Optional[str] = Field(default=None, description="Original source URL if ingested from web")
    extraction_status: str = Field(default="completed")
    requires_enrollment_confirmation: bool = Field(default=False)
    created_at: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )
    updated_at: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )
    schema_version: int = Field(default=2)

    def model_post_init(self, __context: Any) -> None:
        if self.source_file_hash is None and self.content_hash is not None:
            self.source_file_hash = self.content_hash
        elif self.content_hash is None and self.source_file_hash is not None:
            self.content_hash = self.source_file_hash

    @field_validator("id", "title", "source_filename")
    @classmethod
    def validate_non_blank(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("Field must not be empty or whitespace only")
        return s


# --- Progress and API Payloads ---

class ProgressSummary(BaseModel):
    """Progress statistics for a node or syllabus."""
    model_config = ConfigDict(strict=False)

    total_leaves: int = Field(ge=0)
    completed_leaves: int = Field(ge=0)
    progress_percent: float = Field(ge=0.0, le=100.0)


class SetTargetDateRequest(BaseModel):
    """Payload to register or update a deadline for a Subject or Semester."""
    model_config = ConfigDict(strict=False)

    node_id: str = Field(..., min_length=1)
    node_type: Literal["subject", "semester"]
    target_date: date

    @field_validator("node_id")
    @classmethod
    def validate_non_blank_node_id(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("node_id must not be empty or whitespace only")
        return s


class PacingMetrics(BaseModel):
    """Calculated pacing workload and status metrics for a node."""
    model_config = ConfigDict(strict=False)

    node_id: str
    target_date: Optional[date] = None
    days_remaining: Optional[int] = None
    total_leaves: int = Field(default=0, ge=0)
    completed_leaves: int = Field(default=0, ge=0)
    remaining_leaves: int = Field(default=0, ge=0)
    remaining_contact_hours: float = Field(default=0.0, ge=0.0)
    topics_per_week: float = Field(default=0.0, ge=0.0)
    hours_per_week: float = Field(default=0.0, ge=0.0)
    status: Literal["completed", "on_track", "at_risk", "behind", "not_set"]


class SyllabusPacingSummaryResponse(BaseModel):
    """Collection of all active deadline metrics for a syllabus."""
    model_config = ConfigDict(strict=False)

    syllabus_id: str
    deadlines: Dict[str, PacingMetrics] = Field(default_factory=dict)


class SyllabusResponse(BaseModel):
    """Authoritative API response containing hierarchy, completed leaves, and progress."""
    model_config = ConfigDict(strict=False)

    syllabus: HierarchicalSyllabus
    completed_leaf_ids: List[str] = Field(default_factory=list)
    progress: ProgressSummary
    node_progress: Dict[str, ProgressSummary] = Field(default_factory=dict)
    warnings: List[str] = Field(default_factory=list)


class SyllabusSummary(BaseModel):
    """Summary representation for syllabus listing."""
    model_config = ConfigDict(strict=False)

    id: str
    title: str
    created_at: str
    updated_at: str
    source_filename: str
    source_type: Optional[str] = Field(default="upload")
    source_url: Optional[str] = Field(default=None)
    progress: ProgressSummary
    leaf_count: int


class LeafToggleRequest(BaseModel):
    """Payload to toggle or set a single leaf subtopic completion."""
    model_config = ConfigDict(strict=False)

    leaf_id: str = Field(..., min_length=1)
    is_completed: Optional[bool] = None
    completed: Optional[bool] = None
    idempotency_key: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def sync_completed(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if "completed" in data and "is_completed" not in data:
                data["is_completed"] = data["completed"]
            elif "is_completed" in data and "completed" not in data:
                data["completed"] = data["is_completed"]
        return data

    @field_validator("leaf_id")
    @classmethod
    def validate_leaf_id(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("leaf_id must not be empty")
        return s

    @property
    def target_completed(self) -> bool:
        if self.is_completed is not None:
            return self.is_completed
        if self.completed is not None:
            return self.completed
        return True


class BulkToggleRequest(BaseModel):
    """Payload to set completion state for an entire branch or list of leaves."""
    model_config = ConfigDict(strict=False)

    node_type: Optional[str] = None
    node_id: Optional[str] = None
    leaf_ids: Optional[List[str]] = None
    is_completed: Optional[bool] = None
    completed: Optional[bool] = None
    idempotency_key: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def sync_completed(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if "completed" in data and "is_completed" not in data:
                data["is_completed"] = data["completed"]
            elif "is_completed" in data and "completed" not in data:
                data["completed"] = data["is_completed"]
        return data

    @field_validator("node_id")
    @classmethod
    def validate_node_id(cls, v: Optional[str]) -> Optional[str]:
        if v is not None:
            s = v.strip()
            if not s:
                raise ValueError("node_id cannot be whitespace only")
            return s
        return None

    @property
    def target_completed(self) -> bool:
        if self.is_completed is not None:
            return self.is_completed
        if self.completed is not None:
            return self.completed
        return True


class SyllabusRenameRequest(BaseModel):
    """Payload to rename a syllabus."""
    model_config = ConfigDict(strict=True)

    title: str = Field(..., min_length=1, max_length=255)

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("title cannot be empty or whitespace only")
        return s


# --- Elective Onboarding Workflow Schemas ---

class ParseReviewResponse(BaseModel):
    """Response returned for review before finalizing elective enrollment."""
    model_config = ConfigDict(strict=False)

    syllabus_id: str
    title: str
    detected_electives: List[Subject] = Field(default_factory=list)
    elective_groups: Dict[str, List[Subject]] = Field(default_factory=dict)
    years: List[AcademicYear] = Field(default_factory=list)
    requires_enrollment_confirmation: bool = False
    extraction_warnings: List[str] = Field(default_factory=list)


class FinalizeEnrollmentRequest(BaseModel):
    """Request payload containing confirmed enrolled subject IDs."""
    model_config = ConfigDict(strict=False)

    enrolled_subject_ids: List[str] = Field(default_factory=list)


# --- Structured LLM Extraction Schemas ---

class ExtractedSubtopic(BaseModel):
    """Subtopic as extracted by Instructor/LLM."""
    title: str = Field(..., description="Title or concept name of the subtopic")
    source_text: str = Field(..., description="Exact verbatim text snippet from the document")
    source_page: Optional[int] = Field(default=None, description="Page number where snippet occurs, if known")
    source_start_offset: Optional[int] = Field(default=None, description="Start offset in source text")
    source_end_offset: Optional[int] = Field(default=None, description="End offset in source text")
    source_location: Optional[str] = Field(default=None, description="Section, heading, or paragraph location")


class ExtractedModule(BaseModel):
    """Module or Unit within a Course/Subject."""
    title: str = Field(..., description="Module or unit title, e.g. 'Unit 1: Data Structures'")
    module_number: Optional[str] = Field(default=None, description="Unit/module label or number, e.g. 'Unit I', 'Module 1'")
    contact_hours: Optional[int] = Field(default=None, ge=0, description="Explicit contact hours for module if specified")
    topics: List[ExtractedSubtopic] = Field(default_factory=list, description="Leaf subtopics/concepts")

    @model_validator(mode="before")
    @classmethod
    def handle_subtopics_alias(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if "subtopics" in data and "topics" not in data:
                data["topics"] = data.pop("subtopics")
        return data

    @property
    def subtopics(self) -> List[ExtractedSubtopic]:
        return self.topics


class ExtractedSubject(BaseModel):
    """Subject or Course within a Semester."""
    title: str = Field(..., description="Course or subject title, e.g. 'Computer Science 101'")
    code: Optional[str] = Field(default=None, description="Subject code, e.g. 'CS101'")
    credits: Optional[float] = Field(
        default=None,
        ge=0.0,
        le=30.0,
        description="Declared academic credit weight if explicitly stated in the source syllabus.",
    )
    ltp: Optional[str] = Field(
        default=None,
        description="Explicit Lecture-Tutorial-Practical breakdown, e.g. 3-1-0.",
    )
    is_lab: bool = Field(default=False, description="Whether this is a laboratory, practical, workshop, or sessional course")
    is_elective: bool = Field(default=False, description="Whether this is an elective course requiring student choice")
    elective_group: Optional[str] = Field(default=None, description="Group or bucket name, e.g. 'Elective I', 'Group A'")
    modules: List[ExtractedModule] = Field(default_factory=list, description="List of modules/units")



class ExtractedTopic(ExtractedModule):
    """Backward compatibility alias for ExtractedModule."""
    pass


class ExtractedSemester(BaseModel):
    """Semester extracted by Instructor/LLM."""
    title: str = Field(..., description="Semester title, e.g. 'Semester 1', 'Semester 2', 'Spring'")
    semester_number: Optional[int] = Field(default=None, description="Sequential integer number if applicable (e.g. 1, 2, 3)")
    subjects: List[ExtractedSubject] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def handle_legacy_topics(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if "subjects" in data and data["subjects"]:
                return data
            if "topics" in data and data["topics"]:
                legacy_topics = data.pop("topics")
                subjects = []
                for idx, t in enumerate(legacy_topics):
                    if isinstance(t, dict):
                        t_title = t.get("title", f"Subject {idx + 1}")
                        subtopics_raw = t.get("subtopics", t.get("topics", []))
                        subs = [ExtractedSubtopic.model_validate(s) if isinstance(s, dict) else s for s in subtopics_raw]
                        mod = ExtractedModule(
                            title=f"Module: {t_title}",
                            module_number=str(idx + 1),
                            topics=subs,
                        )
                        subjects.append(ExtractedSubject(title=t_title, modules=[mod]))
                    elif isinstance(t, ExtractedModule):
                        subjects.append(ExtractedSubject(title=t.title, modules=[t]))
                data["subjects"] = subjects
        return data

    @property
    def topics(self) -> List[ExtractedModule]:
        return [m for s in self.subjects for m in s.modules]


class ExtractedYear(BaseModel):
    """Academic Year extracted by Instructor/LLM."""
    title: str = Field(..., description="Academic year title, e.g. 'Year 1', 'First Year'")
    year_number: Optional[int] = Field(default=None, description="Year integer (e.g. 1, 2)")
    semesters: List[ExtractedSemester] = Field(default_factory=list)


class ExtractedCurriculum(BaseModel):
    """Overall curriculum extracted from the document."""
    program_title: Optional[str] = Field(default=None, description="Degree or program title, if explicitly mentioned")
    years: List[ExtractedYear] = Field(default_factory=list)
    extraction_notes: Optional[str] = Field(default=None, description="Notes on document structure or ambiguity")


class AppConfigResponse(BaseModel):
    """Safe frontend configuration metadata without exposing secrets."""
    model_config = ConfigDict(strict=False)

    max_upload_size_bytes: int
    max_upload_size_mib: int
    allowed_extensions: List[str]
    active_provider: str
    configured_model: str
    active_model: Optional[str]
    ollama_connected: bool
    features: Dict[str, bool]
    app_version: str
    schema_version: int


class StartUploadResponse(BaseModel):
    """Response returned immediately after staging an upload and registering an ingestion job."""
    model_config = ConfigDict(strict=False)

    job_id: str
    stage: str = "queued"
    percent: int = 0
    message: str = "Upload accepted. Waiting for document processing."


class JobProgressResponse(BaseModel):
    """Current state and progress snapshot of an ingestion job."""
    model_config = ConfigDict(strict=False)

    job_id: str
    stage: str
    percent: int
    message: str
    syllabus_id: Optional[str] = None
    result: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


# --- Option-B: Notes, Resources & Export/Restore Schemas ---

class SaveNoteRequest(BaseModel):
    """Request to create or update a topic study note."""
    model_config = ConfigDict(strict=False)
    content: str = Field(..., max_length=50000, description="Markdown content (max 50,000 characters)")


class NoteResponse(BaseModel):
    """Topic note content and timestamp."""
    model_config = ConfigDict(strict=False)
    leaf_id: str
    content: str
    updated_at: Optional[datetime] = None


ResourceType = Literal["youtube", "documentation", "slides", "github", "link"]
ResourceNodeType = Literal["subtopic", "module"]


class AddResourceRequest(BaseModel):
    """Request to attach a learning resource to a Subtopic or Module."""
    model_config = ConfigDict(strict=False)

    node_id: str = Field(..., min_length=1, description="ID of subtopic leaf or module")
    node_type: ResourceNodeType = Field(..., description="subtopic or module")
    title: str = Field(..., min_length=1, max_length=200, description="Human-readable title")
    url: str = Field(..., min_length=1, max_length=2048, description="Safe HTTP/HTTPS URL")
    resource_type: ResourceType = Field(default="link", description="Resource category")

    @field_validator("title")
    @classmethod
    def validate_title_non_empty(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("Title must not be empty or whitespace only")
        return s

    @field_validator("url")
    @classmethod
    def validate_safe_url(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("URL must not be empty")
        parsed = urlparse(s)
        if parsed.scheme.lower() not in ("http", "https"):
            raise ValueError("URL scheme must be http or https")
        if not parsed.netloc:
            raise ValueError("URL must have a valid host/domain")
        if parsed.username or parsed.password:
            raise ValueError("Credentials in URL are strictly prohibited")
        return s

    @model_validator(mode="after")
    def auto_detect_type(self) -> "AddResourceRequest":
        if self.resource_type == "link":
            parsed = urlparse(self.url)
            netloc = (parsed.netloc or "").lower()
            if "youtube.com" in netloc or "youtu.be" in netloc:
                self.resource_type = "youtube"
            elif "github.com" in netloc:
                self.resource_type = "github"
        return self


class ResourceResponse(BaseModel):
    """Learning resource representation."""
    model_config = ConfigDict(strict=False)

    id: int
    node_id: str
    node_type: str
    title: str
    url: str
    resource_type: str
    created_at: datetime


class ExportOptions(BaseModel):
    """Configuration options for syllabus export."""
    include_notes: bool = True
    include_resources: bool = True
    include_pacing: bool = True
    enrolled_only: bool = True


class BackupRestoreRequest(BaseModel):
    """Request payload to restore a syllabus backup."""
    backup_data: Dict[str, Any]
    mode: Literal["clone", "replace", "merge"] = "clone"
    target_syllabus_id: Optional[str] = None
    passphrase: Optional[str] = None


class ArchiveExportRequest(BaseModel):
    """Request payload for export archive with optional passphrase encryption."""
    model_config = ConfigDict(strict=False)

    passphrase: Optional[str] = None
    include_notes: bool = True
    include_resources: bool = True
    include_pacing: bool = True
    enrolled_only: bool = True


class BackupRestoreResult(BaseModel):
    """Result of restoring a syllabus backup."""
    model_config = ConfigDict(strict=False)

    success: bool = True
    syllabus_id: str
    restored_completed_leaves: int = 0
    restored_notes: int = 0
    restored_resources: int = 0
    restored_deadlines: int = 0
    restored_revision_schedules: int = 0
    restored_academic_plans: int = 0
    restored_flashcards: int = 0
    restored_practice_questions: int = 0
    mode: str = "clone"
    source_schema_version: str = "2.2"
    warnings: List[str] = Field(default_factory=list)


class BackupEnvelope(BaseModel):
    """Versioned portable backup envelope (Schema 2.2)."""
    model_config = ConfigDict(strict=False)

    schema_version: str = "2.2"
    application: str = "Hierarchical Syllabus Checklist & Progress Tracker"
    exported_at: str
    export_metadata: Optional[Dict[str, Any]] = None
    syllabus: Dict[str, Any]
    enrollment: Optional[Dict[str, Any]] = None
    completed_leaves: List[str] = Field(default_factory=list)
    notes: Dict[str, str] = Field(default_factory=dict)
    resources: List[Dict[str, Any]] = Field(default_factory=list)
    deadlines: Dict[str, Any] = Field(default_factory=dict)
    revision_schedules: List[Dict[str, Any]] = Field(default_factory=list)
    academic_plans: List[Dict[str, Any]] = Field(default_factory=list)
    flashcards: List[Dict[str, Any]] = Field(default_factory=list)
    practice_questions: List[Dict[str, Any]] = Field(default_factory=list)
    metadata: Optional[Dict[str, Any]] = None


# --- Option-C: Web Scraper & URL Ingestion Schemas ---

class EmbeddedDocumentPreview(BaseModel):
    """Preview of a discovered downloadable syllabus document."""
    model_config = ConfigDict(strict=False)

    url: str
    filename: str
    document_type: str
    relevance_score: float = 0.0
    relevance_label: str = "Medium"
    display_title: str


class ScrapePreviewResponse(BaseModel):
    """Read-only preview of scraped web page or direct document."""
    model_config = ConfigDict(strict=False)

    url: str
    final_url: str
    resolved_title: str
    content_type: str
    source_kind: str
    detected_embedded_files: List[EmbeddedDocumentPreview] = Field(default_factory=list)
    content_preview: str = ""
    warnings: List[str] = Field(default_factory=list)
    requires_document_selection: bool = False
    preview_token: Optional[str] = None


class IngestUrlRequest(BaseModel):
    """Request payload to initiate automated syllabus web ingestion."""
    model_config = ConfigDict(strict=False)

    url: str = Field(..., min_length=1)
    follow_embedded_pdf: bool = True
    custom_title: Optional[str] = None
    selected_document_url: Optional[str] = None
    preview_token: Optional[str] = None

    @field_validator("url")
    @classmethod
    def validate_url_syntax(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("URL cannot be empty")
        parsed = urlparse(s)
        if parsed.scheme.lower() not in ("http", "https"):
            raise ValueError("Only http:// and https:// URLs are supported")
        if not parsed.hostname:
            raise ValueError("URL must include a valid hostname")
        return s

    metadata: Dict[str, Any] = Field(default_factory=dict)


# --- Phase 12 Study Analytics & Spaced-Repetition Schemas ---

class CompletionVelocityDay(BaseModel):
    """Daily completion velocity metrics for a single date."""
    model_config = ConfigDict(strict=False)

    date: str = Field(description="ISO date string (YYYY-MM-DD)")
    completed_count: int = 0
    uncompleted_count: int = 0
    net_change: int = 0
    cumulative_completed: int = 0


class StreakMetrics(BaseModel):
    """Consecutive active study days calculated from completion events."""
    model_config = ConfigDict(strict=False)

    current_streak: int = 0
    longest_streak: int = 0
    last_activity_date: Optional[str] = None
    is_active_today: bool = False


class SubjectCoverageItem(BaseModel):
    """Coverage and completion statistics for an enrolled subject."""
    model_config = ConfigDict(strict=False)

    subject_id: str
    subject_code: str
    subject_title: str
    is_lab: bool = False
    total_leaves: int = 0
    completed_leaves: int = 0
    completion_percentage: float = 0.0


class RevisionQueueMetrics(BaseModel):
    """Aggregate counts for the spaced-repetition revision queue."""
    model_config = ConfigDict(strict=False)

    due_today_count: int = 0
    overdue_count: int = 0
    upcoming_7d_count: int = 0
    mastered_count: int = 0
    total_scheduled: int = 0


class ExamRiskItem(BaseModel):
    """Pacing risk evaluation for subjects or semesters with target deadlines."""
    model_config = ConfigDict(strict=False)

    node_id: str
    node_type: str
    title: str
    target_date: str
    days_remaining: int
    total_leaves: int
    completed_leaves: int
    incomplete_leaves: int
    completion_percentage: float
    required_velocity_per_day: float
    current_velocity_per_day: float
    risk_level: str  # "Low", "Moderate", "High", "Critical"
    risk_reason: str


class DailyFocusPoint(BaseModel):
    """Daily focus minutes recorded in the analytics window."""
    model_config = ConfigDict(strict=False)

    date: str = Field(description="ISO date string (YYYY-MM-DD)")
    minutes: int = 0


class StudySessionCreate(BaseModel):
    """Request payload to record a completed focus session."""
    model_config = ConfigDict(strict=False, extra="forbid")

    node_id: str = Field(..., min_length=1, description="Target Tier-4 module or Tier-5 subtopic identifier")
    duration_minutes: int = Field(..., ge=1, le=240, description="Completed focus duration in minutes (1-240)")
    mode: Literal["pomodoro_25", "deep_50", "custom"] = Field(default="pomodoro_25", description="Timer preset mode")
    client_session_id: Optional[str] = Field(default=None, max_length=64, description="Deterministic client idempotency key")


class StudySessionEventResponse(BaseModel):
    """Response payload for a recorded study session event."""
    model_config = ConfigDict(strict=False)

    id: int
    syllabus_id: str
    node_id: str
    node_title: str
    duration_minutes: int
    mode: str
    completed_at: str
    client_session_id: Optional[str] = None
    created_at: str
    is_idempotent_duplicate: bool = False


class SyllabusAnalyticsResponse(BaseModel):
    """Complete analytics payload for the Analytics & Revision workspace."""
    model_config = ConfigDict(strict=False)

    syllabus_id: str
    overall_completion_percentage: float
    total_eligible_leaves: int
    completed_eligible_leaves: int
    remaining_eligible_leaves: int
    streak: StreakMetrics
    velocity_14d: List[CompletionVelocityDay]
    subject_coverage: List[SubjectCoverageItem]
    revision_queue: RevisionQueueMetrics
    exam_risks: List[ExamRiskItem]
    total_focus_minutes: int = 0
    total_focus_sessions: int = 0
    daily_focus_minutes: List[DailyFocusPoint] = Field(default_factory=list)


class DueRevisionItem(BaseModel):
    """A single subtopic leaf due or upcoming for spaced-repetition review."""
    model_config = ConfigDict(strict=False)

    schedule_id: int
    leaf_id: str
    leaf_title: str
    module_id: str
    module_title: str
    subject_id: str
    subject_code: str
    subject_title: str
    semester_id: str
    semester_title: str
    due_date: str  # YYYY-MM-DD
    days_overdue: int
    is_overdue: bool
    repetition_count: int
    interval_days: int
    ease_factor: float
    last_reviewed_at: Optional[str] = None
    has_notes: bool = False
    resource_count: int = 0


class DueRevisionsResponse(BaseModel):
    """Paginated or bounded list of due revision items."""
    model_config = ConfigDict(strict=False)

    syllabus_id: str
    total_due: int
    items: List[DueRevisionItem]


class ReviewRatingRequest(BaseModel):
    """Payload to record a recall quality rating for a topic revision."""
    model_config = ConfigDict(strict=False)

    quality: int = Field(..., ge=1, le=4, description="1: Again, 2: Hard, 3: Good, 4: Easy")
    idempotency_key: Optional[str] = None
    client_review_date: Optional[str] = None


class ReviewRatingResponse(BaseModel):
    """Response returned upon recording a revision review."""
    model_config = ConfigDict(strict=False)

    schedule_id: int
    syllabus_id: str
    leaf_id: str
    repetition_count: int
    interval_days: int
    ease_factor: float
    next_review_date: str
    quality: int
    reviewed_at: str


# =========================================================================
# Phase 13 — Cycle A: Academic Planning & Multi-Syllabus Comparison Schemas
# =========================================================================

GradeScaleType = Literal["10.0", "4.0"]


class SubjectAcademicPlanUpdate(BaseModel):
    """Payload to configure or clear manual credit overrides and target grade points."""
    model_config = ConfigDict(strict=False)

    credit_override: Optional[float] = Field(
        default=None,
        ge=0.0,
        le=30.0,
        description="Manual credit override. If null/cleared, reverts to source declared credits.",
    )
    target_grade_points: Optional[float] = Field(
        default=None,
        description="Target grade points on the chosen grade scale (e.g. 8.5 on 10.0 scale, 3.7 on 4.0 scale).",
    )
    grade_scale: GradeScaleType = Field(
        default="10.0",
        description="Active grading scale standard: '10.0' (default) or '4.0'.",
    )

    @field_validator("credit_override")
    @classmethod
    def validate_credit_override(cls, v: Optional[float]) -> Optional[float]:
        if v is not None:
            import math
            if math.isnan(v) or math.isinf(v):
                raise ValueError("credit_override must be a finite numerical value")
            if v < 0.0 or v > 30.0:
                raise ValueError("credit_override must be between 0.0 and 30.0")
        return v

    @field_validator("target_grade_points")
    @classmethod
    def validate_grade_points_finite(cls, v: Optional[float]) -> Optional[float]:
        if v is not None:
            import math
            if math.isnan(v) or math.isinf(v):
                raise ValueError("target_grade_points must be a finite numerical value")
        return v

    @model_validator(mode="after")
    def validate_grade_scale_range(self) -> "SubjectAcademicPlanUpdate":
        if self.target_grade_points is not None:
            if self.grade_scale == "10.0":
                if self.target_grade_points < 0.0 or self.target_grade_points > 10.0:
                    raise ValueError(
                        f"target_grade_points ({self.target_grade_points}) must be between 0.0 and 10.0 for a 10.0 grade scale"
                    )
            elif self.grade_scale == "4.0":
                if self.target_grade_points < 0.0 or self.target_grade_points > 4.0:
                    raise ValueError(
                        f"target_grade_points ({self.target_grade_points}) must be between 0.0 and 4.0 for a 4.0 grade scale"
                    )
        return self


class SubjectAcademicPlanItem(BaseModel):
    """Subject-level academic planning record combining source credits and manual overrides."""
    model_config = ConfigDict(strict=False)

    subject_id: str
    subject_title: str
    subject_code: Optional[str] = None
    semester_id: str
    semester_title: str
    is_enrolled: bool
    is_lab: bool
    is_elective: bool
    declared_credits: Optional[float] = None
    credit_override: Optional[float] = None
    effective_credits: Optional[float] = None
    ltp: Optional[str] = None
    grade_scale: GradeScaleType = "10.0"
    target_grade_points: Optional[float] = None
    is_gpa_eligible: bool = False
    is_completed: bool = False
    total_leaves: int = 0
    completed_leaves: int = 0


class SemesterCreditSummary(BaseModel):
    """Semester-level academic workload and GPA projection metrics."""
    model_config = ConfigDict(strict=False)

    semester_id: str
    semester_title: str
    semester_number: Optional[int] = None
    enrolled_subject_count: int
    known_credit_subject_count: int
    total_declared_credits: float
    completed_credits: float
    remaining_credits: float
    proportional_earned_estimate: float
    unassigned_credit_count: int
    target_sgpa_10: Optional[float] = None
    target_sgpa_4: Optional[float] = None
    eligible_credits_10: float = 0.0
    eligible_credits_4: float = 0.0


class ProgramCreditSummary(BaseModel):
    """Cumulative program-level academic workload and CGPA projection metrics."""
    model_config = ConfigDict(strict=False)

    total_enrolled_subjects: int
    known_credit_subject_count: int
    total_declared_credits: float
    completed_credits: float
    remaining_credits: float
    proportional_earned_estimate: float
    unassigned_credit_count: int
    target_cgpa_10: Optional[float] = None
    target_cgpa_4: Optional[float] = None
    eligible_credits_10: float = 0.0
    eligible_credits_4: float = 0.0


class GradeScaleProjection(BaseModel):
    """Scale-specific GPA projection summary (10-point vs 4-point scales are strictly isolated)."""
    model_config = ConfigDict(strict=False)

    grade_scale: GradeScaleType
    target_cgpa: Optional[float] = None
    eligible_credits: float
    eligible_subjects_count: int


class AcademicPlanResponse(BaseModel):
    """Authoritative academic plan response with credit metrics and GPA projections."""
    model_config = ConfigDict(strict=False)

    syllabus_id: str
    program_credit_summary: ProgramCreditSummary
    semester_summaries: List[SemesterCreditSummary]
    grade_scale_projections: List[GradeScaleProjection]
    subject_plans: List[SubjectAcademicPlanItem]
    unassigned_credit_subjects: List[str]  # List of subject titles missing credits
    calculation_metadata: Dict[str, Any] = Field(default_factory=dict)


class SyllabusComparisonRequest(BaseModel):
    """Request payload to compare between 2 and 4 unique syllabi."""
    model_config = ConfigDict(strict=False)

    syllabus_ids: List[str] = Field(
        ...,
        min_length=2,
        max_length=4,
        description="List of 2 to 4 unique syllabus identifiers to compare.",
    )

    @field_validator("syllabus_ids")
    @classmethod
    def validate_syllabus_ids(cls, v: List[str]) -> List[str]:
        cleaned = [s.strip() for s in v if s and s.strip()]
        if len(cleaned) < 2:
            raise ValueError("Comparison requires at least 2 unique syllabus IDs")
        if len(cleaned) > 4:
            raise ValueError("Comparison supports at most 4 unique syllabus IDs")
        if len(set(cleaned)) != len(cleaned):
            raise ValueError("Duplicate syllabus IDs are not permitted in comparison")
        return cleaned


class SyllabusComparisonItem(BaseModel):
    """Detailed structural, progress, workload, and credit metrics for a single syllabus in comparison."""
    model_config = ConfigDict(strict=False)

    syllabus_id: str
    title: str
    source_type: str = "upload"  # upload or url
    source_filename: str = ""
    year_count: int = 0
    semester_count: int = 0
    total_subjects: int = 0
    enrolled_subjects: int = 0
    excluded_electives: int = 0
    lab_subjects: int = 0
    lab_ratio_percent: float = 0.0
    total_modules: int = 0
    total_topics: int = 0  # Tier 5 leaves
    completed_topics: int = 0
    completion_percent: float = 0.0
    total_known_declared_credits: float = 0.0
    missing_credit_subject_count: int = 0
    target_gpa_subject_count: int = 0


class SharedSubjectMatch(BaseModel):
    """Identified common or overlapping course between two compared syllabi."""
    model_config = ConfigDict(strict=False)

    subject_title_a: str
    subject_title_b: str
    syllabus_id_a: str
    syllabus_id_b: str
    subject_id_a: str
    subject_id_b: str
    match_type: Literal["exact_title", "course_code", "token_similarity"]
    match_strength: float = Field(ge=0.0, le=1.0)


class SyllabusComparisonResponse(BaseModel):
    """Full multi-syllabus comparison matrix and shared subject analysis."""
    model_config = ConfigDict(strict=False)

    syllabi: List[SyllabusComparisonItem]
    shared_subjects: List[SharedSubjectMatch] = Field(default_factory=list)
    compared_at: str


# ===========================================================================
# Phase 18 Cycle C: Syllabus Comparison, Transfer Credit & Gap Analyzer
# ===========================================================================


class SyllabusComparisonAnalysisRequest(BaseModel):
    """Request payload for directional syllabus comparison, transfer credit, and prerequisite gap analysis."""
    model_config = ConfigDict(strict=False)

    source_syllabus_id: str = Field(..., min_length=1, description="Source syllabus representing prior academic study")
    target_syllabus_id: str = Field(..., min_length=1, description="Target syllabus representing curriculum to follow")

    @field_validator("source_syllabus_id", "target_syllabus_id")
    @classmethod
    def validate_id_format(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("Syllabus ID must not be empty or whitespace only")
        return s

    @model_validator(mode="after")
    def validate_distinct_syllabi(self) -> "SyllabusComparisonAnalysisRequest":
        if self.source_syllabus_id == self.target_syllabus_id:
            raise ValueError("source_syllabus_id and target_syllabus_id must be distinct")
        return self


class SubjectAlignmentItem(BaseModel):
    """Alignment between an enrolled target subject and its closest source subject equivalent."""
    model_config = ConfigDict(strict=False)

    source_subject_id: Optional[str] = None
    source_subject_title: Optional[str] = None
    target_subject_id: str
    target_subject_title: str
    similarity_percent: float = Field(ge=0.0, le=100.0)
    matched_leaves_count: int = Field(ge=0)
    total_target_leaves: int = Field(ge=0)
    matched_modules_count: int = Field(ge=0)
    total_target_modules: int = Field(ge=0)
    target_credits: float = Field(ge=0.0)
    source_completion_percent: float = Field(ge=0.0, le=100.0)
    transfer_status: Literal["full_match", "partial_match", "missing_gap"]


class ModuleAlignmentItem(BaseModel):
    """Alignment between an enrolled target module and its source module equivalent."""
    model_config = ConfigDict(strict=False)

    source_module_id: Optional[str] = None
    source_module_title: Optional[str] = None
    target_subject_id: Optional[str] = None
    target_module_id: str
    target_module_title: str
    similarity_percent: float = Field(ge=0.0, le=100.0)
    matched_leaves_count: int = Field(ge=0)
    total_target_leaves: int = Field(ge=0)
    module_status: Literal["full_match", "partial_match", "missing_gap"]


class CurriculumGapItem(BaseModel):
    """Specific missing or incomplete curriculum gap in the target syllabus."""
    model_config = ConfigDict(strict=False)

    gap_id: str
    gap_type: Literal[
        "missing_subject",
        "missing_module",
        "missing_leaf",
        "incomplete_leaf",
        "partially_covered_module",
    ]
    target_subject_id: str
    target_subject_title: str
    target_module_id: Optional[str] = None
    target_module_title: Optional[str] = None
    missing_leaf_ids: List[str] = Field(default_factory=list)
    missing_leaf_titles: List[str] = Field(default_factory=list)
    incomplete_leaf_ids: List[str] = Field(default_factory=list)
    incomplete_leaf_titles: List[str] = Field(default_factory=list)
    gap_severity: Literal["high", "medium", "low"]
    target_coverage_percent: float = Field(ge=0.0, le=100.0)
    recommended_order: int = Field(ge=1)
    prerequisite_gap: bool = False
    explanation: str


class SyllabusComparisonAnalysisResponse(BaseModel):
    """Full directional curriculum comparison, transfer credit, and gap report."""
    model_config = ConfigDict(strict=False)

    source_syllabus_id: str
    source_syllabus_title: str
    target_syllabus_id: str
    target_syllabus_title: str
    overall_overlap_percent: float = Field(ge=0.0, le=100.0)
    syllabus_equivalence_credits: float = Field(ge=0.0)
    completed_transfer_credits: float = Field(ge=0.0)
    estimated_transfer_credits: float = Field(ge=0.0)
    total_target_credits: float = Field(ge=0.0)
    eligible_target_subject_count: int = Field(ge=0)
    eligible_source_subject_count: int = Field(ge=0)
    matched_subject_count: int = Field(ge=0)
    matched_module_count: int = Field(ge=0)
    matched_target_leaf_count: int = Field(ge=0)
    total_target_leaf_count: int = Field(ge=0)
    subject_alignments: List[SubjectAlignmentItem] = Field(default_factory=list)
    module_alignments: List[ModuleAlignmentItem] = Field(default_factory=list)
    curriculum_gaps: List[CurriculumGapItem] = Field(default_factory=list)
    algorithm_version: str = "1.0.0-deterministic"
    similarity_thresholds: Dict[str, float] = Field(default_factory=dict)
    transfer_estimation_disclaimer: str = (
        "These values are academic planning estimates based on syllabus similarity and recorded completion. "
        "Official transfer-credit decisions are made by the receiving institution."
    )


# ===========================================================================
# Phase 13 Cycle B: AI Study Assistant, Local RAG & Flashcard Schemas
# ===========================================================================


class SyllabusCitationItem(BaseModel):
    """Verifiable source evidence citation grounded in syllabus text, personal notes, or practice questions."""
    model_config = ConfigDict(strict=False, extra="forbid")

    tier: Literal[4, 5] = Field(default=5, description="Canonical curriculum tier (4=Module, 5=Subtopic Leaf)")
    node_id: str = Field(..., min_length=1, description="Verified Tier-4 Module or Tier-5 Subtopic ID")
    node_title: str = Field(..., min_length=1, description="Verified title of the curriculum node")
    breadcrumb: str = Field(..., min_length=1, description="Verified hierarchy breadcrumb (Subject > Module [> Topic])")
    source_type: Literal["syllabus_text", "topic_note", "practice_question"] = Field(
        default="syllabus_text",
        description="Origin source category: syllabus_text, topic_note, or practice_question",
    )
    excerpt: str = Field(..., min_length=1, description="Exact verbatim excerpt from the verified source")
    relevance_score: float = Field(default=1.0, ge=0.0, description="Deterministic retrieval relevance score")

    # Backward-compatible fields preserved for existing consumers & tests
    leaf_id: Optional[str] = Field(default=None, description="Node ID alias for Tier-5/Tier-4 compatibility")
    authority: Optional[Literal["official_syllabus", "personal_note", "practice_question"]] = Field(
        default=None, description="Provenance category alias"
    )
    source_page: Optional[int] = Field(
        default=None, description="1-based page number if supported by official syllabus"
    )
    citation_label: str = Field(
        default="", description="Human-readable citation label (e.g. 'Syllabus Excerpt (p. 4)' or 'My Note')"
    )
    source_quote: str = Field(
        default="", description="Verbatim quote alias matching excerpt"
    )

    @model_validator(mode="before")
    @classmethod
    def normalize_legacy_and_canonical_fields(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        d = dict(data)
        # Reconcile node_id <-> leaf_id
        if not d.get("node_id") and d.get("leaf_id"):
            d["node_id"] = d["leaf_id"]
        if not d.get("leaf_id") and d.get("node_id"):
            d["leaf_id"] = d["node_id"]
        # Reconcile excerpt <-> source_quote
        if not d.get("excerpt") and d.get("source_quote"):
            d["excerpt"] = d["source_quote"]
        if not d.get("source_quote") and d.get("excerpt"):
            d["source_quote"] = d["excerpt"]
        # Reconcile source_type <-> authority
        auth_to_src = {
            "official_syllabus": "syllabus_text",
            "personal_note": "topic_note",
            "practice_question": "practice_question",
        }
        src_to_auth = {
            "syllabus_text": "official_syllabus",
            "topic_note": "personal_note",
            "practice_question": "practice_question",
        }
        if not d.get("source_type") and d.get("authority") in auth_to_src:
            d["source_type"] = auth_to_src[d["authority"]]
        if not d.get("authority"):
            st = d.get("source_type", "syllabus_text")
            d["authority"] = src_to_auth.get(st, "official_syllabus")
        # Populate node_title / breadcrumb defaults for legacy StudyCitation constructors
        if not d.get("node_title"):
            d["node_title"] = d.get("citation_label") or d.get("node_id") or "Topic"
        if not d.get("breadcrumb"):
            d["breadcrumb"] = d.get("citation_label") or d.get("node_title") or "Syllabus"
        if not d.get("citation_label"):
            st = d.get("source_type", "syllabus_text")
            pg = d.get("source_page")
            if st == "topic_note":
                d["citation_label"] = "Personal Note"
            elif st == "practice_question":
                d["citation_label"] = "PYQ Rubric"
            elif pg:
                d["citation_label"] = f"Syllabus Excerpt (p. {pg})"
            else:
                d["citation_label"] = "Syllabus Excerpt"
        return d


# Backward-compatible alias
StudyCitation = SyllabusCitationItem


class GroundedStudyAnswer(BaseModel):
    """Evidence-grounded structured response from the AI Study Assistant."""
    model_config = ConfigDict(strict=False, extra="forbid")

    answer_state: Literal["supported", "partial", "insufficient_evidence"] = Field(
        ..., description="Verified grounding status of the answer"
    )
    answer_markdown: str = Field(
        ..., description="Explanation or answer text formatted in GitHub-flavored Markdown with inline [n] citations"
    )
    citations: List[SyllabusCitationItem] = Field(
        default_factory=list, description="Ordered verified source citations where [n] resolves to citations[n-1]"
    )
    generation_mode: Literal["llm", "deterministic_fallback"] = Field(
        default="deterministic_fallback",
        description="Whether the answer was synthesized by the LLM or deterministic extractive fallback",
    )
    suggested_followups: List[str] = Field(
        default_factory=list,
        description="Grounded follow-up study questions derived from enrolled syllabus topics",
    )


AssistantAskResponse = GroundedStudyAnswer


class StudyAssistantRequest(BaseModel):
    """User query payload for the AI Study Assistant."""
    model_config = ConfigDict(strict=False, extra="forbid")

    question: str = Field(..., min_length=1, max_length=2000, description="Natural-language study question")
    leaf_id: Optional[str] = Field(default=None, max_length=128, description="Optional Tier-5 leaf identifier to scope retrieval")
    subject_id: Optional[str] = Field(default=None, max_length=128, description="Optional Tier-3 subject identifier to scope retrieval")
    focus_node_id: Optional[str] = Field(
        default=None,
        max_length=128,
        description="Optional verified Tier-4 Module or Tier-5 Subtopic ID to boost/focus contextual retrieval",
    )

    @field_validator("question")
    @classmethod
    def validate_question_non_blank(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("question must not be empty or whitespace only")
        return s

    @field_validator("leaf_id", "subject_id", "focus_node_id")
    @classmethod
    def normalize_optional_id(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        s = v.strip()
        return s or None


AssistantAskRequest = StudyAssistantRequest


class StudyFlashcardResponse(BaseModel):
    """Saved study flashcard item with provenance."""
    model_config = ConfigDict(strict=False, extra="forbid")

    id: int
    syllabus_id: str
    leaf_id: str
    front_question: str
    back_answer: str
    citation_label: str
    source_quote: str
    source_type: Literal["official_syllabus", "personal_note"]
    source_page: Optional[int] = None
    created_by: Literal["ai_grounded", "deterministic_fallback", "manual"]
    created_at: str


class FlashcardGenerationResponse(BaseModel):
    """Result of generating flashcards for a specific Tier-5 leaf."""
    model_config = ConfigDict(strict=False, extra="forbid")

    syllabus_id: str
    leaf_id: str
    cards: List[StudyFlashcardResponse]
    generation_mode: Literal["ai_grounded", "deterministic_fallback"]
    count: int
    warnings: List[str] = Field(default_factory=list)


class GeneratedFlashcardItem(BaseModel):
    """Instructor structured generation schema for a single flashcard."""
    model_config = ConfigDict(strict=False, extra="forbid")

    front_question: str = Field(..., description="Active-recall conceptual question based strictly on evidence")
    back_answer: str = Field(..., description="Concise, direct grounded answer based strictly on evidence")
    source_quote: str = Field(..., description="Verbatim exact quotation from the provided evidence")
    source_type: Literal["official_syllabus", "personal_note"] = Field(..., description="official_syllabus or personal_note")
    source_page: Optional[int] = Field(default=None, description="Page number of the quote if from syllabus, or null")


class FlashcardBatchSchema(BaseModel):
    """Instructor structured generation schema for 3 to 5 flashcards."""
    model_config = ConfigDict(strict=False, extra="forbid")

    cards: List[GeneratedFlashcardItem] = Field(
        ..., min_length=1, max_length=5, description="List of 3 to 5 grounded active recall flashcards"
    )


class CalendarFeedTokenResponse(BaseModel):
    """Secure response containing the subscribable calendar feed URL."""
    model_config = ConfigDict(strict=False)

    feed_url: str = Field(..., description="High-entropy tokenized calendar subscription URL")
    enabled: bool = Field(default=True, description="Whether the calendar feed is active")
    created_at: Optional[datetime] = Field(default=None, description="Timestamp of token generation")


# ===========================================================================
# Phase 15 Cycle B: Revocable Read-Only Shareable Progress Links Schemas
# ===========================================================================

class ShareLinkCreateRequest(BaseModel):
    """Request payload to generate or rotate a share link."""
    model_config = ConfigDict(strict=False, extra="forbid")

    include_resources: bool = Field(
        default=False,
        description="Whether to include curated public resource links in the shared progress snapshot",
    )


class ShareLinkResponse(BaseModel):
    """Response containing the generated share URL and plaintext token returned exactly once."""
    model_config = ConfigDict(strict=False)

    share_url: str = Field(..., description="Fully resolved public shareable URL")
    token: str = Field(..., description="Cryptographically secure plaintext bearer token")
    include_resources: bool = Field(default=False, description="Whether curated resources are included")
    created_at: Optional[datetime] = Field(default=None, description="UTC creation timestamp")


class ShareLinkStatusResponse(BaseModel):
    """Safe status info for an active or disabled share link without exposing credentials."""
    model_config = ConfigDict(strict=False)

    share_enabled: bool = Field(default=False, description="Whether public sharing is currently active")
    include_resources: bool = Field(default=False, description="Whether resources are included")
    created_at: Optional[datetime] = Field(default=None, description="UTC creation timestamp if active")


class SharedResourceItem(BaseModel):
    """Sanitized public resource link."""
    model_config = ConfigDict(strict=False)

    id: Optional[int] = None
    node_id: str
    node_type: str
    title: str
    url: str
    resource_type: str = "link"


class SharedSubtopic(BaseModel):
    """Tier 5 Subtopic in read-only shared view."""
    model_config = ConfigDict(strict=False)

    id: str
    title: str
    completed: bool
    order_index: int = 0


class SharedModule(BaseModel):
    """Tier 4 Module in read-only shared view."""
    model_config = ConfigDict(strict=False)

    id: str
    title: str
    module_number: Optional[str] = None
    completed_leaves: int
    total_leaves: int
    progress_percent: float
    topics: List[SharedSubtopic] = Field(default_factory=list)
    order_index: int = 0


class SharedSubject(BaseModel):
    """Tier 3 Subject in read-only shared view."""
    model_config = ConfigDict(strict=False)

    id: str
    code: Optional[str] = None
    title: str
    credits: Optional[float] = None
    is_lab: bool = False
    is_elective: bool = False
    elective_group: Optional[str] = None
    is_enrolled: bool = True
    completed_leaves: int
    total_leaves: int
    progress_percent: float
    modules: List[SharedModule] = Field(default_factory=list)
    order_index: int = 0


class SharedSemester(BaseModel):
    """Tier 2 Semester in read-only shared view."""
    model_config = ConfigDict(strict=False)

    id: str
    title: str
    semester_number: Optional[int] = None
    completed_leaves: int
    total_leaves: int
    progress_percent: float
    subjects: List[SharedSubject] = Field(default_factory=list)
    order_index: int = 0


class SharedAcademicYear(BaseModel):
    """Tier 1 Academic Year in read-only shared view."""
    model_config = ConfigDict(strict=False)

    id: str
    title: str
    year_number: Optional[int] = None
    completed_leaves: int
    total_leaves: int
    progress_percent: float
    semesters: List[SharedSemester] = Field(default_factory=list)
    order_index: int = 0


class SharedProgressAnalytics(BaseModel):
    """Safe aggregate analytics summary."""
    model_config = ConfigDict(strict=False)

    overall_percentage: float
    completed_leaves: int
    total_leaves: int
    total_focus_minutes: int
    current_streak_days: int


class SharedSyllabusSnapshot(BaseModel):
    """Top-level public read-only syllabus snapshot response model."""
    model_config = ConfigDict(strict=False)

    title: str
    created_at: Optional[str] = None
    updated_at: Optional[str] = None
    years: List[SharedAcademicYear] = Field(default_factory=list)
    analytics: SharedProgressAnalytics
    resources: Optional[List[SharedResourceItem]] = None


# ===========================================================================
# Phase 15 Cycle C: Practice Question Bank Schemas
# ===========================================================================

QuestionDifficulty = Literal["easy", "medium", "hard"]
QuestionReadiness = Literal["unattempted", "needs_practice", "solved"]


class PracticeQuestionCreate(BaseModel):
    """Payload to create a new practice question attached to a module or subtopic."""
    model_config = ConfigDict(strict=False, extra="forbid")

    node_id: str = Field(..., min_length=1, description="Tier-4 Module or Tier-5 Subtopic ID")
    question_text: str = Field(..., min_length=1, max_length=4000, description="Question text prompt")
    answer_notes: Optional[str] = Field(default=None, max_length=8000, description="Model solution or explanation")
    exam_year: Optional[int] = Field(default=None, ge=1990, le=2100, description="Examination year")
    paper_label: Optional[str] = Field(default=None, max_length=80, description="Paper / session / shift code")
    difficulty: QuestionDifficulty = Field(default="medium")
    marks: Optional[float] = Field(default=None, gt=0, le=500, description="Weight / maximum marks")
    readiness_status: QuestionReadiness = Field(default="unattempted")

    @field_validator("node_id", "question_text")
    @classmethod
    def validate_non_blank(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("Field cannot be empty or whitespace only")
        return s

    @field_validator("paper_label")
    @classmethod
    def clean_paper_label(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        s = v.strip()
        return s if s else None


class PracticeQuestionUpdate(BaseModel):
    """Payload to partially update a practice question."""
    model_config = ConfigDict(strict=False, extra="forbid")

    question_text: Optional[str] = Field(default=None, min_length=1, max_length=4000)
    answer_notes: Optional[str] = Field(default=None, max_length=8000)
    exam_year: Optional[int] = Field(default=None, ge=1990, le=2100)
    paper_label: Optional[str] = Field(default=None, max_length=80)
    difficulty: Optional[QuestionDifficulty] = None
    marks: Optional[float] = Field(default=None, gt=0, le=500)
    readiness_status: Optional[QuestionReadiness] = None

    @field_validator("question_text")
    @classmethod
    def validate_question_text(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        s = v.strip()
        if not s:
            raise ValueError("question_text cannot be empty or whitespace only")
        return s

    @field_validator("paper_label")
    @classmethod
    def clean_paper_label(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        s = v.strip()
        return s if s else None


class PracticeQuestionResponse(BaseModel):
    """Full practice question record representation."""
    model_config = ConfigDict(strict=False)

    id: str
    syllabus_id: str
    node_id: str
    question_text: str
    answer_notes: Optional[str] = None
    exam_year: Optional[int] = None
    paper_label: Optional[str] = None
    difficulty: str
    marks: Optional[float] = None
    readiness_status: str
    source_quote: Optional[str] = None
    created_by: Optional[str] = "manual"
    created_at: datetime
    updated_at: datetime


class PracticeQuestionSummary(BaseModel):
    """Aggregate readiness metrics across eligible practice questions."""
    model_config = ConfigDict(strict=False)

    total: int = 0
    unattempted: int = 0
    needs_practice: int = 0
    solved: int = 0
    readiness_percent: float = 0.0


class PracticeQuestionListResponse(BaseModel):
    """List of questions with summary and per-node count indices."""
    model_config = ConfigDict(strict=False)

    questions: List[PracticeQuestionResponse] = Field(default_factory=list)
    summary: PracticeQuestionSummary
    node_counts: Dict[str, int] = Field(default_factory=dict)


class SubjectQuestionReadiness(BaseModel):
    """Subject-level breakdown of question bank readiness."""
    model_config = ConfigDict(strict=False)

    subject_id: str
    subject_name: str
    is_enrolled: bool
    total_questions: int = 0
    solved_questions: int = 0
    needs_practice_questions: int = 0
    unattempted_questions: int = 0
    readiness_percent: float = 0.0


class ExamReadinessAnalyticsResponse(BaseModel):
    """Syllabus-wide exam readiness analytics."""
    model_config = ConfigDict(strict=False)

    overall: PracticeQuestionSummary
    by_subject: List[SubjectQuestionReadiness] = Field(default_factory=list)


# =========================================================================
# Phase 16 — AI Question Generator & Smart Daily Study Agenda Schemas
# =========================================================================

class GeneratePracticeQuestionsRequest(BaseModel):
    """Payload to trigger grounded practice question generation."""
    model_config = ConfigDict(strict=False)

    node_id: str = Field(..., min_length=1)
    count: int = Field(default=3, ge=1, le=10)
    difficulty: Literal["easy", "medium", "hard", "mixed"] = "mixed"
    paper_label: Optional[str] = Field(default="AI Mock", max_length=80)
    exam_year: Optional[int] = Field(default=None, ge=1990, le=2100)


class GeneratePracticeQuestionsResponse(BaseModel):
    """Result of grounded practice question generation."""
    model_config = ConfigDict(strict=False)

    generated_count: int
    questions: List[PracticeQuestionResponse] = Field(default_factory=list)
    generation_mode: Literal["llm", "deterministic_fallback"]
    warnings: List[str] = Field(default_factory=list)


class AgendaTaskItem(BaseModel):
    """An individual actionable study task recommended in the daily agenda."""
    model_config = ConfigDict(strict=False)

    task_id: str
    node_id: str
    node_type: Literal["module", "subtopic"]
    node_title: str
    subject_id: str
    subject_title: str
    module_id: Optional[str] = None
    module_title: Optional[str] = None
    priority: Literal["urgent_deadline", "sm2_due", "practice_weak_spot"]
    task_reasons: List[str] = Field(default_factory=list)
    estimated_minutes: int
    title: str
    description: str


class DailyStudyAgendaResponse(BaseModel):
    """Deterministic daily study agenda respecting a target study budget."""
    model_config = ConfigDict(strict=False)

    date: str
    daily_target_minutes: int
    allocated_minutes: int
    overdue_deadline_count: int
    due_revision_count: int
    weak_question_count: int
    readiness_score: Optional[float] = None
    items: List[AgendaTaskItem] = Field(default_factory=list)


# =========================================================================
# Phase 17 — Interactive Quiz & Timed Mock Exam Schemas
# =========================================================================

class MockExamSessionCreateRequest(BaseModel):
    """Payload to start a timed mock exam session."""
    model_config = ConfigDict(strict=False)

    node_id: str = Field(..., min_length=1)
    question_filter: Literal["all", "unattempted_and_needs_practice"] = "all"
    question_count: Optional[int] = Field(default=None, ge=1)
    time_limit_minutes: int = Field(default=15, ge=1, le=240)


class MockExamQuestionResponse(BaseModel):
    """Question presentation schema for active exams, strictly excluding solution notes."""
    model_config = ConfigDict(strict=False)

    id: str
    syllabus_id: str
    node_id: str
    question_text: str
    exam_year: Optional[int] = None
    paper_label: Optional[str] = None
    difficulty: str
    marks: Optional[float] = None
    readiness_status: str
    created_by: Optional[str] = None
    created_at: datetime


class MockExamQuestionWithSolutionResponse(BaseModel):
    """Question schema for guided self-grading, including official solution notes and source grounding."""
    model_config = ConfigDict(strict=False)

    id: str
    syllabus_id: str
    node_id: str
    question_text: str
    answer_notes: Optional[str] = None
    source_quote: Optional[str] = None
    exam_year: Optional[int] = None
    paper_label: Optional[str] = None
    difficulty: str
    marks: Optional[float] = None
    readiness_status: str
    created_by: Optional[str] = None
    created_at: datetime


class MockExamSessionResponse(BaseModel):
    """Response containing authoritative active exam session metadata and questions."""
    model_config = ConfigDict(strict=False)

    session_id: str
    syllabus_id: str
    node_id: str
    node_title: str
    question_ids: List[str]
    questions: List[MockExamQuestionResponse]
    total_questions: int
    time_limit_minutes: int
    started_at: datetime
    expires_at: datetime
    status: str
    saved_answers: Dict[str, str] = Field(default_factory=dict)


class MockExamSolutionsResponse(BaseModel):
    """Response returned upon transitioning to self-grading stage, containing solution notes."""
    model_config = ConfigDict(strict=False)

    session_id: str
    syllabus_id: str
    node_id: str
    node_title: str
    status: str
    questions: List[MockExamQuestionWithSolutionResponse]
    saved_answers: Dict[str, str] = Field(default_factory=dict)


class MockExamAnswerSaveRequest(BaseModel):
    """Draft answer persistence payload during active examination."""
    model_config = ConfigDict(strict=False)

    question_id: str = Field(..., min_length=1)
    user_answer: str = Field(default="", max_length=10000)


class ExamQuestionGradeItem(BaseModel):
    """Individual question grading result submitted by the student."""
    model_config = ConfigDict(strict=False)

    question_id: str = Field(..., min_length=1)
    grade: Literal["correct", "partial", "incorrect"]
    user_answer: Optional[str] = Field(default="", max_length=10000)


class MockExamSubmitRequest(BaseModel):
    """Submission payload containing self-graded results and client-side attempt ID."""
    model_config = ConfigDict(strict=False)

    session_id: str = Field(..., min_length=1)
    client_attempt_id: Optional[str] = Field(default=None, max_length=64)
    time_limit_minutes: int = Field(..., ge=1, le=240)
    duration_seconds: int = Field(default=0, ge=0, le=86400)
    results: List[ExamQuestionGradeItem] = Field(..., min_length=1)


class MockExamAttemptResponse(BaseModel):
    """Immutable record of an evaluated mock exam attempt."""
    model_config = ConfigDict(strict=False)

    id: str
    syllabus_id: str
    node_id: str
    node_title: str
    total_questions: int
    correct_count: int
    partial_count: int
    incorrect_count: int
    score_percent: float
    total_marks: Optional[float] = None
    earned_marks: Optional[float] = None
    duration_seconds: int
    time_limit_minutes: int
    client_attempt_id: Optional[str] = None
    completed_at: datetime
    is_idempotent_duplicate: bool = False


class MockExamSubmitResponse(BaseModel):
    """Response returned after transactional attempt submission and readiness sync."""
    model_config = ConfigDict(strict=False)

    attempt: MockExamAttemptResponse
    updated_readiness_summary: PracticeQuestionSummary
    session_status: str


class MockExamHistoryResponse(BaseModel):
    """List of recent exam attempts for a syllabus or node."""
    model_config = ConfigDict(strict=False)

    syllabus_id: str
    total_attempts: int
    attempts: List[MockExamAttemptResponse]


# =========================================================================
# Phase 17 — Cycle B: Multi-Syllabus Master Daily Agenda Schemas
# =========================================================================

class MasterAgendaTaskItem(BaseModel):
    """An individual actionable study task recommended across all active syllabi."""
    model_config = ConfigDict(strict=False)

    syllabus_id: str
    syllabus_title: str
    node_id: str
    node_type: Literal["module", "subtopic"]
    node_title: str
    breadcrumb: str
    priority: Literal["urgent_deadline", "sm2_due", "low_mock_exam", "weak_question"]
    priority_rank: int
    estimated_minutes: int = 25
    allocated_minutes: int = 0
    is_scheduled: bool = False
    allocation_order: Optional[int] = None
    task_reasons: List[str] = Field(default_factory=list)
    due_date: Optional[str] = None
    next_review_date: Optional[str] = None
    latest_exam_score: Optional[float] = None
    latest_exam_attempt_at: Optional[str] = None
    qualifying_question_count: Optional[int] = None
    title: str
    description: str


class PerSyllabusSummary(BaseModel):
    """Aggregated agenda metrics for a single syllabus in the master plan."""
    model_config = ConfigDict(strict=False)

    syllabus_id: str
    syllabus_title: str
    pending_items: int = 0
    scheduled_items: int = 0
    allocated_minutes: int = 0
    urgent_deadline_count: int = 0
    due_revision_count: int = 0
    low_exam_count: int = 0
    weak_question_count: int = 0


class MasterDailyAgendaResponse(BaseModel):
    """Deterministic multi-syllabus master daily agenda respecting a target study budget."""
    model_config = ConfigDict(strict=False)

    date: str
    daily_target_minutes: int
    allocated_minutes: int
    total_pending_items: int
    scheduled_items_count: int
    unscheduled_items_count: int
    syllabi_count: int
    syllabi_evaluated: int
    syllabi_with_tasks: int
    urgent_deadline_count: int
    due_revision_count: int
    low_exam_count: int
    weak_question_count: int
    items: List[MasterAgendaTaskItem] = Field(default_factory=list)
    per_syllabus_summary: List[PerSyllabusSummary] = Field(default_factory=list)


# =============================================================================
# Phase 18 Cycle B: Authentication & Multi-Tenant User Schemas
# =============================================================================

class GoogleAuthRequest(BaseModel):
    """Payload for Google OAuth 2.0 ID Token verification."""
    model_config = ConfigDict(strict=False, extra="forbid")
    id_token: str = Field(..., min_length=1, description="Google OAuth 2.0 ID Token")


class UserProfileResponse(BaseModel):
    """User profile data returned upon authentication or profile retrieval."""
    model_config = ConfigDict(strict=False)
    id: str
    email: str
    name: str
    picture_url: Optional[str] = None
    unclaimed_syllabi_count: int = 0


class GoogleAuthResponse(BaseModel):
    """Response returned upon successful Google authentication."""
    model_config = ConfigDict(strict=False)
    access_token: str
    token_type: str = "bearer"
    user: UserProfileResponse
    unclaimed_syllabi_count: int = 0


class ClaimLegacyResponse(BaseModel):
    """Response returned after claiming unowned legacy syllabi."""
    model_config = ConfigDict(strict=False)
    claimed_count: int = 0


# =============================================================================
# Phase 19 Cycle A: AI Study Coach & 7-Day Remediation Plan Schemas
# =============================================================================

RemediationActionType = Literal["review_notes", "solve_pyqs", "sm2_recall", "retake_mock"]
RemediationGenerationMode = Literal["llm", "deterministic_fallback"]


class RemediationTaskItem(BaseModel):
    """Actionable remediation task scheduled within a 7-day study plan."""
    model_config = ConfigDict(strict=False)

    task_id: str = Field(..., min_length=1, description="Unique stable task identifier within the plan")
    node_id: str = Field(..., min_length=1, description="Actual syllabus node ID (Tier-4 Module or Tier-5 Subtopic)")
    node_title: str = Field(..., min_length=1, description="Verified title of the syllabus topic")
    breadcrumb: str = Field(..., min_length=1, description="Verified academic hierarchy breadcrumb")
    action_type: RemediationActionType = Field(..., description="Action category: review_notes, solve_pyqs, sm2_recall, retake_mock")
    estimated_minutes: int = Field(..., gt=0, description="Task duration in minutes (>0)")
    rationale: str = Field(..., min_length=1, description="Concise evidence-based reason for scheduling this task")
    completed: bool = Field(default=False, description="Whether student checked off this coaching task")


class RemediationDayPlan(BaseModel):
    """Curriculum recovery schedule for one day of the 7-day remediation plan."""
    model_config = ConfigDict(strict=False)

    day_number: int = Field(..., ge=1, le=7, description="Day index from 1 to 7")
    theme: str = Field(..., min_length=1, description="Short descriptive pedagogical focus for the day")
    tasks: List[RemediationTaskItem] = Field(default_factory=list, description="Ordered remediation tasks")
    total_minutes: int = Field(default=0, ge=0, description="Total minutes allocated across tasks")
    completed_tasks: int = Field(default=0, ge=0, description="Number of completed tasks for this day")
    total_tasks: int = Field(default=0, ge=0, description="Total number of tasks scheduled for this day")


class RemediationPlanResponse(BaseModel):
    """Complete 7-day personalized academic recovery and remediation plan."""
    model_config = ConfigDict(strict=False)

    id: str = Field(..., description="Unique plan identifier")
    syllabus_id: str = Field(..., description="Target syllabus ID")
    daily_minutes_budget: int = Field(..., ge=30, le=360, description="Daily time budget in minutes (30-360)")
    generation_mode: RemediationGenerationMode = Field(..., description="llm or deterministic_fallback")
    coach_summary: str = Field(..., description="Diagnostic analysis and educational strategy")
    days: List[RemediationDayPlan] = Field(..., description="Exactly 7 day schedules")
    created_at: datetime
    updated_at: datetime


class RemediationGenerateRequest(BaseModel):
    """Request payload to generate a 7-day remediation plan."""
    model_config = ConfigDict(strict=False, extra="forbid")

    daily_minutes: int = Field(default=90, ge=30, le=360, description="Target study minutes per day (30 - 360)")


class RemediationTaskToggleRequest(BaseModel):
    """Request payload to toggle remediation task completion."""
    model_config = ConfigDict(strict=False, extra="forbid")

    completed: bool = Field(..., description="Target completion status")


# =============================================================================
# Phase 19 Cycle C: Semester Progress & Mastery Report Card Schemas
# =============================================================================


class ReportSemesterOption(BaseModel):
    """Available semester selector option within a syllabus report."""
    model_config = ConfigDict(strict=False)

    semester_id: str
    semester_title: str
    year_title: str
    enrolled_subject_count: int = 0


class ReportModuleRow(BaseModel):
    """Module/Unit-level (Tier 4) completion metrics inside an enrolled subject."""
    model_config = ConfigDict(strict=False)

    module_id: str
    module_number: Optional[str] = None
    module_title: str
    completed_leaves: int = 0
    total_leaves: int = 0
    mastery_percent: Optional[float] = Field(
        default=None, description="Completed/total leaf percentage; null when module has 0 leaves"
    )


class ReportSubjectRow(BaseModel):
    """Subject/Course-level (Tier 3) mastery, credit, and exam readiness breakdown."""
    model_config = ConfigDict(strict=False)

    subject_id: str
    subject_code: Optional[str] = None
    subject_title: str
    is_elective: bool = False
    is_lab: bool = False
    effective_credits: Optional[float] = None
    completed_leaves: int = 0
    total_leaves: int = 0
    mastery_percent: Optional[float] = Field(
        default=None, description="Completed/total leaf percentage; null when subject has 0 leaves"
    )
    grade_scale: GradeScaleType = "10.0"
    target_grade_points: Optional[float] = None
    exam_readiness_percent: Optional[float] = None
    exam_questions_solved: int = 0
    exam_questions_total: int = 0
    pyq_readiness_percent: Optional[float] = None
    pyq_questions_solved: int = 0
    pyq_questions_total: int = 0
    modules: List[ReportModuleRow] = Field(default_factory=list)


class ReportSemesterSection(BaseModel):
    """Semester-level (Tier 2) progress and credit breakdown."""
    model_config = ConfigDict(strict=False)

    semester_id: str
    year_title: str
    semester_title: str
    enrolled_subject_count: int = 0
    total_enrolled_credits: float = 0.0
    completed_credits: float = 0.0
    completed_leaves: int = 0
    total_leaves: int = 0
    mastery_percent: Optional[float] = Field(
        default=None, description="Sum of enrolled completed leaves / total enrolled leaves; null if 0 leaves"
    )
    projected_sgpa_10: Optional[float] = None
    projected_sgpa_4: Optional[float] = None
    subjects: List[ReportSubjectRow] = Field(default_factory=list)


class ReportPersonalNoteItem(BaseModel):
    """Authorized personal topic note entry included only when include_notes=true."""
    model_config = ConfigDict(strict=False)

    node_id: str
    semester_title: str
    subject_title: str
    module_title: str
    topic_title: str
    content: str


class ReportMockAttemptItem(BaseModel):
    """Recent eligible mock exam attempt summary."""
    model_config = ConfigDict(strict=False)

    attempt_id: str
    node_title: str
    score_percent: float
    total_questions: int
    correct_count: int
    partial_count: int
    incorrect_count: int
    completed_at: str


class ReportSummaryKpis(BaseModel):
    """Executive summary KPIs derived exclusively from enrolled curriculum and analytics."""
    model_config = ConfigDict(strict=False)

    overall_mastery_percent: Optional[float] = Field(
        default=None, description="Null when 0 eligible enrolled leaves exist"
    )
    completed_enrolled_leaves: int = 0
    total_enrolled_leaves: int = 0
    enrolled_subject_count: int = 0
    total_enrolled_credits: float = 0.0
    completed_credits: float = 0.0
    projected_gpa_10: Optional[float] = None
    projected_gpa_4: Optional[float] = None
    projected_gpa_status: Literal["complete", "partial", "unavailable"] = "unavailable"
    projected_gpa_reason: Optional[str] = None
    focus_hours: float = 0.0
    focus_minutes: int = 0
    focus_sessions_count: int = 0
    focus_scope_label: str = "Selected syllabus"
    current_streak_days: int = 0
    longest_streak_days: int = 0
    streak_scope_label: str = "Syllabus-wide"
    sm2_due_count: int = 0
    sm2_overdue_count: int = 0
    sm2_mastered_count: int = 0
    sm2_total_cards: int = 0
    retention_health_percent: Optional[float] = Field(
        default=None,
        description="Explicitly null unless an authentic verified retention rate metric exists",
    )
    practice_readiness_percent: Optional[float] = None
    practice_questions_solved: int = 0
    practice_questions_total: int = 0
    pyq_readiness_percent: Optional[float] = None
    pyq_questions_solved: int = 0
    pyq_questions_total: int = 0
    mock_exam_average_percent: Optional[float] = None
    mock_exam_latest_percent: Optional[float] = None
    mock_exam_attempts_count: int = 0


class ProgressReportCardResponse(BaseModel):
    """Complete read-only Academic Progress & Mastery Report Card (JSON + authoritative Markdown)."""
    model_config = ConfigDict(strict=False)

    syllabus_id: str
    syllabus_title: str
    source_filename: str
    generated_at: str
    scope_label: str
    semester_id: Optional[str] = None
    available_semesters: List[ReportSemesterOption] = Field(default_factory=list)
    summary_kpis: ReportSummaryKpis
    semesters: List[ReportSemesterSection] = Field(default_factory=list)
    recent_mock_attempts: List[ReportMockAttemptItem] = Field(default_factory=list)
    personal_notes: List[ReportPersonalNoteItem] = Field(default_factory=list)
    notes_included: bool = False
    metric_availability: Dict[str, str] = Field(default_factory=dict)
    markdown_content: str


# =============================================================================
# Phase 21 Cycle C: Peer Study Groups & Opt-In Accountability Leaderboards
# =============================================================================

StudyGroupRole = Literal["owner", "member"]


class StudyGroupCreateRequest(BaseModel):
    """Request payload to create a private study group."""
    model_config = ConfigDict(strict=False, extra="forbid")

    name: str = Field(..., min_length=1, max_length=80, description="Study group name (1-80 characters)")
    description: Optional[str] = Field(default=None, max_length=240, description="Optional group description (0-240 characters)")
    max_members: int = Field(default=25, ge=2, le=50, description="Maximum allowed members (2-50, default 25)")

    @field_validator("name")
    @classmethod
    def validate_group_name(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("Group name cannot be empty or whitespace only.")
        if len(s) > 80:
            raise ValueError("Group name cannot exceed 80 characters.")
        return s

    @field_validator("description")
    @classmethod
    def validate_group_description(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        s = v.strip()
        if not s:
            return None
        if len(s) > 240:
            raise ValueError("Group description cannot exceed 240 characters.")
        return s


class StudyGroupJoinRequest(BaseModel):
    """Request payload to join a study group via an 8-character invitation code."""
    model_config = ConfigDict(strict=False, extra="forbid")

    invite_code: str = Field(..., min_length=1, max_length=32, description="8-character invitation code")

    @field_validator("invite_code")
    @classmethod
    def validate_invite_code(cls, v: str) -> str:
        import re

        normalized = v.strip().upper()
        if not normalized:
            raise ValueError("Invitation code cannot be empty.")
        if not re.fullmatch(r"[A-Z0-9]{8}", normalized):
            raise ValueError("Invitation code must be exactly 8 alphanumeric characters.")
        return normalized


class StudyGroupConsentUpdateRequest(BaseModel):
    """Request payload to update the requesting user's leaderboard opt-in consent."""
    model_config = ConfigDict(strict=True, extra="forbid")

    leaderboard_opt_in: bool = Field(..., description="Explicit consent to appear on this group's leaderboard")


class StudyGroupSummary(BaseModel):
    """Safe study group summary returned only to active group members."""
    model_config = ConfigDict(strict=False)

    id: str
    name: str
    description: Optional[str] = None
    member_count: int = Field(..., ge=1)
    max_members: int = Field(..., ge=2, le=50)
    role: StudyGroupRole
    leaderboard_opt_in: bool
    created_at: datetime
    invite_code: Optional[str] = None


class StudyGroupLeaderboardEntry(BaseModel):
    """Privacy-preserving opted-in participant entry on a study group leaderboard."""
    model_config = ConfigDict(strict=False)

    rank: int = Field(..., ge=1)
    display_name: str
    avatar_url: Optional[str] = None
    role: StudyGroupRole
    joined_at: datetime
    weekly_focus_minutes: int = Field(..., ge=0)
    mastery_percent: float = Field(..., ge=0.0, le=100.0)
    streak_days: int = Field(..., ge=0)
    mock_exams_completed: int = Field(..., ge=0)
    is_current_user: bool


class StudyGroupLeaderboardResponse(BaseModel):
    """Group leaderboard response containing only explicitly opted-in participants."""
    model_config = ConfigDict(strict=False)

    group: StudyGroupSummary
    current_user_opt_in: bool
    opted_in_count: int = Field(..., ge=0)
    ranking_policy: str = "deterministic_ordinal"
    entries: List[StudyGroupLeaderboardEntry] = Field(default_factory=list)


class StudyGroupInviteRotationResponse(BaseModel):
    """Response returned to group owner after rotating the invitation code."""
    model_config = ConfigDict(strict=False)

    group_id: str
    invite_code: str
    updated_at: datetime


class StudyGroupLeaveResponse(BaseModel):
    """Response returned when leaving a study group."""
    model_config = ConfigDict(strict=False)

    group_id: str
    left: bool = True
    group_deleted: bool = False
    new_owner_promoted: bool = False
    message: str


class StudyGroupConsentUpdateResponse(BaseModel):
    """Response returned after updating leaderboard participation consent."""
    model_config = ConfigDict(strict=False)

    group_id: str
    leaderboard_opt_in: bool
    updated_at: datetime

