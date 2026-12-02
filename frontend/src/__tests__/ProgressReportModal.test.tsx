import '../setupTests';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProgressReportModal } from '../components/ProgressReportModal';
import * as api from '../lib/api';
import * as nativeBridge from '../lib/nativeBridge';
import type { ProgressReportCardResponse } from '../types/syllabus';

vi.mock('../lib/api', () => ({
  fetchProgressReportCard: vi.fn(),
  fetchProgressReportCardMarkdown: vi.fn(),
}));

vi.mock('../lib/nativeBridge', () => ({
  exportAndShareFile: vi.fn(),
  isNativePlatform: vi.fn(),
  sanitizeExportFilename: vi.fn((title: string, ext: string) => {
    const clean = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return `${clean || 'report'}.${ext}`;
  }),
}));

function buildSampleReport(
  overrides: Partial<ProgressReportCardResponse> = {}
): ProgressReportCardResponse {
  return {
    syllabus_id: 'syl_cs_1',
    syllabus_title: 'B.Tech Computer Science',
    source_filename: 'btech_cs.pdf',
    generated_at: '2026-12-02T06:00:00Z',
    scope_label: 'All Enrolled Semesters',
    semester_id: null,
    available_semesters: [
      {
        semester_id: 'sem_1',
        semester_title: 'Semester 1',
        year_title: 'Year 1',
        enrolled_subject_count: 1,
      },
      {
        semester_id: 'sem_2',
        semester_title: 'Semester 2',
        year_title: 'Year 1',
        enrolled_subject_count: 1,
      },
    ],
    summary_kpis: {
      overall_mastery_percent: 62.5,
      completed_enrolled_leaves: 5,
      total_enrolled_leaves: 8,
      enrolled_subject_count: 2,
      total_enrolled_credits: 7.0,
      completed_credits: 4.0,
      projected_gpa_10: 9.1,
      projected_gpa_4: null,
      projected_gpa_status: 'complete',
      projected_gpa_reason: 'All credit-weighted subjects have 10.0-scale targets',
      focus_hours: 3.5,
      focus_minutes: 210,
      focus_sessions_count: 6,
      focus_scope_label: 'All enrolled semesters',
      current_streak_days: 4,
      longest_streak_days: 9,
      streak_scope_label: 'Syllabus-wide',
      sm2_due_count: 2,
      sm2_overdue_count: 1,
      sm2_mastered_count: 3,
      sm2_total_cards: 5,
      retention_health_percent: null,
      practice_readiness_percent: 75.0,
      practice_questions_solved: 3,
      practice_questions_total: 4,
      pyq_readiness_percent: 50.0,
      pyq_questions_solved: 1,
      pyq_questions_total: 2,
      mock_exam_average_percent: 82.0,
      mock_exam_latest_percent: 85.0,
      mock_exam_attempts_count: 2,
    },
    semesters: [
      {
        semester_id: 'sem_1',
        year_title: 'Year 1',
        semester_title: 'Semester 1',
        enrolled_subject_count: 1,
        total_enrolled_credits: 4.0,
        completed_credits: 4.0,
        completed_leaves: 4,
        total_leaves: 4,
        mastery_percent: 100.0,
        projected_sgpa_10: 9.2,
        projected_sgpa_4: null,
        subjects: [
          {
            subject_id: 'subj_1',
            subject_code: 'CS101',
            subject_title: 'Algorithms',
            is_elective: false,
            is_lab: false,
            effective_credits: 4.0,
            completed_leaves: 4,
            total_leaves: 4,
            mastery_percent: 100.0,
            grade_scale: '10.0',
            target_grade_points: 9.2,
            exam_readiness_percent: 75.0,
            exam_questions_solved: 3,
            exam_questions_total: 4,
            pyq_readiness_percent: 50.0,
            pyq_questions_solved: 1,
            pyq_questions_total: 2,
            modules: [
              {
                module_id: 'mod_1',
                module_number: 'Unit 1',
                module_title: 'Asymptotics & Graphs',
                completed_leaves: 4,
                total_leaves: 4,
                mastery_percent: 100.0,
              },
            ],
          },
        ],
      },
    ],
    recent_mock_attempts: [
      {
        attempt_id: 'att_1',
        node_title: 'Asymptotics & Graphs',
        score_percent: 85.0,
        total_questions: 10,
        correct_count: 8,
        partial_count: 1,
        incorrect_count: 1,
        completed_at: '2026-12-01T10:00:00Z',
      },
    ],
    personal_notes: [],
    notes_included: false,
    metric_availability: {
      retention_health_percent: 'unavailable',
    },
    markdown_content: '# Academic Progress & Mastery Report Card\n\n## Executive Summary\n',
    ...overrides,
  };
}

describe('ProgressReportModal Component', () => {
  const originalPrint = window.print;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(nativeBridge.isNativePlatform).mockReturnValue(false);
    vi.mocked(nativeBridge.exportAndShareFile).mockResolvedValue('downloaded');
    vi.mocked(api.fetchProgressReportCard).mockResolvedValue(buildSampleReport());
    window.print = vi.fn();
    document.body.classList.remove('progress-report-printing');
  });

  afterEach(() => {
    window.print = originalPrint;
    document.body.classList.remove('progress-report-printing');
  });

  it('does not render or fetch when closed', () => {
    render(
      <ProgressReportModal
        isOpen={false}
        onClose={vi.fn()}
        syllabusId="syl_cs_1"
        syllabusTitle="B.Tech Computer Science"
      />
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.fetchProgressReportCard).not.toHaveBeenCalled();
  });

  it('fetches report with privacy default (includeNotes=false) and displays KPIs, tables, and mock history', async () => {
    render(
      <ProgressReportModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_cs_1"
        syllabusTitle="B.Tech Computer Science"
      />
    );

    await waitFor(() => {
      expect(api.fetchProgressReportCard).toHaveBeenCalledWith(
        'syl_cs_1',
        { semesterId: undefined, includeNotes: false },
        expect.any(AbortSignal)
      );
    });

    // Syllabus title, scope & KPIs (render appears in preview + hidden print portal)
    expect(screen.getAllByText('B.Tech Computer Science').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('62.5%').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('9.10 / 10.0').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/3\.50 hrs/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/3 \/ 5 mastered/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Mock Avg: 82\.0%/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Algorithms').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Unit 1: Asymptotics & Graphs').length).toBeGreaterThanOrEqual(1);

    // Privacy default: notes toggle unchecked, no privacy warning
    const notesCheckbox = screen.getByRole('checkbox', { name: /Include personal topic notes/i });
    expect(notesCheckbox).not.toBeChecked();
    expect(screen.queryByTestId('notes-privacy-warning')).not.toBeInTheDocument();
    expect(screen.queryByTestId('report-personal-notes-section')).not.toBeInTheDocument();
  });

  it('shows honest Unavailable / Not attempted / Not tracked semantics on empty metrics', async () => {
    vi.mocked(api.fetchProgressReportCard).mockResolvedValue(
      buildSampleReport({
        summary_kpis: {
          overall_mastery_percent: null,
          completed_enrolled_leaves: 0,
          total_enrolled_leaves: 0,
          enrolled_subject_count: 0,
          total_enrolled_credits: 0,
          completed_credits: 0,
          projected_gpa_10: null,
          projected_gpa_4: null,
          projected_gpa_status: 'unavailable',
          projected_gpa_reason: 'No GPA-eligible subjects configured',
          focus_hours: 0,
          focus_minutes: 0,
          focus_sessions_count: 0,
          focus_scope_label: 'All enrolled semesters',
          current_streak_days: 0,
          longest_streak_days: 0,
          streak_scope_label: 'Syllabus-wide',
          sm2_due_count: 0,
          sm2_overdue_count: 0,
          sm2_mastered_count: 0,
          sm2_total_cards: 0,
          retention_health_percent: null,
          practice_readiness_percent: null,
          practice_questions_solved: 0,
          practice_questions_total: 0,
          pyq_readiness_percent: null,
          pyq_questions_solved: 0,
          pyq_questions_total: 0,
          mock_exam_average_percent: null,
          mock_exam_latest_percent: null,
          mock_exam_attempts_count: 0,
        },
        semesters: [],
        recent_mock_attempts: [],
      })
    );

    render(
      <ProgressReportModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_empty"
        syllabusTitle="Empty Syllabus"
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('report-empty-enrolled-notice')).toBeInTheDocument();
    });

    expect(screen.getAllByText('Unavailable').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/Mock Avg: Not attempted/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/PYQs: Not tracked/).length).toBeGreaterThanOrEqual(1);
  });

  it('re-fetches with semesterId when semester scope changes and includes notes when privacy toggle enabled', async () => {
    vi.mocked(api.fetchProgressReportCard).mockImplementation(async (_id, opts) => {
      if (opts?.includeNotes) {
        return buildSampleReport({
          semester_id: opts.semesterId || null,
          scope_label: opts.semesterId ? 'Semester 1 (Year 1)' : 'All Enrolled Semesters',
          notes_included: true,
          personal_notes: [
            {
              node_id: 'leaf_1',
              semester_title: 'Semester 1',
              subject_title: 'Algorithms',
              module_title: 'Asymptotics & Graphs',
              topic_title: 'Master Theorem',
              content: 'Remember three recurrence cases.',
            },
          ],
        });
      }
      return buildSampleReport({
        semester_id: opts?.semesterId || null,
        scope_label: opts?.semesterId ? 'Semester 1 (Year 1)' : 'All Enrolled Semesters',
      });
    });

    render(
      <ProgressReportModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_cs_1"
        syllabusTitle="B.Tech Computer Science"
      />
    );

    await waitFor(() => {
      expect(screen.getByLabelText('Report Semester Scope')).toBeInTheDocument();
    });

    const select = screen.getByLabelText('Report Semester Scope');
    fireEvent.change(select, { target: { value: 'sem_1' } });

    await waitFor(() => {
      expect(api.fetchProgressReportCard).toHaveBeenCalledWith(
        'syl_cs_1',
        { semesterId: 'sem_1', includeNotes: false },
        expect.any(AbortSignal)
      );
    });

    const checkbox = screen.getByRole('checkbox', { name: /Include personal topic notes/i });
    fireEvent.click(checkbox);

    await waitFor(() => {
      expect(api.fetchProgressReportCard).toHaveBeenCalledWith(
        'syl_cs_1',
        { semesterId: 'sem_1', includeNotes: true },
        expect.any(AbortSignal)
      );
      expect(screen.getByTestId('notes-privacy-warning')).toBeInTheDocument();
      expect(screen.getByTestId('report-personal-notes-section')).toBeInTheDocument();
      expect(screen.getAllByText('Remember three recurrence cases.').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('exports Markdown via exportAndShareFile with sanitized filename and handles native/error outcomes', async () => {
    render(
      <ProgressReportModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_cs_1"
        syllabusTitle="B.Tech Computer Science"
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Export Markdown \(\.md\)/i })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: /Export Markdown \(\.md\)/i }));

    await waitFor(() => {
      expect(nativeBridge.exportAndShareFile).toHaveBeenCalledWith({
        filename: 'b-tech-computer-science-progress-report.md',
        mimeType: 'text/markdown;charset=utf-8',
        content: '# Academic Progress & Mastery Report Card\n\n## Executive Summary\n',
        dialogTitle: 'Export Progress Report Card (.md)',
      });
      expect(screen.getByRole('status')).toHaveTextContent(/Downloaded b-tech-computer-science-progress-report\.md/i);
    });

    // Native share outcome
    vi.mocked(nativeBridge.exportAndShareFile).mockResolvedValueOnce('shared');
    fireEvent.click(screen.getByRole('button', { name: /Export Markdown \(\.md\)/i }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Report shared via system sheet/i);
    });

    // Export error handling
    vi.mocked(nativeBridge.exportAndShareFile).mockRejectedValueOnce(new Error('Disk full'));
    fireEvent.click(screen.getByRole('button', { name: /Export Markdown \(\.md\)/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Disk full');
    });
  });

  it('triggers Print / Save as PDF with body class cleanup and graceful fallback when window.print is unavailable', async () => {
    render(
      <ProgressReportModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_cs_1"
        syllabusTitle="B.Tech Computer Science"
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Print \/ Save as PDF/i })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: /Print \/ Save as PDF/i }));
    expect(window.print).toHaveBeenCalledTimes(1);
    expect(document.body.classList.contains('progress-report-printing')).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(document.body.classList.contains('progress-report-printing')).toBe(false);

    // Fallback when window.print is unavailable
    (window as unknown as { print?: () => void }).print = undefined;
    fireEvent.click(screen.getByRole('button', { name: /Print \/ Save as PDF/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/System print dialog is unavailable/i);
  });

  it('renders error alert with working Retry button and closes on Escape key', async () => {
    const onClose = vi.fn();
    vi.mocked(api.fetchProgressReportCard).mockRejectedValueOnce(new Error('Network error 503'));

    render(
      <ProgressReportModal
        isOpen={true}
        onClose={onClose}
        syllabusId="syl_cs_1"
        syllabusTitle="B.Tech Computer Science"
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Network error 503');
    });

    vi.mocked(api.fetchProgressReportCard).mockResolvedValueOnce(buildSampleReport());
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));

    await waitFor(() => {
      expect(screen.getAllByText('Algorithms').length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
