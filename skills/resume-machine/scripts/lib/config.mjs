// resume-machine.json in the folder you run from. Every setting is optional.
import { readFileSync, existsSync } from 'node:fs';

const DEFAULTS = { source_dir: 'career-documents', output_dir: 'outputs/resume-machine', voice_sample: '', paper: 'auto', max_pages: 2, allow_years_count: true, never_claim: [], private_names: [], colors: {} };

export function loadConfig(path = 'resume-machine.json') {
  if (!existsSync(path)) return { ...DEFAULTS };
  try { return { ...DEFAULTS, ...JSON.parse(readFileSync(path, 'utf8')) }; }
  catch (e) { throw new Error(`${path} is not valid JSON: ${e.message}`); }
}

/** Splits argv into positional values and --name value options. `bools` take no value. */
export function parseArgs(argv, bools = []) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) pos.push(argv[i]);
    else { const k = argv[i].slice(2); opt[k] = bools.includes(k) ? true : argv[++i]; }
  }
  return { pos, opt };
}
