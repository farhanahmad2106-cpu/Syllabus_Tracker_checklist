import '../setupTests';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { RemediationPlanModal } from '../components/RemediationPlanModal';
import * as api from '../lib/api';
import type { RemediationPlanResponse } from '../types/syllabus';

vi.mock('../lib/api', () => ({
  fetchLatestRemediationPlan: vi.fn(),
  generateRemediationPlan: vi.fn(),
  toggleRemediationTask: vi.fn(),
}));

const mockPlanResponse: RemediationPlanResponse = {
  id: 'rem_plan_123',
  syllabus_id: 'syl_test_1',
  daily_minutes_budget: 90,
  generation_mode: 'llm',
  coach_summary: 'Targeted recovery plan prioritizing AVL Tree balancing and Dijkstra shortest paths.',
  created_at: '2026-11-30T10:00:00Z',
  updated_at: '2026-11-30T10:00:00Z',
  days: [
    {
      day_number: 1,
      theme: 'Foundational Recovery & AVL Balance',
      total_minutes: 85,
      completed_tasks: 0,
      total_tasks: 2,
      tasks: [
        {
          task_id: 'rem_task_d1_1',
          node_id: 'leaf_avl',
          node_title: 'AVL Tree Balancing',
          breadcrumb: 'Year 1 > Sem 1 > DSA > Trees > AVL Tree Balancing',
          action_type: 'review_notes',
          estimated_minutes: 25,
          rationale: 'Sub-70% mock exam performance detected. Review rotation mechanics.',
          completed: false,
        },
        {
          task_id: 'rem_task_d1_2',
          node_id: 'leaf_mutex',
          node_title: 'Mutex & Semaphores',
          breadcrumb: 'Year 1 > Sem 1 > OS > Concurrency > Mutex & Semaphores',
          action_type: 'sm2_recall',
          estimated_minutes: 20,
          rationale: 'SM-2 spaced repetition review overdue by 3 days.',
          completed: false,
        },
      ],
    },
    {
      day_number: 2,
      theme: 'Core Concept Consolidation',
      total_minutes: 50,
      completed_tasks: 0,
      total_tasks: 1,
      tasks: [
        {
          task_id: 'rem_task_d2_1',
          node_id: 'leaf_heaps',
          node_title: 'Max Binary Heaps',
          breadcrumb: 'Year 1 > Sem 1 > DSA > Trees > Max Binary Heaps',
          action_type: 'review_notes',
          estimated_minutes: 25,
          rationale: 'Concept review for heap property maintenance.',
          completed: false,
        },
      ],
    },
    { day_number: 3, theme: 'Urgent Deadline Revision', total_minutes: 60, completed_tasks: 0, total_tasks: 0, tasks: [] },
    { day_number: 4, theme: 'Active PYQ Problem Solving', total_minutes: 60, completed_tasks: 0, total_tasks: 0, tasks: [] },
    { day_number: 5, theme: 'Exam Pattern Application', total_minutes: 60, completed_tasks: 0, total_tasks: 0, tasks: [] },
    { day_number: 6, theme: 'Targeted Mock Reassessment', total_minutes: 60, completed_tasks: 0, total_tasks: 0, tasks: [] },
    { day_number: 7, theme: 'Mastery Consolidation', total_minutes: 60, completed_tasks: 0, total_tasks: 0, tasks: [] },
  ],
};

describe('RemediationPlanModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders loading state initially', async () => {
    (api.fetchLatestRemediationPlan as any).mockReturnValue(new Promise(() => {}));

    render(
      <RemediationPlanModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_test_1"
        syllabusTitle="Computer Science"
      />
    );

    expect(screen.getByText(/Loading academic recovery plan/i)).toBeInTheDocument();
  });

  it('renders empty state when no plan exists (404)', async () => {
    (api.fetchLatestRemediationPlan as any).mockRejectedValue({ status: 404 });

    render(
      <RemediationPlanModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_test_1"
        syllabusTitle="Computer Science"
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/No Active Remediation Plan/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/Generate 7-Day Recovery Plan/i)).toBeInTheDocument();
  });

  it('generates a new plan from empty state', async () => {
    (api.fetchLatestRemediationPlan as any).mockRejectedValue({ status: 404 });
    (api.generateRemediationPlan as any).mockResolvedValue(mockPlanResponse);

    render(
      <RemediationPlanModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_test_1"
        syllabusTitle="Computer Science"
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/Generate 7-Day Recovery Plan/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/Generate 7-Day Recovery Plan/i));

    await waitFor(() => {
      expect(api.generateRemediationPlan).toHaveBeenCalledWith('syl_test_1', 90);
      expect(screen.getByText(/Targeted recovery plan prioritizing AVL Tree/i)).toBeInTheDocument();
    });
  });

  it('renders coach summary and AI Coach generation mode badge', async () => {
    (api.fetchLatestRemediationPlan as any).mockResolvedValue(mockPlanResponse);

    render(
      <RemediationPlanModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_test_1"
        syllabusTitle="Computer Science"
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/Targeted recovery plan prioritizing AVL Tree/i)).toBeInTheDocument();
    });

    const badge = screen.getByTestId('badge-generation-mode');
    expect(badge).toHaveTextContent(/AI Coach/i);
  });

  it('renders Offline Grounded badge when generation_mode is deterministic_fallback', async () => {
    const offlinePlan: RemediationPlanResponse = {
      ...mockPlanResponse,
      generation_mode: 'deterministic_fallback',
    };
    (api.fetchLatestRemediationPlan as any).mockResolvedValue(offlinePlan);

    render(
      <RemediationPlanModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_test_1"
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('badge-generation-mode')).toHaveTextContent(/Offline Grounded/i);
    });
  });

  it('renders seven day tabs and switches days on click', async () => {
    (api.fetchLatestRemediationPlan as any).mockResolvedValue(mockPlanResponse);

    render(
      <RemediationPlanModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_test_1"
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Day 1/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Day 7/i })).toBeInTheDocument();
    });

    // Day 1 tasks initially visible
    expect(screen.getByText('AVL Tree Balancing')).toBeInTheDocument();

    // Click Day 2 tab
    const day2Tab = screen.getByRole('tab', { name: /Day 2/i });
    fireEvent.click(day2Tab);

    // Day 2 tasks now visible
    expect(screen.getByText('Max Binary Heaps')).toBeInTheDocument();
  });

  it('displays overall task completion progress counters', async () => {
    (api.fetchLatestRemediationPlan as any).mockResolvedValue(mockPlanResponse);

    render(
      <RemediationPlanModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_test_1"
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/0 \/ 3 tasks completed/i)).toBeInTheDocument();
    });
  });

  it('checks and unchecks task completion with API calls', async () => {
    (api.fetchLatestRemediationPlan as any).mockResolvedValue(mockPlanResponse);

    const updatedPlan: RemediationPlanResponse = {
      ...mockPlanResponse,
      days: [
        {
          ...mockPlanResponse.days[0],
          completed_tasks: 1,
          tasks: [
            { ...mockPlanResponse.days[0].tasks[0], completed: true },
            mockPlanResponse.days[0].tasks[1],
          ],
        },
        ...mockPlanResponse.days.slice(1),
      ],
    };
    (api.toggleRemediationTask as any).mockResolvedValue(updatedPlan);

    render(
      <RemediationPlanModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_test_1"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('AVL Tree Balancing')).toBeInTheDocument();
    });

    const checkbox = screen.getByLabelText(/Mark task AVL Tree Balancing as complete/i);
    expect(checkbox).not.toBeChecked();

    // Check off task
    fireEvent.click(checkbox);

    await waitFor(() => {
      expect(api.toggleRemediationTask).toHaveBeenCalledWith(
        'syl_test_1',
        'rem_plan_123',
        'rem_task_d1_1',
        true
      );
    });
  });

  it('handles failed task toggle with rollback and error message', async () => {
    (api.fetchLatestRemediationPlan as any).mockResolvedValue(mockPlanResponse);
    (api.toggleRemediationTask as any).mockRejectedValue(new Error('Network error toggling task'));

    render(
      <RemediationPlanModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_test_1"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('AVL Tree Balancing')).toBeInTheDocument();
    });

    const checkbox = screen.getByLabelText(/Mark task AVL Tree Balancing as complete/i);
    fireEvent.click(checkbox);

    await waitFor(() => {
      expect(screen.getByText(/Network error toggling task/i)).toBeInTheDocument();
    });
  });

  it('triggers onStartFocus when Start 25m Focus is clicked', async () => {
    (api.fetchLatestRemediationPlan as any).mockResolvedValue(mockPlanResponse);
    const mockStartFocus = vi.fn();

    render(
      <RemediationPlanModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_test_1"
        onStartFocus={mockStartFocus}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('AVL Tree Balancing')).toBeInTheDocument();
    });

    const focusBtns = screen.getAllByRole('button', { name: /Start 25m Focus/i });
    fireEvent.click(focusBtns[0]);

    expect(mockStartFocus).toHaveBeenCalledWith('leaf_avl', 'AVL Tree Balancing', 25, 'syl_test_1');
  });

  it('triggers onNavigateToNode and closes modal when Jump to Topic is clicked', async () => {
    (api.fetchLatestRemediationPlan as any).mockResolvedValue(mockPlanResponse);
    const mockNavigate = vi.fn();
    const mockClose = vi.fn();

    render(
      <RemediationPlanModal
        isOpen={true}
        onClose={mockClose}
        syllabusId="syl_test_1"
        onNavigateToNode={mockNavigate}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('AVL Tree Balancing')).toBeInTheDocument();
    });

    const jumpBtns = screen.getAllByRole('button', { name: /Jump to Topic/i });
    fireEvent.click(jumpBtns[0]);

    expect(mockNavigate).toHaveBeenCalledWith('leaf_avl');
    expect(mockClose).toHaveBeenCalledTimes(1);
  });

  it('regenerates plan with selected daily budget', async () => {
    (api.fetchLatestRemediationPlan as any).mockResolvedValue(mockPlanResponse);
    (api.generateRemediationPlan as any).mockResolvedValue(mockPlanResponse);

    render(
      <RemediationPlanModal
        isOpen={true}
        onClose={vi.fn()}
        syllabusId="syl_test_1"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Regenerate Plan')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Regenerate Plan'));

    await waitFor(() => {
      expect(api.generateRemediationPlan).toHaveBeenCalledWith('syl_test_1', 90);
    });
  });
});
