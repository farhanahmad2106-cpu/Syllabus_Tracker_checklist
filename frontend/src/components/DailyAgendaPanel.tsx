import React, { useState, useEffect, useCallback } from 'react';
import {
  Clock,
  AlertCircle,
  AlertTriangle,
  Play,
  ArrowRight,
  RefreshCw,
  Sparkles,
  BookOpen,
  Award,
  CheckCircle2,
  CalendarCheck,
  ChevronRight,
} from 'lucide-react';
import type {
  AgendaTaskItem,
  AgendaTaskPriority,
  DailyStudyAgendaResponse,
} from '../types/syllabus';
import { fetchDailyStudyAgenda } from '../lib/api';

interface DailyAgendaPanelProps {
  syllabusId: string;
  onStartFocus?: (nodeId: string, nodeTitle: string, estimatedMinutes: number) => void;
  onNavigateToNode?: (nodeId: string) => void;
}

const PRESET_MINUTES = [60, 90, 120, 180];

export const DailyAgendaPanel: React.FC<DailyAgendaPanelProps> = ({
  syllabusId,
  onStartFocus,
  onNavigateToNode,
}) => {
  const [dailyMinutes, setDailyMinutes] = useState<number>(90);
  const [agenda, setAgenda] = useState<DailyStudyAgendaResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  const loadAgenda = useCallback(
    async (targetMinutes: number, showSpinner: boolean = true) => {
      if (!syllabusId) return;
      if (showSpinner) setLoading(true);
      setError(null);
      try {
        const data = await fetchDailyStudyAgenda(syllabusId, targetMinutes);
        setAgenda(data);
      } catch (err: any) {
        console.error('Failed to load study agenda:', err);
        setError(err?.message || 'Failed to generate daily study agenda.');
      } finally {
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [syllabusId]
  );

  useEffect(() => {
    loadAgenda(dailyMinutes, true);
  }, [loadAgenda, dailyMinutes]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    loadAgenda(dailyMinutes, false);
  };

  const getPriorityBadge = (priority: AgendaTaskPriority) => {
    switch (priority) {
      case 'urgent_deadline':
        return (
          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 flex items-center gap-1">
            <AlertTriangle className="w-2.5 h-2.5" /> Urgent Deadline
          </span>
        );
      case 'sm2_due':
        return (
          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20 flex items-center gap-1">
            <RefreshCw className="w-2.5 h-2.5" /> SM-2 Due
          </span>
        );
      case 'practice_weak_spot':
        return (
          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 flex items-center gap-1">
            <Sparkles className="w-2.5 h-2.5" /> Weak Practice
          </span>
        );
      default:
        return (
          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-500/10 text-slate-600 dark:text-slate-400 border border-slate-500/20 flex items-center gap-1">
            <BookOpen className="w-2.5 h-2.5" /> Routine
          </span>
        );
    }
  };

  return (
    <div
      data-testid="daily-agenda-panel"
      className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xs space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-gradient-to-tr from-emerald-500/20 to-teal-500/20 text-emerald-600 dark:text-emerald-400 rounded-xl">
            <CalendarCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                Smart Daily Study Agenda
              </h2>
              <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                Phase 16
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Deterministic priority scheduling: Overdue Deadlines &gt; Due SM-2 Reviews &gt; Weak Practice
            </p>
          </div>
        </div>

        {/* Time Budget Selector & Refresh */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]">
            <span className="text-[11px] font-medium text-[var(--text-muted)] px-1.5">
              Target:
            </span>
            {PRESET_MINUTES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setDailyMinutes(m)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  dailyMinutes === m
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                {m}m
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing || loading}
            aria-label="Refresh study agenda"
            className="p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-xl hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] transition-colors cursor-pointer"
            title="Recalculate study agenda"
          >
            <RefreshCw
              className={`w-4 h-4 ${isRefreshing || loading ? 'animate-spin text-emerald-500' : ''}`}
            />
          </button>
        </div>
      </div>

      {/* KPI & Stat Counters */}
      {agenda && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
          {/* Allocated Time */}
          <div className="p-3 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]">
            <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
              <Clock className="w-3 h-3 text-emerald-500" />
              <span>Study Budget</span>
            </div>
            <div className="text-base sm:text-lg font-bold text-[var(--text-primary)] mt-1 tabular-nums">
              {agenda.allocated_minutes}{' '}
              <span className="text-xs font-normal text-[var(--text-muted)]">
                / {agenda.daily_target_minutes} min
              </span>
            </div>
          </div>

          {/* Readiness Score */}
          <div className="p-3 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]">
            <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
              <Award className="w-3 h-3 text-indigo-500" />
              <span>Readiness Score</span>
            </div>
            <div className="text-base sm:text-lg font-bold text-indigo-600 dark:text-indigo-400 mt-1 tabular-nums">
              {agenda.readiness_score}%
            </div>
          </div>

          {/* Overdue Deadlines */}
          <div className="p-3 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]">
            <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
              <AlertTriangle className="w-3 h-3 text-rose-500" />
              <span>Urgent Deadlines</span>
            </div>
            <div className="text-base sm:text-lg font-bold text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
              {agenda.overdue_deadline_count}
            </div>
          </div>

          {/* Due SM-2 Reviews */}
          <div className="p-3 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]">
            <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
              <RefreshCw className="w-3 h-3 text-sky-500" />
              <span>Due SM-2</span>
            </div>
            <div className="text-base sm:text-lg font-bold text-sky-600 dark:text-sky-400 mt-1 tabular-nums">
              {agenda.due_revision_count}
            </div>
          </div>

          {/* Weak Practice Questions */}
          <div className="p-3 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] col-span-2 sm:col-span-1">
            <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-amber-500" />
              <span>Weak Spots</span>
            </div>
            <div className="text-base sm:text-lg font-bold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
              {agenda.weak_question_count}
            </div>
          </div>
        </div>
      )}

      {/* Error Notice */}
      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => loadAgenda(dailyMinutes, true)}
            className="text-xs font-semibold hover:underline cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Content Area: Loading / Empty / Items List */}
      {loading ? (
        <div className="py-10 flex flex-col items-center justify-center gap-2 text-[var(--text-muted)]">
          <Clock className="w-6 h-6 animate-spin text-emerald-500" />
          <span className="text-xs">Calculating optimal study agenda...</span>
        </div>
      ) : !agenda || agenda.items.length === 0 ? (
        <div
          data-testid="agenda-empty-state"
          className="py-8 px-4 text-center rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/30 flex flex-col items-center justify-center gap-2"
        >
          <CheckCircle2 className="w-8 h-8 text-emerald-500 opacity-80" />
          <h4 className="text-sm font-semibold text-[var(--text-primary)]">
            Curriculum On Track!
          </h4>
          <p className="text-xs text-[var(--text-muted)] max-w-md">
            No urgent deadlines, overdue SM-2 spaced repetition cards, or weak practice questions requiring immediate intervention today.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5" data-testid="agenda-task-list">
          {agenda.items.map((task: AgendaTaskItem) => (
            <div
              key={task.task_id}
              data-testid={`agenda-task-${task.task_id}`}
              className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] hover:border-[var(--border-hover)] transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1.5 min-w-0 flex-1">
                {/* Badges Row */}
                <div className="flex items-center gap-2 flex-wrap">
                  {getPriorityBadge(task.priority)}

                  {/* Estimated Duration */}
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] flex items-center gap-1">
                    <Clock className="w-2.5 h-2.5" />
                    {task.estimated_minutes} min
                  </span>

                  {/* Task Reason Badges */}
                  {task.task_reasons.map((reason, idx) => (
                    <span
                      key={idx}
                      className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20"
                    >
                      {reason}
                    </span>
                  ))}
                </div>

                {/* Node Title & Breadcrumbs */}
                <div>
                  <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                    {task.node_title}
                  </h4>
                  <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1 mt-0.5">
                    <span>{task.subject_title}</span>
                    <ChevronRight className="w-2.5 h-2.5 opacity-50" />
                    <span>{task.module_title}</span>
                  </div>
                </div>

                {/* Description */}
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {task.description}
                </p>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                {onNavigateToNode && (
                  <button
                    type="button"
                    onClick={() => onNavigateToNode(task.node_id)}
                    className="px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                    title="Jump to topic in curriculum tree"
                  >
                    <span>Topic</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}

                {onStartFocus && (
                  <button
                    type="button"
                    onClick={() =>
                      onStartFocus(task.node_id, task.node_title, task.estimated_minutes)
                    }
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                    title="Start 25m Pomodoro Focus Session"
                  >
                    <Play className="w-3 h-3 fill-white" />
                    <span>Focus Session</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
