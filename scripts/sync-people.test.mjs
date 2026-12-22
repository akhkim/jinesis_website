import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

test('sync inline profile photos without publishing raw data or excluded members', async t => {
  const dir = mkdtempSync('./.sync-test-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(dir + '/scripts');
  copyFileSync('scripts/sync-people.mjs', dir + '/scripts/sync-people.mjs');
  const img = sharp({ create: { width: 32, height: 40, channels: 3, background: 'red' } });
  const jpg = (await img.jpeg().toBuffer()).toString('base64');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>').toString('base64');
  const rows = ['jpeg;base64,'+jpg, 'png;base64,'+jpg, 'jpeg;base64,'+svg, 'jpeg;base64,!', 'jpeg;base64,'+jpg];
  writeFileSync(dir+'/rows', rows.map((src,i) => i+'|normal|2026-01-01|'+JSON.stringify({
    name:'Example '+i, status:i===4?'inactive':'active', member_type:'full', avatar_url:'data:image/'+src
  })).join('\n'));
  const db = dir+'/db';
  execFileSync(process.execPath,['scripts/make-dev-db.mjs',dir+'/rows',db]);
  execFileSync(process.execPath,[dir+'/scripts/sync-people.mjs'],{env:{...process.env,LAB_DB_PATH:db}});
  const json = readFileSync(dir+'/src/generated/people.json','utf8');
  assert.ok(!json.includes('base64'));
  const { members } = JSON.parse(json);
  assert.equal(members.length,4);
  assert.deepEqual(members.filter(m=>m.photo).map(m=>m.name), ['Example 0']);
  const meta = await sharp(dir+'/public/photos/'+members.find(m=>m.photo).photo).metadata();
  assert.deepEqual([meta.format,meta.width,meta.height],['webp',320,320]);
});
