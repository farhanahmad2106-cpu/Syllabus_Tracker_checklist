import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Play,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Flag,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  Award,
  Sparkles,
  HelpCircle,
  FileQuestion,
  RefreshCw,
  Check,
  AlertCircle,
} from 'lucide-react';
import type {
  ExamQuestionGrade,
  MockExamAttempt,
  MockExamQuestion,
  MockExamSession,
  MockExamSubmitRequest,
} from '../types/syllabus';
import {
  fetchPracticeQuestions,
  finishMockExamSession,
  saveMockExamAnswer,
  startMockExamSession,
  submitMockExam,
} from '../lib/api';
import { DEFAULT_USER_ID, enqueueMutation } from '../lib/offlineStore';

export interface MockExamModalProps {
  isOpen: boolean;
  onClose: () => void;
  syllabusId: string;
  nodeId?: string | null;
  nodeTier?: 'module' | 'subtopic';
  nodeTitle?: string;
  targetNodeId?: string | null;
  targetNodeTier?: 'module' | 'subtopic';
  targetNodeTitle?: string;
  onOpenQuestionBank?: () => void;
  onExamSubmitted?: () => void;
  onExamCompleted?: () => void;
}

type ExamStage = 'setup' | 'exam' | 'grading' | 'summary';

export const MockExamModal: React.FC<MockExamModalProps> = ({
  isOpen,
  onClose,
  syllabusId,
  nodeId: propNodeId,
  nodeTier: propNodeTier,
  nodeTitle: propNodeTitle,
  targetNodeId,
  targetNodeTier,
  targetNodeTitle,
  onOpenQuestionBank,
  onExamSubmitted,
  onExamCompleted,
}) => {
  const nodeId = propNodeId || targetNodeId || null;
  const nodeTier = propNodeTier || targetNodeTier || 'module';
  const nodeTitle = propNodeTitle || targetNodeTitle || '';
  // Stage management
  const [stage, setStage] = useState<ExamStage>('setup');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Setup options
  const [questionFilter, setQuestionFilter] = useState<'all' | 'unattempted_and_needs_practice'>('all');
  const [questionCountSelect, setQuestionCountSelect] = useState<'3' | '5' | '10' | 'all'>('5');
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<number>(15);
  const [availableQuestionsCount, setAvailableQuestionsCount] = useState<number | null>(null);

  // Active exam state
  const [session, setSession] = useState<MockExamSession | null>(null);
  const [questions, setQuestions] = useState<MockExamQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [flaggedQuestions, setFlaggedQuestions] = useState<Set<string>>(new Set());

  // Timestamp-based countdown
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [totalDurationSeconds, setTotalDurationSeconds] = useState<number>(0);
  const [isTimerWarning, setIsTimerWarning] = useState<boolean>(false);

  // Guided grading state
  const [grades, setGrades] = useState<Record<string, ExamQuestionGrade>>({});
  const [confirmDialog, setConfirmDialog] = useState<
    'none' | 'submit_exam' | 'abort_exam' | 'finalize_grades'
  >('none');

  // Final submission state
  const [attemptResult, setAttemptResult] = useState<MockExamAttempt | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isOfflineQueued, setIsOfflineQueued] = useState<boolean>(false);

  // Client attempt ID generated once per exam finalization
  const clientAttemptIdRef = useRef<string | null>(null);

  // Load available question counts when entering setup
  useEffect(() => {
    if (!isOpen || !nodeId) return;

    let cancelled = false;
    async function checkAvailableQuestions() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchPracticeQuestions(syllabusId, nodeId || undefined);
        if (!cancelled) {
          const eligible = res.questions || [];
          setAvailableQuestionsCount(eligible.length);
        }
      } catch (err: any) {
        if (!cancelled) {
          setError(err?.message || 'Unable to check question bank readiness.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    checkAvailableQuestions();

    return () => {
      cancelled = true;
    };
  }, [isOpen, syllabusId, nodeId]);

  // Reset modal state on open
  useEffect(() => {
    if (isOpen) {
      setStage('setup');
      setCurrentIndex(0);
      setAnswers({});
      setFlaggedQuestions(new Set());
      setGrades({});
      setConfirmDialog('none');
      setAttemptResult(null);
      setIsSubmitting(false);
      setIsOfflineQueued(false);
      clientAttemptIdRef.current = null;
    }
  }, [isOpen]);

  // Timestamp-based countdown timer
  useEffect(() => {
    if (stage !== 'exam' || !session) return;

    const endTimeMs = Date.parse(session.expires_at);
    const totalSec = session.time_limit_minutes * 60;
    setTotalDurationSeconds(totalSec);

    const updateTimer = () => {
      const now = Date.now();
      const diffMs = Math.max(0, endTimeMs - now);
      const diffSec = Math.floor(diffMs / 1000);
      setRemainingSeconds(diffSec);

      // Warning when <= 20% time remaining
      setIsTimerWarning(diffSec <= totalSec * 0.2);

      if (diffMs <= 0) {
        // Automatic transition to self-grading stage
        handleTransitionToGrading();
      }
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [stage, session]);

  // Format MM:SS
  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // Stage 1 -> Stage 2: Start Exam
  const handleStartExam = async () => {
    if (!nodeId) return;
    setLoading(true);
    setError(null);

    try {
      const qCount = questionCountSelect === 'all' ? null : parseInt(questionCountSelect, 10);
      const newSession = await startMockExamSession(syllabusId, {
        node_id: nodeId,
        question_filter: questionFilter,
        question_count: qCount,
        time_limit_minutes: timeLimitMinutes,
      });

      setSession(newSession);
      setQuestions(newSession.questions || []);
      setAnswers(newSession.saved_answers || {});
      setCurrentIndex(0);
      setStage('exam');
    } catch (err: any) {
      setError(err?.message || 'Failed to start mock exam session.');
    } finally {
      setLoading(false);
    }
  };

  // Answer draft change
  const handleAnswerChange = (questionId: string, text: string) => {
    setAnswers((prev) => ({ ...prev, [questionId]: text }));
    if (session) {
      saveMockExamAnswer(syllabusId, session.session_id, questionId, text).catch(() => {
        // Silent draft persistence failure; local state remains authoritative
      });
    }
  };

  // Toggle flag for question review
  const toggleFlag = (questionId: string) => {
    setFlaggedQuestions((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) {
        next.delete(questionId);
      } else {
        next.add(questionId);
      }
      return next;
    });
  };

  // Transition to grading (calls backend finish endpoint to unlock solutions)
  const handleTransitionToGrading = async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const finishedSession = await finishMockExamSession(syllabusId, session.session_id);
      setSession(finishedSession);
      setQuestions(finishedSession.questions || []);
      setAnswers(finishedSession.saved_answers || answers);
      setCurrentIndex(0);
      setStage('grading');
      setConfirmDialog('none');
    } catch (err: any) {
      // If offline, attempt local recovery
      setError(err?.message || 'Could not unlock solution notes from server.');
      setStage('grading');
      setConfirmDialog('none');
    } finally {
      setLoading(false);
    }
  };

  // Guided grading actions
  const setQuestionGrade = (questionId: string, grade: ExamQuestionGrade) => {
    setGrades((prev) => ({ ...prev, [questionId]: grade }));
  };

  // Computed grading metrics
  const gradingSummary = useMemo(() => {
    let correct = 0;
    let partial = 0;
    let incorrect = 0;
    let ungraded = 0;

    questions.forEach((q) => {
      const g = grades[q.id];
      if (g === 'correct') correct++;
      else if (g === 'partial') partial++;
      else if (g === 'incorrect') incorrect++;
      else ungraded++;
    });

    const total = questions.length;
    const scorePercent = total > 0 ? Math.round(((correct + 0.5 * partial) / total) * 100) : 0;

    return { correct, partial, incorrect, ungraded, total, scorePercent };
  }, [questions, grades]);

  // Finalize & Sync attempt
  const handleFinalizeAttempt = async () => {
    if (!session) return;
    if (gradingSummary.ungraded > 0) {
      setError(`Please grade all questions before finalizing. (${gradingSummary.ungraded} remaining)`);
      setConfirmDialog('none');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    // Stable deterministic attempt ID
    if (!clientAttemptIdRef.current) {
      clientAttemptIdRef.current =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? `exam_client_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
          : `exam_client_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    }

    const durationUsed = Math.max(0, totalDurationSeconds - remainingSeconds);

    const submitPayload: MockExamSubmitRequest = {
      session_id: session.session_id,
      client_attempt_id: clientAttemptIdRef.current,
      time_limit_minutes: session.time_limit_minutes,
      duration_seconds: durationUsed,
      results: questions.map((q) => ({
        question_id: q.id,
        grade: grades[q.id] || 'incorrect',
        user_answer: answers[q.id] || '',
      })),
    };

    try {
      const res = await submitMockExam(syllabusId, submitPayload);
      setAttemptResult(res.attempt);
      setStage('summary');
      onExamSubmitted?.();
      onExamCompleted?.();
    } catch (err: any) {
      // Offline fallback: enqueue in IndexedDB outbox
      console.warn('[MockExam] Online submit failed, queuing for offline sync:', err);
      try {
        await enqueueMutation({
          userId: DEFAULT_USER_ID,
          syllabusId,
          type: 'SUBMIT_MOCK_EXAM',
          payload: submitPayload,
        });

        setIsOfflineQueued(true);
        setAttemptResult({
          id: clientAttemptIdRef.current,
          syllabus_id: syllabusId,
          node_id: session.node_id,
          node_title: session.node_title,
          total_questions: gradingSummary.total,
          correct_count: gradingSummary.correct,
          partial_count: gradingSummary.partial,
          incorrect_count: gradingSummary.incorrect,
          score_percent: gradingSummary.scorePercent,
          duration_seconds: durationUsed,
          time_limit_minutes: session.time_limit_minutes,
          client_attempt_id: clientAttemptIdRef.current,
          completed_at: new Date().toISOString(),
        });
        setStage('summary');
        onExamSubmitted?.();
        onExamCompleted?.();
      } catch (queueErr: any) {
        setError(queueErr?.message || 'Failed to submit and could not queue offline mutation.');
      }
    } finally {
      setIsSubmitting(false);
      setConfirmDialog('none');
    }
  };

  // Close with confirmation dialog if in active exam
  const handleRequestClose = () => {
    if (stage === 'exam') {
      setConfirmDialog('abort_exam');
    } else {
      onClose();
    }
  };

  if (!isOpen) return null;

  const currentQuestion = questions[currentIndex] || null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs transition-opacity duration-200 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Mock Exam Runner"
    >
      <div className="relative w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl text-[var(--text-primary)] overflow-hidden my-auto">
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="p-2 rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400 shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="text-xs uppercase tracking-wider font-semibold text-violet-600 dark:text-violet-400">
                  {stage === 'setup' && 'Exam Configuration'}
                  {stage === 'exam' && 'Active Timed Mock Exam'}
                  {stage === 'grading' && 'Guided Self-Grading'}
                  {stage === 'summary' && 'Exam Results & Readiness'}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] font-medium">
                  {nodeTier === 'module' ? 'Tier-4 Module' : 'Tier-5 Subtopic'}
                </span>
              </div>
              <h2 className="text-base sm:text-lg font-bold truncate">
                {nodeTitle}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {stage === 'exam' && (
              <div
                className={`flex items-center gap-2 px-3 py-1.5 rounded-xl font-mono text-sm font-bold border transition-colors ${
                  isTimerWarning
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-600 dark:text-rose-400 animate-pulse'
                    : 'bg-violet-500/10 border-violet-500/20 text-violet-600 dark:text-violet-400'
                }`}
                role="timer"
                aria-live="polite"
              >
                <Clock className="w-4 h-4" />
                <span>{formatTime(remainingSeconds)}</span>
              </div>
            )}

            <button
              onClick={handleRequestClose}
              className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Error notification */}
        {error && (
          <div className="mx-5 mt-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2 shrink-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Modal Body: Stage dependent */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
          {/* STAGE 1: SETUP */}
          {stage === 'setup' && (
            <div className="space-y-6 max-w-2xl mx-auto py-2">
              <div className="p-4 rounded-xl bg-[var(--bg-surface-elevated)]/60 border border-[var(--border-subtle)] space-y-2">
                <span className="text-xs text-[var(--text-muted)] font-medium">Exam Scope Target</span>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">{nodeTitle}</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {nodeTier === 'module'
                    ? 'Questions will be gathered from this module and all enrolled descendant subtopics.'
                    : 'Questions will target this specific subtopic leaf concept.'}
                </p>
                <div className="flex items-center gap-2 pt-1 text-xs">
                  <span className="text-[var(--text-muted)]">Authoritative Bank:</span>
                  <span className="font-bold text-[var(--text-primary)]">
                    {availableQuestionsCount !== null ? `${availableQuestionsCount} questions available` : 'Checking bank...'}
                  </span>
                </div>
              </div>

              {availableQuestionsCount === 0 ? (
                <div className="p-8 text-center space-y-4 rounded-2xl border border-dashed border-[var(--border-subtle)]">
                  <div className="w-12 h-12 rounded-full bg-violet-500/10 text-violet-500 flex items-center justify-center mx-auto">
                    <FileQuestion className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-sm font-semibold">No Questions in Question Bank</h4>
                    <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                      There are currently no practice questions assigned to this node. Generate grounded questions first or add past-paper questions.
                    </p>
                  </div>
                  {onOpenQuestionBank && (
                    <button
                      onClick={() => {
                        onClose();
                        onOpenQuestionBank();
                      }}
                      className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold shadow-xs flex items-center gap-2 mx-auto min-h-[44px]"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>Generate Questions First</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Question Filter */}
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-[var(--text-primary)]">
                      Question Selection Filter
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setQuestionFilter('all')}
                        className={`p-3 rounded-xl border text-left transition-all min-h-[44px] ${
                          questionFilter === 'all'
                            ? 'bg-violet-500/10 border-violet-500 text-violet-600 dark:text-violet-400 font-semibold'
                            : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        <p className="font-medium">All Available Questions</p>
                        <p className="text-[11px] text-[var(--text-muted)]">Includes unattempted, needs practice, and solved.</p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuestionFilter('unattempted_and_needs_practice')}
                        className={`p-3 rounded-xl border text-left transition-all min-h-[44px] ${
                          questionFilter === 'unattempted_and_needs_practice'
                            ? 'bg-violet-500/10 border-violet-500 text-violet-600 dark:text-violet-400 font-semibold'
                            : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        <p className="font-medium">Unattempted & Needs Practice</p>
                        <p className="text-[11px] text-[var(--text-muted)]">Prioritizes weak spots and unvisited questions.</p>
                      </button>
                    </div>
                  </div>

                  {/* Question Count */}
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-[var(--text-primary)]">
                      Question Count
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(['3', '5', '10', 'all'] as const).map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => {
                            setQuestionCountSelect(cnt);
                            if (cnt !== 'all') {
                              setTimeLimitMinutes(parseInt(cnt, 10) * 3);
                            }
                          }}
                          className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-all min-h-[44px] ${
                            questionCountSelect === cnt
                              ? 'bg-violet-600 border-violet-600 text-white shadow-xs'
                              : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                          }`}
                        >
                          {cnt === 'all' ? 'All' : `${cnt} Questions`}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Time Limit */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <label className="font-semibold text-[var(--text-primary)]">
                        Time Limit: {timeLimitMinutes} minutes
                      </label>
                      <span className="text-[var(--text-muted)]">
                        (~{questionCountSelect !== 'all' ? Math.round((timeLimitMinutes / parseInt(questionCountSelect, 10)) * 10) / 10 : 3} min / question)
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[5, 15, 30, 45].map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => setTimeLimitMinutes(mins)}
                          className={`py-2 px-3 rounded-xl border text-xs font-medium transition-all min-h-[44px] ${
                            timeLimitMinutes === mins
                              ? 'bg-violet-500/10 border-violet-500 text-violet-600 dark:text-violet-400 font-bold'
                              : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                          }`}
                        >
                          {mins} mins
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Start Exam CTA */}
                  <div className="pt-4 border-t border-[var(--border-subtle)] flex items-center justify-end gap-3">
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2.5 rounded-xl border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] transition-colors min-h-[44px]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleStartExam}
                      disabled={loading || availableQuestionsCount === 0}
                      className="px-6 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold shadow-md flex items-center gap-2 transition-all min-h-[44px] disabled:opacity-50"
                    >
                      {loading ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Preparing Exam...</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-4 h-4 fill-current" />
                          <span>Start Timed Exam</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STAGE 2: ACTIVE TIMED EXAM */}
          {stage === 'exam' && currentQuestion && (
            <div className="space-y-6">
              {/* Question Navigator Pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-2 scrollbar-none">
                {questions.map((q, idx) => {
                  const isCurrent = idx === currentIndex;
                  const hasAnswer = (answers[q.id] || '').trim().length > 0;
                  const isFlagged = flaggedQuestions.has(q.id);

                  return (
                    <button
                      key={q.id}
                      onClick={() => setCurrentIndex(idx)}
                      className={`h-9 px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shrink-0 min-h-[44px] ${
                        isCurrent
                          ? 'bg-violet-600 text-white ring-2 ring-violet-500/40 shadow-sm'
                          : isFlagged
                          ? 'bg-amber-500/15 border border-amber-500/40 text-amber-600 dark:text-amber-400'
                          : hasAnswer
                          ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                          : 'bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                      aria-label={`Jump to question ${idx + 1}`}
                    >
                      <span>Q{idx + 1}</span>
                      {isFlagged && <Flag className="w-3 h-3 fill-current text-amber-500" />}
                      {hasAnswer && !isFlagged && <Check className="w-3 h-3 stroke-[3]" />}
                    </button>
                  );
                })}
              </div>

              {/* Current Question Display */}
              <div className="p-5 rounded-2xl bg-[var(--bg-surface-elevated)]/50 border border-[var(--border-subtle)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-bold text-violet-600 dark:text-violet-400">
                      Question {currentIndex + 1} of {questions.length}
                    </span>
                    {currentQuestion.marks && (
                      <span className="px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] font-mono text-[11px]">
                        {currentQuestion.marks} Marks
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-medium capitalize ${
                        currentQuestion.difficulty === 'easy'
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          : currentQuestion.difficulty === 'hard'
                          ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                          : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {currentQuestion.difficulty}
                    </span>
                    {currentQuestion.paper_label && (
                      <span className="px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] text-[11px]">
                        {currentQuestion.paper_label}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleFlag(currentQuestion.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors min-h-[44px] ${
                      flaggedQuestions.has(currentQuestion.id)
                        ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/40'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <Flag className={`w-3.5 h-3.5 ${flaggedQuestions.has(currentQuestion.id) ? 'fill-current' : ''}`} />
                    <span>{flaggedQuestions.has(currentQuestion.id) ? 'Flagged' : 'Flag for Review'}</span>
                  </button>
                </div>

                <div className="space-y-2">
                  <p className="text-sm sm:text-base font-medium leading-relaxed select-text">
                    {currentQuestion.question_text}
                  </p>
                </div>

                {/* Answer Draft Textarea */}
                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <label htmlFor={`answer-${currentQuestion.id}`} className="font-semibold">
                      Your Written Answer
                    </label>
                    <span>Auto-saved locally</span>
                  </div>
                  <textarea
                    id={`answer-${currentQuestion.id}`}
                    rows={5}
                    value={answers[currentQuestion.id] || ''}
                    onChange={(e) => handleAnswerChange(currentQuestion.id, e.target.value)}
                    placeholder="Formulate your response, step-by-step derivation, or solution explanation..."
                    className="w-full p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-sm focus:outline-hidden focus:ring-2 focus:ring-violet-500/40 resize-y leading-relaxed font-sans"
                  />
                </div>
              </div>

              {/* Navigation and Submission Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCurrentIndex((idx) => Math.max(0, idx - 1))}
                    disabled={currentIndex === 0}
                    className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] transition-colors flex items-center gap-1.5 disabled:opacity-40 min-h-[44px]"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Previous</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentIndex((idx) => Math.min(questions.length - 1, idx + 1))}
                    disabled={currentIndex === questions.length - 1}
                    className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] transition-colors flex items-center gap-1.5 disabled:opacity-40 min-h-[44px]"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setConfirmDialog('submit_exam')}
                  className="px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold shadow-md transition-all flex items-center gap-2 min-h-[44px]"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Submit Exam & Begin Grading</span>
                </button>
              </div>
            </div>
          )}

          {/* STAGE 3: GUIDED SELF-GRADING */}
          {stage === 'grading' && (
            <div className="space-y-6">
              {/* Grading Progress Banner */}
              <div className="p-4 rounded-xl bg-violet-500/10 border border-violet-500/20 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <h4 className="font-bold text-violet-700 dark:text-violet-300">
                    Guided Self-Grading Stage
                  </h4>
                  <p className="text-[var(--text-secondary)]">
                    Compare your written response against the official solution notes and verbatim course grounding.
                  </p>
                </div>
                <div className="flex items-center gap-3 font-semibold">
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {gradingSummary.correct} Correct
                  </span>
                  <span className="text-amber-600 dark:text-amber-400">
                    {gradingSummary.partial} Partial
                  </span>
                  <span className="text-rose-600 dark:text-rose-400">
                    {gradingSummary.incorrect} Incorrect
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                    Score: {gradingSummary.scorePercent}%
                  </span>
                </div>
              </div>

              {/* Questions List for Grading */}
              <div className="space-y-6">
                {questions.map((q, idx) => {
                  const studentAnswer = (answers[q.id] || '').trim();
                  const currentGrade = grades[q.id];

                  return (
                    <div
                      key={q.id}
                      className="p-5 rounded-2xl bg-[var(--bg-surface-elevated)]/60 border border-[var(--border-subtle)] space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
                        <span className="text-xs font-bold text-violet-600 dark:text-violet-400">
                          Question {idx + 1} of {questions.length}
                        </span>
                        {currentGrade ? (
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold capitalize ${
                              currentGrade === 'correct'
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                                : currentGrade === 'partial'
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                                : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30'
                            }`}
                          >
                            Marked: {currentGrade}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/10 text-amber-600 border border-amber-500/20">
                            Ungraded
                          </span>
                        )}
                      </div>

                      {/* Prompt */}
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {q.question_text}
                      </p>

                      {/* Comparison Columns */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        {/* Student Answer */}
                        <div className="p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1.5">
                          <span className="font-semibold text-[var(--text-muted)] text-[11px] uppercase tracking-wider">
                            Your Written Response
                          </span>
                          <p className="text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed font-sans">
                            {studentAnswer || (
                              <span className="italic text-[var(--text-muted)]">
                                (No answer was provided during the exam)
                              </span>
                            )}
                          </p>
                        </div>

                        {/* Official Solution Notes */}
                        <div className="p-3.5 rounded-xl bg-violet-500/5 border border-violet-500/20 space-y-1.5">
                          <span className="font-semibold text-violet-600 dark:text-violet-400 text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                            <BookOpen className="w-3.5 h-3.5" />
                            Official Solution Notes
                          </span>
                          <p className="text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                            {q.answer_notes || 'No official solution notes provided for this question.'}
                          </p>
                          {q.source_quote && (
                            <div className="mt-2 pt-2 border-t border-violet-500/15 text-[11px] text-[var(--text-secondary)] italic">
                              "{q.source_quote}"
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Self-Grade Selector */}
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          Assign Self-Grade:
                        </span>
                        <div className="grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            data-testid={`grade-correct-${q.id}`}
                            onClick={() => setQuestionGrade(q.id, 'correct')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 min-h-[44px] ${
                              currentGrade === 'correct'
                                ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                                : 'border-[var(--border-subtle)] text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                            <span>Correct (100%)</span>
                          </button>

                          <button
                            type="button"
                            data-testid={`grade-partial-${q.id}`}
                            onClick={() => setQuestionGrade(q.id, 'partial')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 min-h-[44px] ${
                              currentGrade === 'partial'
                                ? 'bg-amber-600 border-amber-600 text-white shadow-xs'
                                : 'border-[var(--border-subtle)] text-amber-600 dark:text-amber-400 hover:bg-amber-500/10'
                            }`}
                          >
                            <HelpCircle className="w-3.5 h-3.5" />
                            <span>Partial (50%)</span>
                          </button>

                          <button
                            type="button"
                            data-testid={`grade-incorrect-${q.id}`}
                            onClick={() => setQuestionGrade(q.id, 'incorrect')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 min-h-[44px] ${
                              currentGrade === 'incorrect'
                                ? 'bg-rose-600 border-rose-600 text-white shadow-xs'
                                : 'border-[var(--border-subtle)] text-rose-600 dark:text-rose-400 hover:bg-rose-500/10'
                            }`}
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Incorrect (0%)</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Finalize Action */}
              <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-[var(--text-secondary)]">
                  {gradingSummary.ungraded > 0 ? (
                    <span className="text-amber-600 dark:text-amber-400 font-medium">
                      ⚠️ {gradingSummary.ungraded} question(s) still ungraded
                    </span>
                  ) : (
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                      ✓ All questions evaluated. Ready to finalize.
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setConfirmDialog('finalize_grades')}
                  disabled={gradingSummary.ungraded > 0 || isSubmitting}
                  className="px-6 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold shadow-md transition-all flex items-center gap-2 min-h-[44px] disabled:opacity-40"
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Synchronizing...</span>
                    </>
                  ) : (
                    <>
                      <Award className="w-4 h-4" />
                      <span>Finalize & Sync Readiness</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* STAGE 4: SUMMARY */}
          {stage === 'summary' && attemptResult && (
            <div className="max-w-xl mx-auto py-4 space-y-6 text-center">
              <div className="w-16 h-16 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto shadow-inner">
                <Award className="w-8 h-8" />
              </div>

              <div className="space-y-1">
                <h3 className="text-2xl font-bold text-[var(--text-primary)]">Exam Completed!</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Your attempt has been finalized and recorded immutably.
                </p>
                {isOfflineQueued && (
                  <p className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                    (Saved locally. Attempt will automatically synchronize when connectivity returns.)
                  </p>
                )}
              </div>

              {/* Score Display Card */}
              <div className="p-6 rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] space-y-4">
                <div className="flex items-baseline justify-center gap-2">
                  <span className="text-5xl font-black text-violet-600 dark:text-violet-400 tabular-nums">
                    {Math.round(attemptResult.score_percent)}%
                  </span>
                  <span className="text-xs text-[var(--text-muted)] font-medium">Calculated Score</span>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--border-subtle)] text-xs">
                  <div className="p-3 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                    <span className="text-[11px] block">Solved</span>
                    <strong className="text-base">{attemptResult.correct_count}</strong>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300">
                    <span className="text-[11px] block">Needs Practice</span>
                    <strong className="text-base">{attemptResult.partial_count}</strong>
                  </div>
                  <div className="p-3 rounded-xl bg-rose-500/10 text-rose-700 dark:text-rose-300">
                    <span className="text-[11px] block">Incorrect</span>
                    <strong className="text-base">{attemptResult.incorrect_count}</strong>
                  </div>
                </div>

                {attemptResult.total_marks && (
                  <div className="text-xs text-[var(--text-secondary)]">
                    Marks Earned: <strong className="text-[var(--text-primary)]">{attemptResult.earned_marks}</strong> / {attemptResult.total_marks}
                  </div>
                )}
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-8 py-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold shadow-md transition-all min-h-[44px]"
                >
                  Return to Syllabus
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Confirmation Overlays */}
        {confirmDialog === 'submit_exam' && (
          <div className="absolute inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-md p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl space-y-4">
              <div className="flex items-center gap-3 text-amber-600">
                <AlertTriangle className="w-6 h-6 shrink-0" />
                <h4 className="text-sm font-bold text-[var(--text-primary)]">Submit Active Exam?</h4>
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Submitting will conclude your timed exam session and reveal official solution notes for guided self-grading. Your written answers will be locked.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmDialog('none')}
                  className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-medium min-h-[44px]"
                >
                  Continue Answering
                </button>
                <button
                  type="button"
                  onClick={handleTransitionToGrading}
                  className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-bold min-h-[44px]"
                >
                  Yes, Proceed to Grading
                </button>
              </div>
            </div>
          </div>
        )}

        {confirmDialog === 'abort_exam' && (
          <div className="absolute inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-md p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl space-y-4">
              <div className="flex items-center gap-3 text-rose-600">
                <AlertTriangle className="w-6 h-6 shrink-0" />
                <h4 className="text-sm font-bold text-[var(--text-primary)]">Exam In Progress</h4>
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                You have an active timed exam session. Exiting now will transition the session to grading so your current drafts are preserved.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmDialog('none')}
                  className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-medium min-h-[44px]"
                >
                  Resume Exam
                </button>
                <button
                  type="button"
                  onClick={handleTransitionToGrading}
                  className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-bold min-h-[44px]"
                >
                  Transition to Grading
                </button>
              </div>
            </div>
          </div>
        )}

        {confirmDialog === 'finalize_grades' && (
          <div className="absolute inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-md p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl space-y-4">
              <div className="flex items-center gap-3 text-violet-600 dark:text-violet-400">
                <Award className="w-6 h-6 shrink-0" />
                <h4 className="text-sm font-bold text-[var(--text-primary)]">Finalize & Record Attempt?</h4>
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Your score of <strong>{gradingSummary.scorePercent}%</strong> will be recorded permanently in your attempt history. Question readiness statuses will update immediately.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmDialog('none')}
                  className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-medium min-h-[44px]"
                >
                  Review Grades
                </button>
                <button
                  type="button"
                  onClick={handleFinalizeAttempt}
                  className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-bold min-h-[44px]"
                >
                  Confirm & Finalize
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default MockExamModal;
