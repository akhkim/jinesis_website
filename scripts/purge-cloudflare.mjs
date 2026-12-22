#!/usr/bin/env node
/**
 * Optional: purge the HTML pages from Cloudflare's cache after a rebuild so visitors see changes at once.
 * Does nothing unless CF_ZONE_ID, CF_API_TOKEN and SITE_URL are set.
 * The API token only needs the "Zone > Cache Purge" permission for this one zone.
 */
const { CF_ZONE_ID, CF_API_TOKEN, SITE_URL } = process.env;
if (!CF_ZONE_ID || !CF_API_TOKEN || !SITE_URL) process.exit(0);

const base = SITE_URL.replace(/\/+$/, '');
const files = [`${base}/`, `${base}/people/`];

const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(CF_ZONE_ID)}/purge_cache`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${CF_API_TOKEN}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ files }),
  signal: AbortSignal.timeout(15_000),
});
const body = await res.json().catch(() => ({}));
if (!res.ok || !body.success) {
  console.error('Cloudflare purge failed:', res.status, JSON.stringify(body.errors ?? body));
  process.exit(1);
}
console.log(`[build] purged ${files.length} URLs from Cloudflare`);
