-- D204: the acquisition tables of D139 (migration 0025) are dropped. Their rows were copied to the private events service on 2026-12-18
-- and the site's code no longer reads or writes them. Rollback: recreate them from 0025 (the rows live on in the service).
DROP TABLE IF EXISTS quora_conversions;
DROP TABLE IF EXISTS acq_events;
DROP TABLE IF EXISTS acq_attribution;
