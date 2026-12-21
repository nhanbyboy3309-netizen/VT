const isElectron = typeof window !== 'undefined' && window.location.protocol === 'file:';
// Set when the app is deployed under a sub-path (e.g. a reverse proxy
// serving it at http://server/RMS instead of the domain root) — see
// VITE_BASE_PATH in .env.example. Empty by default, which keeps every path
// below exactly as it was for the ordinary root-deployed/Electron cases.
const BASE_PATH = import.meta.env.VITE_BASE_PATH || '';
const API_URL = isElectron ? 'http://localhost:3002/api' : `${BASE_PATH}/api`;
const STORAGE_URL = isElectron ? 'http://localhost:3002' : BASE_PATH;

const getHeaders = () => {
  const token = localStorage.getItem('token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
  };
};

export const apiService = {
  async login(username, password) {
    const res = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    if (!res.ok) throw new Error('Login failed');
    const data = await res.json();
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));
    return data;
  },

  async logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
  },

  async getDocuments(filters = {}) {
    const query = new URLSearchParams(filters).toString();
    const res = await fetch(`${API_URL}/documents?${query}`, {
      headers: getHeaders()
    });
    if (!res.ok) throw new Error('Failed to fetch documents');
    return await res.json();
  },

  async getDocument(id) {
    const res = await fetch(`${API_URL}/documents/${id}`, {
      headers: getHeaders()
    });
    if (!res.ok) throw new Error('Failed to fetch document');
    return await res.json();
  },

  async createDocument(docData, file) {
    const formData = new FormData();
    formData.append('data', JSON.stringify(docData));
    if (file) {
      formData.append('file', file);
    }

    const token = localStorage.getItem('token');
    const res = await fetch(`${API_URL}/documents`, {
      method: 'POST',
      headers: {
        ...(token ? { 'Authorization': `Bearer ${token}` } : {})
      },
      body: formData
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Failed to create document');
    return await res.json();
  },
  async importDocuments(file: File) {
    const formData = new FormData();
    formData.append('file', file);

    const token = localStorage.getItem('token');
    const res = await fetch(`${API_URL}/documents/import`, {
      method: 'POST',
      headers: {
        ...(token ? { 'Authorization': `Bearer ${token}` } : {})
      },
      body: formData
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.message || 'Failed to import documents');
    }
    return await res.json();
  },

  async updateStatus(id, status, comment) {
    const res = await fetch(`${API_URL}/documents/${id}/status`, {
      method: 'PATCH',
      headers: getHeaders(),
      body: JSON.stringify({ status, comment })
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Failed to update status');
    return await res.json();
  },

  async updateDocument(id, data, reason, file?: File) {
    const formData = new FormData();
    formData.append('data', JSON.stringify(data));
    formData.append('reason', reason || '');
    if (file) {
      formData.append('file', file);
    }

    const token = localStorage.getItem('token');
    const res = await fetch(`${API_URL}/documents/${id}`, {
      method: 'PATCH',
      headers: {
        ...(token ? { 'Authorization': `Bearer ${token}` } : {})
      },
      body: formData
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Failed to update document');
    return await res.json();
  },

  async getStats() {
    const res = await fetch(`${API_URL}/dashboard/stats`, {
      headers: getHeaders()
    });
    if (!res.ok) throw new Error('Failed to fetch stats');
    return await res.json();
  },

  async getPendingScanFiles() {
    const res = await fetch(`${API_URL}/scan/pending`, {
      headers: getHeaders()
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.message || 'Failed to fetch pending scan files');
    }
    return await res.json();
  },

  async updateDigitizationSettings(data: { enabled: boolean; folder?: string; defaultTypeId?: string; model?: string; apiKey?: string }) {
    const res = await fetch(`${API_URL}/settings/digitization`, {
      method: 'PATCH',
      headers: getHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) {
      const result = await res.json();
      throw new Error(result.message || 'Failed to update digitization settings');
    }
    return await res.json();
  },

  async updateBackupSettings(data: { enabled: boolean; folder?: string }) {
    const res = await fetch(`${API_URL}/settings/backup`, {
      method: 'PATCH',
      headers: getHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) {
      const result = await res.json();
      throw new Error(result.message || 'Failed to update backup settings');
    }
    return await res.json();
  },

  async updateAutoUpdateSettings(data: { enabled: boolean; intervalHours?: number }) {
    const res = await fetch(`${API_URL}/settings/auto-update`, {
      method: 'PATCH',
      headers: getHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) {
      const result = await res.json();
      throw new Error(result.message || 'Failed to update auto-update settings');
    }
    return await res.json();
  },

  async getSystemVersion(): Promise<{
    checked: boolean;
    upToDate: boolean;
    reason?: string;
    current?: { commitHash: string; shortHash: string; commitDate: string; commitSubject: string; branch: string };
    remoteShortHash?: string;
    remoteSubject?: string;
    behindCount?: number;
  }> {
    const res = await fetch(`${API_URL}/system/version`, { headers: getHeaders() });
    if (!res.ok) {
      const result = await res.json();
      throw new Error(result.message || 'Failed to check for updates');
    }
    return await res.json();
  },

  async triggerSystemUpdate(): Promise<{ updated: boolean; reason?: string; fromShortHash?: string; toShortHash?: string; willRestart?: boolean }> {
    const res = await fetch(`${API_URL}/system/update`, {
      method: 'POST',
      headers: getHeaders()
    });
    if (!res.ok) {
      const result = await res.json();
      throw new Error(result.message || 'Failed to trigger update');
    }
    return await res.json();
  },

  async createDestructionRecord(data: { recordNumber: string; date?: string; reason?: string; councilMembers: { name: string; title: string }[]; documentIds: (string | number)[] }) {
    const res = await fetch(`${API_URL}/destruction-records`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Failed to create destruction record');
    return await res.json();
  },

  async getDestructionRecords() {
    const res = await fetch(`${API_URL}/destruction-records`, {
      headers: getHeaders()
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Failed to fetch destruction records');
    return await res.json();
  },

  async addHandover(id: string | number, data: { recipientName: string; note?: string }) {
    const res = await fetch(`${API_URL}/documents/${id}/handovers`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Failed to add handover entry');
    return await res.json();
  },

  async markHandoverReceived(id: string | number, handoverId: string, data: { receivedBy?: string }) {
    const res = await fetch(`${API_URL}/documents/${id}/handovers/${handoverId}/receive`, {
      method: 'PATCH',
      headers: getHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Failed to mark handover received');
    return await res.json();
  },

  async verifyAI(id: string | number) {
    const res = await fetch(`${API_URL}/documents/${id}/verify-ai`, {
      method: 'PATCH',
      headers: getHeaders()
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Failed to verify AI document');
    return await res.json();
  },

  async lockDocument(id: string | number) {
    const res = await fetch(`${API_URL}/documents/${id}/lock`, {
      method: 'POST',
      headers: getHeaders()
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Failed to lock document');
    return await res.json();
  },

  async unlockDocument(id: string | number) {
    try {
      await fetch(`${API_URL}/documents/${id}/unlock`, {
        method: 'POST',
        headers: getHeaders()
      });
    } catch {
      // best-effort — the lock simply expires via TTL if this fails
    }
  },

  async checkDuplicateNumber(number: string, excludeId?: string | number) {
    const params = new URLSearchParams({ number });
    if (excludeId) params.set('excludeId', String(excludeId));
    const res = await fetch(`${API_URL}/documents/check-number?${params.toString()}`, {
      headers: getHeaders()
    });
    if (!res.ok) return null;
    return await res.json();
  },

  async getWorkflowLog(limit?: number) {
    const query = limit ? `?limit=${limit}` : '';
    const res = await fetch(`${API_URL}/workflow-log${query}`, {
      headers: getHeaders()
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Failed to load workflow log');
    return await res.json();
  },

  async triggerScan() {
    const res = await fetch(`${API_URL}/scan/trigger`, {
      method: 'POST',
      headers: getHeaders()
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.message || 'Failed to trigger scan');
    }
    return await res.json();
  },

  async getUsers() {
    const res = await fetch(`${API_URL}/users`, {
      headers: getHeaders()
    });
    if (!res.ok) throw new Error('Failed to fetch users');
    return await res.json();
  },

  async registerUser(userData) {
    const res = await fetch(`${API_URL}/auth/register`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(userData)
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.message || 'Failed to register user');
    }
    return await res.json();
  },

  async deleteDocument(id) {
    const res = await fetch(`${API_URL}/documents/${id}`, {
      method: 'DELETE',
      headers: getHeaders()
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Failed to delete document');
    return await res.json();
  },

  async markDocumentDestroyed(id) {
    const res = await fetch(`${API_URL}/documents/${id}/destroy`, {
      method: 'PATCH',
      headers: getHeaders()
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Failed to mark document destroyed');
    return await res.json();
  },

  async resolveDocumentContent(id, resolved: boolean) {
    const res = await fetch(`${API_URL}/documents/${id}/resolve`, {
      method: 'PATCH',
      headers: getHeaders(),
      body: JSON.stringify({ resolved })
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Failed to update resolution status');
    return await res.json();
  },

  async assignDocument(id, data: { assignedToUserId?: number | null; processingDeadline?: string | null; directive?: string }) {
    const res = await fetch(`${API_URL}/documents/${id}/assign`, {
      method: 'PATCH',
      headers: getHeaders(),
      body: JSON.stringify(data)
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Failed to assign document');
    return await res.json();
  },

  async getAssignableUsers() {
    const res = await fetch(`${API_URL}/users/assignable`, {
      headers: getHeaders()
    });
    if (!res.ok) throw new Error((await res.json()).message || 'Failed to fetch assignable users');
    return await res.json();
  },

  async deleteUser(id) {
    const res = await fetch(`${API_URL}/users/${id}`, {
      method: 'DELETE',
      headers: getHeaders()
    });
    if (!res.ok) throw new Error('Failed to delete user');
    return await res.json();
  },
  async getQRScanDetails(qrType: string, qrId: string) {
    // Sent even though this endpoint doesn't require login: it's how the server
    // knows to include Mật/Tối mật documents for staff who are actually signed in,
    // while anonymous scans (e.g. a warehouse label) only ever see public ones.
    const token = localStorage.getItem('token');
    const res = await fetch(`${API_URL}/public/qr-scan?qrType=${encodeURIComponent(qrType)}&qrId=${encodeURIComponent(qrId)}`, {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    });
    if (!res.ok) throw new Error('Không thể tải thông tin từ mã QR');
    return await res.json();
  },
  getFileUrl(path) {
    if (!path) return '';
    if (path.startsWith('http')) return path;
    const normalized = path.replace(/\\/g, '/');
    const cleanPath = normalized.startsWith('/') ? normalized : `/${normalized}`;
    return `${STORAGE_URL}${cleanPath}`;
  },
  async browseFolders(dirPath?: string) {
    const query = dirPath ? `?path=${encodeURIComponent(dirPath)}` : '';
    const res = await fetch(`${API_URL}/system/browse-folders${query}`, { headers: getHeaders() });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.message || 'Không thể tải danh sách thư mục');
    }
    return await res.json();
  },
  async createFolder(parentPath: string, name: string) {
    const res = await fetch(`${API_URL}/system/create-folder`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ parentPath, name })
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.message || 'Không thể tạo thư mục');
    }
    return await res.json();
  },
  API_URL
};
