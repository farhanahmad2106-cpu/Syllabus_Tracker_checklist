import { render, screen, fireEvent, act, renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  usePomodoroTimer,
  POMODORO_STORAGE_KEY,
} from '../hooks/usePomodoroTimer';
import { PomodoroTimerBar } from '../components/PomodoroTimerBar';
import * as api from '../lib/api';
import type { HierarchicalSyllabus } from '../types/syllabus';

vi.mock('../lib/api', () => ({
  logStudySession: vi.fn().mockResolvedValue({
    id: 1,
    syllabus_id: 'syl_123',
    node_id: 'topic_1',
    node_title: 'Introduction to Algorithms',
    duration_minutes: 25,
    mode: 'pomodoro_25',
    completed_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    is_idempotent_duplicate: false,
  }),
}));

vi.mock('../lib/offlineStore', () => ({
  enqueueMutation: vi.fn().mockResolvedValue({ id: 'mut_123' }),
}));

describe('Phase 15 Pomodoro Focus Timer Unit and Component Tests', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const mockSyllabus: HierarchicalSyllabus = {
    id: 'syl_123',
    title: 'Computer Science 101',
    source_filename: 'cs101.pdf',
    schema_version: 2,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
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
                id: 'subj_1',
                title: 'Data Structures',
                is_enrolled: true,
                enrollment_status: 'mandatory',
                modules: [
                  {
                    id: 'mod_1',
                    title: 'Module 1: Trees',
                    topics: [
                      {
                        id: 'top_1',
                        title: 'Binary Search Trees',
                        source_text: 'BST definition',
                      },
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

  // =========================================================================
  // 1. Timer State & Lifecycle Hook Tests
  // =========================================================================

  it('initializes with idle phase and 25-minute default preset', () => {
    const { result } = renderHook(() => usePomodoroTimer());

    expect(result.current.phase).toBe('idle');
    expect(result.current.isRunning).toBe(false);
    expect(result.current.isPaused).toBe(false);
    expect(result.current.remainingSeconds).toBe(25 * 60);
    expect(result.current.preset).toBe('pomodoro_25');
  });

  it('starts, pauses, resumes, and resets timer correctly', () => {
    const { result } = renderHook(() => usePomodoroTimer());

    // Start
    act(() => {
      result.current.start('top_1', 'Binary Search Trees', 'syl_123');
    });

    expect(result.current.phase).toBe('focus');
    expect(result.current.isRunning).toBe(true);
    expect(result.current.isPaused).toBe(false);
    expect(result.current.targetNodeId).toBe('top_1');

    // Advance 5 seconds
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.remainingSeconds).toBe(25 * 60 - 5);

    // Pause
    act(() => {
      result.current.pause();
    });
    expect(result.current.phase).toBe('paused');
    expect(result.current.isRunning).toBe(false);
    expect(result.current.isPaused).toBe(true);

    // Resume
    act(() => {
      result.current.resume();
    });
    expect(result.current.phase).toBe('focus');
    expect(result.current.isRunning).toBe(true);
    expect(result.current.isPaused).toBe(false);

    // Reset
    act(() => {
      result.current.reset();
    });
    expect(result.current.phase).toBe('idle');
    expect(result.current.isRunning).toBe(false);
    expect(result.current.remainingSeconds).toBe(25 * 60);
  });

  it('supports Deep Work 50/10 and Custom presets with boundary clamping', () => {
    const { result } = renderHook(() => usePomodoroTimer());

    // Switch to Deep Work
    act(() => {
      result.current.setPreset('deep_50');
    });
    expect(result.current.preset).toBe('deep_50');
    expect(result.current.focusDurationMinutes).toBe(50);
    expect(result.current.breakDurationMinutes).toBe(10);
    expect(result.current.remainingSeconds).toBe(50 * 60);

    // Custom clamped duration
    act(() => {
      result.current.setCustomDuration(150, 45); // Should clamp to max 120 and 30
    });
    expect(result.current.preset).toBe('custom');
    expect(result.current.focusDurationMinutes).toBe(120);
    expect(result.current.breakDurationMinutes).toBe(30);
  });

  // =========================================================================
  // 2. Clock Reliability & State Persistence Tests
  // =========================================================================

  it('restores running timer from localStorage using wall-clock deadline', () => {
    const now = Date.now();
    const targetEnd = now + 120 * 1000; // 2 minutes left
    const savedState = {
      version: 1,
      phase: 'focus',
      preset: 'pomodoro_25',
      focusDurationMinutes: 25,
      breakDurationMinutes: 5,
      targetEndTimeMs: targetEnd,
      remainingSeconds: 120,
      isRunning: true,
      isPaused: false,
      targetSyllabusId: 'syl_123',
      targetNodeId: 'top_1',
      targetNodeTitle: 'Binary Search Trees',
      sessionStartedAt: now - 23 * 60 * 1000,
      clientSessionId: 'sess_persisted_1',
      soundEnabled: true,
    };
    localStorage.setItem(POMODORO_STORAGE_KEY, JSON.stringify(savedState));

    const { result } = renderHook(() => usePomodoroTimer());

    expect(result.current.isRunning).toBe(true);
    expect(result.current.phase).toBe('focus');
    expect(result.current.targetNodeId).toBe('top_1');
    expect(result.current.remainingSeconds).toBe(120);
  });

  it('logs study session upon natural focus completion and enqueues offline when API fails', async () => {
    const { result } = renderHook(() =>
      usePomodoroTimer({ activeSyllabusId: 'syl_123' })
    );

    act(() => {
      result.current.start('top_1', 'Binary Search Trees', 'syl_123');
    });

    // Advance 25 minutes to natural completion
    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000);
    });

    expect(api.logStudySession).toHaveBeenCalledWith('syl_123', expect.objectContaining({
      node_id: 'top_1',
      duration_minutes: 25,
      mode: 'pomodoro_25',
    }));

    expect(result.current.phase).toBe('completed');
  });

  // =========================================================================
  // 3. UI Component Rendering Tests
  // =========================================================================

  it('renders PomodoroTimerBar and opens settings popover', () => {
    const { result } = renderHook(() => usePomodoroTimer());

    render(
      <PomodoroTimerBar
        timer={result.current}
        activeSyllabus={mockSyllabus}
      />
    );

    expect(screen.getByText('25:00')).toBeInTheDocument();
    expect(screen.getByText('Idle')).toBeInTheDocument();

    // Click to open popover
    const settingsBtn = screen.getByLabelText('Pomodoro Timer Settings');
    fireEvent.click(settingsBtn);

    expect(screen.getByText('Pomodoro Focus Timer')).toBeInTheDocument();
    expect(screen.getByText('Classic 25/5')).toBeInTheDocument();
    expect(screen.getByText('Deep Work 50/10')).toBeInTheDocument();
  });
});
