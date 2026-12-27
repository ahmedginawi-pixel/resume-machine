// The fact sheet: merge, number, and turn into text for the Writer and the check corpus.
import { norm } from './ats.js';

const arr = (x) => (Array.isArray(x) ? x : []);
const str = (x) => (typeof x === 'string' ? x.trim() : typeof x === 'number' ? String(x) : '');
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function dateKey(d) {
  if (/present|current|now/i.test(d)) return 999999;
  const y = /(19|20)\d\d/.exec(d)?.[0]; if (!y) return 0;
  return +y * 100 + 1 + MONTHS.findIndex((m) => new RegExp(`\\b${m}`, 'i').test(d));
}
const dedupe = (list, key) => { const seen = new Map(); for (const x of list) { const k = key(x); if (!seen.has(k)) seen.set(k, x); } return [...seen.values()]; };

const rx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const hideClients = (t, clients) => clients.reduce((v, c) => v.replace(new RegExp(`(?:\\b(?:the|a|an)\\s+)?${rx(c.name)}(?![A-Za-z])`, 'gi'), c.say), t);

/** Merge one or more Researcher replies into a clean, numbered fact sheet. */
export function mergeFacts(parts) {
  const F = { person: {}, roles: [], projects: [], education: [], certificates: [], achievements: [], skills: [], languages: [], clients: [], conflicts: [], questions: [] };
  const facts = (l) => arr(l).map((f) => ({ t: str(f?.t ?? f), s: arr(f?.s) })).filter((f) => f.t);
  for (const p of parts) {
    for (const k of ['name', 'email', 'phone', 'location', 'linkedin', 'website', 'work_authorization']) {
      const v = str(p?.person?.[k]);
      if (v && !F.person[k]) F.person[k] = v;
      else if (v && parts.length > 1 && norm(v) !== norm(F.person[k]) && ['name', 'email', 'phone', 'location'].includes(k))
        F.conflicts.push({ about: `person.${k}`, of: '', question: `Your files show more than one ${k}. Which one should the resume use?`, options: [F.person[k], v] });
    }
    for (const r of arr(p?.roles)) {
      const role = { title: str(r.title), employer: str(r.employer), location: str(r.location), start: str(r.start), end: str(r.end), kind: str(r.kind), facts: facts(r.facts) };
      if (!role.title && !role.employer) continue;
      const old = F.roles.find((o) => norm(o.employer) === norm(role.employer) && (o.start === role.start || norm(o.title) === norm(role.title)));
      if (old) old.facts = dedupe([...old.facts, ...role.facts], (f) => norm(f.t)); else F.roles.push(role);
    }
    for (const x of arr(p?.projects)) if (str(x.name)) F.projects.push({ name: str(x.name), year: str(x.year), facts: facts(x.facts) });
    for (const x of arr(p?.education)) if (str(x.degree)) F.education.push({ degree: str(x.degree), institution: str(x.institution), location: str(x.location), date: str(x.date), detail: str(x.detail), s: arr(x.s) });
    for (const x of arr(p?.certificates)) if (str(x.title)) F.certificates.push({ title: str(x.title), issuer: str(x.issuer), date: str(x.date), credential: str(x.credential), s: arr(x.s) });
    for (const x of arr(p?.clients)) if (str(x.name).length > 3) F.clients.push({ name: str(x.name), say: str(x.say) || 'a client' });
    F.achievements.push(...facts(p?.achievements));
    for (const x of arr(p?.skills)) if (str(x.name)) F.skills.push({ name: str(x.name), evidence: str(x.evidence), s: arr(x.s) });
    for (const x of arr(p?.languages)) if (str(x.name)) F.languages.push({ name: str(x.name), level: str(x.level) });
    for (const x of arr(p?.conflicts)) if (str(x.question)) F.conflicts.push({ about: str(x.about), of: str(x.of), question: str(x.question), options: arr(x.options).map(str).filter(Boolean) });
    for (const x of arr(p?.questions)) if (str(x.question)) F.questions.push({ topic: str(x.topic), question: str(x.question), why: str(x.why) });
  }
  F.projects = dedupe(F.projects, (x) => norm(x.name));
  F.education = dedupe(F.education, (x) => norm(x.degree + x.institution));
  F.certificates = dedupe(F.certificates, (x) => norm(x.title));
  F.skills = dedupe(F.skills, (x) => norm(x.name));
  F.languages = dedupe(F.languages, (x) => norm(x.name));
  F.achievements = dedupe(F.achievements, (x) => norm(x.t));
  // Consulting clients stay private: their names are replaced before the Writer sees the facts.
  F.clients = dedupe(F.clients, (x) => norm(x.name)).filter((c) => !F.roles.some((r) => norm(r.employer).includes(norm(c.name))));
  for (const x of [...F.roles, ...F.projects]) x.facts.forEach((f) => { f.t = hideClients(f.t, F.clients); });
  for (const p of F.projects) p.name = hideClients(p.name, F.clients);
  F.roles.sort((a, b) => dateKey(b.end) - dateKey(a.end) || dateKey(b.start) - dateKey(a.start));
  F.education.sort((a, b) => dateKey(b.date) - dateKey(a.date));
  number(F);
  return F;
}

function number(F) {
  const tag = (list, c) => list.forEach((x, i) => { x.id = c + (i + 1); arr(x.facts).forEach((f, n) => { f.id = `${x.id}.${n + 1}`; }); });
  tag(F.roles, 'r'); tag(F.projects, 'p'); tag(F.education, 'e'); tag(F.certificates, 'c'); tag(F.achievements, 'a');
}

/** Required things no document gave us. Each has a path so the answer lands in the right field. */
export function missingBasics(F) {
  const q = [];
  const need = (path, question, why) => q.push({ path, question, why });
  // Contact details are always shown for a check: old resumes often carry an old number or city.
  const contact = [['name', 'Name'], ['email', 'Email'], ['phone', 'Phone, with country code'], ['location', 'City and country'], ['linkedin', 'LinkedIn address'], ['work_authorization', 'Right to work, if you want it shown']];
  for (const [k, label] of contact) q.push({ path: `person.${k}`, group: 'contact', question: label, value: F.person[k] || '', required: k === 'name' || k === 'email' });
  for (const r of F.roles) {
    const who = [r.title, r.employer].filter(Boolean).join(', ');
    if (!r.title) need(`${r.id}.title`, `What was your job title at ${r.employer}?`, 'ATS systems match on job titles.');
    if (!r.employer) need(`${r.id}.employer`, `Who was the employer for "${r.title}"? Write "Self-employed" if that fits.`, 'A job with no employer is often read wrongly.');
    if (!r.start) need(`${r.id}.start`, `When did you start as ${who}? For example "Mar 2019".`, 'ATS systems work out experience from dates.');
    if (!r.end) need(`${r.id}.end`, `When did you finish as ${who}? Write "Present" if it is current.`, 'ATS systems work out experience from dates.');
  }
  if (!F.education.length) q.push({ topic: 'Education', question: 'What is your highest qualification, from where, and in which year?', why: 'No degree or academic record was found.' });
  return q;
}

/** Put direct answers into the field they settle; everything also reaches the Writer as an answer. */
export function applyAnswers(F, answers) {
  const free = [];
  for (const a of answers) {
    const v = str(a.answer);
    if (a.group === 'contact') { F.person[a.path.slice(7)] = v; continue; } // cleared means leave it off
    if (!v) continue;
    free.push({ question: a.question, answer: v });
    const direct = /^(person|r\d+)\.(\w+)$/.exec(a.path || '');
    if (direct) { const t = direct[1] === 'person' ? F.person : F.roles.find((r) => r.id === direct[1]); if (t) t[direct[2]] = v; continue; }
    const m = /^(person|role|education)\.(\w+)$/.exec(a.about || ''); if (!m) continue;
    const [, kind, field] = m;
    if (kind === 'person') continue; // settled in the contact block
    // Find the one entry the conflict is about: same employer or institution, holding one of the competing values.
    const list = kind === 'role' ? F.roles : F.education, name = kind === 'role' ? 'employer' : 'institution';
    const near = list.filter((x) => a.of && (norm(x[name]).includes(norm(a.of)) || norm(a.of).includes(norm(x[name]))));
    const hit = near.filter((x) => (a.options || []).some((o) => norm(o) === norm(x[field])));
    const one = hit.length === 1 ? hit[0] : near.length === 1 ? near[0] : null;
    // A sentence is an explanation, not a value to print.
    if (one && v.length <= 90 && (!/start|end|date/.test(field) || /(19|20)\d\d|present/i.test(v))) one[field] = v;
  }
  return free;
}

export function factsText(F, { sources = false } = {}) {
  const src = (s) => (sources && s?.length ? ` [${s.map((n) => 'S' + n).join(', ')}]` : '');
  const L = ['# Person', ...Object.entries(F.person).map(([k, v]) => `${k}: ${v}`), '', '# Roles'];
  for (const r of F.roles) { L.push(`${r.id}: ${r.title} | ${r.employer} | ${r.location} | ${r.start} to ${r.end}${r.kind && r.kind !== 'employment' ? ` (${r.kind})` : ''}`); r.facts.forEach((f) => L.push(`  ${f.id}: ${f.t}${src(f.s)}`)); }
  if (F.projects.length) { L.push('', '# Projects'); for (const p of F.projects) { L.push(`${p.id}: ${p.name}${p.year ? `, ${p.year}` : ''}`); p.facts.forEach((f) => L.push(`  ${f.id}: ${f.t}${src(f.s)}`)); } }
  L.push('', '# Education', ...F.education.map((e) => `${e.id}: ${[e.degree, e.institution, e.location, e.date, e.detail].filter(Boolean).join(' | ')}${src(e.s)}`));
  L.push('', '# Certificates', ...F.certificates.map((c) => `${c.id}: ${[c.title, c.issuer, c.date].filter(Boolean).join(' | ')}${src(c.s)}`));
  if (F.achievements.length) L.push('', '# Achievements', ...F.achievements.map((a) => `${a.id}: ${a.t}${src(a.s)}`));
  L.push('', '# Skills', ...F.skills.map((s) => `${s.name} (${s.evidence || 'stated'})${src(s.s)}`));
  if (F.languages.length) L.push('', '# Languages', ...F.languages.map((l) => [l.name, l.level].filter(Boolean).join(', ')));
  return L.join('\n');
}
