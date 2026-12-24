/**
 * CLIENTE · CANCHAS DE PICKLEBALL
 * ─────────────────────────────────────────────────────────────────────────────
 * Tres maneras de ver lo mismo (agenda del día, las canchas en vivo y la
 * semana), la ficha de cada reserva y lo que hace caja: reservar, empezar,
 * prestar palas, mover de cancha, cortesías y terminar.
 *
 * Esta pantalla NO calcula dinero ni lleva el reloj: los minutos, el estado
 * del reloj y lo que se debe vienen del servidor. Aquí sólo se pintan, y se
 * vuelven a pedir cada 30 segundos mientras la pantalla está a la vista.
 *
 * También vive aquí lo que las canchas le ponen a otras pantallas: la marca
 * 🏓 de las tarjetas de Mesas, la franja dentro de la cuenta y la revisión
 * de palas antes de cobrar. Así, todo lo de canchas está en un solo lugar.
 */

import { api } from '../api.js';
import { estado, puede } from '../estado.js';
import { $, esc, avisar, ventana, confirmar, pedirTexto } from '../ui.js';
import { formatear, aCentavos } from '/nucleo/dinero.js';
import {
  DIAS, textoHora, textoDuracion, diaDeLaSemana, palasFuera, pelotasFuera,
  problemaDeHorario,
} from '/nucleo/canchas.js';
import { htmlRetas, iniciarRetas, abrirReta, alCambiarRetas } from './retas.js';
import { htmlTorneos, iniciarTorneos, alCambiarTorneos, abrirTorneo } from './torneos.js';
import { htmlRanking, iniciarRanking, alCambiarRanking } from './ranking.js';

const C = {
  activo: false,
  config: null,
  fecha: null,
  hoy: null,
  minuto: 0,
  reservas: [],
  // Las palas y pelotas que están fuera del bar, de CUALQUIER día (lo manda
  // la laptop): las del día que se mira ya vienen en `reservas`, pero las que
  // alguien se llevó ayer también faltan hoy.
  fuera: { palas: 0, pelotas: 0, quienes: [] },
  vista: 'vivo',           // 'agenda' · 'vivo' · 'semana' · 'config'
  sel: null,
  semana: null,
  marcas: {},
  vistos: new Set(),       // avisos a los que esta tablet ya le dio «Enterado»
  borrador: null,          // la configuración mientras se edita
};

let alAbrirCuenta = null;
let temporizador = null;
const ALTO_HORA = 44;

const nPalas = (n) => `${n} ${n === 1 ? 'pala' : 'palas'}`;
const nPelotas = (n) => `${n} ${n === 1 ? 'pelota' : 'pelotas'}`;
const nombreCancha = (n) => C.config?.canchas[n - 1]?.nombre ?? `Cancha ${n}`;
const operar = () => puede('canchas.operar');

/* ── Arranque y datos ──────────────────────────────────────────────────── */

export function iniciarCanchas(cuandoAbraCuenta) {
  alAbrirCuenta = cuandoAbraCuenta;
  $('pantalla-canchas').addEventListener('click', alTocar);
  $('pantalla-canchas').addEventListener('change', alCambiarConfig);
  iniciarRetas({ leerConfig: () => C.config, abrirCuenta: (c) => alAbrirCuenta?.(c), irAPrecios: () => { C.vista = 'config'; pintarCanchas(); } });
  iniciarTorneos({ leerConfig: () => C.config, abrirCuenta: (c) => alAbrirCuenta?.(c), irARanking: () => { C.vista = 'ranking'; pintarCanchas(); } });
  iniciarRanking();
}

/** Otra tablet movió una reta: si se está mirando, se refresca. */
export function alCambiarLasRetas() {
  if (estado.vista === 'canchas' && C.vista === 'retas') alCambiarRetas();
}

/** Otra tablet movió un torneo (inscribió, cobró, armó grupos). */
export function alCambiarLosTorneos() {
  if (estado.vista === 'canchas' && C.vista === 'torneos') alCambiarTorneos();
  // Un marcador nuevo mueve el ranking.
  if (estado.vista === 'canchas' && C.vista === 'ranking') alCambiarRanking();
}

/** ¿Hay canchas en este bar? Se pregunta al entrar con el PIN. */
export async function cargarEstadoCanchas() {
  try {
    const r = await api.obtener('/api/canchas/estado');
    C.activo = r.activo;
    C.config = r.config;
  } catch { C.activo = false; }
  $('arranque-canchas').hidden = !C.activo || !puede('canchas.ver');
  if (C.activo && puede('canchas.ver')) await cargarCanchas(fechaASeguir());
}

export function canchasActivas() { return C.activo && puede('canchas.ver'); }

/**
 * Qué día volver a pedir al refrescar. Si se está mirando HOY, se pide «hoy»
 * otra vez (sin fecha) para que lo decida la laptop: RESTA pasa días prendida
 * en la caja y, al cambiar de día (o al pasar la hora de cierre), la pantalla
 * se quedaba en el día de ayer — sin «Jugar ahora» y con los foquitos viejos —
 * hasta que alguien tocaba la fecha. Si se está mirando otro día a propósito,
 * se respeta.
 */
function fechaASeguir() {
  return C.fecha && C.fecha !== C.hoy ? C.fecha : null;
}

/**
 * Para los avisos de otras pantallas («alguien reservó»): vuelve a pedir el
 * día que se está mirando. Antes se pedía siempre hoy, y quien estaba
 * acomodando la agenda del sábado brincaba a hoy cada vez que otra tablet
 * tocaba algo.
 */
export function refrescarCanchas() {
  return cargarCanchas(fechaASeguir());
}

export async function cargarCanchas(fecha = null) {
  if (!C.activo) return;
  try {
    const r = await api.obtener(`/api/canchas${fecha ? `?fecha=${fecha}` : ''}`);
    Object.assign(C, { fecha: r.fecha, hoy: r.hoy, minuto: r.minuto, reservas: r.reservas, config: r.config });
    C.fuera = r.palasFuera ?? { palas: 0, pelotas: 0, quienes: [] };
    if (C.vista === 'semana') await cargarSemana();
    pintarLeds();
    if (estado.vista === 'canchas') {
      // En Retas, Torneos, Ranking y Precios la pantalla es de quien escribe:
      // el reloj de cada 30 s sólo pone al día los avisos de arriba. Antes la
      // redibujaba entera y se borraba el chat a medio pegar o el marcador.
      if (['retas', 'torneos', 'ranking', 'config'].includes(C.vista) && document.getElementById('avisos-canchas-zona')) pintarAvisosSolos();
      else pintarCanchas();
    }
  } catch (e) {
    if (e.codigo !== 401) avisar(e.message, true);
  }
}

async function cargarSemana() {
  const lunes = lunesDe(C.fecha ?? C.hoy);
  try { C.semana = await api.obtener(`/api/canchas/semana?lunes=${lunes}`); } catch { C.semana = null; }
}

function lunesDe(fecha) {
  const [a, m, d] = fecha.split('-').map(Number);
  const f = new Date(a, m - 1, d - diaDeLaSemana(fecha));
  return f.toLocaleDateString('sv-SE');
}

function sumarDias(fecha, n) {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(a, m - 1, d + n).toLocaleDateString('sv-SE');
}

/** Mientras la pantalla está a la vista, el reloj se refresca solo. */
export function alEntrarACanchas() {
  clearInterval(temporizador);
  temporizador = setInterval(() => {
    if (estado.vista === 'canchas') cargarCanchas(fechaASeguir());
    else clearInterval(temporizador);
  }, 30_000);
  cargarCanchas(fechaASeguir());
}

/** Un aviso del reloj que mandó la laptop: sale en TODAS las pantallas. */
export function alAvisoDelReloj(a) {
  avisar(`⏱ ${nombreCancha(a.cancha)} · ${a.nombre} cumplió ${textoDuracion(a.minutos)} jugando`);
  cargarCanchas(fechaASeguir());
}

/* ── Los foquitos del botón de arranque ────────────────────────────────── */

function pintarLeds() {
  const cont = $('leds-canchas');
  if (!cont || !C.config) return;
  const deHoy = C.fecha === C.hoy ? C.reservas : [];
  cont.innerHTML = C.config.canchas.map((c, i) => {
    const n = i + 1;
    const juega = deHoy.find((r) => r.cancha === n && r.estado === 'jugando');
    const sigue = deHoy.find((r) => r.cancha === n && r.estado === 'reservada');
    let clase = '';
    if (!c.activa) clase = 'apagado';
    else if (juega) clase = juega.reloj?.tipo === 'normal' ? 'encendido' : 'extra';
    else if (sigue) clase = 'proximo';
    return `<span class="led"><i class="${clase}"></i>C${n}</span>`;
  }).join('');
  const hayJuego = deHoy.some((r) => r.estado === 'jugando');
  $('arranque-canchas').classList.toggle('dormido', !hayJuego);

  // Todas las que faltan, de cualquier día: con las del día que se miraba,
  // el letrero se apagaba al cambiar de día y las de ayer no contaban nunca.
  const fuera = C.fuera.palas;
  const pf = $('palas-fuera');
  pf.hidden = !fuera;
  pf.textContent = `🏓 ${fuera} ${fuera === 1 ? 'pala fuera' : 'palas fuera'}`;
}

/** El botón cambia de letrero: en Canchas dice «Regresar». */
export function marcarArranque(enCanchas, aDonde = 'A MESAS') {
  $('arranque-canchas').classList.toggle('activo', enCanchas);
  $('arranque-t1').textContent = enCanchas ? 'REGRESAR' : 'CANCHAS';
  $('arranque-t2').textContent = enCanchas ? aDonde : 'START';
}

/* ── Avisos ────────────────────────────────────────────────────────────── */

function avisosActuales() {
  // Las palas que faltan de OTRO día salen siempre: es lo que falta hoy en el
  // bar, se mire el día que se mire. Las del día a la vista ya se ven en su
  // cancha y en la agenda.
  const palas = avisosDePalas();
  if (C.fecha !== C.hoy) return palas;
  const lista = [];
  // Las canchas de una reta no dan avisos: la reta lleva su propio cronómetro.
  for (const r of C.reservas.filter((x) => x.estado === 'jugando' && !x.retaId && !x.torneoId)) {
    if (r.ultimoAviso == null) continue;
    const k = `t${r.id}:${r.ultimoAviso}`;
    if (C.vistos.has(k)) continue;
    const rel = r.reloj;
    const sub = rel.tipo === 'extra'
      ? `Ya pasó su hora (${textoHora(r.fin)}) y la cancha sigue contando: ${rel.extra} min extra.`
      : rel.tipo === 'detenido' ? 'Se acabó su tiempo: el reloj está detenido hasta que caja decida.'
      : rel.tipo === 'libre' ? 'Juegan en tiempo libre: la cancha sigue contando hasta que terminen.'
      : `Les quedan ${rel.faltan} min de lo reservado.`;
    lista.push({ k, tipo: 'tiempo', r, txt: `${nombreCancha(r.cancha)} · ${r.nombre} lleva ${textoDuracion(r.ultimoAviso)} jugando`, sub });
  }
  for (const s of C.reservas.filter((x) => x.estado === 'reservada' && !x.retaId && !x.torneoId && x.inicio <= C.minuto)) {
    // Una reta o un torneo no «ocupan» la cancha fuera de su horario.
    const ocupa = C.reservas.find((x) => x.estado === 'jugando' && x.cancha === s.cancha && !x.retaId && !x.torneoId);
    const vencida = s.fin != null && C.minuto >= s.fin;
    if (vencida && !C.vistos.has(`v${s.id}`)) {
      // Antes seguía diciendo «ya puede empezar» a las 4 de la tarde por una reserva de 9 a 10.
      lista.push({ k: `v${s.id}`, tipo: 'vencida', r: s,
        txt: `Ya pasó la hora de ${s.nombre} en ${nombreCancha(s.cancha)} y no empezó`,
        sub: `Reservó de ${textoHora(s.inicio)} a ${textoHora(s.fin)}. ¿No llegó?` });
    } else if (vencida) {
      continue;
    } else if (ocupa) {
      lista.push({ k: `c${s.id}`, tipo: 'choque', r: ocupa, s,
        txt: `Ya es hora de ${s.nombre} en ${nombreCancha(s.cancha)}, y ${ocupa.nombre} sigue jugando`,
        sub: 'Pasa a uno de los dos a otra cancha libre para que nadie espere.' });
    } else if (!C.vistos.has(`l${s.id}`)) {
      lista.push({ k: `l${s.id}`, tipo: 'listo', r: s,
        txt: `${s.nombre} ya puede empezar en ${nombreCancha(s.cancha)}`,
        sub: `Reservó de ${textoHora(s.inicio)} a ${s.fin == null ? 'tiempo libre' : textoHora(s.fin)}.` });
    }
  }
  return [...lista, ...palas];
}

/**
 * «Familia Ruiz no ha regresado 4 palas», de los días que no se están
 * mirando. Las que ya están a la vista (en su cancha o en la agenda) no se
 * repiten aquí; se comparan por reserva y no por fecha, porque el juego de
 * anoche que sigue pasada la medianoche también sale en la agenda de hoy.
 */
function avisosDePalas() {
  return C.fuera.quienes.filter((r) => !C.reservas.some((x) => x.id === r.id)).map((r) => {
    const pf = palasFuera(r), pl = pelotasFuera(r);
    // La clave lleva cuántas faltan: si regresa una parte, el aviso vuelve a
    // salir con lo que sigue fuera aunque ya le hubieran dado «Enterado».
    return { k: `p${r.id}:${pf}:${pl}`, tipo: 'palas', clase: 'vencida', r,
      txt: `${r.nombre} no ha regresado ${[pf ? nPalas(pf) : '', pl ? nPelotas(pl) : ''].filter(Boolean).join(' y ')}`,
      sub: `Se las llevó el ${r.fecha.split('-').reverse().join('/')} en ${nombreCancha(r.cancha)}. Cuando las traiga, toca «Recibir palas».` };
  }).filter((a) => !C.vistos.has(a.k));
}

function htmlAvisos() {
  const lista = avisosActuales();
  if (!lista.length) return '';
  return `<div class="avisos-canchas">${lista.map((a) => {
    let b = '';
    if (a.tipo === 'tiempo') {
      b = `<button class="btn btn-chico btn-oscuro" data-ver="${a.r.id}">Ver</button>
           ${operar() ? `<button class="btn btn-chico" data-accion="terminar" data-id="${a.r.id}">Ya terminaron</button>` : ''}
           <button class="btn btn-chico" data-enterado="${a.k}">Enterado</button>`;
    } else if (a.tipo === 'choque') {
      b = operar()
        ? `<button class="btn btn-chico btn-oscuro" data-accion="mover" data-id="${a.r.id}">Pasar a ${esc(a.r.nombre)}</button>
           <button class="btn btn-chico" data-accion="mover" data-id="${a.s.id}">Pasar a ${esc(a.s.nombre)}</button>`
        : '<small>Avisa a caja</small>';
    } else if (a.tipo === 'palas') {
      b = operar() ? `<button class="btn btn-chico btn-oscuro" data-accion="devolver" data-id="${a.r.id}">Recibir palas</button>
           <button class="btn btn-chico" data-enterado="${a.k}">Enterado</button>` : '<small>Avisa a caja</small>';
    } else if (a.tipo === 'vencida') {
      b = operar() ? `<button class="btn btn-chico btn-oscuro" data-accion="no-llego" data-id="${a.r.id}">No llegó</button>
           <button class="btn btn-chico" data-enterado="${a.k}">Enterado</button>` : '<small>Avisa a caja</small>';
    } else if (operar()) {
      b = `<button class="btn btn-chico btn-oscuro" data-accion="empezar" data-id="${a.r.id}">▶ Empezar</button>
           <button class="btn btn-chico" data-enterado="${a.k}">Aún no llega</button>`;
    }
    const icono = { tiempo: '⏱', choque: '⚠️', listo: '🟦', vencida: '⌛', palas: '🏓' }[a.tipo];
    return `<div class="aviso-cancha aviso-${a.clase ?? a.tipo}"><span class="aviso-icono">${icono}</span>
      <span class="aviso-texto">${esc(a.txt)}<small>${esc(a.sub)}</small></span>${b}</div>`;
  }).join('')}</div>`;
}

/* ── La pantalla ───────────────────────────────────────────────────────── */

function pintarAvisosSolos() {
  const z = document.getElementById('avisos-canchas-zona');
  if (z) z.innerHTML = C.vista !== 'config' ? htmlAvisos() : '';
}

export function pintarCanchas() {
  const cont = $('canchas-contenido');
  if (!C.config) { cont.innerHTML = '<p class="vacio">Cargando…</p>'; return; }

  const pestañas = [['agenda', '📅 Agenda del día'], ['vivo', '🏓 Las canchas en vivo'], ['semana', '🗓 La semana'], ['retas', '🏆 Retas'], ['torneos', '🏅 Torneos'], ['ranking', '📈 Ranking']];
  // «Precios y reglas» ya no va arriba: Rosendo lo pidió dentro de 🏆 Retas (29-nov-2026).

  const fecha = C.fecha ?? C.hoy;
  const dia = DIAS[diaDeLaSemana(fecha)];
  const esHoy = fecha === C.hoy;
  const franja = C.minuto >= C.config.cambioTarde ? 1 : 0;
  const tarifa = C.config.tarifas[C.config.unidad][diaDeLaSemana(fecha)][franja];

  $('sub-canchas').textContent = esHoy
    ? `${dia} · ahora ${textoHora(C.minuto)} · tarifa de ${franja ? 'tarde' : 'mañana'}: ${formatear(tarifa)} ${C.config.unidad === 60 ? 'la hora' : 'la media hora'}`
    : `${dia} ${fecha.split('-').reverse().join('/')}`;
  $('boton-nueva-reserva').hidden = !operar() || C.vista === 'config' || C.vista === 'retas' || C.vista === 'torneos' || C.vista === 'ranking';

  let cuerpo = '';
  if (C.vista === 'agenda') cuerpo = htmlAgenda();
  if (C.vista === 'vivo') cuerpo = htmlVivo();
  if (C.vista === 'semana') cuerpo = htmlSemana();
  if (C.vista === 'config') cuerpo = htmlConfig();
  if (C.vista === 'retas') cuerpo = htmlRetas();
  if (C.vista === 'torneos') cuerpo = htmlTorneos();
  if (C.vista === 'ranking') cuerpo = htmlRanking();

  const conFicha = C.vista === 'agenda' || C.vista === 'vivo';
  // Sin nada elegido, la ficha enseña la primera cancha en juego (o la próxima reserva).
  if (!C.reservas.some((r) => r.id === C.sel)) {
    C.sel = (C.reservas.find((r) => r.estado === 'jugando') ?? C.reservas.find((r) => r.estado === 'reservada'))?.id ?? null;
  }
  cont.innerHTML = `
    <div id="avisos-canchas-zona">${C.vista !== 'config' ? htmlAvisos() : ''}</div>
    <div class="pestanas-canchas" role="tablist">${pestañas.map(([k, t]) =>
      `<button class="pestana" role="tab" aria-selected="${C.vista === k || (k === 'retas' && C.vista === 'config')}" data-vista="${k}">${t}</button>`).join('')}</div>
    ${conFicha ? htmlDias() : ''}
    ${conFicha ? htmlLeyenda() : ''}
    ${conFicha
      ? `<div class="canchas-cuerpo"><div class="canchas-izq">${cuerpo}</div><aside class="ficha-cancha">${htmlFicha()}</aside></div>`
      : cuerpo}`;
}

function htmlDias() {
  const fecha = C.fecha ?? C.hoy;
  const lunes = lunesDe(fecha);
  return `<div class="dias-canchas">
    <button class="dia-cancha flecha" data-fecha="${sumarDias(lunes, -7)}" aria-label="Semana anterior">‹</button>
    ${DIAS.map((d, k) => {
      const f = sumarDias(lunes, k);
      return `<button class="dia-cancha${f === fecha ? ' elegido' : ''}${f === C.hoy ? ' hoy' : ''}" data-fecha="${f}">
        <small>${d.slice(0, 3)}</small><b>${Number(f.slice(8))}</b></button>`;
    }).join('')}
    <button class="dia-cancha flecha" data-fecha="${sumarDias(lunes, 7)}" aria-label="Semana siguiente">›</button>
    ${fecha !== C.hoy ? `<button class="btn btn-chico" data-fecha="${C.hoy}">Hoy</button>` : ''}
  </div>`;
}

function htmlLeyenda() {
  return `<div class="leyenda-canchas">
    <span class="chip chip-juego">● En juego</span><span class="chip chip-extra">● Sigue contando</span>
    <span class="chip chip-res">● Reservada</span><span class="chip chip-termino">● Terminó, cuenta abierta</span>
    <span class="chip chip-fin">● Cobrada</span><span class="chip chip-pala">🏓 = palas sin devolver</span></div>`;
}

const CLASE = { reservada: 'res', jugando: 'juego', terminada: 'termino', cobrada: 'fin', no_llego: 'fin', cancelada: 'fin' };

function finDibujo(r) {
  if (r.estado === 'jugando') return Math.max(r.fin ?? 0, C.fecha === C.hoy ? C.minuto : 0, r.inicio + 15);
  if (r.estado === 'terminada' || r.estado === 'cobrada') return r.fin ?? (r.inicio + Math.max(30, r.jugados));
  return r.fin ?? r.inicio + 60;
}

function htmlAgenda() {
  const { abre, cierra } = C.config;
  const horas = [];
  for (let t = abre; t < cierra; t += 60) horas.push(t);
  const y = (min) => ((min - abre) / 60) * ALTO_HORA;
  const visibles = C.reservas.filter((r) => !['cancelada'].includes(r.estado));

  const cols = C.config.canchas.map((c, i) => {
    const n = i + 1;
    if (!c.activa) {
      return `<div class="ag-col" style="height:${horas.length * ALTO_HORA}px"><div class="fuera-servicio">🔧 Fuera de servicio</div></div>`;
    }
    let h = `<div class="ag-col" style="height:${horas.length * ALTO_HORA}px">`;
    if (C.fecha === C.hoy) h += `<div class="linea-ahora" style="top:${y(C.minuto)}px"></div>`;
    if (operar()) {
      const desde = C.fecha === C.hoy ? Math.ceil(C.minuto / 60) * 60 : abre;
      for (let t = desde; t < cierra; t += 60) {
        const ocupado = visibles.some((r) => r.cancha === n && ['reservada', 'jugando'].includes(r.estado)
          && t < finDibujo(r) && t + 60 > r.inicio);
        if (!ocupado) h += `<button class="hueco" data-nueva="${n},${t}" style="top:${y(t) + 3}px;height:${ALTO_HORA - 6}px">＋ ${textoHora(t)}</button>`;
      }
    }
    for (const r of visibles.filter((x) => x.cancha === n)) {
      const ini = r.inicio, fin = finDibujo(r);
      const pf = palasFuera(r);
      const extra = r.estado === 'jugando' && r.fin != null && C.minuto > r.fin
        ? `<div class="franja-extra" style="top:${y(r.fin)}px;height:${y(C.minuto) - y(r.fin)}px"></div>` : '';
      h += `${extra}<button class="bloque bloque-${CLASE[r.estado]}${r.id === C.sel ? ' elegido' : ''}" data-ver="${r.id}"
        style="top:${y(ini) + 2}px;height:${Math.max(24, y(fin) - y(ini) - 4)}px">
        <b>${esc(r.nombre)}${r.estado === 'no_llego' ? ' (no llegó)' : ''}</b>
        <span>${r.fin != null ? `${textoHora(r.inicio)}–${textoHora(r.fin)}` : `libre desde ${textoHora(r.inicio)}`}${r.cuentaId ? ' · 🍺' : ''}${r.promo ? ' · 🎁' : ''}</span>
        ${pf ? `<span class="pala-fuera">${pf} 🏓</span>` : ''}</button>`;
    }
    for (const r of C.reservas) {
      for (const t of r.tramos.filter((x) => x.cancha === n)) {
        const d = new Date(t.desde), h2 = new Date(t.hasta);
        const a = d.getHours() * 60 + d.getMinutes(), b = h2.getHours() * 60 + h2.getMinutes();
        h += `<div class="bloque-fantasma" style="top:${y(a) + 2}px;height:${Math.max(20, y(b) - y(a) - 4)}px">${esc(r.nombre)} → ${esc(nombreCancha(r.cancha))}</div>`;
      }
    }
    return h + '</div>';
  });

  return `<div class="agenda-canchas" style="--columnas:${C.config.canchas.length}">
    <div></div>${C.config.canchas.map((c) => `<div class="ag-cabeza"><span class="mini-pista"></span>${esc(c.nombre)}</div>`).join('')}
    <div>${horas.map((t) => `<div class="ag-hora" style="height:${ALTO_HORA}px">${textoHora(t)}</div>`).join('')}</div>
    ${cols.join('')}</div>`;
}

function svgCancha(enJuego) {
  // La cancha vista desde arriba: 44 × 20 pies, «la cocina» de 7 pies a cada lado de la red.
  return `<svg viewBox="-3 -3 50 26" role="img" aria-label="Cancha">
    <rect x="-3" y="-3" width="50" height="26" fill="var(--pista-afuera)"/>
    <rect x="0" y="0" width="44" height="20" fill="var(--pista)" stroke="var(--pista-raya)" stroke-width=".35"/>
    <rect x="15" y="0" width="14" height="20" fill="var(--pista-cocina)" stroke="var(--pista-raya)" stroke-width=".35"/>
    <line x1="0" y1="10" x2="15" y2="10" stroke="var(--pista-raya)" stroke-width=".35"/>
    <line x1="29" y1="10" x2="44" y2="10" stroke="var(--pista-raya)" stroke-width=".35"/>
    <line x1="22" y1="-1.2" x2="22" y2="21.2" stroke="var(--cromo-3)" stroke-width=".7" stroke-dasharray=".6 .3"/>
    ${enJuego ? `<circle cx="8" cy="5" r="1.4" fill="var(--ambar)"/><circle cx="8" cy="15" r="1.4" fill="var(--ambar)"/>
      <circle cx="36" cy="5" r="1.4" fill="var(--cromo-1)"/><circle cx="36" cy="15" r="1.4" fill="var(--cromo-1)"/>
      <circle cx="26" cy="8" r=".6" fill="var(--aviso-linea)"/>` : ''}</svg>`;
}

function htmlVivo() {
  const esHoy = C.fecha === C.hoy;
  return `<div class="canchas-vivo" style="--columnas:${Math.min(3, C.config.canchas.length)}">${C.config.canchas.map((c, i) => {
    const n = i + 1;
    if (!c.activa) {
      return `<div class="tarjeta-cancha"><div class="tc-cabeza"><h3>${esc(c.nombre)}</h3><span class="chip chip-fin">🔧 Fuera de servicio</span></div>${svgCancha(false)}</div>`;
    }
    const deEsta = C.reservas.filter((r) => r.cancha === n);
    const juega = deEsta.find((r) => r.estado === 'jugando');
    const sigue = deEsta.filter((r) => r.estado === 'reservada' && (!esHoy || r.inicio >= (juega?.inicio ?? C.minuto - 60)))
      .sort((a, b) => a.inicio - b.inicio)[0];
    const pend = deEsta.filter((r) => r.estado === 'terminada' && palasFuera(r));
    const objetivo = juega ?? sigue;

    let reloj;
    if (!juega) {
      reloj = `<div class="reloj"><div class="anillo"><span>—</span></div><div><div class="quien">Disponible</div>
        <div class="poco">${sigue ? `Libre hasta las ${textoHora(sigue.inicio)}` : 'Libre el resto del día'}</div></div></div>
        ${operar() && esHoy ? `<span class="btn btn-ambar ancho" role="button" data-jugar="${n}">▶ Jugar ahora</span>` : ''}`;
    } else {
      const rel = juega.reloj;
      if (rel.tipo === 'normal') {
        const p = Math.round(((juega.fin - rel.faltan - juega.inicio) / (juega.fin - juega.inicio)) * 100);
        reloj = `<div class="reloj"><div class="anillo" style="--p:${p}"><span>${rel.faltan}′</span></div><div><div class="quien">${esc(juega.nombre)}</div>
          <div class="poco">${textoHora(juega.inicio)}–${textoHora(juega.fin)} · faltan ${rel.faltan} min</div></div></div>`;
      } else {
        const sig = juega.siguienteAviso;
        const txt = rel.tipo === 'libre' ? 'Tiempo libre' : rel.tipo === 'detenido' ? `⏸ Se acabó hace ${rel.extra} min` : `⏱ Tiempo extra +${rel.extra} min`;
        reloj = `<div class="reloj"><div class="anillo anillo-extra" style="--p:${Math.round((juega.jugados / sig) * 100)}"><span>${juega.jugados}′</span></div>
          <div><div class="quien">${esc(juega.nombre)}</div><div class="poco"><span class="chip chip-extra">${txt}</span><br>
          Lleva ${textoDuracion(juega.jugados)} · próximo aviso a ${textoDuracion(sig)}</div></div></div>`;
      }
      reloj += `<div class="chips">${juega.palasFuera ? `<span class="chip chip-termino">🏓 ${nPalas(juega.palasFuera)}</span>` : ''}
        ${juega.cuenta ? `<span class="chip chip-res">🍺 ${formatear(juega.cuenta.total)}</span>` : ''}</div>`;
    }
    const estadoChip = !juega ? '<span class="chip chip-libre">Libre ahora</span>'
      : juega.reloj.tipo === 'normal' ? '<span class="chip chip-juego">● En juego</span>' : '<span class="chip chip-extra">● Sigue contando</span>';

    const { abre, cierra } = C.config;
    const pct = (m) => ((m - abre) / (cierra - abre)) * 100;
    const tira = deEsta.filter((r) => r.estado !== 'cancelada').map((r) =>
      `<i class="t-${CLASE[r.estado]}" style="left:${pct(r.inicio)}%;width:${pct(finDibujo(r)) - pct(r.inicio)}%"></i>`).join('');

    return `<button class="tarjeta-cancha${objetivo && objetivo.id === C.sel ? ' elegida' : ''}" ${objetivo ? `data-ver="${objetivo.id}"` : ''}>
      <div class="tc-cabeza"><h3>${esc(c.nombre)}</h3>${estadoChip}</div>
      ${svgCancha(!!juega)}${reloj}
      ${pend.map((r) => `<span class="chip chip-pala">⚠ ${esc(r.nombre)}: ${nPalas(palasFuera(r))} por devolver</span>`).join('')}
      <div class="poco">${juega && sigue ? `Sigue: <b>${esc(sigue.nombre)}</b> a las ${textoHora(sigue.inicio)}` : juega ? 'Nadie sigue después: puede seguir contando' : ''}</div>
      <div class="tira">${tira}${esHoy ? `<i class="t-ahora" style="left:${pct(C.minuto)}%"></i>` : ''}</div>
    </button>`;
  }).join('')}</div>`;
}

function htmlSemana() {
  const s = C.semana;
  if (!s) return '<p class="vacio">Cargando la semana…</p>';
  const total = (s.cierra - s.abre) * C.config.canchas.length * 7;
  const usado = s.dias.reduce((a, d) => a + d.porCancha.reduce((b, c) => b + c.minutos, 0), 0);
  const porDia = s.dias.map((d) => d.porCancha.reduce((b, c) => b + c.minutos, 0));
  const lleno = porDia.indexOf(Math.max(...porDia));
  const vacio = porDia.indexOf(Math.min(...porDia));
  const horas = Math.ceil((s.cierra - s.abre) / 60);

  return `<div class="resumen-semana">
      <div><b>${total ? Math.round((usado / total) * 100) : 0}%</b><small>de las horas ocupadas</small></div>
      <div><b>${textoDuracion(usado)}</b><small>usadas esta semana</small></div>
      <div><b>${DIAS[lleno]}</b><small>el día más lleno</small></div>
      <div><b>${DIAS[vacio]}</b><small>el más vacío: bueno para una promo</small></div>
    </div>
    <div class="semana-canchas" style="--dias:7">
      <div></div>${s.dias.map((d, k) => `<div class="sem-cabeza${d.fecha === C.hoy ? ' hoy' : ''}">${DIAS[k].slice(0, 3)} ${Number(d.fecha.slice(8))}</div>`).join('')}
      ${C.config.canchas.map((c, i) => `<div class="sem-fila">${esc(c.nombre)}</div>${s.dias.map((d) => {
        const x = d.porCancha[i];
        const p = Math.round((x.minutos / (s.cierra - s.abre)) * 100);
        return `<button class="sem-celda${d.fecha === C.hoy ? ' hoy' : ''}" data-fecha="${d.fecha}" data-ir-agenda="1">
          <span class="pct">${p}%</span><span class="hilera" style="--horas:${horas}">${x.horas.map((o) => `<i class="${o ? 'o' : ''}"></i>`).join('')}</span>
          <span class="poco">${x.reservas} ${x.reservas === 1 ? 'reserva' : 'reservas'}</span></button>`;
      }).join('')}`).join('')}
    </div><p class="poco">Cada rayita es una hora. Toca un día para ver su agenda.</p>`;
}

function htmlFicha() {
  const r = C.reservas.find((x) => x.id === C.sel);
  if (!r) return '<div class="ficha-sec"><p class="poco">Toca una reserva para ver su ficha.</p></div>';

  const pf = palasFuera(r), pl = pelotasFuera(r);
  const rel = r.reloj;
  const chip = r.estado === 'jugando'
    ? (rel.tipo === 'normal' ? '<span class="chip chip-juego">● En juego</span>' : '<span class="chip chip-extra">● Sigue contando</span>')
    : `<span class="chip chip-${CLASE[r.estado]}">${{ reservada: '● Reservada', terminada: '● Terminó, cuenta abierta', cobrada: '● Cobrada', no_llego: 'No llegó', cancelada: 'Cancelada' }[r.estado]}</span>`;

  const prestado = (r.palasPrestadas + r.palasRentadas + r.pelotasPrestadas)
    ? `${r.palasPrestadas ? `<div class="prest"><span>🏓 ${r.palasPrestadas} palas prestadas</span><span class="tag ${pf ? 'no' : 'si'}">${pf ? `faltan ${pf}` : 'devueltas'}</span></div>` : ''}
       ${r.palasRentadas ? `<div class="prest"><span>🏓 ${r.palasRentadas} palas rentadas</span><span class="tag no">se cobran</span></div>` : ''}
       ${r.pelotasPrestadas ? `<div class="prest"><span>● ${r.pelotasPrestadas} pelotas</span><span class="tag ${pl ? 'no' : 'si'}">${pl ? `faltan ${pl}` : 'devueltas'}</span></div>` : ''}`
    : '<p class="poco">Todavía no se presta nada.</p>';

  const k = r.cobro;
  let acciones = '';
  if (r.retaId) {
    acciones = `<button class="btn btn-ambar ancho doble" data-ir-reta="${r.retaId}">🏆 Ir a la reta</button>`;
  } else if (r.torneoId) {
    acciones = `<button class="btn btn-ambar ancho doble" data-ir-torneo="${r.torneoId}">🏅 Ir al torneo</button>`;
  } else if (!operar()) {
    acciones = '<div class="nota-mesero">Sólo caja puede reservar, empezar, mover y cobrar. Tú puedes anotar en su cuenta.</div>';
  } else if (r.estado === 'reservada') {
    acciones = `<button class="btn btn-ambar ancho doble" data-accion="empezar" data-id="${r.id}">▶ Empezar a jugar</button>
      <button class="btn" data-accion="mover" data-id="${r.id}">⇄ Otra cancha</button>
      <button class="btn" data-accion="reprogramar" data-id="${r.id}">🕑 Otro día u hora</button>
      <button class="btn" data-accion="whatsapp" data-id="${r.id}">💬 WhatsApp</button>
      <button class="btn" data-accion="no-llego" data-id="${r.id}">No llegó</button>
      <button class="btn" data-accion="cancelar" data-id="${r.id}">Cancelar</button>`;
  } else if (r.estado === 'jugando') {
    acciones = `<button class="btn btn-oscuro" data-accion="prestar" data-id="${r.id}">＋ Prestar</button>
      <button class="btn" data-accion="mover" data-id="${r.id}">⇄ Otra cancha</button>
      ${r.fin != null ? `<button class="btn" data-accion="alargar" data-id="${r.id}">＋ 30 min</button>` : ''}
      <button class="btn" data-accion="promo" data-id="${r.id}">🎁 Cortesía / promo</button>
      <button class="btn btn-ambar ancho doble" data-accion="terminar" data-id="${r.id}">Terminaron de jugar</button>`;
  } else if (r.estado === 'terminada') {
    acciones = `${pf + pl ? `<button class="btn btn-oscuro" data-accion="devolver" data-id="${r.id}">Recibir palas</button>` : ''}
      <button class="btn" data-accion="promo" data-id="${r.id}">🎁 Cortesía / promo</button>
      <button class="btn btn-verde ancho doble" data-cuenta="${r.cuentaId}">💵 Ir a cobrar ${r.cuenta ? formatear(r.cuenta.total) : ''}</button>`;
  } else if (pf + pl) {
    acciones = `<button class="btn btn-oscuro ancho doble" data-accion="devolver" data-id="${r.id}">Recibir palas</button>`;
  }

  return `<div class="ficha-cabeza">
      <span class="poco-claro">${esc(nombreCancha(r.cancha))} · ${DIAS[diaDeLaSemana(r.fecha)].toLowerCase()} ${Number(r.fecha.slice(8))}${r.tramos.length ? ` · empezó en ${esc(nombreCancha(r.tramos[0].cancha))}` : ''}</span>
      <h3>${esc(r.nombre)}</h3>
      <span>${chip} <span class="poco-claro">${r.fin != null ? `${textoHora(r.inicio)}–${textoHora(r.fin)}` : 'tiempo libre'}${r.telefono ? ` · ${esc(r.telefono)}` : ''}</span></span>
      ${r.estado === 'jugando' || r.estado === 'terminada' ? `<span class="poco-claro">Jugaron ${textoDuracion(r.jugados)}</span>` : ''}
    </div>
    ${r.torneoId ? `<div class="ficha-sec"><span class="ficha-t">Cuenta en RESTA</span>
      <p class="poco">Apartada para el torneo. No se cobra como renta: cada pareja paga su inscripción y su consumo en su propia cuenta («Torneo · …»).</p></div>` : `
    <div class="ficha-sec"><span class="ficha-t">Cuenta en RESTA</span>
      ${r.cuenta ? `<button class="vinculo" data-cuenta="${r.cuenta.id}"><span>⛓ ${esc(r.cuenta.nombre)}</span><span class="ir">Abrir cuenta →</span></button>`
        : '<div class="vinculo apagado">⛓ Se abre al empezar a jugar</div>'}</div>
    <div class="ficha-sec"><span class="ficha-t">Palas y pelotas</span>${prestado}</div>`}
    ${k ? `<div class="ficha-sec"><span class="ficha-t">La cancha</span>
      <div class="renglon-ficha"><span>🏓 ${esc(k.porQue)}</span><span class="dinero">${formatear(k.bruto)}</span></div>
      ${k.descuento ? `<div class="renglon-ficha"><span>🎁 ${esc(r.promo.nombre)} (${esc(r.promo.motivo)})</span><span class="dinero">− ${formatear(k.descuento)}</span></div>` : ''}
      ${r.cuenta ? `<div class="renglon-ficha total"><span>Toda la cuenta (cancha + bar)</span><span class="dinero">${formatear(r.cuenta.total)}</span></div>` : ''}
    </div>` : ''}
    <div class="ficha-acciones">${acciones}</div>`;
}

/* ── Configuración (sólo administrador) ────────────────────────────────── */

function htmlConfig() {
  if (!C.borrador) C.borrador = structuredClone(C.config);
  const b = C.borrador;
  const u = b.unidad;
  const hora = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const pesos = (c) => (c / 100).toFixed(2);
  // Listas y no «type=time»: con el reloj de 12 horas el navegador enseñaba
  // «03:00» para las 15:00, y «12:00» para la medianoche.
  const listaHoras = (campo, desde, hasta) => `<select class="campo corto" data-campo="${campo}">${
    Array.from({ length: (hasta - desde) / 30 + 1 }, (_, k) => desde + k * 30).map((m) =>
      `<option value="${m}" ${b[campo] === m ? 'selected' : ''}>${m === 1440 ? '24:00' : m > 1440 ? `${hora(m - 1440)} de la madrugada` : hora(m)}</option>`).join('')}</select>`;
  // El mismo aviso con que la laptop rechazaría el horario, dicho aquí antes
  // de tocar «Guardar»: un horario de más de 24 horas se encima consigo mismo.
  const problemaHorario = problemaDeHorario(b);
  const seg = (campo, opciones, txt) => `<span class="seg">${opciones.map((o) =>
    `<button type="button" class="${b[campo] === o ? 'on' : ''}" data-seg="${campo}" data-valor="${o}">${txt(o)}</button>`).join('')}</span>`;

  return `<div class="retas-arriba"><button class="btn" data-vista="retas" data-accion-volver>← Volver a Retas</button>
      <span class="poco">Estos precios son los de la renta de las canchas: los usan las reservas, las retas que reparten la renta y la cuenta de los torneos.</span></div>
    <div class="config-canchas">
    <div class="caja-config"><h3>1 · Cómo se cobra el tiempo</h3>
      ${[['mixto', 'Lo reservado como mínimo, y si se pasan, lo extra', 'Recomendado. Si reservó 1 h y jugó 1 h 40, paga 2 h. Si se fue a los 40 min, paga su hora.'],
         ['reserva', 'Sólo lo reservado', 'Se cobra el bloque apartado. El tiempo extra se agrega a mano con ＋30 min.'],
         ['jugado', 'Sólo lo jugado (reloj)', 'Lo que marcó el reloj, sin importar lo reservado.']].map(([k, t, s]) =>
        `<label class="modo"><input type="radio" name="modo-cobro" data-campo="modo" value="${k}" ${b.modo === k ? 'checked' : ''}><span><b>${t}</b><small>${s}</small></span></label>`).join('')}
      <div class="fila-config"><span>Se cobra por</span>${seg('unidad', [60, 30], (o) => (o === 60 ? 'Hora' : 'Media hora'))}</div>
      <div class="fila-config"><span>Minutos de gracia</span>${seg('gracia', [0, 5, 10, 15], (o) => `${o}`)}</div>
      <p class="poco">Con ${b.gracia} min de gracia, quien se pasa ${Math.max(0, b.gracia - 2)} minutos no paga otra ${u === 60 ? 'hora' : 'media hora'}.</p>
    </div>
    <div class="caja-config"><h3>3 · Avisos del reloj y horario</h3>
      <div class="fila-config"><span>Primer aviso al cumplir</span>${seg('primerAviso', [30, 60, 90], textoDuracion)}</div>
      <div class="fila-config"><span>Después, cada</span>${seg('cadaAviso', [15, 30, 60], textoDuracion)}</div>
      <label class="interruptor-config"><span>Si se acaba su tiempo y nadie sigue, la cancha sigue contando
        <small>Apagado: el reloj se detiene en su hora y caja decide.</small></span>
        <input type="checkbox" data-campo="seguirContando" ${b.seguirContando ? 'checked' : ''}></label>
      <div class="fila-config"><span>Abren</span>${listaHoras('abre', 0, 1380)}<span>Cierran</span>${listaHoras('cierra', 60, 1800)}</div>
      ${problemaHorario ? `<div class="caja-aviso">⚠️ ${esc(problemaHorario)}</div>` : ''}
      <p class="poco">Si cierran después de la medianoche, lo que se juegue de madrugada cuenta como parte de la noche anterior (su agenda, su tarifa de tarde y su día de la semana).</p>
      <div class="fila-config"><span>La tarifa de tarde empieza a las</span>${listaHoras('cambioTarde', 0, 1440)}</div>
    </div>
    <div class="caja-config ancha"><h3>2 · Precios por día y horario · precio de la ${u === 60 ? 'HORA' : 'MEDIA HORA'}</h3>
      <p class="poco">Mañana: hasta las ${hora(b.cambioTarde)} · Tarde: desde las ${hora(b.cambioTarde)}. Si un juego cruza esa hora, cada parte se cobra a su precio. Las tablas de hora y media hora se guardan aparte.</p>
      <div class="tabla-desliza"><table class="tarifas"><thead><tr><th>Día</th><th>☀️ Mañana</th><th>🌙 Tarde</th></tr></thead><tbody>
        ${DIAS.map((d, k) => `<tr><td>${d}</td>${[0, 1].map((f) =>
          `<td><label class="precio">$<input inputmode="decimal" data-tarifa="${k},${f}" value="${pesos(b.tarifas[u][k][f])}"></label></td>`).join('')}</tr>`).join('')}
      </tbody></table></div>
      <button class="btn btn-chico" data-copiar-lunes>Copiar el lunes a martes, miércoles y jueves</button>
    </div>
    <div class="caja-config"><h3>4 · Palas y pelotas del bar</h3>
      <div class="fila-config"><span>Palas en total</span><input class="campo corto" type="number" min="0" data-campo="palas" value="${b.palas}"></div>
      <div class="fila-config"><span>Palas dañadas</span><input class="campo corto" type="number" min="0" data-campo="palasDanadas" value="${b.palasDanadas}"></div>
      <div class="fila-config"><span>Pelotas</span><input class="campo corto" type="number" min="0" data-campo="pelotas" value="${b.pelotas}"></div>
      <label class="interruptor-config"><span>Cobrar renta de palas<small>Apagado: se prestan gratis, pero se lleva la cuenta igual.</small></span>
        <input type="checkbox" data-campo="rentaPalas" ${b.rentaPalas ? 'checked' : ''}></label>
      <div class="fila-config"><span>Renta por pala</span><label class="precio">$<input inputmode="decimal" data-dinero="precioPala" value="${pesos(b.precioPala)}"></label></div>
      <div class="fila-config"><span>Si no devuelven una pala</span><label class="precio">$<input inputmode="decimal" data-dinero="reposicionPala" value="${pesos(b.reposicionPala)}"></label></div>
    </div>
    <div class="caja-config"><h3>5 · Cortesías y promociones</h3>
      <p class="poco">Sólo caja las aplica, siempre con motivo, y salen en el corte. Sólo afectan la cancha, no lo del bar.</p>
      ${b.promos.map((p, k) => `<div class="promo"><span>🎁 ${esc(p.nombre)}</span><b>${p.pct === 100 ? 'Gratis' : `−${p.pct}%`}</b>
        <button class="quitar" data-quitar-promo="${k}" aria-label="Quitar ${esc(p.nombre)}">✕</button></div>`).join('')}
      <div class="fila-config"><input class="campo" id="promo-nombre" placeholder="Nombre (ej. Cumpleañero)"><input class="campo corto" id="promo-pct" type="number" min="1" max="100" placeholder="%">
        <button class="btn btn-chico" data-agregar-promo>＋</button></div>
    </div>
    <div class="caja-config"><h3>6 · Las canchas</h3>
      ${b.canchas.map((c, k) => `<div class="fila-config"><input class="campo" data-nombre-cancha="${k}" value="${esc(c.nombre)}">
        <label class="interruptor-config chico">En servicio <input type="checkbox" data-activa-cancha="${k}" ${c.activa ? 'checked' : ''}></label></div>`).join('')}
      <p class="poco">Apaga una cancha si está en reparación o mojada: deja de ofrecerse para reservar y para mover gente.</p>
    </div>
    <div class="caja-config ancha"><h3>7 · Bebida de cortesía de las retas</h3>
      <p class="poco">Marca las que se pueden regalar al llegar a una reta que «incluye bebida». Sin marcar ninguna, se ofrece cualquier bebida que cueste hasta lo que vale la reta.</p>
      <div class="chips-bebidas">${estado.menu.productos.filter((p) => ['Bebidas', 'Refrescos'].includes(p.familia) || b.bebidasReta.includes(p.id)).map((p) =>
        `<label class="check-cancha"><input type="checkbox" data-bebida-reta="${p.id}" ${b.bebidasReta.includes(p.id) ? 'checked' : ''}> ${esc(p.icono ?? '')} ${esc(p.nombre)} <small>${formatear(p.precio)}</small></label>`).join('')}</div>
      <p class="poco">${b.bebidasReta.length ? `${b.bebidasReta.length} escogidas.` : 'Ninguna escogida: entran todas las que no pasen del precio de la reta.'}</p>
    </div>
    <div class="barra-guardar"><button class="btn" data-deshacer-config>Deshacer cambios</button>
      <button class="btn btn-ambar" data-guardar-config ${problemaHorario ? 'disabled' : ''}>${problemaHorario ? 'Revisa el horario (en 3)' : 'Guardar'}</button></div>
  </div>`;
}

function alCambiarConfig(e) {
  if (C.vista !== 'config' || !C.borrador) return;
  const t = e.target, d = t.dataset, b = C.borrador;
  if (d.campo === 'modo') b.modo = t.value;
  else if (['seguirContando', 'rentaPalas'].includes(d.campo)) b[d.campo] = t.checked;
  else if (['abre', 'cierra', 'cambioTarde'].includes(d.campo)) b[d.campo] = Number(t.value);
  else if (['palas', 'palasDanadas', 'pelotas'].includes(d.campo)) b[d.campo] = Math.max(0, Math.trunc(Number(t.value) || 0));
  else if (d.tarifa) {
    const [k, f] = d.tarifa.split(',').map(Number);
    const c = aCentavos(t.value);
    if (c == null) { avisar('Ese precio no se entiende. Escribe sólo números, por ejemplo 280.', true); return; }
    b.tarifas[b.unidad][k][f] = c;
  } else if (d.dinero) {
    const c = aCentavos(t.value);
    if (c == null) { avisar('Ese precio no se entiende.', true); return; }
    b[d.dinero] = c;
  } else if (d.nombreCancha != null) b.canchas[Number(d.nombreCancha)].nombre = t.value.trim();
  else if (d.activaCancha != null) b.canchas[Number(d.activaCancha)].activa = t.checked;
  else if (d.bebidaReta) {
    const id = Number(d.bebidaReta);
    b.bebidasReta = t.checked ? [...new Set([...(b.bebidasReta ?? []), id])] : (b.bebidasReta ?? []).filter((x) => x !== id);
  }
  else return;
  pintarCanchas();
}

async function guardarConfig() {
  try {
    const r = await api.guardarConfigCanchas(C.borrador);
    C.config = r.config;
    C.borrador = null;
    avisar('Listo: las canchas ya cobran con lo nuevo.');
    // Cambiar la hora de cierre puede cambiar qué día es «hoy» (de madrugada).
    await cargarCanchas(fechaASeguir());
  } catch (e) { avisar(e.message, true); }
}

/* ── Toques ────────────────────────────────────────────────────────────── */

async function alTocar(e) {
  // Lo de adentro de 🏆 Retas lo atiende retas.js.
  if (e.target.closest('#retas-zona') || e.target.closest('#torneos-zona') || e.target.closest('#ranking-zona')) return;
  const g = (s) => e.target.closest(s);
  let b;
  if ((b = g('[data-ir-reta]'))) { C.vista = 'retas'; pintarCanchas(); return abrirReta(Number(b.dataset.irReta)); }
  if ((b = g('[data-ir-torneo]'))) { C.vista = 'torneos'; pintarCanchas(); return abrirTorneo(Number(b.dataset.irTorneo)); }
  if (g('#boton-nueva-reserva')) return nuevaReserva({ cancha: 1, inicio: siguienteMediaHora() });
  if ((b = g('[data-vista]'))) {
    C.vista = b.dataset.vista;
    if (C.vista === 'semana') { pintarCanchas(); await cargarSemana(); }
    if (C.vista !== 'config') C.borrador = null;
    return pintarCanchas();
  }
  if ((b = g('[data-fecha]'))) {
    if (b.dataset.irAgenda) C.vista = 'agenda';
    return cargarCanchas(b.dataset.fecha);
  }
  if ((b = g('[data-enterado]'))) { C.vistos.add(b.dataset.enterado); return pintarCanchas(); }
  if ((b = g('[data-accion]'))) return accion(b.dataset.accion, Number(b.dataset.id));
  if ((b = g('[data-cuenta]'))) return abrirCuenta(Number(b.dataset.cuenta));
  if ((b = g('[data-jugar]'))) return jugarAhora(Number(b.dataset.jugar));
  if ((b = g('[data-nueva]'))) { const [c, t] = b.dataset.nueva.split(',').map(Number); return nuevaReserva({ cancha: c, inicio: t }); }
  if ((b = g('[data-ver]'))) { C.sel = Number(b.dataset.ver); return pintarCanchas(); }
  // Configuración
  if ((b = g('[data-seg]'))) { C.borrador[b.dataset.seg] = Number(b.dataset.valor); return pintarCanchas(); }
  if (g('[data-copiar-lunes]')) {
    const t = C.borrador.tarifas[C.borrador.unidad];
    for (let k = 1; k < 4; k++) t[k] = [...t[0]];
    avisar('Copiado el lunes a martes, miércoles y jueves. Falta guardar.');
    return pintarCanchas();
  }
  if ((b = g('[data-quitar-promo]'))) { C.borrador.promos.splice(Number(b.dataset.quitarPromo), 1); return pintarCanchas(); }
  if (g('[data-agregar-promo]')) {
    const nombre = $('promo-nombre').value.trim(), pct = Math.trunc(Number($('promo-pct').value));
    if (!nombre || !(pct >= 1 && pct <= 100)) return avisar('Escribe el nombre y un porcentaje de 1 a 100.', true);
    C.borrador.promos.push({ nombre, pct });
    return pintarCanchas();
  }
  if (g('[data-deshacer-config]')) { C.borrador = null; return pintarCanchas(); }
  if (g('[data-guardar-config]')) return guardarConfig();
}

function siguienteMediaHora() {
  const m = C.fecha === C.hoy ? Math.ceil(C.minuto / 30) * 30 : C.config.abre;
  return Math.max(C.config.abre, Math.min(m, C.config.cierra - 30));
}

async function abrirCuenta(cuentaId) {
  if (!cuentaId) return;
  try {
    const { cuenta } = await api.cuenta(cuentaId);
    alAbrirCuenta?.(cuenta);
  } catch (e) { avisar(e.message, true); }
}

/**
 * Manda una acción al servidor y repinta con lo que conteste. Se va al día de
 * la reserva, salvo con `enEsteDia`: recibir las palas que alguien se llevó
 * ayer no tiene por qué sacar de la agenda de hoy a quien las recibe.
 */
async function mandar(ruta, cuerpo, okTexto, { enEsteDia = false } = {}) {
  try {
    const r = await api.enviar(ruta, cuerpo);
    if (r.reserva && !enEsteDia) C.sel = r.reserva.id;
    if (okTexto) avisar(typeof okTexto === 'function' ? okTexto(r.reserva) : okTexto);
    await cargarCanchas(enEsteDia ? fechaASeguir() : r.reserva?.fecha ?? C.fecha);
    return r.reserva ?? true;
  } catch (e) {
    avisar(e.message, true);
    return null;
  }
}

async function accion(cual, id) {
  // Las palas que faltan de otro día no están en las reservas a la vista.
  const r = C.reservas.find((x) => x.id === id) ?? C.fuera.quienes.find((x) => x.id === id);
  if (!r) return;
  if (cual === 'empezar') return prestarVentana(r, true);
  if (cual === 'prestar') return prestarVentana(r, false);
  if (cual === 'devolver') return devolverVentana(r);
  if (cual === 'terminar') return terminarVentana(r);
  if (cual === 'mover') return moverVentana(r);
  if (cual === 'reprogramar') return reprogramarVentana(r);
  if (cual === 'promo') return promoVentana(r);
  if (cual === 'whatsapp') return whatsappVentana(r.id);
  if (cual === 'alargar') return mandar(`/api/canchas/${id}/alargar`, { minutos: 30 }, (x) => `${x.nombre}: media hora más, hasta las ${textoHora(x.fin)}`);
  if (cual === 'no-llego') {
    if (await confirmar('No llegó', `¿Marcar que ${esc(r.nombre)} no llegó? La cancha queda libre y se anota para la próxima.`, 'Sí, no llegó')) {
      return mandar(`/api/canchas/${id}/no-llego`, {}, 'Cancha liberada');
    }
    return;
  }
  if (cual === 'cancelar') {
    // Si es de una serie semanal: ¿sólo ésta, o ésta y todas las que siguen?
    let serie = false;
    if (r.serieSiguen) {
      const cual = await ventana({
        titulo: 'Esta reserva se repite cada semana',
        cuerpo: `<p class="texto-ventana">${esc(r.nombre)} tiene ésta y <b>${r.serieSiguen} ${r.serieSiguen === 1 ? 'semana más' : 'semanas más'}</b> apartadas. ¿Qué se cancela?</p>`,
        botones: [{ texto: 'Nada', valor: null }, { texto: 'Sólo este día', valor: 'una' }, { texto: 'Ésta y las que siguen', valor: 'todas', clase: 'btn-ambar' }],
      });
      if (!cual) return;
      serie = cual === 'todas';
    }
    const motivo = await pedirTexto('Cancelar la reserva', '¿Por qué se cancela?', { sugerencias: ['Llamó para cancelar', 'Lluvia', 'Se cambió de día', 'Se acabó la clase'] });
    if (motivo) return mandar(`/api/canchas/${id}/cancelar`, { motivo, serie }, (x) => (x.canceladasDeLaSerie ? `Canceladas ésta y ${x.canceladasDeLaSerie} más` : 'Reserva cancelada'));
  }
}

/* ── Ventanitas ────────────────────────────────────────────────────────── */

function contador(etiqueta, clave, valor) {
  return `<div class="contador"><span>${etiqueta}</span><span class="cuantos">
    <button type="button" class="paso paso-menos" data-q="${clave},-1">−</button><b data-v="${clave}">${valor}</b>
    <button type="button" class="paso paso-mas" data-q="${clave},1">＋</button></span></div>`;
}

/** Los − / ＋ de una ventanita: cambian el número sin volver a pintar todo. */
function conContadores(fondo, valores, topes = {}, alCambiar = null) {
  fondo.addEventListener('click', (e) => {
    const q = e.target.closest('[data-q]');
    if (!q) return;
    const [k, d] = q.dataset.q.split(',');
    const tope = topes[k] ?? Infinity;
    valores[k] = Math.min(tope, Math.max(0, valores[k] + Number(d)));
    fondo.querySelector(`[data-v="${k}"]`).textContent = valores[k];
    alCambiar?.();
  });
}

function palasEnElBar() {
  // Las de todos los días: el servidor tampoco deja prestar las que no regresaron ayer.
  return Math.max(0, C.config.palas - C.config.palasDanadas - C.fuera.palas);
}

async function prestarVentana(r, primero) {
  const v = { palas: primero ? Math.min(4, palasEnElBar()) : 0, rentadas: 0, pelotas: primero ? 4 : 0 };
  const ok = await ventana({
    titulo: primero ? `▶ Empieza ${r.nombre}` : `＋ Prestar a ${r.nombre}`,
    cuerpo: `${primero ? `<p class="nota-verde">⛓ Se abre la cuenta «${esc(nombreCancha(r.cancha))} · ${esc(r.nombre)}» en Mesas con la cancha cargada. El reloj empieza ahora.</p>` : ''}
      ${contador('🏓 Palas prestadas', 'palas', v.palas)}
      ${C.config.rentaPalas ? contador(`🏓 Palas rentadas (${formatear(C.config.precioPala)} c/u)`, 'rentadas', 0) : ''}
      ${contador('● Pelotas prestadas', 'pelotas', v.pelotas)}
      <p class="poco">Quedan ${palasEnElBar()} palas buenas en el bar.</p>`,
    botones: [{ texto: 'Cancelar', valor: null }, { texto: primero ? '▶ Empezar' : 'Prestar', clase: 'btn-ambar', valor: true }],
    alAbrir: (fondo) => conContadores(fondo, v),
  });
  if (!ok) return;
  const ruta = `/api/canchas/${r.id}/${primero ? 'empezar' : 'prestar'}`;
  return mandar(ruta, v, primero ? `▶ Empezó ${r.nombre}: cuenta abierta y reloj corriendo` : 'Préstamo anotado');
}

async function jugarAhora(cancha) {
  const v = { palas: Math.min(4, palasEnElBar()), rentadas: 0, pelotas: 4 };
  let duracion = null;
  const sigue = C.reservas.filter((r) => r.cancha === cancha && r.estado === 'reservada' && r.inicio >= C.minuto)
    .sort((a, b) => a.inicio - b.inicio)[0];
  const opciones = C.config.unidad === 30 ? [null, 30, 60, 90, 120] : [null, 60, 120, 180];
  const datos = await ventana({
    titulo: `▶ Jugar ahora en ${nombreCancha(cancha)}`,
    cuerpo: `<label class="etiqueta-campo">¿A nombre de quién?</label><input class="campo" id="ja-nombre" autocomplete="off">
      <label class="etiqueta-campo">Teléfono (opcional)</label><input class="campo" id="ja-tel" inputmode="tel" autocomplete="off">
      <div class="cliente-frecuente" id="ja-cliente" hidden></div>
      <div class="opciones-duracion">${opciones.map((m) => `<button type="button" class="opcion${m === null ? ' on' : ''}" data-dur="${m ?? ''}">${m === null ? '⏱ Tiempo libre' : textoDuracion(m)}</button>`).join('')}</div>
      <p class="poco">${sigue ? `⚠ ${esc(sigue.nombre)} tiene esta cancha a las ${textoHora(sigue.inicio)}.` : 'Nadie más la tiene hoy.'}</p>
      ${contador('🏓 Palas prestadas', 'palas', v.palas)}
      ${C.config.rentaPalas ? contador(`🏓 Palas rentadas (${formatear(C.config.precioPala)} c/u)`, 'rentadas', 0) : ''}
      ${contador('● Pelotas prestadas', 'pelotas', v.pelotas)}
      <div class="error-campo" id="ja-error" hidden></div>`,
    botones: [{ texto: 'Cancelar', valor: null }, {
      texto: '▶ Empezar', clase: 'btn-ambar',
      valor: (fondo) => {
        const nombre = fondo.querySelector('#ja-nombre').value.trim();
        if (!nombre) { const x = fondo.querySelector('#ja-error'); x.textContent = 'Falta el nombre.'; x.hidden = false; return undefined; }
        return { nombre, telefono: fondo.querySelector('#ja-tel').value.trim() };
      },
    }],
    alAbrir: (fondo) => {
      conContadores(fondo, v);
      fondo.querySelector('#ja-nombre').focus();
      fondo.querySelectorAll('[data-dur]').forEach((b) => b.addEventListener('click', () => {
        duracion = b.dataset.dur ? Number(b.dataset.dur) : null;
        fondo.querySelectorAll('[data-dur]').forEach((x) => x.classList.toggle('on', x === b));
      }));
      buscarClienteAlTeclear(fondo, '#ja-tel', '#ja-nombre', '#ja-cliente');
    },
  });
  if (!datos) return;
  return mandar('/api/canchas/jugar-ahora', { cancha, ...datos, duracion, ...v }, (x) => `▶ Empezó ${x.nombre} en ${nombreCancha(x.cancha)}`);
}

/** Al teclear el teléfono: si ya ha venido, sale quién es y cuántas veces. */
function buscarClienteAlTeclear(fondo, selTel, selNombre, selCaja) {
  let espera = null;
  const tel = fondo.querySelector(selTel);
  tel.addEventListener('input', () => {
    clearTimeout(espera);
    espera = setTimeout(async () => {
      const caja = fondo.querySelector(selCaja);
      const digitos = tel.value.replace(/\D/g, '');
      if (digitos.length < 7) { caja.hidden = true; return; }
      try {
        const { cliente } = await api.obtener(`/api/canchas/cliente?telefono=${encodeURIComponent(tel.value)}`);
        if (!cliente) { caja.hidden = true; return; }
        const nombre = fondo.querySelector(selNombre);
        if (!nombre.value.trim()) nombre.value = cliente.nombre;
        caja.innerHTML = `⭐ <b>${esc(cliente.nombre)}</b> · ha venido ${cliente.veces} ${cliente.veces === 1 ? 'vez' : 'veces'}${cliente.noLlego ? ` · <span class="falto">faltó ${cliente.noLlego}</span>` : ''}`;
        caja.hidden = false;
      } catch { /* sin conexión: no pasa nada, se escribe a mano */ }
    }, 400);
  });
}

async function nuevaReserva({ cancha, inicio }) {
  const cfg = C.config;
  const paso = cfg.unidad;
  const horas = [];
  for (let t = cfg.abre; t < cfg.cierra; t += 30) horas.push(t);
  const duraciones = paso === 30 ? [30, 60, 90, 120] : [60, 120, 180];
  let dur = paso === 30 ? 60 : 60;
  let canchaElegida = cancha;

  const datos = await ventana({
    titulo: 'Nueva reserva',
    cuerpo: `<label class="etiqueta-campo">Teléfono</label><input class="campo" id="nr-tel" inputmode="tel" autocomplete="off">
      <div class="cliente-frecuente" id="nr-cliente" hidden></div>
      <label class="etiqueta-campo">Nombre</label><input class="campo" id="nr-nombre" autocomplete="off">
      <label class="etiqueta-campo">Día</label><input class="campo" id="nr-fecha" type="date" value="${C.fecha ?? C.hoy}">
      <label class="etiqueta-campo">Cancha</label>
      <div class="opciones-duracion">${cfg.canchas.map((c, i) => `<button type="button" class="opcion${i + 1 === cancha ? ' on' : ''}" data-cancha="${i + 1}" ${c.activa ? '' : 'disabled'}>${esc(c.nombre)}</button>`).join('')}</div>
      <label class="etiqueta-campo">Hora de entrada</label>
      <select class="campo" id="nr-hora">${horas.map((t) => `<option value="${t}" ${t === inicio ? 'selected' : ''}>${textoHora(t)}</option>`).join('')}</select>
      <label class="etiqueta-campo">Cuánto tiempo</label>
      <div class="opciones-duracion">${duraciones.map((m) => `<button type="button" class="opcion${m === dur ? ' on' : ''}" data-dur="${m}">${textoDuracion(m)}</button>`).join('')}</div>
      <label class="etiqueta-campo">Repetir cada semana</label>
      <select class="campo" id="nr-semanas"><option value="0">No, sólo este día</option>
        ${[4, 8, 12, 26].map((n) => `<option value="${n}">Sí, ${n} semanas (mismo día y hora)</option>`).join('')}</select>
      <p class="poco">Para clases y grupos fijos. Si alguna semana ya está ocupada, ésa no se aparta y te digo cuál.</p>
      <div class="error-campo" id="nr-error" hidden></div>`,
    botones: [{ texto: 'Cancelar', valor: null }, {
      texto: 'Guardar reserva', clase: 'btn-ambar',
      valor: (fondo) => {
        const nombre = fondo.querySelector('#nr-nombre').value.trim();
        if (!nombre) { const x = fondo.querySelector('#nr-error'); x.textContent = 'Falta el nombre.'; x.hidden = false; return undefined; }
        const ini = Number(fondo.querySelector('#nr-hora').value);
        return {
          fecha: fondo.querySelector('#nr-fecha').value, cancha: canchaElegida, inicio: ini, fin: ini + dur, nombre,
          telefono: fondo.querySelector('#nr-tel').value.trim(),
          semanal: Number(fondo.querySelector('#nr-semanas').value) > 0, semanas: Number(fondo.querySelector('#nr-semanas').value) || null,
        };
      },
    }],
    alAbrir: (fondo) => {
      fondo.querySelector('#nr-tel').focus();
      fondo.querySelectorAll('[data-dur]').forEach((b) => b.addEventListener('click', () => {
        dur = Number(b.dataset.dur);
        fondo.querySelectorAll('[data-dur]').forEach((x) => x.classList.toggle('on', x === b));
      }));
      fondo.querySelectorAll('[data-cancha]').forEach((b) => b.addEventListener('click', () => {
        canchaElegida = Number(b.dataset.cancha);
        fondo.querySelectorAll('[data-cancha]').forEach((x) => x.classList.toggle('on', x === b));
      }));
      buscarClienteAlTeclear(fondo, '#nr-tel', '#nr-nombre', '#nr-cliente');
    },
  });
  if (!datos) return;
  const dm = (f) => f.split('-').reverse().slice(0, 2).join('/');
  const r = await mandar('/api/canchas', datos, (x) => `Reservada ${nombreCancha(x.cancha)} de ${textoHora(x.inicio)} a ${textoHora(x.fin)}${
    x.serie ? ` · ${x.serie.creadas.length} semanas apartadas${x.serie.saltadas.length ? `. OJO: ya estaba ocupada y NO se apartó el ${x.serie.saltadas.map((y) => dm(y.fecha)).join(', ')}` : ''}` : ''}`);
  if (r && r.id && datos.telefono) whatsappVentana(r.id);
}

async function whatsappVentana(id) {
  try {
    const { texto } = await api.obtener(`/api/canchas/${id}/whatsapp`);
    await ventana({
      titulo: '💬 Confirmación para WhatsApp',
      cuerpo: `<p class="poco">Cópialo y pégalo en el chat del cliente.</p><textarea class="campo texto-whatsapp" id="wa-texto" rows="8" readonly>${esc(texto)}</textarea>`,
      botones: [{ texto: 'Cerrar', valor: null }, {
        texto: '📋 Copiar', clase: 'btn-ambar',
        valor: (fondo) => {
          const t = fondo.querySelector('#wa-texto');
          navigator.clipboard?.writeText(t.value).then(() => avisar('Copiado. Ahora pégalo en WhatsApp.'))
            .catch(() => { t.select(); avisar('Selecciónalo y cópialo con el dedo.'); });
          return true;
        },
      }],
    });
  } catch (e) { avisar(e.message, true); }
}

async function devolverVentana(r, despues = null) {
  const maxP = palasFuera(r), maxB = pelotasFuera(r);
  if (!maxP && !maxB) { despues?.(); return; }
  const v = { palas: maxP, pelotas: maxB };
  const ok = await ventana({
    titulo: `Recibir palas de ${r.nombre}`,
    cuerpo: `<p class="poco">Tienen ${nPalas(maxP)} y ${nPelotas(maxB)} del bar.</p>
      ${contador('🏓 Palas que entregan', 'palas', v.palas)}${contador('● Pelotas que entregan', 'pelotas', v.pelotas)}
      <p class="nota-roja" id="dv-falta" hidden></p>`,
    botones: [{ texto: 'Después', valor: false }, { texto: 'Recibir', clase: 'btn-ambar', valor: true }],
    alAbrir: (fondo) => conContadores(fondo, v, { palas: maxP, pelotas: maxB }, () => {
      const f = fondo.querySelector('#dv-falta');
      const faltan = maxP - v.palas + maxB - v.pelotas;
      f.hidden = !faltan;
      f.textContent = `⚠ Faltan ${maxP - v.palas} palas y ${maxB - v.pelotas} pelotas. Siguen anotadas en su cuenta. Si se van sin ellas, se puede cobrar ${formatear(C.config.reposicionPala)} por pala.`;
    }),
  });
  if (ok) {
    await mandar(`/api/canchas/${r.id}/devolver`, v, (x) => (x.palasFuera ? `Siguen fuera ${nPalas(x.palasFuera)}` : '✓ Palas y pelotas en casa'),
      { enEsteDia: r.fecha !== C.fecha });
  }
  despues?.();
}

async function terminarVentana(r) {
  const que = await ventana({
    titulo: `${r.nombre} terminó de jugar`,
    cuerpo: `<p class="poco">Llevan ${textoDuracion(r.jugados)}. ${esc(nombreCancha(r.cancha))} queda libre.</p>
      <button type="button" class="opcion-grande" data-elige="quedan"><span class="grande">🍻</span><span><b>Se quedan a consumir</b><small>La cuenta sigue abierta en Mesas. Recibe las palas ahora.</small></span></button>
      <button type="button" class="opcion-grande" data-elige="van"><span class="grande">🚶</span><span><b>Ya se van</b><small>Recibir palas y pasar a cobrar todo junto.</small></span></button>`,
    botones: [{ texto: 'Siguen jugando', valor: null }],
    alAbrir: (fondo, terminar) => fondo.querySelectorAll('[data-elige]').forEach((b) =>
      b.addEventListener('click', () => terminar(b.dataset.elige))),
  });
  if (!que) return;
  const hecho = await mandar(`/api/canchas/${r.id}/terminar`, {}, (x) => `${x.nombre}: ${textoDuracion(x.jugados)} · ${nombreCancha(x.cancha)} libre`);
  if (!hecho) return;
  await devolverVentana(hecho, () => { if (que === 'van') abrirCuenta(hecho.cuentaId); });
}

async function moverVentana(r) {
  const desde = r.estado === 'reservada' ? r.inicio : C.minuto;
  const hasta = Math.max(r.fin ?? 0, desde + 30);
  const opciones = C.config.canchas.map((c, i) => {
    const n = i + 1;
    if (n === r.cancha) return '';
    let libre = c.activa, txt;
    if (!c.activa) txt = '🔧 Fuera de servicio';
    else {
      const juega = C.reservas.find((x) => x.cancha === n && x.estado === 'jugando');
      const choca = C.reservas.find((x) => x.cancha === n && x.estado === 'reservada' && x.id !== r.id && x.inicio < hasta && (x.fin ?? x.inicio + 60) > desde);
      const sigue = C.reservas.filter((x) => x.cancha === n && x.estado === 'reservada' && x.inicio >= desde).sort((a, b) => a.inicio - b.inicio)[0];
      if (juega && r.estado === 'jugando') { libre = false; txt = `Ocupada por ${juega.nombre}`; }
      else if (choca) { libre = false; txt = `Choca con ${choca.nombre} (${textoHora(choca.inicio)})`; }
      else txt = sigue ? `Libre hasta las ${textoHora(sigue.inicio)}` : 'Libre el resto del día';
    }
    return `<button type="button" class="opcion-cancha" data-a="${n}" ${libre ? '' : 'disabled'}><span><b>${esc(c.nombre)}</b><small>${esc(txt)}</small></span><span>${libre ? 'Pasar aquí →' : ''}</span></button>`;
  }).join('');
  const a = await ventana({
    titulo: `⇄ Pasar a ${r.nombre} a otra cancha`,
    cuerpo: `${opciones}<p class="poco">${r.estado === 'jugando' ? 'El reloj NO se reinicia: sigue contando todo lo jugado, en la misma cuenta.' : 'Se mueve su reserva a la otra cancha, misma hora.'}</p>`,
    botones: [{ texto: 'Cancelar', valor: null }],
    alAbrir: (fondo, terminar) => fondo.querySelectorAll('[data-a]:not([disabled])').forEach((b) =>
      b.addEventListener('click', () => terminar(Number(b.dataset.a)))),
  });
  if (a) return mandar(`/api/canchas/${r.id}/mover`, { cancha: a }, (x) => `${x.nombre} pasó a ${nombreCancha(x.cancha)}`);
}

/** Cambiar de día o de hora una reserva que todavía no empieza. */
async function reprogramarVentana(r) {
  const cfg = C.config;
  const horas = [];
  for (let t = cfg.abre; t < cfg.cierra; t += 30) horas.push(t);
  const datos = await ventana({
    titulo: `🕑 Cambiar la reserva de ${r.nombre}`,
    cuerpo: `<p class="poco">Hoy está el ${esc(r.fecha.split('-').reverse().join('/'))} a las ${textoHora(r.inicio)} en ${esc(nombreCancha(r.cancha))}${r.fin != null ? `, ${textoDuracion(r.fin - r.inicio)}` : ', tiempo libre'}. Dura lo mismo; sólo cambia cuándo.</p>
      <label class="etiqueta-campo">Día</label><input class="campo" id="rp-fecha" type="date" min="${C.hoy}" value="${r.fecha}">
      <label class="etiqueta-campo">Hora de entrada</label>
      <select class="campo" id="rp-hora">${horas.map((t) => `<option value="${t}" ${t === r.inicio ? 'selected' : ''}>${textoHora(t)}</option>`).join('')}</select>
      <label class="etiqueta-campo">Cancha</label>
      <select class="campo" id="rp-cancha">${cfg.canchas.map((c, i) => `<option value="${i + 1}" ${i + 1 === r.cancha ? 'selected' : ''} ${c.activa ? '' : 'disabled'}>${esc(c.nombre)}</option>`).join('')}</select>`,
    botones: [{ texto: 'Cancelar', valor: null },
      { texto: 'Cambiar', clase: 'btn-ambar', valor: (fondo) => ({
        fecha: fondo.querySelector('#rp-fecha').value,
        inicio: Number(fondo.querySelector('#rp-hora').value),
        cancha: Number(fondo.querySelector('#rp-cancha').value),
      }) }],
  });
  if (!datos) return;
  return mandar(`/api/canchas/${r.id}/reprogramar`, datos,
    (x) => `${x.nombre}: ahora el ${x.fecha.split('-').reverse().join('/')} a las ${textoHora(x.inicio)} en ${nombreCancha(x.cancha)}`);
}

async function promoVentana(r) {
  let elegida = null;
  const datos = await ventana({
    titulo: `🎁 Cortesía o promoción · ${r.nombre}`,
    cuerpo: `<p class="poco">Sólo afecta la renta de la cancha, no lo que consuman del bar.</p>
      <div class="opciones-duracion">${C.config.promos.map((p, k) => `<button type="button" class="opcion" data-p="${k}">${esc(p.nombre)}<small>${p.pct === 100 ? 'No se cobra' : `−${p.pct}%`}</small></button>`).join('')}</div>
      <label class="etiqueta-campo">Motivo (obligatorio)</label><input class="campo" id="pr-motivo" placeholder="Cumpleaños, cliente frecuente…">
      <div class="error-campo" id="pr-error" hidden></div>`,
    botones: [
      { texto: 'Cancelar', valor: null },
      ...(r.promo ? [{ texto: `Quitar ${r.promo.nombre}`, valor: 'quitar' }] : []),
      { texto: 'Aplicar', clase: 'btn-ambar', valor: (fondo) => {
        const motivo = fondo.querySelector('#pr-motivo').value.trim();
        const err = fondo.querySelector('#pr-error');
        if (elegida == null) { err.textContent = 'Escoge una cortesía o promoción.'; err.hidden = false; return undefined; }
        if (!motivo) { err.textContent = 'Falta el motivo: sin motivo no se aplica.'; err.hidden = false; return undefined; }
        return { ...C.config.promos[elegida], motivo };
      } },
    ],
    alAbrir: (fondo) => fondo.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => {
      elegida = Number(b.dataset.p);
      fondo.querySelectorAll('[data-p]').forEach((x) => x.classList.toggle('on', x === b));
    })),
  });
  if (!datos) return;
  if (datos === 'quitar') return mandar(`/api/canchas/${r.id}/promo`, { pct: null }, 'Cortesía quitada');
  return mandar(`/api/canchas/${r.id}/promo`, datos, `🎁 ${datos.nombre} aplicada`);
}

/* ── Lo que las canchas le ponen a otras pantallas ─────────────────────── */

/** Las marcas 🏓 de las tarjetas de Mesas. */
export async function cargarMarcas() {
  if (!C.activo) { C.marcas = {}; return; }
  try { C.marcas = (await api.obtener('/api/canchas/marcas')).marcas; } catch { /* se quedan las de antes */ }
}

export function marcasDeMesa(cuentaId) {
  const m = C.marcas[cuentaId];
  if (!m) return '';
  const rel = m.reloj;
  const txt = m.estado === 'terminada' ? 'ya terminó'
    : rel?.tipo === 'extra' ? `+${rel.extra} min extra` : rel?.tipo === 'libre' ? 'tiempo libre' : 'jugando';
  return `<span class="marca ${rel && rel.tipo !== 'normal' ? 'marca-extra' : 'marca-cancha'}">🏓 ${esc(m.nombreCancha)} · ${txt}</span>
    ${m.palasFuera ? `<span class="marca marca-pala">${nPalas(m.palasFuera)} por devolver</span>` : ''}`;
}

export function esMesaDeCancha(cuentaId) { return Boolean(C.marcas[cuentaId]); }

/** La franja verde arriba del ticket, dentro de la cuenta. */
export async function pintarFranjaDeCuenta(cuenta) {
  const caja = $('franja-cancha');
  if (!caja) return;
  const esDeCancha = cuenta?.items?.some((i) => i.familia === 'canchas');
  if (!esDeCancha) { caja.hidden = true; caja.innerHTML = ''; return; }
  let r;
  try { r = (await api.obtener(`/api/canchas/de-cuenta/${cuenta.id}`)).reserva; } catch { return; }
  if (!r) { caja.hidden = true; return; }
  const pf = palasFuera(r), pl = pelotasFuera(r), rel = r.reloj;
  const estadoTxt = r.estado === 'jugando'
    ? (rel.tipo === 'normal' ? `Jugando · faltan ${rel.faltan} min` : rel.tipo === 'libre' ? `Tiempo libre · lleva ${textoDuracion(r.jugados)}`
      : rel.tipo === 'detenido' ? 'Se acabó su tiempo · reloj detenido' : `⏱ Tiempo extra +${rel.extra} min`)
    : 'Ya terminaron de jugar · siguen consumiendo';
  caja.hidden = false;
  caja.innerHTML = `
    <div class="franja-arriba"><span class="mini-pista"></span><div class="franja-txt">
      <b>${esc(nombreCancha(r.cancha))} · ${r.fin != null ? `${textoHora(r.inicio)}–${textoHora(r.fin)}` : `desde ${textoHora(r.inicio)}`}</b>
      <small>${estadoTxt}</small></div>
      <button class="btn btn-chico" data-franja="ver">Ver cancha →</button></div>
    <div class="franja-palas${pf + pl ? ' pendiente' : ''}"><span>${pf + pl ? `🏓 Tienen ${nPalas(pf)}${pl ? ` y ${nPelotas(pl)}` : ''}` : '✓ Palas y pelotas devueltas'}</span>
      ${pf + pl && operar() ? '<button class="btn btn-chico" data-franja="devolver">Recibir</button>' : ''}</div>
    ${r.estado === 'jugando' && operar() ? `<div class="franja-botones">
      <button class="btn btn-chico btn-oscuro" data-franja="mover">⇄ Otra cancha</button>
      <button class="btn btn-chico btn-ambar" data-franja="terminar">Terminaron de jugar</button></div>` : ''}`;
  caja.onclick = async (e) => {
    const b = e.target.closest('[data-franja]');
    if (!b) return;
    await cargarCanchas(r.fecha);
    const fresca = C.reservas.find((x) => x.id === r.id) ?? r;
    if (b.dataset.franja === 'ver') { C.sel = r.id; C.vista = 'agenda'; globalThis.dispatchEvent(new CustomEvent('resta:ir-canchas')); }
    if (b.dataset.franja === 'devolver') await devolverVentana(fresca);
    if (b.dataset.franja === 'mover') await moverVentana(fresca);
    if (b.dataset.franja === 'terminar') await terminarVentana(fresca);
    globalThis.dispatchEvent(new CustomEvent('resta:cuenta-refrescar'));
  };
}

/**
 * Antes de pasar a cobrar una cuenta de cancha: que ya hayan terminado de
 * jugar, y si todavía tienen palas, recordarlo. Devuelve true si se sigue.
 */
export async function revisarAntesDeCobrar(cuenta) {
  if (!cuenta?.items?.some((i) => i.familia === 'canchas')) return true;
  let r;
  try { r = (await api.obtener(`/api/canchas/de-cuenta/${cuenta.id}`)).reserva; } catch { return true; }
  if (!r) return true;
  if (r.estado === 'jugando') {
    avisar('Siguen jugando: primero toca «Terminaron de jugar» para que el reloj se detenga.', true);
    return false;
  }
  const pf = palasFuera(r), pl = pelotasFuera(r);
  if (!pf && !pl) return true;
  const que = await ventana({
    titulo: 'Antes de cobrar',
    cuerpo: `<p class="nota-roja">🏓 Todavía tienen ${nPalas(pf)}${pl ? ` y ${nPelotas(pl)}` : ''} del bar.</p>
      <p class="poco">Pídelas antes de que se vayan. Si se cobra igual, queda anotado en el corte quién se fue con ellas.</p>`,
    botones: [{ texto: 'Cobrar igual', valor: 'igual' }, { texto: 'Recibir ahora', clase: 'btn-ambar', valor: 'recibir' }],
  });
  if (que === 'recibir') { await devolverVentana(r); return true; }
  return que === 'igual';
}

export { C as estadoCanchas };
