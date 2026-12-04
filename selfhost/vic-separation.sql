-- Vic-Trennung: DE- und Non-DE-Telegram-Leads im Bewerbungs-Pipeline
--
-- Einmalig in der SELFHOST-Instanz ausführen (Supabase → SQL Editor im Browser).
-- Die Migration ist idempotent und kann mehrfach ausgeführt werden.
--
-- - source:  'web' (Standard, bestehende Bewerbungen) | 'telegram' (erfasste Vics)
-- - region:  'de' (Standard, bestehende Bewerbungen)  | 'non_de'
-- - country: Land des Leads (z. B. 'Portugal'); für DE-Records leer
-- - called_at / calendly_sent_at: Pipeline-Stempel (Anruf, Termin-Link)

BEGIN;

ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'web';
ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS region text NOT NULL DEFAULT 'de';
ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS country text;
ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS called_at timestamptz;
ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS calendly_sent_at timestamptz;

ALTER TABLE public.applications DROP CONSTRAINT IF EXISTS applications_region_check;
ALTER TABLE public.applications
    ADD CONSTRAINT applications_region_check CHECK (region IN ('de', 'non_de'));

ALTER TABLE public.applications DROP CONSTRAINT IF EXISTS applications_source_check;
ALTER TABLE public.applications
    ADD CONSTRAINT applications_source_check CHECK (source IN ('web', 'telegram'));

COMMIT;