-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 024 · La reta vista como «las canchas en vivo»
-- ═══════════════════════════════════════════════════════════════════════════
--  Rosendo lo pidió el 30-nov-2026, con un boceto que probó tocando: en una
--  reta libre quiere VER las canchas, poner a cada jugador en la suya, llevar
--  el marcador con − y ＋, y decidir quién sigue. No es torneo: por un pago
--  juegan todo lo que alcancen mientras dure la reta, y quién juega con quién
--  lo deciden él o ellos sobre la marcha.
--
--  `vivo` guarda ese tablero (texto JSON): quién está en qué lugar de cada
--  cancha, cuánto van, desde cuándo, y el orden de los que esperan. Se guarda
--  en la base y no en la pantalla para que la tablet, la caja y la tele vean
--  lo mismo, y para que un apagón no borre a media reta quién iba ganando.
--
--  Las retas con rondas de RESTA no lo usan: su tablero sale de la ronda.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE retas ADD COLUMN vivo TEXT;
