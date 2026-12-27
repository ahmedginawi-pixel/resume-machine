// Turns each file into text, inside the browser. Original files never leave the device.
import { readDocx } from './ats.js';

const base = new URL('../vendor/', import.meta.url).href;
const MAX_CHARS = 40000, OCR_PAGES = 5;
let pdfjs, ocr;

async function getOcr() {
  ocr ||= (async () => {
    const T = (await import('../vendor/tesseract/tesseract.esm.min.js')).default;
    return T.createWorker('eng', 1, { workerPath: base + 'tesseract/worker.min.js', corePath: base + 'tesseract', langPath: base + 'tesseract', workerBlobURL: false });
  })();
  return ocr;
}
export async function closeOcr() { if (ocr) { const w = await ocr.catch(() => null); ocr = null; await w?.terminate(); } }
const readImage = async (img) => (await (await getOcr()).recognize(img)).data.text;

async function readPdf(file) {
  if (!pdfjs) { pdfjs = await import('../vendor/pdfjs/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdfjs/pdf.worker.min.mjs'; }
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), cMapUrl: base + 'pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: base + 'pdfjs/standard_fonts/', wasmUrl: base + 'pdfjs/wasm/', iccUrl: base + 'pdfjs/iccs/', isEvalSupported: false });
  const doc = await task.promise;
  let text = '', scanned = 0;
  try {
    for (let i = 1; i <= Math.min(doc.numPages, 60) && text.length < MAX_CHARS; i++) {
      const page = await doc.getPage(i);
      let t = (await page.getTextContent()).items.map((x) => x.str + (x.hasEOL ? '\n' : '')).join('');
      if (t.replace(/\s/g, '').length < 40 && scanned < OCR_PAGES) {
        const v = page.getViewport({ scale: 1 }), scale = Math.min(3, 2200 / Math.max(v.width, v.height));
        const vp = page.getViewport({ scale }), c = document.createElement('canvas');
        c.width = vp.width; c.height = vp.height;
        await page.render({ canvas: c, viewport: vp }).promise;
        t = await readImage(c); scanned++; c.width = 0;
      }
      text += t + '\n';
    }
  } finally { await task.destroy(); }
  return { text, how: scanned ? 'scan' : 'text' };
}

/** {text, how: 'text'|'scan'|'skipped', note} */
export async function extract(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  try {
    if (file.size > 40e6) return { text: '', how: 'skipped', note: 'over 40 MB' };
    let r;
    if (ext === 'pdf') r = await readPdf(file);
    else if (ext === 'docx') { const d = readDocx(new Uint8Array(await file.arrayBuffer())); r = { text: [d.layout.headerFooterText, ...d.paras.map((p) => p.text)].filter(Boolean).join('\n'), how: 'text' }; }
    else if (['txt', 'md', 'csv', 'tsv'].includes(ext)) r = { text: await file.text(), how: 'text' };
    else if (['png', 'jpg', 'jpeg', 'webp', 'bmp'].includes(ext)) r = { text: await readImage(file), how: 'scan' };
    else return { text: '', how: 'skipped', note: ext === 'doc' ? 'old Word format, save it as .docx or PDF' : `.${ext} is not supported` };
    r.text = r.text.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, MAX_CHARS);
    if (r.text.replace(/\s/g, '').length < 15) return { text: '', how: 'skipped', note: 'no readable text found' };
    return r;
  } catch (e) { return { text: '', how: 'skipped', note: /password/i.test(e?.name + e?.message) ? 'password protected' : 'could not be opened' }; }
}
