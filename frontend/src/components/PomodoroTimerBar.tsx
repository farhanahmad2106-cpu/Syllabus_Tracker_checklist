/**
 * Global Pomodoro Timer Bar & Responsive Configuration Popover
 * Native adaptive design tokens, accessible touch targets, and topic-linked study controls.
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Coffee,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Target,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { PomodoroTimerState } from '../hooks/usePomodoroTimer';
import type { HierarchicalSyllabus } from '../types/syllabus';
import { isSubjectEnrolled } from './SyllabusTree';

export interface PomodoroTimerBarProps {
  timer: PomodoroTimerState;
  activeSyllabus?: HierarchicalSyllabus | null;
  onMarkTopicComplete?: (leafId: string) => void;
}

export function formatTimeMMSS(totalSeconds: number): string {
  const m = Math.floor(Math.max(0, totalSeconds) / 60);
  const s = Math.max(0, totalSeconds) % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const PomodoroTimerBar: React.FC<PomodoroTimerBarProps> = ({
  timer,
  activeSyllabus,
  onMarkTopicComplete,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [customFocusInput, setCustomFocusInput] = useState(String(timer.focusDurationMinutes));
  const [customBreakInput, setCustomBreakInput] = useState(String(timer.breakDurationMinutes));
  const [showTopicPicker, setShowTopicPicker] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  // Close popover on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setShowTopicPicker(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Extract enrolled modules and subtopics from active syllabus
  const enrolledTopics = React.useMemo(() => {
    if (!activeSyllabus) return [];
    const list: Array<{ id: string; title: string; parentSubject: string }> = [];

    for (const yr of activeSyllabus.years || []) {
      for (const sem of yr.semesters || []) {
        for (const subj of sem.subjects || []) {
          if (!isSubjectEnrolled(subj)) continue;
          for (const mod of subj.modules || []) {
            // Module as target
            list.push({
              id: mod.id,
              title: mod.title,
              parentSubject: subj.title,
            });
            // Subtopics as target
            for (const top of mod.topics || []) {
              list.push({
                id: top.id,
                title: top.title,
                parentSubject: `${subj.title} › ${mod.title}`,
              });
            }
          }
        }
      }
    }
    return list;
  }, [activeSyllabus]);

  // Visual status pill classes
  const getPhaseBadge = () => {
    switch (timer.phase) {
      case 'focus':
        return {
          bg: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
          dot: 'bg-emerald-500 animate-pulse',
          label: 'Focus',
        };
      case 'break':
        return {
          bg: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
          dot: 'bg-amber-500 animate-pulse',
          label: 'Break',
        };
      case 'paused':
        return {
          bg: 'bg-zinc-500/10 text-zinc-700 dark:text-zinc-300 border-zinc-500/30',
          dot: 'bg-zinc-400',
          label: 'Paused',
        };
      case 'completed':
        return {
          bg: 'bg-teal-500/10 text-teal-700 dark:text-teal-400 border-teal-500/30',
          dot: 'bg-teal-500',
          label: 'Done',
        };
      default:
        return {
          bg: 'bg-surface-elevated text-text-muted border-border-subtle',
          dot: 'bg-zinc-400',
          label: 'Idle',
        };
    }
  };

  const badge = getPhaseBadge();

  return (
    <div className="relative inline-flex items-center" ref={popoverRef}>
      {/* Compact Header Bar Widget */}
      <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-border-subtle bg-surface-elevated shadow-xs text-xs font-medium text-text-primary">
        {/* Click to open settings popover */}
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="flex items-center gap-1.5 hover:opacity-80 transition-opacity focus:outline-hidden focus:ring-1 focus:ring-accent-primary rounded px-1 py-0.5"
          aria-label="Pomodoro Timer Settings"
          title="Click to configure Pomodoro Timer"
        >
          <Clock className="w-3.5 h-3.5 text-accent-primary" />
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] uppercase font-semibold ${badge.bg}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />
            {badge.label}
          </span>
          <span className="font-mono text-xs tabular-nums font-semibold tracking-wider text-text-primary">
            {formatTimeMMSS(timer.remainingSeconds)}
          </span>
          {timer.targetNodeTitle && (
            <span
              className="max-w-[100px] sm:max-w-[140px] truncate text-text-muted text-[11px]"
              title={timer.targetNodeTitle}
            >
              • {timer.targetNodeTitle}
            </span>
          )}
          <ChevronDown className="w-3 h-3 text-text-muted" />
        </button>

        {/* Quick Inline Play/Pause Control */}
        <div className="flex items-center gap-1 pl-1 border-l border-border-subtle">
          {timer.isRunning ? (
            <button
              type="button"
              onClick={timer.pause}
              className="p-1 rounded hover:bg-surface-hover text-text-secondary hover:text-text-primary transition-colors focus:outline-hidden"
              aria-label="Pause Timer"
              title="Pause Timer"
            >
              <Pause className="w-3.5 h-3.5" />
            </button>
          ) : timer.isPaused ? (
            <button
              type="button"
              onClick={timer.resume}
              className="p-1 rounded hover:bg-surface-hover text-emerald-600 dark:text-emerald-400 transition-colors focus:outline-hidden"
              aria-label="Resume Timer"
              title="Resume Timer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => timer.start()}
              className="p-1 rounded hover:bg-surface-hover text-emerald-600 dark:text-emerald-400 transition-colors focus:outline-hidden"
              aria-label="Start Focus Session"
              title="Start Focus Session"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
            </button>
          )}

          <button
            type="button"
            onClick={timer.reset}
            disabled={timer.phase === 'idle'}
            className="p-1 rounded hover:bg-surface-hover text-text-muted hover:text-text-primary disabled:opacity-30 transition-colors focus:outline-hidden"
            aria-label="Reset Timer"
            title="Reset Timer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Popover Modal / Dropdown Panel */}
      {isOpen && (
        <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 rounded-xl border border-border-subtle bg-surface-elevated p-4 shadow-xl z-50 text-text-primary animate-in fade-in zoom-in-95 duration-100">
          {/* Header */}
          <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-accent-primary" />
              <h3 className="text-sm font-semibold text-text-primary">Pomodoro Focus Timer</h3>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={timer.toggleSound}
                className="p-1.5 rounded-md hover:bg-surface-hover text-text-secondary hover:text-text-primary transition-colors focus:outline-hidden"
                aria-label={timer.soundEnabled ? 'Mute Chime' : 'Enable Chime'}
                title={timer.soundEnabled ? 'Mute Chime' : 'Enable Chime'}
              >
                {timer.soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-text-muted" />}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-md hover:bg-surface-hover text-text-muted hover:text-text-primary transition-colors focus:outline-hidden"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Big Live Countdown Display */}
          <div className="my-4 flex flex-col items-center justify-center p-4 rounded-xl bg-surface border border-border-subtle">
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-xs uppercase font-semibold mb-2 ${badge.bg}`}
            >
              <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
              {badge.label} Phase
            </span>
            <div className="font-mono text-4xl sm:text-5xl font-bold tabular-nums tracking-widest text-text-primary my-1">
              {formatTimeMMSS(timer.remainingSeconds)}
            </div>
            {timer.targetNodeTitle ? (
              <div className="flex items-center gap-1.5 text-xs text-text-secondary mt-1 max-w-full px-2 text-center">
                <Target className="w-3.5 h-3.5 text-accent-primary shrink-0" />
                <span className="truncate font-medium">{timer.targetNodeTitle}</span>
              </div>
            ) : (
              <span className="text-xs text-text-muted mt-1 italic">No target topic linked</span>
            )}
          </div>

          {/* Main Controls Row */}
          <div className="flex items-center justify-center gap-2 mb-4">
            {timer.isRunning ? (
              <button
                type="button"
                onClick={timer.pause}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-surface border border-border-subtle hover:bg-surface-hover font-medium text-xs text-text-primary transition-colors"
              >
                <Pause className="w-3.5 h-3.5" />
                Pause
              </button>
            ) : timer.isPaused ? (
              <button
                type="button"
                onClick={timer.resume}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Resume Focus
              </button>
            ) : (
              <button
                type="button"
                onClick={() => timer.start()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Start Focus
              </button>
            )}

            <button
              type="button"
              onClick={timer.reset}
              disabled={timer.phase === 'idle'}
              className="flex items-center gap-1 px-3 py-2 rounded-lg border border-border-subtle hover:bg-surface-hover text-text-secondary hover:text-text-primary disabled:opacity-30 text-xs font-medium transition-colors"
              title="Reset Timer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>

            {timer.phase === 'focus' && timer.isRunning && (
              <button
                type="button"
                onClick={timer.skipToBreak}
                className="flex items-center gap-1 px-3 py-2 rounded-lg border border-border-subtle hover:bg-surface-hover text-text-secondary hover:text-text-primary text-xs font-medium transition-colors"
                title="Skip to Break"
              >
                <SkipForward className="w-3.5 h-3.5" />
                Break
              </button>
            )}

            {timer.phase === 'break' && (
              <button
                type="button"
                onClick={timer.startNextFocus}
                className="flex items-center gap-1 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors"
                title="Start Next Focus"
              >
                <SkipForward className="w-3.5 h-3.5" />
                Next Focus
              </button>
            )}
          </div>

          {/* Preset Selector */}
          <div className="space-y-1.5 mb-4">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              Focus Presets
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => timer.setPreset('pomodoro_25')}
                className={`px-2 py-1.5 rounded-lg border text-xs font-medium transition-all ${
                  timer.preset === 'pomodoro_25'
                    ? 'border-accent-primary bg-accent-primary/10 text-accent-primary font-semibold'
                    : 'border-border-subtle hover:bg-surface-hover text-text-secondary'
                }`}
              >
                Classic 25/5
              </button>
              <button
                type="button"
                onClick={() => timer.setPreset('deep_50')}
                className={`px-2 py-1.5 rounded-lg border text-xs font-medium transition-all ${
                  timer.preset === 'deep_50'
                    ? 'border-accent-primary bg-accent-primary/10 text-accent-primary font-semibold'
                    : 'border-border-subtle hover:bg-surface-hover text-text-secondary'
                }`}
              >
                Deep Work 50/10
              </button>
              <button
                type="button"
                onClick={() => timer.setPreset('custom')}
                className={`px-2 py-1.5 rounded-lg border text-xs font-medium transition-all ${
                  timer.preset === 'custom'
                    ? 'border-accent-primary bg-accent-primary/10 text-accent-primary font-semibold'
                    : 'border-border-subtle hover:bg-surface-hover text-text-secondary'
                }`}
              >
                Custom
              </button>
            </div>
          </div>

          {/* Custom Duration Inputs */}
          {timer.preset === 'custom' && (
            <div className="p-3 mb-4 rounded-lg bg-surface border border-border-subtle space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-text-muted font-medium block mb-1">
                    Focus (5–120 min)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={120}
                    value={customFocusInput}
                    onChange={(e) => setCustomFocusInput(e.target.value)}
                    className="w-full px-2 py-1 text-xs rounded border border-border-subtle bg-surface-elevated text-text-primary focus:outline-hidden focus:ring-1 focus:ring-accent-primary font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-text-muted font-medium block mb-1">
                    Break (1–30 min)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={customBreakInput}
                    onChange={(e) => setCustomBreakInput(e.target.value)}
                    className="w-full px-2 py-1 text-xs rounded border border-border-subtle bg-surface-elevated text-text-primary focus:outline-hidden focus:ring-1 focus:ring-accent-primary font-mono"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  timer.setCustomDuration(Number(customFocusInput), Number(customBreakInput));
                }}
                className="w-full py-1 rounded bg-surface-elevated border border-border-subtle hover:bg-surface-hover text-xs font-medium text-text-primary transition-colors"
              >
                Apply Custom Times
              </button>
            </div>
          )}

          {/* Topic Linking Section */}
          <div className="space-y-1.5 pt-2 border-t border-border-subtle">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Linked Syllabus Topic
              </label>
              {timer.targetNodeId && (
                <button
                  type="button"
                  onClick={() => timer.setTarget(null, null, null)}
                  className="text-[10px] text-red-500 hover:underline"
                >
                  Clear Link
                </button>
              )}
            </div>

            {timer.targetNodeTitle ? (
              <div className="p-2 rounded-lg bg-surface border border-border-subtle text-xs flex items-center justify-between">
                <span className="truncate font-medium text-text-primary pr-2">
                  {timer.targetNodeTitle}
                </span>
                <button
                  type="button"
                  onClick={() => setShowTopicPicker((prev) => !prev)}
                  className="text-xs text-accent-primary hover:underline shrink-0"
                >
                  Change
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowTopicPicker((prev) => !prev)}
                className="w-full py-1.5 px-3 rounded-lg border border-dashed border-border-subtle hover:border-accent-primary text-xs text-text-muted hover:text-accent-primary transition-colors flex items-center justify-center gap-1.5"
              >
                <Target className="w-3.5 h-3.5" />
                Select Syllabus Topic to Track
              </button>
            )}

            {/* Topic Dropdown Picker */}
            {showTopicPicker && (
              <div className="max-h-48 overflow-y-auto rounded-lg border border-border-subtle bg-surface p-1 mt-1 space-y-0.5">
                {enrolledTopics.length === 0 ? (
                  <div className="p-2 text-xs text-text-muted text-center italic">
                    No enrolled syllabus topics available
                  </div>
                ) : (
                  enrolledTopics.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        timer.setTarget(t.id, t.title, activeSyllabus?.id || null);
                        setShowTopicPicker(false);
                      }}
                      className="w-full text-left p-1.5 rounded hover:bg-surface-hover text-xs flex flex-col transition-colors"
                    >
                      <span className="font-medium text-text-primary truncate">{t.title}</span>
                      <span className="text-[10px] text-text-muted truncate">{t.parentSubject}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Completion Toast Notification */}
      {timer.lastCompletedSession && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm w-full bg-surface-elevated border border-emerald-500/40 rounded-xl p-4 shadow-2xl animate-in slide-in-from-bottom-3 duration-200">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-text-primary">Focus Session Completed!</h4>
                <button
                  type="button"
                  onClick={timer.dismissCompletion}
                  className="p-1 rounded text-text-muted hover:text-text-primary"
                  aria-label="Dismiss Notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-xs text-text-secondary mt-1 truncate">
                {timer.lastCompletedSession.nodeTitle}
              </p>
              <p className="text-[11px] text-text-muted mt-0.5">
                {timer.lastCompletedSession.durationMinutes} minutes recorded to your study telemetry.
              </p>

              {/* Action buttons */}
              <div className="flex items-center gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => {
                    timer.skipToBreak();
                    timer.dismissCompletion();
                  }}
                  className="px-2.5 py-1 rounded bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-xs font-medium transition-colors flex items-center gap-1"
                >
                  <Coffee className="w-3 h-3" />
                  Take Break
                </button>

                {onMarkTopicComplete && timer.lastCompletedSession.nodeId && (
                  <button
                    type="button"
                    onClick={() => {
                      if (timer.lastCompletedSession?.nodeId) {
                        onMarkTopicComplete(timer.lastCompletedSession.nodeId);
                      }
                      timer.dismissCompletion();
                    }}
                    className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors"
                  >
                    Mark Topic Complete
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
