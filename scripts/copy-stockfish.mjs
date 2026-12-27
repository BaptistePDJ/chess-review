// Copie le build single-thread « lite » de Stockfish (JS + WASM) depuis node_modules
// vers src/assets/stockfish et écrit engine.json avec le nom du fichier JS.
import { existsSync, readdirSync, copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = 'node_modules/stockfish';
const out = 'src/assets/stockfish';
mkdirSync(out, { recursive: true });

// Uniquement le build « lite » (≈ 2 Mo, petit réseau de neurones) : le build complet (≈ 95 Mo) n'est plus utilisé.
const dirs = ['src', 'bin', '.'].map((d) => join(root, d)).filter(existsSync);
const candidates = dirs.flatMap((dir) =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.js') && f.includes('lite') && f.includes('single'))
    .filter((f) => existsSync(join(dir, f.replace(/\.js$/, '.wasm'))))
    .map((f) => ({ dir, f })),
);

if (!candidates.length) {
  console.warn('[stockfish] Aucun build "lite-single" avec .wasm trouvé dans node_modules/stockfish.');
  console.warn('[stockfish] Copie manuellement le .js et le .wasm dans src/assets/stockfish et crée engine.json.');
  process.exit(0);
}

const { dir, f } = candidates[0];
// Retire les moteurs d'une installation précédente : tout ce dossier part dans l'APK.
for (const old of readdirSync(out)) if (/\.(js|wasm)$/.test(old)) rmSync(join(out, old));
const wasm = f.replace(/\.js$/, '.wasm');
copyFileSync(join(dir, f), join(out, f));
copyFileSync(join(dir, wasm), join(out, wasm));
writeFileSync(join(out, 'engine.json'), JSON.stringify({ js: f }, null, 2));
console.log(`[stockfish] ${f} copié dans ${out}`);
