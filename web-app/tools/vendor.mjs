// Copies the browser libraries into public/vendor so the app loads nothing from other sites.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
const nm = 'node_modules/', out = 'public/vendor/';
rmSync(out, { recursive: true, force: true });
mkdirSync(out + 'tesseract', { recursive: true });
for (const [name, entry] of [['docx', 'docx'], ['fflate', 'fflate']])
  await build({ entryPoints: [entry], bundle: true, format: 'esm', minify: true, platform: 'browser', outfile: `${out}${name}.mjs`, logLevel: 'warning' });
cpSync(nm + 'pdfjs-dist/legacy/build/pdf.min.mjs', out + 'pdfjs/pdf.min.mjs');
cpSync(nm + 'pdfjs-dist/legacy/build/pdf.worker.min.mjs', out + 'pdfjs/pdf.worker.min.mjs');
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) cpSync(nm + 'pdfjs-dist/' + d, out + 'pdfjs/' + d, { recursive: true });
cpSync(nm + 'tesseract.js/dist/tesseract.esm.min.js', out + 'tesseract/tesseract.esm.min.js');
cpSync(nm + 'tesseract.js/dist/worker.min.js', out + 'tesseract/worker.min.js');
for (const v of ['', '-simd', '-relaxedsimd']) cpSync(`${nm}tesseract.js-core/tesseract-core${v}-lstm.wasm.js`, `${out}tesseract/tesseract-core${v}-lstm.wasm.js`);
cpSync(nm + '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', out + 'tesseract/eng.traineddata.gz');
console.log('vendor ready');
