-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 022 · La reserva que se repite cada semana
-- ═══════════════════════════════════════════════════════════════════════════
--  «Repetir cada semana» sólo dejaba la reserva MARCADA (`semanal`): la del
--  martes siguiente había que volver a hacerla a mano, y el día que se
--  olvidaba, la clase fija llegaba y su cancha estaba rentada.
--
--  Ahora se crean de una vez las reservas de las semanas que se pidan, y
--  `serie_id` (el id de la primera) las ata: así se puede cancelar «ésta y
--  todas las que siguen» de un solo toque cuando la clase se acaba.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE reservas_cancha ADD COLUMN serie_id INTEGER;
CREATE INDEX ix_reservas_serie ON reservas_cancha(serie_id);
