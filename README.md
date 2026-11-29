# TypeGuru

A free touch-typing trainer for English and Russian layouts. The interface is available in English, Russian, Chinese and Spanish.
You learn the keyboard one letter at a time with **Key Builder**: short lessons of real words and
invented letter sequences, made only of the keys you have opened. A new letter opens when every open key is fast and accurate
enough. You do not need an account to practise; your progress, XP and statistics are kept for you on the server.

TypeGuru runs on Cloudflare Workers (Free plan), D1 and Workers Static Assets. The lesson method, the letter model and the
guided-lesson algorithm come from [keybr.com](https://www.keybr.com) (AGPL-3.0); see [Licence](#licence).

Status: pre-release, not deployed yet.

## Run it locally

Requirements: Node.js 22 (22.12 or later) and npm 10 or later. Nothing here talks to a Cloudflare account.

```powershell
npm ci
npm run db:migrate:local   # creates the local D1 database in .wrangler/state and applies migrations/
npm run dev                # Vite + the Worker (Miniflare, local D1) on http://127.0.0.1:5173
```

The page, the API (`/api/*`) and the static files share one origin. Open the address, finish a lesson,
then look at **Statistics** and **Settings**. The guest is a random id in the `tg_guest` cookie; clear the cookie and you are a
new guest. To start over, delete the `.wrangler` folder and run `npm run db:migrate:local` again.

Practice needs no configuration. To try **Log in** locally, create the git-ignored `.env` with your own keys (names in
`.dev.vars.example`) and run `npm run dev:vars`: it writes `.dev.vars` without printing any value (a fresh random session secret, a local
`APP_URL`, Cloudflare's always-pass Turnstile test keys). While `.dev.vars` exists, Wrangler and the Vite plugin ignore `.env`.
With `APP_ENV=development` no e-mail is sent: read the sign-in code with `npm run dev:mail -- you@example.com`. For Google, add
`{APP_URL}/api/auth/callback/google` as an authorised redirect URI of your OAuth client. `LOG_DB_META=1` logs the D1 rows read and
written by every API route.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | development server (Vite and the Worker on one origin) |
| `npm run build` | production build: `apps/web/dist/client` (the SPA) and `apps/web/dist/typeguru` (the Worker bundle) |
| `npm run typecheck` | TypeScript for all four packages |
| `npm test` | unit tests (`test:unit`) and Worker tests (`test:worker`) |
| `npm run test:unit` | the pure core: golden fixtures recorded from the original implementation, keybr rules |
| `npm run test:worker` | the API inside the Workers runtime with a local D1 database |
| `npm run dev:vars` | write `.dev.vars` from `.env` without printing values (local sign-in) |
| `npm run dev:mail -- <email>` | print the latest sign-in code the local dev server "sent" |
| `npm run db:migrate:local` | apply `migrations/` to the local database |

## Word lists

`node scripts/build-wordlist.mjs` rebuilds the English list and `node scripts/build-wordlist.mjs ru` the Russian one; the sources are
downloaded once into the git-ignored `var/` folder.

## Deploying your own copy

See [docs/deployment.md](docs/deployment.md). Set `OPERATOR_NAME` and `CONTACT_EMAIL` in `apps/web/src/config.ts` and review the privacy
policy and terms (`apps/web/src/pages/Legal.tsx`) for your own service.

## How it is built

See [docs/architecture.md](docs/architecture.md). In short: `packages/core` holds the lesson algorithms as pure functions,
`packages/contracts` the Zod schemas of the API, `apps/worker` the Hono Worker with D1, `apps/web` the React app.

## Privacy

No advertising or analytics trackers. Sign-in uses Cloudflare Turnstile, and Google sign-in and Resend email are optional authentication services. The server stores, for a guest, a hash of the random cookie id, the
typing settings and the facts of each finished lesson (speed and mistakes per letter and letter pair). It never stores what you type
outside the lesson text it gave you, and it stores no audio.

## Contact

rever273, ivan.sendmessage27@gmail.com

## Licence

TypeGuru is licensed under the [GNU Affero General Public License v3.0](LICENSE). Key Builder's letter model, blacklist and the
guided-lesson algorithm are taken from keybr.com, Copyright (C) keybr.com authors, AGPL-3.0; their licence text is kept in
`content/typing/keybr/LICENSE`. Other components, word lists and sounds are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). If you run a modified TypeGuru as a network service, the AGPL requires you to
offer its source code to its users.
