// The ATS and fact gate for one resume kit. Code, not AI.
// node check.mjs <kit_dir> [--facts fact-sheet.md] [--docx file.docx] [--pdf-out dir] [--no-pdf] [--write]
// --write puts the result into notes.md as "## ATS readiness". Exit code 0 only when nothing fails.
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { unzipSync, strFromU8 } from '../../../web-app/public/vendor/fflate.mjs';
import { atsReport, readDocx, hasTerm, norm } from '../../../web-app/public/js/ats.js';
import { makeCorpus, lint, skillSupported } from '../../../web-app/public/js/editor.js';
import { estimatePages } from '../../../web-app/public/js/resume.js';
import { dateKey } from '../../../web-app/public/js/facts.js';
import { readMd, lineText, expectedFrom } from './lib/resume-md.mjs';
import { loadConfig, parseArgs } from './lib/config.mjs';
import { toPdf, pdfPages } from './lib/pdf.mjs';

const { pos: [kit], opt: flags } = parseArgs(process.argv.slice(2), ['write', 'no-pdf']), guard = loadConfig(flags.config);
const stop = (m) => { console.error(m); process.exit(2); };
if (!kit) stop('Usage: node check.mjs <kit_dir> [--facts fact-sheet.md] [--docx file.docx] [--pdf-out dir] [--no-pdf] [--write]');
const factsFile = flags.facts || join(guard.output_dir, 'profile', 'fact-sheet.md');
if (!existsSync(factsFile)) stop(`No fact sheet at ${factsFile}. Give one with --facts.`);
const found_ = readdirSync(kit).filter((f) => /^[^~].*\.docx$/i.test(f));
if (!flags.docx && found_.length !== 1) stop(`${found_.length} Word files in ${kit}. Name one with --docx.`);
const docx = flags.docx || join(kit, found_[0]);

const fails = [], warns = [], okays = [];
const check = (name, ok, detail = '') => (ok ? okays : fails).push(name + (detail ? `: ${detail}` : ''));
const L = readMd(join(kit, 'ats-resume.md'));
const bytes = new Uint8Array(readFileSync(docx));
const pageXml = (b) => strFromU8(unzipSync(b, { filter: (f) => f.name === 'word/document.xml' })['word/document.xml']);

// 1. Read the Word file back and compare it, field by field, with the Markdown.
const exp = expectedFrom(L), ats = atsReport(bytes, exp), { paras } = readDocx(bytes);
for (const c of ats.checks) check(c.name, c.ok, c.detail);

// 2. Structure a parser needs that the basic check does not look at.
const MON = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (?:19|20)\\d\\d';
const buried = paras.filter((p) => p.bullet && p.text.includes('|') && /(19|20)\d\d (to|-) /.test(p.text));
check('Every job has its own heading', !buried.length, buried.map((p) => p.text.slice(0, 60)).join('; '));
const loose = exp.jobs.filter((j) => !new RegExp(`^${MON}$`).test(j.start) || !new RegExp(`^(${MON}|Present)$`).test(j.end));
check('Job dates are "Mon YYYY to Mon YYYY"', !loose.length, loose.map((j) => j.title).join('; '));
const order = exp.jobs.map((j) => dateKey(j.end));
check('Jobs run newest first', order.every((d, i) => !i || d <= order[i - 1]));
const inSec = (re) => L.filter((l) => l.k !== 'h1' && re.test(l.section));
const edu = inSec(/^education$/i).filter((l) => !(l.label && l.t.includes(',') && /(19|20)\d\d/.test(l.t)));
check('Each degree has institution and year', !edu.length, edu.map((l) => lineText(l).slice(0, 60)).join('; '));
const place = L.filter((l) => l.k === 'contact').flatMap((l) => l.t.split('|')).some((x) => /^[A-Za-z ,.]+$/.test(x.trim()) && !/authori|linkedin/i.test(x));
check('Location in the contact line', place);
const undated = inSec(/^certifications$/i).filter((l) => !new RegExp(MON).test(l.t));
if (undated.length) warns.push(`Certificates without a month and year: ${undated.map((l) => lineText(l).slice(0, 50)).join('; ')}`);

// 3. Two more extractors must give the same words in the same order.
const words = (t) => norm(t).trim().split(' ').filter(Boolean);
const want = words(L.map(lineText).join('\n'));
function lost(got) { // words of `want` missing from the longest common sequence
  const n = want.length, m = got.length, T = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i][j] = want[i] === got[j] ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
  const out = [];
  for (let i = 0, j = 0; i < n;) { if (j < m && want[i] === got[j]) { i++; j++; } else if (j >= m || T[i + 1][j] >= T[i][j + 1]) out.push(want[i++]); else j++; }
  return out;
}
const compare = (name, text) => { const x = lost(words(text)); check(name, !x.length, x.length ? `${x.length} of ${want.length} words lost or out of order: ${x.slice(0, 12).join(' ')}` : `${want.length} words, same order`); };
if (process.platform === 'darwin') compare('macOS text extract matches', execFileSync('textutil', ['-convert', 'txt', '-stdout', docx], { encoding: 'utf8' }));
const pdf = join(flags['pdf-out'] || mkdtempSync(join(tmpdir(), 'resume-check-')), basename(docx).replace(/\.docx$/i, '.pdf'));
const maker = flags['no-pdf'] ? null : toPdf(docx, pdf), pages = maker && pdfPages(pdf);
if (maker) console.log(`PDF for a visual check, made by ${maker}: ${pdf}\n`);
if (pages) {
  compare('PDF export text matches', pages.join('\n'));
  check(`${guard.max_pages} pages or fewer`, pages.length <= guard.max_pages, `${pages.length} in ${maker}`);
} else {
  const width = /<w:pgSz[^>]*w:w="(\d+)"/.exec(pageXml(bytes))?.[1], est = estimatePages(L, width === '12240');
  check(`${guard.max_pages} pages or fewer`, est <= guard.max_pages, `about ${est.toFixed(1)}, estimated`);
  warns.push('Page count is an estimate and no PDF text was compared. For a real one, install Microsoft Word (Mac) or LibreOffice, plus Python with pymupdf or pypdf, or pdftotext.');
}
const pt = join(kit, 'plain-text.txt');
if (existsSync(pt)) compare('plain-text.txt is up to date', readFileSync(pt, 'utf8'));
else warns.push('plain-text.txt is missing');

// 4. Facts and voice. Conflicts, Gaps and Private names list things that are not for the page, so they never count as support.
const sheet = readFileSync(factsFile, 'utf8').replace(/\r/g, '').replace(/^## (Conflicts|Gaps|Private names)[\s\S]*?(?=^## |$(?![\s\S]))/gm, '');
const kwFile = join(kit, 'keywords.json'), kw = existsSync(kwFile) ? JSON.parse(readFileSync(kwFile, 'utf8')).keywords : [];
// A keyword counts as supported only when it names the fact behind it.
for (const k of kw) if (k.supported && !k.fact) { k.supported = false; warns.push(`Keyword "${k.term}" is marked supported but names no fact, so it was treated as unsupported`); }
const corpus = makeCorpus([sheet, ...kw.filter((k) => k.supported).map((k) => k.term)]);
// "Request for Proposal (RFP)" is a spelling-out, not a new claim, when the facts have the acronym.
const LONG = /((?:[A-Z][\w-]*|for|of|and|to|the)(?: (?:[A-Z][\w-]*|for|of|and|to|the))+) \(([A-Z][A-Za-z]{1,6}?)s?\)/g;
const caps = (t) => t.split(/[ -]/).filter((w) => /^[A-Z]/.test(w));
const spells = (long, ac) => [long.split(/[ -]/).map((w) => w[0]).join(''), caps(long).map((w) => w[0]).join(''), caps(long).map((w) => (/^[A-Z]{2,}$/.test(w) ? w : w[0])).join('')].some((i) => i.toUpperCase().endsWith(ac.toUpperCase()));
const known = (ac) => [ac, `${ac}s`].some((x) => corpus.words.has(x.toLowerCase()));
const forLint = (l) => l.t.replace(/^\d+\. /, '').replace(LONG, (m, long, ac) => (known(ac) && spells(long, ac) ? ac : m));
const banned = [...guard.never_claim, ...kw.filter((k) => !k.supported).map((k) => k.term)];
const facts = [], style = [];
const squash = (t) => t.toLowerCase().replace(/percent/g, '%').replace(/[\s,]/g, '');
function lintLines(where, list) {
  let verbs = [];
  for (const l of list) {
    const t = lineText(l), say = (arr, msg) => arr.push(`${where}, "${t.slice(0, 60)}": ${msg}`);
    for (const p of lint(forLint(l), corpus)) { if (p.kind === 'fact') say(facts, p.msg); else if (!/certif/i.test(l.section)) say(style, p.msg); }
    // 47 may be in the sheet as an ID. A percentage or an amount of money must be there as one.
    for (const m of t.match(/\d[\d,.]*\s?(?:%|percent)|(?:\$|\b(?:AED|USD|EUR|SAR)\s?)\d[\d,.]*\d?/gi) || []) if (!squash(sheet).includes(squash(m))) say(facts, `figure not in the fact sheet: ${m}`);
    for (const b of banned) if (hasTerm(t, b)) say(facts, `claims "${b}", which the facts do not support`);
    for (const n of guard.private_names) if (hasTerm(t, n)) say(facts, `names a private client: ${n}`);
    if (!guard.allow_years_count && /\b\d+\+?\s+years\b/i.test(t)) say(facts, 'states a years count');
    if (l.k !== 'bullet') { verbs = []; continue; }
    verbs.push(t.split(' ')[0].toLowerCase());
    if (verbs.length > 2 && new Set(verbs.slice(-3)).size === 1) say(style, `third bullet in a row starting "${verbs.at(-1)}"`);
  }
}
lintLines('Resume', L.filter((l) => !['contact', 'h1'].includes(l.k)));
for (const it of exp.skills) if (!skillSupported(it, corpus)) facts.push(`Skill "${it}": not in the fact sheet`);
const liPath = join(kit, 'linkedin.md');
if (existsSync(liPath)) {
  const li = readMd(liPath);
  lintLines('LinkedIn', li.filter((l) => !['name', 'h1'].includes(l.k)));
  const head = li.find((l) => /^headline$/i.test(l.section) && l.k !== 'h1')?.t || '';
  const about = li.filter((l) => /^about$/i.test(l.section) && l.k !== 'h1').map((l) => l.t).join('\n\n');
  check('LinkedIn headline within 220 characters', head && head.length <= 220, `${head.length}`);
  check('LinkedIn About within 2,600 characters', about && about.length <= 2600, `${about.length}`);
} else warns.push('linkedin.md is missing');
check('No claim without a source', !facts.length, facts.length ? `${facts.length} to fix or confirm` : '');
check('No machine-written phrasing', !style.length, style.length ? `${style.length} to fix` : '');

// 5. Keywords, and where each one sits.
const zone = (re, k) => L.filter((l) => l.k !== 'h1' && re.test(l.section) && (!k || l.k === k)).map(lineText).join('\n');
const zones = { summary: zone(/summary|profile/i), skills: zone(/skills|competencies/i), experience: zone(/experience|career|projects/i, 'bullet') };
const rows = kw.map((k) => ({ ...k, found: hasTerm(ats.text, k.term), at: Object.keys(zones).filter((z) => hasTerm(zones[z], k.term)) }));
const found = rows.filter((k) => k.found && k.supported).length, reach = rows.filter((k) => k.supported).length;
if (rows.length) {
  const miss = rows.filter((k) => k.supported && !k.found && k.weight === 'must');
  check('Every supported must-have keyword is on the page', !miss.length, miss.map((k) => k.term).join(', '));
  const thin = rows.filter((k) => k.supported && k.weight === 'must' && k.found && !k.at.includes('experience'));
  if (thin.length) warns.push(`Must-have keywords listed but not shown in any job or project bullet: ${thin.map((k) => k.term).join(', ')}`);
} else warns.push('No keywords.json: job match not checked');

const pass = !fails.length;
const mark = (k) => `- [${k.found ? 'x' : ' '}] ${k.term} (${k.weight}): ${k.supported ? (k.found ? `in ${k.at.join(', ') || 'headline or other section'}` : 'facts support it, not on the page') : k.found ? 'ON THE PAGE WITHOUT SUPPORT' : 'not in the facts, so not claimed'}`;
const list = (h, a) => (a.length ? `\n### ${h}\n${a.map((x) => `- ${x}`).join('\n')}\n` : '');
const report = `## ATS readiness (${new Date().toLocaleDateString('en-CA')})
**ATS Check: ${pass ? 'Pass' : 'Needs Work'}** (${okays.length} of ${okays.length + fails.length} checks)
${rows.length ? `Keywords: ${found} of the ${reach} the facts support, out of ${rows.length} the job asks for.\n` : ''}Each employer's system differs, so no check can promise a pass everywhere.
${list('To fix', fails)}${list('Claims to fix or confirm', facts)}${list('Phrasing to fix', style)}${list('Worth a look', warns)}${rows.length ? `\n### Keywords\n${rows.map(mark).join('\n')}\n` : ''}`;
console.log(report);
console.log('Jobs as read:'); for (const j of ats.got.jobs) console.log(`- ${j.title} | ${j.employer} | ${j.start} to ${j.end} | ${j.bullets} bullets`);
if (flags.write) {
  const p = join(kit, 'notes.md');
  const old = existsSync(p) ? readFileSync(p, 'utf8').replace(/\n*^## ATS readiness[\s\S]*?(?=^## |$(?![\s\S]))/gm, '\n\n').trimEnd() : '# Notes';
  writeFileSync(p, `${old}\n\n${report}`);
  console.log(`\nWritten to ${p}`);
}
process.exitCode = pass ? 0 : 1;
