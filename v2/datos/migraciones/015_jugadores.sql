-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 015 · Los jugadores (para el ranking)
-- ═══════════════════════════════════════════════════════════════════════════
--  Torneos, parte 4 (29-nov-2026). El ranking se CALCULA siempre desde los
--  marcadores de retas y torneos —así nunca se descuadra—; aquí sólo se
--  guarda lo que caja decide a mano:
--
--  · El nivel con que empieza alguien nuevo («ése juega muy bien»: 4 ★).
--  · Que dos nombres son la misma persona («Carlos» = «Carlos Luna»), para
--    que su historial no quede partido en dos.
--
--  `clave` es el nombre sin acentos ni mayúsculas, la misma que usan las
--  retas. Nada se borra: separar una unión sólo vacía `unido_a`.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE jugadores (
  clave      TEXT    PRIMARY KEY,
  nombre     TEXT    NOT NULL,
  estrellas  INTEGER CHECK (estrellas BETWEEN 1 AND 5),
  unido_a    TEXT,                                    -- la clave de la persona «buena»
  cambiado   TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);
