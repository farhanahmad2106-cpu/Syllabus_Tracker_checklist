/**
 * Pomodoro Focus Timer Engine
 * Absolute wall-clock deadline tracking, localStorage persistence, Web Audio chime,
 * multi-tab coordination, and offline-first study session recording.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { logStudySession } from '../lib/api';
import { enqueueMutation } from '../lib/offlineStore';
import type { PomodoroPhase, PomodoroPreset } from '../types/syllabus';

export const POMODORO_STORAGE_KEY = 'syllabus_tracker_pomodoro_v1';
export const POMODORO_CHANNEL_NAME = 'syllabus_tracker_pomodoro_channel_v1';

export interface PomodoroPersistedState {
  version: 1;
  phase: PomodoroPhase;
  preset: PomodoroPreset;
  focusDurationMinutes: number;
  breakDurationMinutes: number;
  targetEndTimeMs: number | null;
  remainingSeconds: number;
  isRunning: boolean;
  isPaused: boolean;
  targetSyllabusId: string | null;
  targetNodeId: string | null;
  targetNodeTitle: string | null;
  sessionStartedAt: number | null;
  clientSessionId: string | null;
  soundEnabled: boolean;
  lastLoggedSessionId?: string | null;
}

export interface UsePomodoroTimerOptions {
  activeSyllabusId?: string | null;
  onSessionCompleted?: (sessionId: string, nodeTitle: string, durationMinutes: number) => void;
}

export interface PomodoroTimerState {
  phase: PomodoroPhase;
  isRunning: boolean;
  isPaused: boolean;
  remainingSeconds: number;
  focusDurationMinutes: number;
  breakDurationMinutes: number;
  preset: PomodoroPreset;
  targetSyllabusId: string | null;
  targetNodeId: string | null;
  targetNodeTitle: string | null;
  startedAt: number | null;
  targetEndTimeMs: number | null;
  soundEnabled: boolean;
  lastCompletedSession: {
    sessionId: string;
    nodeId: string;
    nodeTitle: string;
    durationMinutes: number;
  } | null;
  // Controls
  start: (nodeId?: string, nodeTitle?: string, syllabusId?: string) => void;
  pause: () => void;
  resume: () => void;
  reset: () => void;
  skipToBreak: () => void;
  startNextFocus: () => void;
  setPreset: (preset: PomodoroPreset) => void;
  setCustomDuration: (focusMinutes: number, breakMinutes: number) => void;
  setTarget: (nodeId: string | null, nodeTitle: string | null, syllabusId: string | null) => void;
  toggleSound: () => void;
  dismissCompletion: () => void;
}

// Generate unique session identifier
export function generateClientSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sess_${crypto.randomUUID()}`;
  }
  return `sess_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

// Subtle chime via Web Audio API
export function playCompletionChime(): void {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now); // D5
    osc1.frequency.exponentialRampToValueAtTime(880, now + 0.3); // A5

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(880, now); // A5
    osc2.frequency.exponentialRampToValueAtTime(1174.66, now + 0.4); // D6

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.8);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.85);
    osc2.stop(now + 0.85);

    setTimeout(() => {
      try {
        ctx.close();
      } catch {
        // ignore
      }
    }, 1000);
  } catch {
    // Audio restrictions or unsupported environment
  }
}

export function usePomodoroTimer(options?: UsePomodoroTimerOptions): PomodoroTimerState {
  const activeSyllabusId = options?.activeSyllabusId;
  const onSessionCompleted = options?.onSessionCompleted;

  // Initial state resolution from localStorage
  const [phase, setPhase] = useState<PomodoroPhase>('idle');
  const [preset, setPresetState] = useState<PomodoroPreset>('pomodoro_25');
  const [focusDurationMinutes, setFocusDurationMinutes] = useState<number>(25);
  const [breakDurationMinutes, setBreakDurationMinutes] = useState<number>(5);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(25 * 60);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [targetEndTimeMs, setTargetEndTimeMs] = useState<number | null>(null);
  const [targetSyllabusId, setTargetSyllabusId] = useState<string | null>(null);
  const [targetNodeId, setTargetNodeId] = useState<string | null>(null);
  const [targetNodeTitle, setTargetNodeTitle] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [clientSessionId, setClientSessionId] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [lastLoggedSessionId, setLastLoggedSessionId] = useState<string | null>(null);
  const [lastCompletedSession, setLastCompletedSession] = useState<{
    sessionId: string;
    nodeId: string;
    nodeTitle: string;
    durationMinutes: number;
  } | null>(null);

  // Broadcast channel reference for multi-tab coordination
  const channelRef = useRef<BroadcastChannel | null>(null);

  // Load from localStorage on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(POMODORO_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PomodoroPersistedState>;
        if (parsed.version === 1) {
          const loadedPreset = parsed.preset || 'pomodoro_25';
          const loadedFocusMins = Number(parsed.focusDurationMinutes) || 25;
          const loadedBreakMins = Number(parsed.breakDurationMinutes) || 5;

          setPresetState(loadedPreset);
          setFocusDurationMinutes(loadedFocusMins);
          setBreakDurationMinutes(loadedBreakMins);
          setTargetSyllabusId(parsed.targetSyllabusId || null);
          setTargetNodeId(parsed.targetNodeId || null);
          setTargetNodeTitle(parsed.targetNodeTitle || null);
          setStartedAt(parsed.sessionStartedAt || null);
          setClientSessionId(parsed.clientSessionId || null);
          setSoundEnabled(parsed.soundEnabled !== false);
          setLastLoggedSessionId(parsed.lastLoggedSessionId || null);

          if (parsed.isRunning && parsed.targetEndTimeMs) {
            const now = Date.now();
            const diffSec = Math.max(0, Math.ceil((parsed.targetEndTimeMs - now) / 1000));
            if (diffSec > 0) {
              setPhase(parsed.phase || 'focus');
              setIsRunning(true);
              setIsPaused(false);
              setTargetEndTimeMs(parsed.targetEndTimeMs);
              setRemainingSeconds(diffSec);
            } else {
              // Expired while closed/suspended
              if (parsed.phase === 'focus') {
                setPhase('completed');
                setIsRunning(false);
                setIsPaused(false);
                setRemainingSeconds(0);
                setTargetEndTimeMs(null);
              } else {
                setPhase('idle');
                setIsRunning(false);
                setIsPaused(false);
                setRemainingSeconds(loadedFocusMins * 60);
                setTargetEndTimeMs(null);
              }
            }
          } else if (parsed.isPaused) {
            setPhase('paused');
            setIsRunning(false);
            setIsPaused(true);
            setRemainingSeconds(parsed.remainingSeconds ?? loadedFocusMins * 60);
            setTargetEndTimeMs(null);
          } else if (parsed.phase === 'completed') {
            setPhase('completed');
            setIsRunning(false);
            setIsPaused(false);
            setRemainingSeconds(0);
          } else {
            setPhase('idle');
            setIsRunning(false);
            setIsPaused(false);
            setRemainingSeconds(loadedFocusMins * 60);
          }
        }
      }
    } catch {
      // Malformed localStorage: fallback to defaults
    }

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channelRef.current = new BroadcastChannel(POMODORO_CHANNEL_NAME);
        channelRef.current.onmessage = (event) => {
          if (event.data?.type === 'SYNC_STATE' && event.data?.state) {
            const s = event.data.state as PomodoroPersistedState;
            setPhase(s.phase);
            setIsRunning(s.isRunning);
            setIsPaused(s.isPaused);
            setRemainingSeconds(s.remainingSeconds);
            setFocusDurationMinutes(s.focusDurationMinutes);
            setBreakDurationMinutes(s.breakDurationMinutes);
            setPresetState(s.preset);
            setTargetSyllabusId(s.targetSyllabusId);
            setTargetNodeId(s.targetNodeId);
            setTargetNodeTitle(s.targetNodeTitle);
            setTargetEndTimeMs(s.targetEndTimeMs);
            setClientSessionId(s.clientSessionId);
            setSoundEnabled(s.soundEnabled);
            setLastLoggedSessionId(s.lastLoggedSessionId || null);
          }
        };
      } catch {
        // BroadcastChannel unavailable
      }
    }

    return () => {
      if (channelRef.current) {
        channelRef.current.close();
      }
    };
  }, []);

  // Sync to localStorage
  const saveStateToStorage = useCallback(
    (nextState: Partial<PomodoroPersistedState>) => {
      try {
        const fullState: PomodoroPersistedState = {
          version: 1,
          phase: nextState.phase ?? phase,
          preset: nextState.preset ?? preset,
          focusDurationMinutes: nextState.focusDurationMinutes ?? focusDurationMinutes,
          breakDurationMinutes: nextState.breakDurationMinutes ?? breakDurationMinutes,
          targetEndTimeMs: nextState.targetEndTimeMs !== undefined ? nextState.targetEndTimeMs : targetEndTimeMs,
          remainingSeconds: nextState.remainingSeconds ?? remainingSeconds,
          isRunning: nextState.isRunning ?? isRunning,
          isPaused: nextState.isPaused ?? isPaused,
          targetSyllabusId: nextState.targetSyllabusId !== undefined ? nextState.targetSyllabusId : targetSyllabusId,
          targetNodeId: nextState.targetNodeId !== undefined ? nextState.targetNodeId : targetNodeId,
          targetNodeTitle: nextState.targetNodeTitle !== undefined ? nextState.targetNodeTitle : targetNodeTitle,
          sessionStartedAt: nextState.sessionStartedAt !== undefined ? nextState.sessionStartedAt : startedAt,
          clientSessionId: nextState.clientSessionId !== undefined ? nextState.clientSessionId : clientSessionId,
          soundEnabled: nextState.soundEnabled !== undefined ? nextState.soundEnabled : soundEnabled,
          lastLoggedSessionId: nextState.lastLoggedSessionId !== undefined ? nextState.lastLoggedSessionId : lastLoggedSessionId,
        };
        localStorage.setItem(POMODORO_STORAGE_KEY, JSON.stringify(fullState));

        if (channelRef.current) {
          channelRef.current.postMessage({ type: 'SYNC_STATE', state: fullState });
        }
      } catch {
        // LocalStorage quota or access error
      }
    },
    [
      phase,
      preset,
      focusDurationMinutes,
      breakDurationMinutes,
      targetEndTimeMs,
      remainingSeconds,
      isRunning,
      isPaused,
      targetSyllabusId,
      targetNodeId,
      targetNodeTitle,
      startedAt,
      clientSessionId,
      soundEnabled,
      lastLoggedSessionId,
    ]
  );

  // Complete session logging helper
  const handleFocusCompleted = useCallback(
    async (
      completedSessionId: string,
      sylId: string | null,
      nId: string | null,
      nTitle: string | null,
      durationMins: number,
      soundOn: boolean
    ) => {
      if (soundOn) {
        playCompletionChime();
      }

      setPhase('completed');
      setIsRunning(false);
      setIsPaused(false);
      setRemainingSeconds(0);
      setTargetEndTimeMs(null);

      const sessionRecord = {
        sessionId: completedSessionId,
        nodeId: nId || 'unknown',
        nodeTitle: nTitle || 'Focus Session',
        durationMinutes: durationMins,
      };
      setLastCompletedSession(sessionRecord);
      setLastLoggedSessionId(completedSessionId);

      saveStateToStorage({
        phase: 'completed',
        isRunning: false,
        isPaused: false,
        remainingSeconds: 0,
        targetEndTimeMs: null,
        lastLoggedSessionId: completedSessionId,
      });

      if (onSessionCompleted) {
        onSessionCompleted(completedSessionId, nTitle || 'Focus Session', durationMins);
      }

      // Record study session via API or enqueue offline
      if (sylId && nId) {
        const payload = {
          node_id: nId,
          duration_minutes: durationMins,
          mode: preset,
          client_session_id: completedSessionId,
        };

        try {
          await logStudySession(sylId, payload);
        } catch (err: any) {
          // If network failure or offline, enqueue in IndexedDB
          try {
            await enqueueMutation({
              syllabusId: sylId,
              type: 'LOG_STUDY_SESSION',
              payload: {
                ...payload,
                node_title: nTitle,
                completed_at: new Date().toISOString(),
              },
            });
          } catch {
            // Outbox error
          }
        }
      }
    },
    [preset, onSessionCompleted, saveStateToStorage]
  );

  // Timer interval & drift-free deadline calculation
  useEffect(() => {
    if (!isRunning || !targetEndTimeMs) {
      return;
    }

    const checkTime = () => {
      const now = Date.now();
      const diffSec = Math.max(0, Math.ceil((targetEndTimeMs - now) / 1000));
      setRemainingSeconds(diffSec);

      if (diffSec <= 0) {
        if (phase === 'focus') {
          // Prevent duplicate logging if this session was already logged
          if (clientSessionId && clientSessionId !== lastLoggedSessionId) {
            handleFocusCompleted(
              clientSessionId,
              targetSyllabusId,
              targetNodeId,
              targetNodeTitle,
              focusDurationMinutes,
              soundEnabled
            );
          } else {
            setPhase('completed');
            setIsRunning(false);
            setTargetEndTimeMs(null);
          }
        } else if (phase === 'break') {
          // Break finished
          if (soundEnabled) {
            playCompletionChime();
          }
          setPhase('idle');
          setIsRunning(false);
          setRemainingSeconds(focusDurationMinutes * 60);
          setTargetEndTimeMs(null);
          saveStateToStorage({
            phase: 'idle',
            isRunning: false,
            isPaused: false,
            remainingSeconds: focusDurationMinutes * 60,
            targetEndTimeMs: null,
          });
        }
      }
    };

    checkTime();
    const interval = setInterval(checkTime, 500);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkTime();
      }
    };
    const onFocus = () => checkTime();

    window.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);

    return () => {
      clearInterval(interval);
      window.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
    };
  }, [
    isRunning,
    targetEndTimeMs,
    phase,
    clientSessionId,
    lastLoggedSessionId,
    targetSyllabusId,
    targetNodeId,
    targetNodeTitle,
    focusDurationMinutes,
    soundEnabled,
    handleFocusCompleted,
    saveStateToStorage,
  ]);

  // Actions
  const start = useCallback(
    (nodeId?: string, nodeTitle?: string, syllabusId?: string) => {
      const sId = syllabusId || targetSyllabusId || activeSyllabusId || null;
      const nId = nodeId || targetNodeId || null;
      const nTitle = nodeTitle || targetNodeTitle || null;
      const durationSec = focusDurationMinutes * 60;
      const now = Date.now();
      const endMs = now + durationSec * 1000;
      const newSessionId = generateClientSessionId();

      setPhase('focus');
      setIsRunning(true);
      setIsPaused(false);
      setRemainingSeconds(durationSec);
      setTargetEndTimeMs(endMs);
      setStartedAt(now);
      setClientSessionId(newSessionId);
      if (sId) setTargetSyllabusId(sId);
      if (nId) setTargetNodeId(nId);
      if (nTitle) setTargetNodeTitle(nTitle);

      saveStateToStorage({
        phase: 'focus',
        isRunning: true,
        isPaused: false,
        remainingSeconds: durationSec,
        targetEndTimeMs: endMs,
        sessionStartedAt: now,
        clientSessionId: newSessionId,
        targetSyllabusId: sId,
        targetNodeId: nId,
        targetNodeTitle: nTitle,
      });
    },
    [
      targetSyllabusId,
      activeSyllabusId,
      targetNodeId,
      targetNodeTitle,
      focusDurationMinutes,
      saveStateToStorage,
    ]
  );

  const pause = useCallback(() => {
    if (!isRunning) return;
    const now = Date.now();
    const rem = targetEndTimeMs ? Math.max(0, Math.ceil((targetEndTimeMs - now) / 1000)) : remainingSeconds;

    setPhase('paused');
    setIsRunning(false);
    setIsPaused(true);
    setRemainingSeconds(rem);
    setTargetEndTimeMs(null);

    saveStateToStorage({
      phase: 'paused',
      isRunning: false,
      isPaused: true,
      remainingSeconds: rem,
      targetEndTimeMs: null,
    });
  }, [isRunning, targetEndTimeMs, remainingSeconds, saveStateToStorage]);

  const resume = useCallback(() => {
    if (!isPaused) return;
    const now = Date.now();
    const endMs = now + remainingSeconds * 1000;

    setPhase('focus');
    setIsRunning(true);
    setIsPaused(false);
    setTargetEndTimeMs(endMs);

    saveStateToStorage({
      phase: 'focus',
      isRunning: true,
      isPaused: false,
      targetEndTimeMs: endMs,
    });
  }, [isPaused, remainingSeconds, saveStateToStorage]);

  const reset = useCallback(() => {
    const defaultSec = focusDurationMinutes * 60;
    setPhase('idle');
    setIsRunning(false);
    setIsPaused(false);
    setRemainingSeconds(defaultSec);
    setTargetEndTimeMs(null);
    setClientSessionId(null);

    saveStateToStorage({
      phase: 'idle',
      isRunning: false,
      isPaused: false,
      remainingSeconds: defaultSec,
      targetEndTimeMs: null,
      clientSessionId: null,
    });
  }, [focusDurationMinutes, saveStateToStorage]);

  const skipToBreak = useCallback(() => {
    const breakSec = breakDurationMinutes * 60;
    const now = Date.now();
    const endMs = now + breakSec * 1000;

    setPhase('break');
    setIsRunning(true);
    setIsPaused(false);
    setRemainingSeconds(breakSec);
    setTargetEndTimeMs(endMs);

    saveStateToStorage({
      phase: 'break',
      isRunning: true,
      isPaused: false,
      remainingSeconds: breakSec,
      targetEndTimeMs: endMs,
    });
  }, [breakDurationMinutes, saveStateToStorage]);

  const startNextFocus = useCallback(() => {
    const defaultSec = focusDurationMinutes * 60;
    const now = Date.now();
    const endMs = now + defaultSec * 1000;
    const newSessionId = generateClientSessionId();

    setPhase('focus');
    setIsRunning(true);
    setIsPaused(false);
    setRemainingSeconds(defaultSec);
    setTargetEndTimeMs(endMs);
    setStartedAt(now);
    setClientSessionId(newSessionId);

    saveStateToStorage({
      phase: 'focus',
      isRunning: true,
      isPaused: false,
      remainingSeconds: defaultSec,
      targetEndTimeMs: endMs,
      sessionStartedAt: now,
      clientSessionId: newSessionId,
    });
  }, [focusDurationMinutes, saveStateToStorage]);

  const setPreset = useCallback(
    (newPreset: PomodoroPreset) => {
      let focus = 25;
      let brk = 5;

      if (newPreset === 'pomodoro_25') {
        focus = 25;
        brk = 5;
      } else if (newPreset === 'deep_50') {
        focus = 50;
        brk = 10;
      } else if (newPreset === 'custom') {
        focus = focusDurationMinutes;
        brk = breakDurationMinutes;
      }

      setPresetState(newPreset);
      setFocusDurationMinutes(focus);
      setBreakDurationMinutes(brk);

      if (phase === 'idle') {
        setRemainingSeconds(focus * 60);
      }

      saveStateToStorage({
        preset: newPreset,
        focusDurationMinutes: focus,
        breakDurationMinutes: brk,
        remainingSeconds: phase === 'idle' ? focus * 60 : remainingSeconds,
      });
    },
    [phase, focusDurationMinutes, breakDurationMinutes, remainingSeconds, saveStateToStorage]
  );

  const setCustomDuration = useCallback(
    (focusMinutes: number, breakMinutes: number) => {
      const validFocus = Math.max(5, Math.min(120, Math.round(Number(focusMinutes) || 25)));
      const validBreak = Math.max(1, Math.min(30, Math.round(Number(breakMinutes) || 5)));

      setPresetState('custom');
      setFocusDurationMinutes(validFocus);
      setBreakDurationMinutes(validBreak);

      if (phase === 'idle') {
        setRemainingSeconds(validFocus * 60);
      }

      saveStateToStorage({
        preset: 'custom',
        focusDurationMinutes: validFocus,
        breakDurationMinutes: validBreak,
        remainingSeconds: phase === 'idle' ? validFocus * 60 : remainingSeconds,
      });
    },
    [phase, remainingSeconds, saveStateToStorage]
  );

  const setTarget = useCallback(
    (nodeId: string | null, nodeTitle: string | null, syllabusId: string | null) => {
      setTargetNodeId(nodeId);
      setTargetNodeTitle(nodeTitle);
      setTargetSyllabusId(syllabusId);

      saveStateToStorage({
        targetNodeId: nodeId,
        targetNodeTitle: nodeTitle,
        targetSyllabusId: syllabusId,
      });
    },
    [saveStateToStorage]
  );

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      saveStateToStorage({ soundEnabled: next });
      return next;
    });
  }, [saveStateToStorage]);

  const dismissCompletion = useCallback(() => {
    setLastCompletedSession(null);
    if (phase === 'completed') {
      setPhase('idle');
      setRemainingSeconds(focusDurationMinutes * 60);
      saveStateToStorage({
        phase: 'idle',
        remainingSeconds: focusDurationMinutes * 60,
      });
    }
  }, [phase, focusDurationMinutes, saveStateToStorage]);

  return {
    phase,
    isRunning,
    isPaused,
    remainingSeconds,
    focusDurationMinutes,
    breakDurationMinutes,
    preset,
    targetSyllabusId,
    targetNodeId,
    targetNodeTitle,
    startedAt,
    targetEndTimeMs,
    soundEnabled,
    lastCompletedSession,
    start,
    pause,
    resume,
    reset,
    skipToBreak,
    startNextFocus,
    setPreset,
    setCustomDuration,
    setTarget,
    toggleSound,
    dismissCompletion,
  };
}
