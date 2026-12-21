import { DocumentRepository, UserRepository, WorkflowRepository, SettingsRepository, DocumentTypeRepository, StorageLocationRepository, DepartmentRepository, EditRequestRepository, DestructionRecordRepository } from './repositories.js';
import * as authz from './authz.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import Tesseract from 'tesseract.js';
import { exec } from 'child_process';
import XLSX from 'xlsx';

const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-key';

// fs.copyFileSync can throw EINVAL against certain virtual/cloud-synced
// filesystems (e.g. Google Drive's desktop mount) that don't support the
// native CopyFile acceleration Node tries to use for a fast path. A plain
// buffered read+write skips that native fast path entirely and works
// reliably everywhere, at the cost of holding the whole file in memory —
// acceptable here since these are individual scanned documents, not bulk data.
export function safeCopyFileSync(src: string, dest: string): void {
  fs.writeFileSync(dest, fs.readFileSync(src));
}

// Document.digitalLocation can hold several StorageFolder ids at once, but
// legacy records may still have it as a single plain string.
function toLocationArray(value: any): string[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function slugify(input: string, fallback: string): string {
  return input
    .toString()
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(new RegExp('[\\u0300-\\u036f]', 'g'), '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || fallback;
}

export class ImportService {
  static async importDocumentsFromExcel(filePath: string, user: any) {
    const workbook = XLSX.readFile(filePath);
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const data: any[] = XLSX.utils.sheet_to_json(sheet);

    const results = {
      total: data.length,
      success: 0,
      failed: 0,
      errors: [] as string[]
    };

    for (const row of data) {
      try {
        // Map Excel columns to database fields
        // Supporting common variations in column names
        const docData: any = {
          number: row['Số hiệu'] || row['Mã số'] || row['Số văn bản'] || row['number'],
          title: row['Tiêu đề'] || row['Tên văn bản'] || row['title'],
          type: row['Loại'] || row['Loại văn bản'] || row['type'],
          sender: row['Nơi ban hành'] || row['Cơ quan ban hành'] || row['sender'],
          receiver: row['Nơi nhận'] || row['receiver'],
          dateIssued: row['Ngày ban hành'] || row['dateIssued'],
          receivedDate: row['Ngày nhận'] || row['receivedDate'],
          physicalLocation: row['Vị trí vật lý'] || row['Kho'] || row['physicalLocation'],
          status: row['Trạng thái'] || row['status'] || 'chưa xử lý',
          fileUrl: row['Đường dẫn file'] || row['File'] || row['file_path'],
          confidentiality: row['Độ mật'] || row['Bảo mật'] || row['confidentiality'] || 'Thường',
          retentionPeriod: row['Thời hạn bảo quản'] || row['Thời hạn lưu trữ'] || row['retentionPeriod'] || 'Vĩnh viễn',
          version: row['Phiên bản'] || row['version'] || '1.0',
          isoStatus: row['Trạng thái ISO'] || row['isoStatus'] || 'Đang hiệu lực'
        };

        if (!docData.number || !docData.title || !docData.type) {
          results.failed++;
          results.errors.push(`Dòng có số hiệu "${docData.number || 'N/A'}": Thiếu thông tin bắt buộc (Mã số, Tiêu đề hoặc Loại).`);
          continue;
        }

        // Route through the same path a manually-created document takes —
        // this is what applies the type/department permission check, sets
        // departmentId + createdBy, and computes the shared-pool edit
        // window. Bypassing it (as a direct repository insert once did)
        // silently produced documents nobody but Admin could ever see again.
        await DocumentService.createDocument(docData, null, user);

        results.success++;
      } catch (err: any) {
        results.failed++;
        results.errors.push(`Dòng "${row['Mã số'] || row['Số hiệu'] || 'N/A'}": ${err.message}`);
      }
    }

    // Attempt to cleanup the uploaded excel file
    try { fs.unlinkSync(filePath); } catch (e) {}

    return results;
  }
}

export class SettingsService {
  static async getSettings() {
    const settings: any = await SettingsRepository.getAll();
    // Provide defaults if empty
    return {
      appName: settings.appName || 'Văn Thư Pro',
      orgName: settings.orgName || 'Cơ quan',
      idSyntax: settings.idSyntax || '{TYPE}/{SEQ}/{YYYY}',
      lastSequence: settings.lastSequence || 0,
      folderIdSyntax: settings.folderIdSyntax || 'HS/{SEQ}/{YYYY}',
      folderSequences: settings.folderSequences || {},
      editWindowHours: settings.editWindowHours ?? 4,
      storageRoot: settings.storageRoot || 'storage',
      storageStructure: settings.storageStructure || 'by_type',
      physicalLocations: settings.physicalLocations || ['Kho A', 'Kho B'],
      scanFolder: settings.scanFolder || 'C:/Scans',
      autoScanEnabled: settings.autoScanEnabled ?? false,
      digitizationEnabled: settings.digitizationEnabled ?? false,
      digitizationFolder: settings.digitizationFolder || '',
      // When set, every file the digitization sweep processes from
      // digitizationFolder is filed under this existing document type
      // instead of letting the AI guess/create one — see digitize.ts.
      digitizationDefaultTypeId: settings.digitizationDefaultTypeId || '',
      geminiModel: settings.geminiModel || 'gemini-2.5-flash',
      backupEnabled: settings.backupEnabled ?? false,
      backupFolder: settings.backupFolder || '',
      lastBackupAt: settings.lastBackupAt || null,
      autoUpdateEnabled: settings.autoUpdateEnabled ?? false,
      autoUpdateIntervalHours: settings.autoUpdateIntervalHours ?? 6,
      lastUpdateCheckAt: settings.lastUpdateCheckAt || null,
      lastAutoUpdateAt: settings.lastAutoUpdateAt || null,
      storageFolders: settings.storageFolders || [
        { id: 'cong_van_den', name: 'Công văn đến', physicalLocation: 'Kho A / Tủ 1' },
        { id: 'cong_van_di', name: 'Công văn đi', physicalLocation: 'Kho A / Tủ 2' },
        { id: 'quyet_dinh', name: 'Quyết định', physicalLocation: 'Kho B / Tủ 1' },
        { id: 'thong_bao', name: 'Thông báo', physicalLocation: 'Kho B / Tủ 2' },
        { id: 'van_ban_den', name: 'Văn bản đến bên ngoài', physicalLocation: 'Kho A / Tủ 3' }
      ],
      ...settings
    };
  }

  static async updateSettings(settings: any) {
    return await SettingsRepository.updateBatch(settings);
  }

  // Isolated from the general settings blob on purpose: geminiApiKey must
  // never round-trip through the client (GET /api/settings strips it), so
  // this only overwrites it when the admin actually typed a new one —
  // omitting apiKey here leaves whatever key is already stored untouched.
  static async updateDigitizationSettings(data: any) {
    await SettingsRepository.update('digitizationEnabled', !!data.enabled);
    if (data.folder !== undefined) await SettingsRepository.update('digitizationFolder', data.folder);
    if (data.defaultTypeId !== undefined) await SettingsRepository.update('digitizationDefaultTypeId', data.defaultTypeId);
    if (data.model) await SettingsRepository.update('geminiModel', data.model);
    if (data.apiKey) await SettingsRepository.update('geminiApiKey', data.apiKey);
  }

  static async updateBackupSettings(data: any) {
    await SettingsRepository.update('backupEnabled', !!data.enabled);
    if (data.folder !== undefined) await SettingsRepository.update('backupFolder', data.folder);
  }

  static async updateAutoUpdateSettings(data: any) {
    await SettingsRepository.update('autoUpdateEnabled', !!data.enabled);
    if (data.intervalHours !== undefined) await SettingsRepository.update('autoUpdateIntervalHours', Number(data.intervalHours) || 6);
  }

  static async getStorageFolder(id: string) {
    const settings: any = await this.getSettings();
    return (settings.storageFolders || []).find((f: any) => f.id === id) || null;
  }

  // Mã hồ sơ: same mechanism as a document number (idSyntax + an
  // auto-incrementing sequence), scoped per department so each department's
  // (or the shared pool's) dossiers number independently — see
  // DocumentService.createDocument's `number` computation for the sibling
  // logic this mirrors.
  static async generateFolderCode(departmentId: string | null | undefined): Promise<string> {
    const settings: any = await this.getSettings();
    const syntax = settings.folderIdSyntax || 'HS/{SEQ}/{YYYY}';
    const key = departmentId || 'SHARED';
    const sequences = settings.folderSequences || {};
    const seq = (sequences[key] || 0) + 1;
    await SettingsRepository.update('folderSequences', { ...sequences, [key]: seq });
    const now = new Date();
    return syntax
      .replace(/{SEQ}/g, seq.toString().padStart(3, '0'))
      .replace(/{YYYY}/g, now.getFullYear().toString())
      .replace(/{YY}/g, now.getFullYear().toString().slice(-2))
      .replace(/{MM}/g, (now.getMonth() + 1).toString().padStart(2, '0'));
  }

  static async addStorageFolder(folder: any) {
    const settings: any = await this.getSettings();
    const folders = settings.storageFolders || [];
    if (folders.some((f: any) => f.id === folder.id)) {
      throw new Error('Thư mục lưu trữ này đã tồn tại');
    }
    const code = await this.generateFolderCode(folder.departmentId || null);
    const saved = { ...folder, code };
    await SettingsRepository.update('storageFolders', [...folders, saved]);
    return saved;
  }

  // One-time backfill for folders created before mã hồ sơ existed — called
  // once at server startup (see server.ts), not on every getSettings() read.
  static async backfillFolderCodes() {
    const settings: any = await this.getSettings();
    const folders = settings.storageFolders || [];
    if (!folders.some((f: any) => !f.code)) return;
    const updated = [];
    for (const f of folders) {
      updated.push(f.code ? f : { ...f, code: await this.generateFolderCode(f.departmentId || null) });
    }
    await SettingsRepository.update('storageFolders', updated);
  }

  static async updateStorageFolder(id: string, patch: any) {
    const settings: any = await this.getSettings();
    const folders = settings.storageFolders || [];
    const idx = folders.findIndex((f: any) => f.id === id);
    if (idx === -1) throw new Error('Không tìm thấy thư mục lưu trữ');
    // code is server-authoritative, same as a document's number — immutable
    // once generated, regardless of what a client sends in the patch.
    const updated = { ...folders[idx], ...patch, id: folders[idx].id, code: folders[idx].code };
    folders[idx] = updated;
    await SettingsRepository.update('storageFolders', folders);
    return updated;
  }

  static async deleteStorageFolder(id: string) {
    const settings: any = await this.getSettings();
    const folders = (settings.storageFolders || []).filter((f: any) => f.id !== id);
    await SettingsRepository.update('storageFolders', folders);
  }

  // ISO 15489 "đóng hồ sơ": a closed StorageFolder must stay immutable, so
  // this is enforced here — the one place both createDocument and
  // updateDocument go through — rather than only hiding the option in the UI.
  static async assertFoldersOpen(folderIds: string[]) {
    if (!folderIds.length) return;
    const settings: any = await this.getSettings();
    const folders = settings.storageFolders || [];
    for (const id of folderIds) {
      const folder = folders.find((f: any) => f.id === id);
      if (folder?.closedAt) {
        throw new Error(`Hồ sơ "${folder.name}" đã đóng, không thể gắn thêm văn bản.`);
      }
    }
  }

  static async uploadLogo(file: any) {
    const storageRoot = process.env.STORAGE_PATH || path.join(process.cwd(), 'storage');
    const logoDir = path.join(storageRoot, 'branding');
    if (!fs.existsSync(logoDir)) {
      fs.mkdirSync(logoDir, { recursive: true });
    }

    const fileName = `logo_${Date.now()}_${file.originalname}`;
    const targetPath = path.join(logoDir, fileName);
    safeCopyFileSync(file.path, targetPath);
    fs.unlinkSync(file.path);

    const logoUrl = `/storage/branding/${fileName}`;
    await SettingsRepository.update('logoUrl', logoUrl);
    return logoUrl;
  }
}

export class DocumentTypeService {
  static async listTypes() {
    return await DocumentTypeRepository.getAll();
  }

  static async addType(type: any) {
    return await DocumentTypeRepository.create(type);
  }

  static async updateType(id: string, type: any) {
    return await DocumentTypeRepository.update(id, type);
  }

  static async deleteType(id: string) {
    return await DocumentTypeRepository.delete(id);
  }

  static async incrementSequence(id: string) {
    const types = (await DocumentTypeRepository.getAll()) as any[];
    const type = types.find(t => t.id === id);
    if (type) {
      const nextSeq = (type.lastSequence || 0) + 1;
      await DocumentTypeRepository.update(id, { lastSequence: nextSeq });
      return nextSeq;
    }
    return 0;
  }
}

export class StorageLocationService {
  static async listAll() {
    return await StorageLocationRepository.getAll();
  }

  static async addNode(node: any) {
    const existing = (await StorageLocationRepository.getAll()) as any[];
    const id = slugify(node.name || 'vi_tri', 'vi_tri');
    let uniqueId = id;
    let suffix = 1;
    while (existing.some(n => n.id === uniqueId)) {
      uniqueId = `${id}_${++suffix}`;
    }
    await StorageLocationRepository.create({
      id: uniqueId,
      name: node.name,
      parentId: node.parentId || null,
      // Only root nodes carry a department scope — a child inherits it from
      // its ancestor, so this is ignored (and irrelevant) for non-root adds.
      departmentId: node.parentId ? null : (node.departmentId || null)
    });
    return uniqueId;
  }

  static async updateNode(id: string, node: any) {
    return await StorageLocationRepository.update(id, node);
  }

  static async deleteNode(id: string) {
    return await StorageLocationRepository.delete(id);
  }
}

export class DepartmentService {
  static async listAll() {
    return await DepartmentRepository.getAll();
  }

  static async addDepartment(name: string) {
    const existing = (await DepartmentRepository.getAll()) as any[];
    const id = slugify(name || 'phong_ban', 'phong_ban');
    let uniqueId = id;
    let suffix = 1;
    while (existing.some(d => d.id === uniqueId)) {
      uniqueId = `${id}_${++suffix}`;
    }
    await DepartmentRepository.create({ id: uniqueId, name });
    return uniqueId;
  }

  static async renameDepartment(id: string, name: string) {
    return await DepartmentRepository.update(id, { name });
  }

  static async deleteDepartment(id: string) {
    return await DepartmentRepository.delete(id);
  }
}

export class EditRequestService {
  // A pending edit request is how a Nhân viên gets back into a shared/company
  // document once their free-edit window has closed or a scan locked it —
  // only the person who registered the document may ask, and only an Admin
  // may grant it (see server.ts route guards).
  static async create(documentId: number, reason: string, user: any) {
    const doc: any = await DocumentRepository.getById(documentId);
    if (!doc) throw new Error('Không tìm thấy văn bản');
    if (doc.createdBy !== user.id) throw new Error('Bạn không có quyền yêu cầu chỉnh sửa văn bản này');
    return await EditRequestRepository.create({ documentId, requestedBy: user.id, reason });
  }

  static async listAll() {
    return await EditRequestRepository.getAll();
  }

  static async resolve(id: number, approve: boolean, resolvedBy: any) {
    const req: any = await EditRequestRepository.getById(id);
    if (!req) throw new Error('Không tìm thấy yêu cầu');
    if (req.status !== 'pending') throw new Error('Yêu cầu này đã được xử lý trước đó');

    await EditRequestRepository.resolve(id, approve ? 'approved' : 'rejected', resolvedBy.id);

    if (approve) {
      const settings: any = await SettingsService.getSettings();
      const hours = settings.editWindowHours ?? 4;
      const unlockedUntil = new Date(Date.now() + hours * 3600 * 1000).toISOString();
      await DocumentRepository.update(req.documentId, { unlockedUntil });
    }
    return true;
  }
}

export class AuthService {
  static async login(username, password) {
    const user: any = await UserRepository.getByUsername(username);
    if (!user) throw new Error('User not found');

    const isValid = await bcrypt.compare(password, user.password);
    if (!isValid) throw new Error('Invalid password');

    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role, departmentId: user.departmentId || null },
      JWT_SECRET,
      { expiresIn: '24h' }
    );
    return {
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        full_name: user.full_name,
        departmentId: user.departmentId || null
      }
    };
  }

  static async register(userData: any) {
    const hashedPassword = await bcrypt.hash(userData.password, 10);
    return await UserRepository.create({ ...(userData as any), password: hashedPassword });
  }

  static async listUsers() {
    return await UserRepository.getAll();
  }

  // A lighter, non-admin-gated listing for picking who to assign a document
  // to — scoped to the caller's own department (Admin sees everyone), since
  // that's the only slice of colleagues relevant to hand a document to.
  static async listAssignableUsers(user: any) {
    const all = (await UserRepository.getAll()) as any[];
    if (authz.isAdmin(user)) return all;
    return all.filter((u: any) => u.departmentId === user.departmentId);
  }

  static async deleteUser(id: any) {
    return await UserRepository.delete(id);
  }
}

export class DocumentService {
  // `user` is optional so the few call sites that legitimately need the raw,
  // unfiltered list (QR lookups, sequence bookkeeping) can omit it; every
  // route that returns documents to a logged-in user must pass it.
  static async listDocuments(filters: any = {}, user?: any) {
    const docs = (await DocumentRepository.getAll(filters)) as any[];
    if (!user) return docs;
    return docs.filter(d => authz.canViewDocument(user, d));
  }

  static async getDocument(id: any, user?: any) {
    const doc: any = await DocumentRepository.getById(id);
    if (!doc) throw new Error('Document not found');
    if (user && !authz.canViewDocument(user, doc)) {
      throw new Error('Bạn không có quyền xem văn bản này');
    }
    const history = await WorkflowRepository.getByDocumentId(id);
    return { ...(doc as any), history };
  }

  // Resolves the final on-disk relative path for a document's attached file,
  // however it arrived: a fresh multipart upload, a file the scan-folder flow
  // already dropped in storage/temp, or an already-stored path (e.g. the user
  // reverted to an older version and nothing new needs copying). The
  // timestamp in the filename keeps every upload as its own file on disk —
  // without it, re-uploading under the same document number would silently
  // overwrite the previous file, making version history impossible to restore.
  static async resolveFilePath(docData: any, file: any, typeDir: string): Promise<string> {
    const storageRoot = process.env.STORAGE_PATH || path.join(process.cwd(), 'storage');
    let file_path = '';

    if (file) {
      const now = new Date();
      const year = now.getFullYear();
      const month = (now.getMonth() + 1).toString().padStart(2, '0');

      const targetDir = path.join(storageRoot, year.toString(), month, typeDir);
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }

      const cleanNumber = (docData.number || 'DOC').replace(/\//g, '.');
      const ext = path.extname(file.originalname) || '.pdf';
      const fileName = `${cleanNumber}_${Date.now()}${ext}`;

      const relativePath = path.posix.join('storage', year.toString(), month, typeDir, fileName);
      file_path = relativePath;
      safeCopyFileSync(file.path, path.join(storageRoot, '..', file_path));
      fs.unlinkSync(file.path); // remove temp file
    } else if (docData.fileUrl && docData.fileUrl.includes('/storage/temp/')) {
      // Move from temp to actual storage
      const tempUrl = docData.fileUrl;
      // tempUrl is the web-servable "/storage/temp/..." form; the file
      // physically lives under storageRoot (STORAGE_PATH-aware), not
      // necessarily under process.cwd() — strip the leading "storage/"
      // segment and rejoin against storageRoot instead of assuming they match.
      const tempRelative = (tempUrl.startsWith('/') ? tempUrl.substring(1) : tempUrl).replace(/^storage[\\/]/, '');
      const tempPath = path.join(storageRoot, tempRelative);
      if (fs.existsSync(tempPath)) {
        const now = new Date();
        const year = now.getFullYear();
        const month = (now.getMonth() + 1).toString().padStart(2, '0');
        const targetDir = path.join(storageRoot, year.toString(), month, typeDir);

        if (!fs.existsSync(targetDir)) {
          fs.mkdirSync(targetDir, { recursive: true });
        }

        const cleanNumber = (docData.number || 'DOC').replace(/\//g, '.');
        const ext = path.extname(tempPath) || '.jpg';
        const fileName = `${cleanNumber}_${Date.now()}${ext}`;

        const relativePath = path.posix.join('storage', year.toString(), month, typeDir, fileName);
        file_path = relativePath;
        fs.renameSync(tempPath, path.join(targetDir, fileName));
      }
    } else if (docData.fileUrl && !docData.fileUrl.startsWith('blob:')) {
      // A blob: URL is a browser-memory-only preview that was never actually
      // uploaded (e.g. the form's file input changed but nothing was sent) —
      // there is nothing real to point at, so it's treated as "no file".
      file_path = docData.fileUrl.startsWith('/') ? docData.fileUrl.substring(1) : docData.fileUrl;
    }

    return file_path;
  }

  // A document type's own "Đường dẫn thư mục lưu trữ số" (DocumentTypeConfig
  // .storagePath, set via Cấu hình > Loại văn bản — e.g. a separate drive
  // like "D:/BienBanToaNha") is an ADDITIONAL mirror copy, never a
  // replacement for the canonical copy under STORAGE_PATH: every other piece
  // of this app (static /storage serving, OCR, search, backup, delete) only
  // ever looks at the canonical path, so this can't break anything existing
  // if it fails — it's best-effort and swallows its own errors.
  static mirrorToTypeStoragePath(storageRoot: string, fileRelPath: string, storagePath: string | null | undefined): void {
    if (!storagePath || !fileRelPath) return;
    try {
      const sourceAbs = path.join(storageRoot, fileRelPath.replace(/^storage[\\/]/, ''));
      if (!fs.existsSync(sourceAbs)) return;
      const destDir = path.isAbsolute(storagePath) ? storagePath : path.join(storageRoot, storagePath);
      if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
      safeCopyFileSync(sourceAbs, path.join(destDir, path.basename(fileRelPath)));
    } catch (err) {
      console.error('Lỗi khi tạo bản sao vào thư mục lưu trữ riêng của loại văn bản:', err);
    }
  }

  // req.user only carries the JWT payload (id/username/role) — full_name lives
  // in the user record, so version history needs an explicit lookup to avoid
  // showing the bare login name instead of the display name shown elsewhere.
  static async resolveFullName(user: any): Promise<string> {
    if (user.full_name) return user.full_name;
    try {
      const record: any = await UserRepository.getByUsername(user.username);
      return record?.full_name || user.username || 'Hệ thống';
    } catch {
      return user.username || 'Hệ thống';
    }
  }

  static async runOcrIfImage(file_path: string): Promise<string> {
    const storageRoot = process.env.STORAGE_PATH || path.join(process.cwd(), 'storage');
    const fullFilePath = file_path ? path.join(storageRoot, file_path.replace(/^storage[\\/]/, '')) : '';
    if (fullFilePath && fs.existsSync(fullFilePath)) {
      const ext = path.extname(fullFilePath).toLowerCase();
      if (ext === '.jpg' || ext === '.png' || ext === '.jpeg') {
        try {
          const { data: { text } } = await Tesseract.recognize(fullFilePath, 'vie');
          return text;
        } catch (err) {
          console.error('OCR Error:', err);
        }
      }
    }
    return '';
  }

  static async createDocument(docData: any, file: any, user: any) {
    // Fetch type info for folder selection
    const types = (await DocumentTypeService.listTypes()) as any[];
    const docType = types.find(t => t.id === docData.type);
    // Without this, an unrecognized/typo'd docData.type (docType undefined)
    // makes canCreateWithType fall through its "shared pool" branch
    // (`!docType?.departmentId` is true when docType itself is undefined) and
    // let ANY authenticated user — any department, even none — create a
    // document under a made-up type that bypasses department scoping and
    // the server-side number generator entirely.
    if (!docType) {
      throw new Error('Loại văn bản không tồn tại hoặc đã bị xoá');
    }
    if (!authz.canCreateWithType(user, docType)) {
      throw new Error('Bạn không có quyền tạo văn bản thuộc loại này');
    }
    await SettingsService.assertFoldersOpen(toLocationArray(docData.digitalLocation));
    const typeDir = docType?.defaultFolder || docData.type || 'other';

    // A type scoped to a department makes the document that department's; a
    // type with no department is the admin-managed shared/company pool, in
    // which case a non-admin creator only gets a bounded edit window.
    const departmentId = docType?.departmentId || null;
    let editableUntil: string | null = null;
    if (!departmentId) {
      const settings: any = await SettingsService.getSettings();
      const hours = settings.editWindowHours ?? 4;
      editableUntil = new Date(Date.now() + hours * 3600 * 1000).toISOString();
    }

    // Attaching a scan is what completes a document (see status below), so it
    // carries the same narrower permission as completing one: self-service
    // for a department's own staff, Admin-only for the shared/company pool.
    // Checked before resolveFilePath actually copies anything into storage.
    const attachingFile = !!file || (docData.fileUrl && !docData.fileUrl.startsWith('blob:'));
    if (attachingFile && !authz.canCompleteDocument(user, { departmentId })) {
      throw new Error(departmentId
        ? 'Bạn không có quyền đính kèm bản scan cho văn bản của phòng ban khác'
        : 'Chỉ quản trị viên được phép đính kèm bản scan cho văn bản dùng chung công ty');
    }

    const file_path = await this.resolveFilePath(docData, file, typeDir);
    const ocr_text = await this.runOcrIfImage(file_path);
    if (file_path) {
      const storageRoot = process.env.STORAGE_PATH || path.join(process.cwd(), 'storage');
      this.mirrorToTypeStoragePath(storageRoot, file_path, docType?.storagePath);
    }

    // Server-authoritative document number: a locally-numbered type always
    // gets its number computed here, from the current (not-yet-incremented)
    // sequence, ignoring whatever the client previewed earlier — this closes
    // the race where two concurrent creates could both submit the same
    // previewed number, and is what "lấy số" locking actually means. An
    // externally-issued incoming document (VAN_BAN_DEN) keeps the number the
    // sender's own registry already assigned it.
    let number = docData.number;
    if (docData.type !== 'VAN_BAN_DEN' && docType) {
      const settings: any = await SettingsService.getSettings();
      const syntax = docType.idSyntax || settings.idSyntax || '{TYPE}/{SEQ}/{YYYY}';
      const seq = (docType.lastSequence || 0) + 1;
      const now = new Date();
      number = syntax
        .replace(/{TYPE}/g, docType.prefix || docType.id)
        .replace(/{SEQ}/g, seq.toString().padStart(3, '0'))
        .replace(/{YYYY}/g, now.getFullYear().toString())
        .replace(/{YY}/g, now.getFullYear().toString().slice(-2))
        .replace(/{MM}/g, (now.getMonth() + 1).toString().padStart(2, '0'));
      if (docData.partnerAbbreviation) number = `${number}-${docData.partnerAbbreviation}`;
    }

    // A locked document number must be unique — belt-and-suspenders on top of
    // the server-authoritative computation above, since an externally-issued
    // (VAN_BAN_DEN) number is still client-supplied and could collide.
    const existingDocs = (await DocumentRepository.getAll({})) as any[];
    if (existingDocs.some(d => d.number === number)) {
      throw new Error(`Số văn bản "${number}" đã tồn tại trong hệ thống`);
    }

    // A document only counts as "đã xử lý" once its stamped hard copy has
    // been scanned and attached — that's the whole point of this status, so
    // it's derived from file presence rather than trusted from the client.
    const status = file_path ? 'đã xử lý' : 'chưa xử lý';

    const docId = await DocumentRepository.create({
      ...docData,
      number,
      status,
      file_path,
      ocr_text,
      departmentId,
      createdBy: user.id,
      editableUntil
    });

    // Record the initial file as version 1 so it can be told apart from
    // later re-uploads/scans and, if needed, restored to.
    if (file_path) {
      await DocumentRepository.update(docId as number, {
        versions: [{
          url: file_path,
          timestamp: new Date().toISOString(),
          userName: await this.resolveFullName(user),
          userId: user.id,
          action: docData.fileAction || (file ? 'upload' : 'scan')
        }]
      });
    }

    // Increment sequence for document type if applicable
    if (docData.type) {
      await DocumentTypeService.incrementSequence(docData.type);
    }

    // Initial workflow entry
    await WorkflowRepository.create({
      document_id: docId,
      assigned_to: user.id,
      action: 'Tạo mới văn bản',
      status,
      comment: 'Văn bản được khởi tạo trên hệ thống'
    });

    return docId;
  }

  static async triggerPhysicalScan() {
    const settings: any = await SettingsRepository.getAll();
    const scanFolder = settings.scanFolder || path.join(process.cwd(), 'scans');

    if (!fs.existsSync(scanFolder)) {
      try {
        fs.mkdirSync(scanFolder, { recursive: true });
      } catch (err) {
        throw new Error(`Không thể truy cập thư mục quét: ${scanFolder}`);
      }
    }

    // Get all files in the scan folder
    const files = fs.readdirSync(scanFolder)
      .map(fileName => ({
        name: fileName,
        mtime: fs.statSync(path.join(scanFolder, fileName)).mtime
      }))
      .filter(f => fs.statSync(path.join(scanFolder, f.name)).isFile())
      .sort((a, b) => b.mtime.getTime() - a.mtime.getTime());

    if (files.length === 0) {
      throw new Error('Thư mục quét đang trống. Vui lòng thực hiện quét tài liệu trước.');
    }

    const latestFile = files[0].name;
    const sourcePath = path.join(scanFolder, latestFile);
    
    const tempDir = path.join(process.env.STORAGE_PATH || path.join(process.cwd(), 'storage'), 'temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const ext = path.extname(latestFile) || '.jpg';
    const fileName = `scanned_${Date.now()}${ext}`;
    const destPath = path.join(tempDir, fileName);

    try {
      safeCopyFileSync(sourcePath, destPath);

      // Move the source out of the scan folder once it's been claimed —
      // otherwise it keeps sitting there forever and auto-scan (autoScan.ts)
      // will keep listing it as "pending" even though a person already
      // attached it by hand, and could even auto-match it onto some other
      // document later if its name happens to contain that document's number.
      const processedDir = path.join(scanFolder, 'da_xu_ly');
      if (!fs.existsSync(processedDir)) fs.mkdirSync(processedDir, { recursive: true });
      try {
        fs.renameSync(sourcePath, path.join(processedDir, latestFile));
      } catch (err) {
        console.error(`Lỗi khi chuyển file "${latestFile}" vào thư mục đã xử lý:`, err);
      }

      return {
        success: true,
        filePath: `/storage/temp/${fileName}`,
        originalName: latestFile,
        message: `Đã tự động lấy file mới nhất: ${latestFile}`
      };
    } catch (err: any) {
      throw new Error('Lỗi khi sao chép file từ thư mục quét: ' + err.message);
    }
  }

  static async updateStatus(id, status, comment, user) {
    const existing: any = await DocumentRepository.getById(id);
    if (!existing) throw new Error('Không tìm thấy văn bản');
    // Same narrower rule as attaching a scan (see canCompleteDocument): only
    // the owning department's own staff, or Admin for the shared pool, may
    // move a document's completion status.
    if (!authz.canCompleteDocument(user, existing)) {
      throw new Error('Bạn không có quyền cập nhật trạng thái văn bản này');
    }
    // "đã xử lý" means the stamped hard copy has been scanned and attached —
    // it can never be set by hand without a file already there; the normal
    // path is the automatic transition in updateDocument/autoScan when the
    // scan is attached. Manually reverting back to "chưa xử lý" stays allowed
    // (e.g. the wrong file was attached and needs to be redone).
    if (status === 'đã xử lý' && !existing.fileUrl) {
      throw new Error('Cần đính kèm bản scan tài liệu (bản cứng đã đóng dấu) trước khi đánh dấu hoàn thành');
    }
    await DocumentRepository.update(id, { status });
    await WorkflowRepository.create({
      document_id: id,
      assigned_to: user.id,
      action: 'Cập nhật trạng thái',
      status,
      comment
    });
  }

  static async updateDocument(id, docData, file, reason, user) {
    const existing: any = await DocumentRepository.getById(id);
    if (!existing) throw new Error('Không tìm thấy văn bản');

    const settings: any = await SettingsService.getSettings();
    if (!authz.canEditDocument(user, existing, settings.editWindowHours ?? 4)) {
      throw new Error('Bạn không có quyền chỉnh sửa văn bản này. Vui lòng gửi yêu cầu chỉnh sửa để quản trị viên phê duyệt.');
    }

    // `number` is locked the moment a document is first saved (that's what
    // "lấy số" means) — never let an edit change it, regardless of what the
    // client sends.
    const { fileAction, number, ...rest } = docData;
    const update: any = { ...rest };

    // viewerUserIds/viewerDepartmentIds are only meaningful for a shared/
    // company-wide document (canViewDocument never consults them once
    // doc.departmentId is set) — by design that's Admin's call ("Gán quyền
    // xem"), not the employee who happened to create it. Without this check
    // canEditDocument already lets the creator edit their own shared doc
    // within the edit window, which would otherwise let any Nhân viên grant
    // arbitrary users/departments access to it themselves.
    if (!existing.departmentId && !authz.isAdmin(user) &&
        ('viewerUserIds' in update || 'viewerDepartmentIds' in update)) {
      throw new Error('Chỉ quản trị viên được phép gán quyền xem cho văn bản dùng chung công ty');
    }

    // ISO 15489 "đóng hồ sơ": a closed dossier's membership is frozen in
    // both directions — block attaching OR detaching it from any document.
    let locationChanged = false;
    if ('digitalLocation' in update) {
      const before = toLocationArray(existing.digitalLocation);
      const after = toLocationArray(update.digitalLocation);
      const touched = [...before, ...after].filter((id, i, arr) =>
        !(before.includes(id) && after.includes(id)) && arr.indexOf(id) === i
      );
      await SettingsService.assertFoldersOpen(touched);
      locationChanged = touched.length > 0;
    }

    if (existing) {
      const types = (await DocumentTypeService.listTypes()) as any[];
      const docType = types.find(t => t.id === (docData.type || existing.type));
      const typeDir = docType?.defaultFolder || docData.type || existing.type || 'other';

      const newFilePath = await this.resolveFilePath(docData, file, typeDir);

      if (newFilePath && newFilePath !== existing.fileUrl) {
        // Attaching the scanned hard copy is the step that completes a
        // document — same narrower permission as canCompleteDocument
        // everywhere else: department self-service, Admin-only for the
        // shared/company pool.
        if (!authz.canCompleteDocument(user, existing)) {
          throw new Error(existing.departmentId
            ? 'Bạn không có quyền đính kèm bản scan cho văn bản của phòng ban khác'
            : 'Chỉ quản trị viên được phép đính kèm bản scan cho văn bản dùng chung công ty');
        }
        update.fileUrl = newFilePath;
        update.ocrText = await this.runOcrIfImage(newFilePath);
        update.versions = [
          ...(existing.versions || []),
          {
            url: newFilePath,
            timestamp: new Date().toISOString(),
            userName: await this.resolveFullName(user),
            userId: user.id,
            action: fileAction || (file ? 'upload' : 'revert')
          }
        ];
        // The hard copy is now scanned and on file — the document is done.
        update.status = 'đã xử lý';
        const storageRoot = process.env.STORAGE_PATH || path.join(process.cwd(), 'storage');
        this.mirrorToTypeStoragePath(storageRoot, newFilePath, docType?.storagePath);
      } else {
        // Nothing new to attach — don't let the stale preview value (or a
        // blob: URL that was never actually uploaded) overwrite the real path.
        delete update.fileUrl;
      }
    }

    await DocumentRepository.update(id, update);
    await WorkflowRepository.create({
      document_id: id,
      assigned_to: user.id,
      action: update.status === 'đã xử lý' && existing.status !== 'đã xử lý'
        ? 'Đính kèm bản scan — hoàn thành văn bản'
        : locationChanged
          ? 'Gắn/gỡ hồ sơ lưu trữ'
          : 'Chỉnh sửa nội dung',
      status: update.status || existing.status,
      comment: reason || 'Người dùng cập nhật thông tin văn bản'
    });
  }

  static async deleteDocument(id, user: any) {
    const doc: any = await DocumentRepository.getById(id);
    if (!doc) throw new Error('Không tìm thấy văn bản');
    if (!authz.canDeleteDocument(user, doc)) {
      throw new Error('Bạn không có quyền xóa văn bản này');
    }

    // Also remove every version's file from storage, not just the current one.
    const docStorageRoot = process.env.STORAGE_PATH || path.join(process.cwd(), 'storage');
    const paths = new Set<string>();
    if (doc.fileUrl) paths.add(doc.fileUrl);
    (doc.versions || []).forEach((v: any) => { if (v.url) paths.add(v.url); });
    for (const p of paths) {
      const fullPath = path.join(docStorageRoot, p.replace(/^storage[\\/]/, ''));
      if (fs.existsSync(fullPath)) {
        try { fs.unlinkSync(fullPath); } catch { /* best-effort cleanup */ }
      }
    }

    // Also remove the mirror copy under the type's own storagePath, if any.
    if (doc.fileUrl) {
      const types = (await DocumentTypeService.listTypes()) as any[];
      const docType = types.find((t: any) => t.id === doc.type);
      if (docType?.storagePath) {
        const destDir = path.isAbsolute(docType.storagePath) ? docType.storagePath : path.join(docStorageRoot, docType.storagePath);
        const mirrorPath = path.join(destDir, path.basename(doc.fileUrl));
        if (fs.existsSync(mirrorPath)) {
          try { fs.unlinkSync(mirrorPath); } catch { /* best-effort cleanup */ }
        }
      }
    }

    return await DocumentRepository.delete(id);
  }

  // ISO 15489 disposition: records the physical/hard-copy destruction of a
  // document once its retention period has actually lapsed. This never
  // deletes the system record — it's an audit trail entry, not erasure.
  static async markPhysicalDestroyed(id, user: any) {
    const doc: any = await DocumentRepository.getById(id);
    if (!doc) throw new Error('Không tìm thấy văn bản');
    // Same ownership rule as deleting the record — checked first so a user
    // without rights over this document never learns its retention state.
    if (!authz.canDeleteDocument(user, doc)) {
      throw new Error('Bạn không có quyền đánh dấu hủy bản cứng văn bản này');
    }
    if (doc.physicalDestroyed) throw new Error('Văn bản này đã được đánh dấu hủy bản cứng trước đó');
    if (authz.getRetentionStatus(doc) !== 'expired') {
      throw new Error('Chỉ có thể hủy bản cứng khi văn bản đã hết thời hạn bảo quản');
    }
    await DocumentRepository.update(id, {
      physicalDestroyed: true,
      physicalDestroyedAt: new Date().toISOString(),
      physicalDestroyedBy: user.id
    });
    await WorkflowRepository.create({
      document_id: id,
      assigned_to: user.id,
      action: 'Hủy bản cứng (hết hạn lưu trữ)',
      status: doc.status,
      comment: 'Đã hủy tài liệu bản cứng theo thời hạn bảo quản ISO 15489'
    });
    return true;
  }

  // Biên bản hủy tài liệu hết giá trị: destroys several documents together
  // under one structured record (số biên bản, hội đồng xác nhận), as the
  // actual disposal procedure requires — rather than the single-document
  // markPhysicalDestroyed above, which just logs an audit entry.
  static async createDestructionRecord(data: any, user: any) {
    const { recordNumber, date, reason, councilMembers, documentIds } = data;
    if (!recordNumber) throw new Error('Thiếu số biên bản hủy');
    if (!Array.isArray(councilMembers) || councilMembers.length === 0) {
      throw new Error('Cần ít nhất một thành viên hội đồng hủy tài liệu');
    }
    if (!Array.isArray(documentIds) || documentIds.length === 0) {
      throw new Error('Chưa chọn văn bản nào để hủy');
    }

    const docs: any[] = [];
    for (const id of documentIds) {
      const doc: any = await DocumentRepository.getById(id);
      if (!doc) throw new Error(`Không tìm thấy văn bản #${id}`);
      if (!authz.canDeleteDocument(user, doc)) {
        throw new Error(`Bạn không có quyền hủy văn bản "${doc.number}"`);
      }
      if (doc.physicalDestroyed) throw new Error(`Văn bản "${doc.number}" đã được hủy trước đó`);
      if (authz.getRetentionStatus(doc) !== 'expired') {
        throw new Error(`Văn bản "${doc.number}" chưa hết thời hạn bảo quản`);
      }
      docs.push(doc);
    }

    const recordId = await DestructionRecordRepository.create({
      recordNumber,
      date: date || new Date().toISOString(),
      reason,
      councilMembers,
      documentIds,
      createdBy: user.id
    });

    for (const doc of docs) {
      await DocumentRepository.update(doc.id, {
        physicalDestroyed: true,
        physicalDestroyedAt: new Date().toISOString(),
        physicalDestroyedBy: user.id,
        destructionRecordId: recordId
      });
      await WorkflowRepository.create({
        document_id: doc.id,
        assigned_to: user.id,
        action: 'Hủy bản cứng (theo biên bản hủy)',
        status: doc.status,
        comment: `Hủy theo Biên bản hủy tài liệu số ${recordNumber}`
      });
    }

    return recordId;
  }

  static async listDestructionRecords(user: any) {
    const records = (await DestructionRecordRepository.getAll()) as any[];
    if (authz.isAdmin(user)) return records;
    const allDocs = (await DocumentRepository.getAll({})) as any[];
    const visibleIds = new Set(allDocs.filter(d => authz.canViewDocument(user, d)).map(d => d.id));
    return records.filter(r => (r.documentIds || []).some((id: any) => visibleIds.has(Number(id))));
  }

  // Sổ chuyển giao/ký nhận văn bản — see HandoverEntry (types.ts). Uses the
  // same permission as completing a document (canCompleteDocument): whoever
  // holds the physical stamp for this document is who hands it out.
  static async addHandover(id: any, data: any, user: any) {
    const doc: any = await DocumentRepository.getById(id);
    if (!doc) throw new Error('Không tìm thấy văn bản');
    if (!authz.canCompleteDocument(user, doc)) {
      throw new Error('Bạn không có quyền ghi sổ chuyển giao văn bản này');
    }
    if (doc.status !== 'đã xử lý') {
      throw new Error('Chỉ có thể trả bản cứng sau khi đã đính kèm bản scan (đóng dấu). Vui lòng đính kèm file scan trước.');
    }
    if (!data?.recipientName) throw new Error('Thiếu tên nơi nhận');
    const entry = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      recipientName: data.recipientName,
      sentAt: new Date().toISOString(),
      sentByName: user.full_name || user.username,
      receivedAt: null,
      receivedBy: null,
      note: data.note || ''
    };
    const handovers = [...(doc.handovers || []), entry];
    await DocumentRepository.update(id, { handovers });
    return entry;
  }

  static async markHandoverReceived(id: any, handoverId: string, data: any, user: any) {
    const doc: any = await DocumentRepository.getById(id);
    if (!doc) throw new Error('Không tìm thấy văn bản');
    if (!authz.canCompleteDocument(user, doc)) {
      throw new Error('Bạn không có quyền cập nhật sổ chuyển giao văn bản này');
    }
    const handovers = [...(doc.handovers || [])];
    const idx = handovers.findIndex((h: any) => h.id === handoverId);
    if (idx === -1) throw new Error('Không tìm thấy mục chuyển giao này');
    handovers[idx] = {
      ...handovers[idx],
      receivedAt: new Date().toISOString(),
      receivedBy: data?.receivedBy || handovers[idx].recipientName
    };
    await DocumentRepository.update(id, { handovers });
    return handovers[idx];
  }

  // Marks an AI-digitized document as reviewed by a person — Admin-only,
  // since digitize.ts always files these into the admin-managed shared pool
  // (departmentId/createdBy null) regardless of who actually checks them.
  static async verifyAI(id: any, user: any) {
    const doc: any = await DocumentRepository.getById(id);
    if (!doc) throw new Error('Không tìm thấy văn bản');
    if (!authz.isAdmin(user)) throw new Error('Chỉ Admin mới có thể xác nhận văn bản do AI số hóa');
    if (!doc.digitizedByAI) throw new Error('Văn bản này không phải do AI số hóa tạo ra');
    await DocumentRepository.update(id, {
      aiVerified: true,
      aiVerifiedBy: user.id,
      aiVerifiedAt: new Date().toISOString()
    });
    await WorkflowRepository.create({
      document_id: id,
      assigned_to: user.id,
      action: 'Xác nhận kiểm tra dữ liệu AI',
      status: doc.status,
      comment: 'Đã kiểm tra và xác nhận thông tin do AI số hóa tạo ra là chính xác'
    });
    return true;
  }

  // Advisory (not enforced) edit lock: warns a second editor that someone
  // else already has the document open, instead of silently letting one of
  // them overwrite the other's changes. A lock older than LOCK_TTL_MS is
  // treated as abandoned (tab closed without unmounting) and can be retaken.
  static readonly LOCK_TTL_MS = 10 * 60 * 1000;

  static async acquireLock(id: any, user: any) {
    const doc: any = await DocumentRepository.getById(id);
    if (!doc) throw new Error('Không tìm thấy văn bản');
    const isStale = !doc.lockedAt || (Date.now() - new Date(doc.lockedAt).getTime()) > this.LOCK_TTL_MS;
    if (doc.lockedById && doc.lockedById !== user.id && !isStale) {
      return { locked: true, lockedByName: doc.lockedByName, lockedAt: doc.lockedAt };
    }
    await DocumentRepository.update(id, {
      lockedById: user.id,
      lockedByName: user.full_name || user.username,
      lockedAt: new Date().toISOString()
    });
    return { locked: false };
  }

  static async releaseLock(id: any, user: any) {
    const doc: any = await DocumentRepository.getById(id);
    if (!doc || !doc.lockedById || doc.lockedById !== user.id) return;
    await DocumentRepository.update(id, { lockedById: null, lockedByName: null, lockedAt: null });
  }

  // Informational only — lets the form warn before saving, never blocks
  // create/import/auto-scan, since numbers can legitimately be edited or
  // reused across unrelated flows that don't go through this check.
  static async checkDuplicateNumber(number: string, excludeId?: any) {
    if (!number?.trim()) return null;
    const all = (await DocumentRepository.getAll({})) as any[];
    const match = all.find(d => d.number?.trim().toLowerCase() === number.trim().toLowerCase() && String(d.id) !== String(excludeId));
    if (!match) return null;
    return { id: match.id, number: match.number, title: match.title, dateIssued: match.dateIssued };
  }

  // System-wide activity log for internal audits — admin only, so the
  // workflow history of documents a given user can't even view doesn't leak.
  static async getWorkflowLog(user: any, limit = 500) {
    if (!authz.isAdmin(user)) throw new Error('Chỉ Admin mới xem được nhật ký hệ thống');
    return await WorkflowRepository.getRecent(limit);
  }

  // Nghị định 30/2020/NĐ-CP, Điều 26-28: whether the actual request/content
  // of an incoming letter has been acted upon — independent of `status`,
  // which only reflects whether the stamped hard copy has been filed.
  static async resolveContent(id, resolved: boolean, user: any) {
    const doc: any = await DocumentRepository.getById(id);
    if (!doc) throw new Error('Không tìm thấy văn bản');
    if (doc.type !== 'VAN_BAN_DEN') {
      throw new Error('Chỉ văn bản đến mới có trạng thái giải quyết nội dung riêng');
    }
    if (!authz.canResolveContent(user, doc)) {
      throw new Error('Bạn không có quyền cập nhật trạng thái giải quyết văn bản này');
    }
    await DocumentRepository.update(id, {
      contentResolved: resolved,
      contentResolvedAt: resolved ? new Date().toISOString() : null,
      contentResolvedBy: resolved ? user.id : null
    });
    await WorkflowRepository.create({
      document_id: id,
      assigned_to: user.id,
      action: resolved ? 'Đánh dấu đã giải quyết nội dung' : 'Mở lại — chưa giải quyết nội dung',
      status: doc.status,
      comment: resolved
        ? 'Nội dung yêu cầu trong văn bản đến đã được xử lý xong'
        : 'Nội dung yêu cầu trong văn bản đến được mở lại, chưa xử lý xong'
    });
    return true;
  }

  // Phân công người/phòng ban xử lý, hạn xử lý và ý kiến chỉ đạo cho văn bản đến.
  static async assignDocument(id, data: { assignedToUserId?: number | null; processingDeadline?: string | null; directive?: string }, user: any) {
    const doc: any = await DocumentRepository.getById(id);
    if (!doc) throw new Error('Không tìm thấy văn bản');
    if (!authz.canAssignDocument(user, doc)) {
      throw new Error('Bạn không có quyền phân công văn bản này');
    }
    await DocumentRepository.update(id, {
      assignedToUserId: data.assignedToUserId ?? null,
      processingDeadline: data.processingDeadline ?? null,
      directive: data.directive ?? ''
    });
    await WorkflowRepository.create({
      document_id: id,
      assigned_to: user.id,
      action: 'Phân công xử lý văn bản',
      status: doc.status,
      comment: [
        'Cập nhật phân công xử lý',
        data.processingDeadline ? `hạn xử lý ${data.processingDeadline}` : null,
        data.directive ? `chỉ đạo: ${data.directive}` : null
      ].filter(Boolean).join(' — ')
    });
    return true;
  }
}

function getDirSizeBytes(dirPath: string): number {
  let total = 0;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return 0; // directory doesn't exist yet (nothing uploaded)
  }
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += getDirSizeBytes(fullPath);
    } else if (entry.isFile()) {
      try { total += fs.statSync(fullPath).size; } catch { /* file removed mid-scan */ }
    }
  }
  return total;
}

export class DashboardService {
  static async getStats(user: any) {
    const docs = (await DocumentService.listDocuments({}, user)) as any[];
    const types = (await DocumentTypeService.listTypes()) as any[];

    const totalDocuments = docs.length;
    const pendingDocuments = docs.filter(d => d.status === 'chưa xử lý').length;
    const completedDocuments = docs.filter(d => d.status === 'đã xử lý').length;
    const now = new Date();
    const overdueDocuments = docs.filter(d => d.expiryDate && new Date(d.expiryDate) < now).length;

    // ISO 15489 retention/disposition warnings: documents whose storage
    // retention window is about to lapse or already has, and haven't had
    // their hard copy marked destroyed yet.
    const retentionAlerts = docs
      .map(d => ({ doc: d, status: authz.getRetentionStatus(d) }))
      .filter(({ status }) => status === 'expired' || status === 'expiring_soon')
      .sort((a, b) => (a.status === 'expired' ? 0 : 1) - (b.status === 'expired' ? 0 : 1))
      .slice(0, 10)
      .map(({ doc, status }) => ({
        id: doc.id,
        number: doc.number,
        title: doc.title,
        departmentId: doc.departmentId,
        retentionPeriod: doc.retentionPeriod,
        expiryDate: authz.getRetentionExpiryDate(doc),
        status
      }));
    const retentionExpiredCount = docs.filter(d => authz.getRetentionStatus(d) === 'expired').length;
    const retentionExpiringSoonCount = docs.filter(d => authz.getRetentionStatus(d) === 'expiring_soon').length;

    const typeCounts: Record<string, number> = {};
    docs.forEach(d => { typeCounts[d.type] = (typeCounts[d.type] || 0) + 1; });
    const typeBreakdown = Object.entries(typeCounts)
      .map(([typeId, count]) => {
        const type = types.find(t => t.id === typeId);
        return {
          typeId,
          label: type?.label || typeId.replace(/_/g, ' '),
          count,
          percent: totalDocuments ? Math.round((count / totalDocuments) * 100) : 0
        };
      })
      .sort((a, b) => b.count - a.count);

    // Over-fetch then filter to documents this user can actually see, rather
    // than trimming to 6 first — otherwise another department's activity
    // could crowd out (or simply leak into) this user's feed.
    const visibleIds = new Set(docs.map(d => d.id));
    const recentActivity = ((await WorkflowRepository.getRecent(200)) as any[])
      .filter(entry => visibleIds.has(entry.document_id))
      .slice(0, 6);

    const storageRoot = process.env.STORAGE_PATH || path.join(process.cwd(), 'storage');
    const storageUsedBytes = getDirSizeBytes(storageRoot);

    return {
      totalDocuments,
      pendingDocuments,
      completedDocuments,
      overdueDocuments,
      recentDocuments: docs.slice(0, 5),
      typeBreakdown,
      recentActivity,
      storageUsedBytes,
      retentionExpiredCount,
      retentionExpiringSoonCount,
      retentionAlerts
    };
  }
}
