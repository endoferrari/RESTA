/**
 * DATOS · LO VENDIDO HOY, CON CANTIDADES
 * ─────────────────────────────────────────────────────────────────────────────
 * La lista que pidió Rosendo: todo lo que salió en la noche, producto por
 * producto, con sus variantes, separando lo cobrado, lo que sigue en mesas
 * abiertas y lo de cortesía. Lo cancelado no cuenta.
 *
 * «HOY» ES LA NOCHE DEL BAR, NO EL DÍA DEL CALENDARIO. El bar cierra pasada
 * la medianoche: la cerveza de las 0:30 es de la noche del sábado, aunque el
 * calendario ya diga domingo. Por eso se cuenta por TURNO de caja, que es lo
 * que de verdad marca una noche:
 *
 *   1. el turno abierto, con las mesas que siguen abiertas;
 *   2. si no hay, el último turno de hoy (abierto o cerrado hoy: el del
 *      sábado que se cerró a las 2:30 del domingo es «el de hoy» el domingo);
 *   3. si hoy no hubo caja, el último turno que haya, dicho así en pantalla.
 *
 * Se puede escoger otro turno, o un día entero (todos los turnos que se
 * abrieron ese día, más lo cobrado ese día sin caja abierta, como lo
 * importado de la v1).
 *
 * Antes había un `vendidoHoy()` en el almacén que sacaba la cuenta de los
 * movimientos de inventario: sólo veía los ~17 productos que se controlan,
 * contaba por día de calendario, y una michelada salía como cerveza (porque
 * del refrigerador sale una cerveza). Aquí se lee de los RENGLONES de las
 * cuentas, que es lo que de verdad se vendió: salen los 137 productos.
 *
 * Los números los arma `agruparVendido()` (nucleo/corte.js), que es cálculo
 * puro y está probado. Este archivo sólo escoge el periodo y junta renglones.
 */

import { base } from '../conexion.js';
import { agruparVendido } from '../../nucleo/corte.js';
import { turnoAbierto, buscarTurno, ultimosTurnos } from './turnos.js';
import { listarFamilias } from './productos.js';
import { FAMILIA_CANCHA, FAMILIA_RENTA } from './canchas.js';
import { FAMILIA_RETA } from './retas.js';
import { FAMILIA_TORNEO } from './torneos.js';

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

function alto(mensaje, codigo = 400) {
  const e = new Error(mensaje);
  e.statusCode = codigo;
  return e;
}

/** El día de la laptop, en hora local (AAAA-MM-DD). */
const diaDe = (ahora) => new Date(ahora).toLocaleDateString('sv-SE');

/** «2026-11-29» → «sáb 29/11». */
function fechaCorta(fecha) {
  const [a, m, d] = String(fecha).split('-').map(Number);
  if (!a || !m || !d) return String(fecha ?? '');
  return `${DIAS[new Date(a, m - 1, d).getDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}

/** «2026-11-29 18:05:12» → «18:05». */
const horaDe = (momento) => String(momento ?? '').split(/[ T]/)[1]?.slice(0, 5) ?? '';

/** Cómo se llama un turno en los botones: «#12 · sáb 29/11 · abierto». */
function etiquetaTurno(t) {
  return `#${t.id} · ${fechaCorta(t.fecha)}${t.estaAbierto ? ' · abierto' : ''}`;
}

/* ── Qué noche se cuenta ───────────────────────────────────────────────── */

function turnosDelDia(fecha) {
  return base().prepare('SELECT id FROM turnos WHERE fecha = ? ORDER BY id').all(fecha)
    .map((t) => buscarTurno(t.id));
}

/**
 * Escoge el periodo. `motivo` dice por qué se escogió ése, para que la
 * pantalla lo diga con todas sus letras: no es lo mismo «el turno abierto»
 * que «hoy no se abrió la caja; esto es del último turno».
 */
function escogerPeriodo({ turnoId = null, fecha = null, ahora }) {
  if (turnoId != null) {
    const t = Number.isInteger(turnoId) ? buscarTurno(turnoId) : null;
    if (!t) throw alto('Ese turno no existe.', 404);
    return { tipo: 'turno', motivo: 'elegido', fecha: t.fecha, turnos: [t] };
  }

  if (fecha != null) {
    const [a, m, d] = String(fecha).split('-').map(Number);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha)) || new Date(a, m - 1, d).toLocaleDateString('sv-SE') !== fecha) {
      throw alto('Elige un día que exista.');
    }
    return { tipo: 'dia', motivo: 'dia', fecha, turnos: turnosDelDia(fecha) };
  }

  const abierto = turnoAbierto();
  if (abierto) return { tipo: 'turno', motivo: 'abierto', fecha: abierto.fecha, turnos: [abierto] };

  // «De hoy» es el que se abrió hoy o el que se CERRÓ hoy: el turno del
  // sábado que se cerró a las 2:30 del domingo es lo de anoche, y el domingo
  // a mediodía es justo lo que se quiere ver para hacer el pedido.
  const hoy = diaDe(ahora);
  const deHoy = base().prepare(`
    SELECT id FROM turnos WHERE fecha = ? OR substr(cerrado, 1, 10) = ? ORDER BY id DESC LIMIT 1
  `).get(hoy, hoy);
  if (deHoy) {
    const t = buscarTurno(deHoy.id);
    return { tipo: 'turno', motivo: 'hoy', fecha: t.fecha, turnos: [t] };
  }

  const [ultimo] = ultimosTurnos(1);
  if (ultimo) return { tipo: 'turno', motivo: 'ultimo', fecha: ultimo.fecha, turnos: [ultimo] };

  // Nunca se ha abierto la caja: lo cobrado hoy sin turno.
  return { tipo: 'dia', motivo: 'sin-turnos', fecha: hoy, turnos: [] };
}

/** El título y la nota que se leen arriba de la lista y en el papel. */
function describir(p) {
  const [t] = p.turnos;
  if (p.tipo === 'turno') {
    const titulo = `Turno #${t.id} · ${fechaCorta(t.fecha)}`;
    const desde = `abrió ${t.abiertoPor ?? '—'} a las ${horaDe(t.abierto)}`;
    const hasta = t.cerrado ? `, cerró ${t.cerradoPor ?? '—'} a las ${horaDe(t.cerrado)}` : '';
    const nota = {
      abierto: `Turno abierto: ${desde}. Lo de las mesas abiertas todavía puede cambiar.`,
      hoy: `La caja de hoy ya se cerró: ${desde}${hasta}.`,
      ultimo: `Hoy no se ha abierto la caja: esto es del último turno (${desde}${hasta}).`,
      elegido: `${desde[0].toUpperCase()}${desde.slice(1)}${hasta}.`,
    }[p.motivo];
    return { titulo, nota };
  }
  const cuantos = p.turnos.length;
  return {
    titulo: `Día ${fechaCorta(p.fecha)}`,
    nota: p.motivo === 'sin-turnos'
      ? 'Todavía no se ha abierto la caja nunca: esto es lo cobrado hoy.'
      : cuantos === 0
        ? 'Ese día no se abrió la caja: sólo sale lo que se cobró sin turno.'
        : `${cuantos === 1 ? 'El turno' : `Los ${cuantos} turnos`} que se ${cuantos === 1 ? 'abrió' : 'abrieron'} ese día${
          p.conMesasAbiertas ? ', con las mesas que siguen abiertas' : ''}.`,
  };
}

/* ── Los renglones ─────────────────────────────────────────────────────── */

/** Las familias que no son de la carta: los renglones que pone Canchas. */
const FAMILIAS_DE_CANCHAS = [
  { clave: FAMILIA_CANCHA, nombre: 'Canchas', emoji: '🏓' },
  { clave: FAMILIA_RETA, nombre: 'Retas', emoji: '🏆' },
  { clave: FAMILIA_TORNEO, nombre: 'Torneos y ligas', emoji: '🏅' },
];

/**
 * Un renglón de la base, como lo cuenta `agruparVendido()`.
 *
 * Los de la carta se juntan por producto, y su detalle es la respuesta del
 * submenú. Los que pone Canchas no tienen producto y su nombre o su detalle
 * dicen otra cosa, así que se acomodan aquí:
 *   · la renta de una cancha se llama «Cancha 2 · 1½ h» y cambia con el
 *     reloj: todas son «Renta de cancha», y la variante es la cancha;
 *   · la renta de palas va con las canchas;
 *   · la reta y el torneo traen la fecha en el detalle: no se desglosan.
 */
function comoSeCuenta(l, abierta) {
  const comun = { cant: l.cant, cortesia: l.cortesia === 1, abierta, icono: l.icono, detalle: l.detalle };

  if (l.familia === FAMILIA_CANCHA) {
    return { ...comun, familia: FAMILIA_CANCHA, clave: 'renta-cancha', nombre: 'Renta de cancha',
      detalle: String(l.nombre).split(' · ')[0] };
  }
  if (l.familia === FAMILIA_RENTA) {
    return { ...comun, familia: FAMILIA_CANCHA, clave: `n:${FAMILIA_RENTA}:${l.nombre}`, nombre: l.nombre, conVariantes: false };
  }
  if (l.producto_id == null) {
    const deCanchas = [FAMILIA_RETA, FAMILIA_TORNEO].includes(l.familia);
    return { ...comun, familia: l.familia, clave: `n:${l.familia ?? ''}:${l.nombre}`, nombre: l.nombre, conVariantes: !deCanchas };
  }
  return { ...comun, familia: l.familia, clave: `p:${l.producto_id}`, nombre: l.nombre };
}

const COLUMNAS = 'l.producto_id, l.nombre, l.icono, l.familia, l.detalle, l.cant, l.cortesia, l.cuenta_id';

/**
 * Los renglones cobrados del periodo: los de las cuentas cuyo ticket (no
 * anulado) quedó en sus turnos. Un ticket anulado reabre la cuenta: sus
 * renglones cuentan cuando se vuelva a cobrar, no dos veces.
 */
function cobradas(periodo) {
  const ids = periodo.turnos.map((t) => t.id);
  const filas = ids.length ? base().prepare(`
    SELECT ${COLUMNAS} FROM lineas l
      JOIN tickets t ON t.cuenta_id = l.cuenta_id AND t.anulado = 0
     WHERE t.turno_id IN (${ids.map(() => '?').join(', ')})
     ORDER BY l.id
  `).all(...ids) : [];

  // Un día entero incluye lo que se cobró ese día sin caja abierta (y lo
  // importado de la v1, que no sabía de turnos): si no, nunca saldría.
  if (periodo.tipo === 'dia') {
    filas.push(...base().prepare(`
      SELECT ${COLUMNAS} FROM lineas l
        JOIN tickets t ON t.cuenta_id = l.cuenta_id AND t.anulado = 0
       WHERE t.turno_id IS NULL AND t.fecha = ?
       ORDER BY l.id
    `).all(periodo.fecha));
  }
  return filas;
}

/** Lo anotado en las mesas que siguen abiertas: ya salió, falta cobrarlo. */
function deMesasAbiertas() {
  return base().prepare(`
    SELECT ${COLUMNAS} FROM lineas l
      JOIN cuentas c ON c.id = l.cuenta_id
     WHERE c.estado = 'abierta'
     ORDER BY l.id
  `).all();
}

/* ── Lo vendido ────────────────────────────────────────────────────────── */

/**
 * LO VENDIDO, listo para pintar o imprimir.
 *
 * @param turnoId  un turno en particular (los botones de la pantalla)
 * @param fecha    un día entero, AAAA-MM-DD
 * @param ahora    la hora de la laptop; las pruebas le ponen la que necesitan
 */
export function loVendido({ turnoId = null, fecha = null, ahora = Date.now() } = {}) {
  const periodo = escogerPeriodo({ turnoId, fecha, ahora });

  // Las mesas abiertas son del turno abierto: es el que las va a cobrar. Un
  // turno ya cerrado no tiene mesas abiertas (no se deja cerrar con ellas).
  const abierto = turnoAbierto();
  periodo.conMesasAbiertas = !!abierto && periodo.turnos.some((t) => t.id === abierto.id);

  const deTickets = cobradas(periodo);
  const deMesas = periodo.conMesasAbiertas ? deMesasAbiertas() : [];
  const lineas = [
    ...deTickets.map((l) => comoSeCuenta(l, false)),
    ...deMesas.map((l) => comoSeCuenta(l, true)),
  ];

  // Inactivas también: una familia que se apagó hoy en la tarde sigue
  // teniendo lo que vendió en la noche.
  const familias = [...listarFamilias({ soloActivas: false }), ...FAMILIAS_DE_CANCHAS];

  // Mesas abiertas sin caja abierta: no son de ningún turno todavía. Se dice
  // cuántas, para que nadie crea que lo anotado ahí se perdió.
  const mesasSinTurno = abierto ? 0
    : base().prepare("SELECT count(*) AS n FROM cuentas WHERE estado = 'abierta'").get().n;

  return {
    periodo: { ...periodo, ...describir(periodo) },
    cuentas: {
      cobradas: new Set(deTickets.map((l) => l.cuenta_id)).size,
      abiertas: new Set(deMesas.map((l) => l.cuenta_id)).size,
    },
    mesasSinTurno,
    ...agruparVendido(lineas, familias),
    // Para escoger otra noche sin otra vuelta al servidor.
    turnosRecientes: ultimosTurnos(14).map((t) => ({ ...t, etiqueta: etiquetaTurno(t) })),
  };
}
