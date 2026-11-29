-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 011 · Las retas (todos contra todos)
-- ═══════════════════════════════════════════════════════════════════════════
--  Rosendo lo pidió el 29-nov-2026. Una reta aparta una o varias canchas un
--  rato (domingo de 2 a 5), los jugadores se anotan en WhatsApp con «yo», y
--  cada quien paga al llegar en su PROPIA cuenta: la reta es un renglón más
--  de esa cuenta, igual que la renta de una cancha. Así el cobro, el ticket
--  y el corte ya existentes la cobran sin cambios.
--
--  Las canchas de la reta se apartan con reservas normales (`reta_id`), para
--  que nadie pueda reservar encima y la agenda las enseñe.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE retas (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo          TEXT    NOT NULL,
  fecha           TEXT    NOT NULL,                  -- AAAA-MM-DD
  inicio          INTEGER NOT NULL,                  -- minuto del día
  fin             INTEGER NOT NULL,
  canchas         TEXT    NOT NULL DEFAULT '[]',     -- [1,2,3]
  max             INTEGER NOT NULL DEFAULT 18,
  formato         TEXT    NOT NULL DEFAULT 'individual' CHECK (formato IN ('individual','parejas')),
  partido         TEXT    NOT NULL DEFAULT 'tiempo'     CHECK (partido IN ('tiempo','puntos')),
  minutos         INTEGER NOT NULL DEFAULT 15,
  puntos          INTEGER NOT NULL DEFAULT 11,
  cobro           TEXT    NOT NULL DEFAULT 'fijo'       CHECK (cobro IN ('fijo','repartir')),
  precio          INTEGER NOT NULL DEFAULT 0,        -- centavos, si es precio fijo
  bebida          INTEGER NOT NULL DEFAULT 0 CHECK (bebida IN (0,1)),
  estado          TEXT    NOT NULL DEFAULT 'abierta'
                  CHECK (estado IN ('abierta','jugando','cerrada','cancelada')),
  ronda_actual    INTEGER NOT NULL DEFAULT 0,
  ronda_inicio_ms INTEGER,                           -- cuándo empezó la ronda que va
  motivo          TEXT,
  creada_por      INTEGER REFERENCES usuarios(id),
  creada_nom      TEXT,
  creada          TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE INDEX ix_retas_fecha ON retas(fecha);

-- Quién se anotó. Nada se borra: quien se baja queda como «baja».
CREATE TABLE retas_jugadores (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  reta_id       INTEGER NOT NULL REFERENCES retas(id),
  nombre        TEXT    NOT NULL,
  nombre_clave  TEXT    NOT NULL,                    -- sin acentos ni mayúsculas
  pareja        TEXT,                                -- en parejas fijas
  invitado_por  TEXT,                                -- en individual: «lo trajo Gordo»
  orden         INTEGER NOT NULL DEFAULT 0,          -- el orden en que se anotó
  estado        TEXT    NOT NULL DEFAULT 'dentro' CHECK (estado IN ('dentro','espera','baja')),
  llego         INTEGER NOT NULL DEFAULT 0 CHECK (llego IN (0,1)),
  llego_ms      INTEGER,
  cuenta_id     INTEGER REFERENCES cuentas(id),
  linea_id      INTEGER REFERENCES lineas(id),
  UNIQUE (reta_id, nombre_clave)
);

CREATE INDEX ix_retas_jugadores ON retas_jugadores(reta_id);

-- Los partidos. Los que todavía no tienen marcador se pueden rehacer (llegó
-- alguien tarde); los que ya tienen marcador no se tocan.
CREATE TABLE retas_partidos (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  reta_id   INTEGER NOT NULL REFERENCES retas(id),
  ronda     INTEGER NOT NULL,
  cancha    INTEGER NOT NULL,
  equipo1   TEXT    NOT NULL,                        -- ["Ana","Beto"]
  equipo2   TEXT    NOT NULL,
  puntos1   INTEGER,
  puntos2   INTEGER
);

CREATE INDEX ix_retas_partidos ON retas_partidos(reta_id, ronda);

ALTER TABLE reservas_cancha ADD COLUMN reta_id INTEGER REFERENCES retas(id);
