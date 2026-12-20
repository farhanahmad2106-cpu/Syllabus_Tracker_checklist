import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  BarChart2,
  Bell,
  BookOpen,
  Bot,
  Cpu,
  Edit2,
  ExternalLink,
  FileCheck,
  Globe,
  GraduationCap,
  LogIn,
  Menu,
  Monitor,
  Moon,
  PanelLeftClose,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { CommandPalette } from './components/CommandPalette';
import { ConfirmDelete } from './components/ConfirmDelete';
import { ElectiveOnboardingModal } from './components/ElectiveOnboardingModal';
import { EmptyState } from './components/EmptyState';
import { ErrorMessage } from './components/ErrorMessage';
import { ExportMenu } from './components/ExportMenu';
import { FileUpload } from './components/FileUpload';
import { OfflineStatusBanner } from './components/OfflineStatusBanner';
import { PomodoroTimerBar } from './components/PomodoroTimerBar';
import { ProgressBar } from './components/ProgressBar';
import { getSemesterSubjects, isSubjectEnrolled, SyllabusTree } from './components/SyllabusTree';
import { TopicNotesDrawer } from './components/TopicNotesDrawer';
import { TopicResourcesModal } from './components/TopicResourcesModal';
import { GoogleLoginModal } from './components/GoogleLoginModal';
import { AuthProvider, useAuth } from './context/AuthContext';

// Phase 16 Cycle C: Lazy-loaded secondary components & modal code-splitting
const AcademicPlanModal = React.lazy(() =>
  import('./components/AcademicPlanModal').then((m) => ({ default: m.AcademicPlanModal }))
);
const AnalyticsDashboard = React.lazy(() =>
  import('./components/AnalyticsDashboard').then((m) => ({ default: m.AnalyticsDashboard }))
);
const CompareSyllabiModal = React.lazy(() =>
  import('./components/CompareSyllabiModal').then((m) => ({ default: m.CompareSyllabiModal }))
);
const FlashcardDeckModal = React.lazy(() =>
  import('./components/FlashcardDeckModal').then((m) => ({ default: m.FlashcardDeckModal }))
);
const PracticeQuestionsModal = React.lazy(() =>
  import('./components/PracticeQuestionsModal').then((m) => ({ default: m.PracticeQuestionsModal }))
);
const MockExamModal = React.lazy(() =>
  import('./components/MockExamModal').then((m) => ({ default: m.MockExamModal }))
);
const StudyAssistantDrawer = React.lazy(() =>
  import('./components/StudyAssistantDrawer').then((m) => ({ default: m.StudyAssistantDrawer }))
);
const SharedSyllabusView = React.lazy(() =>
  import('./components/SharedSyllabusView').then((m) => ({ default: m.SharedSyllabusView }))
);
const RemindersSettingsModal = React.lazy(() =>
  import('./components/RemindersSettingsModal').then((m) => ({ default: m.RemindersSettingsModal }))
);
const ProgressReportModal = React.lazy(() =>
  import('./components/ProgressReportModal').then((m) => ({ default: m.ProgressReportModal }))
);
const StudyGroupsModal = React.lazy(() =>
  import('./components/StudyGroupsModal').then((m) => ({ default: m.StudyGroupsModal }))
);
import { useOfflineSync } from './hooks/useOfflineSync';
import { usePomodoroTimer } from './hooks/usePomodoroTimer';
import { useSmartReminders } from './hooks/useSmartReminders';
import { useSyllabus } from './hooks/useSyllabus';
import { useTheme } from './hooks/useTheme';
import {
  downloadExportMarkdown,
  fetchAcademicPlan,
  fetchDueRevisions,
  updateSubjectAcademicPlan,
} from './lib/api';
import { enqueueMutation } from './lib/offlineStore';
import {
  registerIncomingShareListener,
  registerNativeBackButton,
  syncNativeStatusBar,
} from './lib/nativeBridge';
import type {
  AcademicPlanResponse,
  Subject,
  SubjectAcademicPlanItem,
  SubjectAcademicPlanUpdate,
} from './types/syllabus';


export const DashboardApp: React.FC = () => {
  const { user, isAuthenticated, unclaimedCount } = useAuth();
  const refreshOfflineStatsRef = useRef<(() => Promise<void>) | null>(null);

  const {
    syllabi,
    activeSyllabus,
    pacingData,
    health,
    isLoading,
    isUploading,
    uploadProgress,
    isMutating,
    error,
    clearError,
    refreshList,
    refreshHealth,
    selectSyllabus,
    uploadFile,
    ingestUrl,
    cancelUpload,
    handleToggleLeaf,
    handleToggleBranch,
    handleRename,
    handleDelete,
    handleSetDeadline,
    handleClearDeadline,
    noteLeafIds,
    resourceCounts,
    syllabusNotes,
    syllabusResources,
    activeNoteLeaf,
    activeResourceNode,
    openNoteDrawer,
    closeNoteDrawer,
    handleNoteChange,
    openResourceModal,
    closeResourceModal,
    handleResourceCountChange,
    questionCounts,
    handleQuestionCountChange,
    reviewData,
    showElectiveModal,
    openElectiveModal,
    closeElectiveModal,
    handleFinalizeEnrollment,
  } = useSyllabus({
    userId: user?.id,
    onOfflineMutationEnqueued: () => {
      refreshOfflineStatsRef.current?.();
    },
  });

  const { theme, resolvedTheme, setTheme } = useTheme();

  const {
    isOnline,
    syncStatus,
    pendingCount,
    conflicts,
    lastSyncError,
    triggerSync,
    resolveConflict,
    dismissError: dismissSyncError,
    refreshStats: refreshOfflineStats,
  } = useOfflineSync({
    userId: user?.id,
    onSyncComplete: (syllabusIds) => {
      refreshList();
      if (activeSyllabus && syllabusIds.includes(activeSyllabus.syllabus.id)) {
        selectSyllabus(activeSyllabus.syllabus.id);
      }
    },
  });

  refreshOfflineStatsRef.current = refreshOfflineStats;

  const prevUnclaimedCountRef = useRef<number>(unclaimedCount);
  const sidebarRef = useRef<HTMLElement>(null);
  const sidebarToggleBtnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isAuthenticated && prevUnclaimedCountRef.current > 0 && unclaimedCount === 0) {
      refreshList();
    }
    prevUnclaimedCountRef.current = unclaimedCount;
  }, [isAuthenticated, unclaimedCount, refreshList]);

  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editedTitle, setEditedTitle] = useState('');
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  useEffect(() => {
    if (!isSidebarOpen && sidebarRef.current?.contains(document.activeElement)) {
      sidebarToggleBtnRef.current?.focus();
    }
  }, [isSidebarOpen]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [targetNavNodeId, setTargetNavNodeId] = useState<string | null>(null);
  const [targetNavExcerpt, setTargetNavExcerpt] = useState<string | null>(null);
  const [activeTreeNodeId, setActiveTreeNodeId] = useState<string | null>(null);
  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState<'tree' | 'analytics'>('tree');
  const [isCompareModalOpen, setIsCompareModalOpen] = useState(false);
  const [selectedAcademicSubject, setSelectedAcademicSubject] = useState<Subject | null>(null);
  const [academicPlanData, setAcademicPlanData] = useState<AcademicPlanResponse | null>(null);
  const [isAcademicPlanModalOpen, setIsAcademicPlanModalOpen] = useState(false);
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const [assistantScope, setAssistantScope] = useState<{ leafId?: string | null; leafTitle?: string | null }>({});
  const [activeFlashcardLeaf, setActiveFlashcardLeaf] = useState<{ leafId: string; leafTitle: string } | null>(null);
  const [activeQuestionNode, setActiveQuestionNode] = useState<{ id: string; tier: 'module' | 'subtopic'; title: string } | null>(null);
  const [activeMockExamNode, setActiveMockExamNode] = useState<{ id: string; tier: 'module' | 'subtopic'; title: string } | null>(null);
  const [incomingSharedFile, setIncomingSharedFile] = useState<File | null>(null);
  const [incomingSharedUrl, setIncomingSharedUrl] = useState<string | null>(null);
  const [isRemindersModalOpen, setIsRemindersModalOpen] = useState(false);
  const [isProgressReportOpen, setIsProgressReportOpen] = useState(false);
  const [isStudyGroupsModalOpen, setIsStudyGroupsModalOpen] = useState(false);
  const [activeDueRevisionsCount, setActiveDueRevisionsCount] = useState<number>(0);

  // Phase 15: Global Pomodoro Timer Hook
  const pomodoroTimer = usePomodoroTimer({
    activeSyllabusId: activeSyllabus?.syllabus.id,
    onSessionCompleted: () => {
      refreshList();
    },
  });

  // Phase 13 Cycle C: Register incoming document and share listener
  useEffect(() => {
    const unregister = registerIncomingShareListener(
      (file: File) => {
        setIncomingSharedFile(file);
        setIncomingSharedUrl(null);
        setShowUploadModal(true);
      },
      (url: string) => {
        setIncomingSharedUrl(url);
        setIncomingSharedFile(null);
        setShowUploadModal(true);
      }
    );
    return unregister;
  }, []);

  // Clear active tree node context when syllabus switches
  useEffect(() => {
    setActiveTreeNodeId(null);
    setTargetNavNodeId(null);
    setTargetNavExcerpt(null);
  }, [activeSyllabus?.syllabus.id]);

  // Build map of verified enrolled Tier-4 & Tier-5 nodes for Study Assistant scoping
  const enrolledNodeIndex = useMemo(() => {
    const metaMap = new Map<string, { id: string; title: string; breadcrumb: string }>();
    const validIds = new Set<string>();
    const syl = activeSyllabus?.syllabus;
    if (!syl) return { metaMap, validIds };

    for (const yr of syl.years || []) {
      for (const sem of yr.semesters || []) {
        for (const subj of getSemesterSubjects(sem)) {
          if (!isSubjectEnrolled(subj)) continue;
          const subjLabel = subj.code ? `${subj.code} - ${subj.title}` : subj.title;
          for (const mod of subj.modules || []) {
            validIds.add(mod.id);
            metaMap.set(mod.id, {
              id: mod.id,
              title: mod.title,
              breadcrumb: `${subjLabel} > ${mod.title}`,
            });
            for (const top of mod.topics || []) {
              validIds.add(top.id);
              metaMap.set(top.id, {
                id: top.id,
                title: top.title,
                breadcrumb: `${subjLabel} > ${mod.title} > ${top.title}`,
              });
            }
          }
        }
      }
    }
    return { metaMap, validIds };
  }, [activeSyllabus?.syllabus]);

  const activeNodeMeta = activeTreeNodeId
    ? enrolledNodeIndex.metaMap.get(activeTreeNodeId) || null
    : null;

  // Resolve enclosing Tier-4 Module scope when opening FlashcardDeckModal from a leaf topic
  const activeFlashcardScope = useMemo(() => {
    if (!activeFlashcardLeaf || !activeSyllabus?.syllabus) return null;
    for (const yr of activeSyllabus.syllabus.years || []) {
      for (const sem of yr.semesters || []) {
        for (const subj of getSemesterSubjects(sem)) {
          for (const mod of subj.modules || []) {
            if ((mod.topics || []).some((t) => t.id === activeFlashcardLeaf.leafId)) {
              return { moduleId: mod.id, moduleTitle: mod.title };
            }
          }
        }
      }
    }
    return null;
  }, [activeFlashcardLeaf, activeSyllabus?.syllabus]);

  // Fetch academic plan when active syllabus changes
  useEffect(() => {
    if (activeSyllabus?.syllabus.id) {
      fetchAcademicPlan(activeSyllabus.syllabus.id)
        .then(setAcademicPlanData)
        .catch(() => setAcademicPlanData(null));
    } else {
      setAcademicPlanData(null);
    }
  }, [activeSyllabus?.syllabus.id]);

  const academicPlansMap = useMemo(() => {
    if (!academicPlanData?.subject_plans) return {};
    const map: Record<string, SubjectAcademicPlanItem> = {};
    for (const p of academicPlanData.subject_plans) {
      map[p.subject_id] = p;
    }
    return map;
  }, [academicPlanData]);

  const handleOpenAcademicPlan = (subj: Subject) => {
    setSelectedAcademicSubject(subj);
    setIsAcademicPlanModalOpen(true);
  };

  const handleSaveAcademicPlan = async (
    subjectId: string,
    plan: SubjectAcademicPlanUpdate
  ) => {
    if (!activeSyllabus) return;
    const sylId = activeSyllabus.syllabus.id;

    if (isOnline) {
      const updated = await updateSubjectAcademicPlan(sylId, subjectId, plan);
      setAcademicPlanData(updated);
    } else {
      await enqueueMutation({
        userId: user?.id,
        syllabusId: sylId,
        type: 'SAVE_ACADEMIC_PLAN',
        payload: { subjectId, plan },
      });
      refreshOfflineStatsRef.current?.();
      // Optimistically update local state
      setAcademicPlanData((prev) => {
        if (!prev) return prev;
        const newPlans = prev.subject_plans.map((p) => {
          if (p.subject_id === subjectId) {
            const eff =
              plan.credit_override !== undefined && plan.credit_override !== null
                ? plan.credit_override
                : p.declared_credits;
            return {
              ...p,
              credit_override: plan.credit_override,
              target_grade_points: plan.target_grade_points,
              grade_scale: plan.grade_scale || p.grade_scale,
              effective_credits: eff,
              is_gpa_eligible: Boolean(eff && eff > 0 && plan.target_grade_points !== null),
            };
          }
          return p;
        });
        return {
          ...prev,
          subject_plans: newPlans,
        };
      });
    }
  };


  // Synchronize native status bar appearance with resolved theme
  useEffect(() => {
    syncNativeStatusBar(resolvedTheme).catch(() => {});
  }, [resolvedTheme]);

  // Handle hardware back button on native Android with priority overlay hierarchy
  useEffect(() => {
    const unregister = registerNativeBackButton(() => {
      // Priority 1: Global command palette
      if (isCommandPaletteOpen) {
        setIsCommandPaletteOpen(false);
        return true;
      }
      // Priority 1.5: Compare syllabi modal
      if (isCompareModalOpen) {
        setIsCompareModalOpen(false);
        return true;
      }
      // Priority 1.6: Academic plan modal
      if (isAcademicPlanModalOpen) {
        setIsAcademicPlanModalOpen(false);
        return true;
      }
      // Priority 1.7: Study Assistant drawer
      if (isAssistantOpen) {
        setIsAssistantOpen(false);
        return true;
      }
      // Priority 1.8: Flashcard deck modal
      if (activeFlashcardLeaf !== null) {
        setActiveFlashcardLeaf(null);
        return true;
      }
      // Priority 1.9: Mock Exam modal
      if (activeMockExamNode !== null) {
        setActiveMockExamNode(null);
        return true;
      }
      // Priority 1.10: Practice questions modal
      if (activeQuestionNode !== null) {
        setActiveQuestionNode(null);
        return true;
      }
      // Priority 2: Confirm delete modal
      if (deletingId !== null) {
        setDeletingId(null);
        return true;
      }
      // Priority 3: Topic note drawer
      if (activeNoteLeaf) {
        closeNoteDrawer();
        return true;
      }
      // Priority 4: Topic resources modal
      if (activeResourceNode) {
        closeResourceModal();
        return true;
      }
      // Priority 5: Upload modal
      if (showUploadModal) {
        setShowUploadModal(false);
        setIncomingSharedFile(null);
        setIncomingSharedUrl(null);
        return true;
      }
      // Priority 6: Elective onboarding modal
      if (showElectiveModal) {
        closeElectiveModal();
        return true;
      }
      // Priority 7: Mobile sidebar drawer (when open on screens < 768px)
      if (isSidebarOpen && typeof window !== 'undefined' && window.innerWidth < 768) {
        setIsSidebarOpen(false);
        return true;
      }
      return false;
    });

    return unregister;
  }, [
    isCommandPaletteOpen,
    isCompareModalOpen,
    isAcademicPlanModalOpen,
    isAssistantOpen,
    activeFlashcardLeaf,
    deletingId,
    activeNoteLeaf,
    closeNoteDrawer,
    activeResourceNode,
    closeResourceModal,
    showUploadModal,
    showElectiveModal,
    closeElectiveModal,
    isSidebarOpen,
  ]);

  const isMac = useMemo(() => {
    return typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || '');
  }, []);

  // Canonical deduplication at presentation layer by document ID
  const uniqueSyllabi = useMemo(() => {
    const seen = new Set<string>();
    return syllabi.filter((s) => {
      if (seen.has(s.id)) return false;
      seen.add(s.id);
      return true;
    });
  }, [syllabi]);

  // Phase 18 Cycle B (ii): Spaced-Repetition Smart Notifications & Exam Reminders
  useEffect(() => {
    if (!activeSyllabus?.syllabus?.id) {
      setActiveDueRevisionsCount(0);
      return;
    }
    let isSubscribed = true;
    fetchDueRevisions(activeSyllabus.syllabus.id)
      .then((res) => {
        if (isSubscribed && res) {
          setActiveDueRevisionsCount(res.total_due ?? 0);
        }
      })
      .catch(() => {
        if (isSubscribed) setActiveDueRevisionsCount(0);
      });
    return () => {
      isSubscribed = false;
    };
  }, [activeSyllabus?.syllabus?.id]);

  const reminderSyllabi = useMemo(() => {
    if (!activeSyllabus) {
      return uniqueSyllabi.map((s) => ({
        id: s.id,
        title: s.title,
      }));
    }
    return [
      {
        id: activeSyllabus.syllabus.id,
        title: activeSyllabus.syllabus.title,
        deadlines: pacingData,
        syllabus: activeSyllabus.syllabus,
        completedLeafIds: activeSyllabus.completed_leaf_ids,
        dueRevisionsCount: activeDueRevisionsCount,
      },
      ...uniqueSyllabi
        .filter((s) => s.id !== activeSyllabus.syllabus.id)
        .map((s) => ({ id: s.id, title: s.title })),
    ];
  }, [activeSyllabus, pacingData, uniqueSyllabi, activeDueRevisionsCount]);

  const smartReminders = useSmartReminders({
    userId: user?.id,
    syllabi: reminderSyllabi,
  });

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    const minSpinPromise = new Promise((resolve) => setTimeout(resolve, 600));
    try {
      await Promise.all([refreshList(), refreshHealth(), minSpinPromise]);
    } catch (err) {
      console.error('Failed to refresh data', err);
    } finally {
      setIsRefreshing(false);
    }
  };

  const startRename = () => {
    if (activeSyllabus) {
      setEditedTitle(activeSyllabus.syllabus.title);
      setIsEditingTitle(true);
    }
  };

  const saveRename = async () => {
    if (editedTitle.trim() && editedTitle !== activeSyllabus?.syllabus.title) {
      await handleRename(editedTitle.trim());
    }
    setIsEditingTitle(false);
  };

  const handleQuickExportMarkdown = async () => {
    if (!activeSyllabus) return;
    try {
      await downloadExportMarkdown(
        activeSyllabus.syllabus.id,
        {
          include_notes: true,
          include_resources: true,
          include_pacing: true,
          enrolled_only: true,
        }
      );
    } catch (err) {
      console.error('Failed to export markdown', err);
    }
  };

  const handleDeepNavigate = (nodeId: string, excerpt?: string) => {
    setActiveWorkspaceTab('tree');
    setTargetNavNodeId(nodeId);
    setTargetNavExcerpt(excerpt ?? null);
    setActiveTreeNodeId(nodeId);
  };

  const handleCrossSyllabusNavigate = useCallback(
    (targetSyllabusId: string, nodeId: string) => {
      if (activeSyllabus?.syllabus.id !== targetSyllabusId) {
        selectSyllabus(targetSyllabusId);
      }
      setActiveWorkspaceTab('tree');
      setTargetNavNodeId(nodeId);
    },
    [activeSyllabus, selectSyllabus]
  );

  return (
    <div className="h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col font-sans overflow-hidden transition-colors duration-200">
      {/* Top Navigation Bar */}
      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/90 backdrop-blur shrink-0 z-30 px-3 sm:px-4 lg:px-8 py-2.5 sm:py-3 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 sm:gap-4 transition-colors">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 sm:flex-initial">
          {/* Sidebar Drawer Toggle Button */}
          <button
            ref={sidebarToggleBtnRef}
            type="button"
            data-testid="sidebar-toggle-btn"
            onClick={() => setIsSidebarOpen((prev) => !prev)}
            aria-expanded={isSidebarOpen}
            aria-controls="syllabus-sidebar"
            aria-label={isSidebarOpen ? 'Collapse sidebar drawer' : 'Expand sidebar drawer'}
            className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors focus:outline-hidden focus:ring-2 focus:ring-emerald-500/50 shrink-0"
          >
            {isSidebarOpen ? (
              <PanelLeftClose className="w-5 h-5" />
            ) : (
              <Menu className="w-5 h-5" />
            )}
          </button>

          <div className="p-2 bg-gradient-to-tr from-emerald-600 to-teal-500 rounded-xl text-gray-950 shadow-[0_0_15px_rgba(16,185,129,0.3)] shrink-0">
            <GraduationCap className="w-5 h-5 font-bold" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2 truncate">
              <span>Syllabus Tracker</span>
              <span className="hidden md:inline-block text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                Local-First
              </span>
            </h1>
            <p className="text-[11px] text-[var(--text-muted)] truncate hidden sm:block">Hierarchical Curriculum & Progress Engine</p>
          </div>
        </div>

        {/* Center: Command Palette Trigger Button */}
        <div className="flex-1 max-w-md mx-2 hidden md:block">
          <button
            type="button"
            data-testid="global-search-trigger"
            onClick={() => setIsCommandPaletteOpen(true)}
            aria-label={`Search curriculum (${isMac ? 'Cmd+K' : 'Ctrl+K'})`}
            className="w-full flex items-center justify-between px-3.5 py-1.5 text-xs rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-all cursor-pointer shadow-xs focus:outline-hidden focus:ring-2 focus:ring-emerald-500/50"
          >
            <div className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Search courses, topics, notes...</span>
            </div>
            <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
              {isMac ? '⌘K' : 'Ctrl+K'}
            </kbd>
          </button>
        </div>

        {/* Right Actions: Mobile search, Theme selector, Diagnostic Badge, Refresh, Import */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 flex-wrap w-full sm:w-auto justify-start sm:justify-end min-w-0">
          {/* Mobile search trigger */}
          <button
            type="button"
            data-testid="mobile-search-trigger"
            onClick={() => setIsCommandPaletteOpen(true)}
            aria-label="Open search and command palette"
            className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] md:hidden transition-colors border border-[var(--border-subtle)]"
          >
            <Search className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </button>

          {/* Pomodoro Focus Timer Bar */}
          <PomodoroTimerBar
            timer={pomodoroTimer}
            activeSyllabus={activeSyllabus?.syllabus}
            onMarkTopicComplete={(leafId) => handleToggleLeaf(leafId, true)}
          />

          {/* Accessible Three-Way Theme Control */}
          <div
            role="radiogroup"
            aria-label="Select color theme"
            className="flex items-center p-0.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] shrink-0"
          >
            <button
              type="button"
              role="radio"
              data-testid="theme-btn-light"
              aria-checked={theme === 'light'}
              onClick={() => setTheme('light')}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                theme === 'light'
                  ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400 font-semibold shadow-xs'
                  : 'hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
              title="Light theme"
              aria-label="Light theme"
            >
              <Sun className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              role="radio"
              data-testid="theme-btn-dark"
              aria-checked={theme === 'dark'}
              onClick={() => setTheme('dark')}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                theme === 'dark'
                  ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-semibold shadow-xs'
                  : 'hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
              title="Dark theme"
              aria-label="Dark theme"
            >
              <Moon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              role="radio"
              data-testid="theme-btn-system"
              aria-checked={theme === 'system'}
              onClick={() => setTheme('system')}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                theme === 'system'
                  ? 'bg-blue-500/20 text-blue-600 dark:text-blue-400 font-semibold shadow-xs'
                  : 'hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
              title="System theme"
              aria-label="System theme"
            >
              <Monitor className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* AI Provider Health Badge */}
          {(() => {
            const provider = health?.provider;
            const isReachable = provider
              ? provider.is_reachable
              : health?.provider_status
                ? health.provider_status.is_reachable
                : Boolean(health?.ollama?.is_reachable);

            const providerName = provider?.name ?? health?.active_provider ?? 'ollama';
            const normalizedName = providerName.toLowerCase();

            let badgeLabel: string;
            if (provider) {
              if (isReachable) {
                if (normalizedName === 'openai') {
                  badgeLabel = 'Cloud AI: Connected';
                } else if (normalizedName === 'ollama') {
                  badgeLabel = `Ollama: ${health?.ollama?.resolved_model || 'Ready'}`;
                } else if (normalizedName === 'rule_based') {
                  badgeLabel = 'Parser: Rule-Based';
                } else {
                  badgeLabel = `${provider.name}: Online`;
                }
              } else {
                badgeLabel = `${provider.name || 'AI'}: Offline (Rule fallback)`;
              }
            } else if (health?.provider_status) {
              badgeLabel = isReachable
                ? normalizedName === 'openai'
                  ? 'Cloud AI: Connected'
                  : `Ollama: ${health?.ollama?.resolved_model || 'Ready'}`
                : `${providerName}: Offline (Rule fallback)`;
            } else {
              badgeLabel = health?.ollama?.is_reachable
                ? `Ollama: ${health.ollama.resolved_model || 'Ready'}`
                : 'Ollama: Offline (Rule fallback)';
            }

            const badgeTitle =
              provider?.message ||
              health?.provider_status?.message ||
              health?.ollama?.message ||
              'Checking AI provider...';

            return (
              <div
                className={`hidden lg:flex items-center gap-1.5 px-3 py-1 text-xs rounded-full border transition-all ${
                  isReachable
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-300'
                    : 'bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-300'
                }`}
                title={badgeTitle}
              >
                <Cpu className="w-3.5 h-3.5" />
                <span>{badgeLabel}</span>
              </div>
            );
          })()}

          {/* Smart Reminders Toolbar Button */}
          <button
            type="button"
            data-testid="header-reminders-btn"
            onClick={() => setIsRemindersModalOpen(true)}
            className="relative p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-xl hover:bg-[var(--bg-surface-hover)] transition-colors border border-[var(--border-subtle)] focus:outline-hidden focus:ring-2 focus:ring-emerald-500/50 cursor-pointer"
            title={`Study & Exam Reminders (${smartReminders.scheduledCount} scheduled)`}
            aria-label={`Study & Exam Reminders, ${smartReminders.scheduledCount} scheduled`}
          >
            <Bell className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            {smartReminders.preferences.enabled && smartReminders.scheduledCount > 0 && (
              <span
                data-testid="reminders-count-badge"
                className="absolute -top-1 -right-1 flex items-center justify-center min-w-4 h-4 px-1 text-[10px] font-bold text-white bg-emerald-600 rounded-full shadow-xs"
              >
                {smartReminders.scheduledCount > 9 ? '9+' : smartReminders.scheduledCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className={`p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-xl hover:bg-[var(--bg-surface-hover)] transition-colors focus:outline-hidden focus:ring-2 focus:ring-emerald-500/50 ${
              isRefreshing ? 'cursor-not-allowed opacity-75' : ''
            }`}
            title="Refresh database and health"
            aria-label="Refresh data"
          >
            <RefreshCw
              className={`w-4 h-4 transition-transform ${
                isRefreshing ? 'animate-spin text-emerald-500' : ''
              }`}
            />
          </button>

          {activeSyllabus && (
            <button
              type="button"
              data-testid="ask-ai-header-btn"
              onClick={() => {
                setAssistantScope({});
                setIsAssistantOpen(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 transition-all cursor-pointer"
              title="Ask AI Study Assistant about your curriculum"
              aria-label="Ask AI Study Assistant"
            >
              <Bot className="w-3.5 h-3.5" />
              <span>Ask AI</span>
            </button>
          )}

          {uniqueSyllabi.length >= 2 && (
            <button
              type="button"
              data-testid="compare-syllabi-header-btn"
              onClick={() => setIsCompareModalOpen(true)}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 transition-all cursor-pointer"
              title="Compare 2 to 4 syllabi"
              aria-label="Compare multiple syllabi"
            >
              <Scale className="w-3.5 h-3.5" />
              <span>Compare</span>
            </button>
          )}

          <button
            type="button"
            data-testid="study-groups-header-btn"
            onClick={() => setIsStudyGroupsModalOpen(true)}
            className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-xl text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 transition-all cursor-pointer"
            title="Peer Study Groups & Accountability Leaderboards"
            aria-label="Study Groups"
          >
            <Users className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Study Groups</span>
          </button>

          <button
            type="button"
            data-testid="import-syllabus-btn"
            onClick={() => setShowUploadModal(true)}
            aria-label="Import Syllabus"
            title="Import Syllabus"
            className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white dark:text-gray-950 shadow-[0_0_15px_rgba(16,185,129,0.3)] transition-all cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-emerald-400"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Import Syllabus</span>
          </button>

          {/* User Account / Google Sign-In */}
          <button
            type="button"
            data-testid="user-auth-btn"
            onClick={() => setIsLoginModalOpen(true)}
            className={`min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all cursor-pointer ${
              isAuthenticated
                ? 'border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400 hover:bg-blue-500/20'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
            }`}
            title={isAuthenticated ? `Signed in as ${user?.name || user?.email}` : 'Sign in with Google'}
            aria-label={isAuthenticated ? 'Account Profile' : 'Sign in with Google'}
          >
            {isAuthenticated && user?.picture_url ? (
              <img
                src={user.picture_url}
                alt={user.name}
                className="w-4 h-4 rounded-full border border-blue-400"
              />
            ) : isAuthenticated && user ? (
              <div className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center text-[9px] font-bold">
                {user.name?.charAt(0).toUpperCase() || 'U'}
              </div>
            ) : (
              <LogIn className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">
              {isAuthenticated ? user?.name?.split(' ')[0] || 'Account' : 'Sign In'}
            </span>
            {unclaimedCount > 0 && isAuthenticated && (
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
            )}
          </button>
        </div>
      </header>

      {/* Offline Status & Synchronization Banner */}
      <OfflineStatusBanner
        isOnline={isOnline}
        syncStatus={syncStatus}
        pendingCount={pendingCount}
        conflicts={conflicts}
        lastError={lastSyncError}
        onRetry={triggerSync}
        onDismissError={dismissSyncError}
        onResolveConflict={resolveConflict}
      />

      {/* Unclaimed Legacy Syllabi Banner */}
      {isAuthenticated && unclaimedCount > 0 && (
        <div
          role="region"
          aria-label="Unclaimed syllabi banner"
          className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/30 text-amber-700 dark:text-amber-300 flex items-center justify-between text-xs transition-colors shrink-0"
        >
          <div className="flex items-center gap-2">
            <FileCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              You have <strong>{unclaimedCount}</strong> legacy syllabus document{unclaimedCount > 1 ? 's' : ''} available to claim to your Google account.
            </span>
          </div>
          <button
            type="button"
            data-testid="claim-legacy-banner-btn"
            onClick={() => setIsLoginModalOpen(true)}
            className="px-3 py-1 text-[11px] font-semibold bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white rounded-md shadow-xs transition-colors shrink-0 cursor-pointer"
          >
            Claim Now
          </button>
        </div>
      )}

      {/* Main Layout Area */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Mobile Backdrop Overlay */}
        {isSidebarOpen && (
          <div
            className="fixed inset-0 z-30 bg-black/60 backdrop-blur-xs md:hidden"
            onClick={() => setIsSidebarOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Collapsible Sidebar Drawer */}
        <aside
          ref={sidebarRef}
          id="syllabus-sidebar"
          aria-label="Document Navigation Sidebar"
          inert={!isSidebarOpen ? true : undefined}
          className={`flex flex-col min-h-0 bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] transition-all duration-300 ease-in-out motion-reduce:transition-none z-40 md:z-20 ${
            // Mobile positioning: fixed full-height drawer
            'fixed md:static inset-y-0 left-0 ' +
            (isSidebarOpen
              ? 'w-80 max-w-[88vw] opacity-100 visible translate-x-0'
              : 'w-80 -translate-x-full opacity-0 invisible md:translate-x-0 md:w-0 md:p-0 md:border-none pointer-events-none overflow-hidden')
          }`}
        >
          {/* Sidebar Header */}
          <div className="p-4 border-b border-[var(--border-hairline)] shrink-0 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Documents ({uniqueSyllabi.length})
              </span>
              {uniqueSyllabi.length >= 2 && (
                <button
                  type="button"
                  data-testid="compare-syllabi-sidebar-btn"
                  onClick={() => setIsCompareModalOpen(true)}
                  className="px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/20 rounded-md transition-colors flex items-center gap-1 cursor-pointer"
                  title="Compare multiple syllabi"
                >
                  <Scale className="w-3 h-3" />
                  <span>Compare</span>
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setIsSidebarOpen(false)}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] md:hidden rounded-lg"
              aria-label="Dismiss sidebar drawer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Independently Scrollable Document List */}
          <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-2 custom-scrollbar">
            {uniqueSyllabi.length === 0 ? (
              <div className="p-4 text-center border border-dashed border-[var(--border-subtle)] rounded-xl space-y-2">
                <BookOpen className="w-6 h-6 text-[var(--text-muted)] mx-auto" />
                <p className="text-xs text-[var(--text-secondary)]">No syllabus loaded yet.</p>
                <button
                  type="button"
                  onClick={() => setShowUploadModal(true)}
                  className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  Upload your first syllabus
                </button>
              </div>
            ) : (
              uniqueSyllabi.map((s) => {
                const isSelected = activeSyllabus?.syllabus.id === s.id;
                const displayFileName = s.source_filename || s.title;

                return (
                  <div
                    key={s.id}
                    data-testid={`sidebar-item-${s.id}`}
                    onClick={() => selectSyllabus(s.id)}
                    className={`p-3 rounded-xl border cursor-pointer transition-all ${
                      isSelected
                        ? 'border-emerald-500/60 bg-emerald-500/10 shadow-[0_0_12px_rgba(16,185,129,0.15)]'
                        : 'border-[var(--border-hairline)] hover:border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/50 hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h4
                          className="text-sm font-medium text-[var(--text-primary)] truncate"
                          title={displayFileName}
                        >
                          {displayFileName}
                        </h4>
                        {s.title && s.title !== displayFileName && (
                          <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5" title={s.title}>
                            {s.title}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeletingId(s.id);
                        }}
                        className="text-[var(--text-muted)] hover:text-red-500 p-1 rounded transition-colors shrink-0"
                        title={`Delete ${displayFileName}`}
                        aria-label={`Delete ${displayFileName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="mt-2.5 space-y-1">
                      <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                        <span className="tabular-nums">
                          {s.progress.completed_leaves} / {s.progress.total_leaves} topics
                        </span>
                        <span className="tabular-nums font-medium">{s.progress.progress_percent}%</span>
                      </div>
                      <ProgressBar progress={s.progress} size="sm" showLabel={false} />
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Sidebar Footer */}
          <div className="p-3 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)] space-y-1 shrink-0">
            <p>Verifiable Local-First Architecture</p>
            <p>SQLite WAL &bull; Ollama Local LLM &bull; Radix UI</p>
          </div>
        </aside>

        {/* Content Area with Independent Scrolling */}
        <main className="min-h-0 flex-1 overflow-y-auto p-4 lg:p-8 space-y-6 custom-scrollbar bg-[var(--bg-canvas)]">
          {error && <ErrorMessage message={error} onDismiss={clearError} />}

          {isLoading ? (
            <div className="h-64 flex items-center justify-center text-[var(--text-muted)] gap-2">
              <RefreshCw className="w-5 h-5 animate-spin text-emerald-500" />
              <span>Loading syllabus hierarchy...</span>
            </div>
          ) : activeSyllabus ? (
            <div className="max-w-5xl mx-auto space-y-6">
              {/* Syllabus Header Card: Document Heading is Outside Academic Checkbox Hierarchy */}
              <div className="p-5 sm:p-6 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    {isEditingTitle ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editedTitle}
                          onChange={(e) => setEditedTitle(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && saveRename()}
                          className="px-3 py-1 text-base sm:text-lg font-bold bg-[var(--bg-surface-elevated)] border border-emerald-500 rounded-lg text-[var(--text-primary)] focus:outline-hidden w-full"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={saveRename}
                          className="px-3 py-1 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-500 cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsEditingTitle(false)}
                          className="px-3 py-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] truncate">
                          {activeSyllabus.syllabus.source_filename || activeSyllabus.syllabus.title}
                        </h2>
                        {activeSyllabus.syllabus.source_filename &&
                          activeSyllabus.syllabus.title &&
                          activeSyllabus.syllabus.title !==
                            activeSyllabus.syllabus.source_filename && (
                            <span className="text-xs px-2 py-0.5 rounded bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                              {activeSyllabus.syllabus.title}
                            </span>
                          )}
                        {activeSyllabus.syllabus.source_type === 'url' && (
                          <span
                            data-testid="web-source-badge"
                            className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-teal-500/10 text-teal-600 dark:text-teal-300 border border-teal-500/20 font-medium"
                          >
                            <Globe className="w-3 h-3 text-teal-500" />
                            <span>Web Source</span>
                            {activeSyllabus.syllabus.source_url && (
                              <a
                                href={activeSyllabus.syllabus.source_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-teal-500 hover:text-teal-600 ml-0.5 inline-flex items-center"
                                title="Open original syllabus web page"
                                aria-label="Open original syllabus web page"
                              >
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            )}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={startRename}
                          className="text-[var(--text-muted)] hover:text-emerald-500 p-1 rounded-lg hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                          title="Rename syllabus"
                          aria-label="Rename syllabus"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                    <p className="text-xs text-[var(--text-muted)] mt-1">
                      File: {activeSyllabus.syllabus.source_filename} &bull; Schema v
                      {activeSyllabus.syllabus.schema_version}
                    </p>
                  </div>

                  {/* Actions for Desktop and Mobile */}
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {/* Desktop actions: inline */}
                    <div className="hidden sm:flex items-center gap-2">
                      <ExportMenu
                        syllabusId={activeSyllabus.syllabus.id}
                        syllabusTitle={activeSyllabus.syllabus.title}
                        onOpenProgressReport={() => setIsProgressReportOpen(true)}
                        onRestoreSuccess={(newId) => {
                          selectSyllabus(newId);
                          refreshList();
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => openElectiveModal(activeSyllabus.syllabus.id)}
                        className="px-3 py-1.5 text-xs text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10 border border-indigo-500/30 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
                        title="Manage elective course enrollment"
                      >
                        <GraduationCap className="w-3.5 h-3.5" />
                        <span>Configure Electives</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingId(activeSyllabus.syllabus.id)}
                        className="px-3 py-1.5 text-xs text-red-600 dark:text-red-400 hover:bg-red-500/10 border border-red-500/30 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Document</span>
                      </button>
                    </div>

                    {/* Mobile responsive: compact action buttons with accessible touch targets */}
                    <div className="flex sm:hidden items-center gap-2 w-full justify-between pt-1 flex-wrap">
                      <ExportMenu
                        syllabusId={activeSyllabus.syllabus.id}
                        syllabusTitle={activeSyllabus.syllabus.title}
                        onOpenProgressReport={() => setIsProgressReportOpen(true)}
                        onRestoreSuccess={(newId) => {
                          selectSyllabus(newId);
                          refreshList();
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => openElectiveModal(activeSyllabus.syllabus.id)}
                        className="min-h-[44px] px-3 py-2 text-indigo-500 hover:bg-indigo-500/10 border border-indigo-500/30 rounded-xl transition-colors flex items-center gap-1.5 text-xs cursor-pointer"
                        title="Configure Electives"
                        aria-label="Configure Electives"
                      >
                        <GraduationCap className="w-4 h-4" />
                        <span className="text-[11px] font-medium">Electives</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingId(activeSyllabus.syllabus.id)}
                        className="min-h-[44px] px-3 py-2 text-red-500 hover:bg-red-500/10 border border-red-500/30 rounded-xl transition-colors flex items-center gap-1.5 text-xs cursor-pointer"
                        title="Delete Document"
                        aria-label="Delete Document"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span className="text-[11px] font-medium">Delete</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Global Progress Bar */}
                <div className="pt-2 border-t border-[var(--border-hairline)]">
                  <ProgressBar
                    progress={activeSyllabus.progress}
                    size="lg"
                    showLabel={true}
                    labelPrefix="Overall Curriculum Progress"
                  />
                </div>

                {/* Warnings */}
                {activeSyllabus.warnings && activeSyllabus.warnings.length > 0 && (
                  <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-xs text-amber-600 dark:text-amber-300 space-y-1">
                    <p className="font-semibold text-amber-600 dark:text-amber-400">Provenance & Extraction Notes:</p>
                    <ul className="list-disc list-inside space-y-0.5 text-amber-700/80 dark:text-amber-200/80">
                      {activeSyllabus.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Workspace Switcher: Curriculum Tree vs. Analytics & Revision */}
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2 pt-1 gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]">
                  <button
                    type="button"
                    data-testid="workspace-tab-tree"
                    onClick={() => setActiveWorkspaceTab('tree')}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
                      activeWorkspaceTab === 'tree'
                        ? 'bg-[var(--bg-surface)] text-emerald-500 shadow-xs border border-[var(--border-subtle)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Curriculum Tree</span>
                  </button>
                  <button
                    type="button"
                    data-testid="workspace-tab-analytics"
                    onClick={() => setActiveWorkspaceTab('analytics')}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
                      activeWorkspaceTab === 'analytics'
                        ? 'bg-[var(--bg-surface)] text-indigo-500 shadow-xs border border-[var(--border-subtle)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <BarChart2 className="w-3.5 h-3.5" />
                    <span>Analytics & Revision</span>
                  </button>
                </div>
              </div>

              {activeWorkspaceTab === 'tree' ? (
                /* 5-Level Syllabus Hierarchy Tree */
                <SyllabusTree
                  syllabus={activeSyllabus.syllabus}
                  completedLeafIds={activeSyllabus.completed_leaf_ids}
                  nodeProgress={activeSyllabus.node_progress}
                  pacingData={pacingData}
                  onSetDeadline={handleSetDeadline}
                  onClearDeadline={handleClearDeadline}
                  onToggleLeaf={handleToggleLeaf}
                  onToggleBranch={handleToggleBranch}
                  isMutating={isMutating}
                  noteLeafIds={noteLeafIds}
                  resourceCounts={resourceCounts}
                  questionCounts={questionCounts}
                  onOpenNote={(id, title) => {
                    setActiveTreeNodeId(id);
                    openNoteDrawer(id, title);
                  }}
                  onOpenResource={openResourceModal}
                  onOpenQuestions={(id, tier, title) => {
                    setActiveTreeNodeId(id);
                    setActiveQuestionNode({ id, tier, title });
                  }}
                  onOpenMockExam={(id, tier, title) => {
                    setActiveTreeNodeId(id);
                    setActiveMockExamNode({ id, tier, title });
                  }}
                  targetNodeId={targetNavNodeId}
                  targetExcerpt={targetNavExcerpt}
                  onTargetNodeNavigated={() => {
                    setTargetNavNodeId(null);
                    setTargetNavExcerpt(null);
                  }}
                  academicPlansMap={academicPlansMap}
                  onOpenAcademicPlan={handleOpenAcademicPlan}
                  onOpenFlashcards={(leafId, leafTitle) => {
                    setActiveTreeNodeId(leafId);
                    setActiveFlashcardLeaf({ leafId, leafTitle });
                  }}
                  onOpenStudyAssistant={(leafId, leafTitle) => {
                    setActiveTreeNodeId(leafId);
                    setAssistantScope({ leafId, leafTitle });
                    setIsAssistantOpen(true);
                  }}
                  onStartFocus={(nodeId, nodeTitle) => {
                    setActiveTreeNodeId(nodeId);
                    pomodoroTimer.start(nodeId, nodeTitle, activeSyllabus.syllabus.id);
                  }}
                />
              ) : (
                <React.Suspense
                  fallback={
                    <div className="p-8 text-center text-xs text-[var(--text-muted)] rounded-xl border border-dashed border-[var(--border-subtle)] flex items-center justify-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin text-indigo-500" />
                      <span>Loading Analytics & Revision Dashboard...</span>
                    </div>
                  }
                >
                  <AnalyticsDashboard
                    syllabusId={activeSyllabus.syllabus.id}
                    syllabusTitle={activeSyllabus.syllabus.title}
                    syllabus={activeSyllabus.syllabus}
                    completedLeafIds={activeSyllabus.completed_leaf_ids}
                    pacingData={pacingData}
                    onOpenNoteDrawer={openNoteDrawer}
                    onOpenResourceModal={openResourceModal}
                    isOnline={isOnline}
                    onReviewCompleted={() => {
                      refreshList();
                    }}
                    academicPlanProp={academicPlanData}
                    onOpenAcademicPlan={handleOpenAcademicPlan}
                    onOpenFlashcards={(leafId, leafTitle) => setActiveFlashcardLeaf({ leafId, leafTitle })}
                    onNavigateToNode={handleDeepNavigate}
                    syllabiList={uniqueSyllabi.map((s) => ({ id: s.id, title: s.title }))}
                    onNavigateToCrossSyllabusNode={handleCrossSyllabusNavigate}
                    onOpenReminders={() => setIsRemindersModalOpen(true)}
                    onOpenProgressReport={() => setIsProgressReportOpen(true)}
                    onOpenStudyGroups={() => setIsStudyGroupsModalOpen(true)}
                    onStartFocus={(nodeId, nodeTitle, _estMins, targetSyllabusId) => {
                      pomodoroTimer.start(
                        nodeId,
                        nodeTitle,
                        targetSyllabusId || activeSyllabus?.syllabus.id
                      );
                    }}
                  />
                </React.Suspense>
              )}
            </div>
          ) : (
            <EmptyState
              title="No Syllabus Selected"
              description="Import an academic curriculum document (PDF, DOCX, DOC, or TXT) to automatically extract the 5-tier hierarchy (Year → Semester → Subject → Module → Topic) and start tracking your study checklist."
              onAction={() => setShowUploadModal(true)}
              actionLabel="Import Syllabus Now"
            />
          )}
        </main>
      </div>

      {/* Global Command Palette */}
      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        syllabus={activeSyllabus?.syllabus || null}
        completedLeafIds={activeSyllabus?.completed_leaf_ids || []}
        pacingData={pacingData}
        notes={syllabusNotes}
        resources={syllabusResources}
        currentTheme={theme}
        onNavigateToNode={handleDeepNavigate}
        onOpenNote={openNoteDrawer}
        onOpenResource={openResourceModal}
        onOpenUpload={() => setShowUploadModal(true)}
        onOpenElectives={() => activeSyllabus && openElectiveModal(activeSyllabus.syllabus.id)}
        onExportMarkdown={handleQuickExportMarkdown}
        onSetTheme={setTheme}
        onOpenStudyAssistant={() => {
          setAssistantScope({});
          setIsAssistantOpen(true);
        }}
      />

      {/* Upload Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-3xl p-6 w-full max-w-lg shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--text-primary)]">Import Syllabus Document</h3>
              <button
                type="button"
                onClick={() => {
                  if (!isUploading) {
                    setShowUploadModal(false);
                    setIncomingSharedFile(null);
                    setIncomingSharedUrl(null);
                  }
                }}
                disabled={isUploading}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 rounded-lg cursor-pointer"
              >
                &times;
              </button>
            </div>

            <FileUpload
              initialFile={incomingSharedFile}
              initialUrl={incomingSharedUrl}
              onUpload={async (file) => {
                await uploadFile(file);
                setShowUploadModal(false);
                setIncomingSharedFile(null);
              }}
              onIngestUrl={async (payload) => {
                await ingestUrl(payload);
                setShowUploadModal(false);
                setIncomingSharedUrl(null);
              }}
              isUploading={isUploading}
              uploadProgress={uploadProgress}
              onCancel={cancelUpload}
            />

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowUploadModal(false);
                  setIncomingSharedFile(null);
                  setIncomingSharedUrl(null);
                }}
                disabled={isUploading}
                className="px-4 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmDelete
        isOpen={Boolean(deletingId)}
        syllabusTitle={
          syllabi.find((s) => s.id === deletingId)?.source_filename ||
          syllabi.find((s) => s.id === deletingId)?.title ||
          'Selected Syllabus'
        }
        onCancel={() => setDeletingId(null)}
        onConfirm={async () => {
          if (deletingId) {
            const id = deletingId;
            setDeletingId(null);
            await handleDelete(id);
          }
        }}
      />

      {/* Elective Enrollment Onboarding Modal */}
      {showElectiveModal && reviewData && (
        <ElectiveOnboardingModal
          isOpen={showElectiveModal}
          syllabusId={reviewData.syllabus_id}
          syllabusTitle={reviewData.title}
          detectedElectives={reviewData.detected_electives}
          electiveGroups={reviewData.elective_groups}
          warnings={reviewData.extraction_warnings}
          onConfirm={handleFinalizeEnrollment}
          onClose={closeElectiveModal}
          isSubmitting={isMutating}
        />
      )}

      {/* Option-B: Topic Notes Drawer */}
      <TopicNotesDrawer
        isOpen={Boolean(activeNoteLeaf)}
        onClose={closeNoteDrawer}
        syllabusId={activeSyllabus?.syllabus.id || ''}
        leafId={activeNoteLeaf?.id || null}
        leafTitle={activeNoteLeaf?.title || ''}
        onNoteChange={handleNoteChange}
      />

      {/* Option-B: Topic / Module Learning Resources Modal */}
      <TopicResourcesModal
        isOpen={Boolean(activeResourceNode)}
        onClose={closeResourceModal}
        syllabusId={activeSyllabus?.syllabus.id || ''}
        nodeId={activeResourceNode?.id || null}
        nodeType={activeResourceNode?.type || 'subtopic'}
        nodeTitle={activeResourceNode?.title || ''}
        onResourceCountChange={handleResourceCountChange}
      />

      {/* Phase 13 Cycle A: Multi-Syllabus Comparison Modal */}
      <React.Suspense fallback={null}>
        {isCompareModalOpen && (
          <CompareSyllabiModal
            isOpen={isCompareModalOpen}
            onClose={() => setIsCompareModalOpen(false)}
            syllabiList={uniqueSyllabi}
            activeSyllabusId={activeSyllabus?.syllabus.id}
            onSelectSyllabus={selectSyllabus}
            onNavigateToNode={handleDeepNavigate}
          />
        )}
      </React.Suspense>

      {/* Phase 13 Cycle A: Academic Plan Configuration Modal */}
      <React.Suspense fallback={null}>
        {selectedAcademicSubject && activeSyllabus && isAcademicPlanModalOpen && (
          <AcademicPlanModal
            isOpen={isAcademicPlanModalOpen}
            onClose={() => {
              setIsAcademicPlanModalOpen(false);
              setSelectedAcademicSubject(null);
            }}
            syllabusId={activeSyllabus.syllabus.id}
            subject={selectedAcademicSubject}
            existingPlan={academicPlansMap[selectedAcademicSubject.id] || null}
            onSavePlan={handleSaveAcademicPlan}
          />
        )}
      </React.Suspense>

      {/* Phase 13 Cycle B / 19 Cycle B: AI Study Assistant Drawer */}
      <React.Suspense fallback={null}>
        {isAssistantOpen && (
          <StudyAssistantDrawer
            isOpen={isAssistantOpen}
            onClose={() => setIsAssistantOpen(false)}
            syllabusId={activeSyllabus?.syllabus.id || ''}
            initialLeafId={assistantScope.leafId}
            initialLeafTitle={assistantScope.leafTitle}
            activeNodeId={activeNodeMeta?.id ?? null}
            activeNodeTitle={activeNodeMeta?.title ?? null}
            activeNodeBreadcrumb={activeNodeMeta?.breadcrumb ?? null}
            validNodeIds={enrolledNodeIndex.validIds}
            onNavigateToNode={handleDeepNavigate}
            onNavigateToLeaf={(leafId) => {
              handleDeepNavigate(leafId);
            }}
          />
        )}
      </React.Suspense>

      {/* Phase 13 Cycle B: Grounded Flashcard Deck Modal */}
      <React.Suspense fallback={null}>
        {activeFlashcardLeaf && activeSyllabus && (
          <FlashcardDeckModal
            isOpen={Boolean(activeFlashcardLeaf)}
            onClose={() => setActiveFlashcardLeaf(null)}
            syllabusId={activeSyllabus.syllabus.id}
            syllabusTitle={activeSyllabus.syllabus.title}
            nodeId={activeFlashcardScope?.moduleId ?? null}
            nodeTitle={activeFlashcardScope?.moduleTitle ?? null}
            leafId={activeFlashcardLeaf.leafId}
            leafTitle={activeFlashcardLeaf.leafTitle}
            onRatingSubmitted={refreshList}
          />
        )}
      </React.Suspense>

      {/* Phase 15 Cycle C: Practice Questions Bank & PYQ Modal */}
      <React.Suspense fallback={null}>
        {activeQuestionNode && activeSyllabus && (
          <PracticeQuestionsModal
            isOpen={Boolean(activeQuestionNode)}
            onClose={() => setActiveQuestionNode(null)}
            syllabusId={activeSyllabus.syllabus.id}
            nodeId={activeQuestionNode.id}
            nodeTitle={activeQuestionNode.title}
            nodeTier={activeQuestionNode.tier}
            onQuestionCountsChange={handleQuestionCountChange}
            onStartMockExam={(nodeId, nodeTier, nodeTitle) => {
              setActiveQuestionNode(null);
              setActiveMockExamNode({ id: nodeId, tier: nodeTier, title: nodeTitle });
            }}
          />
        )}
      </React.Suspense>

      {/* Phase 17 Cycle A: Timed Mock Exam & Automatic Self-Grading Modal */}
      <React.Suspense fallback={null}>
        {activeMockExamNode && activeSyllabus && (
          <MockExamModal
            isOpen={Boolean(activeMockExamNode)}
            onClose={() => setActiveMockExamNode(null)}
            syllabusId={activeSyllabus.syllabus.id}
            targetNodeId={activeMockExamNode.id}
            targetNodeTier={activeMockExamNode.tier}
            targetNodeTitle={activeMockExamNode.title}
            onExamCompleted={() => {
              refreshList();
            }}
          />
        )}
      </React.Suspense>

      {/* Phase 18 Cycle B: Google OAuth & Account Profile Modal */}
      <GoogleLoginModal
        isOpen={isLoginModalOpen}
        onClose={() => setIsLoginModalOpen(false)}
      />

      {/* Phase 18 Cycle B (ii): Smart Study & Exam Reminders Modal */}
      <React.Suspense fallback={null}>
        {isRemindersModalOpen && (
          <RemindersSettingsModal
            isOpen={isRemindersModalOpen}
            onClose={() => setIsRemindersModalOpen(false)}
            reminders={smartReminders}
          />
        )}
      </React.Suspense>

      {/* Phase 19 Cycle C: Semester Progress & Mastery Report Card Modal */}
      <React.Suspense fallback={null}>
        {isProgressReportOpen && activeSyllabus && (
          <ProgressReportModal
            isOpen={isProgressReportOpen}
            onClose={() => setIsProgressReportOpen(false)}
            syllabusId={activeSyllabus.syllabus.id}
            syllabusTitle={activeSyllabus.syllabus.title}
          />
        )}
      </React.Suspense>

      {/* Phase 21 Cycle C: Peer Study Groups & Opt-In Leaderboards Modal */}
      <React.Suspense fallback={null}>
        {isStudyGroupsModalOpen && (
          <StudyGroupsModal
            isOpen={isStudyGroupsModalOpen}
            onClose={() => setIsStudyGroupsModalOpen(false)}
            onOpenSignIn={() => setIsLoginModalOpen(true)}
          />
        )}
      </React.Suspense>
    </div>
  );
};

export const App: React.FC = () => {
  const [shareToken, setShareToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('share');
    } catch {
      return null;
    }
  });

  const handleOpenFullApp = () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('share');
      window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
    } catch {
      // fallback
    }
    setShareToken(null);
  };

  return (
    <AuthProvider>
      {shareToken ? (
        <React.Suspense
          fallback={
            <div className="min-h-screen flex items-center justify-center text-xs text-[var(--text-muted)]">
              Loading shared syllabus...
            </div>
          }
        >
          <SharedSyllabusView
            token={shareToken}
            onOpenFullApp={handleOpenFullApp}
          />
        </React.Suspense>
      ) : (
        <DashboardApp />
      )}
    </AuthProvider>
  );
};

export default App;
