import '../setupTests';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { renderHook, act } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  hashStringTo32BitId,
  parseLocalDateParts,
  parseReminderTime,
  findNodeInfo,
  buildReminderPlan,
  getStoredReminderPreferences,
  saveStoredReminderPreferences,
  getStoredReminderRegistry,
  saveStoredReminderRegistry,
  clearStoredReminderRegistry,
  NativeNotificationAdapter,
  WebNotificationAdapter,
  DEFAULT_REMINDER_PREFERENCES,
} from '../lib/notificationScheduler';
import { useSmartReminders } from '../hooks/useSmartReminders';
import { RemindersSettingsModal } from '../components/RemindersSettingsModal';
import type { HierarchicalSyllabus, PacingMetrics } from '../types/syllabus';

// Mock Capacitor Local Notifications
const mockLocalNotifications = {
  checkPermissions: vi.fn().mockResolvedValue({ display: 'granted' }),
  requestPermissions: vi.fn().mockResolvedValue({ display: 'granted' }),
  getPending: vi.fn().mockResolvedValue({ notifications: [] }),
  schedule: vi.fn().mockResolvedValue({ notifications: [] }),
  cancel: vi.fn().mockResolvedValue(undefined),
};

vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: mockLocalNotifications,
}));

// Mock Notification API for Web
const mockWebNotification = vi.fn();
(mockWebNotification as any).permission = 'granted';
(mockWebNotification as any).requestPermission = vi.fn().mockResolvedValue('granted');
(globalThis as any).Notification = mockWebNotification as any;

const mockSyllabus: HierarchicalSyllabus = {
  id: 'syl_cs101',
  title: 'Computer Science 101',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  source_filename: 'cs101.pdf',
  schema_version: 1,
  years: [
    {
      id: 'yr_1',
      title: 'Year 1',
      semesters: [
        {
          id: 'sem_1',
          title: 'Semester 1',
          subjects: [
            {
              id: 'subj_algo',
              title: 'Algorithms & Data Structures',
              is_enrolled: true,
              enrollment_status: 'mandatory',
              modules: [
                {
                  id: 'mod_dp',
                  title: 'Dynamic Programming',
                  topics: [
                    { id: 'leaf_dp_1', title: '0/1 Knapsack', source_text: 'Knapsack note' },
                    { id: 'leaf_dp_2', title: 'Longest Common Subsequence', source_text: 'LCS note' },
                  ],
                },
              ],
            },
            {
              id: 'subj_elective',
              title: 'Robotics Elective',
              is_enrolled: false,
              enrollment_status: 'excluded',
              modules: [
                {
                  id: 'mod_robotics',
                  title: 'Kinematics',
                  topics: [
                    { id: 'leaf_kin_1', title: 'Forward Kinematics', source_text: 'Kin note' },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

describe('NotificationScheduler Pure Functions', () => {
  it('generates deterministic 32-bit positive integer IDs within Java int range', () => {
    const tagA = 'sm2-daily-syl_cs101-2026-12-01';
    const tagB = 'exam-syl_cs101-mod_dp-7-2026-12-01';

    const idA1 = hashStringTo32BitId(tagA);
    const idA2 = hashStringTo32BitId(tagA);
    const idB = hashStringTo32BitId(tagB);

    expect(idA1).toBe(idA2);
    expect(idA1).not.toBe(idB);

    expect(idA1).toBeGreaterThanOrEqual(1);
    expect(idA1).toBeLessThanOrEqual(0x7fffffff);
    expect(Number.isInteger(idA1)).toBe(true);

    expect(idB).toBeGreaterThanOrEqual(1);
    expect(idB).toBeLessThanOrEqual(0x7fffffff);
  });

  it('safely parses local date parts without UTC shift', () => {
    const parts = parseLocalDateParts('2026-12-15');
    expect(parts).toEqual({ year: 2026, month: 11, day: 15 });

    const partsFromISO = parseLocalDateParts('2026-05-10T10:00:00Z');
    expect(partsFromISO).not.toBeNull();
    expect(partsFromISO?.year).toBe(2026);

    expect(parseLocalDateParts('')).toBeNull();
  });

  it('parses reminder time with boundary safeguards', () => {
    expect(parseReminderTime('08:30')).toEqual({ hours: 8, minutes: 30 });
    expect(parseReminderTime('23:59')).toEqual({ hours: 23, minutes: 59 });
    expect(parseReminderTime('')).toEqual({ hours: 9, minutes: 0 });
    expect(parseReminderTime('99:99')).toEqual({ hours: 23, minutes: 59 });
  });

  it('locates node info and checks elective exclusion', () => {
    const algoInfo = findNodeInfo(mockSyllabus, 'subj_algo');
    expect(algoInfo).toEqual({ title: 'Algorithms & Data Structures', isEnrolled: true });

    const dpInfo = findNodeInfo(mockSyllabus, 'mod_dp');
    expect(dpInfo).toEqual({ title: 'Dynamic Programming', isEnrolled: true });

    const electiveInfo = findNodeInfo(mockSyllabus, 'subj_elective');
    expect(electiveInfo).toEqual({ title: 'Robotics Elective', isEnrolled: false });

    const kinInfo = findNodeInfo(mockSyllabus, 'mod_robotics');
    expect(kinInfo).toEqual({ title: 'Kinematics', isEnrolled: false });
  });
});

describe('buildReminderPlan Planner Engine', () => {
  const fixedNow = new Date(2026, 11, 1, 8, 0, 0, 0); // 2026-12-01 08:00:00 Local

  it('returns empty list when preferences are disabled', () => {
    const plan = buildReminderPlan({
      preferences: { ...DEFAULT_REMINDER_PREFERENCES, enabled: false },
      syllabi: [{ id: 'syl_1', title: 'Course 1', dueRevisionsCount: 5 }],
      now: fixedNow,
    });
    expect(plan).toEqual([]);
  });

  it('schedules SM-2 daily digest for today when now is before configured reminder time', () => {
    const plan = buildReminderPlan({
      preferences: {
        ...DEFAULT_REMINDER_PREFERENCES,
        enabled: true,
        dailyReminderTime: '09:00',
        enableSm2Digest: true,
      },
      syllabi: [{ id: 'syl_1', title: 'Course 1', dueRevisionsCount: 4 }],
      now: fixedNow, // 08:00 is before 09:00
    });

    expect(plan.length).toBe(1);
    expect(plan[0].category).toBe('sm2_digest');
    expect(plan[0].title).toContain('Spaced Repetition Due: Course 1');
    expect(plan[0].body).toContain('4 topics due for review today');

    const trigger = new Date(plan[0].triggerAt);
    expect(trigger.getFullYear()).toBe(2026);
    expect(trigger.getMonth()).toBe(11);
    expect(trigger.getDate()).toBe(1); // Today
    expect(trigger.getHours()).toBe(9);
    expect(trigger.getMinutes()).toBe(0);
  });

  it('schedules SM-2 daily digest for tomorrow when now is after configured reminder time', () => {
    const nowAfter9 = new Date(2026, 11, 1, 10, 30, 0, 0); // 10:30 is after 09:00

    const plan = buildReminderPlan({
      preferences: {
        ...DEFAULT_REMINDER_PREFERENCES,
        enabled: true,
        dailyReminderTime: '09:00',
        enableSm2Digest: true,
      },
      syllabi: [{ id: 'syl_1', title: 'Course 1', dueRevisionsCount: 2 }],
      now: nowAfter9,
    });

    expect(plan.length).toBe(1);
    const trigger = new Date(plan[0].triggerAt);
    expect(trigger.getDate()).toBe(2); // Tomorrow
    expect(trigger.getHours()).toBe(9);
  });

  it('schedules multi-tier exam countdown alerts (7 days, 3 days, 1 day) before target deadline', () => {
    const deadlines = {
      mod_dp: {
        target_date: '2026-12-10', // 9 days in the future from 2026-12-01
        total_leaves: 2,
        completed_leaves: 0,
        remaining_leaves: 2,
        status: 'on_track',
      },
    } as unknown as Record<string, PacingMetrics>;

    const plan = buildReminderPlan({
      preferences: {
        ...DEFAULT_REMINDER_PREFERENCES,
        enabled: true,
        dailyReminderTime: '09:00',
        enableSm2Digest: false,
        enableExamCountdowns: true,
        examLeadDays: [7, 3, 1],
      },
      syllabi: [
        {
          id: mockSyllabus.id,
          title: mockSyllabus.title,
          deadlines,
          syllabus: mockSyllabus,
          completedLeafIds: [],
        },
      ],
      now: fixedNow, // 2026-12-01 08:00
    });

    // Target is Dec 10.
    // 7 days before = Dec 3 09:00 (future)
    // 3 days before = Dec 7 09:00 (future)
    // 1 day before  = Dec 9 09:00 (future)
    expect(plan.length).toBe(3);
    expect(plan[0].title).toContain('7 Days Left');
    expect(plan[1].title).toContain('3 Days Left');
    expect(plan[2].title).toContain('Tomorrow');

    expect(new Date(plan[0].triggerAt).getDate()).toBe(3);
    expect(new Date(plan[1].triggerAt).getDate()).toBe(7);
    expect(new Date(plan[2].triggerAt).getDate()).toBe(9);
  });

  it('suppresses exam countdown alerts when branch is 100% completed', () => {
    const completedDeadlines = {
      mod_dp: {
        target_date: '2026-12-10',
        total_leaves: 2,
        completed_leaves: 2,
        remaining_leaves: 0,
        status: 'completed',
      },
    } as unknown as Record<string, PacingMetrics>;

    const plan = buildReminderPlan({
      preferences: {
        ...DEFAULT_REMINDER_PREFERENCES,
        enabled: true,
        dailyReminderTime: '09:00',
        enableExamCountdowns: true,
      },
      syllabi: [
        {
          id: mockSyllabus.id,
          title: mockSyllabus.title,
          deadlines: completedDeadlines,
          syllabus: mockSyllabus,
          completedLeafIds: ['leaf_dp_1', 'leaf_dp_2'],
        },
      ],
      now: fixedNow,
    });

    expect(plan).toEqual([]);
  });

  it('excludes unenrolled elective deadlines from countdown reminders', () => {
    const electiveDeadlines = {
      mod_robotics: {
        target_date: '2026-12-10',
        total_leaves: 1,
        completed_leaves: 0,
        remaining_leaves: 1,
        status: 'on_track',
      },
    } as unknown as Record<string, PacingMetrics>;

    const plan = buildReminderPlan({
      preferences: {
        ...DEFAULT_REMINDER_PREFERENCES,
        enabled: true,
        dailyReminderTime: '09:00',
        enableExamCountdowns: true,
      },
      syllabi: [
        {
          id: mockSyllabus.id,
          title: mockSyllabus.title,
          deadlines: electiveDeadlines,
          syllabus: mockSyllabus,
          completedLeafIds: [],
        },
      ],
      now: fixedNow,
    });

    expect(plan).toEqual([]);
  });
});

describe('Preferences & Registry Persistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('saves and loads preferences scoped by userId', () => {
    const user1Prefs = {
      ...DEFAULT_REMINDER_PREFERENCES,
      enabled: true,
      dailyReminderTime: '07:30',
    };
    const user2Prefs = {
      ...DEFAULT_REMINDER_PREFERENCES,
      enabled: false,
      dailyReminderTime: '11:00',
    };

    saveStoredReminderPreferences(user1Prefs, 'user_1');
    saveStoredReminderPreferences(user2Prefs, 'user_2');

    expect(getStoredReminderPreferences('user_1')).toEqual(user1Prefs);
    expect(getStoredReminderPreferences('user_2')).toEqual(user2Prefs);
  });

  it('saves, retrieves, and clears reminder registry', () => {
    const items = [
      {
        id: 12345,
        tag: 'test_tag',
        category: 'test' as any,
        title: 'Test',
        body: 'Body',
        triggerAt: new Date().toISOString(),
      },
    ];

    saveStoredReminderRegistry(items, 'user_1');
    expect(getStoredReminderRegistry('user_1')).toHaveLength(1);

    clearStoredReminderRegistry('user_1');
    expect(getStoredReminderRegistry('user_1')).toEqual([]);
  });
});

describe('Platform Adapters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('NativeNotificationAdapter reconciles plan, scheduling new and cancelling old', async () => {
    // Simulate existing registry with an obsolete ID 100
    saveStoredReminderRegistry(
      [
        {
          id: 100,
          tag: 'obsolete',
          category: 'sm2_digest',
          title: 'Old',
          body: 'Old',
          triggerAt: new Date().toISOString(),
        },
      ],
      'user_1'
    );

    const newPlan = [
      {
        id: 200,
        tag: 'new_reminder',
        category: 'sm2_digest' as const,
        title: 'New Study Alert',
        body: 'Keep going',
        triggerAt: new Date(Date.now() + 60000).toISOString(),
      },
    ];

    const result = await NativeNotificationAdapter.reconcile(newPlan, 'user_1');

    expect(mockLocalNotifications.cancel).toHaveBeenCalledWith({
      notifications: [{ id: 100 }],
    });
    expect(mockLocalNotifications.schedule).toHaveBeenCalledWith({
      notifications: expect.arrayContaining([
        expect.objectContaining({ id: 200, title: 'New Study Alert' }),
      ]),
    });
    expect(result.scheduledCount).toBe(1);
    expect(result.cancelledCount).toBe(1);
  });

  it('NativeNotificationAdapter sends test notification successfully', async () => {
    const res = await NativeNotificationAdapter.sendTest();
    expect(res).toBe(true);
    expect(mockLocalNotifications.schedule).toHaveBeenCalledWith(
      expect.objectContaining({
        notifications: expect.arrayContaining([
          expect.objectContaining({ id: 999999, title: '🔔 Test Study Reminder' }),
        ]),
      })
    );
  });

  it('WebNotificationAdapter checks permissions and dispatches notification', async () => {
    const perm = await WebNotificationAdapter.checkPermissions();
    expect(perm).toBe('granted');

    const testRes = await WebNotificationAdapter.sendTest();
    expect(testRes).toBe(true);
    expect(mockWebNotification).toHaveBeenCalledWith(
      '🔔 Test Study Reminder',
      expect.objectContaining({
        body: expect.stringContaining('Smart study notifications are active'),
      })
    );
  });
});

describe('useSmartReminders React Hook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('initializes with stored preferences and updates state', async () => {
    const { result } = renderHook(() =>
      useSmartReminders({
        userId: 'user_hook',
        autoSync: false,
      })
    );

    expect(result.current.preferences.enabled).toBe(false);

    await act(async () => {
      await result.current.updatePreferences({ enabled: true, dailyReminderTime: '08:00' });
    });

    expect(result.current.preferences.enabled).toBe(true);
    expect(result.current.preferences.dailyReminderTime).toBe('08:00');
    expect(getStoredReminderPreferences('user_hook').dailyReminderTime).toBe('08:00');
  });

  it('handles user switching and clears previous user reminders', async () => {
    const { rerender } = renderHook(
      ({ userId }) => useSmartReminders({ userId, autoSync: false }),
      { initialProps: { userId: 'user_A' } }
    );

    saveStoredReminderRegistry(
      [
        {
          id: 777,
          tag: 'tag_a',
          category: 'sm2_digest',
          title: 'User A digest',
          body: 'Body',
          triggerAt: new Date().toISOString(),
        },
      ],
      'user_A'
    );

    // Switch to user_B
    await act(async () => {
      rerender({ userId: 'user_B' });
    });

    // user_A registry should be cleared upon logout/switch
    expect(getStoredReminderRegistry('user_A')).toEqual([]);
  });
});

describe('RemindersSettingsModal UI Component', () => {
  const mockRemindersReturn: any = {
    preferences: {
      enabled: true,
      dailyReminderTime: '09:00',
      enableSm2Digest: true,
      enableExamCountdowns: true,
      examLeadDays: [7, 3, 1],
    },
    permissionStatus: 'granted',
    upcomingReminders: [
      {
        id: 111,
        tag: 'tag_1',
        category: 'sm2_digest',
        title: 'Spaced Repetition Due: CS101',
        body: '2 topics due for review',
        triggerAt: new Date('2026-12-05T09:00:00Z').toISOString(),
      },
    ],
    scheduledCount: 1,
    isSyncing: false,
    syncError: null,
    isNative: false,
    requestPermissionAndEnable: vi.fn().mockResolvedValue(true),
    updatePreferences: vi.fn().mockResolvedValue(undefined),
    sendTest: vi.fn().mockResolvedValue(true),
    refreshSchedule: vi.fn().mockResolvedValue(undefined),
    clearSchedule: vi.fn().mockResolvedValue(undefined),
  };

  it('renders modal with master toggle, time picker, and upcoming reminders list', () => {
    render(
      <RemindersSettingsModal
        isOpen={true}
        onClose={vi.fn()}
        reminders={mockRemindersReturn}
      />
    );

    expect(screen.getByText('Study & Exam Reminders')).toBeInTheDocument();
    expect(screen.getByTestId('reminders-master-toggle')).toBeInTheDocument();
    expect(screen.getByTestId('reminder-time-picker')).toHaveValue('09:00');
    expect(screen.getByText('Spaced Repetition Due: CS101')).toBeInTheDocument();
    expect(screen.getByText('Upcoming Scheduled Reminders (1)')).toBeInTheDocument();
  });

  it('toggles master switch and invokes updatePreferences', () => {
    render(
      <RemindersSettingsModal
        isOpen={true}
        onClose={vi.fn()}
        reminders={mockRemindersReturn}
      />
    );

    const toggle = screen.getByTestId('reminders-master-toggle');
    fireEvent.click(toggle);

    expect(mockRemindersReturn.updatePreferences).toHaveBeenCalledWith({ enabled: false });
  });

  it('fires test notification button and shows status feedback', async () => {
    render(
      <RemindersSettingsModal
        isOpen={true}
        onClose={vi.fn()}
        reminders={mockRemindersReturn}
      />
    );

    const testBtn = screen.getByTestId('send-test-notification-btn');
    fireEvent.click(testBtn);

    expect(mockRemindersReturn.sendTest).toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.getByText('Test Alert Sent!')).toBeInTheDocument();
    });
  });

  it('closes on Escape key press or close button click', () => {
    const onClose = vi.fn();
    render(
      <RemindersSettingsModal
        isOpen={true}
        onClose={onClose}
        reminders={mockRemindersReturn}
      />
    );

    fireEvent.click(screen.getByTestId('reminders-modal-close-btn'));
    expect(onClose).toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
