import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  ShieldCheck,
  AlertCircle,
  LogIn,
  KeyRound,
  FileCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  NativeGoogleAuthError,
  isNativeGoogleAuthSupported,
} from '../lib/nativeBridge';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential: string }) => void;
            auto_select?: boolean;
            cancel_on_tap_outside?: boolean;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              type?: 'standard' | 'icon';
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
              shape?: 'rectangular' | 'pill' | 'circle' | 'square';
              logo_alignment?: 'left' | 'center';
              width?: number | string;
            }
          ) => void;
          prompt?: () => void;
        };
      };
    };
  }
}

const initializedGsiInstances = new WeakSet<object>();

interface GoogleLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const GoogleLoginModal: React.FC<GoogleLoginModalProps> = ({ isOpen, onClose }) => {
  const {
    loginWithGoogle,
    loginWithNativeGoogle,
    logout,
    isAuthenticated,
    user,
    unclaimedCount,
    claimLegacy,
  } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [cancellationNote, setCancellationNote] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [manualToken, setManualToken] = useState<string>('');
  const [showManualInput, setShowManualInput] = useState<boolean>(false);
  const [legacyClaimSuccess, setLegacyClaimSuccess] = useState<number | null>(null);
  const googleBtnContainerRef = useRef<HTMLDivElement>(null);
  const attemptSeqRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      attemptSeqRef.current += 1;
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleClose = useCallback(() => {
    attemptSeqRef.current += 1;
    abortControllerRef.current?.abort();
    setIsLoading(false);
    onClose();
  }, [onClose]);

  const isNativeAndroid = isNativeGoogleAuthSupported();
  const isProd = Boolean(typeof import.meta !== 'undefined' && import.meta.env?.PROD);
  const clientId =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_GOOGLE_CLIENT_ID) || '';
  const showDeveloperSignIn = !isProd || (!isNativeAndroid && !clientId);

  const handleCredentialResponse = useCallback(
    async (response: { credential: string }) => {
      if (!response.credential) {
        setError('No credential received from Google.');
        return;
      }
      const currentAttempt = ++attemptSeqRef.current;
      const isStale = () => !isMountedRef.current || attemptSeqRef.current !== currentAttempt;

      setIsLoading(true);
      setError(null);
      setCancellationNote(null);
      try {
        await loginWithGoogle(response.credential);
        if (!isStale()) {
          onClose();
        }
      } catch (err: unknown) {
        if (!isStale()) {
          const msg = err instanceof Error ? err.message : 'Google authentication failed';
          setError(msg);
        }
      } finally {
        if (isMountedRef.current && attemptSeqRef.current === currentAttempt) {
          setIsLoading(false);
        }
      }
    },
    [loginWithGoogle, onClose]
  );

  const handleNativeGoogleSignIn = useCallback(async () => {
    if (isLoading) return;
    const currentAttempt = ++attemptSeqRef.current;
    const isStale = () => !isMountedRef.current || attemptSeqRef.current !== currentAttempt;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsLoading(true);
    setError(null);
    setCancellationNote(null);
    try {
      await loginWithNativeGoogle({ signal: controller.signal });
      if (!isStale()) {
        onClose();
      }
    } catch (err: unknown) {
      if (isStale()) return;

      const isCancel =
        (err instanceof NativeGoogleAuthError && err.isCancellation) ||
        (Boolean(err) &&
          typeof err === 'object' &&
          'isCancellation' in (err as Record<string, unknown>) &&
          Boolean((err as { isCancellation?: boolean }).isCancellation));

      if (isCancel) {
        setCancellationNote('Sign-in was cancelled. You can try again whenever you are ready.');
      } else {
        const msg = err instanceof Error ? err.message : 'Google authentication failed';
        setError(msg);
      }
    } finally {
      if (isMountedRef.current && attemptSeqRef.current === currentAttempt) {
        setIsLoading(false);
      }
    }
  }, [isLoading, loginWithNativeGoogle, onClose]);

  useEffect(() => {
    if (!isOpen) {
      attemptSeqRef.current += 1;
      abortControllerRef.current?.abort();
      setIsLoading(false);
      setError(null);
      setCancellationNote(null);
      setManualToken('');
      setLegacyClaimSuccess(null);
      return;
    }

    // Native Android uses the Capacitor Google Account Picker bridge, never Web GIS popups.
    if (isNativeAndroid) {
      return;
    }

    if (!clientId) {
      setShowManualInput(true);
      return;
    }

    // Load Google Identity Services script if not loaded
    const scriptId = 'google-gsi-client-script';
    let script = document.getElementById(scriptId) as HTMLScriptElement | null;

    const initializeGsi = () => {
      const gsiId = window.google?.accounts?.id;
      if (gsiId && googleBtnContainerRef.current) {
        try {
          if (!initializedGsiInstances.has(gsiId)) {
            gsiId.initialize({
              client_id: clientId,
              callback: handleCredentialResponse,
            });
            initializedGsiInstances.add(gsiId);
          }
          googleBtnContainerRef.current.innerHTML = '';
          const containerWidth = googleBtnContainerRef.current.offsetWidth;
          const buttonWidth = Math.min(Math.max(containerWidth || 320, 200), 400);
          gsiId.renderButton(googleBtnContainerRef.current, {
            theme: 'outline',
            size: 'large',
            text: 'continue_with',
            shape: 'rectangular',
            width: buttonWidth,
          });
        } catch (e) {
          console.error('[GoogleLoginModal] Failed to render Google button:', e);
        }
      }
    };

    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = initializeGsi;
      document.body.appendChild(script);
    } else {
      initializeGsi();
    }
  }, [isOpen, isNativeAndroid, clientId, handleCredentialResponse]);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleClose]);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualToken.trim()) return;

    setIsLoading(true);
    setError(null);
    try {
      await loginWithGoogle(manualToken.trim());
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Authentication failed';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleClaimLegacy = async () => {
    try {
      const count = await claimLegacy();
      setLegacyClaimSuccess(count);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to claim legacy syllabi';
      setError(msg);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="google-login-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="relative w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden transition-all">
        {/* Header */}
        <div className="px-6 pt-6 pb-4 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400">
              <LogIn className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="google-login-title"
                className="text-lg font-bold text-slate-900 dark:text-white"
              >
                {isAuthenticated ? 'Account Profile' : 'Sign in to Syllabus Tracker'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Secure multi-user cloud synchronization
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-3 p-3.5 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-xl"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {cancellationNote && !error && (
            <div
              role="status"
              data-testid="native-auth-cancelled"
              className="flex items-start gap-2.5 p-3 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl"
            >
              <span>{cancellationNote}</span>
            </div>
          )}

          {isAuthenticated && user ? (
            <div className="space-y-4">
              <div className="flex items-center gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60">
                {user.picture_url ? (
                  <img
                    src={user.picture_url}
                    alt={user.name}
                    className="w-12 h-12 rounded-full border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-lg">
                    {user.name.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {user.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {user.email}
                  </p>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Verified Google Account
                  </div>
                </div>
              </div>

              {unclaimedCount > 0 && (
                <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                    <FileCheck className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>Unclaimed Legacy Syllabi Available</span>
                  </div>
                  <p className="text-xs text-amber-700 dark:text-amber-400 leading-relaxed">
                    You have {unclaimedCount} syllabus record(s) created prior to signing in. Claim them to link them to your Google account.
                  </p>
                  <button
                    onClick={handleClaimLegacy}
                    className="w-full mt-2 py-2 px-3 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 active:bg-amber-800 rounded-lg shadow-sm transition-colors"
                  >
                    Claim {unclaimedCount} Syllabus Record{unclaimedCount > 1 ? 's' : ''}
                  </button>
                </div>
              )}

              {legacyClaimSuccess !== null && (
                <div className="flex items-center gap-2 p-3 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 rounded-xl">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Successfully claimed {legacyClaimSuccess} syllabus record(s)!</span>
                </div>
              )}

              <div className="pt-1">
                <button
                  type="button"
                  data-testid="logout-btn"
                  onClick={async () => {
                    await logout();
                    onClose();
                  }}
                  className="w-full min-h-[40px] py-2 px-3 text-xs font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/50 border border-red-200 dark:border-red-900/50 rounded-xl transition-colors cursor-pointer"
                >
                  Sign Out
                </button>
              </div>
            </div>
          ) : (
            <>
              {isNativeAndroid ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    data-testid="native-google-signin-btn"
                    onClick={handleNativeGoogleSignIn}
                    disabled={isLoading}
                    aria-busy={isLoading}
                    aria-label="Continue with Google"
                    className="w-full min-h-[44px] py-2.5 px-4 flex items-center justify-center gap-3 text-sm font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 active:bg-slate-100 dark:active:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-xl shadow-sm transition-colors disabled:opacity-60 disabled:pointer-events-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" aria-hidden="true" />
                        <span>Signing in with Google...</span>
                      </>
                    ) : (
                      <>
                        <svg
                          className="w-4 h-4 shrink-0"
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                        >
                          <path
                            fill="#4285F4"
                            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                          />
                        </svg>
                        <span>Continue with Google</span>
                      </>
                    )}
                  </button>
                  <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                    Choose your Google account to securely sign in.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div
                    ref={googleBtnContainerRef}
                    data-testid="web-gis-button-container"
                    className="min-h-[44px] flex items-center justify-center"
                  />

                  {!clientId && (
                    <div className="text-center p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                      <p className="font-medium text-slate-700 dark:text-slate-200">
                        VITE_GOOGLE_CLIENT_ID not configured
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        You can sign in using a Google ID token directly or run the app in offline/guest mode.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Developer / Manual Token Toggle */}
              {showDeveloperSignIn && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowManualInput((prev) => !prev)}
                    aria-expanded={showManualInput}
                    className="w-full flex items-center justify-between text-xs font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 transition-colors py-1"
                  >
                    <span className="flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Developer Sign-In</span>
                      <span className="sr-only"> Manual Google ID-Token Sign-In</span>
                    </span>
                    {showManualInput ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {showManualInput && (
                    <form onSubmit={handleManualSubmit} className="mt-3 space-y-2.5">
                      <textarea
                        value={manualToken}
                        onChange={(e) => setManualToken(e.target.value)}
                        placeholder="Paste raw Google ID-token (JWT)..."
                        rows={3}
                        className="w-full text-xs font-mono p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="submit"
                        disabled={isLoading || !manualToken.trim()}
                        className="w-full py-2 px-3 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:pointer-events-none rounded-lg transition-colors"
                      >
                        {isLoading ? 'Verifying...' : 'Sign In with Token'}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </>
          )}

          {/* Zero-File-Bucket Architecture Guarantee */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>Zero-File-Bucket Architecture</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Your uploaded syllabus is processed in-memory to extract structured academic data. Original PDF, DOCX, and TXT files are not stored in a cloud file bucket or permanent disk archive.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-100 dark:border-slate-800 flex justify-end">
          <button
            onClick={handleClose}
            className="py-1.5 px-4 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-lg transition-colors"
          >
            {isAuthenticated ? 'Done' : 'Cancel'}
          </button>
        </div>
      </div>
    </div>
  );
};
