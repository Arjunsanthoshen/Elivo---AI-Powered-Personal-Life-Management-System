import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { useSession } from '@/auth/session';
import { createRecoveryJournal } from './recovery';
import type { DocumentDraft, VaultFile } from './data';
import { deleteDocumentRow, editDocument, listDocuments, objectPath, removeUnreferencedObject, UnconfirmedDocumentOperation, uploadDocument } from './service';

type VaultState = {
  files: VaultFile[]; loading: boolean; refreshing: boolean; error?: string;
  busy: boolean; cleanupPending: boolean; version: number;
  refresh: () => Promise<void>; retryCleanup: () => Promise<void>;
  upload: (draft: DocumentDraft, bytes: ArrayBuffer, id?: string) => Promise<VaultFile>;
  edit: (id: string, title: string, category: string) => Promise<void>;
  remove: (file: VaultFile) => Promise<boolean>;
};
const VaultContext = createContext<VaultState | null>(null);

export function VaultProvider({ children }: PropsWithChildren) {
  const { session } = useSession();
  const userId = session?.user.id ?? '';
  const journal = useMemo(() => createRecoveryJournal(AsyncStorage, userId, path => removeUnreferencedObject(userId, path)), [userId]);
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
    return () => { alive.current = false; };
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
  async function finish(path: string, uncertain = false) {
    if (!alive.current) return false;
    try {
      if (!uncertain) await journal.complete(path);
      return await settleJournal();
    } catch {
      setCleanupPending(true);
      return false;
    }
  }
  return (
    <VaultContext.Provider value={{ files, loading, refreshing, error, busy, cleanupPending, version, refresh, retryCleanup,
      upload: (draft, bytes, id = randomUUID()) => mutate(async () => {
        const path = objectPath(userId, id, draft.mimeType, draft.category);
        await journal.register(path);
        try {
          const file = await uploadDocument(userId, id, draft, bytes);
          if (alive.current) setFiles(current => [file, ...current.filter(item => item.id !== file.id)]);
          await finish(path);
          return file;
        } catch (err) { await finish(path, err instanceof UnconfirmedDocumentOperation); throw err; }
      }),
      edit: (id, title, category) => mutate(async () => {
        const file = await editDocument(userId, id, title, category);
        if (alive.current) setFiles(current => current.map(item => item.id === id ? file : item));
      }),
      remove: file => mutate(async () => {
        await journal.register(file.storage_path);
        try {
          await deleteDocumentRow(userId, file.id, file.storage_path);
          if (alive.current) setFiles(current => current.filter(item => item.id !== file.id));
        } catch (err) { await finish(file.storage_path, err instanceof UnconfirmedDocumentOperation); throw err; }
        return finish(file.storage_path);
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
