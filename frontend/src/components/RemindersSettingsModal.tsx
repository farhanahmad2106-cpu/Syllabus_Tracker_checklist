import React, { useState, useEffect, useRef } from 'react';
import {
  Bell,
  BellRing,
  Calendar,
  Clock,
  CheckCircle2,
  AlertTriangle,
  X,
  Smartphone,
  Globe,
  Sparkles,
  BookOpen,
} from 'lucide-react';
import type { UseSmartRemindersReturn } from '../hooks/useSmartReminders';

interface RemindersSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  reminders: UseSmartRemindersReturn;
}

export const RemindersSettingsModal: React.FC<RemindersSettingsModalProps> = ({
  isOpen,
  onClose,
  reminders,
}) => {
  const {
    preferences,
    permissionStatus,
    upcomingReminders,
    scheduledCount,
    isSyncing,
    syncError,
    isNative,
    requestPermissionAndEnable,
    updatePreferences,
    sendTest,
  } = reminders;

  const [testStatus, setTestStatus] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const modalRef = useRef<HTMLDivElement>(null);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleMasterToggle = async () => {
    if (preferences.enabled) {
      await updatePreferences({ enabled: false });
    } else {
      if (permissionStatus !== 'granted') {
        const granted = await requestPermissionAndEnable();
        if (!granted) return;
      } else {
        await updatePreferences({ enabled: true });
      }
    }
  };

  const handleTestClick = async () => {
    setTestStatus('sending');
    const success = await sendTest();
    if (success) {
      setTestStatus('sent');
      setTimeout(() => setTestStatus('idle'), 3500);
    } else {
      setTestStatus('failed');
      setTimeout(() => setTestStatus('idle'), 3500);
    }
  };

  const formatTriggerDate = (isoStr: string) => {
    try {
      const d = new Date(isoStr);
      return d.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      return isoStr;
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reminders-modal-title"
      data-testid="reminders-settings-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden text-[var(--text-primary)] animate-in zoom-in-95 duration-200"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <BellRing className="w-5 h-5" />
            </div>
            <div>
              <h2 id="reminders-modal-title" className="text-base font-bold tracking-tight">
                Study & Exam Reminders
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Local-first spaced repetition digests and exam countdown alerts
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="reminders-modal-close-btn"
            onClick={onClose}
            aria-label="Close Reminders Settings"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Platform Capability Badge */}
          <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-xs">
            <div className="flex items-center gap-2 text-[var(--text-muted)]">
              {isNative ? (
                <>
                  <Smartphone className="w-4 h-4 text-emerald-500" />
                  <span className="font-medium text-[var(--text-primary)]">
                    Capacitor Native (Android / iOS)
                  </span>
                </>
              ) : (
                <>
                  <Globe className="w-4 h-4 text-blue-500" />
                  <span className="font-medium text-[var(--text-primary)]">PWA / Web Browser Mode</span>
                </>
              )}
            </div>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
              {isNative ? 'Background Alarms Active' : 'Active In-Session'}
            </span>
          </div>

          {/* Web Browser Notice */}
          {!isNative && (
            <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-700 dark:text-blue-300">
              <p className="leading-relaxed">
                <strong>Notice:</strong> Web browsers deliver notifications while this tab or app is open. For background alerts even when your phone is asleep, install our signed Android APK.
              </p>
            </div>
          )}

          {/* Permissions Warning if Denied */}
          {permissionStatus === 'denied' && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Notification permissions blocked</p>
                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  Notifications are disabled in your browser or device settings. Please allow notifications in site settings to receive reminders.
                </p>
              </div>
            </div>
          )}

          {/* Sync Error if any */}
          {syncError && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs">
              {syncError}
            </div>
          )}

          {/* Master Toggle Card */}
          <div className="flex items-center justify-between p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]">
            <div>
              <label htmlFor="master-reminders-toggle" className="text-sm font-semibold cursor-pointer">
                Enable Study & Exam Reminders
              </label>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Automatically schedule study prompts based on your enrolled curriculum
              </p>
            </div>
            <button
              id="master-reminders-toggle"
              type="button"
              role="switch"
              aria-checked={preferences.enabled}
              data-testid="reminders-master-toggle"
              onClick={handleMasterToggle}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden focus:ring-2 focus:ring-emerald-500 ${
                preferences.enabled ? 'bg-emerald-600' : 'bg-gray-300 dark:bg-gray-700'
              }`}
            >
              <span
                aria-hidden="true"
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                  preferences.enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Granular Preferences Section */}
          <div
            className={`space-y-4 transition-opacity duration-200 ${
              preferences.enabled ? 'opacity-100' : 'opacity-40 pointer-events-none'
            }`}
          >
            {/* Preferred Reminder Time */}
            <div className="flex items-center justify-between p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="flex items-center gap-2.5">
                <Clock className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <label htmlFor="reminder-time-input" className="text-xs font-semibold">
                    Daily Notification Time
                  </label>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Local time when daily digests and alerts trigger
                  </p>
                </div>
              </div>
              <input
                id="reminder-time-input"
                type="time"
                data-testid="reminder-time-picker"
                value={preferences.dailyReminderTime || '09:00'}
                onChange={(e) => updatePreferences({ dailyReminderTime: e.target.value })}
                className="px-2.5 py-1 text-xs rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] focus:outline-hidden focus:ring-2 focus:ring-emerald-500/50"
              />
            </div>

            {/* Daily SM-2 Digest Toggle */}
            <div className="flex items-center justify-between p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="flex items-start gap-2.5">
                <BookOpen className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                <div>
                  <label htmlFor="sm2-digest-toggle" className="text-xs font-semibold cursor-pointer">
                    Daily Spaced-Repetition Digest
                  </label>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    Notifies you when flashcards or review topics are due in your SM-2 queue
                  </p>
                </div>
              </div>
              <input
                id="sm2-digest-toggle"
                type="checkbox"
                data-testid="sm2-digest-toggle"
                checked={preferences.enableSm2Digest}
                onChange={(e) => updatePreferences({ enableSm2Digest: e.target.checked })}
                className="w-4 h-4 rounded-md accent-emerald-600 cursor-pointer"
              />
            </div>

            {/* Exam Countdown Alerts Toggle */}
            <div className="flex items-center justify-between p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="flex items-start gap-2.5">
                <Calendar className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <label htmlFor="exam-countdown-toggle" className="text-xs font-semibold cursor-pointer">
                    Exam Countdown Alerts
                  </label>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    Alerts at 7 days, 3 days, and 1 day prior to enrolled exam targets
                  </p>
                  <div className="flex gap-1.5 mt-1.5">
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 font-medium">
                      7 Days
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 font-medium">
                      3 Days
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 font-medium">
                      1 Day
                    </span>
                  </div>
                </div>
              </div>
              <input
                id="exam-countdown-toggle"
                type="checkbox"
                data-testid="exam-countdown-toggle"
                checked={preferences.enableExamCountdowns}
                onChange={(e) => updatePreferences({ enableExamCountdowns: e.target.checked })}
                className="w-4 h-4 rounded-md accent-emerald-600 cursor-pointer"
              />
            </div>

            {/* Test Notification Action */}
            <div className="flex items-center justify-between pt-1">
              <p className="text-xs text-[var(--text-muted)]">Verify alert sound and system banners:</p>
              <button
                type="button"
                data-testid="send-test-notification-btn"
                onClick={handleTestClick}
                disabled={testStatus === 'sending'}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] transition-all cursor-pointer shadow-xs disabled:opacity-60"
              >
                {testStatus === 'sending' ? (
                  <Sparkles className="w-3.5 h-3.5 animate-spin text-emerald-500" />
                ) : testStatus === 'sent' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Bell className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                )}
                <span>
                  {testStatus === 'sending'
                    ? 'Sending...'
                    : testStatus === 'sent'
                    ? 'Test Alert Sent!'
                    : testStatus === 'failed'
                    ? 'Failed to Send'
                    : 'Send Test Alert'}
                </span>
              </button>
            </div>
          </div>

          {/* Upcoming Scheduled Reminders List */}
          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Upcoming Scheduled Reminders ({scheduledCount})
              </h3>
              {isSyncing && (
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                  <Sparkles className="w-3 h-3 animate-spin" />
                  Syncing...
                </span>
              )}
            </div>

            {upcomingReminders.length === 0 ? (
              <div className="p-5 text-center rounded-xl bg-[var(--bg-surface-hover)] border border-dashed border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                {preferences.enabled
                  ? 'No reminders scheduled. Set target exam deadlines or review queue items to populate reminders.'
                  : 'Reminders are turned off. Enable smart reminders above to schedule alerts.'}
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {upcomingReminders.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        {item.category === 'sm2_digest' ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 font-semibold">
                            SM-2 Digest
                          </span>
                        ) : (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 font-semibold">
                            Exam Countdown
                          </span>
                        )}
                        <span className="font-semibold truncate max-w-[200px] text-[var(--text-primary)]">
                          {item.title}
                        </span>
                      </div>
                      <span className="text-[11px] text-[var(--text-muted)] shrink-0 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatTriggerDate(item.triggerAt)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] line-clamp-2">{item.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-end px-5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] shrink-0">
          <button
            type="button"
            data-testid="reminders-modal-done-btn"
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
