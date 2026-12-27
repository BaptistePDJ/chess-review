// Copie le moteur d'exécution des réseaux de neurones (onnxruntime-web, WASM) dans src/assets/ort :
// il sert à reconnaître un échiquier sur une photo, sur le téléphone, et n'est chargé qu'au premier scan.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const from = 'node_modules/onnxruntime-web/dist';
const out = 'src/assets/ort';
mkdirSync(out, { recursive: true });
for (const f of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  if (!existsSync(join(from, f))) throw new Error(`[scan] ${f} introuvable dans ${from}`);
  copyFileSync(join(from, f), join(out, f));
}
console.log(`[scan] onnxruntime-web copié dans ${out}`);
