/**
 * DATOS · RETAS
 * ─────────────────────────────────────────────────────────────────────────────
 * La reta, su lista, quién llegó (con su cuenta), las rondas y los
 * marcadores. Lo que se calcula —leer el chat, armar rondas, la tabla—
 * vive en `nucleo/retas.js`; aquí sólo se guarda y se lee.
 *
 * Igual que las canchas, el momento se inyecta (`ahora`) para poder probar
 * «ya pasaron 15 minutos» sin esperarlos.
 */

import { base, enTransaccion } from '../conexion.js';
import { anotarEvento } from './eventos.js';
import { leerAjuste } from './ajustes.js';
import { abrirCuenta, anotarLinea, ponerCortesia, quitarLinea, cancelarCuenta, tocar, claveDeCuenta, buscarCuenta } from './cuentas.js';
import { nivelesPorNombre } from './ranking.js';
import { registrarSinFallar, vincularCuenta, anotarEventoCliente } from './clientes.js';
import { leerConfig, reservasDelDia, hoyCanchas, minutoDelDia } from './canchas.js';
import {
  plano, leerChat, rondasIndividual, rondasParejas, rondasQueCaben,
  tablaDePosiciones, textoInvitacion, textoLista, textoResultados, repartirPorRenglon,
} from '../../nucleo/retas.js';
import { calcularDescuento } from '../../nucleo/cuenta.js';
import { cobroDeCancha, diaDeLaSemana, choqueCon, textoHora, DIAS } from '../../nucleo/canchas.js';
import { formatear, repartir } from '../../nucleo/dinero.js';
import { esTelefono, normalizarTelefono, taparTelefonos } from '../../nucleo/clientes.js';

export const FAMILIA_RETA = 'retas';

function alto(mensaje) {
  const e = new Error(mensaje);
  e.statusCode = 400;
  return e;
}

/** AAAA-MM-DD que exista de verdad (no «2026-13-45»). */
function fechaReal(f) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(f))) return false;
  const [a, m, d] = f.split('-').map(Number);
  const x = new Date(a, m - 1, d);
  return x.getFullYear() === a && x.getMonth() === m - 1 && x.getDate() === d;
}

const negocio = () => leerAjuste('negocio.nombre', 'ONCE Social Lounge');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function fechaTexto(fecha) {
  const [, m, d] = fecha.split('-').map(Number);
  return `${DIAS[diaDeLaSemana(fecha)].toLowerCase()} ${d} de ${MESES[m - 1]}`;
}

function horaTexto(ms) {
  const d = new Date(ms);
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'a.m.' : 'p.m.'}`;
}

/**
 * El minuto de ahora si la reta es de hoy (como lo cuentan las canchas), para
 * saber hasta dónde ocupa una cancha que juega en «tiempo libre». Sin él,
 * `choqueCon` la daba por terminada a la hora de haber empezado: a las 14:30,
 * un juego libre de las 13:00 no frenaba a una reta de 14:30 en esa cancha.
 */
function minutoSiEsHoy(fecha, ahora) {
  return fecha === hoyCanchas(ahora) ? minutoDelDia(ahora) : null;
}

/* ── Leer ──────────────────────────────────────────────────────────────── */

function filaReta(id) {
  return base().prepare('SELECT * FROM retas WHERE id = ?').get(id);
}

function comoReta(f) {
  return {
    id: f.id, titulo: f.titulo, fecha: f.fecha, inicio: f.inicio, fin: f.fin,
    canchas: JSON.parse(f.canchas), max: f.max, formato: f.formato, partido: f.partido,
    minutos: f.minutos, puntos: f.puntos, cobro: f.cobro, precio: f.precio, bebida: f.bebida === 1,
    estado: f.estado, rondaActual: f.ronda_actual, rondaInicioMs: f.ronda_inicio_ms,
    motivo: f.motivo, creadaPor: f.creada_nom,
    // Quién arma los partidos y si se llevan marcadores (migración 023).
    organiza: f.organiza ?? 'resta', marcadores: f.marcadores !== 0,
    // Si sobran jugadores y canchas, 1 contra 1 en las que quedan (migración 025).
    singles: f.singles !== 0,
  };
}

function jugadoresDe(id) {
  return base().prepare(`
    SELECT j.*, l.precio AS linea_precio, l.pagado AS linea_pagada, l.cortesia AS linea_cortesia, l.cant AS linea_cant,
           (SELECT COUNT(*) FROM pagos p WHERE p.cuenta_id = j.cuenta_id) AS abonos,
           c.estado AS cuenta_estado, c.apartada AS cuenta_apartada, c.nombre AS cuenta_nombre,
           c.descuento_tipo AS desc_tipo, c.descuento_valor AS desc_valor,
           (SELECT t.subtotal FROM tickets t WHERE t.cuenta_id = j.cuenta_id AND t.anulado = 0 ORDER BY t.id DESC LIMIT 1) AS t_subtotal,
           (SELECT t.consumo FROM tickets t WHERE t.cuenta_id = j.cuenta_id AND t.anulado = 0 ORDER BY t.id DESC LIMIT 1) AS t_consumo,
           (SELECT COALESCE(SUM(x.precio * x.cant), 0) FROM lineas x WHERE x.cuenta_id = j.cuenta_id AND x.cortesia = 0) AS c_consumo
      FROM retas_jugadores j
      LEFT JOIN lineas l ON l.id = j.linea_id
      LEFT JOIN cuentas c ON c.id = j.cuenta_id
     WHERE j.reta_id = ?
     ORDER BY CASE j.estado WHEN 'dentro' THEN 0 WHEN 'espera' THEN 1 ELSE 2 END, j.orden, j.id
  `).all(id).map((j) => ({
    id: j.id, nombre: j.nombre, pareja: j.pareja, invitadoPor: j.invitado_por,
    estado: j.estado, llego: j.llego === 1, llegoMs: j.llego_ms, cuentaId: j.cuenta_id,
    precio: j.linea_precio ?? null,
    cortesia: j.linea_cortesia === 1,
    // Lo que de verdad entró por su reta (el renglón entero: en parejas fijas,
    // las dos personas). «Cobrado de la reta» sumaba el precio de lista y
    // decía $450 cuando habían entrado $225.
    cobrado: cobradoDeLaReta(j),
    // Cómo se llama su cuenta en Mesas (con apellido o apodo si se le puso).
    cuentaNombre: j.cuenta_nombre ?? null,
    // «Pagó» = su cuenta ya se cobró (o al menos el renglón de la reta).
    pago: j.cuenta_estado === 'cobrada' || j.linea_pagada === 1,
    // Si caja le canceló la cuenta en Mesas, ya no cuenta como que llegó:
    // ni juega, ni entra al reparto de la renta.
    cuentaCancelada: j.cuenta_estado === 'cancelada',
    // Se fue a media reta: ya no entra en las rondas que faltan, pero su
    // cuenta y su pago siguen como estaban.
    seFue: j.se_fue === 1,
    cant: j.linea_cant ?? null,
    // Apartada («📌 Por cobrar»): su reta quedó con lo que debía ese día; si
    // llega alguien más, la deuda del que se fue no se vuelve a repartir.
    fijo: j.linea_pagada === 1 || (j.cuenta_estado != null && j.cuenta_estado !== 'abierta') || j.abonos > 0
      || j.cuenta_apartada != null,
    aMano: j.a_mano === 1,
  }));
}

/**
 * Lo que de verdad entró por la reta de un jugador: nada si fue de cortesía, y
 * menos su parte del descuento de la cuenta, sea de porcentaje o de una
 * cantidad fija. Antes sólo se restaba el de porcentaje: con $60 de descuento
 * a una cuenta de reta + cerveza, «Cobrado de la reta» seguía diciendo $100.
 * Igual que en los torneos: con la cuenta cobrada, lo dice su ticket.
 */
function cobradoDeLaReta(j) {
  if (!j.linea_id || j.linea_cortesia === 1) return 0;
  const bruto = (j.linea_precio ?? 0) * (j.linea_cant ?? 1);
  if (j.cuenta_estado === 'cobrada') return j.t_consumo > 0 ? Math.round((bruto * j.t_subtotal) / j.t_consumo) : 0;
  if (j.linea_pagada !== 1) return 0;
  // Pagó su reta aparte («cada quien lo suyo») y la cuenta sigue abierta.
  const descuento = calcularDescuento(j.c_consumo, j.desc_tipo ? { tipo: j.desc_tipo, valor: j.desc_valor } : null);
  return j.c_consumo > 0 ? Math.round((bruto * (j.c_consumo - descuento)) / j.c_consumo) : 0;
}

function partidosDe(id) {
  return base().prepare('SELECT * FROM retas_partidos WHERE reta_id = ? ORDER BY ronda, cancha')
    .all(id).map((p) => ({
      id: p.id, ronda: p.ronda, cancha: p.cancha,
      equipo1: JSON.parse(p.equipo1), equipo2: JSON.parse(p.equipo2),
      puntos1: p.puntos1, puntos2: p.puntos2,
    }));
}

/** Lo que cuestan las canchas de la reta, si se reparte entre los jugadores. */
export function rentaDeLaReta(r) {
  const cfg = { ...leerConfig(), modo: 'reserva', unidad: 60 };
  const dia = diaDeLaSemana(r.fecha);
  const una = cobroDeCancha(cfg, { dia, inicio: r.inicio, fin: r.fin, jugados: r.fin - r.inicio }).total;
  return una * r.canchas.length;
}

/** Quién juega: en individual, cada persona; en parejas fijas, cada pareja. */
function presentes(r, jugadores) {
  const llegaron = jugadores.filter((j) => j.llego && j.estado !== 'baja' && !j.cuentaCancelada && !j.seFue);
  if (r.formato === 'individual') return { nombres: llegaron.map((j) => j.nombre) };
  const usados = new Set();
  const parejas = [];
  const sueltos = [];
  for (const j of llegaron) {
    if (usados.has(j.nombre)) continue;
    // «Juan: yo + Ana» se guarda en UN renglón (Juan, con pareja Ana): la
    // pareja llega junta. Antes se buscaba a Ana como si fuera otro renglón
    // de la lista, no se encontraba y la pareja se deshacía al armar rondas.
    if (j.pareja && !llegaron.some((x) => x !== j && plano(x.nombre) === plano(j.pareja))) {
      parejas.push([j.nombre, j.pareja]); usados.add(j.nombre); continue;
    }
    const comp = j.pareja && llegaron.find((x) => plano(x.nombre) === plano(j.pareja) && !usados.has(x.nombre));
    if (comp) { parejas.push([j.nombre, comp.nombre]); usados.add(j.nombre); usados.add(comp.nombre); }
    else if (!llegaron.some((x) => x.pareja && plano(x.pareja) === plano(j.nombre))) sueltos.push(j.nombre);
    else usados.add(j.nombre);
  }
  // Los que llegaron solos se juntan entre ellos, en el orden en que llegaron.
  for (let i = 0; i + 1 < sueltos.length; i += 2) parejas.push([sueltos[i], sueltos[i + 1]]);
  return { parejas, sobra: sueltos.length % 2 ? sueltos[sueltos.length - 1] : null };
}

/**
 * Entre cuántos se reparte la renta.
 *
 * · ANTES de empezar: entre los anotados en la lista (o los que llegaron, si
 *   son más). Repartir sólo entre los que van llegando hacía que el primero
 *   viera la renta COMPLETA en su cuenta ($1,120).
 * · Ya EMPEZADA (o cerrada): sólo entre los que llegaron. Los que se anotaron
 *   y no vinieron ya no van a pagar su parte: si se les sigue apartando, esa
 *   parte la pone el bar (8 anotados, llegan 3: se cobraban $150 de $400).
 *   Lo decidió Rosendo el 30-nov-2026.
 */
function divisorRenta(r, jugadores) {
  const personas = (j) => (r.formato === 'parejas' && j.pareja ? 2 : 1);
  const llegaron = jugadores.filter((j) => j.llego && !j.cuentaCancelada).reduce((s, j) => s + personas(j), 0);
  if (['jugando', 'cerrada'].includes(r.estado)) return Math.max(llegaron, 1);
  const anotados = jugadores.filter((j) => j.estado === 'dentro' && !j.cuentaCancelada).reduce((s, j) => s + personas(j), 0);
  return Math.max(llegaron, anotados, 1);
}

/**
 * Cuánto le toca a cada persona que TODAVÍA no paga.
 *
 * Lo que ya se cobró o se abonó no se toca (el ticket ya salió con ese
 * precio), pero sí se descuenta: lo que falta de la renta se reparte entre
 * los que faltan de pagar. Así la suma de todas las cuentas da la renta, ni
 * un peso más: antes, si uno pagaba temprano y caro, los demás pagaban
 * además su parte completa y el bar cobraba $132 de más.
 */
function pendienteDeRenta(r, jugadores) {
  const personas = (j) => (r.formato === 'parejas' && j.pareja ? 2 : 1);
  const cuentan = jugadores.filter((j) => j.llego && !j.cuentaCancelada);
  const fijos = cuentan.filter((j) => j.fijo);
  const yaFijo = fijos.reduce((s, j) => s + (j.precio ?? 0) * personas(j), 0);
  const personasFijas = fijos.reduce((s, j) => s + personas(j), 0);
  return { total: Math.max(0, rentaDeLaReta(r) - yaFijo), faltan: Math.max(1, divisorRenta(r, jugadores) - personasFijas) };
}

function repartoPendiente(r, jugadores) {
  const { total, faltan } = pendienteDeRenta(r, jugadores);
  return repartir(total, faltan);
}

function armar(f, ahora = Date.now()) {
  if (!f) return null;
  const r = comoReta(f);
  const jugadores = jugadoresDe(r.id);
  const partidos = partidosDe(r.id);
  const quienes = presentes(r, jugadores);

  const rondas = [];
  for (const p of partidos) {
    let ronda = rondas.find((x) => x.numero === p.ronda);
    if (!ronda) { ronda = { numero: p.ronda, partidos: [] }; rondas.push(ronda); }
    ronda.partidos.push(p);
  }
  for (const ronda of rondas) {
    const enCancha = new Set(ronda.partidos.flatMap((p) => [...p.equipo1, ...p.equipo2]));
    ronda.descansan = r.formato === 'individual'
      ? (quienes.nombres ?? []).filter((n) => !enCancha.has(n))
      : (quienes.parejas ?? []).filter((p) => !enCancha.has(p[0])).map((p) => p.join(' / '));
  }

  const dentro = jugadores.filter((j) => j.estado === 'dentro');
  const llegaron = jugadores.filter((j) => j.llego && !j.cuentaCancelada);
  // En parejas fijas, un renglón con pareja son DOS personas: cada una paga y juega.
  const personasDe = (j) => (r.formato === 'parejas' && j.pareja ? 2 : 1);
  const llegaronPersonas = llegaron.reduce((s, j) => s + personasDe(j), 0);
  const renta = r.cobro === 'repartir' ? rentaDeLaReta(r) : null;

  // El reloj de la ronda: cuánto le queda (por tiempo) o cuánto lleva (a puntos).
  let cronometro = null;
  if (r.estado === 'jugando' && r.rondaInicioMs) {
    const lleva = Math.max(0, Math.floor((ahora - r.rondaInicioMs) / 1000));
    // En una reta libre no hay rondas que cronometrar: se enseña cuánto llevan jugando.
    cronometro = r.organiza === 'libre' ? { tipo: 'lleva', segundos: lleva }
      : r.partido === 'tiempo'
      ? { tipo: 'cuenta-atras', segundos: r.minutos * 60 - lleva, total: r.minutos * 60 }
      : { tipo: 'lleva', segundos: lleva };
  }

  const tabla = tablaDePosiciones(partidos, r.formato);
  const ft = fechaTexto(r.fecha);
  return {
    ...r,
    jugadores, rondas, tabla, cronometro,
    // Reta libre: el tablero de las canchas en vivo (quién está dónde, cuánto van, quién espera).
    vivo: r.organiza === 'libre' ? tableroVivo(r, f, jugadores, ahora) : null,
    // Reta libre: los partidos que caja fue anotando, el más reciente arriba.
    partidosLibres: r.organiza === 'libre' ? [...partidos].sort((x, y) => y.id - x.id) : [],
    totalRondas: rondas.length,
    personas: dentro.reduce((s, j) => s + (j.pareja ? 2 : 1), 0),
    llegaron: llegaronPersonas,
    pagaron: llegaron.filter((j) => j.pago).reduce((s, j) => s + personasDe(j), 0),
    cobrado: llegaron.filter((j) => j.pago).reduce((s, j) => s + j.cobrado, 0),
    // «5 · Cierre»: los que llegaron y deben. Quien tiene la cuenta cancelada
    // ya no debe nada: antes salía en «Falta que paguen» aunque no hubiera
    // cuenta que cobrarle.
    faltanDePagar: llegaron.filter((j) => !j.pago).map((j) => (r.formato === 'parejas' && j.pareja ? `${j.nombre} y ${j.pareja}` : j.nombre)),
    // Para armar rondas: 4 personas en individual, 2 parejas en parejas fijas.
    puedeArmar: r.formato === 'parejas' ? (quienes.parejas ?? []).length >= 2 : (quienes.nombres ?? []).length >= (r.singles ? 2 : 4),
    renta,
    precioPorPersona: r.cobro === 'fijo' ? r.precio : repartoPendiente(r, jugadores)[0],
    seFueron: jugadores.filter((j) => j.seFue).length,
    sobraSinPareja: quienes.sobra ?? null,
    fechaTexto: ft,
    textos: {
      invitacion: textoInvitacion(r, { negocio: negocio(), fechaTexto: ft, formatear }),
      lista: textoLista(r, jugadores, { fechaTexto: ft, formatear, horaTexto: horaTexto(ahora) }),
      resultados: textoResultados(r, tabla, { fechaTexto: ft, jugaron: llegaronPersonas }),
    },
  };
}

/* ── Las canchas en vivo ───────────────────────────────────────────────── */

/** Los que pueden estar en una cancha: llegaron, no se fueron y su cuenta sigue viva. */
function nombresPresentes(jugadores) {
  return jugadores.filter((j) => j.llego && !j.cuentaCancelada && !j.seFue && j.estado !== 'baja')
    .flatMap((j) => [j.nombre, j.pareja].filter(Boolean));
}

function leerVivo(f) {
  let v = null;
  try { v = JSON.parse(f.vivo || 'null'); } catch { v = null; }
  return { canchas: v?.canchas ?? {}, fila: v?.fila ?? {}, turno: v?.turno ?? 0 };
}

/**
 * El tablero listo para pintar. Se limpia al leer: quien ya se fue o perdió
 * su cuenta deja su lugar solo, sin que nadie tenga que acordarse de quitarlo.
 */
function tableroVivo(r, f, jugadores, ahora = Date.now()) {
  // Cerrada la reta, ya nadie está en las canchas: la tele seguía enseñando a
  // los últimos que jugaron durante la hora en que todavía se ve la reta (y
  // las canchas ya eran de otros). Lo que queda es la tabla.
  if (r.estado === 'cerrada') {
    return { canchas: r.canchas.map((n) => ({ cancha: n, lugares: [null, null, null, null], p: [0, 0], minutos: null })), fila: [] };
  }
  const v = leerVivo(f);
  const presentes = nombresPresentes(jugadores);
  const vivos = new Map(presentes.map((n) => [plano(n), n]));
  const enCancha = new Set();
  const canchas = r.canchas.map((n) => {
    const c = v.canchas[n] ?? {};
    const lugares = [0, 1, 2, 3].map((i) => {
      const quien = c.lugares?.[i] ? vivos.get(plano(c.lugares[i])) : null;
      if (!quien || enCancha.has(plano(quien))) return null;
      enCancha.add(plano(quien));
      return quien;
    });
    const p = [Math.trunc(c.p?.[0] ?? 0), Math.trunc(c.p?.[1] ?? 0)];
    const llena = lugares.some((x, i) => x && i < 2) && lugares.some((x, i) => x && i >= 2);
    return { cancha: n, lugares, p, minutos: llena && c.desde ? Math.max(0, Math.floor((ahora - c.desde) / 60000)) : null };
  });
  // Los que esperan, primero el que más lleva; quien nunca ha esperado va por orden de llegada.
  const fila = presentes.filter((n) => !enCancha.has(plano(n)))
    .map((n, i) => ({ n, o: v.fila[plano(n)] ?? i - 1000 }))
    .sort((x, y) => x.o - y.o).map((x) => x.n);
  return { canchas, fila };
}

/**
 * Todo lo que se toca en las canchas en vivo de una reta.
 *
 * RETA LIBRE (`organiza = 'libre'`): poner a alguien en un lugar, intercambiar
 * a dos, sacarlo, decir quién sigue, sumar o quitar un punto, terminar el
 * partido (y decidir quién se queda), vaciar una cancha o que RESTA acomode
 * a los que esperan.
 *
 * RETA CON RONDAS: los partidos los armó RESTA, pero caja puede intercambiar
 * a dos jugadores de la ronda (o meter a uno que descansa) y llevar el
 * marcador con − y ＋ en vez de teclearlo.
 */
export function moverVivo({ id, accion, usuario, ahora = Date.now(), ...d }) {
  const f = exigirReta(id, ['abierta', 'jugando']);
  const r = comoReta(f);
  return enTransaccion(() => {
    // Sin rondas no hay «empezar»: en cuanto se acomoda a alguien en una
    // cancha, la reta está en juego (la tele y la lista lo dicen así).
    if (r.organiza === 'libre' && f.estado === 'abierta' && accion !== 'sigue') {
      base().prepare("UPDATE retas SET estado = 'jugando', ronda_actual = 1, ronda_inicio_ms = ? WHERE id = ?").run(ahora, r.id);
      // Ya empezó: la renta repartida es sólo entre los que SÍ vinieron, igual
      // que con «▶ Empezar». Sin esto, 8 anotados y 3 llegados seguían con
      // 1/8 de la renta en su cuenta (la pantalla decía 1/3) y el bar ponía el resto.
      repartirRenta(r.id);
    }
    return r.organiza === 'libre' ? vivoLibre(r, f, accion, d, usuario, ahora) : vivoRondas(r, accion, d, usuario, ahora);
  });
}

function vivoLibre(r, f, accion, d, usuario, ahora) {
  const jugadores = jugadoresDe(r.id);
  const t = tableroVivo(r, f, jugadores, ahora);
  const v = leerVivo(f);
  const conocidos = new Map(nombresPresentes(jugadores).map((n) => [plano(n), n]));
  const quien = (x) => {
    const n = conocidos.get(plano(x));
    if (!n) throw alto(`${String(x ?? '').trim() || 'Ese jugador'} no está en la reta (o todavía no llega).`);
    return n;
  };
  const canchaDe = (n) => {
    const c = t.canchas.find((x) => x.cancha === Number(n));
    // Lo más común: otra pantalla la quitó en ⚙️ Ajustes mientras ésta la enseñaba.
    if (!c) throw alto('Esa cancha ya no es de esta reta (la quitaron en ⚙️ Ajustes, quizá en otra pantalla). Los que estaban ahí pasaron a esperar su turno.');
    return c;
  };
  const donde = (n) => { for (const c of t.canchas) { const i = c.lugares.findIndex((x) => x && plano(x) === plano(n)); if (i >= 0) return { c, i }; } return null; };
  const alFinal = (n) => { v.fila[plano(n)] = ++v.turno; };
  const desde = { ...Object.fromEntries(r.canchas.map((n) => [n, v.canchas[n]?.desde ?? null])) };
  const tocada = (c) => { desde[c.cancha] = ahora; };
  // Dos pantallas a la vez (la caja y una tablet): lo que se toca se tocó
  // mirando la cancha como estaba en ESA pantalla. Si en la otra ya cambió,
  // no se hace a ciegas: un «Terminó el partido» atrasado terminaba el partido
  // NUEVO y mandaba a la banca a los que acababan de entrar; un lugar «Libre»
  // que otro ya había llenado sacaba a ése sin que nadie lo viera.
  // `esperado` (los 4 lugares) y `habia` (quién había en ese lugar) los manda
  // la pantalla; sin ellos se hace como antes.
  const comoSeVeia = (c) => {
    if (!Array.isArray(d.esperado)) return;
    if (![0, 1, 2, 3].every((i) => plano(d.esperado[i] ?? '') === plano(c.lugares[i] ?? ''))) {
      throw alto('Esa cancha cambió en otra pantalla: revisa cómo quedó y vuelve a tocar.');
    }
  };
  let extra = {};

  if (accion === 'poner') {
    const n = quien(d.nombre), c = canchaDe(d.cancha), i = Math.trunc(Number(d.lugar));
    if (!(i >= 0 && i <= 3)) throw alto('Ese lugar no existe.');
    if (Object.hasOwn(d, 'habia') && plano(d.habia ?? '') !== plano(c.lugares[i] ?? '')) {
      throw alto(`Ese lugar ya lo ocupó ${c.lugares[i] ?? 'nadie'} en otra pantalla: revisa cómo quedó y vuelve a tocar.`);
    }
    const antes = donde(n), otro = c.lugares[i];
    if (antes) antes.c.lugares[antes.i] = otro && plano(otro) !== plano(n) ? otro : null;
    else if (otro) alFinal(otro);
    c.lugares[i] = n;
    tocada(c);
  } else if (accion === 'cambiar') {
    const a = quien(d.a), b = quien(d.b);
    if (plano(a) === plano(b)) throw alto('Es el mismo jugador.');
    const da = donde(a), db = donde(b);
    if (da) da.c.lugares[da.i] = b;
    if (db) db.c.lugares[db.i] = a;
    if (!da && !db) {
      // Los dos esperan: se cambian de lugar en la fila. Quien nunca ha
      // esperado no tiene número propio (va por orden de llegada, como en
      // `tableroVivo`); antes se le daba 0, quedaba detrás de los recién
      // llegados y el cambio salía al revés de lo que se tocó.
      const enCancha = new Set(t.canchas.flatMap((c) => c.lugares.filter(Boolean).map(plano)));
      const esperan = nombresPresentes(jugadores).filter((n) => !enCancha.has(plano(n)));
      const turno = (n) => v.fila[plano(n)] ?? esperan.findIndex((x) => plano(x) === plano(n)) - 1000;
      const [ta, tb] = [turno(a), turno(b)];
      v.fila[plano(a)] = tb; v.fila[plano(b)] = ta;
    }
    else { if (da && !db) alFinal(a); if (db && !da) alFinal(b); }
    for (const x of [da, db]) if (x) tocada(x.c);
  } else if (accion === 'sacar') {
    const n = quien(d.nombre), x = donde(n);
    if (x) { x.c.lugares[x.i] = null; alFinal(n); }
  } else if (accion === 'sigue') {
    // «Le toca a él»: pasa al frente de los que esperan.
    const n = quien(d.nombre);
    v.fila[plano(n)] = Math.min(0, ...Object.values(v.fila), -1000) - 1;
  } else if (accion === 'punto') {
    if (!r.marcadores) throw alto('Esta reta se juega sin marcadores.');
    const c = canchaDe(d.cancha), lado = Number(d.lado) === 1 ? 1 : 0;
    comoSeVeia(c);
    c.p[lado] = Math.max(0, Math.min(99, c.p[lado] + (Number(d.delta) < 0 ? -1 : 1)));
  } else if (accion === 'terminar') {
    const c = canchaDe(d.cancha);
    comoSeVeia(c);
    // Con «se quedan los cuatro» los lugares no cambian, pero el marcador sí
    // vuelve a 0–0: así un segundo «Terminó» atrasado no anota otra vez el partido.
    if (Array.isArray(d.puntos) && (Math.trunc(d.puntos[0]) !== c.p[0] || Math.trunc(d.puntos[1]) !== c.p[1])) {
      throw alto('Ese partido ya se terminó en otra pantalla: revisa cómo quedó la cancha.');
    }
    const arriba = c.lugares.slice(0, 2).filter(Boolean), abajo = c.lugares.slice(2).filter(Boolean);
    if (!arriba.length || arriba.length !== abajo.length) throw alto('Para terminar un partido tiene que haber los mismos jugadores de cada lado de la red.');
    // El marcador es decisión de ellos: si no usaron ＋, el partido queda en
    // el historial como jugado, sin resultado (no cuenta en la tabla ni en el
    // ranking, pero se sabe quién jugó con quién).
    const conPuntos = r.marcadores && (c.p[0] || c.p[1]);
    const ronda = base().prepare('SELECT COALESCE(MAX(ronda), 0) + 1 AS n FROM retas_partidos WHERE reta_id = ?').get(r.id).n;
    base().prepare('INSERT INTO retas_partidos (reta_id, ronda, cancha, equipo1, equipo2, puntos1, puntos2) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(r.id, ronda, c.cancha, JSON.stringify(arriba), JSON.stringify(abajo), conPuntos ? c.p[0] : null, conPuntos ? c.p[1] : null);
    anotarEvento({ tipo: 'reta.partido', referencia: `reta:${r.id}`, usuario,
      detalle: { equipo1: arriba, equipo2: abajo, puntos1: conPuntos ? c.p[0] : null, puntos2: conPuntos ? c.p[1] : null } });
    // Quién se queda lo deciden ellos: nadie, los que ganaron, o los cuatro (revancha).
    const quedan = ['ganadores', 'todos'].includes(d.quedan) ? d.quedan : 'nadie';
    const ganoArriba = c.p[0] >= c.p[1];
    c.lugares = c.lugares.map((n, i) => {
      if (!n) return null;
      const seQueda = quedan === 'todos' || (quedan === 'ganadores' && r.marcadores && c.p[0] !== c.p[1] && (i < 2) === ganoArriba);
      if (!seQueda) alFinal(n);
      return seQueda ? n : null;
    });
    c.p = [0, 0];
    tocada(c);
  } else if (accion === 'vaciar') {
    const c = canchaDe(d.cancha);
    for (const n of c.lugares.filter(Boolean)) alFinal(n);
    c.lugares = [null, null, null, null]; c.p = [0, 0];
  } else if (accion === 'acomodar') {
    // RESTA llena los lugares libres con los que más llevan esperando, cancha
    // por cancha y siempre parejo de los dos lados: 2 contra 2 si alcanzan, y
    // si no, 1 contra 1. Llenar lugar por lugar dejaba un 2 contra 1 con 7
    // jugadores, que nadie juega (y que no se puede terminar).
    const fila = [...t.fila];
    const poner = (c, i) => { if (!c.lugares[i] && fila.length) { c.lugares[i] = fila.shift(); tocada(c); } };
    for (const c of t.canchas) {
      const hay = c.lugares.filter(Boolean).length;
      if (hay + fila.length >= 4) { for (const i of [0, 1, 2, 3]) poner(c, i); continue; }
      // No alcanza para 2 contra 2: uno de cada lado, si hay con quién.
      const izq = c.lugares[0] || c.lugares[1], der = c.lugares[2] || c.lugares[3];
      if (hay === 0 && fila.length < 2) continue;
      // Dos ya de un lado (los que ganaron se quedaron) y uno esperando: meterlo
      // dejaba 2 contra 1. Mejor que esperen a que llegue otro.
      if (c.lugares.slice(0, 2).filter(Boolean).length === 2 || c.lugares.slice(2).filter(Boolean).length === 2) continue;
      if (!izq) poner(c, c.lugares[0] ? 1 : 0);
      if (!der) poner(c, c.lugares[2] ? 3 : 2);
    }
    if (!t.fila.length) extra = { aviso: 'No hay nadie esperando.' };
  } else throw alto('Eso no se puede hacer en las canchas en vivo.');

  const guardar = { turno: v.turno, fila: v.fila, canchas: Object.fromEntries(t.canchas.map((c) => [c.cancha, { lugares: c.lugares, p: c.p, desde: desde[c.cancha] }])) };
  base().prepare('UPDATE retas SET vivo = ? WHERE id = ?').run(JSON.stringify(guardar), r.id);
  return { reta: buscarReta(r.id, ahora), ...extra };
}

function vivoRondas(r, accion, d, usuario, ahora) {
  const ronda = Math.trunc(Number(d.ronda)) || (r.estado === 'jugando' ? r.rondaActual : 1);
  const hay = base().prepare('SELECT COUNT(*) AS n FROM retas_partidos WHERE reta_id = ?').get(r.id).n;
  if (!hay) throw alto('Primero arma las rondas.');
  const partidos = base().prepare('SELECT * FROM retas_partidos WHERE reta_id = ? AND ronda = ?').all(r.id, ronda)
    .map((p) => ({ ...p, e1: JSON.parse(p.equipo1), e2: JSON.parse(p.equipo2) }));
  const presentes = new Map(nombresPresentes(jugadoresDe(r.id)).map((n) => [plano(n), n]));
  const conMarcador = (p) => p.puntos1 != null && (p.puntos1 || p.puntos2);
  const guardar = (p) => {
    // Un partido que se quedó sin nadie se quita (sólo si no lleva marcador).
    if (!p.e1.length && !p.e2.length) {
      if (p.id) base().prepare('DELETE FROM retas_partidos WHERE id = ?').run(p.id);
      return;
    }
    if (p.id) base().prepare('UPDATE retas_partidos SET equipo1 = ?, equipo2 = ? WHERE id = ?').run(JSON.stringify(p.e1), JSON.stringify(p.e2), p.id);
    else base().prepare('INSERT INTO retas_partidos (reta_id, ronda, cancha, equipo1, equipo2) VALUES (?, ?, ?, ?, ?)')
      .run(r.id, ronda, p.cancha, JSON.stringify(p.e1), JSON.stringify(p.e2));
  };
  const dondeEsta = (n) => {
    for (const p of partidos) {
      const i1 = p.e1.findIndex((x) => plano(x) === plano(n)); if (i1 >= 0) return { p, eq: 'e1', i: i1 };
      const i2 = p.e2.findIndex((x) => plano(x) === plano(n)); if (i2 >= 0) return { p, eq: 'e2', i: i2 };
    }
    return null;
  };

  if (accion === 'punto') {
    const p = partidos.find((x) => x.id === Number(d.partidoId));
    if (!p) throw alto('Ese partido ya no existe; quizá se rehicieron las rondas.');
    if (!p.e1.length || !p.e2.length) throw alto('Falta gente de un lado de la red: el marcador se lleva cuando hay jugadores en los dos lados.');
    const pts = [p.puntos1 ?? 0, p.puntos2 ?? 0], lado = Number(d.lado) === 1 ? 1 : 0;
    pts[lado] = Math.max(0, Math.min(99, pts[lado] + (Number(d.delta) < 0 ? -1 : 1)));
    base().prepare('UPDATE retas_partidos SET puntos1 = ?, puntos2 = ? WHERE id = ?').run(pts[0], pts[1], p.id);
  } else if (accion === 'cambiar') {
    // Intercambiar a dos de la ronda, o meter a uno que descansa en lugar de otro.
    const a = presentes.get(plano(d.a)), b = presentes.get(plano(d.b));
    if (!a || !b || plano(a) === plano(b)) throw alto('Escoge a dos jugadores distintos que estén en la reta.');
    const cambiar = (n) => (plano(n) === plano(a) ? b : plano(n) === plano(b) ? a : n);
    let tocados = 0;
    for (const p of partidos) {
      const n1 = p.e1.map(cambiar), n2 = p.e2.map(cambiar);
      if (JSON.stringify(n1) === JSON.stringify(p.e1) && JSON.stringify(n2) === JSON.stringify(p.e2)) continue;
      if (conMarcador(p)) throw alto('Ese partido ya lleva marcador: primero ponlo en ceros si quieres cambiar quién juega.');
      base().prepare('UPDATE retas_partidos SET equipo1 = ?, equipo2 = ? WHERE id = ?').run(JSON.stringify(n1), JSON.stringify(n2), p.id);
      tocados++;
    }
    if (!tocados) throw alto('Ninguno de los dos juega en esta ronda.');
    anotarEvento({ tipo: 'reta.cambio', referencia: `reta:${r.id}`, usuario, detalle: { ronda, a, b } });
  } else if (accion === 'poner' || accion === 'sacar') {
    // Poner a alguien en un lugar libre de cualquier cancha (también en una
    // que RESTA dejó vacía), o mandarlo a la banca. Así, si sobran canchas,
    // caja mete a los que descansan y juegan todos.
    const n = presentes.get(plano(d.nombre));
    if (!n) throw alto(`${String(d.nombre ?? '').trim() || 'Ese jugador'} no está en la reta (o todavía no llega).`);
    const antes = dondeEsta(n);
    if (antes && conMarcador(antes.p)) throw alto('Su partido ya lleva marcador: primero ponlo en ceros si quieres moverlo.');
    let destino = null;
    if (accion === 'poner') {
      const c = Math.trunc(Number(d.cancha)), lugar = Math.trunc(Number(d.lugar));
      if (!r.canchas.includes(c)) throw alto('Esa cancha no es de esta reta.');
      if (!(lugar >= 0 && lugar <= 3)) throw alto('Ese lugar no existe.');
      destino = partidos.find((x) => x.cancha === c);
      if (!destino) { destino = { id: null, cancha: c, e1: [], e2: [], puntos1: null }; partidos.push(destino); }
      if (conMarcador(destino)) throw alto('Ese partido ya lleva marcador: primero ponlo en ceros si quieres cambiar quién juega.');
      const eq = lugar < 2 ? 'e1' : 'e2';
      if (destino[eq].length >= 2 && !(antes && antes.p === destino && antes.eq === eq)) throw alto('Ese lado de la red ya está lleno: toca a un jugador de ahí para intercambiarlos.');
      if (antes) antes.p[antes.eq].splice(antes.i, 1);
      destino[eq].push(n);
    } else if (antes) antes.p[antes.eq].splice(antes.i, 1);
    for (const p of new Set([antes?.p, destino].filter(Boolean))) guardar(p);
    anotarEvento({ tipo: accion === 'poner' ? 'reta.poner' : 'reta.banca', referencia: `reta:${r.id}`, usuario, detalle: { ronda, nombre: n, cancha: d.cancha ?? null } });
  } else throw alto('En una reta con rondas se puede mover gente y llevar el marcador; lo demás lo arma RESTA.');
  return { reta: buscarReta(r.id, ahora) };
}

/**
 * Cambiar los ajustes de una reta ya creada: qué canchas usa, el máximo de
 * jugadores, si usa las canchas que sobran con 1 contra 1 y si se llevan
 * marcadores (en una reta libre). Antes no había forma: si habilitaban otra
 * cancha a media tarde, la reta se quedaba con las que tenía.
 */
export function ajustarReta({ id, canchas, max, singles, marcadores, usuario, ahora = Date.now() }) {
  const f = exigirReta(id, ['abierta', 'jugando']);
  const r = comoReta(f);
  const cfg = leerConfig();
  return enTransaccion(() => {
    const cambios = {};
    if (canchas !== undefined) {
      const nuevas = [...new Set((canchas ?? []).map(Number))].filter((c) => cfg.canchas[c - 1]?.activa).sort();
      if (!nuevas.length) throw alto('Escoge al menos una cancha en servicio.');
      for (const c of nuevas.filter((x) => !r.canchas.includes(x))) {
        const otras = base().prepare(
          "SELECT * FROM reservas_cancha WHERE fecha = ? AND cancha = ? AND estado IN ('reservada','jugando') AND COALESCE(reta_id, 0) <> ?"
        ).all(r.fecha, c, r.id);
        const choque = choqueCon({ cancha: c, inicio: r.inicio, fin: r.fin }, otras, minutoSiEsHoy(r.fecha, ahora));
        if (choque) throw alto(`${cfg.canchas[c - 1].nombre} ya está apartada por ${choque.nombre} de ${textoHora(choque.inicio)} a ${choque.fin == null ? 'tiempo libre' : textoHora(choque.fin)}.`);
        base().prepare(`
          INSERT INTO reservas_cancha (fecha, cancha, inicio, fin, nombre, reta_id, creada_por, creada_nom)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(r.fecha, c, r.inicio, r.fin, `🏆 ${r.titulo}`, r.id, usuario?.id ?? null, usuario?.nombre ?? null);
      }
      for (const c of r.canchas.filter((x) => !nuevas.includes(x))) {
        base().prepare("UPDATE reservas_cancha SET estado = 'cancelada', motivo = 'Se quitó de la reta', version = version + 1 WHERE reta_id = ? AND cancha = ? AND estado = 'reservada'")
          .run(r.id, c);
      }
      base().prepare('UPDATE retas SET canchas = ? WHERE id = ?').run(JSON.stringify(nuevas), r.id);
      cambios.canchas = nuevas;
    }
    if (max !== undefined) {
      const m = Math.trunc(Number(max));
      if (!(m >= 4 && m <= 64)) throw alto('El máximo de jugadores va de 4 a 64.');
      base().prepare('UPDATE retas SET max = ? WHERE id = ?').run(m, r.id);
      cambios.max = m;
      // Más lugares: sube la lista de espera. (Con menos, nadie que ya estaba
      // dentro se baja solo: eso lo decide caja.)
      subirDeLaEspera(r.id);
    }
    if (singles !== undefined) { base().prepare('UPDATE retas SET singles = ? WHERE id = ?').run(singles ? 1 : 0, r.id); cambios.singles = !!singles; }
    if (marcadores !== undefined && r.organiza === 'libre') {
      base().prepare('UPDATE retas SET marcadores = ? WHERE id = ?').run(marcadores ? 1 : 0, r.id);
      cambios.marcadores = !!marcadores;
    }
    // Otra cancha cambia lo que cuesta la renta, y otro máximo quiénes la
    // pagan: las cuentas que no han pagado se ponen al día. Antes, al agregar
    // la 3.ª cancha a una reta de renta repartida, todos seguían pagando la
    // renta de dos y la tercera la ponía el bar.
    if (cambios.canchas || cambios.max !== undefined) repartirRenta(r.id);
    // Con otras canchas (o 1 contra 1 sí/no), las rondas que faltan se rehacen
    // solas. Las que ya llevan marcador no se tocan.
    let aviso = null;
    const hayRondas = base().prepare('SELECT COUNT(*) AS n FROM retas_partidos WHERE reta_id = ?').get(r.id).n;
    if (r.organiza === 'resta' && hayRondas && (cambios.canchas || cambios.singles !== undefined)) {
      try { armarRondas({ id: r.id, usuario, ahora }); } catch (e) { aviso = e.message; }
    }
    anotarEvento({ tipo: 'reta.ajustes', referencia: `reta:${r.id}`, usuario, detalle: cambios });
    return { reta: buscarReta(r.id, ahora), aviso };
  });
}

export function buscarReta(id, ahora = Date.now()) {
  return armar(filaReta(id), ahora);
}

/** Las retas de una semana para atrás en adelante, las próximas primero. */
export function listarRetas(ahora = Date.now()) {
  const desde = new Date(ahora - 7 * 86400000).toLocaleDateString('sv-SE');
  return base().prepare(`
    SELECT * FROM retas WHERE fecha >= ? AND estado <> 'cancelada'
     ORDER BY CASE estado WHEN 'jugando' THEN 0 WHEN 'abierta' THEN 1 ELSE 2 END, fecha, inicio
  `).all(desde).map((f) => {
    const r = comoReta(f);
    const n = base().prepare(`
      SELECT SUM(CASE WHEN estado='dentro' THEN 1 + (pareja IS NOT NULL) ELSE 0 END) AS personas,
             SUM(llego) AS llegaron
        FROM retas_jugadores WHERE reta_id = ?`).get(r.id);
    return { ...r, fechaTexto: fechaTexto(r.fecha), personas: n.personas ?? 0, llegaron: n.llegaron ?? 0 };
  });
}

function exigirReta(id, estados) {
  const f = filaReta(id);
  if (!f) throw alto('Esa reta ya no existe.');
  if (estados && !estados.includes(f.estado)) {
    const dice = { abierta: 'todavía no empieza', jugando: 'ya empezó', cerrada: 'ya terminó', cancelada: 'está cancelada' };
    throw alto(`Esa reta ${dice[f.estado]}.`);
  }
  return f;
}

/* ── Crear ─────────────────────────────────────────────────────────────── */

export function crearReta({
  titulo = 'Retas', fecha, inicio, fin, canchas = [1, 2, 3], max = 18, formato = 'individual',
  partido = 'tiempo', minutos = 15, puntos = 11, cobro = 'fijo', precio = 0, bebida = false,
  organiza = 'libre', marcadores = true, singles = true, usuario, ahora = Date.now(),
}) {
  const cfg = leerConfig();
  titulo = String(titulo ?? '').trim().slice(0, 40) || 'Retas';
  if (!fechaReal(fecha)) throw alto('La fecha no es válida.');
  inicio = Math.trunc(Number(inicio)); fin = Math.trunc(Number(fin));
  if (!(inicio >= cfg.abre && fin <= cfg.cierra && fin > inicio)) {
    throw alto(`El horario tiene que estar entre ${textoHora(cfg.abre)} y ${textoHora(cfg.cierra)}.`);
  }
  canchas = [...new Set((canchas ?? []).map(Number))].filter((c) => cfg.canchas[c - 1]?.activa).sort();
  if (!canchas.length) throw alto('Escoge al menos una cancha en servicio.');
  max = Math.trunc(Number(max));
  if (!(max >= 4 && max <= 64)) throw alto('El máximo de jugadores va de 4 a 64.');
  if (!['individual', 'parejas'].includes(formato)) throw alto('Escoge cómo juegan.');
  if (!['tiempo', 'puntos'].includes(partido)) throw alto('Escoge cómo se gana un partido.');
  if (!['fijo', 'repartir'].includes(cobro)) throw alto('Escoge cómo se cobra.');
  if (!['resta', 'libre'].includes(organiza)) throw alto('Escoge quién arma los partidos.');
  // Las rondas de RESTA siempre llevan marcador: sin él no hay tabla que enseñar.
  if (organiza === 'resta') marcadores = true;
  precio = Math.trunc(Number(precio) || 0);
  if (cobro === 'fijo' && precio < 0) throw alto('El precio no puede ser negativo.');
  minutos = Math.trunc(Number(minutos)) || 15;
  puntos = Math.trunc(Number(puntos)) || 11;
  if (!(minutos >= 5 && minutos <= 90)) throw alto('Cada partido dura de 5 a 90 minutos.');
  if (!(puntos >= 3 && puntos <= 31)) throw alto('Un partido va de 3 a 31 puntos.');
  // Con la renta repartida no hay bebida incluida: no hay precio fijo del que salga.
  if (cobro !== 'fijo') bebida = false;

  return enTransaccion(() => {
    // Las canchas de la reta no pueden estar apartadas por alguien más.
    for (const c of canchas) {
      const otras = base().prepare(
        "SELECT * FROM reservas_cancha WHERE fecha = ? AND cancha = ? AND estado IN ('reservada','jugando')"
      ).all(fecha, c);
      const choque = choqueCon({ cancha: c, inicio, fin }, otras, minutoSiEsHoy(fecha, ahora));
      if (choque) {
        throw alto(`${cfg.canchas[c - 1].nombre} ya está apartada por ${choque.nombre} de ${textoHora(choque.inicio)} a ${choque.fin == null ? 'tiempo libre' : textoHora(choque.fin)}.`);
      }
    }
    const r = base().prepare(`
      INSERT INTO retas (titulo, fecha, inicio, fin, canchas, max, formato, partido, minutos, puntos,
                         cobro, precio, bebida, organiza, marcadores, singles, creada_por, creada_nom)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(titulo, fecha, inicio, fin, JSON.stringify(canchas), max, formato, partido,
      Math.trunc(Number(minutos)) || 15, Math.trunc(Number(puntos)) || 11, cobro, precio, bebida ? 1 : 0,
      organiza, marcadores ? 1 : 0, singles === false ? 0 : 1, usuario?.id ?? null, usuario?.nombre ?? null);
    const id = Number(r.lastInsertRowid);

    for (const c of canchas) {
      base().prepare(`
        INSERT INTO reservas_cancha (fecha, cancha, inicio, fin, nombre, reta_id, creada_por, creada_nom)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(fecha, c, inicio, fin, `🏆 ${titulo}`, id, usuario?.id ?? null, usuario?.nombre ?? null);
    }
    anotarEvento({ tipo: 'reta.crear', referencia: `reta:${id}`, usuario, detalle: { titulo, fecha, canchas } });
    return buscarReta(id, ahora);
  });
}

export function cancelarReta({ id, motivo = '', usuario, ahora = Date.now() }) {
  exigirReta(id, ['abierta']);
  const m = String(motivo ?? '').trim();
  if (!m) throw alto('Escribe por qué se cancela la reta.');
  return enTransaccion(() => {
    base().prepare("UPDATE retas SET estado = 'cancelada', motivo = ? WHERE id = ?").run(m, id);
    base().prepare("UPDATE reservas_cancha SET estado = 'cancelada', motivo = ?, version = version + 1 WHERE reta_id = ? AND estado = 'reservada'").run(m, id);
    // A los que ya llegaron se les quita la reta de su cuenta (lo que consumieron
    // se queda). Si alguno ya la pagó, se queda en su ticket: eso se devuelve en caja.
    const conReta = base().prepare(`
      SELECT j.id, j.cuenta_id, j.linea_id FROM retas_jugadores j
        JOIN lineas l ON l.id = j.linea_id JOIN cuentas c ON c.id = j.cuenta_id
       WHERE j.reta_id = ? AND l.pagado = 0 AND c.estado = 'abierta' AND c.apartada IS NULL`).all(id);
    for (const x of conReta) {
      base().prepare('UPDATE retas_jugadores SET linea_id = NULL WHERE id = ?').run(x.id);
      quitarLinea({ cuentaId: x.cuenta_id, lineaId: x.linea_id, motivo: `Se canceló la reta: ${m}`, usuario, desdeCanchas: true });
      // Si en la cuenta ya no queda nada que cobrar (vacía, o sólo la bebida
      // de cortesía), se cancela con el motivo. Quedaban 18 cuentas en $0
      // abiertas en Mesas, y con cuentas abiertas no se puede cerrar la caja.
      const queda = base().prepare(
        'SELECT COUNT(*) AS n FROM lineas WHERE cuenta_id = ? AND cortesia = 0'
      ).get(x.cuenta_id).n;
      const pagos = base().prepare('SELECT COUNT(*) AS n FROM pagos WHERE cuenta_id = ?').get(x.cuenta_id).n;
      if (!queda && !pagos) {
        // seConsumio: la bebida de cortesía sí salió del refrigerador.
        cancelarCuenta({ cuentaId: x.cuenta_id, motivo: `Se canceló la reta: ${m}`, seConsumio: true, usuario });
      }
    }
    anotarEvento({ tipo: 'reta.cancelar', referencia: `reta:${id}`, usuario, detalle: { motivo: m } });
    return buscarReta(id, ahora);
  });
}

/* ── La lista ──────────────────────────────────────────────────────────── */

/**
 * Pegar el chat. Lo que RESTA lee REEMPLAZA la lista, con una excepción:
 * quien ya llegó no se toca, aunque en el chat haya escrito «ya no voy» (ya
 * está aquí y tiene su cuenta abierta).
 */
export function guardarLista({ id, texto, usuario, ahora = Date.now() }) {
  const f = exigirReta(id, ['abierta', 'jugando']);
  const r = comoReta(f);
  const leido = leerChat(texto, { formato: r.formato, max: r.max, ignorar: [negocio(), 'ONCE', 'RESTA'] });
  if (!leido.dentro.length && !leido.espera.length) {
    throw alto('No encontré a nadie anotado en lo que pegaste. ¿Copiaste los mensajes del grupo?');
  }

  return enTransaccion(() => {
    const filas = base().prepare('SELECT * FROM retas_jugadores WHERE reta_id = ?').all(id);
    const ya = new Map(filas.map((j) => [j.nombre_clave, j]));
    // A quien se le puso apellido o apodo al llegar («Carlos» → «Carlos Luna»,
    // porque ya había otra «Reta · Carlos» abierta), en el grupo sigue
    // escribiendo como «Carlos»: es él. Sin esto, volver a pegar el chat
    // anotaba a un «Carlos» nuevo que nunca iba a llegar y le apartaba lugar.
    for (const j of filas) if (j.nombre_chat && !ya.has(j.nombre_chat)) ya.set(j.nombre_chat, j);
    const esVisto = (j, vistos) => vistos.has(j.nombre_clave) || (j.nombre_chat != null && vistos.has(j.nombre_chat));
    // La pareja que el chat no menciona se conserva (la pudo poner caja a
    // mano), salvo que la pareja se haya bajado en el chat («Ana: ya no voy»):
    // antes volvía de la base y a Carlos le cobraban dos entradas viniendo solo.
    // A quien ya llegó no se le quita: su cuenta ya se abrió con su pareja.
    const parejaDe = (j, antes) => (j.sinPareja && !antes?.llego ? null : (j.pareja ?? antes?.pareja ?? null));
    const vistos = new Set();
    const poner = (j, estado, orden) => {
      const k = plano(j.nombre);
      vistos.add(k);
      const antes = ya.get(k);
      if (antes) {
        // Si caja lo quitó a mano, el chat no lo regresa.
        const nuevoEstado = antes.llego ? 'dentro' : antes.baja_manual ? 'baja' : estado;
        base().prepare('UPDATE retas_jugadores SET estado = ?, orden = ?, pareja = ?, invitado_por = ? WHERE id = ?')
          .run(nuevoEstado, orden, parejaDe(j, antes), j.invitadoPor ?? antes.invitado_por, antes.id);
      } else {
        base().prepare(`
          INSERT INTO retas_jugadores (reta_id, nombre, nombre_clave, pareja, invitado_por, orden, estado)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(id, j.nombre, k, j.pareja ?? null, j.invitadoPor ?? null, orden, estado);
      }
    };
    // Todos los que se anotan quedan en Clientes; los que escribieron sin estar
    // guardados en el teléfono llegan con su número, y se guarda.
    for (const j of [...leido.dentro, ...leido.espera]) {
      // Con el nombre que tiene en la reta: al «Carlos» del chat que resultó
      // ser Carlos Luna no se le vuelve a apuntar la reta al otro Carlos.
      const enLaReta = ya.get(plano(j.nombre))?.nombre ?? j.nombre;
      anotarEventoCliente(registrarSinFallar({ nombre: enLaReta, origen: 'reta' }), 'reta', id, r.fecha);
      if (j.pareja) anotarEventoCliente(registrarSinFallar({ nombre: j.pareja, origen: 'reta' }), 'reta', id, r.fecha);
    }
    // Los lugares se reparten AQUÍ y no con lo que dijo `leerChat`, que no sabe
    // tres cosas: a quién quitó caja a mano (le seguía apartando su lugar y
    // dejaba uno vacío con gente en espera), a quién agregó caja a mano y
    // quién ya llegó sin venir en el chat (con ellos la lista pasaba del cupo:
    // «6/4 · Lista llena»).
    const ocupa = (j) => (j.pareja ? 2 : 1);
    const delChat = [...leido.dentro, ...leido.espera];
    const enChat = new Set(delChat.map((j) => plano(j.nombre)));
    let usados = filas
      .filter((j) => !esVisto(j, enChat) && j.estado === 'dentro' && (j.llego || j.a_mano))
      .reduce((n, j) => n + ocupa(j), 0);
    let nDentro = 0, nEspera = 0;
    leido.dentro = []; leido.espera = [];
    // Si en el chat sale con sus dos nombres («Carlos» y «Carlos Luna»), es
    // una sola persona: un solo lugar.
    const colocados = new Set();
    for (const j of delChat) {
      const antes = ya.get(plano(j.nombre));
      if (antes) { if (colocados.has(antes.id)) continue; colocados.add(antes.id); }
      if (antes?.baja_manual && !antes.llego) { poner(j, 'baja', antes.orden); continue; }
      const cuanto = ocupa({ pareja: parejaDe(j, antes) });
      if (antes?.llego || usados + cuanto <= r.max) {
        usados += cuanto; leido.dentro.push(j); poner(j, 'dentro', ++nDentro);
      } else { leido.espera.push(j); poner(j, 'espera', 1000 + nEspera++); }
    }
    leido.personas = usados;
    for (const j of filas) {
      // Los agregados a mano no están en el chat: no por eso se bajan.
      if (!esVisto(j, vistos) && !j.llego && !j.a_mano && j.estado !== 'baja') {
        base().prepare("UPDATE retas_jugadores SET estado = 'baja' WHERE id = ?").run(j.id);
      }
    }
    // Cambió cuánta gente hay: la renta repartida se vuelve a calcular.
    repartirRenta(id);
    anotarEvento({ tipo: 'reta.lista', referencia: `reta:${id}`, usuario,
      detalle: { dentro: leido.dentro.length, espera: leido.espera.length, bajas: leido.bajas.length } });
    return { reta: buscarReta(id, ahora), leido };
  });
}

/** Anotar a alguien a mano (llegó sin haberse anotado en el grupo). */
export function agregarJugador({ id, nombre, pareja = null, usuario, ahora = Date.now() }) {
  const f = exigirReta(id, ['abierta', 'jugando']);
  // La raya o viñeta de una lista copiada («- Oscar») no es parte del nombre.
  const limpio = String(nombre ?? '').replace(/^[\s\-–—•*·]+/, '').trim().replace(/\s+/g, ' ');
  if (!limpio) throw alto('Escribe el nombre.');
  const k = plano(limpio);
  // También por el nombre con que lo conoce el chat: si a «Carlos» se le puso
  // «Carlos Luna» al llegar, agregar a «Carlos» a mano es él, no otro.
  const ya = base().prepare(
    'SELECT * FROM retas_jugadores WHERE reta_id = ? AND (nombre_clave = ? OR nombre_chat = ?) ORDER BY nombre_clave = ? DESC LIMIT 1'
  ).get(id, k, k, k);
  const personas = base().prepare(
    "SELECT COALESCE(SUM(1 + (pareja IS NOT NULL)), 0) AS n FROM retas_jugadores WHERE reta_id = ? AND estado = 'dentro'"
  ).get(id).n;
  const estado = personas + (pareja ? 2 : 1) <= f.max ? 'dentro' : 'espera';
  if (ya) {
    base().prepare('UPDATE retas_jugadores SET estado = ?, a_mano = 1, baja_manual = 0 WHERE id = ?').run(ya.estado === 'baja' ? estado : ya.estado, ya.id);
  } else {
    const orden = base().prepare('SELECT COALESCE(MAX(orden), 0) + 1 AS o FROM retas_jugadores WHERE reta_id = ? AND orden < 1000').get(id).o;
    // Agregado a mano: volver a pegar el chat no lo da de baja aunque no aparezca ahí.
    base().prepare(`
      INSERT INTO retas_jugadores (reta_id, nombre, nombre_clave, pareja, orden, estado, a_mano) VALUES (?, ?, ?, ?, ?, ?, 1)
    `).run(id, limpio, k, f.formato === 'parejas' ? (String(pareja ?? '').trim() || null) : null, estado === 'dentro' ? orden : 1000 + orden, estado);
  }
  anotarEventoCliente(registrarSinFallar({ nombre: ya?.nombre ?? limpio, origen: 'reta' }), 'reta', id, f.fecha);
  anotarEvento({ tipo: 'reta.agregar', referencia: `reta:${id}`, usuario, detalle: { nombre: ya?.nombre ?? limpio } });
  return buscarReta(id, ahora);
}

/**
 * Los de la lista de espera suben, en orden, mientras quepan. Antes subía
 * sólo UNO al darse de baja alguien: si se iba una pareja (2 lugares), el
 * segundo de la espera se quedaba esperando con un lugar vacío. Y al subir el
 * máximo en ⚙️ Ajustes no subía nadie: la lista para el grupo decía «Quedan 2
 * lugares» con dos personas en espera.
 */
function subirDeLaEspera(id) {
  const f = filaReta(id);
  let personas = base().prepare(
    "SELECT COALESCE(SUM(1 + (pareja IS NOT NULL)), 0) AS n FROM retas_jugadores WHERE reta_id = ? AND estado = 'dentro'"
  ).get(id).n;
  // Igual que al leer el chat: quien no cabe (una pareja) no le tapa el lugar al siguiente que sí.
  for (const s of base().prepare("SELECT * FROM retas_jugadores WHERE reta_id = ? AND estado = 'espera' ORDER BY orden, id").all(id)) {
    const ocupa = s.pareja ? 2 : 1;
    if (personas + ocupa > f.max) continue;
    base().prepare("UPDATE retas_jugadores SET estado = 'dentro' WHERE id = ?").run(s.id);
    personas += ocupa;
  }
}

export function darDeBaja({ id, jugadorId, usuario, ahora = Date.now() }) {
  exigirReta(id, ['abierta', 'jugando']);
  const j = base().prepare('SELECT * FROM retas_jugadores WHERE id = ? AND reta_id = ?').get(jugadorId, id);
  if (!j) throw alto('Ese jugador no está en la lista.');
  const cuenta = j.cuenta_id ? base().prepare('SELECT estado FROM cuentas WHERE id = ?').get(j.cuenta_id) : null;
  if (j.llego && cuenta?.estado !== 'cancelada') throw alto(`${j.nombre} ya llegó y tiene su cuenta (${cuenta?.estado === 'cobrada' ? 'ya pagó' : 'abierta'}): no se puede dar de baja aquí.`);
  // Quitado a mano: volver a pegar el chat no lo regresa.
  base().prepare("UPDATE retas_jugadores SET estado = 'baja', baja_manual = 1 WHERE id = ?").run(jugadorId);
  subirDeLaEspera(id);
  // Con uno menos, a los demás les toca más de la renta. Sólo se recalculaba
  // si el que se iba ya había llegado: la pantalla decía $200 por persona y
  // en las cuentas seguían $100.
  repartirRenta(id);
  anotarEvento({ tipo: 'reta.baja', referencia: `reta:${id}`, usuario, detalle: { nombre: j.nombre } });
  return buscarReta(id, ahora);
}

/* ── Dos personas con el mismo nombre ──────────────────────────────────── */

/**
 * ¿Ya hay OTRA cuenta abierta que se llama igual que la que se le va a abrir?
 * En Mesas sólo puede haber una cuenta abierta con cada nombre, y antes
 * `abrirCuenta` devolvía ésa: dos «Carlos» (de otra reta, de otro día, o una
 * cuenta abierta a mano) acababan en UNA cuenta, uno salía pagado sin pagar y
 * cancelar a uno cancelaba al otro. Devuelve la pregunta para caja.
 *
 * Las apartadas en 📌 Por cobrar no cuentan: no están en Mesas y no se les
 * anota. Preguntaba «¿es la misma persona?» y, al decir que sí, la reta iba a
 * una cuenta nueva de todos modos.
 */
function otraCuentaConEseNombre(nombreCuenta, r, j) {
  const c = base().prepare("SELECT * FROM cuentas WHERE nombre_clave = ? AND estado = 'abierta' AND apartada IS NULL").get(claveDeCuenta(nombreCuenta));
  if (!c || c.id === j.cuenta_id) return null;
  const de = base().prepare(`
    SELECT x.reta_id, x.nombre, t.titulo, t.fecha FROM retas_jugadores x JOIN retas t ON t.id = x.reta_id
     WHERE x.cuenta_id = ? AND x.id <> ? ORDER BY x.id DESC LIMIT 1`).get(c.id, j.id);
  // Dos jugadores de la MISMA reta no pueden compartir cuenta: cada quien
  // paga su entrada. Pasa con dos números que acaban igual («Reta · …2222»).
  const mismaReta = de?.reta_id === r.id;
  const debe = buscarCuenta(c.id)?.totales.restante ?? 0;
  const deQuien = !de ? `abierta en Mesas${c.abierta_nom ? ` por ${c.abierta_nom}` : ''}`
    : mismaReta ? 'de otro jugador de esta misma reta'
    : `de «${de.titulo}», ${fechaTexto(de.fecha)}`;
  return {
    cuentaId: c.id, cuenta: c.nombre, deQuien, debe, puedeJuntar: !mismaReta,
    pregunta: `Ya hay una cuenta abierta «${c.nombre}» (${deQuien}${debe > 0 ? `, debe ${formatear(debe)}` : ''}). `
      + (mismaReta ? 'No puede ser la misma cuenta: escribe su apellido o un apodo para distinguirlo.' : '¿Es la misma persona?'),
  };
}

/**
 * El nombre que caja escribió para distinguirlo («Carlos Luna», «Carlos (el
 * alto)»). Igual que en Clientes, nombre + distintivo: si luego resulta que
 * «Carlos» y «Carlos Luna» son el mismo, se unen en Clientes.
 */
function nombreQueLoDistingue(j, texto, r) {
  const limpio = String(texto ?? '').replace(/^[\s\-–—•*·]+/, '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!limpio) throw alto('Escribe su apellido o un apodo para distinguirlo, por ejemplo «Carlos Luna» o «Carlos (el alto)».');
  const k = plano(limpio);
  if (k === plano(j.nombre)) throw alto('Ése es el mismo nombre: agrégale su apellido o un apodo, por ejemplo «Carlos Luna» o «Carlos (el alto)».');
  if (j.pareja && plano(j.pareja) === k) throw alto('Ése es el nombre de su pareja: escribe otro.');
  const otro = base().prepare(
    'SELECT nombre FROM retas_jugadores WHERE reta_id = ? AND id <> ? AND (nombre_clave = ? OR nombre_chat = ?)'
  ).get(r.id, j.id, k, k);
  if (otro) throw alto(`Ya hay un «${otro.nombre}» en la lista de esta reta: escribe otro apellido o apodo.`);
  return limpio;
}

/**
 * Le pone el nombre nuevo en la lista de la reta (y en lo que ya jugó en
 * ella). El del chat se guarda en `nombre_chat`: en el grupo sigue siendo
 * «Carlos». En Clientes queda como otra persona, y esta reta se pasa a su
 * ficha (al pegar el chat se le había apuntado al «Carlos» que ya existía).
 * Devuelve su cliente.
 */
function ponerleOtroNombre(j, nuevo, r, usuario) {
  const antes = j.nombre;
  base().prepare('UPDATE retas_jugadores SET nombre = ?, nombre_clave = ?, nombre_chat = COALESCE(nombre_chat, ?) WHERE id = ?')
    .run(nuevo, plano(nuevo), j.nombre_clave, j.id);
  for (const p of base().prepare('SELECT id, equipo1, equipo2 FROM retas_partidos WHERE reta_id = ?').all(r.id)) {
    const [e1, e2] = [p.equipo1, p.equipo2].map((e) => JSON.stringify(JSON.parse(e).map((n) => (n === antes ? nuevo : n))));
    if (e1 !== p.equipo1 || e2 !== p.equipo2) base().prepare('UPDATE retas_partidos SET equipo1 = ?, equipo2 = ? WHERE id = ?').run(e1, e2, p.id);
  }
  // Si escribió en el grupo con su número, el número es suyo: se queda en su ficha.
  const nuevoCli = registrarSinFallar({ nombre: nuevo, telefono: esTelefono(antes) ? antes : null, origen: 'reta' });
  const viejoCli = registrarSinFallar({ nombre: antes, origen: 'reta' });
  const sigueOtro = base().prepare(
    'SELECT 1 FROM retas_jugadores WHERE reta_id = ? AND id <> ? AND (nombre_clave = ? OR nombre_chat = ?)'
  ).get(r.id, j.id, plano(antes), plano(antes)) || jugadoresDe(r.id).some((x) => x.pareja && plano(x.pareja) === plano(antes));
  if (nuevoCli && viejoCli && nuevoCli !== viejoCli && !sigueOtro) {
    base().prepare("UPDATE OR IGNORE clientes_eventos SET cliente_id = ? WHERE cliente_id = ? AND tipo = 'reta' AND referencia = ?")
      .run(nuevoCli, viejoCli, r.id);
  }
  anotarEvento({ tipo: 'reta.otro-nombre', referencia: `reta:${r.id}`, usuario,
    detalle: { antes, ahora: nuevo, porque: 'ya había otra cuenta abierta con su nombre' } });
  return nuevoCli;
}

/* ── Llegan ────────────────────────────────────────────────────────────── */

/**
 * Llegó: se le abre su cuenta con la reta. Si la reta incluye bebida y caja
 * escogió cuál, se anota de cortesía (así sale en la comanda de barra y el
 * almacén sabe que se fue una cerveza, aunque no se cobre).
 *
 * Si ya hay otra cuenta abierta con su nombre, NO hace nada y contesta
 * `{ reta, mismoNombre }`: la pantalla pregunta «¿Es la misma persona?» y
 * vuelve a mandar «Llegó» con la respuesta:
 *   · `juntarCon: <id de esa cuenta>` → «Sí, es él»: se junta en esa cuenta.
 *   · `otroNombre: 'Carlos Luna'` → «No, es otro»: con ese nombre en la lista
 *     y su propia cuenta «Reta · Carlos Luna» (si ése también choca, pregunta otra vez).
 */
export function llego({ id, jugadorId, productoId = null, detalle = '', juntarCon = null, otroNombre = null, usuario, ahora = Date.now() }) {
  const f = exigirReta(id, ['abierta', 'jugando']);
  const r = comoReta(f);
  return enTransaccion(() => {
    let j = base().prepare('SELECT * FROM retas_jugadores WHERE id = ? AND reta_id = ?').get(jugadorId, id);
    if (!j) throw alto('Ese jugador no está en la lista.');
    // Si caja le canceló la cuenta por error en Mesas, tocar «Llegó» otra vez
    // le abre una nueva. Antes se quedaba fuera de la reta sin remedio: ni
    // jugaba, ni se le podía cobrar, ni se le podía volver a marcar.
    const suCuenta = j.cuenta_id ? base().prepare('SELECT estado FROM cuentas WHERE id = ?').get(j.cuenta_id) : null;
    if (j.llego && suCuenta?.estado !== 'cancelada') return buscarReta(id, ahora);
    if (j.estado === 'baja' && !j.llego) throw alto(`${j.nombre} se había dado de baja. Agrégalo otra vez a la lista.`);

    // En parejas fijas llegan los dos juntos y los dos pagan: la cuenta es de
    // la pareja y el renglón lleva 2 (antes se cobraba sólo una persona).
    const enPareja = r.formato === 'parejas' && j.pareja;
    const personas = enPareja ? 2 : 1;
    if (r.bebida && productoId) {
      const prod = base().prepare('SELECT nombre, precio FROM productos WHERE id = ? AND activo = 1').get(Number(productoId));
      if (!prod) throw alto('Esa bebida ya no está en la carta.');
      // La bebida incluida no puede valer más que la reta: así no se va de cortesía una botella de vino.
      // Si Rosendo escogió qué bebidas entran de cortesía, sólo ésas.
      const permitidas = leerConfig().bebidasReta;
      if (permitidas.length && !permitidas.includes(Number(productoId))) {
        throw alto(`${prod.nombre} no está entre las bebidas de cortesía de las retas (se escogen en ⚙️ Precios y reglas).`);
      }
      if (r.cobro === 'fijo' && prod.precio > r.precio) throw alto(`${prod.nombre} cuesta más que la reta: escoge una bebida de hasta ${formatear(r.precio)}.`);
    }
    // El nombre de la cuenta lo ven todos en Mesas, meseros incluidos: un
    // jugador que llegó del chat con su número queda «Reta · …2222», como los
    // clientes que sólo tienen teléfono. En la lista de la reta (caja) sigue
    // el número completo.
    const enMesas = (n) => (esTelefono(n) ? `…${normalizarTelefono(n).slice(-4)}` : n);
    const nombreDeSuCuenta = (n) => `Reta · ${enPareja ? `${enMesas(n)} y ${enMesas(j.pareja)}` : enMesas(n)}`;

    // ¿Ya hay otra cuenta abierta con ese nombre? Caja decide si es él.
    const nombre = otroNombre != null ? nombreQueLoDistingue(j, otroNombre, r) : j.nombre;
    const choque = otraCuentaConEseNombre(nombreDeSuCuenta(nombre), r, j);
    if (choque) {
      // Sin respuesta (o la cuenta por la que se preguntó ya no es ésa): se pregunta.
      if (Number(juntarCon) !== choque.cuentaId) return { reta: buscarReta(id, ahora), mismoNombre: { ...choque, nombre } };
      if (!choque.puedeJuntar) throw alto('Esa cuenta es de otro jugador de esta misma reta: no se pueden juntar. Escribe su apellido o un apodo para distinguirlo.');
    }
    let suCliente = null;
    if (nombre !== j.nombre) {
      suCliente = ponerleOtroNombre(j, nombre, r, usuario);
      j = base().prepare('SELECT * FROM retas_jugadores WHERE id = ?').get(jugadorId);
    }
    const { cuenta } = abrirCuenta({ nombre: nombreDeSuCuenta(j.nombre), usuario });
    const l = base().prepare(`
      INSERT INTO lineas (cuenta_id, producto_id, nombre, icono, familia, detalle, precio, cant, comandada_cant, anotada_por, anotada_nom)
      VALUES (?, NULL, ?, '🏆', ?, ?, ?, ?, ?, ?, ?)
    `).run(cuenta.id, r.titulo, FAMILIA_RETA,
      `${fechaTexto(r.fecha)} · ${textoHora(r.inicio)} a ${textoHora(r.fin)}${r.cobro === 'repartir' ? ' · renta repartida' : ''}${enPareja ? ' · por persona' : ''}`,
      r.cobro === 'fijo' ? r.precio : 0, personas, personas, usuario?.id ?? null, usuario?.nombre ?? null);

    base().prepare(`
      UPDATE retas_jugadores SET llego = 1, llego_ms = ?, estado = 'dentro', cuenta_id = ?, linea_id = ? WHERE id = ?
    `).run(ahora, cuenta.id, Number(l.lastInsertRowid), jugadorId);
    for (const quien of enPareja ? [j.nombre, j.pareja] : [j.nombre]) {
      const cli = (quien === j.nombre && suCliente) || registrarSinFallar({ nombre: quien, origen: 'reta' });
      vincularCuenta(cli, cuenta.id);
      anotarEventoCliente(cli, 'reta', id, r.fecha);
    }

    if (r.bebida && productoId) {
      anotarLinea({ cuentaId: cuenta.id, productoId: Number(productoId), detalle: String(detalle ?? '').slice(0, 200), cant: personas, usuario });
      const bebida = base().prepare(
        'SELECT id FROM lineas WHERE cuenta_id = ? AND producto_id = ? ORDER BY id DESC LIMIT 1'
      ).get(cuenta.id, Number(productoId));
      if (bebida) ponerCortesia({ cuentaId: cuenta.id, lineaId: bebida.id, esCortesia: true, motivo: `Incluida en la reta (${r.titulo})`, usuario });
    }
    tocar(cuenta.id);
    if (r.cobro === 'repartir') repartirRenta(id);
    anotarEvento({ tipo: 'reta.llego', referencia: `reta:${id}`, usuario,
      detalle: { nombre: j.nombre, cuentaId: cuenta.id, ...(choque ? { juntoCon: choque.cuenta } : {}) } });
    return buscarReta(id, ahora);
  });
}

/**
 * «Repartir la renta»: lo que cuestan las canchas entre los que llegaron.
 * Cada vez que llega alguien, a los que no han pagado les baja el precio.
 * Se reparte con `repartir()`, que no pierde centavos: $960 entre 7 da
 * 6 × $137.14 y uno de $137.16, y la suma cuadra con la renta.
 */
export function repartirRenta(id) {
  const r = comoReta(filaReta(id));
  if (r.cobro !== 'repartir') return;
  const jugadores = jugadoresDe(id);
  const filas = base().prepare(
    'SELECT id, linea_id, cuenta_id FROM retas_jugadores WHERE reta_id = ? AND llego = 1 ORDER BY llego_ms, id'
  ).all(id);
  // Nunca se toca lo que ya se cobró, se abonó o se canceló: el ticket ya
  // salió con ese precio (antes una cuenta cobrada bajaba de $256 a $213
  // y otra con $500 a cuenta quedaba con saldo negativo).
  const aPoner = filas.map((x) => ({ x, j: jugadores.find((y) => y.id === x.id) }))
    .filter(({ x, j }) => j && !j.cuentaCancelada && !j.fijo && x.linea_id);
  // El renglón de una pareja vale por dos personas. Antes tomaba la parte de
  // su primera persona por dos y, si el centavo de más caía en ella, la suma
  // de las cuentas se pasaba de la renta: `repartirPorRenglon` lo evita.
  const pesos = aPoner.map(({ j }) => (r.formato === 'parejas' && j.pareja ? 2 : 1));
  const { total, faltan } = pendienteDeRenta(r, jugadores);
  const precios = repartirPorRenglon(total, pesos, Math.max(0, faltan - pesos.reduce((s, w) => s + w, 0)));
  aPoner.forEach(({ x }, i) => {
    base().prepare('UPDATE lineas SET precio = ? WHERE id = ?').run(precios[i], x.linea_id);
    tocar(x.cuenta_id);
  });
}

/**
 * Se canceló en Mesas la cuenta de alguien de una reta: ya no juega ni paga,
 * y su parte de la renta repartida se reparte AL MOMENTO entre los que no han
 * pagado. Antes esperaba a la siguiente llegada, lista o cierre; si mientras
 * tanto los demás pagaban, esa parte la ponía el bar. Lo llama la ruta de
 * cancelar cuenta (`servidor/rutas/cuentas.js`), dentro de su folio.
 */
export function despuesDeCancelarCuentaDeReta(cuentaId) {
  const retas = base().prepare(`
    SELECT DISTINCT j.reta_id FROM retas_jugadores j JOIN retas r ON r.id = j.reta_id
     WHERE j.cuenta_id = ? AND r.estado <> 'cancelada' AND r.cobro = 'repartir'`).all(cuentaId);
  for (const { reta_id: id } of retas) repartirRenta(id);
  return retas.map((x) => x.reta_id);
}

/**
 * Se fue a media reta (o regresó). No toca su cuenta: sólo lo saca de las
 * rondas que faltan, que se rehacen solas si la reta ya va jugando.
 */
export function seFue({ id, jugadorId, regreso = false, usuario, ahora = Date.now() }) {
  const f = exigirReta(id, ['abierta', 'jugando']);
  const j = base().prepare('SELECT * FROM retas_jugadores WHERE id = ? AND reta_id = ?').get(jugadorId, id);
  if (!j) throw alto('Ese jugador no está en la lista.');
  if (!j.llego) throw alto(`${j.nombre} todavía no llega: para quitarlo, dalo de baja en la lista.`);
  return enTransaccion(() => {
    base().prepare('UPDATE retas_jugadores SET se_fue = ? WHERE id = ?').run(regreso ? 0 : 1, jugadorId);
    anotarEvento({ tipo: regreso ? 'reta.regreso' : 'reta.se-fue', referencia: `reta:${id}`, usuario, detalle: { nombre: j.nombre } });
    const hayRondas = base().prepare('SELECT COUNT(*) AS n FROM retas_partidos WHERE reta_id = ?').get(id).n;
    let aviso = null;
    // Sólo una reta con rondas tiene rondas que rehacer. En la de canchas en
    // vivo, los partidos ya jugados también están en `retas_partidos`, y tras el
    // primero «Se fue» salía en rojo «las rondas no se pudieron rehacer».
    if (hayRondas && f.organiza !== 'libre') {
      // Las rondas que faltan se rehacen sin él. Si ya no alcanzan los
      // jugadores, se dice y las rondas se quedan como estaban.
      try { armarRondas({ id, usuario, ahora }); } catch (e) { aviso = e.message; }
    }
    return { reta: buscarReta(id, ahora), aviso, estado: f.estado };
  });
}

/* ── Rondas ────────────────────────────────────────────────────────────── */

/**
 * Arma (o rehace) las rondas con los que ya llegaron. Lo que ya tiene
 * marcador se queda; se rehace de la primera ronda sin marcadores en adelante.
 * Así, si llega alguien tarde, entra en las rondas que faltan.
 */
export function armarRondas({ id, usuario, ahora = Date.now() }) {
  const f = exigirReta(id, ['abierta', 'jugando']);
  const r = comoReta(f);
  if (r.organiza === 'libre') throw alto('En esta reta los jugadores se organizan solos: no lleva rondas.');
  const jugadores = jugadoresDe(id);
  const quienes = presentes(r, jugadores);

  return enTransaccion(() => {
    const jugadas = base().prepare(
      'SELECT COALESCE(MAX(ronda), 0) AS m FROM retas_partidos WHERE reta_id = ? AND puntos1 IS NOT NULL'
    ).get(id).m;
    const desde = Math.max(jugadas + 1, r.rondaActual + (r.estado === 'jugando' ? 1 : 0), 1);
    base().prepare('DELETE FROM retas_partidos WHERE reta_id = ? AND ronda >= ? AND puntos1 IS NULL').run(id, desde);

    let nuevas;
    if (r.formato === 'individual') {
      const minimo = r.singles ? 2 : 4;
      if ((quienes.nombres ?? []).length < minimo) throw alto(`Hacen falta al menos ${minimo} jugadores que ya hayan llegado.`);
      const caben = rondasQueCaben(r);
      // Con el ranking, las parejas que rotan salen más parejas en nivel.
      nuevas = rondasIndividual(quienes.nombres, r.canchas.length, Math.max(1, caben - desde + 1), nivelesPorNombre(quienes.nombres),
        partidosDe(id).filter((x) => x.ronda < desde), { singles: r.singles });
    } else {
      if ((quienes.parejas ?? []).length < 2) throw alto('Hacen falta al menos 2 parejas que ya hayan llegado.');
      nuevas = rondasParejas(quienes.parejas, r.canchas.length, Math.max(1, rondasQueCaben(r) - desde + 1),
        partidosDe(id).filter((x) => x.ronda < desde && x.puntos1 != null));
    }
    nuevas.forEach((ronda, i) => ronda.partidos.forEach((p, k) => {
      base().prepare(`
        INSERT INTO retas_partidos (reta_id, ronda, cancha, equipo1, equipo2) VALUES (?, ?, ?, ?, ?)
      `).run(id, desde + i, r.canchas[k], JSON.stringify(p.equipo1), JSON.stringify(p.equipo2));
    }));
    anotarEvento({ tipo: 'reta.rondas', referencia: `reta:${id}`, usuario, detalle: { desde, rondas: nuevas.length } });
    return buscarReta(id, ahora);
  });
}

/** ¡A jugar! La primera ronda empieza ya y las canchas quedan en juego. */
export function empezarReta({ id, usuario, ahora = Date.now() }) {
  const f0 = exigirReta(id, ['abierta']);
  const hay = base().prepare('SELECT COUNT(*) AS n FROM retas_partidos WHERE reta_id = ?').get(id).n;
  // Una reta libre empieza sin rondas: basta con que haya llegado alguien.
  if (f0.organiza === 'libre') {
    const llegaron = base().prepare('SELECT COUNT(*) AS n FROM retas_jugadores WHERE reta_id = ? AND llego = 1').get(id).n;
    if (!llegaron) throw alto('Todavía no llega nadie: marca las llegadas en el paso 3.');
  } else if (!hay) throw alto('Primero arma las rondas.');
  base().prepare("UPDATE retas SET estado = 'jugando', ronda_actual = 1, ronda_inicio_ms = ? WHERE id = ?").run(ahora, id);
  // Ya empezó: la renta se reparte sólo entre los que SÍ vinieron.
  repartirRenta(id);
  // Las canchas de la reta se quedan «reservadas» en su horario: marcarlas
  // «jugando» al empezar temprano bloqueaba las canchas desde ese momento,
  // aunque alguna se quedara vacía. La reta lleva su propio cronómetro.
  anotarEvento({ tipo: 'reta.empezar', referencia: `reta:${id}`, usuario });
  return buscarReta(id, ahora);
}

export function cambiarRonda({ id, delta = 1, usuario, ahora = Date.now() }) {
  const f = exigirReta(id, ['jugando']);
  if (f.organiza === 'libre') throw alto('Esta reta no lleva rondas.');
  const total = base().prepare('SELECT COALESCE(MAX(ronda), 0) AS m FROM retas_partidos WHERE reta_id = ?').get(id).m;
  const nueva = Math.min(total, Math.max(1, f.ronda_actual + Math.trunc(Number(delta) || 1)));
  // En la última ronda, «siguiente» no cambia nada: tampoco reinicia el
  // cronómetro (antes le regalaba 15 minutos a la ronda que ya iba a medias).
  if (nueva === f.ronda_actual) return buscarReta(id, ahora);
  base().prepare('UPDATE retas SET ronda_actual = ?, ronda_inicio_ms = ? WHERE id = ?').run(nueva, ahora, id);
  anotarEvento({ tipo: 'reta.ronda', referencia: `reta:${id}`, usuario, detalle: { ronda: nueva } });
  return buscarReta(id, ahora);
}

export function marcador({ id, partidoId, puntos1, puntos2, usuario, ahora = Date.now() }) {
  exigirReta(id, ['abierta', 'jugando', 'cerrada']);
  const limpio = (v) => {
    if (v === '' || v == null) return null;
    const n = Number(String(v).trim());
    // «x» o «abc» no son puntos: antes se guardaba medio resultado.
    if (!Number.isInteger(n) || n < 0 || n > 99) throw alto('Los puntos son números de 0 a 99.');
    return n;
  };
  const a = limpio(puntos1), b = limpio(puntos2);
  if ((a == null) !== (b == null)) throw alto('Anota los puntos de los dos equipos.');
  const p = base().prepare('SELECT id FROM retas_partidos WHERE id = ? AND reta_id = ?').get(partidoId, id);
  if (!p) throw alto('Ese partido ya no existe; quizá se rehicieron las rondas.');
  base().prepare('UPDATE retas_partidos SET puntos1 = ?, puntos2 = ? WHERE id = ?').run(a, b, partidoId);
  return buscarReta(id, ahora);
}

/**
 * Reta libre con marcadores: caja anota un partido que los jugadores
 * armaron solos («Ana y Beto le ganaron 11–7 a Caro y Dani»). Entra a la
 * tabla y al ranking igual que un partido de ronda.
 */
export function anotarPartido({ id, equipo1 = [], equipo2 = [], puntos1, puntos2, cancha = null, usuario, ahora = Date.now() }) {
  const f = exigirReta(id, ['abierta', 'jugando', 'cerrada']);
  const r = comoReta(f);
  if (r.organiza !== 'libre') throw alto('En esta reta las rondas las arma RESTA: el marcador se anota en su partido.');
  if (!r.marcadores) throw alto('Esta reta se juega sin marcadores.');
  // Sólo quien llegó (aunque ya se haya ido) y no tiene la cuenta cancelada,
  // como en la pantalla. Antes valía cualquiera de la lista, también uno en
  // espera o dado de baja: el partido le contaba en la tabla y el ranking sin
  // haber venido (pasaba con una tablet que tenía la lista vieja).
  const conocidos = new Map();
  for (const j of jugadoresDe(id).filter((x) => x.llego && !x.cuentaCancelada)) {
    for (const n of [j.nombre, j.pareja].filter(Boolean)) conocidos.set(plano(n), n);
  }
  const limpiar = (lista) => (Array.isArray(lista) ? lista : []).map((n) => conocidos.get(plano(n))).filter(Boolean);
  const a = limpiar(equipo1), b = limpiar(equipo2);
  if (a.length !== (equipo1?.length ?? 0) || b.length !== (equipo2?.length ?? 0)) throw alto('Alguno de esos jugadores no está en la lista de los que llegaron a la reta.');
  if (!a.length || a.length > 2 || a.length !== b.length) throw alto('Escoge quién jugó: uno contra uno, o dos contra dos.');
  if (new Set([...a, ...b].map(plano)).size !== a.length + b.length) throw alto('Un jugador no puede estar dos veces en el mismo partido.');
  const pts = (v) => {
    const n = Number(String(v ?? '').trim());
    if (String(v ?? '').trim() === '' || !Number.isInteger(n) || n < 0 || n > 99) throw alto('Los puntos son números de 0 a 99.');
    return n;
  };
  const p1 = pts(puntos1), p2 = pts(puntos2);
  const c = r.canchas.includes(Number(cancha)) ? Number(cancha) : r.canchas[0];
  const ronda = base().prepare('SELECT COALESCE(MAX(ronda), 0) + 1 AS n FROM retas_partidos WHERE reta_id = ?').get(id).n;
  base().prepare('INSERT INTO retas_partidos (reta_id, ronda, cancha, equipo1, equipo2, puntos1, puntos2) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, ronda, c, JSON.stringify(a), JSON.stringify(b), p1, p2);
  anotarEvento({ tipo: 'reta.partido', referencia: `reta:${id}`, usuario, detalle: { equipo1: a, equipo2: b, puntos1: p1, puntos2: p2 } });
  return buscarReta(id, ahora);
}

/** Quitar un partido anotado por error en una reta libre. Queda en el historial qué decía. */
export function quitarPartido({ id, partidoId, usuario, ahora = Date.now() }) {
  const f = exigirReta(id, ['abierta', 'jugando', 'cerrada']);
  if (f.organiza !== 'libre') throw alto('Los partidos de las rondas no se quitan: se rehacen las rondas.');
  const p = base().prepare('SELECT * FROM retas_partidos WHERE id = ? AND reta_id = ?').get(partidoId, id);
  if (!p) throw alto('Ese partido ya no está.');
  base().prepare('DELETE FROM retas_partidos WHERE id = ?').run(partidoId);
  anotarEvento({ tipo: 'reta.partido.quitar', referencia: `reta:${id}`, usuario,
    detalle: { equipo1: JSON.parse(p.equipo1), equipo2: JSON.parse(p.equipo2), puntos1: p.puntos1, puntos2: p.puntos2 } });
  return buscarReta(id, ahora);
}

export function cerrarReta({ id, usuario, ahora = Date.now() }) {
  exigirReta(id, ['jugando', 'abierta']);
  return enTransaccion(() => {
    base().prepare("UPDATE retas SET estado = 'cerrada' WHERE id = ?").run(id);
    repartirRenta(id);
    const f = filaReta(id);
    base().prepare(`
      UPDATE reservas_cancha
         SET estado = 'cobrada', termino_ms = ?, minutos_jugados = ?, version = version + 1
       WHERE reta_id = ? AND estado IN ('reservada','jugando')
    `).run(ahora, f.fin - f.inicio, id);
    anotarEvento({ tipo: 'reta.cerrar', referencia: `reta:${id}`, usuario });
    return buscarReta(id, ahora);
  });
}

/* ── La pantalla para la tele ──────────────────────────────────────────── */

/**
 * Lo que se ve en la tele de los jugadores: la reta que va hoy (si hay) y
 * cómo van las canchas. Sin dinero, sin cuentas y sin teléfonos: sólo lo
 * que de todos modos se ve desde la cancha.
 */
export function tablero(ahora = Date.now(), retaId = null) {
  const hoy = hoyCanchas(ahora);
  const cfg = leerConfig();
  // 1) La reta que pidió el botón «📺 Tele» de esa reta (?reta=N): siempre ésa.
  // 2) Si no, la de hoy (la que va en su horario primero).
  // 3) Si hoy no hay, la que esté en juego aunque sea de otra fecha (la
  //    adelantaron o la están probando). Antes la tele sólo buscaba la de hoy:
  //    Rosendo tenía su reta «Jugando», pero era del domingo 6, y la tele
  //    enseñaba las canchas sueltas sin decir por qué. Sólo de dos semanas
  //    para atrás y para adelante, para que una reta olvidada no se quede ahí.
  const porId = retaId ? base().prepare("SELECT * FROM retas WHERE id = ? AND estado IN ('jugando','abierta','cerrada')").get(retaId) : null;
  // Una reta de hoy que ya se cerró va al final: si hay otra en juego, manda
  // ésa (antes la cerrada ganaba y la tele enseñaba resultados viejos).
  const deHoy = porId ? null : base().prepare(`
    SELECT * FROM retas WHERE fecha = ? AND estado IN ('jugando','abierta')
     ORDER BY CASE WHEN ? BETWEEN inicio - 60 AND fin THEN 0 ELSE 1 END,
              CASE estado WHEN 'jugando' THEN 0 ELSE 1 END, inicio LIMIT 1
  `).get(hoy, minutoDelDia(ahora));
  const enJuego = porId || deHoy ? null : base().prepare(`
    SELECT * FROM retas WHERE estado = 'jugando' AND fecha BETWEEN date(?, '-14 day') AND date(?, '+14 day')
     ORDER BY abs(julianday(fecha) - julianday(?)), ronda_inicio_ms DESC, id DESC LIMIT 1
  `).get(hoy, hoy, hoy);
  const cerradaHoy = porId || deHoy || enJuego ? null : base().prepare(
    "SELECT * FROM retas WHERE fecha = ? AND estado = 'cerrada' ORDER BY fin DESC LIMIT 1"
  ).get(hoy);
  const fila = porId ?? deHoy ?? enJuego ?? cerradaHoy;
  // Quien escribió en el grupo sin estar guardado en el teléfono entra a la
  // lista con su número («+52 55 1111 2222»). En caja está bien, pero la tele
  // la ve todo el bar: ahí sale «Jugador ···2222», que él se reconoce y nadie
  // más puede copiar. Antes el número completo salía en la tabla, las canchas
  // y «Siguen». En parejas el nombre viene junto («Ana / +52…»): se revisa cada uno.
  const tele = taparTelefonos;
  const partidoTele = (p) => ({ ...p, equipo1: p.equipo1.map(tele), equipo2: p.equipo2.map(tele) });
  const rondaTele = (x) => (x ? { ...x, partidos: x.partidos.map(partidoTele), descansan: (x.descansan ?? []).map(tele) } : x);
  let reta = null;
  if (fila) {
    const r = armar(fila, ahora);
    reta = {
      titulo: r.titulo, fechaTexto: r.fechaTexto, estado: r.estado, inicio: r.inicio, fin: r.fin, formato: r.formato,
      partido: r.partido, minutos: r.minutos, puntos: r.puntos,
      organiza: r.organiza, marcadores: r.marcadores,
      // Las canchas en vivo y quién sigue (sólo nombres y puntos).
      vivo: r.vivo ? {
        canchas: r.vivo.canchas.map((c) => ({ ...c, lugares: c.lugares.map(tele) })),
        fila: r.vivo.fila.slice(0, 16).map(tele), esperan: r.vivo.fila.length,
      } : null,
      rondaActual: r.rondaActual, totalRondas: r.totalRondas, cronometro: r.cronometro,
      // En una reta libre no hay «ronda»: se enseñan los últimos partidos anotados.
      ronda: rondaTele(r.organiza === 'libre'
        ? (r.partidosLibres.length ? { numero: 0, partidos: r.partidosLibres.slice(0, r.canchas.length), descansan: [] } : null)
        : r.rondas.find((x) => x.numero === r.rondaActual) ?? null),
      siguiente: rondaTele(r.estado === 'cerrada' || r.organiza === 'libre' ? null
        : r.rondas.find((x) => x.numero === r.rondaActual + 1) ?? (r.estado === 'abierta' ? r.rondas[0] ?? null : null)),
      tabla: r.tabla.slice(0, 20).map(({ nombre, jugados, ganados, diferencia }) => ({ nombre: tele(nombre), jugados, ganados, diferencia })),
      nombresCanchas: Object.fromEntries(r.canchas.map((c) => [c, cfg.canchas[c - 1]?.nombre ?? `Cancha ${c}`])),
      jugadores: r.jugadores.filter((j) => j.estado === 'dentro').length,
    };
  }
  const minuto = minutoDelDia(ahora);
  const reservas = reservasDelDia(hoy, ahora);
  const canchas = cfg.canchas.map((c, i) => {
    const n = i + 1;
    const juega = reservas.find((r) => r.cancha === n && r.estado === 'jugando');
    const sigue = reservas.filter((r) => r.cancha === n && r.estado === 'reservada' && r.inicio >= minuto - 15)
      .sort((a, b) => a.inicio - b.inicio)[0];
    return {
      numero: n, nombre: c.nombre, activa: c.activa,
      juega: juega ? { nombre: tele(juega.nombre), inicio: juega.inicio, fin: juega.fin, reloj: juega.reloj, jugados: juega.jugados, esReta: Boolean(juega.retaId) } : null,
      sigue: sigue ? { nombre: tele(sigue.nombre), inicio: sigue.inicio } : null,
    };
  });
  return { negocio: negocio(), ahora, minuto, reta, canchas };
}
