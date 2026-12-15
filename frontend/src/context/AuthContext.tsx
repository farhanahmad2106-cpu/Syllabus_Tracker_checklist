import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from 'react';
import type { UserProfile } from '../types/syllabus';
import {
  AUTH_STORAGE_KEY,
  ApiError,
  getStoredAuthToken,
  setAuthToken,
  googleLogin as apiGoogleLogin,
  fetchCurrentUser,
  claimLegacySyllabi as apiClaimLegacy,
  setOnUnauthorizedHandler,
} from '../lib/api';
import { clearAllScheduledReminders } from '../lib/notificationScheduler';
import {
  NativeGoogleAuthError,
  isNativeGoogleAuthSupported,
  signInWithNativeGoogle,
  signOutNativeGoogle,
} from '../lib/nativeBridge';

export interface AuthContextValue {
  user: UserProfile | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  unclaimedCount: number;
  error: string | null;
  loginWithGoogle: (idToken: string) => Promise<void>;
  loginWithNativeGoogle: (options?: { signal?: AbortSignal }) => Promise<void>;
  logout: () => Promise<void>;
  claimLegacy: () => Promise<number>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(() => {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed?.user || null;
    } catch {
      return null;
    }
  });

  const [accessToken, setAccessTokenState] = useState<string | null>(() => {
    return getStoredAuthToken();
  });

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [unclaimedCount, setUnclaimedCount] = useState<number>(() => user?.unclaimed_syllabi_count ?? 0);
  const [error, setError] = useState<string | null>(null);

  const userRef = useRef<UserProfile | null>(user);
  userRef.current = user;

  const loginInFlightRef = useRef<Promise<void> | null>(null);
  const nativeLoginInFlightRef = useRef<Promise<void> | null>(null);
  const logoutInFlightRef = useRef<Promise<void> | null>(null);

  // Synchronize token and storage
  const updateSession = useCallback((token: string | null, userProfile: UserProfile | null) => {
    setAuthToken(token);
    setAccessTokenState(token);
    setUser(userProfile);
    setUnclaimedCount(userProfile?.unclaimed_syllabi_count ?? 0);

    if (typeof localStorage !== 'undefined') {
      if (token && userProfile) {
        localStorage.setItem(
          AUTH_STORAGE_KEY,
          JSON.stringify({
            access_token: token,
            user: userProfile,
          })
        );
      } else {
        localStorage.removeItem(AUTH_STORAGE_KEY);
      }
    }
  }, []);

  const logout = useCallback(async () => {
    if (logoutInFlightRef.current) {
      return logoutInFlightRef.current;
    }

    const runLogout = async () => {
      const currentId = userRef.current?.id;
      // Clear active session immediately to block further authenticated actions during logout.
      // Preserve offline_outbox & sync_conflicts associated with currentId so unsynchronized
      // academic progress is never discarded and remains isolated to its owning user.
      updateSession(null, null);
      setError(null);

      try {
        if (isNativeGoogleAuthSupported()) {
          await signOutNativeGoogle();
        }
      } catch (err) {
        console.warn('[AuthContext] Native Google sign-out warning:', err);
      }

      try {
        if (currentId) {
          await clearAllScheduledReminders(currentId);
        }
      } catch (err) {
        console.warn('[AuthContext] Failed to clear scheduled reminders on logout:', err);
      }
    };

    const promise = runLogout().finally(() => {
      logoutInFlightRef.current = null;
    });
    logoutInFlightRef.current = promise;
    return promise;
  }, [updateSession]);

  const refreshUser = useCallback(async () => {
    const token = getStoredAuthToken();
    if (!token) {
      setIsLoading(false);
      return;
    }
    try {
      const profile = await fetchCurrentUser();
      updateSession(token, profile);
    } catch (err: unknown) {
      console.warn('[AuthContext] Failed to refresh user profile:', err);
      if (err instanceof ApiError && err.status === 401) {
        updateSession(null, null);
      }
    } finally {
      setIsLoading(false);
    }
  }, [updateSession]);

  useEffect(() => {
    // Setup 401 handler
    setOnUnauthorizedHandler(() => {
      console.warn('[AuthContext] 401 Unauthorized received. Logging out session.');
      logout();
    });

    // Refresh on mount if token exists
    refreshUser();
  }, [refreshUser, logout]);

  const loginWithGoogle = useCallback(
    async (idToken: string) => {
      if (loginInFlightRef.current) {
        return loginInFlightRef.current;
      }

      const runExchange = async () => {
        setIsLoading(true);
        setError(null);
        try {
          const res = await apiGoogleLogin(idToken);
          updateSession(res.access_token, res.user);
          setUnclaimedCount(res.unclaimed_syllabi_count);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Google authentication failed';
          setError(msg);
          throw err;
        } finally {
          setIsLoading(false);
        }
      };

      const promise = runExchange().finally(() => {
        loginInFlightRef.current = null;
      });
      loginInFlightRef.current = promise;
      return promise;
    },
    [updateSession]
  );

  const loginWithNativeGoogle = useCallback(
    async (options?: { signal?: AbortSignal }) => {
      if (nativeLoginInFlightRef.current) {
        return nativeLoginInFlightRef.current;
      }
      if (loginInFlightRef.current) {
        return loginInFlightRef.current;
      }

      const signal = options?.signal;
      const clientId =
        (typeof import.meta !== 'undefined' &&
          typeof import.meta.env?.VITE_GOOGLE_CLIENT_ID === 'string' &&
          import.meta.env.VITE_GOOGLE_CLIENT_ID.trim()) ||
        '';

      const runNativeLogin = async () => {
        setIsLoading(true);
        setError(null);
        try {
          const idToken = await signInWithNativeGoogle(clientId);
          if (signal?.aborted) {
            return;
          }
          await loginWithGoogle(idToken);
        } catch (err: unknown) {
          if (signal?.aborted) {
            return;
          }
          if (err instanceof NativeGoogleAuthError && err.isCancellation) {
            setError(null);
            throw err;
          }
          const msg = err instanceof Error ? err.message : 'Native Google authentication failed';
          setError(msg);
          throw err;
        } finally {
          setIsLoading(false);
        }
      };

      const promise = runNativeLogin().finally(() => {
        nativeLoginInFlightRef.current = null;
      });
      nativeLoginInFlightRef.current = promise;
      return promise;
    },
    [loginWithGoogle]
  );

  const claimLegacy = useCallback(async (): Promise<number> => {
    try {
      const res = await apiClaimLegacy();
      setUnclaimedCount(0);
      if (user) {
        setUser({ ...user, unclaimed_syllabi_count: 0 });
      }
      return res.claimed_count;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to claim legacy syllabi';
      setError(msg);
      throw err;
    }
  }, [user]);

  const value: AuthContextValue = {
    user,
    accessToken,
    isAuthenticated: Boolean(accessToken && user),
    isLoading,
    unclaimedCount,
    error,
    loginWithGoogle,
    loginWithNativeGoogle,
    logout,
    claimLegacy,
    refreshUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export function useOptionalAuth(): AuthContextValue | undefined {
  return useContext(AuthContext);
}
