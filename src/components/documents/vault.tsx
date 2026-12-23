import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { useSession } from '@/auth/session';
import { createRecoveryJournal } from './recovery';
import { applyAssignedCategory, PENDING_CATEGORY, type DocumentDraft, type VaultFile } from './data';
import { getProcessingState, isProcessing, processDocument, type ProcessingState } from './processing';
import { deleteDocumentRow, editDocument, listDocuments, removeUnreferencedObject, UnconfirmedDocumentOperation, uploadDocument } from './service';

type VaultState = {
  files: VaultFile[]; loading: boolean; refreshing: boolean; error?: string;
  busy: boolean; cleanupPending: boolean; version: number;
  refresh: () => Promise<void>; retryCleanup: () => Promise<void>;
  upload: (draft: DocumentDraft, bytes: ArrayBuffer, id?: string) => Promise<VaultFile>;
  edit: (id: string, title: string, category?: string) => Promise<void>;
  remove: (file: VaultFile) => Promise<boolean>;
  processing: Record<string, ProcessingState & { running?: boolean }>;
  startProcessing: (id: string, reprocess?: boolean) => void;
  checkProcessing: (id: string) => void;
};
const VaultContext = createContext<VaultState | null>(null);

export function VaultProvider({ children }: PropsWithChildren) {
  const { session } = useSession();
  const userId = session?.user.id ?? '';
  const journal = useMemo(() => createRecoveryJournal(AsyncStorage, userId, (path, documentId) => removeUnreferencedObject(userId, path, documentId)), [userId]);
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [cleanupPending, setCleanupPending] = useState(false);
  const [version, setVersion] = useState(0);
  const alive = useRef(false);
  const locked = useRef(false);
  const request = useRef(0);
  const loaded = useRef(false);
  const [processing, setProcessing] = useState<VaultState["processing"]>({});
  const jobs = useRef(new Map<string, AbortController>());
  const checks = useRef(new Map<string, AbortController>());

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

  const startProcessing = useCallback((id: string, reprocess = false) => {
    if (!userId || !alive.current || jobs.current.has(id)) return;
    checks.current.get(id)?.abort();
    checks.current.delete(id);
    const controller = new AbortController();
    jobs.current.set(id, controller);
    setProcessing(previous => ({ ...previous, [id]: { stage: previous[id]?.stage ?? 'uploaded', running: true } }));
    void processDocument(userId, id, controller.signal, state => {
      if (alive.current && !controller.signal.aborted) {
        setProcessing(previous => ({ ...previous, [id]: { ...state, running: true } }));
        syncAssignedCategory(id, state);
      }
    }, undefined, reprocess).finally(() => {
      if (jobs.current.get(id) !== controller) return;
      jobs.current.delete(id);
      if (alive.current && !controller.signal.aborted) {
        setProcessing(previous => ({ ...previous, [id]: { ...previous[id], running: false } }));
        setVersion(value => value + 1);
        void refresh();
      }
    });
  }, [refresh, syncAssignedCategory, userId]);

  const checkProcessing = useCallback((id: string) => {
    if (!userId || !alive.current || jobs.current.has(id) || checks.current.has(id)) return;
    const controller = new AbortController();
    checks.current.set(id, controller);
    void getProcessingState(userId, id, controller.signal).then(state => {
      if (!alive.current || controller.signal.aborted) return;
      setProcessing(previous => ({ ...previous, [id]: state }));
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
    const activeJobs = jobs.current, activeChecks = checks.current;
    return () => {
      alive.current = false;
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
    <VaultContext.Provider value={{ files, loading, refreshing, error, busy, cleanupPending, version, refresh, retryCleanup, processing, startProcessing, checkProcessing,
      upload: (draft, bytes, id = randomUUID()) => mutate(async () => {
        // A successful storage upload remains recoverable even if its metadata
        // write fails. Never schedule an upload for deletion on failure.
        const file = await uploadDocument(userId, id, draft, bytes);
        if (alive.current) {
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
        if (jobs.current.has(file.id)) throw new Error("Wait for processing to finish.");
        checks.current.get(file.id)?.abort();
        checks.current.delete(file.id);
        await journal.registerDeletion(file.storage_path, file.id);
        try {
          await deleteDocumentRow(userId, file.id, file.storage_path);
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
