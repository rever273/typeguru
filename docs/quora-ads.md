# Quora ads: sources, milestones and the Conversion API

TypeGuru can tell which advertisement or link brought a person who practises, and can report **one** conversion to Quora for people who arrive from a
Quora advertisement. Nothing here runs a campaign or spends money, and the practice itself never depends on it.

## What is stored

For a visitor who has not turned statistics off (the footer "Analytics choice"; Global Privacy Control counts as off):

| Where | What |
| --- | --- |
| Browser (`tg_attribution` in localStorage) | the first visit's `qclid`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` and the referring page (without its query), sent to our server once |
| `acq_attribution` | per owner (guest or account): the **first** touch (never overwritten) and the **last** marked touch, with times |
| `acq_events` | one row per owner and milestone: `landing_visit`, `practice_started`, `first_practice_completed`, `practice_5min`, `registration_completed`, `return_day_1`, `return_day_7` |
| `quora_conversions` | at most one row per owner: the queued conversion (event id, click id, time, status, tries) |

- Every practice start and completion is already a row of `key_lessons`; `practice_started` and `practice_completed` are recorded here as the **first**
  occurrence only (`practice_completed` is `first_practice_completed`).
- `practice_5min` is 5 minutes of **active typing time** (the sum of the lessons' active time over all layouts), not time with a tab open.
- `return_day_1` / `return_day_7`: a completed lesson on exactly the next / seventh local day after the first completed lesson.
- Turning statistics off deletes the person's rows and any conversion not yet sent (`DELETE /api/v1/attribution`); deleting the account deletes all of
  it. A sent conversion row stays until the 90-day sweep, so it is never sent twice. The rows of a guest that is cleaned up stay without any link to a person, and
  the daily Cron Trigger removes click ids and referrers from first touches older than 90 days (`sweepAcquisition`).
- "First completed lesson" means the owner's first completed lesson ever: a person who practised before being measured (or whose first touch arrived late)
  never counts as a first completion and never produces a conversion.
- A person without a row costs the lesson routes only primary-key lookups; the statements ride inside the existing batches (no extra round trip).

## The Quora conversion

- Trigger: the **first completed lesson** of an owner that has a `qclid` (the latest one is used, as Quora asks). Nothing is sent without a click id.
- Request: `POST https://api.quora.com/ads/v0/conversion` with `Authorization: Bearer <token>` and the body
  `{ account_id, conversion: { event_name: "GenerateLead", event_id, timestamp (µs), click_id }, user: {}, device: {} }`.
  No name, email, IP address, user agent, typed text or keystrokes are sent.
- Event type: `GenerateLead` (Quora's own event names; internal names such as `first_practice_completed` are not accepted by Quora).
  Change `QUORA_EVENT_NAME` in `apps/worker/src/quora.ts` if the account's conversion is set up with another type.
- The Quora Pixel is **not** installed (it would be another tracker). If it is ever added, it must send the same `event_id`
  (`quora_conversions.event_id`) so Quora counts the conversion once.
- Retries: three tries in the request that saved the lesson (after the response, via `waitUntil`), then the daily Cron Trigger retries (backoff 5 min to
  12 h) up to 6 tries in total; a conversion older than a week, or one Quora rejects as a bad request, is given up. A failure never affects the lesson.
  401/403 (a refused token) are retried until the week is over so a corrected secret still delivers.
- The token is a Workers secret: never in the browser, the repository, a response or a log line (a test checks the logs).

> The endpoint and field names above were taken from Quora's integration templates and third-party documentation; Quora's own help-centre page
> (`Conversion API Overview`) could not be read automatically. Verify them against it when setting up (see "Check" below).

## Set up (owner)

1. In Quora Ads Manager open the **Conversion API** tab of the account and generate an access token; note the numeric account id (Settings).
2. Add the secrets (this deploys a Worker version, so do it when a release is intended):

   ```powershell
   npx wrangler secret put QUORA_CONVERSION_API_TOKEN    # paste the token when asked
   npx wrangler secret put QUORA_ACCOUNT_ID              # the numeric account id
   ```

   Locally, put the two names in the git-ignored `.dev.vars`; tests use made-up values and never contact Quora.
3. **Apply migration 0025 to the remote database before the release** (`npx wrangler d1 migrations apply typeguru --remote`, with the owner's approval). The
   lesson routes write to its tables, so a Worker without them cannot save lessons; the deploy job stops when the remote history lacks a migration.
4. Switch off without removing the secrets: set `QUORA_CONVERSIONS` to `0` (a Worker variable). Removing either secret also disables it.

## Check

1. Open `https://typeguru.org/?utm_source=quora&utm_medium=cpc&utm_campaign=test&qclid=test_click_123`, finish a lesson, then read the queue
   (`SELECT status, attempts, last_http FROM quora_conversions`). A fake click id is accepted by our code; whether Quora credits it is Quora's decision.
2. In Ads Manager, the Conversion API tab shows the received events (it can take some time); a `GenerateLead` event should appear for the account.
3. Create (or pick) a **Generate Lead** conversion in Ads Manager and set it as the campaign's conversion goal / optimisation event. Real clicks carry
   `qclid` automatically once the account has a Conversion API token. The Ads Manager screens change, so use Quora's help centre for the exact clicks.
4. In TypeGuru, an account with the `admin` role (insert by hand: `INSERT INTO user_roles(user_id, role) VALUES ('<user id>', 'admin')`) sees the sources report
   at `/admin/acquisition`: visitors, started, first lesson done, 5 minutes, registered, visitors→practising, Day 1 / Day 7, by source and campaign and by
   date range, plus the Quora queue counts. Other people get the page of an unknown address.

Visitors who arrive with no label (typed address, bookmark) are counted from their first lesson, so bots that only open the home page cost nothing.
