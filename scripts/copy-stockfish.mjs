// Copie le build single-thread de Stockfish (JS + WASM) depuis node_modules
// vers src/assets/stockfish et écrit engine.json avec le nom du fichier JS.
import { existsSync, readdirSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = 'node_modules/stockfish';
const out = 'src/assets/stockfish';
mkdirSync(out, { recursive: true });

// STOCKFISH_BUILD=lite : build léger (≈ 2 Mo) mais SANS réseau de neurones (évaluation « classique », moins fiable).
// Par défaut : build complet avec NNUE (≈ 95 Mo), celui qui se rapproche le plus du moteur de chess.com.
const wantLite = (process.env.STOCKFISH_BUILD ?? 'full').toLowerCase() === 'lite';
const dirs = ['src', 'bin', '.'].map((d) => join(root, d)).filter(existsSync);
const all = dirs.flatMap((dir) =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.js') && f.includes('single'))
    .filter((f) => existsSync(join(dir, f.replace(/\.js$/, '.wasm'))))
    .map((f) => ({ dir, f })),
);
const preferred = all.filter((c) => c.f.includes('lite') === wantLite);
const candidates = preferred.length ? preferred : all;

if (!candidates.length) {
  console.warn('[stockfish] Aucun build "single" avec .wasm trouvé dans node_modules/stockfish.');
  console.warn('[stockfish] Copie manuellement le .js et le .wasm dans src/assets/stockfish et crée engine.json.');
  process.exit(0);
}

const { dir, f } = candidates[0];
const wasm = f.replace(/\.js$/, '.wasm');
copyFileSync(join(dir, f), join(out, f));
copyFileSync(join(dir, wasm), join(out, wasm));
writeFileSync(join(out, 'engine.json'), JSON.stringify({ js: f }, null, 2));
console.log(`[stockfish] ${f} copié dans ${out}`);
