# Deployment notes

The site runs at https://typeguru.org (a Worker custom domain; the workers.dev address is switched off). Deployments and remote migrations
need the owner's approval.

After a release that changes public pages, run `node scripts/indexnow.mjs`. In the Cloudflare dashboard keep "Always Use HTTPS" on for the zone
and redirect `www` to the apex with a Redirect Rule.

## CI and production configuration

GitHub Actions runs installation, typechecking, unit tests, Worker tests and build on pull requests and pushes to `main`. Pull requests do not receive deployment secrets. Deployment is disabled unless the repository variable `TYPEGURU_DEPLOY_ENABLED` is explicitly set to `true`; only a successful `main` push can deploy. The deploy job compares migration names in order and checks the configured operational schema baseline; missing, reordered or unknown history and changes to that baseline stop deployment. The history check does not verify the contents of already applied public migration files, so those files must remain immutable and require review. Migrations remain a separate, reviewed operation. The token therefore also needs D1 read access. After the first deployment and domain are approved, configure the `production` environment secret `CLOUDFLARE_API_TOKEN` with only the necessary Worker deployment rights and repository variables `CLOUDFLARE_ACCOUNT_ID` and `TYPEGURU_D1_DATABASE_ID`. Protect that environment as appropriate. Never put production keys in the repository. The deployment build records the commit SHA in the source link.

The release script injects the D1 ID and `APP_URL=https://typeguru.org` into the ignored generated Worker configuration; it leaves `APP_ENV` unset. The checked-in configuration retains a placeholder D1 ID for local work. Before any deployment, explicitly apply and verify **all committed migrations** in order against the intended database; do not run remote migrations during local development. This site's CI selects the `required` baseline policy. A separate clean installation without that baseline must explicitly select `TYPEGURU_OPERATOR_BASELINE=none` in its own deployment workflow; an invalid or mismatched policy fails closed. A schema change may require a coordinated application rollback. `wrangler secret put` deploys a Worker version, so first setting secrets is part of the first-deployment approval, not a harmless preliminary step.

## Mail

Resend sends the sign-in codes from `typeguru.org` (the domain verified in Resend). Mail sent to the domain is received by Resend and
read in its dashboard; it is not forwarded, and received mail counts against the same daily quota of the Free plan as sign-in codes. The
public contact address of the site is therefore an ordinary mailbox (`CONTACT_EMAIL`).

## Secrets of the Worker

Set with `wrangler secret put`: `BETTER_AUTH_SECRET` (a new random value of 32 characters or more), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
`RESEND_API_KEY`, `EMAIL_FROM`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`. Never set `APP_ENV` in production.
Optional, for Quora ad conversions: `QUORA_CONVERSION_API_TOKEN` and `QUORA_ACCOUNT_ID` (see [quora-ads.md](quora-ads.md); `QUORA_CONVERSIONS=0` switches it off).
Migration 0025 must be applied before the Worker that uses it: the lesson routes write to its tables.

Page security headers (CSP and others) are in `apps/web/public/_headers`; a new external script or image host must be added there.

Migration 0012 re-creates the state, daily and board tables with a language column: apply it together with this Worker version; a Worker from
before it cannot run on the new schema.

## Backups and recovery

These commands require an already prepared production config containing the real D1 ID; the checked-in placeholder is not suitable. D1 Time Travel on the Free plan provides a seven-day recovery window; check the current [Cloudflare documentation](https://developers.cloudflare.com/d1/reference/time-travel/) and account status. Record a bookmark before a migration using `npx wrangler d1 time-travel info typeguru --config apps/web/dist/typeguru/wrangler.json`; inspect `--help` before use. Restoring overwrites database state and needs explicit approval. Test recovery on a separate database and verify data and application compatibility.

For an independent export, use a secure, access-controlled location outside the repository: `npx wrangler d1 export typeguru --remote --config apps/web/dist/typeguru/wrangler.json --output <secure-backup-path.sql>`. Exports contain private user data; encrypt and control access, retention and deletion. A D1 export and D1 Time Travel do **not** back up the chat Durable Object. No separate chat recovery procedure is currently configured. Recovery time has not yet been measured; perform and time a restore rehearsal before setting an RTO.

To roll back application code after approval, inspect `npx wrangler deployments list` and use `npx wrangler rollback <version-id>` with the appropriate production configuration. This does not roll back D1, Durable Object data or external services. Check schema compatibility and verify the application after rollback.

Do not roll back directly to a Worker from before the 0009 compact format after it has written data. Older code cannot read v2 fact strings or compressed reports, and older code derives guest owners using a different hash length. Use a compatible transition Worker or a separately designed and verified conversion and owner-id migration before reverting. Issued text discarded by finished lessons cannot be reconstructed; restoring a backup would also discard subsequent changes unless they are reconciled. Migration 0009's SQL rollback alone does not solve these application and data compatibility issues.

## First deployment checklist

1. Fill in `OPERATOR_NAME` and `CONTACT_EMAIL` in `apps/web/src/config.ts` (the deploy script refuses to run without them), approve the privacy policy and terms (`apps/web/src/pages/Legal.tsx`), and obtain approval for the first public push. Commit with the GitHub noreply address as author.
2. Verify all local migrations (0001 to 0014) and tests. Obtain approval before applying remote migrations and performing the first deployment. First deploy to workers.dev with its matching `APP_URL`; build with `VITE_SOURCE_REVISION` set to the exact published commit SHA and verify the source link, then create production secrets without exposing their values.
3. Set the workers.dev callback `https://<worker-hostname>/api/auth/callback/google` and production callback `https://typeguru.org/api/auth/callback/google` in Google Console, add the exact hostnames to Turnstile, and add the Resend-provided records for `mail.typeguru.org`. The owner performs or approves these account and DNS changes. Avoid changes to existing email records.
4. Obtain separate approval for the domain binding; configure the apex, HTTPS and `www` redirect. Switch `APP_URL` to the final origin and test OAuth, email, Turnstile, chat and Top. Submit the sitemap to Search Console when ownership and deployment are ready.
5. Measure actual Worker CPU for the routes in `docs/capacity.md` and rehearse backup and recovery. Do not claim the release is verified before these checks.


## Watching usage on the Free plan

| Where | What to look at |
| --- | --- |
| Cloudflare dashboard, Workers & Pages, the Worker, Metrics | requests per day (100,000), CPU time p50/p99 (10 ms), errors |
| Dashboard, Storage & Databases, D1, the database, Metrics | rows read (5,000,000 a day), rows written (100,000 a day), database size (500 MB) |
| Dashboard, Durable Objects, Metrics | requests, rows read and written, duration (the chat room) |
| Workers Logs (Worker, Observability, Logs) | one line per day from the clean-up (`"cleanup": {...}`), errors; `npx wrangler tail` for live lines |
| Resend dashboard | mails sent today (100 a day, 3,000 a month) |

The clean-up job reports the database size every day and warns in the logs at 70% and 90% of 500 MB.

## Thresholds

- **70% of any quota or of the database size: plan.** Read `docs/capacity.md`, look at which resource it is.
- **90%: act.** Options in order of cost: shorten the guest retention or raise the clean-up budget (`apps/worker/src/cleanup.ts`); shrink what is stored per lesson
  (`docs/capacity.md`, levers); move to Workers Paid (the owner's decision, it lifts the daily quotas and the 10 ms CPU limit); shard (not prepared, not needed
  before the measurements say so).
- Over a daily quota the operation fails until 00:00 UTC; practice keeps working in the browser and results wait in the local queue.

## Cron Trigger

`wrangler.jsonc` has one Cron Trigger (`17 3 * * *`) for the clean-up. A Free account may have 5. Logs are enabled for the lines the code writes only
(`observability.logs.invocation_logs` is off, so ordinary requests do not use the free log events).

Before applying migration 0017, count active guest owners (`kind = 'guest'`, `merged_into IS NULL`, `deleting_at IS NULL`). Its one-off backfill is limited to 1,000 active guests; the migration fails closed above that limit. For a larger installation, prepare and verify a resumable paged backfill before deploying this migration. Guest lesson completion also updates one indexed Level projection; account and guest request costs should be remeasured against the Free limits for the actual traffic before deployment.

Since 0017 guest rows of the Level board have no `user` row. Any orphan clean-up of `leaderboard` (such as the one described in the header of 0006) must keep them: add `AND substr(seed, 1, 1) <> 'g'` to its condition.

Migration 0018 backfills Level averages for up to 1,000 leaderboard rows; count them before applying it. Above that threshold the migration stops and requires a tested, resumable paged backfill.
