// Tự động cập nhật ứng dụng từ GitHub, để không còn phải gửi file zip thủ
// công mỗi lần có bản mới. Chạy `git fetch` định kỳ, so với nhánh upstream
// đang theo dõi, và nếu có commit mới thì `git pull` (fast-forward only —
// không bao giờ tự tạo merge commit hay ghi đè thay đổi cục bộ chưa commit
// trên server), cài lại dependency nếu package.json đổi, rồi tự thoát tiến
// trình. Server phải chạy dưới một trình quản lý tự khởi động lại khi tiến
// trình thoát (xem scripts/install-service.ps1, dùng NSSM) để việc thoát này
// biến thành một lần "khởi động lại với code mới" chứ không phải dừng hẳn.
import { execFileSync } from 'child_process';
import { SettingsService } from './services.js';
import { SettingsRepository } from './repositories.js';

const REPO_ROOT = process.cwd();

function git(args: string[]): string {
  return execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export interface VersionInfo {
  commitHash: string;
  shortHash: string;
  commitDate: string;
  commitSubject: string;
  branch: string;
}

export function getVersionInfo(): VersionInfo | null {
  try {
    const [commitHash, shortHash, commitDate, commitSubject] = git([
      'log', '-1', '--format=%H%n%h%n%cI%n%s'
    ]).split('\n');
    const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
    return { commitHash, shortHash, commitDate, commitSubject, branch };
  } catch (err) {
    console.error('Auto-update: không đọc được phiên bản Git hiện tại:', err);
    return null;
  }
}

export interface UpdateCheckResult {
  checked: boolean;
  upToDate: boolean;
  reason?: string;
  current?: VersionInfo;
  remoteShortHash?: string;
  remoteSubject?: string;
  behindCount?: number;
}

function getUpstream(): string | null {
  try {
    return git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
  } catch {
    return null; // nhánh hiện tại không theo dõi nhánh remote nào
  }
}

// Chỉ fetch + so sánh, không thay đổi gì trên đĩa.
export async function checkForUpdate(): Promise<UpdateCheckResult> {
  const current = getVersionInfo() || undefined;
  try {
    const upstream = getUpstream();
    if (!upstream) {
      return { checked: false, upToDate: true, reason: 'Nhánh hiện tại không theo dõi nhánh remote nào trên GitHub.', current };
    }
    git(['fetch', '--quiet', 'origin']);
    await SettingsRepository.update('lastUpdateCheckAt', new Date().toISOString());

    const localHash = git(['rev-parse', 'HEAD']);
    const remoteHash = git(['rev-parse', upstream]);
    if (localHash === remoteHash) {
      return { checked: true, upToDate: true, current };
    }

    const behindCount = Number(git(['rev-list', '--count', `${localHash}..${remoteHash}`]));
    const [remoteShortHash, remoteSubject] = git(['log', '-1', '--format=%h%n%s', remoteHash]).split('\n');
    return { checked: true, upToDate: false, current, remoteShortHash, remoteSubject, behindCount };
  } catch (err: any) {
    return { checked: false, upToDate: true, reason: 'Lỗi khi kiểm tra cập nhật: ' + err.message, current };
  }
}

export interface UpdateResult {
  updated: boolean;
  reason?: string;
  fromShortHash?: string;
  toShortHash?: string;
  willRestart?: boolean;
}

// Thực hiện cập nhật thật sự: pull + cài dependency nếu cần + thoát tiến
// trình để trình quản lý dịch vụ khởi động lại với code mới.
export async function performUpdate(): Promise<UpdateResult> {
  const upstream = getUpstream();
  if (!upstream) {
    return { updated: false, reason: 'Nhánh hiện tại không theo dõi nhánh remote nào trên GitHub.' };
  }

  // Đừng bao giờ tự pull đè lên thay đổi chưa commit trên server — admin cần
  // tự kiểm tra tay trong trường hợp này.
  const dirty = git(['status', '--porcelain']);
  if (dirty) {
    return { updated: false, reason: 'Có thay đổi cục bộ chưa commit trên server, không tự động cập nhật. Vui lòng kiểm tra tay.' };
  }

  try {
    git(['fetch', '--quiet', 'origin']);
    const fromHash = git(['rev-parse', 'HEAD']);
    const remoteHash = git(['rev-parse', upstream]);
    if (fromHash === remoteHash) {
      return { updated: false, reason: 'Đã là bản mới nhất.' };
    }

    const changedFiles = git(['diff', '--name-only', fromHash, remoteHash]);
    const depsChanged = /(^|\n)(package\.json|package-lock\.json)$/.test(changedFiles);

    // Fast-forward only: nếu lịch sử cục bộ và remote rẽ nhánh (vd. ai đó
    // commit thẳng trên server), lệnh này báo lỗi thay vì tạo merge commit
    // hay ghi đè — an toàn hơn cho một máy chủ đang chạy.
    git(['merge', '--ff-only', upstream]);

    if (depsChanged) {
      console.log('Auto-update: package.json/package-lock.json thay đổi, chạy npm install...');
      execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund'], {
        cwd: REPO_ROOT,
        stdio: 'inherit'
      });
    }

    await SettingsRepository.update('lastAutoUpdateAt', new Date().toISOString());

    const fromShortHash = fromHash.slice(0, 7);
    const toShortHash = remoteHash.slice(0, 7);
    console.log(`Auto-update: đã cập nhật từ ${fromShortHash} lên ${toShortHash}. Khởi động lại tiến trình...`);

    // Thoát sau một khoảng trễ ngắn để response HTTP (nếu có) kịp gửi về
    // trình duyệt trước khi tiến trình biến mất.
    setTimeout(() => process.exit(0), 1500);

    return { updated: true, fromShortHash, toShortHash, willRestart: true };
  } catch (err: any) {
    console.error('Auto-update: lỗi khi cập nhật:', err);
    return { updated: false, reason: 'Lỗi khi cập nhật: ' + err.message };
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

async function autoUpdateTick(): Promise<void> {
  const settings: any = await SettingsService.getSettings();
  if (!settings.autoUpdateEnabled) return;
  const result = await performUpdate();
  if (result.updated) {
    console.log(`Auto-update: tự động cập nhật thành công (${result.fromShortHash} → ${result.toShortHash}).`);
  } else if (result.reason && result.reason !== 'Đã là bản mới nhất.') {
    console.warn('Auto-update:', result.reason);
  }
}

export function startAutoUpdateLoop(): void {
  if (timer) return;
  const scheduleNext = async () => {
    const settings: any = await SettingsService.getSettings();
    const intervalMs = Math.max(1, Number(settings.autoUpdateIntervalHours) || 6) * 60 * 60 * 1000;
    timer = setTimeout(async () => {
      await autoUpdateTick().catch(err => console.error('Auto-update tick error:', err));
      scheduleNext();
    }, intervalMs);
  };
  scheduleNext();
}
