// Talks to the Worker. Streams the reply, then insists on valid JSON.
export class AiError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseJson(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new SyntaxError('no JSON');
  const t = text.slice(a, b + 1);
  try { return JSON.parse(t); } catch { return JSON.parse(t.replace(/,\s*([}\]])/g, '$1').replace(/[\u0000-\u001f]+/g, ' ')); }
}

async function once(task, input, onChars) {
  let res;
  try { res = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task, input }) }); } catch { throw new AiError('network', 'No connection to the app. Check your internet.'); }
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new AiError(e.code || 'model', e.error || `Error ${res.status}`); }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '', text = '', cutOff = false;
  const eat = (line) => {
    const d = line.startsWith('data:') ? line.slice(5).trim() : ''; if (!d || d === '[DONE]') return;
    let j; try { j = JSON.parse(d); } catch { return; }
    if (j.error || j.errors?.length) throw new AiError('model', 'The AI service stopped part way.');
    const c = j.choices?.[0];
    const add = c?.delta?.content ?? c?.message?.content ?? (typeof j.response === 'string' ? j.response : '');
    if (add) { text += add; onChars?.(text.length); }
    if (c?.finish_reason === 'length') cutOff = true;
  };
  for (;;) {
    const { done, value } = await reader.read().catch(() => { throw new AiError('network', 'The connection dropped.'); });
    buf += value || ''; const parts = buf.split('\n'); buf = done ? '' : parts.pop();
    parts.forEach(eat); if (done) break;
  }
  if (cutOff) throw new AiError('length', 'The AI reply was cut off.');
  return text;
}

export async function ask(task, input, onChars) {
  let last;
  for (let i = 0; i < 3; i++) {
    try { return parseJson(await once(task, input, onChars)); } catch (e) {
      last = e;
      if (['auth', 'quota'].includes(e.code)) throw e;
      if (i < 2) await wait(e.code === 'busy' ? 8000 * (i + 1) : 1000);
    }
  }
  throw last instanceof AiError ? last : new AiError('format', 'The AI reply could not be read, three times in a row. Try again.');
}
