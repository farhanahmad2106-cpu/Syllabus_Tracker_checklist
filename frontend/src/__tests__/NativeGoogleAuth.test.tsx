import '../setupTests';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import {
  NATIVE_GOOGLE_INIT_TIMEOUT_MS,
  NATIVE_GOOGLE_LOGIN_TIMEOUT_MS,
  NativeGoogleAuthError,
  initializeNativeGoogleAuth,
  isNativeAndroid,
  isNativeGoogleAuthSupported,
  resetNativeGoogleAuthState,
  resolveGoogleClientId,
  signInWithNativeGoogle,
  signOutNativeGoogle,
  withTimeout,
} from '../lib/nativeBridge';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { GoogleLoginModal } from '../components/GoogleLoginModal';
import * as api from '../lib/api';
import * as offlineStore from '../lib/offlineStore';
import type { GoogleAuthResponse, UserProfile } from '../types/syllabus';

const { mockSocialLogin } = vi.hoisted(() => ({
  mockSocialLogin: {
    initialize: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
    isLoggedIn: vi.fn(),
    getAuthorizationCode: vi.fn(),
    refresh: vi.fn(),
    providerSpecificCall: vi.fn(),
    getPluginVersion: vi.fn(),
  },
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: vi.fn(() => false),
    getPlatform: vi.fn(() => 'web'),
  },
  registerPlugin: vi.fn(() => ({
    getPendingDocument: vi.fn().mockResolvedValue({ hasDocument: false }),
    clearPendingDocument: vi.fn().mockResolvedValue({ cleared: true }),
    addListener: vi.fn().mockResolvedValue({ remove: vi.fn().mockResolvedValue(undefined) }),
  })),
}));

vi.mock('@capgo/capacitor-social-login', () => ({
  SocialLogin: mockSocialLogin,
}));

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api');
  return {
    ...actual,
    googleLogin: vi.fn(),
    fetchCurrentUser: vi.fn(),
    claimLegacySyllabi: vi.fn(),
  };
});

vi.mock('../lib/offlineStore', async () => {
  const actual = await vi.importActual<typeof import('../lib/offlineStore')>('../lib/offlineStore');
  return {
    ...actual,
    clearAllPendingMutations: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('../lib/notificationScheduler', () => ({
  clearAllScheduledReminders: vi.fn().mockResolvedValue(undefined),
}));

const WEB_CLIENT_ID = 'test-web-client-123.apps.googleusercontent.com';

const mockUser: UserProfile = {
  id: 'usr_android_001',
  email: 'android.scholar@university.edu',
  name: 'Android Scholar',
  picture_url: 'https://example.com/avatar.png',
  unclaimed_syllabi_count: 1,
};

const mockAuthResponse: GoogleAuthResponse = {
  access_token: 'backend_session_jwt_android_abc',
  token_type: 'bearer',
  user: mockUser,
  unclaimed_syllabi_count: 1,
};

function setRuntimePlatform(platform: 'android' | 'ios' | 'web') {
  vi.mocked(Capacitor.isNativePlatform).mockReturnValue(platform !== 'web');
  vi.mocked(Capacitor.getPlatform).mockReturnValue(platform);
}

const AuthTestHarness: React.FC = () => {
  const { user, accessToken, isAuthenticated, isLoading, error, loginWithNativeGoogle, logout } =
    useAuth();
  return (
    <div>
      <div data-testid="auth-status">{isAuthenticated ? 'authenticated' : 'unauthenticated'}</div>
      <div data-testid="auth-loading">{isLoading ? 'loading' : 'idle'}</div>
      <div data-testid="auth-user">{user?.email || 'none'}</div>
      <div data-testid="auth-token">{accessToken || 'none'}</div>
      <div data-testid="auth-error">{error || 'none'}</div>
      <button
        type="button"
        data-testid="native-login-trigger"
        onClick={() => {
          loginWithNativeGoogle().catch(() => {});
        }}
      >
        Native Login
      </button>
      <button
        type="button"
        data-testid="logout-trigger"
        onClick={() => {
          logout().catch(() => {});
        }}
      >
        Logout
      </button>
    </div>
  );
};

describe('Phase 21 Cycle A — Native Bridge Google Sign-In', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetNativeGoogleAuthState();
    setRuntimePlatform('web');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('detects native Android vs Web/PWA vs iOS reliably', () => {
    setRuntimePlatform('web');
    expect(isNativeAndroid()).toBe(false);
    expect(isNativeGoogleAuthSupported()).toBe(false);

    setRuntimePlatform('ios');
    expect(isNativeAndroid()).toBe(false);
    expect(isNativeGoogleAuthSupported()).toBe(false);

    setRuntimePlatform('android');
    expect(isNativeAndroid()).toBe(true);
    expect(isNativeGoogleAuthSupported()).toBe(true);
  });

  it('handles missing Capacitor runtime safely without crashing', () => {
    vi.mocked(Capacitor.isNativePlatform).mockImplementation(() => {
      throw new Error('Capacitor runtime unavailable');
    });
    expect(() => isNativeAndroid()).not.toThrow();
    expect(isNativeAndroid()).toBe(false);
    expect(isNativeGoogleAuthSupported()).toBe(false);
  });

  it('treats initializeNativeGoogleAuth as a no-op on Web and iOS', async () => {
    setRuntimePlatform('web');
    await initializeNativeGoogleAuth(WEB_CLIENT_ID);
    expect(mockSocialLogin.initialize).not.toHaveBeenCalled();

    setRuntimePlatform('ios');
    await initializeNativeGoogleAuth(WEB_CLIENT_ID);
    expect(mockSocialLogin.initialize).not.toHaveBeenCalled();
  });

  it('initializes SocialLogin idempotently on Android with Web OAuth Client ID', async () => {
    setRuntimePlatform('android');
    mockSocialLogin.initialize.mockResolvedValue(undefined);

    await initializeNativeGoogleAuth(`  ${WEB_CLIENT_ID}  `);
    await initializeNativeGoogleAuth(WEB_CLIENT_ID);

    expect(mockSocialLogin.initialize).toHaveBeenCalledTimes(1);
    expect(mockSocialLogin.initialize).toHaveBeenCalledWith({
      google: {
        webClientId: WEB_CLIENT_ID,
        mode: 'online',
      },
    });
  });

  it('rejects initialization when Web OAuth Client ID is missing', async () => {
    setRuntimePlatform('android');

    await expect(initializeNativeGoogleAuth('   ')).rejects.toMatchObject({
      name: 'NativeGoogleAuthError',
      code: 'OAUTH_CONFIG_ERROR',
    });
    expect(mockSocialLogin.initialize).not.toHaveBeenCalled();
  });

  it('normalizes plugin initialization failure', async () => {
    setRuntimePlatform('android');
    mockSocialLogin.initialize.mockRejectedValue(new Error('Google Play Services SERVICE_MISSING'));

    await expect(initializeNativeGoogleAuth(WEB_CLIENT_ID)).rejects.toMatchObject({
      code: 'PLAY_SERVICES_UNAVAILABLE',
    });

    mockSocialLogin.initialize.mockRejectedValue(new Error('Unexpected native failure'));
    await expect(initializeNativeGoogleAuth(WEB_CLIENT_ID)).rejects.toMatchObject({
      code: 'INIT_FAILED',
    });
  });

  it('completes native Android sign-in and extracts raw Google ID token', async () => {
    setRuntimePlatform('android');
    mockSocialLogin.initialize.mockResolvedValue(undefined);
    mockSocialLogin.login.mockResolvedValue({
      provider: 'google',
      result: {
        responseType: 'online',
        idToken: 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.mock.sig',
        accessToken: { token: 'ya29.access_token_should_not_be_returned' },
        profile: {
          email: 'android.scholar@university.edu',
          name: 'Android Scholar',
          id: '123',
          familyName: 'Scholar',
          givenName: 'Android',
          imageUrl: null,
        },
      },
    });

    const token = await signInWithNativeGoogle(WEB_CLIENT_ID);
    expect(token).toBe('eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.mock.sig');
    expect(mockSocialLogin.login).toHaveBeenCalledWith({
      provider: 'google',
      options: { style: 'standard' },
    });
  });

  it('rejects when idToken is missing even if an accessToken is present', async () => {
    setRuntimePlatform('android');
    mockSocialLogin.initialize.mockResolvedValue(undefined);
    mockSocialLogin.login.mockResolvedValue({
      provider: 'google',
      result: {
        responseType: 'online',
        idToken: null,
        accessToken: { token: 'ya29.access_token_only' },
        profile: {
          email: 'a@b.com',
          name: 'A',
          id: '1',
          familyName: null,
          givenName: null,
          imageUrl: null,
        },
      },
    });

    await expect(signInWithNativeGoogle(WEB_CLIENT_ID)).rejects.toMatchObject({
      code: 'MISSING_ID_TOKEN',
    });
  });

  it('normalizes user cancellation, Play Services, no-account, network, and SHA errors', async () => {
    setRuntimePlatform('android');
    mockSocialLogin.initialize.mockResolvedValue(undefined);

    const cases: Array<[string, string, boolean]> = [
      ['GetCredentialCancellationException: activity is cancelled by the user.', 'CANCELLED', true],
      ['NoCredentialException: No credentials available', 'NO_ACCOUNT', false],
      ['Google Play Services SERVICE_VERSION_UPDATE_REQUIRED', 'PLAY_SERVICES_UNAVAILABLE', false],
      ['NETWORK_ERROR: Unable to resolve host', 'NETWORK_ERROR', false],
      ['ApiException: 10: DEVELOPER_ERROR', 'OAUTH_CONFIG_ERROR', false],
    ];

    for (const [rawError, expectedCode, expectedCancel] of cases) {
      mockSocialLogin.login.mockRejectedValueOnce(new Error(rawError));
      try {
        await signInWithNativeGoogle(WEB_CLIENT_ID);
        throw new Error('Expected signInWithNativeGoogle to throw');
      } catch (err) {
        expect(err).toBeInstanceOf(NativeGoogleAuthError);
        const typed = err as NativeGoogleAuthError;
        expect(typed.code).toBe(expectedCode);
        expect(typed.isCancellation).toBe(expectedCancel);
        expect(typed.message).not.toContain('ApiException');
      }
    }
  });

  it('rejects signInWithNativeGoogle on unsupported platforms (Web and iOS)', async () => {
    setRuntimePlatform('web');
    await expect(signInWithNativeGoogle(WEB_CLIENT_ID)).rejects.toMatchObject({
      code: 'UNSUPPORTED_PLATFORM',
    });

    setRuntimePlatform('ios');
    await expect(signInWithNativeGoogle(WEB_CLIENT_ID)).rejects.toMatchObject({
      code: 'UNSUPPORTED_PLATFORM',
    });
  });

  it('executes native sign-out on Android and handles already-signed-out/uninitialized states safely', async () => {
    setRuntimePlatform('web');
    await signOutNativeGoogle(WEB_CLIENT_ID);
    expect(mockSocialLogin.logout).not.toHaveBeenCalled();

    setRuntimePlatform('android');
    // Uninitialized without clientId: safe no-op
    await expect(signOutNativeGoogle()).resolves.toBeUndefined();
    expect(mockSocialLogin.logout).not.toHaveBeenCalled();

    // Initialized + logout error: normalized non-fatal warning
    mockSocialLogin.initialize.mockResolvedValue(undefined);
    mockSocialLogin.logout.mockRejectedValueOnce(new Error('Already signed out'));
    await expect(signOutNativeGoogle(WEB_CLIENT_ID)).resolves.toBeUndefined();
    expect(mockSocialLogin.logout).toHaveBeenCalledWith({ provider: 'google' });
  });
});

describe('Phase 21 Cycle A — AuthContext Native Google Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetNativeGoogleAuthState();
    localStorage.clear();
    setRuntimePlatform('android');
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', WEB_CLIENT_ID);
    mockSocialLogin.initialize.mockResolvedValue(undefined);
    mockSocialLogin.logout.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('loginWithNativeGoogle invokes native sign-in and exchanges ID token via backend endpoint', async () => {
    const rawGoogleIdToken = 'eyJhbGciOiJSUzI1NiJ9.android_payload.signature';
    mockSocialLogin.login.mockResolvedValue({
      provider: 'google',
      result: {
        responseType: 'online',
        idToken: rawGoogleIdToken,
        accessToken: { token: 'ya29.access' },
        profile: {
          email: mockUser.email,
          name: mockUser.name,
          id: 'sub_123',
          familyName: null,
          givenName: null,
          imageUrl: null,
        },
      },
    });
    vi.mocked(api.googleLogin).mockResolvedValue(mockAuthResponse);

    render(
      <AuthProvider>
        <AuthTestHarness />
      </AuthProvider>
    );

    fireEvent.click(screen.getByTestId('native-login-trigger'));

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('authenticated');
      expect(screen.getByTestId('auth-user')).toHaveTextContent(mockUser.email);
      expect(screen.getByTestId('auth-token')).toHaveTextContent(mockAuthResponse.access_token);
    });

    expect(mockSocialLogin.login).toHaveBeenCalledTimes(1);
    expect(api.googleLogin).toHaveBeenCalledWith(rawGoogleIdToken);
  });

  it('cancellation does not authenticate or set an error banner state', async () => {
    mockSocialLogin.login.mockRejectedValue(new Error('User cancelled sign-in'));

    render(
      <AuthProvider>
        <AuthTestHarness />
      </AuthProvider>
    );

    fireEvent.click(screen.getByTestId('native-login-trigger'));

    await waitFor(() => {
      expect(screen.getByTestId('auth-loading')).toHaveTextContent('idle');
    });

    expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
    expect(screen.getByTestId('auth-error')).toHaveTextContent('none');
    expect(api.googleLogin).not.toHaveBeenCalled();
  });

  it('backend rejection does not leave a partially authenticated session', async () => {
    mockSocialLogin.login.mockResolvedValue({
      provider: 'google',
      result: {
        responseType: 'online',
        idToken: 'rejected.id.token',
        accessToken: null,
        profile: { email: null, name: null, id: null, familyName: null, givenName: null, imageUrl: null },
      },
    });
    vi.mocked(api.googleLogin).mockRejectedValue(new Error('Invalid Google ID token audience'));

    render(
      <AuthProvider>
        <AuthTestHarness />
      </AuthProvider>
    );

    fireEvent.click(screen.getByTestId('native-login-trigger'));

    await waitFor(() => {
      expect(screen.getByTestId('auth-error')).toHaveTextContent(
        'Invalid Google ID token audience'
      );
    });

    expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
    expect(localStorage.getItem(api.AUTH_STORAGE_KEY)).toBeNull();
  });

  it('prevents duplicate concurrent login submissions', async () => {
    let resolveLogin!: (value: unknown) => void;
    mockSocialLogin.login.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveLogin = resolve;
        })
    );
    vi.mocked(api.googleLogin).mockResolvedValue(mockAuthResponse);

    render(
      <AuthProvider>
        <AuthTestHarness />
      </AuthProvider>
    );

    const btn = screen.getByTestId('native-login-trigger');
    fireEvent.click(btn);
    fireEvent.click(btn);
    fireEvent.click(btn);

    await waitFor(() => {
      expect(mockSocialLogin.login).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      resolveLogin({
        provider: 'google',
        result: {
          responseType: 'online',
          idToken: 'deduped.id.token',
          accessToken: null,
          profile: { email: null, name: null, id: null, familyName: null, givenName: null, imageUrl: null },
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('authenticated');
    });
    expect(api.googleLogin).toHaveBeenCalledTimes(1);
  });

  it('logout invokes native sign-out on Android while preserving user-scoped offline outbox', async () => {
    localStorage.setItem(
      api.AUTH_STORAGE_KEY,
      JSON.stringify({
        access_token: mockAuthResponse.access_token,
        user: mockUser,
      })
    );
    vi.mocked(api.fetchCurrentUser).mockResolvedValue(mockUser);

    render(
      <AuthProvider>
        <AuthTestHarness />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('authenticated');
    });

    fireEvent.click(screen.getByTestId('logout-trigger'));

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
    });

    expect(mockSocialLogin.logout).toHaveBeenCalledWith({ provider: 'google' });
    expect(offlineStore.clearAllPendingMutations).not.toHaveBeenCalled();
  });

  it('web logout does not invoke native SocialLogin plugin', async () => {
    setRuntimePlatform('web');
    localStorage.setItem(
      api.AUTH_STORAGE_KEY,
      JSON.stringify({
        access_token: mockAuthResponse.access_token,
        user: mockUser,
      })
    );
    vi.mocked(api.fetchCurrentUser).mockResolvedValue(mockUser);

    render(
      <AuthProvider>
        <AuthTestHarness />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('authenticated');
    });

    fireEvent.click(screen.getByTestId('logout-trigger'));

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
    });

    expect(mockSocialLogin.logout).not.toHaveBeenCalled();
    expect(offlineStore.clearAllPendingMutations).not.toHaveBeenCalled();
  });
});

describe('Phase 21 Cycle A — GoogleLoginModal Platform-Aware UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetNativeGoogleAuthState();
    localStorage.clear();
    document.getElementById('google-gsi-client-script')?.remove();
    delete window.google;
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', WEB_CLIENT_ID);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    document.getElementById('google-gsi-client-script')?.remove();
    delete window.google;
  });

  it('Android: renders Continue with Google button, omits Web GIS, handles loading, cancellation, error, and retry', async () => {
    setRuntimePlatform('android');
    mockSocialLogin.initialize.mockResolvedValue(undefined);

    let rejectFirstAttempt!: (err: Error) => void;
    mockSocialLogin.login.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectFirstAttempt = reject;
        })
    );

    const onClose = vi.fn();
    render(
      <AuthProvider>
        <GoogleLoginModal isOpen={true} onClose={onClose} />
      </AuthProvider>
    );

    const nativeBtn = screen.getByTestId('native-google-signin-btn');
    expect(nativeBtn).toBeInTheDocument();
    expect(nativeBtn).toHaveAttribute('type', 'button');
    expect(nativeBtn).toHaveAttribute('aria-label', 'Continue with Google');
    expect(nativeBtn.className).toContain('min-h-[44px]');
    expect(screen.getByText('Choose your Google account to securely sign in.')).toBeInTheDocument();

    // Web GIS container and script must NOT be used on Android
    expect(screen.queryByTestId('web-gis-button-container')).not.toBeInTheDocument();
    expect(document.getElementById('google-gsi-client-script')).toBeNull();

    // Trigger loading state
    fireEvent.click(nativeBtn);
    await waitFor(() => {
      expect(nativeBtn).toBeDisabled();
      expect(nativeBtn).toHaveAttribute('aria-busy', 'true');
      expect(screen.getByText('Signing in with Google...')).toBeInTheDocument();
    });

    // Simulate user cancellation: must NOT render alarming red role="alert" banner
    await act(async () => {
      rejectFirstAttempt(new Error('GetCredentialCancellationException: user cancelled'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('native-auth-cancelled')).toBeInTheDocument();
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(nativeBtn).not.toBeDisabled();

    // Retry with Play Services error -> renders normalized error alert
    mockSocialLogin.login.mockRejectedValueOnce(new Error('SERVICE_MISSING Play Services'));
    fireEvent.click(nativeBtn);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Google Play Services is unavailable/i);
    });

    // Retry and succeed
    mockSocialLogin.login.mockResolvedValueOnce({
      provider: 'google',
      result: {
        responseType: 'online',
        idToken: 'valid.android.id.token',
        accessToken: null,
        profile: { email: null, name: null, id: null, familyName: null, givenName: null, imageUrl: null },
      },
    });
    vi.mocked(api.googleLogin).mockResolvedValueOnce(mockAuthResponse);

    fireEvent.click(nativeBtn);

    await waitFor(() => {
      expect(api.googleLogin).toHaveBeenCalledWith('valid.android.id.token');
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('Web/PWA: preserves Google Identity Services flow without native UI or plugin initialization', async () => {
    setRuntimePlatform('web');
    let capturedCallback: ((resp: { credential: string }) => void) | null = null;
    const renderButtonMock = vi.fn();
    const initializeMock = vi.fn((cfg: { callback: (resp: { credential: string }) => void }) => {
      capturedCallback = cfg.callback;
    });

    window.google = {
      accounts: {
        id: {
          initialize: initializeMock,
          renderButton: renderButtonMock,
        },
      },
    };
    vi.mocked(api.googleLogin).mockResolvedValue(mockAuthResponse);

    const onClose = vi.fn();
    render(
      <AuthProvider>
        <GoogleLoginModal isOpen={true} onClose={onClose} />
      </AuthProvider>
    );

    expect(screen.queryByTestId('native-google-signin-btn')).not.toBeInTheDocument();
    expect(screen.getByTestId('web-gis-button-container')).toBeInTheDocument();
    expect(mockSocialLogin.initialize).not.toHaveBeenCalled();

    // Trigger GIS script onload to initialize button
    const gisScript = document.getElementById('google-gsi-client-script') as HTMLScriptElement;
    expect(gisScript).not.toBeNull();
    act(() => {
      gisScript.onload?.(new Event('load'));
    });

    expect(initializeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        client_id: WEB_CLIENT_ID,
      })
    );
    expect(renderButtonMock).toHaveBeenCalled();
    expect(capturedCallback).not.toBeNull();

    await act(async () => {
      capturedCallback!({ credential: 'web_gis_id_token_xyz' });
    });

    await waitFor(() => {
      expect(api.googleLogin).toHaveBeenCalledWith('web_gis_id_token_xyz');
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(mockSocialLogin.login).not.toHaveBeenCalled();
  });
});

describe('v1.9.1 Hotfix — OAuth Config Guard, Timeouts, and Modal Lifecycle Recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetNativeGoogleAuthState();
    localStorage.clear();
    setRuntimePlatform('android');
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', WEB_CLIENT_ID);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  // Test Group A — OAuth Configuration
  it('resolveGoogleClientId rejects missing, empty, whitespace-only, and malformed client IDs without exposing secrets', () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    expect(resolveGoogleClientId()).toEqual({
      ok: false,
      code: 'OAUTH_CONFIG_ERROR',
      message: 'Google Sign-In is not configured in this Android build (missing Web OAuth Client ID).',
    });

    expect(resolveGoogleClientId('')).toMatchObject({ ok: false, code: 'OAUTH_CONFIG_ERROR' });
    expect(resolveGoogleClientId('   \t\n  ')).toMatchObject({ ok: false, code: 'OAUTH_CONFIG_ERROR' });

    const malformed = resolveGoogleClientId('not-a-valid-google-client-id');
    expect(malformed).toMatchObject({ ok: false, code: 'OAUTH_CONFIG_ERROR' });
    if (!malformed.ok) {
      expect(malformed.message).not.toContain('not-a-valid-google-client-id');
    }

    expect(resolveGoogleClientId('12345.example.com')).toMatchObject({
      ok: false,
      code: 'OAUTH_CONFIG_ERROR',
    });

    // Valid client ID with surrounding whitespace and explicit override
    expect(resolveGoogleClientId(`  ${WEB_CLIENT_ID}  `)).toEqual({
      ok: true,
      clientId: WEB_CLIENT_ID,
    });

    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'env-client-999.apps.googleusercontent.com');
    expect(resolveGoogleClientId()).toEqual({
      ok: true,
      clientId: 'env-client-999.apps.googleusercontent.com',
    });
  });

  it('never calls SocialLogin.initialize when OAuth Client ID is missing or malformed', async () => {
    await expect(initializeNativeGoogleAuth('')).rejects.toMatchObject({ code: 'OAUTH_CONFIG_ERROR' });
    await expect(initializeNativeGoogleAuth('invalid-suffix.com')).rejects.toMatchObject({
      code: 'OAUTH_CONFIG_ERROR',
    });
    await expect(signInWithNativeGoogle('invalid-suffix.com')).rejects.toMatchObject({
      code: 'OAUTH_CONFIG_ERROR',
    });
    expect(mockSocialLogin.initialize).not.toHaveBeenCalled();
    expect(mockSocialLogin.login).not.toHaveBeenCalled();
  });

  // Test Group B — Initialization Timeout
  it('times out SocialLogin.initialize at exactly 10,000 ms and suppresses late rejections', async () => {
    vi.useFakeTimers();
    let rejectLateInit!: (err: Error) => void;
    mockSocialLogin.initialize.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectLateInit = reject;
        })
    );

    const initPromise = initializeNativeGoogleAuth(WEB_CLIENT_ID);
    const caughtPromise = initPromise.catch((err) => err);

    await vi.advanceTimersByTimeAsync(NATIVE_GOOGLE_INIT_TIMEOUT_MS - 1);
    let settled = false;
    initPromise.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      }
    );
    await Promise.resolve();
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    const err = await caughtPromise;
    expect(err).toBeInstanceOf(NativeGoogleAuthError);
    expect(err.code).toBe('TIMEOUT');
    expect(err.message).toMatch(/initialization timed out/i);

    // Late rejection must not produce an unhandled rejection
    rejectLateInit(new Error('Late native init failure'));
    await Promise.resolve();
  });

  it('withTimeout clears timer when promise settles before deadline', async () => {
    vi.useFakeTimers();
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
    const result = await withTimeout(Promise.resolve('ok'), 5000, 'TIMEOUT', 'Timed out');
    expect(result).toBe('ok');
    expect(clearSpy).toHaveBeenCalled();
    clearSpy.mockRestore();
  });

  // Test Group C — Login Timeout & Modal Recovery
  it('times out SocialLogin.login at exactly 25,000 ms, resets modal spinner, and allows retry', async () => {
    vi.useFakeTimers();
    mockSocialLogin.initialize.mockResolvedValue(undefined);

    let resolveHungLogin!: (val: unknown) => void;
    mockSocialLogin.login.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveHungLogin = resolve;
        })
    );

    const onClose = vi.fn();
    render(
      <AuthProvider>
        <GoogleLoginModal isOpen={true} onClose={onClose} />
      </AuthProvider>
    );

    const nativeBtn = screen.getByTestId('native-google-signin-btn');
    fireEvent.click(nativeBtn);

    // Flush microtasks so initialize() resolves and login() starts
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(nativeBtn).toBeDisabled();
    expect(screen.getByText('Signing in with Google...')).toBeInTheDocument();

    // At 24,999 ms, must still be waiting
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NATIVE_GOOGLE_LOGIN_TIMEOUT_MS - 1);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // At 25,000 ms, must time out and restore button
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(screen.getByRole('alert')).toHaveTextContent(/Android Credential Manager/i);
    expect(nativeBtn).not.toBeDisabled();
    expect(screen.getByText('Continue with Google')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    // Late resolution of the timed-out native call must NOT authenticate or close modal
    await act(async () => {
      resolveHungLogin({
        provider: 'google',
        result: { responseType: 'online', idToken: 'late.stale.token', accessToken: null, profile: {} },
      });
      await Promise.resolve();
    });
    expect(api.googleLogin).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  // Test Group D — Modal Lifecycle (Cancel, Close X, Unmount, Concurrent taps)
  it('cancelling or closing modal while native login is pending invalidates stale completion and prevents corruption', async () => {
    mockSocialLogin.initialize.mockResolvedValue(undefined);
    let resolvePending!: (val: unknown) => void;
    mockSocialLogin.login.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePending = resolve;
        })
    );

    const onClose = vi.fn();
    const { rerender, unmount } = render(
      <AuthProvider>
        <GoogleLoginModal isOpen={true} onClose={onClose} />
      </AuthProvider>
    );

    const nativeBtn = screen.getByTestId('native-google-signin-btn');
    // Repeated rapid taps must not spawn overlapping native login calls
    fireEvent.click(nativeBtn);
    fireEvent.click(nativeBtn);

    await waitFor(() => {
      expect(mockSocialLogin.login).toHaveBeenCalledTimes(1);
    });

    // Click close X while pending
    fireEvent.click(screen.getByLabelText('Close dialog'));
    expect(onClose).toHaveBeenCalledTimes(1);

    // Reopen modal
    rerender(
      <AuthProvider>
        <GoogleLoginModal isOpen={false} onClose={onClose} />
      </AuthProvider>
    );
    rerender(
      <AuthProvider>
        <GoogleLoginModal isOpen={true} onClose={onClose} />
      </AuthProvider>
    );

    // Late resolution from previous attempt must NOT close reopened modal
    await act(async () => {
      resolvePending({
        provider: 'google',
        result: { responseType: 'online', idToken: 'stale.token', accessToken: null, profile: {} },
      });
      await Promise.resolve();
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Unmount during a pending attempt must not throw or update state
    let rejectUnmounted!: (err: Error) => void;
    mockSocialLogin.login.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectUnmounted = reject;
        })
    );
    fireEvent.click(screen.getByTestId('native-google-signin-btn'));
    await waitFor(() => {
      expect(mockSocialLogin.login).toHaveBeenCalledTimes(2);
    });
    unmount();
    await act(async () => {
      rejectUnmounted(new Error('Late rejection after unmount'));
      await Promise.resolve();
    });
  });
});
