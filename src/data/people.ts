/**
 * Typed access to the public member data produced by scripts/sync-people.mjs.
 * This file never touches the database; it only reads the whitelisted JSON projection.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

export interface Person {
  name: string;
  role: string;
  areas: string[];
  links: { website: string | null; linkedin: string | null; scholar: string | null };
  photo: string | null;
}

export interface Alumnus {
  name: string;
  href: string | null;
  role: string;
  years: string;
  next: string;
}

export interface PeopleData {
  pi: { photo: string | null; website: string | null } | null;
  members: Person[];
  alumni: Alumnus[];
}

export function loadPeople(): PeopleData {
  const file = path.resolve('src/generated/people.json');
  try {
    const data = JSON.parse(readFileSync(file, 'utf8')) as PeopleData;
    return { ...data, alumni: data.alumni ?? [] };
  } catch {
    throw new Error(`Missing ${file}. Run "npm run sync" (needs LAB_DB_PATH) before building.`);
  }
}

export const photoUrl = (file: string | null) => (file ? `/photos/${file}` : null);

export function initials(name: string): string {
  const w = name.replace(/[[\]]/g, '').trim().split(/\s+/);
  return ((w[0]?.[0] ?? '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
}
