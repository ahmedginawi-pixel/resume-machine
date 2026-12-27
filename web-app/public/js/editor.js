// The Editor's fixed checks. Code, not AI: it compares every line with the person's own files.
import { hasTerm, norm } from './ats.js';

const BANNED = ['results-driven', 'dynamic', 'passionate', 'proven track record', 'leverag', 'spearhead', 'synerg', 'seamless', 'robust', 'cutting-edge', 'innovative', 'transformative', 'game-chang', 'thought leader', 'delve', 'tapestry', 'fast-paced', 'excited', 'responsible for', 'helped to', 'various', 'wide range of', 'not only', 'utiliz', 'facilitat', 'foster', 'pivotal', 'comprehensive', 'showcas', 'demonstrat', 'highly motivated', 'detail-oriented', 'track record', 'testament', 'streamlin', 'best-in-class', 'world-class'];
const COMMON = new Set('A An The And Or For Of In On At To With By From As I My Present January February March April May June July August September October November December Jan Feb Mar Apr Jun Jul Aug Sep Sept Oct Nov Dec Led Ran Built Wrote Set Up USA UK UAE US'.split(' ').map((w) => w.toLowerCase()));

export const plainDashes = (s) => s
  .replace(/(\d)\s*[\u2013\u2014]\s*(\d)/g, '$1 to $2').replace(/\s*[\u2014]\s*|\s+[\u2013]\s+/g, ', ')
  .replace(/[\u2010-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/[\u200b-\u200f\ufeff]/g, '').trim();

const numbers = (s) => (s.match(/\d[\d,.]*\d|\d/g) || []).map((n) => n.replace(/,/g, '').replace(/\.0+$/, ''));

export function makeCorpus(texts) {
  const all = texts.join('\n');
  return { all, words: new Set(norm(all).trim().split(' ')), nums: new Set(numbers(all)) };
}

/** "Carried out Requirements Elicitation" -> lower case, when the person's files also write the term that way. */
export function calmCase(text, terms, docsText) {
  for (const t of terms) {
    if (!/[A-Z]/.test(t) || !/^[A-Za-z -]+$/.test(t)) continue;
    const low = t.split(' ').map((w) => (/^[A-Z]{2,}s?$/.test(w) ? w : w.toLowerCase())).join(' ');
    if (low === t || !new RegExp(`[a-z,] ${low}\\b`).test(docsText)) continue;
    text = text.replace(new RegExp(`(?<=[a-z0-9,;)] )${t}\\b`, 'g'), low);
  }
  return text;
}

/** Problems with one line. kind 'fact' means it must not survive; 'style' means it should be rewritten. */
export function lint(text, corpus, unsupported = []) {
  const out = [];
  const low = text.toLowerCase().replace(/\u2019/g, "'");
  for (const b of BANNED) if (new RegExp(`(^|[^a-z])${b.replace(/[-]/g, '[- ]')}`).test(low)) out.push({ kind: 'style', msg: `cliche: "${b}"` });
  if (/[\u2013\u2014]/.test(text)) out.push({ kind: 'style', msg: 'dash' });
  if (/,\s+(improving|enabling|resulting|driving|enhancing|strengthening|allowing|boosting|promoting|supporting|delivering|creating|maximi[sz]ing|optimi[sz]ing|reinforcing|enabling)\b[^,]*$/i.test(text)) out.push({ kind: 'style', msg: 'ends with a claimed-benefit "-ing" clause' });
  for (const n of numbers(text)) if (!corpus.nums.has(n)) out.push({ kind: 'fact', msg: `number not in the files: ${n}` });
  // Capitalised words in mid-sentence are names, products or acronyms. They must exist in the files.
  const names = [...text.matchAll(/(?<=[a-z0-9,;:)]\s\(?)([A-Z][A-Za-z0-9+#]*(?:[-/&][A-Za-z0-9]+)*)/g)].map((m) => m[1]);
  for (const w of new Set(names)) if (norm(w).trim().split(' ').some((x) => x && !COMMON.has(x) && !corpus.words.has(x) && !corpus.words.has(x.replace(/s$/, '')))) out.push({ kind: 'fact', msg: `name not in the files: ${w}` });
  for (const k of unsupported) if (hasTerm(text, k) && !hasTerm(corpus.all, k)) out.push({ kind: 'fact', msg: `skill not in the files: ${k}` });
  return out;
}

/** A listed skill is kept only if its meaningful words all appear somewhere in the files or answers. */
export function skillSupported(item, corpus) {
  if (hasTerm(corpus.all, item)) return true;
  const small = new Set(['and', 'of', 'the', 'for', 'to', 'in', 'with', 'or', 'a']);
  const root = (w) => w.replace(/(ations?|ated|ating|ates?|ators?|ments?|tions?|ing|ed|er|es|s|e)$/, '');
  corpus.roots ||= new Set([...corpus.words].map(root));
  return norm(item).trim().split(' ').filter((w) => !small.has(w)).every((w) => corpus.words.has(w) || (w.length > 4 && corpus.roots.has(root(w))));
}

/** Every editable line with a stable key. */
export function lines(D) {
  const L = [{ key: 'headline', get: () => D.headline, set: (v) => { D.headline = v; }, f: [] }, { key: 'summary', get: () => D.summary, set: (v) => { D.summary = v; }, f: [] }];
  for (const r of D.roles) r.bullets.forEach((b, i) => L.push({ key: `${r.id}#${i}`, get: () => b.t, set: (v) => { b.t = v; }, f: b.f, bullet: true }));
  for (const p of D.projects) L.push({ key: p.id, get: () => p.t, set: (v) => { p.t = v; }, f: [], bullet: true });
  for (const e of D.education) if (e.t) L.push({ key: e.id, get: () => e.t, set: (v) => { e.t = v; }, f: [], bullet: true });
  for (const a of D.achievements) L.push({ key: a.id, get: () => a.t, set: (v) => { a.t = v; }, f: [], bullet: true });
  return L;
}

export function review(D, corpus, unsupported) {
  const L = lines(D);
  const res = L.map((l) => ({ ...l, text: l.get(), problems: lint(l.get(), corpus, unsupported) }));
  // Three bullets in a row with the same opening verb reads like a template.
  for (const r of D.roles) for (let i = 2; i < r.bullets.length; i++) {
    const v = [0, 1, 2].map((k) => r.bullets[i - k].t.split(' ')[0].toLowerCase());
    if (v[0] === v[1] && v[1] === v[2]) res.find((x) => x.key === `${r.id}#${i}`).problems.push({ kind: 'style', msg: `third bullet in a row starting "${v[0]}"` });
  }
  return res;
}
