// AI-powered digitization: periodically sweeps an admin-configured folder of
// unregistered scans, sends each file to Gemini to read and classify it, then
// creates the document (auto-creating its type if none matches yet) and files
// the renamed copy under that type — the backlog-ingestion counterpart to
// autoScan.ts, which only ever matches files to documents that already exist.
import fs from 'fs';
import path from 'path';
import { DocumentRepository, DocumentTypeRepository, WorkflowRepository } from './repositories.js';
import { SettingsService, safeCopyFileSync, DocumentService } from './services.js';
import { isJunkFile } from './autoScan.js';
import { hashFile, loadCache, saveCacheEntry } from './fileHashCache.js';
import { uploadFileToGemini, deleteGeminiFile, truncatePdfToFirstPages } from './geminiFileUpload.js';

const SWEEP_INTERVAL_MS = 60_000;
const PROCESSED_SUBDIR = 'da_so_hoa';
const DIGITIZE_CACHE_FILENAME = '.ai_digitize_cache.json';
const SUPPORTED_EXTS = ['.jpg', '.jpeg', '.png', '.pdf'];
const CONFIDENTIALITY_VALUES = ['Thường', 'Mật', 'Tối mật'];

function slugify(input: string, fallback: string): string {
  return input
    .toString()
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || fallback;
}

function mimeTypeFor(ext: string): string {
  switch (ext) {
    case '.jpg':
    case '.jpeg': return 'image/jpeg';
    case '.png': return 'image/png';
    case '.pdf': return 'application/pdf';
    default: return 'application/octet-stream';
  }
}

interface GeminiResult {
  documentTypeLabel: string;
  documentNumber?: string;
  title: string;
  dateIssued: string;
  sender?: string;
  confidentiality?: string;
  signerName?: string;
  signerTitle?: string;
  receiver?: string;
  extractedText?: string;
}

async function callGemini(filePath: string, apiKey: string, model: string): Promise<GeminiResult> {
  const ext = path.extname(filePath).toLowerCase();
  const mimeType = mimeTypeFor(ext);
  // Company policy: AI never reads past page 2 of a document — for a PDF,
  // enforce this by actually cutting the file down before it's ever sent,
  // not just asking the model nicely to ignore the rest.
  const fileBytes = ext === '.pdf'
    ? await truncatePdfToFirstPages(fs.readFileSync(filePath))
    : fs.readFileSync(filePath);
  const fileUri = await uploadFileToGemini(fileBytes, path.basename(filePath), apiKey, mimeType);
  try {
    return await callGeminiWithFileUri(fileUri, mimeType, apiKey, model);
  } finally {
    await deleteGeminiFile(fileUri, apiKey);
  }
}

async function callGeminiWithFileUri(fileUri: string, mimeType: string, apiKey: string, model: string): Promise<GeminiResult> {
  const todayStr = new Date().toISOString().split('T')[0];
  const prompt = `Bạn là trợ lý số hóa văn thư lưu trữ theo chuẩn ISO 15489. Đọc nội dung tài liệu đính kèm và trả về đúng JSON theo schema, dùng tiếng Việt cho các trường nội dung.

Các trường "documentTypeLabel", "documentNumber", "title", "dateIssued", "sender", "confidentiality", "signerName", "signerTitle", "receiver" CHỈ được xác định dựa trên nội dung TRANG ĐẦU TIÊN và phần chữ ký/nơi nhận ở CUỐI tài liệu (nơi thường có quốc hiệu, số hiệu, trích yếu, nơi gửi, ngày tháng, chữ ký, nơi nhận) — tuyệt đối không lấy hay chép nội dung từ các trang nội dung giữa vào những trường này, kể cả khi thiếu thông tin (để trống thay vì suy luận). "title"/"sender"/"signerName"/"signerTitle" phải ngắn gọn (một dòng), không phải một đoạn văn.

"documentTypeLabel" là tên loại văn bản ngắn gọn, thông dụng (ví dụ: Hóa đơn, Hợp đồng, Biên bản, Công văn, Quyết định, Báo cáo, Chứng từ...). Nếu không xác định được ngày ban hành trên tài liệu, dùng ngày hôm nay (${todayStr}).

"documentNumber" là SỐ HIỆU VĂN BẢN đã in/viết sẵn trên chính tài liệu (ví dụ "407/2026/CV-IIG-HCM", "15/QĐ-UBND") — chép lại NGUYÊN VĂN, không tự đặt số mới, không suy luận. Để trống nếu tài liệu không có số hiệu nào hoặc không đọc rõ được.

"signerName" là họ tên người ký ghi ở phần chữ ký cuối văn bản (ví dụ "Nguyễn Văn A"), "signerTitle" là chức vụ của người đó ghi kèm (ví dụ "Giám đốc", "Trưởng phòng Hành chính"). "receiver" là danh sách "Nơi nhận" liệt kê ở cuối văn bản (các cơ quan/đơn vị nhận được văn bản này), giữ nguyên định dạng nhiều dòng nếu có. Để trống bất kỳ trường nào trong 3 trường này nếu tài liệu không có.

"extractedText" là ngoại lệ duy nhất: lấy toàn bộ nội dung văn bản trích xuất được từ TẤT CẢ các trang, dùng để tìm kiếm sau này.`;

  const body = {
    contents: [{
      parts: [
        { file_data: { mime_type: mimeType, file_uri: fileUri } },
        { text: prompt }
      ]
    }],
    generationConfig: {
      // Without this, the API's default output-length cap can truncate
      // "extractedText" partway through a multi-page document — the content
      // fields before it in the schema come out fine either way, which is
      // why only the full-text transcription looked cut short.
      maxOutputTokens: 65536,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          documentTypeLabel: { type: 'STRING' },
          documentNumber: { type: 'STRING' },
          title: { type: 'STRING' },
          dateIssued: { type: 'STRING' },
          sender: { type: 'STRING' },
          confidentiality: { type: 'STRING', enum: CONFIDENTIALITY_VALUES },
          signerName: { type: 'STRING' },
          signerTitle: { type: 'STRING' },
          receiver: { type: 'STRING' },
          extractedText: { type: 'STRING' }
        },
        required: ['documentTypeLabel', 'title', 'dateIssued']
      }
    }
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
  const textPart = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!textPart) throw new Error('Gemini không trả về nội dung hợp lệ');
  return JSON.parse(textPart);
}

// Finds a document type whose label already matches (accent/case-insensitive)
// what Gemini returned, or creates a new one — company-wide, per how this
// feature was scoped (an Admin-run background sweep, not tied to a department).
async function resolveOrCreateDocType(label: string): Promise<any> {
  const types = (await DocumentTypeRepository.getAll()) as any[];
  const normalized = slugify(label, 'tai_lieu');
  const existing = types.find(t => slugify(t.label, '') === normalized);
  if (existing) return existing;

  const baseId = normalized.toUpperCase();
  let id = baseId;
  let suffix = 1;
  while (types.some(t => t.id === id)) {
    id = `${baseId}_${++suffix}`;
  }
  const newType = {
    id,
    label,
    prefix: normalized.slice(0, 3).toUpperCase() || 'TL',
    defaultFolder: normalized,
    storagePath: '',
    idSyntax: '{TYPE}/{SEQ}/{YYYY}',
    lastSequence: 0,
    departmentId: null,
    requiresNumber: true
  };
  await DocumentTypeRepository.create(newType);
  return newType;
}

function normalizeTextForDedup(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9]/g, '');
}

// Unlike autoScan.ts (which only ever updates a document it already matched
// by number, and skips when the re-scanned content is identical), this
// sweep creates a brand-new document for every file it reads — so if the
// same physical page is swept twice (an overlapping sweep that slipped
// through, or a crash between creating the document and moving the file),
// nothing would normally stop it from creating a second, duplicate record.
function findDuplicateByContent(extractedText: string, docs: any[]): any | null {
  const normalized = normalizeTextForDedup(extractedText);
  if (!normalized) return null;
  return docs.find(d => d.ocr_text && normalizeTextForDedup(d.ocr_text) === normalized) || null;
}

function moveToProcessed(folder: string, fileName: string) {
  const dir = path.join(folder, PROCESSED_SUBDIR);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  try {
    fs.renameSync(path.join(folder, fileName), path.join(dir, fileName));
  } catch (err) {
    console.error(`Digitize: không thể chuyển file "${fileName}" vào thư mục đã xử lý:`, err);
  }
}

async function processFile(folder: string, fileName: string, apiKey: string, model: string, defaultTypeId?: string): Promise<void> {
  const ext = path.extname(fileName).toLowerCase();
  if (!SUPPORTED_EXTS.includes(ext)) return;

  const sourcePath = path.join(folder, fileName);

  // Skip the (billed) Gemini call entirely when this exact file's bytes were
  // already digitized before — catches a repeat scan or a stray duplicate
  // file sitting in the folder without spending an API call to find out.
  const hash = hashFile(sourcePath);
  const cachePath = path.join(folder, DIGITIZE_CACHE_FILENAME);
  if (loadCache(cachePath)[hash] !== undefined) {
    moveToProcessed(folder, fileName);
    return;
  }

  const result = await callGemini(sourcePath, apiKey, model);
  saveCacheEntry(cachePath, hash, '1');

  const existingDocs = (await DocumentRepository.getAll({})) as any[];
  const duplicate = findDuplicateByContent(result.extractedText || '', existingDocs);
  if (duplicate) {
    // Same content already recorded under another document (a re-scan of
    // the same page, or a sweep that processed this file before) — the
    // file's done its job, clear it out without creating a second record.
    moveToProcessed(folder, fileName);
    return;
  }

  // When the admin has pinned this scan folder to a specific existing type
  // (e.g. a folder that's known in advance to be entirely "Công văn đi"),
  // skip the AI's own guess entirely — it has no way to know which of several
  // similarly-labeled types already in use is the "right" one, and guessing
  // wrong splits what should be one numbering series into two.
  const docType = defaultTypeId
    ? (await DocumentTypeRepository.getAll() as any[]).find(t => t.id === defaultTypeId)
      ?? await resolveOrCreateDocType(result.documentTypeLabel || 'Tài liệu khác')
    : await resolveOrCreateDocType(result.documentTypeLabel || 'Tài liệu khác');

  const now = new Date();
  // Prefer the real số hiệu văn bản already printed on the page — only fall
  // back to auto-generating one from the type's own sequence when the
  // document doesn't have one (e.g. a form/receipt with no reference number),
  // otherwise every digitized paper would be recorded under a number that
  // doesn't match what's actually written on it.
  const extractedNumber = (result.documentNumber || '').trim();
  let seq: number | null = null;
  let number: string;
  if (extractedNumber) {
    number = extractedNumber;
  } else {
    seq = (docType.lastSequence || 0) + 1;
    const syntax = docType.idSyntax || '{TYPE}/{SEQ}/{YYYY}';
    number = syntax
      .replace(/{TYPE}/g, docType.prefix || docType.id)
      .replace(/{SEQ}/g, seq.toString().padStart(3, '0'))
      .replace(/{YYYY}/g, now.getFullYear().toString())
      .replace(/{YY}/g, now.getFullYear().toString().slice(-2));
  }

  const storageRoot = process.env.STORAGE_PATH || path.join(process.cwd(), 'storage');
  const year = now.getFullYear().toString();
  const month = (now.getMonth() + 1).toString().padStart(2, '0');
  const typeDir = docType.defaultFolder || docType.id;
  const targetDir = path.join(storageRoot, year, month, typeDir);
  if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });

  const cleanNumber = number.replace(/\//g, '.');
  const destFileName = `${cleanNumber}_${Date.now()}${ext}`;
  // file_path stored on the document is always the web-servable "storage/..."
  // form (see server.ts's /storage static route) — independent of where
  // STORAGE_PATH actually points on disk, which is why the copy destination
  // below is built from targetDir (storageRoot-aware), not from this string.
  const relativePath = path.posix.join('storage', year, month, typeDir, destFileName);
  safeCopyFileSync(sourcePath, path.join(targetDir, destFileName));
  DocumentService.mirrorToTypeStoragePath(storageRoot, relativePath, docType.storagePath);

  const dateIssued = result.dateIssued && !isNaN(new Date(result.dateIssued).getTime())
    ? result.dateIssued
    : now.toISOString().split('T')[0];
  const confidentiality = CONFIDENTIALITY_VALUES.includes(result.confidentiality || '') ? result.confidentiality : 'Thường';

  // No acting user (this is a background sweep) — createdBy/departmentId
  // stay null, same as any other admin-managed shared-pool document; the
  // isAdmin bypass in canViewDocument means Admin always sees these, which
  // is exactly the intended audience for a feature Admin configured.
  const docId = await DocumentRepository.create({
    number,
    title: result.title || fileName,
    type: docType.id,
    dateIssued,
    sender: result.sender || '',
    signerName: result.signerName || '',
    signerTitle: result.signerTitle || '',
    receiver: result.receiver || '',
    status: 'đã xử lý',
    file_path: relativePath,
    ocr_text: result.extractedText || '',
    confidentiality,
    departmentId: null,
    createdBy: null,
    digitizedByAI: true
  });

  if (seq !== null) {
    await DocumentTypeRepository.update(docType.id, { lastSequence: seq });
  }

  await WorkflowRepository.create({
    document_id: docId,
    assigned_to: null,
    action: 'Số hóa tự động bằng AI',
    status: 'đã xử lý',
    comment: `Đọc và phân loại tự động từ file "${fileName}" (${docType.label})`
  });

  moveToProcessed(folder, fileName);
}

// Each file costs a real Gemini call, so a sweep over any sizeable backlog
// will routinely take far longer than SWEEP_INTERVAL_MS — without this
// guard, setInterval would start an overlapping sweep that re-reads the
// same not-yet-moved files and creates duplicate documents (plus duplicate
// AI billing) for each one.
let sweepInProgress = false;

export async function runDigitizationSweep(): Promise<void> {
  if (sweepInProgress) return;
  sweepInProgress = true;
  try {
    const settings: any = await SettingsService.getSettings();
    if (!settings.digitizationEnabled) return;
    const apiKey = settings.geminiApiKey;
    if (!apiKey) return;
    const folder = settings.digitizationFolder;
    if (!folder || !fs.existsSync(folder)) return;

    const files = fs.readdirSync(folder, { withFileTypes: true })
      .filter(e => e.isFile() && !isJunkFile(e.name))
      .map(e => e.name);
    if (files.length === 0) return;

    for (const fileName of files) {
      try {
        await processFile(folder, fileName, apiKey, settings.geminiModel || 'gemini-2.5-flash', settings.digitizationDefaultTypeId || undefined);
      } catch (err) {
        console.error(`Digitize: lỗi khi xử lý file "${fileName}":`, err);
      }
    }
  } finally {
    sweepInProgress = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

// Same "always runs, checks the flag each tick" shape as autoScan's loop —
// toggling the feature in Settings takes effect on the next tick with no
// server restart needed.
export function startDigitizationLoop(): void {
  if (timer) return;
  timer = setInterval(() => {
    runDigitizationSweep().catch(err => console.error('Digitization sweep error:', err));
  }, SWEEP_INTERVAL_MS);
}
