import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  Award,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  FileCheck2,
  GraduationCap,
  Layers,
  RefreshCw,
  Scale,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { compareSyllabi, compareSyllabiAnalysis } from '../lib/api';
import type {
  CurriculumGapItem,
  GapSeverity,
  SyllabusComparisonAnalysisResponse,
  SyllabusComparisonResponse,
  SyllabusSummary,
  TransferMatchStatus,
} from '../types/syllabus';

interface CompareSyllabiModalProps {
  isOpen: boolean;
  onClose: () => void;
  syllabiList: SyllabusSummary[];
  activeSyllabusId?: string | null;
  onSelectSyllabus?: (syllabusId: string) => void;
  onNavigateToNode?: (nodeId: string) => void;
}

export const CompareSyllabiModal: React.FC<CompareSyllabiModalProps> = ({
  isOpen,
  onClose,
  syllabiList,
  activeSyllabusId,
  onSelectSyllabus,
  onNavigateToNode,
}) => {
  const [modalMode, setModalMode] = useState<'transfer' | 'multi_overview'>('transfer');

  // --- Transfer Credit & Gap Analyzer State ---
  const [sourceId, setSourceId] = useState<string>('');
  const [targetId, setTargetId] = useState<string>('');
  const [analysisResult, setAnalysisResult] = useState<SyllabusComparisonAnalysisResponse | null>(null);
  const [isAnalysisLoading, setIsAnalysisLoading] = useState<boolean>(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  // Transfer view sub-tab and gap filter
  const [analyzerSubTab, setAnalyzerSubTab] = useState<'matrix' | 'gaps'>('matrix');
  const [expandedSubjectIds, setExpandedSubjectIds] = useState<Set<string>>(new Set());
  const [gapFilter, setGapFilter] = useState<string>('all');

  // --- Multi-Syllabus Overview State ---
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [comparison, setComparison] = useState<SyllabusComparisonResponse | null>(null);
  const [isOverviewLoading, setIsOverviewLoading] = useState<boolean>(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const modalRef = useRef<HTMLDivElement>(null);

  // Initialize Source and Target IDs
  useEffect(() => {
    if (!isOpen) return;
    setAnalysisError(null);
    setOverviewError(null);

    if (syllabiList.length >= 2) {
      const initTarget = activeSyllabusId && syllabiList.some((s) => s.id === activeSyllabusId)
        ? activeSyllabusId
        : syllabiList[0].id;
      const initSource = syllabiList.find((s) => s.id !== initTarget)?.id || syllabiList[1].id;

      setSourceId(initSource);
      setTargetId(initTarget);

      // Also initialize multi-overview
      const initialMulti: string[] = [initTarget, initSource];
      setSelectedIds(initialMulti);
    } else {
      setSourceId('');
      setTargetId('');
      setSelectedIds([]);
    }
  }, [isOpen, syllabiList, activeSyllabusId]);

  // Handle escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isAnalysisLoading && !isOverviewLoading) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isAnalysisLoading, isOverviewLoading, onClose]);

  // Execute Transfer Credit & Gap Analysis
  useEffect(() => {
    let isCancelled = false;
    if (isOpen && modalMode === 'transfer' && sourceId && targetId) {
      if (sourceId === targetId) {
        setAnalysisError('Source and Target syllabi must be different.');
        setAnalysisResult(null);
        return;
      }

      setIsAnalysisLoading(true);
      setAnalysisError(null);

      compareSyllabiAnalysis(sourceId, targetId)
        .then((res) => {
          if (!isCancelled) {
            setAnalysisResult(res);
            setIsAnalysisLoading(false);
          }
        })
        .catch((err) => {
          if (!isCancelled) {
            setAnalysisError(err instanceof Error ? err.message : 'Curriculum comparison failed');
            setIsAnalysisLoading(false);
          }
        });
    }

    return () => {
      isCancelled = true;
    };
  }, [isOpen, modalMode, sourceId, targetId]);

  // Execute Multi-Syllabus Overview Comparison
  useEffect(() => {
    let isCancelled = false;
    if (isOpen && modalMode === 'multi_overview' && selectedIds.length >= 2 && selectedIds.length <= 4) {
      setIsOverviewLoading(true);
      setOverviewError(null);

      compareSyllabi(selectedIds)
        .then((res) => {
          if (!isCancelled) {
            setComparison(res);
            setIsOverviewLoading(false);
          }
        })
        .catch((err) => {
          if (!isCancelled) {
            setOverviewError(err instanceof Error ? err.message : 'Multi-syllabus comparison failed');
            setIsOverviewLoading(false);
          }
        });
    }

    return () => {
      isCancelled = true;
    };
  }, [isOpen, modalMode, selectedIds]);

  if (!isOpen) return null;

  const handleSwapSourceTarget = () => {
    const prevSrc = sourceId;
    setSourceId(targetId);
    setTargetId(prevSrc);
  };

  const toggleSubjectExpanded = (subjId: string) => {
    setExpandedSubjectIds((prev) => {
      const next = new Set(prev);
      if (next.has(subjId)) next.delete(subjId);
      else next.add(subjId);
      return next;
    });
  };

  const handleJumpToGap = (gap: CurriculumGapItem) => {
    if (onSelectSyllabus && targetId) {
      onSelectSyllabus(targetId);
    }
    const targetNode = gap.target_module_id || gap.target_subject_id || gap.missing_leaf_ids[0];
    if (onNavigateToNode && targetNode) {
      onNavigateToNode(targetNode);
    }
    onClose();
  };

  const toggleSelectMulti = (id: string) => {
    if (selectedIds.includes(id)) {
      if (selectedIds.length <= 2) {
        setOverviewError('Select at least 2 syllabi to compare.');
        return;
      }
      setSelectedIds((prev) => prev.filter((i) => i !== id));
      setOverviewError(null);
    } else {
      if (selectedIds.length >= 4) {
        setOverviewError('Maximum of 4 syllabi can be compared simultaneously.');
        return;
      }
      setSelectedIds((prev) => [...prev, id]);
      setOverviewError(null);
    }
  };

  const filteredGaps = useMemo(() => {
    if (!analysisResult) return [];
    const gaps = analysisResult.curriculum_gaps || [];
    switch (gapFilter) {
      case 'high':
        return gaps.filter((g) => g.gap_severity === 'high');
      case 'missing_subject':
        return gaps.filter((g) => g.gap_type === 'missing_subject');
      case 'missing_module':
        return gaps.filter((g) => g.gap_type === 'missing_module');
      case 'missing_leaf':
        return gaps.filter((g) => g.gap_type === 'missing_leaf');
      case 'incomplete_leaf':
        return gaps.filter((g) => g.gap_type === 'incomplete_leaf');
      default:
        return gaps;
    }
  }, [analysisResult, gapFilter]);

  const getStatusBadge = (status: TransferMatchStatus) => {
    switch (status) {
      case 'full_match':
        return (
          <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            Full Match
          </span>
        );
      case 'partial_match':
        return (
          <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
            Partial Match
          </span>
        );
      case 'missing_gap':
      default:
        return (
          <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
            Missing Gap
          </span>
        );
    }
  };

  const getSeverityBadge = (sev: GapSeverity) => {
    switch (sev) {
      case 'high':
        return (
          <span className="text-[10px] px-2 py-0.5 rounded-md font-bold uppercase tracking-wider bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/30">
            High Severity
          </span>
        );
      case 'medium':
        return (
          <span className="text-[10px] px-2 py-0.5 rounded-md font-bold uppercase tracking-wider bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30">
            Medium Severity
          </span>
        );
      case 'low':
      default:
        return (
          <span className="text-[10px] px-2 py-0.5 rounded-md font-bold uppercase tracking-wider bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/30">
            Low Severity
          </span>
        );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="compare-modal-title"
      data-testid="compare-syllabi-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isAnalysisLoading && !isOverviewLoading) onClose();
      }}
    >
      <div
        ref={modalRef}
        className="w-full max-w-5xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] text-[var(--text-primary)]"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h2 id="compare-modal-title" className="text-base font-bold tracking-tight">
                Curriculum Comparison & Transfer Credit Analyzer
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Deterministic curriculum overlap, transfer-credit estimation, and prerequisite catch-up gap analysis
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="compare-modal-close-btn"
            onClick={onClose}
            className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] rounded-lg transition-colors cursor-pointer"
            aria-label="Close comparison"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Primary View Switcher Tabs */}
        <div className="flex items-center gap-2 px-5 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0">
          <button
            type="button"
            data-testid="tab-transfer-analyzer"
            onClick={() => setModalMode('transfer')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              modalMode === 'transfer'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Transfer Credit & Gap Analyzer</span>
          </button>

          <button
            type="button"
            data-testid="tab-multi-overview"
            onClick={() => setModalMode('multi_overview')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              modalMode === 'multi_overview'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Multi-Syllabus Overview (2–4 Courses)</span>
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 custom-scrollbar">
          {modalMode === 'transfer' ? (
            /* ============================================================ */
            /* Mode 1: Transfer Credit & Prerequisite Gap Analyzer          */
            /* ============================================================ */
            <div className="space-y-6">
              {/* Syllabus Directional Selectors */}
              <div className="p-4 rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Comparison Direction (Source → Target)
                  </span>
                  <button
                    type="button"
                    data-testid="swap-syllabi-btn"
                    onClick={handleSwapSourceTarget}
                    className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition-colors cursor-pointer"
                    title="Swap Source and Target Syllabi"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Swap Direction</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Source Syllabus Selector */}
                  <div className="space-y-1.5">
                    <label htmlFor="source-syllabus-select" className="text-xs font-semibold flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-blue-500" />
                      <span>Source Curriculum (Prior Study):</span>
                    </label>
                    <select
                      id="source-syllabus-select"
                      data-testid="source-syllabus-select"
                      value={sourceId}
                      onChange={(e) => setSourceId(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-hidden focus:ring-2 focus:ring-emerald-500/50"
                    >
                      {syllabiList.map((s) => (
                        <option key={`src-${s.id}`} value={s.id} disabled={s.id === targetId}>
                          {s.title} ({s.leaf_count} topics) {s.id === targetId ? '(Selected as Target)' : ''}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      The curriculum you have previously studied or are transferring from.
                    </p>
                  </div>

                  {/* Target Syllabus Selector */}
                  <div className="space-y-1.5">
                    <label htmlFor="target-syllabus-select" className="text-xs font-semibold flex items-center gap-1.5">
                      <GraduationCap className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Target Curriculum (To Follow):</span>
                    </label>
                    <select
                      id="target-syllabus-select"
                      data-testid="target-syllabus-select"
                      value={targetId}
                      onChange={(e) => setTargetId(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-hidden focus:ring-2 focus:ring-emerald-500/50"
                    >
                      {syllabiList.map((s) => (
                        <option key={`tgt-${s.id}`} value={s.id} disabled={s.id === sourceId}>
                          {s.title} ({s.leaf_count} topics) {s.id === sourceId ? '(Selected as Source)' : ''}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      The degree program or curriculum you intend to complete.
                    </p>
                  </div>
                </div>

                {analysisError && (
                  <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{analysisError}</span>
                  </div>
                )}
              </div>

              {/* Analysis Loading State */}
              {isAnalysisLoading ? (
                <div className="p-12 flex flex-col items-center justify-center text-[var(--text-muted)] gap-3">
                  <RefreshCw className="w-6 h-6 animate-spin text-emerald-500" />
                  <span className="text-sm font-medium">Running deterministic curriculum alignment & credit analysis...</span>
                </div>
              ) : analysisResult ? (
                <div className="space-y-6">
                  {/* Top KPI Metrics Cards */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {/* KPI 1: Overall Overlap */}
                    <div className="p-4 rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                        <span>Target Overlap</span>
                        <TrendingUp className="w-4 h-4 text-emerald-500" />
                      </div>
                      <div className="text-2xl font-bold font-mono text-[var(--text-primary)]">
                        {analysisResult.overall_overlap_percent}%
                      </div>
                      <div className="w-full bg-[var(--bg-surface)] h-1.5 rounded-full overflow-hidden">
                        <div
                          className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                          style={{ width: `${Math.min(100, analysisResult.overall_overlap_percent)}%` }}
                        />
                      </div>
                      <p className="text-[10px] text-[var(--text-muted)]">
                        {analysisResult.matched_target_leaf_count} of {analysisResult.total_target_leaf_count} topics matched
                      </p>
                    </div>

                    {/* KPI 2: Completed Transfer Carryover */}
                    <div className="p-4 rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                        <span>Carryover Credits</span>
                        <Award className="w-4 h-4 text-indigo-500" />
                      </div>
                      <div className="text-2xl font-bold font-mono text-indigo-600 dark:text-indigo-400">
                        {analysisResult.completed_transfer_credits}
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Estimated completed transfer credits
                      </p>
                    </div>

                    {/* KPI 3: Syllabus Equivalence Credits */}
                    <div className="p-4 rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                        <span>Equivalent Credits</span>
                        <FileCheck2 className="w-4 h-4 text-blue-500" />
                      </div>
                      <div className="text-2xl font-bold font-mono text-[var(--text-primary)]">
                        {analysisResult.syllabus_equivalence_credits}
                        <span className="text-xs font-normal text-[var(--text-muted)]"> / {analysisResult.total_target_credits}</span>
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Matched courses regardless of completion
                      </p>
                    </div>

                    {/* KPI 4: Curriculum Gaps */}
                    <div className="p-4 rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                        <span>Identified Gaps</span>
                        <AlertTriangle className="w-4 h-4 text-amber-500" />
                      </div>
                      <div className="text-2xl font-bold font-mono text-amber-600 dark:text-amber-400">
                        {analysisResult.curriculum_gaps.length}
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Missing or incomplete topics to catch up
                      </p>
                    </div>
                  </div>

                  {/* Transfer Credit Planning Disclaimer */}
                  <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-700 dark:text-blue-300 flex items-start gap-2.5">
                    <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-blue-500" />
                    <p className="leading-relaxed">
                      <strong>Planning Disclaimer:</strong> {analysisResult.transfer_estimation_disclaimer}
                    </p>
                  </div>

                  {/* Sub-view Navigation: Alignment Matrix vs Prerequisite Gaps */}
                  <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="subtab-alignment-matrix"
                        onClick={() => setAnalyzerSubTab('matrix')}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-all cursor-pointer ${
                          analyzerSubTab === 'matrix'
                            ? 'bg-[var(--bg-surface-elevated)] text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        Curriculum Alignment Matrix ({analysisResult.subject_alignments.length})
                      </button>

                      <button
                        type="button"
                        data-testid="subtab-curriculum-gaps"
                        onClick={() => setAnalyzerSubTab('gaps')}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-all cursor-pointer ${
                          analyzerSubTab === 'gaps'
                            ? 'bg-[var(--bg-surface-elevated)] text-amber-600 dark:text-amber-400 border border-amber-500/30'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        Prerequisite & Catch-Up Gaps ({analysisResult.curriculum_gaps.length})
                      </button>
                    </div>
                  </div>

                  {/* Section A: Curriculum Alignment Matrix */}
                  {analyzerSubTab === 'matrix' && (
                    <div className="space-y-3">
                      {analysisResult.subject_alignments.map((align) => {
                        const isExpanded = expandedSubjectIds.has(align.target_subject_id);
                        const subjModules = (analysisResult.module_alignments || []).filter(
                          (m) => m.target_subject_id === align.target_subject_id
                        );

                        return (
                          <div
                            key={align.target_subject_id}
                            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] overflow-hidden"
                          >
                            <div
                              onClick={() => toggleSubjectExpanded(align.target_subject_id)}
                              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-[var(--bg-surface-hover)] transition-colors"
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                <button
                                  type="button"
                                  className="p-1 rounded-md text-[var(--text-muted)] shrink-0 mt-0.5"
                                  aria-label={isExpanded ? 'Collapse modules' : 'Expand modules'}
                                >
                                  {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                                </button>
                                <div>
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <h4 className="text-xs font-bold text-[var(--text-primary)]">
                                      {align.target_subject_title}
                                    </h4>
                                    {getStatusBadge(align.transfer_status)}
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
                                      {align.target_credits} Credit{align.target_credits !== 1 ? 's' : ''}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-2 mt-1 text-[11px] text-[var(--text-muted)]">
                                    <span className="shrink-0 font-medium text-[var(--text-secondary)]">
                                      Source Equiv:
                                    </span>
                                    <span className="truncate">
                                      {align.source_subject_title ? (
                                        <span className="text-blue-600 dark:text-blue-400 font-medium">
                                          {align.source_subject_title}
                                        </span>
                                      ) : (
                                        <span className="italic text-rose-500">No equivalent course found</span>
                                      )}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-4 shrink-0 sm:self-center pl-7 sm:pl-0">
                                <div className="text-right">
                                  <div className="text-xs font-mono font-bold text-[var(--text-primary)]">
                                    {align.similarity_percent}% Sim
                                  </div>
                                  <div className="text-[10px] text-[var(--text-muted)]">
                                    {align.matched_leaves_count} / {align.total_target_leaves} topics
                                  </div>
                                </div>

                                <div className="text-right">
                                  <div className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400">
                                    {align.source_completion_percent}% Done
                                  </div>
                                  <div className="text-[10px] text-[var(--text-muted)]">
                                    Source History
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* Expandable Module Breakdown */}
                            {isExpanded && (
                              <div className="p-3 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] space-y-2">
                                <h5 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] px-1">
                                  Module Alignments
                                </h5>
                                <div className="space-y-1.5">
                                  {subjModules.length > 0 ? (
                                    subjModules.map((mod) => (
                                      <div
                                        key={mod.target_module_id}
                                        className="p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] flex items-center justify-between text-xs"
                                      >
                                        <div className="min-w-0 pr-2">
                                          <div className="flex items-center gap-2">
                                            <span className="font-semibold text-[var(--text-primary)] truncate">
                                              {mod.target_module_title}
                                            </span>
                                            {getStatusBadge(mod.module_status)}
                                          </div>
                                          <div className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                                            Source: {mod.source_module_title || 'None'}
                                          </div>
                                        </div>

                                        <div className="text-right shrink-0">
                                          <span className="font-mono text-xs font-semibold">
                                            {mod.matched_leaves_count} / {mod.total_target_leaves}
                                          </span>
                                          <span className="text-[10px] text-[var(--text-muted)] block">
                                            {mod.similarity_percent}%
                                          </span>
                                        </div>
                                      </div>
                                    ))
                                  ) : (
                                    <p className="text-xs text-[var(--text-muted)] p-2">
                                      No modules available for this course.
                                    </p>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Section B: Prerequisite & Catch-Up Gaps */}
                  {analyzerSubTab === 'gaps' && (
                    <div className="space-y-4">
                      {/* Filter Bar */}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {[
                          { id: 'all', label: 'All Gaps' },
                          { id: 'high', label: 'High Priority' },
                          { id: 'missing_subject', label: 'Missing Courses' },
                          { id: 'missing_module', label: 'Missing Modules' },
                          { id: 'missing_leaf', label: 'Missing Topics' },
                          { id: 'incomplete_leaf', label: 'Incomplete Topics' },
                        ].map((btn) => (
                          <button
                            key={btn.id}
                            type="button"
                            onClick={() => setGapFilter(btn.id)}
                            className={`px-2.5 py-1 text-xs rounded-lg border transition-all cursor-pointer ${
                              gapFilter === btn.id
                                ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                : 'bg-[var(--bg-surface-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {btn.label}
                          </button>
                        ))}
                      </div>

                      {/* Gaps List */}
                      {filteredGaps.length === 0 ? (
                        <div className="p-8 text-center rounded-2xl border border-dashed border-[var(--border-subtle)] text-xs text-[var(--text-muted)] space-y-1">
                          <Check className="w-6 h-6 text-emerald-500 mx-auto mb-1" />
                          <p className="font-semibold text-[var(--text-primary)]">
                            No curriculum gaps found for this filter.
                          </p>
                          <p>Your source curriculum provides full coverage for these topics.</p>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {filteredGaps.map((gap) => (
                            <div
                              key={gap.gap_id}
                              className="p-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] space-y-2.5"
                            >
                              <div className="flex items-start justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-[10px] px-1.5 py-0.5 rounded font-mono font-bold bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
                                    #{gap.recommended_order}
                                  </span>
                                  {getSeverityBadge(gap.gap_severity)}
                                  <span className="text-xs font-bold text-[var(--text-primary)]">
                                    {gap.target_subject_title}
                                    {gap.target_module_title ? ` › ${gap.target_module_title}` : ''}
                                  </span>
                                </div>

                                <button
                                  type="button"
                                  data-testid="jump-to-gap-btn"
                                  onClick={() => handleJumpToGap(gap)}
                                  className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white dark:text-gray-950 transition-colors cursor-pointer shadow-xs"
                                  title="Switch to target syllabus and navigate to this curriculum gap"
                                >
                                  <span>Jump to Module</span>
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              <p className="text-xs text-[var(--text-secondary)]">{gap.explanation}</p>

                              {/* Granular Topics Checklist */}
                              {gap.missing_leaf_titles.length > 0 && (
                                <div className="pt-1">
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-rose-500 block mb-1">
                                    Missing Topics to Study ({gap.missing_leaf_titles.length}):
                                  </span>
                                  <div className="flex flex-wrap gap-1.5">
                                    {gap.missing_leaf_titles.map((title, idx) => (
                                      <span
                                        key={`m-${idx}`}
                                        className="text-[11px] px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20"
                                      >
                                        {title}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {gap.incomplete_leaf_titles.length > 0 && (
                                <div className="pt-1">
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-500 block mb-1">
                                    Incomplete Carryover Topics ({gap.incomplete_leaf_titles.length}):
                                  </span>
                                  <div className="flex flex-wrap gap-1.5">
                                    {gap.incomplete_leaf_titles.map((title, idx) => (
                                      <span
                                        key={`inc-${idx}`}
                                        className="text-[11px] px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
                                      >
                                        {title}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                  Select valid Source and Target syllabi to view transfer credits and prerequisite gap analysis.
                </div>
              )}
            </div>
          ) : (
            /* ============================================================ */
            /* Mode 2: Multi-Syllabus Overview (Preserved 2–4 Syllabi View) */
            /* ============================================================ */
            <div className="space-y-6">
              {/* Syllabus Selection Bar */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Select 2 to 4 Syllabi ({selectedIds.length} of 4 selected)
                  </span>
                  {overviewError && (
                    <span className="text-xs text-rose-500 font-medium flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" />
                      {overviewError}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                  {syllabiList.map((syl) => {
                    const isSelected = selectedIds.includes(syl.id);
                    return (
                      <button
                        key={syl.id}
                        type="button"
                        onClick={() => toggleSelectMulti(syl.id)}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                          isSelected
                            ? 'border-emerald-500/60 bg-emerald-500/10 shadow-sm'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/40 hover:bg-[var(--bg-surface-hover)] opacity-75 hover:opacity-100'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5 min-w-0">
                          <span className="text-xs font-semibold text-[var(--text-primary)] truncate" title={syl.title}>
                            {syl.title}
                          </span>
                          <div
                            className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 border ${
                              isSelected
                                ? 'bg-emerald-500 border-emerald-500 text-gray-950'
                                : 'border-[var(--border-subtle)]'
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                          </div>
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] flex justify-between">
                          <span>{syl.leaf_count} topics</span>
                          <span className="font-mono">{syl.progress.progress_percent}%</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Multi-Overview Loading */}
              {isOverviewLoading ? (
                <div className="p-12 flex flex-col items-center justify-center text-[var(--text-muted)] gap-3">
                  <RefreshCw className="w-6 h-6 animate-spin text-emerald-500" />
                  <span className="text-sm font-medium">Aggregating cross-syllabus metrics...</span>
                </div>
              ) : comparison ? (
                <div className="space-y-6">
                  {/* Comparison Table */}
                  <div className="border border-[var(--border-subtle)] rounded-2xl overflow-hidden bg-[var(--bg-surface)] shadow-xs">
                    <div className="overflow-x-auto custom-scrollbar">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]">
                            <th className="p-3.5 font-semibold text-[var(--text-muted)] min-w-[160px] sticky left-0 bg-[var(--bg-surface-elevated)] z-10">
                              Metric
                            </th>
                            {comparison.syllabi.map((item) => (
                              <th key={item.syllabus_id} className="p-3.5 font-bold text-[var(--text-primary)] min-w-[180px]">
                                <div className="truncate" title={item.title}>
                                  {item.title}
                                </div>
                                <span className="text-[10px] font-normal text-[var(--text-muted)] capitalize">
                                  Source: {item.source_type}
                                </span>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                          <tr>
                            <td className="p-3.5 font-medium text-[var(--text-secondary)] sticky left-0 bg-[var(--bg-surface)] z-10">
                              Total Progress
                            </td>
                            {comparison.syllabi.map((item) => (
                              <td key={item.syllabus_id} className="p-3.5 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                {item.completion_percent}% ({item.completed_topics}/{item.total_topics})
                              </td>
                            ))}
                          </tr>
                          <tr>
                            <td className="p-3.5 font-medium text-[var(--text-secondary)] sticky left-0 bg-[var(--bg-surface)] z-10">
                              Enrolled Courses
                            </td>
                            {comparison.syllabi.map((item) => (
                              <td key={item.syllabus_id} className="p-3.5">
                                {item.enrolled_subjects} of {item.total_subjects}
                              </td>
                            ))}
                          </tr>
                          <tr>
                            <td className="p-3.5 font-medium text-[var(--text-secondary)] sticky left-0 bg-[var(--bg-surface)] z-10">
                              Total Modules & Units
                            </td>
                            {comparison.syllabi.map((item) => (
                              <td key={item.syllabus_id} className="p-3.5 font-mono">
                                {item.total_modules}
                              </td>
                            ))}
                          </tr>
                          <tr>
                            <td className="p-3.5 font-medium text-[var(--text-secondary)] sticky left-0 bg-[var(--bg-surface)] z-10">
                              Declared Credits
                            </td>
                            {comparison.syllabi.map((item) => (
                              <td key={item.syllabus_id} className="p-3.5 font-mono">
                                {item.total_known_declared_credits}
                              </td>
                            ))}
                          </tr>
                          <tr>
                            <td className="p-3.5 font-medium text-[var(--text-secondary)] sticky left-0 bg-[var(--bg-surface)] z-10">
                              Lab / Practical Ratio
                            </td>
                            {comparison.syllabi.map((item) => (
                              <td key={item.syllabus_id} className="p-3.5">
                                {item.lab_subjects} labs ({item.lab_ratio_percent}%)
                              </td>
                            ))}
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Overlapping Courses */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      Common Curriculum Courses ({comparison.shared_subjects.length})
                    </h4>
                    {comparison.shared_subjects.length > 0 ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {comparison.shared_subjects.map((match, idx) => (
                          <div
                            key={idx}
                            className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] space-y-1.5 text-xs"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                Match Strength: {Math.round(match.match_strength * 100)}%
                              </span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
                                {match.match_type}
                              </span>
                            </div>
                            <div className="space-y-1 text-xs">
                              <div>
                                <span className="text-[10px] text-[var(--text-muted)] block">Subject A:</span>
                                <strong className="text-[var(--text-primary)]">{match.subject_title_a}</strong>
                              </div>
                              <div>
                                <span className="text-[10px] text-[var(--text-muted)] block">Subject B:</span>
                                <strong className="text-[var(--text-primary)]">{match.subject_title_b}</strong>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--text-muted)] py-4 text-center">
                        No strongly overlapping courses detected across the selected syllabi.
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                  Select between 2 and 4 syllabi to view comparison analytics.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] flex justify-end shrink-0">
          <button
            type="button"
            data-testid="compare-modal-done-btn"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white dark:text-gray-950 transition-colors cursor-pointer shadow-sm"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
