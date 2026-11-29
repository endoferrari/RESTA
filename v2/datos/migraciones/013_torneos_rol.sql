-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 013 · El rol del torneo, en vivo
-- ═══════════════════════════════════════════════════════════════════════════
--  Torneos, parte 2 (29-nov-2026). Lo que hace falta para jugar el sábado:
--
--  · El turno que va y cuándo empezó DE VERDAD cada uno. Con eso los turnos
--    que siguen se recorren solos (la «hora real» del Excel del Fall Brawl),
--    y la tele y el mesero pueden contestar «¿a qué hora nos toca?».
--  · El desempate a mano, para cuando dos o más parejas quedan iguales en
--    ganados, diferencia, puntos a favor y duelo directo.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE torneos ADD COLUMN turno_actual INTEGER NOT NULL DEFAULT 0;
ALTER TABLE torneos ADD COLUMN turnos_reales TEXT NOT NULL DEFAULT '{}';   -- {turno: minuto del día}

ALTER TABLE torneos_parejas ADD COLUMN desempate INTEGER;
