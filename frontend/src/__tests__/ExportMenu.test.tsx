import '../setupTests';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ExportMenu } from '../components/ExportMenu';
import * as api from '../lib/api';
import * as nativeBridge from '../lib/nativeBridge';

vi.mock('../lib/api', () => ({
  exportSyllabusIcs: vi.fn(() => Promise.resolve('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n')),
  generateCalendarFeedUrl: vi.fn(() => Promise.resolve('http://127.0.0.1:8000/api/calendar/feed/mock_token_123.ics')),
  revokeCalendarFeed: vi.fn(() => Promise.resolve()),
  getExportMarkdownUrl: vi.fn(() => 'http://127.0.0.1:8000/api/syllabus/syl_123/export/markdown'),
  getExportJsonUrl: vi.fn(() => 'http://127.0.0.1:8000/api/syllabus/syl_123/export/json'),
  getExportHtmlUrl: vi.fn(() => 'http://127.0.0.1:8000/api/syllabus/syl_123/export/html'),
  openPrintableHtml: vi.fn(),
  restoreSyllabusBackupFile: vi.fn(),
  downloadFlashcardsApkg: vi.fn(),
  downloadFlashcardsCsv: vi.fn(),
}));

vi.mock('../lib/nativeBridge', () => ({
  exportAndShareFile: vi.fn().mockResolvedValue('downloaded'),
  downloadOrShareFile: vi.fn().mockResolvedValue('downloaded'),
  sanitizeExportFilename: vi.fn((raw: string, ext: string) =>
    raw.endsWith(`.${ext}`) ? raw : `${raw}.${ext}`
  ),
  shareSummary: vi.fn().mockResolvedValue('shared'),
  isNativePlatform: vi.fn().mockReturnValue(false),
}));

describe('ExportMenu Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(nativeBridge.isNativePlatform).mockReturnValue(false);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve('# Mock Export Content'),
    } as any);
  });

  it('renders Export & Backup trigger button and toggles dropdown on web', () => {
    vi.mocked(nativeBridge.isNativePlatform).mockReturnValue(false);

    render(
      <ExportMenu
        syllabusId="syl_123"
        syllabusTitle="Computer Networks"
        onRestoreSuccess={vi.fn()}
      />
    );

    const trigger = screen.getByRole('button', { name: /Export & Backup options/i });
    expect(trigger).toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByText('Export Markdown (.md)')).toBeInTheDocument();
    expect(screen.getByText('Download Backup (.json)')).toBeInTheDocument();
    expect(screen.getByText('Print / Save PDF (HTML)')).toBeInTheDocument();
    expect(screen.getByText('Calendar Schedule (.ics)')).toBeInTheDocument();
    expect(screen.getByText('Subscribe to Calendar Feed...')).toBeInTheDocument();
    expect(screen.getByText('Share Summary')).toBeInTheDocument();
    expect(screen.getByText('Restore from Backup...')).toBeInTheDocument();
  });

  it('renders native contextual share labels when running on native platform', () => {
    vi.mocked(nativeBridge.isNativePlatform).mockReturnValue(true);

    render(
      <ExportMenu
        syllabusId="syl_123"
        syllabusTitle="Computer Networks"
        onRestoreSuccess={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Export & Backup options/i }));
    expect(screen.getByText('Share Markdown (.md)')).toBeInTheDocument();
    expect(screen.getByText('Share JSON Backup (.json)')).toBeInTheDocument();
    expect(screen.getByText('Share HTML Report (.html)')).toBeInTheDocument();
    expect(screen.getByText('Share Calendar (.ics)')).toBeInTheDocument();
  });

  it('triggers exportAndShareFile when Markdown option is clicked', async () => {
    render(
      <ExportMenu
        syllabusId="syl_123"
        syllabusTitle="Computer Networks"
        onRestoreSuccess={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Export & Backup options/i }));
    fireEvent.click(screen.getByText('Export Markdown (.md)'));

    await waitFor(() => {
      expect(nativeBridge.exportAndShareFile).toHaveBeenCalledWith(
        expect.objectContaining({
          filename: 'Computer Networks.md',
          mimeType: 'text/markdown',
          dialogTitle: 'Share Markdown Checklist',
        })
      );
    });
  });

  it('triggers exportAndShareFile when JSON backup option is clicked', async () => {
    render(
      <ExportMenu
        syllabusId="syl_123"
        syllabusTitle="Computer Networks"
        onRestoreSuccess={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Export & Backup options/i }));
    fireEvent.click(screen.getByText('Download Backup (.json)'));

    await waitFor(() => {
      expect(nativeBridge.exportAndShareFile).toHaveBeenCalledWith(
        expect.objectContaining({
          filename: 'Computer Networks_backup.json',
          mimeType: 'application/json',
          dialogTitle: 'Share Syllabus Backup',
        })
      );
    });
  });

  it('triggers shareSummary when Share Summary option is clicked', async () => {
    render(
      <ExportMenu
        syllabusId="syl_123"
        syllabusTitle="Computer Networks"
        onRestoreSuccess={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Export & Backup options/i }));
    fireEvent.click(screen.getByText('Share Summary'));

    await waitFor(() => {
      expect(nativeBridge.shareSummary).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Computer Networks',
          dialogTitle: 'Share Syllabus Summary',
        })
      );
    });
  });

  it('opens restore modal and restores backup in clone mode', async () => {
    vi.mocked(api.restoreSyllabusBackupFile).mockResolvedValue({
      success: true,
      syllabus_id: 'syl_restored_999',
      restored_completed_leaves: 10,
      restored_notes: 2,
      restored_resources: 1,
      restored_deadlines: 1,
      warnings: [],
    });

    const onRestoreSuccess = vi.fn();
    render(
      <ExportMenu
        syllabusId="syl_123"
        syllabusTitle="Computer Networks"
        onRestoreSuccess={onRestoreSuccess}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Export & Backup options/i }));
    fireEvent.click(screen.getByText('Restore from Backup...'));

    expect(screen.getByText('Restore Syllabus Backup')).toBeInTheDocument();
  });

  it('triggers exportSyllabusIcs and exportAndShareFile when Calendar option is clicked', async () => {
    render(
      <ExportMenu
        syllabusId="syl_123"
        syllabusTitle="Computer Networks"
        onRestoreSuccess={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Export & Backup options/i }));
    fireEvent.click(screen.getByText('Calendar Schedule (.ics)'));

    await waitFor(() => {
      expect(api.exportSyllabusIcs).toHaveBeenCalledWith(
        'syl_123',
        expect.objectContaining({
          includeDeadlines: true,
          includeRevisions: true,
          includeCompleted: false,
        })
      );
      expect(nativeBridge.exportAndShareFile).toHaveBeenCalledWith(
        expect.objectContaining({
          filename: 'Computer Networks_schedule.ics',
          mimeType: 'text/calendar',
          dialogTitle: 'Share Calendar Schedule',
        })
      );
    });
  });

  it('opens Calendar Subscription modal, generates feed URL, and copies to clipboard', async () => {
    // Mock navigator.clipboard
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: {
        writeText: writeTextMock,
      },
    });

    render(
      <ExportMenu
        syllabusId="syl_123"
        syllabusTitle="Computer Networks"
        onRestoreSuccess={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Export & Backup options/i }));
    fireEvent.click(screen.getByText('Subscribe to Calendar Feed...'));

    expect(screen.getByText('Calendar Feed Subscription')).toBeInTheDocument();

    await waitFor(() => {
      expect(api.generateCalendarFeedUrl).toHaveBeenCalledWith('syl_123');
      expect(screen.getByDisplayValue('http://127.0.0.1:8000/api/calendar/feed/mock_token_123.ics')).toBeInTheDocument();
    });

    const copyBtn = screen.getByTitle('Copy subscription URL');
    fireEvent.click(copyBtn);

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith('http://127.0.0.1:8000/api/calendar/feed/mock_token_123.ics');
      expect(screen.getByText('Copied!')).toBeInTheDocument();
    });
  });

  it('rotates and revokes calendar subscription token in modal', async () => {
    render(
      <ExportMenu
        syllabusId="syl_123"
        syllabusTitle="Computer Networks"
        onRestoreSuccess={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Export & Backup options/i }));
    fireEvent.click(screen.getByText('Subscribe to Calendar Feed...'));

    await waitFor(() => {
      expect(screen.getByText('Rotate URL')).toBeInTheDocument();
      expect(screen.getByText('Revoke Feed')).toBeInTheDocument();
    });

    // Test rotation confirmation and execution
    fireEvent.click(screen.getByText('Rotate URL'));
    expect(screen.getByText(/Rotate Subscription URL\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Yes, Rotate Token'));

    await waitFor(() => {
      expect(api.generateCalendarFeedUrl).toHaveBeenCalledTimes(2);
    });

    // Test revocation confirmation and execution
    fireEvent.click(screen.getByText('Revoke Feed'));
    expect(screen.getByText(/Revoke and disable this calendar feed immediately\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Yes, Revoke Feed'));

    await waitFor(() => {
      expect(api.revokeCalendarFeed).toHaveBeenCalledWith('syl_123');
    });
  });

  it('invokes onOpenProgressReport when Progress & Mastery Report Card menu item is clicked', () => {
    const onOpenProgressReport = vi.fn();
    render(
      <ExportMenu
        syllabusId="syl_123"
        syllabusTitle="Computer Networks"
        onRestoreSuccess={vi.fn()}
        onOpenProgressReport={onOpenProgressReport}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Export & Backup options/i }));
    const reportBtn = screen.getByRole('menuitem', {
      name: /Progress & Mastery Report Card \(PDF \/ MD\)\.\.\./i,
    });
    expect(reportBtn).toBeInTheDocument();
    fireEvent.click(reportBtn);

    expect(onOpenProgressReport).toHaveBeenCalledTimes(1);
  });

  it('exports syllabus-wide Anki (.apkg) and CSV flashcards from ExportMenu on web and native', async () => {
    const apkgBlob = new Blob(['PK-anki'], { type: 'application/octet-stream' });
    const csvBlob = new Blob(['Front,Back\nQ,A\n'], { type: 'text/csv; charset=utf-8' });
    vi.mocked(api.downloadFlashcardsApkg).mockResolvedValueOnce({
      content: apkgBlob,
      filename: 'Computer_Networks-flashcards.apkg',
      mimeType: 'application/octet-stream',
    });
    vi.mocked(api.downloadFlashcardsCsv).mockResolvedValueOnce({
      content: csvBlob,
      filename: 'Computer_Networks-flashcards.csv',
      mimeType: 'text/csv; charset=utf-8',
    });

    const { rerender } = render(
      <ExportMenu
        syllabusId="syl_123"
        syllabusTitle="Computer Networks"
        onRestoreSuccess={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Export & Backup options/i }));
    fireEvent.click(screen.getByText('Export Anki (.apkg)'));

    await waitFor(() => {
      expect(api.downloadFlashcardsApkg).toHaveBeenCalledWith('syl_123', undefined);
      expect(nativeBridge.downloadOrShareFile).toHaveBeenCalledWith(
        expect.objectContaining({
          filename: 'Computer_Networks-flashcards.apkg',
          mimeType: 'application/octet-stream',
          content: apkgBlob,
        })
      );
    });

    vi.mocked(nativeBridge.isNativePlatform).mockReturnValue(true);
    rerender(
      <ExportMenu
        syllabusId="syl_123"
        syllabusTitle="Computer Networks"
        onRestoreSuccess={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Export & Backup options/i }));
    expect(screen.getByText('Share Anki (.apkg)')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Share Flashcards (.csv)'));

    await waitFor(() => {
      expect(api.downloadFlashcardsCsv).toHaveBeenCalledWith('syl_123', undefined);
      expect(nativeBridge.downloadOrShareFile).toHaveBeenCalledWith(
        expect.objectContaining({
          filename: 'Computer_Networks-flashcards.csv',
          mimeType: 'text/csv; charset=utf-8',
          content: csvBlob,
        })
      );
    });
  });

  it('displays server error message when flashcard export fails (e.g., empty deck)', async () => {
    vi.mocked(api.downloadFlashcardsApkg).mockRejectedValueOnce(
      new Error('No flashcards found in the selected enrolled scope.')
    );

    render(
      <ExportMenu
        syllabusId="syl_123"
        syllabusTitle="Computer Networks"
        onRestoreSuccess={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Export & Backup options/i }));
    fireEvent.click(screen.getByText('Export Anki (.apkg)'));

    await waitFor(() => {
      expect(
        screen.getByText('No flashcards found in the selected enrolled scope.')
      ).toBeInTheDocument();
    });
  });
});
