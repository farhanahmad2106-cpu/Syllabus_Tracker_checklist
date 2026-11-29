import '../setupTests';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { SharedSyllabusView } from '../components/SharedSyllabusView';
import { ShareProgressModal } from '../components/ShareProgressModal';
import App from '../App';
import * as api from '../lib/api';
import type { SharedSyllabusSnapshot, ShareLinkStatusResponse, ShareLinkResponse } from '../types/syllabus';

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api');
  return {
    ...actual,
    fetchSharedSyllabus: vi.fn(),
    getShareLinkStatus: vi.fn(),
    generateShareLink: vi.fn(),
    revokeShareLink: vi.fn(),
    resolveApiBaseUrl: vi.fn(() => '/api'),
  };
});

const mockSnapshot: SharedSyllabusSnapshot = {
  title: 'Distributed Systems & Cloud Computing',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
  analytics: {
    overall_percentage: 50.0,
    completed_leaves: 2,
    total_leaves: 4,
    total_focus_minutes: 120,
    current_streak_days: 5,
  },
  years: [
    {
      id: 'yr_1',
      title: 'Year 1',
      year_number: 1,
      completed_leaves: 2,
      total_leaves: 4,
      progress_percent: 50.0,
      order_index: 0,
      semesters: [
        {
          id: 'sem_1',
          title: 'Semester 1',
          semester_number: 1,
          completed_leaves: 2,
          total_leaves: 4,
          progress_percent: 50.0,
          order_index: 0,
          subjects: [
            {
              id: 'subj_1',
              code: 'CS401',
              title: 'Consensus Protocols',
              credits: 4.0,
              is_lab: false,
              is_elective: false,
              is_enrolled: true,
              completed_leaves: 2,
              total_leaves: 4,
              progress_percent: 50.0,
              order_index: 0,
              modules: [
                {
                  id: 'mod_1',
                  module_number: '1',
                  title: 'Raft Consensus',
                  completed_leaves: 1,
                  total_leaves: 2,
                  progress_percent: 50.0,
                  order_index: 0,
                  topics: [
                    {
                      id: 'top_1',
                      title: 'Leader Election & Heartbeats',
                      completed: true,
                      order_index: 0,
                    },
                    {
                      id: 'top_2',
                      title: 'Log Replication & Safety',
                      completed: false,
                      order_index: 1,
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
  resources: [
    {
      id: 1,
      node_id: 'mod_1',
      node_type: 'module',
      title: 'Official Raft Paper',
      url: 'https://raft.github.io/raft.pdf',
      resource_type: 'documentation',
    },
  ],
};

describe('SharedSyllabusView Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders loading state initially, then displays read-only syllabus hierarchy and metrics', async () => {
    vi.mocked(api.fetchSharedSyllabus).mockResolvedValueOnce(mockSnapshot);

    render(<SharedSyllabusView token="valid_share_token_123" />);

    expect(screen.getByText(/Loading Shared Progress/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Distributed Systems & Cloud Computing')).toBeInTheDocument();
    });

    // Verification of read-only badge
    expect(screen.getByText(/Read-Only Shared Progress Snapshot/i)).toBeInTheDocument();

    // Analytics cards
    expect(screen.getAllByText('50%').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('/ 4')).toBeInTheDocument();
    expect(screen.getByText('2h')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();

    // Canonical Hierarchy
    expect(screen.getByText('Year 1')).toBeInTheDocument();
    expect(screen.getByText('Semester 1')).toBeInTheDocument();
    expect(screen.getByText(/CS401: Consensus Protocols/i)).toBeInTheDocument();
    expect(screen.getByText(/Unit 1: Raft Consensus/i)).toBeInTheDocument();
    expect(screen.getByText('Leader Election & Heartbeats')).toBeInTheDocument();
    expect(screen.getByText('Log Replication & Safety')).toBeInTheDocument();

    // Read-only indicator checks
    expect(screen.getByLabelText('Completed')).toBeInTheDocument();
    expect(screen.getByLabelText('Pending')).toBeInTheDocument();

    // Strict invariant: NO mutation checkboxes or controls
    const checkboxes = screen.queryAllByRole('checkbox');
    expect(checkboxes).toHaveLength(0);

    // Curated resources
    expect(screen.getAllByText('Official Raft Paper').length).toBeGreaterThanOrEqual(1);
  });

  it('handles 404 invalid or revoked share token with a friendly error state and Open Full App button', async () => {
    const error404 = new Error('Not found');
    (error404 as any).status = 404;
    vi.mocked(api.fetchSharedSyllabus).mockRejectedValueOnce(error404);

    const mockOpenApp = vi.fn();
    render(<SharedSyllabusView token="revoked_token_xyz" onOpenFullApp={mockOpenApp} />);

    await waitFor(() => {
      expect(screen.getByText(/This shared progress link is no longer available/i)).toBeInTheDocument();
    });

    const openAppBtn = screen.getByRole('button', { name: /Open Full App/i });
    expect(openAppBtn).toBeInTheDocument();
    fireEvent.click(openAppBtn);
    expect(mockOpenApp).toHaveBeenCalledTimes(1);
  });

  it('handles network failure with retry capability', async () => {
    const netErr = new Error('Network timeout');
    vi.mocked(api.fetchSharedSyllabus)
      .mockRejectedValueOnce(netErr)
      .mockResolvedValueOnce(mockSnapshot);

    render(<SharedSyllabusView token="valid_token_retry" />);

    await waitFor(() => {
      expect(screen.getByText(/Unable to load shared syllabus/i)).toBeInTheDocument();
    });

    const retryBtn = screen.getByRole('button', { name: /Retry/i });
    expect(retryBtn).toBeInTheDocument();

    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText('Distributed Systems & Cloud Computing')).toBeInTheDocument();
    });
    expect(api.fetchSharedSyllabus).toHaveBeenCalledTimes(2);
  });

  it('supports expand and collapse all branches', async () => {
    vi.mocked(api.fetchSharedSyllabus).mockResolvedValueOnce(mockSnapshot);

    render(<SharedSyllabusView token="valid_share_token_123" />);

    await waitFor(() => {
      expect(screen.getByText('Distributed Systems & Cloud Computing')).toBeInTheDocument();
    });

    expect(screen.getByText('Leader Election & Heartbeats')).toBeInTheDocument();

    const collapseAllBtn = screen.getByRole('button', { name: /Collapse All/i });
    fireEvent.click(collapseAllBtn);

    // After collapsing all, lower levels are hidden
    expect(screen.queryByText('Leader Election & Heartbeats')).not.toBeInTheDocument();

    const expandAllBtn = screen.getByRole('button', { name: /Expand All/i });
    fireEvent.click(expandAllBtn);

    expect(screen.getByText('Leader Election & Heartbeats')).toBeInTheDocument();
  });
});

describe('ShareProgressModal Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads active share link status when opened', async () => {
    const statusActive: ShareLinkStatusResponse = {
      share_enabled: true,
      include_resources: false,
      created_at: '2026-01-01T00:00:00Z',
    };
    vi.mocked(api.getShareLinkStatus).mockResolvedValueOnce(statusActive);

    render(
      <ShareProgressModal
        syllabusId="syl_123"
        syllabusTitle="Distributed Systems"
        isOpen={true}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/Active Share Link Exists/i)).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: /Rotate Link/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Revoke Link/i })).toBeInTheDocument();
  });

  it('generates a new share link and allows copying to clipboard', async () => {
    const statusInactive: ShareLinkStatusResponse = {
      share_enabled: false,
      include_resources: false,
      created_at: null,
    };
    const genResponse: ShareLinkResponse = {
      share_url: 'http://localhost:5173/?share=generated_bearer_token_123',
      token: 'generated_bearer_token_123',
      include_resources: false,
      created_at: '2026-01-01T00:00:00Z',
    };

    vi.mocked(api.getShareLinkStatus).mockResolvedValueOnce(statusInactive);
    vi.mocked(api.generateShareLink).mockResolvedValueOnce(genResponse);

    // Mock clipboard API
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: {
        writeText: writeTextMock,
      },
    });

    render(
      <ShareProgressModal
        syllabusId="syl_123"
        syllabusTitle="Distributed Systems"
        isOpen={true}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Generate Share Link/i })).toBeInTheDocument();
    });

    const genBtn = screen.getByRole('button', { name: /Generate Share Link/i });
    fireEvent.click(genBtn);

    await waitFor(() => {
      expect(screen.getByDisplayValue('http://localhost:5173/?share=generated_bearer_token_123')).toBeInTheDocument();
    });

    const copyBtn = screen.getByRole('button', { name: /Copy/i });
    fireEvent.click(copyBtn);

    expect(writeTextMock).toHaveBeenCalledWith('http://localhost:5173/?share=generated_bearer_token_123');
  });

  it('handles link rotation with warning confirmation', async () => {
    const statusActive: ShareLinkStatusResponse = {
      share_enabled: true,
      include_resources: false,
      created_at: '2026-01-01T00:00:00Z',
    };
    const rotatedResponse: ShareLinkResponse = {
      share_url: 'http://localhost:5173/?share=rotated_bearer_token_456',
      token: 'rotated_bearer_token_456',
      include_resources: false,
      created_at: '2026-01-02T00:00:00Z',
    };

    vi.mocked(api.getShareLinkStatus).mockResolvedValueOnce(statusActive);
    vi.mocked(api.generateShareLink).mockResolvedValueOnce(rotatedResponse);

    render(
      <ShareProgressModal
        syllabusId="syl_123"
        syllabusTitle="Distributed Systems"
        isOpen={true}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Rotate Link/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Rotate Link/i }));

    expect(screen.getByText(/Rotate Share Link\?/i)).toBeInTheDocument();

    const confirmRotateBtn = screen.getByRole('button', { name: /Yes, Rotate Token/i });
    fireEvent.click(confirmRotateBtn);

    await waitFor(() => {
      expect(screen.getByDisplayValue('http://localhost:5173/?share=rotated_bearer_token_456')).toBeInTheDocument();
    });
    expect(api.generateShareLink).toHaveBeenCalledWith('syl_123', false);
  });

  it('handles link revocation with confirmation and state clearing', async () => {
    const statusActive: ShareLinkStatusResponse = {
      share_enabled: true,
      include_resources: false,
      created_at: '2026-01-01T00:00:00Z',
    };

    vi.mocked(api.getShareLinkStatus).mockResolvedValueOnce(statusActive);
    vi.mocked(api.revokeShareLink).mockResolvedValueOnce(undefined);

    render(
      <ShareProgressModal
        syllabusId="syl_123"
        syllabusTitle="Distributed Systems"
        isOpen={true}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Revoke Link/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Revoke Link/i }));

    expect(screen.getByText(/Revoke Share Link\?/i)).toBeInTheDocument();

    const confirmRevokeBtn = screen.getByRole('button', { name: /Yes, Revoke Public Access/i });
    fireEvent.click(confirmRevokeBtn);

    await waitFor(() => {
      expect(api.revokeShareLink).toHaveBeenCalledWith('syl_123');
      expect(screen.getByRole('button', { name: /Generate Share Link/i })).toBeInTheDocument();
    });
  });
});

describe('App SPA Share Parameter Detection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders SharedSyllabusView when URL has ?share=<token>', async () => {
    vi.mocked(api.fetchSharedSyllabus).mockResolvedValueOnce(mockSnapshot);

    // Set search query param
    delete (window as any).location;
    window.location = new URL('http://localhost:5173/?share=deep_link_token_789') as any;

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/Read-Only Shared Progress Snapshot/i)).toBeInTheDocument();
      expect(screen.getByText('Distributed Systems & Cloud Computing')).toBeInTheDocument();
    });

    expect(api.fetchSharedSyllabus).toHaveBeenCalledWith('deep_link_token_789');
  });
});
