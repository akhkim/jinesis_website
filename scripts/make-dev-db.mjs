#!/usr/bin/env node
/**
 * Local development only: turn the pipe-delimited `local/sample_db.json` dump
 * (id|privilege_level|updated_at|payload_json) into a SQLite file with the same schema as production.
 *
 * Usage: node scripts/make-dev-db.mjs [input] [output]
 *   defaults: local/sample_db.json -> local/dev.sqlite
 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, rmSync } from 'node:fs';

const input = process.argv[2] || 'local/sample_db.json';
const output = process.argv[3] || 'local/dev.sqlite';

rmSync(output, { force: true });
const db = new DatabaseSync(output);
db.exec(`CREATE TABLE adminbot_lab_members (
  id TEXT PRIMARY KEY,
  privilege_level TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  payload_json TEXT NOT NULL
)`);
const insert = db.prepare('INSERT INTO adminbot_lab_members VALUES (?, ?, ?, ?)');
let n = 0;
for (const line of readFileSync(input, 'utf8').split(/\r?\n/)) {
  if (!line.trim()) continue;
  const [id, privilege, updated, ...rest] = line.split('|');
  insert.run(id, privilege, updated, rest.join('|'));
  n++;
}
db.close();
console.log(`Wrote ${n} rows to ${output}`);
