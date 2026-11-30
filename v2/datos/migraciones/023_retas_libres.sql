-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 023 · Retas donde los jugadores se organizan solos
-- ═══════════════════════════════════════════════════════════════════════════
--  Rosendo lo pidió el 30-nov-2026 al probar la 2.1.3: RESTA armaba las
--  rondas SIEMPRE (quién con quién, en qué cancha), y hay retas donde la
--  gente prefiere acomodarse sola, como cualquier tarde de juego. Lo que no
--  cambia es lo del bar: la lista, las llegadas y la cuenta de cada quien.
--
--  · `organiza`    'resta' = RESTA arma las rondas (lo de siempre);
--                  'libre' = se organizan ellos, no hay rondas.
--  · `marcadores`  1 = se llevan marcadores (tabla y ranking);
--                  0 = no se anota nada: sólo se juega y se cobra.
--
--  En una reta libre CON marcadores, caja anota cada partido cuando se lo
--  dictan (quién contra quién y cuánto quedaron): van a `retas_partidos`
--  igual que los de una ronda, así la tabla, la tele y el ranking no cambian.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE retas ADD COLUMN organiza TEXT NOT NULL DEFAULT 'resta' CHECK (organiza IN ('resta','libre'));
ALTER TABLE retas ADD COLUMN marcadores INTEGER NOT NULL DEFAULT 1 CHECK (marcadores IN (0,1));
