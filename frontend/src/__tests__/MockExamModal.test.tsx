import '../setupTests';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { MockExamModal } from '../components/MockExamModal';
import * as api from '../lib/api';
import * as offlineStore from '../lib/offlineStore';
import type {
  MockExamSession,
  MockExamSubmitResponse,
  PracticeQuestion,
} from '../types/syllabus';

vi.mock('../lib/api', () => ({
  fetchPracticeQuestions: vi.fn(),
  startMockExamSession: vi.fn(),
  saveMockExamAnswer: vi.fn(),
  finishMockExamSession: vi.fn(),
  submitMockExam: vi.fn(),
}));

vi.mock('../lib/offlineStore', () => ({
  DEFAULT_USER_ID: 'local_default_user',
  enqueueMutation: vi.fn().mockResolvedValue('mutation_999'),
}));

const mockQuestions: PracticeQuestion[] = [
  {
    id: 'pq_1',
    syllabus_id: 'syl_1',
    node_id: 'mod_1',
    question_text: 'Explain Dijkstra shortest path algorithm with time complexity.',
    answer_notes: 'Dijkstra uses a priority queue with O((V+E) log V) complexity.',
    source_quote: 'Dijkstra solves single-source shortest paths on non-negative weighted graphs.',
    difficulty: 'medium',
    marks: 10,
    readiness_status: 'unattempted',
    created_at: '2026-11-28T00:00:00Z',
    updated_at: '2026-11-28T00:00:00Z',
  },
  {
    id: 'pq_2',
    syllabus_id: 'syl_1',
    node_id: 'mod_1',
    question_text: 'Compare Prim and Kruskal algorithms for MST.',
    answer_notes: 'Prim grows a tree from a vertex, Kruskal adds minimum weight edges using Disjoint Sets.',
    source_quote: 'Both construct Minimum Spanning Trees with different greedy strategies.',
    difficulty: 'hard',
    marks: 15,
    readiness_status: 'needs_practice',
    created_at: '2026-11-28T00:00:00Z',
    updated_at: '2026-11-28T00:00:00Z',
  },
];

const mockSession: MockExamSession = {
  session_id: 'sess_123',
  syllabus_id: 'syl_1',
  node_id: 'mod_1',
  node_title: 'Graph Algorithms',
  question_ids: ['pq_1', 'pq_2'],
  questions: [
    {
      id: 'pq_1',
      question_text: 'Explain Dijkstra shortest path algorithm with time complexity.',
      exam_year: 2024,
      paper_label: 'Final Exam',
      difficulty: 'medium',
      marks: 10,
      readiness_status: 'unattempted',
    },
    {
      id: 'pq_2',
      question_text: 'Compare Prim and Kruskal algorithms for MST.',
      exam_year: 2023,
      paper_label: 'Midterm',
      difficulty: 'hard',
      marks: 15,
      readiness_status: 'needs_practice',
    },
  ],
  total_questions: 2,
  time_limit_minutes: 15,
  started_at: new Date().toISOString(),
  expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
  status: 'active',
  saved_answers: {},
};

const mockFinishedSession: MockExamSession = {
  ...mockSession,
  status: 'grading',
  questions: [
    {
      id: 'pq_1',
      question_text: 'Explain Dijkstra shortest path algorithm with time complexity.',
      answer_notes: 'Dijkstra uses a priority queue with O((V+E) log V) complexity.',
      source_quote: 'Dijkstra solves single-source shortest paths on non-negative weighted graphs.',
      exam_year: 2024,
      paper_label: 'Final Exam',
      difficulty: 'medium',
      marks: 10,
      readiness_status: 'unattempted',
    },
    {
      id: 'pq_2',
      question_text: 'Compare Prim and Kruskal algorithms for MST.',
      answer_notes: 'Prim grows a tree from a vertex, Kruskal adds minimum weight edges using Disjoint Sets.',
      source_quote: 'Both construct Minimum Spanning Trees with different greedy strategies.',
      exam_year: 2023,
      paper_label: 'Midterm',
      difficulty: 'hard',
      marks: 15,
      readiness_status: 'needs_practice',
    },
  ],
  saved_answers: {
    pq_1: 'My written Dijkstra answer',
    pq_2: 'My written MST answer',
  },
};

const mockSubmitResponse: MockExamSubmitResponse = {
  attempt: {
    id: 'att_789',
    syllabus_id: 'syl_1',
    node_id: 'mod_1',
    node_title: 'Graph Algorithms',
    total_questions: 2,
    correct_count: 1,
    partial_count: 1,
    incorrect_count: 0,
    score_percent: 75.0,
    duration_seconds: 120,
    time_limit_minutes: 15,
    completed_at: new Date().toISOString(),
  },
  updated_readiness_summary: {
    total: 2,
    unattempted: 0,
    needs_practice: 1,
    solved: 1,
    readiness_percent: 50.0,
  },
  session_status: 'submitted',
};

describe('MockExamModal Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Stage 1 Setup and initiates an exam session', async () => {
    vi.mocked(api.fetchPracticeQuestions).mockResolvedValue({
      questions: mockQuestions,
      summary: { total: 2, unattempted: 1, needs_practice: 1, solved: 0, readiness_percent: 0 },
      node_counts: { mod_1: 2 },
    });
    vi.mocked(api.startMockExamSession).mockResolvedValue(mockSession);

    render(
      <MockExamModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_1"
        nodeId="mod_1"
        nodeTier="module"
        nodeTitle="Graph Algorithms"
      />
    );

    expect(screen.getByText('Exam Configuration')).toBeInTheDocument();
    expect(screen.getAllByText('Graph Algorithms').length).toBeGreaterThan(0);

    await waitFor(() => {
      expect(screen.getByText(/2 questions available/i)).toBeInTheDocument();
    });

    // Start exam button
    const startBtn = screen.getByRole('button', { name: /Start Timed Exam/i });
    expect(startBtn).not.toBeDisabled();
    fireEvent.click(startBtn);

    await waitFor(() => {
      expect(api.startMockExamSession).toHaveBeenCalledWith(
        'syl_1',
        expect.objectContaining({
          node_id: 'mod_1',
          question_count: 5,
          time_limit_minutes: 15,
        })
      );
    });
  });

  it('navigates questions and saves draft answers in Stage 2 Exam Runner', async () => {
    vi.mocked(api.fetchPracticeQuestions).mockResolvedValue({
      questions: mockQuestions,
      summary: { total: 2, unattempted: 1, needs_practice: 1, solved: 0, readiness_percent: 0 },
      node_counts: { mod_1: 2 },
    });
    vi.mocked(api.startMockExamSession).mockResolvedValue(mockSession);
    vi.mocked(api.saveMockExamAnswer).mockResolvedValue({
      status: 'saved',
      session_id: 'sess_123',
      question_id: 'pq_1',
    });

    render(
      <MockExamModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_1"
        nodeId="mod_1"
        nodeTier="module"
        nodeTitle="Graph Algorithms"
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Start Timed Exam/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Start Timed Exam/i }));

    // In Stage 2: Question 1 text should be visible, but NOT solution notes or quotes
    await waitFor(() => {
      expect(screen.getByText(/Explain Dijkstra shortest path algorithm/i)).toBeInTheDocument();
      expect(screen.queryByText(/priority queue with O\(\(V\+E\) log V\)/i)).not.toBeInTheDocument();
    });

    // Type written response
    const textarea = screen.getByPlaceholderText(/Formulate your response/i);
    fireEvent.change(textarea, { target: { value: 'Dijkstra uses priority queue.' } });

    // Click Next
    const nextBtn = screen.getByRole('button', { name: /^Next$/i });
    fireEvent.click(nextBtn);

    await waitFor(() => {
      expect(api.saveMockExamAnswer).toHaveBeenCalledWith(
        'syl_1',
        'sess_123',
        'pq_1',
        'Dijkstra uses priority queue.'
      );
      expect(screen.getByText(/Compare Prim and Kruskal algorithms/i)).toBeInTheDocument();
    });
  });

  it('transitions to Stage 3 Self-Grading and submits exam results', async () => {
    vi.mocked(api.fetchPracticeQuestions).mockResolvedValue({
      questions: mockQuestions,
      summary: { total: 2, unattempted: 1, needs_practice: 1, solved: 0, readiness_percent: 0 },
      node_counts: { mod_1: 2 },
    });
    vi.mocked(api.startMockExamSession).mockResolvedValue(mockSession);
    vi.mocked(api.finishMockExamSession).mockResolvedValue(mockFinishedSession);
    vi.mocked(api.submitMockExam).mockResolvedValue(mockSubmitResponse);

    render(
      <MockExamModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_1"
        nodeId="mod_1"
        nodeTier="module"
        nodeTitle="Graph Algorithms"
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Start Timed Exam/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Start Timed Exam/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Submit Exam & Begin Grading/i })).toBeInTheDocument();
    });

    // Click Submit for Grading and confirm in overlay
    fireEvent.click(screen.getByRole('button', { name: /Submit Exam & Begin Grading/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Yes, Proceed to Grading/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Yes, Proceed to Grading/i }));

    // In Stage 3: Official solutions revealed
    await waitFor(() => {
      expect(screen.getByText(/Guided Self-Grading Stage/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Official Solution Notes/i).length).toBeGreaterThan(0);
      expect(screen.getByText(/Dijkstra uses a priority queue with O\(\(V\+E\) log V\) complexity\./i)).toBeInTheDocument();
    });

    // Self-grade Question 1 as Correct
    const correctBtn1 = screen.getByTestId('grade-correct-pq_1');
    fireEvent.click(correctBtn1);

    // Self-grade Question 2 as Partial
    const partialBtn2 = screen.getByTestId('grade-partial-pq_2');
    fireEvent.click(partialBtn2);

    // Score computation check: (1 + 0.5*1)/2 = 75%
    expect(screen.getAllByText(/75%/i).length).toBeGreaterThan(0);

    // Finalize score button
    const finalizeBtn = screen.getByRole('button', { name: /Finalize & Sync Readiness/i });
    expect(finalizeBtn).not.toBeDisabled();
    fireEvent.click(finalizeBtn);

    // Confirmation overlay
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Confirm & Finalize/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Finalize/i }));

    await waitFor(() => {
      expect(api.submitMockExam).toHaveBeenCalledWith(
        'syl_1',
        expect.objectContaining({
          session_id: 'sess_123',
          results: expect.arrayContaining([
            expect.objectContaining({ question_id: 'pq_1', grade: 'correct' }),
            expect.objectContaining({ question_id: 'pq_2', grade: 'partial' }),
          ]),
        })
      );
    });

    // Final Summary screen
    await waitFor(() => {
      expect(screen.getByText(/Exam Completed!/i)).toBeInTheDocument();
      expect(screen.getAllByText(/75%/i).length).toBeGreaterThan(0);
    });
  });

  it('enqueues submission to offline store when offline during finalization', async () => {
    vi.mocked(api.fetchPracticeQuestions).mockResolvedValue({
      questions: mockQuestions,
      summary: { total: 2, unattempted: 1, needs_practice: 1, solved: 0, readiness_percent: 0 },
      node_counts: { mod_1: 2 },
    });
    vi.mocked(api.startMockExamSession).mockResolvedValue(mockSession);
    vi.mocked(api.finishMockExamSession).mockResolvedValue(mockFinishedSession);
    // Simulate offline network failure on submit
    vi.mocked(api.submitMockExam).mockRejectedValue(new Error('Network error'));

    render(
      <MockExamModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_1"
        nodeId="mod_1"
        nodeTier="module"
        nodeTitle="Graph Algorithms"
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Start Timed Exam/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Start Timed Exam/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Submit Exam & Begin Grading/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit Exam & Begin Grading/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Yes, Proceed to Grading/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Yes, Proceed to Grading/i }));

    await waitFor(() => {
      expect(screen.getByTestId('grade-correct-pq_1')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('grade-correct-pq_1'));
    fireEvent.click(screen.getByTestId('grade-incorrect-pq_2'));

    fireEvent.click(screen.getByRole('button', { name: /Finalize & Sync Readiness/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Confirm & Finalize/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Finalize/i }));

    await waitFor(() => {
      expect(offlineStore.enqueueMutation).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'SUBMIT_MOCK_EXAM',
          syllabusId: 'syl_1',
          payload: expect.objectContaining({
            session_id: 'sess_123',
          }),
        })
      );
      expect(screen.getByText(/Saved locally\. Attempt will automatically synchronize when connectivity returns\./i)).toBeInTheDocument();
    });
  });
});
