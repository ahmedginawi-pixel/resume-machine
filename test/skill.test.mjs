// Runs the real scripts on the invented sample person, in a temporary folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), scripts = join(root, 'skills/resume-machine/scripts');
function kit(t, change = {}, config) {
  const dir = mkdtempSync(join(tmpdir(), 'resume-test-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(join(root, 'examples/sample'), dir, { recursive: true, filter: (f) => !/\.(docx|pdf)$/.test(f) });
  for (const [f, fn] of Object.entries(change)) writeFileSync(join(dir, f), fn(readFileSync(join(dir, f), 'utf8')));
  if (config) writeFileSync(join(dir, 'resume-machine.json'), JSON.stringify(config));
  const run = (s, ...a) => { const r = spawnSync(process.execPath, [join(scripts, s), '.', ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
  return { dir, build: (...a) => run('build.mjs', ...a), check: (...a) => run('check.mjs', '--facts', 'fact-sheet.md', '--no-pdf', ...a) };
}
const edit = (a, b) => (s) => { assert.ok(s.includes(a), a); return s.replace(a, b); };

test('the sample builds and passes', (t) => {
  const k = kit(t), b = k.build(); assert.equal(b.code, 0, b.out); assert.match(b.out, /US Letter/);
  assert.ok(existsSync(join(k.dir, 'Maya_Lindqvist_Business_Analyst.docx')) && existsSync(join(k.dir, 'plain-text.txt')));
  const c = k.check('--write'); assert.equal(c.code, 0, c.out); assert.match(c.out, /ATS Check: Pass/);
  k.check('--write'); assert.equal(readFileSync(join(k.dir, 'notes.md'), 'utf8').match(/## ATS readiness/g).length, 1);
});
test('false claims are caught', (t) => {
  const k = kit(t, { 'ats-resume.md': edit('- Trained 40', '- Cut stock losses by 40% for Tern Foods with SQL and Tableau, using 12 years of leverage.\n- Trained 40') }, { private_names: ['Tern Foods'], never_claim: ['PMP'], allow_years_count: false });
  k.build(); const c = k.check(); assert.equal(c.code, 1);
  for (const m of [/figure not in the fact sheet: 40%/, /private client: Tern Foods/, /claims "SQL"/, /name not in the files: Tableau/, /states a years count/, /cliche/]) assert.match(c.out, m);
});
test('a job hidden in a bullet is caught', (t) => {
  const k = kit(t, { 'ats-resume.md': edit('### Store Assistant | Corner Books\n*Hamilton, Canada | Sep 2012 to May 2015*', '- Store Assistant | Corner Books, Hamilton | Sep 2012 to May 2015') });
  k.build(); assert.match(k.check().out, /Every job has its own heading: Store Assistant/);
});
test('a stale Word file, odd section names and loose dates are caught', (t) => {
  const k = kit(t); k.build();
  writeFileSync(join(k.dir, 'ats-resume.md'), edit('## Core Skills', '## Superpowers')(edit('Jun 2015', '2015')(readFileSync(join(k.dir, 'ats-resume.md'), 'utf8'))));
  assert.match(k.check().out, /Job \d: title, employer, dates/); k.build();
  const out = k.check().out; assert.match(out, /section name is standard: Superpowers/); assert.match(out, /Job dates are/);
});
test('paper size, clear errors', (t) => {
  const k = kit(t); assert.match(k.build('--paper', 'a4').out, /A4/); assert.equal(k.build('--paper', 'x').code, 2);
  writeFileSync(join(k.dir, 'resume-machine.json'), '{oops'); assert.match(k.build().out, /not valid JSON/);
});
