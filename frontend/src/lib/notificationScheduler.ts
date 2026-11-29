/**
 * Pure TypeScript Notification Scheduling & Platform Reconciliation Engine.
 *
 * Implements deterministic 32-bit positive integer IDs, daily SM-2 digest reminders,
 * multi-tier exam countdown alerts (7 days, 3 days, 1 day), leaf-only completion checks,
 * elective exclusion rules, and platform adapters for Capacitor Native & PWA/Web.
 */

import type {
  HierarchicalSyllabus,
  PacingMetrics,
  ReminderPermissionStatus,
  ReminderPreferences,
  ReminderSyncResult,
  ScheduledReminderItem,
} from '../types/syllabus';
import { isNativePlatform } from './nativeBridge';
import { getDescendantLeafIds, isSubjectEnrolled } from './progress';

export const DEFAULT_REMINDER_PREFERENCES: ReminderPreferences = {
  enabled: false,
  dailyReminderTime: '09:00',
  enableSm2Digest: true,
  enableExamCountdowns: true,
  examLeadDays: [7, 3, 1],
};

const STORAGE_PREFS_KEY_PREFIX = 'syllabus_tracker_reminder_preferences_v1';
const STORAGE_REGISTRY_KEY_PREFIX = 'syllabus_tracker_reminders_registry_v1';

/**
 * Deterministically hash any logical tag string to a 31-bit positive integer (1 to 2,147,483,647).
 * Safe for Android Java `int` and Capacitor Local Notifications requirements.
 */
export function hashStringTo32BitId(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  // Clamp to positive 31-bit integer [1, 0x7fffffff]
  const positive = (hash >>> 0) & 0x7fffffff;
  return positive === 0 ? 1 : positive;
}

/**
 * Safely parse date strings into local calendar parts (year, month 0-indexed, day).
 * Prevents UTC midnight shifts caused by `new Date("YYYY-MM-DD")`.
 */
export function parseLocalDateParts(dateStr: string): { year: number; month: number; day: number } | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10) - 1;
    const day = parseInt(match[3], 10);
    return { year, month, day };
  }
  const parsed = new Date(dateStr);
  if (isNaN(parsed.getTime())) return null;
  return {
    year: parsed.getFullYear(),
    month: parsed.getMonth(),
    day: parsed.getDate(),
  };
}

/**
 * Format local calendar date as "YYYY-MM-DD".
 */
export function formatLocalDateOnly(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parse "HH:MM" string to hours and minutes, defaulting to 9:00.
 */
export function parseReminderTime(timeStr?: string): { hours: number; minutes: number } {
  if (!timeStr) return { hours: 9, minutes: 0 };
  const parts = timeStr.split(':');
  const hours = parseInt(parts[0], 10);
  const minutes = parseInt(parts[1], 10);
  return {
    hours: isNaN(hours) ? 9 : Math.min(23, Math.max(0, hours)),
    minutes: isNaN(minutes) ? 0 : Math.min(59, Math.max(0, minutes)),
  };
}

/**
 * Inspect a syllabus hierarchy to locate a node's title and enrollment state.
 */
export function findNodeInfo(
  syllabus: HierarchicalSyllabus | null | undefined,
  nodeId: string
): { title: string; isEnrolled: boolean } | null {
  if (!syllabus || !nodeId) return null;
  if (syllabus.id === nodeId) {
    return { title: syllabus.title, isEnrolled: true };
  }

  for (const yr of syllabus.years || []) {
    if (yr.id === nodeId) return { title: yr.title, isEnrolled: true };
    for (const sem of yr.semesters || []) {
      if (sem.id === nodeId) return { title: sem.title, isEnrolled: true };
      for (const subj of sem.subjects || []) {
        const subjEnrolled = isSubjectEnrolled(subj);
        if (subj.id === nodeId) {
          return { title: subj.title, isEnrolled: subjEnrolled };
        }
        for (const mod of subj.modules || []) {
          if (mod.id === nodeId) {
            return { title: mod.title, isEnrolled: subjEnrolled };
          }
          for (const top of mod.topics || []) {
            if (top.id === nodeId) {
              return { title: top.title, isEnrolled: subjEnrolled };
            }
          }
        }
      }
    }
  }
  return null;
}

export interface SyllabusReminderInput {
  id: string;
  title: string;
  deadlines?: Record<string, PacingMetrics> | null;
  syllabus?: HierarchicalSyllabus | null;
  completedLeafIds?: Set<string> | string[];
  dueRevisionsCount?: number;
}

export interface ReminderPlanParams {
  preferences: ReminderPreferences;
  syllabi: SyllabusReminderInput[];
  now?: Date; // Injected for deterministic testing
}

/**
 * Pure planning function. Evaluates enrollment, completion, and deadlines to compute
 * the exact list of reminders that should be scheduled.
 */
export function buildReminderPlan(params: ReminderPlanParams): ScheduledReminderItem[] {
  const { preferences, syllabi, now = new Date() } = params;

  if (!preferences.enabled) {
    return [];
  }

  const { hours, minutes } = parseReminderTime(preferences.dailyReminderTime);
  const plannedItems: ScheduledReminderItem[] = [];

  for (const item of syllabi) {
    const { id: syllabusId, title: syllabusTitle, deadlines, syllabus, completedLeafIds, dueRevisionsCount = 0 } = item;

    // --- 1. Daily SM-2 Spaced-Repetition Digest ---
    if (preferences.enableSm2Digest && dueRevisionsCount > 0) {
      // Calculate today's trigger candidate
      const todayTrigger = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, 0, 0);

      let targetTrigger: Date;
      if (todayTrigger.getTime() > now.getTime()) {
        targetTrigger = todayTrigger;
      } else {
        // Passed for today, schedule for tomorrow
        targetTrigger = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, hours, minutes, 0, 0);
      }

      const dateStr = formatLocalDateOnly(targetTrigger);
      const tag = `sm2-daily-${syllabusId}-${dateStr}`;
      const reminderId = hashStringTo32BitId(tag);

      plannedItems.push({
        id: reminderId,
        tag,
        category: 'sm2_digest',
        title: `📚 Spaced Repetition Due: ${syllabusTitle}`,
        body: `You have ${dueRevisionsCount} topic${dueRevisionsCount > 1 ? 's' : ''} due for review today. Keep your memory streak strong!`,
        triggerAt: targetTrigger.toISOString(),
        syllabusId,
        syllabusTitle,
        extra: {
          type: 'sm2_digest',
          syllabusId,
          dueRevisionsCount,
        },
      });
    }

    // --- 2. Exam Countdown Alerts (7 days, 3 days, 1 day) ---
    if (preferences.enableExamCountdowns && deadlines) {
      const completedSet = completedLeafIds instanceof Set ? completedLeafIds : new Set(completedLeafIds || []);
      const leadOffsets = (preferences.examLeadDays && preferences.examLeadDays.length > 0)
        ? preferences.examLeadDays
        : [7, 3, 1];

      for (const [nodeId, metrics] of Object.entries(deadlines)) {
        if (!metrics || !metrics.target_date) continue;

        // Check enrollment if syllabus hierarchy is available
        if (syllabus) {
          const nodeInfo = findNodeInfo(syllabus, nodeId);
          if (nodeInfo && !nodeInfo.isEnrolled) {
            // Unenrolled elective or branch -> Exclude
            continue;
          }
        }

        // Check completion suppression:
        // If remaining_leaves === 0, or status is completed, or all descendant leaves are checked
        let isFullyCompleted = false;
        if (metrics.remaining_leaves === 0 || metrics.status === 'completed') {
          isFullyCompleted = true;
        } else if (syllabus) {
          const descendantLeaves = getDescendantLeafIds(syllabus, nodeId, true);
          if (descendantLeaves.length > 0 && descendantLeaves.every((leafId) => completedSet.has(leafId))) {
            isFullyCompleted = true;
          }
        }

        if (isFullyCompleted) {
          // Suppress exam countdown reminder for 100% completed branch
          continue;
        }

        const dateParts = parseLocalDateParts(metrics.target_date);
        if (!dateParts) continue;

        const targetExamDate = new Date(dateParts.year, dateParts.month, dateParts.day, hours, minutes, 0, 0);

        // If target exam date itself is in the past, skip
        if (targetExamDate.getTime() <= now.getTime()) {
          continue;
        }

        const nodeTitle = (syllabus ? findNodeInfo(syllabus, nodeId)?.title : null) || 'Target Exam';
        const remainingLeavesCount = metrics.remaining_leaves ?? 1;

        for (const offset of leadOffsets) {
          const triggerDate = new Date(dateParts.year, dateParts.month, dateParts.day - offset, hours, minutes, 0, 0);

          // Only schedule if trigger date is strictly in the future and on or before the target exam date
          if (triggerDate.getTime() > now.getTime() && triggerDate.getTime() <= targetExamDate.getTime()) {
            const triggerDateStr = formatLocalDateOnly(triggerDate);
            const tag = `exam-${syllabusId}-${nodeId}-${offset}-${triggerDateStr}`;
            const reminderId = hashStringTo32BitId(tag);

            const offsetLabel = offset === 1 ? 'Tomorrow!' : `${offset} Days Left!`;
            plannedItems.push({
              id: reminderId,
              tag,
              category: 'exam_countdown',
              title: `⏳ Exam Alert: ${offsetLabel}`,
              body: `${remainingLeavesCount} topic${remainingLeavesCount > 1 ? 's' : ''} remaining for "${nodeTitle}" in ${syllabusTitle}. Stay on track with your study plan!`,
              triggerAt: triggerDate.toISOString(),
              syllabusId,
              syllabusTitle,
              nodeId,
              nodeTitle,
              extra: {
                type: 'exam_countdown',
                syllabusId,
                nodeId,
                offsetDays: offset,
                targetDate: metrics.target_date,
              },
            });
          }
        }
      }
    }
  }

  // Sort upcoming reminders by earliest trigger time
  return plannedItems.sort((a, b) => new Date(a.triggerAt).getTime() - new Date(b.triggerAt).getTime());
}

// =========================================================================
// Storage & Persistence Helpers
// =========================================================================

export function getPreferencesStorageKey(userId?: string): string {
  return `${STORAGE_PREFS_KEY_PREFIX}_${userId || 'anonymous'}`;
}

export function getRegistryStorageKey(userId?: string): string {
  return `${STORAGE_REGISTRY_KEY_PREFIX}_${userId || 'anonymous'}`;
}

export function getStoredReminderPreferences(userId?: string): ReminderPreferences {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_REMINDER_PREFERENCES };
    const raw = localStorage.getItem(getPreferencesStorageKey(userId));
    if (!raw) return { ...DEFAULT_REMINDER_PREFERENCES };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_REMINDER_PREFERENCES,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_REMINDER_PREFERENCES };
  }
}

export function saveStoredReminderPreferences(preferences: ReminderPreferences, userId?: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(getPreferencesStorageKey(userId), JSON.stringify(preferences));
  } catch (err) {
    console.warn('[notificationScheduler] Failed to persist preferences:', err);
  }
}

export function getStoredReminderRegistry(userId?: string): ScheduledReminderItem[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(getRegistryStorageKey(userId));
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function saveStoredReminderRegistry(items: ScheduledReminderItem[], userId?: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(getRegistryStorageKey(userId), JSON.stringify(items));
  } catch (err) {
    console.warn('[notificationScheduler] Failed to persist reminder registry:', err);
  }
}

export function clearStoredReminderRegistry(userId?: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(getRegistryStorageKey(userId));
  } catch {
    // Ignore error
  }
}

// =========================================================================
// Platform Adapters
// =========================================================================

/**
 * In-session Web Timers registry for PWA / Web browser execution
 */
class WebTimerRegistry {
  private timers: Map<number, ReturnType<typeof setTimeout>> = new Map();

  clearAll(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  register(id: number, triggerAt: Date, callback: () => void): void {
    if (this.timers.has(id)) {
      clearTimeout(this.timers.get(id));
      this.timers.delete(id);
    }
    const delay = triggerAt.getTime() - Date.now();
    // Cap delay to 24 hours to prevent setTimeout 32-bit integer overflow
    if (delay <= 0 || delay > 86400000) return;

    const timer = setTimeout(() => {
      this.timers.delete(id);
      callback();
    }, delay);
    this.timers.set(id, timer);
  }

  cancel(id: number): void {
    if (this.timers.has(id)) {
      clearTimeout(this.timers.get(id));
      this.timers.delete(id);
    }
  }
}

const webTimerRegistry = new WebTimerRegistry();

/**
 * Native Capacitor Local Notifications Adapter
 */
export const NativeNotificationAdapter = {
  async isAvailable(): Promise<boolean> {
    return isNativePlatform();
  },

  async checkPermissions(): Promise<ReminderPermissionStatus> {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const res = await LocalNotifications.checkPermissions();
      if (res.display === 'granted') return 'granted';
      if (res.display === 'denied') return 'denied';
      return 'prompt';
    } catch {
      return 'unsupported';
    }
  },

  async requestPermissions(): Promise<ReminderPermissionStatus> {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const res = await LocalNotifications.requestPermissions();
      if (res.display === 'granted') return 'granted';
      if (res.display === 'denied') return 'denied';
      return 'prompt';
    } catch {
      return 'denied';
    }
  },

  async reconcile(
    plan: ScheduledReminderItem[],
    userId?: string
  ): Promise<ReminderSyncResult> {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const existingRegistry = getStoredReminderRegistry(userId);
    const existingIds = new Set(existingRegistry.map((item) => item.id));
    const plannedIds = new Set(plan.map((item) => item.id));

    // 1. Identify IDs to cancel (in previous registry but not in current plan)
    const toCancelIds = Array.from(existingIds).filter((id) => !plannedIds.has(id));
    if (toCancelIds.length > 0) {
      try {
        await LocalNotifications.cancel({
          notifications: toCancelIds.map((id) => ({ id })),
        });
      } catch (err) {
        console.warn('[NativeNotificationAdapter] Cancel error:', err);
      }
    }

    // 2. Schedule items in current plan
    if (plan.length > 0) {
      const notifications = plan.map((item) => ({
        id: item.id,
        title: item.title,
        body: item.body,
        schedule: {
          at: new Date(item.triggerAt),
          allowWhileIdle: true,
        },
        extra: item.extra,
      }));

      await LocalNotifications.schedule({ notifications });
    }

    saveStoredReminderRegistry(plan, userId);

    return {
      scheduledCount: plan.length,
      cancelledCount: toCancelIds.length,
      activeReminders: plan,
      platform: 'native',
      timestamp: new Date().toISOString(),
    };
  },

  async clearAll(userId?: string): Promise<void> {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const existingRegistry = getStoredReminderRegistry(userId);
      if (existingRegistry.length > 0) {
        await LocalNotifications.cancel({
          notifications: existingRegistry.map((item) => ({ id: item.id })),
        });
      }
    } catch (err) {
      console.warn('[NativeNotificationAdapter] clearAll error:', err);
    } finally {
      clearStoredReminderRegistry(userId);
    }
  },

  async sendTest(): Promise<boolean> {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      await LocalNotifications.schedule({
        notifications: [
          {
            id: 999999,
            title: '🔔 Test Study Reminder',
            body: 'Smart study notifications are active and ready to keep your revision and exam schedule on track!',
            schedule: {
              at: new Date(Date.now() + 1000), // Fire in 1 second
              allowWhileIdle: true,
            },
          },
        ],
      });
      return true;
    } catch (err) {
      console.error('[NativeNotificationAdapter] sendTest failed:', err);
      return false;
    }
  },
};

/**
 * Web / PWA Notification Adapter (Service Worker & Notification API)
 */
export const WebNotificationAdapter = {
  isAvailable(): boolean {
    return typeof window !== 'undefined' && 'Notification' in window;
  },

  async checkPermissions(): Promise<ReminderPermissionStatus> {
    if (!this.isAvailable()) return 'unsupported';
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    return 'prompt';
  },

  async requestPermissions(): Promise<ReminderPermissionStatus> {
    if (!this.isAvailable()) return 'unsupported';
    try {
      const result = await Notification.requestPermission();
      if (result === 'granted') return 'granted';
      if (result === 'denied') return 'denied';
      return 'prompt';
    } catch {
      return 'denied';
    }
  },

  async reconcile(
    plan: ScheduledReminderItem[],
    userId?: string
  ): Promise<ReminderSyncResult> {
    const existingRegistry = getStoredReminderRegistry(userId);
    const existingIds = new Set(existingRegistry.map((item) => item.id));
    const plannedIds = new Set(plan.map((item) => item.id));

    const toCancelIds = Array.from(existingIds).filter((id) => !plannedIds.has(id));
    for (const id of toCancelIds) {
      webTimerRegistry.cancel(id);
    }

    // Schedule in-session timers for items firing within the current session
    for (const item of plan) {
      webTimerRegistry.register(item.id, new Date(item.triggerAt), () => {
        this.dispatchNotification(item.title, item.body, item.tag, item.extra);
      });
    }

    saveStoredReminderRegistry(plan, userId);

    return {
      scheduledCount: plan.length,
      cancelledCount: toCancelIds.length,
      activeReminders: plan,
      platform: 'web',
      timestamp: new Date().toISOString(),
    };
  },

  async dispatchNotification(
    title: string,
    body: string,
    tag?: string,
    extra?: Record<string, unknown>
  ): Promise<boolean> {
    if (!this.isAvailable() || Notification.permission !== 'granted') {
      return false;
    }

    try {
      if ('serviceWorker' in navigator && navigator.serviceWorker.ready) {
        const registration = await navigator.serviceWorker.ready;
        if (registration && registration.showNotification) {
          await registration.showNotification(title, {
            body,
            icon: '/pwa-192x192.png',
            tag,
            data: extra,
          });
          return true;
        }
      }

      new Notification(title, { body, tag });
      return true;
    } catch (err) {
      console.warn('[WebNotificationAdapter] dispatchNotification fallback:', err);
      try {
        new Notification(title, { body, tag });
        return true;
      } catch {
        return false;
      }
    }
  },

  async clearAll(userId?: string): Promise<void> {
    webTimerRegistry.clearAll();
    clearStoredReminderRegistry(userId);
  },

  async sendTest(): Promise<boolean> {
    return this.dispatchNotification(
      '🔔 Test Study Reminder',
      'Smart study notifications are active and ready to keep your revision and exam schedule on track!'
    );
  },
};

// =========================================================================
// Unified Public Notification API
// =========================================================================

export async function checkNotificationPermissionStatus(): Promise<ReminderPermissionStatus> {
  if (isNativePlatform()) {
    return NativeNotificationAdapter.checkPermissions();
  }
  return WebNotificationAdapter.checkPermissions();
}

export async function requestNotificationPermission(): Promise<ReminderPermissionStatus> {
  if (isNativePlatform()) {
    return NativeNotificationAdapter.requestPermissions();
  }
  return WebNotificationAdapter.requestPermissions();
}

export async function reconcileReminders(
  plan: ScheduledReminderItem[],
  userId?: string
): Promise<ReminderSyncResult> {
  if (isNativePlatform()) {
    return NativeNotificationAdapter.reconcile(plan, userId);
  }
  return WebNotificationAdapter.reconcile(plan, userId);
}

export async function clearAllScheduledReminders(userId?: string): Promise<void> {
  if (isNativePlatform()) {
    await NativeNotificationAdapter.clearAll(userId);
  }
  await WebNotificationAdapter.clearAll(userId);
}

export async function sendTestNotification(): Promise<boolean> {
  if (isNativePlatform()) {
    return NativeNotificationAdapter.sendTest();
  }
  return WebNotificationAdapter.sendTest();
}
