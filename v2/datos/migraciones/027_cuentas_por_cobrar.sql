-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 027 · Cuentas por cobrar
-- ═══════════════════════════════════════════════════════════════════════════
--  Rosendo, 30-nov-2026: las cuentas que quedan sin pagar se guardan «hasta
--  que regresa el cliente o hasta finalizar la cuenta, ya sea por el cobro o
--  incobrable, y apartarla por si algún día regresa poder revivirla y hacer
--  el cobro».
--
--  TRES COSAS QUE HACE ESTA MIGRACIÓN:
--
--  1. «Apartar» una cuenta. Sigue siendo una cuenta ABIERTA (estado
--     'abierta'): el CHECK de `estado` no se toca, porque cambiarlo en SQLite
--     obliga a reconstruir la tabla con meses de ventas adentro. Lo que la
--     aparta es una columna aparte, `apartada`, con el momento en que se
--     apartó. Mientras la tenga, no sale en Mesas, no estorba para cerrar el
--     turno, y no se le puede anotar ni cobrar.
--
--  2. El candado del nombre («no puede haber dos Mesa 4 abiertas») deja
--     fuera a las apartadas. La «Mesa 4» que quedó a deber el sábado no puede
--     impedir que el domingo se siente otra gente en la mesa 4.
--
--  3. Cada pago sabe en qué turno ENTRÓ (`pagos.turno_id`). Hasta hoy el
--     corte sumaba los pagos de los tickets del turno, y un ticket nace sólo
--     cuando la cuenta se liquida. Con cuentas apartadas eso ya no alcanza:
--     tres amigos pagan su parte en efectivo el sábado, el cuarto se va
--     debiendo y paga el miércoles. El efectivo de los tres entró al cajón
--     del SÁBADO, y el corte del sábado tiene que pedirlo ahí.
--
--     Se guarda el turno y no se deduce comparando horas: un turno que se
--     cierra a las 02:00:00 y otro que se abre en ese mismo segundo dejarían
--     un pago de las 02:00:00 en los dos cortes.
--
--  Lo que ya había NO cambia de corte: los pagos viejos se quedan con
--  `turno_id` NULL, y un pago sin turno se sigue contando en el turno donde
--  se cerró su cuenta, que es justo como se contaba antes.
-- ═══════════════════════════════════════════════════════════════════════════


-- ── 1. Apartar ───────────────────────────────────────────────────────────
ALTER TABLE cuentas ADD COLUMN apartada        TEXT;   -- cuándo se apartó; NULL = no está apartada
ALTER TABLE cuentas ADD COLUMN apartada_motivo TEXT;   -- «quedó a deber», «fue al cajero»…
ALTER TABLE cuentas ADD COLUMN apartada_por    INTEGER REFERENCES usuarios(id);
ALTER TABLE cuentas ADD COLUMN apartada_nom    TEXT;   -- copia del nombre, por si se da de baja
-- Quién debe, tal como lo escribió la caja. La ficha del cliente se liga
-- aparte (clientes_cuentas); esto es la nota de la caja, aunque no haya ficha.
ALTER TABLE cuentas ADD COLUMN debe_nombre     TEXT;
ALTER TABLE cuentas ADD COLUMN debe_telefono   TEXT;

-- Incobrable: se canceló porque se lo tomaron y se fueron sin pagar. Va en
-- la lista de «por cobrar» por si algún día regresan; se puede revivir.
ALTER TABLE cuentas ADD COLUMN incobrable INTEGER NOT NULL DEFAULT 0 CHECK (incobrable IN (0,1));

CREATE INDEX ix_cuentas_apartada ON cuentas(apartada) WHERE apartada IS NOT NULL;


-- ── 2. El candado del nombre, sin las apartadas ──────────────────────────
DROP INDEX ix_cuentas_abierta;
CREATE UNIQUE INDEX ix_cuentas_abierta
  ON cuentas(nombre_clave) WHERE estado = 'abierta' AND apartada IS NULL;


-- ── 3. En qué turno entró cada pago ──────────────────────────────────────
ALTER TABLE pagos ADD COLUMN turno_id INTEGER REFERENCES turnos(id);
CREATE INDEX ix_pagos_turno ON pagos(turno_id);

-- Los abonos de las mesas que están abiertas AHORA, hechos con la caja de
-- ahora abierta, son de este turno. Antes se iban a contar donde se cerrara
-- la cuenta, que siempre era este mismo turno (no se podía cerrar con mesas
-- abiertas); marcarlos ya deja el corte igual y los protege si la mesa se
-- aparta esta misma noche.
UPDATE pagos
   SET turno_id = (SELECT id FROM turnos WHERE cerrado IS NULL)
 WHERE turno_id IS NULL
   AND cuenta_id IN (SELECT id FROM cuentas WHERE estado = 'abierta')
   AND momento >= (SELECT abierto FROM turnos WHERE cerrado IS NULL);


-- ── Las que ya se habían ido sin pagar ───────────────────────────────────
-- Se cancelaron con «se lo tomaron» y debían algo: también son por cobrar.
UPDATE cuentas
   SET incobrable = 1
 WHERE estado = 'cancelada'
   AND id IN (SELECT CAST(referencia AS INTEGER) FROM eventos
               WHERE tipo = 'cuenta.cancelar'
                 AND json_extract(detalle, '$.seConsumio') = 1
                 AND json_extract(detalle, '$.seIba') > 0);
