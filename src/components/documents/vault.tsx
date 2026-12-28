import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { useSession } from '@/auth/session';
import { useNotifications } from '@/components/notifications/store';
import {
  documentAnalyzedNotification,
  documentProcessingFailedNotification,
  documentReadyForReviewNotification,
} from '@/components/notifications/types';
import { readPickedFile, type PickedFile } from './device-files';
import { createRecoveryJournal } from './recovery';
import { applyAssignedCategory, PENDING_CATEGORY, type DocumentDraft, type VaultFile } from './data';
import { getProcessingState, isProcessing, processDocument, type ProcessingState } from './processing';
import { deleteDocumentRow, editDocument, listDocuments, removeUnreferencedObject, UnconfirmedDocumentOperation, DuplicateDocumentError, uploadErrorMessage } from './service';

import { uploadUniqueDocument } from './unique-upload';
import { evictPdfCache } from './pdf-cache';

// Limit concurrent OCR/extraction requests to protect memory and backend throughput.
export const MAX_CONCURRENT_PROCESSING = 1;

export type BatchUploadItem = {
  id: string;
  file: PickedFile;
  familyProfileId?: string;
  status: 'pending' | 'uploading' | 'uploaded' | 'duplicate' | 'error';
  documentId?: string;
  error?: string;
};

type VaultState = {
  files: VaultFile[]; loading: boolean; refreshing: boolean; error?: string;
  busy: boolean; cleanupPending: boolean; version: number;
  refresh: () => Promise<void>; retryCleanup: () => Promise<void>;
  upload: (draft: DocumentDraft, bytes: ArrayBuffer) => Promise<VaultFile>;
  edit: (id: string, title: string, category?: string) => Promise<void>;
  remove: (file: VaultFile) => Promise<boolean>;
  processing: Record<string, ProcessingState & { running?: boolean }>;
  startProcessing: (id: string, reprocess?: boolean) => void;
  checkProcessing: (id: string, force?: boolean) => void;
  batch: BatchUploadItem[];
  enqueueBatch: (files: PickedFile[], familyProfileId?: string) => void;
  retryBatchItem: (itemId: string) => void;
  dismissBatch: () => void;
  dismissDuplicate: (id: string) => void;
};
const VaultContext = createContext<VaultState | null>(null);

export function VaultProvider({ children }: PropsWithChildren) {
  const { session } = useSession();
  const userId = session?.user.id ?? '';
  const { notify } = useNotifications();
  const journal = useMemo(() => createRecoveryJournal(AsyncStorage, userId, (path, documentId) => removeUnreferencedObject(userId, path, documentId)), [userId]);
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [cleanupPending, setCleanupPending] = useState(false);
  const [version, setVersion] = useState(0);
  const [batch, setBatch] = useState<BatchUploadItem[]>([]);
  const alive = useRef(false);
  const locked = useRef(false);
  const request = useRef(0);
  const loaded = useRef(false);
  const [processing, setProcessing] = useState<VaultState['processing']>({});
  const jobs = useRef(new Map<string, AbortController>());
  const queue = useRef<{ id: string; reprocess: boolean }[]>([]);
  const checks = useRef(new Map<string, AbortController>());
  const batchRef = useRef<BatchUploadItem[]>([]);
  const batchRunning = useRef(false);
  const drainQueueRef = useRef<() => void>(() => {});

  const refresh = useCallback(async () => {
    if (!userId || !alive.current) return;
    const current = ++request.current;
    if (loaded.current) setRefreshing(true);
    else setLoading(true);
    setError(undefined);
    try {
      const result = await listDocuments(userId);
      if (alive.current && current === request.current) { setFiles(result); loaded.current = true; }
    } catch {
      if (alive.current && current === request.current) setError('Couldn’t load documents. Check your connection and try again.');
    } finally {
      if (alive.current && current === request.current) { setLoading(false); setRefreshing(false); }
    }
  }, [userId]);

  const syncAssignedCategory = useCallback((id: string, state: ProcessingState) => {
    if (state.stage !== 'completed' || !state.documentType || state.documentType === PENDING_CATEGORY) return;
    setFiles(current => {
      const file = current.find(item => item.id === id);
      if (!file || file.document_type !== PENDING_CATEGORY) return current;
      return current.map(item => item.id === id ? applyAssignedCategory(item, state.documentType) : item);
    });
  }, []);

  const drainQueue = useCallback(() => {
    if (!userId || !alive.current) return;
    while (jobs.current.size < MAX_CONCURRENT_PROCESSING && queue.current.length > 0) {
      const next = queue.current.shift()!;
      if (jobs.current.has(next.id)) continue;
      checks.current.get(next.id)?.abort();
      checks.current.delete(next.id);
      const controller = new AbortController();
      const runKey = randomUUID();
      let terminalNotified = false;
      let readyForCompletion = !next.reprocess;
      jobs.current.set(next.id, controller);
      setProcessing(previous => ({
        ...previous,
        [next.id]: { stage: previous[next.id]?.stage ?? 'uploaded', running: true, queued: false },
      }));
      void processDocument(userId, next.id, controller.signal, state => {
        if (alive.current && !controller.signal.aborted) {
          setProcessing(previous => ({ ...previous, [next.id]: { ...state, running: true, queued: false } }));
          syncAssignedCategory(next.id, state);
          if (!readyForCompletion && (state.stage === 'extracting' || state.stage === 'analyzing')) {
            readyForCompletion = true;
          }
          if (terminalNotified) return;
          if (readyForCompletion && state.stage === 'completed') {
            terminalNotified = true;
            notify(state.needsReview
              ? documentReadyForReviewNotification(next.id, runKey)
              : documentAnalyzedNotification(next.id, runKey));
          } else if (state.error || state.stage === 'extraction_failed' || state.stage === 'analysis_failed' || state.stage === 'analysis_blocked') {
            terminalNotified = true;
            notify(documentProcessingFailedNotification(next.id, runKey));
          }
        }
      }, undefined, next.reprocess).finally(() => {
        if (jobs.current.get(next.id) !== controller) return;
        jobs.current.delete(next.id);
        if (alive.current && !controller.signal.aborted) {
          setProcessing(previous => ({ ...previous, [next.id]: { ...previous[next.id], running: false, queued: false } }));
          setVersion(value => value + 1);
          void refresh();
          drainQueueRef.current();
        }
      });
    }
  }, [notify, refresh, syncAssignedCategory, userId]);

  useEffect(() => {
    drainQueueRef.current = drainQueue;
  }, [drainQueue]);

  const startProcessing = useCallback((id: string, reprocess = false) => {
    if (!userId || !alive.current || jobs.current.has(id)) return;
    const queuedEntry = queue.current.find(item => item.id === id);
    if (queuedEntry) {
      if (reprocess) queuedEntry.reprocess = true;
      return;
    }
    queue.current.push({ id, reprocess });
    setProcessing(previous => ({
      ...previous,
      [id]: {
        stage: previous[id]?.stage ?? 'uploaded',
        running: false,
        queued: true,
        ...(previous[id]?.documentType && { documentType: previous[id].documentType }),
        ...(previous[id]?.needsReview !== undefined && { needsReview: previous[id].needsReview }),
      },
    }));
    drainQueue();
  }, [drainQueue, userId]);

  const checkProcessing = useCallback((id: string, force = false) => {
    if (!userId || !alive.current || jobs.current.has(id) || queue.current.some(item => item.id === id)) return;
    if (checks.current.has(id)) {
      if (!force) return;
      checks.current.get(id)?.abort();
      checks.current.delete(id);
    }
    const controller = new AbortController();
    checks.current.set(id, controller);
    void getProcessingState(userId, id, controller.signal).then(state => {
      if (!alive.current || controller.signal.aborted) return;
      setProcessing(previous => ({ ...previous, [id]: { ...state, running: false, queued: false } }));
      syncAssignedCategory(id, state);
      if (isProcessing(state.stage) || state.stage === 'uploaded' || state.stage === 'text_ready') startProcessing(id);
    }, error => {
      if (alive.current && !controller.signal.aborted) {
        setProcessing(previous => ({ ...previous, [id]: { stage: previous[id]?.stage ?? 'uploaded', error: error instanceof Error ? error.message : 'Could not check processing status.' } }));
      }
    }).finally(() => {
      if (checks.current.get(id) === controller) checks.current.delete(id);
    });
  }, [startProcessing, syncAssignedCategory, userId]);

  const updateBatch = useCallback((updater: (current: BatchUploadItem[]) => BatchUploadItem[]) => {
    const next = updater(batchRef.current);
    batchRef.current = next;
    if (alive.current) setBatch(next);
  }, []);

  const drainBatch = useCallback(async () => {
    if (batchRunning.current || !userId || !alive.current) return;
    batchRunning.current = true;
    try {
      while (alive.current) {
        const nextItem = batchRef.current.find(item => item.status === 'pending');
        if (!nextItem) break;
        updateBatch(current => current.map(item => item.id === nextItem.id ? { ...item, status: 'uploading', error: undefined } : item));
        try {
          const bytes = await readPickedFile(nextItem.file);
          const initialTitle = nextItem.file.name.trim().slice(0, 200) || 'Document';
          const uploaded = await uploadUniqueDocument(
            userId,
            { title: initialTitle, mimeType: nextItem.file.mimeType, familyProfileId: nextItem.familyProfileId },
            bytes,
          );
          if (!alive.current) break;
          request.current++; // A pre-upload listing must not evict the just-uploaded preview.
          setFiles(current => [uploaded, ...current.filter(item => item.id !== uploaded.id)]);
          updateBatch(current => current.map(item => item.id === nextItem.id ? { ...item, status: 'uploaded', documentId: uploaded.id, error: undefined } : item));
          startProcessing(uploaded.id);
          setVersion(value => value + 1);
        } catch (err) {
          if (err instanceof DuplicateDocumentError) {
            const file = err.file;
            if (!alive.current) break;
            request.current++;
            setFiles(current => [file, ...current.filter(item => item.id !== file.id)]);
            updateBatch(current => current.map(item => item.id === nextItem.id ? { ...item, status: 'duplicate', documentId: file.id } : item));
            continue;
          }
          const message = err instanceof Error && /read|PDF|image|size|empty/i.test(err.message)
            ? err.message
            : uploadErrorMessage(err);
          if (typeof __DEV__ !== 'undefined' && __DEV__) {
            const record = err && typeof err === 'object' ? (err as Record<string, unknown>) : {};
            console.warn('[upload-diag] batch_upload_failed', {
              mimeType: nextItem.file.mimeType,
              size: nextItem.file.size,
              name: err instanceof Error ? err.name : typeof err,
              message: err instanceof Error ? err.message : String(err),
              code: record.code,
              status: record.status,
              statusCode: record.statusCode,
              displayMessage: message,
            });
          }
          updateBatch(current => current.map(item => item.id === nextItem.id ? { ...item, status: 'error', error: message } : item));
        }
      }
    } finally {
      batchRunning.current = false;
      if (alive.current) {
        // Upload completion is independent of queued OCR. Keep only failed
        // uploads and existing-document notices after the transfer queue drains.
        updateBatch(current => current.some(item => item.status === 'pending' || item.status === 'uploading')
          ? current : current.filter(item => item.status !== 'uploaded'));
        void refresh();
      }
    }
  }, [refresh, startProcessing, updateBatch, userId]);

  const enqueueBatch = useCallback((pickedFiles: PickedFile[], familyProfileId?: string) => {
    if (!pickedFiles.length) return;
    const additions: BatchUploadItem[] = pickedFiles.map(file => ({
      id: randomUUID(),
      file,
      familyProfileId,
      status: 'pending',
    }));
    updateBatch(current => [...additions, ...current.filter(item => item.status !== 'uploaded' && item.status !== 'duplicate')]);
    void drainBatch();
  }, [drainBatch, updateBatch]);

  const retryBatchItem = useCallback((itemId: string) => {
    updateBatch(current => current.map(item => item.id === itemId && item.status === 'error' ? { ...item, status: 'pending', error: undefined } : item));
    void drainBatch();
  }, [drainBatch, updateBatch]);

  const dismissBatch = useCallback(() => {
    updateBatch(current => current.filter(item => item.status === 'pending' || item.status === 'uploading'));
  }, [updateBatch]);

  const dismissDuplicate = useCallback((id: string) => {
    updateBatch(current => current.filter(item => item.id !== id || item.status !== 'duplicate'));
  }, [updateBatch]);

  const settleJournal = useCallback(async () => {
    try {
      const complete = await journal.recover();
      if (alive.current) setCleanupPending(!complete);
      return complete;
    } catch {
      if (alive.current) setCleanupPending(true);
      return false;
    }
  }, [journal]);

  const retryCleanup = useCallback(async () => {
    if (locked.current || !userId) return;
    locked.current = true;
    if (alive.current) setBusy(true);
    try { await settleJournal(); }
    finally { locked.current = false; if (alive.current) setBusy(false); }
  }, [settleJournal, userId]);

  useEffect(() => {
    alive.current = true;
    Promise.resolve().then(() => {
      if (!alive.current) return;
      void refresh();
      void retryCleanup();
    });
    const activeJobs = jobs.current, activeChecks = checks.current, pendingQueue = queue.current;
    return () => {
      alive.current = false;
      pendingQueue.length = 0;
      activeJobs.forEach(controller => controller.abort());
      activeChecks.forEach(controller => controller.abort());
      activeJobs.clear(); activeChecks.clear();
    };
  }, [refresh, retryCleanup]);

  async function mutate<T>(operation: () => Promise<T>) {
    if (locked.current || !userId || !alive.current) throw new Error('Another document operation is in progress.');
    locked.current = true;
    request.current++;
    setBusy(true);
    try { return await operation(); }
    finally {
      locked.current = false;
      if (alive.current) { setBusy(false); setVersion(value => value + 1); void refresh(); }
    }
  }
  async function finish(path: string, documentId: string, uncertain = false) {
    if (!alive.current) return false;
    try {
      if (!uncertain) await journal.complete(path, documentId);
      return await settleJournal();
    } catch {
      setCleanupPending(true);
      return false;
    }
  }
  return (
    <VaultContext.Provider value={{
      files, loading, refreshing, error, busy, cleanupPending, version, refresh, retryCleanup,
      processing, startProcessing, checkProcessing, batch, enqueueBatch, retryBatchItem, dismissBatch, dismissDuplicate,
      upload: (draft, bytes) => mutate(async () => {
        // A reserved document remains recoverable if storage upload fails.
        let file: VaultFile;
        try { file = await uploadUniqueDocument(userId, draft, bytes); }
        catch (err) {
          if (alive.current && err instanceof DuplicateDocumentError) {
            request.current++;
            const existing = err.file;
            setFiles(current => [existing, ...current.filter(item => item.id !== existing.id)]);
          }
          throw err;
        }
        if (alive.current) {
          request.current++;
          setFiles(current => [file, ...current.filter(item => item.id !== file.id)]);
          startProcessing(file.id);
        }
        return file;
      }),
      edit: (id, title, category) => mutate(async () => {
        const file = await editDocument(userId, id, title, category);
        if (alive.current) setFiles(current => current.map(item => item.id === id ? file : item));
      }),
      remove: file => mutate(async () => {
        if (jobs.current.has(file.id)) throw new Error('Wait for processing to finish.');
        queue.current = queue.current.filter(item => item.id !== file.id);
        checks.current.get(file.id)?.abort();
        checks.current.delete(file.id);
        await journal.registerDeletion(file.storage_path, file.id);
        try {
          await deleteDocumentRow(userId, file.id, file.storage_path);
          evictPdfCache(userId, file.id);
          if (alive.current) {
            setFiles(current => current.filter(item => item.id !== file.id));
            setProcessing(previous => { const next = { ...previous }; delete next[file.id]; return next; });
          }
        } catch (err) { await finish(file.storage_path, file.id, err instanceof UnconfirmedDocumentOperation); throw err; }
        return finish(file.storage_path, file.id);
      }),
    }}>
      {children}
    </VaultContext.Provider>
  );
}
export function useVault() {
  const value = useContext(VaultContext);
  if (!value) throw new Error('Missing VaultProvider');
  return value;
}
