-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 012 · Torneos y ligas
-- ═══════════════════════════════════════════════════════════════════════════
--  Rosendo lo pidió el 29-nov-2026, con el Excel del Fall Brawl (que ya se
--  jugó de verdad) como modelo: parejas inscritas, grupos el sábado, copas
--  Oro/Plata/Bronce el domingo.
--
--  La inscripción se cobra igual que la reta: cada pareja tiene su cuenta
--  («Torneo · Ana y Beto») con un renglón 🏅 (`familia = 'torneos'`), y lo
--  que consuman se suma ahí. Así el cobro, el ticket y el corte la cobran sin
--  saber que es un torneo.
--
--  Los premios, lo que incluye la inscripción y los gastos se guardan como
--  JSON porque cada torneo los define distinto («playera + kit», «medallas»)
--  y no se suman en SQL: los suma `nucleo/torneos.js`, en centavos.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE torneos (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre           TEXT    NOT NULL,
  tipo             TEXT    NOT NULL DEFAULT 'torneo' CHECK (tipo IN ('torneo','liga')),
  categoria        TEXT,                               -- «Mixto», «Varonil 3.5»…
  fecha1           TEXT    NOT NULL,                   -- AAAA-MM-DD · grupos
  inicio1          INTEGER NOT NULL,                   -- minuto del día
  minutos1         INTEGER NOT NULL DEFAULT 20,        -- lo que dura cada turno
  fecha2           TEXT,                               -- las copas (vacío = mismo día)
  inicio2          INTEGER,
  minutos2         INTEGER NOT NULL DEFAULT 25,
  canchas          TEXT    NOT NULL DEFAULT '[1,2,3]',
  max_parejas      INTEGER NOT NULL DEFAULT 20,
  grupos           INTEGER,                            -- cuántos grupos (vacío = la recomendada)
  cuota            INTEGER NOT NULL DEFAULT 0,         -- centavos por pareja
  incluye          TEXT    NOT NULL DEFAULT '[]',      -- [{nombre, costo, por}]
  premios          TEXT    NOT NULL DEFAULT '{"oro":[],"plata":[],"bronce":[]}',
  otros            TEXT    NOT NULL DEFAULT '[]',      -- [{nombre, monto}]
  contar_renta     INTEGER NOT NULL DEFAULT 1 CHECK (contar_renta IN (0,1)),
  consumo_persona  INTEGER NOT NULL DEFAULT 0,         -- centavos
  margen           INTEGER NOT NULL DEFAULT 60,        -- % del bar
  estado           TEXT    NOT NULL DEFAULT 'inscripcion'
                   CHECK (estado IN ('inscripcion','grupos','copas','cerrado','cancelado')),
  motivo           TEXT,
  creada_por       INTEGER REFERENCES usuarios(id),
  creada_nom       TEXT,
  creada           TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE INDEX ix_torneos_fecha ON torneos(fecha1);

-- Las parejas. Nada se borra: la que se baja queda como «baja».
CREATE TABLE torneos_parejas (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  torneo_id     INTEGER NOT NULL REFERENCES torneos(id),
  jugador1      TEXT    NOT NULL,
  jugador2      TEXT    NOT NULL DEFAULT '',
  clave         TEXT    NOT NULL,                      -- los dos nombres, sin acentos y en orden
  nivel         INTEGER NOT NULL DEFAULT 3 CHECK (nivel BETWEEN 1 AND 5),
  grupo         INTEGER,
  orden         INTEGER NOT NULL DEFAULT 0,
  estado        TEXT    NOT NULL DEFAULT 'inscrita' CHECK (estado IN ('inscrita','baja')),
  cuenta_id     INTEGER REFERENCES cuentas(id),
  linea_id      INTEGER REFERENCES lineas(id),
  UNIQUE (torneo_id, clave)
);

CREATE INDEX ix_torneos_parejas ON torneos_parejas(torneo_id);

-- Los partidos (los llena el rol del sábado y las copas del domingo).
CREATE TABLE torneos_partidos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  torneo_id  INTEGER NOT NULL REFERENCES torneos(id),
  fase       TEXT    NOT NULL CHECK (fase IN ('grupos','oro','plata','bronce','liga')),
  ronda      TEXT,                                     -- «cuartos», «semis», «final»…
  llave      INTEGER,                                  -- el lugar en el cuadro de la copa
  dia        INTEGER NOT NULL DEFAULT 1,
  turno      INTEGER,
  cancha     INTEGER,
  pareja_a   INTEGER REFERENCES torneos_parejas(id),
  pareja_b   INTEGER REFERENCES torneos_parejas(id),
  puntos_a   INTEGER,
  puntos_b   INTEGER
);

CREATE INDEX ix_torneos_partidos ON torneos_partidos(torneo_id, fase);

ALTER TABLE reservas_cancha ADD COLUMN torneo_id INTEGER REFERENCES torneos(id);
