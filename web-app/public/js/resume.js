// Draft -> one ordered list of lines -> Word, Markdown, plain text, preview. One source, so they always agree.
import { Document, Packer, Paragraph, TextRun, AlignmentType, LevelFormat, BorderStyle, HeadingLevel } from '../vendor/docx.mjs';
import { plainDashes } from './editor.js';

const arr = (x) => (Array.isArray(x) ? x : []);
const s = (x) => plainDashes(typeof x === 'string' ? x : '').replace(/\*\*/g, '').replace(/\s+/g, ' ');
const NAVY = '0C1D3B', GOLD = 'C9A96E', INK = '111111';

/** Clean the Writer's reply. Unknown ids are dropped, missing roles are put back. */
export function normalizeDraft(d, F) {
  const byId = (list) => new Map(list.map((x) => [x.id, x]));
  const roles = byId(F.roles), certs = byId(F.certificates), projects = byId(F.projects), edu = byId(F.education), ach = byId(F.achievements);
  const D = { headline: s(d.headline), summary: s(d.summary) };
  D.skills = arr(d.skills).map((g) => ({ label: s(g.label).replace(/:$/, ''), items: [...new Set(arr(g.items).map(s).filter(Boolean))] })).filter((g) => g.items.length);
  const written = new Map(arr(d.roles).filter((r) => roles.has(r.id)).map((r) => [r.id, r]));
  D.roles = F.roles.map((r) => {
    const w = written.get(r.id);
    let bullets = arr(w?.bullets).map((b) => ({ t: s(b?.t ?? b), f: arr(b?.f).filter((x) => typeof x === 'string') })).filter((b) => b.t);
    if (!bullets.length) bullets = r.facts.slice(0, 2).map((f) => ({ t: s(f.t), f: [f.id] }));
    return { id: r.id, bullets };
  });
  D.projects = arr(d.projects).filter((p) => projects.has(p.id) && s(p.t)).map((p) => ({ id: p.id, t: s(p.t) }));
  const note = new Map(arr(d.education).filter((e) => edu.has(e?.id)).map((e) => [e.id, s(e.note)]));
  D.education = F.education.map((e) => ({ id: e.id, t: note.get(e.id) || '' })); // degrees are always listed
  const used = new Set();
  D.certs = arr(d.certs).map((g) => ({ label: s(g.label).replace(/:$/, ''), ids: arr(g.ids).filter((id) => certs.has(id) && !used.has(id) && used.add(id)) })).filter((g) => g.ids.length);
  D.achievements = arr(d.achievements).filter((a) => ach.has(a.id) && s(a.t)).map((a) => ({ id: a.id, t: s(a.t) }));
  return D;
}

const strip = (u) => u.replace(/^https?:\/\//, '').replace(/^(www|[a-z]{2})\.(?=linkedin\.com)|^www\./, '').replace(/\/$/, '');

/** kinds: name, headline, contact, h1, role, meta, bullet, para (label = bold lead-in) */
export function toLines(D, F) {
  const P = F.person, L = [];
  const add = (k, t, label) => L.push({ k, t: s(t), ...(label ? { label: s(label) } : {}) });
  const find = (list, id) => list.find((x) => x.id === id);
  add('name', P.name || '');
  if (D.headline) add('headline', D.headline);
  add('contact', [P.phone, P.email, P.location, P.linkedin && strip(P.linkedin), P.website && strip(P.website)].filter(Boolean).join(' | '));
  if (P.work_authorization) add('contact', P.work_authorization);
  add('h1', 'Professional Summary'); add('para', D.summary);
  if (D.skills.length) { add('h1', 'Core Skills'); for (const g of D.skills) add('para', g.items.join(', '), g.label); }
  add('h1', 'Professional Experience');
  for (const r of D.roles) {
    const x = find(F.roles, r.id);
    add('role', [x.title, x.employer].filter(Boolean).join(' | '));
    add('meta', [x.location, [x.start, x.end].filter(Boolean).join(' to ')].filter(Boolean).join(' | '));
    r.bullets.forEach((b) => add('bullet', b.t));
  }
  if (D.projects.length) { add('h1', 'Projects'); for (const p of D.projects) { const x = find(F.projects, p.id); add('bullet', p.t, x.year ? `${x.name} (${x.year})` : x.name); } }
  if (D.achievements.length) { add('h1', 'Awards and Achievements'); D.achievements.forEach((a) => add('bullet', a.t)); }
  if (D.education.length) { add('h1', 'Education'); for (const { id, t } of D.education) { const e = find(F.education, id); add('para', [e.institution, e.location, e.date].filter(Boolean).join(', ') + (t ? `. ${t}` : ''), e.degree); } }
  if (D.certs.length) {
    add('h1', 'Certifications');
    for (const g of D.certs) add('para', g.ids.map((id) => { const c = find(F.certificates, id); return [c.title, c.issuer, c.date].filter(Boolean).join(', '); }).join('. ') + '.', g.label);
  }
  if (F.languages.length) { add('h1', 'Languages'); add('para', F.languages.map((l) => (l.level ? `${l.name} (${l.level})` : l.name)).join(', ')); }
  return L;
}

/** What a parser should recover from the Word file. */
export const expected = (D, F) => ({
  name: s(F.person.name), email: F.person.email || '', phone: F.person.phone || '', linkedin: F.person.linkedin ? strip(F.person.linkedin) : '',
  jobs: D.roles.map((r) => { const x = F.roles.find((y) => y.id === r.id); return { title: s(x.title), employer: s(x.employer), start: s(x.start), end: s(x.end) }; }),
  skills: D.skills.flatMap((g) => g.items),
});

export function toMarkdown(L) {
  const f = { name: (l) => `# ${l.t}`, headline: (l) => l.t, contact: (l) => l.t, h1: (l) => `\n## ${l.t}`, role: (l) => `\n### ${l.t}`, meta: (l) => `*${l.t}*`, bullet: (l) => `- ${l.label ? `${l.label}. ` : ''}${l.t}`, para: (l) => (l.label ? `**${l.label}:** ${l.t}\n` : `${l.t}\n`) };
  return L.map((l) => f[l.k](l)).join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
export function toPlainText(L) {
  return L.map((l) => (l.k === 'h1' ? `\n${l.t.toUpperCase()}` : l.k === 'role' ? `\n${l.t}` : l.k === 'bullet' ? `- ${l.label ? `${l.label}. ` : ''}${l.t}` : l.label ? `${l.label}: ${l.t}` : l.t)).join('\n').trim() + '\n';
}

export async function toDocx(L, { name, keywords = [], letter = false, caps = false, colors = {} }) {
  const HEAD = colors.heading || NAVY, RULE = colors.rule || GOLD;
  const run = (text, o = {}) => new TextRun({ text, ...o });
  const kids = L.map((l) => {
    const lead = l.label ? [run(`${l.label}${l.k === 'bullet' ? '. ' : ': '}`, { bold: true })] : [];
    switch (l.k) {
      case 'name': return new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 40 }, children: [run(l.t, { font: 'Georgia', size: 36, bold: true, color: HEAD })] });
      case 'headline': case 'contact': return new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 20 }, children: [run(l.t, { size: 21, bold: l.k === 'headline' })] });
      case 'h1': return new Paragraph({ heading: HeadingLevel.HEADING_1, border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: RULE, space: 2 } }, children: [run(l.t)] });
      case 'role': return new Paragraph({ heading: HeadingLevel.HEADING_2, children: [run(l.t)] });
      case 'meta': return new Paragraph({ spacing: { after: 60 }, keepNext: true, children: [run(l.t, { italics: true, color: '444444' })] });
      case 'bullet': return new Paragraph({ numbering: { reference: 'bullets', level: 0 }, spacing: { after: 40 }, children: [...lead, run(l.t)] });
      default: return new Paragraph({ spacing: { after: 80 }, children: [...lead, run(l.t)] });
    }
  });
  const doc = new Document({
    creator: name, title: `${name} Resume`, keywords: keywords.join(', '), description: '',
    styles: {
      default: {
        document: { run: { font: 'Calibri', size: 22, color: INK, language: { value: 'en-US' } } },
        heading1: { run: { font: 'Georgia', size: 24, bold: true, color: HEAD, allCaps: caps }, paragraph: { spacing: { before: 220, after: 100 }, keepNext: true } },
        heading2: { run: { font: 'Calibri', size: 22, bold: true, color: HEAD }, paragraph: { spacing: { before: 140, after: 20 }, keepNext: true } },
      },
    },
    numbering: { config: [{ reference: 'bullets', levels: [{ level: 0, format: LevelFormat.BULLET, text: '\u2022', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 260 } } } }] }] },
    sections: [{ properties: { page: { size: letter ? { width: 12240, height: 15840 } : { width: 11906, height: 16838 }, margin: { top: 1000, bottom: 1000, left: 1080, right: 1080 } } }, children: kids }],
  });
  return new Uint8Array(await (await Packer.toBlob(doc)).arrayBuffer());
}

// ---- Page length. Calibri advance widths (1/1000 em, characters 32 to 126), so length is measured, not guessed from words.
const REG = [226,326,401,498,507,715,682,221,303,303,498,498,250,306,252,386,507,507,507,507,507,507,507,507,507,507,268,268,498,498,498,463,894,579,544,533,615,488,459,631,623,252,319,520,420,855,646,662,517,673,543,459,487,642,567,890,519,487,468,307,386,307,498,498,291,479,525,423,525,498,305,471,525,229,239,455,229,799,525,527,525,525,349,391,335,525,452,715,433,453,395,314,460,314,498];
const width = (t, pt) => { let w = 0; for (const c of t) w += REG[c.charCodeAt(0) - 32] ?? 520; return (w * pt) / 1000; };
function wrapped(text, pt, max) {
  let n = 1, x = 0;
  for (const w of text.split(' ')) { const ww = width(w, pt); if (x && x + ww > max) { n++; x = 0; } x += ww + width(' ', pt); }
  return n;
}
export function estimatePages(L, letter = false) {
  const W = (letter ? 612 : 595.3) - 108, H = (letter ? 792 : 841.9) - 100, line = 1.2207;
  let y = 0;
  for (const l of L) {
    const t = l.label ? `${l.label}: ${l.t}` : l.t;
    if (l.k === 'name') y += 18 * 1.136 + 2;
    else if (l.k === 'h1') y += 11 + 12 * 1.136 + 2 + 5 + 1;
    else if (l.k === 'role') y += 7 + wrapped(t, 11.3, W) * 11 * line + 1;
    else if (l.k === 'headline' || l.k === 'contact') y += wrapped(t, 10.5, W) * 10.5 * line + 1;
    else if (l.k === 'bullet') y += wrapped(t, 11, W - 18) * 11 * line + 2;
    else y += wrapped(t, 11, W) * 11 * line + (l.k === 'meta' ? 3 : 4);
  }
  return y / H;
}

/** Cut to length: weakest first. Returns what was cut so the notes can say so. */
export function fitPages(D, F, max, letter) {
  const cut = [];
  const size = () => estimatePages(toLines(D, F), letter);
  const trimRole = (floor) => {
    const pick = D.roles.map((r, i) => ({ r, i, spare: r.bullets.length - floor(i) })).filter((x) => x.spare > 0).sort((a, b) => b.spare - a.spare || b.i - a.i)[0];
    if (pick) cut.push(pick.r.bullets.pop().t);
    return !!pick;
  };
  const trimCert = (keep) => {
    const g = [...D.certs].reverse().find((x) => x.ids.length > keep); if (!g) return false;
    const id = g.ids.pop(); cut.push('Certificate: ' + F.certificates.find((c) => c.id === id).title); return true;
  };
  const trimExtra = (keep) => { const list = D.projects.length > keep ? D.projects : D.achievements.length > keep ? D.achievements : null; if (list) cut.push(list.pop().t); return !!list; };
  // Experience carries the most weight, so it is cut last. Each entry's last item is its weakest.
  const steps = [() => trimRole((i) => (i < 3 ? 6 : 2)), () => trimCert(3), () => trimExtra(3), () => trimRole((i) => (i < 3 ? 4 : 1)), () => trimCert(2), () => trimExtra(0), () => trimRole((i) => (i < 3 ? 2 : 1)), () => trimCert(1)];
  while (size() > max) {
    if (steps.some((f) => f())) continue;
    break;
  }
  return cut;
}
