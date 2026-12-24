/**
 * DATOS · TORNEOS Y LIGAS
 * ─────────────────────────────────────────────────────────────────────────────
 * Parte 1: armar el torneo, inscribir y cobrar parejas, premios y
 * costo-beneficio. Lo que se calcula —cómo se arma según cuántas parejas
 * hay, los grupos, las cuentas— vive en `nucleo/torneos.js`; aquí sólo se
 * guarda y se lee.
 *
 * El momento se inyecta (`ahora`) igual que en canchas y retas.
 */

import { base, enTransaccion } from '../conexion.js';
import { anotarEvento } from './eventos.js';
import { abrirCuenta, quitarLinea, tocar, buscarCuenta, renombrarCuenta } from './cuentas.js';
import { leerConfig, minutoDelDia, hoyCanchas } from './canchas.js';
import { nivelesPorNombre } from './ranking.js';
import { registrarSinFallar, vincularCuenta, anotarEventoCliente } from './clientes.js';
import { taparTelefonos } from '../../nucleo/clientes.js';
import { estrellasDe } from '../../nucleo/ranking.js';
import { plano } from '../../nucleo/retas.js';
import { cobroDeCancha, diaDeLaSemana, textoHora, choqueCon, DIAS } from '../../nucleo/canchas.js';
import {
  opcionesEstructura, asignarGrupos, leerParejas, cuentasDelTorneo, premiosPorPorcentaje,
  partidosDeGrupos, armarRol, medirRol, tablaDeGrupo, horasDeTurnos,
  repartoDeCopas, clasificar, armarLlave, siguienteDeLlave, rolDeCopas, planDelDia,
  opcionesLiga, calendarioLiga, tamLiguilla, premiosPorDivision, podioDeLiga,
} from '../../nucleo/torneos.js';

export const FAMILIA_TORNEO = 'torneos';

function alto(mensaje) {
  const e = new Error(mensaje);
  e.statusCode = 400;
  return e;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function fechaTexto(fecha) {
  if (!fecha) return '';
  const [, m, d] = fecha.split('-').map(Number);
  return `${DIAS[diaDeLaSemana(fecha)].toLowerCase()} ${d} de ${MESES[m - 1]}`;
}

function sumarDias(fecha, dias) {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(a, m - 1, d + dias).toLocaleDateString('sv-SE');
}

/** La fecha de una jornada de la liga. */
/**
 * La fecha de una jornada de la liga. Cada jornada pospuesta (`ligaPausas`)
 * recorre un periodo a ésa y a todas las que siguen. La liguilla cuenta como
 * la jornada siguiente a la última.
 */
const fechaJornada = (t, j) => sumarDias(t.fecha1, ((j - 1) + (t.ligaPausas ?? []).filter((x) => x <= j).length) * t.ligaCada);

/* ── Leer ──────────────────────────────────────────────────────────────── */

const fila = (id) => base().prepare('SELECT * FROM torneos WHERE id = ?').get(id);

function comoTorneo(f) {
  return {
    id: f.id, nombre: f.nombre, tipo: f.tipo, categoria: f.categoria,
    fecha1: f.fecha1, inicio1: f.inicio1, minutos1: f.minutos1,
    fecha2: f.fecha2, inicio2: f.inicio2, minutos2: f.minutos2,
    canchas: JSON.parse(f.canchas), maxParejas: f.max_parejas, grupos: f.grupos,
    cuota: f.cuota, incluye: JSON.parse(f.incluye), premios: JSON.parse(f.premios),
    otros: JSON.parse(f.otros), contarRenta: f.contar_renta === 1,
    consumoPersona: f.consumo_persona, margen: f.margen,
    estado: f.estado, motivo: f.motivo, creadaPor: f.creada_nom,
    turnoActual: f.turno_actual, turnosReales: JSON.parse(f.turnos_reales || '{}'),
    turnosReales2: JSON.parse(f.turnos_reales2 || '{}'), meta1: f.meta1, meta2: f.meta2,
    ligaCada: f.liga_cada, ligaVueltas: f.liga_vueltas, ligaLiguilla: f.liga_liguilla, ligaTurnos: f.liga_turnos,
    ligaPausas: (() => { try { return JSON.parse(f.liga_pausas ?? '[]'); } catch { return []; } })(),
  };
}

function parejasDe(id) {
  return base().prepare(`
    SELECT p.*, l.precio AS linea_precio, l.cant AS linea_cant, l.pagado AS linea_pagada, l.cortesia AS linea_cortesia,
           c.estado AS cuenta_estado, c.descuento_valor AS cuenta_descuento,
           (SELECT COUNT(*) FROM pagos g WHERE g.cuenta_id = p.cuenta_id) AS abonos,
           (SELECT t.subtotal FROM tickets t WHERE t.cuenta_id = p.cuenta_id AND t.anulado = 0 ORDER BY t.id DESC LIMIT 1) AS t_subtotal,
           (SELECT t.consumo FROM tickets t WHERE t.cuenta_id = p.cuenta_id AND t.anulado = 0 ORDER BY t.id DESC LIMIT 1) AS t_consumo
      FROM torneos_parejas p
      LEFT JOIN lineas l ON l.id = p.linea_id
      LEFT JOIN cuentas c ON c.id = p.cuenta_id
     WHERE p.torneo_id = ?
     ORDER BY CASE p.estado WHEN 'inscrita' THEN 0 ELSE 1 END, p.orden, p.id
  `).all(id).map((p) => ({
    id: p.id, jugador1: p.jugador1, jugador2: p.jugador2,
    nombre: p.jugador2 ? `${p.jugador1} y ${p.jugador2}` : p.jugador1,
    nivel: p.nivel, grupo: p.grupo, estado: p.estado, desempate: p.desempate,
    cuentaId: p.cuenta_id, cuentaAbierta: p.cuenta_estado === 'abierta',
    precio: p.linea_precio ?? null,
    // «Pagó» = su cuenta ya se cobró, o al menos el renglón de la inscripción.
    // Sin renglón de inscripción no hay nada pagado, aunque su cuenta de
    // consumo esté cobrada (se dio de baja, pagó lo que bebió y volvió).
    pago: (p.cuenta_estado === 'cobrada' && p.linea_id != null) || p.linea_pagada === 1,
    cortesia: p.linea_cortesia === 1,
    // Se retiró a medio torneo: lo que le faltaba se dio por ganado al rival.
    retirada: p.retirada === 1,
    cuentaCancelada: p.cuenta_estado === 'cancelada',
    conAbonos: p.abonos > 0,
    // Lo que de verdad entró por la inscripción: sin la cortesía y con el
    // descuento de la cuenta repartido. Antes una cortesía sumaba $1,200 a
    // «cobrado» aunque entraran $0.
    cobradoReal: cobradoDeInscripcion(p),
  }));
}

function cobradoDeInscripcion(p) {
  if (!p.linea_id || p.linea_cortesia === 1) return 0;
  const bruto = (p.linea_precio ?? 0) * (p.linea_cant ?? 1);
  if (p.cuenta_estado === 'cobrada' && p.t_consumo > 0) return Math.round((bruto * p.t_subtotal) / p.t_consumo);
  if (p.cuenta_estado === 'cobrada') return 0;
  if (p.linea_pagada !== 1) return 0;
  // Pagada sola con «cada quien lo suyo» y la cuenta sigue abierta: el cobro
  // le quitó al renglón su parte del descuento (`totalDeSeleccion()`), así
  // que entró lo mismo que dirá el ticket al cerrarse: bruto × subtotal ÷
  // consumo. Antes contaba el renglón completo hasta que se cerraba la cuenta.
  if (p.cuenta_estado === 'abierta' && p.cuenta_descuento > 0) {
    const { consumo, subtotal } = buscarCuenta(p.cuenta_id).totales;
    return consumo > 0 ? Math.round((bruto * subtotal) / consumo) : 0;
  }
  return bruto;
}

/**
 * Cuándo se juega cada día con una estructura dada. Si las copas no tienen
 * fecha propia se juegan el mismo día, al terminar los grupos.
 */
function horario(t, est, turnosRol = null, turnosCopas = null) {
  if (!est) return null;
  if (t.tipo === 'liga') {
    // Cada jornada, el mismo horario; la liguilla, en su día (o una jornada después de la última).
    const turnos = turnosRol ?? est.turnos;
    const d1 = { fecha: t.fecha1, inicio: t.inicio1, fin: Math.min(topeDelDia(), t.inicio1 + turnos * t.minutos1), turnos, jornadas: est.jornadas };
    const turnos2 = t.ligaLiguilla ? (turnosCopas ?? est.turnosDomingo) : 0;
    const inicio2 = t.fecha2 ? (t.inicio2 ?? t.inicio1) : t.inicio1;
    const d2 = { fecha: t.fecha2 || fechaJornada(t, est.jornadas + 1), inicio: inicio2, fin: Math.min(topeDelDia(), inicio2 + turnos2 * t.minutos2), turnos: turnos2 };
    return { dia1: d1, dia2: d2 };
  }
  // Con el rol ya hecho, manda el rol: puede llevar un turno más que el mínimo.
  const turnos = turnosRol ?? est.turnos;
  const turnos2 = turnosCopas ?? est.turnosDomingo;
  const d1 = { fecha: t.fecha1, inicio: t.inicio1, fin: Math.min(topeDelDia(), t.inicio1 + turnos * t.minutos1) };
  const fecha2 = t.fecha2 || t.fecha1;
  const inicio2 = t.fecha2 ? (t.inicio2 ?? t.inicio1) : d1.fin;
  const d2 = { fecha: fecha2, inicio: inicio2, fin: Math.min(topeDelDia(), inicio2 + turnos2 * t.minutos2) };
  return { dia1: { ...d1, turnos }, dia2: { ...d2, turnos: turnos2 } };
}

/**
 * Lo que dejan de rentar las canchas del torneo, con los precios de la
 * configuración de canchas («sólo lo reservado», por hora). Es un costo
 * real: ese rato no se le puede rentar a nadie más.
 */
function rentaDe(t, est) {
  const h = horario(t, est);
  if (!h || !t.contarRenta) return 0;
  const cfg = { ...leerConfig(), modo: 'reserva', unidad: 60 };
  let total = 0;
  for (const d of [h.dia1, h.dia2]) {
    if (d.fin <= d.inicio) continue;
    const una = cobroDeCancha(cfg, { dia: diaDeLaSemana(d.fecha), inicio: d.inicio, fin: d.fin, jugados: d.fin - d.inicio }).total;
    // En la liga, el horario de la primera jornada se repite en todas.
    total += una * t.canchas.length * (d === h.dia1 && d.jornadas ? d.jornadas : 1);
  }
  return total;
}

function estructuraPara(t, n) {
  if (t.tipo === 'liga') {
    if (n < 4) return { opciones: [], elegida: null };
    const opciones = opcionesLiga(n, t.canchas.length, t.ligaVueltas, t.ligaLiguilla);
    const elegida = opciones.find((o) => o.grupos === t.grupos) ?? opciones.find((o) => o.recomendada) ?? null;
    return { opciones, elegida };
  }
  if (n < 6) return { opciones: [], elegida: null };
  const opciones = opcionesEstructura(n, t.canchas.length);
  const elegida = opciones.find((o) => o.grupos === t.grupos) ?? opciones.find((o) => o.recomendada) ?? null;
  return { opciones, elegida };
}

/**
 * Una liga que se juega sin liguilla (la pidió sin ella, o con tan pocas
 * parejas que la liguilla no dejaría a nadie fuera): gana la tabla, y con
 * divisiones cada una cobra su lista de premios (A Oro, B Plata, C Bronce…).
 */
const ligaSinLiguilla = (t, est) => t.tipo === 'liga' && Boolean(est) && !est.copas?.oro;

/** Cuántas veces se paga cada lista de premios; null = como en las copas. */
const vecesDePremios = (t, est) => (ligaSinLiguilla(t, est) ? premiosPorDivision(est.grupos) : null);

function dinero(t, n, est) {
  return cuentasDelTorneo({
    parejas: n, cuota: t.cuota, incluye: t.incluye, premios: t.premios, otros: t.otros, copas: est?.copas,
    veces: vecesDePremios(t, est),
    renta: rentaDe(t, est), consumoPersona: t.consumoPersona, margen: t.margen,
  });
}

function armar(f) {
  if (!f) return null;
  const t = comoTorneo(f);
  const parejas = parejasDe(t.id);
  const inscritas = parejas.filter((p) => p.estado === 'inscrita');
  const n = inscritas.length;

  // Con las inscritas, y con el cupo lleno: así se ve «cómo va» y «cómo quedaría».
  const ahora = estructuraPara(t, n);
  const lleno = estructuraPara(t, t.maxParejas);

  const grupos = [];
  for (const p of inscritas) {
    if (!p.grupo) continue;
    let g = grupos.find((x) => x.numero === p.grupo);
    if (!g) { g = { numero: p.grupo, letra: String.fromCharCode(64 + p.grupo), parejas: [] }; grupos.push(g); }
    g.parejas.push(p);
  }
  grupos.sort((a, b) => a.numero - b.numero);

  // El punto de equilibrio DE VERDAD: se prueba pareja por pareja. La cuenta
  // corta (costos fijos ÷ lo que deja cada cuota) decía «19 parejas» cuando
  // con 24 todavía perdía, porque con más parejas hay más copas con premio y
  // más horas de cancha: los «fijos» no son fijos.
  let equilibrio = null;
  for (let k = t.tipo === 'liga' ? 4 : 6; k <= 48; k++) {
    if (dinero(t, k, estructuraPara(t, k).elegida).utilidad >= 0) { equilibrio = k; break; }
  }

  const pagaron = inscritas.filter((p) => p.pago);
  const rol = rolDe(t, parejas, grupos);
  const est = ahora.elegida ?? lleno.elegida;
  const copas = copasDe(t, parejas, est, rol);
  // En una liga con calendario, las jornadas que cuentan son las que de verdad
  // tiene (una pareja que entró tarde puede haber agregado alguna al final).
  const estH = t.tipo === 'liga' && rol?.jornadas && est ? { ...est, jornadas: rol.jornadas } : est;
  const h = horario(t, estH, (t.tipo === 'liga' ? rol?.porJornada : rol?.turnos) ?? null, copas?.turnos ?? null);
  const final = finalDe(t, parejas, rol, copas);
  return {
    ...t,
    // La liga se juega sin liguilla: la pidió sin ella, o con las que quedan
    // (sin las retiradas) no dejaría a nadie fuera. Entonces se cierra con la
    // tabla. Antes, en el segundo caso, «Armar la liguilla» decía «cierra la
    // liga con la tabla»… y no había botón para cerrarla.
    sinLiguilla: t.tipo === 'liga' && !tamLiguilla(t.ligaLiguilla, n - parejas.filter((p) => p.estado === 'inscrita' && p.retirada).length),
    // Ya cerrado: quién ganó cada copa o división, y cuánto se le paga.
    campeones: final.campeones,
    premiosFinales: final.premios,
    fechaTexto: fechaTexto(t.fecha1),
    fecha2Texto: fechaTexto(t.fecha2),
    parejas,
    inscritas: n,
    estructura: ahora,
    estructuraLleno: lleno,
    horario: h,
    rol,
    copas,
    juego: juegoDe(t, rol, copas),
    // El plan de cada día contra su hora meta («que el domingo acabe a la 1»).
    plan: h ? {
      dia1: planDelDia({ inicio: h.dia1.inicio, minutos: t.minutos1, turnos: h.dia1.turnos, meta: t.meta1 }),
      dia2: planDelDia({ inicio: h.dia2.inicio, minutos: t.minutos2, turnos: h.dia2.turnos, meta: t.meta2 }),
    } : null,
    grupos,
    sinGrupo: inscritas.filter((p) => !p.grupo).length,
    conCuenta: inscritas.filter((p) => p.cuentaId).length,
    pagaron: pagaron.length,
    cobrado: inscritas.reduce((s, p) => s + p.cobradoReal, 0),
    // Lo calcula el servidor, renglón por renglón: la pantalla multiplicaba
    // (sin pagar) × cuota y contaba como deuda una inscripción de cortesía, o
    // la cuota nueva a quien conservó la vieja por tener abonos.
    porCobrar: inscritas.filter((p) => !p.pago && !p.cortesia)
      .reduce((s, p) => s + (p.precio != null && !p.cuentaCancelada ? p.precio : t.cuota), 0),
    dinero: { ...dinero(t, n, ahora.elegida), equilibrio },
    dineroLleno: { ...dinero(t, t.maxParejas, lleno.elegida), equilibrio },
    // «¿Y si se inscriben más o menos?»: los premios no bajan aunque lleguen
    // menos, y esta tabla es la que enseña cuándo empieza a perder.
    escenarios: [...new Set([12, 16, 18, 20, 24, t.maxParejas, n].filter((k) => k >= 6 && k <= 48))]
      .sort((a, b) => a - b)
      .map((k) => ({ parejas: k, actual: k === n, cupo: k === t.maxParejas, ...dinero(t, k, estructuraPara(t, k).elegida), equilibrio })),
  };
}

/* ── El rol, armado para la pantalla ───────────────────────────────────── */

function partidosDe(id, fase = null) {
  return base().prepare(`SELECT * FROM torneos_partidos WHERE torneo_id = ? ${fase ? 'AND fase = ?' : ''} ORDER BY dia, turno, cancha`)
    .all(...(fase ? [id, fase] : [id]));
}

/**
 * El rol de los grupos con nombres y horas, y la tabla de cada grupo. Null
 * mientras no se ha generado.
 */
function rolDe(t, parejas, grupos) {
  const filas = partidosDe(t.id, 'grupos');
  if (!filas.length) return null;
  const nombre = new Map(parejas.map((p) => [p.id, p.nombre]));
  const total = Math.max(...filas.map((p) => p.turno));
  const liga = t.tipo === 'liga' && t.ligaTurnos > 0;
  const T = liga ? t.ligaTurnos : total;
  const jornadaDe = (k) => (liga ? Math.ceil(k / T) : 1);
  let horas, atraso;
  if (liga) {
    // Cada jornada es otro día: su hora real sólo recorre los turnos de ESA jornada.
    horas = {};
    const actual = jornadaDe(Math.max(1, t.turnoActual));
    for (let j = 1; j <= jornadaDe(total); j++) {
      const locales = {};
      for (const [k, v] of Object.entries(t.turnosReales)) if (jornadaDe(Number(k)) === j) locales[Number(k) - (j - 1) * T] = v;
      const r = horasDeTurnos(T, t.inicio1, t.minutos1, locales);
      // `local`: el turno dentro de su jornada («turno 2 de 2», no «turno 14 de 28»).
      for (let l = 1; l <= T; l++) horas[(j - 1) * T + l] = { ...r.horas[l], jornada: j, local: l, fecha: fechaJornada(t, j), fechaTexto: fechaTexto(fechaJornada(t, j)) };
      if (j === actual) atraso = r.atraso;
    }
  } else {
    ({ horas, atraso } = horasDeTurnos(total, t.inicio1, t.minutos1, t.turnosReales));
  }
  const varias = grupos.length > 1;
  const partidos = filas.map((p) => ({
    id: p.id, grupo: p.llave, letra: p.llave ? String.fromCharCode(64 + p.llave) : '',
    ...(liga ? { jornada: jornadaDe(p.turno), etiqueta: `Jornada ${jornadaDe(p.turno)}${varias ? ` · División ${String.fromCharCode(64 + (p.llave ?? 1))}` : ''}` } : {}),
    turno: p.turno, cancha: p.cancha, a: p.pareja_a, b: p.pareja_b,
    nombreA: nombre.get(p.pareja_a) ?? '¿?', nombreB: nombre.get(p.pareja_b) ?? '¿?',
    puntosA: p.puntos_a, puntosB: p.puntos_b, wo: p.wo === 1,
    jugado: p.puntos_a != null && p.puntos_b != null,
  }));
  const turnos = [];
  for (let k = 1; k <= total; k++) {
    turnos.push({ numero: k, ...horas[k], partidos: partidos.filter((p) => p.turno === k) });
  }
  const medida = medirRol(partidos);
  const tablas = grupos.map((g) => ({
    numero: g.numero, letra: g.letra,
    filas: tablaDeGrupo(g.parejas, partidos.filter((p) => p.grupo === g.numero)),
  }));
  // El día de cada pareja: a qué hora llega, a qué hora se va, cuánto espera.
  const porPareja = parejas.filter((p) => p.estado === 'inscrita').map((q) => {
    const suyos = partidos.filter((p) => p.a === q.id || p.b === q.id).sort((x, y) => x.turno - y.turno);
    if (!suyos.length) return null;
    let espera = 0;
    for (let i = 1; i < suyos.length; i++) espera = Math.max(espera, (suyos[i].turno - suyos[i - 1].turno - 1) * t.minutos1);
    return {
      id: q.id, nombre: q.nombre, grupo: q.grupo, partidos: suyos.length,
      llega: horas[suyos[0].turno].hora, seVa: horas[suyos[suyos.length - 1].turno].hora + t.minutos1,
      esperaMax: espera, turnos: suyos.map((p) => p.turno),
    };
  }).filter(Boolean).sort((x, y) => x.llega - y.llega || x.nombre.localeCompare(y.nombre, 'es'));
  return {
    // En la liga cada pareja juega una vez por jornada: «a qué hora llega» es su turno de cada semana.
    porPareja: liga ? null : porPareja,
    porJornada: liga ? T : null, jornadas: liga ? jornadaDe(total) : null,
    turnos: total, lista: turnos, partidos, atraso,
    jugados: partidos.filter((p) => p.jugado).length,
    esperaMax: medida.esperaMax, seguidos: medida.seguidos,
    quienEsperaMas: medida.quienEsperaMas ? nombre.get(medida.quienEsperaMas) : null,
    tablas,
    empates: tablas.some((x) => x.filas.some((f) => f.empate)),
  };
}

/* ── Las copas, armadas para la pantalla ───────────────────────────────── */

const NOMBRE_COPA = { oro: 'Copa Oro', plata: 'Copa Plata', bronce: 'Copa Bronce' };
const NOMBRE_RONDA = { cuartos: 'Cuartos', semis: 'Semifinal', final: 'Final' };

function inicioCopas(t, est, rol) {
  if (t.fecha2 || t.tipo === 'liga') return t.inicio2 ?? t.inicio1;
  return t.inicio1 + (rol?.turnos ?? est?.turnos ?? 0) * t.minutos1;
}

function copasDe(t, parejas, est, rol) {
  const filas = base().prepare(`
    SELECT * FROM torneos_partidos WHERE torneo_id = ? AND fase IN ('oro','plata','bronce') ORDER BY turno, cancha`).all(t.id);
  if (!filas.length) return null;
  const nombre = new Map(parejas.map((p) => [p.id, p.nombre]));
  // En la liga no hay copas: hay liguilla.
  const nombreCopa = (fase) => (t.tipo === 'liga' ? 'Liguilla' : NOMBRE_COPA[fase]);
  const total = Math.max(...filas.map((p) => p.turno));
  const inicio = inicioCopas(t, est, rol);
  const { horas, atraso } = horasDeTurnos(total, inicio, t.minutos2, t.turnosReales2);
  const nivelDe = (f) => ({ cuartos: 1, semis: 2, final: 3 }[f.ronda] - (3 - nivelesDe(filas, f.fase)));
  const partidos = filas.map((p) => {
    const nivel = nivelDe(p);
    const espera = (lado) => {
      if (nivel === 1) return 'pasa directo';
      const r = Object.keys(NOMBRE_RONDA)[Object.keys(NOMBRE_RONDA).indexOf(p.ronda) - 1];
      return `Ganador de ${NOMBRE_RONDA[r].toLowerCase()} ${p.llave * 2 - (lado === 'a' ? 1 : 0)}`;
    };
    return {
      id: p.id, fase: p.fase, copa: nombreCopa(p.fase), ronda: p.ronda, nivel, llave: p.llave,
      etiqueta: `${nombreCopa(p.fase).replace('Copa ', '')} · ${NOMBRE_RONDA[p.ronda]}${p.ronda === 'final' ? '' : ` ${p.llave}`}`,
      turno: p.turno, cancha: p.cancha, hora: horas[p.turno]?.hora,
      a: p.pareja_a, b: p.pareja_b,
      nombreA: p.pareja_a ? nombre.get(p.pareja_a) : espera('a'),
      nombreB: p.pareja_b ? nombre.get(p.pareja_b) : espera('b'),
      listo: Boolean(p.pareja_a && p.pareja_b),
      puntosA: p.puntos_a, puntosB: p.puntos_b, wo: p.wo === 1,
      jugado: p.puntos_a != null && p.puntos_b != null,
      ganador: p.puntos_a == null ? null : p.puntos_a > p.puntos_b ? p.pareja_a : p.pareja_b,
    };
  });
  const lista = [];
  for (let k = 1; k <= total; k++) lista.push({ numero: k, ...horas[k], partidos: partidos.filter((p) => p.turno === k) });
  const llaves = ['oro', 'plata', 'bronce'].map((fase) => {
    const suyos = partidos.filter((p) => p.fase === fase);
    if (!suyos.length) return null;
    const final = suyos.find((p) => p.ronda === 'final');
    const rondas = ['cuartos', 'semis', 'final'].filter((r) => suyos.some((p) => p.ronda === r))
      .map((r) => ({ ronda: r, nombre: NOMBRE_RONDA[r], partidos: suyos.filter((p) => p.ronda === r).sort((x, y) => x.llave - y.llave) }));
    return {
      fase, nombre: nombreCopa(fase), rondas,
      campeon: final?.ganador ? nombre.get(final.ganador) : null,
      subcampeon: final?.ganador ? nombre.get(final.ganador === final.a ? final.b : final.a) : null,
      finalHora: final?.hora ?? null,
    };
  }).filter(Boolean);
  return {
    turnos: total, lista, partidos, llaves, atraso, inicio,
    jugados: partidos.filter((p) => p.jugado).length,
    terminadas: llaves.every((l) => l.campeon),
  };
}

function nivelesDe(filas, fase) {
  const r = new Set(filas.filter((f) => f.fase === fase).map((f) => f.ronda));
  return r.has('cuartos') ? 3 : r.has('semis') ? 2 : 1;
}

/**
 * Lo que se está jugando ahora, sea el primer día o las copas: la pantalla
 * «En vivo» y la tele leen sólo esto.
 */
function juegoDe(t, rol, copas) {
  const enCopas = t.estado === 'copas' || t.estado === 'cerrado';
  const fuente = enCopas ? copas : rol;
  if (!fuente) return null;
  const etiqueta = (p) => p.etiqueta ?? `Grupo ${p.letra}`;
  const lista = fuente.lista.map((k) => ({ ...k, partidos: k.partidos.map((p) => ({ ...p, etiqueta: etiqueta(p) })) }));
  return {
    dia: enCopas ? 2 : 1, que: enCopas ? (t.tipo === 'liga' ? 'la liguilla' : 'las copas') : (t.tipo === 'liga' ? 'la liga' : 'los grupos'),
    empezo: enCopas ? t.turnoActual > 0 && t.estado === 'copas' : t.estado === 'grupos',
    actual: t.turnoActual, total: fuente.turnos, lista, atraso: fuente.atraso,
    minutos: enCopas ? t.minutos2 : t.minutos1,
    jugados: fuente.jugados, partidos: fuente.partidos.length,
  };
}

/**
 * Ya cerrado: el campeón y el subcampeón de cada copa (o de cada división,
 * en una liga sin liguilla) y los premios que escribió Rosendo con el nombre
 * de quien se los lleva. Lo arma el servidor para que la pantalla, la tele y
 * el ranking digan lo mismo. En la liga: la división A cobra la lista de Oro,
 * la B la de Plata y la C en adelante la de Bronce (`copaDeDivision()`), cada
 * una con SU tabla; antes sólo se miraba la tabla de la A.
 */
function finalDe(t, parejas, rol, copas) {
  if (t.estado !== 'cerrado') return { campeones: null, premios: null };
  const campeones = [], premios = [];
  const renglon = (copa, fase, p, quien) => premios.push({
    copa, fase, lugar: p.lugar, pareja: quien ?? null, monto: p.monto, extra: p.extra ?? '',
  });
  if (copas) {
    for (const l of copas.llaves) {
      campeones.push({ titulo: l.nombre, campeon: l.campeon, subcampeon: l.subcampeon });
      for (const p of t.premios[l.fase] ?? []) {
        renglon(l.nombre, l.fase, p, p.lugar.startsWith('1') ? l.campeon : p.lugar.startsWith('2') ? l.subcampeon : null);
      }
    }
  } else if (t.tipo === 'liga' && rol) {
    const retiradas = new Set(parejas.filter((p) => p.retirada).map((p) => p.id));
    const varias = rol.tablas.length > 1;
    for (const d of podioDeLiga(rol.tablas, retiradas)) {
      const titulo = varias ? `División ${String.fromCharCode(64 + d.numero)}` : 'La liga';
      campeones.push({ titulo, campeon: d.campeon?.nombre ?? null, subcampeon: d.subcampeon?.nombre ?? null });
      (t.premios[d.copa] ?? []).forEach((p, k) => {
        renglon(varias ? titulo : 'Liga', d.copa, p, d.filas[(parseInt(p.lugar, 10) || k + 1) - 1]?.nombre);
      });
    }
  }
  return { campeones, premios };
}

export function buscarTorneo(id) {
  return armar(fila(id));
}

/** Los torneos de un mes para atrás en adelante, los que van primero. */
export function listarTorneos(ahora = Date.now()) {
  const desde = new Date(ahora - 30 * 86400000).toLocaleDateString('sv-SE');
  return base().prepare(`
    SELECT * FROM torneos
     WHERE estado <> 'cancelado'
       -- Lo que sigue vivo sale siempre: una liga de 7 jornadas desaparecía de
       -- la lista al mes de empezar, a media temporada.
       AND (COALESCE(fecha2, fecha1) >= ? OR estado IN ('inscripcion','grupos','copas'))
     ORDER BY CASE estado WHEN 'cerrado' THEN 1 ELSE 0 END, fecha1, inicio1
  `).all(desde).map((f) => {
    const t = comoTorneo(f);
    const c = base().prepare(`
      SELECT COUNT(*) AS n FROM torneos_parejas WHERE torneo_id = ? AND estado = 'inscrita'`).get(t.id);
    return { ...t, fechaTexto: fechaTexto(t.fecha1), fecha2Texto: fechaTexto(t.fecha2), inscritas: c.n };
  });
}

function exigirTorneo(id, estados) {
  const f = fila(id);
  if (!f) throw alto('Ese torneo ya no existe.');
  if (estados && !estados.includes(f.estado)) {
    const dice = {
      inscripcion: 'todavía está en inscripciones', grupos: 'ya empezó', copas: 'ya está en las copas',
      cerrado: 'ya terminó', cancelado: 'está cancelado',
    };
    throw alto(`Ese torneo ${dice[f.estado]}.`);
  }
  return f;
}

/* ── Validar lo que manda la pantalla ──────────────────────────────────── */

const esFecha = (x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x));
const entero = (x) => Math.trunc(Number(x));

function centavos(x, que) {
  const v = Math.trunc(Number(x));
  if (!Number.isInteger(v) || v < 0) throw alto(`${que} no es una cantidad válida.`);
  return v;
}

function limpiarIncluye(lista) {
  if (!Array.isArray(lista)) throw alto('Lo que incluye la inscripción no se entiende.');
  return lista.slice(0, 20).map((x) => ({
    nombre: String(x?.nombre ?? '').trim().slice(0, 40),
    costo: centavos(x?.costo ?? 0, 'El costo'),
    por: x?.por === 'pareja' ? 'pareja' : 'jugador',
  })).filter((x) => x.nombre);
}

function limpiarOtros(lista) {
  if (!Array.isArray(lista)) throw alto('Los otros gastos no se entienden.');
  return lista.slice(0, 20).map((x) => ({
    nombre: String(x?.nombre ?? '').trim().slice(0, 40),
    monto: centavos(x?.monto ?? 0, 'El gasto'),
  })).filter((x) => x.nombre);
}

function limpiarPremios(p) {
  const out = { oro: [], plata: [], bronce: [] };
  for (const copa of Object.keys(out)) {
    const lista = Array.isArray(p?.[copa]) ? p[copa] : [];
    out[copa] = lista.slice(0, 4).map((x, i) => ({
      lugar: String(x?.lugar ?? `${i + 1}.º`).trim().slice(0, 12) || `${i + 1}.º`,
      monto: centavos(x?.monto ?? 0, 'El premio'),
      extra: String(x?.extra ?? '').trim().slice(0, 40),       // «+ medallas», «+ trofeo»
    }));
  }
  return out;
}

function validarCalendario({ fecha1, inicio1, minutos1, fecha2, inicio2, minutos2 }) {
  if (!esFecha(fecha1)) throw alto('La fecha del torneo no es válida.');
  if (fecha2 && !esFecha(fecha2)) throw alto('La fecha de las copas no es válida.');
  if (fecha2 && fecha2 < fecha1) throw alto('Las copas no pueden ser antes que los grupos.');
  // El mismo día con hora propia apartaba dos veces las mismas canchas, una
  // encima de la otra. Para eso está «El mismo día, al terminar».
  if (fecha2 && fecha2 === fecha1) throw alto('Si las copas son el mismo día, escoge «El mismo día, al terminar»: empiezan solas cuando acaban los grupos.');
  const cfg = leerConfig();
  for (const [h, que] of [[inicio1, 'de los grupos'], ...(fecha2 ? [[inicio2, 'de las copas']] : [])]) {
    if (!(h >= cfg.abre && h < cfg.cierra)) {
      throw alto(`La hora ${que} tiene que estar entre ${textoHora(cfg.abre)} y ${textoHora(cfg.cierra)}.`);
    }
  }
  for (const m of [minutos1, minutos2]) {
    if (!(m >= 10 && m <= 90)) throw alto('Cada turno dura de 10 a 90 minutos.');
  }
}

/**
 * Mientras el torneo no empieza, cualquier cambio de parejas, grupos,
 * horario o canchas deja viejo el rol: se tira (sólo hay partidos sin
 * marcador) y las canchas apartadas se sueltan. Se vuelve a generar con un
 * botón. Así nunca queda un rol que no corresponde a los grupos.
 */
function tirarRol(id, usuario) {
  const hay = base().prepare("SELECT COUNT(*) AS n FROM torneos_partidos WHERE torneo_id = ? AND fase = 'grupos'").get(id).n;
  if (!hay) return false;
  base().prepare("DELETE FROM torneos_partidos WHERE torneo_id = ? AND fase = 'grupos' AND puntos_a IS NULL").run(id);
  soltarCanchas(id, 'Se cambió el torneo; el rol se vuelve a generar');
  anotarEvento({ tipo: 'torneo.rol-tirado', referencia: `torneo:${id}`, usuario, detalle: { partidos: hay } });
  return true;
}

function soltarCanchas(id, motivo) {
  base().prepare(`
    UPDATE reservas_cancha SET estado = 'cancelada', motivo = ?, version = version + 1
     WHERE torneo_id = ? AND estado = 'reservada'`).run(motivo, id);
}

/** Cada cuánto, cuántas vueltas y cuántos a la liguilla. */
function validarLiga({ ligaCada, ligaVueltas, ligaLiguilla }) {
  const cada = entero(ligaCada), vueltas = entero(ligaVueltas), liguilla = entero(ligaLiguilla);
  if (!(cada >= 1 && cada <= 31)) throw alto('Las jornadas van de cada día a cada 31 días.');
  if (![1, 2].includes(vueltas)) throw alto('La liga es de una vuelta o de ida y vuelta.');
  if (![0, 2, 4, 8].includes(liguilla)) throw alto('A la liguilla pasan 2, 4 u 8 (o ninguna).');
  return { ligaCada: cada, ligaVueltas: vueltas, ligaLiguilla: liguilla };
}

/* ── Crear y ajustar ───────────────────────────────────────────────────── */

export function crearTorneo({
  nombre, tipo = 'torneo', categoria = '', fecha1, inicio1 = 16 * 60, minutos1 = 20,
  fecha2 = null, inicio2 = 10 * 60, minutos2 = 25, canchas = [1, 2, 3], maxParejas = 20,
  cuota = 0, ligaCada = 7, ligaVueltas = 1, ligaLiguilla = 4, usuario,
}) {
  const cfg = leerConfig();
  nombre = String(nombre ?? '').trim().slice(0, 50);
  if (!nombre) throw alto('Escribe el nombre del torneo.');
  if (!['torneo', 'liga'].includes(tipo)) throw alto('Escoge si es torneo o liga.');
  inicio1 = entero(inicio1); minutos1 = entero(minutos1);
  inicio2 = fecha2 ? entero(inicio2) : null; minutos2 = entero(minutos2);
  validarCalendario({ fecha1, inicio1, minutos1, fecha2, inicio2, minutos2 });
  canchas = [...new Set((canchas ?? []).map(Number))].filter((c) => cfg.canchas[c - 1]?.activa).sort();
  if (!canchas.length) throw alto('Escoge al menos una cancha en servicio.');
  maxParejas = entero(maxParejas);
  const minimo = tipo === 'liga' ? 4 : 6;
  if (!(maxParejas >= minimo && maxParejas <= 48)) throw alto(`El cupo va de ${minimo} a 48 parejas.`);
  cuota = centavos(cuota, 'La cuota');

  const liga = validarLiga({ ligaCada, ligaVueltas, ligaLiguilla });
  const r = base().prepare(`
    INSERT INTO torneos (nombre, tipo, categoria, fecha1, inicio1, minutos1, fecha2, inicio2, minutos2,
                         canchas, max_parejas, cuota, liga_cada, liga_vueltas, liga_liguilla, creada_por, creada_nom)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(nombre, tipo, String(categoria ?? '').trim().slice(0, 30) || null, fecha1, inicio1, minutos1,
    fecha2 || null, inicio2, minutos2, JSON.stringify(canchas), maxParejas, cuota,
    liga.ligaCada, liga.ligaVueltas, liga.ligaLiguilla,
    usuario?.id ?? null, usuario?.nombre ?? null);
  const id = Number(r.lastInsertRowid);
  anotarEvento({ tipo: 'torneo.crear', referencia: `torneo:${id}`, usuario, detalle: { nombre, fecha1, fecha2 } });
  return buscarTorneo(id);
}

/**
 * Cambiar lo que se quiera del torneo. Cada campo es opcional: la pantalla
 * manda sólo lo que se tocó. Si cambia la cuota, a las parejas que todavía
 * no pagan se les pone al día el renglón de su cuenta (igual que una reta
 * con la renta repartida); a las que ya pagaron no se les toca.
 */
export function guardarTorneo({ id, usuario, ...c }) {
  const f = exigirTorneo(id, ['inscripcion', 'grupos', 'copas']);
  const t = comoTorneo(f);
  const nuevo = { ...t };
  const enInscripcion = f.estado === 'inscripcion';

  if (c.nombre !== undefined) {
    nuevo.nombre = String(c.nombre ?? '').trim().slice(0, 50);
    if (!nuevo.nombre) throw alto('Escribe el nombre del torneo.');
  }
  if (c.categoria !== undefined) nuevo.categoria = String(c.categoria ?? '').trim().slice(0, 30) || null;
  if (c.tipo !== undefined) {
    if (!['torneo', 'liga'].includes(c.tipo)) throw alto('Escoge si es torneo o liga.');
    nuevo.tipo = c.tipo;
  }
  const calendario = ['fecha1', 'inicio1', 'minutos1', 'fecha2', 'inicio2', 'minutos2'];
  // Ya jugando, el primer día no se mueve (las reservas y la hora real ya
  // corren); el segundo, sólo mientras las copas no empiezan.
  if (!enInscripcion) {
    const yaJugado = ['fecha1', 'inicio1', 'minutos1', 'tipo'].filter((k) => c[k] !== undefined && c[k] !== t[k]);
    if (yaJugado.length) throw alto('El torneo ya empezó: la fecha, la hora y los minutos del primer día ya no se cambian.');
    const copasEmpezadas = f.estado === 'copas' && f.turno_actual > 0;
    if (copasEmpezadas && ['fecha2', 'inicio2', 'minutos2'].some((k) => c[k] !== undefined && c[k] !== t[k])) {
      throw alto('Las copas ya empezaron: su horario ya no se cambia.');
    }
  }
  if (calendario.some((k) => c[k] !== undefined)) {
    for (const k of calendario) if (c[k] !== undefined) nuevo[k] = k.startsWith('fecha') ? (c[k] || null) : entero(c[k]);
    if (nuevo.fecha2 && nuevo.inicio2 == null) nuevo.inicio2 = 10 * 60;
    if (!nuevo.fecha2) nuevo.inicio2 = null;
    validarCalendario(nuevo);
  }
  if (c.canchas !== undefined) {
    if (!enInscripcion) throw alto('Las canchas se cambian antes de empezar.');
    const cfg = leerConfig();
    nuevo.canchas = [...new Set((c.canchas ?? []).map(Number))].filter((k) => cfg.canchas[k - 1]?.activa).sort();
    if (!nuevo.canchas.length) throw alto('Escoge al menos una cancha en servicio.');
  }
  if (c.maxParejas !== undefined) {
    nuevo.maxParejas = entero(c.maxParejas);
    const inscritas = base().prepare("SELECT COUNT(*) AS n FROM torneos_parejas WHERE torneo_id = ? AND estado = 'inscrita'").get(id).n;
    if (nuevo.maxParejas < inscritas) throw alto(`Ya hay ${inscritas} parejas inscritas: el cupo no puede ser menor.`);
    const minimo = nuevo.tipo === 'liga' ? 4 : 6;
    if (!(nuevo.maxParejas >= minimo && nuevo.maxParejas <= 48)) throw alto(`El cupo va de ${minimo} a 48 parejas.`);
  }
  if (c.grupos !== undefined) {
    if (!enInscripcion) throw alto('Los grupos se escogen antes de empezar.');
    nuevo.grupos = c.grupos == null ? null : entero(c.grupos);
  }
  for (const k of ['meta1', 'meta2']) {
    if (c[k] === undefined) continue;
    nuevo[k] = c[k] == null || c[k] === '' ? null : entero(c[k]);
    if (nuevo[k] != null && !(nuevo[k] >= 0 && nuevo[k] <= 24 * 60)) throw alto('Esa hora no es válida.');
  }
  if (['ligaCada', 'ligaVueltas', 'ligaLiguilla'].some((k) => c[k] !== undefined)) {
    if (!enInscripcion) throw alto('Cómo se juega la liga se cambia antes de empezar.');
    Object.assign(nuevo, validarLiga({ ...nuevo, ...Object.fromEntries(['ligaCada', 'ligaVueltas', 'ligaLiguilla'].filter((k) => c[k] !== undefined).map((k) => [k, c[k]])) }));
  }
  if (c.cuota !== undefined) nuevo.cuota = centavos(c.cuota, 'La cuota');
  if (c.incluye !== undefined) nuevo.incluye = limpiarIncluye(c.incluye);
  if (c.premios !== undefined) nuevo.premios = limpiarPremios(c.premios);
  if (c.otros !== undefined) nuevo.otros = limpiarOtros(c.otros);
  if (c.contarRenta !== undefined) nuevo.contarRenta = Boolean(c.contarRenta);
  if (c.consumoPersona !== undefined) nuevo.consumoPersona = centavos(c.consumoPersona, 'El consumo');
  if (c.margen !== undefined) {
    nuevo.margen = entero(c.margen);
    if (!(nuevo.margen >= 0 && nuevo.margen <= 100)) throw alto('La ganancia del bar va de 0 a 100 %.');
  }

  return enTransaccion(() => {
    base().prepare(`
      UPDATE torneos SET nombre = ?, tipo = ?, categoria = ?, fecha1 = ?, inicio1 = ?, minutos1 = ?,
             fecha2 = ?, inicio2 = ?, minutos2 = ?, canchas = ?, max_parejas = ?, grupos = ?, cuota = ?,
             incluye = ?, premios = ?, otros = ?, contar_renta = ?, consumo_persona = ?, margen = ?,
             meta1 = ?, meta2 = ?, liga_cada = ?, liga_vueltas = ?, liga_liguilla = ?
       WHERE id = ?
    `).run(nuevo.nombre, nuevo.tipo, nuevo.categoria, nuevo.fecha1, nuevo.inicio1, nuevo.minutos1,
      nuevo.fecha2, nuevo.inicio2, nuevo.minutos2, JSON.stringify(nuevo.canchas), nuevo.maxParejas,
      nuevo.grupos, nuevo.cuota, JSON.stringify(nuevo.incluye), JSON.stringify(nuevo.premios),
      JSON.stringify(nuevo.otros), nuevo.contarRenta ? 1 : 0, nuevo.consumoPersona, nuevo.margen,
      nuevo.meta1 ?? null, nuevo.meta2 ?? null, nuevo.ligaCada, nuevo.ligaVueltas, nuevo.ligaLiguilla, id);

    const tocaRol = [...calendario, 'canchas', 'grupos', 'tipo', 'ligaCada', 'ligaVueltas', 'ligaLiguilla'].some((k) => c[k] !== undefined && JSON.stringify(c[k]) !== JSON.stringify(t[k]));
    if (tocaRol && enInscripcion) tirarRol(id, usuario);
    // Ya jugando, si cambió el horario del segundo día se vuelven a apartar sus canchas.
    if (!enInscripcion && ['fecha2', 'inicio2', 'minutos2'].some((k) => c[k] !== undefined && c[k] !== t[k])) reapartarDia(id, 2, usuario);

    if (nuevo.cuota !== t.cuota) {
      const pendientes = base().prepare(`
        SELECT p.cuenta_id, p.linea_id FROM torneos_parejas p
          JOIN lineas l ON l.id = p.linea_id
          JOIN cuentas c ON c.id = p.cuenta_id
         WHERE p.torneo_id = ? AND l.pagado = 0 AND c.estado = 'abierta' AND c.apartada IS NULL
           AND NOT EXISTS (SELECT 1 FROM pagos g WHERE g.cuenta_id = p.cuenta_id)
      `).all(id);
      // Una cuenta que ya tiene dinero abonado conserva su precio: cambiarlo
      // dejaba el saldo descuadrado y la cuenta trabada.
      for (const p of pendientes) {
        base().prepare('UPDATE lineas SET precio = ? WHERE id = ?').run(nuevo.cuota, p.linea_id);
        tocar(p.cuenta_id);
      }
    }
    const cambios = Object.keys(c).filter((k) => c[k] !== undefined && k !== 'ahora');
    anotarEvento({ tipo: 'torneo.ajustar', referencia: `torneo:${id}`, usuario, detalle: { cambios } });
    return buscarTorneo(id);
  });
}

/**
 * Premios sugeridos: un porcentaje de lo que entra por inscripciones, con
 * el cupo lleno o con las que ya hay. Rosendo los corrige después a mano.
 */
export function sugerirPremios({ id, pct = 50, conCupo = true, usuario }) {
  exigirTorneo(id, ['inscripcion', 'grupos', 'copas']);
  const t = buscarTorneo(id);
  pct = entero(pct);
  if (!(pct >= 0 && pct <= 100)) throw alto('El porcentaje va de 0 a 100.');
  const n = conCupo ? t.maxParejas : t.inscritas;
  const est = (conCupo ? t.estructuraLleno : t.estructura).elegida;
  const premios = premiosPorPorcentaje(n * t.cuota, pct, est?.copas ?? { oro: 8, plata: 8, bronce: 4 }, vecesDePremios(t, est));
  return guardarTorneo({ id, premios, usuario });
}

export function cancelarTorneo({ id, motivo = '', usuario }) {
  // También ya empezado: si llueve, se cancela (lo jugado queda guardado, y
  // las cuentas de las parejas se cierran en caja como se decida).
  const f0 = exigirTorneo(id, ['inscripcion', 'grupos', 'copas']);
  const m = String(motivo ?? '').trim();
  if (!m) throw alto('Escribe por qué se cancela el torneo.');
  const pendiente = f0.estado !== 'inscripcion' ? null : base().prepare(`
    SELECT p.jugador1, p.jugador2 FROM torneos_parejas p
      JOIN lineas l ON l.id = p.linea_id
      JOIN cuentas c ON c.id = p.cuenta_id
     WHERE p.torneo_id = ? AND p.estado = 'inscrita' AND l.pagado = 0 AND c.estado = 'abierta' LIMIT 1
  `).get(id);
  if (pendiente) {
    throw alto(`La cuenta de ${pendiente.jugador1}${pendiente.jugador2 ? ` y ${pendiente.jugador2}` : ''} sigue abierta con la inscripción. Dala de baja primero (así se le quita el renglón).`);
  }
  base().prepare("UPDATE torneos SET estado = 'cancelado', motivo = ? WHERE id = ?").run(m, id);
  soltarCanchas(id, m);
  anotarEvento({ tipo: 'torneo.cancelar', referencia: `torneo:${id}`, usuario, detalle: { motivo: m } });
  return buscarTorneo(id);
}

/* ── Las parejas ───────────────────────────────────────────────────────── */

const claveDe = (j1, j2) => [plano(j1), plano(j2)].sort().join('|');

/**
 * Pegar la lista (una pareja por renglón, como la hoja Parejas del Excel).
 * Las que ya estaban no se repiten; una que se había dado de baja vuelve.
 * Pasado el cupo, no se inscribe nadie más: se avisa quiénes no cupieron.
 */
export function agregarParejas({ id, texto, usuario }) {
  const f = exigirTorneo(id, ['inscripcion']);
  const leidas = leerParejas(texto);
  if (!leidas.length) throw alto('No encontré ninguna pareja. Escribe una por renglón: «Ana Ruiz y Beto Luna».');

  return enTransaccion(() => {
    const agregadas = [], repetidas = [], sinCupo = [], incompletas = [];
    const niveles = nivelesPorNombre(leidas.flatMap((p) => [p.jugador1, p.jugador2]).filter(Boolean));
    let n = base().prepare("SELECT COUNT(*) AS n FROM torneos_parejas WHERE torneo_id = ? AND estado = 'inscrita'").get(id).n;
    let orden = base().prepare('SELECT COALESCE(MAX(orden), 0) AS o FROM torneos_parejas WHERE torneo_id = ?').get(id).o;
    // Quién ya juega en este torneo, persona por persona. Sólo se comparaba la
    // pareja completa: «Ana Ruiz» podía quedar en tres parejas, y el rol la
    // ponía en dos canchas a la misma hora.
    const yaJuegan = new Map();
    for (const x of base().prepare("SELECT jugador1, jugador2 FROM torneos_parejas WHERE torneo_id = ? AND estado = 'inscrita'").all(id)) {
      for (const jug of [x.jugador1, x.jugador2].filter(Boolean)) yaJuegan.set(plano(jug), x.jugador2 ? `${x.jugador1} y ${x.jugador2}` : x.jugador1);
    }
    for (const p of leidas) {
      const nombre = p.jugador2 ? `${p.jugador1} y ${p.jugador2}` : p.jugador1;
      const k = claveDe(p.jugador1, p.jugador2);
      const ya = base().prepare('SELECT * FROM torneos_parejas WHERE torneo_id = ? AND clave = ?').get(id, k);
      if (ya && ya.estado === 'inscrita') { repetidas.push(nombre); continue; }
      const doble = [p.jugador1, p.jugador2].filter(Boolean).find((jug) => yaJuegan.has(plano(jug)));
      if (doble) { repetidas.push(`${nombre} (${doble} ya está en «${yaJuegan.get(plano(doble))}»)`); continue; }
      if (!p.jugador2) incompletas.push(nombre);
      if (n >= f.max_parejas) { sinCupo.push(nombre); continue; }
      if (ya) {
        base().prepare("UPDATE torneos_parejas SET estado = 'inscrita', orden = ? WHERE id = ?").run(++orden, ya.id);
      } else {
        // Si ya jugaron antes, la pareja entra con su nivel del ranking (si no, 3 ★).
        base().prepare(`
          INSERT INTO torneos_parejas (torneo_id, jugador1, jugador2, clave, orden, nivel) VALUES (?, ?, ?, ?, ?, ?)
        `).run(id, p.jugador1.slice(0, 40), p.jugador2.slice(0, 40), k, ++orden, nivelDePareja(p.jugador1, p.jugador2, niveles));
      }
      agregadas.push(nombre);
      for (const jug of [p.jugador1, p.jugador2].filter(Boolean)) yaJuegan.set(plano(jug), nombre);
      n++;
      for (const jug of [p.jugador1, p.jugador2].filter(Boolean)) {
        anotarEventoCliente(registrarSinFallar({ nombre: jug, origen: f.tipo }), f.tipo, id, f.fecha1);
      }
    }
    if (agregadas.length) tirarRol(id, usuario);
    anotarEvento({ tipo: 'torneo.parejas', referencia: `torneo:${id}`, usuario,
      detalle: { agregadas: agregadas.length, repetidas: repetidas.length, sinCupo: sinCupo.length } });
    return { torneo: buscarTorneo(id), agregadas, repetidas, sinCupo, incompletas };
  });
}

/** Corregir los nombres, el nivel o el grupo de una pareja. */
export function editarPareja({ id, parejaId, jugador1, jugador2, nivel, grupo, suplente = false, usuario }) {
  const f = exigirTorneo(id, ['inscripcion', 'grupos', 'copas']);
  const p = base().prepare('SELECT * FROM torneos_parejas WHERE id = ? AND torneo_id = ?').get(parejaId, id);
  if (!p) throw alto('Esa pareja no está en el torneo.');
  const j1 = jugador1 !== undefined ? String(jugador1 ?? '').trim().slice(0, 40) : p.jugador1;
  const j2 = jugador2 !== undefined ? String(jugador2 ?? '').trim().slice(0, 40) : p.jugador2;
  if (!j1) throw alto('Escribe el nombre del primer jugador.');
  const nv = nivel !== undefined ? entero(nivel) : p.nivel;
  if (!(nv >= 1 && nv <= 5)) throw alto('El nivel va de 1 a 5.');
  let gr = p.grupo;
  if (grupo !== undefined) {
    if (f.estado !== 'inscripcion') throw alto('Los grupos se mueven antes de empezar.');
    gr = grupo == null ? null : entero(grupo);
    if (gr != null && !(gr >= 1 && gr <= 8)) throw alto('Ese grupo no existe.');
  }
  const k = claveDe(j1, j2);
  const otra = base().prepare('SELECT id FROM torneos_parejas WHERE torneo_id = ? AND clave = ? AND id <> ?').get(id, k, parejaId);
  if (otra) throw alto('Ya hay otra pareja con esos mismos nombres.');
  for (const jug of [j1, j2].filter(Boolean)) {
    const dup = base().prepare(
      "SELECT jugador1, jugador2 FROM torneos_parejas WHERE torneo_id = ? AND estado = 'inscrita' AND id <> ?"
    ).all(id, parejaId).find((x) => [x.jugador1, x.jugador2].filter(Boolean).some((n) => plano(n) === plano(jug)));
    if (dup) throw alto(`${jug} ya está en otra pareja de este torneo (${dup.jugador1}${dup.jugador2 ? ` y ${dup.jugador2}` : ''}).`);
  }

  return enTransaccion(() => {
    if (j1 !== p.jugador1 || j2 !== p.jugador2) {
      // Los partidos YA jugados se quedan a nombre de quien los jugó.
      const viejos = JSON.stringify([p.jugador1, p.jugador2].filter(Boolean));
      const nuevos = JSON.stringify([j1, j2].filter(Boolean));
      for (const lado of ['a', 'b']) {
        // Los de antes de esta versión no traían nombres: se les ponen los de antes del cambio.
        base().prepare(`UPDATE torneos_partidos SET nombres_${lado} = ? WHERE torneo_id = ? AND pareja_${lado} = ? AND puntos_a IS NOT NULL AND nombres_${lado} IS NULL`)
          .run(viejos, id, parejaId);
        // Una CORRECCIÓN («Betto» era «Beto») sí cambia el nombre en lo ya
        // jugado: es la misma persona. Un SUPLENTE no: es otra.
        if (!suplente) {
          base().prepare(`UPDATE torneos_partidos SET nombres_${lado} = ? WHERE torneo_id = ? AND pareja_${lado} = ? AND nombres_${lado} = ?`)
            .run(nuevos, id, parejaId, viejos);
        }
      }
    }
    base().prepare('UPDATE torneos_parejas SET jugador1 = ?, jugador2 = ?, clave = ?, nivel = ?, grupo = ? WHERE id = ?')
      .run(j1, j2, k, nv, gr, parejaId);
    if (gr !== p.grupo) tirarRol(id, usuario);
    // El nombre de la cuenta sigue al de la pareja, para que en Mesas se encuentre.
    if (p.cuenta_id && (j1 !== p.jugador1 || j2 !== p.jugador2)) {
      renombrarCuenta(p.cuenta_id, `Torneo · ${j2 ? `${j1} y ${j2}` : j1}`);
    }
    anotarEvento({ tipo: 'torneo.pareja', referencia: `torneo:${id}`, usuario,
      detalle: { parejaId, nivel: nv, grupo: gr, ...(suplente ? { suplente: true, antes: [p.jugador1, p.jugador2], ahora: [j1, j2] } : {}) } });
    return buscarTorneo(id);
  });
}

/**
 * Darla de baja. Si ya tiene su cuenta con la inscripción sin pagar, el
 * renglón se le quita (queda en el historial con el motivo); si ya pagó, no
 * se puede desde aquí: el dinero se devuelve en caja.
 */
export function bajaPareja({ id, parejaId, usuario }) {
  exigirTorneo(id, ['inscripcion']);
  const p = base().prepare(`
    SELECT p.*, l.pagado AS linea_pagada, c.estado AS cuenta_estado
      FROM torneos_parejas p
      LEFT JOIN lineas l ON l.id = p.linea_id
      LEFT JOIN cuentas c ON c.id = p.cuenta_id
     WHERE p.id = ? AND p.torneo_id = ?`).get(parejaId, id);
  if (!p) throw alto('Esa pareja no está en el torneo.');
  if (p.estado === 'baja') return buscarTorneo(id);
  if (p.cuenta_estado === 'cobrada' || p.linea_pagada === 1) {
    throw alto('Esa pareja ya pagó la inscripción. Si se baja, la devolución se hace en caja.');
  }
  const abonos = p.cuenta_id && p.cuenta_estado === 'abierta' ? base().prepare('SELECT COUNT(*) AS n FROM pagos WHERE cuenta_id = ?').get(p.cuenta_id).n : 0;
  if (abonos) throw alto('Esa pareja ya abonó dinero a su cuenta. Primero ciérrala en caja (o anula el abono) y luego dala de baja.');
  return enTransaccion(() => {
    // Primero se suelta el renglón: mientras la pareja lo apunte, la base no deja quitarlo.
    base().prepare("UPDATE torneos_parejas SET estado = 'baja', grupo = NULL, linea_id = NULL WHERE id = ?").run(parejaId);
    tirarRol(id, usuario);
    if (p.linea_id && p.cuenta_estado === 'abierta' && p.linea_pagada === 0) {
      quitarLinea({ cuentaId: p.cuenta_id, lineaId: p.linea_id, motivo: 'Se dio de baja del torneo', usuario, desdeCanchas: true });
    }
    anotarEvento({ tipo: 'torneo.baja', referencia: `torneo:${id}`, usuario, detalle: { parejaId } });
    return buscarTorneo(id);
  });
}

/**
 * Repartir las parejas en grupos, con la estructura escogida (o la
 * recomendada). `nivel` = serpentina, para que ningún grupo sea «el de la
 * muerte»; `azar` = sorteo. Después se pueden mover a mano.
 */
export function armarGrupos({ id, modo = 'nivel', semilla = null, usuario, ahora = Date.now() }) {
  exigirTorneo(id, ['inscripcion']);
  const t = buscarTorneo(id);
  const est = t.estructura.elegida;
  if (!est) throw alto(`Hacen falta al menos ${t.tipo === 'liga' ? 4 : 6} parejas inscritas para armar los grupos.`);
  if (!['nivel', 'azar'].includes(modo)) throw alto('Escoge cómo se reparten.');
  const parejas = t.parejas.filter((p) => p.estado === 'inscrita');
  const reparto = asignarGrupos(parejas, est.tam, modo, semilla ?? (ahora % 100000));
  return enTransaccion(() => {
    for (const p of parejas) {
      base().prepare('UPDATE torneos_parejas SET grupo = ? WHERE id = ?').run(reparto[p.id] ?? null, p.id);
    }
    tirarRol(id, usuario);
    anotarEvento({ tipo: 'torneo.grupos', referencia: `torneo:${id}`, usuario, detalle: { modo, grupos: est.grupos } });
    return buscarTorneo(id);
  });
}

/* ── El cobro ──────────────────────────────────────────────────────────── */

/**
 * Le abre su cuenta a la pareja con la inscripción. Lo que consuman en el
 * torneo se anota ahí mismo, y se paga cuando quieran: al llegar o al irse.
 */
export function abrirCuentaPareja({ id, parejaId, usuario }) {
  const f = exigirTorneo(id, ['inscripcion', 'grupos', 'copas']);
  const t = comoTorneo(f);
  return enTransaccion(() => {
    const p = base().prepare('SELECT * FROM torneos_parejas WHERE id = ? AND torneo_id = ?').get(parejaId, id);
    if (!p) throw alto('Esa pareja no está en el torneo.');
    if (p.estado === 'baja') throw alto('Esa pareja está dada de baja.');
    const anterior = p.cuenta_id ? base().prepare('SELECT estado, apartada FROM cuentas WHERE id = ?').get(p.cuenta_id) : null;
    // Si caja canceló su cuenta en Mesas, «Cobrar» abre una nueva (antes volvía a la cancelada).
    if (p.linea_id && anterior?.estado !== 'cancelada') return { torneo: buscarTorneo(id), cuentaId: p.cuenta_id };
    const nombre = p.jugador2 ? `${p.jugador1} y ${p.jugador2}` : p.jugador1;
    // Si se dio de baja y volvió, su cuenta puede seguir abierta: la inscripción va ahí.
    // Ojo: tiene que ser `null` y no `false`, o el `??` de abajo no abre la
    // cuenta nueva y el renglón se intentaba guardar sin cuenta (tronaba).
    // Una apartada en 📌 Por cobrar está congelada: la inscripción nueva va en otra.
    const previa = p.cuenta_id && anterior?.estado === 'abierta' && !anterior.apartada ? { id: p.cuenta_id } : null;
    const cuenta = previa ?? abrirCuenta({ nombre: `Torneo · ${nombre}`, usuario }).cuenta;
    const l = base().prepare(`
      INSERT INTO lineas (cuenta_id, producto_id, nombre, icono, familia, detalle, precio, cant, comandada_cant, anotada_por, anotada_nom)
      VALUES (?, NULL, ?, '🏅', ?, ?, ?, 1, 1, ?, ?)
    `).run(cuenta.id, `Inscripción · ${t.nombre}`, FAMILIA_TORNEO,
      `Por pareja · ${fechaTexto(t.fecha1)}`, t.cuota, usuario?.id ?? null, usuario?.nombre ?? null);
    base().prepare('UPDATE torneos_parejas SET cuenta_id = ?, linea_id = ? WHERE id = ?')
      .run(cuenta.id, Number(l.lastInsertRowid), parejaId);
    // La cuenta es de los dos: su consumo cuenta (a la mitad) para cada uno.
    for (const jug of [p.jugador1, p.jugador2].filter(Boolean)) vincularCuenta(registrarSinFallar({ nombre: jug, origen: t.tipo }), cuenta.id);
    tocar(cuenta.id);
    anotarEvento({ tipo: 'torneo.cuenta', referencia: `torneo:${id}`, usuario, detalle: { pareja: nombre, cuentaId: cuenta.id } });
    return { torneo: buscarTorneo(id), cuentaId: cuenta.id };
  });
}

/* ── El rol del primer día ─────────────────────────────────────────────── */

/**
 * Genera el rol de los grupos y aparta las canchas en la agenda, igual que
 * una reta: nadie puede reservar encima. El rol sale del calendario de
 * RESTA («rol B»): el que menos deja esperando.
 */
export function generarRol({ id, usuario, ahora = Date.now() }) {
  exigirTorneo(id, ['inscripcion']);
  const t = buscarTorneo(id);
  const est = t.estructura.elegida;
  if (!est) throw alto(`Hacen falta al menos ${t.tipo === 'liga' ? 4 : 6} parejas inscritas.`);
  if (t.sinGrupo) throw alto(`Faltan ${nParejas(t.sinGrupo)} por acomodar en un grupo (paso 2).`);
  if (t.grupos.length < (t.tipo === 'liga' ? 1 : 2) || t.grupos.some((g) => g.parejas.length < 2)) {
    throw alto('Cada grupo necesita al menos 2 parejas. Arma los grupos en el paso 2.');
  }

  if (t.tipo === 'liga') return generarCalendarioLiga(t, est, usuario, ahora);
  const rol = armarRol(partidosDeGrupos(t.grupos.map((g) => g.parejas.map((p) => p.id))), t.canchas);
  revisarMedianoche(t, est, rol.turnos);

  return enTransaccion(() => {
    base().prepare("DELETE FROM torneos_partidos WHERE torneo_id = ? AND fase = 'grupos'").run(id);
    soltarCanchas(id, 'Se volvió a generar el rol');
    const meter = base().prepare(`
      INSERT INTO torneos_partidos (torneo_id, fase, llave, dia, turno, cancha, pareja_a, pareja_b)
      VALUES (?, 'grupos', ?, 1, ?, ?, ?, ?)`);
    for (const p of rol.partidos) meter.run(id, p.grupo, p.turno, p.cancha, p.a, p.b);

    // Apartar las canchas los dos días (las copas, con lo que se calcula que duren).
    const h = horario(t, est, rol.turnos);
    apartarCanchas(t, [h.dia1, h.dia2], usuario, ahora);

    anotarEvento({ tipo: 'torneo.rol', referencia: `torneo:${id}`, usuario,
      detalle: { partidos: rol.partidos.length, turnos: rol.turnos, esperaMax: rol.esperaMax } });
    return buscarTorneo(id);
  });
}

const nParejas = (n) => `${n} ${n === 1 ? 'pareja' : 'parejas'}`;

/**
 * Hasta qué minuto puede llegar un día de torneo. Normalmente la medianoche;
 * si el bar puso que las canchas cierran de madrugada (⚙️ Precios y reglas),
 * hasta esa hora: un torneo que acaba a la 1:00 am sigue siendo «del sábado»,
 * igual que una reserva (ver «el día de las canchas» en canchas.js).
 */
function topeDelDia() {
  return Math.max(24 * 60, leerConfig().cierra);
}

/**
 * Que ningún día se pase de la medianoche: la agenda es de un solo día y la
 * reserva se cortaba a las 24:00 sin avisar (y las copas «el mismo día»
 * empezaban a las 24:00 sin canchas).
 */
function revisarMedianoche(t, est, turnos1, turnos2 = null) {
  const fin1 = t.inicio1 + turnos1 * t.minutos1;
  const t2 = turnos2 ?? est.turnosDomingo ?? 0;
  const inicio2 = t.fecha2 ? (t.inicio2 ?? t.inicio1) : fin1;
  const fin2 = inicio2 + t2 * t.minutos2;
  const hhmm = (m) => `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, '0')}`;
  const tope = topeDelDia();
  const cierre = tope > 24 * 60 ? ` Las canchas cierran a las ${hhmm(tope)}.` : ' Si el bar cierra de madrugada, ponlo en ⚙️ Precios y reglas → «Cierran».';
  if (fin1 > tope) throw alto(`Así el primer día acabaría a las ${hhmm(fin1)} de la madrugada. Empieza más temprano o haz los turnos más cortos.${cierre}`);
  if (t.tipo !== 'liga' && fin2 > tope) {
    throw alto(`Así las copas acabarían a las ${hhmm(fin2)} de la madrugada. ${t.fecha2 ? 'Empiézalas más temprano' : 'Ponlas otro día'} o haz los turnos más cortos.${cierre}`);
  }
}

/**
 * Vuelve a apartar las canchas de un día con lo que de verdad dura ahora
 * (después de rehacer el rol, mover un partido al final o cambiar la hora).
 * Si ya no cabe porque alguien reservó después, lo dice y no cambia nada.
 */
function reapartarDia(id, dia, usuario) {
  const t = buscarTorneo(id);
  const est = t.estructura.elegida ?? t.estructuraLleno.elegida;
  if (!est || !t.horario || t.tipo === 'liga') return;
  const d = dia === 1 ? t.horario.dia1 : t.horario.dia2;
  const finCrudo = d.inicio + d.turnos * (dia === 1 ? t.minutos1 : t.minutos2);
  if (finCrudo > topeDelDia()) throw alto(topeDelDia() > 24 * 60 ? 'Así el día se pasaría de la hora en que cierran las canchas.' : 'Así el día se pasaría de la medianoche.');
  if (dia === 2) {
    // Se suelta todo lo del torneo que no sea el bloque del primer día. Antes
    // se buscaba el apartado por su fecha y hora NUEVAS, no se encontraba el
    // viejo, y las canchas del domingo anterior se quedaban apartadas: no se
    // podían rentar y nadie jugaba ahí.
    base().prepare(`
      UPDATE reservas_cancha SET estado = 'cancelada', motivo = 'Se ajustó el horario del torneo', version = version + 1
       WHERE torneo_id = ? AND estado = 'reservada' AND NOT (fecha = ? AND inicio = ?)`).run(id, t.horario.dia1.fecha, t.horario.dia1.inicio);
  } else {
    base().prepare(`
      UPDATE reservas_cancha SET estado = 'cancelada', motivo = 'Se ajustó el horario del torneo', version = version + 1
       WHERE torneo_id = ? AND estado = 'reservada' AND fecha = ? AND inicio = ?`).run(id, d.fecha, d.inicio);
  }
  apartarCanchas(t, [d], usuario);
  // Una cancha que ya no es del torneo (se quitó al «rehacer lo que falta»
  // porque se descompuso o se necesitó) se queda apartada sólo hasta que
  // empieza el turno que sigue a su último partido de verdad. Antes se
  // apartaba el día entero: en la agenda seguía ocupada y nadie la podía
  // rentar aunque ya no se jugara ahí. Un regalado (wo) no la ocupa. El
  // bloque empieza a la misma hora que los demás, así la próxima vez que se
  // reaparte el día se reconoce como suyo y no se queda colgado.
  const partidos = (dia === 1 ? t.rol?.partidos : t.copas?.partidos) ?? [];
  const lista = (dia === 1 ? t.rol?.lista : t.copas?.lista) ?? [];
  const minutos = dia === 1 ? t.minutos1 : t.minutos2;
  for (const c of new Set(partidos.filter((p) => !p.wo && p.cancha && !t.canchas.includes(p.cancha)).map((p) => p.cancha))) {
    const ultimo = Math.max(...partidos.filter((p) => !p.wo && p.cancha === c).map((p) => p.turno));
    const sigue = lista.find((k) => k.numero === ultimo + 1)?.hora;
    const fin = Math.min(d.fin, sigue ?? (lista.find((k) => k.numero === ultimo)?.hora ?? d.inicio) + minutos);
    if (fin > d.inicio) apartarCanchas({ ...t, canchas: [c] }, [{ ...d, fin }], usuario);
  }
  // En un torneo de un solo día las copas empiezan cuando acaban los grupos:
  // si el primer bloque se alargó, el de las copas se recorre con él (se
  // quedaba el viejo, encimado sobre el final de los grupos).
  // (También antes de empezar, cuando ya hay rol con sus canchas apartadas.)
  if (dia === 1 && t.horario.dia2 && t.horario.dia2.fecha === d.fecha && ['inscripcion', 'grupos'].includes(t.estado)) reapartarDia(id, 2, usuario);
}

/**
 * El calendario de la liga: jornada tras jornada, todos contra todos en su
 * división, un partido por pareja por jornada. Aparta las canchas de cada
 * jornada en su día, y la liguilla en el suyo.
 */
function generarCalendarioLiga(t, est, usuario, ahora = Date.now()) {
  const cal = calendarioLiga(t.grupos.map((g) => g.parejas.map((p) => p.id)), t.canchas, t.ligaVueltas);
  return enTransaccion(() => {
    base().prepare("DELETE FROM torneos_partidos WHERE torneo_id = ? AND fase = 'grupos'").run(t.id);
    soltarCanchas(t.id, 'Se volvió a generar el calendario');
    const meter = base().prepare(`
      INSERT INTO torneos_partidos (torneo_id, fase, llave, dia, turno, cancha, pareja_a, pareja_b)
      VALUES (?, 'grupos', ?, ?, ?, ?, ?, ?)`);
    for (const p of cal.partidos) meter.run(t.id, p.grupo, p.jornada, p.turno, p.cancha, p.a, p.b);
    base().prepare('UPDATE torneos SET liga_turnos = ? WHERE id = ?').run(cal.turnosPorJornada, t.id);
    if (t.inicio1 + cal.turnosPorJornada * t.minutos1 > topeDelDia()) {
      throw alto('Así cada jornada acabaría después de la hora en que cierran las canchas. Empieza más temprano, haz los turnos más cortos o usa más canchas.');
    }
    const tt = { ...t, ligaTurnos: cal.turnosPorJornada };
    const h = horario(tt, { ...est, jornadas: cal.jornadas }, cal.turnosPorJornada);
    const dias = Array.from({ length: cal.jornadas }, (_, j) => ({ ...h.dia1, fecha: fechaJornada(t, j + 1) }));
    if (t.ligaLiguilla) dias.push(h.dia2);
    apartarCanchas(t, dias, usuario, ahora);
    anotarEvento({ tipo: 'torneo.calendario-liga', referencia: `torneo:${t.id}`, usuario,
      detalle: { partidos: cal.partidos.length, jornadas: cal.jornadas, turnosPorJornada: cal.turnosPorJornada } });
    return buscarTorneo(t.id);
  });
}

function apartarCanchas(t, dias, usuario, ahora = Date.now()) {
  const cfg = leerConfig();
  for (const d of dias) {
    if (!d || d.fin <= d.inicio) continue;
    // Hoy, un juego en «tiempo libre» ocupa su cancha hasta ahora y una hora
    // más (igual que al reservar en Canchas). Sin la hora, contaba sólo su
    // primera hora: el de las 4 que seguía jugando a las 6:45 no frenaba
    // apartar esa cancha para el torneo de las 7.
    const ahoraMin = d.fecha === hoyCanchas(ahora) ? minutoDelDia(ahora) : null;
    for (const c of t.canchas) {
      const otras = base().prepare(
        "SELECT * FROM reservas_cancha WHERE fecha = ? AND cancha = ? AND estado IN ('reservada','jugando') AND COALESCE(torneo_id, 0) <> ?"
      ).all(d.fecha, c, t.id);
      const choque = choqueCon({ cancha: c, inicio: d.inicio, fin: d.fin }, otras, ahoraMin);
      if (choque) {
        throw alto(`${cfg.canchas[c - 1]?.nombre ?? `Cancha ${c}`} ya está apartada el ${fechaTexto(d.fecha)} por ${choque.nombre} de ${textoHora(choque.inicio)} a ${choque.fin == null ? 'tiempo libre' : textoHora(choque.fin)}. Muévela o cambia el horario del torneo.`);
      }
      base().prepare(`
        INSERT INTO reservas_cancha (fecha, cancha, inicio, fin, nombre, torneo_id, creada_por, creada_nom)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(d.fecha, c, d.inicio, d.fin, `🏅 ${t.nombre}`, t.id, usuario?.id ?? null, usuario?.nombre ?? null);
    }
  }
}

/**
 * Una pareja se retira con el torneo o la liga ya empezados (lesión, no
 * llegó). No se puede «dar de baja»: ya jugó partidos que cuentan. Lo que le
 * faltaba se da por ganado al rival 11–0 —así nadie se queda sin marcador y
 * se pueden armar las copas o cerrar— y ya no clasifica a nada.
 * Con `regreso`, se deshace: sus partidos regalados vuelven a quedar pendientes.
 */
export function retirarPareja({ id, parejaId, regreso = false, usuario }) {
  const f = exigirTorneo(id, ['grupos', 'copas']);
  const p = base().prepare("SELECT * FROM torneos_parejas WHERE id = ? AND torneo_id = ? AND estado = 'inscrita'").get(parejaId, id);
  if (!p) throw alto('Esa pareja no está en el torneo.');
  const nombre = p.jugador2 ? `${p.jugador1} y ${p.jugador2}` : p.jugador1;
  if (Boolean(p.retirada) === !regreso) throw alto(regreso ? `${nombre} no está retirada.` : `${nombre} ya está retirada.`);
  return enTransaccion(() => {
    const suyos = base().prepare(
      'SELECT * FROM torneos_partidos WHERE torneo_id = ? AND (pareja_a = ? OR pareja_b = ?) ORDER BY dia, turno, id'
    ).all(id, parejaId, parejaId);
    if (regreso) {
      if (f.estado === 'copas' && suyos.some((x) => x.wo && x.fase === 'grupos')) {
        throw alto('Las copas ya se armaron contando sus partidos como perdidos. Para regresarla, primero deshaz las copas.');
      }
      for (const x of suyos.filter((y) => y.wo)) {
        if (x.fase !== 'grupos' && x.ronda !== 'final') avanzarGanador(id, x, null);
        base().prepare('UPDATE torneos_partidos SET puntos_a = NULL, puntos_b = NULL, nombres_a = NULL, nombres_b = NULL, wo = 0 WHERE id = ?').run(x.id);
      }
      base().prepare('UPDATE torneos_parejas SET retirada = 0 WHERE id = ?').run(parejaId);
    } else {
      base().prepare('UPDATE torneos_parejas SET retirada = 1 WHERE id = ?').run(parejaId);
      for (const x of suyos.filter((y) => y.puntos_a == null && y.pareja_a && y.pareja_b)) {
        const esA = x.pareja_a === parejaId;
        base().prepare('UPDATE torneos_partidos SET puntos_a = ?, puntos_b = ?, wo = 1 WHERE id = ?').run(esA ? 0 : 11, esA ? 11 : 0, x.id);
        if (x.fase !== 'grupos' && x.ronda !== 'final') avanzarGanador(id, x, esA ? x.pareja_b : x.pareja_a);
      }
    }
    anotarEvento({ tipo: regreso ? 'torneo.regreso' : 'torneo.retiro', referencia: `torneo:${id}`, usuario, detalle: { parejaId, pareja: nombre } });
    return buscarTorneo(id);
  });
}

/**
 * Inscribir una pareja con el torneo o la liga YA EMPEZADOS (llegó tarde, o
 * se abrió un lugar). Entra a un grupo y se le crean sus partidos contra
 * todas las de ese grupo, acomodados en lo que falta por jugar:
 *
 *  · TORNEO: en el primer turno que viene donde las dos parejas estén libres
 *    y haya cancha; si no hay, en turnos nuevos al final (el día se alarga y
 *    la agenda se entera).
 *  · LIGA: un partido por jornada desde la primera que no se ha jugado; si
 *    las jornadas no alcanzan, se agregan al final, con sus canchas, y la
 *    liguilla se recorre.
 *
 * Los partidos ya jugados no se tocan. Sólo durante los grupos: con las
 * copas armadas ya no hay a dónde entrar.
 */
export function altaTardia({ id, nombres, grupo = null, usuario }) {
  const f = exigirTorneo(id, ['grupos']);
  const [leida] = leerParejas(String(nombres ?? ''));
  if (!leida?.jugador1 || !leida?.jugador2) throw alto('Escribe los dos nombres: «Ana Ruiz y Beto Luna».');
  const t0 = buscarTorneo(id);
  if (!t0.rol) throw alto('Ese torneo todavía no tiene rol.');
  const liga = t0.tipo === 'liga';
  const inscritas = t0.parejas.filter((p) => p.estado === 'inscrita');
  for (const jug of [leida.jugador1, leida.jugador2]) {
    const dup = inscritas.find((p) => [p.jugador1, p.jugador2].filter(Boolean).some((n) => plano(n) === plano(jug)));
    if (dup) throw alto(`${jug} ya está en este ${liga ? 'liga' : 'torneo'} (${dup.nombre}).`);
  }
  const numeros = t0.grupos.map((g) => g.numero);
  grupo = grupo == null || grupo === '' ? [...t0.grupos].sort((x, y) => x.parejas.length - y.parejas.length)[0].numero : entero(grupo);
  if (!numeros.includes(grupo)) throw alto(liga ? 'Esa división no existe.' : 'Ese grupo no existe.');
  const delGrupo = t0.grupos.find((g) => g.numero === grupo).parejas;
  const rivales = delGrupo.filter((p) => !p.retirada);
  // La que ya se retiró también le toca, ya ganado 11–0 como a todas las del
  // grupo: sin ese partido la nueva jugaba uno menos que las demás, y en la
  // tabla salía con un ganado menos que las que sí se lo llevaron.
  const retiradas = delGrupo.filter((p) => p.retirada);

  return enTransaccion(() => {
    const k = claveDe(leida.jugador1, leida.jugador2);
    const vieja = base().prepare('SELECT id FROM torneos_parejas WHERE torneo_id = ? AND clave = ?').get(id, k);
    const orden = base().prepare('SELECT COALESCE(MAX(orden), 0) + 1 AS o FROM torneos_parejas WHERE torneo_id = ?').get(id).o;
    const nivel = nivelDePareja(leida.jugador1, leida.jugador2);
    let nuevaId;
    if (vieja) {
      base().prepare("UPDATE torneos_parejas SET estado = 'inscrita', retirada = 0, grupo = ?, orden = ? WHERE id = ?").run(grupo, orden, vieja.id);
      nuevaId = vieja.id;
    } else {
      nuevaId = Number(base().prepare(`
        INSERT INTO torneos_parejas (torneo_id, jugador1, jugador2, clave, orden, nivel, grupo) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(id, leida.jugador1.slice(0, 40), leida.jugador2.slice(0, 40), k, orden, nivel, grupo).lastInsertRowid);
    }
    // El cupo no estorba: si ya estaba lleno, crece con ella.
    base().prepare('UPDATE torneos SET max_parejas = MAX(max_parejas, ?) WHERE id = ?').run(inscritas.length + 1, id);
    for (const jug of [leida.jugador1, leida.jugador2]) {
      anotarEventoCliente(registrarSinFallar({ nombre: jug, origen: f.tipo }), f.tipo, id, f.fecha1);
    }

    const todos = () => base().prepare("SELECT * FROM torneos_partidos WHERE torneo_id = ? AND fase = 'grupos'").all(id);
    const ocupado = (lista, turno) => lista.filter((x) => x.turno === turno);
    const libreEn = (lista, turno, a, b) => {
      const ahi = ocupado(lista, turno);
      if (ahi.some((x) => [x.pareja_a, x.pareja_b].includes(a) || [x.pareja_a, x.pareja_b].includes(b))) return null;
      return t0.canchas.find((c) => !ahi.some((x) => x.cancha === c)) ?? null;
    };
    const meter = base().prepare(`
      INSERT INTO torneos_partidos (torneo_id, fase, llave, dia, turno, cancha, pareja_a, pareja_b)
      VALUES (?, 'grupos', ?, ?, ?, ?, ?, ?)`);
    let turnosNuevos = 0, jornadasNuevas = 0, desdeJornada = null;

    /**
     * Los regalados contra las retiradas no se juegan, pero ocupan su lugar en
     * el rol (una cancha de un turno), igual que los que ya le dieron a las
     * demás. Se buscan en este orden: un hueco de lo que falta donde ninguna
     * de las dos tenga otro partido (si la retirada regresa, se juega ahí sin
     * encimarse); luego uno de lo ya pasado; luego cualquier hueco; luego una
     * cancha que no es del torneo (se enseña como columna aparte, como la que
     * se quita al «rehacer», y no se aparta en la agenda). Sólo si no cabe en
     * ningún lado: un turno nuevo al final (torneo).
     */
    const otrasCanchas = leerConfig().canchas.map((_, i) => i + 1).filter((c) => !t0.canchas.includes(c));
    const regalar = (desde, diaDe) => {
      for (const r of retiradas.filter((x) => x.id !== nuevaId)) {
        const lista = todos();
        const total = Math.max(...lista.map((x) => x.turno));
        const turnos = [];
        for (let k = desde; k <= total; k++) turnos.push(k);
        for (let k = 1; k < desde; k++) turnos.push(k);
        const hueco = (k, sinEllas, canchas) => {
          const ahi = ocupado(lista, k);
          if (sinEllas && ahi.some((x) => [x.pareja_a, x.pareja_b].some((q) => q === nuevaId || q === r.id))) return null;
          return canchas.find((c) => !ahi.some((x) => x.cancha === c)) ?? null;
        };
        let lugar = null;
        for (const [sinEllas, canchas] of [[true, t0.canchas], [false, t0.canchas], [true, otrasCanchas], [false, otrasCanchas]]) {
          for (const k of turnos) {
            const c = hueco(k, sinEllas, canchas);
            if (c != null) { lugar = { turno: k, cancha: c }; break; }
          }
          if (lugar) break;
        }
        if (!lugar && !liga) { lugar = { turno: total + 1, cancha: t0.canchas[0] }; turnosNuevos++; }
        // Liga con todas las canchas del bar llenas en todas las jornadas: el
        // regalado va en una columna aparte. No se juega, así que no estorba.
        if (!lugar) lugar = { turno: desde, cancha: Math.max(...t0.canchas, ...otrasCanchas) + 1 };
        base().prepare(`
          INSERT INTO torneos_partidos (torneo_id, fase, llave, dia, turno, cancha, pareja_a, pareja_b, puntos_a, puntos_b, wo)
          VALUES (?, 'grupos', ?, ?, ?, ?, ?, ?, 0, 11, 1)`).run(id, grupo, diaDe(lugar.turno), lugar.turno, lugar.cancha, r.id, nuevaId);
      }
    };

    if (!liga) {
      const desde = Math.max(1, f.turno_actual + 1);
      for (const r of rivales) {
        const lista = todos();
        const total = Math.max(...lista.map((x) => x.turno));
        let turno = null, cancha = null;
        for (let q = desde; q <= total && cancha == null; q++) { cancha = libreEn(lista, q, nuevaId, r.id); if (cancha != null) turno = q; }
        if (cancha == null) { turno = total + 1; cancha = t0.canchas[0]; turnosNuevos++; }
        meter.run(id, grupo, 1, turno, cancha, r.id, nuevaId);
      }
      regalar(Math.max(1, f.turno_actual + 1), () => 1);
      if (turnosNuevos) reapartarDia(id, 1, usuario);
    } else {
      const T0 = f.liga_turnos;
      const lista0 = todos();
      const jugadas = lista0.filter((x) => x.puntos_a != null && !x.wo).map((x) => x.dia);
      desdeJornada = Math.max(jugadas.length ? Math.max(...jugadas) + 1 : 1, Math.ceil(Math.max(1, f.turno_actual) / T0));
      const ultima0 = Math.max(...lista0.map((x) => x.dia));
      // Se prueba en papel, sin tocar la base: con los turnos de siempre, y
      // con UN turno más por jornada. Si las canchas ya van llenas en todos
      // los turnos, sin ese turno extra cada partido suyo necesitaría una
      // jornada nueva (6 partidos = 6 semanas más de liga).
      const acomodar = (T) => {
        const lista = lista0.map((x) => ({ ...x, turno: (x.dia - 1) * T + ((x.turno - 1) % T0) + 1 }));
        const puestos = [];
        for (const r of rivales) {
          for (let j = desdeJornada, puesto = false; !puesto; j++) {
            if (j > ultima0 + rivales.length + 1) throw alto('No encontré dónde acomodar sus partidos.');
            // Una por jornada para la pareja nueva.
            if (lista.some((x) => x.dia === j && [x.pareja_a, x.pareja_b].includes(nuevaId))) continue;
            for (let l = 1; l <= T && !puesto; l++) {
              const turno = (j - 1) * T + l;
              const cancha = libreEn(lista, turno, nuevaId, r.id);
              if (cancha == null) continue;
              const x = { dia: j, turno, cancha, pareja_a: r.id, pareja_b: nuevaId };
              lista.push(x); puestos.push(x); puesto = true;
            }
          }
        }
        return { T, puestos, ultima: Math.max(ultima0, ...puestos.map((x) => x.dia)) };
      };
      let plan = acomodar(T0);
      if (plan.ultima > ultima0 && t0.inicio1 + (T0 + 1) * t0.minutos1 <= topeDelDia()) {
        const conOtroTurno = acomodar(T0 + 1);
        if (conOtroTurno.ultima < plan.ultima) plan = conOtroTurno;
      }
      if (plan.T !== T0) {
        // Un turno más por jornada: los turnos de todos se renumeran (de atrás
        // para adelante), y con ellos el turno en curso y sus horas reales.
        const mover = (k) => (Math.ceil(k / T0) - 1) * plan.T + ((k - 1) % T0) + 1;
        base().prepare("UPDATE torneos_partidos SET turno = (dia - 1) * ? + ((turno - 1) % ?) + 1 WHERE torneo_id = ? AND fase = 'grupos'").run(plan.T, T0, id);
        let reales = {};
        try { reales = JSON.parse(f.turnos_reales || '{}'); } catch { reales = {}; }
        const nuevas = Object.fromEntries(Object.entries(reales).map(([k, v]) => [mover(Number(k)), v]));
        base().prepare('UPDATE torneos SET liga_turnos = ?, turno_actual = ?, turnos_reales = ? WHERE id = ?')
          .run(plan.T, f.turno_actual > 0 ? mover(f.turno_actual) : f.turno_actual, JSON.stringify(nuevas), id);
        turnosNuevos = 1;
      }
      for (const x of plan.puestos) meter.run(id, grupo, x.dia, x.turno, x.cancha, x.pareja_a, x.pareja_b);
      regalar((desdeJornada - 1) * plan.T + 1, (k) => Math.ceil(k / plan.T));
      const ultima = Math.max(...todos().map((x) => x.dia));
      jornadasNuevas = ultima - ultima0;
      // Las canchas de lo que falta se vuelven a apartar (hay fechas nuevas y la liguilla se recorre).
      const n = buscarTorneo(id);
      base().prepare(`
        UPDATE reservas_cancha SET estado = 'cancelada', motivo = 'Entró una pareja a la liga', version = version + 1
         WHERE torneo_id = ? AND estado = 'reservada' AND fecha >= ?`).run(id, fechaJornada(n, desdeJornada));
      if (jornadasNuevas && n.fecha2 && fechaJornada(n, ultima) >= n.fecha2) base().prepare('UPDATE torneos SET fecha2 = NULL WHERE id = ?').run(id);
      const m = buscarTorneo(id);
      const dias = [];
      for (let j = desdeJornada; j <= ultima; j++) dias.push({ ...m.horario.dia1, fecha: fechaJornada(m, j) });
      if (m.ligaLiguilla) dias.push(m.horario.dia2);
      apartarCanchas(m, dias, usuario);
    }
    const nombre = `${leida.jugador1} y ${leida.jugador2}`;
    anotarEvento({ tipo: 'torneo.alta-tardia', referencia: `torneo:${id}`, usuario,
      detalle: { pareja: nombre, grupo, partidos: rivales.length, regalados: retiradas.length, turnosNuevos, jornadasNuevas } });
    return { torneo: buscarTorneo(id), alta: { nombre, partidos: rivales.length, regalados: retiradas.length, turnosNuevos, jornadasNuevas, desdeJornada } };
  });
}

/**
 * Posponer una jornada de la liga: ésa y todas las que siguen (y la
 * liguilla) se recorren un periodo. Suelta las canchas de las fechas viejas
 * y aparta las nuevas; si alguna ya está ocupada, lo dice y no cambia nada.
 */
export function posponerJornada({ id, jornada, usuario }) {
  exigirTorneo(id, ['inscripcion', 'grupos']);
  const t = buscarTorneo(id);
  if (t.tipo !== 'liga') throw alto('Sólo las ligas tienen jornadas.');
  if (!t.rol) throw alto('Primero genera el calendario.');
  const total = t.rol.jornadas;
  jornada = entero(jornada);
  if (!(jornada >= 1 && jornada <= total + (t.ligaLiguilla ? 1 : 0))) throw alto('Esa jornada no existe.');
  const conMarcador = base().prepare(
    "SELECT COUNT(*) AS n FROM torneos_partidos WHERE torneo_id = ? AND fase = 'grupos' AND dia >= ? AND puntos_a IS NOT NULL AND wo = 0"
  ).get(id, jornada).n;
  if (conMarcador) throw alto('Esa jornada (o una posterior) ya tiene marcadores: sólo se pospone lo que no se ha jugado.');
  return enTransaccion(() => {
    const vieja = jornada <= total ? fechaJornada(t, jornada) : t.horario.dia2.fecha;
    base().prepare(`
      UPDATE reservas_cancha SET estado = 'cancelada', motivo = 'Se pospuso la jornada', version = version + 1
       WHERE torneo_id = ? AND estado = 'reservada' AND fecha >= ?`).run(id, vieja);
    const pausas = [...t.ligaPausas, jornada].sort((x, y) => x - y);
    // Si la liguilla tenía su fecha escrita y las jornadas ya la alcanzan, vuelve a calcularse sola.
    const t2 = { ...t, ligaPausas: pausas };
    const quitarFecha2 = t.fecha2 && fechaJornada(t2, total) >= t.fecha2;
    base().prepare('UPDATE torneos SET liga_pausas = ?, fecha2 = CASE WHEN ? THEN NULL ELSE fecha2 END WHERE id = ?')
      .run(JSON.stringify(pausas), quitarFecha2 ? 1 : 0, id);
    const n = buscarTorneo(id);
    const dias = [];
    for (let j = jornada; j <= total; j++) dias.push({ ...n.horario.dia1, fecha: fechaJornada(n, j) });
    if (n.ligaLiguilla) dias.push(n.horario.dia2);
    apartarCanchas(n, dias, usuario);
    anotarEvento({ tipo: 'torneo.posponer', referencia: `torneo:${id}`, usuario, detalle: { jornada, de: vieja, a: dias[0]?.fecha } });
    return buscarTorneo(id);
  });
}

/** ¡A jugar! Empieza el primer turno y se apunta la hora de verdad. */
export function empezarTorneo({ id, usuario, ahora = Date.now() }) {
  exigirTorneo(id, ['inscripcion']);
  const t = buscarTorneo(id);
  if (!t.rol) throw alto('Primero genera el rol (paso 4).');
  base().prepare("UPDATE torneos SET estado = 'grupos', turno_actual = 1, turnos_reales = ? WHERE id = ?")
    .run(JSON.stringify({ 1: minutoDelDia(ahora) }), id);
  anotarEvento({ tipo: 'torneo.empezar', referencia: `torneo:${id}`, usuario, detalle: {} });
  return buscarTorneo(id);
}

/**
 * Pasar al siguiente turno (o regresar uno, si se tocó por error). Al
 * avanzar se apunta la hora real en que empezó: con eso los turnos que
 * siguen se recorren solos en la pantalla y en la tele.
 */
export function cambiarTurno({ id, delta = 1, usuario, ahora = Date.now() }) {
  const f = exigirTorneo(id, ['grupos', 'copas']);
  const t = buscarTorneo(id);
  const enCopas = f.estado === 'copas';
  if (enCopas && f.turno_actual === 0) throw alto('Las copas todavía no empiezan.');
  const nuevo = f.turno_actual + (Number(delta) < 0 ? -1 : 1);
  if (nuevo < 1) throw alto('Ya es el primer turno.');
  if (nuevo > t.juego.total) throw alto(`Ése era el último turno de ${t.juego.que}.`);
  const reales = { ...(enCopas ? t.turnosReales2 : t.turnosReales) };
  // En la liga, pasar al primer turno de la jornada de la semana que entra no
  // apunta la hora de HOY en ese día (salía «vamos 202 min tarde»): sólo se
  // apunta cuando ese turno se juega el día que le toca.
  const diaDelTurno = t.tipo === 'liga' && !enCopas && t.ligaTurnos ? fechaJornada(t, Math.ceil(nuevo / t.ligaTurnos)) : null;
  const esHoy = !diaDelTurno || diaDelTurno === new Date(ahora).toLocaleDateString('sv-SE');
  if (nuevo > f.turno_actual && esHoy) reales[nuevo] = minutoDelDia(ahora);
  base().prepare(`UPDATE torneos SET turno_actual = ?, ${enCopas ? 'turnos_reales2' : 'turnos_reales'} = ? WHERE id = ?`)
    .run(nuevo, JSON.stringify(reales), id);
  anotarEvento({ tipo: 'torneo.turno', referencia: `torneo:${id}`, usuario, detalle: { turno: nuevo } });
  return buscarTorneo(id);
}

/** El marcador de un partido. Vacíos los dos = se borra (se capturó mal). */
export function marcadorTorneo({ id, partidoId, puntosA, puntosB, usuario }) {
  exigirTorneo(id, ['grupos', 'copas']);
  const p = base().prepare('SELECT * FROM torneos_partidos WHERE id = ? AND torneo_id = ?').get(partidoId, id);
  if (!p) throw alto('Ese partido no está en el torneo.');
  const f = fila(id);
  if (p.fase === 'grupos' && f.estado === 'copas') {
    throw alto('Las copas ya se armaron con la tabla de los grupos. Para corregir un marcador del primer día, deshaz las copas (paso 7).');
  }
  if (p.fase !== 'grupos' && (!p.pareja_a || !p.pareja_b)) throw alto('Todavía no se sabe quién juega ese partido.');
  const vacio = (x) => x === '' || x == null;
  let a = null, b = null;
  if (!(vacio(puntosA) && vacio(puntosB))) {
    // Sólo números enteros: «11.7» o «1e1» no son puntos.
    if (![puntosA, puntosB].every((x) => /^\s*\d{1,2}\s*$/.test(String(x)))) throw alto('Los puntos son números enteros de 0 a 99.');
    a = entero(puntosA); b = entero(puntosB);
    if (a === b) throw alto('Un partido no puede quedar empatado: alguien tiene que ganar.');
  }
  return enTransaccion(() => {
    // Con el marcador se apunta QUIÉN lo jugó: si después entra un suplente,
    // este partido sigue siendo de quien estuvo en la cancha.
    const nombres = (pid) => (a == null || !pid ? null : nombresDe(pid));
    base().prepare('UPDATE torneos_partidos SET puntos_a = ?, puntos_b = ?, nombres_a = ?, nombres_b = ?, wo = 0 WHERE id = ?')
      .run(a, b, nombres(p.pareja_a), nombres(p.pareja_b), partidoId);
    if (p.fase !== 'grupos' && p.ronda !== 'final') avanzarGanador(id, p, a == null ? null : a > b ? p.pareja_a : p.pareja_b);
    anotarEvento({ tipo: 'torneo.marcador', referencia: `torneo:${id}`, usuario, detalle: { partidoId, a, b } });
    return buscarTorneo(id);
  });
}

/** Los nombres de una pareja como están ahora, listos para guardarse en un partido. */
function nombresDe(parejaId) {
  const x = base().prepare('SELECT jugador1, jugador2 FROM torneos_parejas WHERE id = ?').get(parejaId);
  return x ? JSON.stringify([x.jugador1, x.jugador2].filter(Boolean)) : null;
}

/**
 * El ganador de un partido de copa pasa solo a su lugar en la siguiente
 * ronda. Si se corrige el marcador y cambia el ganador, se cambia allá
 * también, siempre que ese partido no se haya jugado ya.
 */
function avanzarGanador(id, p, ganador) {
  const { llave, lado } = siguienteDeLlave(p.llave);
  const sig = base().prepare(`
    SELECT * FROM torneos_partidos WHERE torneo_id = ? AND fase = ? AND llave = ? AND ronda = ?`)
    .get(id, p.fase, llave, p.ronda === 'cuartos' ? 'semis' : 'final');
  if (!sig) return;
  const col = lado === 'a' ? 'pareja_a' : 'pareja_b';
  if (sig[col] === ganador) return;
  // Un partido regalado por un retiro (wo) no se jugó: si cambia quién llega,
  // se deshace el regalo y se vuelve a decidir abajo.
  if (sig.puntos_a != null && sig.wo !== 1) throw alto('El partido siguiente ya se jugó: primero borra su marcador.');
  if (sig.puntos_a != null) {
    base().prepare('UPDATE torneos_partidos SET puntos_a = NULL, puntos_b = NULL, nombres_a = NULL, nombres_b = NULL, wo = 0 WHERE id = ?').run(sig.id);
    if (sig.ronda !== 'final') avanzarGanador(id, sig, null);
  }
  base().prepare(`UPDATE torneos_partidos SET ${col} = ? WHERE id = ?`).run(ganador, sig.id);
  // Si quien ya esperaba ahí se retiró, el que llega pasa solo (11–0, como
  // todo lo que le faltaba a la retirada). Antes, a la que se retiraba con su
  // rival todavía por saberse se le quedaba la final pendiente: seguía en la
  // llave y en la tele, y caja tenía que inventarle un marcador que sí contaba
  // en el ranking.
  const otro = lado === 'a' ? sig.pareja_b : sig.pareja_a;
  if (ganador != null && otro != null && base().prepare('SELECT retirada FROM torneos_parejas WHERE id = ?').get(otro)?.retirada === 1) {
    const ganaA = lado === 'a';
    base().prepare('UPDATE torneos_partidos SET puntos_a = ?, puntos_b = ?, wo = 1 WHERE id = ?').run(ganaA ? 11 : 0, ganaA ? 0 : 11, sig.id);
    if (sig.ronda !== 'final') avanzarGanador(id, { ...sig, [col]: ganador }, ganador);
  }
}

/**
 * Mover un partido a otro turno o a otra cancha («la 3 está ocupada,
 * pásalos a la 1»). Si en ese lugar ya hay un partido sin marcador, se
 * intercambian. No deja que una pareja quede jugando dos partidos en el
 * mismo turno.
 */
export function moverPartido({ id, partidoId, turno, cancha, usuario }) {
  const f = exigirTorneo(id, ['inscripcion', 'grupos', 'copas']);
  const t = comoTorneo(f);
  const enCopas = f.estado === 'copas';
  // El domingo se mueven los de copa; antes, los de grupo.
  const FASES = enCopas ? "fase IN ('oro','plata','bronce')" : "fase = 'grupos'";
  const p = base().prepare(`SELECT * FROM torneos_partidos WHERE id = ? AND torneo_id = ? AND ${FASES}`).get(partidoId, id);
  if (!p) throw alto('Ese partido no está en el rol.');
  if (p.puntos_a != null) throw alto('Ese partido ya tiene marcador: ya no se mueve.');
  turno = entero(turno); cancha = entero(cancha);
  const total = base().prepare(`SELECT MAX(turno) AS m FROM torneos_partidos WHERE torneo_id = ? AND ${FASES}`).get(id).m;
  const enJuego = f.estado === 'grupos' || (enCopas && f.turno_actual > 0);
  if (!(turno >= 1 && turno <= total + 1)) throw alto('Ese turno no existe.');
  if (enJuego && turno < f.turno_actual) throw alto('Ese turno ya pasó.');
  // En la liga, un partido se mueve dentro de su misma jornada (otro día sería otra semana).
  if (t.tipo === 'liga' && !enCopas && f.liga_turnos && Math.ceil(turno / f.liga_turnos) !== Math.ceil(p.turno / f.liga_turnos)) {
    throw alto('En la liga, un partido sólo se mueve dentro de su jornada.');
  }
  if (!t.canchas.includes(cancha)) throw alto('Esa cancha no es del torneo.');
  if (turno === p.turno && cancha === p.cancha) return buscarTorneo(id);

  return enTransaccion(() => {
    const ahi = base().prepare(`SELECT * FROM torneos_partidos WHERE torneo_id = ? AND ${FASES} AND turno = ? AND cancha = ?`).get(id, turno, cancha);
    if (ahi?.puntos_a != null) throw alto('En ese lugar hay un partido que ya se jugó.');
    if (ahi && enJuego && p.turno < f.turno_actual) throw alto('Ese partido se quedó atrás: muévelo a un lugar libre.');
    base().prepare('UPDATE torneos_partidos SET turno = ?, cancha = ? WHERE id = ?').run(turno, cancha, p.id);
    if (ahi) base().prepare('UPDATE torneos_partidos SET turno = ?, cancha = ? WHERE id = ?').run(p.turno, p.cancha, ahi.id);

    for (const k of new Set([turno, p.turno])) {
      // Un regalado por retiro (wo) no se juega: no cuenta como «otro partido».
      const ids = base().prepare(`SELECT pareja_a, pareja_b FROM torneos_partidos WHERE torneo_id = ? AND ${FASES} AND turno = ? AND wo = 0`)
        .all(id, k).flatMap((x) => [x.pareja_a, x.pareja_b]).filter(Boolean);
      const doble = ids.find((x, i) => ids.indexOf(x) !== i);
      if (doble) {
        const q = base().prepare('SELECT jugador1, jugador2 FROM torneos_parejas WHERE id = ?').get(doble);
        throw alto(`Así ${q.jugador1}${q.jugador2 ? ` y ${q.jugador2}` : ''} jugarían dos partidos en el turno ${k}.`);
      }
    }
    // En las copas, cada ronda va después de la que la alimenta y antes de la que sigue.
    if (enCopas) for (const m of [p, ahi].filter(Boolean)) revisarOrdenDeCopa(id, m.id);
    anotarEvento({ tipo: 'torneo.mover', referencia: `torneo:${id}`, usuario, detalle: { partidoId, turno, cancha, cambioCon: ahi?.id ?? null } });
    // Un partido llevado a un turno nuevo al final alarga el día: la agenda se
    // entera. También antes de empezar: el rol ya apartó las canchas, y sin
    // esto el último turno quedaba sin apartar (alguien podía rentar la cancha
    // encima) y nadie revisaba que no se pasara del cierre.
    if (turno > total) reapartarDia(id, enCopas ? 2 : 1, usuario);
    return buscarTorneo(id);
  });
}

const RONDA_ANTES = { semis: 'cuartos', final: 'semis' };
const RONDA_DESPUES = { cuartos: 'semis', semis: 'final' };

function revisarOrdenDeCopa(id, partidoId) {
  const p = base().prepare('SELECT * FROM torneos_partidos WHERE id = ?').get(partidoId);
  const de = (ronda, llaves) => base().prepare(`SELECT turno FROM torneos_partidos WHERE torneo_id = ? AND fase = ? AND ronda = ? AND llave IN (${llaves.map(() => '?').join(',')})`)
    .all(id, p.fase, ronda, ...llaves).map((x) => x.turno);
  const antes = RONDA_ANTES[p.ronda] ? de(RONDA_ANTES[p.ronda], [p.llave * 2 - 1, p.llave * 2]) : [];
  const despues = RONDA_DESPUES[p.ronda] ? de(RONDA_DESPUES[p.ronda], [Math.ceil(p.llave / 2)]) : [];
  if (antes.some((k) => k >= p.turno)) throw alto('Así ese partido iría antes de saber quién lo juega.');
  if (despues.some((k) => k <= p.turno)) throw alto('Así ese partido iría después de la ronda que sigue.');
}

/**
 * Rehacer lo que falta: los partidos sin marcador de los turnos que no han
 * empezado se vuelven a acomodar desde el siguiente turno. Sirve cuando se
 * descompone una cancha (o se libera otra) a media tarde. Quien jugó en el
 * turno que va, no juega en el siguiente.
 */
export function rehacerRol({ id, canchas, usuario }) {
  const f = exigirTorneo(id, ['grupos']);
  const t = comoTorneo(f);
  if (t.tipo === 'liga') throw alto('En la liga cada jornada es otro día: mueve los partidos dentro de su jornada.');
  const cfg = leerConfig();
  const usar = canchas == null ? t.canchas
    : [...new Set(canchas.map(Number))].filter((c) => cfg.canchas[c - 1]?.activa).sort();
  if (!usar.length) throw alto('Escoge al menos una cancha en servicio.');
  const todos = partidosDe(id, 'grupos');
  // Lo nuevo se acomoda después del último turno con un partido de verdad ya
  // jugado: si caja capturó el turno 5 y regresó al 4 con «◀», los del 5 se
  // quedan donde están y nadie más cae encima de ellos.
  const tope = Math.max(f.turno_actual, ...todos.filter((p) => p.puntos_a != null && !p.wo).map((p) => p.turno));
  const pendientes = todos.filter((p) => p.puntos_a == null && p.turno > tope);
  // Los regalados por un retiro (11–0) de los turnos que vienen no se juegan,
  // pero siguen ocupando su lugar: antes se les encimaba un partido de verdad
  // en la misma cancha y uno de los dos desaparecía de la tabla del rol.
  const regalados = todos.filter((p) => p.wo && p.turno > tope);
  if (!pendientes.length) throw alto('Ya no hay partidos por acomodar.');
  const ultimo = {};
  for (const p of todos.filter((x) => x.turno <= tope)) {
    for (const k of [p.pareja_a, p.pareja_b]) ultimo[k] = Math.max(ultimo[k] ?? 0, p.turno);
  }
  const rol = armarRol(pendientes.map((p) => ({ id: p.id, a: p.pareja_a, b: p.pareja_b, grupo: p.llave })), usar,
    { desde: tope + 1, ultimo });
  return enTransaccion(() => {
    const porPar = new Map(pendientes.map((p) => [`${p.pareja_a}-${p.pareja_b}`, p.id]));
    for (const p of rol.partidos) {
      base().prepare('UPDATE torneos_partidos SET turno = ?, cancha = ? WHERE id = ?').run(p.turno, p.cancha, porPar.get(`${p.a}-${p.b}`));
    }
    // Cada regalado va a un hueco del rol nuevo: de preferencia donde ninguna
    // de las dos esté en otro partido; si no, a cualquier cancha libre; y sólo
    // si no hay ninguna, a un turno al final. Como no se juega, puede quedar
    // en la cancha que se quitó (la descompuesta): así no alarga el día.
    const puestos = rol.partidos.map((p) => ({ turno: p.turno, cancha: p.cancha, a: p.a, b: p.b }));
    const ultimoTurno = Math.max(tope + 1, ...puestos.map((p) => p.turno));
    const canchasRegalo = [...new Set([...usar, ...t.canchas])].sort((x, y) => x - y);
    const hueco = (k, sinParejas, w) => {
      const ahi = puestos.filter((p) => p.turno === k);
      if (sinParejas && ahi.some((p) => [p.a, p.b].includes(w.pareja_a) || [p.a, p.b].includes(w.pareja_b))) return null;
      const c = canchasRegalo.find((x) => !ahi.some((p) => p.cancha === x));
      return c == null ? null : { turno: k, cancha: c };
    };
    for (const w of regalados) {
      let lugar = null;
      for (let k = tope + 1; k <= ultimoTurno && !lugar; k++) lugar = hueco(k, true, w);
      for (let k = tope + 1; k <= ultimoTurno && !lugar; k++) lugar = hueco(k, false, w);
      for (let k = ultimoTurno + 1; !lugar; k++) lugar = hueco(k, false, w);
      puestos.push({ ...lugar, a: w.pareja_a, b: w.pareja_b });
      base().prepare('UPDATE torneos_partidos SET turno = ?, cancha = ? WHERE id = ?').run(lugar.turno, lugar.cancha, w.id);
    }
    base().prepare('UPDATE torneos SET canchas = ? WHERE id = ?').run(JSON.stringify(usar), id);
    // Con menos canchas el día se alarga: se vuelven a apartar (si alguien ya
    // reservó después, avisa y no se rehace nada).
    reapartarDia(id, 1, usuario);
    anotarEvento({ tipo: 'torneo.rehacer', referencia: `torneo:${id}`, usuario, detalle: { desde: f.turno_actual + 1, canchas: usar } });
    return buscarTorneo(id);
  });
}

/**
 * Desempate a mano: cuando dos o más parejas quedan iguales en todo, caja
 * decide el orden (con un partido extra, un volado, lo que se acuerde).
 * `orden` = [idPareja, …] del primero al último.
 */
export function desempatar({ id, orden, usuario }) {
  exigirTorneo(id, ['grupos', 'copas']);
  if (!Array.isArray(orden) || orden.length < 2) throw alto('Escoge el orden de las parejas empatadas.');
  return enTransaccion(() => {
    orden.forEach((pid, k) => {
      const r = base().prepare('UPDATE torneos_parejas SET desempate = ? WHERE id = ? AND torneo_id = ?').run(k + 1, Number(pid), id);
      if (!r.changes) throw alto('Esa pareja no está en el torneo.');
    });
    anotarEvento({ tipo: 'torneo.desempate', referencia: `torneo:${id}`, usuario, detalle: { orden } });
    return buscarTorneo(id);
  });
}

/* ── Las copas ─────────────────────────────────────────────────────────── */

/**
 * Con todos los marcadores del primer día y sin empates pendientes, arma
 * las copas: quién va a cada una, sus llaves y los turnos del domingo. Y
 * vuelve a apartar las canchas del domingo con lo que de verdad va a durar.
 */
export function armarCopas({ id, usuario }) {
  exigirTorneo(id, ['grupos']);
  const t = buscarTorneo(id);
  if (t.tipo === 'liga' && !t.ligaLiguilla) throw alto('Esta liga no lleva liguilla: al terminar las jornadas se cierra y gana el primero de la tabla.');
  const faltan = t.rol.partidos.filter((p) => !p.jugado).length;
  if (faltan) throw alto(`Faltan ${faltan === 1 ? '1 marcador' : `${faltan} marcadores`} de los grupos (paso 5).`);
  if (t.rol.empates) throw alto('Hay parejas empatadas en todo: desempátalas en «6 · Grupos».');

  const activas = t.inscritas - t.parejas.filter((x) => x.estado === 'inscrita' && x.retirada).length;
  const copas = t.tipo === 'liga' ? { oro: tamLiguilla(t.ligaLiguilla, activas), plata: 0, bronce: 0 } : repartoDeCopas(activas);
  if (t.tipo === 'liga' && !copas.oro) throw alto('Con tan pocas parejas la liguilla no deja a nadie fuera: cierra la liga con la tabla.');
  // Una pareja retirada no clasifica aunque sus primeros partidos la dejen arriba.
  const retiradas = new Set(t.parejas.filter((x) => x.retirada).map((x) => x.id));
  const tablas = retiradas.size ? t.rol.tablas.map((g) => {
    const filas = g.filas.filter((x) => !retiradas.has(x.id)).map((x, i) => ({ ...x, lugar: i + 1 }));
    return { ...g, filas };
  }) : t.rol.tablas;
  const clasif = clasificar(tablas, copas);
  return enTransaccion(() => {
    base().prepare("DELETE FROM torneos_partidos WHERE torneo_id = ? AND fase IN ('oro','plata','bronce')").run(id);
    const lista = [];
    const meter = base().prepare(`
      INSERT INTO torneos_partidos (torneo_id, fase, ronda, llave, dia, turno, cancha, pareja_a, pareja_b)
      VALUES (?, ?, ?, ?, 2, 0, 0, ?, ?)`);
    for (const fase of ['oro', 'plata', 'bronce']) {
      if (clasif[fase].length < 2) continue;
      const { partidos } = armarLlave(clasif[fase]);
      const ids = new Map();
      for (const p of partidos) {
        const r = meter.run(id, fase, p.ronda, p.llave, p.a ?? null, p.b ?? null);
        ids.set(`${p.nivel}-${p.llave}`, Number(r.lastInsertRowid));
      }
      for (const p of partidos) {
        const alimentan = p.nivel > 1
          ? [`${p.nivel - 1}-${p.llave * 2 - 1}`, `${p.nivel - 1}-${p.llave * 2}`].map((k) => ids.get(k)).filter(Boolean) : [];
        lista.push({ id: ids.get(`${p.nivel}-${p.llave}`), copa: fase, nivel: p.nivel, llave: p.llave, esFinal: p.ronda === 'final', alimentan });
      }
    }
    const rol = rolDeCopas(lista, t.canchas);
    for (const p of rol.partidos) base().prepare('UPDATE torneos_partidos SET turno = ?, cancha = ? WHERE id = ?').run(p.turno, p.cancha, p.id);
    base().prepare("UPDATE torneos SET estado = 'copas', turno_actual = 0, turnos_reales2 = '{}' WHERE id = ?").run(id);

    // Las canchas del domingo, con la duración de verdad.
    const est = t.estructura.elegida;
    const h = horario(t, est, t.rol.turnos, rol.turnos);
    base().prepare(`
      UPDATE reservas_cancha SET estado = 'cancelada', motivo = 'Se armaron las copas', version = version + 1
       WHERE torneo_id = ? AND estado = 'reservada' AND NOT (fecha = ? AND inicio = ?)`).run(id, h.dia1.fecha, h.dia1.inicio);
    apartarCanchas(t, [h.dia2], usuario);

    anotarEvento({ tipo: 'torneo.copas', referencia: `torneo:${id}`, usuario,
      detalle: { oro: clasif.oro.length, plata: clasif.plata.length, bronce: clasif.bronce.length, turnos: rol.turnos } });
    return buscarTorneo(id);
  });
}

/** Regresar a los grupos (se armaron con un marcador mal capturado). Sólo sin marcadores de copa. */
export function deshacerCopas({ id, usuario }) {
  const f = exigirTorneo(id, ['copas']);
  const jugados = base().prepare("SELECT COUNT(*) AS n FROM torneos_partidos WHERE torneo_id = ? AND fase IN ('oro','plata','bronce') AND puntos_a IS NOT NULL").get(id).n;
  if (jugados) throw alto('Ya hay partidos de copa con marcador: ya no se pueden deshacer.');
  return enTransaccion(() => {
    base().prepare("DELETE FROM torneos_partidos WHERE torneo_id = ? AND fase IN ('oro','plata','bronce')").run(id);
    const ultimo = base().prepare("SELECT MAX(turno) AS m FROM torneos_partidos WHERE torneo_id = ? AND fase = 'grupos'").get(id).m;
    base().prepare("UPDATE torneos SET estado = 'grupos', turno_actual = ? WHERE id = ?").run(Math.max(f.turno_actual, ultimo ?? 1), id);
    anotarEvento({ tipo: 'torneo.copas-deshechas', referencia: `torneo:${id}`, usuario, detalle: {} });
    return buscarTorneo(id);
  });
}

export function empezarCopas({ id, usuario, ahora = Date.now() }) {
  const f = exigirTorneo(id, ['copas']);
  if (f.turno_actual > 0) return buscarTorneo(id);
  base().prepare('UPDATE torneos SET turno_actual = 1, turnos_reales2 = ? WHERE id = ?')
    .run(JSON.stringify({ 1: minutoDelDia(ahora) }), id);
  anotarEvento({ tipo: 'torneo.copas-empezar', referencia: `torneo:${id}`, usuario, detalle: {} });
  return buscarTorneo(id);
}

/**
 * Cerrar el torneo: las finales ya se jugaron. Queda quién ganó cada copa y
 * cuánto se le paga a cada quien, para entregar los premios.
 */
export function cerrarTorneo({ id, usuario, ahora = Date.now() }) {
  const f = exigirTorneo(id, ['copas', 'grupos']);
  const t = buscarTorneo(id);
  if (f.estado === 'grupos') {
    // Sólo una liga sin liguilla se cierra desde las jornadas: gana la tabla.
    if (t.tipo !== 'liga' || !t.sinLiguilla) throw alto('Primero se juegan las copas.');
    if (t.rol.jugados < t.rol.partidos.length) throw alto('Faltan partidos de la liga por jugar.');
    if (t.rol.empates) throw alto('Hay parejas empatadas en todo: desempátalas antes de cerrar.');
  } else if (!t.copas?.terminadas) throw alto('Faltan finales por jugar.');
  base().prepare("UPDATE torneos SET estado = 'cerrado' WHERE id = ?").run(id);
  base().prepare(`
    UPDATE reservas_cancha SET estado = 'cancelada', motivo = 'El torneo terminó antes de lo apartado', version = version + 1
     WHERE torneo_id = ? AND estado = 'reservada' AND fecha > ?`).run(id, new Date(ahora).toLocaleDateString('sv-SE'));
  const cerrado = buscarTorneo(id);
  anotarEvento({ tipo: 'torneo.cerrar', referencia: `torneo:${id}`, usuario,
    detalle: { campeones: cerrado.campeones.map((c) => ({ copa: c.titulo, campeon: c.campeon })) } });
  return cerrado;
}

/* ── La tele ───────────────────────────────────────────────────────────── */

/**
 * Lo que ve la tele de los jugadores. SIN PIN, así que sólo va lo que de
 * todos modos se ve desde la cancha: nombres, marcadores, horas y tablas.
 * Nada de dinero, cuentas, cuotas ni premios.
 */
export function tableroTorneo(id = null) {
  const f = id ? fila(id) : base().prepare(`
    SELECT * FROM torneos WHERE estado IN ('grupos','copas','inscripcion','cerrado')
     -- Primero lo que de verdad se está jugando; una liguilla armada para otra fecha no gana la tele.
     ORDER BY CASE WHEN estado = 'copas' AND turno_actual > 0 THEN 0 WHEN estado = 'grupos' THEN 1
                   WHEN estado = 'copas' THEN 2 WHEN estado = 'inscripcion' THEN 3 ELSE 4 END, fecha1 DESC LIMIT 1`).get();
  if (!f || f.estado === 'cancelado') return { torneo: null };
  const t = buscarTorneo(f.id);
  const limpio = (p) => ({
    id: p.id, etiqueta: p.etiqueta ?? `Grupo ${p.letra}`, turno: p.turno, cancha: p.cancha,
    nombreA: sinNumero(p.nombreA), nombreB: sinNumero(p.nombreB), puntosA: p.puntosA, puntosB: p.puntosB, jugado: p.jugado,
    // Regalado porque el rival se retiró: no se juega, y la tele no lo anuncia como «sigue».
    wo: Boolean(p.wo),
  });
  const cfg = leerConfig();
  return {
    torneo: {
      id: t.id, nombre: t.nombre, categoria: t.categoria, estado: t.estado,
      canchas: t.canchas.map((c) => ({ numero: c, nombre: cfg.canchas[c - 1]?.nombre ?? `Cancha ${c}` })),
      tipo: t.tipo, porJornada: t.rol?.porJornada ?? null,
      fechaLiguilla: t.tipo === 'liga' && t.horario ? t.horario.dia2.fecha : null,
      juego: t.juego ? {
        ...t.juego,
        lista: t.juego.lista.map((k) => ({ numero: k.numero, hora: k.hora, real: k.real, jornada: k.jornada ?? null, local: k.local ?? null,
          fechaTexto: k.fechaTexto ?? null, partidos: k.partidos.map(limpio) })),
      } : null,
      tablas: t.rol?.tablas.map((g) => ({
        letra: g.letra,
        filas: g.filas.map((x) => ({ lugar: x.lugar, nombre: sinNumero(x.nombre), jugados: x.jugados, ganados: x.ganados, perdidos: x.perdidos, dif: x.dif })),
      })) ?? [],
      llaves: t.copas?.llaves.map((l) => ({
        fase: l.fase, nombre: l.nombre, campeon: sinNumero(l.campeon), subcampeon: sinNumero(l.subcampeon),
        rondas: l.rondas.map((r) => ({ nombre: r.nombre, partidos: r.partidos.map((p) => ({ ...limpio(p), hora: p.hora })) })),
      })) ?? [],
      horario: t.plan ? { dia1: { inicio: t.plan.dia1.inicio, fin: t.plan.dia1.fin }, dia2: { inicio: t.plan.dia2.inicio, fin: t.plan.dia2.fin } } : null,
      // Ya cerrado, los campeones de cada copa o división (sin premios: la tele no lleva dinero).
      campeones: t.campeones?.map((c) => ({ titulo: c.titulo, campeon: sinNumero(c.campeon), subcampeon: sinNumero(c.subcampeon) })) ?? null,
    },
  };
}

/**
 * La tele no tiene PIN: si una pareja se inscribió con un teléfono en vez de
 * nombre («+52 55 1111 2222 y Ana», pegado del chat), en la pantalla grande
 * sale «Jugador ···2222». La misma regla que la tele de las retas.
 */
const sinNumero = taparTelefonos;

/* ── El nivel de las parejas, desde el ranking ─────────────────────────── */

function nivelDePareja(j1, j2, n = null) {
  const nombres = [j1, j2].filter(Boolean);
  n ??= nivelesPorNombre(nombres);
  return estrellasDe(nombres.reduce((s, x) => s + n[x], 0) / nombres.length);
}

/**
 * Poner a todas las parejas el nivel que dice el ranking (el promedio de
 * los dos). Así la serpentina arma grupos parejos sin que caja tenga que
 * acordarse de quién juega bien.
 */
export function nivelesDelRanking({ id, usuario }) {
  exigirTorneo(id, ['inscripcion']);
  return enTransaccion(() => {
    const parejas = base().prepare("SELECT * FROM torneos_parejas WHERE torneo_id = ? AND estado = 'inscrita'").all(id);
    const niveles = nivelesPorNombre(parejas.flatMap((p) => [p.jugador1, p.jugador2]).filter(Boolean));
    let cambiaron = 0;
    for (const p of parejas) {
      const nv = nivelDePareja(p.jugador1, p.jugador2, niveles);
      if (nv !== p.nivel) { base().prepare('UPDATE torneos_parejas SET nivel = ? WHERE id = ?').run(nv, p.id); cambiaron++; }
    }
    anotarEvento({ tipo: 'torneo.niveles', referencia: `torneo:${id}`, usuario, detalle: { cambiaron } });
    return { torneo: buscarTorneo(id), cambiaron };
  });
}
