// Researcher -> questions -> Writer -> Editor -> Word -> ATS read-back. No page code in here.
import { atsReport, coverage, norm } from './ats.js';
import { mergeFacts, factsText, hideClients } from './facts.js';
import { makeCorpus, review, skillSupported, plainDashes, lint, lines, calmCase } from './editor.js';
import { normalizeDraft, toLines, expected, toMarkdown, toPlainText, toDocx, fitPages, estimatePages } from './resume.js';

const BATCH = 90000;
const safe = (t) => t.replace(/<(\/?)(documents|doc|facts|job|answers|keywords|voice_sample|lines)\b/gi, '<$1_$2');
const block = (tag, t) => (t ? `<${tag}>\n${safe(t)}\n</${tag}>\n` : '');

export async function research(docs, ask, say = () => {}) {
  const batches = [[]]; let size = 0;
  docs.forEach((d, i) => {
    if (size && size + d.text.length > BATCH) { batches.push([]); size = 0; }
    batches.at(-1).push(`[S${i + 1}] ${d.path}\n${safe(d.text)}`); size += d.text.length;
  });
  const parts = [];
  for (const [i, b] of batches.entries()) {
    if (batches.length > 1) say(`Reading part ${i + 1} of ${batches.length}`);
    parts.push(await ask('research', `<documents>\n${b.join('\n\n---\n\n')}\n</documents>`));
  }
  return mergeFacts(parts);
}

/** Answers can reveal a job or a fact the files never mentioned. Fold them into the fact sheet. */
export async function foldAnswers(F, answers, ask) {
  if (!answers.length) return F;
  const add = await ask('update', `${block('answers', answers.map((a) => `Q: ${a.question}\nA: ${a.answer}`).join('\n'))}${block('facts', factsText(F))}`);
  return mergeFacts([F, { ...add, person: {} }]);
}

export async function matchJob(F, target, ask) {
  const m = await ask('match', `${block('target_title', target.title)}${block('job', target.advert)}${block('facts', factsText(F))}`);
  return {
    title: target.title || String(m.target_title || ''), company: String(m.company || ''), slug: String(m.slug || ''),
    keywords: (m.keywords || []).filter((k) => k?.term).map((k) => ({ term: String(k.term), weight: k.weight === 'must' ? 'must' : 'nice', supported: !!k.supported, fact: String(k.fact || '') })).slice(0, 30),
    questions: (m.questions || []).filter((q) => q?.question).slice(0, 5),
  };
}

export async function buildResume({ F, docs, answers, match, voice, maxPages = 2, letter = false }, ask, say = () => {}) {
  const answerText = answers.map((a) => `Q: ${a.question}\nA: ${a.answer}`).join('\n');
  const corpus = makeCorpus([...docs.map((d) => d.text), factsText(F), ...answers.map((a) => a.answer)]);
  const notes = { rewritten: [], removed: [], cut: [], left: [] };

  // The person's answers can turn a missing keyword into a supported one.
  const keywords = (match?.keywords || []).map((k) => ({ ...k, supported: k.supported || (answerText && skillSupported(k.term, makeCorpus(answers.map((a) => a.answer)))) }));
  const missing = keywords.filter((k) => !k.supported).map((k) => k.term);
  const kwText = keywords.map((k) => `${k.term} | ${k.weight} | ${k.supported ? 'supported' : 'NOT supported, do not use'}`).join('\n');

  say('write');
  const draft = await ask('write', [
    match ? block('target', [match.title, match.company].filter(Boolean).join(', ')) : 'No target job was given. Write a general resume around the strongest recent experience.\n',
    block('keywords', kwText), block('voice_sample', voice), block('answers', answerText), block('facts', factsText(F)),
  ].join(''));
  const D = normalizeDraft(draft, F);

  say('edit');
  // Skills the files do not support never reach the page.
  for (const g of D.skills) g.items = g.items.filter((it) => { const ok = skillSupported(it, corpus) && !missing.some((m) => norm(m) === norm(it) && !skillSupported(m, corpus)); if (!ok) notes.removed.push(`Skill "${it}": not found in your files`); return ok; });
  D.skills = D.skills.filter((g) => g.items.length);

  const first = review(D, corpus, missing);
  const factById = new Map([...F.roles, ...F.projects].flatMap((r) => r.facts.map((f) => [f.id, f.t])));
  const payload = first.map((l) => ({ key: l.key, text: l.text, facts: (l.f || []).map((id) => factById.get(id)).filter(Boolean), problems: l.problems.map((p) => p.msg) }));
  const reply = await ask('edit', `${block('voice_sample', voice)}${block('lines', JSON.stringify(payload, null, 1))}`);
  const fixes = new Map((reply.lines || []).filter((x) => x && typeof x.t === 'string').map((x) => [x.key, plainDashes(x.t)]));
  for (const l of first) {
    if (!fixes.has(l.key)) continue;
    const t = fixes.get(l.key), after = lint(t, corpus, missing);
    // Take the Editor's version only if it is no worse than the original.
    const facts = (p) => p.filter((x) => x.kind === 'fact').length;
    if (facts(after) < facts(l.problems) || (facts(after) === facts(l.problems) && after.length <= l.problems.length)) { l.set(t); if (t && t !== l.text) notes.rewritten.push({ before: l.text, after: t }); }
  }

  // Last word goes to the code check: a line that still claims something not in the files is taken out.
  for (const l of review(D, corpus, missing)) {
    const bad = l.problems.filter((p) => p.kind === 'fact');
    if (bad.length && l.text) {
      notes.removed.push(`"${l.text}" (${bad.map((p) => p.msg).join('; ')})`);
      if (l.key === 'summary') l.set(l.text.split(/(?<=[.!?])\s+/).filter((x) => !lint(x, corpus, missing).some((p) => p.kind === 'fact')).join(' '));
      else l.set('');
    } else if (l.problems.length && l.text) notes.left.push(`"${l.text.slice(0, 90)}" (${l.problems.map((p) => p.msg).join('; ')})`);
  }
  for (const r of D.roles) r.bullets = r.bullets.filter((b) => b.t);
  D.projects = D.projects.filter((p) => p.t); D.achievements = D.achievements.filter((a) => a.t);
  if (!D.headline) D.headline = F.roles[0]?.title || '';

  const docsText = docs.map((d) => d.text).join('\n'), terms = [...keywords.map((k) => k.term), ...D.skills.flatMap((g) => g.items)].flatMap((t) => [t, t.replace(/\b[a-z]/g, (c) => c.toUpperCase())]);
  const polish = (t) => calmCase(hideClients(t, F.clients), terms, docsText);
  for (const l of lines(D)) if (l.key !== 'headline') l.set(polish(l.get()));

  notes.cut = fitPages(D, F, maxPages - 0.04, letter);
  return finish({ polish, D, F, keywords, match, notes, letter }, ask, say, voice, corpus);
}

async function finish(ctx, ask, say, voice, corpus) {
  const { D, F, keywords, letter, notes } = ctx;
  say('build');
  const L = toLines(D, F);
  const docx = await toDocx(L, { name: F.person.name || 'Resume', keywords: keywords.filter((k) => k.supported).map((k) => k.term), letter });
  const ats = atsReport(docx, expected(D, F));
  const cover = keywords.length ? coverage(keywords, ats.text) : null;
  const pages = estimatePages(L, letter);
  const resumeMd = toMarkdown(L);
  say('linkedin');
  let linkedin = '';
  try {
    const li = await ask('linkedin', `${block('voice_sample', voice)}<resume>\nRole ids: ${F.roles.map((r) => `${r.id} = ${r.title}, ${r.employer}`).join('; ')}\n\n${safe(resumeMd)}\n</resume>`);
    linkedin = ctx.polish(linkedinMd(li, D, F, corpus, notes));
  } catch (e) { if (e.code === 'auth') throw e; notes.left.push('The LinkedIn text could not be written this time. The resume is complete.'); }
  return { ...ctx, L, docx, ats, cover, pages, resumeMd, plain: toPlainText(L), linkedin };
}

function linkedinMd(li, D, F, corpus, notes) {
  const clean = (t) => plainDashes(String(t || ''));
  const ok = (t) => { const bad = lint(t, corpus).filter((p) => p.kind === 'fact'); if (bad.length) notes.removed.push(`LinkedIn: "${t.slice(0, 90)}" (${bad.map((p) => p.msg).join('; ')})`); return !bad.length; };
  const about = String(li.about || '').split(/\n+/).map(clean).filter(Boolean)
    .map((p) => p.split(/(?<=[.!?])\s+/).filter(ok).join(' ')).filter(Boolean);
  const out = [`## Headline\n${ok(clean(li.headline)) ? clean(li.headline) : D.headline}`, `## About\n${about.join('\n\n')}`, '## Experience'];
  for (const e of li.experience || []) {
    const r = F.roles.find((x) => x.id === e?.id); if (!r) continue;
    out.push(`### ${r.title} | ${r.employer}\n*${[r.location, `${r.start} to ${r.end}`].filter(Boolean).join(' | ')}*\n${(e.bullets || []).map(clean).filter((b) => b && ok(b)).map((b) => `- ${b}`).join('\n')}`);
  }
  out.push(`## Skills\n${(li.skills || []).map(clean).filter((x) => x && skillSupported(x, corpus)).slice(0, 50).join(', ')}`);
  if (F.certificates.length) out.push(`## Licenses and Certifications\n${F.certificates.map((c) => `- ${[c.title, c.issuer, c.date].filter(Boolean).join(', ')}`).join('\n')}`);
  return out.join('\n\n') + '\n';
}

export function notesMd(R, { docs, skipped, answers, today }) {
  const list = (a) => (a.length ? a.map((x) => `- ${x}`).join('\n') : '- None');
  const c = R.cover;
  return `# Notes, ${today}

Target: ${R.match ? [R.match.title, R.match.company].filter(Boolean).join(', ') : 'none given'}

## ATS check: ${R.ats.pass ? 'Pass' : 'Needs work'} (${R.ats.passed} of ${R.ats.total})
The finished Word file was opened again and read as plain text, the way an ATS does. Each employer's system differs, so no tool can promise a pass everywhere.
${R.ats.checks.map((x) => `- [${x.ok ? 'x' : ' '}] ${x.name}${x.detail ? `: ${x.detail}` : ''}`).join('\n')}

Length: about ${R.pages.toFixed(1)} pages (estimate, check in Word).
${c ? `
## Keywords: ${c.found} of ${c.total} in the resume
${c.rows.map((k) => `- [${k.found ? 'x' : ' '}] ${k.term} (${k.weight})${k.found ? '' : k.supported ? ': your files support this, consider adding it' : ': not in your files, so not claimed'}`).join('\n')}
` : ''}
## Taken out because your files do not support it
${list(R.notes.removed)}

## Cut for length
${list(R.notes.cut)}

## Style points left for you to judge
${list(R.notes.left)}

## Your answers
${list(answers.map((a) => `${a.question} ${a.answer}`))}

## Files read
${list(docs.map((d, i) => `S${i + 1}: ${d.path}${d.how === 'scan' ? ' (scan, read by OCR, check the details)' : ''}`))}

## Files not read
${list(skipped.map((d) => `${d.path}: ${d.note}`))}
`;
}
