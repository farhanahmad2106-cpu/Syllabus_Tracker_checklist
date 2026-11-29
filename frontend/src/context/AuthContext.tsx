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
import { clearAllPendingMutations } from '../lib/offlineStore';
import { clearAllScheduledReminders } from '../lib/notificationScheduler';

export interface AuthContextValue {
  user: UserProfile | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  unclaimedCount: number;
  error: string | null;
  loginWithGoogle: (idToken: string) => Promise<void>;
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
    const currentId = userRef.current?.id;
    try {
      if (currentId) {
        await clearAllPendingMutations(currentId);
        await clearAllScheduledReminders(currentId);
      }
    } catch (err) {
      console.warn('[AuthContext] Failed to clear outbox or reminders on logout:', err);
    }
    updateSession(null, null);
    setError(null);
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
    },
    [updateSession]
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
