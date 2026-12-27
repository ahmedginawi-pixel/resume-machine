// ats-resume.md -> the same ordered line list the web app uses, so both share one Word builder.
// Markdown it understands: # Name, headline and contact lines, ## Section, ### Title | Employer,
// *Location | Mon YYYY to Mon YYYY*, - bullet, **Label:** text, plain paragraph.
import { readFileSync } from 'node:fs';

const plain = (t) => t.replace(/\*\*/g, '').trim();

export function readMd(path) {
  const md = readFileSync(path, 'utf8').replace(/\r/g, '').replace(/^---\n[\s\S]*?\n---\n/, '');
  const L = [];
  let section = '';
  for (const raw of md.split('\n')) {
    const t = raw.trim();
    if (!t) continue;
    const add = (k, text, label) => L.push({ k, t: plain(text), section, ...(label ? { label: plain(label) } : {}) });
    if (t.startsWith('# ')) add('name', t.slice(2));
    else if (t.startsWith('## ')) { section = t.slice(3).trim(); add('h1', section); }
    else if (t.startsWith('### ')) add('role', t.slice(4));
    else if (/^\*[^*].*\*$/.test(t)) add('meta', t.slice(1, -1));
    else if (t.startsWith('- ')) add('bullet', t.slice(2));
    else if (!section) add(L.some((l) => l.k === 'headline') || /@|linkedin\.com/i.test(t) ? 'contact' : 'headline', t);
    else { const m = /^\*\*([^*]+):\*\*\s*(.+)$/.exec(t); if (m) add('para', m[2], m[1]); else add('para', t); }
  }
  return L;
}

export const lineText = (l) => (l.label ? `${l.label}: ${l.t}` : l.t);

/** What a parser should recover from the Word file, taken from the Markdown it was built from. */
export function expectedFrom(L) {
  const contact = L.filter((l) => l.k === 'contact').map((l) => l.t).join(' | ');
  const jobs = L.flatMap((l, i) => {
    if (l.k !== 'role') return [];
    const [title, employer = ''] = l.t.split('|').map((x) => x.trim());
    const [, start = '', end = ''] = /([^|]+?) to ([^|]+)$/.exec(L[i + 1]?.k === 'meta' ? L[i + 1].t : '') || [];
    return [{ title, employer, start: start.trim(), end: end.trim() }];
  });
  return {
    name: L.find((l) => l.k === 'name')?.t || '',
    email: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(contact)?.[0] || '',
    phone: /\+?\d[\d\s().-]{7,}\d/.exec(contact)?.[0].trim() || '',
    linkedin: /linkedin\.com\/[\w\-/%]+/i.exec(contact)?.[0] || '',
    jobs,
    skills: L.filter((l) => l.k === 'para' && /skills|competencies/i.test(l.section)).flatMap((l) => l.t.split(/,(?![^(]*\))/).map((x) => x.trim()).filter(Boolean)),
  };
}
