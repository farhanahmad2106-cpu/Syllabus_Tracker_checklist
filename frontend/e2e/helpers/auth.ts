import crypto from 'node:crypto';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const BACKEND_BASE = 'http://127.0.0.1:8000';
export const BACKEND_API = `${BACKEND_BASE}/api`;
export const E2E_GOOGLE_MOCK_SECRET = 'e2e_google_mock_provider_secret_key_32b';
export const E2E_GOOGLE_AUDIENCE = 'e2e-google-client-id.apps.googleusercontent.com';
export const AUTH_STORAGE_KEY = 'syllabus_tracker_auth_v1';

export interface TestIdentity {
  sub: string;
  email: string;
  name: string;
  picture?: string;
  email_verified?: boolean;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

/**
 * Create a cryptographically signed HS256 mock Google ID token consumed by the
 * isolated E2E test boundary (`scripts/run_e2e_backend.py`).
 * The backend still creates and signs its own real HS256 session JWT via `create_session_jwt`.
 */
export function signMockGoogleIdToken(
  identity: TestIdentity,
  options?: { expiresInSeconds?: number; secret?: string; audience?: string; issuer?: string }
): string {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + (options?.expiresInSeconds ?? 3600);
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    iss: options?.issuer ?? 'https://accounts.google.com',
    aud: options?.audience ?? E2E_GOOGLE_AUDIENCE,
    sub: identity.sub,
    email: identity.email,
    email_verified: identity.email_verified ?? true,
    name: identity.name,
    picture: identity.picture ?? null,
    iat: now,
    exp,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const sig = crypto
    .createHmac('sha256', options?.secret ?? E2E_GOOGLE_MOCK_SECRET)
    .update(signingInput)
    .digest();

  return `${signingInput}.${base64UrlEncode(sig)}`;
}

/**
 * Forge or sign an application-shaped JWT with arbitrary secret/claims to verify
 * real backend HS256 signature and expiration rejection.
 */
export function signArbitraryJwt(
  payload: Record<string, unknown>,
  secret: string
): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const sig = crypto.createHmac('sha256', secret).update(signingInput).digest();
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

export function decodeJwtUnverified(token: string): {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
} {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error(`Invalid JWT structure (${parts.length} parts)`);
  }
  const decodePart = (segment: string) => {
    const padded = segment + '='.repeat((4 - (segment.length % 4)) % 4);
    return JSON.parse(Buffer.from(padded.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  };
  return {
    header: decodePart(parts[0]),
    payload: decodePart(parts[1]),
  };
}

export async function signInViaModal(
  page: Page,
  identity: TestIdentity
): Promise<{ accessToken: string; userId: string }> {
  const googleToken = signMockGoogleIdToken(identity);

  await page.getByTestId('user-auth-btn').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  const tokenTextarea = dialog.getByPlaceholder(/Paste raw Google ID-token/i);
  if (!(await tokenTextarea.isVisible())) {
    await dialog.getByRole('button', { name: /Manual Google ID-Token Sign-In/i }).click();
  }
  await tokenTextarea.fill(googleToken);

  const authResponsePromise = page.waitForResponse(
    (resp) => resp.url().includes('/api/auth/google') && resp.request().method() === 'POST'
  );
  await dialog.getByRole('button', { name: /Sign In with Token/i }).click();
  const authResponse = await authResponsePromise;
  expect(authResponse.status()).toBe(200);

  const authBody = await authResponse.json();
  expect(typeof authBody.access_token).toBe('string');

  const parsed = decodeJwtUnverified(authBody.access_token);
  expect(parsed.header.alg).toBe('HS256');
  expect(parsed.payload.iss).toBe('syllabus-tracker');
  expect(parsed.payload.aud).toBe('syllabus-tracker-api');
  expect(parsed.payload.email).toBe(identity.email.toLowerCase());

  await expect(dialog).toBeHidden();

  const storedRaw = await page.evaluate(
    (key) => localStorage.getItem(key),
    AUTH_STORAGE_KEY
  );
  expect(storedRaw).toBeTruthy();
  const stored = JSON.parse(storedRaw!);
  expect(stored.access_token).toBe(authBody.access_token);

  return {
    accessToken: authBody.access_token as string,
    userId: authBody.user.id as string,
  };
}

export async function signOutViaModal(page: Page): Promise<void> {
  await page.getByTestId('user-auth-btn').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.getByTestId('logout-btn').click();
  await expect(dialog).toBeHidden();

  const storedAfterLogout = await page.evaluate(
    (key) => localStorage.getItem(key),
    AUTH_STORAGE_KEY
  );
  expect(storedAfterLogout).toBeNull();
}

export async function authenticateViaApi(
  request: APIRequestContext,
  identity: TestIdentity
): Promise<{ accessToken: string; userId: string }> {
  const googleToken = signMockGoogleIdToken(identity);
  const res = await request.post(`${BACKEND_API}/auth/google`, {
    data: { id_token: googleToken },
  });
  expect(res.status()).toBe(200);
  const data = await res.json();
  return {
    accessToken: data.access_token as string,
    userId: data.user.id as string,
  };
}
