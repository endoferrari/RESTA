-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 014 · Las copas del domingo y la hora meta
-- ═══════════════════════════════════════════════════════════════════════════
--  Torneos, parte 3 (29-nov-2026).
--
--  · La hora meta de cada día: Rosendo quiere que el domingo acabe a la
--    1 de la tarde «para que se vayan a sus casas». RESTA compara lo
--    planeado contra la meta y dice qué mover (empezar antes o turnos más
--    cortos). Vacía = sin meta.
--  · La hora real de los turnos de las copas, aparte de la del primer día:
--    el turno 1 del domingo no es el turno 1 del sábado.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE torneos ADD COLUMN meta1 INTEGER;                               -- minuto del día
ALTER TABLE torneos ADD COLUMN meta2 INTEGER;
ALTER TABLE torneos ADD COLUMN turnos_reales2 TEXT NOT NULL DEFAULT '{}';
