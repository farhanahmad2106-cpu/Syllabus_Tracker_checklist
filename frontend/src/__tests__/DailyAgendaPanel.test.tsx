import '../setupTests';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { DailyAgendaPanel } from '../components/DailyAgendaPanel';
import * as api from '../lib/api';
import type { DailyStudyAgendaResponse } from '../types/syllabus';

vi.mock('../lib/api', () => ({
  fetchDailyStudyAgenda: vi.fn(),
}));

const mockAgenda: DailyStudyAgendaResponse = {
  date: '2026-11-28',
  daily_target_minutes: 90,
  allocated_minutes: 50,
  overdue_deadline_count: 1,
  due_revision_count: 1,
  weak_question_count: 2,
  readiness_score: 75.5,
  items: [
    {
      task_id: 'task_1',
      node_id: 'leaf_101',
      node_type: 'subtopic',
      node_title: 'Dynamic Programming Knapsack',
      subject_id: 'subj_algo',
      subject_title: 'Algorithms',
      module_id: 'mod_dp',
      module_title: 'Dynamic Programming',
      priority: 'urgent_deadline',
      task_reasons: ['urgent_deadline', 'sm2_due'],
      estimated_minutes: 25,
      title: 'Dynamic Programming Knapsack',
      description: 'Approaching target deadline in 2d • Spaced-repetition review due',
    },
    {
      task_id: 'task_2',
      node_id: 'mod_graphs',
      node_type: 'module',
      node_title: 'Graph Algorithms',
      subject_id: 'subj_algo',
      subject_title: 'Algorithms',
      module_id: 'mod_graphs',
      module_title: 'Graph Algorithms',
      priority: 'practice_weak_spot',
      task_reasons: ['practice_weak_spot'],
      estimated_minutes: 25,
      title: 'Graph Algorithms',
      description: '2 question(s) need practice',
    },
  ],
};

describe('DailyAgendaPanel Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders agenda items, stats, and budget allocation', async () => {
    vi.mocked(api.fetchDailyStudyAgenda).mockResolvedValue(mockAgenda);

    const onStartFocus = vi.fn();
    const onNavigateToNode = vi.fn();

    render(
      <DailyAgendaPanel
        syllabusId="syl_test"
        onStartFocus={onStartFocus}
        onNavigateToNode={onNavigateToNode}
      />
    );

    expect(screen.getByText(/Smart Daily Study Agenda/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Dynamic Programming Knapsack')).toBeInTheDocument();
      expect(screen.getAllByText('Graph Algorithms').length).toBeGreaterThanOrEqual(1);
    });

    // Check stats
    expect(screen.getByText(/75.5%/)).toBeInTheDocument();
    expect(screen.getAllByText(/Urgent Deadline/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Weak Practice/i).length).toBeGreaterThanOrEqual(1);

    // Click focus session
    const focusButtons = screen.getAllByRole('button', { name: /Focus Session/i });
    expect(focusButtons.length).toBe(2);
    fireEvent.click(focusButtons[0]);
    expect(onStartFocus).toHaveBeenCalledWith(
      'leaf_101',
      'Dynamic Programming Knapsack',
      25
    );

    // Click topic navigate button
    const topicButtons = screen.getAllByRole('button', { name: /Topic/i });
    expect(topicButtons.length).toBe(2);
    fireEvent.click(topicButtons[0]);
    expect(onNavigateToNode).toHaveBeenCalledWith('leaf_101');
  });

  it('changes target budget when pills are clicked', async () => {
    vi.mocked(api.fetchDailyStudyAgenda).mockResolvedValue(mockAgenda);

    render(<DailyAgendaPanel syllabusId="syl_test" />);

    await waitFor(() => {
      expect(screen.getByText('Dynamic Programming Knapsack')).toBeInTheDocument();
    });

    const pill120 = screen.getByRole('button', { name: '120m' });
    fireEvent.click(pill120);

    expect(api.fetchDailyStudyAgenda).toHaveBeenCalledWith('syl_test', 120);
  });

  it('renders empty state when no items need attention', async () => {
    vi.mocked(api.fetchDailyStudyAgenda).mockResolvedValue({
      date: '2026-11-28',
      daily_target_minutes: 90,
      allocated_minutes: 0,
      overdue_deadline_count: 0,
      due_revision_count: 0,
      weak_question_count: 0,
      readiness_score: 100,
      items: [],
    });

    render(<DailyAgendaPanel syllabusId="syl_test" />);

    await waitFor(() => {
      expect(screen.getByTestId('agenda-empty-state')).toBeInTheDocument();
      expect(screen.getByText(/Curriculum On Track!/i)).toBeInTheDocument();
    });
  });
});
