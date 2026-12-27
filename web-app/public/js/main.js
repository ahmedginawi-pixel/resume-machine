import * as Files from './files.js';
import { extract, closeOcr } from './extract.js';
import { ask } from './llm.js';
import { missingBasics, applyAnswers, factsText } from './facts.js';
import { research, foldAnswers, matchJob, buildResume, notesMd } from './pipeline.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const S = { dir: null, files: [], docs: [], skipped: [], raw: null, saved: [] };

const show = (id) => { for (const x of ['setup', 'work', 'ask', 'done']) $(x).hidden = x !== id; scrollTo(0, 0); $(id).querySelector('h2[tabindex]')?.focus(); };
const fail = (msg) => { $('error').textContent = msg; $('error').hidden = !msg; };

// ---------- folder
if (Files.canWriteFolder()) $('saveNote').textContent = 'The finished resume is saved in an "outputs" folder inside it.';
else {
  $('saveNote').textContent = 'This browser cannot save into a folder, so you will download the finished resume. Chrome or Edge on a computer can save it for you.';
  const inp = $('pickFallback'); if ('webkitdirectory' in inp && !/iPhone|iPad|Android/.test(navigator.userAgent)) inp.webkitdirectory = true; else $('pick').textContent = 'Choose your files';
}
$('pick').onclick = async () => {
  fail('');
  if (!Files.canWriteFolder()) return $('pickFallback').click();
  try {
    const dir = await window.showDirectoryPicker({ mode: 'readwrite', id: 'resume-machine' });
    $('picked').textContent = 'Looking inside...';
    setFiles(await Files.readFolder(dir), dir);
  } catch (e) { if (e.name !== 'AbortError') fail('That folder could not be opened. Try another one, or allow access when the browser asks.'); }
};
$('pickFallback').onchange = (e) => { if (e.target.files.length) setFiles(Files.fromFileList(e.target.files), null); };
function setFiles(files, dir) {
  Object.assign(S, { files, dir, raw: null });
  $('picked').textContent = files.length ? `${dir ? `"${dir.name}": ` : ''}${files.length} file${files.length > 1 ? 's' : ''} found.` : 'No files in there. Choose the folder that holds the documents.';
  $('go').disabled = !files.length;
}

// ---------- progress
const STAGES = [['read', 'Files', 'Open every document'], ['research', 'Researcher', 'Collect facts, dates, skills and certificates, each with its source'], ['match', 'Job match', 'Work out what a recruiter would search for'], ['write', 'Writer', 'Write the resume from the fact sheet'], ['edit', 'Editor', 'Check every number, name and skill against your files'], ['build', 'ATS check', 'Build the Word file, then read it back as an ATS does'], ['linkedin', 'LinkedIn', 'Write the profile text']];
function stage(now, text) {
  const at = STAGES.findIndex((s) => s[0] === now);
  $('stages').replaceChildren(...STAGES.filter((s) => s[0] !== 'match' || hasTarget()).map((s) => {
    const i = STAGES.indexOf(s);
    return el('li', { className: i < at ? 'ok' : i === at ? 'on' : '' }, el('b', { textContent: s[1] }), el('span', { id: `st-${s[0]}`, textContent: i === at && text ? text : s[2] }));
  }));
}
const target = () => ({ title: $('title').value.trim(), advert: $('advert').value.trim() });
const hasTarget = () => !!(target().title || target().advert);
const live = (task, input) => ask(task, input, (n) => { const s = document.querySelector('#stages .on span'); if (s) s.textContent = `${s.textContent.replace(/ \([\d,]+ characters\)$/, '')} (${n.toLocaleString('en')} characters)`; });

// ---------- run
$('setup').onsubmit = (e) => { e.preventDefault(); run().catch(oops); };
function oops(e) {
  console.error(e);
  if (e.code === 'auth') { fail('Your session ended. Reload the page and enter the passcode again.'); }
  else fail(e.code ? e.message : 'Something went wrong while building the resume. Your files are unchanged. Try again.');
  show('setup'); $('go').textContent = 'Try again';
}

async function run() {
  fail(''); show('work');
  const sig = Files.signature(S.files);
  if (!S.raw || $('fresh').checked) {
    const old = S.dir && (await Files.loadProfile(S.dir));
    S.saved = Array.isArray(old?.answers) ? old.answers : [];
    if (old?.version === 1 && old.signature === sig && !$('fresh').checked) {
      Object.assign(S, { raw: old.raw, docs: old.docs, skipped: old.skipped }); listFiles();
    } else {
      stage('read'); await readAll();
      if (!S.docs.length) { fail('None of those files could be read. Use PDF, .docx, text or image files.'); return show('setup'); }
      stage('research');
      S.raw = await research(S.docs, live, (t) => stage('research', t));
      await remember(sig);
    }
    $('fresh').checked = false;
  }
  S.F = structuredClone(S.raw);
  S.match = null;
  if (hasTarget()) { stage('match'); S.match = await matchJob(S.F, target(), live); }
  questions();
}
async function readAll() {
  S.docs = []; S.skipped = []; listFiles();
  for (const [i, f] of S.files.entries()) {
    stage('read', `${i + 1} of ${S.files.length}: ${f.path}`);
    const r = await extract(f.file);
    if (r.how === 'skipped') S.skipped.push({ path: f.path, note: r.note });
    else if (S.docs.some((d) => d.text === r.text)) S.skipped.push({ path: f.path, note: 'same text as another file' });
    else S.docs.push({ path: f.path, text: r.text, how: r.how });
    listFiles();
  }
  await closeOcr();
}
function listFiles() {
  $('files').replaceChildren(...S.docs.map((d) => el('li', {}, `${d.path} `, el('em', { textContent: d.how === 'scan' ? 'read from a scan' : '' }))),
    ...S.skipped.map((d) => el('li', { className: 'no' }, `${d.path} `, el('em', { textContent: `not used: ${d.note}` }))));
}
async function remember(signature = Files.signature(S.files)) {
  if (S.dir) await Files.saveProfile(S.dir, { version: 1, signature, docs: S.docs, skipped: S.skipped, raw: S.raw, answers: S.saved }).catch(() => {});
}

// ---------- questions
function questions() {
  const seen = new Set();
  S.qs = [...missingBasics(S.F), ...S.F.conflicts.filter((c) => !/^person\./.test(c.about)), ...(S.match?.questions || []), ...S.F.questions].filter((q) => !seen.has(q.question) && seen.add(q.question)).slice(0, 24);
  S.qs.push({ question: 'Anything else the resume should say?', why: 'A job, a result, an award or a tool that is not in the files.', long: true });
  const rows = S.qs.map((q, i) => {
    const id = `q${i}`, input = el(q.long ? 'textarea' : 'input', { id, maxLength: q.long ? 2000 : 600, required: !!q.required, value: S.saved.find((a) => a.question === q.question)?.answer ?? q.value ?? '' });
    const box = el('div', { className: 'q' }, el('label', { htmlFor: id, textContent: q.question }));
    if (q.why) box.append(el('p', { className: 'small', textContent: q.why }));
    const other = q.group && S.F.conflicts.find((c) => c.about === q.path); // other spellings or numbers seen in the files
    if (other) q.options = other.options;
    if (q.options?.length) box.append(el('div', { className: 'opts' }, ...q.options.map((o) => el('button', { type: 'button', className: 'quiet', textContent: o, onclick: () => { input.value = o; } }))));
    box.append(input); return box;
  });
  $('questions').replaceChildren(el('div', { className: 'contact' }, ...rows.filter((_, i) => S.qs[i].group)), ...rows.filter((_, i) => !S.qs[i].group));
  show('ask');
}
$('ask').onsubmit = (e) => {
  e.preventDefault();
  const now = S.qs.map((q, i) => ({ ...q, answer: $(`q${i}`).value.trim() }));
  S.saved = [...S.saved.filter((a) => !now.some((n) => n.question === a.question)), ...now.filter((n) => n.answer)];
  S.now = now; finish().catch(oops);
};

async function finish() {
  show('work'); stage('write'); await remember();
  const answers = applyAnswers(S.F, S.now || []);
  if (answers.length) stage('write', 'Adding your answers to the fact sheet');
  const F = await foldAnswers(S.F, answers, live);
  S.now = null;
  const sample = S.docs.filter((d) => /voice|writing[ _-]?(sample|style)/i.test(d.path)).map((d) => d.text).join('\n').slice(0, 6000);
  const size = $('size').value;
  const letter = size === 'letter' || (size === 'auto' && /\b(USA|U\.S\.|United States|US|Canada)\b/.test(F.person.location || ''));
  const R = await buildResume({ F, docs: S.docs, answers, match: S.match, voice: $('voice').value.trim() || sample, maxPages: +$('pages').value, letter }, live, stage);
  const d = new Date(), today = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const slug = (S.match ? S.match.title || S.match.slug : 'general').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/(?<=^.{45,})-[^-]*$/, '') || 'resume';
  const word = `${(F.person.name || 'Resume').replace(/[^\p{L}\p{N}]+/gu, '_')}_${slug === 'general' ? 'Resume' : (S.match.title || slug).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').slice(0, 7).map((w) => w[0].toUpperCase() + w.slice(1)).join('_')}.docx`;
  R.notes_ = notesMd(R, { docs: S.docs, skipped: S.skipped, answers, today });
  const kit = { [word]: R.docx, 'ats-resume.md': R.resumeMd, 'plain-text.md': R.plain, ...(R.linkedin ? { 'linkedin.md': R.linkedin } : {}), 'notes.md': R.notes_, 'fact-sheet.md': factsText(F, { sources: true }) + '\n' };
  let where = '';
  if (S.dir) try { where = await Files.saveKit(S.dir, `${today}-${slug}`, kit); } catch (e) { console.error(e); }
  result(R, kit, word, `${today}-${slug}`, where);
}

// ---------- result
function result(R, kit, word, base, where) {
  $('doneTitle').textContent = R.ats.pass ? 'Your resume is ready' : 'Your resume is written, but one ATS check needs attention';
  $('saved').textContent = where ? `Saved in ${S.dir.name}/${where}` : S.dir ? 'It could not be saved into the folder. Download it here.' : 'Download it here. Nothing is kept after you close this page.';
  $('dlWord').onclick = () => Files.download(new Blob([R.docx], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), word);
  $('dlZip').onclick = () => Files.download(Files.kitZip(base, kit), `${base}.zip`);
  const fact = (n, t, warn) => el('li', { className: warn ? 'warn' : '' }, el('b', { textContent: n }), t);
  $('facts').replaceChildren(fact(`${R.ats.passed} of ${R.ats.total}`, 'ATS checks passed', !R.ats.pass),
    ...(R.cover ? [fact(`${R.cover.found} of ${R.cover.total}`, 'job keywords in the resume')] : []),
    fact(R.pages.toFixed(1), 'pages, estimated'), fact(String(R.notes.removed.length), 'unsupported claims taken out'));
  const checks = (rows) => el('ul', { className: 'checks' }, ...rows.map((c) => el('li', { className: c.ok ? '' : 'no' }, c.name, ...(c.detail ? [el('small', { textContent: c.detail })] : []))));
  const views = {
    Resume: () => el('div', { className: 'paper' }, ...R.L.map((l) => el('p', { className: l.k }, ...(l.label ? [el('b', { textContent: l.label + (l.k === 'bullet' ? '. ' : ': ') })] : []), l.t))),
    'What the ATS reads': () => el('div', { className: 'split' }, el('div', {}, el('h3', { textContent: 'Record rebuilt from the Word file' }), checks(R.ats.checks)), el('div', {}, el('h3', { textContent: 'The raw text, in order' }), el('pre', { textContent: R.ats.text }))),
    ...(R.cover ? { Keywords: () => {
      const col = (t, rows, ok) => el('div', {}, el('h3', { textContent: `${t} (${rows.length})` }), checks(rows.map((k) => ({ name: k.term, ok, detail: k.weight === 'must' ? 'required' : 'nice to have' }))));
      return el('div', { className: 'kw' }, col('In the resume', R.cover.rows.filter((k) => k.found), true), col('True, but not used', R.cover.rows.filter((k) => !k.found && k.supported), false), col('Not in your files, so not claimed', R.cover.rows.filter((k) => !k.found && !k.supported), false));
    } } : {}),
    ...(R.linkedin ? { LinkedIn: () => el('pre', { className: 'doc', textContent: R.linkedin }) } : {}),
    Notes: () => el('pre', { className: 'doc', textContent: R.notes_ }),
  };
  const names = Object.keys(views);
  const open = (n) => { [...$('tabs').children].forEach((b) => { b.ariaSelected = String(b.textContent === n); b.tabIndex = b.textContent === n ? 0 : -1; }); $('panel').replaceChildren(views[n]()); };
  $('tabs').replaceChildren(...names.map((n) => { const b = el('button', { type: 'button', textContent: n, onclick: () => open(n) }); b.setAttribute('role', 'tab'); return b; }));
  $('tabs').onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; const n = names[(names.indexOf(document.activeElement.textContent) + d + names.length) % names.length]; open(n); [...$('tabs').children].find((b) => b.textContent === n).focus(); };
  open('Resume'); $('go').textContent = 'Write my resume'; show('done');
}
$('again').onclick = () => { $('title').value = ''; $('advert').value = ''; show('setup'); $('title').focus(); };
