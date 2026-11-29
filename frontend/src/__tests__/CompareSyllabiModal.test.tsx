import '../setupTests';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { CompareSyllabiModal } from '../components/CompareSyllabiModal';
import * as api from '../lib/api';
import type {
  SyllabusComparisonResponse,
  SyllabusComparisonAnalysisResponse,
  SyllabusSummary,
} from '../types/syllabus';

vi.mock('../lib/api', () => ({
  compareSyllabi: vi.fn(),
  compareSyllabiAnalysis: vi.fn(),
}));

describe('CompareSyllabiModal Component', () => {
  const mockSyllabi: SyllabusSummary[] = [
    {
      id: 'syl_1',
      title: 'Computer Science & Engineering',
      source_filename: 'cse.pdf',
      created_at: '2026-11-01T00:00:00Z',
      updated_at: '2026-11-01T00:00:00Z',
      leaf_count: 100,
      progress: {
        total_leaves: 100,
        completed_leaves: 60,
        progress_percent: 60.0,
      },
    },
    {
      id: 'syl_2',
      title: 'Information Technology',
      source_filename: 'it.pdf',
      created_at: '2026-11-01T00:00:00Z',
      updated_at: '2026-11-01T00:00:00Z',
      leaf_count: 90,
      progress: {
        total_leaves: 90,
        completed_leaves: 45,
        progress_percent: 50.0,
      },
    },
    {
      id: 'syl_3',
      title: 'Electronics & Communication',
      source_filename: 'ece.pdf',
      created_at: '2026-11-01T00:00:00Z',
      updated_at: '2026-11-01T00:00:00Z',
      leaf_count: 110,
      progress: {
        total_leaves: 110,
        completed_leaves: 33,
        progress_percent: 30.0,
      },
    },
  ];

  const mockComparisonResponse: SyllabusComparisonResponse = {
    syllabi: [
      {
        syllabus_id: 'syl_1',
        title: 'Computer Science & Engineering',
        source_type: 'pdf',
        source_filename: 'cse.pdf',
        year_count: 4,
        semester_count: 8,
        total_subjects: 40,
        enrolled_subjects: 36,
        excluded_electives: 4,
        lab_subjects: 8,
        lab_ratio_percent: 20.0,
        total_modules: 120,
        total_topics: 100,
        completed_topics: 60,
        completion_percent: 60.0,
        total_known_declared_credits: 160.0,
        missing_credit_subject_count: 0,
        target_gpa_subject_count: 36,
      },
      {
        syllabus_id: 'syl_2',
        title: 'Information Technology',
        source_type: 'pdf',
        source_filename: 'it.pdf',
        year_count: 4,
        semester_count: 8,
        total_subjects: 38,
        enrolled_subjects: 35,
        excluded_electives: 3,
        lab_subjects: 6,
        lab_ratio_percent: 15.8,
        total_modules: 110,
        total_topics: 90,
        completed_topics: 45,
        completion_percent: 50.0,
        total_known_declared_credits: 150.0,
        missing_credit_subject_count: 0,
        target_gpa_subject_count: 35,
      },
    ],
    shared_subjects: [
      {
        subject_title_a: 'Data Structures and Algorithms',
        subject_title_b: 'Data Structures and Algorithms',
        syllabus_id_a: 'syl_1',
        syllabus_id_b: 'syl_2',
        subject_id_a: 'subj_cse_dsa',
        subject_id_b: 'subj_it_dsa',
        match_type: 'course_code',
        match_strength: 1.0,
      },
    ],
    compared_at: '2026-11-19T10:00:00Z',
  };

  const mockAnalysisResponse: SyllabusComparisonAnalysisResponse = {
    source_syllabus_id: 'syl_2',
    source_syllabus_title: 'Information Technology',
    target_syllabus_id: 'syl_1',
    target_syllabus_title: 'Computer Science & Engineering',
    overall_overlap_percent: 66.7,
    syllabus_equivalence_credits: 4.0,
    completed_transfer_credits: 4.0,
    estimated_transfer_credits: 4.0,
    total_target_credits: 120.0,
    eligible_target_subject_count: 2,
    eligible_source_subject_count: 2,
    matched_subject_count: 1,
    matched_module_count: 1,
    matched_target_leaf_count: 2,
    total_target_leaf_count: 3,
    subject_alignments: [
      {
        target_subject_id: 'subj_it_dsa',
        target_subject_title: 'Data Structures and Algorithms',
        source_subject_id: 'subj_cse_dsa',
        source_subject_title: 'Data Structures and Algorithms',
        similarity_percent: 100.0,
        matched_leaves_count: 2,
        total_target_leaves: 2,
        matched_modules_count: 1,
        total_target_modules: 1,
        target_credits: 4.0,
        source_completion_percent: 100.0,
        transfer_status: 'full_match',
      },
      {
        target_subject_id: 'subj_it_net',
        target_subject_title: 'Computer Networks',
        source_subject_id: null,
        source_subject_title: null,
        similarity_percent: 0.0,
        matched_leaves_count: 0,
        total_target_leaves: 1,
        matched_modules_count: 0,
        total_target_modules: 1,
        target_credits: 4.0,
        source_completion_percent: 0.0,
        transfer_status: 'missing_gap',
      },
    ],
    module_alignments: [
      {
        target_subject_id: 'subj_it_dsa',
        target_module_id: 'mod_trees',
        target_module_title: 'Trees & Graphs',
        source_module_id: 'mod_cse_trees',
        source_module_title: 'Trees & Graphs',
        similarity_percent: 100.0,
        matched_leaves_count: 2,
        total_target_leaves: 2,
        module_status: 'full_match',
      },
    ],
    curriculum_gaps: [
      {
        gap_id: 'gap_1',
        gap_type: 'missing_subject',
        gap_severity: 'high',
        target_subject_id: 'subj_it_net',
        target_subject_title: 'Computer Networks',
        target_module_id: 'mod_tcp',
        target_module_title: 'TCP/IP Architecture',
        missing_leaf_ids: ['leaf_tcp'],
        missing_leaf_titles: ['TCP/IP Protocol Suite'],
        incomplete_leaf_ids: [],
        incomplete_leaf_titles: [],
        target_coverage_percent: 0.0,
        recommended_order: 1,
        prerequisite_gap: true,
        explanation: 'Entire course is missing from source syllabus. Enroll in Computer Networks to fulfill prerequisite.',
      },
    ],
    algorithm_version: '1.0.0-deterministic',
    similarity_thresholds: { subject: 0.6, module: 0.5, leaf: 0.5 },
    transfer_estimation_disclaimer:
      'Transfer credit estimates are advisory only. Official transfer equivalencies are determined solely by the receiving academic institution.',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.compareSyllabi).mockResolvedValue(mockComparisonResponse);
    vi.mocked(api.compareSyllabiAnalysis).mockResolvedValue(mockAnalysisResponse);
  });

  it('renders modal with mode tabs and default Transfer Credit & Gap Analyzer view', () => {
    render(
      <CompareSyllabiModal
        isOpen={true}
        onClose={vi.fn()}
        syllabiList={mockSyllabi}
        activeSyllabusId="syl_1"
      />
    );

    expect(screen.getByText('Curriculum Comparison & Transfer Credit Analyzer')).toBeInTheDocument();
    expect(screen.getByTestId('tab-transfer-analyzer')).toBeInTheDocument();
    expect(screen.getByTestId('tab-multi-overview')).toBeInTheDocument();
  });

  it('loads directional analysis when source and target are selected in Transfer Analyzer mode', async () => {
    render(
      <CompareSyllabiModal
        isOpen={true}
        onClose={vi.fn()}
        syllabiList={mockSyllabi}
        activeSyllabusId="syl_1"
      />
    );

    await waitFor(() => {
      expect(api.compareSyllabiAnalysis).toHaveBeenCalledWith('syl_2', 'syl_1');
    });

    // Verify KPI metric cards render correctly
    expect(await screen.findByText('66.7%')).toBeInTheDocument(); // Target Overlap
    expect(screen.getByText('Carryover Credits')).toBeInTheDocument();
    expect(screen.getByText('Planning Disclaimer:')).toBeInTheDocument();
  });

  it('swaps source and target syllabi when swap button is clicked', async () => {
    render(
      <CompareSyllabiModal
        isOpen={true}
        onClose={vi.fn()}
        syllabiList={mockSyllabi}
        activeSyllabusId="syl_1"
      />
    );

    await screen.findByText('66.7%');
    const swapBtn = screen.getByTestId('swap-syllabi-btn');
    fireEvent.click(swapBtn);

    await waitFor(() => {
      expect(api.compareSyllabiAnalysis).toHaveBeenCalledWith('syl_1', 'syl_2');
    });
  });

  it('displays warning when identical source and target are chosen', async () => {
    render(
      <CompareSyllabiModal
        isOpen={true}
        onClose={vi.fn()}
        syllabiList={mockSyllabi}
        activeSyllabusId="syl_1"
      />
    );

    await screen.findByText('66.7%');
    const targetSelect = screen.getByTestId('target-syllabus-select');
    fireEvent.change(targetSelect, { target: { value: 'syl_2' } });

    expect(
      await screen.findByText('Source and Target syllabi must be different.')
    ).toBeInTheDocument();
  });

  it('switches to Curriculum Gaps sub-tab and filters gaps', async () => {
    render(
      <CompareSyllabiModal
        isOpen={true}
        onClose={vi.fn()}
        syllabiList={mockSyllabi}
        activeSyllabusId="syl_1"
      />
    );

    await screen.findByText('66.7%');

    // Click Curriculum Gaps tab
    const gapsTabBtn = screen.getByTestId('subtab-curriculum-gaps');
    fireEvent.click(gapsTabBtn);

    expect(await screen.findByText(/Computer Networks › TCP\/IP Architecture/)).toBeInTheDocument();
    expect(
      screen.getByText('Entire course is missing from source syllabus. Enroll in Computer Networks to fulfill prerequisite.')
    ).toBeInTheDocument();
    expect(screen.getByText('TCP/IP Protocol Suite')).toBeInTheDocument();
  });

  it('handles "Switch to Target & Jump to Module" button click', async () => {
    const onSelectSyllabus = vi.fn();
    const onNavigateToNode = vi.fn();
    const onClose = vi.fn();

    render(
      <CompareSyllabiModal
        isOpen={true}
        onClose={onClose}
        syllabiList={mockSyllabi}
        activeSyllabusId="syl_1"
        onSelectSyllabus={onSelectSyllabus}
        onNavigateToNode={onNavigateToNode}
      />
    );

    await screen.findByText('66.7%');

    // Switch to Gaps tab
    fireEvent.click(screen.getByTestId('subtab-curriculum-gaps'));

    const jumpBtn = await screen.findByTestId('jump-to-gap-btn');
    fireEvent.click(jumpBtn);

    expect(onSelectSyllabus).toHaveBeenCalledWith('syl_1');
    expect(onNavigateToNode).toHaveBeenCalledWith('mod_tcp');
    expect(onClose).toHaveBeenCalled();
  });

  it('expands module breakdown inside Alignment Matrix', async () => {
    render(
      <CompareSyllabiModal
        isOpen={true}
        onClose={vi.fn()}
        syllabiList={mockSyllabi}
        activeSyllabusId="syl_1"
      />
    );

    await screen.findByText('66.7%');

    // Click first "Expand modules" button
    const expandButtons = screen.getAllByRole('button', { name: /Expand modules/i });
    fireEvent.click(expandButtons[0]);

    expect(await screen.findByText('Trees & Graphs')).toBeInTheDocument();
  });

  it('switches to Multi-Syllabus Overview mode and runs compareSyllabi', async () => {
    render(
      <CompareSyllabiModal
        isOpen={true}
        onClose={vi.fn()}
        syllabiList={mockSyllabi}
        activeSyllabusId="syl_1"
      />
    );

    const overviewTab = screen.getByTestId('tab-multi-overview');
    fireEvent.click(overviewTab);

    await waitFor(() => {
      expect(api.compareSyllabi).toHaveBeenCalled();
    });
    expect(await screen.findByText('Total Progress')).toBeInTheDocument();
    expect(screen.getByText(/Common Curriculum Courses/)).toBeInTheDocument();
  });

  it('calls onClose when close button is clicked', () => {
    const handleClose = vi.fn();

    render(
      <CompareSyllabiModal
        isOpen={true}
        onClose={handleClose}
        syllabiList={mockSyllabi}
        activeSyllabusId="syl_1"
      />
    );

    const closeBtn = screen.getByRole('button', { name: /Close comparison/i });
    fireEvent.click(closeBtn);
    expect(handleClose).toHaveBeenCalledTimes(1);
  });
});
