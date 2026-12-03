import { expect, test } from '@playwright/test';
import {
  authenticateViaApi,
  BACKEND_API,
  signArbitraryJwt,
  signInViaModal,
  signMockGoogleIdToken,
  signOutViaModal,
  type TestIdentity,
} from './helpers/auth';
import {
  readOfflineOutbox,
  readSyncConflicts,
  waitForOutboxDrained,
} from './helpers/offline';
import {
  deleteAllSyllabiInScope,
  dismissMobileSidebarIfOpen,
  openSyllabusFromSidebar,
  uploadSyllabusThroughModal,
} from './helpers/syllabus';

const USER_A: TestIdentity = {
  sub: 'e2e_google_sub_alice',
  email: 'alice.e2e@example.com',
  name: 'Alice Scholar',
};

const USER_B: TestIdentity = {
  sub: 'e2e_google_sub_bob',
  email: 'bob.e2e@example.com',
  name: 'Bob Researcher',
};

test.describe('Phase 20: Authentication, Multi-Tenant Isolation & Offline Sync', () => {
  test.afterEach(async ({ request }) => {
    await deleteAllSyllabiInScope(request);
    const a = await authenticateViaApi(request, USER_A);
    await deleteAllSyllabiInScope(request, a.accessToken);
    const b = await authenticateViaApi(request, USER_B);
    await deleteAllSyllabiInScope(request, b.accessToken);
  });

  test('Authentication lifecycle: Guest -> real HS256 JWT -> claim legacy -> logout isolation -> reload restoration', async ({
    page,
    request,
  }) => {
    // 1. Upload & complete a topic as Guest
    await page.goto('/');
    const guestSyllabusId = await uploadSyllabusThroughModal(page, { enrollElectives: true });
    await dismissMobileSidebarIfOpen(page);

    const guestLeaf = page.getByRole('checkbox', {
      name: /Process States and Context Switching/i,
    });
    const toggleResp = page.waitForResponse((r) => r.url().includes('/toggle-leaf'));
    await guestLeaf.click();
    expect((await toggleResp).status()).toBe(200);
    await expect(guestLeaf).toBeChecked();

    await page.reload();
    await openSyllabusFromSidebar(page);
    await expect(
      page.getByRole('checkbox', { name: /Process States and Context Switching/i })
    ).toBeChecked();

    // 2. Cryptographic negative checks against real backend JWT validator
    const badSecretToken = signArbitraryJwt(
      {
        sub: 'usr_forged',
        email: 'forged@example.com',
        iss: 'syllabus-tracker',
        aud: 'syllabus-tracker-api',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      'wrong_signing_secret_key_forged_jwt'
    );
    const badRes = await request.get(`${BACKEND_API}/auth/me`, {
      headers: { Authorization: `Bearer ${badSecretToken}` },
    });
    expect(badRes.status()).toBe(401);

    const expiredGoogleToken = signMockGoogleIdToken(USER_A, { expiresInSeconds: -60 });
    const expiredGoogleRes = await request.post(`${BACKEND_API}/auth/google`, {
      data: { id_token: expiredGoogleToken },
    });
    expect(expiredGoogleRes.status()).toBe(401);

    // 3. Sign in through the real GoogleLoginModal UI (issues real HS256 backend JWT)
    const { accessToken, userId } = await signInViaModal(page, USER_A);

    const meRes = await request.get(`${BACKEND_API}/auth/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(meRes.status()).toBe(200);
    const meJson = await meRes.json();
    expect(meJson.id).toBe(userId);
    expect(meJson.unclaimed_syllabi_count).toBeGreaterThanOrEqual(1);

    // 4. Claim guest legacy syllabus via banner/modal & verify idempotency without duplication
    const claimBannerBtn = page.getByTestId('claim-legacy-banner-btn');
    await expect(claimBannerBtn).toBeVisible();
    await claimBannerBtn.click();

    const profileDialog = page.getByRole('dialog');
    await expect(profileDialog).toBeVisible();
    const claimPromise = page.waitForResponse(
      (resp) => resp.url().includes('/api/auth/claim-legacy') && resp.request().method() === 'POST'
    );
    await profileDialog.getByRole('button', { name: /Claim \d+ Syllabus Record/i }).click();
    const claimResp = await claimPromise;
    expect(claimResp.status()).toBe(200);
    const claimData = await claimResp.json();
    expect(claimData.claimed_count).toBe(1);

    // Duplicate claim API call must be safe and return 0 without duplicating syllabi
    const dupClaimRes = await request.post(`${BACKEND_API}/auth/claim-legacy`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(dupClaimRes.status()).toBe(200);
    expect((await dupClaimRes.json()).claimed_count).toBe(0);

    await profileDialog.getByRole('button', { name: 'Done' }).click();
    await expect(profileDialog).toBeHidden();

    // 5. Reload and verify /api/auth/me restores claimed syllabus + completed leaf
    await page.reload();
    await openSyllabusFromSidebar(page);
    await expect(page.getByText('CS-301 Operating Systems')).toBeVisible();
    await expect(
      page.getByRole('checkbox', { name: /Process States and Context Switching/i })
    ).toBeChecked();

    // Verify User A's syllabus list has exactly 1 record (no duplication)
    const listUserARes = await request.get(`${BACKEND_API}/syllabi`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const listUserA = await listUserARes.json();
    expect(listUserA).toHaveLength(1);
    expect(listUserA[0].id).toBe(guestSyllabusId);

    // 6. Logout and verify protected user syllabus is hidden from guest session & API
    await signOutViaModal(page);
    await dismissMobileSidebarIfOpen(page);
    await expect(page.getByText('CS-301 Operating Systems')).toBeHidden();

    const guestListAfterLogout = await request.get(`${BACKEND_API}/syllabi`);
    expect(guestListAfterLogout.status()).toBe(200);
    expect(await guestListAfterLogout.json()).toEqual([]);

    const unauthDirectGet = await request.get(`${BACKEND_API}/syllabus/${guestSyllabusId}`);
    expect(unauthDirectGet.status()).toBe(404);

    // 7. Re-login and verify syllabus and leaf completion restore intact
    await signInViaModal(page, USER_A);
    await openSyllabusFromSidebar(page);
    await expect(
      page.getByRole('checkbox', { name: /Process States and Context Switching/i })
    ).toBeChecked();
  });

  test('Cross-user tenant isolation prevents User B and guests from reading or mutating User A data', async ({
    page,
    request,
  }) => {
    // 1. User A signs in, uploads private syllabus, completes a leaf
    await page.goto('/');
    const { accessToken: tokenA } = await signInViaModal(page, USER_A);
    const sylA = await uploadSyllabusThroughModal(page, { enrollElectives: true });
    await dismissMobileSidebarIfOpen(page);

    const tA = page.waitForResponse((r) => r.url().includes('/toggle-leaf'));
    await page.getByRole('checkbox', { name: /Process States and Context Switching/i }).click();
    expect((await tA).status()).toBe(200);

    // 2. Direct API isolation assertions using User B's real JWT & unauthenticated requests
    const { accessToken: tokenB } = await authenticateViaApi(request, USER_B);

    const listB = await request.get(`${BACKEND_API}/syllabi`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(listB.status()).toBe(200);
    expect(await listB.json()).toEqual([]);

    expect(
      (
        await request.get(`${BACKEND_API}/syllabus/${sylA}`, {
          headers: { Authorization: `Bearer ${tokenB}` },
        })
      ).status()
    ).toBe(404);

    expect(
      (
        await request.patch(`${BACKEND_API}/syllabus/${sylA}/toggle-leaf`, {
          headers: { Authorization: `Bearer ${tokenB}` },
          data: { leaf_id: 'year_1_sem_1_subj_1_mod_1_topic_1', is_completed: false },
        })
      ).status()
    ).toBe(404);

    expect(
      (
        await request.delete(`${BACKEND_API}/syllabus/${sylA}`, {
          headers: { Authorization: `Bearer ${tokenB}` },
        })
      ).status()
    ).toBe(404);

    expect(
      (
        await request.get(`${BACKEND_API}/syllabus/${sylA}/report-card`, {
          headers: { Authorization: `Bearer ${tokenB}` },
        })
      ).status()
    ).toBe(404);

    // Unauthenticated API access to User A's private syllabus must also return 404
    expect((await request.get(`${BACKEND_API}/syllabus/${sylA}`)).status()).toBe(404);
    expect(
      (
        await request.patch(`${BACKEND_API}/syllabus/${sylA}/toggle-leaf`, {
          data: { leaf_id: 'year_1_sem_1_subj_1_mod_1_topic_1', is_completed: false },
        })
      ).status()
    ).toBe(404);

    // Verify User A's leaf completion was NOT modified
    const verifyARes = await request.get(`${BACKEND_API}/syllabus/${sylA}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(verifyARes.status()).toBe(200);
    const verifyAJson = await verifyARes.json();
    expect(verifyAJson.completed_leaf_ids).toContain('year_1_sem_1_subj_1_mod_1_topic_1');

    // 3. Log out User A and sign in User B in browser -> zero cached private data shown
    await signOutViaModal(page);
    await signInViaModal(page, USER_B);
    await dismissMobileSidebarIfOpen(page);
    await expect(page.getByText('CS-301 Operating Systems')).toBeHidden();
    await expect(page.getByText('Documents (0)')).toBeAttached();
  });

  test('Offline mutations queue in IndexedDB outbox, replay cleanly on reconnect, and persist across reload', async ({
    page,
    context,
    request,
  }) => {
    await page.goto('/');
    const { accessToken, userId } = await signInViaModal(page, USER_A);
    const sylId = await uploadSyllabusThroughModal(page, { enrollElectives: true });
    await dismissMobileSidebarIfOpen(page);

    // Confirm initial server state: 0 leaves completed
    const initialServer = await request.get(`${BACKEND_API}/syllabus/${sylId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect((await initialServer.json()).completed_leaf_ids).toEqual([]);

    // Track any toggle-leaf responses while offline to verify no false server success occurs
    const offlineServerResponses: number[] = [];
    page.on('response', (resp) => {
      if (resp.url().includes('/toggle-leaf')) {
        offlineServerResponses.push(resp.status());
      }
    });

    // Simulate real browser offline state without closing context
    await context.setOffline(true);
    await expect(page.getByTestId('offline-banner')).toBeVisible();

    const leaf1 = page.getByRole('checkbox', { name: /Process States and Context Switching/i });
    const leaf2 = page.getByRole('checkbox', {
      name: /CPU Scheduling Algorithms and Multilevel Feedback Queues/i,
    });
    await leaf1.click();
    await leaf2.click();

    // Optimistic UI updates immediately
    await expect(leaf1).toBeChecked();
    await expect(leaf2).toBeChecked();
    const overallProgress = page.getByText('Overall Curriculum Progress:').locator('../..');
    await expect(overallProgress).toContainText('2 of 8 items completed');
    await expect(overallProgress).toContainText('25.0%');

    // Verify IndexedDB offline_outbox contains both queued mutations scoped to userId
    await expect
      .poll(async () => (await readOfflineOutbox(page, userId)).length, {
        message: 'Expected two TOGGLE_LEAF mutations queued in IndexedDB outbox',
      })
      .toBe(2);
    expect(offlineServerResponses).toEqual([]);

    // Reconnect and wait for replay + outbox drain + backend persistence
    await context.setOffline(false);
    await waitForOutboxDrained(page, userId);

    await expect
      .poll(async () => {
        const res = await request.get(`${BACKEND_API}/syllabus/${sylId}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const json = await res.json();
        return (json.completed_leaf_ids as string[]).length;
      })
      .toBe(2);

    // Reload browser and verify persisted completions + no duplicate outbox replay
    await page.reload();
    await openSyllabusFromSidebar(page);
    await expect(
      page.getByRole('checkbox', { name: /Process States and Context Switching/i })
    ).toBeChecked();
    await expect(
      page.getByRole('checkbox', {
        name: /CPU Scheduling Algorithms and Multilevel Feedback Queues/i,
      })
    ).toBeChecked();
    expect(await readOfflineOutbox(page, userId)).toHaveLength(0);
  });

  test('Offline sync handles recoverable 503 retries and records 404 sync conflicts', async ({
    page,
    context,
    request,
  }) => {
    await page.goto('/');
    const { accessToken, userId } = await signInViaModal(page, USER_A);
    const sylId = await uploadSyllabusThroughModal(page, { enrollElectives: true });
    await dismissMobileSidebarIfOpen(page);

    // Part A: Recoverable 503 during replay -> sync_error banner -> manual Retry succeeds
    let inject503 = true;
    await page.route(`**/api/syllabus/${sylId}/toggle-leaf`, async (route) => {
      if (inject503) {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ detail: 'Temporary maintenance window' }),
        });
      } else {
        await route.continue();
      }
    });

    await context.setOffline(true);
    await expect(page.getByTestId('offline-banner')).toBeVisible();

    await page.getByRole('checkbox', { name: /Process States and Context Switching/i }).click();
    await expect
      .poll(async () => (await readOfflineOutbox(page, userId)).length)
      .toBe(1);

    await context.setOffline(false);
    await expect(page.getByTestId('sync-error-banner')).toBeVisible({ timeout: 15_000 });
    expect((await readOfflineOutbox(page, userId))[0]?.retryCount).toBeGreaterThanOrEqual(1);

    inject503 = false;
    await page.getByTestId('sync-error-banner').getByRole('button', { name: /Retry/i }).click();
    await waitForOutboxDrained(page, userId);
    await expect(page.getByTestId('sync-error-banner')).toBeHidden();

    // Part B: Conflict recording when remote syllabus was deleted while client was offline
    await page.unroute(`**/api/syllabus/${sylId}/toggle-leaf`);
    await context.setOffline(true);
    await expect(page.getByTestId('offline-banner')).toBeVisible();

    // Delete syllabus remotely via backend API while client is offline
    const delRes = await request.delete(`${BACKEND_API}/syllabus/${sylId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(delRes.status()).toBe(204);

    await page
      .getByRole('checkbox', {
        name: /CPU Scheduling Algorithms and Multilevel Feedback Queues/i,
      })
      .click();
    await expect
      .poll(async () => (await readOfflineOutbox(page, userId)).length)
      .toBe(1);

    await context.setOffline(false);
    await waitForOutboxDrained(page, userId);

    await expect(page.getByTestId('sync-conflict-banner')).toBeVisible({ timeout: 15_000 });
    const conflicts = await readSyncConflicts(page, userId);
    expect(conflicts.length).toBeGreaterThanOrEqual(1);
    expect(conflicts[0].serverErrorStatus).toBe(404);
    expect(conflicts[0].resolved).toBe(false);

    await page
      .getByTestId('sync-conflict-banner')
      .getByRole('button', { name: /Dismiss Conflict/i })
      .first()
      .click();
    await expect(page.getByTestId('sync-conflict-banner')).toBeHidden();
  });
});
