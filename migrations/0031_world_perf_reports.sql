-- D157: lag reports of TypeWorld. A person sends one only by pressing "Lag report"; it holds numbers measured by their browser (frame
-- times, graphics card, screen, recent world request times), never typed text or an IP address. Kept 30 days (the daily clean-up).
CREATE TABLE world_perf_reports (
  id TEXT PRIMARY KEY,
  -- the account or live guest that sent it (NULL: a visitor without a cookie); removed with the account
  owner_id TEXT,
  created_at TEXT NOT NULL,
  -- two-letter country and the Cloudflare data centre of the request, from Cloudflare's request data
  country TEXT,
  colo TEXT,
  -- the validated report (contracts WorldPerfReportSchema), JSON
  report TEXT NOT NULL
);
CREATE INDEX world_perf_reports_created ON world_perf_reports(created_at);
CREATE INDEX world_perf_reports_owner ON world_perf_reports(owner_id);
