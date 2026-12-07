/**
 * Typed API client for Syllabus Tracker backend endpoints.
 */

import type {
  AcademicPlanResponse,
  AddResourcePayload,
  AppConfigResponse,
  BackupRestorePayload,
  BackupRestoreResult,
  CalendarExportOptions,
  CalendarFeedTokenResponse,
  ClaimLegacyResponse,
  DailyStudyAgendaResponse,
  DueRevisionsResponse,
  ExamReadinessAnalyticsResponse,
  ExportOptions,
  FlashcardGenerationResponse,
  GeneratePracticeQuestionsRequest,
  GeneratePracticeQuestionsResponse,
  GoogleAuthResponse,
  GroundedStudyAnswer,
  HealthResponse,
  IngestUrlPayload,
  MasterDailyAgendaResponse,
  MockExamHistoryResponse,
  MockExamSession,
  MockExamSubmitRequest,
  MockExamSubmitResponse,
  PacingMetrics,
  ParseReviewResponse,
  PracticeQuestion,
  PracticeQuestionCreate,
  PracticeQuestionListResponse,
  PracticeQuestionUpdate,
  ProgressReportCardResponse,
  RemediationPlanResponse,
  ReviewRatingRequest,
  ReviewRatingResponse,
  ScrapePreview,
  SetTargetDatePayload,
  ShareLinkResponse,
  ShareLinkStatusResponse,
  SharedSyllabusSnapshot,
  StartUploadResponse,
  StudyAssistantRequest,
  StudyFlashcard,
  StudyGroupConsentUpdateResponse,
  StudyGroupCreateRequest,
  StudyGroupInviteRotationResponse,
  StudyGroupLeaderboardResponse,
  StudyGroupLeaveResponse,
  StudyGroupSummary,
  StudySessionCreate,
  StudySessionEventResponse,
  SubjectAcademicPlanUpdate,
  SyllabusAnalytics,
  SyllabusComparisonAnalysisResponse,
  SyllabusComparisonResponse,
  SyllabusPacingSummary,
  SyllabusResponse,
  SyllabusSummary,
  TopicNote,
  TopicResource,
  UploadProgress,
  UserProfile,
} from '../types/syllabus';
import { isNativePlatform } from './nativeBridge';

/**
 * Resolves the API base URL based on runtime environment.
 * - In native Capacitor environments (Android / iOS WebView), an absolute URL
 *   configured via VITE_API_BASE_URL is required to reach the backend host.
 * - In web / PWA environments, defaults to '/api' or the configured URL.
 */
export function resolveApiBaseUrl(
  configuredUrl?: string,
  isNative: boolean = isNativePlatform()
): string {
  const envUrl = configuredUrl ?? (import.meta.env?.VITE_API_BASE_URL as string | undefined);
  if (envUrl && envUrl.trim() !== '') {
    return envUrl.trim().replace(/\/+$/, '');
  }

  if (isNative) {
    console.warn(
      '[SyllabusTracker:API] VITE_API_BASE_URL is not configured for native mobile platform. ' +
      'Native requests may fail without an absolute backend host. Falling back to http://127.0.0.1:8000/api.'
    );
    return 'http://127.0.0.1:8000/api';
  }

  return '/api';
}

const API_BASE = resolveApiBaseUrl();

export const AUTH_STORAGE_KEY = 'syllabus_tracker_auth_v1';

let currentAuthToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function getStoredAuthToken(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.access_token || null;
  } catch {
    return null;
  }
}

// Initialise token on load if in browser environment
if (typeof window !== 'undefined') {
  currentAuthToken = getStoredAuthToken();
}

export function setAuthToken(token: string | null): void {
  currentAuthToken = token;
}

export function getAuthToken(): string | null {
  return currentAuthToken ?? getStoredAuthToken();
}

export function setOnUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

const nativeFetch = typeof window !== 'undefined' ? window.fetch.bind(window) : globalThis.fetch;

export async function customFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const token = getAuthToken();
  const headers = new Headers(init?.headers);

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await nativeFetch(input, {
    ...init,
    headers,
  });

  const urlStr =
    typeof input === 'string'
      ? input
      : input instanceof URL
      ? input.toString()
      : (input as Request).url;

  if (response.status === 401 && !urlStr.includes('/api/auth/google')) {
    if (onUnauthorizedHandler) {
      onUnauthorizedHandler();
    }
  }

  return response;
}

// Shadow global fetch within this module so all API methods use customFetch
const fetch = customFetch;

export class ApiError extends Error {
  status: number;
  errorType?: string;
  code?: string;
  detail: string;
  retryable?: boolean;

  constructor(
    status: number,
    message: string,
    errorType?: string,
    code?: string,
    retryable?: boolean
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errorType = errorType;
    this.code = code;
    this.detail = message;
    this.retryable = retryable;
  }
}

async function handleResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let errorMessage = `HTTP Error ${response.status}: ${response.statusText}`;
    let errorType = 'HttpError';
    let code: string | undefined = undefined;
    let retryable: boolean | undefined = undefined;

    try {
      const data = await response.json();
      if (data.detail) {
        if (typeof data.detail === 'object' && data.detail !== null) {
          errorMessage = data.detail.message || JSON.stringify(data.detail);
          if (data.detail.code) {
            code = data.detail.code;
          }
        } else {
          errorMessage = String(data.detail);
        }
      }
      if (data.error_type) {
        errorType = data.error_type;
      }
      if (data.code) {
        code = data.code;
      }
      if (typeof data.retryable === 'boolean') {
        retryable = data.retryable;
      }
    } catch {
      // response wasn't JSON
    }

    throw new ApiError(response.status, errorMessage, errorType, code, retryable);
  }

  if (response.status === 204) {
    return null as T;
  }

  return response.json();
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE}/health`);
  return handleResponse<HealthResponse>(res);
}

export async function fetchConfig(): Promise<AppConfigResponse> {
  const res = await fetch(`${API_BASE}/config`);
  return handleResponse<AppConfigResponse>(res);
}

export async function googleLogin(idToken: string): Promise<GoogleAuthResponse> {
  const res = await fetch(`${API_BASE}/auth/google`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id_token: idToken }),
  });
  return handleResponse<GoogleAuthResponse>(res);
}

export async function fetchCurrentUser(): Promise<UserProfile> {
  const res = await fetch(`${API_BASE}/auth/me`);
  return handleResponse<UserProfile>(res);
}

export async function claimLegacySyllabi(): Promise<ClaimLegacyResponse> {
  const res = await fetch(`${API_BASE}/auth/claim-legacy`, {
    method: 'POST',
  });
  return handleResponse<ClaimLegacyResponse>(res);
}

export async function fetchSyllabiList(): Promise<SyllabusSummary[]> {
  const res = await fetch(`${API_BASE}/syllabi`);
  return handleResponse<SyllabusSummary[]>(res);
}

export async function fetchSyllabus(id: string): Promise<SyllabusResponse> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(id)}`);
  return handleResponse<SyllabusResponse>(res);
}

export interface UploadOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  onProgress?: (progress: UploadProgress) => void;
}

export async function startUploadJob(
  file: File,
  options?: { signal?: AbortSignal }
): Promise<StartUploadResponse> {
  const formData = new FormData();
  formData.append('file', file);

  const res = await fetch(`${API_BASE}/upload`, {
    method: 'POST',
    body: formData,
    signal: options?.signal,
  });

  return handleResponse<StartUploadResponse>(res);
}

export async function cancelUploadJob(jobId: string): Promise<void> {
  try {
    await fetch(`${API_BASE}/upload/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
    });
  } catch (err) {
    console.warn(`Failed to cancel upload job '${jobId}':`, err);
  }
}

export async function pollJobStatus(jobId: string): Promise<UploadProgress> {
  const res = await fetch(`${API_BASE}/upload/jobs/${encodeURIComponent(jobId)}`);
  return handleResponse<UploadProgress>(res);
}

export interface ProgressSubscriptionHandlers {
  onProgress?: (progress: UploadProgress) => void;
  onComplete?: (result: SyllabusResponse) => void;
  onError?: (error: ApiError) => void;
}

export function subscribeUploadProgress(
  jobId: string,
  handlers: ProgressSubscriptionHandlers
): () => void {
  let isClosed = false;
  let pollingInterval: ReturnType<typeof setInterval> | null = null;
  let eventSource: EventSource | null = null;

  const cleanup = () => {
    isClosed = true;
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
    if (pollingInterval) {
      clearInterval(pollingInterval);
      pollingInterval = null;
    }
  };

  const startPollingFallback = () => {
    if (isClosed || pollingInterval) return;
    const pollOnce = async () => {
      try {
        const status = await pollJobStatus(jobId);
        if (isClosed) return;
        handlers.onProgress?.(status);

        if ((status.stage === 'completed' || status.stage === 'awaiting_enrollment') && status.result) {
          cleanup();
          handlers.onComplete?.(status.result);
        } else if (status.stage === 'failed') {
          cleanup();
          handlers.onError?.(
            new ApiError(500, status.error || 'Ingestion failed.', 'IngestionFailed')
          );
        } else if (status.stage === 'cancelled') {
          cleanup();
          handlers.onError?.(
            new ApiError(499, 'Ingestion was cancelled.', 'IngestionCancelled')
          );
        }
      } catch (err) {
        if (!isClosed) {
          const msg = err instanceof Error ? err.message : 'Polling failed.';
          handlers.onError?.(new ApiError(500, msg, 'PollingError'));
          cleanup();
        }
      }
    };
    void pollOnce();
    pollingInterval = setInterval(pollOnce, 500);
  };

  try {
    const sseUrl = `${API_BASE}/upload/progress/${encodeURIComponent(jobId)}`;
    eventSource = new EventSource(sseUrl);

    eventSource.addEventListener('progress', (e: MessageEvent) => {
      if (isClosed) return;
      try {
        const data: UploadProgress = JSON.parse(e.data);
        handlers.onProgress?.(data);

        if ((data.stage === 'completed' || data.stage === 'awaiting_enrollment') && data.result) {
          cleanup();
          handlers.onComplete?.(data.result);
        } else if (data.stage === 'failed') {
          cleanup();
          handlers.onError?.(
            new ApiError(500, data.error || data.message || 'Ingestion failed.', 'IngestionFailed')
          );
        } else if (data.stage === 'cancelled') {
          cleanup();
          handlers.onError?.(
            new ApiError(499, 'Ingestion was cancelled by user.', 'IngestionCancelled')
          );
        }
      } catch (parseErr) {
        console.warn('Failed to parse SSE progress payload:', parseErr);
      }
    });

    eventSource.onerror = () => {
      if (isClosed) return;
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
      startPollingFallback();
    };
  } catch {
    startPollingFallback();
  }

  return cleanup;
}

export async function uploadSyllabusFile(
  file: File,
  options?: UploadOptions
): Promise<SyllabusResponse> {
  const job = await startUploadJob(file, { signal: options?.signal });

  if (options?.onProgress) {
    options.onProgress({
      job_id: job.job_id,
      stage: job.stage,
      percent: job.percent,
      message: job.message,
      result: null,
      error: null,
    });
  }

  return new Promise<SyllabusResponse>((resolve, reject) => {
    let unsubscribe: (() => void) | null = null;

    const onAbort = () => {
      if (unsubscribe) unsubscribe();
      cancelUploadJob(job.job_id).catch(() => {});
      reject(
        new ApiError(499, 'Upload request was cancelled by user.', 'UploadCancelled', 'UPLOAD_CANCELLED', true)
      );
    };

    if (options?.signal) {
      if (options.signal.aborted) {
        cancelUploadJob(job.job_id).catch(() => {});
        reject(
          new ApiError(499, 'Upload request was cancelled by user.', 'UploadCancelled', 'UPLOAD_CANCELLED', true)
        );
        return;
      }
      options.signal.addEventListener('abort', onAbort);
    }

    unsubscribe = subscribeUploadProgress(job.job_id, {
      onProgress: (p) => {
        options?.onProgress?.(p);
      },
      onComplete: (res) => {
        if (options?.signal) {
          options.signal.removeEventListener('abort', onAbort);
        }
        resolve(res);
      },
      onError: (err) => {
        if (options?.signal) {
          options.signal.removeEventListener('abort', onAbort);
        }
        reject(err);
      },
    });
  });
}

/**
 * Retrieve aggregated study analytics, 14-day completion velocity, streak metrics, and exam risks.
 */
export async function fetchSyllabusAnalytics(
  syllabusId: string,
  referenceDate?: string
): Promise<SyllabusAnalytics> {
  const url = new URL(`${API_BASE}/syllabus/${syllabusId}/analytics`);
  if (referenceDate) {
    url.searchParams.set('reference_date', referenceDate);
  }
  const response = await fetch(url.toString());
  return handleResponse<SyllabusAnalytics>(response);
}

/**
 * Retrieve subtopics currently due or upcoming for spaced-repetition review.
 */
export async function fetchDueRevisions(
  syllabusId: string,
  includeUpcoming = false,
  limit = 50,
  referenceDate?: string
): Promise<DueRevisionsResponse> {
  const url = new URL(`${API_BASE}/syllabus/${syllabusId}/revisions/due`);
  if (includeUpcoming) {
    url.searchParams.set('include_upcoming', 'true');
  }
  url.searchParams.set('limit', String(limit));
  if (referenceDate) {
    url.searchParams.set('reference_date', referenceDate);
  }
  const response = await fetch(url.toString());
  return handleResponse<DueRevisionsResponse>(response);
}

/**
 * Submit a recall quality rating (1-4) for a spaced-repetition topic revision.
 */
export async function submitRevisionReview(
  syllabusId: string,
  leafId: string,
  payload: ReviewRatingRequest
): Promise<ReviewRatingResponse> {
  const response = await fetch(
    `${API_BASE}/syllabus/${syllabusId}/revisions/${encodeURIComponent(leafId)}/review`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }
  );
  return handleResponse<ReviewRatingResponse>(response);
}


export async function toggleLeaf(
  syllabusId: string,
  leafId: string,
  isCompleted: boolean
): Promise<SyllabusResponse> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/toggle-leaf`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ leaf_id: leafId, is_completed: isCompleted }),
  });
  return handleResponse<SyllabusResponse>(res);
}

export async function toggleBranch(
  syllabusId: string,
  nodeId: string,
  isCompleted: boolean
): Promise<SyllabusResponse> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/bulk-toggle`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ node_id: nodeId, is_completed: isCompleted }),
  });
  return handleResponse<SyllabusResponse>(res);
}

export async function renameSyllabus(
  syllabusId: string,
  title: string
): Promise<SyllabusResponse> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  return handleResponse<SyllabusResponse>(res);
}

export async function deleteSyllabus(syllabusId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}`, {
    method: 'DELETE',
  });
  return handleResponse<void>(res);
}

export async function fetchParseReview(syllabusId: string): Promise<ParseReviewResponse> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/review`);
  return handleResponse<ParseReviewResponse>(res);
}

export async function finalizeEnrollment(
  syllabusId: string,
  enrolledSubjectIds: string[]
): Promise<SyllabusResponse> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/finalize-enrollment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enrolled_subject_ids: enrolledSubjectIds }),
  });
  return handleResponse<SyllabusResponse>(res);
}

export async function updateEnrollment(
  syllabusId: string,
  enrolledSubjectIds: string[]
): Promise<SyllabusResponse> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/update-enrollment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enrolled_subject_ids: enrolledSubjectIds }),
  });
  return handleResponse<SyllabusResponse>(res);
}

export async function fetchSyllabusPacing(
  syllabusId: string,
  signal?: AbortSignal
): Promise<SyllabusPacingSummary> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/pacing`, {
    signal,
  });
  return handleResponse<SyllabusPacingSummary>(res);
}

export async function setNodeDeadline(
  syllabusId: string,
  payload: SetTargetDatePayload,
  signal?: AbortSignal
): Promise<PacingMetrics> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/deadline`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  return handleResponse<PacingMetrics>(res);
}

export async function clearNodeDeadline(
  syllabusId: string,
  nodeId: string,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/deadline/${encodeURIComponent(nodeId)}`,
    {
      method: 'DELETE',
      signal,
    }
  );
  return handleResponse<void>(res);
}

// --- Option-B: Topic Notes API ---

export async function fetchSyllabusNotes(
  syllabusId: string,
  signal?: AbortSignal
): Promise<TopicNote[]> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/notes`, {
    signal,
  });
  return handleResponse<TopicNote[]>(res);
}

export async function fetchTopicNote(
  syllabusId: string,
  leafId: string,
  signal?: AbortSignal
): Promise<TopicNote | null> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/notes/${encodeURIComponent(leafId)}`,
    { signal }
  );
  if (res.status === 404) {
    return null;
  }
  return handleResponse<TopicNote>(res);
}

export async function saveTopicNote(
  syllabusId: string,
  leafId: string,
  content: string,
  signal?: AbortSignal
): Promise<TopicNote> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/notes/${encodeURIComponent(leafId)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
      signal,
    }
  );
  return handleResponse<TopicNote>(res);
}

export async function deleteTopicNote(
  syllabusId: string,
  leafId: string,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/notes/${encodeURIComponent(leafId)}`,
    {
      method: 'DELETE',
      signal,
    }
  );
  return handleResponse<void>(res);
}

// --- Option-B: Learning Resources API ---

export async function fetchSyllabusResources(
  syllabusId: string,
  nodeId?: string,
  nodeType?: string,
  signal?: AbortSignal
): Promise<TopicResource[]> {
  const params = new URLSearchParams();
  if (nodeId) params.append('node_id', nodeId);
  if (nodeType) params.append('node_type', nodeType);
  const q = params.toString() ? `?${params.toString()}` : '';

  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/resources${q}`, {
    signal,
  });
  return handleResponse<TopicResource[]>(res);
}

export async function addTopicResource(
  syllabusId: string,
  payload: AddResourcePayload,
  signal?: AbortSignal
): Promise<TopicResource> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/resources`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  return handleResponse<TopicResource>(res);
}

export async function deleteTopicResource(
  syllabusId: string,
  resourceId: number,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/resources/${encodeURIComponent(resourceId)}`,
    {
      method: 'DELETE',
      signal,
    }
  );
  return handleResponse<void>(res);
}

// --- Option-B: Export & Restore API ---

function buildExportQueryParams(options: ExportOptions): string {
  const params = new URLSearchParams();
  params.append('include_notes', String(options.include_notes));
  params.append('include_resources', String(options.include_resources));
  params.append('include_pacing', String(options.include_pacing));
  params.append('enrolled_only', String(options.enrolled_only));
  return params.toString();
}

export function getExportMarkdownUrl(syllabusId: string, options: ExportOptions): string {
  return `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/export/markdown?${buildExportQueryParams(options)}`;
}

export function getExportJsonUrl(syllabusId: string, options: ExportOptions): string {
  return `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/export/json?${buildExportQueryParams(options)}`;
}

export function getExportHtmlUrl(syllabusId: string, options: ExportOptions): string {
  return `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/export/html?${buildExportQueryParams(options)}`;
}

export async function downloadFileFromUrl(url: string, defaultFilename: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new ApiError(res.status, `Failed to download: ${res.statusText}`);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition');
  let filename = defaultFilename;
  if (disposition && disposition.includes('filename=')) {
    const match = disposition.match(/filename="?([^";]+)"?/);
    if (match && match[1]) {
      filename = match[1];
    }
  }

  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(blobUrl);
}

export async function downloadExportMarkdown(syllabusId: string, options: ExportOptions): Promise<void> {
  const url = getExportMarkdownUrl(syllabusId, options);
  await downloadFileFromUrl(url, `${syllabusId}.md`);
}

export async function downloadExportJson(syllabusId: string, options: ExportOptions): Promise<void> {
  const url = getExportJsonUrl(syllabusId, options);
  await downloadFileFromUrl(url, `${syllabusId}_backup.json`);
}

export function openPrintableHtml(syllabusId: string, options: ExportOptions): void {
  const url = getExportHtmlUrl(syllabusId, options);
  window.open(url, '_blank', 'noopener,noreferrer');
}

// --- Option-C / Phase 14: RFC 5545 iCalendar & Subscribable Calendar Feeds API ---

export function getExportIcsUrl(syllabusId: string, options?: CalendarExportOptions): string {
  const params = new URLSearchParams();
  if (options?.includeDeadlines !== undefined) params.append('include_deadlines', String(options.includeDeadlines));
  if (options?.includeRevisions !== undefined) params.append('include_revisions', String(options.includeRevisions));
  if (options?.includeCompleted !== undefined) params.append('include_completed', String(options.includeCompleted));
  const q = params.toString() ? `?${params.toString()}` : '';
  return `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/export/ics${q}`;
}

export async function exportSyllabusIcs(
  syllabusId: string,
  options?: CalendarExportOptions,
  signal?: AbortSignal
): Promise<string> {
  const url = getExportIcsUrl(syllabusId, options);
  const res = await fetch(url, { signal });
  if (!res.ok) {
    let errorMessage = `Failed to export calendar: ${res.statusText}`;
    try {
      const data = await res.json();
      if (data.detail) errorMessage = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
    } catch {
      // response was not JSON
    }
    throw new ApiError(res.status, errorMessage);
  }
  return res.text();
}

export async function downloadExportIcs(syllabusId: string, options?: CalendarExportOptions): Promise<void> {
  const url = getExportIcsUrl(syllabusId, options);
  await downloadFileFromUrl(url, `${syllabusId}_schedule.ics`);
}

export async function generateCalendarFeedUrl(syllabusId: string, signal?: AbortSignal): Promise<string> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/calendar/feed-token`, {
    method: 'POST',
    signal,
  });
  const data = await handleResponse<CalendarFeedTokenResponse>(res);
  return data.feed_url;
}

export async function revokeCalendarFeed(syllabusId: string, signal?: AbortSignal): Promise<void> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/calendar/feed-token`, {
    method: 'DELETE',
    signal,
  });
  return handleResponse<void>(res);
}

export async function exportSyllabusArchive(
  syllabusId: string,
  passphrase?: string,
  options?: ExportOptions,
  signal?: AbortSignal
): Promise<string> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/export/archive`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      passphrase: passphrase || undefined,
      include_notes: options?.include_notes ?? true,
      include_resources: options?.include_resources ?? true,
      include_pacing: options?.include_pacing ?? true,
      enrolled_only: options?.enrolled_only ?? true,
    }),
    signal,
  });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const errJson = await res.json();
      detail = typeof errJson.detail === 'string' ? errJson.detail : (errJson.detail?.message || JSON.stringify(errJson.detail));
    } catch {
      // fallback
    }
    throw new ApiError(res.status, detail);
  }
  return res.text();
}

export async function restoreSyllabusBackup(
  payload: BackupRestorePayload,
  signal?: AbortSignal
): Promise<BackupRestoreResult> {
  const res = await fetch(`${API_BASE}/syllabus/restore-backup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  return handleResponse<BackupRestoreResult>(res);
}

export async function restoreSyllabusBackupFile(
  file: File,
  mode: 'clone' | 'replace' | 'merge',
  targetSyllabusId?: string,
  passphrase?: string,
  signal?: AbortSignal
): Promise<BackupRestoreResult> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('mode', mode);
  if (targetSyllabusId) {
    formData.append('target_syllabus_id', targetSyllabusId);
  }
  if (passphrase) {
    formData.append('passphrase', passphrase);
  }

  const res = await fetch(`${API_BASE}/syllabus/restore-backup`, {
    method: 'POST',
    body: formData,
    signal,
  });
  return handleResponse<BackupRestoreResult>(res);
}

// --- Option-C: Web Scraper & URL Ingestion API Methods ---

export async function previewScrapeUrl(
  payload: IngestUrlPayload,
  signal?: AbortSignal
): Promise<ScrapePreview> {
  const res = await fetch(`${API_BASE}/scrape/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  return handleResponse<ScrapePreview>(res);
}

export async function startScrapeJob(
  payload: IngestUrlPayload,
  options?: { signal?: AbortSignal }
): Promise<StartUploadResponse> {
  const res = await fetch(`${API_BASE}/scrape/ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: options?.signal,
  });
  return handleResponse<StartUploadResponse>(res);
}

export async function ingestSyllabusUrl(
  payload: IngestUrlPayload,
  options?: UploadOptions
): Promise<SyllabusResponse> {
  const job = await startScrapeJob(payload, { signal: options?.signal });

  if (options?.onProgress) {
    options.onProgress({
      job_id: job.job_id,
      stage: job.stage,
      percent: job.percent,
      message: job.message,
      result: null,
      error: null,
    });
  }

  return new Promise<SyllabusResponse>((resolve, reject) => {
    let unsubscribe: (() => void) | null = null;

    const onAbort = () => {
      if (unsubscribe) unsubscribe();
      cancelUploadJob(job.job_id).catch(() => {});
      reject(
        new ApiError(499, 'Web ingestion was cancelled by user.', 'IngestionCancelled', 'INGESTION_CANCELLED', true)
      );
    };

    if (options?.signal) {
      if (options.signal.aborted) {
        cancelUploadJob(job.job_id).catch(() => {});
        reject(
          new ApiError(499, 'Web ingestion was cancelled by user.', 'IngestionCancelled', 'INGESTION_CANCELLED', true)
        );
        return;
      }
      options.signal.addEventListener('abort', onAbort);
    }

    unsubscribe = subscribeUploadProgress(job.job_id, {
      onProgress: (p) => {
        options?.onProgress?.(p);
      },
      onComplete: (res) => {
        if (options?.signal) {
          options.signal.removeEventListener('abort', onAbort);
        }
        resolve(res);
      },
      onError: (err) => {
        if (options?.signal) {
          options.signal.removeEventListener('abort', onAbort);
        }
        reject(err);
      },
    });
  });
}

// --- Phase 13 Cycle A: Academic Planning & Multi-Syllabus Comparison API ---

export async function fetchAcademicPlan(
  syllabusId: string,
  signal?: AbortSignal
): Promise<AcademicPlanResponse> {
  const res = await fetch(`${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/academic-plan`, {
    signal,
  });
  return handleResponse<AcademicPlanResponse>(res);
}

export async function updateSubjectAcademicPlan(
  syllabusId: string,
  subjectId: string,
  payload: SubjectAcademicPlanUpdate,
  signal?: AbortSignal
): Promise<AcademicPlanResponse> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/subjects/${encodeURIComponent(subjectId)}/academic-plan`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    }
  );
  return handleResponse<AcademicPlanResponse>(res);
}

export async function compareSyllabi(
  syllabusIds: string[],
  signal?: AbortSignal
): Promise<SyllabusComparisonResponse> {
  const res = await fetch(`${API_BASE}/syllabi/compare`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ syllabus_ids: syllabusIds }),
    signal,
  });
  return handleResponse<SyllabusComparisonResponse>(res);
}

export async function compareSyllabiAnalysis(
  sourceSyllabusId: string,
  targetSyllabusId: string,
  signal?: AbortSignal
): Promise<SyllabusComparisonAnalysisResponse> {
  const res = await fetch(`${API_BASE}/syllabi/compare-analysis`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source_syllabus_id: sourceSyllabusId,
      target_syllabus_id: targetSyllabusId,
    }),
    signal,
  });
  return handleResponse<SyllabusComparisonAnalysisResponse>(res);
}

// --- Phase 13 Cycle B: AI Study Assistant & Grounded Flashcards API ---

export async function askStudyAssistant(
  syllabusId: string,
  payload: StudyAssistantRequest,
  signal?: AbortSignal
): Promise<GroundedStudyAnswer> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/assistant/ask`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    }
  );
  return handleResponse<GroundedStudyAnswer>(res);
}

export async function fetchStudyFlashcards(
  syllabusId: string,
  leafId?: string,
  limit: number = 50,
  offset: number = 0,
  signal?: AbortSignal
): Promise<StudyFlashcard[]> {
  const params = new URLSearchParams();
  if (leafId) params.append('leaf_id', leafId);
  params.append('limit', String(limit));
  params.append('offset', String(offset));
  const q = `?${params.toString()}`;

  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/flashcards${q}`,
    { signal }
  );
  return handleResponse<StudyFlashcard[]>(res);
}

export async function generateTopicFlashcards(
  syllabusId: string,
  leafId: string,
  signal?: AbortSignal
): Promise<FlashcardGenerationResponse> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/topics/${encodeURIComponent(leafId)}/flashcards/generate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
    }
  );
  return handleResponse<FlashcardGenerationResponse>(res);
}

export async function deleteStudyFlashcard(
  syllabusId: string,
  cardId: number,
  signal?: AbortSignal
): Promise<{ deleted: boolean; card_id: number }> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/flashcards/${cardId}`,
    {
      method: 'DELETE',
      signal,
    }
  );
  return handleResponse<{ deleted: boolean; card_id: number }>(res);
}

export interface FlashcardExportArtifact {
  content: Blob;
  filename: string;
  mimeType: string;
}

function parseAttachmentFilename(
  contentDisposition: string | null,
  fallbackFilename: string
): string {
  if (!contentDisposition) return fallbackFilename;
  const match = contentDisposition.match(/filename="?([^";\r\n]+)"?/i);
  if (match && match[1]) {
    const candidate = match[1].trim();
    if (candidate) return candidate;
  }
  return fallbackFilename;
}

async function fetchFlashcardExportArtifact(
  syllabusId: string,
  format: 'csv' | 'apkg',
  nodeId?: string,
  signal?: AbortSignal
): Promise<FlashcardExportArtifact> {
  const params = new URLSearchParams();
  if (nodeId && nodeId.trim() !== '') {
    params.append('node_id', nodeId.trim());
  }
  const query = params.toString() ? `?${params.toString()}` : '';
  const url = `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/flashcards/export/${format}${query}`;

  const res = await fetch(url, { signal });
  if (!res.ok) {
    let errorMessage = `Failed to export flashcards (${res.status})`;
    let errorType = 'HttpError';
    try {
      const data = await res.json();
      if (data?.detail) {
        errorMessage = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
      }
      if (data?.error_type) {
        errorType = data.error_type;
      }
    } catch {
      if (res.statusText) {
        errorMessage = `${errorMessage}: ${res.statusText}`;
      }
    }
    throw new ApiError(res.status, errorMessage, errorType);
  }

  const content = await res.blob();
  const defaultMime =
    format === 'csv' ? 'text/csv; charset=utf-8' : 'application/octet-stream';
  const mimeType = res.headers.get('content-type') || defaultMime;
  const filename = parseAttachmentFilename(
    res.headers.get('content-disposition'),
    `syllabus-flashcards.${format}`
  );

  return { content, filename, mimeType };
}

export async function downloadFlashcardsCsv(
  syllabusId: string,
  nodeId?: string,
  signal?: AbortSignal
): Promise<FlashcardExportArtifact> {
  return fetchFlashcardExportArtifact(syllabusId, 'csv', nodeId, signal);
}

export async function downloadFlashcardsApkg(
  syllabusId: string,
  nodeId?: string,
  signal?: AbortSignal
): Promise<FlashcardExportArtifact> {
  return fetchFlashcardExportArtifact(syllabusId, 'apkg', nodeId, signal);
}

export async function logStudySession(
  syllabusId: string,
  payload: StudySessionCreate,
  signal?: AbortSignal
): Promise<StudySessionEventResponse> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/sessions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    }
  );
  return handleResponse<StudySessionEventResponse>(res);
}

// ===========================================================================
// Phase 15 Cycle B: Revocable Read-Only Shareable Progress Links
// ===========================================================================

export async function generateShareLink(
  syllabusId: string,
  includeResources: boolean = false,
  signal?: AbortSignal
): Promise<ShareLinkResponse> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/share-link`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ include_resources: includeResources }),
      signal,
    }
  );
  return handleResponse<ShareLinkResponse>(res);
}

export async function getShareLinkStatus(
  syllabusId: string,
  signal?: AbortSignal
): Promise<ShareLinkStatusResponse> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/share-link`,
    {
      method: 'GET',
      signal,
    }
  );
  return handleResponse<ShareLinkStatusResponse>(res);
}

export async function revokeShareLink(
  syllabusId: string,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/share-link`,
    {
      method: 'DELETE',
      signal,
    }
  );
  return handleResponse<void>(res);
}

export async function fetchSharedSyllabus(
  token: string,
  signal?: AbortSignal
): Promise<SharedSyllabusSnapshot> {
  const res = await fetch(
    `${API_BASE}/shared/${encodeURIComponent(token.trim())}`,
    {
      method: 'GET',
      headers: {
        'Cache-Control': 'no-store',
      },
      signal,
    }
  );
  return handleResponse<SharedSyllabusSnapshot>(res);
}

// ===========================================================================
// Phase 15 Cycle C: Practice Question Bank API
// ===========================================================================

export async function fetchPracticeQuestions(
  syllabusId: string,
  nodeId?: string,
  signal?: AbortSignal
): Promise<PracticeQuestionListResponse> {
  const query = nodeId ? `?node_id=${encodeURIComponent(nodeId)}` : '';
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/questions${query}`,
    {
      method: 'GET',
      signal,
    }
  );
  return handleResponse<PracticeQuestionListResponse>(res);
}

export async function createPracticeQuestion(
  syllabusId: string,
  payload: PracticeQuestionCreate,
  signal?: AbortSignal
): Promise<PracticeQuestion> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/questions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    }
  );
  return handleResponse<PracticeQuestion>(res);
}

export async function updatePracticeQuestion(
  syllabusId: string,
  questionId: string,
  payload: PracticeQuestionUpdate,
  signal?: AbortSignal
): Promise<PracticeQuestion> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/questions/${encodeURIComponent(questionId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    }
  );
  return handleResponse<PracticeQuestion>(res);
}

export async function deletePracticeQuestion(
  syllabusId: string,
  questionId: string,
  signal?: AbortSignal
): Promise<{ deleted: boolean; question_id: string }> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/questions/${encodeURIComponent(questionId)}`,
    {
      method: 'DELETE',
      signal,
    }
  );
  return handleResponse<{ deleted: boolean; question_id: string }>(res);
}

export async function fetchExamReadinessAnalytics(
  syllabusId: string,
  signal?: AbortSignal
): Promise<ExamReadinessAnalyticsResponse> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/questions/readiness`,
    {
      method: 'GET',
      signal,
    }
  );
  return handleResponse<ExamReadinessAnalyticsResponse>(res);
}

export async function generatePracticeQuestions(
  syllabusId: string,
  payload: GeneratePracticeQuestionsRequest,
  signal?: AbortSignal
): Promise<GeneratePracticeQuestionsResponse> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/questions/generate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    }
  );
  return handleResponse<GeneratePracticeQuestionsResponse>(res);
}

export async function fetchDailyStudyAgenda(
  syllabusId: string,
  dailyMinutes: number = 90,
  signal?: AbortSignal
): Promise<DailyStudyAgendaResponse> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/agenda?daily_minutes=${dailyMinutes}`,
    {
      method: 'GET',
      signal,
    }
  );
  return handleResponse<DailyStudyAgendaResponse>(res);
}

export async function fetchMasterDailyAgenda(
  dailyMinutes: number = 90,
  syllabusIds?: string[],
  signal?: AbortSignal
): Promise<MasterDailyAgendaResponse> {
  const params = new URLSearchParams();
  params.set('daily_minutes', String(dailyMinutes));
  if (syllabusIds && syllabusIds.length > 0) {
    params.set('syllabus_ids', syllabusIds.join(','));
  }
  const res = await fetch(`${API_BASE}/agenda/master?${params.toString()}`, {
    method: 'GET',
    signal,
  });
  return handleResponse<MasterDailyAgendaResponse>(res);
}

// ===========================================================================
// Phase 17: Interactive Quiz & Timed Mock Exam Endpoints
// ===========================================================================

export async function startMockExamSession(
  syllabusId: string,
  payload: {
    node_id: string;
    question_filter?: 'all' | 'unattempted_and_needs_practice';
    question_count?: number | null;
    time_limit_minutes: number;
  },
  signal?: AbortSignal
): Promise<MockExamSession> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/exams/start`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    }
  );
  return handleResponse<MockExamSession>(res);
}

export async function saveMockExamAnswer(
  syllabusId: string,
  sessionId: string,
  questionId: string,
  userAnswer: string,
  signal?: AbortSignal
): Promise<{ status: string; session_id: string; question_id: string }> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/exams/${encodeURIComponent(sessionId)}/answers`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question_id: questionId, user_answer: userAnswer }),
      signal,
    }
  );
  return handleResponse<{ status: string; session_id: string; question_id: string }>(res);
}

export async function finishMockExamSession(
  syllabusId: string,
  sessionId: string,
  signal?: AbortSignal
): Promise<MockExamSession> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/exams/${encodeURIComponent(sessionId)}/finish`,
    {
      method: 'POST',
      signal,
    }
  );
  return handleResponse<MockExamSession>(res);
}

export async function fetchMockExamSession(
  syllabusId: string,
  sessionId: string,
  signal?: AbortSignal
): Promise<MockExamSession> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/exams/${encodeURIComponent(sessionId)}`,
    {
      method: 'GET',
      signal,
    }
  );
  return handleResponse<MockExamSession>(res);
}

export async function submitMockExam(
  syllabusId: string,
  payload: MockExamSubmitRequest,
  signal?: AbortSignal
): Promise<MockExamSubmitResponse> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/exams/submit`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    }
  );
  return handleResponse<MockExamSubmitResponse>(res);
}

export async function fetchMockExamHistory(
  syllabusId: string,
  nodeId?: string,
  limit: number = 20,
  signal?: AbortSignal
): Promise<MockExamHistoryResponse> {
  let url = `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/exams/history?limit=${limit}`;
  if (nodeId) {
    url += `&node_id=${encodeURIComponent(nodeId)}`;
  }
  const res = await fetch(url, {
    method: 'GET',
    signal,
  });
  return handleResponse<MockExamHistoryResponse>(res);
}

// =========================================================================
// Phase 19 Cycle A: AI Study Coach & 7-Day Remediation Plan API
// =========================================================================

export async function generateRemediationPlan(
  syllabusId: string,
  dailyMinutes: number = 90,
  signal?: AbortSignal
): Promise<RemediationPlanResponse> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/remediation/generate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ daily_minutes: dailyMinutes }),
      signal,
    }
  );
  return handleResponse<RemediationPlanResponse>(res);
}

export async function fetchLatestRemediationPlan(
  syllabusId: string,
  signal?: AbortSignal
): Promise<RemediationPlanResponse> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/remediation/latest`,
    {
      method: 'GET',
      signal,
    }
  );
  return handleResponse<RemediationPlanResponse>(res);
}

export async function toggleRemediationTask(
  syllabusId: string,
  planId: string,
  taskId: string,
  completed: boolean,
  signal?: AbortSignal
): Promise<RemediationPlanResponse> {
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/remediation/${encodeURIComponent(planId)}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ completed }),
      signal,
    }
  );
  return handleResponse<RemediationPlanResponse>(res);
}

// =========================================================================
// Phase 19 Cycle C: Semester Progress & Mastery Report Card API
// =========================================================================

export async function fetchProgressReportCard(
  syllabusId: string,
  options?: { semesterId?: string; includeNotes?: boolean },
  signal?: AbortSignal
): Promise<ProgressReportCardResponse> {
  const params = new URLSearchParams();
  if (options?.semesterId) {
    params.set('semester_id', options.semesterId);
  }
  params.set('include_notes', String(Boolean(options?.includeNotes)));
  const qs = params.toString();
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/report-card?${qs}`,
    {
      method: 'GET',
      signal,
    }
  );
  return handleResponse<ProgressReportCardResponse>(res);
}

export async function fetchProgressReportCardMarkdown(
  syllabusId: string,
  options?: { semesterId?: string; includeNotes?: boolean },
  signal?: AbortSignal
): Promise<{ content: string; filename: string }> {
  const params = new URLSearchParams();
  if (options?.semesterId) {
    params.set('semester_id', options.semesterId);
  }
  params.set('include_notes', String(Boolean(options?.includeNotes)));
  const qs = params.toString();
  const res = await fetch(
    `${API_BASE}/syllabus/${encodeURIComponent(syllabusId)}/report-card/markdown?${qs}`,
    {
      method: 'GET',
      signal,
    }
  );
  if (!res.ok) {
    await handleResponse<unknown>(res);
  }
  const content = await res.text();
  const disp = res.headers.get('Content-Disposition') || '';
  const match = disp.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || 'syllabus-progress-report.md';
  return { content, filename };
}

// =========================================================================
// Phase 21 Cycle C: Peer Study Groups & Opt-In Accountability Leaderboards
// =========================================================================

export async function createStudyGroup(
  payload: StudyGroupCreateRequest,
  signal?: AbortSignal
): Promise<StudyGroupSummary> {
  const res = await fetch(`${API_BASE}/study-groups`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  return handleResponse<StudyGroupSummary>(res);
}

export async function joinStudyGroup(
  inviteCode: string,
  signal?: AbortSignal
): Promise<StudyGroupSummary> {
  const res = await fetch(`${API_BASE}/study-groups/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ invite_code: inviteCode }),
    signal,
  });
  return handleResponse<StudyGroupSummary>(res);
}

export async function fetchStudyGroups(
  signal?: AbortSignal
): Promise<StudyGroupSummary[]> {
  const res = await fetch(`${API_BASE}/study-groups`, {
    method: 'GET',
    signal,
  });
  return handleResponse<StudyGroupSummary[]>(res);
}

export async function fetchStudyGroupLeaderboard(
  groupId: string,
  signal?: AbortSignal
): Promise<StudyGroupLeaderboardResponse> {
  const res = await fetch(
    `${API_BASE}/study-groups/${encodeURIComponent(groupId)}/leaderboard`,
    {
      method: 'GET',
      signal,
    }
  );
  return handleResponse<StudyGroupLeaderboardResponse>(res);
}

export async function rotateStudyGroupCode(
  groupId: string,
  signal?: AbortSignal
): Promise<StudyGroupInviteRotationResponse> {
  const res = await fetch(
    `${API_BASE}/study-groups/${encodeURIComponent(groupId)}/rotate-code`,
    {
      method: 'POST',
      signal,
    }
  );
  return handleResponse<StudyGroupInviteRotationResponse>(res);
}

export async function leaveStudyGroup(
  groupId: string,
  signal?: AbortSignal
): Promise<StudyGroupLeaveResponse> {
  const res = await fetch(
    `${API_BASE}/study-groups/${encodeURIComponent(groupId)}/leave`,
    {
      method: 'DELETE',
      signal,
    }
  );
  return handleResponse<StudyGroupLeaveResponse>(res);
}

export async function updateStudyGroupConsent(
  groupId: string,
  leaderboardOptIn: boolean,
  signal?: AbortSignal
): Promise<StudyGroupConsentUpdateResponse> {
  const res = await fetch(
    `${API_BASE}/study-groups/${encodeURIComponent(groupId)}/consent`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leaderboard_opt_in: leaderboardOptIn }),
      signal,
    }
  );
  return handleResponse<StudyGroupConsentUpdateResponse>(res);
}
