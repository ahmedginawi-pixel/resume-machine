// ats-resume.md -> Word file and plain-text.txt, in the same folder.
// node build.mjs <kit_dir> [--out name.docx] [--paper auto|letter|a4]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { toDocx, toPlainText } from '../../../web-app/public/js/resume.js';
import { hasTerm } from '../../../web-app/public/js/ats.js';
import { readMd, lineText } from './lib/resume-md.mjs';
import { loadConfig, parseArgs } from './lib/config.mjs';

const { pos: [kit], opt } = parseArgs(process.argv.slice(2)), cfg = loadConfig(opt.config);
const paper = opt.paper || cfg.paper;
if (!kit || !['auto', 'letter', 'a4'].includes(paper)) { console.error('Usage: node build.mjs <kit_dir> [--out name.docx] [--paper auto|letter|a4]'); process.exit(2); }
const L = readMd(join(kit, 'ats-resume.md')), text = L.map(lineText).join('\n');
const kwFile = join(kit, 'keywords.json'), match = existsSync(kwFile) ? JSON.parse(readFileSync(kwFile, 'utf8')) : { keywords: [] };
const name = L.find((l) => l.k === 'name')?.t || 'Resume';
const contact = L.filter((l) => l.k === 'contact').map((l) => l.t).join(' | ');
const letter = paper === 'auto' ? /united states|\busa\b|canada/i.test(contact) : paper === 'letter';
// File properties carry only terms a reader can also see on the page.
const keywords = match.keywords.filter((k) => k.supported && hasTerm(text, k.term)).map((k) => k.term);
const safe = (s) => s.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '');
const out = join(kit, opt.out || `${safe([name, match.target_title].filter(Boolean).join(' '))}.docx`);
writeFileSync(out, await toDocx(L, { name, keywords, letter, caps: true, colors: cfg.colors }));
writeFileSync(join(kit, 'plain-text.txt'), toPlainText(L));
console.log(`Wrote ${out} (${letter ? 'US Letter' : 'A4'}) and plain-text.txt`);
