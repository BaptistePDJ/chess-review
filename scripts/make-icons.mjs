// Génère les icônes de l'appli à partir du cavalier pixel (même grille que src/app/features/pixel/pixel-art.ts) :
// icônes Android (classiques, rondes, premier plan adaptatif), écrans de démarrage et favicon.
// Aucune dépendance : petit rendu maison avec suréchantillonnage, encodé en PNG avec zlib.
// Usage : node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';

const KNIGHT = [
  '....XX....',
  '...XXXX...',
  '..XXXXXX..',
  '.XXoXXXXX.',
  'XXXXXXXXX.',
  'XXX.XXXXXX',
  '....XXXXXX',
  '...XXXXXX.',
  '..XXXXXXX.',
  '..XXXXXX..',
  '.XXXXXXXX.',
  'XXXXXXXXXX',
];
const COLORS = { back: '#8f78e0', piece: '#ede7ff', shadow: '#5a3fd6', night: '#14112a' };
const RES = 'android/app/src/main/res';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const isCell = (cx, cy) => cy >= 0 && cy < KNIGHT.length && cx >= 0 && cx < 10 && KNIGHT[Math.floor(cy)][Math.floor(cx)] === 'X';

/**
 * Scène en coordonnées 0..1 (axe x) ; h = hauteur relative (1 pour un carré).
 * bg : 'rrect' | 'circle' | 'full' | null ; cell : taille d'une case du cavalier ; (ox, oy) : coin haut gauche du cavalier.
 */
function sample(scene, x, y) {
  const { bg, cell, ox, oy, h = 1 } = scene;
  let inside = true;
  if (bg === 'rrect') {
    const r = 0.23, dx = Math.max(r - x, x - (1 - r), 0), dy = Math.max(r - y, y - (h - r), 0);
    inside = dx * dx + dy * dy <= r * r;
  } else if (bg === 'circle') {
    inside = (x - .5) ** 2 + (y - .5) ** 2 <= .25;
  }
  if (!inside) return null;
  const cx = (x - ox) / cell, cy = (y - oy) / cell;
  if (isCell(cx, cy)) return COLORS.piece;
  if (isCell(cx, cy - 0.8)) return COLORS.shadow;
  if (scene.fillAt?.(x, y)) return COLORS.back;
  return bg === null ? null : bg === 'full' ? scene.fill : COLORS.back;
}

function render(w, h, scene, ss = 4) {
  const px = Buffer.alloc(w * h * 4);
  const cache = new Map();
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sj = 0; sj < ss; sj++) {
        for (let si = 0; si < ss; si++) {
          const c = sample(scene, (i + (si + .5) / ss) / w, ((j + (sj + .5) / ss) / h) * (h / w));
          if (!c) continue;
          let v = cache.get(c); if (!v) cache.set(c, (v = rgb(c)));
          r += v[0]; g += v[1]; b += v[2]; a++;
        }
      }
      const o = (j * w + i) * 4;
      if (a) { px[o] = Math.round(r / a); px[o + 1] = Math.round(g / a); px[o + 2] = Math.round(b / a); }
      px[o + 3] = Math.round((a / (ss * ss)) * 255);
    }
  }
  return png(w, h, px);
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (buf) => { let c = -1; for (const x of buf) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, px) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let j = 0; j < h; j++) px.copy(raw, j * (w * 4 + 1) + 1, j * w * 4, (j + 1) * w * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Cavalier centré : `span` = part de la largeur occupée par sa hauteur (12,8 cases avec l'ombre).
function knightScene(bg, span, h = 1, fill) {
  const cell = span / 12.8;
  return { bg, cell, ox: .5 - 5 * cell, oy: h / 2 - 6.4 * cell, h, fill };
}
const ICON = { bg: 'rrect', cell: 1 / 16, ox: 3 / 16, oy: 1.6 / 16 }; // même cadrage que le logo de l'en-tête

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [d, k] of Object.entries(DENSITIES)) {
  writeFileSync(`${RES}/mipmap-${d}/ic_launcher.png`, render(48 * k, 48 * k, ICON));
  writeFileSync(`${RES}/mipmap-${d}/ic_launcher_round.png`, render(48 * k, 48 * k, knightScene('circle', .62)));
  // Premier plan adaptatif : 108 dp dont seul un disque de 66 dp est toujours visible.
  writeFileSync(`${RES}/mipmap-${d}/ic_launcher_foreground.png`, render(108 * k, 108 * k, knightScene(null, .45)));
}
writeFileSync(`${RES}/values/ic_launcher_background.xml`,
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${COLORS.back.toUpperCase()}</color>\n</resources>\n`);

// Écrans de démarrage : fond nuit, logo au centre (on garde la taille de chaque image existante).
const splashes = ['drawable'];
for (const o of ['land', 'port']) for (const d of Object.keys(DENSITIES)) splashes.push(`drawable-${o}-${d}`);
for (const dir of splashes) {
  const file = `${RES}/${dir}/splash.png`;
  const head = readFileSync(file);
  const w = head.readUInt32BE(16), h = head.readUInt32BE(20);
  const side = Math.min(w, h) * .3 / w; // le logo fait 30 % du petit côté
  const rh = h / w;
  const scene = {
    bg: 'full', fill: COLORS.night, h: rh,
    cell: side / 16, ox: .5 - side / 2 + 3 * side / 16, oy: rh / 2 - side / 2 + 1.6 * side / 16,
  };
  // Carré arrondi du logo, dessiné sous le cavalier.
  const x0 = .5 - side / 2, y0 = rh / 2 - side / 2, r = .23 * side;
  const inner = (x, y) => {
    const dx = Math.max(x0 + r - x, x - (x0 + side - r), 0), dy = Math.max(y0 + r - y, y - (y0 + side - r), 0);
    return x >= x0 && x <= x0 + side && y >= y0 && y <= y0 + side && dx * dx + dy * dy <= r * r;
  };
  writeFileSync(file, render(w, h, { ...scene, fillAt: inner }, 2));
}

// Favicon SVG (même dessin que le composant LogoComponent).
const path = (oy) => KNIGHT.flatMap((row, y) => [...row.matchAll(/X+/g)].map((m) => `M${3 + m.index} ${oy + y}h${m[0].length}v1h-${m[0].length}z`)).join('');
writeFileSync('src/assets/icon.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">` +
  `<rect width="16" height="16" rx="3.7" fill="${COLORS.back}" shape-rendering="geometricPrecision"/>` +
  `<path d="${path(2.4)}" fill="${COLORS.shadow}"/><path d="${path(1.6)}" fill="${COLORS.piece}"/></svg>\n`);
writeFileSync('src/assets/icon-192.png', render(192, 192, ICON));
console.log('Icônes générées.');
