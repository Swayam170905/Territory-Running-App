// True when localStorage accepts writes (private mode, full storage or a blocked WebView return false).
export function storageWritable(storage = globalThis.localStorage) {
  try { const key = 'tr.storage-check'; storage.setItem(key, '1'); storage.removeItem(key); return true; } catch { return false; }
}
