/**
 * CLIENTE · TORNEOS Y LIGAS
 * ─────────────────────────────────────────────────────────────────────────────
 * La pestaña 🏅 Torneos dentro de Canchas, con los pasos del prototipo que
 * escogió Rosendo (29-nov-2026, con su Excel del Fall Brawl):
 *
 *   1. Armar                     → fechas, canchas, cupo y cómo se arma
 *   2. Inscripción y cobro       → pegar parejas, nivel, grupos, su cuenta
 *   3. Premios y costo-beneficio → qué incluye, premios, gastos, equilibrio
 *   4…8 llegan en las siguientes partes (rol, en vivo, copas, tele, ranking).
 *
 * Igual que todo el cliente: no calcula dinero. Lee lo que teclea la persona
 * con `aCentavos()`, lo manda, y pinta lo que el servidor contesta.
 */

import { api } from '../api.js';
import { puede } from '../estado.js';
import { $, esc, avisar, confirmar, pedirTexto, ventana, pintarConservando } from '../ui.js';
import { formatear, aCentavos } from '/nucleo/dinero.js';
import { textoHora } from '/nucleo/canchas.js';
import { svgQR } from '../qr.js';
import { tamLiguilla } from '/nucleo/torneos.js';

const T = {
  lista: null,        // los torneos del mes
  torneo: null,       // el que se está mirando
  paso: 'armar',
  creando: false,
  borrador: null,
  error: null,
  cargando: false,
  ultimo: null,       // lo que contestó el servidor al pegar parejas
  sel: null,          // el partido que se va a mover en el rol
  consulta: '',       // la pareja que se está consultando en «En vivo»
};

let config = () => null;
let alAbrirCuenta = null;

const operar = () => puede('canchas.operar');
const PASOS = [
  ['armar', '1 · Armar'], ['inscripcion', '2 · Inscripción y cobro'], ['premios', '3 · Premios y costo-beneficio'],
  ['rol', '4 · Rol'], ['vivo', '5 · En vivo'], ['grupos', '6 · Grupos'],
  ['copas', '7 · Copas'], ['tele', '8 · Tele'], ['ranking', '9 · Ranking'],
];
/** En una liga los pasos se llaman como se dicen en una liga. */
function pasosDe(t) {
  if (t.tipo !== 'liga') return PASOS;
  const liga = { rol: '4 · Calendario', grupos: '6 · Tabla', copas: '7 · Liguilla' };
  return PASOS.map(([k, txt]) => [k, liga[k] ?? txt]);
}
const LISTOS = new Set(['armar', 'inscripcion', 'premios', 'rol', 'vivo', 'grupos', 'copas', 'tele', 'ranking']);
const COPAS = [['oro', '🥇 Copa Oro'], ['plata', '🥈 Copa Plata'], ['bronce', '🥉 Copa Bronce']];
const ESTADO = {
  inscripcion: ['Inscripción abierta', 'chip-res'], grupos: ['● Grupos', 'chip-juego'],
  copas: ['● Copas', 'chip-juego'], cerrado: ['Terminó', 'chip-fin'], cancelado: ['Cancelado', 'chip-pala'],
};

let irARanking = () => {};

export function iniciarTorneos({ leerConfig, abrirCuenta, irARanking: alRanking }) {
  config = leerConfig;
  if (alRanking) irARanking = alRanking;
  alAbrirCuenta = abrirCuenta;
  const pantalla = $('pantalla-canchas');
  pantalla.addEventListener('click', (e) => { if (e.target.closest('#torneos-zona')) alTocar(e); });
  pantalla.addEventListener('change', (e) => { if (e.target.closest('#torneos-zona')) alCambiar(e); });
}

/** Abrir un torneo en el paso que toca según cómo va (desde la agenda, o la lista). */
export async function abrirTorneo(id) {
  T.creando = false; T.ultimo = null; T.sel = null; T.consulta = '';
  await cargar(id, { cerrar: true });
  const t = T.torneo;
  if (t) {
    T.paso = t.estado === 'cerrado' ? 'copas' : t.estado === 'grupos' || t.estado === 'copas' ? 'vivo'
      : t.rol ? 'rol' : t.inscritas ? 'inscripcion' : 'armar';
  }
  repintar();
}

export async function alCambiarTorneos() {
  if (!document.getElementById('torneos-zona')) return;
  await cargar();
}

async function cargar(id = T.torneo?.id ?? null, { cerrar = false } = {}) {
  try {
    T.lista = (await api.obtener('/api/torneos')).torneos;
    // El aviso de «algo cambió» puede llegar antes que la respuesta de esta
    // misma tablet: si mientras tanto se abrió un torneo, no se cierra.
    const quiero = cerrar ? id : (T.torneo?.id ?? id);
    T.torneo = quiero ? (await api.obtener(`/api/torneos/${quiero}`)).torneo : null;
    T.error = null;
  } catch (e) {
    T.error = e.message;
    if (T.lista === null) T.lista = [];
  }
  repintar();
}

function repintar() {
  const zona = document.getElementById('torneos-zona');
  if (!zona) return;
  // Repintar no debe tirar lo que alguien está escribiendo (la lista de parejas, un marcador).
  pintarConservando(zona, htmlInterior());
}

/** Lo que canchas.js pone dentro de su pantalla cuando la pestaña es 🏅. */
export function htmlTorneos() {
  if (T.lista === null && !T.cargando) { T.cargando = true; cargar().finally(() => { T.cargando = false; }); }
  return `<div id="torneos-zona">${htmlInterior()}</div>`;
}

function htmlInterior() {
  if (T.error) {
    return `<div class="vacio"><div class="vacio-icono">⚠️</div><div class="vacio-titulo">No pude traer los torneos</div>
      <div class="vacio-nota">${esc(T.error)}</div>
      <button class="btn btn-ambar" data-t="reintentar" style="margin-top:12px">Volver a intentar</button></div>`;
  }
  if (T.lista === null) return '<p class="vacio">Cargando los torneos…</p>';
  if (T.creando) return htmlNuevo();
  if (T.torneo) return htmlTorneo(T.torneo);
  return htmlLista();
}

/* ── Utilidades de pintado ─────────────────────────────────────────────── */

const pesos = (c) => (c / 100).toFixed(2).replace(/\.00$/, '');
const nParejas = (n) => `${n} ${n === 1 ? 'pareja' : 'parejas'}`;

function listaHoras(campo, valor, data = 'data-campo-t') {
  const cfg = config();
  const horas = [];
  // De 15 en 15, y la que esté puesta aunque no caiga en la lista (una sugerida, «9:40»).
  for (let t = cfg.abre; t < cfg.cierra; t += 15) horas.push(t);
  if (valor != null && !horas.includes(valor)) horas.push(valor), horas.sort((x, y) => x - y);
  return `<select class="campo corto" ${data}="${campo}">${horas.map((t) =>
    `<option value="${t}" ${valor === t ? 'selected' : ''}>${textoHora(t)}</option>`).join('')}</select>`;
}

function seg(campo, valor, ops, accion = 'set') {
  return `<span class="seg">${ops.map(([v, t]) =>
    `<button type="button" class="${valor === v ? 'on' : ''}" data-t="${accion}" data-campo="${campo}" data-v="${v}">${t}</button>`).join('')}</span>`;
}

function dinero(campo, centavos, extra = '') {
  return `<label class="precio">$<input inputmode="decimal" data-dinero="${campo}" ${extra} value="${pesos(centavos ?? 0)}"></label>`;
}

/* ── La lista de torneos ───────────────────────────────────────────────── */

function htmlLista() {
  return `<div class="retas-arriba">
      ${operar() ? '<button class="btn btn-ambar" data-t="nuevo">＋ Nuevo torneo</button>' : ''}
    </div>
    ${T.lista.length ? `<div class="retas-lista">${T.lista.map((t) => `
      <button class="reta-tarjeta" data-t="abrir" data-id="${t.id}">
        <span class="reta-titulo">🏅 ${esc(t.nombre)}${t.categoria ? ` · ${esc(t.categoria)}` : ''}</span>
        <span class="poco">${esc(t.fechaTexto)}${t.fecha2 ? ` y ${esc(t.fecha2Texto)}` : ''} · ${t.canchas.length} ${t.canchas.length === 1 ? 'cancha' : 'canchas'}</span>
        <span class="chips"><span class="chip ${ESTADO[t.estado][1]}">${ESTADO[t.estado][0]}</span>
          <span class="chip chip-libre">${t.inscritas}/${t.maxParejas} parejas</span>
          ${t.tipo === 'liga' ? '<span class="chip chip-termino">Liga</span>' : ''}</span>
      </button>`).join('')}</div>`
      : `<div class="vacio"><div class="vacio-icono">🏅</div><div class="vacio-titulo">No hay torneos próximos</div>
         <div class="vacio-nota">Arma uno con «＋ Nuevo torneo»: RESTA te dice cómo se arma según las parejas que se inscriban, y cuánto deja.</div></div>`}`;
}

/* ── Nuevo torneo ──────────────────────────────────────────────────────── */

function borradorNuevo() {
  const cfg = config();
  const hoy = new Date();
  // De fábrica, el próximo fin de semana: sábado 4 p.m. y domingo 10 a.m., como el Fall Brawl.
  const sabado = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + ((6 - hoy.getDay() + 7) % 7 || 7));
  const domingo = new Date(sabado.getFullYear(), sabado.getMonth(), sabado.getDate() + 1);
  return {
    nombre: '', categoria: 'Mixto', tipo: 'torneo',
    fecha1: sabado.toLocaleDateString('sv-SE'), inicio1: 16 * 60, minutos1: 20,
    dosDias: true, fecha2: domingo.toLocaleDateString('sv-SE'), inicio2: 10 * 60, minutos2: 25,
    canchas: cfg.canchas.map((c, i) => (c.activa ? i + 1 : null)).filter(Boolean),
    maxParejas: 20, cuota: 120000,
    // La liga, de fábrica: cada semana, una vuelta, liguilla de los 4 mejores.
    ligaCada: 7, ligaVueltas: 1, ligaLiguilla: 4,
  };
}

function htmlCalendario(b, data) {
  const cfg = config();
  const minutos = (campo) => {
    const ops = [15, 20, 25, 30];
    if (!ops.includes(b[campo])) ops.push(b[campo]), ops.sort((x, y) => x - y);
    return seg(campo, b[campo], ops.map((m) => [m, String(m)]), data === 'data-campo-t' ? 'set' : 'ajuste');
  };
  const accion = data === 'data-campo-t' ? 'set' : 'ajuste';
  const canchas = `<div class="fila-config"><span>Canchas</span><span class="seg">${cfg.canchas.map((c, i) =>
      `<button type="button" class="${b.canchas.includes(i + 1) ? 'on' : ''}" data-t="cancha" data-v="${i + 1}" ${c.activa ? '' : 'disabled'}>${esc(c.nombre)}</button>`).join('')}</span></div>`;
  if (b.tipo === 'liga') {
    return `
    <div class="fila-config"><span>Primera jornada</span><input class="campo corto" type="date" ${data}="fecha1" value="${b.fecha1}"></div>
    <div class="fila-config"><span>Se juega</span>${seg('ligaCada', b.ligaCada, [[7, 'Cada semana'], [14, 'Cada 15 días']], accion)}</div>
    <div class="fila-config"><span>Empieza</span>${listaHoras('inicio1', b.inicio1, data)}</div>
    <div class="fila-config"><span>Minutos por turno</span>${minutos('minutos1')}</div>
    <div class="fila-config"><span>Vueltas</span>${seg('ligaVueltas', b.ligaVueltas, [[1, 'Una vuelta'], [2, 'Ida y vuelta']], accion)}</div>
    <div class="fila-config"><span>Liguilla al final</span>${seg('ligaLiguilla', b.ligaLiguilla, [[0, 'Sin liguilla'], [4, 'Los 4 mejores'], [8, 'Los 8 mejores']], accion)}</div>
    ${b.ligaLiguilla && b.inscritas && tamLiguilla(b.ligaLiguilla, b.inscritas) < b.ligaLiguilla
      ? `<p class="poco">Con ${b.inscritas} parejas la liguilla será de ${tamLiguilla(b.ligaLiguilla, b.inscritas) || 'nadie (se cierra con la tabla)'}: de ${b.ligaLiguilla} entrarían todas.</p>` : ''}
    ${b.ligaLiguilla ? `<div class="fila-config"><span>Minutos por turno (liguilla)</span>${minutos('minutos2')}</div>
      <p class="poco">La liguilla se juega una jornada después de la última, a la misma hora.</p>` : ''}
    ${canchas}`;
  }
  return `
    <div class="fila-config"><span>Grupos · día</span><input class="campo corto" type="date" ${data}="fecha1" value="${b.fecha1}"></div>
    <div class="fila-config"><span>Empieza</span>${listaHoras('inicio1', b.inicio1, data)}</div>
    <div class="fila-config"><span>Minutos por turno</span>${minutos('minutos1')}</div>
    <div class="fila-config"><span>Las copas</span>${seg('dosDias', b.dosDias, [[true, 'Otro día'], [false, 'El mismo día, al terminar']], data === 'data-campo-t' ? 'set' : 'ajuste')}</div>
    ${b.dosDias ? `
      <div class="fila-config"><span>Copas · día</span><input class="campo corto" type="date" ${data}="fecha2" value="${b.fecha2 ?? ''}"></div>
      <div class="fila-config"><span>Empiezan</span>${listaHoras('inicio2', b.inicio2 ?? 600, data)}</div>` : ''}
    <div class="fila-config"><span>Minutos por turno (copas)</span>${minutos('minutos2')}</div>
    ${canchas}`;
}

function htmlNuevo() {
  const b = T.borrador ?? (T.borrador = borradorNuevo());
  return `<div class="config-canchas">
    <div class="caja-config"><h3>El torneo</h3>
      <div class="fila-config"><span>Nombre</span><input class="campo" data-campo-t="nombre" placeholder="Ej. Fall Brawl" value="${esc(b.nombre)}"></div>
      <div class="fila-config"><span>Categoría</span><input class="campo corto" data-campo-t="categoria" value="${esc(b.categoria)}"></div>
      <div class="fila-config"><span>Es</span>${seg('tipo', b.tipo, [['torneo', 'Torneo (un fin de semana)'], ['liga', 'Liga (varias semanas)']])}</div>
      ${b.tipo === 'liga' ? '<p class="poco">Liga: el mismo día y hora cada semana, todos contra todos en su división, un partido por pareja por jornada. La tabla se va sumando y al final, si quieres, una liguilla con los mejores.</p>' : ''}
      <div class="fila-config"><span>Cupo de parejas</span>${seg('maxParejas', b.maxParejas, [[16, '16'], [18, '18'], [20, '20'], [24, '24']])}
        <input class="campo mini" type="number" min="6" max="48" data-campo-t="maxParejas" value="${b.maxParejas}"></div>
      <div class="fila-config"><span>Cuota por pareja</span>${dinero('cuota', b.cuota)}</div>
    </div>
    <div class="caja-config"><h3>Cuándo y dónde</h3>${htmlCalendario(b, 'data-campo-t')}</div>
    <div class="barra-guardar"><button class="btn" data-t="cancelar-nuevo">Cancelar</button>
      <button class="btn btn-ambar" data-t="crear">Crear el torneo</button></div>
  </div>`;
}

/* ── Un torneo ─────────────────────────────────────────────────────────── */

function htmlTorneo(t) {
  const cuerpo = {
    armar: htmlArmar, inscripcion: htmlInscripcion, premios: htmlPremios,
    rol: htmlRol, vivo: htmlVivo, grupos: htmlGrupos, copas: htmlCopas, tele: htmlTele, ranking: htmlRankingTorneo,
  }[T.paso]?.(t) ?? htmlProximamente();
  const nombres = t.canchas.map((c) => esc(config().canchas[c - 1]?.nombre ?? c)).join(', ');
  // El cliente no calcula dinero: «por cobrar» lo manda el servidor.
  const porCobrar = t.porCobrar ?? 0;
  return `<div class="reta-cabeza">
      <button class="btn btn-chico" data-t="volver">← Torneos</button>
      <div><h2>🏅 ${esc(t.nombre)}${t.categoria ? ` · ${esc(t.categoria)}` : ''} <span class="chip ${ESTADO[t.estado][1]}">${ESTADO[t.estado][0]}</span></h2>
        <div class="poco">${nParejas(t.inscritas)} de ${t.maxParejas} · ${esc(t.fechaTexto)} ${textoHora(t.inicio1)}${t.fecha2 ? ` y ${esc(t.fecha2Texto)} ${textoHora(t.inicio2)}` : ''} · ${nombres}</div></div>
    </div>
    <div class="resumen-semana">
      <div><b>${t.inscritas}/${t.maxParejas}</b><small>parejas inscritas</small></div>
      <div><b>${t.pagaron}/${t.inscritas}</b><small>pagaron la inscripción</small></div>
      <div><b>${formatear(t.cobrado)}</b><small>cobrado de inscripciones</small></div>
      <div><b>${formatear(porCobrar)}</b><small>por cobrar</small></div>
    </div>
    <div class="pestanas-canchas pasos-torneo">${pasosDe(t).map(([k, txt]) =>
      `<button class="pestana" aria-selected="${T.paso === k}" data-t="paso" data-v="${k}">${txt}${LISTOS.has(k) ? '' : ' <small>pronto</small>'}</button>`).join('')}</div>
    ${cuerpo}`;
}

function htmlProximamente() {
  return `<div class="vacio"><div class="vacio-icono">🛠</div><div class="vacio-titulo">Esta parte llega en la siguiente entrega</div>
    <div class="vacio-nota">Se está construyendo por partes: primero armar, inscribir, cobrar y sacar cuentas. Luego el rol del sábado, el marcador en vivo, las copas, la tele y el ranking.</div></div>`;
}

/* ── Paso 1 · Armar ────────────────────────────────────────────────────── */

function htmlArmar(t) {
  const enIns = t.estado === 'inscripcion' && operar();
  const minimo = t.tipo === 'liga' ? 4 : 6;
  const usa = t.inscritas >= minimo ? t.estructura : t.estructuraLleno;
  const n = t.inscritas >= minimo ? t.inscritas : t.maxParejas;
  const b = { ...t, dosDias: Boolean(t.fecha2) };
  const h = t.horario;
  return `<div class="dos-cajas">
    <div class="caja-config"><h3>Cuándo y dónde</h3>
      ${enIns ? htmlCalendario(b, 'data-ajuste') : t.tipo === 'liga'
        ? `<p>Cada ${t.ligaCada === 7 ? 'semana' : `${t.ligaCada} días`} desde el ${esc(t.fechaTexto)}, a las ${textoHora(t.inicio1)} · ${t.ligaVueltas === 2 ? 'ida y vuelta' : 'una vuelta'} · ${tamLiguilla(t.ligaLiguilla, t.inscritas) ? `liguilla de ${tamLiguilla(t.ligaLiguilla, t.inscritas)}` : 'sin liguilla'}.</p>`
        : `<p>${esc(t.fechaTexto)} desde ${textoHora(t.inicio1)}${t.fecha2 ? `; copas el ${esc(t.fecha2Texto)} desde ${textoHora(t.inicio2)}` : ''}.</p>`}
      <div class="fila-config"><span>Nombre</span><input class="campo" data-ajuste="nombre" value="${esc(t.nombre)}" ${enIns ? '' : 'disabled'}></div>
      <div class="fila-config"><span>Cupo de parejas</span>
        <input class="campo mini" type="number" min="6" max="48" data-ajuste="maxParejas" value="${t.maxParejas}" ${enIns ? '' : 'disabled'}></div>
      ${h && t.tipo === 'liga' ? `<p class="poco">Con ${nParejas(n)}: ${h.dia1.jornadas} jornadas, cada una de ${textoHora(h.dia1.inicio)} a <b>${textoHora(h.dia1.fin)}</b>${t.ligaLiguilla ? `; la liguilla el ${h.dia2.fecha.split('-').reverse().join('/')}` : ''}.</p>` : ''}
      ${h && t.tipo !== 'liga' ? `<p class="poco">Con ${nParejas(n)}: los grupos van de ${textoHora(h.dia1.inicio)} a <b>${textoHora(h.dia1.fin)}</b>; las copas de ${textoHora(h.dia2.inicio)} a <b>${textoHora(h.dia2.fin)}</b>${t.fecha2 ? '' : ' (el mismo día)'}.</p>` : ''}
      ${t.estado === 'inscripcion' && operar() ? '<button class="btn" data-t="cancelar-torneo">Cancelar el torneo</button>' : ''}
    </div>
    <div class="caja-config"><h3>¿Cómo se arma con ${nParejas(n)}?</h3>
      ${t.inscritas < minimo ? `<p class="poco">Todavía hay ${nParejas(t.inscritas)}: esto es cómo quedaría con el cupo lleno. En cuanto haya ${minimo} o más, se calcula con las inscritas.</p>` : ''}
      ${usa.opciones.length ? `<div class="estructuras">${usa.opciones.map((o) => `
        <button class="estructura ${usa.elegida?.grupos === o.grupos ? 'on' : ''}" data-t="estructura" data-v="${o.grupos}" ${enIns ? '' : 'disabled'}>
          ${t.tipo === 'liga' ? `
          <b>${o.grupos === 1 ? 'Una división' : `${o.grupos} divisiones ${tamanos(o.tam)}`}${o.recomendada ? ' <span class="chip chip-juego">recomendada</span>' : ''}</b>
          <span><b>${o.jornadas} jornadas</b> · ${o.porJornada} partidos cada jornada en ${o.turnos} ${o.turnos === 1 ? 'turno' : 'turnos'} · cada pareja juega ${o.minJ === o.maxJ ? o.minJ : `${o.minJ} o ${o.maxJ}`}</span>
          <span>${o.copas.oro ? `Liguilla de ${o.copas.oro} → ${o.domingo} partidos más` : 'Sin liguilla: gana el primero de la tabla'}</span>` : `
          <b>${o.grupos} grupos ${tamanos(o.tam)}${o.recomendada ? ' <span class="chip chip-juego">recomendada</span>' : ''}</b>
          <span>${o.partidos} partidos el ${t.fecha2 ? 'primer día' : 'torneo'} en ${o.turnos} turnos · cada pareja juega ${o.minJ === o.maxJ ? o.minJ : `${o.minJ} o ${o.maxJ}`}</span>
          <span>Copas: Oro ${o.copas.oro}${o.copas.plata ? ` · Plata ${o.copas.plata}` : ''}${o.copas.bronce ? ` · Bronce ${o.copas.bronce}` : ''} → ${o.domingo} partidos más</span>`}
        </button>`).join('')}</div>` : `<p class="poco">Hacen falta al menos ${t.tipo === 'liga' ? 4 : 6} parejas para armarlo.</p>`}
      <p class="poco">${t.tipo === 'liga'
        ? 'La recomendada es la de menos divisiones sin pasar de 7 jornadas por vuelta: con más, la liga se hace eterna y la gente deja de venir.'
        : 'La recomendada busca que cada pareja juegue unos 4 partidos de grupo, como en tu Fall Brawl, sin alargar el día.'}</p>
    </div>
    ${htmlPlan(t)}
  </div>`;
}

/**
 * «¿A qué hora acaba cada día?» y la hora meta. Rosendo quiere que el
 * domingo termine a la 1 para que se vayan a sus casas: si no da, RESTA
 * dice qué mover (empezar antes, o turnos más cortos) y con un toque se pone.
 */
function htmlPlan(t) {
  if (!t.plan) return '';
  const cambia = operar() && t.estado !== 'cerrado' && t.estado !== 'cancelado';
  const dia = (k, nombre, fecha) => {
    const p = t.plan[`dia${k}`];
    const metas = ['<option value="">Sin hora meta</option>'];
    for (let m = 11 * 60; m <= 23 * 60; m += 30) metas.push(`<option value="${m}" ${p.meta === m ? 'selected' : ''}>Que acabe a las ${textoHora(m)}</option>`);
    if (p.meta != null && p.meta % 30) metas.push(`<option value="${p.meta}" selected>Que acabe a las ${textoHora(p.meta)}</option>`);
    // Las copas el mismo día empiezan cuando acaban los grupos: su hora no se escoge.
    // Ya jugando, el primer día no se mueve; el segundo, hasta que empiecen las copas.
    const mueve = k === 1 ? t.estado === 'inscripcion' : !(t.estado === 'copas' && t.turnoActual > 0) && t.estado !== 'cerrado';
    const puedeInicio = mueve && (k === 1 || Boolean(t.fecha2));
    const cuando = k === 1 ? 'inicio1' : 'inicio2';
    let veredicto = '';
    if (p.meta != null) {
      veredicto = p.sobra >= 0
        ? `<p class="plan-ok">✅ Acaba a las ${textoHora(p.fin)}: ${p.sobra ? `${p.sobra} min antes de la meta` : 'justo a tiempo'}.</p>`
        : `<p class="plan-mal">⚠️ Acaba a las ${textoHora(p.fin)}: ${-p.sobra} min después de la meta. Para llegar:</p>
           <div class="plan-arreglos">
             ${puedeInicio && p.inicioParaMeta != null && cambia ? `<button class="btn btn-chico" data-t="plan" data-campo="${cuando}" data-v="${p.inicioParaMeta}">Empezar a las ${textoHora(p.inicioParaMeta)}</button>` : ''}
             ${p.minutosParaMeta && cambia && mueve ? `<button class="btn btn-chico" data-t="plan" data-campo="minutos${k}" data-v="${p.minutosParaMeta}">Turnos de ${p.minutosParaMeta} min</button>` : ''}
             ${!p.minutosParaMeta ? '<span class="poco">Con turnos de menos de 10 minutos no da: hacen falta más canchas o menos parejas.</span>' : ''}
           </div>`;
    }
    return `<div class="plan-dia"><h4>${nombre} <small>${esc(fecha)}</small></h4>
      <div class="plan-linea"><b>${textoHora(p.inicio)}</b><span>${p.turnos} turnos × ${p.minutos} min</span><b>${textoHora(p.fin)}</b></div>
      <select class="campo" data-ajuste="meta${k}" ${cambia ? '' : 'disabled'}>${metas.join('')}</select>
      ${veredicto}</div>`;
  };
  return `<div class="caja-config ancha"><h3>⏱ El horario de cada día</h3>
    <p class="poco">Si todo sale bien: cada turno dura lo que pusiste y empieza en cuanto acaba el anterior. Ya jugando, la hora real recorre los que siguen.</p>
    <div class="plan-dias">${t.tipo === 'liga'
      ? `${dia(1, 'Cada jornada', `${t.ligaCada === 7 ? 'cada semana' : `cada ${t.ligaCada} días`} desde el ${t.fechaTexto}`)}${t.ligaLiguilla ? dia(2, 'Liguilla', t.horario.dia2.fecha.split('-').reverse().join('/')) : ''}`
      : `${dia(1, 'Grupos', t.fechaTexto)}${dia(2, 'Copas', t.fecha2 ? t.fecha2Texto : 'al terminar los grupos')}`}</div>
  </div>`;
}

function tamanos(tam) {
  const iguales = tam.every((x) => x === tam[0]);
  return iguales ? `de ${tam[0]}` : `(${tam.join(', ')})`;
}

/* ── Paso 2 · Inscripción y cobro ──────────────────────────────────────── */

function htmlInscripcion(t) {
  const enIns = t.estado === 'inscripcion' && operar();
  const inscritas = t.parejas.filter((p) => p.estado === 'inscrita');
  const bajas = t.parejas.filter((p) => p.estado === 'baja');
  const nGrupos = t.estructura.elegida?.grupos ?? 0;
  const u = T.ultimo;
  return `<div class="inscripcion-torneo">
    <div class="caja-config"><h3>Las parejas</h3>
      ${inscritas.length ? `<div class="tabla-desliza"><table class="tabla-torneo tabla-parejas">
        <thead><tr><th>#</th><th>Pareja</th><th>Nivel</th><th>${t.tipo === 'liga' ? 'División' : 'Grupo'}</th><th>Inscripción</th><th></th></tr></thead>
        <tbody>${inscritas.map((p, i) => `<tr>
          <td>${i + 1}</td>
          <td>${operar() ? `<button class="enlace" data-t="renombrar" data-id="${p.id}">${esc(p.nombre)}</button>` : esc(p.nombre)}${p.retirada ? ' <span class="chip chip-pala">se retiró</span>' : ''}</td>
          <td><select class="campo mini" data-nivel="${p.id}" ${operar() ? '' : 'disabled'}>${[1, 2, 3, 4, 5].map((k) =>
            `<option value="${k}" ${p.nivel === k ? 'selected' : ''}>${'★'.repeat(k)}</option>`).join('')}</select></td>
          <td>${nGrupos ? `<select class="campo mini" data-grupo="${p.id}" ${enIns ? '' : 'disabled'}>
              <option value="">—</option>${Array.from({ length: nGrupos }, (_, k) =>
              `<option value="${k + 1}" ${p.grupo === k + 1 ? 'selected' : ''}>${t.tipo === 'liga' ? 'División' : 'Grupo'} ${String.fromCharCode(65 + k)}</option>`).join('')}</select>` : '<span class="poco">—</span>'}</td>
          <td>${p.pago ? '<span class="chip chip-juego">pagó</span>'
            : p.cuentaId && !p.cuentaCancelada && p.precio != null ? `<button class="btn btn-chico" data-t="cuenta" data-id="${p.cuentaId}">⛓ Ver su cuenta · ${formatear(p.precio ?? t.cuota)}</button>`
            : operar() ? `<button class="btn btn-chico btn-verde" data-t="cobrar" data-id="${p.id}">Cobrar ${formatear(t.cuota)}</button>` : '<span class="poco">sin cuenta</span>'}</td>
          <td>${enIns && !p.pago ? `<button class="btn btn-chico" data-t="baja" data-id="${p.id}" aria-label="Dar de baja">✕</button>` : ''}
            ${!enIns && operar() && ['grupos', 'copas'].includes(t.estado) ? `<button class="btn btn-chico" data-t="suplente" data-id="${p.id}">🔁 Suplente</button>
              <button class="btn btn-chico" data-t="${p.retirada ? 'regreso-pareja' : 'retirar'}" data-id="${p.id}">${p.retirada ? '↩ Regresó' : 'Se retiró'}</button>` : ''}</td>
        </tr>`).join('')}</tbody></table></div>`
        : '<p class="poco">Todavía no hay parejas. Pégalas en «Inscribir parejas», una por renglón.</p>'}
      ${bajas.length ? `<p class="poco">Dadas de baja: ${bajas.map((p) => esc(p.nombre)).join(' · ')}</p>` : ''}
      <p class="poco">«Cobrar» abre la cuenta <b>«Torneo · Ana y Beto»</b> en Mesas con la inscripción. Lo que consuman el sábado y el domingo se suma ahí, y se paga cuando quieran.</p>
    </div>
    <div class="columna-torneo">
      ${enIns ? `<div class="caja-config"><h3>Inscribir parejas</h3>
        <p class="poco">Una por renglón, como en tu Excel: <b>Mariana Ruiz y Arturo Cordera</b>. También entiende «/», «&» o «+», y quita la numeración.</p>
        <textarea id="torneo-parejas" class="campo" rows="6" placeholder="1. Mariana Ruiz y Arturo Cordera&#10;2. Majo Vega e Isaac Luz"></textarea>
        <button class="btn btn-ambar" data-t="inscribir">Inscribir</button>
        ${u ? `<p class="poco">${u.agregadas.length ? `✅ ${nParejas(u.agregadas.length)} nuevas.` : ''}
          ${u.repetidas.length ? ` Ya estaban: ${u.repetidas.map(esc).join(', ')}.` : ''}
          ${u.sinCupo.length ? ` <b>Ya no cupieron</b> (el cupo es de ${t.maxParejas}): ${u.sinCupo.map(esc).join(', ')}.` : ''}
          ${u.incompletas.length ? ` Sin pareja todavía: ${u.incompletas.map(esc).join(', ')}.` : ''}</p>` : ''}
      </div>` : t.estado === 'grupos' && operar() ? `<div class="caja-config"><h3>Inscribir una pareja tarde</h3>
        <p class="poco">${t.tipo === 'liga' ? 'La liga ya empezó. Entra a una división y juega contra todas: un partido por jornada desde la que viene; si las jornadas no alcanzan, se agregan al final y la liguilla se recorre.'
          : 'El torneo ya empezó. Entra a un grupo y se le acomodan sus partidos contra todas las de ese grupo en los turnos que faltan; si no caben, el día se alarga.'} Lo ya jugado no se toca.</p>
        <input class="campo" id="alta-nombres" placeholder="Ana Ruiz y Beto Luna" autocomplete="off">
        <div class="fila-config"><span>${t.tipo === 'liga' ? 'División' : 'Grupo'}</span><select class="campo corto" id="alta-grupo">
          ${t.grupos.map((g) => `<option value="${g.numero}">${g.letra} · ${nParejas(g.parejas.length)}</option>`).join('')}</select>
          <button class="btn btn-ambar" data-t="alta">Inscribir</button></div>
      </div>` : ''}
      <div class="caja-config"><h3>${t.tipo === 'liga' ? '¿Cómo armar las divisiones?' : '¿Cómo armar los grupos?'}</h3>
        ${t.estructura.elegida ? `<p class="poco">${t.estructura.elegida.grupos} grupos ${tamanos(t.estructura.elegida.tam)} (se cambia en «1 · Armar»).${t.sinGrupo ? ` <b>${nParejas(t.sinGrupo)} sin grupo.</b>` : ''}</p>
          ${enIns ? `<button class="opcion-grupos" data-t="grupos" data-v="nivel"><b>Parejos por nivel (serpentina)</b>
              <small>La mejor pareja al grupo A, la 2.ª al B… y de regreso. Ningún grupo queda «de la muerte».</small></button>
            <button class="opcion-grupos" data-t="grupos" data-v="azar"><b>Sorteo</b><small>Al azar. Cada vez que lo tocas sale otro sorteo.</small></button>
            <p class="poco">Después puedes mover cualquier pareja a mano con su lista de «Grupo».</p>` : ''}`
          : '<p class="poco">Con 6 parejas o más se pueden armar los grupos.</p>'}
        ${t.grupos.length ? `<div class="grupos-torneo">${t.grupos.map((g) => `
          <div class="grupo-torneo"><b>Grupo ${g.letra}</b>
            ${g.parejas.map((p) => `<span>${esc(p.nombre)} <small>${'★'.repeat(p.nivel)}</small></span>`).join('')}</div>`).join('')}</div>` : ''}
      </div>
    </div>
  </div>`;
}

/* ── Paso 3 · Premios y costo-beneficio ────────────────────────────────── */

function htmlPremios(t) {
  const edita = operar() && t.estado !== 'cerrado' && t.estado !== 'cancelado';
  const d = t.dineroLleno;
  const est = t.estructuraLleno.elegida;
  const dis = edita ? '' : 'disabled';
  const quita = (lista, k) => (edita ? `<button class="btn btn-chico btn-quitar" data-t="quitar" data-lista="${lista}" data-k="${k}" aria-label="Quitar">✕</button>` : '');

  const cajaIncluye = `<div class="caja-config"><h3>💵 La inscripción</h3>
    <div class="fila-config"><span>Cuota por pareja</span>${dinero('cuota', t.cuota, dis)}</div>
    <h4>🎁 Qué incluye</h4>
    <p class="poco">Escribe lo que vas a dar y lo que te cuesta a ti.</p>
    ${t.incluye.map((x, k) => `<div class="renglon-dinero"><span>${esc(x.nombre)} <small>${formatear(x.costo)} por ${x.por}</small></span>${quita('incluye', k)}</div>`).join('')}
    ${edita ? `<div class="agregar-dinero">
      <input class="campo" id="inc-nombre" placeholder="Ej. Playera">
      <label class="precio">$<input inputmode="decimal" id="inc-costo"></label>
      <select class="campo mini" id="inc-por"><option value="jugador">c/jugador</option><option value="pareja">c/pareja</option></select>
      <button class="btn btn-chico" data-t="agregar-incluye">＋</button></div>` : ''}
  </div>`;

  // Oro siempre: en una liga sin liguilla no hay copas y sus premios son los
  // lugares de la tabla; sin esto la caja de premios salía vacía, sin dónde escribirlos.
  // Con divisiones, cada una cobra su lista, como en el ranking: la A la de
  // Oro, la B la de Plata, la C (y la D) la de Bronce. El total lo suma el servidor.
  const conLiguilla = est ? est.copas.oro > 0 : t.ligaLiguilla > 0;
  const divisiones = t.tipo === 'liga' && !conLiguilla ? (est?.grupos ?? 1) : 0;
  const copasConPremio = COPAS.filter(([c], i) => {
    if (c === 'oro' || t.premios[c].length) return true;
    // La liguilla es una sola llave (paga como Oro); sin ella, una lista por división.
    if (t.tipo === 'liga') return divisiones > i;
    return !est || est.copas[c];
  });
  const tituloPremio = (c, nombre, i) => {
    if (t.tipo !== 'liga') return nombre;
    if (conLiguilla) return '🏆 Liguilla';
    if (divisiones <= 1) return '🏆 La liga (lugar en la tabla)';
    return `${['🥇', '🥈', '🥉'][i]} División ${i === 2 && divisiones > 3 ? 'C y D (cada una)' : 'ABC'[i]} · lugar en su tabla`;
  };
  const cajaPremios = `<div class="caja-config"><h3>🏆 Premios en efectivo</h3>
    ${copasConPremio.map(([c, nombre]) => `
      <span class="chip copa-${c}">${tituloPremio(c, nombre, COPAS.findIndex(([x]) => x === c))}</span>
      ${t.premios[c].map((p, k) => `<div class="fila-config"><span>${esc(p.lugar)} lugar</span>
        ${dinero(`premio:${c}:${k}`, p.monto, dis)}${quita(`premio:${c}`, k)}</div>`).join('')}
      ${edita && t.premios[c].length < 4 ? `<button class="btn btn-chico" data-t="otro-lugar" data-copa="${c}">＋ otro lugar</button>` : ''}`).join('')}
    <div class="fila-config total"><span>Total en premios</span><b>${formatear(d.premios)}</b></div>
    ${edita ? `<p class="poco">Atajo: que los premios sean un porcentaje de lo que entra con el cupo lleno.</p>
      <span class="seg">${[30, 40, 50, 60].map((p) => `<button type="button" data-t="porcentaje" data-v="${p}">${p} %</button>`).join('')}</span>` : ''}
  </div>`;

  const cajaOtros = `<div class="caja-config"><h3>🧾 Otros gastos</h3>
    ${t.otros.map((x, k) => `<div class="renglon-dinero"><span>${esc(x.nombre)}</span><b>${formatear(x.monto)}</b>${quita('otros', k)}</div>`).join('')}
    ${edita ? `<div class="agregar-dinero">
      <input class="campo" id="otro-nombre" placeholder="Ej. Trofeos">
      <label class="precio">$<input inputmode="decimal" id="otro-monto"></label>
      <button class="btn btn-chico" data-t="agregar-otro">＋</button></div>` : ''}
    <label class="interruptor-config"><span>Contar la renta de las canchas que no se cobra
      <small>${formatear(d.renta)} con tus precios de canchas (sólo lo reservado, por hora).</small></span>
      <input type="checkbox" data-ajuste-check="contarRenta" ${t.contarRenta ? 'checked' : ''} ${dis}></label>
    <h4>🍺 Lo que deja el bar</h4>
    <div class="fila-config"><span>Consumo promedio por jugador</span>${dinero('consumoPersona', t.consumoPersona, dis)}</div>
    <div class="fila-config"><span>Margen de ganancia</span>
      <label class="precio"><input inputmode="numeric" data-ajuste="margen" value="${t.margen}" ${dis}>%</label></div>
    <p class="poco">Es un estimado. Cuando haya torneos cerrados, saldrá del consumo real de sus cuentas.</p>
  </div>`;

  const r = (txt, v, clase = '') => `<tr class="${clase}"><td>${txt}</td><td>${formatear(v)}</td></tr>`;
  const queEs = t.tipo === 'liga' ? 'la liga' : 'el torneo';
  const cajaCuentas = `<div class="caja-config"><h3>Las cuentas ${t.tipo === 'liga' ? 'de la liga' : 'del torneo'} (${nParejas(d.parejas)})</h3>
    <table class="tabla-torneo cuentas"><tbody>
      ${r('Inscripciones', d.ingresos, 'fuerte')}
      ${r(`− Lo que incluye${t.incluye.length ? ` (${t.incluye.map((x) => esc(x.nombre)).join(', ')})` : ''}`, d.incluido)}
      ${r('− Premios en efectivo', d.premios)}
      ${r('− Otros gastos', d.otros)}
      ${t.contarRenta ? r('− Renta de canchas que no se cobra', d.renta) : ''}
      ${r(t.tipo === 'liga' ? '= Queda de la liga' : '= Queda del torneo', d.utilidad, 'fuerte')}
      ${r(`+ Ganancia estimada del bar (${d.jugadores} jugadores × ${formatear(t.consumoPersona)} × ${t.margen} %)`, d.bar)}
      ${r(t.tipo === 'liga' ? '= Lo que deja la liga' : '= Lo que deja el fin de semana', d.total, 'fuerte')}
    </tbody></table>
    <p class="poco">${d.equilibrio == null
      ? `<b>Ojo:</b> la cuota no alcanza ni para lo que incluye la inscripción; ${queEs} pierde con cualquier número de parejas.`
      : `<b>Punto de equilibrio:</b> con <b>${nParejas(d.equilibrio)}</b> ${queEs} deja de perder (sin contar el bar).`}</p>
  </div>`;

  const cajaEscenarios = `<div class="caja-config"><h3>¿Y si se inscriben más o menos?</h3>
    <div class="tabla-desliza"><table class="tabla-torneo"><thead><tr><th>Parejas</th><th>Entra</th><th>Cuesta</th><th>Torneo</th><th>Con el bar</th></tr></thead>
    <tbody>${t.escenarios.map((e) => `<tr class="${e.cupo ? 'resaltado' : ''}">
      <td>${e.parejas}${e.actual ? ' <small>(hoy)</small>' : ''}${e.cupo ? ' <small>(cupo)</small>' : ''}</td>
      <td>${formatear(e.ingresos)}</td><td>${formatear(e.costos)}</td>
      <td>${resultado(e.utilidad)}</td><td>${resultado(e.total)}</td></tr>`).join('')}</tbody></table></div>
    <p class="poco">Los premios se quedan igual aunque se inscriban menos: por eso conviene anunciar «premios garantizados a partir de ${d.equilibrio ?? '…'} parejas», o usar el atajo de porcentaje.</p>
  </div>`;

  return `<div class="resumen-semana">
      <div><b>${formatear(d.ingresos)}</b><small>entra por inscripciones (${d.parejas} × ${formatear(t.cuota)})</small></div>
      <div><b>${formatear(d.costos)}</b><small>cuesta ${t.tipo === 'liga' ? 'la liga' : 'el torneo'}</small></div>
      <div><b class="${d.utilidad < 0 ? 'pierde' : 'gana'}">${formatear(d.utilidad)}</b><small>queda ${t.tipo === 'liga' ? 'de la liga' : 'del torneo'}</small></div>
      <div><b>${formatear(d.total)}</b><small>con lo que dejaría el bar (estimado)</small></div>
    </div>
    <p class="poco">Las cuentas son con el cupo lleno (${nParejas(t.maxParejas)}). La tabla de abajo enseña qué pasa con menos.</p>
    <div class="tres-cajas">${cajaIncluye}${cajaPremios}${cajaOtros}</div>
    <div class="dos-cajas cuentas-torneo">${cajaCuentas}${cajaEscenarios}</div>`;
}

function resultado(c) {
  return c < 0 ? `<span class="chip chip-pala">pierde ${formatear(-c)}</span>` : `<span class="chip chip-juego">gana ${formatear(c)}</span>`;
}

/* ── Toques ────────────────────────────────────────────────────────────── */

async function mandar(ruta, cuerpo, ok) {
  try {
    const r = await api.enviar(ruta, cuerpo);
    if (r.torneo) T.torneo = r.torneo;
    T.lista = (await api.obtener('/api/torneos')).torneos;
    if (ok) avisar(ok);
    repintar();
    return r;
  } catch (e) {
    avisar(e.message, true);
    // Lo rechazado no se queda escrito («9 / 9» de un empate): se vuelve a pintar lo guardado.
    repintar();
    return null;
  }
}

const ajustar = (cambios, ok = null) => mandar(`/api/torneos/${T.torneo.id}/ajustes`, cambios, ok);

async function abrirCuentaDe(cuentaId) {
  try { const { cuenta } = await api.cuenta(cuentaId); alAbrirCuenta?.(cuenta); } catch (err) { avisar(err.message, true); }
}

async function alTocar(e) {
  const b = e.target.closest('[data-t]');
  if (!b || b.disabled) return;
  const que = b.dataset.t, id = Number(b.dataset.id);
  const t = T.torneo;

  if (que === 'reintentar') { T.error = null; T.lista = null; repintar(); return cargar(); }
  if (que === 'nuevo') { T.creando = true; T.borrador = null; return repintar(); }
  if (que === 'cancelar-nuevo') { T.creando = false; return repintar(); }
  if (que === 'set') {
    const v = b.dataset.v;
    T.borrador[b.dataset.campo] = v === 'true' ? true : v === 'false' ? false : isNaN(Number(v)) ? v : Number(v);
    return repintar();
  }
  if (que === 'cancha') {
    const n = Number(b.dataset.v);
    if (T.creando) {
      const c = T.borrador.canchas;
      T.borrador.canchas = c.includes(n) ? c.filter((x) => x !== n) : [...c, n].sort();
      return repintar();
    }
    const c = t.canchas;
    return ajustar({ canchas: c.includes(n) ? c.filter((x) => x !== n) : [...c, n].sort() });
  }
  if (que === 'crear') {
    const x = T.borrador;
    if (!x.nombre.trim()) return avisar('Escribe el nombre del torneo.', true);
    const hecho = await mandar('/api/torneos', { ...x, fecha2: x.tipo !== 'liga' && x.dosDias ? x.fecha2 : null },
      x.tipo === 'liga' ? 'Liga creada. Ahora inscribe las parejas.' : 'Torneo creado. Ahora inscribe las parejas.');
    if (hecho) { T.creando = false; T.paso = 'inscripcion'; T.ultimo = null; }
    return repintar();
  }
  if (que === 'abrir') return abrirTorneo(id);
  if (que === 'volver') { T.torneo = null; return cargar(null, { cerrar: true }); }
  if (que === 'paso') { T.paso = b.dataset.v; return repintar(); }

  if (que === 'ajuste') {
    const v = b.dataset.v, campo = b.dataset.campo;
    if (campo === 'dosDias') {
      // Pasar las copas a otro día: de fábrica, el día siguiente a las 10.
      if (v === 'false') return ajustar({ fecha2: null });
      const [a, m, d] = t.fecha1.split('-').map(Number);
      return ajustar({ fecha2: new Date(a, m - 1, d + 1).toLocaleDateString('sv-SE'), inicio2: 600 });
    }
    return ajustar({ [campo]: Number(v) });
  }
  if (que === 'estructura') {
    // Tocar la que ya está marcada no cambia nada (antes tiraba el rol y soltaba las canchas).
    if ((t.estructura.elegida ?? t.estructuraLleno.elegida)?.grupos === Number(b.dataset.v)) return;
    return ajustar({ grupos: Number(b.dataset.v) }, 'Listo: así se arma el torneo');
  }
  if (que === 'cancelar-torneo') {
    const motivo = await pedirTexto('Cancelar el torneo', '¿Por qué se cancela?', { sugerencias: ['Lluvia', 'No se juntaron suficientes parejas', 'Se cambió de fecha'] });
    if (motivo) { await mandar(`/api/torneos/${t.id}/cancelar`, { motivo }, 'Torneo cancelado'); T.torneo = null; return cargar(null, { cerrar: true }); }
    return;
  }

  if (que === 'inscribir') {
    const texto = $('torneo-parejas').value.trim();
    if (!texto) return avisar('Escribe o pega las parejas, una por renglón.', true);
    const r = await mandar(`/api/torneos/${t.id}/parejas`, { texto }, null);
    if (r) {
      T.ultimo = r;
      $('torneo-parejas').value = '';
      repintar();
      avisar(r.agregadas.length ? `${nParejas(r.agregadas.length)} inscritas` : 'No se inscribió ninguna nueva', !r.agregadas.length);
    }
    return;
  }
  if (que === 'renombrar') {
    const p = t.parejas.find((x) => x.id === id);
    const nuevo = await pedirTexto('Corregir la pareja', 'Los dos nombres, con «y» en medio', { valor: p.nombre });
    if (!nuevo) return;
    const [j1, ...resto] = nuevo.split(/\s+y\s+|\s*\/\s*/i);
    return mandar(`/api/torneos/${t.id}/pareja`, { parejaId: id, jugador1: j1, jugador2: resto.join(' ') }, 'Nombres corregidos');
  }
  if (que === 'alta') {
    const nombres = $('alta-nombres').value.trim();
    if (!nombres) return avisar('Escribe los dos nombres, con «y» en medio.', true);
    const r = await mandar(`/api/torneos/${t.id}/alta`, { nombres, grupo: Number($('alta-grupo').value) }, null);
    if (r?.alta) {
      const x = r.alta;
      avisar(`${x.nombre} ya está dentro: ${x.partidos} partidos${x.regalados ? ` (y ${x.regalados === 1 ? 'uno ya ganado 11–0: esa pareja se retiró' : `${x.regalados} ya ganados 11–0: esas parejas se retiraron`})` : ''}${x.turnosNuevos ? (t.tipo === 'liga' ? ', con un turno más en cada jornada (acaban más tarde)' : `, ${x.turnosNuevos} en turnos nuevos al final (el día acaba más tarde)`) : ''}${x.jornadasNuevas ? `, con ${x.jornadasNuevas} ${x.jornadasNuevas === 1 ? 'jornada nueva' : 'jornadas nuevas'} al final` : ''}. Revisa el rol y cóbrale su inscripción.`);
    }
    return;
  }
  if (que === 'suplente') {
    const p = t.parejas.find((x) => x.id === id);
    const nuevo = await pedirTexto(`Suplente en «${p.nombre}»`,
      'Escribe cómo queda la pareja, con «y» en medio. Lo que ya jugaron se queda a nombre de quien lo jugó; lo que falta lo juega la pareja nueva.', { valor: p.nombre });
    if (!nuevo || nuevo.trim() === p.nombre) return;
    const [j1, ...resto] = nuevo.split(/\s+y\s+|\s*\/\s*/i);
    return mandar(`/api/torneos/${t.id}/pareja`, { parejaId: id, jugador1: j1, jugador2: resto.join(' '), suplente: true }, 'Suplente anotado: lo ya jugado no cambia de dueño');
  }
  if (que === 'retirar' || que === 'regreso-pareja') {
    const p = t.parejas.find((x) => x.id === id);
    if (que === 'regreso-pareja') return mandar(`/api/torneos/${t.id}/retirar`, { parejaId: id, regreso: true }, `${p.nombre} regresó: sus partidos vuelven a quedar pendientes`);
    if (await confirmar(`${esc(p.nombre)} se retira`,
      `Los partidos que le faltan se dan por ganados al rival <b>11–0</b> (cuentan para la tabla, no para el ranking), y ya no clasifica a ${t.tipo === 'liga' ? 'la liguilla' : 'las copas'}. Lo que ya jugó se queda. Su cuenta no se toca.<br><br>Si sólo falta uno de los dos, mejor usa «🔁 Suplente».`, 'Se retira')) {
      return mandar(`/api/torneos/${t.id}/retirar`, { parejaId: id }, `${p.nombre} se retiró`);
    }
    return;
  }
  if (que === 'posponer') {
    const j = Number(b.dataset.v);
    if (await confirmar(`Posponer la jornada ${j}`,
      `La jornada ${j} y todas las que siguen${t.ligaLiguilla ? ' (y la liguilla)' : ''} se recorren ${t.ligaCada === 7 ? 'una semana' : `${t.ligaCada} días`}. Las canchas de las fechas viejas quedan libres y se apartan las nuevas.`, 'Posponer')) {
      return mandar(`/api/torneos/${t.id}/posponer`, { jornada: j }, `Jornada ${j} pospuesta: revisa las fechas nuevas y avisa en el grupo`);
    }
    return;
  }
  if (que === 'baja') {
    const p = t.parejas.find((x) => x.id === id);
    const aviso = p.cuentaId ? ' Su cuenta sigue abierta para lo que hayan consumido, pero sin la inscripción.' : '';
    if (await confirmar('Dar de baja', `¿Quitar a ${esc(p.nombre)} del torneo?${aviso}`, 'Quitar')) {
      return mandar(`/api/torneos/${t.id}/baja`, { parejaId: id }, `${p.nombre} salió del torneo`);
    }
    return;
  }
  if (que === 'cobrar') {
    const r = await mandar(`/api/torneos/${t.id}/cuenta`, { parejaId: id }, null);
    if (r?.cuentaId) return abrirCuentaDe(r.cuentaId);
    return;
  }
  if (que === 'cuenta') return abrirCuentaDe(id);
  if (que === 'grupos') return mandar(`/api/torneos/${t.id}/grupos`, { modo: b.dataset.v }, t.tipo === 'liga' ? 'Divisiones armadas' : 'Grupos armados');

  if (que === 'agregar-incluye') {
    const nombre = $('inc-nombre').value.trim();
    const costo = aCentavos($('inc-costo').value || '0');
    if (!nombre) return avisar('Escribe qué incluye. Por ejemplo: Playera.', true);
    if (costo == null) return avisar('Ese costo no se entiende. Escribe sólo números, por ejemplo 150.', true);
    return ajustar({ incluye: [...t.incluye, { nombre, costo, por: $('inc-por').value }] });
  }
  if (que === 'agregar-otro') {
    const nombre = $('otro-nombre').value.trim();
    const monto = aCentavos($('otro-monto').value || '0');
    if (!nombre) return avisar('Escribe el gasto. Por ejemplo: Pelotas nuevas.', true);
    if (monto == null) return avisar('Esa cantidad no se entiende. Escribe sólo números, por ejemplo 600.', true);
    return ajustar({ otros: [...t.otros, { nombre, monto }] });
  }
  if (que === 'otro-lugar') {
    const c = b.dataset.copa;
    const premios = structuredClone(t.premios);
    premios[c].push({ lugar: `${premios[c].length + 1}.º`, monto: 0 });
    return ajustar({ premios });
  }
  if (que === 'quitar') {
    const [lista, copa] = b.dataset.lista.split(':');
    const k = Number(b.dataset.k);
    if (lista === 'premio') {
      const premios = structuredClone(t.premios);
      premios[copa].splice(k, 1);
      return ajustar({ premios });
    }
    return ajustar({ [lista]: t[lista].filter((_, i) => i !== k) });
  }
  if (que === 'generar-rol') {
    if (t.rol && !(await confirmar('Volver a generar', `Se arma de nuevo ${t.tipo === 'liga' ? 'el calendario completo' : 'el rol completo'}. ¿Seguimos?`, 'Generar'))) return;
    return mandar(`/api/torneos/${t.id}/rol`, {}, `${t.tipo === 'liga' ? 'Calendario listo: las canchas de cada jornada' : 'Rol listo: las canchas'} quedaron apartadas en la agenda`);
  }
  if (que === 'empezar') {
    // Empezarlo otro día apunta una hora real absurda («vamos 310 min tarde»).
    const hoy = new Date().toLocaleDateString('sv-SE');
    const otroDia = hoy !== t.fecha1 ? `<br><br><b>Ojo: el torneo es el ${esc(t.fechaTexto)}, y hoy es otro día.</b>` : '';
    if (!(await confirmar('Empezar el torneo', `Arranca el turno 1 ahora. Desde aquí, la hora de los turnos se recorre con la hora real.${otroDia}${t.pagaron < t.inscritas ? `<br><br>Ojo: ${t.inscritas - t.pagaron} parejas no han pagado la inscripción (se puede cobrar después).` : ''}`, '▶ Empezar'))) return;
    const r = await mandar(`/api/torneos/${t.id}/empezar`, {}, '▶ ¡A jugar! Turno 1');
    if (r) { T.paso = 'vivo'; repintar(); }
    return;
  }
  if (que === 'turno') {
    const delta = Number(b.dataset.v);
    const actual = t.juego.lista[t.turnoActual - 1];
    const faltan = actual.partidos.filter((p) => !p.jugado).length;
    if (delta > 0 && faltan && !(await confirmar('Siguiente turno', `En el turno ${actual.numero} ${faltan === 1 ? 'falta 1 marcador' : `faltan ${faltan} marcadores`}. Se pueden capturar después. ¿Pasamos al turno ${actual.numero + 1}?`, 'Siguiente turno'))) return;
    return mandar(`/api/torneos/${t.id}/turno`, { delta }, delta > 0 ? `Turno ${t.turnoActual + 1}` : null);
  }
  if (que === 'sel') {
    if (!operar()) return;
    const pid = Number(b.dataset.id);
    if (T.sel == null) { T.sel = pid; return repintar(); }
    if (T.sel === pid) { T.sel = null; return repintar(); }
    // Tocar otro partido: se intercambian.
    const destino = [...(t.rol?.partidos ?? []), ...(t.copas?.partidos ?? [])].find((p) => p.id === pid);
    const mover = T.sel; T.sel = null;
    return mandar(`/api/torneos/${t.id}/mover`, { partidoId: mover, turno: destino.turno, cancha: destino.cancha }, 'Partidos intercambiados');
  }
  if (que === 'hueco') {
    if (T.sel == null) return;
    const mover = T.sel; T.sel = null;
    return mandar(`/api/torneos/${t.id}/mover`, { partidoId: mover, turno: Number(b.dataset.turno), cancha: Number(b.dataset.cancha) }, 'Partido movido');
  }
  if (que === 'soltar') { T.sel = null; return repintar(); }
  if (que === 'rehacer') return rehacerVentana(t);
  if (que === 'desempatar') return desempateVentana(t, Number(b.dataset.grupo));
  if (que === 'plan') {
    const campo = b.dataset.campo, v = Number(b.dataset.v);
    const aviso = t.rol && t.estado === 'inscripcion' && campo.endsWith('1') ? ' (el rol se vuelve a generar)' : '';
    return ajustar({ [campo]: v }, `Listo: ${campo.startsWith('minutos') ? `turnos de ${v} min` : `empieza a las ${textoHora(v)}`}${aviso}`);
  }
  if (que === 'armar-copas') {
    const r = await mandar(`/api/torneos/${t.id}/copas`, {},
      `${t.tipo === 'liga' ? 'Liguilla armada' : 'Copas armadas'}: las canchas de ese día quedaron apartadas en la agenda`);
    if (r) { T.paso = 'copas'; repintar(); }
    return;
  }
  if (que === 'deshacer-copas') {
    if (!(await confirmar('Deshacer las copas', 'Se regresa a los grupos para corregir algún marcador. Las copas se vuelven a armar después.', 'Deshacer'))) return;
    const r = await mandar(`/api/torneos/${t.id}/deshacer-copas`, {}, 'De regreso en los grupos');
    if (r) { T.paso = 'grupos'; repintar(); }
    return;
  }
  if (que === 'empezar-copas') {
    const hoy = new Date().toLocaleDateString('sv-SE');
    const otroDia = t.horario?.dia2?.fecha && hoy !== t.horario.dia2.fecha
      ? `<br><br><b>Ojo: ${t.tipo === 'liga' ? 'la liguilla' : 'las copas'} son el ${esc(t.horario.dia2.fecha.split('-').reverse().join('/'))}, y hoy es otro día.</b>` : '';
    if (!(await confirmar(t.tipo === 'liga' ? 'Empezar la liguilla' : 'Empezar las copas', `Arranca el turno 1 ahora y se apunta la hora real.${otroDia}`, '▶ Empezar'))) return;
    const r = await mandar(`/api/torneos/${t.id}/empezar-copas`, {}, t.tipo === 'liga' ? '▶ ¡Arranca la liguilla!' : '▶ ¡Arrancan las copas!');
    if (r) { T.paso = 'vivo'; repintar(); }
    return;
  }
  if (que === 'cerrar') {
    if (!(await confirmar(t.tipo === 'liga' ? 'Cerrar la liga' : 'Cerrar el torneo', 'Quedan los campeones y la lista de premios para entregar.', '🏁 Cerrar'))) return;
    return mandar(`/api/torneos/${t.id}/cerrar`, {}, `🏁 ${t.tipo === 'liga' ? 'Liga cerrada' : 'Torneo cerrado'}. ¡Felicidades a los campeones!`);
  }
  if (que === 'niveles') {
    const r = await mandar(`/api/torneos/${t.id}/niveles`, {}, null);
    if (r) avisar(r.cambiaron ? `${nParejas(r.cambiaron)} con nivel nuevo. Vuelve a armar los grupos para que queden parejos.` : 'Los niveles ya estaban como dice el ranking');
    return;
  }
  if (que === 'ir-ranking') return irARanking();
  if (que === 'abrir-tele') { window.open(urlTele(t, b.dataset.v), '_blank'); return; }
  if (que === 'qr-tele') return qrTele(t, b.dataset.v);

  if (que === 'porcentaje') {
    return mandar(`/api/torneos/${t.id}/premios-sugeridos`, { pct: Number(b.dataset.v), conCupo: true },
      `Premios = ${b.dataset.v} % de las inscripciones, en pesos cerrados`);
  }
}

async function alCambiar(e) {
  const el = e.target;
  const t = T.torneo;

  // Formulario de «Nuevo torneo»: se guarda en el borrador, todavía no en el servidor.
  if (el.dataset.campoT && T.borrador && T.creando) {
    const c = el.dataset.campoT;
    T.borrador[c] = ['inicio1', 'inicio2', 'maxParejas'].includes(c) ? Number(el.value) : el.value;
    // Las copas, al día siguiente de los grupos (antes se quedaban en la
    // fecha de fábrica y salía «las copas no pueden ser antes que los grupos»).
    if (c === 'fecha1' && T.borrador.dosDias) {
      const [a, m, d] = el.value.split('-').map(Number);
      T.borrador.fecha2 = new Date(a, m - 1, d + 1).toLocaleDateString('sv-SE');
      return repintar();
    }
    // Sin redibujar: el «change» llega justo al tocar otro botón y se perdía ese toque.
    return;
  }
  if (el.dataset.dinero) {
    const v = aCentavos(el.value || '0');
    if (v == null) { avisar('Esa cantidad no se entiende. Escribe sólo números, por ejemplo 1200.', true); return repintar(); }
    const campo = el.dataset.dinero;
    if (T.creando) { T.borrador[campo] = v; return; }
    if (campo.startsWith('premio:')) {
      const [, copa, k] = campo.split(':');
      const premios = structuredClone(t.premios);
      premios[copa][Number(k)].monto = v;
      return ajustar({ premios });
    }
    return ajustar({ [campo]: v });
  }
  if (!t) return;
  if (el.dataset.ajuste) {
    const c = el.dataset.ajuste;
    const v = ['nombre', 'fecha1', 'fecha2'].includes(c) ? el.value
      : c.startsWith('meta') && el.value === '' ? null : Number(el.value);
    return ajustar({ [c]: v });
  }
  if (el.dataset.ajusteCheck) return ajustar({ [el.dataset.ajusteCheck]: el.checked });
  if (el.dataset.consulta !== undefined) { T.consulta = el.value; return repintar(); }
  if (el.dataset.marcador) {
    // Se manda cuando están los dos puntos (o los dos vacíos, para borrar).
    const pid = el.dataset.marcador;
    const a = document.querySelector(`[data-marcador="${pid}"][data-lado="a"]`).value.trim();
    const b = document.querySelector(`[data-marcador="${pid}"][data-lado="b"]`).value.trim();
    if ((a === '') !== (b === '')) {
      // Antes no pasaba nada en silencio y el servidor seguía con el marcador viejo.
      const p = [...(t.rol?.partidos ?? []), ...(t.copas?.partidos ?? [])].find((x) => x.id === Number(pid));
      if (p?.jugado) avisar('Para borrar un marcador, borra los dos lados.', true);
      return;
    }
    return mandar(`/api/torneos/${t.id}/marcador`, { partidoId: Number(pid), puntosA: a, puntosB: b }, null);
  }
  if (el.dataset.nivel) return mandar(`/api/torneos/${t.id}/pareja`, { parejaId: Number(el.dataset.nivel), nivel: Number(el.value) }, null);
  if (el.dataset.grupo) {
    return mandar(`/api/torneos/${t.id}/pareja`, { parejaId: Number(el.dataset.grupo), grupo: el.value ? Number(el.value) : null }, null);
  }
}


/* ── Paso 4 · El rol ───────────────────────────────────────────────────── */

const nombreCancha = (c) => esc(config().canchas[c - 1]?.nombre ?? `Cancha ${c}`);
const hora = (m) => (m == null ? '' : textoHora(m));

function htmlRol(t) {
  const enIns = t.estado === 'inscripcion' && operar();
  if (!t.rol) {
    const liga = t.tipo === 'liga';
    const listo = t.estructura.elegida && !t.sinGrupo && t.grupos.length >= (liga ? 1 : 2);
    return `<div class="vacio"><div class="vacio-icono">🗓</div><div class="vacio-titulo">Todavía no hay ${liga ? 'calendario' : 'rol'}</div>
      <div class="vacio-nota">${listo
        ? (liga ? 'RESTA arma las jornadas: todos contra todos en su división, un partido por pareja cada jornada, y aparta las canchas de cada fecha en la agenda.'
          : 'RESTA acomoda los partidos de los grupos en turnos y canchas para que nadie espere de más ni juegue dos seguidos, y aparta las canchas en la agenda.')
        : `Primero inscribe las parejas y ${liga ? 'acomódalas en su división' : 'arma los grupos'} (paso 2).`}</div>
      ${listo && enIns ? `<button class="btn btn-ambar" data-t="generar-rol" style="margin-top:12px">Generar ${liga ? 'el calendario' : 'el rol'}</button>` : ''}</div>`;
  }
  const r = t.rol;
  const espera = r.esperaMax * t.minutos1;
  const ultimo = r.lista[r.lista.length - 1];
  const sel = T.sel;
  const vivo = t.estado === 'grupos';
  if (t.tipo === 'liga') return htmlCalendarioLiga(t, r, enIns, vivo, sel, ultimo);
  return `<div class="resumen-semana">
      <div><b>${r.partidos.length}</b><small>partidos en ${r.turnos} turnos de ${t.minutos1} min</small></div>
      <div><b>${hora(ultimo.hora + t.minutos1)}</b><small>terminan los grupos${r.atraso > 0 ? ` (vamos ${r.atraso} min tarde)` : ''}</small></div>
      <div><b>${espera} min</b><small>la espera más larga${r.quienEsperaMas ? ` (${esc(r.quienEsperaMas)})` : ''}</small></div>
      <div><b>${r.seguidos}</b><small>${r.seguidos === 1 ? 'vez que alguien juega' : 'veces que alguien juega'} dos seguidos</small></div>
    </div>
    <div class="retas-arriba">
      ${enIns ? '<button class="btn btn-ambar" data-t="empezar">▶ Empezar el torneo</button><button class="btn" data-t="generar-rol">↻ Volver a generar</button>' : ''}
      ${vivo && operar() ? '<button class="btn" data-t="rehacer">🛠 Se descompuso / se liberó una cancha</button>' : ''}
    </div>
    <p class="poco">${operar()
      ? (sel ? '<b>Toca otro partido para intercambiarlos, o un lugar libre para moverlo ahí.</b> <button class="btn btn-chico" data-t="soltar">Cancelar</button>'
        : 'Para cambiar un partido de turno o de cancha, tócalo y luego toca a dónde va. Los que ya tienen marcador no se mueven.')
      : 'Así va el rol. Los cambios los hace caja.'}</p>
    <div class="tabla-desliza"><table class="rol-torneo">
      <thead><tr><th>Turno</th>${columnas(t, r.partidos).map((c) => `<th>${nombreCancha(c)}</th>`).join('')}</tr></thead>
      <tbody>${r.lista.map((k) => filaRol(t, k, undefined, columnas(t, r.partidos))).join('')}
        ${sel ? filaRol(t, { numero: r.turnos + 1, hora: ultimo.hora + t.minutos1, plan: null, real: null, partidos: [] }, undefined, t.canchas) : ''}
      </tbody></table></div>
    ${htmlPorPareja(t)}`;
}

/** El primer día de cada pareja: a qué hora llega, a qué hora se va y cuánto espera. */
function htmlPorPareja(t) {
  const lista = t.rol.porPareja;
  if (!lista) return '';
  return `<div class="caja-config"><h3>El día de cada pareja (si todo sale bien)</h3>
    <p class="poco">Para mandarles su hora: así nadie llega dos horas antes ni se va antes de su último partido.</p>
    <div class="tabla-desliza"><table class="tabla-torneo">
      <thead><tr><th>Pareja</th><th>Grupo</th><th>Llega</th><th>Juega en los turnos</th><th>Se va</th><th>Espera más larga</th></tr></thead>
      <tbody>${lista.map((p) => `<tr><td>${esc(p.nombre)}</td><td>${p.grupo ? String.fromCharCode(64 + p.grupo) : ''}</td>
        <td><b>${textoHora(p.llega)}</b></td><td>${p.turnos.join(', ')}</td><td>${textoHora(p.seVa)}</td>
        <td>${p.esperaMax ? `${p.esperaMax} min` : 'ninguna'}</td></tr>`).join('')}</tbody></table></div></div>`;
}

/**
 * Las columnas del rol: las canchas del torneo MÁS las que tengan partidos.
 * Después de «se descompuso una cancha» la quitada ya no es del torneo, pero
 * lo que se jugó ahí no puede desaparecer de la tabla (se veían 37 de 40).
 */
function columnas(t, partidos) {
  return [...new Set([...t.canchas, ...partidos.map((p) => p.cancha)])].filter(Boolean).sort((a, b) => a - b);
}

function filaRol(t, k, vivo = t.estado === 'grupos', cols = t.canchas) {
  const actual = vivo && k.numero === t.turnoActual;
  const pasado = vivo && k.numero < t.turnoActual;
  const horaTxt = k.real != null ? `${hora(k.real)} <small>empezó</small>`
    : k.plan != null && k.hora !== k.plan ? `${hora(k.hora)} <small>era ${hora(k.plan)}</small>` : hora(k.hora);
  return `<tr class="${actual ? 'actual' : ''} ${pasado ? 'pasado' : ''}">
    <th><b>${k.numero}</b><span>${horaTxt}</span></th>
    ${cols.map((c) => {
      const p = k.partidos.find((x) => x.cancha === c);
      if (!p) {
        return `<td>${T.sel ? `<button class="hueco-rol" data-t="hueco" data-turno="${k.numero}" data-cancha="${c}">aquí</button>` : '<span class="poco">—</span>'}</td>`;
      }
      return `<td><button class="partido-rol ${p.jugado ? 'jugado' : ''} ${T.sel === p.id ? 'sel' : ''}" data-t="sel" data-id="${p.id}" ${p.jugado ? 'disabled' : ''}>
        <span class="chip chip-res">${esc(p.etiqueta ?? `Grupo ${p.letra}`)}</span>
        <span class="${p.jugado && p.puntosA > p.puntosB ? 'gano' : ''}">${esc(p.nombreA)}${p.jugado ? ` <b>${p.puntosA}</b>` : ''}</span>
        <span class="${p.jugado && p.puntosB > p.puntosA ? 'gano' : ''}">${esc(p.nombreB)}${p.jugado ? ` <b>${p.puntosB}</b>` : ''}</span>
      </button></td>`;
    }).join('')}</tr>`;
}

async function rehacerVentana(t) {
  const cfg = config();
  const sel = await ventana({
    titulo: 'Rehacer lo que falta',
    cuerpo: `<p class="texto-ventana">Los partidos sin marcador de los turnos que no han empezado se vuelven a acomodar desde el turno ${t.turnoActual + 1}, con las canchas que escojas. Lo jugado no se toca.</p>
      <div class="seg" id="rehacer-canchas">${cfg.canchas.map((c, i) => `<label class="check-cancha"><input type="checkbox" value="${i + 1}" ${t.canchas.includes(i + 1) ? 'checked' : ''} ${c.activa ? '' : 'disabled'}> ${esc(c.nombre)}</label>`).join('')}</div>`,
    botones: [{ texto: 'Cancelar', valor: null }, {
      texto: 'Rehacer', clase: 'btn-ambar',
      valor: (f) => [...f.querySelectorAll('#rehacer-canchas input:checked')].map((x) => Number(x.value)),
    }],
  });
  if (!sel) return;
  if (!sel.length) return avisar('Escoge al menos una cancha.', true);
  return mandar(`/api/torneos/${t.id}/rehacer`, { canchas: sel }, 'Rol rehecho con las canchas que quedan');
}

/* ── Paso 5 · En vivo ──────────────────────────────────────────────────── */

function htmlMarcador(p) {
  const edita = operar() && p.listo !== false;
  const lado = (l, nombre, puntos, gano) => `<div class="lado-marcador ${gano ? 'gano' : ''}"><span>${esc(nombre)}</span>
    <input class="campo puntos" inputmode="numeric" data-marcador="${p.id}" data-lado="${l}" value="${puntos ?? ''}" ${edita ? '' : 'disabled'} aria-label="Puntos de ${esc(nombre)}"></div>`;
  return `<div class="marcador-torneo ${p.jugado ? 'jugado' : ''}">
    <div class="marcador-cabeza"><b>${nombreCancha(p.cancha)}</b><span class="chip chip-res">${esc(p.etiqueta)}</span>${p.wo ? '<span class="chip chip-pala">no se jugó · retiro</span>' : p.jugado ? '<span class="chip chip-juego">✔</span>' : ''}</div>
    ${lado('a', p.nombreA, p.puntosA, p.jugado && p.puntosA > p.puntosB)}
    ${lado('b', p.nombreB, p.puntosB, p.jugado && p.puntosB > p.puntosA)}
  </div>`;
}

function htmlVivo(t) {
  const j = t.juego;
  if (!j) return '<div class="vacio"><div class="vacio-icono">🗓</div><div class="vacio-titulo">Primero genera el rol (paso 4)</div></div>';
  const consulta = htmlConsulta(t);
  if (!j.empezo) {
    const primero = j.lista[0];
    const boton = t.estado === 'copas' && operar() ? '<button class="btn btn-ambar" data-t="empezar-copas" style="margin-top:12px">▶ Empezar las copas</button>' : '';
    return `<div class="vacio"><div class="vacio-icono">▶</div><div class="vacio-titulo">${j.dia === 2 ? 'Las copas todavía no empiezan' : 'El torneo todavía no empieza'}</div>
      <div class="vacio-nota">El primer turno es a las ${hora(primero?.hora)}.${j.dia === 1 ? ' Se empieza en el paso 4 con «▶ Empezar el torneo».' : ''}</div>${boton}</div>
      <div class="dos-cajas">${htmlTurnoSiguiente(t, primero, 'Primer turno')}${consulta}</div>`;
  }
  const k = j.lista[j.actual - 1];
  const sig = j.lista[j.actual];
  const atrasados = j.lista.slice(0, j.actual - 1).flatMap((x) => x.partidos).filter((p) => !p.jugado && p.listo !== false);
  const fin = j.lista[j.lista.length - 1].hora + j.minutos;
  return `<div class="vivo-cabeza">
      ${operar() ? `<button class="btn" data-t="turno" data-v="-1" ${j.actual <= 1 ? 'disabled' : ''}>◀</button>` : ''}
      <div><h3>${j.dia === 2 ? `${t.tipo === 'liga' ? 'Liguilla' : 'Copas'} · Turno ${k.numero} de ${j.total}`
        : k.jornada ? `Jornada ${k.jornada} · ${esc(k.fechaTexto)} · Turno ${k.local} de ${t.rol.porJornada}` : `Turno ${k.numero} de ${j.total}`}</h3>
        <span class="poco">Empezó ${hora(k.real ?? k.hora)}${j.atraso > 0 ? ` · vamos <b>${j.atraso} min tarde</b>` : j.atraso < 0 ? ` · vamos ${-j.atraso} min adelantados` : ' · a tiempo'}
          · terminan ≈ <b>${hora(fin)}</b> · ${j.jugados}/${j.partidos} partidos con marcador</span></div>
      ${operar() && sig ? '<button class="btn btn-ambar" data-t="turno" data-v="1">Siguiente turno ▶</button>' : ''}
    </div>
    <div class="marcadores-torneo">${k.partidos.map(htmlMarcador).join('')}</div>
    ${atrasados.length ? `<h3 class="sub-vivo">Faltan marcadores de turnos anteriores</h3>
      <div class="marcadores-torneo">${atrasados.map(htmlMarcador).join('')}</div>` : ''}
    <div class="dos-cajas">
      ${sig ? htmlTurnoSiguiente(t, sig, 'Siguen')
        : `<div class="caja-config"><h3>Era el último turno de ${esc(j.que)}</h3><p class="poco">${j.dia === 1
          ? 'Con todos los marcadores, en «6 · Grupos» se arman las copas.'
          : 'Con las finales jugadas, en «7 · Copas» se cierra el torneo y salen los premios.'}</p></div>`}
      ${consulta}
    </div>`;
}

function htmlTurnoSiguiente(t, k, titulo) {
  if (!k) return '';
  const enCancha = new Set(k.partidos.flatMap((p) => [p.a, p.b]));
  const descansan = t.juego.dia === 1 ? t.parejas.filter((p) => p.estado === 'inscrita' && !enCancha.has(p.id)) : [];
  return `<div class="caja-config"><h3>${titulo} · turno ${k.numero}, ${hora(k.hora)}</h3>
    ${k.partidos.map((p) => `<div class="renglon-dinero"><span>${esc(p.nombreA)} <small>vs</small> ${esc(p.nombreB)}</span><small>${nombreCancha(p.cancha)} · ${esc(p.etiqueta)}</small></div>`).join('')}
    ${descansan.length ? `<p class="poco">Descansan: ${descansan.map((p) => esc(p.nombre)).join(' · ')}</p>` : ''}
  </div>`;
}

/** «¿A qué hora nos toca?»: lo que pregunta cada pareja en la barra, los dos días. */
function htmlConsulta(t) {
  const inscritas = t.parejas.filter((p) => p.estado === 'inscrita').sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const id = Number(T.consulta);
  const todos = [
    ...(t.rol?.partidos ?? []).map((p) => ({ ...p, dia: 1, etiqueta: p.etiqueta ?? `Grupo ${p.letra}`, hora: t.rol.lista[p.turno - 1]?.hora,
      // En la liga cada jornada es otro día: sin la fecha, «20:00» no dice cuándo.
      fechaTexto: t.rol.lista[p.turno - 1]?.fechaTexto })),
    ...(t.copas?.partidos ?? []).map((p) => ({ ...p, dia: 2 })),
  ];
  const suyos = id ? todos.filter((p) => p.a === id || p.b === id) : [];
  const enJuego = (p) => t.juego?.empezo && p.dia === t.juego.dia && p.turno === t.turnoActual;
  return `<div class="caja-config"><h3>¿A qué hora nos toca?</h3>
    <select class="campo" data-consulta>
      <option value="">Escoge la pareja…</option>
      ${inscritas.map((p) => `<option value="${p.id}" ${p.id === id ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}
    </select>
    ${suyos.map((p) => {
      const rival = p.a === id ? p.nombreB : p.nombreA;
      const mios = p.a === id ? p.puntosA : p.puntosB, de = p.a === id ? p.puntosB : p.puntosA;
      const estado = p.jugado ? (mios > de ? `<span class="chip chip-juego">ganó ${mios}–${de}</span>` : `<span class="chip chip-pala">perdió ${mios}–${de}</span>`)
        : enJuego(p) ? '<span class="chip chip-juego">● jugando</span>' : `<b>${p.fechaTexto ? `${esc(p.fechaTexto)}, ` : ''}${hora(p.hora)}</b>`;
      return `<div class="renglon-dinero"><span>${p.dia === 2 ? '🏆 ' : ''}${esc(p.etiqueta)} · turno ${p.turno} · ${nombreCancha(p.cancha)}<br><small>vs ${esc(rival)}</small></span>${estado}</div>`;
    }).join('')}
    ${id && t.copas && !t.copas.partidos.some((p) => p.a === id || p.b === id) && t.estado === 'copas'
      ? '<p class="poco">Si siguen ganando, su siguiente partido aparece aquí en cuanto se sepa.</p>' : ''}
  </div>`;
}

/* ── Paso 6 · Grupos ───────────────────────────────────────────────────── */

function htmlGrupos(t) {
  if (!t.rol) return '<div class="vacio"><div class="vacio-icono">📊</div><div class="vacio-titulo">Las tablas salen cuando haya rol (paso 4)</div></div>';
  return `<p class="poco">Orden: partidos ganados → diferencia de puntos → puntos a favor → duelo directo (si empatan dos) → a mano. Igual que tu Excel.</p>
    ${t.rol.empates ? '<p class="aviso-empate">⚖️ Hay parejas empatadas en todo. Decide el orden con «Desempatar» antes de armar las copas.</p>' : ''}
    ${t.estado === 'grupos' && operar() ? (() => {
      const faltan = t.rol.partidos.length - t.rol.jugados;
      return faltan || t.rol.empates
        ? `<p class="poco">${t.tipo === 'liga' ? (t.sinLiguilla ? 'La liga se cierra' : 'La liguilla se arma') : 'Las copas se arman'} cuando estén todos los marcadores${faltan ? ` (faltan ${faltan})` : ''} y sin empates.</p>`
        : t.sinLiguilla
          ? '<div class="retas-arriba"><button class="btn btn-verde" data-t="cerrar">🏁 Cerrar la liga</button></div>'
          : `<div class="retas-arriba"><button class="btn btn-ambar" data-t="armar-copas">🏆 ${t.tipo === 'liga' ? 'Armar la liguilla' : 'Armar las copas del domingo'}</button></div>`;
    })() : ''}
    <div class="grupos-tablas">${t.rol.tablas.map((g) => `
      <div class="caja-config"><h3>${t.tipo === 'liga' ? (t.rol.tablas.length > 1 ? `División ${g.letra}` : 'Tabla general') : `Grupo ${g.letra}`}</h3>
        <table class="tabla-torneo"><thead><tr><th>#</th><th>Pareja</th><th>J</th><th>G</th><th>P</th><th>PF</th><th>PC</th><th>Dif</th></tr></thead>
        <tbody>${g.filas.map((f) => `<tr class="${f.empate ? 'empate' : ''}">
          <td>${f.lugar}</td><td>${esc(f.nombre)}${f.empate ? ' <span class="chip chip-termino">empate</span>' : ''}${f.desempate && !f.empate ? ' <small>(a mano)</small>' : ''}</td>
          <td>${f.jugados}</td><td><b>${f.ganados}</b></td><td>${f.perdidos}</td><td>${f.pf}</td><td>${f.pc}</td><td>${f.dif > 0 ? '+' : ''}${f.dif}</td></tr>`).join('')}</tbody></table>
        ${operar() && g.filas.some((f) => f.empate) ? `<button class="btn btn-chico" data-t="desempatar" data-grupo="${g.numero}">⚖️ Desempatar</button>` : ''}
      </div>`).join('')}</div>`;
}

async function desempateVentana(t, grupo) {
  const filas = t.rol.tablas.find((g) => g.numero === grupo).filas.filter((f) => f.empate);
  const orden = await ventana({
    titulo: `Desempate · Grupo ${String.fromCharCode(64 + grupo)}`,
    cuerpo: `<p class="texto-ventana">Quedaron iguales en todo. Escoge en qué lugar queda cada una (lo que hayan acordado: otro partido, un volado…).</p>
      ${filas.map((f) => `<div class="fila-config"><span>${esc(f.nombre)}</span><select class="campo mini" data-pos="${f.id}">
        ${filas.map((_, k) => `<option value="${k + 1}" ${k === filas.indexOf(f) ? 'selected' : ''}>${k + 1}.º</option>`).join('')}</select></div>`).join('')}
      <div class="error-campo" id="error-desempate" hidden></div>`,
    botones: [{ texto: 'Cancelar', valor: null }, {
      texto: 'Guardar', clase: 'btn-ambar',
      valor: (f) => {
        const pos = [...f.querySelectorAll('[data-pos]')].map((x) => ({ id: Number(x.dataset.pos), k: Number(x.value) }));
        if (new Set(pos.map((x) => x.k)).size !== pos.length) {
          const e = f.querySelector('#error-desempate'); e.textContent = 'Cada pareja tiene que quedar en un lugar distinto.'; e.hidden = false;
          return undefined;
        }
        return pos.sort((a, b) => a.k - b.k).map((x) => x.id);
      },
    }],
  });
  if (orden) return mandar(`/api/torneos/${t.id}/desempate`, { orden }, 'Desempate guardado');
}

/* ── Paso 7 · Copas ────────────────────────────────────────────────────── */

function htmlCopas(t) {
  const c = t.copas;
  if (!c && t.tipo === 'liga') {
    if (t.estado === 'cerrado') return htmlPremiosFinales(t);
    const L = tamLiguilla(t.ligaLiguilla, t.inscritas);
    return `<div class="vacio"><div class="vacio-icono">🏆</div><div class="vacio-titulo">${t.sinLiguilla ? 'Esta liga no lleva liguilla' : `La liguilla (los ${L} mejores) se arma al terminar las jornadas`}</div>
      <div class="vacio-nota">${t.sinLiguilla ? `Al terminar las jornadas, en «6 · Tabla» se cierra y gana el primero de la tabla${t.grupos.length > 1 ? ' de cada división' : ''}.` : 'Con todos los marcadores, en «6 · Tabla» toca «Armar la liguilla».'}</div></div>`;
  }
  if (!c) {
    return `<div class="vacio"><div class="vacio-icono">🏆</div><div class="vacio-titulo">Las copas se arman al terminar los grupos</div>
      <div class="vacio-nota">Con todos los marcadores del primer día, en «6 · Grupos» toca «Armar las copas». RESTA cruza a los de grupos distintos y acomoda los turnos del domingo.</div></div>`;
  }
  const empezo = t.estado === 'copas' && t.turnoActual > 0;
  const fin = c.lista[c.lista.length - 1].hora + t.minutos2;
  const sel = T.sel;
  const botones = [];
  if (operar() && t.estado === 'copas') {
    if (!empezo) botones.push('<button class="btn btn-ambar" data-t="empezar-copas">▶ Empezar las copas</button>');
    if (!c.jugados) botones.push('<button class="btn" data-t="deshacer-copas">↩ Deshacer las copas</button>');
    if (c.terminadas) botones.push('<button class="btn btn-verde" data-t="cerrar">🏁 Cerrar el torneo</button>');
  }
  return `<div class="resumen-semana">
      <div><b>${c.partidos.length}</b><small>partidos en ${c.turnos} turnos de ${t.minutos2} min</small></div>
      <div><b>${hora(c.lista[0].hora)}</b><small>empiezan${t.horario?.dia2?.fecha ? ` · ${esc(t.horario.dia2.fecha.split('-').reverse().join('/'))}` : ''}</small></div>
      <div><b>${hora(fin)}</b><small>termina la final${t.meta2 != null ? ` (meta ${hora(t.meta2)})` : ''}</small></div>
      <div><b>${c.jugados}/${c.partidos.length}</b><small>con marcador</small></div>
    </div>
    ${botones.length ? `<div class="retas-arriba">${botones.join('')}</div>` : ''}
    ${t.estado === 'cerrado' ? htmlPremiosFinales(t) : ''}
    <div class="llaves-torneo">${c.llaves.map((l) => `
      <section class="caja-config llave-${l.fase}"><h3>${esc(l.nombre)}${l.campeon ? ` · 🏆 ${esc(l.campeon)}` : l.finalHora != null ? ` <small>final ≈ ${hora(l.finalHora)}</small>` : ''}</h3>
        <div class="llave" style="--r:${l.rondas.length}">${l.rondas.map((r) => `
          <div class="llave-ronda"><h4>${esc(r.nombre)}</h4>${r.partidos.map((p) => `
            <div class="llave-partido ${p.jugado ? 'jugado' : ''}">
              <small>Turno ${p.turno} · ${hora(p.hora)} · ${nombreCancha(p.cancha)}</small>
              <span class="${p.jugado && p.puntosA > p.puntosB ? 'gano' : p.a ? '' : 'por-saber'}">${esc(p.nombreA)}<b>${p.puntosA ?? ''}</b></span>
              <span class="${p.jugado && p.puntosB > p.puntosA ? 'gano' : p.b ? '' : 'por-saber'}">${esc(p.nombreB)}<b>${p.puntosB ?? ''}</b></span>
            </div>`).join('')}</div>`).join('')}</div>
      </section>`).join('')}</div>
    <div class="caja-config"><h3>${t.tipo === 'liga' ? 'El rol de la liguilla' : 'El rol de las copas'}</h3>
      <p class="poco">${operar() && t.estado === 'copas'
        ? (sel ? '<b>Toca otro partido para intercambiarlos, o un lugar libre.</b> <button class="btn btn-chico" data-t="soltar">Cancelar</button>'
          : 'Para mover un partido, tócalo y luego toca a dónde va. Una ronda nunca queda antes de la que la alimenta.')
        : 'Los marcadores se capturan en «5 · En vivo».'}</p>
      <div class="tabla-desliza"><table class="rol-torneo">
        <thead><tr><th>Turno</th>${columnas(t, c.partidos).map((k) => `<th>${nombreCancha(k)}</th>`).join('')}</tr></thead>
        <tbody>${c.lista.map((k) => filaRol(t, k, empezo, columnas(t, c.partidos))).join('')}
          ${sel ? filaRol(t, { numero: c.turnos + 1, hora: fin, plan: null, real: null, partidos: [] }, empezo) : ''}</tbody></table></div>
    </div>`;
}

/**
 * Quién se lleva qué: los premios que escribió Rosendo, con el nombre de
 * quien ganó. Lo arma el servidor (`premiosFinales`): en una liga sin
 * liguilla, cada división con SU tabla (la A con los de Oro, la B con los de
 * Plata…); antes aquí sólo se miraba la tabla de la A.
 */
function htmlPremiosFinales(t) {
  const filas = (t.premiosFinales ?? []).map((p) => `<tr><td>${esc(p.copa)}</td><td>${esc(p.lugar)}</td>
    <td>${p.pareja ? esc(p.pareja) : '<span class="poco">—</span>'}</td>
    <td>${formatear(p.monto)}${p.extra ? ` <small>${esc(p.extra)}</small>` : ''}</td></tr>`);
  return `<div class="caja-config"><h3>🏁 Terminó · los premios</h3>
    ${filas.length ? `<table class="tabla-torneo"><thead><tr><th>Copa</th><th>Lugar</th><th>Pareja</th><th>Premio</th></tr></thead><tbody>${filas.join('')}</tbody></table>`
      : '<p class="poco">No hay premios en efectivo escritos (paso 3).</p>'}
  </div>`;
}

/* ── Paso 8 · La tele ──────────────────────────────────────────────────── */

const VISTAS_TELE = [
  ['rotar', '🔄 Rotando', 'Va pasando entre el rol, los grupos y las llaves cada 15 segundos. La buena para una sola tele.'],
  ['rol', '🏓 Rol en vivo', 'El turno que se juega con sus marcadores, quién sigue y a qué hora.'],
  ['grupos', '📊 Grupos', 'Las tablas de los grupos.'],
  ['llaves', '🏆 Llaves', 'Las copas del domingo: quién va contra quién y quién va ganando.'],
];

function urlTele(t, vista) { return `/torneo-tele.html?id=${t.id}&vista=${vista}`; }

function htmlTele(t) {
  return `<p class="poco">Ábrela en cualquier tele con navegador, una computadora vieja o una tablet conectada al WiFi del bar. <b>No pide PIN</b> y no enseña nada de dinero.</p>
    <div class="vistas-tele">${VISTAS_TELE.map(([v, titulo, nota]) => `
      <div class="caja-config"><h3>${titulo}</h3><p class="poco">${nota}</p>
        <div class="retas-arriba"><button class="btn btn-ambar" data-t="abrir-tele" data-v="${v}">Abrir aquí</button>
          <button class="btn" data-t="qr-tele" data-v="${v}">Código para la tele</button></div></div>`).join('')}</div>`;
}

async function qrTele(t, vista) {
  let base = `${location.protocol}//${location.host}`;
  try {
    const red = await api.red();
    if (red?.principal?.url) base = red.principal.url.replace(/\/$/, '');
  } catch { /* se queda la de esta pantalla */ }
  const url = `${base}${urlTele(t, vista)}`;
  await ventana({
    titulo: '📺 La tele del torneo',
    cuerpo: `<div class="tele-qr">${svgQR(url)}</div><p class="url-tele"><b>${esc(url)}</b></p>
      <p class="poco">Escríbela en el navegador de la tele, o escanea el código con la tablet. Luego toca «Pantalla completa».</p>`,
    botones: [{ texto: 'Listo', clase: 'btn-ambar', valor: true }],
  });
}

/* ── Paso 9 · Ranking ──────────────────────────────────────────────────── */

function htmlRankingTorneo(t) {
  const inscritas = t.parejas.filter((p) => p.estado === 'inscrita').slice().sort((a, b) => b.nivel - a.nivel);
  return `<div class="dos-cajas">
    <div class="caja-config"><h3>El nivel de las parejas</h3>
      <p class="poco">El nivel de cada pareja es el promedio de sus dos jugadores en el ranking (los que nunca han jugado cuentan como 3 ★). Con él, «Parejos por nivel» arma grupos sin un grupo «de la muerte».</p>
      ${t.estado === 'inscripcion' && operar() ? '<div class="retas-arriba"><button class="btn btn-ambar" data-t="niveles">Poner los niveles del ranking</button></div>' : ''}
      <table class="tabla-torneo"><thead><tr><th>Pareja</th><th>Nivel</th></tr></thead>
        <tbody>${inscritas.map((p) => `<tr><td>${esc(p.nombre)}</td><td class="estrellas">${'★'.repeat(p.nivel)}</td></tr>`).join('')}</tbody></table>
    </div>
    <div class="caja-config"><h3>📈 El ranking</h3>
      <p class="poco">Los marcadores de este torneo ya cuentan en el ranking de todos: puntos por jugar y por ganar, y los campeones de cada copa suman extra. Lo mismo las retas.</p>
      <button class="btn" data-t="ir-ranking">Ver el ranking completo</button>
    </div>
  </div>`;
}

/* ── La liga: el calendario por jornadas ───────────────────────────────── */

function htmlCalendarioLiga(t, r, enIns, vivo, sel, ultimo) {
  const ultimaJ = r.lista[r.lista.length - 1];
  let jornada = 0;
  const filas = r.lista.map((k) => {
    const cabeza = k.jornada !== jornada
      ? `<tr class="jornada-liga"><th colspan="${t.canchas.length + 1}">Jornada ${k.jornada} · ${esc(k.fechaTexto)}
          ${operar() && t.estado !== 'copas' && !r.partidos.some((x) => x.jornada >= k.jornada && x.jugado && !x.wo)
            ? ` <button class="btn btn-chico" data-t="posponer" data-v="${k.jornada}">⏭ Posponer</button>` : ''}</th></tr>` : '';
    jornada = k.jornada;
    return cabeza + filaRol(t, k);
  }).join('');
  return `<div class="resumen-semana">
      <div><b>${r.jornadas} jornadas</b><small>${r.partidos.length} partidos · ${t.ligaVueltas === 2 ? 'ida y vuelta' : 'una vuelta'}</small></div>
      <div><b>${hora(t.inicio1)} – ${hora(t.inicio1 + r.porJornada * t.minutos1)}</b><small>cada jornada (${r.porJornada} ${r.porJornada === 1 ? 'turno' : 'turnos'} de ${t.minutos1} min)</small></div>
      <div><b>${esc(ultimaJ.fechaTexto)}</b><small>la última jornada</small></div>
      <div><b>${t.ligaLiguilla ? `de ${t.ligaLiguilla}` : 'sin'}</b><small>liguilla${t.ligaLiguilla ? ` · ${esc(t.horario.dia2.fecha.split('-').reverse().join('/'))}` : ''}</small></div>
    </div>
    <div class="retas-arriba">
      ${enIns ? '<button class="btn btn-ambar" data-t="empezar">▶ Empezar la liga</button><button class="btn" data-t="generar-rol">↻ Volver a generar</button>' : ''}
    </div>
    <p class="poco">${operar()
      ? (sel ? '<b>Toca otro partido de la misma jornada para intercambiarlos.</b> <button class="btn btn-chico" data-t="soltar">Cancelar</button>'
        : 'Cada pareja juega un partido por jornada. Para cambiar uno de turno o de cancha, tócalo y luego toca a dónde va (dentro de su jornada).')
      : 'Así va el calendario. Los cambios los hace caja.'}</p>
    <div class="tabla-desliza"><table class="rol-torneo">
      <thead><tr><th>Turno</th>${t.canchas.map((c) => `<th>${nombreCancha(c)}</th>`).join('')}</tr></thead>
      <tbody>${filas}</tbody></table></div>`;
}
