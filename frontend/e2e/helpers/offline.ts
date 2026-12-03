import { expect, type Page } from '@playwright/test';

export const OFFLINE_DB_NAME = 'syllabus_tracker_offline_v1';
export const DEFAULT_USER_ID = 'local_default_user';

export interface E2EOutboxMutation {
  id: string;
  userId: string;
  syllabusId: string;
  type: string;
  payload: Record<string, unknown>;
  createdAt: number;
  status: string;
  retryCount: number;
  lastError?: string;
}

export interface E2ECachedSyllabus {
  id: string;
  userId: string;
  updatedAt: number;
  data: {
    syllabus: { id: string; title: string };
    completed_leaf_ids: string[];
  };
}

export interface E2ESyncConflict {
  id: string;
  userId: string;
  syllabusId: string;
  mutationId: string;
  mutationType: string;
  serverErrorStatus?: number;
  errorMessage: string;
  resolved: boolean;
}

async function readStoreRecords<T>(page: Page, storeName: string): Promise<T[]> {
  return page.evaluate(
    ({ dbName, targetStore }) => {
      return new Promise<T[]>((resolve, reject) => {
        const req = window.indexedDB.open(dbName, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('cached_syllabi')) {
            db.createObjectStore('cached_syllabi', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('offline_outbox')) {
            db.createObjectStore('offline_outbox', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('sync_conflicts')) {
            db.createObjectStore('sync_conflicts', { keyPath: 'id' });
          }
        };
        req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(targetStore)) {
            db.close();
            resolve([]);
            return;
          }
          const tx = db.transaction(targetStore, 'readonly');
          const store = tx.objectStore(targetStore);
          const getAllReq = store.getAll();
          getAllReq.onsuccess = () => {
            db.close();
            resolve((getAllReq.result as T[]) || []);
          };
          getAllReq.onerror = () => {
            db.close();
            reject(getAllReq.error || new Error('Failed to read store'));
          };
        };
      });
    },
    { dbName: OFFLINE_DB_NAME, targetStore: storeName }
  );
}

export async function readOfflineOutbox(
  page: Page,
  userId?: string
): Promise<E2EOutboxMutation[]> {
  const all = await readStoreRecords<E2EOutboxMutation>(page, 'offline_outbox');
  if (!userId) return all;
  return all.filter((m) => m.userId === userId);
}

export async function readCachedSyllabi(
  page: Page,
  userId?: string
): Promise<E2ECachedSyllabus[]> {
  const all = await readStoreRecords<E2ECachedSyllabus>(page, 'cached_syllabi');
  if (!userId) return all;
  return all.filter((c) => !c.userId || c.userId === userId);
}

export async function readSyncConflicts(
  page: Page,
  userId?: string
): Promise<E2ESyncConflict[]> {
  const all = await readStoreRecords<E2ESyncConflict>(page, 'sync_conflicts');
  if (!userId) return all;
  return all.filter((c) => c.userId === userId);
}

export async function waitForOutboxDrained(page: Page, userId?: string): Promise<void> {
  await expect
    .poll(async () => (await readOfflineOutbox(page, userId)).length, {
      message: 'Expected IndexedDB offline_outbox to drain completely after reconnection',
      timeout: 15_000,
    })
    .toBe(0);
}
