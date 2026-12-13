import { readFileSync } from 'node:fs';

import { numericColumns, pdfCell, renderPdf } from '../../src/app/core/export/pdf-document';

describe('pdfCell', () => {
  it('writes numbers the French way, without grouping years', () => {
    expect(pdfCell(5.57)).toBe('5,57');
    expect(pdfCell(17.6666)).toBe('17,67');
    expect(pdfCell(2027)).toBe('2027');
    expect(pdfCell(0)).toBe('0');
  });

  it('handles empty values and yes/no', () => {
    expect(pdfCell(null)).toBe('');
    expect(pdfCell(undefined)).toBe('');
    expect(pdfCell(true)).toBe('Oui');
    expect(pdfCell(false)).toBe('Non');
  });

  it('replaces the narrow spaces the fonts do not have', () => {
    expect(pdfCell('1\u202f000')).toBe('1\u00a0000');
  });
});

describe('numericColumns', () => {
  it('finds grades, rates and counts, ignoring empty cells', () => {
    const body = [
      ['Ben Ali', 'ING4', '14,25', '+1', '85 %', ''],
      ['Dridi', 'LM3', '—', '', '7 (100 %)', ''],
    ];
    expect(numericColumns(body)).toEqual([2, 3, 4]);
  });

  it('keeps dates and mixed text on the left', () => {
    expect(numericColumns([['12/12/2026', '5 membres', 3]])).toEqual([2]);
    expect(numericColumns([])).toEqual([]);
  });
});

describe('renderPdf', () => {
  const spec = {
    title: 'Équipes',
    sections: [{ heading: 'A', note: 'Encadrant : B', head: ['Nom', 'Note'], body: [['محمد', 12.5]] }],
  };
  const start = async (blob: Blob) => (await blob.text()).slice(0, 5);

  afterEach(() => vi.unstubAllGlobals());

  it('embeds the fonts and the logo', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (path: string) => {
      asked.push(path);
      return new Response(readFileSync(`src/${path}`));
    });
    const blob = await renderPdf(spec);
    expect(await start(blob)).toBe('%PDF-');
    expect(await blob.text()).toContain('/FontFile2');
    expect(asked).toHaveLength(3);
  });

  it('still produces a document when they cannot be loaded (offline)', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline');
    });
    const blob = await renderPdf(spec);
    expect(await start(blob)).toBe('%PDF-');
    expect(await blob.text()).not.toContain('/FontFile2');
  });
});
