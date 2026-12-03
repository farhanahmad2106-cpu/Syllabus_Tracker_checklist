import fs from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { BACKEND_API, BACKEND_BASE } from './helpers/auth';
import {
  deleteAllSyllabiInScope,
  dismissMobileSidebarIfOpen,
  openSyllabusFromSidebar,
  uploadSyllabusThroughModal,
} from './helpers/syllabus';

test.describe('Phase 20: Syllabus Lifecycle E2E', () => {
  test.beforeEach(async ({ request }) => {
    await deleteAllSyllabiInScope(request);
  });

  test.afterEach(async ({ request }) => {
    await deleteAllSyllabiInScope(request);
  });

  test('1. Initial application state renders cleanly and communicates with local backend', async ({
    page,
    request,
  }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    const healthRes = await request.get(`${BACKEND_BASE}/health`);
    expect(healthRes.status()).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.status).toBe('healthy');
    expect(healthJson.active_provider).toBe('rule_based');

    await page.goto('/');
    await dismissMobileSidebarIfOpen(page);

    await expect(page.getByRole('heading', { name: /Syllabus Tracker/i })).toBeVisible();
    await expect(page.getByTestId('import-syllabus-btn')).toBeVisible();
    await expect(page.getByRole('button', { name: /Import Syllabus Now/i })).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('2 & 3. Real fixture upload creates canonical 5-tier hierarchy with lab and elective metadata', async ({
    page,
  }) => {
    await page.goto('/');
    await uploadSyllabusThroughModal(page, { enrollElectives: true });
    await dismissMobileSidebarIfOpen(page);

    const treeRoot = page.getByTestId('syllabus-tree-root');
    await expect(treeRoot).toBeVisible();

    // Tier 1: Academic Year
    const yearCard = page.getByTestId('year-card-year_1');
    await expect(yearCard).toBeVisible();
    await expect(yearCard).toContainText('Academic Year 2026–2027');

    // Tier 2: Semester
    const semCard = page.getByTestId('semester-card-year_1_sem_1');
    await expect(semCard).toBeVisible();
    await expect(semCard).toContainText('Semester 5');

    // Tier 3: Mandatory Subject + Lab Subject (collapsed by default) + Enrolled Elective
    const cs301Card = page.getByTestId('subject-card-year_1_sem_1_subj_1');
    await expect(cs301Card).toBeVisible();
    await expect(cs301Card).toContainText('CS-301 Operating Systems');

    const labCard = page.getByTestId('subject-card-year_1_sem_1_subj_2');
    await expect(labCard).toBeVisible();
    await expect(labCard).toContainText('CS-301L Operating Systems Lab');
    await expect(page.getByTestId('badge-lab-year_1_sem_1_subj_2')).toBeVisible();

    const electiveCard = page.getByTestId('subject-card-year_1_sem_1_subj_3');
    await expect(electiveCard).toBeVisible();
    await expect(electiveCard).toContainText('CS-399 Quantum Computing (Elective)');
    await expect(page.getByTestId('badge-elective-year_1_sem_1_subj_3')).toBeVisible();

    // Expand collapsed Lab subject to verify Tier 4 Module & Tier 5 Subtopic inside Lab
    const labToggleBtn = labCard.getByRole('button', { name: /Toggle Course: CS-301L/i }).first();
    if ((await labToggleBtn.getAttribute('aria-expanded')) !== 'true') {
      await labToggleBtn.click();
    }
    await expect(page.getByTestId('module-card-year_1_sem_1_subj_2_mod_1')).toBeVisible();
    await expect(
      page.getByTestId('topic-row-year_1_sem_1_subj_2_mod_1_topic_1')
    ).toBeVisible();

    // Verify Tier 4 & Tier 5 under CS-301
    await expect(page.getByTestId('module-card-year_1_sem_1_subj_1_mod_1')).toBeVisible();
    await expect(page.getByTestId('module-card-year_1_sem_1_subj_1_mod_2')).toBeVisible();
    await expect(
      page.getByRole('checkbox', { name: /Process States and Context Switching/i })
    ).toBeVisible();
    await expect(
      page.getByRole('checkbox', { name: /Qubit Superposition and Bloch Sphere Representation/i })
    ).toBeVisible();
  });

  test('4. Tier-5 leaf completion persists across browser reload with tri-state parent sync', async ({
    page,
    request,
  }) => {
    await page.goto('/');
    const syllabusId = await uploadSyllabusThroughModal(page, { enrollElectives: true });
    await dismissMobileSidebarIfOpen(page);

    const leafCheckbox = page.getByRole('checkbox', {
      name: /Process States and Context Switching/i,
    });
    await expect(leafCheckbox).not.toBeChecked();

    const toggleRespPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes(`/syllabus/${syllabusId}/toggle-leaf`) &&
        resp.request().method() === 'PATCH'
    );
    await leafCheckbox.click();
    const toggleResp = await toggleRespPromise;
    expect(toggleResp.status()).toBe(200);
    const toggleJson = await toggleResp.json();
    expect(toggleJson.progress.completed_leaves).toBe(1);
    expect(toggleJson.progress.total_leaves).toBe(8);

    await expect(leafCheckbox).toBeChecked();
    const overallProgressRow = page.getByText('Overall Curriculum Progress:').locator('..');
    await expect(overallProgressRow).toContainText('1 of 8 items completed');
    await expect(overallProgressRow.locator('..')).toContainText('12.5%');

    // Verify parent module checkbox reflects indeterminate tri-state
    const modCheckbox = page.getByRole('checkbox', {
      name: /Select all topics in Unit 1: Process Management/i,
    });
    await expect(modCheckbox).toHaveAttribute('aria-checked', 'mixed');

    // Reload browser and confirm backend persistence restores exact state
    await page.reload();
    await openSyllabusFromSidebar(page);

    const reloadedLeafCheckbox = page.getByRole('checkbox', {
      name: /Process States and Context Switching/i,
    });
    await expect(reloadedLeafCheckbox).toBeChecked();
    const reloadedProgressRow = page.getByText('Overall Curriculum Progress:').locator('../..');
    await expect(reloadedProgressRow).toContainText('1 of 8 items completed');
    await expect(reloadedProgressRow).toContainText('12.5%');

    const backendRes = await request.get(`${BACKEND_API}/syllabus/${syllabusId}`);
    expect(backendRes.status()).toBe(200);
    const backendData = await backendRes.json();
    expect(backendData.completed_leaf_ids).toContain('year_1_sem_1_subj_1_mod_1_topic_1');
  });

  test('5. Excluding elective recalculates progress denominators while preserving completion history', async ({
    page,
  }) => {
    await page.goto('/');
    const syllabusId = await uploadSyllabusThroughModal(page, { enrollElectives: true });
    await dismissMobileSidebarIfOpen(page);

    // Complete 1 leaf in mandatory CS-301 and 1 leaf in elective CS-399 -> 2 / 8 = 25%
    const toggle1 = page.waitForResponse((r) => r.url().includes('/toggle-leaf'));
    await page.getByRole('checkbox', { name: /Process States and Context Switching/i }).click();
    expect((await toggle1).status()).toBe(200);

    const toggle2 = page.waitForResponse((r) => r.url().includes('/toggle-leaf'));
    await page
      .getByRole('checkbox', { name: /Qubit Superposition and Bloch Sphere Representation/i })
      .click();
    expect((await toggle2).status()).toBe(200);

    const overallProgress = page.getByText('Overall Curriculum Progress:').locator('../..');
    await expect(overallProgress).toContainText('2 of 8 items completed');
    await expect(overallProgress).toContainText('25.0%');

    // Open Configure Electives and exclude CS-399
    await page.getByRole('button', { name: /Configure Electives/i }).click();
    const electiveDialog = page.getByRole('dialog', { name: /Confirm Elective Enrollment/i });
    await expect(electiveDialog).toBeVisible();

    const electiveCheckbox = electiveDialog.locator('[role="checkbox"]').first();
    await expect(electiveCheckbox).toHaveAttribute('aria-checked', 'true');
    await electiveCheckbox.click();
    await expect(electiveCheckbox).toHaveAttribute('aria-checked', 'false');

    const excludeRespPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes(`/syllabus/${syllabusId}/finalize-enrollment`) &&
        resp.request().method() === 'POST'
    );
    await electiveDialog
      .getByRole('button', { name: /Confirm Enrollment & Build Checklist/i })
      .click();
    const excludeResp = await excludeRespPromise;
    expect(excludeResp.status()).toBe(200);
    await expect(electiveDialog).toBeHidden();

    // Denominator drops from 8 to 6, completed drops from 2 to 1 -> 1 / 6 = 16.7%
    await expect(overallProgress).toContainText('1 of 6 items completed');
    await expect(overallProgress).toContainText('16.7%');

    // Reload browser and confirm exclusion persists
    await page.reload();
    await openSyllabusFromSidebar(page);
    await expect(overallProgress).toContainText('1 of 6 items completed');
    await expect(overallProgress).toContainText('16.7%');

    // Re-enable CS-399 and verify its previous leaf completion history is intact -> 2 / 8 = 25.0%
    await page.getByRole('button', { name: /Configure Electives/i }).click();
    const reopenDialog = page.getByRole('dialog', { name: /Confirm Elective Enrollment/i });
    await expect(reopenDialog).toBeVisible();
    await reopenDialog.locator('[role="checkbox"]').first().click();

    const reenablePromise = page.waitForResponse((r) => r.url().includes('/finalize-enrollment'));
    await reopenDialog
      .getByRole('button', { name: /Confirm Enrollment & Build Checklist/i })
      .click();
    expect((await reenablePromise).status()).toBe(200);
    await expect(reopenDialog).toBeHidden();

    await expect(overallProgress).toContainText('2 of 8 items completed');
    await expect(overallProgress).toContainText('25.0%');
    await expect(
      page.getByRole('checkbox', { name: /Qubit Superposition and Bloch Sphere Representation/i })
    ).toBeChecked();
  });

  test('6. Semester Progress & Mastery Report Card displays KPIs and exports non-empty Markdown file', async ({
    page,
  }) => {
    await page.goto('/');
    const syllabusId = await uploadSyllabusThroughModal(page, { enrollElectives: true });
    await dismissMobileSidebarIfOpen(page);

    // Complete 2 leaves cleanly -> 2/8 = 25.0%
    const t1 = page.waitForResponse((r) => r.url().includes('/toggle-leaf'));
    await page.getByRole('checkbox', { name: /Process States and Context Switching/i }).click();
    expect((await t1).status()).toBe(200);

    const t2 = page.waitForResponse((r) => r.url().includes('/toggle-leaf'));
    await page
      .getByRole('checkbox', { name: /CPU Scheduling Algorithms and Multilevel Feedback Queues/i })
      .click();
    expect((await t2).status()).toBe(200);

    // Open Export Menu -> Progress & Mastery Report Card
    await page.getByRole('button', { name: /Export & Backup options/i }).first().click();

    const reportFetchPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes(`/syllabus/${syllabusId}/report-card`) &&
        resp.request().method() === 'GET'
    );
    await page
      .getByRole('menuitem', { name: /Progress & Mastery Report Card \(PDF \/ MD\)\.\.\./i })
      .click();

    const reportResp = await reportFetchPromise;
    expect(reportResp.status()).toBe(200);

    const reportDialog = page.getByRole('dialog', {
      name: /Academic Progress and Mastery Report Card/i,
    });
    await expect(reportDialog).toBeVisible();

    await expect(reportDialog.getByText('25.0%').first()).toBeVisible();
    await expect(reportDialog.getByText(/2 \/ 8 enrolled leaves/i).first()).toBeVisible();
    await expect(reportDialog.getByText(/Mock Avg: Not attempted/i).first()).toBeVisible();
    await expect(reportDialog.getByText('CS-301').first()).toBeVisible();

    // Verify Markdown file download & inspect real downloaded bytes
    const downloadPromise = page.waitForEvent('download');
    await reportDialog.getByRole('button', { name: /Export Markdown \(\.md\)/i }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/\.md$/);
    const savedPath = await download.path();
    expect(savedPath).toBeTruthy();
    const mdContent = await fs.readFile(savedPath!, 'utf8');
    expect(mdContent).toContain('# Academic Progress & Mastery Report Card');
    expect(mdContent).toContain('Semester 5');
    expect(mdContent).toContain('CS-301');
  });
});
