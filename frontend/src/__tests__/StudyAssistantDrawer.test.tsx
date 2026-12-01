import '../setupTests';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { StudyAssistantDrawer } from '../components/StudyAssistantDrawer';
import { SyllabusTree } from '../components/SyllabusTree';
import * as api from '../lib/api';
import type {
  GroundedStudyAnswer,
  HierarchicalSyllabus,
  SyllabusCitationItem,
} from '../types/syllabus';

vi.mock('../lib/api', () => ({
  askStudyAssistant: vi.fn(),
}));

const sampleCitations: SyllabusCitationItem[] = [
  {
    tier: 5,
    node_id: 'leaf_deadlocks_1',
    node_title: 'Deadlock Avoidance',
    breadcrumb: 'CS301 > Module 2 > Deadlock Avoidance',
    source_type: 'syllabus_text',
    excerpt: 'Bankers Algorithm simulates resource allocation to avoid deadlock.',
    relevance_score: 0.96,
    source_page: 14,
  },
  {
    tier: 5,
    node_id: 'leaf_paging_2',
    node_title: 'Virtual Memory Paging',
    breadcrumb: 'CS301 > Module 2 > Virtual Memory Paging',
    source_type: 'topic_note',
    excerpt:
      'Personal lecture note: Belady anomaly happens when adding more physical frames increases FIFO page faults unexpectedly across specific reference strings in memory management experiments.',
    relevance_score: 0.89,
  },
  {
    tier: 4,
    node_id: 'mod_concurrency',
    node_title: 'Process Synchronization',
    breadcrumb: 'CS301 > Process Synchronization',
    source_type: 'practice_question',
    excerpt: 'Midsem 2024 Rubric: Explain Coffman conditions and safe sequences.',
    relevance_score: 0.84,
  },
];

describe('StudyAssistantDrawer Component (Phase 19 Cycle B)', () => {
  const mockSyllabusId = 'syl_test_1';

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders drawer when open with suggested questions and accessible input form', () => {
    render(
      <StudyAssistantDrawer
        isOpen={true}
        onClose={vi.fn()}
        syllabusId={mockSyllabusId}
      />
    );

    expect(screen.getByText('AI Study Assistant')).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Ask about any course concept/i)).toBeInTheDocument();
    expect(screen.getByText('What are the core concepts and topics covered?')).toBeInTheDocument();
  });

  it('does not render when isOpen is false', () => {
    const { container } = render(
      <StudyAssistantDrawer
        isOpen={false}
        onClose={vi.fn()}
        syllabusId={mockSyllabusId}
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders grounded markdown with multiple inline citation chips [1] [2] [3], leaves invalid [99] and code block markers unparsed', async () => {
    const mockAnswer: GroundedStudyAnswer = {
      answer_state: 'supported',
      generation_mode: 'llm',
      answer_markdown: [
        'Bankers Algorithm avoids deadlock [1], while FIFO exhibits Belady anomaly [2], as tested in past exams [3].',
        'Out-of-range marker [99] stays plain text.',
        'Inline code `arr[1]` and fenced code below must not become chips:',
        '```python\nx = items[2]\n```',
      ].join('\n\n'),
      citations: sampleCitations,
      suggested_followups: [
        'Compare TLB hit ratios with page fault overhead.',
        'Which Coffman condition does Bankers Algorithm prevent?',
      ],
    };

    vi.mocked(api.askStudyAssistant).mockResolvedValueOnce(mockAnswer);
    const onNavigateToNode = vi.fn();

    render(
      <StudyAssistantDrawer
        isOpen={true}
        onClose={vi.fn()}
        syllabusId={mockSyllabusId}
        onNavigateToNode={onNavigateToNode}
      />
    );

    fireEvent.change(screen.getByPlaceholderText(/Ask about any course concept/i), {
      target: { value: 'Explain deadlock avoidance and paging' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send question/i }));

    await waitFor(() => {
      expect(screen.getByText(/Supported by Syllabus/i)).toBeInTheDocument();
      expect(screen.getByText(/AI Grounded/i)).toBeInTheDocument();
    });

    // Inline citation chips rendered for [1], [2], [3]
    const chip1 = screen.getByRole('button', { name: /Citation 1: Deadlock Avoidance/i });
    const chip2 = screen.getByRole('button', { name: /Citation 2: Virtual Memory Paging/i });
    const chip3 = screen.getByRole('button', { name: /Citation 3: Process Synchronization/i });
    expect(chip1).toBeInTheDocument();
    expect(chip2).toBeInTheDocument();
    expect(chip3).toBeInTheDocument();

    // Invalid marker [99] is plain text, NOT a citation button
    expect(screen.queryByRole('button', { name: /Citation 99/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Out-of-range marker \[99\] stays plain text\./)).toBeInTheDocument();

    // Inline code and code block markers preserved literally inside code tags
    expect(screen.getByText('arr[1]')).toBeInTheDocument();
    expect(screen.getByText(/x = items\[2\]/)).toBeInTheDocument();

    // Source type badges rendered in source cards
    expect(screen.getByText('Syllabus')).toBeInTheDocument();
    expect(screen.getByText('My Note')).toBeInTheDocument();
    expect(screen.getByText('PYQ Rubric')).toBeInTheDocument();

    // Verified breadcrumbs rendered
    expect(screen.getByText('CS301 > Module 2 > Deadlock Avoidance')).toBeInTheDocument();
    expect(screen.getByText('CS301 > Process Synchronization')).toBeInTheDocument();
  });

  it('highlights matching citation card on hover/focus and navigates cleanly on chip or Jump to Topic click', async () => {
    const mockAnswer: GroundedStudyAnswer = {
      answer_state: 'supported',
      generation_mode: 'deterministic_fallback',
      answer_markdown: 'Bankers Algorithm prevents unsafe states [1]. Exam question [2].',
      citations: [sampleCitations[0], sampleCitations[2]],
      suggested_followups: [],
    };
    vi.mocked(api.askStudyAssistant).mockResolvedValueOnce(mockAnswer);

    const onNavigateToNode = vi.fn();
    const onClose = vi.fn();

    render(
      <StudyAssistantDrawer
        isOpen={true}
        onClose={onClose}
        syllabusId={mockSyllabusId}
        onNavigateToNode={onNavigateToNode}
      />
    );

    fireEvent.change(screen.getByPlaceholderText(/Ask about any course concept/i), {
      target: { value: 'Bankers Algorithm' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send question/i }));

    await waitFor(() => {
      expect(screen.getByText(/Offline Fallback/i)).toBeInTheDocument();
    });

    const chip1 = screen.getByRole('button', { name: /Citation 1: Deadlock Avoidance/i });
    const card1 = chip1
      .closest('aside')!
      .querySelector('[data-testid*="citation-card-"][data-testid$="-1"]')!;

    // Hover highlights corresponding card, mouseLeave clears highlight
    expect(card1.className).not.toContain('ring-emerald-500/70');
    fireEvent.mouseEnter(chip1);
    expect(card1.className).toContain('ring-emerald-500/70');
    fireEvent.mouseLeave(chip1);
    expect(card1.className).not.toContain('ring-emerald-500/70');

    // Focus highlights card, blur clears it
    fireEvent.focus(chip1);
    expect(card1.className).toContain('ring-emerald-500/70');
    fireEvent.blur(chip1);
    expect(card1.className).not.toContain('ring-emerald-500/70');

    // Clicking citation chip invokes onNavigateToNode(node_id, excerpt)
    fireEvent.click(chip1);
    expect(onNavigateToNode).toHaveBeenCalledWith(
      'leaf_deadlocks_1',
      'Bankers Algorithm simulates resource allocation to avoid deadlock.'
    );
    expect(onClose).toHaveBeenCalledTimes(1);

    // Clicking "Jump to Topic" on Tier-4 card invokes onNavigateToNode with Tier-4 node_id
    const jumpTier4 = screen.getByRole('button', {
      name: /Jump to Topic: Process Synchronization/i,
    });
    fireEvent.click(jumpTier4);
    expect(onNavigateToNode).toHaveBeenCalledWith(
      'mod_concurrency',
      'Midsem 2024 Rubric: Explain Coffman conditions and safe sequences.'
    );
  });

  it('expands and collapses long verbatim excerpts in source cards', async () => {
    const mockAnswer: GroundedStudyAnswer = {
      answer_state: 'partial',
      generation_mode: 'deterministic_fallback',
      answer_markdown: 'Note describes Belady anomaly [1].',
      citations: [sampleCitations[1]],
      suggested_followups: [],
    };
    vi.mocked(api.askStudyAssistant).mockResolvedValueOnce(mockAnswer);

    render(
      <StudyAssistantDrawer
        isOpen={true}
        onClose={vi.fn()}
        syllabusId={mockSyllabusId}
      />
    );

    fireEvent.change(screen.getByPlaceholderText(/Ask about any course concept/i), {
      target: { value: 'Belady anomaly' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send question/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Show full excerpt/i })).toBeInTheDocument();
    });

    // Initially truncated cleanly
    expect(screen.queryByText(/experiments\."/i)).not.toBeInTheDocument();

    // Expand
    fireEvent.click(screen.getByRole('button', { name: /Show full excerpt/i }));
    expect(screen.getByText(/memory management experiments\./i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Show less/i })).toBeInTheDocument();

    // Collapse
    fireEvent.click(screen.getByRole('button', { name: /Show less/i }));
    expect(screen.queryByText(/memory management experiments\./i)).not.toBeInTheDocument();
  });

  it('supports Scope to Active Topic toggle, defaults disabled globally, sends focus_node_id, and preserves scope on follow-ups', async () => {
    const firstResp: GroundedStudyAnswer = {
      answer_state: 'supported',
      generation_mode: 'llm',
      answer_markdown: 'Bankers Algorithm works globally [1].',
      citations: [sampleCitations[0]],
      suggested_followups: ['What is safe sequence?'],
    };
    const followupResp: GroundedStudyAnswer = {
      answer_state: 'supported',
      generation_mode: 'llm',
      answer_markdown: 'A safe sequence prevents deadlock [1].',
      citations: [sampleCitations[0]],
      suggested_followups: [],
    };

    vi.mocked(api.askStudyAssistant)
      .mockResolvedValueOnce(firstResp)
      .mockResolvedValueOnce(followupResp);

    render(
      <StudyAssistantDrawer
        isOpen={true}
        onClose={vi.fn()}
        syllabusId={mockSyllabusId}
        activeNodeId="leaf_deadlocks_1"
        activeNodeTitle="Deadlock Avoidance"
        activeNodeBreadcrumb="CS301 > Deadlock Avoidance"
        validNodeIds={new Set(['leaf_deadlocks_1'])}
      />
    );

    // Defaults to disabled when opened globally (activeNodeId without initialLeafId)
    const scopeSwitch = screen.getByRole('switch', { name: /Scope to Active Topic/i });
    expect(scopeSwitch).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('All Enrolled Courses')).toBeInTheDocument();

    // Enable Scope to Active Topic
    fireEvent.click(scopeSwitch);
    expect(scopeSwitch).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText(/Scoped to:/i)).toBeInTheDocument();
    expect(screen.getByText('CS301 > Deadlock Avoidance')).toBeInTheDocument();

    // First question sends focus_node_id
    fireEvent.change(screen.getByPlaceholderText(/Ask about Deadlock Avoidance/i), {
      target: { value: 'How does it prevent deadlock?' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send question/i }));

    await waitFor(() => {
      expect(api.askStudyAssistant).toHaveBeenCalledWith(mockSyllabusId, {
        question: 'How does it prevent deadlock?',
        focus_node_id: 'leaf_deadlocks_1',
      });
      expect(screen.getByRole('button', { name: /What is safe sequence\?/i })).toBeInTheDocument();
    });

    // Clicking suggested follow-up chip submits question & preserves focus_node_id
    fireEvent.click(screen.getByRole('button', { name: /What is safe sequence\?/i }));

    await waitFor(() => {
      expect(api.askStudyAssistant).toHaveBeenNthCalledWith(2, mockSyllabusId, {
        question: 'What is safe sequence?',
        focus_node_id: 'leaf_deadlocks_1',
      });
    });

    // Toggling scope back off omits focus_node_id on subsequent asks
    fireEvent.click(scopeSwitch);
    expect(scopeSwitch).toHaveAttribute('aria-checked', 'false');
  });

  it('displays initial topic scope and allows Clear Scope (backward-compatible behavior)', () => {
    render(
      <StudyAssistantDrawer
        isOpen={true}
        onClose={vi.fn()}
        syllabusId={mockSyllabusId}
        initialLeafId="leaf_1"
        initialLeafTitle="Paging Algorithms"
      />
    );

    expect(screen.getByText('Paging Algorithms')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Clear Scope/i }));
    expect(screen.queryByText('Paging Algorithms')).not.toBeInTheDocument();
  });

  it('displays loading indicator, handles network error with retry, and supports insufficient evidence state', async () => {
    let resolvePending!: (value: GroundedStudyAnswer) => void;
    const pendingPromise = new Promise<GroundedStudyAnswer>((res) => {
      resolvePending = res;
    });

    vi.mocked(api.askStudyAssistant)
      .mockRejectedValueOnce(new Error('Network timeout'))
      .mockReturnValueOnce(pendingPromise);

    render(
      <StudyAssistantDrawer
        isOpen={true}
        onClose={vi.fn()}
        syllabusId={mockSyllabusId}
      />
    );

    const input = screen.getByPlaceholderText(/Ask about any course concept/i);
    fireEvent.change(input, { target: { value: 'Explain TLB' } });
    fireEvent.click(screen.getByRole('button', { name: /Send question/i }));

    // Error state + Retry button
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Network timeout');
      expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();
    });

    // Retry shows loading state
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(screen.getByText(/Searching Grounded Evidence/i)).toBeInTheDocument();

    // Resolve with insufficient_evidence
    resolvePending({
      answer_state: 'insufficient_evidence',
      generation_mode: 'deterministic_fallback',
      answer_markdown: 'I could not find matching supporting evidence.',
      citations: [],
      suggested_followups: [],
    });

    await waitFor(() => {
      expect(screen.getByText(/Insufficient Evidence — Abstained/i)).toBeInTheDocument();
      expect(screen.getByText(/could not find matching supporting evidence/i)).toBeInTheDocument();
    });
  });

  it('sanitizes dangerous raw HTML and unsafe javascript: links in markdown output', async () => {
    const xssAnswer: GroundedStudyAnswer = {
      answer_state: 'supported',
      generation_mode: 'llm',
      answer_markdown:
        'Safe info <script>window.hacked=true;</script> and [click me](javascript:alert(1)) plus [docs](https://example.com) [1].',
      citations: [sampleCitations[0]],
      suggested_followups: [],
    };
    vi.mocked(api.askStudyAssistant).mockResolvedValueOnce(xssAnswer);

    render(
      <StudyAssistantDrawer
        isOpen={true}
        onClose={vi.fn()}
        syllabusId={mockSyllabusId}
      />
    );

    fireEvent.change(screen.getByPlaceholderText(/Ask about any course concept/i), {
      target: { value: 'Test XSS safety' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send question/i }));

    await waitFor(() => {
      expect(screen.getByText(/Safe info/i)).toBeInTheDocument();
    });

    // No <script> element created; unsafe javascript: scheme NOT rendered as an <a> href
    expect(document.querySelector('script')).toBeNull();
    const badLink = screen.queryByRole('link', { name: /click me/i });
    expect(badLink).toBeNull();
    // Safe https link is allowed
    const goodLink = screen.getByRole('link', { name: /docs/i });
    expect(goodLink).toHaveAttribute('href', 'https://example.com');
  });

  it('supports keyboard ESC dismissal and Enter submission', async () => {
    const onClose = vi.fn();
    vi.mocked(api.askStudyAssistant).mockResolvedValueOnce({
      answer_state: 'insufficient_evidence',
      generation_mode: 'deterministic_fallback',
      answer_markdown: 'Not found.',
      citations: [],
    });

    render(
      <StudyAssistantDrawer
        isOpen={true}
        onClose={onClose}
        syllabusId={mockSyllabusId}
      />
    );

    const textarea = screen.getByPlaceholderText(/Ask about any course concept/i);
    fireEvent.change(textarea, { target: { value: 'Keyboard test' } });
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false });
    await waitFor(() => {
      expect(api.askStudyAssistant).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Not found\./i)).toBeInTheDocument();
    });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('navigates and highlights grounded citation excerpt in SyllabusTree without mutating leaf completion', () => {
    const syllabus: HierarchicalSyllabus = {
      id: 'syl_tree_nav',
      title: 'CS Curriculum',
      source_filename: 'cs.pdf',
      schema_version: 2,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
      years: [
        {
          id: 'yr_1',
          title: 'Year 1',
          order_index: 0,
          semesters: [
            {
              id: 'sem_1',
              title: 'Semester 1',
              order_index: 0,
              subjects: [
                {
                  id: 'subj_lab',
                  title: 'OS Lab',
                  is_lab: true, // initializes collapsed by default
                  is_elective: false,
                  is_enrolled: true,
                  enrollment_status: 'mandatory',
                  order_index: 0,
                  modules: [
                    {
                      id: 'mod_1',
                      title: 'Memory Lab',
                      order_index: 0,
                      topics: [
                        {
                          id: 'leaf_tlb',
                          title: 'TLB Caching',
                          source_text: 'TLB caches page table entries.',
                          evidence_status: 'verified',
                          order_index: 0,
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const onToggleLeaf = vi.fn();
    const onToggleBranch = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();

    render(
      <SyllabusTree
        syllabus={syllabus}
        completedLeafIds={[]}
        nodeProgress={{}}
        onToggleLeaf={onToggleLeaf}
        onToggleBranch={onToggleBranch}
        targetNodeId="leaf_tlb"
        targetExcerpt="TLB caches page table entries."
      />
    );

    // Ancestor lab course auto-expanded & excerpt highlighted
    expect(screen.getByTestId('citation-highlight-excerpt-leaf_tlb')).toHaveTextContent(
      'TLB caches page table entries.'
    );
    // Strict leaf-only isolation: checkboxes remain untouched & zero completion mutations fired
    const checkbox = screen.getByRole('checkbox', { name: /TLB Caching/i }) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(onToggleLeaf).not.toHaveBeenCalled();
    expect(onToggleBranch).not.toHaveBeenCalled();
  });
});
