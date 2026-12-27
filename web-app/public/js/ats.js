// ATS read-back. Opens a finished .docx the way a parser does, from the raw XML, and
// rebuilds the candidate record from text alone. Shared by the web app and tools/ats-check.mjs.
import { unzipSync, strFromU8 } from '../vendor/fflate.mjs';

const unxml = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

const MAX_XML = 30e6; // refuse absurdly large parts instead of hanging the tab

export function readDocx(bytes) {
  const zip = unzipSync(bytes, { filter: (f) => /^word\/(document|header\d*|footer\d*|footnotes)\.xml$/.test(f.name) && f.originalSize < MAX_XML });
  if (!zip['word/document.xml']) throw new Error('Not a readable Word file');
  const xml = strFromU8(zip['word/document.xml']);
  const toParas = (x) => {
    // Word stores text boxes twice (modern + fallback). Keep one copy.
    x = x.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '');
    const out = [];
    // Split on paragraph ends, so text boxes nested inside a paragraph are still read.
    for (const chunk of x.split('</w:p>')) {
      const start = chunk.lastIndexOf('<w:pPr>');
      const ppr = start < 0 ? '' : chunk.slice(start, chunk.indexOf('</w:pPr>', start));
      const text = unxml((chunk.match(/<w:t(?: [^>]*)?>[^<]*<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g) || [])
        .map((t) => (t.startsWith('<w:tab') ? '\t' : /^<w:(br|cr)/.test(t) ? '\n' : t.replace(/<[^>]+>/g, ''))).join(''));
      for (const line of text.split('\n')) if (line.trim())
        out.push({ text: line.trim(), style: /<w:pStyle w:val="([^"]+)"/.exec(ppr)?.[1] || '', bullet: /<w:numPr>/.test(ppr) });
    }
    return out;
  };
  const side = Object.keys(zip).filter((n) => /header|footer/.test(n)).flatMap((n) => toParas(strFromU8(zip[n])));
  return {
    paras: toParas(xml),
    layout: {
      tables: (xml.match(/<w:tbl>/g) || []).length,
      textBoxes: (xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '').match(/<w:txbxContent/g) || []).length,
      images: (xml.match(/<pic:pic[ >]|<w:pict[ >]/g) || []).length,
      columns: /<w:cols[^>]*w:num="([2-9])"/.test(xml) ? 1 : 0,
      headerFooterText: side.map((p) => p.text).join(' ').trim(),
      headingStyles: /<w:pStyle w:val="Heading1"/.test(xml),
    },
  };
}

const SECTIONS = {
  summary: /^(professional |executive |career )?(summary|profile)$/i,
  skills: /^(core |key |technical |professional )?(skills|competencies)$/i,
  experience: /^((professional|work|consulting|employment) )?(experience|history)$|^earlier career$/i,
  projects: /^(key |selected )?projects$/i,
  education: /^education$/i,
  certifications: /^(licenses and )?(certifications|certificates)$/i,
  awards: /^(awards|achievements|awards and achievements)$/i,
  languages: /^languages$/i,
  additional: /^additional information$/i,
};
const DATE = '(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.? )?(?:19|20)\\d\\d';
const RANGE = new RegExp(`(${DATE})\\s*(?:to|-|\u2013|\u2014)\\s*(${DATE}|Present|Current|Now)`, 'i');

export function parseResume(paras) {
  const r = { name: paras[0]?.text || '', email: '', phone: '', linkedin: '', sections: [], unknownSections: [], jobs: [], skills: [], education: [], certifications: [] };
  const all = paras.map((p) => p.text).join('\n');
  r.email = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(all)?.[0] || '';
  r.linkedin = /linkedin\.com\/[\w\-/%]+/i.exec(all)?.[0] || '';
  let sec = null, prev = null;
  for (const p of paras) {
    const t = p.text;
    const known = !p.bullet && Object.keys(SECTIONS).find((k) => SECTIONS[k].test(t.replace(/:$/, '')));
    if (known) { sec = known; r.sections.push(known); prev = null; continue; }
    if (!p.bullet && /^(Heading1|SectionHead)$/.test(p.style)) { sec = 'other'; r.unknownSections.push(t); continue; }
    if (!sec) { r.phone ||= /\+?\d[\d\s().-]{7,}\d/.exec(t)?.[0].trim() || ''; continue; }
    if (sec === 'experience') {
      const m = RANGE.exec(t);
      if (m && (!p.bullet || t.indexOf('|') > 0)) {
        const onOwnLine = !p.bullet && prev && !/\|.*\|/.test(t);
        const head = onOwnLine ? prev : t.slice(0, m.index);
        const [title, employer = ''] = head.split('|').map((x) => x.trim());
        r.jobs.push({ title, employer, location: onOwnLine ? t.slice(0, m.index).replace(/[|,\s]+$/, '') : '', start: m[1], end: m[2], bullets: 0 });
        prev = null;
      } else if (p.bullet) { if (r.jobs.length) r.jobs.at(-1).bullets++; } else prev = t;
    } else if (sec === 'skills') r.skills.push(...t.replace(/^[^:,]{2,40}:/, '').split(/,(?![^(]*\))/).map((x) => x.trim()).filter(Boolean));
    else if (sec === 'education') r.education.push(t);
    else if (sec === 'certifications') r.certifications.push(t);
  }
  return r;
}

export const norm = (s) => ' ' + String(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9+#\u0600-\u06ff]+/g, ' ').trim() + ' ';
const stem = (s) => norm(s).trim().split(' ').map((w) => (w.length > 3 ? w.replace(/(?:ies)$/, 'y').replace(/([^s])s$/, '$1') : w)).join(' ');

/** True if the term, its long form or its bracketed acronym is present as whole words. */
export function hasTerm(text, term) {
  const hay = ` ${stem(text)} `;
  const inner = /\(([^)]+)\)/.exec(term)?.[1];
  return [term, term.replace(/\s*\([^)]*\)/, ''), inner].filter(Boolean).some((v) => { const s = stem(v); return s && hay.includes(` ${s} `); });
}

export function coverage(keywords, text) {
  const rows = keywords.map((k) => ({ ...k, found: hasTerm(text, k.term) }));
  return { rows, found: rows.filter((k) => k.found).length, total: rows.length, reachable: rows.filter((k) => k.supported || k.found).length };
}

/** Each check: {name, ok, detail}. `expect` is what the app meant to write; without it only general rules run. */
export function atsReport(bytes, expect) {
  const { paras, layout } = readDocx(bytes);
  const got = parseResume(paras);
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok: !!ok, detail });
  const same = (a, b) => norm(a) === norm(b);

  add('One column, no tables or text boxes', !layout.tables && !layout.textBoxes && !layout.columns, layout.tables ? `${layout.tables} table(s)` : layout.textBoxes ? `${layout.textBoxes} text box(es)` : '');
  add('No images', !layout.images);
  add('Nothing hidden in the page header or footer', !layout.headerFooterText, layout.headerFooterText.slice(0, 80));
  add('Real Word heading styles', layout.headingStyles);
  add('Every section name is standard', !got.unknownSections.length, got.unknownSections.join(', '));
  for (const s of ['summary', 'skills', 'experience', 'education']) add(`${s[0].toUpperCase() + s.slice(1)} section found`, got.sections.includes(s));
  add('Name read', expect ? same(got.name, expect.name) : got.name, got.name);
  add('Email read', expect ? same(got.email, expect.email) : got.email, got.email);
  add('Phone read', expect ? got.phone.replace(/\D/g, '') === expect.phone.replace(/\D/g, '') : got.phone, got.phone);
  if (expect?.linkedin) add('LinkedIn read', norm(expect.linkedin).includes(norm(got.linkedin).trim()) && got.linkedin, got.linkedin);
  if (expect) {
    add('Every job read', got.jobs.length === expect.jobs.length, `${got.jobs.length} of ${expect.jobs.length}`);
    expect.jobs.forEach((j, i) => {
      const g = got.jobs[i] || { title: '', employer: '', start: '', end: '' };
      const bad = ['title', 'employer', 'start', 'end'].filter((f) => !same(g[f], j[f]));
      add(`Job ${i + 1}: title, employer, dates`, !bad.length, bad.length ? `wrong or missing: ${bad.join(', ')}` : `${g.title}, ${g.employer}, ${g.start} to ${g.end}`);
    });
    const lost = expect.skills.filter((s) => !got.skills.some((g) => same(g, s)));
    add('Every skill read', !lost.length, lost.length ? 'lost: ' + lost.join(', ') : `${got.skills.length} skills`);
  } else add('Jobs with dates read', got.jobs.length, `${got.jobs.length} found`);
  const text = paras.map((p) => p.text).join('\n');
  const odd = [...new Set(text.match(/[\u200b-\u200f\ufb00-\ufb06\ufffd\ue000-\uf8ff]/g) || [])];
  add('No characters that parsers garble', !odd.length, odd.map((c) => 'U+' + c.codePointAt(0).toString(16)).join(' '));
  return { checks, passed: checks.filter((c) => c.ok).length, total: checks.length, pass: checks.every((c) => c.ok), got, text };
}
