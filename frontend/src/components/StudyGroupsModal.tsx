import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Flame,
  GraduationCap,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Timer,
  Trophy,
  UserPlus,
  Users,
  X,
  FileCheck2,
} from 'lucide-react';
import {
  ApiError,
  createStudyGroup,
  fetchStudyGroupLeaderboard,
  fetchStudyGroups,
  joinStudyGroup,
  leaveStudyGroup,
  rotateStudyGroupCode,
  updateStudyGroupConsent,
} from '../lib/api';
import { useOptionalAuth } from '../context/AuthContext';
import { isNativeGoogleAuthSupported } from '../lib/nativeBridge';
import type {
  StudyGroupLeaderboardEntry,
  StudyGroupLeaderboardResponse,
  StudyGroupSummary,
} from '../types/syllabus';

export interface StudyGroupsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSignIn?: () => void;
}

const CONSENT_DISCLOSURE_TEXT =
  'By joining this leaderboard, you agree to share your display name and aggregated study statistics with opted-in members of this group. Your syllabus titles, topics, notes, flashcards, questions, and email address remain private. You can opt out at any time.';

const INVITE_ALPHABET_REGEX = /^[A-Z0-9]{8}$/;

function formatApiErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return err.detail || err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

const LeaderboardAvatar: React.FC<{ entry: StudyGroupLeaderboardEntry }> = ({ entry }) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [entry.avatar_url]);

  if (entry.avatar_url && !imgFailed) {
    return (
      <img
        src={entry.avatar_url}
        alt={`${entry.display_name} avatar`}
        onError={() => setImgFailed(true)}
        className="w-8 h-8 rounded-full object-cover border border-[var(--border-subtle)] shrink-0"
      />
    );
  }

  const initial = (entry.display_name || 'S').trim().charAt(0).toUpperCase() || 'S';
  return (
    <div
      aria-hidden="true"
      className="w-8 h-8 rounded-full bg-emerald-600/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 flex items-center justify-center text-xs font-bold shrink-0"
    >
      {initial}
    </div>
  );
};

export const StudyGroupsModal: React.FC<StudyGroupsModalProps> = ({
  isOpen,
  onClose,
  onOpenSignIn,
}) => {
  const auth = useOptionalAuth();
  const isAuthenticated = Boolean(auth?.isAuthenticated);

  const [activeTab, setActiveTab] = useState<'groups' | 'create' | 'join'>('groups');
  const [groups, setGroups] = useState<StudyGroupSummary[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [leaderboard, setLeaderboard] = useState<StudyGroupLeaderboardResponse | null>(null);

  const [isLoadingGroups, setIsLoadingGroups] = useState(false);
  const [isLoadingLeaderboard, setIsLoadingLeaderboard] = useState(false);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Create form state
  const [createName, setCreateName] = useState('');
  const [createDescription, setCreateDescription] = useState('');
  const [createMaxMembers, setCreateMaxMembers] = useState('25');
  const [createError, setCreateError] = useState<string | null>(null);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);

  // Join form state
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [isSubmittingJoin, setIsSubmittingJoin] = useState(false);

  // Action states & confirmations
  const [isUpdatingConsent, setIsUpdatingConsent] = useState(false);
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);
  const [isRotatingCode, setIsRotatingCode] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [isLeavingGroup, setIsLeavingGroup] = useState(false);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'fallback'>('idle');

  const activeGroup = useMemo(() => {
    if (groups.length === 0) return null;
    return groups.find((g) => g.id === selectedGroupId) ?? groups[0];
  }, [groups, selectedGroupId]);

  const loadLeaderboard = useCallback(async (groupId: string) => {
    setIsLoadingLeaderboard(true);
    setLeaderboardError(null);
    try {
      const data = await fetchStudyGroupLeaderboard(groupId);
      setLeaderboard(data);
      setGroups((prev) =>
        prev.map((g) =>
          g.id === groupId && data.group.id === groupId ? { ...g, ...data.group } : g
        )
      );
    } catch (err: unknown) {
      setLeaderboard(null);
      setLeaderboardError(formatApiErrorMessage(err, 'Failed to load study group leaderboard.'));
    } finally {
      setIsLoadingLeaderboard(false);
    }
  }, []);

  const loadGroups = useCallback(async () => {
    if (!isAuthenticated) return;
    setIsLoadingGroups(true);
    setGroupsError(null);
    try {
      const list = await fetchStudyGroups();
      setGroups(list);
      if (list.length > 0) {
        setSelectedGroupId((prev) =>
          prev && list.some((g) => g.id === prev) ? prev : list[0].id
        );
      } else {
        setSelectedGroupId(null);
        setLeaderboard(null);
      }
    } catch (err: unknown) {
      setGroupsError(formatApiErrorMessage(err, 'Failed to load your study groups.'));
    } finally {
      setIsLoadingGroups(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isOpen) return;
    setActionFeedback(null);
    setCopyStatus('idle');
    setConfirmLeaveOpen(false);
    setConfirmRotateOpen(false);
    if (isAuthenticated) {
      loadGroups();
    } else {
      setGroups([]);
      setSelectedGroupId(null);
      setLeaderboard(null);
      setGroupsError(null);
      setLeaderboardError(null);
    }
  }, [isOpen, isAuthenticated, loadGroups]);

  useEffect(() => {
    if (!isOpen || !isAuthenticated || !activeGroup) return;
    loadLeaderboard(activeGroup.id);
  }, [isOpen, isAuthenticated, activeGroup?.id, loadLeaderboard]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleSignInClick = useCallback(async () => {
    if (onOpenSignIn) {
      onOpenSignIn();
      return;
    }
    if (isNativeGoogleAuthSupported() && auth?.loginWithNativeGoogle) {
      try {
        await auth.loginWithNativeGoogle();
      } catch (err: unknown) {
        setActionFeedback({
          type: 'error',
          text: formatApiErrorMessage(err, 'Google sign-in failed.'),
        });
      }
    }
  }, [onOpenSignIn, auth]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = createName.trim();
    const trimmedDesc = createDescription.trim();
    const parsedMax = Number(createMaxMembers);

    if (!trimmedName) {
      setCreateError('Group name is required (1–80 characters).');
      return;
    }
    if (trimmedName.length > 80) {
      setCreateError('Group name cannot exceed 80 characters.');
      return;
    }
    if (trimmedDesc.length > 240) {
      setCreateError('Description cannot exceed 240 characters.');
      return;
    }
    if (!Number.isInteger(parsedMax) || parsedMax < 2 || parsedMax > 50) {
      setCreateError('Maximum members must be between 2 and 50.');
      return;
    }

    setCreateError(null);
    setIsSubmittingCreate(true);
    try {
      const created = await createStudyGroup({
        name: trimmedName,
        description: trimmedDesc || null,
        max_members: parsedMax,
      });
      setGroups((prev) => [created, ...prev.filter((g) => g.id !== created.id)]);
      setSelectedGroupId(created.id);
      setCreateName('');
      setCreateDescription('');
      setCreateMaxMembers('25');
      setActiveTab('groups');
      setCopyStatus('idle');
      setActionFeedback({
        type: 'success',
        text: `Study group "${created.name}" created. Share code ${created.invite_code || ''} with peers.`,
      });
    } catch (err: unknown) {
      setCreateError(formatApiErrorMessage(err, 'Unable to create study group.'));
    } finally {
      setIsSubmittingCreate(false);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = joinCode.trim().toUpperCase();
    if (!INVITE_ALPHABET_REGEX.test(normalized)) {
      setJoinError('Invitation code must be exactly 8 alphanumeric characters.');
      return;
    }

    setJoinError(null);
    setIsSubmittingJoin(true);
    try {
      const joined = await joinStudyGroup(normalized);
      setGroups((prev) => {
        const filtered = prev.filter((g) => g.id !== joined.id);
        return [joined, ...filtered];
      });
      setSelectedGroupId(joined.id);
      setJoinCode('');
      setActiveTab('groups');
      setActionFeedback({
        type: 'success',
        text: `Joined "${joined.name}". Leaderboard participation is off by default until you opt in.`,
      });
    } catch (err: unknown) {
      setJoinError(formatApiErrorMessage(err, 'Failed to join study group.'));
    } finally {
      setIsSubmittingJoin(false);
    }
  };

  const handleCopyInviteCode = async (code: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        setCopyStatus('copied');
        return;
      }
      setCopyStatus('fallback');
    } catch {
      setCopyStatus('fallback');
    }
  };

  const handleConsentToggle = async (nextOptIn: boolean) => {
    if (!activeGroup) return;
    setIsUpdatingConsent(true);
    setActionFeedback(null);
    try {
      const res = await updateStudyGroupConsent(activeGroup.id, nextOptIn);
      setGroups((prev) =>
        prev.map((g) =>
          g.id === activeGroup.id
            ? { ...g, leaderboard_opt_in: res.leaderboard_opt_in }
            : g
        )
      );
      await loadLeaderboard(activeGroup.id);
      setActionFeedback({
        type: 'success',
        text: res.leaderboard_opt_in
          ? 'You are now participating on this group leaderboard.'
          : 'You have opted out. Your metrics have been removed from the leaderboard.',
      });
    } catch (err: unknown) {
      setActionFeedback({
        type: 'error',
        text: formatApiErrorMessage(err, 'Failed to update leaderboard consent.'),
      });
    } finally {
      setIsUpdatingConsent(false);
    }
  };

  const handleConfirmRotateCode = async () => {
    if (!activeGroup) return;
    setIsRotatingCode(true);
    setActionFeedback(null);
    try {
      const res = await rotateStudyGroupCode(activeGroup.id);
      setGroups((prev) =>
        prev.map((g) =>
          g.id === activeGroup.id ? { ...g, invite_code: res.invite_code } : g
        )
      );
      setLeaderboard((prev) =>
        prev
          ? {
              ...prev,
              group: { ...prev.group, invite_code: res.invite_code },
            }
          : prev
      );
      setConfirmRotateOpen(false);
      setCopyStatus('idle');
      setActionFeedback({
        type: 'success',
        text: 'Invitation code rotated. The previous code has been invalidated immediately.',
      });
    } catch (err: unknown) {
      setActionFeedback({
        type: 'error',
        text: formatApiErrorMessage(err, 'Failed to rotate invitation code.'),
      });
    } finally {
      setIsRotatingCode(false);
    }
  };

  const handleConfirmLeaveGroup = async () => {
    if (!activeGroup) return;
    const leavingId = activeGroup.id;
    setIsLeavingGroup(true);
    setActionFeedback(null);
    try {
      const res = await leaveStudyGroup(leavingId);
      const remaining = groups.filter((g) => g.id !== leavingId);
      setGroups(remaining);
      setSelectedGroupId(remaining.length > 0 ? remaining[0].id : null);
      if (remaining.length === 0) {
        setLeaderboard(null);
      }
      setConfirmLeaveOpen(false);
      setActionFeedback({
        type: 'success',
        text: res.message,
      });
    } catch (err: unknown) {
      setActionFeedback({
        type: 'error',
        text: formatApiErrorMessage(err, 'Failed to leave study group.'),
      });
    } finally {
      setIsLeavingGroup(false);
    }
  };

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="study-groups-modal-title"
        className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl text-[var(--text-primary)] flex flex-col"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-4 py-3.5 sm:px-6 bg-[var(--bg-surface)]/95 backdrop-blur-xs border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
              <Users className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="study-groups-modal-title"
                className="text-base sm:text-lg font-bold tracking-tight truncate"
              >
                Peer Study Groups
              </h2>
              <p className="text-xs text-[var(--text-muted)] truncate">
                Private cohorts & opt-in accountability leaderboards
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Study Groups"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-5">
          {/* Guest State */}
          {!isAuthenticated ? (
            <div
              data-testid="study-groups-guest-view"
              className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated,var(--bg-surface))] p-5 sm:p-6 space-y-4 text-center max-w-xl mx-auto"
            >
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                <h3 className="text-base font-semibold">
                  Sign in to collaborate in Private Study Groups
                </h3>
                <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                  Create invite-only study groups, compare weekly focus minutes, enrolled mastery, study streaks, and completed mock exams, and sync your memberships seamlessly across your signed-in devices.
                </p>
              </div>
              <div className="rounded-xl bg-emerald-500/5 border border-emerald-500/20 p-3 text-left text-xs text-[var(--text-secondary)] flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Privacy-first by default: joining a group never shares your statistics automatically. Only aggregated numbers appear after you explicitly opt in, and syllabus titles, notes, flashcards, questions, and emails always stay private.
                </span>
              </div>
              <button
                type="button"
                data-testid="study-groups-signin-btn"
                onClick={handleSignInClick}
                className="min-h-[44px] w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <LogIn className="w-4 h-4" aria-hidden="true" />
                <span>Sign in with Google</span>
              </button>
            </div>
          ) : (
            <>
              {/* Feedback Banner */}
              {actionFeedback && (
                <div
                  role="status"
                  className={`p-3 rounded-xl border text-xs sm:text-sm flex items-center justify-between gap-2 ${
                    actionFeedback.type === 'success'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {actionFeedback.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    <span className="break-words">{actionFeedback.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActionFeedback(null)}
                    className="min-h-[36px] px-2 text-xs underline shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* Navigation Tabs */}
              <div
                role="tablist"
                aria-label="Study Groups Navigation"
                className="flex flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-3"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'groups'}
                  data-testid="tab-my-groups"
                  onClick={() => setActiveTab('groups')}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    activeTab === 'groups'
                      ? 'bg-emerald-600 text-white'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <Trophy className="w-4 h-4" aria-hidden="true" />
                  <span>My Groups ({groups.length})</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'create'}
                  data-testid="tab-create-group"
                  onClick={() => {
                    setCreateError(null);
                    setActiveTab('create');
                  }}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    activeTab === 'create'
                      ? 'bg-emerald-600 text-white'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Create Group</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'join'}
                  data-testid="tab-join-group"
                  onClick={() => {
                    setJoinError(null);
                    setActiveTab('join');
                  }}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    activeTab === 'join'
                      ? 'bg-emerald-600 text-white'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <UserPlus className="w-4 h-4" aria-hidden="true" />
                  <span>Join Group</span>
                </button>
              </div>

              {/* Create Group Form */}
              {activeTab === 'create' && (
                <form
                  onSubmit={handleCreateSubmit}
                  noValidate
                  className="space-y-4 max-w-xl"
                  data-testid="create-group-form"
                >
                  {createError && (
                    <div
                      role="alert"
                      className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs sm:text-sm text-rose-700 dark:text-rose-300 flex items-center gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{createError}</span>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="sg-create-name" className="block text-xs font-semibold">
                      Group Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="sg-create-name"
                      type="text"
                      value={createName}
                      onChange={(e) => setCreateName(e.target.value)}
                      placeholder="e.g. Gate CS 2027 Cohort"
                      className="min-h-[44px] w-full px-3.5 py-2 rounded-xl bg-[var(--bg-canvas,var(--bg-surface))] border border-[var(--border-subtle)] text-sm focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                    />
                    <p className="text-[11px] text-[var(--text-muted)]">
                      1–80 characters. Private by invitation code only.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="sg-create-desc" className="block text-xs font-semibold">
                      Description (Optional)
                    </label>
                    <textarea
                      id="sg-create-desc"
                      rows={2}
                      value={createDescription}
                      onChange={(e) => setCreateDescription(e.target.value)}
                      placeholder="Weekly focus accountability and mock exam checkpoints"
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-canvas,var(--bg-surface))] border border-[var(--border-subtle)] text-sm focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                    />
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {createDescription.trim().length}/240 characters
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="sg-create-max" className="block text-xs font-semibold">
                      Maximum Members (2–50)
                    </label>
                    <input
                      id="sg-create-max"
                      type="number"
                      min={2}
                      max={50}
                      value={createMaxMembers}
                      onChange={(e) => setCreateMaxMembers(e.target.value)}
                      className="min-h-[44px] w-32 px-3.5 py-2 rounded-xl bg-[var(--bg-canvas,var(--bg-surface))] border border-[var(--border-subtle)] text-sm focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmittingCreate}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    {isSubmittingCreate ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    <span>Create Study Group</span>
                  </button>
                </form>
              )}

              {/* Join Group Form */}
              {activeTab === 'join' && (
                <form
                  onSubmit={handleJoinSubmit}
                  noValidate
                  className="space-y-4 max-w-md"
                  data-testid="join-group-form"
                >
                  {joinError && (
                    <div
                      role="alert"
                      className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs sm:text-sm text-rose-700 dark:text-rose-300 flex items-center gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{joinError}</span>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="sg-join-code" className="block text-xs font-semibold">
                      8-Character Invitation Code
                    </label>
                    <input
                      id="sg-join-code"
                      type="text"
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="e.g. ABCD2345"
                      autoComplete="off"
                      spellCheck={false}
                      className="min-h-[44px] w-full px-3.5 py-2 rounded-xl bg-[var(--bg-canvas,var(--bg-surface))] border border-[var(--border-subtle)] font-mono tracking-widest uppercase text-sm focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                    />
                    <p className="text-[11px] text-[var(--text-muted)]">
                      You join with leaderboard sharing turned off by default.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmittingJoin}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    {isSubmittingJoin ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <UserPlus className="w-4 h-4" />
                    )}
                    <span>Join Study Group</span>
                  </button>
                </form>
              )}

              {/* Groups Switcher, Management & Leaderboard */}
              {activeTab === 'groups' && (
                <div className="space-y-5">
                  {isLoadingGroups ? (
                    <div
                      data-testid="study-groups-loading"
                      className="p-8 rounded-2xl border border-dashed border-[var(--border-subtle)] flex items-center justify-center gap-2 text-sm text-[var(--text-muted)]"
                    >
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
                      <span>Loading your study groups...</span>
                    </div>
                  ) : groupsError ? (
                    <div
                      role="alert"
                      className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs sm:text-sm text-rose-700 dark:text-rose-300 flex flex-wrap items-center justify-between gap-2"
                    >
                      <span>{groupsError}</span>
                      <button
                        type="button"
                        onClick={loadGroups}
                        className="min-h-[44px] px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  ) : groups.length === 0 ? (
                    <div
                      data-testid="study-groups-empty"
                      className="p-6 rounded-2xl border border-dashed border-[var(--border-subtle)] text-center space-y-3"
                    >
                      <Users className="w-8 h-8 mx-auto text-[var(--text-muted)]" aria-hidden="true" />
                      <div className="space-y-1">
                        <p className="text-sm font-semibold">No study groups yet</p>
                        <p className="text-xs text-[var(--text-muted)]">
                          Create a private cohort to invite friends or join an existing group using an 8-character code.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveTab('create')}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                        >
                          Create Group
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('join')}
                          className="min-h-[44px] px-4 py-2 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold cursor-pointer"
                        >
                          Join with Code
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Group Switcher */}
                      <div className="space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          Switch Group
                        </p>
                        <div
                          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5"
                          role="listbox"
                          aria-label="Joined Study Groups"
                        >
                          {groups.map((grp) => {
                            const selected = activeGroup?.id === grp.id;
                            return (
                              <button
                                key={grp.id}
                                type="button"
                                role="option"
                                aria-selected={selected}
                                data-testid={`group-switcher-${grp.id}`}
                                onClick={() => {
                                  setSelectedGroupId(grp.id);
                                  setConfirmLeaveOpen(false);
                                  setConfirmRotateOpen(false);
                                  setCopyStatus('idle');
                                }}
                                className={`min-h-[44px] text-left p-3 rounded-xl border transition-all cursor-pointer space-y-1 ${
                                  selected
                                    ? 'border-emerald-500 bg-emerald-500/10'
                                    : 'border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-sm font-semibold truncate">
                                    {grp.name}
                                  </span>
                                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] shrink-0 capitalize">
                                    {grp.role}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                                  <span>
                                    {grp.member_count}/{grp.max_members} members
                                  </span>
                                  <span>
                                    {grp.leaderboard_opt_in ? 'Opted In' : 'Opted Out'}
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {activeGroup && (
                        <>
                          {/* Active Group Management & Consent */}
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                            {/* Group Info + Invite Code + Leave */}
                            <div className="p-4 rounded-2xl border border-[var(--border-subtle)] space-y-3">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <h3 className="text-sm sm:text-base font-bold truncate">
                                    {activeGroup.name}
                                  </h3>
                                  {activeGroup.description && (
                                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 break-words">
                                      {activeGroup.description}
                                    </p>
                                  )}
                                </div>
                                <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 shrink-0 capitalize inline-flex items-center gap-1">
                                  {activeGroup.role === 'owner' && (
                                    <Crown className="w-3 h-3" aria-hidden="true" />
                                  )}
                                  {activeGroup.role}
                                </span>
                              </div>

                              {activeGroup.invite_code && (
                                <div className="p-3 rounded-xl bg-[var(--bg-surface-hover)]/60 border border-[var(--border-subtle)] space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <KeyRound className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                                      <span className="text-xs text-[var(--text-muted)]">
                                        Invite Code:
                                      </span>
                                      <code
                                        data-testid="active-invite-code"
                                        className="font-mono text-sm font-bold tracking-widest select-all"
                                      >
                                        {activeGroup.invite_code}
                                      </code>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        data-testid="copy-invite-code-btn"
                                        onClick={() => handleCopyInviteCode(activeGroup.invite_code!)}
                                        className="min-h-[44px] px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                      >
                                        {copyStatus === 'copied' ? (
                                          <>
                                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                                            <span>Copied!</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="w-3.5 h-3.5" />
                                            <span>Copy Code</span>
                                          </>
                                        )}
                                      </button>

                                      {activeGroup.role === 'owner' && (
                                        <button
                                          type="button"
                                          data-testid="rotate-invite-code-btn"
                                          onClick={() => setConfirmRotateOpen(true)}
                                          className="min-h-[44px] px-3 py-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                        >
                                          <RefreshCw className="w-3.5 h-3.5" />
                                          <span>Rotate Code</span>
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  {copyStatus === 'fallback' && (
                                    <p
                                      data-testid="clipboard-fallback-msg"
                                      className="text-xs text-amber-700 dark:text-amber-300"
                                    >
                                      Clipboard unavailable — copy this code manually: {activeGroup.invite_code}
                                    </p>
                                  )}
                                </div>
                              )}

                              {confirmRotateOpen && activeGroup.role === 'owner' && (
                                <div
                                  role="alertdialog"
                                  aria-label="Confirm invitation code rotation"
                                  className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2"
                                >
                                  <p className="text-xs text-[var(--text-primary)]">
                                    Rotate invitation code? The existing code will stop working immediately.
                                  </p>
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      data-testid="confirm-rotate-code-btn"
                                      disabled={isRotatingCode}
                                      onClick={handleConfirmRotateCode}
                                      className="min-h-[44px] px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer"
                                    >
                                      {isRotatingCode ? 'Rotating...' : 'Confirm Rotate'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmRotateOpen(false)}
                                      className="min-h-[44px] px-3.5 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              )}

                              <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                                <button
                                  type="button"
                                  data-testid="leave-group-btn"
                                  onClick={() => setConfirmLeaveOpen(true)}
                                  className="min-h-[44px] px-3.5 py-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Leave Group</span>
                                </button>
                              </div>

                              {confirmLeaveOpen && (
                                <div
                                  role="alertdialog"
                                  aria-label="Confirm leaving study group"
                                  className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 space-y-2"
                                >
                                  <p className="text-xs">
                                    {activeGroup.role === 'owner'
                                      ? 'Leave this study group? Ownership will transfer to the earliest remaining member, or the group will be deleted if you are the last member.'
                                      : 'Are you sure you want to leave this study group?'}
                                  </p>
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      data-testid="confirm-leave-group-btn"
                                      disabled={isLeavingGroup}
                                      onClick={handleConfirmLeaveGroup}
                                      className="min-h-[44px] px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                                    >
                                      {isLeavingGroup ? 'Leaving...' : 'Confirm Leave'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmLeaveOpen(false)}
                                      className="min-h-[44px] px-3.5 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Privacy & Opt-In Consent Panel */}
                            <div className="p-4 rounded-2xl border border-[var(--border-subtle)] space-y-3 flex flex-col justify-between">
                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                                    <h4 className="text-sm font-bold">Leaderboard Participation</h4>
                                  </div>
                                  <span
                                    data-testid="consent-status-badge"
                                    className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                                      activeGroup.leaderboard_opt_in
                                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                        : 'bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]'
                                    }`}
                                  >
                                    {activeGroup.leaderboard_opt_in
                                      ? 'Participating'
                                      : 'Not Participating (Private)'}
                                  </span>
                                </div>
                                <p
                                  data-testid="consent-disclosure-text"
                                  className="text-xs text-[var(--text-secondary)] leading-relaxed"
                                >
                                  {CONSENT_DISCLOSURE_TEXT}
                                </p>
                              </div>

                              <div>
                                {activeGroup.leaderboard_opt_in ? (
                                  <button
                                    type="button"
                                    data-testid="disable-consent-btn"
                                    disabled={isUpdatingConsent}
                                    onClick={() => handleConsentToggle(false)}
                                    className="min-h-[44px] w-full sm:w-auto px-4 py-2 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer disabled:opacity-60"
                                  >
                                    {isUpdatingConsent ? 'Updating...' : 'Disable Participation'}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    data-testid="enable-consent-btn"
                                    disabled={isUpdatingConsent}
                                    onClick={() => handleConsentToggle(true)}
                                    className="min-h-[44px] w-full sm:w-auto px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                                  >
                                    {isUpdatingConsent ? 'Updating...' : 'Enable Participation'}
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Leaderboard */}
                          <div className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <Trophy className="w-4 h-4 text-amber-500" aria-hidden="true" />
                                <h4 className="text-sm font-bold">Group Accountability Leaderboard</h4>
                              </div>
                              <span className="text-[11px] text-[var(--text-muted)]">
                                Ranked by weekly focus, mastery, streak, then join date (ordinal)
                              </span>
                            </div>

                            {isLoadingLeaderboard ? (
                              <div
                                data-testid="leaderboard-loading"
                                aria-busy="true"
                                className="p-8 rounded-2xl border border-dashed border-[var(--border-subtle)] flex items-center justify-center gap-2 text-sm text-[var(--text-muted)]"
                              >
                                <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
                                <span>Loading leaderboard...</span>
                              </div>
                            ) : leaderboardError ? (
                              <div
                                role="alert"
                                className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs sm:text-sm text-rose-700 dark:text-rose-300 flex flex-wrap items-center justify-between gap-2"
                              >
                                <span>{leaderboardError}</span>
                                <button
                                  type="button"
                                  onClick={() => loadLeaderboard(activeGroup.id)}
                                  className="min-h-[44px] px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                                >
                                  Retry
                                </button>
                              </div>
                            ) : !leaderboard || leaderboard.entries.length === 0 ? (
                              <div
                                data-testid="leaderboard-empty"
                                className="p-6 rounded-2xl border border-dashed border-[var(--border-subtle)] text-center space-y-1.5"
                              >
                                <p className="text-sm font-semibold">No opted-in participants yet</p>
                                <p className="text-xs text-[var(--text-muted)]">
                                  Only members who explicitly opt in appear here. Opt in above to share your aggregated progress.
                                </p>
                              </div>
                            ) : (
                              <div className="overflow-x-hidden rounded-2xl border border-[var(--border-subtle)]">
                                <table className="w-full text-left border-collapse">
                                  <thead className="hidden md:table-header-group bg-[var(--bg-surface-hover)]/60 border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                                    <tr>
                                      <th scope="col" className="py-3 px-4 font-semibold">Rank</th>
                                      <th scope="col" className="py-3 px-4 font-semibold">Member</th>
                                      <th scope="col" className="py-3 px-4 font-semibold">Weekly Focus</th>
                                      <th scope="col" className="py-3 px-4 font-semibold">Enrolled Mastery</th>
                                      <th scope="col" className="py-3 px-4 font-semibold">Study Streak</th>
                                      <th scope="col" className="py-3 px-4 font-semibold">Mock Exams</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[var(--border-subtle)]">
                                    {leaderboard.entries.map((entry) => (
                                      <tr
                                        key={`${entry.rank}-${entry.display_name}`}
                                        data-testid={`leaderboard-row-${entry.rank}`}
                                        className={`block md:table-row p-3.5 md:p-0 space-y-2 md:space-y-0 ${
                                          entry.is_current_user ? 'bg-emerald-500/8' : ''
                                        }`}
                                      >
                                        <td className="flex md:table-cell items-center justify-between md:py-3 md:px-4 text-sm font-bold whitespace-nowrap">
                                          <span className="md:hidden text-xs font-medium text-[var(--text-muted)]">
                                            Rank
                                          </span>
                                          <span
                                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold ${
                                              entry.rank === 1
                                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                                : entry.rank === 2
                                                ? 'bg-slate-400/15 text-slate-600 dark:text-slate-300'
                                                : entry.rank === 3
                                                ? 'bg-orange-500/15 text-orange-600 dark:text-orange-300'
                                                : 'text-[var(--text-secondary)]'
                                            }`}
                                          >
                                            #{entry.rank}
                                          </span>
                                        </td>

                                        <td className="flex md:table-cell items-center justify-between md:py-3 md:px-4 text-sm">
                                          <div className="flex items-center gap-2.5 min-w-0">
                                            <LeaderboardAvatar entry={entry} />
                                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                              <span className="font-semibold truncate">
                                                {entry.display_name}
                                              </span>
                                              {entry.is_current_user && (
                                                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                                                  You
                                                </span>
                                              )}
                                              {entry.role === 'owner' && (
                                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                                  Owner
                                                </span>
                                              )}
                                            </div>
                                          </div>
                                        </td>

                                        <td className="flex md:table-cell items-center justify-between md:py-3 md:px-4 text-xs sm:text-sm font-medium whitespace-nowrap">
                                          <span className="md:hidden text-[var(--text-muted)] inline-flex items-center gap-1">
                                            <Timer className="w-3.5 h-3.5" aria-hidden="true" />
                                            Weekly focus
                                          </span>
                                          <span>{entry.weekly_focus_minutes} min</span>
                                        </td>

                                        <td className="flex md:table-cell items-center justify-between md:py-3 md:px-4 text-xs sm:text-sm font-medium whitespace-nowrap">
                                          <span className="md:hidden text-[var(--text-muted)] inline-flex items-center gap-1">
                                            <GraduationCap className="w-3.5 h-3.5" aria-hidden="true" />
                                            Enrolled mastery
                                          </span>
                                          <span>{entry.mastery_percent}%</span>
                                        </td>

                                        <td className="flex md:table-cell items-center justify-between md:py-3 md:px-4 text-xs sm:text-sm font-medium whitespace-nowrap">
                                          <span className="md:hidden text-[var(--text-muted)] inline-flex items-center gap-1">
                                            <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                                            Study streak
                                          </span>
                                          <span>{entry.streak_days} days</span>
                                        </td>

                                        <td className="flex md:table-cell items-center justify-between md:py-3 md:px-4 text-xs sm:text-sm font-medium whitespace-nowrap">
                                          <span className="md:hidden text-[var(--text-muted)] inline-flex items-center gap-1">
                                            <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                                            Mock exams
                                          </span>
                                          <span>{entry.mock_exams_completed}</span>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
