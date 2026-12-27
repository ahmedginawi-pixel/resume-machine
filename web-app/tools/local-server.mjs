// Runs the real Worker code on this Mac, for testing. AI replies come from the Claude CLI
// (LOCAL_MODEL, default haiku) or, with FIXTURES=dir, from saved replies. Not used in production.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, normalize } from 'node:path';
import worker from '../src/worker.js';
import { TASKS } from '../src/prompts.js';
const PUB = new URL('../public/', import.meta.url).pathname, PORT = +process.env.PORT || 8799;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.gz': 'application/octet-stream' };
const ASSETS = { async fetch(req) { let p = normalize(new URL(req.url).pathname); if (p === '/') p = '/index.html'; if (p === '/login') p = '/login.html'; const f = join(PUB, p); return existsSync(f) ? new Response(await readFile(f), { headers: { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream' } }) : new Response('Not found', { status: 404 }); } };
function claude(system, user) {
  return new Promise((ok, no) => {
    const c = spawn('claude', ['-p', '--model', process.env.LOCAL_MODEL || 'haiku', '--tools', '', '--setting-sources', '', '--system-prompt', system], { cwd: tmpdir() });
    let o = '', e = ''; c.stdout.on('data', (d) => { o += d; }); c.stderr.on('data', (d) => { e += d; });
    c.on('close', (n) => (n ? no(new Error(e || o)) : ok(o))); c.stdin.end(user);
  });
}
const AI = { async run(model, { messages: [s, u] }) {
  const task = Object.keys(TASKS).find((t) => TASKS[t].system === s.content), dir = process.env.FIXTURES, f = dir && join(dir, task + '.json');
  const t0 = Date.now(); let text;
  if (f && existsSync(f)) text = await readFile(f, 'utf8'); else { text = await claude(s.content, u.content); if (f) { await mkdir(dir, { recursive: true }); await writeFile(f, text); } }
  console.log(task, 'in', u.content.length, 'out', text.length, 'chars', ((Date.now() - t0) / 1000).toFixed(0) + 's');
  const parts = text.match(/[\s\S]{1,400}/g) || [];
  return new Blob([...parts.map((p) => `data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`), 'data: [DONE]\n\n']).stream();
} };
const env = { PASSCODE: process.env.PASSCODE || 'local-testing', ASSETS, AI };
createServer(async (q, r) => {
  const b = []; for await (const c of q) b.push(c);
  const res = await worker.fetch(new Request(`http://localhost:${PORT}${q.url}`, { method: q.method, headers: q.headers, body: b.length ? Buffer.concat(b) : undefined, redirect: 'manual' }), env);
  r.writeHead(res.status, Object.fromEntries(res.headers)); r.end(Buffer.from(await res.arrayBuffer()));
}).listen(PORT, '127.0.0.1', () => console.log(`http://localhost:${PORT}`));
