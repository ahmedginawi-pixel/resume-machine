// Prints the text of a Word file, headers and footers included. node read-docx.mjs <file.docx>
import { readFileSync } from 'node:fs';
import { readDocx } from '../../../web-app/public/js/ats.js';
if (!process.argv[2]) { console.error('Usage: node read-docx.mjs <file.docx>'); process.exit(2); }
const d = readDocx(new Uint8Array(readFileSync(process.argv[2])));
console.log([d.layout.headerFooterText, ...d.paras.map((p) => (p.bullet ? '- ' : '') + p.text)].filter(Boolean).join('\n'));
