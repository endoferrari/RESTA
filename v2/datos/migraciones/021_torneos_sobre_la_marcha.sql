-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 021 · Torneos y ligas: lo que pasa sobre la marcha
-- ═══════════════════════════════════════════════════════════════════════════
--  Tres cosas que salieron en la revisión del 30-nov-2026 y que Rosendo pidió
--  construir:
--
--  1. EL SUPLENTE NO HEREDA EL HISTORIAL. El ranking sacaba los nombres de la
--     pareja como está HOY: al cambiar a Beto (lesionado) por un suplente, al
--     suplente le aparecían los partidos que ganó Beto, y Beto desaparecía.
--     `nombres_a` / `nombres_b` guardan quién jugó DE VERDAD cada partido, en
--     el momento de anotar el marcador.
--
--  2. LA PAREJA QUE SE RETIRA A MEDIO TORNEO. `retirada` la marca, y los
--     partidos que le faltaban se dan por ganados al rival (`wo` = «walkover»:
--     cuentan para la tabla, pero no para el ranking de nadie, porque no se
--     jugaron).
--
--  3. POSPONER UNA JORNADA DE LIGA (lluvia, las canchas ocupadas). En
--     `liga_pausas` se apunta el número de la jornada que se recorrió: ésa y
--     todas las que siguen se juegan un periodo después. Es una lista porque
--     se puede posponer más de una vez.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE torneos_partidos ADD COLUMN nombres_a TEXT;
ALTER TABLE torneos_partidos ADD COLUMN nombres_b TEXT;
ALTER TABLE torneos_partidos ADD COLUMN wo INTEGER NOT NULL DEFAULT 0;
ALTER TABLE torneos_parejas  ADD COLUMN retirada INTEGER NOT NULL DEFAULT 0;
ALTER TABLE torneos          ADD COLUMN liga_pausas TEXT NOT NULL DEFAULT '[]';
