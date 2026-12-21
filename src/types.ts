export interface StorageFolder {
  id: string;
  name: string;
  // Mã hồ sơ: server-generated the same way a document number is (see
  // SystemSettings.folderIdSyntax), sequence scoped per department (or the
  // shared pool) — never trusted from the client.
  code?: string;
  physicalLocation: string;
  // The department this digital-folder/physical-location mapping belongs to;
  // null/undefined means it's the shared/company-wide entry, admin-only.
  departmentId?: string | null;
  // Only meaningful when departmentId is null (shared/company-wide entry):
  // which other departments Admin has explicitly granted view/use access to.
  // Unset/empty means admin-only — a shared folder is NOT visible to every
  // department by default, unlike departmentId-owned folders.
  allowedDepartmentIds?: string[] | null;
  // ISO 15489 "đóng hồ sơ": once set, no document may be attached to or
  // removed from this dossier (enforced server-side in updateDocument/
  // createDocument, not just hidden in the UI). Open/closed is derived
  // purely from whether this is null — there is no separate status field.
  closedAt?: string | null;
  closedBy?: number | null;
}

// Hierarchical physical storage location: Kho (top level) > Tủ > Ngăn/Hộc.
// parentId is undefined/null for top-level nodes. Only a top-level (root)
// node carries departmentId — descendants inherit it from their root.
// departmentId null on a root means it's the shared/company-wide tree.
export interface StorageLocationNode {
  id: string;
  name: string;
  parentId?: string | null;
  departmentId?: string | null;
}

export interface Department {
  id: string;
  name: string;
}

export type UserRole = 'Admin' | 'Nhân viên';

export interface DocumentTypeConfig {
  id: string;
  label: string;
  prefix: string;
  defaultFolder?: string;
  storagePath?: string; // Custom storage folder in Firebase Storage
  idSyntax?: string; // Per-type syntax
  lastSequence: number; // Independent sequence for each type
  // The department this numbering pool belongs to; null/undefined means it's
  // the shared/company-wide pool that only Admin manages.
  departmentId?: string | null;
  // false marks this type as material with no official reference number
  // (reference docs, forms, training materials...) — the system still
  // auto-generates an internal tracking code for QR/lookup purposes, but it
  // isn't an officially registered document number. Undefined/true means a
  // normal numbered document (công văn, quyết định...).
  requiresNumber?: boolean;
}

export interface HistoryEntry {
  userId: string;
  userName: string;
  timestamp: string;
  action: string;
  reason?: string;
}

export interface FileVersion {
  url: string;
  timestamp: string;
  userName: string;
  userId: string;
  action: 'upload' | 'scan' | 'revert';
}

// Sổ chuyển giao/ký nhận văn bản: who a document was physically handed to,
// and whether/when they signed for having received it — distinct from
// `receiver` (the free-text distribution list printed on the document itself).
export interface HandoverEntry {
  id: string;
  recipientName: string;
  sentAt: string;
  sentByName?: string;
  receivedAt?: string | null;
  receivedBy?: string | null; // tên người ký nhận, ghi tay/ghi lại khi họ xác nhận
  note?: string;
}

export interface DestructionCouncilMember {
  name: string;
  title: string;
}

// Biên bản hủy tài liệu hết giá trị: a single record can cover several
// documents destroyed together, as is standard practice (not a per-document
// button-click) — mirrors Document.destructionRecordId, which points back here.
export interface DestructionRecord {
  id: number;
  recordNumber: string;
  date: string;
  reason?: string;
  councilMembers: DestructionCouncilMember[];
  documentIds: (string | number)[];
  createdBy?: number | null;
  createdByName?: string;
  createdAt: string;
}

export interface Document {
  id?: string;
  type: string; // Changed from DocumentType enum to string for dynamic support
  title: string;
  number: string;
  dateIssued: string;
  expiryDate?: string;
  physicalLocation?: string;
  // Which "Thư mục lưu trữ số" (StorageFolder) dossiers this document is
  // filed under digitally. A document can belong to several at once — e.g.
  // a "Công văn đến" that is also a PCCC matter is tagged into both the
  // "Công văn đến" dossier and the "PCCC" dossier simultaneously. Legacy
  // records may still have this as a plain string (pre-array format); read
  // sites normalize with toLocationArray().
  digitalLocation?: string[] | string;
  fileUrl?: string;
  ocrText?: string;
  status?: string;
  versions?: FileVersion[];
  partnerAbbreviation?: string;
  sender?: string;
  receivedDate?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  history?: HistoryEntry[];
  confidentiality?: string;
  retentionPeriod?: string;
  version?: string;
  isoStatus?: string;
  // Department scope: set = belongs to that department; null/undefined =
  // part of the admin-managed shared/company-wide numbering pool.
  departmentId?: string | null;
  // Only meaningful for a departmentId-less (shared/company) document: the
  // free-edit deadline for whoever registered it, and an admin-granted
  // extension (set when an edit request is approved).
  editableUntil?: string | null;
  unlockedUntil?: string | null;
  // ISO 15489 disposition: set once the hard copy has been physically
  // destroyed after its retention period lapsed. Never implies the system
  // record itself was deleted — this is an audit trail entry.
  physicalDestroyed?: boolean;
  physicalDestroyedAt?: string | null;
  physicalDestroyedBy?: string | null;
  // Distribution list (Nơi nhận) for an outgoing document — who this
  // document was sent/copied to.
  receiver?: string;
  // Thể thức văn bản hành chính (Nghị định 30/2020/NĐ-CP): the signatory and
  // their title, required on outgoing correspondence.
  signerName?: string;
  signerTitle?: string;
  // Incoming-document (văn bản đến) content resolution — independent of
  // `status`, which only reflects whether the stamped hard copy has been
  // scanned and filed. This tracks whether the actual request/content of
  // the incoming letter has been acted upon.
  contentResolved?: boolean;
  contentResolvedAt?: string | null;
  contentResolvedBy?: number | null;
  // Assignment & deadline for handling an incoming document, plus any
  // instructions from leadership (Nghị định 30/2020, Điều 26-28).
  assignedToUserId?: number | null;
  processingDeadline?: string | null;
  directive?: string;
  // Sổ chuyển giao/ký nhận — see HandoverEntry.
  handovers?: HandoverEntry[];
  // Explicit view-access grants for a shared/company-wide document (no
  // departmentId) — normally only its creator and Admin can see one; Admin
  // can additionally name specific users and/or departments who may also
  // view it (see authz.ts canViewDocument). Irrelevant once departmentId is
  // set, since department ownership already governs visibility then.
  viewerUserIds?: number[];
  viewerDepartmentIds?: string[];
  // Set when the AI digitization sweep (backend/digitize.ts) created this
  // record rather than a person manually registering it — until a staff
  // member reviews and confirms it (aiVerified), its fields (especially
  // "Nơi gửi"/sender, which the model sometimes fills with stray reasoning
  // text) shouldn't be trusted at face value.
  digitizedByAI?: boolean;
  aiVerified?: boolean;
  aiVerifiedBy?: number | null;
  aiVerifiedAt?: string | null;
  // Links back to the DestructionRecord (biên bản hủy) this document's hard
  // copy was destroyed under, if any.
  destructionRecordId?: number | null;
  lockedById?: number | null;
  lockedByName?: string | null;
  lockedAt?: string | null;
}

export interface EditRequest {
  id: number;
  documentId: number;
  requestedBy: number;
  requestedByName?: string;
  docTitle?: string;
  docNumber?: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  resolvedAt?: string | null;
  resolvedBy?: number | null;
}

export interface SystemSettings {
  appName?: string;
  orgName?: string;
  idSyntax: string;
  lastSequence: number;
  logoUrl?: string;
  storageRoot?: string;
  storageStructure?: 'flat' | 'by_type' | 'by_year' | 'by_year_type';
  physicalLocations?: string[];
  scanFolder?: string;
  // Admin toggle: when on, a server-side background sweep matches new files
  // in scanFolder to a document (by filename, then OCR content) and
  // attaches them automatically.
  autoScanEnabled?: boolean;
  // Admin toggle: when on, a server-side background sweep sends every new
  // file in digitizationFolder to Gemini to read & classify, then creates
  // the document (auto-creating its type if none matches) and files the
  // renamed copy under it. geminiApiKey itself never reaches the client —
  // only whether one is already configured.
  digitizationEnabled?: boolean;
  digitizationFolder?: string;
  // When set, every file the sweep processes is filed under this existing
  // document type id instead of letting the AI guess/create one.
  digitizationDefaultTypeId?: string;
  geminiModel?: string;
  geminiApiKeyConfigured?: boolean;
  storageFolders?: StorageFolder[];
  storageLocations?: StorageLocationNode[];
  // How many hours a Nhân viên may freely edit a shared/company document
  // they just registered, before it locks (or immediately once a scan is
  // attached, whichever comes first). Admin-configurable, default 4.
  editWindowHours?: number;
  // Admin toggle: when on, a background job periodically mirrors database/
  // and storage/ into backupFolder (a OneDrive/Google Drive-synced folder,
  // so the cloud provider's own versioning becomes the off-machine backup).
  backupEnabled?: boolean;
  backupFolder?: string;
  lastBackupAt?: string | null;
  // Admin toggle: when on, a background job periodically checks GitHub for
  // new commits on the branch this server has checked out and, if found,
  // fast-forward pulls + reinstalls dependencies if needed + restarts the
  // process (expects a service manager like NSSM configured to relaunch on
  // exit — see scripts/install-service.ps1).
  autoUpdateEnabled?: boolean;
  autoUpdateIntervalHours?: number;
  lastUpdateCheckAt?: string | null;
  lastAutoUpdateAt?: string | null;
  // Pattern for auto-generated "mã hồ sơ" (StorageFolder.code) — same
  // {SEQ}/{YYYY}/{YY}/{MM} tokens as idSyntax above, default 'HS/{SEQ}/{YYYY}'.
  folderIdSyntax?: string;
}
