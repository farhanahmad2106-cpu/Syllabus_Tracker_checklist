import '../setupTests';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StudyGroupsModal } from '../components/StudyGroupsModal';
import * as api from '../lib/api';
import * as AuthContext from '../context/AuthContext';
import type {
  StudyGroupLeaderboardResponse,
  StudyGroupSummary,
} from '../types/syllabus';

vi.mock('../lib/api', async () => {
  class MockApiError extends Error {
    status: number;
    detail: string;
    constructor(status: number, detail: string) {
      super(detail);
      this.name = 'ApiError';
      this.status = status;
      this.detail = detail;
    }
  }
  return {
    ApiError: MockApiError,
    createStudyGroup: vi.fn(),
    joinStudyGroup: vi.fn(),
    fetchStudyGroups: vi.fn(),
    fetchStudyGroupLeaderboard: vi.fn(),
    rotateStudyGroupCode: vi.fn(),
    leaveStudyGroup: vi.fn(),
    updateStudyGroupConsent: vi.fn(),
  };
});

vi.mock('../lib/nativeBridge', () => ({
  isNativeGoogleAuthSupported: vi.fn().mockReturnValue(false),
}));

vi.mock('../context/AuthContext', async () => {
  const actual = await vi.importActual<typeof import('../context/AuthContext')>(
    '../context/AuthContext'
  );
  return {
    ...actual,
    useOptionalAuth: vi.fn(),
  };
});

describe('StudyGroupsModal Component', () => {
  const ownerGroup: StudyGroupSummary = {
    id: 'grp_alpha',
    name: 'Algorithms Accountability',
    description: 'Daily focus & mock exam cohort',
    member_count: 3,
    max_members: 25,
    role: 'owner',
    leaderboard_opt_in: false,
    created_at: '2026-12-01T10:00:00Z',
    invite_code: 'ABCD2345',
  };

  const memberGroup: StudyGroupSummary = {
    id: 'grp_beta',
    name: 'Systems Study Pod',
    description: null,
    member_count: 5,
    max_members: 20,
    role: 'member',
    leaderboard_opt_in: true,
    created_at: '2026-12-02T10:00:00Z',
    invite_code: 'EFGH6789',
  };

  const populatedLeaderboard: StudyGroupLeaderboardResponse = {
    group: { ...ownerGroup, leaderboard_opt_in: true },
    current_user_opt_in: true,
    opted_in_count: 2,
    ranking_policy: 'deterministic_ordinal',
    entries: [
      {
        rank: 1,
        display_name: 'Alice Scholar',
        avatar_url: 'https://lh3.googleusercontent.com/a/alice',
        role: 'owner',
        joined_at: '2026-12-01T10:00:00Z',
        weekly_focus_minutes: 180,
        mastery_percent: 82.5,
        streak_days: 9,
        mock_exams_completed: 4,
        is_current_user: true,
      },
      {
        rank: 2,
        display_name: 'Student #7F2A',
        avatar_url: null,
        role: 'member',
        joined_at: '2026-12-02T10:00:00Z',
        weekly_focus_minutes: 95,
        mastery_percent: 61.0,
        streak_days: 3,
        mock_exams_completed: 1,
        is_current_user: false,
      },
    ],
  };

  const emptyLeaderboard: StudyGroupLeaderboardResponse = {
    group: ownerGroup,
    current_user_opt_in: false,
    opted_in_count: 0,
    ranking_policy: 'deterministic_ordinal',
    entries: [],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(AuthContext.useOptionalAuth).mockReturnValue({
      user: {
        id: 'usr_alice',
        email: 'alice@example.edu',
        name: 'Alice Scholar',
        picture_url: null,
        unclaimed_syllabi_count: 0,
      },
      accessToken: 'jwt_token',
      isAuthenticated: true,
      isLoading: false,
      unclaimedCount: 0,
      error: null,
      loginWithGoogle: vi.fn(),
      loginWithNativeGoogle: vi.fn(),
      logout: vi.fn(),
      claimLegacy: vi.fn(),
      refreshUser: vi.fn(),
    });
    vi.mocked(api.fetchStudyGroups).mockResolvedValue([ownerGroup, memberGroup]);
    vi.mocked(api.fetchStudyGroupLeaderboard).mockResolvedValue(populatedLeaderboard);
  });

  it('renders guest sign-in prompt and Google sign-in button without calling protected APIs', () => {
    vi.mocked(AuthContext.useOptionalAuth).mockReturnValue({
      user: null,
      accessToken: null,
      isAuthenticated: false,
      isLoading: false,
      unclaimedCount: 0,
      error: null,
      loginWithGoogle: vi.fn(),
      loginWithNativeGoogle: vi.fn(),
      logout: vi.fn(),
      claimLegacy: vi.fn(),
      refreshUser: vi.fn(),
    });
    const onOpenSignIn = vi.fn();

    render(
      <StudyGroupsModal
        isOpen={true}
        onClose={vi.fn()}
        onOpenSignIn={onOpenSignIn}
      />
    );

    expect(screen.getByTestId('study-groups-guest-view')).toBeInTheDocument();
    expect(screen.getByText(/sync your memberships seamlessly/i)).toBeInTheDocument();
    expect(screen.getByText(/Privacy-first by default/i)).toBeInTheDocument();

    const signInBtn = screen.getByTestId('study-groups-signin-btn');
    expect(signInBtn).toHaveClass('min-h-[44px]');
    fireEvent.click(signInBtn);

    expect(onOpenSignIn).toHaveBeenCalledTimes(1);
    expect(api.fetchStudyGroups).not.toHaveBeenCalled();
  });

  it('validates invalid create group form inputs and creates a group successfully', async () => {
    const newGroup: StudyGroupSummary = {
      id: 'grp_new',
      name: 'Compiler Crew',
      description: 'Weekly targets',
      member_count: 1,
      max_members: 12,
      role: 'owner',
      leaderboard_opt_in: false,
      created_at: '2026-12-06T12:00:00Z',
      invite_code: 'NEWC2345',
    };
    vi.mocked(api.createStudyGroup).mockResolvedValueOnce(newGroup);
    vi.mocked(api.fetchStudyGroupLeaderboard).mockResolvedValue({
      group: newGroup,
      current_user_opt_in: false,
      opted_in_count: 0,
      ranking_policy: 'deterministic_ordinal',
      entries: [],
    });

    render(<StudyGroupsModal isOpen={true} onClose={vi.fn()} />);
    await waitFor(() => expect(api.fetchStudyGroups).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId('tab-create-group'));

    // Empty name validation
    fireEvent.submit(screen.getByTestId('create-group-form'));
    expect(screen.getByRole('alert')).toHaveTextContent(/Group name is required/i);

    // Invalid max members
    fireEvent.change(screen.getByLabelText(/Group Name/i), {
      target: { value: 'Compiler Crew' },
    });
    fireEvent.change(screen.getByLabelText(/Maximum Members/i), {
      target: { value: '99' },
    });
    fireEvent.submit(screen.getByTestId('create-group-form'));
    expect(screen.getByRole('alert')).toHaveTextContent(/between 2 and 50/i);

    // Valid submit
    fireEvent.change(screen.getByLabelText(/Description/i), {
      target: { value: 'Weekly targets' },
    });
    fireEvent.change(screen.getByLabelText(/Maximum Members/i), {
      target: { value: '12' },
    });
    fireEvent.submit(screen.getByTestId('create-group-form'));

    await waitFor(() => {
      expect(api.createStudyGroup).toHaveBeenCalledWith({
        name: 'Compiler Crew',
        description: 'Weekly targets',
        max_members: 12,
      });
    });
    expect(await screen.findByTestId('active-invite-code')).toHaveTextContent('NEWC2345');
  });

  it('supports joining via invitation code and shows errors for invalid codes', async () => {
    vi.mocked(api.joinStudyGroup).mockRejectedValueOnce(
      new api.ApiError(404, 'Invalid or unavailable invitation code.')
    );

    render(<StudyGroupsModal isOpen={true} onClose={vi.fn()} />);
    await waitFor(() => expect(api.fetchStudyGroups).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId('tab-join-group'));

    // Short malformed code -> client validation
    fireEvent.change(screen.getByLabelText(/Invitation Code/i), {
      target: { value: 'BAD' },
    });
    fireEvent.submit(screen.getByTestId('join-group-form'));
    expect(screen.getByRole('alert')).toHaveTextContent(/exactly 8 alphanumeric characters/i);

    // Unknown 8-char code -> API 404 alert
    fireEvent.change(screen.getByLabelText(/Invitation Code/i), {
      target: { value: 'ZZZZ9999' },
    });
    fireEvent.submit(screen.getByTestId('join-group-form'));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/Invalid or unavailable invitation code/i)
    );

    // Valid join
    vi.mocked(api.joinStudyGroup).mockResolvedValueOnce({
      ...memberGroup,
      id: 'grp_joined',
      name: 'Joined Cohort',
      leaderboard_opt_in: false,
    });
    fireEvent.change(screen.getByLabelText(/Invitation Code/i), {
      target: { value: 'EFGH6789' },
    });
    fireEvent.submit(screen.getByTestId('join-group-form'));

    await waitFor(() =>
      expect(api.joinStudyGroup).toHaveBeenCalledWith('EFGH6789')
    );
    expect(await screen.findByText(/Joined "Joined Cohort"/i)).toBeInTheDocument();
  });

  it('switches between groups and renders ranked leaderboard metrics, current user highlight, and responsive markup', async () => {
    const betaLeaderboard: StudyGroupLeaderboardResponse = {
      group: memberGroup,
      current_user_opt_in: true,
      opted_in_count: 1,
      ranking_policy: 'deterministic_ordinal',
      entries: [
        {
          rank: 1,
          display_name: 'Student #9A1B',
          avatar_url: null,
          role: 'owner',
          joined_at: '2026-12-01T09:00:00Z',
          weekly_focus_minutes: 45,
          mastery_percent: 25,
          streak_days: 2,
          mock_exams_completed: 0,
          is_current_user: false,
        },
      ],
    };
    vi.mocked(api.fetchStudyGroupLeaderboard)
      .mockResolvedValueOnce(populatedLeaderboard)
      .mockResolvedValueOnce(betaLeaderboard);

    render(<StudyGroupsModal isOpen={true} onClose={vi.fn()} />);

    await waitFor(() =>
      expect(screen.getByTestId('leaderboard-row-1')).toBeInTheDocument()
    );

    // Accessible dialog + responsive table classes
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const row1 = screen.getByTestId('leaderboard-row-1');
    expect(row1).toHaveClass('block', 'md:table-row');

    // Verify all leaderboard columns & current user highlight
    expect(screen.getByText('#1')).toBeInTheDocument();
    expect(screen.getByText('#2')).toBeInTheDocument();
    expect(screen.getByText('Alice Scholar')).toBeInTheDocument();
    expect(screen.getByText('You')).toBeInTheDocument();
    expect(screen.getByText('180 min')).toBeInTheDocument();
    expect(screen.getByText('82.5%')).toBeInTheDocument();
    expect(screen.getByText('9 days')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('Student #7F2A')).toBeInTheDocument();

    // Switch to second group
    fireEvent.click(screen.getByTestId('group-switcher-grp_beta'));
    await waitFor(() =>
      expect(api.fetchStudyGroupLeaderboard).toHaveBeenCalledWith('grp_beta')
    );
    expect(await screen.findByText('Student #9A1B')).toBeInTheDocument();
  });

  it('displays consent disclosure, defaults opted-out, toggles opt-in/opt-out, and removes entry on opt-out refresh', async () => {
    vi.mocked(api.fetchStudyGroups).mockResolvedValue([ownerGroup]);
    vi.mocked(api.fetchStudyGroupLeaderboard)
      .mockResolvedValueOnce(emptyLeaderboard)
      .mockResolvedValueOnce(populatedLeaderboard)
      .mockResolvedValueOnce(emptyLeaderboard);

    vi.mocked(api.updateStudyGroupConsent)
      .mockResolvedValueOnce({
        group_id: ownerGroup.id,
        leaderboard_opt_in: true,
        updated_at: '2026-12-06T12:10:00Z',
      })
      .mockResolvedValueOnce({
        group_id: ownerGroup.id,
        leaderboard_opt_in: false,
        updated_at: '2026-12-06T12:11:00Z',
      });

    render(<StudyGroupsModal isOpen={true} onClose={vi.fn()} />);

    await waitFor(() =>
      expect(screen.getByTestId('consent-disclosure-text')).toBeInTheDocument()
    );
    expect(screen.getByTestId('consent-disclosure-text')).toHaveTextContent(
      /Your syllabus titles, topics, notes, flashcards, questions, and email address remain private/i
    );
    expect(screen.getByTestId('consent-status-badge')).toHaveTextContent(
      'Not Participating (Private)'
    );
    expect(screen.getByTestId('leaderboard-empty')).toBeInTheDocument();

    // Opt in
    fireEvent.click(screen.getByTestId('enable-consent-btn'));
    await waitFor(() =>
      expect(api.updateStudyGroupConsent).toHaveBeenCalledWith(ownerGroup.id, true)
    );
    expect(await screen.findByText('Alice Scholar')).toBeInTheDocument();
    expect(screen.getByTestId('consent-status-badge')).toHaveTextContent('Participating');

    // Opt out -> refreshes leaderboard and removes entry
    fireEvent.click(screen.getByTestId('disable-consent-btn'));
    await waitFor(() =>
      expect(api.updateStudyGroupConsent).toHaveBeenCalledWith(ownerGroup.id, false)
    );
    await waitFor(() =>
      expect(screen.getByTestId('leaderboard-empty')).toBeInTheDocument()
    );
    expect(screen.queryByText('Alice Scholar')).not.toBeInTheDocument();
  });

  it('restricts invitation rotation to owners and enforces confirmations for rotate & leave', async () => {
    vi.mocked(api.rotateStudyGroupCode).mockResolvedValue({
      group_id: ownerGroup.id,
      invite_code: 'ROTA9876',
      updated_at: '2026-12-06T12:20:00Z',
    });
    vi.mocked(api.leaveStudyGroup).mockResolvedValue({
      group_id: ownerGroup.id,
      left: true,
      group_deleted: false,
      new_owner_promoted: true,
      message: 'You left the study group.',
    });

    render(<StudyGroupsModal isOpen={true} onClose={vi.fn()} />);
    await waitFor(() =>
      expect(screen.getByTestId('rotate-invite-code-btn')).toBeInTheDocument()
    );

    // Owner rotates code via confirmation dialog
    fireEvent.click(screen.getByTestId('rotate-invite-code-btn'));
    fireEvent.click(screen.getByTestId('confirm-rotate-code-btn'));
    await waitFor(() =>
      expect(api.rotateStudyGroupCode).toHaveBeenCalledWith(ownerGroup.id)
    );
    expect(screen.getByTestId('active-invite-code')).toHaveTextContent('ROTA9876');

    // Member group hides owner-only rotate control
    fireEvent.click(screen.getByTestId('group-switcher-grp_beta'));
    expect(screen.queryByTestId('rotate-invite-code-btn')).not.toBeInTheDocument();

    // Leave group confirmation
    fireEvent.click(screen.getByTestId('leave-group-btn'));
    fireEvent.click(screen.getByTestId('confirm-leave-group-btn'));
    await waitFor(() =>
      expect(api.leaveStudyGroup).toHaveBeenCalledWith('grp_beta')
    );
  });

  it('handles loading, empty groups, API error states, clipboard success/fallback, and Escape close', async () => {
    // Loading state
    let resolveGroups!: (val: StudyGroupSummary[]) => void;
    vi.mocked(api.fetchStudyGroups).mockImplementationOnce(
      () =>
        new Promise<StudyGroupSummary[]>((resolve) => {
          resolveGroups = resolve;
        })
    );
    const onClose = vi.fn();
    const { rerender } = render(<StudyGroupsModal isOpen={true} onClose={onClose} />);
    expect(screen.getByTestId('study-groups-loading')).toBeInTheDocument();
    resolveGroups([]);
    await waitFor(() =>
      expect(screen.getByTestId('study-groups-empty')).toBeInTheDocument()
    );

    // API Error state
    vi.mocked(api.fetchStudyGroups).mockRejectedValueOnce(new Error('Network offline'));
    rerender(<StudyGroupsModal isOpen={false} onClose={onClose} />);
    rerender(<StudyGroupsModal isOpen={true} onClose={onClose} />);
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Network offline')
    );

    // Clipboard success + failure fallback
    vi.mocked(api.fetchStudyGroups).mockResolvedValueOnce([ownerGroup]);
    rerender(<StudyGroupsModal isOpen={false} onClose={onClose} />);
    rerender(<StudyGroupsModal isOpen={true} onClose={onClose} />);
    await waitFor(() =>
      expect(screen.getByTestId('copy-invite-code-btn')).toBeInTheDocument()
    );

    const writeTextSuccess = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextSuccess },
      configurable: true,
    });
    fireEvent.click(screen.getByTestId('copy-invite-code-btn'));
    await waitFor(() => expect(writeTextSuccess).toHaveBeenCalledWith('ABCD2345'));
    expect(await screen.findByText('Copied!')).toBeInTheDocument();

    const writeTextFail = vi.fn().mockRejectedValue(new Error('Clipboard blocked'));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextFail },
      configurable: true,
    });
    fireEvent.click(screen.getByTestId('copy-invite-code-btn'));
    expect(await screen.findByTestId('clipboard-fallback-msg')).toHaveTextContent(
      /copy this code manually: ABCD2345/i
    );

    // Escape closes modal
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
