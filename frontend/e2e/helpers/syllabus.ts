import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { BACKEND_API } from './auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const MULTI_SUBJECT_FIXTURE_PATH = path.resolve(
  __dirname,
  '../fixtures/multi-subject-syllabus.md'
);

/**
 * Dismiss the mobile fixed drawer backdrop/panel when testing on < 768px viewports
 * so controls inside `<main>` remain interactive.
 */
export async function dismissMobileSidebarIfOpen(page: Page): Promise<void> {
  const viewport = page.viewportSize();
  if (!viewport || viewport.width >= 768) return;

  const dismissBtn = page.getByRole('button', { name: 'Dismiss sidebar drawer' });
  if (await dismissBtn.isVisible().catch(() => false)) {
    await dismissBtn.click();
    await expect(dismissBtn).toBeHidden();
  }
}

/**
 * After a browser reload or login, select a syllabus card from the navigation sidebar
 * (opening the sidebar drawer first if collapsed) and wait for its tree to mount.
 */
export async function openSyllabusFromSidebar(
  page: Page,
  titleMatch: string | RegExp = /B\.Tech Computer Science Curriculum/i
): Promise<void> {
  const toggleBtn = page.getByTestId('sidebar-toggle-btn');
  const isExpanded = await toggleBtn.getAttribute('aria-expanded');
  if (isExpanded === 'false') {
    await toggleBtn.click();
  }

  const sidebar = page.getByRole('complementary', { name: /Document Navigation Sidebar/i });
  await expect(sidebar.getByText(titleMatch).first()).toBeVisible({ timeout: 10_000 });
  await sidebar.getByText(titleMatch).first().click();

  await dismissMobileSidebarIfOpen(page);
  await expect(page.getByTestId('syllabus-tree-root')).toBeVisible({ timeout: 10_000 });
}

/**
 * Upload a syllabus file through the real Upload Modal and handle optional Elective Onboarding.
 */
export async function uploadSyllabusThroughModal(
  page: Page,
  options?: {
    file?:
      | string
      | {
          name: string;
          mimeType: string;
          buffer: Buffer;
        };
    enrollElectives?: boolean;
  }
): Promise<string> {
  await dismissMobileSidebarIfOpen(page);

  const importBtn = page.getByTestId('import-syllabus-btn');
  await expect(importBtn).toBeVisible();
  await importBtn.click();

  const fileInput = page.locator('#syllabus-file-input');
  await expect(fileInput).toBeAttached();

  const uploadResponsePromise = page.waitForResponse(
    (resp) => resp.url().includes('/api/upload') && resp.request().method() === 'POST'
  );

  await fileInput.setInputFiles(options?.file ?? MULTI_SUBJECT_FIXTURE_PATH);

  const uploadResp = await uploadResponsePromise;
  expect(uploadResp.status()).toBe(202);
  const { job_id: jobId } = await uploadResp.json();
  expect(jobId).toBeTruthy();

  // Wait for upload job completion & active syllabus render
  await expect(page.getByTestId('syllabus-tree-root')).toBeVisible({ timeout: 20_000 });

  // Wait up to 5s for Elective onboarding modal when an elective course is detected
  const electiveDialog = page.getByRole('dialog', { name: /Confirm Elective Enrollment/i });
  const hasElectiveDialog = await electiveDialog
    .waitFor({ state: 'visible', timeout: 5_000 })
    .then(() => true)
    .catch(() => false);

  if (hasElectiveDialog) {
    const checkboxes = electiveDialog.locator('[role="checkbox"]');
    const count = await checkboxes.count();
    const shouldEnroll = options?.enrollElectives ?? true;
    for (let i = 0; i < count; i++) {
      const cb = checkboxes.nth(i);
      const checked = (await cb.getAttribute('aria-checked')) === 'true';
      if (checked !== shouldEnroll) {
        await cb.click();
      }
    }

    const finalizePromise = page.waitForResponse(
      (resp) =>
        resp.url().includes('/finalize-enrollment') && resp.request().method() === 'POST'
    );
    await electiveDialog
      .getByRole('button', { name: /Confirm Enrollment & Build Checklist/i })
      .click();
    const finResp = await finalizePromise;
    expect(finResp.status()).toBe(200);
    const finData = await finResp.json();
    await expect(electiveDialog).toBeHidden();
    return finData.syllabus.id as string;
  }

  // Fallback: inspect active syllabus ID from backend API if no elective modal opened
  const listRes = await page.request.get(`${BACKEND_API}/syllabi`);
  const items = await listRes.json();
  return items[0]?.id as string;
}

/**
 * Clean up all syllabi owned by a given account (or guest when token omitted)
 * via real API DELETE endpoints so tests remain isolated and order-independent.
 */
export async function deleteAllSyllabiInScope(
  request: APIRequestContext,
  accessToken?: string
): Promise<void> {
  const headers: Record<string, string> = accessToken
    ? { Authorization: `Bearer ${accessToken}` }
    : {};
  const listRes = await request.get(`${BACKEND_API}/syllabi`, { headers });
  if (!listRes.ok()) return;
  const syllabi = (await listRes.json()) as Array<{ id: string }>;
  for (const s of syllabi) {
    await request.delete(`${BACKEND_API}/syllabus/${encodeURIComponent(s.id)}`, { headers });
  }
}
