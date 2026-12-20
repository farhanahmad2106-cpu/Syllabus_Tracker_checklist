/**
 * Canonical TypeScript interfaces mirroring the backend Pydantic v2 domain contracts.
 * Strictly models the five-tier academic hierarchy beneath the Document Root.
 */

export type GroundingStatus = 'verified' | 'needs_review' | 'unverified' | 'review_required';

export type EnrollmentStatus = 'mandatory' | 'selected' | 'excluded' | 'pending';

export interface Subtopic {
  id: string;
  title: string;
  source_text: string;
  source_page?: number | null;
  source_location?: string | Record<string, unknown> | null;
  source_document_id?: string | null;
  evidence_status?: GroundingStatus;
  grounding_status?: GroundingStatus;
  source_start_offset?: number | null;
  source_end_offset?: number | null;
  order_index?: number;
}

export interface Module {
  id: string;
  module_number?: string | null;
  title: string;
  contact_hours?: number | null;
  topics: Subtopic[];
  order_index?: number;
  evidence_status?: GroundingStatus;
  grounding_status?: GroundingStatus;
}

export interface Subject {
  id: string;
  code?: string | null;
  title: string;
  credits?: number | null;
  ltp?: string | null;
  is_lab?: boolean;
  is_elective?: boolean;
  elective_group?: string | null;
  is_enrolled?: boolean;
  enrollment_status?: EnrollmentStatus;
  modules: Module[];
  order_index?: number;
  evidence_status?: GroundingStatus;
  grounding_status?: GroundingStatus;
}

export interface Topic {
  id: string;
  title: string;
  subtopics?: Subtopic[];
  topics?: Subtopic[];
  modules?: Module[];
  order_index?: number;
}

export interface Semester {
  id: string;
  title: string;
  semester_number?: number | null;
  subjects?: Subject[];
  topics?: Topic[];
  order_index?: number;
}

export interface AcademicYear {
  id: string;
  title: string;
  year_number?: number | null;
  semesters: Semester[];
  order_index?: number;
}

export type Year = AcademicYear;

export interface HierarchicalSyllabus {
  id: string;
  title: string;
  years: AcademicYear[];
  created_at: string;
  updated_at: string;
  source_filename: string;
  source_type?: 'upload' | 'url';
  source_url?: string | null;
  schema_version: number;
  content_hash?: string | null;
  source_file_hash?: string | null;
  source_file_type?: string;
  extraction_status?: string;
  requires_enrollment_confirmation?: boolean;
}

export interface ProgressSummary {
  total_leaves: number;
  completed_leaves: number;
  progress_percent: number;
}

export interface SyllabusResponse {
  syllabus: HierarchicalSyllabus;
  completed_leaf_ids: string[];
  progress: ProgressSummary;
  node_progress: Record<string, ProgressSummary>;
  warnings: string[];
}

export interface SyllabusSummary {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  source_filename: string;
  source_type?: 'upload' | 'url';
  source_url?: string | null;
  progress: ProgressSummary;
  leaf_count: number;
}

export interface HealthResponse {
  status: string;
  database: string;
  active_provider?: string;
  provider?: {
    name: string;
    is_reachable: boolean;
    message?: string;
  };
  provider_status?: {
    is_reachable: boolean;
    message: string;
  };
  ollama: {
    is_reachable: boolean;
    message: string;
    configured_model: string;
    configured_fallback: string;
    resolved_model: string | null;
    available_models: string[];
  };
}

export interface LeafTogglePayload {
  leaf_id: string;
  is_completed?: boolean;
  completed?: boolean;
}

export interface BulkTogglePayload {
  node_type?: string;
  node_id?: string;
  leaf_ids?: string[];
  is_completed?: boolean;
  completed?: boolean;
}

export interface SyllabusRenamePayload {
  title: string;
}

export type CheckboxCheckedState = boolean | 'indeterminate';

export interface AppConfigResponse {
  max_upload_size_bytes: number;
  max_upload_size_mib: number;
  allowed_extensions: string[];
  active_provider: string;
  configured_model: string;
  active_model: string | null;
  ollama_connected: boolean;
  features: {
    legacy_doc_conversion: boolean;
    evidence_grounding: boolean;
    tri_state_checkboxes: boolean;
    leaf_only_persistence: boolean;
    dual_provider_extraction?: boolean;
    elective_onboarding?: boolean;
  };
  app_version: string;
  schema_version: number;
}

export type UploadStage =
  | 'queued'
  | 'validating'
  | 'extracting_text'
  | 'parsing'
  | 'cleaning'
  | 'chunking'
  | 'extracting'
  | 'extracting_curriculum'
  | 'validating_result'
  | 'merging'
  | 'persisting'
  | 'awaiting_enrollment'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface StartUploadResponse {
  job_id: string;
  stage: UploadStage;
  percent: number;
  message: string;
}

export interface UploadProgress {
  job_id: string;
  stage: UploadStage;
  percent: number;
  message: string;
  syllabus_id?: string | null;
  result: SyllabusResponse | null;
  error: string | null;
}

export interface ParseReviewResponse {
  syllabus_id: string;
  title: string;
  detected_electives: Subject[];
  elective_groups: Record<string, Subject[]> | string[];
  years: AcademicYear[];
  requires_enrollment_confirmation: boolean;
  extraction_warnings?: string[];
}

export interface FinalizeEnrollmentRequest {
  enrolled_subject_ids: string[];
}

export type PacingStatus =
  | 'completed'
  | 'on_track'
  | 'at_risk'
  | 'behind'
  | 'not_set';

export interface PacingMetrics {
  node_id: string;
  target_date?: string | null;
  days_remaining?: number | null;

  total_leaves: number;
  completed_leaves: number;
  remaining_leaves: number;

  remaining_contact_hours: number;

  topics_per_week: number;
  hours_per_week: number;

  status: PacingStatus;
}

export interface SyllabusPacingSummary {
  syllabus_id: string;
  deadlines: Record<string, PacingMetrics>;
}

export interface SetTargetDatePayload {
  node_id: string;
  node_type: 'subject' | 'semester';
  target_date: string;
}

// --- Option-B: Notes, Resources & Export/Restore Types ---

export interface TopicNote {
  leaf_id: string;
  content: string;
  updated_at?: string | null;
}

export type ResourceType = 'youtube' | 'documentation' | 'slides' | 'github' | 'link';
export type ResourceNodeType = 'subtopic' | 'module';

export interface TopicResource {
  id: number;
  node_id: string;
  node_type: ResourceNodeType;
  title: string;
  url: string;
  resource_type: ResourceType;
  created_at: string;
}

export interface AddResourcePayload {
  node_id: string;
  node_type: ResourceNodeType;
  title: string;
  url: string;
  resource_type?: ResourceType;
}

export interface ExportOptions {
  include_notes: boolean;
  include_resources: boolean;
  include_pacing: boolean;
  enrolled_only: boolean;
}

export interface BackupRestorePayload {
  backup_data: Record<string, unknown>;
  mode: 'clone' | 'replace' | 'merge';
  target_syllabus_id?: string;
  passphrase?: string;
}

export interface BackupRestoreResult {
  success: boolean;
  syllabus_id: string;
  restored_completed_leaves: number;
  restored_notes: number;
  restored_resources: number;
  restored_deadlines: number;
  restored_revision_schedules?: number;
  restored_academic_plans?: number;
  restored_flashcards?: number;
  restored_practice_questions?: number;
  mode?: string;
  source_schema_version?: string;
  warnings: string[];
}

// --- Option-C: Web Scraper & Portal Ingestion Types ---

export interface EmbeddedDocumentPreview {
  url: string;
  filename: string;
  document_type: string;
  relevance_score: number;
  relevance_label: string;
  display_title: string;
}

export interface ScrapePreview {
  url: string;
  final_url: string;
  resolved_title: string;
  content_type: string;
  source_kind: 'html' | 'pdf' | 'docx';
  detected_embedded_files: EmbeddedDocumentPreview[];
  content_preview: string;
  warnings: string[];
  requires_document_selection: boolean;
  preview_token?: string | null;
}

export interface IngestUrlPayload {
  url: string;
  follow_embedded_pdf?: boolean;
  custom_title?: string;
  selected_document_url?: string;
  preview_token?: string | null;
}

// --- Phase 12: Study Analytics & Spaced Repetition Types ---

export interface CompletionVelocityDay {
  date: string;
  completed_count: number;
  uncompleted_count: number;
  net_change: number;
  cumulative_completed: number;
}

export interface StreakMetrics {
  current_streak: number;
  longest_streak: number;
  last_activity_date: string | null;
  is_active_today: boolean;
}

export interface SubjectCoverageItem {
  subject_id: string;
  subject_code: string;
  subject_title: string;
  is_lab: boolean;
  total_leaves: number;
  completed_leaves: number;
  completion_percentage: number;
}

export interface RevisionQueueMetrics {
  due_today_count: number;
  overdue_count: number;
  upcoming_7d_count: number;
  mastered_count: number;
  total_scheduled: number;
}

export interface ExamRiskItem {
  node_id: string;
  node_type: string;
  title: string;
  target_date: string;
  days_remaining: number;
  total_leaves: number;
  completed_leaves: number;
  incomplete_leaves: number;
  completion_percentage: number;
  required_velocity_per_day: number;
  current_velocity_per_day: number;
  risk_level: 'Low' | 'Moderate' | 'High' | 'Critical';
  risk_reason: string;
}

export interface DailyFocusPoint {
  date: string;
  minutes: number;
}

export type PomodoroPhase = 'idle' | 'focus' | 'break' | 'paused' | 'completed';
export type PomodoroPreset = 'pomodoro_25' | 'deep_50' | 'custom';

export interface StudySessionCreate {
  node_id: string;
  duration_minutes: number;
  mode: PomodoroPreset;
  client_session_id?: string | null;
}

export interface StudySessionEventResponse {
  id: number;
  syllabus_id: string;
  node_id: string;
  node_title: string;
  duration_minutes: number;
  mode: string;
  completed_at: string;
  client_session_id?: string | null;
  created_at: string;
  is_idempotent_duplicate?: boolean;
}

export interface SyllabusAnalytics {
  syllabus_id: string;
  overall_completion_percentage: number;
  total_eligible_leaves: number;
  completed_eligible_leaves: number;
  remaining_eligible_leaves: number;
  streak: StreakMetrics;
  velocity_14d: CompletionVelocityDay[];
  subject_coverage: SubjectCoverageItem[];
  revision_queue: RevisionQueueMetrics;
  exam_risks: ExamRiskItem[];
  total_focus_minutes?: number;
  total_focus_sessions?: number;
  daily_focus_minutes?: DailyFocusPoint[];
}

export interface DueRevisionItem {
  schedule_id: number;
  leaf_id: string;
  leaf_title: string;
  module_id: string;
  module_title: string;
  subject_id: string;
  subject_code: string;
  subject_title: string;
  semester_id: string;
  semester_title: string;
  due_date: string;
  days_overdue: number;
  is_overdue: boolean;
  repetition_count: number;
  interval_days: number;
  ease_factor: number;
  last_reviewed_at: string | null;
  has_notes: boolean;
  resource_count: number;
}

export interface DueRevisionsResponse {
  syllabus_id: string;
  total_due: number;
  items: DueRevisionItem[];
}

export interface ReviewRatingRequest {
  quality: 1 | 2 | 3 | 4;
  idempotency_key?: string;
  client_review_date?: string;
}

export interface ReviewRatingResponse {
  schedule_id: number;
  syllabus_id: string;
  leaf_id: string;
  repetition_count: number;
  interval_days: number;
  ease_factor: number;
  next_review_date: string;
  quality: number;
  reviewed_at: string;
}

// =========================================================================
// Phase 13 — Cycle A: Academic Planning & Multi-Syllabus Comparison Types
// =========================================================================

export type GradeScale = '10.0' | '4.0';

export interface SubjectAcademicPlanUpdate {
  credit_override?: number | null;
  target_grade_points?: number | null;
  grade_scale?: GradeScale;
}

export interface SubjectAcademicPlanItem {
  subject_id: string;
  subject_title: string;
  subject_code?: string | null;
  semester_id: string;
  semester_title: string;
  is_enrolled: boolean;
  is_lab: boolean;
  is_elective: boolean;
  declared_credits?: number | null;
  credit_override?: number | null;
  effective_credits?: number | null;
  ltp?: string | null;
  grade_scale: GradeScale;
  target_grade_points?: number | null;
  is_gpa_eligible: boolean;
  is_completed: boolean;
  total_leaves: number;
  completed_leaves: number;
}

export interface SemesterCreditSummary {
  semester_id: string;
  semester_title: string;
  semester_number?: number | null;
  enrolled_subject_count: number;
  known_credit_subject_count: number;
  total_declared_credits: number;
  completed_credits: number;
  remaining_credits: number;
  proportional_earned_estimate: number;
  unassigned_credit_count: number;
  target_sgpa_10?: number | null;
  target_sgpa_4?: number | null;
  eligible_credits_10: number;
  eligible_credits_4: number;
}

export interface ProgramCreditSummary {
  total_enrolled_subjects: number;
  known_credit_subject_count: number;
  total_declared_credits: number;
  completed_credits: number;
  remaining_credits: number;
  proportional_earned_estimate: number;
  unassigned_credit_count: number;
  target_cgpa_10?: number | null;
  target_cgpa_4?: number | null;
  eligible_credits_10: number;
  eligible_credits_4: number;
}

export interface GradeScaleProjection {
  grade_scale: GradeScale;
  target_cgpa?: number | null;
  eligible_credits: number;
  eligible_subjects_count: number;
}

export interface AcademicPlanResponse {
  syllabus_id: string;
  program_credit_summary: ProgramCreditSummary;
  semester_summaries: SemesterCreditSummary[];
  grade_scale_projections: GradeScaleProjection[];
  subject_plans: SubjectAcademicPlanItem[];
  unassigned_credit_subjects: string[];
  calculation_metadata: Record<string, unknown>;
}

export interface SyllabusComparisonItem {
  syllabus_id: string;
  title: string;
  source_type: string;
  source_filename: string;
  year_count: number;
  semester_count: number;
  total_subjects: number;
  enrolled_subjects: number;
  excluded_electives: number;
  lab_subjects: number;
  lab_ratio_percent: number;
  total_modules: number;
  total_topics: number;
  completed_topics: number;
  completion_percent: number;
  total_known_declared_credits: number;
  missing_credit_subject_count: number;
  target_gpa_subject_count: number;
}

export interface SharedSubjectMatch {
  subject_title_a: string;
  subject_title_b: string;
  syllabus_id_a: string;
  syllabus_id_b: string;
  subject_id_a: string;
  subject_id_b: string;
  match_type: 'exact_title' | 'course_code' | 'token_similarity';
  match_strength: number;
}

export interface SyllabusComparisonResponse {
  syllabi: SyllabusComparisonItem[];
  shared_subjects: SharedSubjectMatch[];
  compared_at: string;
}

export type CitationSourceType = 'syllabus_text' | 'topic_note' | 'practice_question';

export interface SyllabusCitationItem {
  tier: 4 | 5;
  node_id: string;
  node_title: string;
  breadcrumb: string;
  source_type: CitationSourceType;
  excerpt: string;
  relevance_score: number;
  // Backward-compatible fields populated by backend:
  leaf_id?: string;
  authority?: 'official_syllabus' | 'personal_note' | 'practice_question';
  source_page?: number | null;
  citation_label?: string;
  source_quote?: string;
}

export type StudyCitation = SyllabusCitationItem;

export interface GroundedStudyAnswer {
  answer_state: 'supported' | 'partial' | 'insufficient_evidence';
  answer_markdown: string;
  citations: SyllabusCitationItem[];
  generation_mode?: 'llm' | 'deterministic_fallback';
  suggested_followups?: string[];
}

export type AssistantAskResponse = GroundedStudyAnswer;

export interface StudyAssistantRequest {
  question: string;
  leaf_id?: string | null;
  subject_id?: string | null;
  focus_node_id?: string | null;
}

export type AssistantAskRequest = StudyAssistantRequest;

export interface StudyFlashcard {
  id: number;
  syllabus_id: string;
  leaf_id: string;
  front_question: string;
  back_answer: string;
  citation_label: string;
  source_quote: string;
  source_type: 'official_syllabus' | 'personal_note';
  source_page?: number | null;
  created_by: 'ai_grounded' | 'deterministic_fallback' | 'manual';
  created_at: string;
}

export interface FlashcardGenerationResponse {
  syllabus_id: string;
  leaf_id: string;
  cards: StudyFlashcard[];
  generation_mode: 'ai_grounded' | 'deterministic_fallback';
  count: number;
  warnings?: string[];
}

export interface CalendarExportOptions {
  includeDeadlines?: boolean;
  includeRevisions?: boolean;
  includeCompleted?: boolean;
}

export interface CalendarFeedTokenResponse {
  feed_url: string;
  enabled: boolean;
  created_at?: string;
}

// ===========================================================================
// Phase 15 Cycle B: Revocable Read-Only Shareable Progress Links
// ===========================================================================

export interface ShareLinkResponse {
  share_url: string;
  token: string;
  include_resources: boolean;
  created_at?: string | null;
}

export interface ShareLinkStatusResponse {
  share_enabled: boolean;
  include_resources: boolean;
  created_at?: string | null;
}

export interface SharedResourceItem {
  id?: number | null;
  node_id: string;
  node_type: string;
  title: string;
  url: string;
  resource_type: string;
}

export interface SharedSubtopic {
  id: string;
  title: string;
  completed: boolean;
  order_index?: number;
}

export interface SharedModule {
  id: string;
  title: string;
  module_number?: string | null;
  completed_leaves: number;
  total_leaves: number;
  progress_percent: number;
  topics: SharedSubtopic[];
  order_index?: number;
}

export interface SharedSubject {
  id: string;
  code?: string | null;
  title: string;
  credits?: number | null;
  is_lab?: boolean;
  is_elective?: boolean;
  elective_group?: string | null;
  is_enrolled?: boolean;
  completed_leaves: number;
  total_leaves: number;
  progress_percent: number;
  modules: SharedModule[];
  order_index?: number;
}

export interface SharedSemester {
  id: string;
  title: string;
  semester_number?: number | null;
  completed_leaves: number;
  total_leaves: number;
  progress_percent: number;
  subjects: SharedSubject[];
  order_index?: number;
}

export interface SharedAcademicYear {
  id: string;
  title: string;
  year_number?: number | null;
  completed_leaves: number;
  total_leaves: number;
  progress_percent: number;
  semesters: SharedSemester[];
  order_index?: number;
}

export interface SharedProgressAnalytics {
  overall_percentage: number;
  completed_leaves: number;
  total_leaves: number;
  total_focus_minutes: number;
  current_streak_days: number;
}

export interface SharedSyllabusSnapshot {
  title: string;
  created_at?: string | null;
  updated_at?: string | null;
  years: SharedAcademicYear[];
  analytics: SharedProgressAnalytics;
  resources?: SharedResourceItem[] | null;
}

// ===========================================================================
// Phase 15 Cycle C: Practice Question Bank Types
// ===========================================================================

export type PracticeQuestionDifficulty = 'easy' | 'medium' | 'hard';
export type PracticeQuestionReadiness = 'unattempted' | 'needs_practice' | 'solved';

export interface PracticeQuestion {
  id: string;
  syllabus_id: string;
  node_id: string;
  question_text: string;
  answer_notes?: string | null;
  exam_year?: number | null;
  paper_label?: string | null;
  difficulty: PracticeQuestionDifficulty;
  marks?: number | null;
  readiness_status: PracticeQuestionReadiness;
  source_quote?: string | null;
  created_by?: 'manual' | 'llm' | 'deterministic_fallback' | string | null;
  created_at: string;
  updated_at: string;
}

export interface PracticeQuestionCreate {
  node_id: string;
  question_text: string;
  answer_notes?: string | null;
  exam_year?: number | null;
  paper_label?: string | null;
  difficulty?: PracticeQuestionDifficulty;
  marks?: number | null;
  readiness_status?: PracticeQuestionReadiness;
}

export interface PracticeQuestionUpdate {
  question_text?: string;
  answer_notes?: string | null;
  exam_year?: number | null;
  paper_label?: string | null;
  difficulty?: PracticeQuestionDifficulty;
  marks?: number | null;
  readiness_status?: PracticeQuestionReadiness;
}

export interface PracticeQuestionSummary {
  total: number;
  unattempted: number;
  needs_practice: number;
  solved: number;
  readiness_percent: number;
}

export interface PracticeQuestionListResponse {
  questions: PracticeQuestion[];
  summary: PracticeQuestionSummary;
  node_counts: Record<string, number>;
}

export interface SubjectQuestionReadiness {
  subject_id: string;
  subject_name: string;
  is_enrolled: boolean;
  total_questions: number;
  solved_questions: number;
  needs_practice_questions: number;
  unattempted_questions: number;
  readiness_percent: number;
}

export interface ExamReadinessAnalyticsResponse {
  overall: PracticeQuestionSummary;
  by_subject: SubjectQuestionReadiness[];
}

// ===========================================================================
// Phase 16: AI Question Generator & Smart Daily Study Agenda Types
// ===========================================================================

export interface GeneratePracticeQuestionsRequest {
  node_id: string;
  count?: number;
  difficulty?: PracticeQuestionDifficulty | 'mixed';
  paper_label?: string | null;
  exam_year?: number | null;
}

export interface GeneratePracticeQuestionsResponse {
  generated_count: number;
  questions: PracticeQuestion[];
  generation_mode: 'llm' | 'deterministic_fallback';
  warnings: string[];
}

export type AgendaTaskPriority = 'urgent_deadline' | 'sm2_due' | 'practice_weak_spot';

export interface AgendaTaskItem {
  task_id: string;
  node_id: string;
  node_type: 'module' | 'subtopic';
  node_title: string;
  subject_id: string;
  subject_title: string;
  module_id?: string | null;
  module_title?: string | null;
  priority: AgendaTaskPriority;
  task_reasons: string[];
  estimated_minutes: number;
  title: string;
  description: string;
}

export interface DailyStudyAgendaResponse {
  date: string;
  daily_target_minutes: number;
  allocated_minutes: number;
  overdue_deadline_count: number;
  due_revision_count: number;
  weak_question_count: number;
  readiness_score?: number | null;
  items: AgendaTaskItem[];
}

// ===========================================================================
// Phase 17: Interactive Quiz & Timed Mock Exam Types
// ===========================================================================

export interface MockExamQuestion {
  id: string;
  syllabus_id?: string;
  node_id?: string;
  question_text: string;
  exam_year?: number | null;
  paper_label?: string | null;
  difficulty?: 'easy' | 'medium' | 'hard';
  marks?: number | null;
  readiness_status?: 'unattempted' | 'needs_practice' | 'solved';
  created_by?: string | null;
  created_at?: string;
  answer_notes?: string | null;
  source_quote?: string | null;
}

export interface MockExamSession {
  session_id: string;
  syllabus_id: string;
  node_id: string;
  node_title: string;
  question_ids: string[];
  questions: MockExamQuestion[];
  total_questions: number;
  time_limit_minutes: number;
  started_at: string;
  expires_at: string;
  status: 'active' | 'grading' | 'expired' | 'submitted' | 'cancelled';
  saved_answers: Record<string, string>;
}

export type ExamQuestionGrade = 'correct' | 'partial' | 'incorrect';

export interface ExamQuestionGradeItem {
  question_id: string;
  grade: ExamQuestionGrade;
  user_answer?: string;
}

export interface MockExamSubmitRequest {
  session_id: string;
  client_attempt_id?: string | null;
  time_limit_minutes: number;
  duration_seconds: number;
  results: ExamQuestionGradeItem[];
}

export interface MockExamAttempt {
  id: string;
  syllabus_id: string;
  node_id: string;
  node_title: string;
  total_questions: number;
  correct_count: number;
  partial_count: number;
  incorrect_count: number;
  score_percent: number;
  total_marks?: number | null;
  earned_marks?: number | null;
  duration_seconds: number;
  time_limit_minutes: number;
  client_attempt_id?: string | null;
  completed_at: string;
  created_at?: string;
  is_idempotent_duplicate?: boolean;
}

export interface MockExamSubmitResponse {
  attempt: MockExamAttempt;
  updated_readiness_summary: PracticeQuestionSummary;
  session_status: string;
}

export interface MockExamHistoryResponse {
  syllabus_id: string;
  total_attempts: number;
  attempts: MockExamAttempt[];
}

// ===========================================================================
// Phase 17 — Cycle B: Multi-Syllabus Master Daily Agenda Types
// ===========================================================================

export type MasterAgendaPriority = 'urgent_deadline' | 'sm2_due' | 'low_mock_exam' | 'weak_question';

export interface MasterAgendaTaskItem {
  syllabus_id: string;
  syllabus_title: string;
  node_id: string;
  node_type: 'module' | 'subtopic';
  node_title: string;
  breadcrumb: string;
  priority: MasterAgendaPriority;
  priority_rank: number;
  estimated_minutes: number;
  allocated_minutes: number;
  is_scheduled: boolean;
  allocation_order?: number | null;
  task_reasons: string[];
  due_date?: string | null;
  next_review_date?: string | null;
  latest_exam_score?: number | null;
  latest_exam_attempt_at?: string | null;
  qualifying_question_count?: number | null;
  title: string;
  description: string;
}

export interface PerSyllabusSummary {
  syllabus_id: string;
  syllabus_title: string;
  pending_items: number;
  scheduled_items: number;
  allocated_minutes: number;
  urgent_deadline_count: number;
  due_revision_count: number;
  low_exam_count: number;
  weak_question_count: number;
}

export interface MasterDailyAgendaResponse {
  date: string;
  daily_target_minutes: number;
  allocated_minutes: number;
  total_pending_items: number;
  scheduled_items_count: number;
  unscheduled_items_count: number;
  syllabi_count: number;
  syllabi_evaluated: number;
  syllabi_with_tasks: number;
  urgent_deadline_count: number;
  due_revision_count: number;
  low_exam_count: number;
  weak_question_count: number;
  items: MasterAgendaTaskItem[];
  per_syllabus_summary: PerSyllabusSummary[];
}

// =========================================================================
// Phase 18 — Cycle B: Google OAuth 2.0 & Multi-User Types
// =========================================================================

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  picture_url?: string | null;
  unclaimed_syllabi_count: number;
}

export interface GoogleAuthResponse {
  access_token: string;
  token_type: string;
  user: UserProfile;
  unclaimed_syllabi_count: number;
}

export interface ClaimLegacyResponse {
  claimed_count: number;
  message?: string;
}

// =========================================================================
// Phase 18 — Cycle B (ii): Smart Study & Exam Reminder Notifications
// =========================================================================

export type ReminderCategory = 'sm2_digest' | 'exam_countdown' | 'test';

export type ReminderPlatform = 'native' | 'web';

export type ReminderPermissionStatus = 'granted' | 'denied' | 'prompt' | 'unsupported';

export interface ReminderPreferences {
  enabled: boolean;
  dailyReminderTime: string; // "HH:MM", default "09:00"
  enableSm2Digest: boolean;
  enableExamCountdowns: boolean;
  examLeadDays: number[]; // default [7, 3, 1]
}

export interface ScheduledReminderItem {
  id: number; // Deterministic 32-bit positive integer (1 to 2147483647)
  tag: string; // Unique logical tag e.g. "sm2-daily-{syllabusId}-{date}"
  category: ReminderCategory;
  title: string;
  body: string;
  triggerAt: string; // ISO 8601 string representation of trigger timestamp
  syllabusId?: string;
  syllabusTitle?: string;
  nodeId?: string;
  nodeTitle?: string;
  extra?: Record<string, unknown>;
}

export interface ReminderSyncResult {
  scheduledCount: number;
  cancelledCount: number;
  activeReminders: ScheduledReminderItem[];
  platform: ReminderPlatform;
  timestamp: string;
}

// =========================================================================
// Phase 18 — Cycle C: Syllabus Comparison & Transfer Credit / Gap Analyzer
// =========================================================================

export type TransferMatchStatus = 'full_match' | 'partial_match' | 'missing_gap';

export type CurriculumGapType =
  | 'missing_subject'
  | 'missing_module'
  | 'missing_leaf'
  | 'incomplete_leaf'
  | 'partially_covered_module';

export type GapSeverity = 'high' | 'medium' | 'low';

export interface SyllabusComparisonAnalysisRequest {
  source_syllabus_id: string;
  target_syllabus_id: string;
}

export interface SubjectAlignmentItem {
  source_subject_id?: string | null;
  source_subject_title?: string | null;
  target_subject_id: string;
  target_subject_title: string;
  similarity_percent: number;
  matched_leaves_count: number;
  total_target_leaves: number;
  matched_modules_count: number;
  total_target_modules: number;
  target_credits: number;
  source_completion_percent: number;
  transfer_status: TransferMatchStatus;
}

export interface ModuleAlignmentItem {
  source_module_id?: string | null;
  source_module_title?: string | null;
  target_subject_id?: string | null;
  target_module_id: string;
  target_module_title: string;
  similarity_percent: number;
  matched_leaves_count: number;
  total_target_leaves: number;
  module_status: TransferMatchStatus;
}

export interface CurriculumGapItem {
  gap_id: string;
  gap_type: CurriculumGapType;
  target_subject_id: string;
  target_subject_title: string;
  target_module_id?: string | null;
  target_module_title?: string | null;
  missing_leaf_ids: string[];
  missing_leaf_titles: string[];
  incomplete_leaf_ids: string[];
  incomplete_leaf_titles: string[];
  gap_severity: GapSeverity;
  target_coverage_percent: number;
  recommended_order: number;
  prerequisite_gap: boolean;
  explanation: string;
}

export interface SyllabusComparisonAnalysisResponse {
  source_syllabus_id: string;
  source_syllabus_title: string;
  target_syllabus_id: string;
  target_syllabus_title: string;
  overall_overlap_percent: number;
  syllabus_equivalence_credits: number;
  completed_transfer_credits: number;
  estimated_transfer_credits: number;
  total_target_credits: number;
  eligible_target_subject_count: number;
  eligible_source_subject_count: number;
  matched_subject_count: number;
  matched_module_count: number;
  matched_target_leaf_count: number;
  total_target_leaf_count: number;
  subject_alignments: SubjectAlignmentItem[];
  module_alignments: ModuleAlignmentItem[];
  curriculum_gaps: CurriculumGapItem[];
  algorithm_version: string;
  similarity_thresholds: Record<string, number>;
  transfer_estimation_disclaimer: string;
}

// =========================================================================
// Phase 19 Cycle A: AI Study Coach & 7-Day Remediation Plan Interfaces
// =========================================================================

export type RemediationActionType = 'review_notes' | 'solve_pyqs' | 'sm2_recall' | 'retake_mock';
export type RemediationGenerationMode = 'llm' | 'deterministic_fallback';

export interface RemediationTaskItem {
  task_id: string;
  node_id: string;
  node_title: string;
  breadcrumb: string;
  action_type: RemediationActionType;
  estimated_minutes: number;
  rationale: string;
  completed: boolean;
}

export interface RemediationDayPlan {
  day_number: number;
  theme: string;
  tasks: RemediationTaskItem[];
  total_minutes: number;
  completed_tasks: number;
  total_tasks: number;
}

export interface RemediationPlanResponse {
  id: string;
  syllabus_id: string;
  daily_minutes_budget: number;
  generation_mode: RemediationGenerationMode;
  coach_summary: string;
  days: RemediationDayPlan[];
  created_at: string;
  updated_at: string;
}

// =========================================================================
// Phase 19 Cycle C: Semester Progress & Mastery Report Card Interfaces
// =========================================================================

export interface ReportSemesterOption {
  semester_id: string;
  semester_title: string;
  year_title: string;
  enrolled_subject_count: number;
}

export interface ReportModuleRow {
  module_id: string;
  module_number?: string | null;
  module_title: string;
  completed_leaves: number;
  total_leaves: number;
  mastery_percent: number | null;
}

export interface ReportSubjectRow {
  subject_id: string;
  subject_code?: string | null;
  subject_title: string;
  is_elective: boolean;
  is_lab: boolean;
  effective_credits?: number | null;
  completed_leaves: number;
  total_leaves: number;
  mastery_percent: number | null;
  grade_scale: GradeScale;
  target_grade_points?: number | null;
  exam_readiness_percent?: number | null;
  exam_questions_solved: number;
  exam_questions_total: number;
  pyq_readiness_percent?: number | null;
  pyq_questions_solved: number;
  pyq_questions_total: number;
  modules: ReportModuleRow[];
}

export interface ReportSemesterSection {
  semester_id: string;
  year_title: string;
  semester_title: string;
  enrolled_subject_count: number;
  total_enrolled_credits: number;
  completed_credits: number;
  completed_leaves: number;
  total_leaves: number;
  mastery_percent: number | null;
  projected_sgpa_10?: number | null;
  projected_sgpa_4?: number | null;
  subjects: ReportSubjectRow[];
}

export interface ReportPersonalNoteItem {
  node_id: string;
  semester_title: string;
  subject_title: string;
  module_title: string;
  topic_title: string;
  content: string;
}

export interface ReportMockAttemptItem {
  attempt_id: string;
  node_title: string;
  score_percent: number;
  total_questions: number;
  correct_count: number;
  partial_count: number;
  incorrect_count: number;
  completed_at: string;
}

export interface ReportSummaryKpis {
  overall_mastery_percent: number | null;
  completed_enrolled_leaves: number;
  total_enrolled_leaves: number;
  enrolled_subject_count: number;
  total_enrolled_credits: number;
  completed_credits: number;
  projected_gpa_10?: number | null;
  projected_gpa_4?: number | null;
  projected_gpa_status: 'complete' | 'partial' | 'unavailable';
  projected_gpa_reason?: string | null;
  focus_hours: number;
  focus_minutes: number;
  focus_sessions_count: number;
  focus_scope_label: string;
  current_streak_days: number;
  longest_streak_days: number;
  streak_scope_label: string;
  sm2_due_count: number;
  sm2_overdue_count: number;
  sm2_mastered_count: number;
  sm2_total_cards: number;
  retention_health_percent?: number | null;
  practice_readiness_percent?: number | null;
  practice_questions_solved: number;
  practice_questions_total: number;
  pyq_readiness_percent?: number | null;
  pyq_questions_solved: number;
  pyq_questions_total: number;
  mock_exam_average_percent?: number | null;
  mock_exam_latest_percent?: number | null;
  mock_exam_attempts_count: number;
}

export interface ProgressReportCardResponse {
  syllabus_id: string;
  syllabus_title: string;
  source_filename: string;
  generated_at: string;
  scope_label: string;
  semester_id?: string | null;
  available_semesters: ReportSemesterOption[];
  summary_kpis: ReportSummaryKpis;
  semesters: ReportSemesterSection[];
  recent_mock_attempts: ReportMockAttemptItem[];
  personal_notes: ReportPersonalNoteItem[];
  notes_included: boolean;
  metric_availability: Record<string, string>;
  markdown_content: string;
}

// =========================================================================
// Phase 21 Cycle C: Peer Study Groups & Opt-In Accountability Leaderboards
// =========================================================================

export type StudyGroupRole = 'owner' | 'member';

export interface StudyGroupCreateRequest {
  name: string;
  description?: string | null;
  max_members?: number;
}

export interface StudyGroupJoinRequest {
  invite_code: string;
}

export interface StudyGroupConsentUpdateRequest {
  leaderboard_opt_in: boolean;
}

export interface StudyGroupSummary {
  id: string;
  name: string;
  description?: string | null;
  member_count: number;
  max_members: number;
  role: StudyGroupRole;
  leaderboard_opt_in: boolean;
  created_at: string;
  invite_code?: string | null;
}

export interface StudyGroupLeaderboardEntry {
  rank: number;
  display_name: string;
  avatar_url?: string | null;
  role: StudyGroupRole;
  joined_at: string;
  weekly_focus_minutes: number;
  mastery_percent: number;
  streak_days: number;
  mock_exams_completed: number;
  is_current_user: boolean;
}

export interface StudyGroupLeaderboardResponse {
  group: StudyGroupSummary;
  current_user_opt_in: boolean;
  opted_in_count: number;
  ranking_policy: string;
  entries: StudyGroupLeaderboardEntry[];
}

export interface StudyGroupInviteRotationResponse {
  group_id: string;
  invite_code: string;
  updated_at: string;
}

export interface StudyGroupLeaveResponse {
  group_id: string;
  left: boolean;
  group_deleted: boolean;
  new_owner_promoted: boolean;
  message: string;
}

export interface StudyGroupConsentUpdateResponse {
  group_id: string;
  leaderboard_opt_in: boolean;
  updated_at: string;
}
