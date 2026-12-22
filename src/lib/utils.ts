import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(date: string | Date) {
  if (!date) return '';
  const d = new Date(date);
  return d.toLocaleDateString('vi-VN');
}

// Document.digitalLocation can hold several "Thư mục lưu trữ số" (StorageFolder)
// ids at once (a document may be filed under more than one dossier), but
// legacy records may still have it as a single plain string — normalize
// either shape into an array so every read site can just use .includes().
export function toLocationArray(value: string[] | string | null | undefined): string[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

// Strips Vietnamese diacritics and lowercases, so search/filter can match
// "cong van" against "Công văn" and tolerate missing accents.
export function normalizeVN(input: string | null | undefined): string {
  if (!input) return '';
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
}
