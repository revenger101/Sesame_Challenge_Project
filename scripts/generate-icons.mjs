/**
 * Draws every app icon from the SESAME symbol (src/assets/brand/sesame-symbol.svg),
 * without any dependency: the paths are flattened, filled with supersampling and
 * encoded as PNG with node:zlib.
 *
 *   npm run icons
 *
 * Writes the web icons (src/favicon.ico, src/assets/icon/), the logo of the e-mails and the Android vector
 * drawables (design/android/res/, installed by `npm run android:brand`).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const TEAL = '#39C1BB';
const WHITE = '#FFFFFF';
const NAVY = '#003C9A';
/** Header of the e-mails (scripts/lib/mail.ts). */
const MAIL_NAVY = '#00276A';
/** Tile: brand navy, a little deeper towards the bottom right. */
const TILE = ['#0A4AAE', '#002C78'];
const TILE_RADIUS = 0.22;

// ── Symbol ───────────────────────────────────────────────────────────────────

/** The teal path of a brand drawing (outer strokes) and the other one (inner S, and the name if any). */
function readPaths(file) {
  const svg = readFileSync(resolve(ROOT, 'src/assets/brand', file), 'utf8');
  const paths = Object.fromEntries(
    [...svg.matchAll(/<path fill="(#[0-9A-F]{6})" d="([^"]+)"/gi)].map((m) => [
      m[1].toUpperCase() === TEAL ? 'outer' : 'inner',
      m[2],
    ]),
  );
  if (!paths.outer || !paths.inner) throw new Error(`${file}: expected one teal path and another one.`);
  return paths;
}
const PATHS = readPaths('sesame-symbol.svg');

/** Polygons of a path made of absolute M, L and C commands. */
function flatten(d) {
  const polygons = [];
  let polygon = [];
  let x = 0;
  let y = 0;
  for (const [, command, args] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const n = (args.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (command === 'M') {
      polygon = [];
      polygons.push(polygon);
    } else if (command !== 'L' && command !== 'C') {
      throw new Error(`Path command ${command} is not supported.`);
    }
    const step = command === 'C' ? 6 : 2;
    for (let i = 0; i < n.length; i += step) {
      if (command === 'C') {
        const [x1, y1, x2, y2, x3, y3] = n.slice(i, i + 6);
        for (let k = 1; k <= 16; k++) {
          const t = k / 16;
          const u = 1 - t;
          polygon.push([
            u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
            u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
          ]);
        }
        [x, y] = [x3, y3];
      } else {
        [x, y] = [n[i], n[i + 1]];
        polygon.push([x, y]);
      }
    }
  }
  return polygons;
}

const POLYGONS = { outer: flatten(PATHS.outer), inner: flatten(PATHS.inner) };

/** Scale and offset that centre the drawn parts in a square of the given size. */
function placement(size, height, colors) {
  const points = Object.keys(colors).flatMap((part) => POLYGONS[part].flat());
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = (size * height) / (bottom - top);
  return { scale, ox: size / 2 - ((left + right) / 2) * scale, oy: size / 2 - ((top + bottom) / 2) * scale };
}

// ── Raster ───────────────────────────────────────────────────────────────────

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Adds the even-odd coverage (0–1 per pixel) of polygons placed at (ox, oy) with a scale. Square by default. */
function coverage(size, polygons, scale, ox, oy, height = size) {
  const ss = 8;
  const out = new Float32Array(size * height);
  const edges = polygons.flatMap((p) => p.map((a, i) => [a, p[(i + 1) % p.length]]));
  for (let row = 0; row < height * ss; row++) {
    const y = ((row + 0.5) / ss - oy) / scale;
    const hits = [];
    for (const [a, b] of edges) {
      if (a[1] <= y !== b[1] <= y) hits.push((a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) * scale + ox);
    }
    hits.sort((m, n) => m - n);
    const line = Math.floor(row / ss) * size;
    for (let i = 0; i + 1 < hits.length; i += 2) {
      const from = Math.max(0, hits[i]);
      const to = Math.min(size, hits[i + 1]);
      for (let px = Math.floor(from); px < to; px++) {
        out[line + px] += (Math.min(to, px + 1) - Math.max(from, px)) / ss;
      }
    }
  }
  return out;
}

/** Rounded square filling the whole image, as a polygon. */
function tilePolygon(size, radius) {
  const r = size * radius;
  const points = [];
  for (const [cx, cy, start] of [
    [size - r, r, -90],
    [size - r, size - r, 0],
    [r, size - r, 90],
    [r, r, 180],
  ]) {
    for (let k = 0; k <= 32; k++) {
      const a = ((start + (90 * k) / 32) * Math.PI) / 180;
      points.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  }
  return [points];
}

/**
 * One square icon.
 *   tile    'rounded' (transparent corners), 'full' (opaque square) or null
 *   height  height of the drawing, as a share of the icon
 *   colors  fill of the two parts of the symbol; a part left out is not drawn
 */
function render(size, { tile, height, colors }) {
  const rgba = Buffer.alloc(size * size * 4);
  const acc = new Float64Array(size * size * 4); // premultiplied
  const paint = (mask, colorAt) => {
    for (let i = 0; i < size * size; i++) {
      const a = Math.min(1, mask[i]);
      if (a <= 0) continue;
      const c = colorAt(i % size, Math.floor(i / size));
      for (let k = 0; k < 3; k++) acc[i * 4 + k] = c[k] * a + acc[i * 4 + k] * (1 - a);
      acc[i * 4 + 3] = a + acc[i * 4 + 3] * (1 - a);
    }
  };
  if (tile) {
    const [from, to] = TILE.map(rgb);
    const mask =
      tile === 'full' ? new Float32Array(size * size).fill(1) : coverage(size, tilePolygon(size, TILE_RADIUS), 1, 0, 0);
    paint(mask, (x, y) => {
      const t = (x + y) / (2 * size);
      return from.map((c, k) => c + (to[k] - c) * t);
    });
  }
  const { scale, ox, oy } = placement(size, height, colors);
  for (const part of Object.keys(colors)) {
    const color = rgb(colors[part]);
    paint(coverage(size, POLYGONS[part], scale, ox, oy), () => color);
  }
  for (let i = 0; i < size * size; i++) {
    const a = acc[i * 4 + 3];
    if (a <= 0) continue;
    for (let k = 0; k < 3; k++) rgba[i * 4 + k] = Math.round(acc[i * 4 + k] / a);
    rgba[i * 4 + 3] = Math.round(a * 255);
  }
  return png(size, rgba);
}

/**
 * Logo with the name, for the e-mails: mail programs do not show SVG. Opaque on
 * the navy of their header, so that it stays readable when a mail program in
 * dark mode changes the colours around it.
 */
function mailLogo(height) {
  const paths = readPaths('sesame-lockup.svg');
  const polygons = { outer: flatten(paths.outer), inner: flatten(paths.inner) };
  const points = Object.values(polygons).flat(2);
  const [left, top] = [0, 1].map((i) => Math.min(...points.map((p) => p[i])));
  const [right, bottom] = [0, 1].map((i) => Math.max(...points.map((p) => p[i])));
  const scale = height / (bottom - top);
  const width = Math.ceil((right - left) * scale);
  const rgba = Buffer.alloc(width * height * 4, Buffer.from([...rgb(MAIL_NAVY), 255]));
  for (const [part, color] of [
    ['outer', rgb(TEAL)],
    ['inner', rgb(WHITE)],
  ]) {
    const mask = coverage(width, polygons[part], scale, -left * scale, -top * scale, height);
    for (let i = 0; i < width * height; i++) {
      const a = Math.min(1, mask[i]);
      for (let k = 0; k < 3; k++) rgba[i * 4 + k] = Math.round(color[k] * a + rgba[i * 4 + k] * (1 - a));
    }
  }
  return png(width, rgba, height);
}

// ── Encoding ─────────────────────────────────────────────────────────────────

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size, rgba, height = size) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Windows icon holding one PNG per size. */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2); // type: icon
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head[at] = size;
    head[at + 1] = size;
    head.writeUInt16LE(1, at + 4); // planes
    head.writeUInt16LE(32, at + 6); // bits per pixel
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.data)]);
}

// ── Web icons ────────────────────────────────────────────────────────────────

const onTile = { outer: TEAL, inner: WHITE };
/** Under about 40 px the whole symbol blurs: browser tabs show the inner S alone. */
const TAB = { tile: 'rounded', height: 0.84, colors: { inner: WHITE } };

const round = (n) => Math.round(n * 1000) / 1000;
const precise = (n) => Number(n.toPrecision(6));

function tabSvg() {
  const { scale, ox, oy } = placement(64, TAB.height, TAB.colors);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${TILE[0]}"/><stop offset="1" stop-color="${TILE[1]}"/></linearGradient></defs><rect width="64" height="64" rx="${round(64 * TILE_RADIUS)}" fill="url(#t)"/><path fill="${WHITE}" fill-rule="evenodd" transform="translate(${round(ox)} ${round(oy)}) scale(${precise(scale)})" d="${PATHS.inner}"/></svg>\n`;
}

const web = {
  'src/favicon.ico': ico([16, 32, 48].map((size) => ({ size, data: render(size, TAB) }))),
  'src/assets/icon/favicon.svg': tabSvg(),
  'src/assets/icon/icon-192.png': render(192, { tile: 'rounded', height: 0.76, colors: onTile }),
  'src/assets/icon/icon-512.png': render(512, { tile: 'rounded', height: 0.76, colors: onTile }),
  // Opaque squares: the system cuts its own shape. Maskable keeps the symbol in the safe zone.
  'src/assets/icon/icon-maskable-512.png': render(512, { tile: 'full', height: 0.6, colors: onTile }),
  'src/assets/icon/apple-touch-icon.png': render(180, { tile: 'full', height: 0.7, colors: onTile }),
  // Android status bar: only the transparency counts.
  'src/assets/icon/badge-96.png': render(96, { tile: null, height: 0.92, colors: { inner: WHITE } }),
  'src/assets/brand/sesame-email.png': mailLogo(120),
};

// ── Android vector drawables ─────────────────────────────────────────────────

/** Square vector drawable with the symbol centred. `size` is in dp. */
function vector(size, height, colors) {
  const { scale, ox, oy } = placement(size, height, colors);
  const paths = Object.entries(colors).map(
    ([part, color]) => `        <path
            android:fillColor="${color}"
            android:fillType="evenOdd"
            android:pathData="${PATHS[part]}" />`,
  );
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Generated by scripts/generate-icons.mjs -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="${size}dp"
    android:height="${size}dp"
    android:viewportWidth="${size}"
    android:viewportHeight="${size}">
    <group
        android:scaleX="${precise(scale)}"
        android:scaleY="${precise(scale)}"
        android:translateX="${round(ox)}"
        android:translateY="${round(oy)}">
${paths.join('\n')}
    </group>
</vector>
`;
}

// Launcher layers are 108 dp with a 66 dp safe circle; the splash icon is 288 dp with a 192 dp one.
const android = {
  'ic_launcher_foreground.xml': vector(108, 0.48, onTile),
  'ic_launcher_monochrome.xml': vector(108, 0.48, { outer: WHITE, inner: WHITE }),
  'ic_stat_challenge.xml': vector(24, 0.92, { inner: WHITE }),
  'splash_icon.xml': vector(288, 0.5, { outer: TEAL, inner: NAVY }),
};
// Dark mode (drawable-night): the navy S would vanish on the night-blue splash.
const androidNight = {
  'splash_icon.xml': vector(288, 0.5, { outer: TEAL, inner: WHITE }),
};

// ── Output ───────────────────────────────────────────────────────────────────

const files = {
  ...web,
  ...Object.fromEntries(Object.entries(android).map(([name, xml]) => [`design/android/res/drawable/${name}`, xml])),
  ...Object.fromEntries(
    Object.entries(androidNight).map(([name, xml]) => [`design/android/res/drawable-night/${name}`, xml]),
  ),
};
for (const [path, data] of Object.entries(files)) {
  const target = resolve(ROOT, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data);
  console.log(`✓ ${path} (${Buffer.byteLength(data)} bytes)`);
}
