// A tiny persisted hash -> value cache, used to avoid re-paying for a Gemini
// call on a file whose exact bytes were already sent before (the same scan
// re-swept after a crash, a re-save under a new name, a stray duplicate from
// the scanner). Deliberately separate from the main JSON "database" — this
// is disposable, per-folder bookkeeping, not data anyone needs to see.
import fs from 'fs';
import crypto from 'crypto';

export function hashFile(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

export function loadCache(cachePath: string): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  } catch {
    return {};
  }
}

export function saveCacheEntry(cachePath: string, hash: string, value: string): void {
  const cache = loadCache(cachePath);
  cache[hash] = value;
  try {
    fs.writeFileSync(cachePath, JSON.stringify(cache));
  } catch (err) {
    console.error('Lỗi khi lưu cache kết quả AI:', err);
  }
}
