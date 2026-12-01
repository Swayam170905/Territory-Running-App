// Small device-local JSON store (not secrets, not synced) with a stable snapshot for useSyncExternalStore.
// Same pattern as runs/prefs.js: reads are sanitised, a failed write keeps the value in memory for this launch.
export function createLocalStore({ key, sanitize, storage: given }) {
  const listeners = new Set();
  let cache = null;
  const storage = () => given ?? globalThis.localStorage;
  function read() {
    try { return sanitize(JSON.parse(storage()?.getItem(key) || 'null')); } catch { return sanitize(null); }
  }
  function save(next) {
    const value = sanitize(next);
    try { storage()?.setItem(key, JSON.stringify(value)); } catch { /* Kept in memory for this launch. */ }
    cache = value;
    for (const listener of listeners) listener();
    return value;
  }
  return {
    key, read, save,
    update: patch => save({ ...(cache ?? read()), ...(typeof patch === 'function' ? patch(cache ?? read()) : patch) }),
    get: () => cache ??= read(),
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    reset() { cache = null; },
    clear() { try { storage()?.removeItem(key); } catch { /* Optional. */ } cache = null; for (const listener of listeners) listener(); },
  };
}
