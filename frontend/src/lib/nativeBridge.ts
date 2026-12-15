/**
 * Native bridge integrating Capacitor platform capabilities (Status Bar, App lifecycle,
 * Hardware Back Button, Native Share Sheet, Filesystem Export & Ingestion) with the React application.
 *
 * Provides safe fallbacks when running on Web or PWA so that browser functionality
 * remains completely unhindered.
 */

import { Capacitor, type PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { App as CapApp, type URLOpenListenerEvent } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

// --- Supported MIME Types and Extensions ---

export const SUPPORTED_EXTENSIONS = ['.pdf', '.docx', '.doc', '.txt'] as const;

export const SUPPORTED_MIME_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  txt: 'text/plain',
};

const WINDOWS_RESERVED_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
]);

// Custom Native Plugin Interface for Android Incoming Share
interface IncomingSharePlugin {
  getPendingDocument(): Promise<{
    hasDocument: boolean;
    name?: string;
    mimeType?: string;
    data?: string; // Base64
    url?: string;
  }>;
  clearPendingDocument(): Promise<{ cleared: boolean }>;
  addListener(
    eventName: 'incomingDocumentReceived',
    listenerFunc: (doc: { name: string; mimeType: string; data?: string; url?: string }) => void
  ): Promise<PluginListenerHandle>;
}

const IncomingShare = registerPlugin<IncomingSharePlugin>('IncomingShare');

/**
 * Returns true if running within a native wrapper (Android or iOS), false on Web / PWA.
 */
export function isNativePlatform(): boolean {
  try {
    return typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Returns the active platform identifier: 'android', 'ios', or 'web'.
 */
export function getNativePlatform(): 'android' | 'ios' | 'web' {
  try {
    if (typeof Capacitor !== 'undefined') {
      const platform = Capacitor.getPlatform();
      if (platform === 'android' || platform === 'ios') {
        return platform;
      }
    }
  } catch {
    // fallback to web
  }
  return 'web';
}

/**
 * Synchronizes the native status bar text and background colors with the active theme.
 */
export async function syncNativeStatusBar(resolvedTheme: 'dark' | 'light'): Promise<void> {
  if (!isNativePlatform()) {
    return;
  }

  try {
    const isDark = resolvedTheme === 'dark';
    const contentStyle = isDark ? Style.Light : Style.Dark;
    const backgroundColor = isDark ? '#09090B' : '#FAFAFA';

    await StatusBar.setStyle({ style: contentStyle });

    if (getNativePlatform() === 'android') {
      await StatusBar.setBackgroundColor({ color: backgroundColor });
    }
  } catch (error) {
    console.warn('[SyllabusTracker:NativeBridge] Failed to synchronize status bar:', error);
  }
}

/**
 * Registers an Android hardware back-button listener.
 */
export function registerNativeBackButton(onInterceptBack: () => boolean): () => void {
  if (!isNativePlatform() || getNativePlatform() !== 'android') {
    return () => {};
  }

  let handle: PluginListenerHandle | null = null;
  let isCleanedUp = false;

  CapApp.addListener('backButton', ({ canGoBack }) => {
    try {
      const intercepted = onInterceptBack();
      if (intercepted) {
        return;
      }

      if (canGoBack) {
        window.history.back();
      } else {
        CapApp.exitApp();
      }
    } catch (err) {
      console.error('[SyllabusTracker:NativeBridge] Error in backButton handler:', err);
    }
  })
    .then((listenerHandle) => {
      if (isCleanedUp) {
        listenerHandle.remove().catch(() => {});
      } else {
        handle = listenerHandle;
      }
    })
    .catch((err) => {
      console.warn('[SyllabusTracker:NativeBridge] Could not add backButton listener:', err);
    });

  return () => {
    isCleanedUp = true;
    if (handle) {
      handle.remove().catch(() => {});
      handle = null;
    }
  };
}

// ============================================================================
// Phase 13 Cycle C: Filename Sanitization & Memory-Conscious Base64 Conversion
// ============================================================================

/**
 * Sanitizes raw titles for cross-platform filesystem export and sharing.
 * Strips directory traversal (`..`), path separators (`/`, `\`), control characters,
 * Windows reserved names, and dangerous punctuation while preserving readable Unicode.
 */
export function sanitizeExportFilename(rawTitle: string, extension: string): string {
  const normExt = extension.trim().toLowerCase().replace(/^\.+/, '');
  const fallbackExt = normExt || 'bin';

  if (!rawTitle || typeof rawTitle !== 'string') {
    return `syllabus-export.${fallbackExt}`;
  }

  // Remove path separators and directory traversal sequences
  let cleaned = rawTitle
    .replace(/(?:\.\.[/\\]+)+/g, '_')
    .replace(/[/\\]+/g, '_')
    .replace(/\.\.+/g, '');

  // Strip control characters (ASCII 0-31 and 127)
  cleaned = cleaned.replace(/[\x00-\x1F\x7F]/g, '');

  // Strip Windows drive colon and replace unsafe punctuation
  cleaned = cleaned.replace(/:/g, '');
  cleaned = cleaned.replace(/[<>"|?*]/g, '_');

  // Collapse consecutive whitespaces and trim
  cleaned = cleaned.replace(/\s+/g, ' ').trim();

  // If title already ends with the extension, strip it before appending
  const extSuffixRegex = new RegExp(`\\.${normExt}$`, 'i');
  cleaned = cleaned.replace(extSuffixRegex, '').trim();

  // Strip leading dots to prevent hidden files
  cleaned = cleaned.replace(/^\.+/, '');

  // Check for Windows reserved names (CON, PRN, AUX, NUL, COM1-9, LPT1-9)
  const baseUpper = cleaned.toUpperCase().split('.')[0];
  if (WINDOWS_RESERVED_NAMES.has(baseUpper)) {
    cleaned = `${cleaned}_file`;
  }

  // Enforce reasonable length constraint on title portion (max 100 characters)
  if (cleaned.length > 100) {
    cleaned = cleaned.substring(0, 100).trim();
  }

  if (!cleaned || cleaned === '_') {
    cleaned = 'syllabus-export';
  }

  return `${cleaned}.${fallbackExt}`;
}

/**
 * Memory-conscious conversion of string or Blob to Base64 without call-stack overflows.
 * Uses 8KB chunking over binary byte buffers.
 */
export async function contentToBase64(content: string | Blob): Promise<string> {
  const CHUNK_SIZE = 8192;

  if (typeof content === 'string') {
    const encoder = new TextEncoder();
    const bytes = encoder.encode(content);
    let binary = '';
    for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
      const chunk = bytes.subarray(i, i + CHUNK_SIZE);
      binary += String.fromCharCode.apply(null, chunk as unknown as number[]);
    }
    return btoa(binary);
  }

  if (content instanceof Blob) {
    const buffer = await content.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
      const chunk = bytes.subarray(i, i + CHUNK_SIZE);
      binary += String.fromCharCode.apply(null, chunk as unknown as number[]);
    }
    return btoa(binary);
  }

  throw new Error('Unsupported content type for Base64 conversion.');
}

/**
 * Converts a Base64 string to a standard browser Blob.
 */
export function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

// ============================================================================
// Phase 13 Cycle C: Temporary Export Cache Management
// ============================================================================

const EXPORT_PREFIX = 'syllabus_export_';
const MAX_STALE_CACHE_MS = 60 * 60 * 1000; // 1 hour

/**
 * Clean up stale export files owned by this application inside Directory.Cache.
 * Only targets files matching `syllabus_export_*` that exceed the age threshold.
 */
export async function cleanupStaleExportCache(): Promise<void> {
  if (!isNativePlatform()) return;

  try {
    const listResult = await Filesystem.readdir({
      path: '',
      directory: Directory.Cache,
    });

    const now = Date.now();
    for (const file of listResult.files) {
      const fileName = typeof file === 'string' ? file : file.name;
      if (fileName && fileName.startsWith(EXPORT_PREFIX)) {
        // Attempt to parse timestamp from filename: syllabus_export_<timestamp>_<name>
        const parts = fileName.split('_');
        const fileTs = parts.length >= 3 ? parseInt(parts[2], 10) : NaN;
        const isStale = !isNaN(fileTs) && now - fileTs > MAX_STALE_CACHE_MS;

        if (isStale) {
          await Filesystem.deleteFile({
            path: fileName,
            directory: Directory.Cache,
          }).catch(() => {});
        }
      }
    }
  } catch {
    // Non-fatal cache inspection failure; preserve app stability
  }
}

// ============================================================================
// Phase 13 Cycle C: Outgoing File Export & Sharing API
// ============================================================================

export interface ExportAndShareOptions {
  filename: string;
  mimeType: string;
  content: string | Blob;
  dialogTitle?: string;
}

/**
 * Exports and shares a syllabus document.
 * - On Native (Android/iOS): Writes to `Directory.Cache`, retrieves file URI, and presents native Share sheet.
 * - On Web/PWA: Creates Object URL and triggers browser anchor download.
 */
export async function exportAndShareFile(
  options: ExportAndShareOptions
): Promise<'shared' | 'downloaded'> {
  const { filename, mimeType, content, dialogTitle } = options;

  // Extract extension
  const extParts = filename.split('.');
  const ext = extParts.length > 1 ? extParts.pop() || 'bin' : 'bin';
  const safeFilename = sanitizeExportFilename(filename, ext);

  if (isNativePlatform()) {
    try {
      const base64Data = await contentToBase64(content);
      const now = Date.now();
      const cacheFilename = `${EXPORT_PREFIX}${now}_${safeFilename}`;

      await Filesystem.writeFile({
        path: cacheFilename,
        data: base64Data,
        directory: Directory.Cache,
      });

      const fileUri = await Filesystem.getUri({
        path: cacheFilename,
        directory: Directory.Cache,
      });

      await Share.share({
        title: dialogTitle || 'Share Syllabus',
        files: [fileUri.uri],
        dialogTitle: dialogTitle || 'Share Syllabus',
      });

      // Asynchronously trigger cleanup of older stale exports
      cleanupStaleExportCache().catch(() => {});

      return 'shared';
    } catch (err: unknown) {
      const errMessage = err instanceof Error ? err.message : String(err);
      // If user dismissed share sheet, consider as resolved without throwing error
      if (errMessage.toLowerCase().includes('canceled') || errMessage.toLowerCase().includes('cancelled') || errMessage.toLowerCase().includes('dismissed')) {
        return 'shared';
      }
      throw new Error(`Native share failed: ${errMessage}`);
    }
  }

  // --- Browser & PWA Download Fallback ---
  try {
    let blob: Blob;
    if (content instanceof Blob) {
      blob = content;
    } else {
      blob = new Blob([content], { type: mimeType });
    }

    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = safeFilename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();

    setTimeout(() => {
      document.body.removeChild(anchor);
      URL.revokeObjectURL(objectUrl);
    }, 1500);

    return 'downloaded';
  } catch (err: unknown) {
    const errMessage = err instanceof Error ? err.message : String(err);
    throw new Error(`Browser download failed: ${errMessage}`);
  }
}

/**
 * Alias for `exportAndShareFile` supporting unified browser download and native Capacitor share flows.
 */
export const downloadOrShareFile = exportAndShareFile;

/**
 * Shares a text summary or academic link across native and browser sharing platforms.
 */
export async function shareSummary(options: {
  title: string;
  text: string;
  url?: string;
  dialogTitle?: string;
}): Promise<'shared' | 'copied'> {
  const { title, text, url, dialogTitle } = options;

  if (isNativePlatform()) {
    try {
      await Share.share({
        title,
        text,
        url,
        dialogTitle: dialogTitle || title,
      });
      return 'shared';
    } catch (err) {
      console.warn('[SyllabusTracker:NativeBridge] Native text share canceled or failed:', err);
      return 'shared';
    }
  }

  // Web Share API
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title,
        text,
        url,
      });
      return 'shared';
    } catch {
      // Fall through to clipboard copy
    }
  }

  // Clipboard Fallback
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    const fullText = url ? `${title}\n\n${text}\n\n${url}` : `${title}\n\n${text}`;
    await navigator.clipboard.writeText(fullText);
    return 'copied';
  }

  return 'copied';
}

// ============================================================================
// Phase 13 Cycle C: Incoming Document & Share Listener Registration
// ============================================================================

/**
 * Consumes any pending document or URL deposited by the PWA Web Share Target Service Worker.
 */
export async function consumePwaShareTarget(): Promise<{ file?: File; url?: string } | null> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return null;
  }

  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open('syllabus_pwa_share_db', 1);
      req.onupgradeneeded = (e) => {
        const db = (e.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains('shared_items')) {
          db.createObjectStore('shared_items', { keyPath: 'id', autoIncrement: true });
        }
      };

      req.onsuccess = (e) => {
        const db = (e.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains('shared_items')) {
          db.close();
          resolve(null);
          return;
        }

        const tx = db.transaction('shared_items', 'readwrite');
        const store = tx.objectStore('shared_items');
        const getAllReq = store.getAll();

        getAllReq.onsuccess = () => {
          const items = getAllReq.result;
          if (!items || items.length === 0) {
            db.close();
            resolve(null);
            return;
          }

          // Consume the first pending item and clear the store
          const item = items[0];
          store.clear();
          db.close();

          if (item.file) {
            resolve({ file: item.file });
          } else if (item.url) {
            resolve({ url: item.url });
          } else {
            resolve(null);
          }
        };

        getAllReq.onerror = () => {
          db.close();
          resolve(null);
        };
      };

      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Registers listeners for incoming documents shared or opened via:
 * 1. Android Intent Filter (ACTION_SEND / ACTION_VIEW via IncomingSharePlugin)
 * 2. iOS document-opening lifecycle (appUrlOpen)
 * 3. PWA Web Share Target (POST /share-target)
 *
 * @param onFileReceived Callback receiving the constructed standard Web File.
 * @param onUrlReceived Optional callback receiving incoming shared URLs.
 * @returns Cleanup function removing all registered native and window listeners.
 */
export function registerIncomingShareListener(
  onFileReceived: (file: File) => void,
  onUrlReceived?: (url: string) => void
): () => void {
  const handledFingerprints = new Set<string>();
  let isCleanedUp = false;
  let appUrlHandle: PluginListenerHandle | null = null;
  let incomingShareHandle: PluginListenerHandle | null = null;

  const handleIncomingFile = (file: File) => {
    if (isCleanedUp) return;
    const fp = `${file.name}_${file.size}_${file.lastModified}`;
    if (handledFingerprints.has(fp)) return;
    handledFingerprints.add(fp);

    // Filter by supported extensions
    const ext = '.' + file.name.split('.').pop()?.toLowerCase();
    const isSupported = (SUPPORTED_EXTENSIONS as readonly string[]).includes(ext);
    if (!isSupported) {
      console.warn(`[SyllabusTracker:NativeBridge] Rejected unsupported incoming file: ${file.name}`);
      return;
    }

    onFileReceived(file);
  };

  const handleIncomingUrl = (url: string) => {
    if (isCleanedUp || !onUrlReceived) return;
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        onUrlReceived(url);
      }
    } catch {
      // Ignore invalid URL strings
    }
  };

  // 1. Android Native Incoming Share Plugin
  if (isNativePlatform() && getNativePlatform() === 'android') {
    // Check cold-start pending document
    IncomingShare.getPendingDocument()
      .then((res) => {
        if (!isCleanedUp && res.hasDocument && res.name) {
          if (res.data) {
            const blob = base64ToBlob(res.data, res.mimeType || 'application/pdf');
            const file = new File([blob], res.name, {
              type: res.mimeType || 'application/pdf',
              lastModified: Date.now(),
            });
            handleIncomingFile(file);
          } else if (res.url) {
            handleIncomingUrl(res.url);
          }
          IncomingShare.clearPendingDocument().catch(() => {});
        }
      })
      .catch((err) => {
        console.warn('[SyllabusTracker:NativeBridge] IncomingShare cold-start check:', err);
      });

    // Listen for warm-start incoming events
    IncomingShare.addListener('incomingDocumentReceived', (doc) => {
      if (isCleanedUp) return;
      if (doc.data && doc.name) {
        const blob = base64ToBlob(doc.data, doc.mimeType || 'application/pdf');
        const file = new File([blob], doc.name, {
          type: doc.mimeType || 'application/pdf',
          lastModified: Date.now(),
        });
        handleIncomingFile(file);
      } else if (doc.url) {
        handleIncomingUrl(doc.url);
      }
    })
      .then((handle) => {
        if (isCleanedUp) {
          handle.remove().catch(() => {});
        } else {
          incomingShareHandle = handle;
        }
      })
      .catch(() => {});
  }

  // 2. iOS & General App URL Open (Files app, deep links, security-scoped document URLs)
  if (isNativePlatform()) {
    CapApp.addListener('appUrlOpen', async (event: URLOpenListenerEvent) => {
      if (isCleanedUp) return;
      const url = event.url;
      if (!url) return;

      if (url.startsWith('http://') || url.startsWith('https://')) {
        handleIncomingUrl(url);
        return;
      }

      // Handle file:// and content:// URLs
      if (url.startsWith('file://') || url.startsWith('content://')) {
        try {
          const rawFilename = decodeURIComponent(url.split('/').pop() || 'imported_syllabus.pdf');
          const extParts = rawFilename.split('.');
          const ext = extParts.length > 1 ? extParts.pop() || 'pdf' : 'pdf';
          const safeName = sanitizeExportFilename(rawFilename, ext);

          const readResult = await Filesystem.readFile({ path: url });
          const base64Data = typeof readResult.data === 'string' ? readResult.data : '';
          if (base64Data) {
            const mime = SUPPORTED_MIME_TYPES[ext.toLowerCase()] || 'application/octet-stream';
            const blob = base64ToBlob(base64Data, mime);
            const file = new File([blob], safeName, {
              type: mime,
              lastModified: Date.now(),
            });
            handleIncomingFile(file);
          }
        } catch (err) {
          console.warn('[SyllabusTracker:NativeBridge] Failed to read appUrlOpen file:', err);
        }
      }
    })
      .then((handle) => {
        if (isCleanedUp) {
          handle.remove().catch(() => {});
        } else {
          appUrlHandle = handle;
        }
      })
      .catch(() => {});
  }

  // 3. Web & PWA Custom Window Event Listener (for synthetic or mocked testing)
  const windowDocHandler = (e: Event) => {
    const customEvent = e as CustomEvent<{ file?: File; url?: string }>;
    if (customEvent.detail?.file) {
      handleIncomingFile(customEvent.detail.file);
    } else if (customEvent.detail?.url) {
      handleIncomingUrl(customEvent.detail.url);
    }
  };
  window.addEventListener('syllabus:incomingDocument', windowDocHandler);

  // 4. PWA Web Share Target IndexedDB check
  consumePwaShareTarget()
    .then((result) => {
      if (!isCleanedUp && result) {
        if (result.file) {
          handleIncomingFile(result.file);
        } else if (result.url) {
          handleIncomingUrl(result.url);
        }
      }
    })
    .catch(() => {});

  // Cleanup function
  return () => {
    isCleanedUp = true;
    window.removeEventListener('syllabus:incomingDocument', windowDocHandler);
    if (appUrlHandle) {
      appUrlHandle.remove().catch(() => {});
      appUrlHandle = null;
    }
    if (incomingShareHandle) {
      incomingShareHandle.remove().catch(() => {});
      incomingShareHandle = null;
    }
  };
}

// ============================================================================
// Phase 21 Cycle A: Native Android Google Sign-In Bridge
// ============================================================================

export type NativeGoogleAuthErrorCode =
  | 'CANCELLED'
  | 'NO_ACCOUNT'
  | 'PLAY_SERVICES_UNAVAILABLE'
  | 'NETWORK_ERROR'
  | 'MISSING_CLIENT_ID'
  | 'OAUTH_CONFIG_ERROR'
  | 'TIMEOUT'
  | 'INIT_FAILED'
  | 'MISSING_ID_TOKEN'
  | 'UNSUPPORTED_PLATFORM'
  | 'SIGN_IN_FAILED';

export const NATIVE_GOOGLE_INIT_TIMEOUT_MS = 10_000;
export const NATIVE_GOOGLE_LOGIN_TIMEOUT_MS = 25_000;

export type GoogleClientIdResolution =
  | { ok: true; clientId: string }
  | { ok: false; code: 'OAUTH_CONFIG_ERROR'; message: string };

const GOOGLE_WEB_CLIENT_ID_PATTERN = /^[a-zA-Z0-9._-]+\.apps\.googleusercontent\.com$/;

/**
 * Resolves and validates the Google Web OAuth Client ID for native Android Sign-In.
 * Trims whitespace and requires a valid `.apps.googleusercontent.com` client ID.
 * Never exposes the raw client ID in error messages.
 */
export function resolveGoogleClientId(overrideClientId?: string): GoogleClientIdResolution {
  const raw =
    overrideClientId !== undefined
      ? overrideClientId
      : typeof import.meta !== 'undefined' && typeof import.meta.env?.VITE_GOOGLE_CLIENT_ID === 'string'
        ? import.meta.env.VITE_GOOGLE_CLIENT_ID
        : '';

  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) {
    return {
      ok: false,
      code: 'OAUTH_CONFIG_ERROR',
      message:
        'Google Sign-In is not configured in this Android build (missing Web OAuth Client ID).',
    };
  }

  if (!GOOGLE_WEB_CLIENT_ID_PATTERN.test(trimmed)) {
    return {
      ok: false,
      code: 'OAUTH_CONFIG_ERROR',
      message:
        'Google Sign-In is misconfigured in this Android build (invalid Web OAuth Client ID).',
    };
  }

  return { ok: true, clientId: trimmed };
}

/**
 * Races an async operation against a deterministic deadline.
 * Clears the timer in `finally` and suppresses unhandled rejections from late-settling promises.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  errorCode: string,
  errorMessage: string
): Promise<T> {
  let timerId: ReturnType<typeof setTimeout> | undefined;

  // Prevent unhandled rejection if the underlying native promise rejects after timeout
  promise.catch(() => {});

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timerId = setTimeout(() => {
      reject(new NativeGoogleAuthError(errorCode as NativeGoogleAuthErrorCode, errorMessage));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

/**
 * Normalized error for native Android Google authentication operations.
 * Never exposes raw native stack traces or credential tokens.
 */
export class NativeGoogleAuthError extends Error {
  readonly code: NativeGoogleAuthErrorCode;
  readonly isCancellation: boolean;

  constructor(code: NativeGoogleAuthErrorCode, message: string) {
    super(message);
    this.name = 'NativeGoogleAuthError';
    this.code = code;
    this.isCancellation = code === 'CANCELLED';
  }
}

/**
 * Returns true strictly when running inside a native Android Capacitor shell.
 */
export function isNativeAndroid(): boolean {
  return isNativePlatform() && getNativePlatform() === 'android';
}

/**
 * Returns true when native Google Sign-In is supported on the active runtime.
 * Scoped strictly to Android Capacitor; Web/PWA uses GIS and iOS preserves existing behavior.
 */
export function isNativeGoogleAuthSupported(): boolean {
  return isNativeAndroid();
}

let initializedGoogleClientId: string | null = null;
let googleInitPromise: Promise<void> | null = null;
let nativeLoginInFlightPromise: Promise<unknown> | null = null;

/**
 * Reset cached native Google auth initialization state (used by unit tests).
 */
export function resetNativeGoogleAuthState(): void {
  initializedGoogleClientId = null;
  googleInitPromise = null;
  nativeLoginInFlightPromise = null;
}

async function loadSocialLoginPlugin() {
  const mod = await import('@capgo/capacitor-social-login');
  return mod.SocialLogin;
}

function extractErrorText(err: unknown): string {
  if (err instanceof Error) {
    return err.message || err.name;
  }
  if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    const parts = [obj.message, obj.errorMessage, obj.code].filter(
      (v) => typeof v === 'string' || typeof v === 'number'
    );
    if (parts.length > 0) {
      return parts.join(' ');
    }
  }
  return typeof err === 'string' ? err : 'Unknown native authentication error';
}

function normalizeNativeGoogleAuthError(
  err: unknown,
  phase: 'init' | 'signin' = 'signin'
): NativeGoogleAuthError {
  if (err instanceof NativeGoogleAuthError) {
    return err;
  }

  const rawText = extractErrorText(err);
  const lower = rawText.toLowerCase();

  let normalized: NativeGoogleAuthError;

  if (
    lower.includes('cancel') ||
    lower.includes('dismissed') ||
    lower.includes('user_cancelled')
  ) {
    normalized = new NativeGoogleAuthError('CANCELLED', 'Google Sign-In was cancelled.');
  } else if (
    lower.includes('client id is not set') ||
    lower.includes('clientid is null') ||
    lower.includes('missing_client_id')
  ) {
    normalized = new NativeGoogleAuthError(
      'MISSING_CLIENT_ID',
      'Google Sign-In is not configured for this build (missing Web OAuth Client ID).'
    );
  } else if (
    lower.includes('developer_error') ||
    lower.includes('apiexception: 10') ||
    lower.includes('status code: 10') ||
    lower.includes('[10]') ||
    lower.includes('caller not whitelisted') ||
    lower.includes('sha-1') ||
    lower.includes('reauth failed') ||
    /\b10:\s/.test(lower) ||
    /\b16:\s/.test(lower)
  ) {
    normalized = new NativeGoogleAuthError(
      'OAUTH_CONFIG_ERROR',
      'Google Sign-In configuration mismatch. Verify the Android package name, SHA-1 fingerprint, and Web OAuth Client ID.'
    );
  } else if (
    lower.includes('nocredentialexception') ||
    lower.includes('no credentials available') ||
    lower.includes('no account') ||
    lower.includes('cannot find a matching credential')
  ) {
    normalized = new NativeGoogleAuthError(
      'NO_ACCOUNT',
      'No Google account was found on this device. Add a Google account in Android Settings and try again.'
    );
  } else if (
    lower.includes('play services') ||
    lower.includes('service_missing') ||
    lower.includes('service_version_update_required') ||
    lower.includes('service_disabled') ||
    lower.includes('api_unavailable') ||
    lower.includes('getcredentialunsupportedexception') ||
    lower.includes('device is too old')
  ) {
    normalized = new NativeGoogleAuthError(
      'PLAY_SERVICES_UNAVAILABLE',
      'Google Play Services is unavailable or needs an update to sign in with Google.'
    );
  } else if (
    lower.includes('network') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('unable to resolve host') ||
    lower.includes('failed to connect') ||
    lower.includes('offline')
  ) {
    normalized = new NativeGoogleAuthError(
      'NETWORK_ERROR',
      'Network error while contacting Google Sign-In. Check your internet connection and try again.'
    );
  } else if (phase === 'init') {
    normalized = new NativeGoogleAuthError(
      'INIT_FAILED',
      'Unable to initialize native Google Sign-In on this device.'
    );
  } else {
    normalized = new NativeGoogleAuthError(
      'SIGN_IN_FAILED',
      'Unable to complete Google Sign-In. Please try again.'
    );
  }

  console.warn(`[SyllabusTracker:NativeBridge] Native Google auth (${normalized.code})`);
  return normalized;
}

/**
 * Lazily and idempotently initializes native Google Sign-In on Android.
 * Safe no-op on Web/PWA and non-Android platforms.
 */
export async function initializeNativeGoogleAuth(clientId?: string): Promise<void> {
  if (!isNativeGoogleAuthSupported()) {
    return;
  }

  const resolved = resolveGoogleClientId(clientId);
  if (!resolved.ok) {
    throw new NativeGoogleAuthError(resolved.code, resolved.message);
  }
  const trimmedClientId = resolved.clientId;

  if (initializedGoogleClientId === trimmedClientId) {
    return;
  }

  if (googleInitPromise) {
    return googleInitPromise;
  }

  googleInitPromise = (async () => {
    try {
      const SocialLogin = await loadSocialLoginPlugin();
      await withTimeout(
        SocialLogin.initialize({
          google: {
            webClientId: trimmedClientId,
            mode: 'online',
          },
        }),
        NATIVE_GOOGLE_INIT_TIMEOUT_MS,
        'TIMEOUT',
        'Google Sign-In initialization timed out. Check Google Play Services and try again.'
      );
      initializedGoogleClientId = trimmedClientId;
    } catch (err) {
      initializedGoogleClientId = null;
      throw normalizeNativeGoogleAuthError(err, 'init');
    } finally {
      googleInitPromise = null;
    }
  })();

  return googleInitPromise;
}

/**
 * Triggers the native Android Google Account Picker and returns a Google-signed OIDC ID token.
 * Uses the Web Application OAuth Client ID as `webClientId` (`serverClientId`) so the
 * backend `POST /api/auth/google` verifier validates the expected Web OAuth audience.
 */
export async function signInWithNativeGoogle(clientId?: string): Promise<string> {
  if (!isNativeGoogleAuthSupported()) {
    throw new NativeGoogleAuthError(
      'UNSUPPORTED_PLATFORM',
      'Native Google Sign-In is only supported on Android.'
    );
  }

  const resolved = resolveGoogleClientId(clientId);
  if (!resolved.ok) {
    throw new NativeGoogleAuthError(resolved.code, resolved.message);
  }
  const trimmedClientId = resolved.clientId;

  await initializeNativeGoogleAuth(trimmedClientId);

  try {
    const SocialLogin = await loadSocialLoginPlugin();

    // Single-flight guard: reuse an already-pending native login promise so repeated taps
    // after a JS timeout do not spawn overlapping Credential Manager dialogs.
    if (!nativeLoginInFlightPromise) {
      nativeLoginInFlightPromise = SocialLogin.login({
        provider: 'google',
        options: {
          style: 'standard',
        },
      }).finally(() => {
        nativeLoginInFlightPromise = null;
      });
    }

    const response = (await withTimeout(
      nativeLoginInFlightPromise,
      NATIVE_GOOGLE_LOGIN_TIMEOUT_MS,
      'TIMEOUT',
      'Google Sign-In timed out waiting for Android Credential Manager. Ensure Google Play Services is enabled and a Google account is signed in on this device, then try again.'
    )) as Awaited<ReturnType<typeof SocialLogin.login>>;

    const result = response?.result;
    const idToken =
      result && 'idToken' in result && typeof result.idToken === 'string'
        ? result.idToken.trim()
        : '';

    if (!idToken) {
      throw new NativeGoogleAuthError(
        'MISSING_ID_TOKEN',
        'Google Sign-In did not return an ID token. Please try again.'
      );
    }

    return idToken;
  } catch (err) {
    throw normalizeNativeGoogleAuthError(err, 'signin');
  }
}

/**
 * Signs out of the native Google session on Android so subsequent logins present the
 * account picker cleanly. Safe no-op on Web/PWA and resilient to uninitialized/signed-out states.
 */
export async function signOutNativeGoogle(clientId?: string): Promise<void> {
  if (!isNativeGoogleAuthSupported()) {
    return;
  }

  try {
    const effectiveClientId =
      (typeof clientId === 'string' ? clientId.trim() : '') ||
      (typeof import.meta !== 'undefined' &&
      typeof import.meta.env?.VITE_GOOGLE_CLIENT_ID === 'string'
        ? import.meta.env.VITE_GOOGLE_CLIENT_ID.trim()
        : '');

    if (!initializedGoogleClientId) {
      if (!effectiveClientId) {
        return;
      }
      await initializeNativeGoogleAuth(effectiveClientId);
    }

    const SocialLogin = await loadSocialLoginPlugin();
    await SocialLogin.logout({ provider: 'google' });
  } catch (err) {
    console.warn(
      '[SyllabusTracker:NativeBridge] Non-fatal native Google sign-out error:',
      extractErrorText(err)
    );
  }
}
