# Jinesis Lab website

Static site built with [Astro](https://astro.build). Member data is read from the lab
SQLite DB (`adminbot_lab_members`) at build time, and the site rebuilds itself once a day when that data changes.

## Which members are shown

| | Rule |
|---|---|
| Members | `status` is `active` or `part_time`, any `member_type` except `alumni` |
| Order | `full` members first, then other types; each group by `joined_month`, then name |
| Card | `name`, first `role` (if several), up to 3 `research_topics` (split on `;` too), photo, and Website / LinkedIn / Scholar links if present |
| Alumni | `member_type` contains `alumni`; name links to website, else LinkedIn, else Google Scholar |
| Hidden | names or row ids listed in `src/hidden-members.json` are never shown (members or alumni) |
| PI card | photo and website from row `LAB_PI_ID` (default `zhijing-jin`) |

## Local development

Requires Node 22.13 or newer.

```sh
npm install
npm run dev-db                                   # local/sample_db.json -> local/dev.sqlite
LAB_DB_PATH=local/dev.sqlite npm run sync        # read the DB (re-run when data changes)
npm run dev                                      # http://localhost:4321, reloads on save
LAB_DB_PATH=local/dev.sqlite npm run build       # full build into dist/
npm run preview                                  # serve dist/
```

## Deployment (Docker)

The server's own Node version doesn't matter; everything runs in containers.

**First time:**

```sh
cp .env.example .env     # fill in LAB_DB_DIR, LAB_DB_FILE, LAB_DB_UID, LAB_DB_GID (id -u adminbot / id -g adminbot)
docker compose up -d --build
docker compose logs -f builder   # wait for "[build] live: releases/..."
```

**After pulling new code** (containers already running):

```sh
git pull
docker compose up -d --build     # rebuilds images, recreates changed containers
docker compose logs -f builder   # wait for "[build] live: releases/..."
docker image prune -f            # optional: remove old images
```

The current pages keep being served while the new build runs; they are swapped in only when the build
succeeds. The same command applies after editing `.env`. If you changed `LAB_DB_UID` / `LAB_DB_GID`, recreate
the site volume once instead: `docker compose down -v && docker compose up -d --build`.

To roll back code: `git checkout <previous-commit> && docker compose up -d --build`.

**Update the pages now** (instead of waiting for the daily check):

```sh
docker compose restart builder                                                    # rebuilds if the data changed
docker compose exec builder sh -c 'rm -f /srv/site/.fingerprint' && docker compose restart builder   # force a rebuild
```

**Other commands:**

```sh
docker compose ps                    # status
docker compose logs --tail 100 web   # web server logs
docker compose down                  # stop (built pages are kept)
```

## Project layout

```
scripts/sync-people.mjs     reads the DB -> src/generated/people.json + public/photos/ (only DB access)
scripts/build-loop.sh       builder container: sync -> build if changed -> swap in new pages
scripts/make-dev-db.mjs     sample dump -> local SQLite (dev only)
src/config.ts               external links, research areas
src/pages/                  index (home), people, 404
src/components/, layouts/   header, footer, member card, base layout
src/styles/global.css       styles (tokens from the design handover)
docker/                     builder + nginx images, nginx config
```
