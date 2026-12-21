// Storage and metadata cannot be committed atomically. Keep an account-scoped
// recovery record before either operation and recheck the database before removing bytes.
type Entry = { path: string; readyAfter: number };
type Storage = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };
const recoveryDelay = 2 * 60 * 1000;

export function createRecoveryJournal(storage: Storage, userId: string, remove: (path: string) => Promise<void>, now = Date.now) {
  const key = `elivo.vault.cleanup.v1.${userId}`;
  async function read(): Promise<Entry[]> {
    const raw = await storage.getItem(key);
    if (!raw) return [];
    const entries: unknown = JSON.parse(raw);
    if (!Array.isArray(entries)) throw new Error('Document recovery storage is invalid.');
    return entries.map(value => {
      const entry = typeof value === 'string' ? { path: value, readyAfter: 0 } : value;
      if (!entry || typeof entry.path !== 'string' || !entry.path.startsWith(`${userId}/`) || !Number.isFinite(entry.readyAfter)) throw new Error('Document recovery storage is invalid.');
      return entry as Entry;
    });
  }
  function write(entries: Entry[]) { return storage.setItem(key, JSON.stringify(entries)); }
  return {
    async register(path: string) {
      if (!path.startsWith(`${userId}/`)) throw new Error('Document recovery path is invalid.');
      const entries = await read();
      await write([...entries.filter(entry => entry.path !== path), { path, readyAfter: now() + recoveryDelay }]);
    },
    async complete(path: string) {
      await write((await read()).map(entry => entry.path === path ? { ...entry, readyAfter: 0 } : entry));
    },
    async recover() {
      const remaining: Entry[] = [];
      for (const entry of await read()) {
        if (entry.readyAfter > now()) { remaining.push(entry); continue; }
        try { await remove(entry.path); }
        catch { remaining.push(entry); }
      }
      await write(remaining);
      return remaining.length === 0;
    },
  };
}
