import '../setupTests';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { PracticeQuestionsModal } from '../components/PracticeQuestionsModal';
import * as api from '../lib/api';
import type { PracticeQuestion, PracticeQuestionSummary } from '../types/syllabus';

vi.mock('../lib/api', () => ({
  fetchPracticeQuestions: vi.fn(),
  createPracticeQuestion: vi.fn(),
  updatePracticeQuestion: vi.fn(),
  deletePracticeQuestion: vi.fn(),
  generatePracticeQuestions: vi.fn(),
}));

const mockSummary: PracticeQuestionSummary = {
  total: 2,
  unattempted: 1,
  needs_practice: 0,
  solved: 1,
  readiness_percent: 50.0,
};

const mockQuestions: PracticeQuestion[] = [
  {
    id: 'pq_1',
    syllabus_id: 'syl_1',
    node_id: 'mod_1',
    question_text: 'Explain the difference between BFS and DFS with time complexity.',
    answer_notes: 'BFS uses a queue and explores level-by-level, DFS uses recursion or a stack.',
    exam_year: 2024,
    paper_label: 'Final Exam Paper A',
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
    question_text: 'Prove Dijkstra algorithm correctness.',
    answer_notes: 'Greedy choice property and induction on visited set.',
    exam_year: 2023,
    paper_label: 'Midterm',
    difficulty: 'hard',
    marks: 15,
    readiness_status: 'solved',
    created_at: '2026-11-28T00:00:00Z',
    updated_at: '2026-11-28T00:00:00Z',
  },
];

describe('PracticeQuestionsModal Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders questions, metadata, and summary bar for a node', async () => {
    vi.mocked(api.fetchPracticeQuestions).mockResolvedValue({
      questions: mockQuestions,
      summary: mockSummary,
      node_counts: { mod_1: 2 },
    });

    render(
      <PracticeQuestionsModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_1"
        nodeId="mod_1"
        nodeTitle="Graph Algorithms"
        nodeTier="module"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Graph Algorithms')).toBeInTheDocument();
      expect(
        screen.getByText(/Explain the difference between BFS and DFS/i)
      ).toBeInTheDocument();
      expect(
        screen.getByText(/Prove Dijkstra algorithm correctness/i)
      ).toBeInTheDocument();
      expect(screen.getByText(/2024/i)).toBeInTheDocument();
      expect(screen.getByText(/Final Exam Paper A/i)).toBeInTheDocument();
    });

    // Check summary bar metrics
    expect(screen.getByText(/1 Solved/i)).toBeInTheDocument();
  });

  it('toggles solution notes expansion', async () => {
    vi.mocked(api.fetchPracticeQuestions).mockResolvedValue({
      questions: mockQuestions,
      summary: mockSummary,
      node_counts: { mod_1: 2 },
    });

    render(
      <PracticeQuestionsModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_1"
        nodeId="mod_1"
        nodeTitle="Graph Algorithms"
        nodeTier="module"
      />
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Explain the difference between BFS and DFS/i)
      ).toBeInTheDocument();
    });

    const toggleNotesBtn = screen.getAllByRole('button', { name: /View Solution Notes/i })[0];
    fireEvent.click(toggleNotesBtn);

    expect(
      screen.getByText(/BFS uses a queue and explores level-by-level/i)
    ).toBeInTheDocument();
  });

  it('updates question readiness status on one-tap click', async () => {
    vi.mocked(api.fetchPracticeQuestions).mockResolvedValue({
      questions: [mockQuestions[0]],
      summary: { total: 1, unattempted: 1, needs_practice: 0, solved: 0, readiness_percent: 0 },
      node_counts: { mod_1: 1 },
    });

    const updated: PracticeQuestion = {
      ...mockQuestions[0],
      readiness_status: 'needs_practice',
    };
    vi.mocked(api.updatePracticeQuestion).mockResolvedValue(updated);

    render(
      <PracticeQuestionsModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_1"
        nodeId="mod_1"
        nodeTitle="Graph Algorithms"
        nodeTier="module"
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Needs Practice$/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Needs Practice$/i }));

    await waitFor(() => {
      expect(api.updatePracticeQuestion).toHaveBeenCalledWith(
        'syl_1',
        'pq_1',
        expect.objectContaining({ readiness_status: 'needs_practice' })
      );
    });
  });

  it('submits a new question and appends to the list', async () => {
    vi.mocked(api.fetchPracticeQuestions).mockResolvedValue({
      questions: [],
      summary: { total: 0, unattempted: 0, needs_practice: 0, solved: 0, readiness_percent: 0 },
      node_counts: { mod_1: 0 },
    });

    const newQuestion: PracticeQuestion = {
      id: 'pq_new',
      syllabus_id: 'syl_1',
      node_id: 'mod_1',
      question_text: 'Define Minimum Spanning Tree and Kruskal algorithm.',
      answer_notes: 'Sort edges by weight and pick with disjoint set.',
      exam_year: 2025,
      paper_label: 'End-Term Exam',
      difficulty: 'medium',
      marks: 10,
      readiness_status: 'unattempted',
      created_at: '2026-11-28T00:00:00Z',
      updated_at: '2026-11-28T00:00:00Z',
    };
    vi.mocked(api.createPracticeQuestion).mockResolvedValue(newQuestion);

    const onCountsChange = vi.fn();

    render(
      <PracticeQuestionsModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_1"
        nodeId="mod_1"
        nodeTitle="Graph Algorithms"
        nodeTier="module"
        onQuestionCountsChange={onCountsChange}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/No practice or past-paper questions mapped to this topic yet/i)).toBeInTheDocument();
    });

    // Open add question form
    const openAddBtn = screen.getByRole('button', { name: /Add Question/i });
    fireEvent.click(openAddBtn);

    // Fill form
    const textarea = screen.getByLabelText(/Question Text/i);
    fireEvent.change(textarea, {
      target: { value: 'Define Minimum Spanning Tree and Kruskal algorithm.' },
    });

    const marksInput = screen.getByLabelText(/Marks/i);
    fireEvent.change(marksInput, { target: { value: '10' } });

    // Submit form
    const submitBtn = screen.getByRole('button', { name: /Save Question/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(api.createPracticeQuestion).toHaveBeenCalledWith('syl_1', {
        node_id: 'mod_1',
        question_text: 'Define Minimum Spanning Tree and Kruskal algorithm.',
        answer_notes: null,
        exam_year: null,
        paper_label: null,
        difficulty: 'medium',
        marks: 10,
        readiness_status: 'unattempted',
      });
      expect(screen.getByText('Define Minimum Spanning Tree and Kruskal algorithm.')).toBeInTheDocument();
      expect(onCountsChange).toHaveBeenCalledWith('mod_1', 1);
    });
  });

  it('deletes a question after confirmation', async () => {
    vi.mocked(api.fetchPracticeQuestions).mockResolvedValue({
      questions: [mockQuestions[0]],
      summary: { total: 1, unattempted: 1, needs_practice: 0, solved: 0, readiness_percent: 0 },
      node_counts: { mod_1: 1 },
    });
    vi.mocked(api.deletePracticeQuestion).mockResolvedValue({ deleted: true, question_id: 'pq_1' });

    const onCountsChange = vi.fn();

    render(
      <PracticeQuestionsModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_1"
        nodeId="mod_1"
        nodeTitle="Graph Algorithms"
        nodeTier="module"
        onQuestionCountsChange={onCountsChange}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Delete question/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Delete question/i }));

    // Confirmation button appears
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Yes$/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Yes$/i }));

    await waitFor(() => {
      expect(api.deletePracticeQuestion).toHaveBeenCalledWith('syl_1', 'pq_1');
      expect(onCountsChange).toHaveBeenCalledWith('mod_1', 0);
    });
  });

  it('filters questions by readiness status', async () => {
    vi.mocked(api.fetchPracticeQuestions).mockResolvedValue({
      questions: mockQuestions,
      summary: mockSummary,
      node_counts: { mod_1: 2 },
    });

    render(
      <PracticeQuestionsModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_1"
        nodeId="mod_1"
        nodeTitle="Graph Algorithms"
        nodeTier="module"
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/Explain the difference between BFS and DFS/i)).toBeInTheDocument();
      expect(screen.getByText(/Prove Dijkstra algorithm correctness/i)).toBeInTheDocument();
    });

    // Select filter: Solved
    const readinessFilter = screen.getByLabelText(/Filter by readiness status/i);
    fireEvent.change(readinessFilter, { target: { value: 'solved' } });

    await waitFor(() => {
      expect(screen.queryByText(/Explain the difference between BFS and DFS/i)).not.toBeInTheDocument();
      expect(screen.getByText(/Prove Dijkstra algorithm correctness/i)).toBeInTheDocument();
    });
  });

  it('triggers auto-generation of practice questions when submitted', async () => {
    vi.mocked(api.fetchPracticeQuestions).mockResolvedValue({
      questions: mockQuestions,
      summary: mockSummary,
      node_counts: { mod_1: 2 },
    });
    vi.mocked(api.generatePracticeQuestions).mockResolvedValue({
      generated_count: 1,
      generation_mode: 'llm',
      questions: [
        {
          id: 'pq_gen_1',
          syllabus_id: 'syl_1',
          node_id: 'mod_1',
          question_text: 'What is the time complexity of Dijkstra with a Fibonacci heap?',
          answer_notes: 'O(E + V log V)',
          difficulty: 'hard',
          marks: 10,
          readiness_status: 'unattempted',
          created_by: 'llm',
          source_quote: 'Dijkstra shortest path',
          created_at: '2026-11-28T00:00:00Z',
          updated_at: '2026-11-28T00:00:00Z',
        },
      ],
      warnings: [],
    });

    render(
      <PracticeQuestionsModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_1"
        nodeId="mod_1"
        nodeTitle="Graph Algorithms"
        nodeTier="module"
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/Explain the difference between BFS and DFS/i)).toBeInTheDocument();
    });

    // Toggle auto-generate panel
    const autoGenBtn = screen.getByTestId('auto-generate-toggle-btn');
    fireEvent.click(autoGenBtn);

    expect(screen.getByTestId('auto-generate-form')).toBeInTheDocument();

    // Click submit
    const submitBtn = screen.getByRole('button', { name: /Generate Grounded Questions/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(api.generatePracticeQuestions).toHaveBeenCalledWith('syl_1', expect.objectContaining({
        node_id: 'mod_1',
        count: 3,
      }));
    });
  });
});
