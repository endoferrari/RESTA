-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 017 · Clientes
-- ═══════════════════════════════════════════════════════════════════════════
--  Rosendo lo pidió el 29-nov-2026: una lista de contactos que se llene SOLA
--  con quien se anota a una reta, liga o torneo (lo que se pega de WhatsApp),
--  con quien reserva cancha y con quien abre una cuenta con su nombre; y
--  con eso, saber quién viene, cada cuánto, cuánto gasta y qué le gusta,
--  para invitarlo a los eventos y avisarle de cambios.
--
--  · `clave` = nombre + distintivo, sin acentos ni mayúsculas. Es única: dos
--    «Carlos» son el mismo hasta que alguien escribe «Carlos Luna» o
--    «Carlos (el alto)». Es lo que Rosendo pidió: el nombre y algo más.
--  · `telefono` = los 10 dígitos (o el número completo si es extranjero),
--    único también: si llega por WhatsApp con su número, es la misma persona.
--  · Las cuentas se ligan aparte (`clientes_cuentas`) porque la de una
--    pareja de torneo es de dos personas.
--  · Nada se borra: quien no es cliente («barra», «la del fondo») se archiva.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE clientes (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre         TEXT    NOT NULL,
  distintivo     TEXT,                               -- apellido, apodo, «el de la camioneta»
  clave          TEXT    NOT NULL UNIQUE,
  telefono       TEXT    UNIQUE,
  notas          TEXT,                               -- gustos, alergias, «siempre pide la mesa 4»
  cumple         TEXT,                               -- MM-DD
  acepta_avisos  INTEGER NOT NULL DEFAULT 1 CHECK (acepta_avisos IN (0,1)),
  archivado      INTEGER NOT NULL DEFAULT 0 CHECK (archivado IN (0,1)),
  origen         TEXT,                               -- de dónde salió: mesa, reta, torneo, liga, cancha, a mano
  creado         TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  cambiado       TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE clientes_cuentas (
  cliente_id  INTEGER NOT NULL REFERENCES clientes(id),
  cuenta_id   INTEGER NOT NULL REFERENCES cuentas(id),
  PRIMARY KEY (cliente_id, cuenta_id)
);
CREATE INDEX ix_clientes_cuentas ON clientes_cuentas(cuenta_id);

-- Las retas, torneos, ligas y reservas en que ha estado cada quien.
CREATE TABLE clientes_eventos (
  cliente_id  INTEGER NOT NULL REFERENCES clientes(id),
  tipo        TEXT    NOT NULL CHECK (tipo IN ('reta','torneo','liga','cancha')),
  referencia  INTEGER NOT NULL,
  fecha       TEXT    NOT NULL,
  PRIMARY KEY (cliente_id, tipo, referencia)
);
