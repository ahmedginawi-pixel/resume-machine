// Word file -> PDF through Microsoft Word (Mac) or LibreOffice, and PDF -> text for each page.
// Everything here is optional: a missing tool returns null and the check says so.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, copyFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';

const run = (cmd, args, timeout = 60000) => execFileSync(cmd, args, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64e6 });
const attempt = (f) => { try { return f(); } catch { return null; } };

function viaWord(docx, pdf) {
  if (process.platform !== 'darwin' || !existsSync('/Applications/Microsoft Word.app')) return false;
  // Word is sandboxed and can only write here. A unique name keeps the user's open documents safe.
  const dir = join(homedir(), 'Library/Containers/com.microsoft.Word/Data/Documents'), id = `resume-machine-${process.pid}`;
  if (!existsSync(dir)) return false;
  const a = join(dir, `${id}.docx`), b = join(dir, `${id}.pdf`);
  try {
    copyFileSync(docx, a);
    run('osascript', ['-e', `with timeout of 45 seconds
tell application "Microsoft Word"
open (POSIX file "${a}")
repeat 60 times
if exists document "${id}.docx" then exit repeat
delay 0.25
end repeat
save as (document "${id}.docx") file name "${b}" file format format PDF
repeat with x in (get name of documents)
if (x as text) starts with "${id}" then close document (x as text) saving no
end repeat
end tell
end timeout`]);
    copyFileSync(b, pdf); return true;
  } finally { rmSync(a, { force: true }); rmSync(b, { force: true }); }
}
function viaLibreOffice(docx, pdf) {
  const out = mkdtempSync(join(tmpdir(), 'resume-'));
  try {
    for (const cmd of ['soffice', 'libreoffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice', 'C:\\Program Files\\LibreOffice\\program\\soffice.exe'])
      if (attempt(() => (run(cmd, ['--headless', '--convert-to', 'pdf', '--outdir', out, docx]), true))) {
        const f = readdirSync(out).find((x) => x.endsWith('.pdf')); if (f) { copyFileSync(join(out, f), pdf); return true; }
      }
    return false;
  } finally { rmSync(out, { recursive: true, force: true }); }
}

/** Returns the name of the program that made the PDF, or null. */
export function toPdf(docx, pdf) {
  docx = resolve(docx); pdf = resolve(pdf); mkdirSync(join(pdf, '..'), { recursive: true });
  if (attempt(() => viaWord(docx, pdf))) return 'Microsoft Word';
  if (attempt(() => viaLibreOffice(docx, pdf))) return 'LibreOffice';
  return null;
}

/** Text of each page, or null when no PDF reader is installed. */
export function pdfPages(pdf) {
  const py = `import sys,json
try:
    import fitz
    p=[x.get_text() for x in fitz.open(sys.argv[1])]
except ImportError:
    from pypdf import PdfReader
    p=[x.extract_text() for x in PdfReader(sys.argv[1]).pages]
print(json.dumps(p))`;
  for (const cmd of [process.env.RESUME_MACHINE_PYTHON, 'python3', 'python'].filter(Boolean)) {
    const r = attempt(() => JSON.parse(run(cmd, ['-I', '-c', py, pdf]))); if (r) return r;
  }
  const t = attempt(() => run('pdftotext', ['-layout', pdf, '-']));
  return t ? t.split('\f').slice(0, -1) : null;
}
