// Tests unitaires de la logique d'échecs (sans navigateur) : regroupe tests/*.test.ts avec esbuild
// (fourni par le builder Angular), puis les lance avec le testeur intégré de Node.
import { build } from 'esbuild';
import { readdirSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const files = readdirSync('tests').filter((f) => f.endsWith('.test.ts'));
// Sortie dans le projet : les imports de paquets (chess.js, @angular/core…) se résolvent depuis node_modules.
const out = '.test-build';
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
try {
  await build({
    entryPoints: files.map((f) => join('tests', f)),
    outdir: out,
    bundle: true,
    platform: 'node',
    format: 'esm',
    outExtension: { '.js': '.mjs' },
    target: 'node20',
    logLevel: 'warning',
    tsconfig: 'tsconfig.json',
    // Les paquets npm restent importés depuis node_modules.
    packages: 'external',
  });
  const res = spawnSync(process.execPath, ['--test', ...files.map((f) => join(out, f.replace(/\.ts$/, '.mjs')))], {
    stdio: 'inherit',
  });
  process.exitCode = res.status ?? 1;
} finally {
  rmSync(out, { recursive: true, force: true });
}
