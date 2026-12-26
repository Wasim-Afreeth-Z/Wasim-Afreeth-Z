import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as simpleIcons from 'simple-icons';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_PATH = path.join(__dirname, 'data', 'github.json');
const CARDS_DIR = path.join(__dirname, 'cards');
const README_PATH = path.join(ROOT, 'README.md');

const FONT_REGULAR_PATH = path.join(
  ROOT,
  'node_modules',
  '@fontsource',
  'jetbrains-mono',
  'files',
  'jetbrains-mono-latin-400-normal.woff2'
);
const FONT_BOLD_PATH = path.join(
  ROOT,
  'node_modules',
  '@fontsource',
  'jetbrains-mono',
  'files',
  'jetbrains-mono-latin-700-normal.woff2'
);

// ---------------------------------------------------------------------------
// Helpers: XML escaping, seeding, text wrapping, font subsetting
// ---------------------------------------------------------------------------

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function shortHash(text) {
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 7);
}

function wrapText(text, maxChars) {
  const words = String(text).trim().split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (!line) {
      line = word;
    } else if (line.length + 1 + word.length <= maxChars) {
      line += ' ' + word;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function formatDateShort(isoDate) {
  if (!isoDate) return '';
  const d = new Date(isoDate + 'T00:00:00Z');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function formatDateMonthYear(isoDate) {
  if (!isoDate) return '';
  const d = new Date(isoDate + 'T00:00:00Z');
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function formatNumber(n) {
  return Number(n || 0).toLocaleString('en-US');
}

function round(n, digits = 2) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r, g, b) {
  const to = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

function mixHex(a, b, t) {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

let fontRegularBuf;
let fontBoldBuf;

async function buildFontFaceCSS(regularText = '', boldText = '') {
  const parts = [];
  const regChars = [...new Set((' ' + regularText).split(''))].join('');
  if (regChars.trim().length > 0 || regularText.length > 0) {
    const subset = await subsetFont(fontRegularBuf, regChars, { targetFormat: 'woff2' });
    parts.push(
      `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:400;src:url(data:font/woff2;base64,${Buffer.from(subset).toString('base64')}) format('woff2');}`
    );
  }
  const boldChars = [...new Set((' ' + boldText).split(''))].join('');
  if (boldChars.trim().length > 0 || boldText.length > 0) {
    const subset = await subsetFont(fontBoldBuf, boldChars, { targetFormat: 'woff2' });
    parts.push(
      `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:700;src:url(data:font/woff2;base64,${Buffer.from(subset).toString('base64')}) format('woff2');}`
    );
  }
  return parts.join('\n');
}

function wrapSvg({ width, height, title, css, body }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <style>
${css}
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation: none !important; transition: none !important; }
    }
  </style>
${body}
</svg>
`;
}

// ---------------------------------------------------------------------------
// Icons (simple-icons + crisp 24x24 custom fallback icons)
// ---------------------------------------------------------------------------

const SIMPLE_ICON_MAP = {
  html5: simpleIcons.siHtml5,
  css: simpleIcons.siCss,
  css3: simpleIcons.siCss,
  javascript: simpleIcons.siJavascript,
  typescript: simpleIcons.siTypescript,
  angular: simpleIcons.siAngular,
  tailwindcss: simpleIcons.siTailwindcss,
  nodedotjs: simpleIcons.siNodedotjs,
  express: simpleIcons.siExpress,
  mysql: simpleIcons.siMysql,
  git: simpleIcons.siGit,
  github: simpleIcons.siGithub,
  postman: simpleIcons.siPostman,
  gmail: simpleIcons.siGmail,
};

function renderIcon(name, x, y, size, color) {
  const key = String(name || '').toLowerCase();
  const scale = round(size / 24, 4);
  const si = SIMPLE_ICON_MAP[key];
  if (si) {
    return `<g transform="translate(${x} ${y}) scale(${scale})"><path d="${si.path}" fill="${color}"/></g>`;
  }

  // Crisp custom 24x24 line/geometric icons when simple-icons doesn't ship them
  switch (key) {
    case 'restapi':
      return `<g transform="translate(${x} ${y}) scale(${scale})" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <path d="M8 5L4 12l4 7"/>
        <path d="M16 5l4 7-4 7"/>
        <circle cx="12" cy="9" r="1.4" fill="${color}" stroke="none"/>
        <circle cx="12" cy="15" r="1.4" fill="${color}" stroke="none"/>
        <path d="M12 10.5v3"/>
      </g>`;
    case 'visualstudio':
      return `<g transform="translate(${x} ${y}) scale(${scale})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M17.5 3.5L21 5.2v13.6l-3.5 1.7-7.8-7.4L4.5 17 3 15.8V8.2L4.5 7l5.2 3.9z"/>
        <path d="M17.5 3.5v17"/>
      </g>`;
    case 'antigravity':
      return `<g transform="translate(${x} ${y}) scale(${scale})" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 3.5l6.8 12.2H15l-3-5.6-3 5.6H5.2z"/>
        <path d="M6.5 19.8h11"/>
        <circle cx="12" cy="14.2" r="1.2" fill="${color}" stroke="none"/>
      </g>`;
    case 'linkedin':
      return `<g transform="translate(${x} ${y}) scale(${scale})">
        <rect x="2.5" y="2.5" width="19" height="19" rx="3.2" fill="none" stroke="${color}" stroke-width="1.9"/>
        <circle cx="7.8" cy="8.2" r="1.35" fill="${color}"/>
        <rect x="6.7" y="10.7" width="2.2" height="6.8" rx="0.4" fill="${color}"/>
        <path d="M11.6 10.7h2.1v1c.5-.8 1.4-1.2 2.4-1.2 1.9 0 2.9 1.2 2.9 3.2v3.8h-2.2v-3.4c0-1-.4-1.6-1.4-1.6s-1.6.7-1.6 1.7v3.3h-2.2z" fill="${color}"/>
      </g>`;
    case 'globe':
      return `<g transform="translate(${x} ${y}) scale(${scale})" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="9"/>
        <path d="M3 12h18"/>
        <ellipse cx="12" cy="12" rx="4.2" ry="9"/>
      </g>`;
    case 'pin':
      return `<g transform="translate(${x} ${y}) scale(${scale})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 21s6.5-5.7 6.5-11a6.5 6.5 0 1 0-13 0c0 5.3 6.5 11 6.5 11z"/>
        <circle cx="12" cy="10" r="2.2"/>
      </g>`;
    default:
      return `<g transform="translate(${x} ${y}) scale(${scale})" fill="${color}">
        <rect x="4" y="4" width="6.5" height="6.5" rx="1.4"/>
        <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.4"/>
        <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.4"/>
        <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.4" opacity="0.45"/>
      </g>`;
  }
}

// ---------------------------------------------------------------------------
// 5x7 Pixel Font
// ---------------------------------------------------------------------------

const PIXEL_FONT_5X7 = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ' ': ['000', '000', '000', '000', '000', '000', '000'],
};

function buildPixelTextMatrix(text, padX = 2, padY = 1) {
  const chars = String(text).toUpperCase().split('');
  const glyphs = chars.map((ch) => PIXEL_FONT_5X7[ch] || PIXEL_FONT_5X7[' ']);
  const textWidth = glyphs.reduce((sum, g, i) => sum + g[0].length + (i > 0 ? 1 : 0), 0);
  const cols = textWidth + padX * 2;
  const rows = 7 + padY * 2;
  const grid = Array.from({ length: rows }, () => Array(cols).fill(false));

  let cx = padX;
  for (const glyph of glyphs) {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < glyph[r].length; c++) {
        if (glyph[r][c] === '1') {
          grid[padY + r][cx + c] = true;
        }
      }
    }
    cx += glyph[0].length + 1;
  }
  return { grid, rows, cols };
}

// ---------------------------------------------------------------------------
// Photo -> 40x40 Shade Grid using sharp
// ---------------------------------------------------------------------------

async function loadPortraitGrid(photoPath, size = 40, gravity = 'attention') {
  const resolved = path.isAbsolute(photoPath) ? photoPath : path.join(ROOT, photoPath);
  try {
    const { data, info } = await sharp(resolved)
      .resize(size, size, { fit: 'cover', position: gravity })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const pixels = Array.from(data);
    // Detect border luminance to identify plain background (light portrait vs dark scene)
    const borderSamples = [];
    for (let x = 0; x < info.width; x++) {
      borderSamples.push(pixels[x]); // top row
    }
    for (let y = 0; y < Math.floor(info.height * 0.5); y++) {
      borderSamples.push(pixels[y * info.width]);
      borderSamples.push(pixels[y * info.width + info.width - 1]);
    }
    const sortedBorder = [...borderSamples].sort((a, b) => a - b);
    const borderMedian = sortedBorder[Math.floor(sortedBorder.length / 2)];
    const bgIsDark = borderMedian < 100;

    // Contrast stretch percentiles across whole frame
    const sortedAll = [...pixels].sort((a, b) => a - b);
    const pLow = sortedAll[Math.floor(sortedAll.length * 0.06)];
    const pHigh = sortedAll[Math.floor(sortedAll.length * 0.96)];
    const span = Math.max(24, pHigh - pLow);

    // Returns matrix of intensity 0..6 (0 = background/empty, 6 = strongest subject feature)
    const grid = Array.from({ length: info.height }, (_, r) =>
      Array.from({ length: info.width }, (_, c) => {
        const lum = pixels[r * info.width + c];
        const norm = Math.max(0, Math.min(1, (lum - pLow) / span));

        if (bgIsDark) {
          // Dark plain background (e.g. night sky, studio backdrop): background -> 0, bright subject -> 1..6
          const bgDist = lum - borderMedian;
          if (bgDist < 14 && norm < 0.14) return 0;
          return Math.max(1, Math.min(6, Math.ceil(norm * 6)));
        } else {
          // Light plain background (e.g. studio headshot): background -> 0, darker facial features -> 1..6
          const bgDist = borderMedian - lum;
          if (bgDist < 18 && norm > 0.86) return 0;
          return Math.max(1, Math.min(6, Math.ceil((1 - norm) * 6)));
        }
      })
    );

    return { grid, size: info.width, bgIsDark, hasPhoto: true };
  } catch (err) {
    console.warn(`Could not read photo at ${resolved}: ${err.message}`);
    // Minimal geometric fallback if photo is missing
    const grid = Array.from({ length: size }, (_, r) =>
      Array.from({ length: size }, (_, c) => {
        const dx = c - size / 2 + 0.5;
        const dy = r - size / 2 + 0.5;
        const head = dx * dx + (dy + 5) * (dy + 5) < 68;
        const shoulders = dy > 4 && dx * dx / 180 + (dy - 17) * (dy - 17) / 140 < 1;
        return head || shoulders ? 4 : 0;
      })
    );
    return { grid, size, bgIsDark: false, hasPhoto: false };
  }
}

// ---------------------------------------------------------------------------
// Deterministic Sample Data (labelled clearly as "Sample data")
// ---------------------------------------------------------------------------

function buildSampleData(username) {
  const rng = seededRandom(20260901);
  const weeks = [];
  const today = new Date('2026-12-25T00:00:00Z');
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 370);
  // Align to Sunday
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());

  const allDays = [];
  const cur = new Date(start);
  let totalContributions = 0;

  // Create a clear demo longest streak around mid-year (18 days) and current streak (6 days)
  const longestStartIdx = 175;
  const longestEndIdx = 192;
  let dayIdx = 0;

  while (cur <= today) {
    const iso = cur.toISOString().slice(0, 10);
    const weekday = cur.getUTCDay();
    const diffFromEnd = Math.round((today - cur) / 86400000);
    let count = 0;

    if (dayIdx >= longestStartIdx && dayIdx <= longestEndIdx) {
      count = 2 + Math.floor(rng() * 8);
    } else if (diffFromEnd <= 5) {
      count = 1 + Math.floor(rng() * 6);
    } else if (diffFromEnd === 6) {
      count = 0;
    } else {
      const p = weekday === 0 || weekday === 6 ? 0.42 : 0.62;
      if (rng() < p) {
        count = Math.floor(1 + rng() * rng() * 11);
      }
    }

    totalContributions += count;
    allDays.push({ date: iso, contributionCount: count, weekday });
    cur.setUTCDate(cur.getUTCDate() + 1);
    dayIdx += 1;
  }

  for (let i = 0; i < allDays.length; i += 7) {
    weeks.push({ contributionDays: allDays.slice(i, i + 7) });
  }

  const streaks = {
    current: {
      count: 6,
      start: allDays[allDays.length - 6].date,
      end: allDays[allDays.length - 1].date,
    },
    longest: {
      count: longestEndIdx - longestStartIdx + 1,
      start: allDays[longestStartIdx].date,
      end: allDays[longestEndIdx].date,
    },
  };

  return {
    sample: true,
    username,
    fetchedAt: null,
    stats: {
      commits: 412,
      prs: 28,
      issues: 14,
      stars: 19,
      repos: 18,
      followers: 24,
      totalContributions,
    },
    languages: [
      { name: 'TypeScript', percentage: 44, size: 44000 },
      { name: 'JavaScript', percentage: 26, size: 26000 },
      { name: 'HTML', percentage: 16, size: 16000 },
      { name: 'CSS', percentage: 10, size: 10000 },
      { name: 'SQL', percentage: 4, size: 4000 },
    ],
    calendar: {
      totalContributions,
      weeks,
    },
    streaks,
  };
}

// ---------------------------------------------------------------------------
// Card 1: Header (1280 x 420)
// ---------------------------------------------------------------------------

async function renderHeader(config, theme, palette, portrait) {
  const W = 1280;
  const H = 420;
  const dur = 12;

  // Left: 40x40 portrait rounded squares
  const pSize = portrait.size;
  const pStep = 8.4;
  const pCell = 7.0;
  const pGridPx = (pSize - 1) * pStep + pCell;
  const pOriginX = 48;
  const pOriginY = round((H - pGridPx) / 2);

  // Use 40 diagonal wave groups so portrait ripples cleanly top-left -> bottom-right
  const portraitRects = [];
  for (let r = 0; r < pSize; r++) {
    for (let c = 0; c < pSize; c++) {
      const shadeIdx = portrait.grid[r][c];
      const fill = palette.portrait[shadeIdx];
      const x = round(pOriginX + c * pStep, 1);
      const y = round(pOriginY + r * pStep, 1);
      const wave = Math.floor(((r + c) / ((pSize - 1) * 2)) * 23);
      portraitRects.push(
        `<rect class="hdr-pw hdr-pw${wave}" x="${x}" y="${y}" width="${pCell}" height="${pCell}" rx="1.6" fill="${fill}"/>`
      );
    }
  }

  // Generate diagonal wave keyframes (build 0-20%, hold 20-88%, clear 88-96%)
  const portraitWaveCSS = [];
  for (let w = 0; w < 24; w++) {
    const start = round((w / 24) * 14, 2);
    const peak = round(start + 5.5, 2);
    const clearStart = round(88 + (w / 24) * 4, 2);
    const clearEnd = round(clearStart + 3.5, 2);
    portraitWaveCSS.push(
      `@keyframes hdr-p${w}{0%,${start}%{opacity:0;transform:scale(0.35)}${peak}%,${clearStart}%{opacity:1;transform:scale(1)}${clearEnd}%,100%{opacity:0;transform:scale(0.35)}}` +
      `.hdr-pw${w}{animation:hdr-p${w} ${dur}s ease-in-out infinite;}`
    );
  }

  // Right: 5x7 pixel font on contribution-graph grid
  const rightX = 448;
  const maxRightW = W - rightX - 48; // 784px
  const { grid: nameGrid, rows: nRows, cols: nCols } = buildPixelTextMatrix(config.name, 2, 1);
  const stepX = Math.min(22, Math.floor(maxRightW / nCols));
  const cell = Math.max(12, stepX - 4);
  const gridW = (nCols - 1) * stepX + cell;
  const gridH = (nRows - 1) * stepX + cell;
  const nameOriginX = rightX;
  const nameOriginY = 92;

  const rng = seededRandom(7331);
  const baseEmpty = palette.squares[0];
  const litMain = theme === 'dark' ? palette.squares[4] : palette.squares[3];
  const litHot = theme === 'dark' ? '#FFFFFF' : palette.squares[4];
  const litEdge = theme === 'dark' ? palette.squares[3] : palette.squares[4];

  // Resting state on every rect is the finished name over quiet empty squares.
  const fixedNameRects = [];
  for (let c = 0; c < nCols; c++) {
    for (let r = 0; r < nRows; r++) {
      const x = round(nameOriginX + c * stepX, 1);
      const y = round(nameOriginY + r * stepX, 1);
      const isName = nameGrid[r][c];
      const randLvl = Math.floor(rng() * 4);
      if (isName) {
        fixedNameRects.push(
          `<rect class="hdr-nm hdr-nm-${c}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3.4" fill="${litEdge}"/>`
        );
      } else {
        fixedNameRects.push(
          `<rect class="hdr-bg hdr-bg-${c}-${randLvl}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3.4" fill="${baseEmpty}"/>`
        );
      }
    }
  }

  // Rebuild cleaner CSS where resting state == finished state
  const gridCSS = [];
  for (let c = 0; c < nCols; c++) {
    const colReveal = round(8 + (c / Math.max(1, nCols - 1)) * 16, 2);
    const colRevealEnd = round(colReveal + 3.8, 2);
    const sweepStart = round(40 + (c / Math.max(1, nCols - 1)) * 14, 2);
    const sweepPeak = round(sweepStart + 3.0, 2);
    const sweepEnd = round(sweepStart + 6.5, 2);

    gridCSS.push(
      `@keyframes hdr-nm${c}{` +
      `0%,${colReveal}%{fill:${palette.squares[1]};}` +
      `${colRevealEnd}%,${sweepStart}%{fill:${litMain};}` +
      `${sweepPeak}%{fill:${litHot};}` +
      `${sweepEnd}%,88%{fill:${litEdge};}` +
      `95%,100%{fill:${palette.squares[1]};}` +
      `}` +
      `.hdr-nm-${c}{animation:hdr-nm${c} ${dur}s ease-in-out infinite;}`
    );

    for (let lvl = 0; lvl < 4; lvl++) {
      const startCol = lvl === 0 ? palette.squares[0] : palette.squares[lvl];
      gridCSS.push(
        `@keyframes hdr-bg${c}-${lvl}{` +
        `0%,${colReveal}%{fill:${startCol};opacity:0.95;}` +
        `${colRevealEnd}%,88%{fill:${baseEmpty};opacity:0.5;}` +
        `95%,100%{fill:${startCol};opacity:0.95;}` +
        `}` +
        `.hdr-bg-${c}-${lvl}{animation:hdr-bg${c}-${lvl} ${dur}s ease-in-out infinite;}`
      );
    }
  }

  // Role & location
  const roleLines = wrapText(config.role, 64);
  const roleY = nameOriginY + gridH + 42;
  const locY = roleY + roleLines.length * 26 + 22;

  const badgeText = `@${config.username}`;
  const locText = config.location;
  const subBarText = `profile / main`;

  const regText = roleLines.join('') + locText + badgeText + subBarText;
  const boldText = config.name.toUpperCase();
  const fontCSS = await buildFontFaceCSS(regText, boldText);

  const badgeW = Math.round(badgeText.length * 7.8 + 26);

  const body = `
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="${palette.card}" stroke="${palette.border}" stroke-width="1.5"/>

  <!-- Subtle portrait frame -->
  <rect x="${pOriginX - 12}" y="${pOriginY - 12}" width="${round(pGridPx + 24, 1)}" height="${round(pGridPx + 24, 1)}" rx="10" fill="none" stroke="${palette.border}" stroke-width="1"/>
  <path d="M ${pOriginX - 12} ${pOriginY + 6} L ${pOriginX - 12} ${pOriginY - 2} Q ${pOriginX - 12} ${pOriginY - 12} ${pOriginX - 2} ${pOriginY - 12} L ${pOriginX + 6} ${pOriginY - 12}" fill="none" stroke="${palette.accent}" stroke-width="2" stroke-linecap="round" opacity="0.75"/>
  <path d="M ${round(pOriginX + pGridPx + 12, 1)} ${round(pOriginY + pGridPx - 6, 1)} L ${round(pOriginX + pGridPx + 12, 1)} ${round(pOriginY + pGridPx + 2, 1)} Q ${round(pOriginX + pGridPx + 12, 1)} ${round(pOriginY + pGridPx + 12, 1)} ${round(pOriginX + pGridPx + 2, 1)} ${round(pOriginY + pGridPx + 12, 1)} L ${round(pOriginX + pGridPx - 6, 1)} ${round(pOriginY + pGridPx + 12, 1)}" fill="none" stroke="${palette.accent}" stroke-width="2" stroke-linecap="round" opacity="0.75"/>

  <!-- 40x40 Portrait Matrix -->
  <g aria-label="Pixel portrait of ${esc(config.name)}">
    ${portraitRects.join('\n    ')}
  </g>

  <!-- Right Top Meta Bar -->
  <g class="hdr-meta">
    <rect x="${rightX}" y="48" width="10" height="10" rx="2.2" fill="${palette.accent}" class="hdr-pulse"/>
    <text x="${rightX + 18}" y="57.5" class="hdr-kicker">${esc(subBarText)}</text>
    <rect x="${W - 48 - badgeW}" y="40" width="${badgeW}" height="26" rx="6" fill="${palette.badgeBg}" stroke="${palette.border}" stroke-width="1"/>
    <text x="${W - 48 - badgeW / 2}" y="57" text-anchor="middle" class="hdr-badge">${esc(badgeText)}</text>
  </g>

  <!-- 5x7 Pixel Name Grid -->
  <g aria-label="${esc(config.name)}">
    ${fixedNameRects.join('\n    ')}
  </g>

  <!-- Divider -->
  <line x1="${rightX}" y1="${roleY - 22}" x2="${W - 48}" y2="${roleY - 22}" stroke="${palette.border}" stroke-width="1"/>

  <!-- Role -->
  <g class="hdr-text">
    ${roleLines.map((ln, i) => `<text x="${rightX}" y="${roleY + i * 26}" class="hdr-role">${esc(ln)}</text>`).join('\n    ')}
  </g>

  <!-- Location -->
  <g class="hdr-text">
    ${renderIcon('pin', rightX, locY - 14, 17, palette.accent)}
    <text x="${rightX + 24}" y="${locY}" class="hdr-loc">${esc(locText)}</text>
    <rect x="${round(rightX + 24 + locText.length * 8.4 + 14)}" y="${locY - 7}" width="5" height="5" rx="1" fill="${palette.border}"/>
    <text x="${round(rightX + 24 + locText.length * 8.4 + 28)}" y="${locY}" class="hdr-loc-dim">${esc(config.name)} · Full Stack</text>
  </g>
`;

  const css = `
    ${fontCSS}
    text { font-family: 'JetBrains Mono', ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Menlo, Consolas, monospace; }
    .hdr-kicker { font-size: 12px; fill: ${palette.secondary}; letter-spacing: 0.08em; text-transform: uppercase; }
    .hdr-badge { font-size: 12.5px; fill: ${palette.text}; }
    .hdr-role { font-size: 15.5px; fill: ${palette.text}; }
    .hdr-loc { font-size: 13.5px; fill: ${palette.text}; }
    .hdr-loc-dim { font-size: 13px; fill: ${palette.secondary}; }
    .hdr-pw { transform-box: fill-box; transform-origin: center; }
    @keyframes hdr-fade { 0%, 12% { opacity: 0; transform: translateY(6px); } 20%, 88% { opacity: 1; transform: translateY(0); } 95%, 100% { opacity: 0; transform: translateY(6px); } }
    @keyframes hdr-blink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0.35; } }
    .hdr-text, .hdr-meta { animation: hdr-fade ${dur}s ease-in-out infinite; }
    .hdr-pulse { animation: hdr-blink 2.4s ease-in-out infinite; }
    ${portraitWaveCSS.join('\n    ')}
    ${gridCSS.join('\n    ')}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.name} — ${config.role}`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 2: About — git log --graph panel (1280 wide)
// ---------------------------------------------------------------------------

async function renderAbout(config, theme, palette) {
  const W = 1280;
  const dur = 12.5;
  const lineX = 66;
  const textX = 98;
  const maxMsgChars = 98;

  const entries = config.about.map((item, idx) => {
    const fullMsg = `${item.prefix} ${item.message}`;
    const hash = shortHash(fullMsg);
    const wrapped = wrapText(fullMsg, maxMsgChars);
    return {
      ...item,
      hash,
      wrapped,
      isHead: idx === 0,
    };
  });

  // Compute vertical positions
  let yCursor = 98;
  const layout = entries.map((e) => {
    const startY = yCursor;
    const rowH = 26 + e.wrapped.length * 22 + 24;
    yCursor += rowH;
    return { ...e, startY, rowH };
  });

  const H = yCursor + 20;
  const branchTop = layout[0].startY + 6;
  const branchBottom = layout[layout.length - 1].startY + 6;
  const branchLen = round(branchBottom - branchTop, 1);

  const headPill = '(HEAD -> main)';
  const regParts = ['git log --graph --oneline', '4 commits'];
  const boldParts = ['ABOUT', headPill];

  const rowsSvg = layout.map((e, idx) => {
    const delayPct = round(6 + idx * 5.5, 2);
    const inPct = round(delayPct + 5, 2);
    const clearPct = round(88 + idx * 1.4, 2);

    const headBadge = e.isHead
      ? `<text x="${textX + 68}" y="${e.startY + 10}" class="abt-head">${esc(headPill)}</text>`
      : '';

    const prefixLen = e.prefix.length;
    const msgLines = e.wrapped.map((ln, li) => {
      const ly = e.startY + 34 + li * 22;
      if (li === 0 && ln.startsWith(e.prefix)) {
        const rest = ln.slice(prefixLen);
        return `<text x="${textX}" y="${ly}" class="abt-msg"><tspan class="abt-prefix">${esc(e.prefix)}</tspan>${esc(rest)}</text>`;
      }
      return `<text x="${textX}" y="${ly}" class="abt-msg">${esc(ln)}</text>`;
    }).join('\n      ');

    regParts.push(e.hash, e.date, ...e.wrapped);
    boldParts.push(e.prefix);

    return `
    <g class="abt-row abt-row-${idx}">
      <rect x="${lineX - 6}" y="${e.startY}" width="12" height="12" rx="2.8" fill="${e.isHead ? palette.accent : palette.card}" stroke="${palette.accent}" stroke-width="${e.isHead ? 0 : 2}"/>
      ${e.isHead ? `<rect x="${lineX - 10}" y="${e.startY - 4}" width="20" height="20" rx="5" fill="none" stroke="${palette.accent}" stroke-width="1" opacity="0.45"/>` : ''}
      <text x="${textX}" y="${e.startY + 10}" class="abt-hash">${esc(e.hash)}</text>
      ${headBadge}
      <text x="${W - 44}" y="${e.startY + 10}" text-anchor="end" class="abt-date">${esc(e.date)}</text>
      ${msgLines}
    </g>`;
  });

  const rowCSS = layout.map((_, idx) => {
    const start = round(5 + idx * 5.2, 2);
    const show = round(start + 4.8, 2);
    const clearStart = round(88 + idx * 1.1, 2);
    const clearEnd = round(clearStart + 4, 2);
    return `@keyframes abt-r${idx}{0%,${start}%{opacity:0;transform:translateX(-10px);}${show}%,${clearStart}%{opacity:1;transform:translateX(0);}${clearEnd}%,100%{opacity:0;transform:translateX(-10px);}}.abt-row-${idx}{animation:abt-r${idx} ${dur}s ease-in-out infinite;}`;
  }).join('\n    ');

  const fontCSS = await buildFontFaceCSS(regParts.join(''), boldParts.join(''));

  const body = `
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="${palette.card}" stroke="${palette.border}" stroke-width="1.5"/>

  <!-- Section Header -->
  <g>
    <rect x="40" y="34" width="6" height="6" rx="1.2" fill="${palette.squares[1]}"/>
    <rect x="48" y="34" width="6" height="6" rx="1.2" fill="${palette.squares[3]}"/>
    <rect x="40" y="42" width="6" height="6" rx="1.2" fill="${palette.squares[2]}"/>
    <rect x="48" y="42" width="6" height="6" rx="1.2" fill="${palette.squares[4]}"/>
    <text x="66" y="47" class="abt-title">ABOUT</text>
    <text x="${W - 44}" y="47" text-anchor="end" class="abt-sub">git log --graph --oneline</text>
    <line x1="40" y1="68" x2="${W - 40}" y2="68" stroke="${palette.border}" stroke-width="1"/>
  </g>

  <!-- Animated Git Branch Line -->
  <line class="abt-branch" x1="${lineX}" y1="${branchTop}" x2="${lineX}" y2="${branchBottom}" stroke="${palette.squares[2]}" stroke-width="2.5" stroke-dasharray="${branchLen}" stroke-dashoffset="0"/>

  <!-- Commit Entries -->
  ${rowsSvg.join('\n  ')}
`;

  const css = `
    ${fontCSS}
    text { font-family: 'JetBrains Mono', ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Menlo, Consolas, monospace; }
    .abt-title { font-size: 14px; font-weight: 700; fill: ${palette.text}; letter-spacing: 0.12em; }
    .abt-sub { font-size: 12.5px; fill: ${palette.secondary}; }
    .abt-hash { font-size: 13px; fill: ${palette.accent}; font-weight: 700; }
    .abt-head { font-size: 12.5px; fill: ${theme === 'dark' ? palette.squares[4] : palette.squares[4]}; font-weight: 700; }
    .abt-date { font-size: 12px; fill: ${palette.secondary}; }
    .abt-msg { font-size: 13.5px; fill: ${palette.text}; }
    .abt-prefix { font-weight: 700; fill: ${theme === 'dark' ? palette.squares[4] : palette.squares[4]}; }
    @keyframes abt-line { 0%, 4% { stroke-dashoffset: ${branchLen}; } 25%, 88% { stroke-dashoffset: 0; } 96%, 100% { stroke-dashoffset: ${branchLen}; } }
    .abt-branch { animation: abt-line ${dur}s ease-in-out infinite; }
    ${rowCSS}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `About ${config.name} — git log`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 3: Stack — 8 square tiles per row, flipping in one by one (1280 wide)
// ---------------------------------------------------------------------------

async function renderStack(config, theme, palette) {
  const W = 1280;
  const cols = 8;
  const tileW = 138;
  const tileH = 114;
  const gap = 14;
  const padX = Math.round((W - (cols * tileW + (cols - 1) * gap)) / 2); // 39px
  const startY = 88;
  const rows = Math.ceil(config.stack.length / cols);
  const H = startY + rows * tileH + (rows - 1) * gap + 34;
  const dur = 11.5;

  const tilesSvg = [];
  const tileCSS = [];
  const regParts = [`${config.stack.length} technologies`];

  config.stack.forEach((item, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = padX + c * (tileW + gap);
    const y = startY + r * (tileH + gap);
    const iconColor = theme === 'dark' ? palette.text : palette.text;
    const dotColor = palette.squares[1 + ((idx + r) % 4)];

    const start = round(3 + idx * 1.15, 2);
    const peak = round(start + 4.8, 2);
    const clearStart = round(88 + (idx / config.stack.length) * 4, 2);
    const clearEnd = round(clearStart + 4, 2);

    tileCSS.push(
      `@keyframes stk-f${idx}{0%,${start}%{opacity:0;transform:scaleX(0.05);}${peak}%,${clearStart}%{opacity:1;transform:scaleX(1);}${clearEnd}%,100%{opacity:0;transform:scaleX(0.05);}}` +
      `.stk-t${idx}{animation:stk-f${idx} ${dur}s ease-in-out infinite;}`
    );

    regParts.push(item.name);

    tilesSvg.push(`
    <g class="stk-tile stk-t${idx}">
      <rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="12" fill="${palette.badgeBg}" stroke="${palette.border}" stroke-width="1.2"/>
      <rect x="${x + tileW - 16}" y="${y + 10}" width="6" height="6" rx="1.5" fill="${dotColor}"/>
      ${renderIcon(item.icon, round(x + tileW / 2 - 18, 1), y + 24, 36, iconColor)}
      <text x="${round(x + tileW / 2, 1)}" y="${y + 88}" text-anchor="middle" class="stk-label">${esc(item.name)}</text>
    </g>`);
  });

  const fontCSS = await buildFontFaceCSS(regParts.join(''), 'TECH STACK');

  const body = `
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="${palette.card}" stroke="${palette.border}" stroke-width="1.5"/>

  <!-- Section Header -->
  <g>
    <rect x="40" y="34" width="6" height="6" rx="1.2" fill="${palette.squares[4]}"/>
    <rect x="48" y="34" width="6" height="6" rx="1.2" fill="${palette.squares[2]}"/>
    <rect x="40" y="42" width="6" height="6" rx="1.2" fill="${palette.squares[1]}"/>
    <rect x="48" y="42" width="6" height="6" rx="1.2" fill="${palette.squares[3]}"/>
    <text x="66" y="47" class="stk-title">TECH STACK</text>
    <text x="${W - 44}" y="47" text-anchor="end" class="stk-sub">${esc(`${config.stack.length} technologies`)}</text>
    <line x1="40" y1="68" x2="${W - 40}" y2="68" stroke="${palette.border}" stroke-width="1"/>
  </g>

  ${tilesSvg.join('\n  ')}
`;

  const css = `
    ${fontCSS}
    text { font-family: 'JetBrains Mono', ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Menlo, Consolas, monospace; }
    .stk-title { font-size: 14px; font-weight: 700; fill: ${palette.text}; letter-spacing: 0.12em; }
    .stk-sub { font-size: 12.5px; fill: ${palette.secondary}; }
    .stk-label { font-size: 12px; fill: ${palette.text}; }
    .stk-tile { transform-box: fill-box; transform-origin: center; }
    ${tileCSS.join('\n    ')}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.name} — Tech Stack`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 4: Stats — Half Width (630 x 360), Log-scale stacked block towers
// ---------------------------------------------------------------------------

async function renderStats(config, theme, palette, data) {
  const W = 630;
  const H = 360;
  const dur = 11;

  const items = [
    { label: 'Commits', value: data.stats.commits },
    { label: 'PRs', value: data.stats.prs },
    { label: 'Issues', value: data.stats.issues },
    { label: 'Stars', value: data.stats.stars },
    { label: 'Repos', value: data.stats.repos },
  ];

  const maxBlocks = 10;
  const logValues = items.map((i) => Math.log10(Math.max(0, i.value) + 1));
  const maxLog = Math.max(1, ...logValues);

  const colW = 86;
  const colGap = 24;
  const totalW = items.length * colW + (items.length - 1) * colGap;
  const startX = Math.round((W - totalW) / 2);
  const blockW = 48;
  const blockH = 14;
  const blockGap = 4;
  const baseY = 282;

  const towersSvg = [];
  const towerCSS = [];
  const regParts = ['github activity', `Followers: ${formatNumber(data.stats.followers)} · log scale`];
  const boldParts = ['STATS'];

  if (data.sample) regParts.push('Sample data');

  items.forEach((item, colIdx) => {
    const cx = startX + colIdx * (colW + colGap) + colW / 2;
    const bx = round(cx - blockW / 2, 1);
    const valStr = formatNumber(item.value);
    regParts.push(item.label);
    boldParts.push(valStr);

    const blocks = item.value === 0
      ? 0
      : Math.max(1, Math.min(maxBlocks, Math.round((Math.log10(item.value + 1) / maxLog) * maxBlocks)));

    // Render empty guide slots lightly (skip the slot directly behind the value label)
    for (let b = 0; b < maxBlocks; b++) {
      const by = baseY - (b + 1) * (blockH + blockGap);
      if (b > blocks) {
        towersSvg.push(
          `<rect x="${bx}" y="${by}" width="${blockW}" height="${blockH}" rx="3" fill="${palette.squares[0]}" opacity="0.45"/>`
        );
      }
    }

    for (let b = 0; b < blocks; b++) {
      const by = baseY - (b + 1) * (blockH + blockGap);
      const shadeIdx = 1 + Math.min(3, Math.floor((b / Math.max(1, maxBlocks - 1)) * 4));
      const fill = palette.squares[shadeIdx];
      const cls = `sts-b-${colIdx}-${b}`;
      const start = round(3 + colIdx * 2.2 + b * 1.1, 2);
      const land = round(start + 3.8, 2);
      const clear = round(88 + colIdx * 1.0, 2);
      towerCSS.push(
        `@keyframes sts-k-${colIdx}-${b}{0%,${start}%{opacity:0;transform:translateY(-18px);}${land}%,${clear}%{opacity:1;transform:translateY(0);}${round(clear + 4, 2)}%,100%{opacity:0;transform:translateY(-10px);}}` +
        `.${cls}{animation:sts-k-${colIdx}-${b} ${dur}s ease-out infinite;}`
      );
      towersSvg.push(
        `<rect class="sts-blk ${cls}" x="${bx}" y="${by}" width="${blockW}" height="${blockH}" rx="3" fill="${fill}"/>`
      );
    }

    const numY = baseY - blocks * (blockH + blockGap) - 10;
    const numStart = round(7 + colIdx * 2.2 + blocks * 1.1, 2);
    const numShow = round(numStart + 3.8, 2);
    towerCSS.push(
      `@keyframes sts-n-${colIdx}{0%,${numStart}%{opacity:0;transform:translateY(4px);}${numShow}%,88%{opacity:1;transform:translateY(0);}94%,100%{opacity:0;}}` +
      `.sts-n-${colIdx}{animation:sts-n-${colIdx} ${dur}s ease-in-out infinite;}`
    );

    towersSvg.push(
      `<text class="sts-val sts-n-${colIdx}" x="${round(cx, 1)}" y="${numY}" text-anchor="middle">${esc(valStr)}</text>`
    );
    towersSvg.push(
      `<text class="sts-lbl" x="${round(cx, 1)}" y="${baseY + 20}" text-anchor="middle">${esc(item.label)}</text>`
    );
  });

  const sampleBadge = data.sample
    ? `<rect x="${W - 122}" y="28" width="90" height="22" rx="5" fill="${palette.badgeBg}" stroke="${palette.border}" stroke-width="1"/>
       <text x="${W - 77}" y="43" text-anchor="middle" class="sts-sample">Sample data</text>`
    : `<text x="${W - 32}" y="44" text-anchor="end" class="sts-sub">github activity</text>`;

  const fontCSS = await buildFontFaceCSS(regParts.join(''), boldParts.join(''));

  const body = `
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="${palette.card}" stroke="${palette.border}" stroke-width="1.5"/>

  <g>
    <rect x="32" y="31" width="6" height="6" rx="1.2" fill="${palette.squares[3]}"/>
    <rect x="40" y="31" width="6" height="6" rx="1.2" fill="${palette.squares[1]}"/>
    <rect x="32" y="39" width="6" height="6" rx="1.2" fill="${palette.squares[4]}"/>
    <rect x="40" y="39" width="6" height="6" rx="1.2" fill="${palette.squares[2]}"/>
    <text x="56" y="44" class="sts-title">STATS</text>
    ${sampleBadge}
    <line x1="32" y1="62" x2="${W - 32}" y2="62" stroke="${palette.border}" stroke-width="1"/>
  </g>

  ${towersSvg.join('\n  ')}

  <line x1="32" y1="${H - 42}" x2="${W - 32}" y2="${H - 42}" stroke="${palette.border}" stroke-width="1"/>
  <text x="32" y="${H - 19}" class="sts-foot">${esc(`Followers: ${formatNumber(data.stats.followers)} · log scale`)}</text>
`;

  const css = `
    ${fontCSS}
    text { font-family: 'JetBrains Mono', ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Menlo, Consolas, monospace; }
    .sts-title { font-size: 13.5px; font-weight: 700; fill: ${palette.text}; letter-spacing: 0.12em; }
    .sts-sub { font-size: 12px; fill: ${palette.secondary}; }
    .sts-sample { font-size: 10.5px; fill: ${palette.secondary}; }
    .sts-val { font-size: 14px; font-weight: 700; fill: ${palette.text}; }
    .sts-lbl { font-size: 12px; fill: ${palette.secondary}; }
    .sts-foot { font-size: 11.5px; fill: ${palette.secondary}; }
    .sts-blk { transform-box: fill-box; transform-origin: center bottom; }
    ${towerCSS.join('\n    ')}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.name} — GitHub Stats${data.sample ? ' (Sample data)' : ''}`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 5: Languages — Half Width (630 x 360), 10x10 square grid (1 sq = 1%)
// ---------------------------------------------------------------------------

async function renderLanguages(config, theme, palette, data) {
  const W = 630;
  const H = 360;
  const dur = 12;

  const rawLangs = (data.languages || []).slice(0, 6);
  // Allocate exact integer square counts summing to 100
  const totalPct = rawLangs.reduce((s, l) => s + l.percentage, 0) || 1;
  const normalized = rawLangs.map((l) => {
    const exact = (l.percentage / totalPct) * 100;
    return { ...l, exact, cells: Math.floor(exact), frac: exact - Math.floor(exact) };
  });
  let remaining = 100 - normalized.reduce((s, l) => s + l.cells, 0);
  normalized
    .sort((a, b) => b.frac - a.frac)
    .forEach((l) => {
      if (remaining > 0) {
        l.cells += 1;
        remaining -= 1;
      }
    });
  normalized.sort((a, b) => b.cells - a.cells);

  // Build 100 cell colors
  const cellColors = [];
  normalized.forEach((lang, idx) => {
    const color = palette.languages[idx % palette.languages.length];
    lang.fill = color;
    for (let k = 0; k < lang.cells; k++) {
      cellColors.push(color);
    }
  });
  while (cellColors.length < 100) cellColors.push(palette.squares[0]);

  const gStep = 23;
  const gCell = 19;
  const gX = 36;
  const gY = 88;

  const cellsSvg = [];
  const waveCSS = [];
  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const x = gX + c * gStep;
    const y = gY + r * gStep;
    const bucket = Math.floor(i / 5); // 20 animation groups
    cellsSvg.push(
      `<rect class="lng-c lng-g${bucket}" x="${x}" y="${y}" width="${gCell}" height="${gCell}" rx="3.5" fill="${cellColors[i]}"/>`
    );
  }

  for (let g = 0; g < 20; g++) {
    const start = round(2 + g * 1.1, 2);
    const peak = round(start + 3.8, 2);
    const clear = round(88 + g * 0.25, 2);
    waveCSS.push(
      `@keyframes lng-k${g}{0%,${start}%{opacity:0.12;transform:scale(0.5);}${peak}%,${clear}%{opacity:1;transform:scale(1);}${round(clear + 3.8, 2)}%,100%{opacity:0.12;transform:scale(0.5);}}` +
      `.lng-g${g}{animation:lng-k${g} ${dur}s ease-in-out infinite;}`
    );
  }

  // Right legend
  const legendX = 304;
  const legendY = 104;
  const regParts = ['by repo size', '1 square = 1%'];
  if (data.sample) regParts.push('Sample data');
  const boldParts = ['LANGUAGES'];

  const legendSvg = normalized.map((lang, idx) => {
    const y = legendY + idx * 34;
    const pctStr = `${lang.cells}%`;
    regParts.push(lang.name);
    boldParts.push(pctStr);
    const rowStart = round(6 + idx * 2.5, 2);
    const rowPeak = round(rowStart + 4.5, 2);
    waveCSS.push(
      `@keyframes lng-l${idx}{0%,${rowStart}%{opacity:0;transform:translateX(6px);}${rowPeak}%,88%{opacity:1;transform:translateX(0);}95%,100%{opacity:0;}}` +
      `.lng-l${idx}{animation:lng-l${idx} ${dur}s ease-in-out infinite;}`
    );
    return `
    <g class="lng-l${idx}">
      <rect x="${legendX}" y="${y - 12}" width="14" height="14" rx="3" fill="${lang.fill}" stroke="${palette.border}" stroke-width="0.6"/>
      <text x="${legendX + 24}" y="${y}" class="lng-name">${esc(lang.name)}</text>
      <text x="${W - 36}" y="${y}" text-anchor="end" class="lng-pct">${esc(pctStr)}</text>
    </g>`;
  });

  const sampleBadge = data.sample
    ? `<rect x="${W - 122}" y="28" width="90" height="22" rx="5" fill="${palette.badgeBg}" stroke="${palette.border}" stroke-width="1"/>
       <text x="${W - 77}" y="43" text-anchor="middle" class="lng-sample">Sample data</text>`
    : `<text x="${W - 32}" y="44" text-anchor="end" class="lng-sub">by repo size</text>`;

  const fontCSS = await buildFontFaceCSS(regParts.join(''), boldParts.join(''));

  const body = `
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="${palette.card}" stroke="${palette.border}" stroke-width="1.5"/>

  <g>
    <rect x="32" y="31" width="6" height="6" rx="1.2" fill="${palette.squares[2]}"/>
    <rect x="40" y="31" width="6" height="6" rx="1.2" fill="${palette.squares[4]}"/>
    <rect x="32" y="39" width="6" height="6" rx="1.2" fill="${palette.squares[3]}"/>
    <rect x="40" y="39" width="6" height="6" rx="1.2" fill="${palette.squares[1]}"/>
    <text x="56" y="44" class="lng-title">LANGUAGES</text>
    ${sampleBadge}
    <line x1="32" y1="62" x2="${W - 32}" y2="62" stroke="${palette.border}" stroke-width="1"/>
  </g>

  <g aria-label="10 by 10 language percentage grid">
    ${cellsSvg.join('\n    ')}
  </g>

  <g>
    ${legendSvg.join('\n    ')}
  </g>

  <line x1="32" y1="${H - 42}" x2="${W - 32}" y2="${H - 42}" stroke="${palette.border}" stroke-width="1"/>
  <text x="32" y="${H - 19}" class="lng-foot">1 square = 1%</text>
`;

  const css = `
    ${fontCSS}
    text { font-family: 'JetBrains Mono', ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Menlo, Consolas, monospace; }
    .lng-title { font-size: 13.5px; font-weight: 700; fill: ${palette.text}; letter-spacing: 0.12em; }
    .lng-sub { font-size: 12px; fill: ${palette.secondary}; }
    .lng-sample { font-size: 10.5px; fill: ${palette.secondary}; }
    .lng-name { font-size: 13px; fill: ${palette.text}; }
    .lng-pct { font-size: 13px; font-weight: 700; fill: ${palette.text}; }
    .lng-foot { font-size: 11.5px; fill: ${palette.secondary}; }
    .lng-c { transform-box: fill-box; transform-origin: center; }
    ${waveCSS.join('\n    ')}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.name} — Languages${data.sample ? ' (Sample data)' : ''}`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 6: Streak — Full-year graph + longest streak day-by-day + metrics (1280)
// ---------------------------------------------------------------------------

function contributionLevel(count, maxCount) {
  if (count <= 0) return 0;
  const ratio = count / Math.max(4, maxCount);
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.78) return 3;
  return 4;
}

async function renderStreak(config, theme, palette, data) {
  const W = 1280;
  const H = 318;
  const dur = 13.5;

  const weeks = data.calendar.weeks || [];
  const allDays = weeks.flatMap((w) => w.contributionDays || []);
  const maxCount = Math.max(4, ...allDays.map((d) => d.contributionCount || 0));
  const firstDate = allDays[0]?.date;
  const lastDate = allDays[allDays.length - 1]?.date;

  const longestStart = data.streaks?.longest?.start;
  const longestEnd = data.streaks?.longest?.end;

  // Map date -> sequential index inside longest streak
  const streakIndex = new Map();
  let sIdx = 0;
  if (longestStart && longestEnd) {
    for (const d of allDays) {
      if (d.date >= longestStart && d.date <= longestEnd && d.contributionCount > 0) {
        streakIndex.set(d.date, sIdx);
        sIdx += 1;
      }
    }
  }
  const streakTotal = Math.max(1, sIdx);

  const gX = 72;
  const gY = 112;
  const step = 14.5;
  const cell = 11.7;
  const monthLabels = [];
  let lastMonth = -1;

  const cellsSvg = [];
  const cssLines = [];

  weeks.forEach((week, wi) => {
    const firstDay = week.contributionDays?.[0];
    if (firstDay) {
      const m = new Date(firstDay.date + 'T00:00:00Z').getUTCMonth();
      if (m !== lastMonth) {
        lastMonth = m;
        const label = new Date(firstDay.date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
        // Avoid crowded duplicate label right at start
        if (wi === 0 || wi > 1) {
          monthLabels.push({ x: round(gX + wi * step, 1), label });
        }
      }
    }

    (week.contributionDays || []).forEach((day) => {
      const x = round(gX + wi * step, 1);
      const y = round(gY + day.weekday * step, 1);
      const lvl = contributionLevel(day.contributionCount, maxCount);
      const baseFill = palette.squares[lvl];
      const inStreak = streakIndex.has(day.date);

      if (inStreak) {
        const idx = streakIndex.get(day.date);
        const start = round(20 + (idx / streakTotal) * 20, 2);
        const peak = round(start + 2.5, 2);
        const hotFill = theme === 'dark' ? '#FFFFFF' : palette.squares[4];
        const ringColor = theme === 'dark' ? '#FF8B8E' : '#1E0B0C';
        cssLines.push(
          `@keyframes str-s${idx}{0%,${start}%{fill:${baseFill};stroke-opacity:0;}${peak}%{fill:${hotFill};stroke-opacity:1;}${round(peak + 3, 2)}%,89%{fill:${palette.squares[4]};stroke-opacity:0.95;}96%,100%{fill:${baseFill};stroke-opacity:0;}}` +
          `.str-s${idx}{animation:str-s${idx} ${dur}s ease-in-out infinite;}`
        );
        cellsSvg.push(
          `<rect class="str-c str-s${idx}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.5" fill="${palette.squares[4]}" stroke="${ringColor}" stroke-width="1.2" stroke-opacity="0.95"/>`
        );
      } else {
        const wb = Math.min(13, Math.floor((wi / Math.max(1, weeks.length - 1)) * 14));
        cellsSvg.push(
          `<rect class="str-c str-w${wb}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.5" fill="${baseFill}"/>`
        );
      }
    });
  });

  // Week pop-in waves (0..18%)
  for (let w = 0; w < 14; w++) {
    const start = round(w * 1.1, 2);
    const peak = round(start + 4, 2);
    const clear = round(89 + w * 0.25, 2);
    cssLines.push(
      `@keyframes str-w${w}{0%,${start}%{opacity:0;transform:scale(0.4);}${peak}%,${clear}%{opacity:1;transform:scale(1);}${round(clear + 3.5, 2)}%,100%{opacity:0;transform:scale(0.4);}}` +
      `.str-w${w}{animation:str-w${w} ${dur}s ease-in-out infinite;}`
    );
  }

  // Day labels
  const dayLabels = [
    { row: 1, text: 'Mon' },
    { row: 3, text: 'Wed' },
    { row: 5, text: 'Fri' },
  ];

  const rangeLabel = firstDate && lastDate ? `${formatDateMonthYear(firstDate)} – ${formatDateMonthYear(lastDate)}` : '';
  const totalStr = formatNumber(data.calendar.totalContributions);
  const curCount = `${formatNumber(data.streaks.current.count)} days`;
  const curRange = data.streaks.current.start
    ? `${formatDateShort(data.streaks.current.start)} – ${formatDateShort(data.streaks.current.end)}`
    : 'No active streak';
  const lngCount = `${formatNumber(data.streaks.longest.count)} days`;
  const lngRange = data.streaks.longest.start
    ? `${formatDateShort(data.streaks.longest.start)} – ${formatDateShort(data.streaks.longest.end)}`
    : '—';

  const metricsX = 918;
  const metricsW = W - metricsX - 40; // 322px

  const regParts = [
    'MonWedFri', 'Less', 'More', 'Longest streak highlighted',
    rangeLabel, 'TOTAL CONTRIBUTIONS', 'CURRENT STREAK', 'LONGEST STREAK',
    curRange, lngRange, ...monthLabels.map((m) => m.label),
  ];
  if (data.sample) regParts.push('Sample data');
  const boldParts = ['CONTRIBUTIONS & STREAK', totalStr, curCount, lngCount];
  const fontCSS = await buildFontFaceCSS(regParts.join(''), boldParts.join(''));

  const legendX = gX;
  const legendY = gY + 7 * step + 26;

  const sampleBadge = data.sample
    ? `<rect x="${W - 134}" y="30" width="94" height="24" rx="5" fill="${palette.badgeBg}" stroke="${palette.border}" stroke-width="1"/>
       <text x="${W - 87}" y="46" text-anchor="middle" class="str-sample">Sample data</text>`
    : `<text x="${W - 40}" y="47" text-anchor="end" class="str-sub">${esc(rangeLabel)}</text>`;

  const body = `
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="${palette.card}" stroke="${palette.border}" stroke-width="1.5"/>

  <g>
    <rect x="40" y="34" width="6" height="6" rx="1.2" fill="${palette.squares[1]}"/>
    <rect x="48" y="34" width="6" height="6" rx="1.2" fill="${palette.squares[4]}"/>
    <rect x="40" y="42" width="6" height="6" rx="1.2" fill="${palette.squares[3]}"/>
    <rect x="48" y="42" width="6" height="6" rx="1.2" fill="${palette.squares[2]}"/>
    <text x="66" y="47" class="str-title">CONTRIBUTIONS &amp; STREAK</text>
    ${sampleBadge}
    <line x1="40" y1="68" x2="${W - 40}" y2="68" stroke="${palette.border}" stroke-width="1"/>
  </g>

  <!-- Month labels -->
  <g>
    ${monthLabels.map((m) => `<text x="${m.x}" y="${gY - 12}" class="str-axis">${esc(m.label)}</text>`).join('\n    ')}
  </g>

  <!-- Day labels -->
  <g>
    ${dayLabels.map((d) => `<text x="${gX - 10}" y="${round(gY + d.row * step + 10, 1)}" text-anchor="end" class="str-axis">${esc(d.text)}</text>`).join('\n    ')}
  </g>

  <!-- Year Contribution Grid -->
  <g aria-label="Full year contribution graph">
    ${cellsSvg.join('\n    ')}
  </g>

  <!-- Legend below graph -->
  <g>
    <text x="${legendX}" y="${legendY}" class="str-axis">Less</text>
    ${palette.squares.map((sq, i) => `<rect x="${legendX + 36 + i * 16}" y="${legendY - 10}" width="12" height="12" rx="2.5" fill="${sq}"/>`).join('\n    ')}
    <text x="${legendX + 36 + 5 * 16 + 6}" y="${legendY}" class="str-axis">More</text>
    <rect x="${legendX + 188}" y="${legendY - 10}" width="12" height="12" rx="2.5" fill="${palette.squares[4]}" stroke="${theme === 'dark' ? '#FF8B8E' : '#1E0B0C'}" stroke-width="1.2"/>
    <text x="${legendX + 208}" y="${legendY}" class="str-axis">Longest streak highlighted</text>
  </g>

  <!-- Vertical divider -->
  <line x1="${metricsX - 24}" y1="90" x2="${metricsX - 24}" y2="${H - 36}" stroke="${palette.border}" stroke-width="1"/>

  <!-- Right Streak Summary Cards -->
  <g class="str-metrics">
    <rect x="${metricsX}" y="90" width="${metricsW}" height="60" rx="10" fill="${palette.badgeBg}" stroke="${palette.border}" stroke-width="1"/>
    <rect x="${metricsX + 14}" y="114" width="10" height="10" rx="2.2" fill="${palette.squares[3]}"/>
    <text x="${metricsX + 34}" y="113" class="str-mlbl">TOTAL CONTRIBUTIONS</text>
    <text x="${metricsX + 34}" y="136" class="str-mval">${esc(totalStr)}</text>
    <text x="${metricsX + metricsW - 14}" y="135" text-anchor="end" class="str-mdate">${esc(rangeLabel)}</text>

    <rect x="${metricsX}" y="162" width="${metricsW}" height="60" rx="10" fill="${palette.badgeBg}" stroke="${palette.border}" stroke-width="1"/>
    <rect x="${metricsX + 14}" y="186" width="10" height="10" rx="2.2" fill="${palette.squares[2]}"/>
    <text x="${metricsX + 34}" y="185" class="str-mlbl">CURRENT STREAK</text>
    <text x="${metricsX + 34}" y="208" class="str-mval">${esc(curCount)}</text>
    <text x="${metricsX + metricsW - 14}" y="207" text-anchor="end" class="str-mdate">${esc(curRange)}</text>

    <rect x="${metricsX}" y="234" width="${metricsW}" height="60" rx="10" fill="${palette.badgeBg}" stroke="${palette.accent}" stroke-width="1.2"/>
    <rect x="${metricsX + 14}" y="258" width="10" height="10" rx="2.2" fill="${palette.accent}"/>
    <text x="${metricsX + 34}" y="257" class="str-mlbl">LONGEST STREAK</text>
    <text x="${metricsX + 34}" y="280" class="str-mval-hot">${esc(lngCount)}</text>
    <text x="${metricsX + metricsW - 14}" y="279" text-anchor="end" class="str-mdate">${esc(lngRange)}</text>
  </g>
`;

  const css = `
    ${fontCSS}
    text { font-family: 'JetBrains Mono', ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Menlo, Consolas, monospace; }
    .str-title { font-size: 14px; font-weight: 700; fill: ${palette.text}; letter-spacing: 0.12em; }
    .str-sub { font-size: 12px; fill: ${palette.secondary}; }
    .str-sample { font-size: 11px; fill: ${palette.secondary}; }
    .str-axis { font-size: 11px; fill: ${palette.secondary}; }
    .str-mlbl { font-size: 10px; fill: ${palette.secondary}; letter-spacing: 0.08em; }
    .str-mval { font-size: 18px; font-weight: 700; fill: ${palette.text}; }
    .str-mval-hot { font-size: 18px; font-weight: 700; fill: ${theme === 'dark' ? palette.squares[4] : palette.squares[4]}; }
    .str-mdate { font-size: 10.5px; fill: ${palette.secondary}; }
    .str-c { transform-box: fill-box; transform-origin: center; }
    @keyframes str-mfade { 0%, 10% { opacity: 0; transform: translateY(6px); } 18%, 89% { opacity: 1; transform: translateY(0); } 96%, 100% { opacity: 0; transform: translateY(6px); } }
    .str-metrics { animation: str-mfade ${dur}s ease-in-out infinite; }
    ${cssLines.join('\n    ')}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.name} — Contribution Graph & Streak${data.sample ? ' (Sample data)' : ''}`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 7: Projects Heading (1280 x 88)
// ---------------------------------------------------------------------------

async function renderProjectsHeading(config, theme, palette) {
  const W = 1280;
  const H = 88;
  const dur = 10.5;
  const featuredCount = config.projects.filter((p) => !p.isMoreCard).length;
  const sub = `${featuredCount} featured builds`;

  const dots = [];
  const dotCSS = [];
  for (let i = 0; i < 8; i++) {
    const shade = palette.squares[1 + (i % 4)];
    const start = round(i * 4, 2);
    dotCSS.push(
      `@keyframes prh-d${i}{0%,${start}%{opacity:0.25;transform:scale(0.6);}${round(start + 8, 2)}%,88%{opacity:1;transform:scale(1);}95%,100%{opacity:0.25;}}` +
      `.prh-d${i}{animation:prh-d${i} ${dur}s ease-in-out infinite;}`
    );
    dots.push(`<rect class="prh-dot prh-d${i}" x="${W - 44 - (7 - i) * 16 - 10}" y="39" width="10" height="10" rx="2.4" fill="${shade}"/>`);
  }

  const fontCSS = await buildFontFaceCSS(sub, 'PROJECTS');

  const body = `
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="${palette.card}" stroke="${palette.border}" stroke-width="1.5"/>
  <rect x="40" y="31" width="7" height="7" rx="1.5" fill="${palette.squares[4]}"/>
  <rect x="49" y="31" width="7" height="7" rx="1.5" fill="${palette.squares[2]}"/>
  <rect x="58" y="31" width="7" height="7" rx="1.5" fill="${palette.squares[1]}"/>
  <rect x="40" y="40" width="7" height="7" rx="1.5" fill="${palette.squares[2]}"/>
  <rect x="49" y="40" width="7" height="7" rx="1.5" fill="${palette.squares[4]}"/>
  <rect x="58" y="40" width="7" height="7" rx="1.5" fill="${palette.squares[3]}"/>
  <rect x="40" y="49" width="7" height="7" rx="1.5" fill="${palette.squares[1]}"/>
  <rect x="49" y="49" width="7" height="7" rx="1.5" fill="${palette.squares[3]}"/>
  <rect x="58" y="49" width="7" height="7" rx="1.5" fill="${palette.squares[4]}"/>
  <text x="82" y="49" class="prh-title">PROJECTS</text>
  <text x="208" y="48" class="prh-sub">${esc(sub)}</text>
  ${dots.join('\n  ')}
`;

  const css = `
    ${fontCSS}
    text { font-family: 'JetBrains Mono', ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Menlo, Consolas, monospace; }
    .prh-title { font-size: 16px; font-weight: 700; fill: ${palette.text}; letter-spacing: 0.14em; }
    .prh-sub { font-size: 12.5px; fill: ${palette.secondary}; }
    .prh-dot { transform-box: fill-box; transform-origin: center; }
    ${dotCSS.join('\n    ')}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.name} — Projects`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 8: Project Card — Half Width (630 x 226)
// ---------------------------------------------------------------------------

async function renderProjectCard(config, theme, palette, project, index, data) {
  const W = 630;
  const H = 226;
  const dur = 11.5 + (index % 3) * 0.6;
  const pfx = `pr${index}`;

  const descText = project.isMoreCard && !data.sample
    ? `Browse all ${formatNumber(data.stats.repos)} public repositories, experiments, and source code on GitHub.`
    : project.description;

  const descLines = wrapText(descText, 64).slice(0, 3);
  const hasLink = Boolean(project.url);
  const linkBadge = hasLink ? `${project.urlLabel || 'open'} ↗` : '';

  const langDotColor = palette.squares[project.isMoreCard ? 2 : 3 + (index % 2)];

  // Build tags
  let tagX = Math.max(146, round(46 + project.language.length * 7.6 + 22));
  const tagY = 171;
  const tagsSvg = (project.tags || []).map((tag) => {
    const tw = Math.round(tag.length * 6.9 + 18);
    const out = `<rect x="${tagX}" y="${tagY - 14}" width="${tw}" height="21" rx="5" fill="${palette.badgeBg}" stroke="${palette.border}" stroke-width="1"/>
      <text x="${tagX + tw / 2}" y="${tagY}" text-anchor="middle" class="${pfx}-tag">${esc(tag)}</text>`;
    tagX += tw + 8;
    return out;
  });

  // Mini 2x2 pixel emblem
  const emblemPattern = [
    [4, 2, 1, 3],
    [3, 1, 4, 2],
    [2, 4, 3, 1],
    [1, 3, 2, 4],
  ][index % 4];

  // Bottom progress squares
  const barSquares = [];
  const barCSS = [];
  const totalBar = 28;
  const barStartX = 28;
  const barStep = 20.5;
  for (let i = 0; i < totalBar; i++) {
    const shade = palette.squares[i % 4 === 0 ? 4 : i % 2 === 0 ? 2 : 1];
    const s = round(4 + (i / totalBar) * 16, 2);
    const p = round(s + 3.5, 2);
    barCSS.push(
      `@keyframes ${pfx}-b${i}{0%,${s}%{fill:${palette.squares[0]};opacity:0.45;}${p}%,88%{fill:${shade};opacity:1;}95%,100%{fill:${palette.squares[0]};opacity:0.45;}}` +
      `.${pfx}-b${i}{animation:${pfx}-b${i} ${dur}s ease-in-out infinite;}`
    );
    barSquares.push(
      `<rect class="${pfx}-b${i}" x="${round(barStartX + i * barStep, 1)}" y="${H - 22}" width="14" height="5" rx="1.5" fill="${shade}"/>`
    );
  }

  const regParts = [...(hasLink ? [linkBadge] : []), ...descLines, project.language, ...(project.tags || [])];
  const boldParts = [project.name];
  const fontCSS = await buildFontFaceCSS(regParts.join(''), boldParts.join(''));

  const badgeW = hasLink ? Math.round(linkBadge.length * 6.8 + 18) : 0;
  const badgeSvg = hasLink
    ? `<!-- Link badge -->
    <rect x="${W - 28 - badgeW}" y="29" width="${badgeW}" height="24" rx="6" fill="${palette.badgeBg}" stroke="${palette.accent}" stroke-width="1"/>
    <text x="${W - 28 - badgeW / 2}" y="45" text-anchor="middle" class="${pfx}-badge">${esc(linkBadge)}</text>`
    : '';

  const body = `
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="${palette.card}" stroke="${palette.border}" stroke-width="1.5"/>

  <g class="${pfx}-content">
    <!-- 2x2 pixel emblem -->
    <rect x="28" y="31" width="9" height="9" rx="2" fill="${palette.squares[emblemPattern[0]]}"/>
    <rect x="39" y="31" width="9" height="9" rx="2" fill="${palette.squares[emblemPattern[1]]}"/>
    <rect x="28" y="42" width="9" height="9" rx="2" fill="${palette.squares[emblemPattern[2]]}"/>
    <rect x="39" y="42" width="9" height="9" rx="2" fill="${palette.squares[emblemPattern[3]]}"/>

    <!-- Title -->
    <text x="62" y="46" class="${pfx}-name">${esc(project.name)}</text>

    ${badgeSvg}

    <line x1="28" y1="68" x2="${W - 28}" y2="68" stroke="${palette.border}" stroke-width="1"/>

    <!-- Description -->
    ${descLines.map((ln, li) => `<text x="28" y="${96 + li * 21}" class="${pfx}-desc">${esc(ln)}</text>`).join('\n    ')}

    <!-- Language + Tags -->
    <rect x="28" y="${tagY - 10}" width="11" height="11" rx="2.6" fill="${langDotColor}"/>
    <text x="46" y="${tagY}" class="${pfx}-lang">${esc(project.language)}</text>
    ${tagsSvg.join('\n    ')}
  </g>

  <!-- Animated pixel rule -->
  ${barSquares.join('\n  ')}
`;

  const css = `
    ${fontCSS}
    text { font-family: 'JetBrains Mono', ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Menlo, Consolas, monospace; }
    .${pfx}-name { font-size: 16px; font-weight: 700; fill: ${palette.text}; }
    ${hasLink ? `.${pfx}-badge { font-size: 10.5px; fill: ${palette.text}; }` : ''}
    .${pfx}-desc { font-size: 13px; fill: ${palette.secondary}; }
    .${pfx}-lang { font-size: 12px; fill: ${palette.text}; }
    .${pfx}-tag { font-size: 11px; fill: ${palette.secondary}; }
    @keyframes ${pfx}-fade { 0%, 5% { opacity: 0; transform: translateY(6px); } 15%, 88% { opacity: 1; transform: translateY(0); } 95%, 100% { opacity: 0; transform: translateY(6px); } }
    .${pfx}-content { animation: ${pfx}-fade ${dur}s ease-in-out infinite; }
    ${barCSS.join('\n    ')}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${project.name} — ${project.description}`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 9: Link Button (302 x 92, rendered at 23% width)
// ---------------------------------------------------------------------------

async function renderLinkButton(config, theme, palette, link, index) {
  const W = 302;
  const H = 92;
  const dur = 10.5 + index * 0.4;
  const pfx = `lnk${index}`;
  const iconColor = theme === 'dark' ? palette.text : palette.text;

  const fontCSS = await buildFontFaceCSS(link.sublabel, link.label);

  const squares = [0, 1, 2, 3].map((i) => {
    const shade = palette.squares[1 + i];
    const s = round(4 + i * 4, 2);
    return { i, shade, s };
  });

  const sqCSS = squares.map(({ i, s }) =>
    `@keyframes ${pfx}-q${i}{0%,${s}%{opacity:0.2;transform:scale(0.6);}${round(s + 8, 2)}%,88%{opacity:1;transform:scale(1);}95%,100%{opacity:0.2;}}` +
    `.${pfx}-q${i}{animation:${pfx}-q${i} ${dur}s ease-in-out infinite;}`
  ).join('\n    ');

  const body = `
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="14" fill="${palette.card}" stroke="${palette.border}" stroke-width="1.5"/>

  <g class="${pfx}-body">
    <rect x="20" y="23" width="46" height="46" rx="10" fill="${palette.badgeBg}" stroke="${palette.border}" stroke-width="1"/>
    ${renderIcon(link.icon, 31, 34, 24, iconColor)}
    <text x="80" y="42" class="${pfx}-lbl">${esc(link.label)}</text>
    <text x="80" y="61" class="${pfx}-sub">${esc(link.sublabel)}</text>
  </g>

  ${squares.map(({ i, shade }) => `<rect class="${pfx}-q ${pfx}-q${i}" x="${W - 22 - (i % 2) * 9}" y="${22 + Math.floor(i / 2) * 9}" width="6" height="6" rx="1.4" fill="${shade}"/>`).join('\n  ')}
`;

  const css = `
    ${fontCSS}
    text { font-family: 'JetBrains Mono', ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Menlo, Consolas, monospace; }
    .${pfx}-lbl { font-size: 15px; font-weight: 700; fill: ${palette.text}; }
    .${pfx}-sub { font-size: 11px; fill: ${palette.secondary}; }
    .${pfx}-q { transform-box: fill-box; transform-origin: center; }
    @keyframes ${pfx}-in { 0%, 6% { opacity: 0; transform: translateX(-5px); } 16%, 88% { opacity: 1; transform: translateX(0); } 95%, 100% { opacity: 0; } }
    .${pfx}-body { animation: ${pfx}-in ${dur}s ease-in-out infinite; }
    ${sqCSS}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${link.label} — ${link.sublabel}`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 10: Footer — git push origin main + square bar + Everything up-to-date
// ---------------------------------------------------------------------------

async function renderFooter(config, theme, palette) {
  const W = 1280;
  const H = 104;
  const dur = 11;

  const barCount = 28;
  const barX = 328;
  const barStep = 22;
  const barCell = 16;
  const barY = 39;

  const barSvg = [];
  const barCSS = [];
  for (let i = 0; i < barCount; i++) {
    const shadeIdx = 1 + Math.min(3, Math.floor((i / (barCount - 1)) * 4));
    const fill = palette.squares[shadeIdx];
    const start = round(8 + (i / barCount) * 26, 2);
    const done = round(start + 2.5, 2);
    barCSS.push(
      `@keyframes ftr-b${i}{0%,${start}%{fill:${palette.squares[0]};transform:scale(0.8);}${done}%,88%{fill:${fill};transform:scale(1);}95%,100%{fill:${palette.squares[0]};transform:scale(0.8);}}` +
      `.ftr-b${i}{animation:ftr-b${i} ${dur}s ease-in-out infinite;}`
    );
    barSvg.push(
      `<rect class="ftr-b ftr-b${i}" x="${barX + i * barStep}" y="${barY}" width="${barCell}" height="${barCell}" rx="3.2" fill="${fill}"/>`
    );
  }

  const promptText = '$ git push origin main';
  const doneText = 'Everything up-to-date';
  const metaText = `${config.name} · built with squares · SVG + CSS keyframes`;

  const fontCSS = await buildFontFaceCSS(promptText + metaText, doneText);

  const body = `
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="${palette.card}" stroke="${palette.border}" stroke-width="1.5"/>

  <text x="44" y="52" class="ftr-cmd"><tspan class="ftr-prompt">$</tspan> git push origin main</text>

  <g aria-label="Progress bar">
    ${barSvg.join('\n    ')}
  </g>

  <text x="${W - 44}" y="52" text-anchor="end" class="ftr-done">${esc(doneText)}</text>

  <line x1="44" y1="71" x2="${W - 44}" y2="71" stroke="${palette.border}" stroke-width="1"/>
  <text x="44" y="88" class="ftr-meta">${esc(metaText)}</text>
`;

  const css = `
    ${fontCSS}
    text { font-family: 'JetBrains Mono', ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Menlo, Consolas, monospace; }
    .ftr-cmd { font-size: 14.5px; fill: ${palette.text}; }
    .ftr-prompt { fill: ${palette.accent}; font-weight: 700; }
    .ftr-done { font-size: 14px; font-weight: 700; fill: ${theme === 'dark' ? palette.squares[4] : palette.squares[4]}; }
    .ftr-meta { font-size: 11px; fill: ${palette.secondary}; }
    .ftr-b { transform-box: fill-box; transform-origin: center; }
    @keyframes ftr-d { 0%, 34% { opacity: 0; transform: translateX(6px); } 40%, 88% { opacity: 1; transform: translateX(0); } 95%, 100% { opacity: 0; } }
    .ftr-done { animation: ftr-d ${dur}s ease-in-out infinite; }
    ${barCSS.join('\n    ')}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: 'git push origin main — Everything up-to-date',
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// README.md generator (<picture> with prefers-color-scheme)
// ---------------------------------------------------------------------------

function pictureTag(config, name, alt, width, cardHashes) {
  const base = `https://raw.githubusercontent.com/${config.username}/${config.username}/main/profile/cards`;
  const darkKey = `${name}-dark.svg`;
  const lightKey = `${name}-light.svg`;
  const darkVer = cardHashes?.[darkKey] ? `?v=${cardHashes[darkKey]}` : '';
  const lightVer = cardHashes?.[lightKey] ? `?v=${cardHashes[lightKey]}` : '';
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="${base}/${darkKey}${darkVer}"><img alt="${esc(alt)}" src="${base}/${lightKey}${lightVer}" width="${width}"></picture>`;
}

function generateReadme(config, cardHashes = {}) {
  // Use pixel widths so desktop stays side-by-side (~846px GitHub README column)
  // while mobile (max-width: 100%) automatically stacks pairs full-width and wraps link buttons.
  const pairWidth = '400';
  const projectCards = config.projects.map((p, idx) => {
    const slug = `project-${idx + 1}`;
    const alt = `${p.name} — ${p.description}`;
    const pic = pictureTag(config, slug, alt, pairWidth, cardHashes);
    if (p.url) {
      const attrs = /^https?:\/\//i.test(p.url) ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a href="${esc(p.url)}"${attrs}>${pic}</a>`;
    }
    return pic;
  });

  const linkWidth = config.links.length === 4 ? '198' : config.links.length === 3 ? '265' : config.links.length === 2 ? '400' : '100%';
  const linkCards = config.links.map((l, idx) => {
    const slug = `link-${idx + 1}`;
    const alt = `${l.label}: ${l.sublabel}`;
    const attrs = /^https?:\/\//i.test(l.url) ? ' target="_blank" rel="noopener noreferrer"' : '';
    return `<a href="${esc(l.url)}"${attrs}>${pictureTag(config, slug, alt, linkWidth, cardHashes)}</a>`;
  });

  return `<p align="center">
  ${pictureTag(config, 'header', `${config.name} — ${config.role} (${config.location})`, '100%', cardHashes)}
</p>

<p align="center">
  ${pictureTag(config, 'about', `About ${config.name} — git log history`, '100%', cardHashes)}
</p>

<p align="center">
  ${pictureTag(config, 'stack', `${config.name}'s tech stack: ${config.stack.map((s) => s.name).join(', ')}`, '100%', cardHashes)}
</p>

<p align="center">
  ${pictureTag(config, 'stats', `${config.name}'s GitHub stats`, pairWidth, cardHashes)}
  ${pictureTag(config, 'languages', `${config.name}'s top programming languages`, pairWidth, cardHashes)}
</p>

<p align="center">
  ${pictureTag(config, 'streak', `${config.name}'s GitHub contribution graph and streak`, '100%', cardHashes)}
</p>

<p align="center">
  ${pictureTag(config, 'projects-heading', 'Projects section heading', '100%', cardHashes)}
</p>

<p align="center">
  ${projectCards[0]}
  ${projectCards[1]}
</p>

<p align="center">
  ${projectCards[2]}
  ${projectCards[3]}
</p>

<p align="center">
  ${linkCards.join('\n  ')}
</p>

<p align="center">
  ${pictureTag(config, 'footer', 'git push origin main — Everything up-to-date', '100%', cardHashes)}
</p>
`;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  fontRegularBuf = await fs.readFile(FONT_REGULAR_PATH);
  fontBoldBuf = await fs.readFile(FONT_BOLD_PATH);

  let data;
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8');
    data = JSON.parse(raw);
    console.log(`Loaded live GitHub data from profile/data/github.json (${data.fetchedAt}).`);
  } catch {
    data = buildSampleData(config.username);
    console.log('No profile/data/github.json found — using labelled sample data.');
  }

  const portrait = await loadPortraitGrid(
    config.photo,
    config.photoCrop?.size || 40,
    config.photoCrop?.gravity || 'attention'
  );
  console.log(
    `Loaded portrait matrix: ${portrait.size}x${portrait.size} (photo=${portrait.hasPhoto}, bgIsDark=${portrait.bgIsDark})`
  );

  await fs.mkdir(CARDS_DIR, { recursive: true });

  const tasks = [];
  for (const theme of ['light', 'dark']) {
    const palette = config.colors[theme];
    tasks.push(['header', theme, renderHeader(config, theme, palette, portrait)]);
    tasks.push(['about', theme, renderAbout(config, theme, palette)]);
    tasks.push(['stack', theme, renderStack(config, theme, palette)]);
    tasks.push(['stats', theme, renderStats(config, theme, palette, data)]);
    tasks.push(['languages', theme, renderLanguages(config, theme, palette, data)]);
    tasks.push(['streak', theme, renderStreak(config, theme, palette, data)]);
    tasks.push(['projects-heading', theme, renderProjectsHeading(config, theme, palette)]);

    config.projects.forEach((project, idx) => {
      tasks.push([`project-${idx + 1}`, theme, renderProjectCard(config, theme, palette, project, idx + 1, data)]);
    });

    config.links.forEach((link, idx) => {
      tasks.push([`link-${idx + 1}`, theme, renderLinkButton(config, theme, palette, link, idx + 1)]);
    });

    tasks.push(['footer', theme, renderFooter(config, theme, palette)]);
  }

  let totalBytes = 0;
  const cardHashes = {};
  for (const [name, theme, promise] of tasks) {
    const svg = await promise;
    const fileName = `${name}-${theme}.svg`;
    const outPath = path.join(CARDS_DIR, fileName);
    await fs.writeFile(outPath, svg, 'utf8');
    cardHashes[fileName] = crypto.createHash('sha1').update(svg).digest('hex').slice(0, 8);
    totalBytes += Buffer.byteLength(svg, 'utf8');
  }

  const readme = generateReadme(config, cardHashes);
  await fs.writeFile(README_PATH, readme, 'utf8');

  console.log(`Rendered ${tasks.length} SVG cards (${Math.round(totalBytes / 1024)} KB total) and updated README.md.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
