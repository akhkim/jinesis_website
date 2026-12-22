#!/usr/bin/env node
/**
 * The only code in this project that touches the lab SQLite database.
 *
 * Reads a small whitelist of public fields from `adminbot_lab_members`, validates them,
 * downloads + re-encodes profile photos (EXIF stripped, Slack URLs never published), and writes:
 *   src/generated/people.json   (build input — only public fields)
 *   public/photos/<hash>.webp   (optimised photos)
 *
 * Security notes:
 *   - The DB is opened read-only. Nothing is ever written to it.
 *   - The SQL selects individual JSON paths; the raw `payload_json` never leaves SQLite,
 *     so private fields (emails, notes, locations, ...) cannot leak into the site.
 *   - Every URL is checked (http/https only) before it is rendered.
 *
 * Env:
 *   LAB_DB_PATH        path to the SQLite file (required)
 *   LAB_PI_ID          row id of the PI (default: zhijing-jin)
 *   PHOTO_HOSTS        comma list of allowed photo hosts (default: avatars.slack-edge.com,secure.gravatar.com)
 *   ALLOW_EMPTY        set to 1 to allow a build with zero members (default: refuse, keeps old site live)
 */
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdir, readdir, rm, writeFile, readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_JSON = path.join(ROOT, 'src/generated/people.json');
const PHOTO_DIR = path.join(ROOT, 'public/photos');

const DB_PATH = process.env.LAB_DB_PATH;
const PI_ID = process.env.LAB_PI_ID || 'zhijing-jin';
const PHOTO_HOSTS = (process.env.PHOTO_HOSTS || 'avatars.slack-edge.com,secure.gravatar.com')
  .split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const PHOTO_TIMEOUT_MS = 10_000;
const PHOTO_SIZE = 320; // px, square; covers the 160px PI photo at 2x

if (!DB_PATH) {
  console.error('LAB_DB_PATH is not set.');
  process.exit(1);
}

// ---------------------------------------------------------------- DB read

// Only these JSON paths are ever read. Add a field here deliberately, never `payload_json` itself.
const FIELDS = `
  id,
  json_extract(payload_json, '$.name')             AS name,
  json_extract(payload_json, '$.preferred_name')   AS preferred_name,
  json_extract(payload_json, '$.role')             AS role,
  json_extract(payload_json, '$.research_topics')  AS research_topics,
  json_extract(payload_json, '$.avatar_url')       AS avatar_url,
  json_extract(payload_json, '$.personal_website') AS website,
  json_extract(payload_json, '$.linkedin_url')     AS linkedin,
  json_extract(payload_json, '$.scholar_url')      AS scholar
`;

// Full members ("full" token in the comma separated member_type) with status active or part-time.
const MEMBERS_SQL = `
  SELECT ${FIELDS}
  FROM adminbot_lab_members
  WHERE json_valid(payload_json)
    AND id <> :pi
    AND (',' || replace(lower(coalesce(json_extract(payload_json, '$.member_type'), '')), ' ', '') || ',') LIKE '%,full,%'
    AND replace(replace(lower(trim(coalesce(json_extract(payload_json, '$.status'), ''))), '-', '_'), ' ', '_')
        IN ('active', 'part_time', 'parttime')
  ORDER BY
    coalesce(nullif(json_extract(payload_json, '$.joined_month'), ''), '9999-99') ASC,
    lower(coalesce(nullif(json_extract(payload_json, '$.preferred_name'), ''), json_extract(payload_json, '$.name'))) ASC
`;

const PI_SQL = `SELECT ${FIELDS} FROM adminbot_lab_members WHERE id = :pi AND json_valid(payload_json)`;

function openDb(file) {
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    db.exec('PRAGMA query_only = ON');
    db.prepare('SELECT 1 FROM adminbot_lab_members LIMIT 1').all();
    return db;
  } catch (err) {
    // A WAL database on a read-only mount cannot create its -shm file. Fall back to an
    // immutable open (SQLite will not look for WAL/locks); fine for a once-a-minute snapshot.
    const url = new URL('file:');
    url.pathname = path.resolve(file).replace(/\\/g, '/');
    url.searchParams.set('immutable', '1');
    console.warn(`Normal read-only open failed (${err.message}); retrying immutable.`);
    const db = new DatabaseSync(url, { readOnly: true });
    db.exec('PRAGMA query_only = ON');
    return db;
  }
}

// ---------------------------------------------------------------- validation

const str = (v, max = 300) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

function safeUrl(v) {
  let s = str(v, 500);
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s.replace(/^\/+/, '')}`; // "example.com" -> https
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function topics(v) {
  if (v == null) return [];
  let list = v;
  if (typeof v === 'string') {
    try { list = JSON.parse(v); } catch { list = v.split(/[,;]/); }
  }
  if (!Array.isArray(list)) list = [list];
  return list.map((t) => str(t, 80)).filter(Boolean).slice(0, 8);
}

const photoName = (url) => `${createHash('sha256').update(url).digest('hex').slice(0, 20)}.webp`;

// ---------------------------------------------------------------- photos

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

async function fetchPhoto(rawUrl) {
  const inline = /^data:image\/(jpeg|png|webp|gif);base64,/.exec(rawUrl);
  const url = inline ? rawUrl : safeUrl(rawUrl);
  if (!url) return null;
  if (inline) {
    if (url.length - inline[0].length > 4 * Math.ceil(MAX_PHOTO_BYTES / 3)) return null;
  } else {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !PHOTO_HOSTS.includes(u.hostname.toLowerCase())) {
      console.warn(`  photo host not allowed: ${u.hostname}`);
      return null;
    }
  }
  const file = photoName(url);
  const dest = path.join(PHOTO_DIR, file);
  if (await exists(dest)) return file; // URL unchanged -> photo unchanged

  try {
    let buf;
    if (inline) {
      const encoded = url.slice(inline[0].length);
      if (!encoded || encoded.length % 4 || /[^A-Za-z0-9+/=]/.test(encoded)) return null;
      buf = Buffer.from(encoded, 'base64');
      if (buf.length > MAX_PHOTO_BYTES || buf.toString('base64') !== encoded) return null;
      const info = await sharp(buf, { limitInputPixels: 40_000_000 }).metadata();
      if (info.format !== inline[1]) return null;
    } else {
      const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (!(res.headers.get('content-type') || '').startsWith('image/')) throw new Error('not an image');
      if (Number(res.headers.get('content-length') || 0) > MAX_PHOTO_BYTES) throw new Error('too large');
      buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_PHOTO_BYTES) throw new Error('too large');
    }
    // Re-encode: normalises format/size and drops all metadata (EXIF, GPS, ...).
    const out = await sharp(buf, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize(PHOTO_SIZE, PHOTO_SIZE, { fit: 'cover', position: 'attention' })
      .webp({ quality: 80 })
      .toBuffer();
    await writeFile(dest, out);
    return file;
  } catch (err) {
    console.warn(`  photo processing failed (${err.message}); using initials`);
    return null;
  }
}

// ---------------------------------------------------------------- main

function toPerson(row) {
  const name = str(row.preferred_name) || str(row.name);
  return {
    name,
    role: str(row.role, 120),
    areas: topics(row.research_topics),
    links: {
      website: safeUrl(row.website),
      linkedin: safeUrl(row.linkedin),
      scholar: safeUrl(row.scholar),
    },
    _avatar: row.avatar_url, // internal only, stripped before writing
  };
}

async function main() {
  const db = openDb(DB_PATH);
  let memberRows, piRow;
  try {
    memberRows = db.prepare(MEMBERS_SQL).all({ pi: PI_ID });
    piRow = db.prepare(PI_SQL).get({ pi: PI_ID });
  } finally {
    db.close();
  }

  const members = memberRows.map(toPerson).filter((p) => p.name);
  if (members.length === 0 && process.env.ALLOW_EMPTY !== '1') {
    console.error('Query returned 0 members; refusing to publish an empty People page (set ALLOW_EMPTY=1 to override).');
    process.exit(2);
  }

  await mkdir(PHOTO_DIR, { recursive: true });
  await mkdir(path.dirname(OUT_JSON), { recursive: true });

  const pi = piRow ? toPerson(piRow) : null;
  for (const p of [pi, ...members].filter(Boolean)) {
    p.photo = p._avatar ? await fetchPhoto(p._avatar) : null;
    delete p._avatar;
  }

  // Remove photos no longer referenced (e.g. member left, avatar changed).
  const used = new Set([pi, ...members].filter(Boolean).map((p) => p.photo).filter(Boolean));
  for (const f of await readdir(PHOTO_DIR)) {
    if (!used.has(f)) await rm(path.join(PHOTO_DIR, f), { force: true });
  }

  const data = {
    pi: pi && { photo: pi.photo, website: pi.links.website },
    members,
  };
  const json = `${JSON.stringify(data, null, 2)}\n`;
  const prev = await readFile(OUT_JSON, 'utf8').catch(() => '');
  if (prev !== json) await writeFile(OUT_JSON, json);
  console.log(`Synced ${members.length} members${pi ? ' + PI' : ''}${prev === json ? ' (no changes)' : ''}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
