// ATS read-back for any .docx, used by /resume-machine.
// node app/tools/ats-check.mjs resume.docx [keywords.txt, one term per line]
import { readFileSync } from 'node:fs';
import { atsReport, coverage } from '../public/js/ats.js';
const [, , file, kw] = process.argv;
if (!file) { console.error('Usage: node ats-check.mjs <resume.docx> [keywords.txt]'); process.exit(2); }
const r = atsReport(new Uint8Array(readFileSync(file)));
console.log(`ATS Check: ${r.pass ? 'Pass' : 'Needs Work'} (${r.passed} of ${r.total})`);
for (const c of r.checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.detail ? `: ${c.detail}` : ''}`);
console.log('\nJobs as read:'); for (const j of r.got.jobs) console.log(`- ${j.title} | ${j.employer} | ${j.start} to ${j.end} | ${j.bullets} bullets`);
if (kw) { const c = coverage(readFileSync(kw, 'utf8').split('\n').map((t) => t.trim()).filter(Boolean).map((term) => ({ term })), r.text); console.log(`\nKeywords: ${c.found} of ${c.total}`); for (const k of c.rows) console.log(`${k.found ? 'ok  ' : 'MISS'} ${k.term}`); }
process.exitCode = r.pass ? 0 : 1;
