import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';

import { pdfCell, renderPdf } from './pdf-document';

export type Cell = string | number | boolean | null | undefined | Date;

export interface SheetSpec {
  /** Sheet name (truncated to 31 characters, Excel's limit). */
  name: string;
  rows: readonly Record<string, Cell>[];
}

export interface PdfSection {
  heading?: string;
  /** Second line under the heading (a supervisor, a remark). */
  note?: string;
  head: string[];
  body: Cell[][];
}

export interface PdfSpec {
  title: string;
  subtitle?: string;
  sections: PdfSection[];
  landscape?: boolean;
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function safeSheetName(name: string, used: Set<string>): string {
  const base = name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31) || 'Feuille';
  let candidate = base;
  for (let n = 2; used.has(candidate); n++) candidate = `${base.slice(0, 28)} ${n}`;
  used.add(candidate);
  return candidate;
}

export function stamp(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`;
}

/**
 * Excel (SheetJS) and PDF (jsPDF) exports, and spreadsheet reading for imports.
 * Both libraries are loaded on demand so they never weigh on the first load.
 * On Android the file is written to the cache and handed to the share sheet.
 */
@Injectable({ providedIn: 'root' })
export class ExportService {
  async excel(filename: string, sheets: readonly SheetSpec[]): Promise<void> {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    const used = new Set<string>();
    for (const sheet of sheets) {
      const ws = XLSX.utils.json_to_sheet(
        sheet.rows.map((r) => ({ ...r })),
        { cellDates: true },
      );
      // Column widths from the longest value of each column (capped).
      const headers = Object.keys(sheet.rows[0] ?? {});
      ws['!cols'] = headers.map((h) => ({
        wch: Math.min(60, Math.max(h.length, ...sheet.rows.map((r) => pdfCell(r[h]).length)) + 2),
      }));
      XLSX.utils.book_append_sheet(wb, ws, safeSheetName(sheet.name, used));
    }
    const data = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer;
    await this.save(`${filename}.xlsx`, new Blob([data], { type: XLSX_MIME }));
  }

  async pdf(filename: string, spec: PdfSpec): Promise<void> {
    await this.save(`${filename}.pdf`, await renderPdf(spec));
  }

  /** Reads the first sheet of an Excel/CSV file as rows keyed by header. */
  async readSheet(file: File): Promise<Record<string, unknown>[]> {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    const first = wb.SheetNames[0];
    if (!first) return [];
    return XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[first], { defval: '', raw: false });
  }

  private async save(filename: string, blob: Blob): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      const [{ Filesystem, Directory }, { Share }] = await Promise.all([
        import('@capacitor/filesystem'),
        import('@capacitor/share'),
      ]);
      const data = await blobToBase64(blob);
      const written = await Filesystem.writeFile({ path: filename, data, directory: Directory.Cache });
      try {
        await Share.share({ title: filename, url: written.uri, dialogTitle: 'Enregistrer ou partager' });
      } catch (err) {
        // Closing the share sheet is a choice, not an error.
        if (!/cancell?ed/i.test((err as Error)?.message ?? '')) throw err;
      }
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
