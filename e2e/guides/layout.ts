import fs from 'node:fs';
import path from 'node:path';

import { type Guide, typeset } from '../../src/app/features/help/guides';

/**
 * Layout of the PDF guides: a navy cover band, the table of contents, then one
 * block per topic, with a phone screenshot beside the text or a wide one below.
 */

export function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function fileName(title: string): string {
  return title
    .replace(/[’']/g, ' ')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function dataUrl(file: string, type: string): string {
  return `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
}

function fonts(root: string): string {
  const dir = (pkg: string) => path.join(root, 'node_modules/@fontsource-variable', pkg, 'files');
  const face = (family: string, pkg: string) =>
    ['latin', 'latin-ext']
      .map(
        (subset) =>
          `@font-face{font-family:'${family}';font-weight:100 900;font-display:block;src:url(${dataUrl(
            path.join(dir(pkg), `${pkg}-${subset}-wght-normal.woff2`),
            'font/woff2',
          )}) format('woff2');}`,
      )
      .join('\n');
  return face('Inter', 'inter') + '\n' + face('Lexend', 'lexend');
}

const CSS = `
* { box-sizing: border-box; }
body { margin: 0; font-family: Inter, sans-serif; font-size: 10.2pt; line-height: 1.5; color: #101b33;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.cover { padding: 9mm 10mm 8mm; border-radius: 5mm; color: #fff;
  background: radial-gradient(90mm 60mm at 100% 0%, rgba(57,193,187,.3), transparent 65%), linear-gradient(160deg, #00276a, #003c9a); }
.cover img { height: 9mm; display: block; }
.eyebrow { margin: 7mm 0 1mm; font-size: 8pt; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: #9de3de; }
h1 { margin: 0; font-family: Lexend, Inter, sans-serif; font-size: 24pt; line-height: 1.15; }
.summary { margin: 2mm 0 0; font-size: 11pt; color: rgba(255,255,255,.86); max-width: 140mm; }
.date { margin: 4mm 0 0; font-size: 8pt; color: rgba(255,255,255,.7); }
.toc { margin: 6mm 0 2mm; padding: 4mm 5mm; border-radius: 3mm; background: #f5f7fb; columns: 2; column-gap: 8mm; }
.toc div { break-inside: avoid; padding: .8mm 0; color: #003c9a; }
.toc b { display: inline-block; min-width: 6mm; color: #5a6680; }
.topic { padding: 6mm 0 3mm; border-top: 1px solid #dde2ec; break-inside: avoid; }
.topic.tall { break-inside: auto; }
.cover + .toc + .topic { border-top: 0; }
h2 { display: flex; align-items: center; gap: 3mm; margin: 0 0 2.5mm; font-family: Lexend, Inter, sans-serif;
  font-size: 13pt; line-height: 1.3; color: #003283; break-after: avoid; }
h2 .n { display: inline-grid; place-items: center; width: 7.5mm; height: 7.5mm; border-radius: 50%;
  background: #eef3fb; color: #003c9a; font-size: 9.5pt; font-weight: 700; flex: none; }
p { margin: 0 0 2.5mm; }
ol { list-style: none; counter-reset: s; margin: 0 0 2.5mm; padding: 0; }
ol li { counter-increment: s; position: relative; padding-left: 8.5mm; margin: 0 0 2mm; min-height: 6mm; }
ol li::before { content: counter(s); position: absolute; left: 0; top: .3mm; width: 5.6mm; height: 5.6mm;
  border-radius: 50%; background: #003c9a; color: #fff; font-size: 8pt; font-weight: 700;
  display: grid; place-items: center; }
ul { margin: 0 0 2.5mm; padding-left: 5mm; }
ul li { margin: 0 0 1.5mm; }
ul li::marker { color: #178b86; }
.note { margin: 2mm 0 1mm; padding: 2.5mm 3.5mm; border-left: 1mm solid #24a6a0; border-radius: 2mm;
  background: #e8f8f7; font-size: 9.5pt; }
.with-phone { display: grid; grid-template-columns: 1fr 50mm; gap: 7mm; align-items: start; }
.phone { width: 50mm; border-radius: 5mm; border: 1.6mm solid #101b33; overflow: hidden; background: #101b33;
  box-shadow: 0 1mm 3mm rgba(16,27,51,.18); }
.phone img { display: block; width: 100%; }
.screen { margin: 3mm 0 0; border: 1px solid #dde2ec; border-radius: 2.5mm; overflow: hidden;
  box-shadow: 0 .6mm 2mm rgba(16,27,51,.1); }
.screen img { display: block; width: 100%; }
`;

function list(items: readonly string[] | undefined, tag: 'ol' | 'ul'): string {
  return items?.length ? `<${tag}>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</${tag}>` : '';
}

export interface LayoutOptions {
  /** Project folder: fonts and logo come from it. */
  root: string;
  /** Folder of the screenshots, named `guide.topic.png`. */
  shots: string;
  /** Date of the version, written out. */
  date: string;
  /** Wide screenshots under the text; else phone screenshots beside it. */
  desktop: boolean;
}

/** One guide as a printable HTML document (A4), self-contained. */
export function guideHtml(guide: Guide, { root, shots, date, desktop }: LayoutOptions): string {
  const logo = dataUrl(path.join(root, 'src/assets/brand/sesame-lockup-white.svg'), 'image/svg+xml');
  const topics = guide.topics
    .map((t, i) => {
      const file = path.join(shots, `${guide.id}.${t.id}.png`);
      const img = fs.existsSync(file) ? dataUrl(file, 'image/png') : null;
      const text = `
        ${t.intro ? `<p>${esc(t.intro)}</p>` : ''}
        ${list(t.steps, 'ol')}
        ${list(t.points, 'ul')}
        ${t.note ? `<p class="note">${esc(t.note)}</p>` : ''}`;
      const title = `<h2><span class="n">${i + 1}</span>${esc(t.title)}</h2>`;
      if (!img) return `<section class="topic">${title}${text}</section>`;
      if (desktop) {
        return `<section class="topic tall">${title}${text}<div class="screen"><img src="${img}" alt=""></div></section>`;
      }
      return `<section class="topic">${title}<div class="with-phone"><div>${text}</div>
        <div class="phone"><img src="${img}" alt=""></div></div></section>`;
    })
    .join('\n');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(guide.title)}</title>
    <style>${fonts(root)}${CSS}</style></head><body>
    <header class="cover">
      <img src="${logo}" alt="SESAME">
      <p class="eyebrow">Challenge d’Entreprendre · Guide</p>
      <h1>${esc(guide.title)}</h1>
      <p class="summary">${esc(guide.summary)}</p>
      <p class="date">${esc(typeset(`Version du ${date} · aussi dans l’application, menu « Aide »`))}</p>
    </header>
    <nav class="toc">${guide.topics.map((t, i) => `<div><b>${i + 1}</b>${esc(t.title)}</div>`).join('')}</nav>
    ${topics}
    </body></html>`;
}
