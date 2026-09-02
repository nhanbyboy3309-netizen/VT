// Uploading via Gemini's File API instead of embedding the file as inline
// base64 in the generateContent request body — inline_data is capped at a
// fairly small total-request size, which a multi-page scanned PDF (several
// MB per page at scan resolution) can exceed with just 2-3 pages. The
// uploaded file auto-expires on Google's side anyway, but we still delete it
// right after use to not leave it lingering.
import { PDFDocument } from 'pdf-lib';

// Company policy: the AI is only ever allowed to read the first 2 pages of
// any document, regardless of how many pages it actually has — never send
// page 3 onward to Gemini at all, not just ask it to ignore them.
export const MAX_AI_READABLE_PAGES = 2;

export async function truncatePdfToFirstPages(fileBytes: Buffer, maxPages: number = MAX_AI_READABLE_PAGES): Promise<Buffer> {
  const src = await PDFDocument.load(fileBytes);
  const pageCount = src.getPageCount();
  if (pageCount <= maxPages) return fileBytes;

  const out = await PDFDocument.create();
  const indices = Array.from({ length: maxPages }, (_, i) => i);
  const pages = await out.copyPages(src, indices);
  pages.forEach(p => out.addPage(p));
  return Buffer.from(await out.save());
}

export async function uploadFileToGemini(fileBytes: Buffer, displayName: string, apiKey: string, mimeType: string): Promise<string> {
  const startRes = await fetch(`https://generativelanguage.googleapis.com/upload/v1beta/files?key=${apiKey}`, {
    method: 'POST',
    headers: {
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(fileBytes.length),
      'X-Goog-Upload-Header-Content-Type': mimeType,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ file: { display_name: displayName } })
  });
  if (!startRes.ok) {
    throw new Error(`Gemini upload (khởi tạo) lỗi (${startRes.status}): ${(await startRes.text()).slice(0, 300)}`);
  }
  const uploadUrl = startRes.headers.get('x-goog-upload-url');
  if (!uploadUrl) throw new Error('Gemini không trả về upload URL');

  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(fileBytes.length),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize'
    },
    body: fileBytes
  });
  if (!uploadRes.ok) {
    throw new Error(`Gemini upload lỗi (${uploadRes.status}): ${(await uploadRes.text()).slice(0, 300)}`);
  }
  const fileInfo: any = await uploadRes.json();
  const uri = fileInfo?.file?.uri;
  if (!uri) throw new Error('Gemini upload không trả về file URI');
  return uri;
}

// Best-effort cleanup — never worth failing the whole digitize/OCR call over.
export async function deleteGeminiFile(fileUri: string, apiKey: string): Promise<void> {
  try {
    await fetch(`${fileUri}?key=${apiKey}`, { method: 'DELETE' });
  } catch {
    // ignore — Google expires unused files on its own after a while anyway
  }
}
