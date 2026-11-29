-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 016 · Ligas
-- ═══════════════════════════════════════════════════════════════════════════
--  Torneos, parte 5 (29-nov-2026). Una liga es un torneo (`tipo = 'liga'`)
--  que se juega en JORNADAS: el mismo día y hora cada semana (o cada dos),
--  todos contra todos dentro de su división, un partido por pareja por
--  jornada. Al final, una liguilla opcional con los mejores, que reusa las
--  llaves de las copas.
--
--  Los partidos de la liga se guardan como los de grupos (`fase = 'grupos'`,
--  `dia` = la jornada): así la tabla, los marcadores, mover partidos, la tele
--  y el ranking funcionan igual que en un torneo.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE torneos ADD COLUMN liga_cada INTEGER NOT NULL DEFAULT 7;        -- días entre jornadas
ALTER TABLE torneos ADD COLUMN liga_vueltas INTEGER NOT NULL DEFAULT 1;     -- 1 = sólo ida, 2 = ida y vuelta
ALTER TABLE torneos ADD COLUMN liga_liguilla INTEGER NOT NULL DEFAULT 4;    -- 0, 4 u 8 a la liguilla
ALTER TABLE torneos ADD COLUMN liga_turnos INTEGER NOT NULL DEFAULT 0;      -- turnos por jornada del calendario
