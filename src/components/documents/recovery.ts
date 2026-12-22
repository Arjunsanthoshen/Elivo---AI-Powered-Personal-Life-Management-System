// Only deliberate deletions may schedule storage cleanup. Uploads whose
// metadata could not be saved must retain their bytes for recovery or retry.
type Entry = { path: string; documentId?: string; readyAfter: number; intent: 'delete' };
type Storage = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };
const recoveryDelay = 2 * 60 * 1000;
const documentIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createRecoveryJournal(storage: Storage, userId: string, remove: (path: string, documentId?: string) => Promise<void>, now = Date.now) {
  const key = `elivo.vault.cleanup.v1.${userId}`;
  async function read(): Promise<Entry[]> {
    const raw = await storage.getItem(key);
    if (!raw) return [];
    const entries: unknown = JSON.parse(raw);
    if (!Array.isArray(entries)) throw new Error('Document recovery storage is invalid.');
    return entries.flatMap(value => {
      const entry = typeof value === 'string' ? { path: value, readyAfter: 0 } : value;
      if (!entry || typeof entry.path !== 'string' || !entry.path.startsWith(`${userId}/`) || !Number.isFinite(entry.readyAfter)) throw new Error('Document recovery storage is invalid.');
      // Older entries did not distinguish failed uploads from explicit deletes.
      // Preserve their storage objects rather than risk deleting an upload.
      if (entry.intent !== 'delete') return [];
      if (entry.documentId !== undefined && (typeof entry.documentId !== 'string' || !documentIdPattern.test(entry.documentId))) throw new Error('Document recovery ID is invalid.');
      return [entry as Entry];
    });
  }
  function write(entries: Entry[]) { return storage.setItem(key, JSON.stringify(entries)); }
  return {
    async registerDeletion(path: string, documentId?: string) {
      if (!path.startsWith(`${userId}/`)) throw new Error('Document recovery path is invalid.');
      if (documentId !== undefined && !documentIdPattern.test(documentId)) throw new Error('Document recovery ID is invalid.');
      const entries = await read();
      await write([...entries.filter(entry => entry.path !== path || entry.documentId !== documentId), { path, documentId, readyAfter: now() + recoveryDelay, intent: 'delete' }]);
    },
    async complete(path: string, documentId?: string) {
      await write((await read()).map(entry => entry.path === path && entry.documentId === documentId ? { ...entry, readyAfter: 0 } : entry));
    },
    async recover() {
      const remaining: Entry[] = [];
      for (const entry of await read()) {
        if (entry.readyAfter > now()) { remaining.push(entry); continue; }
        try { await remove(entry.path, entry.documentId); }
        catch { remaining.push(entry); }
      }
      await write(remaining);
      return remaining.length === 0;
    },
  };
}
