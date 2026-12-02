import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  Download,
  FileText,
  Flame,
  GraduationCap,
  HelpCircle,
  Loader2,
  Lock,
  Printer,
  RefreshCw,
  ShieldAlert,
  Timer,
  X,
} from 'lucide-react';
import { fetchProgressReportCard } from '../lib/api';
import {
  exportAndShareFile,
  isNativePlatform,
  sanitizeExportFilename,
} from '../lib/nativeBridge';
import type { ProgressReportCardResponse } from '../types/syllabus';

export interface ProgressReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  syllabusId: string;
  syllabusTitle?: string;
}

function formatPct(val: number | null | undefined, unavailableLabel: string = 'Unavailable'): string {
  if (val === null || val === undefined || Number.isNaN(val)) {
    return unavailableLabel;
  }
  return `${val.toFixed(1)}%`;
}

function buildSafeReportFilename(
  syllabusTitle: string,
  semesterLabel?: string | null
): string {
  const base = semesterLabel
    ? `${syllabusTitle}-${semesterLabel}-progress-report`
    : `${syllabusTitle}-progress-report`;
  return sanitizeExportFilename(base, 'md');
}

export const ProgressReportModal: React.FC<ProgressReportModalProps> = ({
  isOpen,
  onClose,
  syllabusId,
  syllabusTitle = 'Syllabus',
}) => {
  const [selectedSemesterId, setSelectedSemesterId] = useState<string>('');
  const [includeNotes, setIncludeNotes] = useState<boolean>(false);
  const [report, setReport] = useState<ProgressReportCardResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const prevSyllabusIdRef = useRef<string>(syllabusId);
  const isNative = isNativePlatform();

  // Reset modal scope and privacy defaults when switching syllabi
  useEffect(() => {
    if (prevSyllabusIdRef.current !== syllabusId) {
      prevSyllabusIdRef.current = syllabusId;
      setSelectedSemesterId('');
      setIncludeNotes(false);
      setReport(null);
      setError(null);
      setActionMessage(null);
    }
  }, [syllabusId]);

  const loadReport = useCallback(
    async (semId: string, withNotes: boolean) => {
      if (!syllabusId) return;
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      setIsLoading(true);
      setError(null);
      try {
        const data = await fetchProgressReportCard(
          syllabusId,
          {
            semesterId: semId || undefined,
            includeNotes: withNotes,
          },
          controller.signal
        );
        if (!controller.signal.aborted) {
          setReport(data);
        }
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Failed to load academic progress report card.';
        setError(msg);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    },
    [syllabusId]
  );

  useEffect(() => {
    if (!isOpen) return;
    loadReport(selectedSemesterId, includeNotes);
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [isOpen, selectedSemesterId, includeNotes, loadReport]);

  // ESC key handler
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // Cleanup print body class on unmount
  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined') {
        document.body.classList.remove('progress-report-printing');
      }
    };
  }, []);

  const handleExportMarkdown = async () => {
    if (!report || isExporting) return;
    setIsExporting(true);
    setActionMessage(null);
    try {
      const matchedSem = selectedSemesterId
        ? report.available_semesters.find((s) => s.semester_id === selectedSemesterId)
        : null;
      const filename = buildSafeReportFilename(
        report.syllabus_title || syllabusTitle,
        matchedSem?.semester_title
      );
      const outcome = await exportAndShareFile({
        filename,
        mimeType: 'text/markdown;charset=utf-8',
        content: report.markdown_content,
        dialogTitle: 'Export Progress Report Card (.md)',
      });
      setActionMessage({
        type: 'success',
        text:
          outcome === 'shared'
            ? `Report shared via system sheet (${filename}).`
            : `Downloaded ${filename}`,
      });
    } catch (err: unknown) {
      setActionMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Failed to export Markdown report.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrintPdf = () => {
    if (!report) return;
    setActionMessage(null);

    if (typeof window === 'undefined' || typeof window.print !== 'function') {
      setActionMessage({
        type: 'info',
        text: 'System print dialog is unavailable in this environment. Use Export Markdown (.md) instead.',
      });
      return;
    }

    if (isNative) {
      setActionMessage({
        type: 'info',
        text: 'Attempting native print dialog. If your mobile device does not present Save as PDF, use Export Markdown (.md) to share your report.',
      });
    } else {
      setActionMessage({
        type: 'info',
        text: 'Print dialog opened. Choose "Save as PDF" as the destination to save a PDF copy.',
      });
    }

    document.body.classList.add('progress-report-printing');
    const cleanup = () => {
      document.body.classList.remove('progress-report-printing');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    try {
      window.print();
    } catch {
      cleanup();
      setActionMessage({
        type: 'info',
        text: 'Unable to open system print dialog here. Export Markdown (.md) is available as a fallback.',
      });
      return;
    }
    setTimeout(cleanup, 1000);
  };

  if (!isOpen) return null;

  const kpis = report?.summary_kpis;

  const renderReportBody = (isPrintLayout: boolean) => {
    if (!report || !kpis) return null;

    const gpaDisplay = (() => {
      const parts: string[] = [];
      if (kpis.projected_gpa_10 !== null && kpis.projected_gpa_10 !== undefined) {
        parts.push(`${kpis.projected_gpa_10.toFixed(2)} / 10.0`);
      }
      if (kpis.projected_gpa_4 !== null && kpis.projected_gpa_4 !== undefined) {
        parts.push(`${kpis.projected_gpa_4.toFixed(2)} / 4.0`);
      }
      return parts.length > 0 ? parts.join(' • ') : 'Unavailable';
    })();

    return (
      <div className={isPrintLayout ? 'space-y-5' : 'space-y-6'}>
        {/* Report Document Banner */}
        <div
          className={
            isPrintLayout
              ? 'border-b-2 border-slate-800 pb-3'
              : 'p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-2'
          }
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2
                className={
                  isPrintLayout
                    ? 'text-xl font-bold text-black'
                    : 'text-base sm:text-lg font-bold text-[var(--text-primary)]'
                }
              >
                {report.syllabus_title}
              </h2>
              <p
                className={
                  isPrintLayout
                    ? 'text-xs text-slate-700 mt-0.5'
                    : 'text-xs text-[var(--text-secondary)] mt-0.5'
                }
              >
                Academic Progress &amp; Mastery Report Card &bull; Scope:{' '}
                <strong>{report.scope_label}</strong>
              </p>
            </div>
            <div
              className={
                isPrintLayout
                  ? 'text-right text-xs text-slate-700'
                  : 'text-left sm:text-right text-[11px] text-[var(--text-muted)]'
              }
            >
              <div>
                Generated:{' '}
                {new Date(report.generated_at).toLocaleString(undefined, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </div>
              <div>
                Notes: {report.notes_included ? 'Included' : 'Excluded (Privacy Default)'}
              </div>
            </div>
          </div>
        </div>

        {/* Empty Syllabus / No Enrolled Subjects Callout */}
        {kpis.enrolled_subject_count === 0 && (
          <div
            data-testid={isPrintLayout ? undefined : 'report-empty-enrolled-notice'}
            className="p-4 rounded-xl border border-dashed border-[var(--border-subtle)] text-center space-y-1 text-xs text-[var(--text-secondary)]"
          >
            <p className="font-semibold text-[var(--text-primary)]">
              No enrolled subjects found in this academic scope
            </p>
            <p>
              Configure elective enrollment or select a different semester to view subject mastery and credit metrics.
            </p>
          </div>
        )}

        {/* Executive Summary KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 report-break-avoid">
          {/* KPI 1: Overall Mastery */}
          <div
            className={
              isPrintLayout
                ? 'p-3 border border-slate-400 rounded report-break-avoid'
                : 'p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1.5'
            }
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Overall Mastery</span>
              {!isPrintLayout && <Award className="w-4 h-4 text-emerald-500" aria-hidden="true" />}
            </div>
            <div className="text-xl font-bold tabular-nums text-[var(--text-primary)]">
              {formatPct(kpis.overall_mastery_percent)}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {kpis.completed_enrolled_leaves} / {kpis.total_enrolled_leaves} enrolled leaves
            </div>
          </div>

          {/* KPI 2: Credits & Subjects */}
          <div
            className={
              isPrintLayout
                ? 'p-3 border border-slate-400 rounded report-break-avoid'
                : 'p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1.5'
            }
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Enrolled Subjects &amp; Credits</span>
              {!isPrintLayout && <GraduationCap className="w-4 h-4 text-indigo-500" aria-hidden="true" />}
            </div>
            <div className="text-xl font-bold tabular-nums text-[var(--text-primary)]">
              {kpis.enrolled_subject_count} subjects
            </div>
            <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {kpis.completed_credits.toFixed(2)} / {kpis.total_enrolled_credits.toFixed(2)} credits completed
            </div>
          </div>

          {/* KPI 3: Projected Target GPA */}
          <div
            className={
              isPrintLayout
                ? 'p-3 border border-slate-400 rounded report-break-avoid'
                : 'p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1.5'
            }
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Projected Target GPA</span>
              {!isPrintLayout && <CheckCircle2 className="w-4 h-4 text-teal-500" aria-hidden="true" />}
            </div>
            <div className="text-lg font-bold tabular-nums text-[var(--text-primary)]">
              {gpaDisplay}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              {kpis.projected_gpa_reason || `Status: ${kpis.projected_gpa_status}`}
            </div>
          </div>

          {/* KPI 4: Focus Hours & Streak */}
          <div
            className={
              isPrintLayout
                ? 'p-3 border border-slate-400 rounded report-break-avoid'
                : 'p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1.5'
            }
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Focus Hours &amp; Study Streak</span>
              {!isPrintLayout && <Timer className="w-4 h-4 text-amber-500" aria-hidden="true" />}
            </div>
            <div className="text-xl font-bold tabular-nums text-[var(--text-primary)]">
              {kpis.focus_hours.toFixed(2)} hrs
              <span className="text-xs font-normal text-[var(--text-muted)] ml-1.5">
                ({kpis.focus_sessions_count} sessions)
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
              {!isPrintLayout && <Flame className="w-3 h-3 text-amber-500 shrink-0" aria-hidden="true" />}
              <span>
                Streak ({kpis.streak_scope_label}): {kpis.current_streak_days}d (best {kpis.longest_streak_days}d)
              </span>
            </div>
          </div>

          {/* KPI 5: SM-2 Retention Health */}
          <div
            className={
              isPrintLayout
                ? 'p-3 border border-slate-400 rounded report-break-avoid'
                : 'p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1.5'
            }
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>SM-2 Spaced Repetition</span>
              {!isPrintLayout && <BookOpen className="w-4 h-4 text-emerald-500" aria-hidden="true" />}
            </div>
            <div className="text-xl font-bold tabular-nums text-[var(--text-primary)]">
              {kpis.sm2_mastered_count} / {kpis.sm2_total_cards} mastered
            </div>
            <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {kpis.sm2_due_count} due ({kpis.sm2_overdue_count} overdue) &bull; Retention %: Unavailable
            </div>
          </div>

          {/* KPI 6: Exam & Question Readiness */}
          <div
            className={
              isPrintLayout
                ? 'p-3 border border-slate-400 rounded report-break-avoid'
                : 'p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1.5'
            }
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Mock Exams &amp; Question Bank</span>
              {!isPrintLayout && <HelpCircle className="w-4 h-4 text-violet-500" aria-hidden="true" />}
            </div>
            <div className="text-lg font-bold tabular-nums text-[var(--text-primary)]">
              Mock Avg: {formatPct(kpis.mock_exam_average_percent, 'Not attempted')}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
              Questions: {formatPct(kpis.practice_readiness_percent, 'Unavailable')} (
              {kpis.practice_questions_solved}/{kpis.practice_questions_total}) &bull; PYQs:{' '}
              {formatPct(kpis.pyq_readiness_percent, 'Not tracked')}
            </div>
          </div>
        </div>

        {/* Semester Breakdown Tables */}
        {report.semesters.map((sem) => (
          <section
            key={sem.semester_id}
            aria-label={`${sem.semester_title} breakdown`}
            className="space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-1.5">
              <h3 className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
                {sem.semester_title} ({sem.year_title})
              </h3>
              <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                Mastery: <strong>{formatPct(sem.mastery_percent)}</strong> ({sem.completed_leaves}/
                {sem.total_leaves} leaves) &bull; Credits: {sem.completed_credits.toFixed(2)}/
                {sem.total_enrolled_credits.toFixed(2)}
              </span>
            </div>

            {sem.subjects.length > 0 ? (
              <div className="space-y-4">
                {/* Subject Mastery & Readiness Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse border border-[var(--border-subtle)]">
                    <thead>
                      <tr className="bg-[var(--bg-elevated)]">
                        <th className="p-2 border border-[var(--border-subtle)] font-semibold">Code</th>
                        <th className="p-2 border border-[var(--border-subtle)] font-semibold">Subject</th>
                        <th className="p-2 border border-[var(--border-subtle)] font-semibold">Credits</th>
                        <th className="p-2 border border-[var(--border-subtle)] font-semibold">Mastery</th>
                        <th className="p-2 border border-[var(--border-subtle)] font-semibold">Target Grade</th>
                        <th className="p-2 border border-[var(--border-subtle)] font-semibold">Question Bank</th>
                        <th className="p-2 border border-[var(--border-subtle)] font-semibold">PYQ Readiness</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sem.subjects.map((subj) => (
                        <tr key={subj.subject_id} className="report-break-avoid">
                          <td className="p-2 border border-[var(--border-subtle)] font-mono tabular-nums">
                            {subj.subject_code || '-'}
                          </td>
                          <td className="p-2 border border-[var(--border-subtle)] break-words">
                            <span className="font-medium">{subj.subject_title}</span>
                            {subj.is_elective && (
                              <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded border border-[var(--border-subtle)]">
                                Elective
                              </span>
                            )}
                          </td>
                          <td className="p-2 border border-[var(--border-subtle)] tabular-nums">
                            {subj.effective_credits !== null && subj.effective_credits !== undefined
                              ? subj.effective_credits.toFixed(1)
                              : 'Unassigned'}
                          </td>
                          <td className="p-2 border border-[var(--border-subtle)] tabular-nums">
                            {formatPct(subj.mastery_percent)} ({subj.completed_leaves}/{subj.total_leaves})
                          </td>
                          <td className="p-2 border border-[var(--border-subtle)] tabular-nums">
                            {subj.target_grade_points !== null && subj.target_grade_points !== undefined
                              ? `${subj.target_grade_points.toFixed(2)} (${subj.grade_scale})`
                              : 'Not set'}
                          </td>
                          <td className="p-2 border border-[var(--border-subtle)] tabular-nums">
                            {subj.exam_readiness_percent !== null && subj.exam_readiness_percent !== undefined
                              ? `${subj.exam_readiness_percent.toFixed(1)}% (${subj.exam_questions_solved}/${subj.exam_questions_total})`
                              : 'No questions'}
                          </td>
                          <td className="p-2 border border-[var(--border-subtle)] tabular-nums">
                            {subj.pyq_readiness_percent !== null && subj.pyq_readiness_percent !== undefined
                              ? `${subj.pyq_readiness_percent.toFixed(1)}% (${subj.pyq_questions_solved}/${subj.pyq_questions_total})`
                              : 'Not tracked'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Module Completion Breakdown */}
                {sem.subjects.some((s) => s.modules.length > 0) && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse border border-[var(--border-subtle)]">
                      <thead>
                        <tr className="bg-[var(--bg-elevated)]">
                          <th className="p-2 border border-[var(--border-subtle)] font-semibold">Subject</th>
                          <th className="p-2 border border-[var(--border-subtle)] font-semibold">Module / Unit</th>
                          <th className="p-2 border border-[var(--border-subtle)] font-semibold">Leaves</th>
                          <th className="p-2 border border-[var(--border-subtle)] font-semibold">Mastery</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sem.subjects.flatMap((subj) =>
                          subj.modules.map((mod) => (
                            <tr key={mod.module_id} className="report-break-avoid">
                              <td className="p-2 border border-[var(--border-subtle)]">{subj.subject_title}</td>
                              <td className="p-2 border border-[var(--border-subtle)]">
                                {mod.module_number ? `${mod.module_number}: ` : ''}
                                {mod.module_title}
                              </td>
                              <td className="p-2 border border-[var(--border-subtle)] tabular-nums">
                                {mod.completed_leaves}/{mod.total_leaves}
                              </td>
                              <td className="p-2 border border-[var(--border-subtle)] tabular-nums">
                                {formatPct(mod.mastery_percent)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)] italic">
                No enrolled subjects in this semester.
              </p>
            )}
          </section>
        ))}

        {/* Mock Exam History Table */}
        <section className="space-y-2 report-break-avoid">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            Mock Examination History
          </h3>
          {report.recent_mock_attempts.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse border border-[var(--border-subtle)]">
                <thead>
                  <tr className="bg-[var(--bg-elevated)]">
                    <th className="p-2 border border-[var(--border-subtle)] font-semibold">Scope / Topic</th>
                    <th className="p-2 border border-[var(--border-subtle)] font-semibold">Score</th>
                    <th className="p-2 border border-[var(--border-subtle)] font-semibold">Breakdown</th>
                    <th className="p-2 border border-[var(--border-subtle)] font-semibold">Completed</th>
                  </tr>
                </thead>
                <tbody>
                  {report.recent_mock_attempts.map((att) => (
                    <tr key={att.attempt_id} className="report-break-avoid">
                      <td className="p-2 border border-[var(--border-subtle)]">{att.node_title}</td>
                      <td className="p-2 border border-[var(--border-subtle)] font-semibold tabular-nums">
                        {att.score_percent.toFixed(1)}%
                      </td>
                      <td className="p-2 border border-[var(--border-subtle)] tabular-nums">
                        {att.correct_count}C / {att.partial_count}P / {att.incorrect_count}I
                      </td>
                      <td className="p-2 border border-[var(--border-subtle)] tabular-nums">
                        {new Date(att.completed_at).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              Not attempted &mdash; no completed mock examination attempts recorded in this scope.
            </p>
          )}
        </section>

        {/* Optional Personal Topic Notes */}
        {report.notes_included && (
          <section className="space-y-2" data-testid={isPrintLayout ? undefined : 'report-personal-notes-section'}>
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Personal Topic Notes
            </h3>
            {report.personal_notes.length > 0 ? (
              <div className="space-y-2.5">
                {report.personal_notes.map((n) => (
                  <div
                    key={n.node_id}
                    className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-1 report-break-avoid"
                  >
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      {n.topic_title}{' '}
                      <span className="font-normal text-[var(--text-muted)]">
                        ({n.semester_title} &rsaquo; {n.subject_title} &rsaquo; {n.module_title})
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap break-words">
                      {n.content}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)] italic">
                No personal topic notes recorded within the selected academic scope.
              </p>
            )}
          </section>
        )}
      </div>
    );
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-xs print:hidden"
        role="dialog"
        aria-modal="true"
        aria-label="Academic Progress and Mastery Report Card"
      >
        <div
          className="fixed inset-0"
          onClick={onClose}
          aria-hidden="true"
        />

        <div className="relative z-10 w-full max-w-5xl max-h-[92vh] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl flex flex-col overflow-hidden">
          {/* Modal Header */}
          <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                <FileText className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-[var(--text-primary)] truncate">
                  Semester Progress &amp; Mastery Report Card
                </h2>
                <p className="text-xs text-[var(--text-muted)] truncate">
                  Read-only academic projection &bull; Export Markdown or Print / Save as PDF
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Progress Report Modal"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Controls Toolbar: Scope, Privacy Toggle & Actions */}
          <div className="px-4 sm:px-6 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col md:flex-row md:items-center justify-between gap-3 shrink-0">
            <div className="flex flex-wrap items-center gap-3">
              {/* Semester Scope Selector */}
              <div className="flex items-center gap-2">
                <label
                  htmlFor="report-semester-select"
                  className="text-xs font-medium text-[var(--text-secondary)] shrink-0"
                >
                  Scope:
                </label>
                <select
                  id="report-semester-select"
                  aria-label="Report Semester Scope"
                  value={selectedSemesterId}
                  onChange={(e) => setSelectedSemesterId(e.target.value)}
                  disabled={isLoading && !report}
                  className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                >
                  <option value="">All Enrolled Semesters</option>
                  {(report?.available_semesters || []).map((sem) => (
                    <option key={sem.semester_id} value={sem.semester_id}>
                      {sem.semester_title} ({sem.year_title})
                    </option>
                  ))}
                </select>
              </div>

              {/* Privacy Toggle: Personal Notes */}
              <label className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeNotes}
                  onChange={(e) => setIncludeNotes(e.target.checked)}
                  className="w-4 h-4 rounded border-[var(--border-subtle)] text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
                <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                <span>Include personal topic notes</span>
              </label>
            </div>

            {/* Export Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportMarkdown}
                disabled={!report || isLoading || isExporting}
                className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
              >
                <Download className="w-4 h-4 text-emerald-500" aria-hidden="true" />
                <span>Export Markdown (.md)</span>
              </button>

              <button
                type="button"
                onClick={handlePrintPdf}
                disabled={!report || isLoading}
                className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white dark:text-gray-950 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                <span>Print / Save as PDF</span>
              </button>
            </div>
          </div>

          {/* Privacy Warning when personal notes are enabled */}
          {includeNotes && (
            <div
              role="note"
              data-testid="notes-privacy-warning"
              className="mx-4 sm:mx-6 mt-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2 shrink-0"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" aria-hidden="true" />
              <span>
                <strong>Privacy Warning:</strong> Personal topic notes are currently included in this preview and will be written into exported Markdown and printed PDF files.
              </span>
            </div>
          )}

          {/* Action Feedback Banner */}
          {actionMessage && (
            <div
              role={actionMessage.type === 'error' ? 'alert' : 'status'}
              className={`mx-4 sm:mx-6 mt-3 p-3 rounded-xl border text-xs flex items-center justify-between gap-2 shrink-0 ${
                actionMessage.type === 'error'
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
                  : actionMessage.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-indigo-500/10 border-indigo-500/30 text-indigo-700 dark:text-indigo-300'
              }`}
            >
              <span>{actionMessage.text}</span>
              <button
                type="button"
                onClick={() => setActionMessage(null)}
                className="underline text-[11px] cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Scrollable Preview Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 custom-scrollbar">
            {error ? (
              <div
                role="alert"
                className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs sm:text-sm text-rose-600 dark:text-rose-400 flex items-start gap-3"
              >
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex-1 space-y-2">
                  <p>{error}</p>
                  <button
                    type="button"
                    onClick={() => loadReport(selectedSemesterId, includeNotes)}
                    className="min-h-[44px] sm:min-h-[32px] px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                </div>
              </div>
            ) : isLoading && !report ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3 text-center">
                <Loader2 className="w-7 h-7 animate-spin text-emerald-500" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    Compiling Progress Report Card...
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">
                    Aggregating enrolled mastery, credits, SM-2 schedule, and exam readiness
                  </p>
                </div>
              </div>
            ) : report ? (
              <div className={isLoading ? 'opacity-60 transition-opacity' : ''}>
                {isLoading && (
                  <div className="mb-3 flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Updating report scope...</span>
                  </div>
                )}
                {renderReportBody(false)}
              </div>
            ) : (
              <div className="py-12 text-center text-xs text-[var(--text-muted)] flex flex-col items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-500" aria-hidden="true" />
                <span>Report data is not available.</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Dedicated Print-Only Multi-Page High-Contrast Portal */}
      {typeof document !== 'undefined' &&
        report &&
        createPortal(
          <div className="progress-report-portal hidden print:block">
            {renderReportBody(true)}
          </div>,
          document.body
        )}
    </>
  );
};
