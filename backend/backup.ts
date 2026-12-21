// Periodic off-machine backup. database/ and storage/ now live on local disk
// (see server.ts's STORAGE_PATH/DB_PATH comment) rather than a cloud-synced
// Drive folder, so nothing protects them from a lost/failed machine anymore.
// This mirrors both into an Admin-configured folder — normally the OneDrive
// sync folder — so OneDrive's own versioning and multi-device copies become
// the actual off-site backup.
import fs from 'fs';
import path from 'path';
import { SettingsService } from './services.js';
import { SettingsRepository } from './repositories.js';

const BACKUP_INTERVAL_MS = 6 * 60 * 60 * 1000; // mỗi 6 giờ

// Mirrors src into dest file-by-file, skipping files that already match by
// size/mtime so a sweep only writes what actually changed. Uses a plain
// read+write rather than fs.copyFileSync/fs.cpSync's native fast path —
// OneDrive's Files On-Demand sync engine can reject that the same way
// Google Drive's virtual filesystem did (see safeCopyFileSync in services.ts).
function mirrorDir(src: string, dest: string): void {
  if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      mirrorDir(srcPath, destPath);
      continue;
    }
    if (!entry.isFile()) continue;
    try {
      const srcStat = fs.statSync(srcPath);
      let needsCopy = true;
      if (fs.existsSync(destPath)) {
        const destStat = fs.statSync(destPath);
        needsCopy = srcStat.size !== destStat.size || srcStat.mtimeMs > destStat.mtimeMs;
      }
      if (needsCopy) {
        fs.writeFileSync(destPath, fs.readFileSync(srcPath));
      }
    } catch (err) {
      console.error(`Backup: lỗi khi sao lưu "${srcPath}":`, err);
    }
  }
}

export async function runBackupSweep(): Promise<void> {
  const settings: any = await SettingsService.getSettings();
  if (!settings.backupEnabled) return;
  const destRoot = settings.backupFolder;
  if (!destRoot) return;

  try {
    if (!fs.existsSync(destRoot)) fs.mkdirSync(destRoot, { recursive: true });

    const storageRoot = process.env.STORAGE_PATH || path.join(process.cwd(), 'storage');
    if (fs.existsSync(storageRoot)) {
      mirrorDir(storageRoot, path.join(destRoot, 'storage'));
    }

    const dbPath = process.env.DB_PATH || path.join(process.cwd(), 'database', 'app_json_db.json');
    if (fs.existsSync(dbPath)) {
      const dbDestDir = path.join(destRoot, 'database');
      if (!fs.existsSync(dbDestDir)) fs.mkdirSync(dbDestDir, { recursive: true });
      fs.writeFileSync(path.join(dbDestDir, path.basename(dbPath)), fs.readFileSync(dbPath));
    }

    await SettingsRepository.update('lastBackupAt', new Date().toISOString());
    console.log(`Backup: hoàn tất sao lưu vào "${destRoot}"`);
  } catch (err) {
    console.error('Backup: lỗi khi sao lưu:', err);
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

export function startBackupLoop(): void {
  if (timer) return;
  // Run once shortly after startup too, not just on the first interval tick —
  // otherwise enabling the feature means waiting up to BACKUP_INTERVAL_MS for
  // the very first copy.
  runBackupSweep().catch(err => console.error('Backup sweep error:', err));
  timer = setInterval(() => {
    runBackupSweep().catch(err => console.error('Backup sweep error:', err));
  }, BACKUP_INTERVAL_MS);
}
