/**
 * React hook for managing spaced-repetition and exam countdown smart reminders.
 * Supports cross-platform Capacitor Local Notifications and Web PWA Notifications.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import type {
  ReminderPermissionStatus,
  ReminderPreferences,
  ReminderSyncResult,
  ScheduledReminderItem,
} from '../types/syllabus';
import {
  buildReminderPlan,
  checkNotificationPermissionStatus,
  clearAllScheduledReminders,
  getStoredReminderPreferences,
  getStoredReminderRegistry,
  reconcileReminders,
  requestNotificationPermission,
  saveStoredReminderPreferences,
  sendTestNotification,
  type SyllabusReminderInput,
} from '../lib/notificationScheduler';
import { isNativePlatform } from '../lib/nativeBridge';

export interface UseSmartRemindersOptions {
  userId?: string;
  syllabi?: SyllabusReminderInput[];
  autoSync?: boolean;
}

export interface UseSmartRemindersReturn {
  preferences: ReminderPreferences;
  permissionStatus: ReminderPermissionStatus;
  upcomingReminders: ScheduledReminderItem[];
  scheduledCount: number;
  isSyncing: boolean;
  syncError: string | null;
  isNative: boolean;
  lastSyncResult: ReminderSyncResult | null;
  requestPermissionAndEnable: () => Promise<boolean>;
  updatePreferences: (updates: Partial<ReminderPreferences>) => Promise<void>;
  sendTest: () => Promise<boolean>;
  refreshSchedule: () => Promise<void>;
  clearSchedule: () => Promise<void>;
}

export function useSmartReminders({
  userId,
  syllabi = [],
  autoSync = true,
}: UseSmartRemindersOptions = {}): UseSmartRemindersReturn {
  const [preferences, setPreferences] = useState<ReminderPreferences>(() =>
    getStoredReminderPreferences(userId)
  );

  const [permissionStatus, setPermissionStatus] = useState<ReminderPermissionStatus>('prompt');
  const [upcomingReminders, setUpcomingReminders] = useState<ScheduledReminderItem[]>(() =>
    getStoredReminderRegistry(userId)
  );
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncResult, setLastSyncResult] = useState<ReminderSyncResult | null>(null);
  const [isNative] = useState<boolean>(() => isNativePlatform());

  const prevUserIdRef = useRef<string | undefined>(userId);
  const syllabiRef = useRef<SyllabusReminderInput[]>(syllabi);
  syllabiRef.current = syllabi;

  // Check initial permissions
  useEffect(() => {
    let isSubscribed = true;
    checkNotificationPermissionStatus()
      .then((status) => {
        if (isSubscribed) setPermissionStatus(status);
      })
      .catch(() => {
        if (isSubscribed) setPermissionStatus('unsupported');
      });

    return () => {
      isSubscribed = false;
    };
  }, []);

  // Handle user isolation / switching
  useEffect(() => {
    if (prevUserIdRef.current !== userId) {
      const oldUserId = prevUserIdRef.current;
      prevUserIdRef.current = userId;

      // Clean up previous user's registered reminders
      clearAllScheduledReminders(oldUserId).catch(() => {});

      // Load new user's preferences & registry
      const loadedPrefs = getStoredReminderPreferences(userId);
      setPreferences(loadedPrefs);
      setUpcomingReminders(getStoredReminderRegistry(userId));
    }
  }, [userId]);

  // Synchronize scheduled notifications with the current syllabus state & preferences
  const refreshSchedule = useCallback(async () => {
    setIsSyncing(true);
    setSyncError(null);

    try {
      if (!preferences.enabled) {
        await clearAllScheduledReminders(userId);
        setUpcomingReminders([]);
        setLastSyncResult(null);
        return;
      }

      // Check permissions first
      const perm = await checkNotificationPermissionStatus();
      setPermissionStatus(perm);
      if (perm === 'denied') {
        setSyncError('Notification permissions are denied in system settings.');
        return;
      }

      const plan = buildReminderPlan({
        preferences,
        syllabi: syllabiRef.current,
      });

      const result = await reconcileReminders(plan, userId);
      setUpcomingReminders(result.activeReminders);
      setLastSyncResult(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to reconcile smart reminders';
      setSyncError(msg);
      console.error('[useSmartReminders] refreshSchedule error:', err);
    } finally {
      setIsSyncing(false);
    }
  }, [preferences, userId]);

  // Auto-sync when preferences or syllabus inputs change
  useEffect(() => {
    if (autoSync) {
      refreshSchedule();
    }
  }, [autoSync, refreshSchedule, syllabi]);

  const updatePreferences = useCallback(
    async (updates: Partial<ReminderPreferences>) => {
      const next = { ...preferences, ...updates };
      setPreferences(next);
      saveStoredReminderPreferences(next, userId);

      if (updates.enabled === false) {
        await clearAllScheduledReminders(userId);
        setUpcomingReminders([]);
      }
    },
    [preferences, userId]
  );

  const requestPermissionAndEnable = useCallback(async (): Promise<boolean> => {
    try {
      const status = await requestNotificationPermission();
      setPermissionStatus(status);
      if (status === 'granted') {
        await updatePreferences({ enabled: true });
        return true;
      }
      return false;
    } catch (err) {
      console.error('[useSmartReminders] Request permission error:', err);
      return false;
    }
  }, [updatePreferences]);

  const sendTest = useCallback(async (): Promise<boolean> => {
    try {
      return await sendTestNotification();
    } catch (err) {
      console.error('[useSmartReminders] Send test error:', err);
      return false;
    }
  }, []);

  const clearSchedule = useCallback(async () => {
    await clearAllScheduledReminders(userId);
    setUpcomingReminders([]);
    await updatePreferences({ enabled: false });
  }, [userId, updatePreferences]);

  return {
    preferences,
    permissionStatus,
    upcomingReminders,
    scheduledCount: upcomingReminders.length,
    isSyncing,
    syncError,
    isNative,
    lastSyncResult,
    requestPermissionAndEnable,
    updatePreferences,
    sendTest,
    refreshSchedule,
    clearSchedule,
  };
}
