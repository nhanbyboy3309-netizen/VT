// Background auto-scan: periodically sweeps the configured scan folder,
// matches each file to a document (by filename first, OCR content as
// fallback) and attaches it — the automated counterpart to the manual
// "Lấy file mới nhất từ máy quét" button in DocumentForm, except this one
// figures out *which* document a file belongs to instead of always taking
// whatever the user currently has open.
import fs from 'fs';
import path from 'path';
import Tesseract from 'tesseract.js';
import { PDFParse } from 'pdf-parse';
import { DocumentRepository, WorkflowRepository } from './repositories.js';
import { SettingsService, safeCopyFileSync } from './services.js';
import { hashFile, loadCache, saveCacheEntry } from './fileHashCache.js';
import { uploadFileToGemini, deleteGeminiFile, truncatePdfToFirstPages } from './geminiFileUpload.js';

const OCR_CACHE_FILENAME = '.ai_ocr_cache.json';
// Below this length, a PDF's embedded text layer is treated as "not really
// there" (e.g. just a couple of stray characters) rather than a genuine
// digital text layer worth trusting over an AI read.
const MIN_USABLE_PDF_TEXT_LENGTH = 20;

const AUTO_SCAN_INTERVAL_MS = 30_000;
const PROCESSED_SUBDIR = 'da_xu_ly';
const OCR_EXTS = ['.jpg', '.jpeg', '.png'];

// Windows/network-share housekeeping files (thumbnail cache, folder config)
// are not scans — without this filter they sit in the pending list forever
// since nothing will ever match them, and digitize.ts would waste a Gemini
// call trying to read one as a document.
const JUNK_FILE_NAMES = new Set(['thumbs.db', 'desktop.ini', '.ds_store']);
export function isJunkFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return JUNK_FILE_NAMES.has(lower) || lower.startsWith('.') || lower.startsWith('~$');
}

function normalizeForMatch(s: string): string {
  // NFD-decompose so accented Vietnamese letters split into base + combining
  // mark, then the alphanumeric-only filter drops the marks along with every
  // other separator — no need to target the combining-mark range explicitly.
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9]/g, '');
}

// "1.0" -> "1.1", "1.2" -> "1.3". Falls back to "1.1" for anything that
// doesn't look like a decimal version.
function incrementVersion(version: string): string {
  const m = String(version || '1.0').match(/^(.*?)(\d+)\.(\d+)$/);
  if (!m) return '1.1';
  return `${m[1]}${m[2]}.${parseInt(m[3], 10) + 1}`;
}

// pdf-parse inserts a "-- N of M --" separator between pages regardless of
// whether a page actually has any text — a pure-image scan (the common
// case here) comes back as nothing but these separators strung together,
// which would otherwise read as "found a text layer" once it has enough
// pages to clear the length threshold, even though there's no real content.
function stripPdfPageMarkers(text: string): string {
  return text.replace(/--\s*\d+\s*of\s*\d+\s*--/g, '').trim();
}

// Many scanners already embed a searchable text layer when they save to
// PDF — reading that costs nothing and needs no network call at all, so
// it's always worth trying before paying for an AI read.
async function extractPdfTextLocally(filePath: string): Promise<string> {
  const parser = new PDFParse({ data: fs.readFileSync(filePath) });
  try {
    const result = await parser.getText();
    return stripPdfPageMarkers(result.text || '');
  } catch (err) {
    console.error('Auto-scan: lỗi đọc lớp chữ PDF cục bộ:', err);
    return '';
  } finally {
    await parser.destroy();
  }
}

async function extractPdfTextViaGemini(filePath: string, apiKey: string, model: string): Promise<string> {
  // Company policy: AI never reads past page 2 of a document — cut the file
  // down before it's ever sent, not just asked nicely to ignore the rest.
  const truncatedBytes = await truncatePdfToFirstPages(fs.readFileSync(filePath));
  const fileUri = await uploadFileToGemini(truncatedBytes, path.basename(filePath), apiKey, 'application/pdf');
  try {
    const body = {
      contents: [{
        parts: [
          { file_data: { mime_type: 'application/pdf', file_uri: fileUri } },
          { text: 'Trích xuất nguyên văn toàn bộ nội dung chữ trong tài liệu này, không tóm tắt, không diễn giải, không thêm bình luận.' }
        ]
      }],
      // Without this, the API's default output-length cap can truncate the
      // transcription partway through a multi-page document.
      generationConfig: { maxOutputTokens: 65536 }
    };
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API lỗi (${res.status}): ${errText.slice(0, 300)}`);
    }
    const data: any = await res.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } finally {
    await deleteGeminiFile(fileUri, apiKey);
  }
}

// Tesseract only reads images — a scanner that outputs PDF (the common
// case) would otherwise never get a content-based match at all, only
// filename matching. For PDFs: try the free local text layer first, and
// only pay for an AI read (at most once per distinct file, via the hash
// cache) when the PDF turns out to be a pure image scan with no text layer.
async function extractText(filePath: string, settings: any, scanFolder: string): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();
  if (OCR_EXTS.includes(ext)) {
    try {
      const { data: { text } } = await Tesseract.recognize(filePath, 'vie');
      return text || '';
    } catch (err) {
      console.error('Auto-scan OCR error:', err);
      return '';
    }
  }
  if (ext === '.pdf') {
    const localText = await extractPdfTextLocally(filePath);
    if (localText.length >= MIN_USABLE_PDF_TEXT_LENGTH) return localText;

    if (!settings.geminiApiKey) return '';
    try {
      const hash = hashFile(filePath);
      const cachePath = path.join(scanFolder, OCR_CACHE_FILENAME);
      const cache = loadCache(cachePath);
      if (cache[hash] !== undefined) return cache[hash];

      const aiText = await extractPdfTextViaGemini(filePath, settings.geminiApiKey, settings.geminiModel || 'gemini-2.5-flash');
      saveCacheEntry(cachePath, hash, aiText);
      return aiText;
    } catch (err) {
      console.error('Auto-scan: lỗi đọc nội dung PDF bằng AI:', err);
      return '';
    }
  }
  return '';
}

function findMatchByFilename(fileName: string, docs: any[]): any | null {
  const base = normalizeForMatch(path.basename(fileName, path.extname(fileName)));
  if (!base) return null;
  const exact = docs.find(d => d.number && normalizeForMatch(d.number) === base);
  if (exact) return exact;
  const partial = docs.find(d => d.number && base.includes(normalizeForMatch(d.number)));
  return partial || null;
}

function findMatchByOcrText(ocrText: string, docs: any[]): any | null {
  if (!ocrText.trim()) return null;
  const normalizedText = normalizeForMatch(ocrText);
  return docs.find(d => d.number && normalizedText.includes(normalizeForMatch(d.number))) || null;
}

function moveToProcessed(scanFolder: string, fileName: string) {
  const processedDir = path.join(scanFolder, PROCESSED_SUBDIR);
  if (!fs.existsSync(processedDir)) fs.mkdirSync(processedDir, { recursive: true });
  try {
    fs.renameSync(path.join(scanFolder, fileName), path.join(processedDir, fileName));
  } catch (err) {
    console.error(`Auto-scan: không thể chuyển file "${fileName}" vào thư mục đã xử lý:`, err);
  }
}

async function processScanFile(scanFolder: string, fileName: string, docs: any[], settings: any): Promise<void> {
  const sourcePath = path.join(scanFolder, fileName);

  let matched = findMatchByFilename(fileName, docs);
  let ocrText: string | null = null;

  // Reading PDF content via Gemini is a real, billed API call per file —
  // never worth making when there is no document with a number at all to
  // possibly match against (e.g. right after a bulk delete, or before any
  // document has been created yet). Without this guard, a backlog of
  // unmatched files would get re-sent to Gemini every single sweep forever.
  const hasMatchableDocs = docs.some(d => !!d.number);

  if (!matched) {
    if (!hasMatchableDocs) return; // nothing to possibly match — skip the AI call entirely
    ocrText = await extractText(sourcePath, settings, scanFolder);
    matched = findMatchByOcrText(ocrText, docs);
    if (!matched) return; // left in place — retried on the next sweep
  }

  if (ocrText === null) {
    ocrText = await extractText(sourcePath, settings, scanFolder);
  }

  const hadFileBefore = !!matched.fileUrl;
  const isDuplicate = hadFileBefore
    && !!matched.ocrText && !!ocrText
    && normalizeForMatch(ocrText) === normalizeForMatch(matched.ocrText);

  if (isDuplicate) {
    // Same content as what's already attached (a harmless re-scan) — file's
    // done its job, clear it out without touching the document.
    moveToProcessed(scanFolder, fileName);
    return;
  }

  const storageRoot = process.env.STORAGE_PATH || path.join(process.cwd(), 'storage');
  const now = new Date();
  const year = now.getFullYear().toString();
  const month = (now.getMonth() + 1).toString().padStart(2, '0');
  const targetDir = path.join(storageRoot, year, month, 'auto_scan');
  if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });

  const cleanNumber = (matched.number || 'DOC').replace(/\//g, '.');
  const ext = path.extname(fileName) || '.pdf';
  const destFileName = `${cleanNumber}_${Date.now()}${ext}`;
  // file_path stored on the document is always the web-servable "storage/..."
  // form (see server.ts's /storage static route) — independent of where
  // STORAGE_PATH actually points on disk, which is why the copy destination
  // below is built from targetDir (storageRoot-aware), not from this string.
  const relativePath = path.posix.join('storage', year, month, 'auto_scan', destFileName);
  safeCopyFileSync(sourcePath, path.join(targetDir, destFileName));

  // A genuine content change on a document that already had a file bumps
  // the ISO minor version; a first-time attach just fills in version 1.0 as-is.
  const newVersion = hadFileBefore ? incrementVersion(matched.version) : (matched.version || '1.0');

  await DocumentRepository.update(matched.id, {
    fileUrl: relativePath,
    ocrText: ocrText || matched.ocrText,
    version: newVersion,
    // The scanned (stamped) hard copy just landed — same rule as a manual
    // attach: having the file on record is what completes the document.
    status: 'đã xử lý',
    versions: [
      ...(matched.versions || []),
      {
        url: relativePath,
        timestamp: new Date().toISOString(),
        userName: 'Hệ thống (tự động quét)',
        userId: null,
        action: 'scan'
      }
    ]
  });

  await WorkflowRepository.create({
    document_id: matched.id,
    assigned_to: null,
    action: hadFileBefore ? 'Tự động cập nhật bản scan' : 'Tự động đính kèm bản scan — hoàn thành văn bản',
    status: 'đã xử lý',
    comment: hadFileBefore
      ? `Khớp tự động với file quét "${fileName}" — nội dung thay đổi, tăng phiên bản lên ${newVersion}`
      : `Khớp tự động với file quét "${fileName}"`
  });

  moveToProcessed(scanFolder, fileName);
}

// A sweep awaits OCR per file, so with enough pending files it can easily
// outrun its own 30s interval — without this guard, setInterval would start
// a second sweep on top of the first, and both would see the same
// not-yet-matched (or not-yet-moved) files and could double-attach them.
let sweepInProgress = false;

export async function runAutoScanSweep(): Promise<void> {
  if (sweepInProgress) return;
  sweepInProgress = true;
  try {
    const settings: any = await SettingsService.getSettings();
    if (!settings.autoScanEnabled) return;

    const scanFolder = settings.scanFolder || path.join(process.cwd(), 'scans');
    if (!fs.existsSync(scanFolder)) return;

    const files = fs.readdirSync(scanFolder, { withFileTypes: true })
      .filter(e => e.isFile() && !isJunkFile(e.name))
      .map(e => e.name);
    if (files.length === 0) return;

    const docs = (await DocumentRepository.getAll({})) as any[];

    for (const fileName of files) {
      try {
        await processScanFile(scanFolder, fileName, docs, settings);
      } catch (err) {
        console.error(`Auto-scan: lỗi khi xử lý file "${fileName}":`, err);
      }
    }
  } finally {
    sweepInProgress = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

// Always runs once started — each tick checks the settings flag itself, so
// toggling auto-scan on/off in Settings takes effect on the next tick
// without needing a server restart.
export function startAutoScanLoop(): void {
  if (timer) return;
  timer = setInterval(() => {
    runAutoScanSweep().catch(err => console.error('Auto-scan sweep error:', err));
  }, AUTO_SCAN_INTERVAL_MS);
}

// Whatever's still sitting directly in the scan folder (not yet moved into
// the processed subfolder) is, by construction, exactly what auto-scan has
// been unable to match — that's the admin-facing "pending" list.
export async function listPendingScanFiles(): Promise<{ name: string; mtime: string }[]> {
  const settings: any = await SettingsService.getSettings();
  const scanFolder = settings.scanFolder || path.join(process.cwd(), 'scans');
  if (!fs.existsSync(scanFolder)) return [];
  return fs.readdirSync(scanFolder, { withFileTypes: true })
    .filter(e => e.isFile() && !isJunkFile(e.name))
    .map(e => {
      const stat = fs.statSync(path.join(scanFolder, e.name));
      return { name: e.name, mtime: stat.mtime.toISOString() };
    })
    .sort((a, b) => new Date(b.mtime).getTime() - new Date(a.mtime).getTime());
}
