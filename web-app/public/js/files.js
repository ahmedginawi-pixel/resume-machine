// Folder in, folder out. Chrome and Edge can write straight into the folder; other browsers get a zip.
import { zipSync, strToU8 } from '../vendor/fflate.mjs';

export const canWriteFolder = () => typeof window.showDirectoryPicker === 'function';
const skip = (name) => name.startsWith('.') || name.startsWith('~$') || name === 'node_modules' || name.toLowerCase() === 'outputs';
const MAX_FILES = 200;

export async function readFolder(dir) {
  const out = [];
  const walk = async (d, path, depth) => {
    for await (const [name, h] of d.entries()) {
      if (skip(name) || out.length >= MAX_FILES) continue;
      if (h.kind === 'directory') { if (depth < 6) await walk(h, `${path}${name}/`, depth + 1); } else out.push({ path: path + name, file: await h.getFile() });
    }
  };
  await walk(dir, '', 0);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

export function fromFileList(list) {
  return [...list].map((file) => ({ path: (file.webkitRelativePath || file.name).split('/').slice(file.webkitRelativePath ? 1 : 0).join('/'), file }))
    .filter((f) => !f.path.split('/').some(skip)).slice(0, MAX_FILES).sort((a, b) => a.path.localeCompare(b.path));
}

export const signature = (files) => files.map((f) => `${f.path}:${f.file.size}:${f.file.lastModified}`).join('|');

const machineDir = async (dir, create) => (await dir.getDirectoryHandle('outputs', { create })).getDirectoryHandle('resume-machine', { create });
async function put(dir, name, data) { const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(data); await w.close(); }

export async function loadProfile(dir) {
  try { return JSON.parse(await (await (await (await machineDir(dir, false)).getFileHandle('profile.json')).getFile()).text()); } catch { return null; }
}
export async function saveProfile(dir, profile) { await put(await machineDir(dir, true), 'profile.json', JSON.stringify(profile, null, 1)); }

/** Never overwrites an earlier kit: a second run on the same day gets -2, -3. */
export async function saveKit(dir, base, files) {
  const root = await machineDir(dir, true);
  let name = base;
  for (let n = 2; ; n++) { try { await root.getDirectoryHandle(name); name = `${base}-${n}`; } catch { break; } }
  const kit = await root.getDirectoryHandle(name, { create: true });
  for (const [f, data] of Object.entries(files)) await put(kit, f, data);
  return `outputs/resume-machine/${name}/`;
}

export function kitZip(base, files) {
  const tree = Object.fromEntries(Object.entries(files).map(([f, d]) => [`outputs/resume-machine/${base}/${f}`, typeof d === 'string' ? strToU8(d) : d]));
  return new Blob([zipSync(tree)], { type: 'application/zip' });
}
export function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
