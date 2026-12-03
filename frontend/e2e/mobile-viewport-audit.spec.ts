import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  deleteAllSyllabiInScope,
  dismissMobileSidebarIfOpen,
  uploadSyllabusThroughModal,
} from './helpers/syllabus';

async function assertZeroHorizontalOverflow(page: Page, screenLabel: string): Promise<void> {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  expect(
    dims.scrollWidth,
    `Horizontal overflow detected on [${screenLabel}]: scrollWidth=${dims.scrollWidth}, innerWidth=${dims.innerWidth}`
  ).toBeLessThanOrEqual(dims.innerWidth);
  expect(
    dims.bodyScrollWidth,
    `Body horizontal overflow detected on [${screenLabel}]: bodyScrollWidth=${dims.bodyScrollWidth}, innerWidth=${dims.innerWidth}`
  ).toBeLessThanOrEqual(dims.innerWidth);
}

async function assertElementInsideViewport(locator: Locator, label: string): Promise<void> {
  await expect(locator, `Expected ${label} to be visible`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `Expected boundingBox for ${label}`).not.toBeNull();
  const vp = locator.page().viewportSize()!;
  expect(box!.x, `${label} clipped left edge`).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width, `${label} clipped right edge`).toBeLessThanOrEqual(vp.width + 1);
}

async function assertMinTouchTarget(
  locator: Locator,
  label: string,
  minSize = 40
): Promise<void> {
  const box = await locator.boundingBox();
  expect(box, `Expected boundingBox for touch target ${label}`).not.toBeNull();
  expect(box!.height, `${label} height (${box!.height}px) below ${minSize}px`).toBeGreaterThanOrEqual(
    minSize
  );
  expect(box!.width, `${label} width (${box!.width}px) below ${minSize}px`).toBeGreaterThanOrEqual(
    minSize
  );
}

test.describe('Phase 20: Mobile Viewport (360x800) & Accessibility Audit', () => {
  test.use({
    viewport: { width: 360, height: 800 },
    isMobile: true,
    hasTouch: true,
  });

  test.beforeEach(async ({ request }) => {
    await deleteAllSyllabiInScope(request);
  });

  test.afterEach(async ({ request }) => {
    await deleteAllSyllabiInScope(request);
  });

  test('Mobile screens: empty state, upload modal, header, dashboard, checklist & long titles have zero horizontal overflow', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');
    await dismissMobileSidebarIfOpen(page);

    // 1. Initial Empty / Upload State + Header Controls
    await assertZeroHorizontalOverflow(page, 'Initial Empty State');
    await assertElementInsideViewport(page.getByTestId('sidebar-toggle-btn'), 'Sidebar toggle');
    await assertElementInsideViewport(page.getByTestId('import-syllabus-btn'), 'Header Import button');
    await assertElementInsideViewport(page.getByTestId('user-auth-btn'), 'Header Sign In button');
    await assertMinTouchTarget(page.getByTestId('sidebar-toggle-btn'), 'Sidebar toggle');

    // 2. Upload Modal (File Upload + URL Scraper tabs)
    await page.getByTestId('import-syllabus-btn').click();
    const uploadHeading = page.getByRole('heading', { name: /Import Syllabus Document/i });
    await expect(uploadHeading).toBeVisible();
    await assertZeroHorizontalOverflow(page, 'Upload Modal - File Tab');
    await assertElementInsideViewport(
      page.getByRole('button', { name: 'Cancel' }),
      'Upload Modal Cancel button'
    );

    await page.getByRole('tab', { name: /Web URL Scraper/i }).click();
    await assertZeroHorizontalOverflow(page, 'Upload Modal - Web URL Tab');
    await expect(page.getByLabel(/University or Course Webpage URL/i)).toBeVisible();

    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(uploadHeading).toBeHidden();

    // 3. Upload Long-Title Deterministic Syllabus to audit dashboard + checklist + wrapping
    const longTitleContent = Buffer.from(
      [
        'Bachelor of Technology in Artificial Intelligence Distributed Systems and Quantum Computing Honours Curriculum 2026',
        '',
        'Year 1: Academic Year 2026–2027',
        'Semester 5',
        '',
        'Course: CS-301 Operating Systems (Credits: 4.0, L-T-P: 3-1-0)',
        'Unit 1: Process Management & Synchronization Primitives (8 Hours)',
        '- Process Control Blocks Context Switching and Thread Scheduling Implementation Details',
        '- Interprocess Communication Shared Memory Locks Semaphores and Deadlock Avoidance',
        '',
        'Course: CS-301L Operating Systems Lab (Credits: 2.0, L-T-P: 0-0-4)',
        'Unit 1: Systems Lab (4 Hours)',
        '- POSIX Mutexes and Condition Variables Lab Exercise',
        '',
        'Course: CS-399 Quantum Computing (Elective) (Credits: 3.0, L-T-P: 3-0-0)',
        'Unit 1: Quantum Foundations (6 Hours)',
        '- Qubit Superposition and Bell State Entanglement',
      ].join('\n'),
      'utf8'
    );

    await uploadSyllabusThroughModal(page, {
      file: {
        name: 'long-title-curriculum.md',
        mimeType: 'text/markdown',
        buffer: longTitleContent,
      },
      enrollElectives: true,
    });
    await dismissMobileSidebarIfOpen(page);

    // 4. Active Dashboard & 5-Tier Checklist + Expanded Modules/Topics
    await assertZeroHorizontalOverflow(page, 'Active Dashboard & Checklist');
    await assertElementInsideViewport(page.getByTestId('ask-ai-header-btn'), 'Header Ask AI button');
    await assertElementInsideViewport(page.getByTestId('import-syllabus-btn'), 'Header Import button (active)');
    await assertElementInsideViewport(page.getByTestId('user-auth-btn'), 'Header Auth button (active)');

    // Expand Lab course and verify inner module & topic rows fit within 360px
    const labToggle = page
      .getByTestId('subject-card-year_1_sem_1_subj_2')
      .getByRole('button', { name: /Toggle Course: CS-301L/i })
      .first();
    if ((await labToggle.getAttribute('aria-expanded')) !== 'true') {
      await labToggle.click();
    }
    await assertZeroHorizontalOverflow(page, 'Expanded Lab Module & Subtopics');

    // Verify checkbox touch interaction and accessible labels on mobile
    const firstLeaf = page.getByRole('checkbox', {
      name: /Process Control Blocks Context Switching/i,
    });
    await expect(firstLeaf).toBeVisible();
    await firstLeaf.click();
    await expect(firstLeaf).toBeChecked();

    // 5. Export Menu & Configure Electives Modal
    const exportBtn = page.getByRole('button', { name: /Export & Backup options/i }).first();
    await assertMinTouchTarget(exportBtn, 'Mobile Export Menu button');
    await exportBtn.click();
    await expect(
      page.getByRole('menuitem', { name: /Progress & Mastery Report Card/i })
    ).toBeVisible();
    await assertZeroHorizontalOverflow(page, 'Export Menu Open');
    await page.keyboard.press('Escape');

    const electivesBtn = page.getByRole('button', { name: /Configure Electives/i }).first();
    await assertMinTouchTarget(electivesBtn, 'Mobile Electives button');
    await electivesBtn.click();
    const electiveDialog = page.getByRole('dialog', { name: /Confirm Elective Enrollment/i });
    await expect(electiveDialog).toBeVisible();
    await assertZeroHorizontalOverflow(page, 'Configure Electives Modal');
    await assertElementInsideViewport(
      electiveDialog.getByRole('button', { name: /Confirm Enrollment/i }),
      'Electives Confirm Button'
    );
    await electiveDialog.getByRole('button', { name: 'Cancel' }).click();

    expect(pageErrors).toEqual([]);
  });

  test('Mobile modals & drawers: Analytics, Study Assistant, Mock Exam, and Report Card fit within 360x800', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');
    await uploadSyllabusThroughModal(page, { enrollElectives: true });
    await dismissMobileSidebarIfOpen(page);

    // 6. Analytics & Revision Dashboard Tab
    await page.getByTestId('workspace-tab-analytics').click();
    await expect(page.getByText(/Overall Completion/i)).toBeVisible();
    await assertZeroHorizontalOverflow(page, 'Analytics & Revision Tab');
    await assertElementInsideViewport(
      page.getByTestId('analytics-export-report-btn'),
      'Analytics Export Report Card button'
    );

    // Return to Curriculum Tree for per-topic Study Assistant & Mock Exam triggers
    await page.getByTestId('workspace-tab-tree').click();

    // 7. Study Assistant Drawer
    await page.getByTestId('ask-ai-header-btn').click();
    const assistantDialog = page.getByRole('dialog');
    await expect(assistantDialog).toBeVisible();
    await assertZeroHorizontalOverflow(page, 'Study Assistant Drawer');
    const closeAssistantBtn = assistantDialog
      .getByRole('button', { name: /Close/i })
      .first();
    await assertElementInsideViewport(closeAssistantBtn, 'Study Assistant Close button');
    await assertMinTouchTarget(closeAssistantBtn, 'Study Assistant Close button', 36);
    await closeAssistantBtn.click();
    await expect(assistantDialog).toBeHidden();

    // 8. Mock Exam Modal (opened from module button on mobile)
    const mockExamBtn = page.getByTestId('mock-exam-btn-year_1_sem_1_subj_1_mod_1');
    await mockExamBtn.scrollIntoViewIfNeeded();
    await mockExamBtn.click();
    const mockExamDialog = page.getByRole('dialog');
    await expect(mockExamDialog).toBeVisible();
    await assertZeroHorizontalOverflow(page, 'Mock Exam Modal');
    const closeExamBtn = mockExamDialog.getByRole('button', { name: /Close/i }).first();
    await assertElementInsideViewport(closeExamBtn, 'Mock Exam Close button');
    await closeExamBtn.click();
    await expect(mockExamDialog).toBeHidden();

    // 9. Semester Progress & Mastery Report Card Modal
    await page.getByRole('button', { name: /Export & Backup options/i }).first().click();
    await page
      .getByRole('menuitem', { name: /Progress & Mastery Report Card \(PDF \/ MD\)\.\.\./i })
      .click();
    const reportDialog = page.getByRole('dialog', {
      name: /Academic Progress and Mastery Report Card/i,
    });
    await expect(reportDialog).toBeVisible();
    await expect(reportDialog.getByText('Overall Mastery').first()).toBeVisible();
    await assertZeroHorizontalOverflow(page, 'Progress Report Card Modal');
    await assertElementInsideViewport(
      reportDialog.getByRole('button', { name: /Close Progress Report Modal/i }),
      'Report Card Close button'
    );
    await assertElementInsideViewport(
      reportDialog.getByRole('button', { name: /Export Markdown/i }),
      'Report Card Export Markdown button'
    );
    await assertElementInsideViewport(
      reportDialog.getByRole('button', { name: /Print \/ Save as PDF/i }),
      'Report Card Print PDF button'
    );

    await page.keyboard.press('Escape');
    await expect(reportDialog).toBeHidden();

    expect(pageErrors).toEqual([]);
  });
});
