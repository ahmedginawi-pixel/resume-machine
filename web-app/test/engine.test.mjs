import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeFacts, missingBasics, applyAnswers } from '../public/js/facts.js';
import { lint, makeCorpus, skillSupported, plainDashes } from '../public/js/editor.js';
import { buildResume, foldAnswers, notesMd } from '../public/js/pipeline.js';
import { hasTerm, readDocx } from '../public/js/ats.js';
import { parseJson } from '../public/js/llm.js';
import worker from '../src/worker.js';

const raw = {
  person: { name: 'Sara Osman', email: 'sara@example.com', phone: '+1 416 555 0100', location: 'Toronto, Canada', linkedin: 'https://www.linkedin.com/in/saraosman/' },
  roles: [
    { title: 'Clerk', employer: 'Old Co', location: 'Ottawa', start: 'Jan 2010', end: 'Dec 2012', facts: [{ t: 'Kept the stock ledger', s: [1] }] },
    { title: 'Business Analyst', employer: 'Maple Foods & Sons', location: 'Toronto', start: 'Mar 2015', end: 'Present', facts: [{ t: 'Mapped 12 order processes in Visio', s: [1] }, { t: 'Wrote requirements for a new ERP', s: [1] }] }],
  education: [{ degree: 'BSc Statistics', institution: 'Example University', date: '2009', s: [2] }],
  certificates: [{ title: 'Excel Basics for Data Analysis', issuer: 'IBM', date: 'Jul 2026', s: [3] }],
  skills: [{ name: 'Process mapping', evidence: 'role' }], conflicts: [], questions: [],
};
const docs = [{ path: 'cv.docx', text: 'Sara Osman. Mapped 12 order processes in Visio. Wrote requirements for a new ERP. Process mapping, requirements, Excel.', how: 'text' }];
const lying = {
  write: { headline: 'Business Analyst', summary: 'Business analyst in food distribution. Holds a PMP from Harvard. Writes requirements and maps processes.', skills: [{ label: 'Analysis', items: ['Process mapping', 'Requirements', 'SQL', 'Visio'] }],
    roles: [{ id: 'r1', bullets: [{ t: 'Mapped 12 order processes in Visio \u2014 so the ERP team had one picture', f: ['r1.1'] }, { t: 'Cut costs by 40% across the supply chain', f: ['r1.2'] }, { t: 'Built dashboards in Tableau for the board', f: [] }] }, { id: 'r99', bullets: [{ t: 'CEO of Google' }] }], certs: [{ label: 'Data', ids: ['c1', 'c77'] }], education: [{ id: 'e1', note: 'First class with 99 percent' }] },
  edit: { lines: [] }, linkedin: { headline: 'Business Analyst', about: 'I map processes.\n\nI ran a team of 500 people. Want to talk?', experience: [{ id: 'r1', bullets: ['Mapped 12 order processes'] }], skills: ['Visio', 'SQL'] },
};
const run = (F = mergeFacts([raw]), extra = {}) => buildResume({ F, docs, answers: [], match: { title: 'Business Analyst', keywords: [{ term: 'SQL', weight: 'must', supported: false }, { term: 'process maps', weight: 'must', supported: true }] }, ...extra }, async (t) => structuredClone(lying[t]));

test('invented numbers, tools, employers and credentials never reach the resume', async () => {
  const R = await run();
  for (const bad of ['99', '40', 'Tableau', 'SQL', 'Harvard', 'PMP', 'Google', '\u2014']) assert.ok(!R.ats.text.includes(bad), bad + ' got through');
  assert.ok(!R.linkedin.includes('500') && !R.linkedin.includes('SQL'));
  assert.match(R.ats.text, /Mapped 12 order processes in Visio/);
  assert.ok(R.notes.removed.length >= 4);
  assert.match(notesMd(R, { docs, skipped: [], answers: [], today: '2026-01-01' }), /Taken out/);
});
test('the Word file reads back exactly, newest job first', async () => {
  const R = await run();
  assert.deepEqual(R.ats.checks.filter((c) => !c.ok), []);
  assert.deepEqual(R.ats.got.jobs.map((j) => [j.title, j.employer, j.start, j.end]), [['Business Analyst', 'Maple Foods & Sons', 'Mar 2015', 'Present'], ['Clerk', 'Old Co', 'Jan 2010', 'Dec 2012']]);
});
test('a long resume is cut to two pages', async () => {
  const big = structuredClone(raw); big.roles = Array.from({ length: 6 }, (_, i) => ({ ...raw.roles[0], employer: `Co ${i}`, start: `Jan ${2000 + i}`, end: `Dec ${2000 + i}`, facts: [] }));
  big.certificates = Array.from({ length: 30 }, (_, i) => ({ title: `Course number ${i} on order processes and stock ledgers`, issuer: 'IBM', date: 'Jul 2026' }));
  const F = mergeFacts([big]); const bullets = Array.from({ length: 12 }, () => ({ t: 'Kept the stock ledger and wrote the requirements for a new ERP while the order processes were mapped in Visio for the team', f: [] }));
  const R = await buildResume({ F, docs, answers: [], match: null }, async (t) => (t === 'write' ? { ...lying.write, certs: [{ label: 'All', ids: F.certificates.map((c) => c.id) }], roles: F.roles.map((r) => ({ id: r.id, bullets: structuredClone(bullets) })) } : lying[t]));
  assert.ok(R.pages <= 2, String(R.pages)); assert.ok(R.notes.cut.some((c) => c.startsWith('Certificate:')));
});
test('missing basics are asked for, and answers land in the right field', () => {
  const r = structuredClone(raw); r.person.phone = ''; r.roles[0].end = '';
  const F = mergeFacts([r]), q = missingBasics(F);
  assert.deepEqual(q.filter((x) => !x.group || !x.value).map((x) => x.path), ['person.phone', 'person.work_authorization', F.roles.find((x) => x.employer === 'Old Co').id + '.end']);
  applyAnswers(F, [{ ...q.find((x) => x.path === 'person.phone'), answer: '+1 555 000 1111' }, { ...q.at(-1), answer: 'Dec 2012' }, { about: 'role.title', of: 'Maple Foods', options: ['Business Analyst', 'Senior Business Analyst'], question: 'Title?', answer: 'Senior Business Analyst' }]);
  assert.equal(F.person.phone, '+1 555 000 1111');
  assert.equal(F.roles.find((x) => x.employer === 'Old Co').end, 'Dec 2012');
  assert.equal(F.roles.find((x) => x.employer.startsWith('Maple')).title, 'Senior Business Analyst');
});
test('an answer that reveals a new job adds it to the resume', async () => {
  const F = await foldAnswers(mergeFacts([raw]), [{ question: 'Title at Northwind Telecom 1998 to 2003?', answer: 'Director' }], async () => ({ roles: [{ title: 'Director', employer: 'Northwind Telecom', start: 'May 1998', end: 'Jun 2003', facts: [] }, { title: 'Clerk', employer: 'Old Co', start: 'Jan 2010', end: 'Dec 2012', facts: [{ t: 'Ran the store', s: [] }] }] }));
  assert.deepEqual(F.roles.map((r) => r.employer), ['Maple Foods & Sons', 'Old Co', 'Northwind Telecom']);
  assert.deepEqual(F.roles[1].facts.map((f) => [f.id, f.t]), [['r2.1', 'Kept the stock ledger'], ['r2.2', 'Ran the store']]);
});
test('client names are hidden and ordinary terms lose their capitals', async () => {
  const r = structuredClone(raw); r.clients = [{ name: 'River Mills', say: 'a flour producer' }, { name: 'Old Co', say: 'x' }];
  const F = mergeFacts([r]); assert.equal(F.clients.length, 1);
  const d = [{ ...docs[0], text: docs[0].text + ' Did process mapping for River Mills.' }];
  const R = await buildResume({ F, docs: d, answers: [], match: null }, async (k) => (k === 'write' ? { ...lying.write, roles: [{ id: 'r1', bullets: [{ t: 'Carried out Process Mapping for the River Mills in Visio', f: [] }] }] } : lying[k]));
  assert.match(R.ats.text, /Carried out process mapping for a flour producer in Visio/);
});
test('text checks', () => {
  const c = makeCorpus(['Managed 1,200 users. IT Infrastructure Library. negotiated contracts']);
  assert.equal(lint('Managed 1200 users', c).length, 0);
  assert.ok(lint('Leveraged robust tools', c).length >= 2);
  assert.ok(skillSupported('Contract negotiation', c)); assert.ok(!skillSupported('Salesforce', c));
  assert.equal(plainDashes('2010\u20132012 work \u2014 more'), '2010 to 2012 work, more');
  assert.ok(hasTerm('Wrote a Business Requirements Document (BRD)', 'business requirements documents')); assert.ok(!hasTerm('JavaScript', 'Java'));
  assert.deepEqual(parseJson('```json\n{"a":[1,],}\n```'), { a: [1] });
  assert.throws(() => readDocx(new Uint8Array([1, 2, 3])));
});
test('worker: passcode, session, task list, quota message', async () => {
  const env = { PASSCODE: 'correct horse', ASSETS: { fetch: async () => new Response('page') }, AI: { run: async () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); } } };
  const post = (p, b, h = {}) => worker.fetch(new Request('https://x.test' + p, { method: 'POST', body: JSON.stringify(b), headers: h }), env);
  assert.equal((await post('/api/login', { passcode: 'wrong' })).status, 401);
  assert.equal((await post('/api/ai', { task: 'write', input: 'x' })).status, 401);
  const ok = await post('/api/login', { passcode: 'correct horse' }), set = ok.headers.get('Set-Cookie');
  assert.match(set, /HttpOnly; SameSite=Strict; Secure/);
  const Cookie = set.split(';')[0];
  assert.equal((await post('/api/ai', { task: 'constructor', input: 'x' }, { Cookie })).status, 400);
  const q = await post('/api/ai', { task: 'write', input: 'x' }, { Cookie }); assert.equal(q.status, 429); assert.equal((await q.json()).code, 'quota');
  assert.equal((await worker.fetch(new Request('https://x.test/js/main.js'), env)).status, 302);
  const old = Cookie.replace(/=(\d+)/, '=1000'); assert.equal((await post('/api/ai', { task: 'write', input: 'x' }, { Cookie: old })).status, 401);
  assert.equal((await worker.fetch(new Request('https://x.test/'), { ...env, PASSCODE: 'short' })).status, 503);
});
