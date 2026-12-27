// Resume Writing Machine: passcode gate + a thin, fixed-purpose door to Workers AI.
// Nothing is stored. No resume text is logged.
import { TASKS, buildMessages } from './prompts.js';

// Models available on the Workers Free plan. The second is used only if the first fails.
const MODELS = ['@cf/openai/gpt-oss-120b', '@cf/google/gemma-4-26b-a4b-it'];
const SESSION_SECONDS = 12 * 3600;
const MIN_PASSCODE = 10;
const MAX_BODY = 400_000;
const enc = new TextEncoder();

const CSP = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self' blob:",
  "style-src 'self'", "img-src 'self' data: blob:", "font-src 'self' data:",
  "connect-src 'self' data: blob:", "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'",
].join('; ');

function secure(res, cache = 'no-store') {
  const r = new Response(res.body, res);
  r.headers.set('Content-Security-Policy', CSP);
  r.headers.set('X-Content-Type-Options', 'nosniff');
  r.headers.set('Referrer-Policy', 'no-referrer');
  r.headers.set('X-Robots-Tag', 'noindex, nofollow');
  r.headers.set('Cache-Control', cache);
  return r;
}
const json = (data, status = 200, headers = {}) =>
  secure(new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } }));

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
function sameBytes(a, b) {
  let d = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i % b.length];
  return d === 0;
}

async function hasSession(req, env) {
  const m = /(?:^|;\s*)rwm=(\d+)\.([0-9a-f]{64})/.exec(req.headers.get('Cookie') || '');
  if (!m || Number(m[1]) < Date.now() / 1000) return false;
  return sameBytes(enc.encode(m[2]), enc.encode(hex(await hmac(env.PASSCODE, 'session:' + m[1]))));
}

async function login(req, env, url) {
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  if (env.LOGIN_LIMIT && !(await env.LOGIN_LIMIT.limit({ key: ip })).success)
    return json({ error: 'Too many tries. Wait a minute, then try again.' }, 429);
  const body = await req.json().catch(() => ({}));
  const given = typeof body.passcode === 'string' ? body.passcode.slice(0, 200) : '';
  // Compare fixed-length digests so timing says nothing about the passcode.
  const ok = sameBytes(await hmac(env.PASSCODE, 'pass:' + given), await hmac(env.PASSCODE, 'pass:' + env.PASSCODE));
  if (!ok) return json({ error: 'That passcode is not right.' }, 401);
  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const sec = url.protocol === 'https:' ? '; Secure' : '';
  return json({ ok: true }, 200, {
    'Set-Cookie': `rwm=${exp}.${hex(await hmac(env.PASSCODE, 'session:' + exp))}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; SameSite=Strict${sec}`,
  });
}

function explain(err) {
  const m = String(err?.message || err);
  if (/4006|daily free allocation|neurons/i.test(m)) return { status: 429, code: 'quota', error: 'The free daily AI allowance is used up. It resets at 00:00 UTC. Your files and answers are not lost.' };
  if (/429|capacity|3040|rate/i.test(m)) return { status: 503, code: 'busy', error: 'The free AI service is busy.' };
  return { status: 502, code: 'model', error: 'The AI service returned an error.' };
}

async function ai(req, env) {
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  if (env.AI_LIMIT && !(await env.AI_LIMIT.limit({ key: ip })).success) return json({ code: 'busy', error: 'Too many requests at once.' }, 429);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: 'Too much text in one request.' }, 413);
  let body; try { body = JSON.parse(raw); } catch { return json({ error: 'Bad request.' }, 400); }
  const task = Object.hasOwn(TASKS, body.task) ? TASKS[body.task] : null;
  if (!task || typeof body.input !== 'string') return json({ error: 'Unknown task.' }, 400);

  let last;
  for (const model of MODELS) {
    const opts = { messages: buildMessages(body.task, body.input), stream: true, max_tokens: task.maxTokens, temperature: task.temperature };
    if (model.includes('gpt-oss')) opts.reasoning_effort = task.effort;
    try {
      const stream = await env.AI.run(model, opts);
      return secure(new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'X-Model': model } }));
    } catch (e) {
      last = explain(e);
      console.warn('AI error', body.task, model, last.code); // never the prompt
      if (last.code === 'quota') break;
    }
  }
  return json({ code: last.code, error: last.error }, last.status);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!env.PASSCODE || env.PASSCODE.length < MIN_PASSCODE)
      return secure(new Response(`Not ready: set a PASSCODE secret of at least ${MIN_PASSCODE} characters.`, { status: 503 }));

    if (req.method === 'POST') {
      // SameSite=Strict covers the cookie; this also blocks cross-site login attempts.
      const origin = req.headers.get('Origin');
      if (origin && origin !== url.origin) return json({ error: 'Wrong origin.' }, 403);
      if (url.pathname === '/api/login') return login(req, env, url);
      if (!(await hasSession(req, env))) return json({ code: 'auth', error: 'Your session ended. Enter the passcode again.' }, 401);
      if (url.pathname === '/api/ai') return ai(req, env);
      return json({ error: 'Not found.' }, 404);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return json({ error: 'Method not allowed.' }, 405);

    const open = ['/login.css', '/login.js', '/favicon.svg'].includes(url.pathname);
    if (!open && !(await hasSession(req, env))) {
      if (url.pathname !== '/') return Response.redirect(url.origin + '/', 302);
      return secure(await env.ASSETS.fetch(new Request(url.origin + '/login')));
    }
    if (url.pathname === '/login') return Response.redirect(url.origin + '/', 302);
    const res = await env.ASSETS.fetch(req);
    return secure(res, url.pathname.startsWith('/vendor/') ? 'private, max-age=86400' : 'no-cache');
  },
};
