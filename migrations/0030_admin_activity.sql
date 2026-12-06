-- The admin activity report scans only the selected days.
CREATE INDEX owner_daily_day ON owner_daily(day, owner_id);
