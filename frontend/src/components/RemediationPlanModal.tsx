import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  X,
  Sparkles,
  ShieldCheck,
  RotateCcw,
  BookOpen,
  FileQuestion,
  Award,
  Play,
  ArrowUpRight,
  Clock,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Calendar,
  Layers,
} from 'lucide-react';
import type {
  RemediationActionType,
  RemediationDayPlan,
  RemediationPlanResponse,
  RemediationTaskItem,
} from '../types/syllabus';
import {
  fetchLatestRemediationPlan,
  generateRemediationPlan,
  toggleRemediationTask,
} from '../lib/api';

export interface RemediationPlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  syllabusId: string;
  syllabusTitle?: string;
  onStartFocus?: (
    nodeId: string,
    nodeTitle: string,
    estimatedMinutes: number,
    syllabusId?: string
  ) => void;
  onNavigateToNode?: (nodeId: string) => void;
}

const BUDGET_PRESETS = [60, 90, 120];

export const RemediationPlanModal: React.FC<RemediationPlanModalProps> = ({
  isOpen,
  onClose,
  syllabusId,
  syllabusTitle,
  onStartFocus,
  onNavigateToNode,
}) => {
  const [plan, setPlan] = useState<RemediationPlanResponse | null>(null);
  const [activeDay, setActiveDay] = useState<number>(1);
  const [dailyMinutes, setDailyMinutes] = useState<number>(90);
  const [loading, setLoading] = useState<boolean>(false);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);

  // Load latest plan when modal opens
  const loadPlan = useCallback(async (signal?: AbortSignal) => {
    if (!syllabusId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchLatestRemediationPlan(syllabusId, signal);
      setPlan(res);
      setDailyMinutes(res.daily_minutes_budget);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      // 404 means no plan generated yet, which is expected for fresh syllabi
      if (err?.status === 404) {
        setPlan(null);
      } else {
        setError(err?.message || 'Failed to load remediation plan. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, [syllabusId]);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    loadPlan(controller.signal);
    return () => controller.abort();
  }, [isOpen, loadPlan]);

  // Handle plan generation / regeneration
  const handleGenerate = async (budgetMinutes?: number) => {
    const minutesToUse = budgetMinutes ?? dailyMinutes;
    setIsGenerating(true);
    setError(null);
    try {
      const newPlan = await generateRemediationPlan(syllabusId, minutesToUse);
      setPlan(newPlan);
      setDailyMinutes(newPlan.daily_minutes_budget);
      setActiveDay(1);
    } catch (err: any) {
      setError(err?.message || 'Failed to generate remediation plan. Please try again.');
    } finally {
      setIsGenerating(false);
    }
  };

  // Handle task completion toggle with optimistic update & rollback on error
  const handleToggleTask = async (task: RemediationTaskItem) => {
    if (!plan) return;
    const nextCompleted = !task.completed;
    setUpdatingTaskId(task.task_id);

    // Optimistically update local state
    setPlan((prev) => {
      if (!prev) return prev;
      const nextDays = prev.days.map((day) => {
        const nextTasks = day.tasks.map((t) =>
          t.task_id === task.task_id ? { ...t, completed: nextCompleted } : t
        );
        const completedCount = nextTasks.filter((t) => t.completed).length;
        return {
          ...day,
          tasks: nextTasks,
          completed_tasks: completedCount,
        };
      });
      return {
        ...prev,
        days: nextDays,
      };
    });

    try {
      const updatedPlan = await toggleRemediationTask(
        syllabusId,
        plan.id,
        task.task_id,
        nextCompleted
      );
      setPlan(updatedPlan);
    } catch (err: any) {
      // Revert optimistic update
      setPlan((prev) => {
        if (!prev) return prev;
        const revertedDays = prev.days.map((day) => {
          const revertedTasks = day.tasks.map((t) =>
            t.task_id === task.task_id ? { ...t, completed: task.completed } : t
          );
          const completedCount = revertedTasks.filter((t) => t.completed).length;
          return {
            ...day,
            tasks: revertedTasks,
            completed_tasks: completedCount,
          };
        });
        return {
          ...prev,
          days: revertedDays,
        };
      });
      setError(err?.message || 'Failed to update task completion status.');
    } finally {
      setUpdatingTaskId(null);
    }
  };

  // Total tasks & completed tasks across all 7 days
  const overallStats = useMemo(() => {
    if (!plan || !plan.days) return { total: 0, completed: 0, percent: 0 };
    let total = 0;
    let completed = 0;
    for (const d of plan.days) {
      total += d.tasks.length;
      completed += d.tasks.filter((t) => t.completed).length;
    }
    const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, completed, percent };
  }, [plan]);

  const currentDayData: RemediationDayPlan | undefined = useMemo(() => {
    if (!plan || !plan.days) return undefined;
    return plan.days.find((d) => d.day_number === activeDay) || plan.days[0];
  }, [plan, activeDay]);

  if (!isOpen) return null;

  const renderActionBadge = (actionType: RemediationActionType) => {
    switch (actionType) {
      case 'review_notes':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
            <BookOpen className="w-3 h-3" />
            <span>Review Notes</span>
          </span>
        );
      case 'solve_pyqs':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
            <FileQuestion className="w-3 h-3" />
            <span>Solve PYQs</span>
          </span>
        );
      case 'sm2_recall':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            <RotateCcw className="w-3 h-3" />
            <span>SM-2 Recall</span>
          </span>
        );
      case 'retake_mock':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
            <Award className="w-3 h-3" />
            <span>Retake Mock</span>
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs transition-opacity duration-200 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="remediation-modal-title"
    >
      <div className="relative w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl text-[var(--text-primary)] overflow-hidden my-auto">
        {/* Header Bar */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="remediation-modal-title"
                className="text-base sm:text-lg font-bold text-[var(--text-primary)] flex items-center gap-2"
              >
                <span>AI Study Coach & 7-Day Recovery Plan</span>
                {plan && (
                  plan.generation_mode === 'llm' ? (
                    <span
                      data-testid="badge-generation-mode"
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 uppercase tracking-wider"
                    >
                      <Sparkles className="w-2.5 h-2.5" />
                      AI Coach
                    </span>
                  ) : (
                    <span
                      data-testid="badge-generation-mode"
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-full bg-slate-500/15 text-slate-600 dark:text-slate-400 border border-slate-500/30 uppercase tracking-wider"
                    >
                      <ShieldCheck className="w-2.5 h-2.5" />
                      Offline Grounded
                    </span>
                  )
                )}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {syllabusTitle ? `${syllabusTitle} • ` : ''}Personalized 7-day academic recovery roadmap
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close remediation modal"
            className="p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-xl hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Error Alert */}
          {error && (
            <div
              role="alert"
              className="flex items-start gap-3 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs sm:text-sm"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="font-semibold">Remediation Planner Notice</p>
                <p className="mt-0.5 text-xs opacity-90">{error}</p>
              </div>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-xs underline hover:no-underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Loading Initial State */}
          {loading && !plan && (
            <div className="py-16 flex flex-col items-center justify-center text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-violet-500 animate-spin" />
              <p className="text-sm font-medium text-[var(--text-secondary)]">
                Loading academic recovery plan...
              </p>
            </div>
          )}

          {/* Empty State: No Plan Generated Yet */}
          {!loading && !plan && !isGenerating && (
            <div className="py-12 sm:py-16 px-4 text-center max-w-md mx-auto space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-violet-500/10 text-violet-600 dark:text-violet-400 flex items-center justify-center shadow-inner">
                <Calendar className="w-7 h-7" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  No Active Remediation Plan
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-1.5 leading-relaxed">
                  Generate a targeted 7-day academic recovery plan that analyzes your sub-70% mock exam attempts,
                  practice questions marked needs-practice, overdue SM-2 spaced repetition reviews, and upcoming deadlines.
                </p>
              </div>

              {/* Time Budget Selector */}
              <div className="pt-2 flex flex-col items-center gap-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  Daily Study Time Budget:
                </span>
                <div className="inline-flex p-1 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]">
                  {BUDGET_PRESETS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDailyMinutes(m)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                        dailyMinutes === m
                          ? 'bg-violet-600 text-white shadow-xs'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {m}m / day
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleGenerate()}
                disabled={isGenerating}
                className="w-full sm:w-auto px-6 py-2.5 text-xs font-semibold rounded-xl bg-violet-600 hover:bg-violet-700 text-white shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 mx-auto cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>Generate 7-Day Recovery Plan</span>
              </button>
            </div>
          )}

          {/* Generating State */}
          {isGenerating && (
            <div className="py-16 flex flex-col items-center justify-center text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-violet-500 animate-spin" />
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Synthesizing Academic Weakness Signals...
              </p>
              <p className="text-xs text-[var(--text-muted)] max-w-sm">
                Evaluating mock exam scores, SM-2 review cadences, question readiness, and upcoming target deadlines into a balanced 7-day schedule.
              </p>
            </div>
          )}

          {/* Active Plan Content */}
          {plan && !isGenerating && (
            <>
              {/* Diagnostic Header & Coach Summary Card */}
              <div className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] space-y-4 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-violet-600 dark:text-violet-400 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      Coach Diagnostic & Strategy
                    </span>
                  </div>

                  {/* Actions: Budget selector & Regenerate */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                      <span className="text-[10px] font-medium text-[var(--text-muted)] px-1.5">
                        Budget:
                      </span>
                      {BUDGET_PRESETS.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setDailyMinutes(m);
                            handleGenerate(m);
                          }}
                          className={`px-2 py-0.5 text-[11px] font-bold rounded-md transition-colors cursor-pointer ${
                            dailyMinutes === m
                              ? 'bg-violet-600 text-white'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {m}m
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleGenerate()}
                      disabled={isGenerating}
                      className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      title="Re-evaluate academic records and generate a fresh 7-day plan"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Regenerate Plan</span>
                    </button>
                  </div>
                </div>

                <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                  {plan.coach_summary}
                </p>

                {/* Progress Bar & Counters */}
                <div className="pt-2 border-t border-[var(--border-subtle)]/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-[var(--text-muted)]">Recovery Progress:</span>
                    <span className="font-bold text-[var(--text-primary)] tabular-nums">
                      {overallStats.completed} / {overallStats.total} tasks completed
                    </span>
                    <span className="text-violet-600 dark:text-violet-400 font-bold tabular-nums">
                      ({overallStats.percent}%)
                    </span>
                  </div>

                  <div className="w-full sm:w-48 bg-[var(--bg-surface)] h-2 rounded-full overflow-hidden border border-[var(--border-subtle)]">
                    <div
                      className="bg-violet-600 h-full rounded-full transition-all duration-300"
                      style={{ width: `${overallStats.percent}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* 7-Day Timeline Tabs */}
              <div
                role="tablist"
                aria-label="7-Day Recovery Plan Timeline"
                className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2"
              >
                {plan.days.map((day) => {
                  const isSelected = day.day_number === activeDay;
                  const dayDone = day.tasks.length > 0 && day.completed_tasks === day.tasks.length;
                  return (
                    <button
                      key={day.day_number}
                      role="tab"
                      aria-selected={isSelected}
                      aria-controls={`day-panel-${day.day_number}`}
                      id={`day-tab-${day.day_number}`}
                      onClick={() => setActiveDay(day.day_number)}
                      className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer flex flex-col justify-between min-h-[72px] ${
                        isSelected
                          ? 'bg-violet-500/10 border-violet-500 text-violet-700 dark:text-violet-300 shadow-xs'
                          : dayDone
                          ? 'bg-emerald-500/5 border-emerald-500/30 text-[var(--text-primary)] hover:border-emerald-500/50'
                          : 'bg-[var(--bg-surface-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wider">
                          Day {day.day_number}
                        </span>
                        {dayDone ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        ) : (
                          <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                            {day.total_minutes}m
                          </span>
                        )}
                      </div>
                      <div className="mt-1">
                        <p className="text-[11px] font-semibold truncate text-[var(--text-primary)]">
                          {day.theme}
                        </p>
                        <p className="text-[10px] text-[var(--text-muted)] tabular-nums mt-0.5">
                          {day.completed_tasks} / {day.tasks.length} tasks
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Active Day Task Cards */}
              {currentDayData && (
                <div
                  id={`day-panel-${currentDayData.day_number}`}
                  role="tabpanel"
                  aria-labelledby={`day-tab-${currentDayData.day_number}`}
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between px-1">
                    <div>
                      <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-violet-500" />
                        <span>Day {currentDayData.day_number}: {currentDayData.theme}</span>
                      </h3>
                      <p className="text-xs text-[var(--text-muted)] mt-0.5">
                        Total allocated: {currentDayData.total_minutes} min • {currentDayData.completed_tasks} of {currentDayData.tasks.length} completed
                      </p>
                    </div>
                  </div>

                  {currentDayData.tasks.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[var(--text-muted)] bg-[var(--bg-surface-elevated)] rounded-xl border border-dashed border-[var(--border-subtle)]">
                      No tasks scheduled for Day {currentDayData.day_number}.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {currentDayData.tasks.map((task) => {
                        const isUpdating = updatingTaskId === task.task_id;
                        return (
                          <div
                            key={task.task_id}
                            className={`p-3.5 sm:p-4 rounded-xl border transition-all ${
                              task.completed
                                ? 'bg-emerald-500/5 border-emerald-500/20 opacity-80'
                                : 'bg-[var(--bg-surface-elevated)] border-[var(--border-subtle)] hover:border-violet-500/40'
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              {/* Completion Checkbox */}
                              <label className="flex items-center gap-2 cursor-pointer pt-0.5 min-w-[28px] min-h-[28px]">
                                <input
                                  type="checkbox"
                                  checked={task.completed}
                                  disabled={isUpdating}
                                  onChange={() => handleToggleTask(task)}
                                  className="w-4 h-4 rounded-md accent-violet-600 text-violet-600 focus:ring-violet-500 cursor-pointer"
                                  aria-label={`Mark task ${task.node_title} as ${task.completed ? 'incomplete' : 'complete'}`}
                                />
                              </label>

                              {/* Task Details */}
                              <div className="flex-1 min-w-0 space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  {renderActionBadge(task.action_type)}
                                  <span className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
                                    <Clock className="w-3 h-3 text-[var(--text-muted)]" />
                                    {task.estimated_minutes} min
                                  </span>
                                </div>

                                <h4
                                  className={`text-xs sm:text-sm font-bold text-[var(--text-primary)] ${
                                    task.completed ? 'line-through opacity-70' : ''
                                  }`}
                                >
                                  {task.node_title}
                                </h4>

                                {/* Academic Breadcrumb */}
                                <p className="text-[11px] text-[var(--text-muted)] truncate flex items-center gap-1">
                                  <Layers className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{task.breadcrumb}</span>
                                </p>

                                {/* Rationale */}
                                <p className="text-xs text-[var(--text-secondary)] italic bg-[var(--bg-surface)] p-2 rounded-lg border border-[var(--border-subtle)]/60">
                                  {task.rationale}
                                </p>

                                {/* Action Buttons: Pomodoro & Topic Navigation */}
                                <div className="pt-2 flex flex-wrap items-center gap-2">
                                  {onStartFocus && (
                                    <button
                                      type="button"
                                      onClick={() => onStartFocus(task.node_id, task.node_title, 25, syllabusId)}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors cursor-pointer min-h-[36px]"
                                      title="Launch 25-minute Pomodoro focus session on this topic"
                                    >
                                      <Play className="w-3.5 h-3.5 fill-current" />
                                      <span>Start 25m Focus</span>
                                    </button>
                                  )}

                                  {onNavigateToNode && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onNavigateToNode(task.node_id);
                                        onClose();
                                      }}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer min-h-[36px]"
                                      title="Navigate directly to this syllabus topic in the curriculum tree"
                                    >
                                      <ArrowUpRight className="w-3.5 h-3.5" />
                                      <span>Jump to Topic</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Bar */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)]/30 shrink-0 text-xs text-[var(--text-muted)]">
          <span>Leaf completion remains independent from remediation coaching check-offs.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] rounded-xl transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default RemediationPlanModal;
