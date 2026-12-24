// Syncs the library through a private GitHub repository that the user owns.
//   data.json            decks, files' details, revision dates, history
//   files/<id>.pdf       the PDF itself
//   files/<id>.json.gz   text and pictures of other formats, and the original Word, HTML or TXT file
import * as db from './db.js';
import { canonical, SYNCED } from './merge.js';
import { importFile } from './importers.js';

const API = 'https://api.github.com/repos/';
const MAX_FILE = 70e6; // GitHub refuses requests near 100 MB, and base64 adds a third
const FORMAT = 3; // raise when older apps would lose data by syncing
const REPO = /^[\w-]+\/[\w.-]+$/;

export class SyncError extends Error {}
const config = () => db.get('kv', 'sync');
export { config };

async function api(cfg, path, { method = 'GET', body, raw, allow = [] } = {}) {
  let res;
  try {
    res = await fetch(API + cfg.repo + path, {
      method, cache: 'no-store', body: body && JSON.stringify(body),
      headers: { Authorization: `Bearer ${cfg.token}`, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' },
    });
  } catch { throw new SyncError('No connection to GitHub. Your changes are saved here and will sync later'); }
  if (res.ok || allow.includes(res.status)) return res;
  const msg = (await res.json().catch(() => ({}))).message || '';
  if (res.status === 401) throw new SyncError('GitHub did not accept the token. It may be wrong or expired. Enter a new one in Settings');
  if (res.status === 429 || (res.status === 403 && /rate limit/i.test(msg))) throw new SyncError('GitHub asked to slow down. Try again in a few minutes');
  if (res.status === 403) throw new SyncError('The token needs "Contents: Read and write" permission for this repository');
  if (res.status === 404) throw new SyncError('Repository not found. Check its name, and that the token has access to it');
  throw new SyncError(`GitHub error ${res.status}${msg ? `: ${msg}` : ''}`);
}

async function checkRepo(cfg) {
  const info = await (await api(cfg, '')).json();
  if (!info.private) throw new SyncError('This repository is public, so anyone could see your books. Use a private one');
  return info;
}

export async function connect(repo, token) {
  const name = repo.trim().replace(/^https:\/\/github\.com\//i, '').replace(/(\.git)?\/*$/, '');
  if (!REPO.test(name)) throw new SyncError('Enter the repository as owner/name');
  if (!/^[\x21-\x7e]+$/.test(token.trim())) throw new SyncError('Paste the token from GitHub');
  const cfg = { key: 'sync', repo: name, token: token.trim() };
  await checkRepo(cfg);
  await db.putLocal('kv', cfg);
}
export const disconnect = () => db.removeLocal('kv', 'sync');

const base64 = (blob) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});
const pipe = (blob, stream) => new Response(blob.stream().pipeThrough(stream)).blob();

/** path -> blob sha */
async function listing(cfg, branch) {
  const res = await api(cfg, `/git/trees/${encodeURIComponent(branch)}?recursive=1`, { allow: [404, 409] }); // both mean "empty repository"
  if (!res.ok) return new Map();
  return new Map((await res.json()).tree.filter((t) => t.type === 'blob').map((t) => [t.path, t.sha]));
}
const blob = async (cfg, sha) => (await api(cfg, `/git/blobs/${sha}`, { raw: true })).blob();

/** Returns false if another device wrote first. */
async function putFile(cfg, path, data, message, sha) {
  const content = await base64(data);
  const res = await api(cfg, `/contents/${path}`, { method: 'PUT', body: { message, content, ...(sha && { sha }) }, allow: [409, 422] });
  return res.ok;
}

const pathOf = (book) => `files/${book.id}.${book.type === 'pdf' ? 'pdf' : 'json.gz'}`;

async function upload(cfg, book) {
  const { id, pdf, ...rest } = await db.get('contents', book.id);
  const pack = (x) => pipe(new Blob([JSON.stringify(x)]), new CompressionStream('gzip'));
  let data = pdf || await pack(rest);
  if (data.size > MAX_FILE && (rest.docx || rest.html || rest.txt)) data = await pack({ ...rest, docx: undefined, html: undefined, txt: undefined }); // the pages matter more than the original
  if (data.size > MAX_FILE) return false;
  for (let i = 0; i < 4; i++) if (await putFile(cfg, pathOf(book), data, 'Add file')) return true;
  // 422 also means "already there": another device or tab got to it
  return (await api(cfg, `/contents/${pathOf(book)}`, { method: 'HEAD', allow: [404] })).ok;
}

async function download(cfg, book, sha) {
  const data = await blob(cfg, sha);
  const content = book.type === 'pdf'
    ? (await importFile(new File([data], 'synced.pdf'))).content // reads its table of contents again
    : JSON.parse(await (await pipe(data, new DecompressionStream('gzip'))).text());
  if (content.pages && !Array.isArray(content.pages)) throw new SyncError('A synced file is damaged');
  await db.putLocal('contents', { ...content, id: book.id });
}

async function readRemote(cfg, sha) {
  if (!sha) return {};
  let data;
  try { data = JSON.parse(await (await blob(cfg, sha)).text()); } catch (e) { if (e instanceof SyncError) throw e; }
  // Never overwrite something we do not understand
  if (data?.version === 1) data.marks ??= []; // from before highlights
  if (data?.version <= 2) data.flash ??= []; // from before flashcards
  if (data?.app !== 'page-repeat' || ![1, 2, FORMAT].includes(data.version) || ![...SYNCED, 'tomb'].every((k) => Array.isArray(data[k]))) {
    throw new SyncError('data.json in the sync repository is damaged or from a newer version. Refresh the app. Nothing was changed');
  }
  return data;
}

/** One full sync. Returns {changed, skipped: [titles too large]}. */
export async function sync(onStatus = () => {}) {
  const cfg = await config();
  if (!cfg) return null;
  const { default_branch: branch } = await checkRepo(cfg); // also stops if the repo was made public
  let changed = false;
  const skipped = new Set(), uploaded = new Set();
  for (let attempt = 0; attempt < 5; attempt++) {
    const tree = await listing(cfg, branch);
    const remote = await readRemote(cfg, tree.get('data.json'));
    const r = await db.mergeIn(remote);
    changed ||= r.changed;
    const { merged } = r;

    // Files go up before data.json, so other devices never see a book they cannot fetch.
    const have = new Set(await db.keys('contents'));
    const missing = merged.books.filter((b) => have.has(b.id) && !tree.has(pathOf(b)) && !uploaded.has(b.id) && !skipped.has(b.title));
    for (const [i, b] of missing.entries()) {
      onStatus(`Uploading ${i + 1} of ${missing.length}`);
      if (await upload(cfg, b)) uploaded.add(b.id); else skipped.add(b.title);
    }
    const next = { app: 'page-repeat', version: FORMAT, ...merged };
    if (canonical(next) !== canonical(remote)
      && !await putFile(cfg, 'data.json', new Blob([JSON.stringify(next)]), 'Sync', tree.get('data.json'))) continue; // someone else synced: merge again

    const wanted = merged.books.filter((b) => !have.has(b.id) && tree.has(pathOf(b)));
    for (const [i, b] of wanted.entries()) {
      onStatus(`Downloading ${i + 1} of ${wanted.length}`);
      await download(cfg, b, tree.get(pathOf(b)));
    }
    const dead = new Set(merged.tomb.filter((t) => t.key.startsWith('books/')).map((t) => t.key.slice(6)));
    for (const [path, sha] of tree) {
      if (dead.has(/^files\/([^.]+)\./.exec(path)?.[1])) {
        await api(cfg, `/contents/${path}`, { method: 'DELETE', body: { message: 'Delete file', sha }, allow: [404, 409, 422] });
      }
    }
    return { changed, skipped: [...skipped] };
  }
  throw new SyncError('Another device is syncing right now. Try again in a minute');
}
