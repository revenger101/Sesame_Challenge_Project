import type { jsPDF } from 'jspdf';
import type { CellDef, RowInput, UserOptions } from 'jspdf-autotable';

import { formatDate } from '../../shared/format';

import type { PdfSection, PdfSpec } from './export.service';

type Rgb = [number, number, number];

const NAVY: Rgb = [0, 60, 154];
const TEAL: Rgb = [57, 193, 187];
const INK: Rgb = [27, 39, 64];
const MUTED: Rgb = [91, 102, 126];
const LINE: Rgb = [222, 228, 238];
const ZEBRA: Rgb = [247, 249, 252];
const TINT: Rgb = [238, 243, 251];

const MARGIN = 14;
/** Room kept for the footer. */
const BOTTOM = 18;
const FONT = 'Challenge';
/** Longer tables may be split between pages; shorter ones stay in one piece. */
const KEEP_TOGETHER_ROWS = 24;

/** jsPDF joins Arabic letters but prints them from left to right unless it is told the text is in reading order. */
const READING_ORDER = { isInputVisual: false, isOutputVisual: true };

const numberFmt = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2, useGrouping: false });

export function pdfCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return formatDate(value, 'datetime');
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non';
  if (typeof value === 'number') return numberFmt.format(value);
  // Narrow no-break spaces (French formats) are not in the PDF fonts.
  return String(value).replace(/\u202f/g, '\u00a0');
}

/** Columns that hold only numbers (grades, counts, rates) are aligned on the right. */
export function numericColumns(body: readonly (readonly unknown[])[]): number[] {
  const isNumber = (t: string) => /^[+-]?\d[\d\s,./()%]*$/.test(t) && !/^\d+\/\d+\/\d{4}/.test(t);
  return (body[0] ?? []).flatMap((_, col) => {
    const texts = body.map((row) => pdfCell(row[col])).filter((t) => t !== '' && t !== '—');
    return texts.length > 0 && texts.every(isNumber) ? [col] : [];
  });
}

async function asset(path: string): Promise<Response> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response;
}

function toBinary(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return text;
}

/** Own fonts: the PDF built-in ones have neither Arabic nor letters such as « Ş ». */
async function loadFonts(doc: jsPDF): Promise<string> {
  try {
    const files = await Promise.all(
      (['regular', 'bold'] as const).map(async (weight) => ({
        weight,
        data: toBinary(await (await asset(`assets/fonts/challenge-${weight}.ttf`)).arrayBuffer()),
      })),
    );
    for (const { weight, data } of files) {
      doc.addFileToVFS(`challenge-${weight}.ttf`, data);
      doc.addFont(`challenge-${weight}.ttf`, FONT, weight === 'bold' ? 'bold' : 'normal');
    }
    return FONT;
  } catch {
    return 'helvetica'; // Offline before the first export: still produce the document.
  }
}

/** Draws the SESAME logo as vectors (its SVG only uses absolute M, L, C and Z). Returns its width. */
async function drawLogo(doc: jsPDF, x: number, y: number, height: number): Promise<number> {
  try {
    const svg = await (await asset('assets/brand/sesame-lockup.svg')).text();
    const [, w, h] = (/viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg) ?? []).map(Number);
    const k = height / h;
    for (const [, fill, d] of svg.matchAll(/<path fill="(#[0-9A-Fa-f]{6})" d="([^"]+)"/g)) {
      const ops: { op: 'm' | 'l' | 'c' | 'h'; c: number[] }[] = [];
      for (const [, command, args] of d.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
        const points = (args.match(/-?[\d.]+/g) ?? []).map((n, i) => Number(n) * k + (i % 2 ? y : x));
        const size = command === 'C' ? 6 : 2;
        for (let i = 0; i < points.length; i += size) {
          const op = command === 'M' && i === 0 ? 'm' : command === 'C' ? 'c' : 'l';
          ops.push({ op, c: points.slice(i, i + size) });
        }
        if (command === 'Z') ops.push({ op: 'h', c: [] });
      }
      doc.setFillColor(fill);
      doc.path(ops).fillEvenOdd();
    }
    return w * k;
  } catch {
    return 0; // The logo is decoration: never block an export for it.
  }
}

/** A4 document with the SESAME header, one table per section, and a footer on every page. */
export async function renderPdf(spec: PdfSpec): Promise<Blob> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({
    orientation: spec.landscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });
  doc.setProperties({ title: spec.title, author: 'Université SESAME', creator: "Challenge d'Entreprendre" });
  doc.setLanguage('fr');

  const font = await loadFonts(doc);
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const right = width - MARGIN;
  const text = (style: 'normal' | 'bold', size: number, color: Rgb) => {
    doc.setFont(font, style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };

  await drawLogo(doc, MARGIN, 11, 13);
  text('normal', 8, MUTED);
  doc.text(`Généré le ${pdfCell(new Date())}`, right, 18.5, { align: 'right' });

  text('bold', 16, NAVY);
  const title = doc.splitTextToSize(pdfCell(spec.title), width - 2 * MARGIN) as string[];
  doc.text(title, MARGIN, 35, READING_ORDER);
  let y = 35 + (title.length - 1) * 6.5;
  if (spec.subtitle) {
    y += 5.5;
    text('normal', 9.5, MUTED);
    doc.text(pdfCell(spec.subtitle), MARGIN, y, READING_ORDER);
  }
  y += 4;
  doc.setFillColor(...TEAL);
  doc.rect(MARGIN, y, 18, 0.9, 'F');
  y += 6;

  spec.sections.forEach((section, index) => {
    autoTable(doc, {
      ...sectionTable(section, width - 2 * MARGIN),
      startY: y,
      margin: { left: MARGIN, right: MARGIN, top: 16, bottom: BOTTOM },
      // The title is part of the table, so it never stays alone at the bottom of a page.
      pageBreak: index > 0 && section.body.length <= KEEP_TOGETHER_ROWS ? 'avoid' : 'auto',
      styles: {
        font,
        fontSize: 8.5,
        cellPadding: { vertical: 1.5, horizontal: 2 },
        textColor: INK,
        valign: 'middle',
        textOptions: READING_ORDER,
      },
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 7;
  });

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.2);
    doc.line(MARGIN, height - 13, right, height - 13);
    text('normal', 7.5, MUTED);
    doc.text(`Université SESAME · ${pdfCell(spec.title)}`, MARGIN, height - 8.5, READING_ORDER);
    doc.text(`Page ${page} / ${pages}`, right, height - 8.5, { align: 'right' });
  }
  return doc.output('blob');
}

function sectionTable(section: PdfSection, width: number): UserOptions {
  const numeric = new Set(numericColumns(section.body));
  const halign = (col: number) => (numeric.has(col) ? 'right' : 'left');
  const band = (content: string, styles: CellDef['styles']): RowInput => [
    { content: pdfCell(content), colSpan: section.head.length, styles: { fillColor: false, ...styles } },
  ];
  const head: RowInput[] = [];
  if (section.heading)
    head.push(
      band(section.heading, {
        fontSize: 11,
        textColor: NAVY,
        cellPadding: { top: 1, bottom: section.note ? 0.4 : 2, horizontal: 0 },
      }),
    );
  if (section.note)
    head.push(
      band(section.note, {
        fontStyle: 'normal',
        textColor: MUTED,
        cellPadding: { top: 0, bottom: 2, horizontal: 0 },
      }),
    );
  head.push(section.head.map((content, col) => ({ content: pdfCell(content), styles: { halign: halign(col) } })));
  return {
    head,
    body: section.body.map((row) => row.map(pdfCell)),
    theme: 'plain',
    // A label and its count: keep them close enough to read across.
    tableWidth: section.head.length === 2 && numeric.has(1) ? width * 0.55 : width,
    rowPageBreak: 'avoid',
    headStyles: { fontStyle: 'bold', fillColor: TINT, textColor: NAVY },
    alternateRowStyles: { fillColor: ZEBRA },
    columnStyles: Object.fromEntries(section.head.map((_, col) => [col, { halign: halign(col) }])),
  };
}
