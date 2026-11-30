-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 020 · El jugador que se va a media reta
-- ═══════════════════════════════════════════════════════════════════════════
--  Salió en la revisión del 30-nov-2026: quien ya llegó (y quizá ya pagó) no
--  se puede dar de baja, así que si se iba a la mitad seguía saliendo en
--  todas las rondas que faltaban y dejaba a tres jugadores esperándolo.
--
--  `se_fue` lo saca de las rondas SIN tocar su cuenta ni su pago: vino, jugó
--  lo que jugó y pagó (o debe) su reta. Si regresa, se le quita la marca.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE retas_jugadores ADD COLUMN se_fue INTEGER NOT NULL DEFAULT 0;
