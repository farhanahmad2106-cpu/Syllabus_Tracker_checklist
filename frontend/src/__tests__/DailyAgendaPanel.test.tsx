import '../setupTests';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { DailyAgendaPanel } from '../components/DailyAgendaPanel';
import * as api from '../lib/api';
import type { DailyStudyAgendaResponse, MasterDailyAgendaResponse } from '../types/syllabus';

vi.mock('../lib/api', () => ({
  fetchDailyStudyAgenda: vi.fn(),
  fetchMasterDailyAgenda: vi.fn(),
}));

const mockCurrentAgenda: DailyStudyAgendaResponse = {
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

const mockMasterAgenda: MasterDailyAgendaResponse = {
  date: '2026-11-28',
  daily_target_minutes: 90,
  allocated_minutes: 75,
  total_pending_items: 4,
  scheduled_items_count: 3,
  unscheduled_items_count: 1,
  syllabi_count: 2,
  syllabi_evaluated: 2,
  syllabi_with_tasks: 2,
  urgent_deadline_count: 1,
  due_revision_count: 1,
  low_exam_count: 1,
  weak_question_count: 1,
  items: [
    {
      syllabus_id: 'syl_cs',
      syllabus_title: 'B.Tech CS',
      node_id: 'top_knapsack',
      node_type: 'subtopic',
      node_title: '0/1 Knapsack Problem',
      breadcrumb: 'Year 1 > Sem 1 > Algorithms > Dynamic Programming',
      priority: 'urgent_deadline',
      priority_rank: 1,
      estimated_minutes: 25,
      allocated_minutes: 25,
      is_scheduled: true,
      allocation_order: 1,
      task_reasons: ['urgent_deadline'],
      due_date: '2026-11-30',
      title: 'Focus on 0/1 Knapsack Problem',
      description: 'Approaching target deadline in 2d',
    },
    {
      syllabus_id: 'syl_math',
      syllabus_title: 'B.Sc Math',
      node_id: 'top_riemann',
      node_type: 'subtopic',
      node_title: 'Riemann Sums',
      breadcrumb: 'Year 1 > Sem 1 > Calculus > Integral Calculus',
      priority: 'sm2_due',
      priority_rank: 2,
      estimated_minutes: 25,
      allocated_minutes: 25,
      is_scheduled: true,
      allocation_order: 2,
      task_reasons: ['sm2_due'],
      next_review_date: '2026-11-26',
      title: 'Focus on Riemann Sums',
      description: 'Spaced-repetition review due (2d overdue)',
    },
    {
      syllabus_id: 'syl_cs',
      syllabus_title: 'B.Tech CS',
      node_id: 'mod_graphs',
      node_type: 'module',
      node_title: 'Graph Algorithms',
      breadcrumb: 'Year 1 > Sem 1 > Algorithms',
      priority: 'low_mock_exam',
      priority_rank: 3,
      estimated_minutes: 25,
      allocated_minutes: 25,
      is_scheduled: true,
      allocation_order: 3,
      task_reasons: ['low_mock_exam'],
      latest_exam_score: 50.0,
      title: 'Focus on Graph Algorithms',
      description: 'Recent mock exam scored 50.0% (target: >=70%)',
    },
    {
      syllabus_id: 'syl_math',
      syllabus_title: 'B.Sc Math',
      node_id: 'top_ftc',
      node_type: 'subtopic',
      node_title: 'Fundamental Theorem of Calculus',
      breadcrumb: 'Year 1 > Sem 1 > Calculus > Integral Calculus',
      priority: 'weak_question',
      priority_rank: 4,
      estimated_minutes: 25,
      allocated_minutes: 0,
      is_scheduled: false,
      allocation_order: null,
      task_reasons: ['weak_question'],
      qualifying_question_count: 2,
      title: 'Focus on Fundamental Theorem of Calculus',
      description: '2 question(s) need practice',
    },
  ],
  per_syllabus_summary: [
    {
      syllabus_id: 'syl_cs',
      syllabus_title: 'B.Tech CS',
      pending_items: 2,
      scheduled_items: 2,
      allocated_minutes: 50,
      urgent_deadline_count: 1,
      due_revision_count: 0,
      low_exam_count: 1,
      weak_question_count: 0,
    },
    {
      syllabus_id: 'syl_math',
      syllabus_title: 'B.Sc Math',
      pending_items: 2,
      scheduled_items: 1,
      allocated_minutes: 25,
      urgent_deadline_count: 0,
      due_revision_count: 1,
      low_exam_count: 0,
      weak_question_count: 1,
    },
  ],
};

const mockSyllabiList = [
  { id: 'syl_cs', title: 'B.Tech CS' },
  { id: 'syl_math', title: 'B.Sc Math' },
];

describe('DailyAgendaPanel Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders single-syllabus agenda items, stats, and budget allocation', async () => {
    vi.mocked(api.fetchDailyStudyAgenda).mockResolvedValue(mockCurrentAgenda);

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
    expect(screen.getAllByText(/P1 Urgent/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/P4 Weak Practice/i).length).toBeGreaterThanOrEqual(1);

    // Click focus session
    const focusButtons = screen.getAllByRole('button', { name: /Focus Session/i });
    expect(focusButtons.length).toBe(2);
    fireEvent.click(focusButtons[0]);
    expect(onStartFocus).toHaveBeenCalledWith(
      'leaf_101',
      'Dynamic Programming Knapsack',
      25,
      'syl_test'
    );

    // Click topic navigate button
    const topicButtons = screen.getAllByRole('button', { name: /Topic/i });
    expect(topicButtons.length).toBe(2);
    fireEvent.click(topicButtons[0]);
    expect(onNavigateToNode).toHaveBeenCalledWith('leaf_101');
  });

  it('changes target budget when pills are clicked', async () => {
    vi.mocked(api.fetchDailyStudyAgenda).mockResolvedValue(mockCurrentAgenda);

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

  it('switches between Single Syllabus and Master Agenda scope when multiple syllabi exist', async () => {
    vi.mocked(api.fetchDailyStudyAgenda).mockResolvedValue(mockCurrentAgenda);
    vi.mocked(api.fetchMasterDailyAgenda).mockResolvedValue(mockMasterAgenda);

    const onStartFocus = vi.fn();
    const onNavigateToCrossSyllabusNode = vi.fn();

    render(
      <DailyAgendaPanel
        syllabusId="syl_cs"
        syllabiList={mockSyllabiList}
        onStartFocus={onStartFocus}
        onNavigateToCrossSyllabusNode={onNavigateToCrossSyllabusNode}
      />
    );

    // Scope toggle buttons must be visible
    const scopeCurrentBtn = screen.getByTestId('agenda-scope-current');
    const scopeMasterBtn = screen.getByTestId('agenda-scope-master');
    expect(scopeCurrentBtn).toBeInTheDocument();
    expect(scopeMasterBtn).toBeInTheDocument();

    // Click Master Scope
    fireEvent.click(scopeMasterBtn);

    await waitFor(() => {
      expect(api.fetchMasterDailyAgenda).toHaveBeenCalledWith(90);
      expect(screen.getByText(/Master Cross-Course Study Agenda/i)).toBeInTheDocument();
    });

    // Check course badges and task items
    expect(screen.getByText('0/1 Knapsack Problem')).toBeInTheDocument();
    expect(screen.getByText('Riemann Sums')).toBeInTheDocument();
    expect(screen.getByText('Recent mock exam scored 50.0% (target: >=70%)')).toBeInTheDocument();

    // Check scheduled vs unscheduled indicators
    expect(screen.getByText(/Block #1 \(25 min\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Unscheduled \(25 min\)/i)).toBeInTheDocument();

    // Check course distribution summary
    expect(screen.getByTestId('master-per-syllabus-summary')).toBeInTheDocument();

    // Test cross-syllabus topic navigation
    const topicButtons = screen.getAllByRole('button', { name: /Topic/i });
    fireEvent.click(topicButtons[1]); // Second item is Math: top_riemann
    expect(onNavigateToCrossSyllabusNode).toHaveBeenCalledWith('syl_math', 'top_riemann');

    // Test cross-syllabus focus session
    const focusButtons = screen.getAllByRole('button', { name: /Focus Session/i });
    fireEvent.click(focusButtons[1]);
    expect(onStartFocus).toHaveBeenCalledWith(
      'top_riemann',
      'Riemann Sums',
      25,
      'syl_math'
    );
  });
});
