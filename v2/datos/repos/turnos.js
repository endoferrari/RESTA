/**
 * DATOS · TURNOS Y CORTE
 * ─────────────────────────────────────────────────────────────────────────────
 * Abrir la caja, ver cómo va el turno, y cerrarlo contando el dinero.
 *
 * Los números NO se calculan aquí: se juntan los tickets y los pagos del turno y se le
 * pasan a `nucleo/corte.js`, que es cálculo puro y está probado. Este archivo
 * sólo consulta y guarda.
 */

import { base, enTransaccion } from '../conexion.js';
import { calcularCorte, loMasVendido } from '../../nucleo/corte.js';
import { buscarTicket } from './cobro.js';
import { buscarCuenta } from './cuentas.js';
import { anotarEvento } from './eventos.js';
import { leerAjuste } from './ajustes.js';

const hoy = () => new Date().toLocaleDateString('sv-SE');   // AAAA-MM-DD

function armar(fila) {
  if (!fila) return null;
  return {
    id: fila.id,
    fecha: fila.fecha,
    abierto: fila.abierto,
    abiertoPor: fila.abierto_nom,
    fondo: fila.fondo,
    cerrado: fila.cerrado,
    cerradoPor: fila.cerrado_nom,
    efectivoContado: fila.efectivo_contado,
    diferencia: fila.diferencia,
    notas: fila.notas,
    estaAbierto: fila.cerrado === null,
  };
}

/* ── Abrir y consultar ─────────────────────────────────────────────────── */

export function turnoAbierto() {
  return armar(base().prepare('SELECT * FROM turnos WHERE cerrado IS NULL').get());
}

export function buscarTurno(id) {
  return armar(base().prepare('SELECT * FROM turnos WHERE id = ?').get(id));
}

export function ultimosTurnos(cuantos = 20) {
  return base()
    .prepare('SELECT * FROM turnos ORDER BY id DESC LIMIT ?')
    .all(cuantos)
    .map(armar);
}

/**
 * Abre la caja.
 * El fondo es el dinero que se deja para dar cambio. Si no se anota, al
 * final del turno no hay contra qué comparar lo que se contó.
 */
export function abrirTurno({ fondo = null, usuario }) {
  return enTransaccion(() => {
    if (turnoAbierto()) {
      throw new Error('Ya hay un turno abierto. Ciérralo antes de abrir otro.');
    }

    const cantidad = fondo === null
      ? Number(leerAjuste('turno.fondo_sugerido', '0'))
      : Math.trunc(fondo);

    if (!Number.isInteger(cantidad) || cantidad < 0) {
      throw new Error('El fondo de caja no es una cantidad válida.');
    }

    const r = base().prepare(`
      INSERT INTO turnos (fecha, abierto_por, abierto_nom, fondo)
      VALUES (?, ?, ?, ?)
    `).run(hoy(), usuario?.id ?? null, usuario?.nombre ?? null, cantidad);

    const id = Number(r.lastInsertRowid);
    anotarEvento({ tipo: 'turno.abrir', referencia: `turno:${id}`, usuario, detalle: { fondo: cantidad } });

    return buscarTurno(id);
  });
}

/* ── El corte ──────────────────────────────────────────────────────────── */

/** Los tickets de un turno, con todo lo que el corte necesita. */
function ticketsDelTurno(turnoId) {
  return base()
    .prepare('SELECT folio FROM tickets WHERE turno_id = ? ORDER BY folio')
    .all(turnoId)
    .map((t) => buscarTicket(t.folio));
}

/** Los renglones vendidos en el turno, para saber qué se fue más. */
function lineasDelTurno(turnoId) {
  return base().prepare(`
    SELECT l.nombre, l.cant, l.precio, l.cortesia
      FROM lineas l
      JOIN cuentas c  ON c.id = l.cuenta_id
      JOIN tickets t  ON t.cuenta_id = c.id AND t.anulado = 0
     WHERE t.turno_id = ?
  `).all(turnoId).map((l) => ({ ...l, cortesia: l.cortesia === 1 }));
}

/**
 * Las cuentas que se cancelaron durante el turno, con su motivo.
 *
 * Salen de la bitácora (el evento de cada cancelación) y no del estado de la
 * cuenta HOY: una incobrable que se revive y se cobra semanas después dejó de
 * estar cancelada, pero esa noche sí se canceló, y el corte de esa noche —ya
 * firmado— tiene que seguir diciendo lo mismo. Para lo de antes da igual:
 * cada cancelación siempre dejó su evento en el mismo momento.
 *
 * Qué cae en el turno se decide por el ORDEN de la bitácora (entre el evento
 * que abrió la caja y el que la cerró), no por la hora: la hora va al
 * segundo, y una cancelación en el mismo segundo en que se cerró una caja y
 * se abrió la siguiente salía en los dos cortes. Si a un turno le faltaran
 * esos eventos, se usa la hora como antes.
 */
function canceladasDelTurno(turno) {
  const ref = `turno:${turno.id}`;
  const abrio = base().prepare(
    "SELECT min(id) AS id FROM eventos WHERE tipo = 'turno.abrir' AND referencia = ?",
  ).get(ref).id;
  const cerro = turno.cerrado ? base().prepare(
    "SELECT max(id) AS id FROM eventos WHERE tipo = 'turno.cerrar' AND referencia = ?",
  ).get(ref).id : null;

  const porOrden = abrio != null && (cerro != null || !turno.cerrado);
  const filas = porOrden
    ? base().prepare(`
        SELECT referencia, momento, usuario_nom, detalle FROM eventos
         WHERE tipo = 'cuenta.cancelar' AND id > ? AND id < ?
         ORDER BY id
      `).all(abrio, cerro ?? Number.MAX_SAFE_INTEGER)
    : base().prepare(`
        SELECT referencia, momento, usuario_nom, detalle FROM eventos
         WHERE tipo = 'cuenta.cancelar' AND momento >= ? AND momento <= ?
         ORDER BY id
      `).all(turno.abierto, turno.cerrado ?? '9999-12-31');

  return filas.map((e) => {
    const d = e.detalle ? JSON.parse(e.detalle) : {};
    return {
      nombre: d.nombre ?? '',
      motivo: d.motivo ?? null,
      // Cuánto se dejó de cobrar quedó anotado en la cancelación.
      total: d.seIba ?? 0,
      usuario: e.usuario_nom ?? null,
      momento: e.momento,
      incobrable: Boolean(d.incobrable),
    };
  });
}

/**
 * Los pagos que ENTRARON en el turno: es lo que hay en el cajón.
 *
 * Dos clases:
 *   · los que traen su turno (todos desde la migración 027);
 *   · los viejos, o los que se cobraron con la caja cerrada, que no traen
 *     turno: cuentan en el turno donde se cerró su cuenta, como siempre se
 *     contaron. Así ningún corte anterior a las cuentas por cobrar cambia.
 *
 * Los de cuentas canceladas no cuentan (desde la 2.1.6 no se puede cancelar
 * una cuenta con pagos; esto cuida lo que haya quedado de antes).
 */
function pagosDelTurno(turnoId) {
  const filas = base().prepare(`
    SELECT p.id, p.cuenta_id, p.metodo, p.monto, p.cambio, p.momento, p.cobrado_nom,
           c.nombre, c.estado, c.apartada
      FROM pagos p JOIN cuentas c ON c.id = p.cuenta_id
     WHERE p.turno_id = ? AND c.estado <> 'cancelada'
    UNION ALL
    SELECT p.id, p.cuenta_id, p.metodo, p.monto, p.cambio, p.momento, p.cobrado_nom,
           c.nombre, c.estado, c.apartada
      FROM pagos p JOIN cuentas c ON c.id = p.cuenta_id
     WHERE p.turno_id IS NULL AND c.estado <> 'cancelada'
       AND p.cuenta_id IN (SELECT cuenta_id FROM tickets WHERE turno_id = ? AND anulado = 0)
     ORDER BY 1
  `).all(turnoId, turnoId);

  // Cómo está HOY cada cuenta con abonos que no se cerró en este turno, para
  // que el corte diga «sigue apartada» o «se terminó de cobrar el día tal».
  const ticketDe = base().prepare(`
    SELECT folio, turno_id FROM tickets WHERE cuenta_id = ? AND anulado = 0 ORDER BY folio DESC LIMIT 1
  `);
  return filas.map((p) => {
    const t = p.estado === 'cobrada' ? ticketDe.get(p.cuenta_id) : null;
    return {
      id: p.id,
      cuentaId: p.cuenta_id,
      nombre: p.nombre,
      metodo: p.metodo,
      monto: p.monto,
      cambio: p.cambio,
      momento: p.momento,
      cobradoPor: p.cobrado_nom,
      cuenta: {
        estado: p.estado === 'abierta' && p.apartada ? 'apartada' : p.estado,
        folio: t?.folio ?? null,
        turnoId: t?.turno_id ?? null,
      },
    };
  });
}

/** Las apartadas de ahora mismo: no estorban para cerrar, pero se dicen. */
function porCobrarAhora() {
  const filas = base().prepare(`
    SELECT id FROM cuentas WHERE estado = 'abierta' AND apartada IS NOT NULL
  `).all();
  const debe = filas.reduce((s, f) => s + Math.max(0, buscarCuenta(f.id).totales.restante), 0);
  return { cuantas: filas.length, debe };
}

/**
 * EL CORTE del turno.
 * Se puede pedir en cualquier momento, con el turno abierto: sirve para ver
 * cómo va la noche sin tener que cerrar nada.
 */
export function corteDeTurno(turnoId) {
  const turno = buscarTurno(turnoId);
  if (!turno) throw new Error('Ese turno no existe.');

  const tickets = ticketsDelTurno(turnoId);

  // Las ventas salen de los tickets; el cajón, de los pagos que entraron.
  const numeros = calcularCorte({
    tickets,
    pagos: pagosDelTurno(turnoId),
    cancelados: canceladasDelTurno(turno),
    fondo: turno.fondo,
    efectivoContado: turno.efectivoContado,
  });

  // La lista se saca UNA vez y se corta en dos: el papel lleva los diez
  // primeros —el rollo cuesta— y la pantalla los enseña todos, que es lo que
  // pidió Rosendo para saber qué se movió en el turno.
  //
  // Sale de los renglones de los tickets, NO de los movimientos de almacén:
  // el almacén sólo sigue 17 productos y aquí tienen que salir los 137.
  const vendido = loMasVendido(lineasDelTurno(turnoId), Infinity);

  return {
    turno,
    ...numeros,
    vendido,
    masVendido: vendido.slice(0, 10),
    // Las mesas que siguen abiertas: si se cierra el turno con cuentas
    // abiertas, ese dinero todavía no ha entrado y hay que saberlo. Las
    // apartadas no cuentan aquí: ya se sabe que no van a pagar hoy.
    cuentasAbiertas: mesasAbiertas(),
    porCobrar: porCobrarAhora(),
  };
}

/** Las mesas de Mesas: abiertas y no apartadas. */
function mesasAbiertas() {
  return base()
    .prepare(`SELECT count(*) AS total FROM cuentas WHERE estado = 'abierta' AND apartada IS NULL`)
    .get().total;
}

/* ── Cerrar ────────────────────────────────────────────────────────────── */

/**
 * Cierra el turno.
 *
 * Se exige contar el efectivo. No es burocracia: es el único momento del día
 * en que se puede descubrir un faltante mientras todavía se sabe quién estuvo
 * en la caja.
 *
 * Si quedan mesas abiertas, no se cierra: ese dinero no ha entrado y el corte
 * saldría mal. Hay que cobrarlas o cancelarlas primero. Las apartadas en
 * «📌 Por cobrar» no detienen el cierre: lo que abonaron ya está en este
 * corte, y lo que deben se cobrará el día que regresen, en el turno de ese día.
 */
export function cerrarTurno({ turnoId, efectivoContado, notas = null, usuario }) {
  return enTransaccion(() => {
    const turno = buscarTurno(turnoId);
    if (!turno) throw new Error('Ese turno no existe.');
    if (!turno.estaAbierto) throw new Error('Ese turno ya estaba cerrado.');

    if (!Number.isInteger(efectivoContado) || efectivoContado < 0) {
      throw new Error('Cuenta el efectivo del cajón antes de cerrar.');
    }

    const abiertas = mesasAbiertas();

    if (abiertas > 0) {
      throw new Error(
        `Todavía hay ${abiertas} mesa(s) abierta(s). Cóbralas o cancélalas antes de cerrar el turno. ` +
        'Si alguna quedó a deber, apártala (📌 Apartar, en la cuenta).'
      );
    }

    const corte = corteDeTurno(turnoId);
    const diferencia = efectivoContado - corte.efectivoEsperado;

    base().prepare(`
      UPDATE turnos
         SET cerrado = datetime('now','localtime'),
             cerrado_por = ?, cerrado_nom = ?,
             efectivo_contado = ?, diferencia = ?, notas = ?
       WHERE id = ?
    `).run(usuario?.id ?? null, usuario?.nombre ?? null,
           efectivoContado, diferencia, notas, turnoId);

    anotarEvento({
      tipo: 'turno.cerrar', referencia: `turno:${turnoId}`, usuario,
      detalle: {
        fondo: turno.fondo,
        esperado: corte.efectivoEsperado,
        contado: efectivoContado,
        diferencia,
        tickets: corte.tickets,
        total: corte.total,
        // Lo que explica que «total» y lo que entró no den igual, y lo que se
        // quedó debiendo al cerrar: así queda en la bitácora de esa noche.
        entro: corte.entro,
        abonos: corte.abonos.monto,
        cobradoAntes: corte.cobradoAntes.monto,
        porCobrar: corte.porCobrar,
        notas,
      },
    });

    return corteDeTurno(turnoId);
  });
}

/**
 * Los tickets que se cobraron SIN turno abierto.
 *
 * No debería pasar —la caja se abre antes de vender— pero si alguien empieza
 * a cobrar sin abrir turno, ese dinero no aparecería en ningún corte y se
 * perdería de vista. Aquí se puede ver y arreglar.
 */
export function ticketsSinTurno() {
  return base()
    .prepare('SELECT folio FROM tickets WHERE turno_id IS NULL AND anulado = 0 ORDER BY folio')
    .all()
    .map((t) => buscarTicket(t.folio));
}
