-- Index Bout wrestler lookups (e.g. /api/parent/matches).
CREATE INDEX IF NOT EXISTS "Bout_redId_idx" ON "Bout"("redId");
CREATE INDEX IF NOT EXISTS "Bout_greenId_idx" ON "Bout"("greenId");
