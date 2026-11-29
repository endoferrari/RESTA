-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 010 · Las canchas de pickleball
-- ═══════════════════════════════════════════════════════════════════════════
--  Rosendo lo pidió el 29-nov-2026: tres canchas que se rentan por tiempo,
--  ligadas a una cuenta normal de RESTA para que la renta, las palas y lo
--  que consuman del bar se cobren juntos, en un solo ticket.
--
--  DECISIONES QUE VIVEN EN ESTE ESQUEMA:
--
--  · La renta de la cancha es un RENGLÓN de la cuenta (`linea_id`), con su
--    precio calculado por el servidor. Así el cobro, los pagos por partes,
--    el ticket y el corte que ya existen la cobran sin saber que es una
--    cancha. Es el único renglón cuyo precio se recalcula mientras la cuenta
--    está abierta: lo actualiza el reloj, nunca la tablet.
--
--  · Las horas planeadas van en MINUTOS DEL DÍA (1080 = 18:00); los momentos
--    reales (cuándo empezaron, cuándo terminaron) en milisegundos de reloj.
--    Lo planeado se compara entre sí; lo real se resta para saber cuánto
--    jugaron, aunque crucen la medianoche.
--
--  · `fin` vacío = tiempo libre: juegan hasta que terminen.
--
--  · Nada se borra. Quien no llegó queda como «no_llego»; quien canceló,
--    «cancelada», con motivo. Así se sabe quién aparta y no viene.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE reservas_cancha (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha            TEXT    NOT NULL,                 -- AAAA-MM-DD
  cancha           INTEGER NOT NULL CHECK (cancha >= 1),
  inicio           INTEGER NOT NULL,                 -- minuto del día
  fin              INTEGER,                          -- null = tiempo libre

  nombre           TEXT    NOT NULL,
  telefono         TEXT    NOT NULL DEFAULT '',
  -- El teléfono sólo con dígitos: así «443 123 4567» y «4431234567» son el
  -- mismo cliente frecuente.
  telefono_clave   TEXT    NOT NULL DEFAULT '',

  estado           TEXT    NOT NULL DEFAULT 'reservada'
                   CHECK (estado IN ('reservada','jugando','terminada','cobrada','no_llego','cancelada')),

  empezo_ms        INTEGER,                          -- cuándo empezaron de verdad
  termino_ms       INTEGER,                          -- cuándo dijeron «ya terminamos»
  -- Cuántos minutos llevaba el reloj al detenerse cuando «seguir contando»
  -- está apagado. Se guarda para que el cobro no cambie después.
  minutos_jugados  INTEGER,

  -- Los precios y reglas con los que EMPEZARON a jugar. Si a media noche se
  -- suben los precios, quien ya está en la cancha paga lo que se le dijo,
  -- igual que una cerveza anotada no cambia de precio.
  config_usada     TEXT,

  cuenta_id        INTEGER REFERENCES cuentas(id),
  linea_id         INTEGER REFERENCES lineas(id),

  promo_nombre     TEXT,
  promo_pct        INTEGER CHECK (promo_pct IS NULL OR (promo_pct BETWEEN 1 AND 100)),
  promo_motivo     TEXT,

  palas_prestadas   INTEGER NOT NULL DEFAULT 0,
  palas_rentadas    INTEGER NOT NULL DEFAULT 0,
  palas_devueltas   INTEGER NOT NULL DEFAULT 0,
  pelotas_prestadas INTEGER NOT NULL DEFAULT 0,
  pelotas_devueltas INTEGER NOT NULL DEFAULT 0,

  -- Los avisos del reloj que ya salieron (minutos jugados), para no repetirlos
  avisos_dados     TEXT    NOT NULL DEFAULT '[]',

  semanal          INTEGER NOT NULL DEFAULT 0 CHECK (semanal IN (0,1)),
  motivo           TEXT,                             -- por qué se canceló

  creada_por       INTEGER REFERENCES usuarios(id),
  creada_nom       TEXT,
  creada           TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  version          INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX ix_reservas_fecha    ON reservas_cancha(fecha, cancha);
CREATE INDEX ix_reservas_estado   ON reservas_cancha(estado);
CREATE INDEX ix_reservas_cuenta   ON reservas_cancha(cuenta_id);
CREATE INDEX ix_reservas_telefono ON reservas_cancha(telefono_clave);

-- Cuando alguien se pasa a otra cancha a media partida, aquí queda de cuál
-- a cuál y a qué hora. El reloj NO se reinicia: se cobra todo lo jugado.
CREATE TABLE tramos_cancha (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  reserva_id  INTEGER NOT NULL REFERENCES reservas_cancha(id),
  cancha      INTEGER NOT NULL,
  desde_ms    INTEGER NOT NULL,
  hasta_ms    INTEGER NOT NULL
);

CREATE INDEX ix_tramos_reserva ON tramos_cancha(reserva_id);

INSERT OR IGNORE INTO ajustes (clave, valor) VALUES
  -- '1' = se enseñan las canchas · '0' = el botón de arranque ni aparece.
  ('canchas.activo', '1'),
  -- Precios, forma de cobrar, avisos, palas, promociones y nombres.
  -- Vacío = la configuración de fábrica (nucleo/canchas.js).
  ('canchas.config', '');
