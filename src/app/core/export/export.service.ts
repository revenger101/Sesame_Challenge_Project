import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';

import { formatDate } from '../../shared/format';

export type Cell = string | number | boolean | null | undefined | Date;

export interface SheetSpec {
  /** Sheet name (truncated to 31 characters, Excel's limit). */
  name: string;
  rows: readonly Record<string, Cell>[];
}

export interface PdfSection {
  heading?: string;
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

function pdfCell(value: Cell): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return formatDate(value, 'datetime');
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non';
  return String(value);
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
    const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
    const doc = new jsPDF({ orientation: spec.landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
    const width = doc.internal.pageSize.getWidth();
    doc.setFontSize(15);
    doc.text(spec.title, 14, 16);
    doc.setFontSize(9);
    doc.setTextColor(110);
    doc.text(spec.subtitle ?? `Généré le ${formatDate(new Date(), 'datetime')}`, 14, 22);
    doc.setTextColor(0);
    let y = 28;
    for (const section of spec.sections) {
      if (section.heading) {
        if (y > doc.internal.pageSize.getHeight() - 30) {
          doc.addPage();
          y = 16;
        }
        doc.setFontSize(11);
        doc.text(section.heading, 14, y + 4);
        y += 7;
      }
      autoTable(doc, {
        head: [section.head],
        body: section.body.map((row) => row.map(pdfCell)),
        startY: y,
        margin: { left: 14, right: 14 },
        styles: { fontSize: 8, cellPadding: 1.6, overflow: 'linebreak' },
        headStyles: { fillColor: [31, 78, 156], textColor: 255 },
        alternateRowStyles: { fillColor: [245, 246, 248] },
        tableWidth: width - 28,
      });
      y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 8;
    }
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(140);
      doc.text(
        `Challenge d'Entreprendre – Université SESAME · ${i}/${pages}`,
        14,
        doc.internal.pageSize.getHeight() - 8,
      );
    }
    await this.save(`${filename}.pdf`, doc.output('blob'));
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
      await Share.share({ title: filename, url: written.uri, dialogTitle: 'Enregistrer ou partager' });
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
