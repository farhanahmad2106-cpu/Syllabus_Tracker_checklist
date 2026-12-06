/**
 * Shared flashcard export helper coordinating backend `.apkg` / `.csv` downloads
 * with the cross-platform `downloadOrShareFile` native bridge.
 */

import { downloadFlashcardsApkg, downloadFlashcardsCsv } from './api';
import * as nativeBridge from './nativeBridge';

export type FlashcardExportFormat = 'apkg' | 'csv';

export interface ExportFlashcardDeckOptions {
  format: FlashcardExportFormat;
  syllabusId: string;
  syllabusTitle?: string | null;
  nodeId?: string | null;
  scopeLabel?: string | null;
}

export async function exportFlashcardDeckFile(
  options: ExportFlashcardDeckOptions
): Promise<{ outcome: 'shared' | 'downloaded'; filename: string }> {
  const { format, syllabusId, syllabusTitle, nodeId, scopeLabel } = options;
  const trimmedNodeId = nodeId && nodeId.trim() ? nodeId.trim() : undefined;

  const artifact =
    format === 'apkg'
      ? await downloadFlashcardsApkg(syllabusId, trimmedNodeId)
      : await downloadFlashcardsCsv(syllabusId, trimmedNodeId);

  const baseName = scopeLabel
    ? `${syllabusTitle || syllabusId}_${scopeLabel}-flashcards`
    : `${syllabusTitle || syllabusId}-flashcards`;

  const sanitizeFn =
    typeof nativeBridge.sanitizeExportFilename === 'function'
      ? nativeBridge.sanitizeExportFilename
      : (name: string, ext: string) => (name.endsWith(`.${ext}`) ? name : `${name}.${ext}`);

  const filename = artifact.filename
    ? sanitizeFn(artifact.filename, format)
    : sanitizeFn(baseName, format);

  const deliverFile = nativeBridge.downloadOrShareFile ?? nativeBridge.exportAndShareFile;
  const outcome = await deliverFile({
    filename,
    mimeType: artifact.mimeType,
    content: artifact.content,
    dialogTitle:
      format === 'apkg'
        ? 'Share Anki Flashcard Deck (.apkg)'
        : 'Share Flashcard Deck (.csv)',
  });

  return { outcome, filename };
}
