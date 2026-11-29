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
import { $, esc, avisar, confirmar, pedirTexto } from '../ui.js';
import { formatear, aCentavos } from '/nucleo/dinero.js';
import { textoHora } from '/nucleo/canchas.js';

const T = {
  lista: null,        // los torneos del mes
  torneo: null,       // el que se está mirando
  paso: 'armar',
  creando: false,
  borrador: null,
  error: null,
  cargando: false,
  ultimo: null,       // lo que contestó el servidor al pegar parejas
};

let config = () => null;
let alAbrirCuenta = null;

const operar = () => puede('canchas.operar');
const PASOS = [
  ['armar', '1 · Armar'], ['inscripcion', '2 · Inscripción y cobro'], ['premios', '3 · Premios y costo-beneficio'],
  ['rol', '4 · Rol del sábado'], ['vivo', '5 · En vivo'], ['copas', '6 · Copas'], ['tele', '7 · Tele'], ['ranking', '8 · Ranking'],
];
const LISTOS = new Set(['armar', 'inscripcion', 'premios']);
const COPAS = [['oro', '🥇 Copa Oro'], ['plata', '🥈 Copa Plata'], ['bronce', '🥉 Copa Bronce']];
const ESTADO = {
  inscripcion: ['Inscripción abierta', 'chip-res'], grupos: ['● Grupos', 'chip-juego'],
  copas: ['● Copas', 'chip-juego'], cerrado: ['Terminó', 'chip-fin'], cancelado: ['Cancelado', 'chip-pala'],
};

export function iniciarTorneos({ leerConfig, abrirCuenta }) {
  config = leerConfig;
  alAbrirCuenta = abrirCuenta;
  const pantalla = $('pantalla-canchas');
  pantalla.addEventListener('click', (e) => { if (e.target.closest('#torneos-zona')) alTocar(e); });
  pantalla.addEventListener('change', (e) => { if (e.target.closest('#torneos-zona')) alCambiar(e); });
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
  // Repintar no debe tirar lo que alguien está escribiendo en la lista de parejas.
  const texto = document.getElementById('torneo-parejas')?.value;
  zona.innerHTML = htmlInterior();
  if (texto) { const t = document.getElementById('torneo-parejas'); if (t) t.value = texto; }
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
  for (let t = cfg.abre; t < cfg.cierra; t += 30) horas.push(t);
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
  };
}

function htmlCalendario(b, data) {
  const cfg = config();
  const minutos = (campo) => seg(campo, b[campo], [[15, '15'], [20, '20'], [25, '25'], [30, '30']], data === 'data-campo-t' ? 'set' : 'ajuste');
  return `
    <div class="fila-config"><span>Grupos · día</span><input class="campo corto" type="date" ${data}="fecha1" value="${b.fecha1}"></div>
    <div class="fila-config"><span>Empieza</span>${listaHoras('inicio1', b.inicio1, data)}</div>
    <div class="fila-config"><span>Minutos por turno</span>${minutos('minutos1')}</div>
    <div class="fila-config"><span>Las copas</span>${seg('dosDias', b.dosDias, [[true, 'Otro día'], [false, 'El mismo día, al terminar']], data === 'data-campo-t' ? 'set' : 'ajuste')}</div>
    ${b.dosDias ? `
      <div class="fila-config"><span>Copas · día</span><input class="campo corto" type="date" ${data}="fecha2" value="${b.fecha2 ?? ''}"></div>
      <div class="fila-config"><span>Empiezan</span>${listaHoras('inicio2', b.inicio2 ?? 600, data)}</div>` : ''}
    <div class="fila-config"><span>Minutos por turno (copas)</span>${minutos('minutos2')}</div>
    <div class="fila-config"><span>Canchas</span><span class="seg">${cfg.canchas.map((c, i) =>
      `<button type="button" class="${b.canchas.includes(i + 1) ? 'on' : ''}" data-t="cancha" data-v="${i + 1}" ${c.activa ? '' : 'disabled'}>${esc(c.nombre)}</button>`).join('')}</span></div>`;
}

function htmlNuevo() {
  const b = T.borrador ?? (T.borrador = borradorNuevo());
  return `<div class="config-canchas">
    <div class="caja-config"><h3>El torneo</h3>
      <div class="fila-config"><span>Nombre</span><input class="campo" data-campo-t="nombre" placeholder="Ej. Fall Brawl" value="${esc(b.nombre)}"></div>
      <div class="fila-config"><span>Categoría</span><input class="campo corto" data-campo-t="categoria" value="${esc(b.categoria)}"></div>
      <div class="fila-config"><span>Es</span>${seg('tipo', b.tipo, [['torneo', 'Torneo (un fin de semana)'], ['liga', 'Liga (varias semanas)']])}</div>
      ${b.tipo === 'liga' ? '<p class="poco">Las jornadas de la liga llegan en una parte siguiente. Por ahora se inscribe, se cobra y se sacan las cuentas igual que un torneo.</p>' : ''}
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
  const cuerpo = { armar: htmlArmar, inscripcion: htmlInscripcion, premios: htmlPremios }[T.paso]?.(t) ?? htmlProximamente();
  const nombres = t.canchas.map((c) => esc(config().canchas[c - 1]?.nombre ?? c)).join(', ');
  const porCobrar = (t.inscritas - t.pagaron) * t.cuota;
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
    <div class="pestanas-canchas pasos-torneo">${PASOS.map(([k, txt]) =>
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
  const usa = t.inscritas >= 6 ? t.estructura : t.estructuraLleno;
  const n = t.inscritas >= 6 ? t.inscritas : t.maxParejas;
  const b = { ...t, dosDias: Boolean(t.fecha2) };
  const h = t.horario;
  return `<div class="dos-cajas">
    <div class="caja-config"><h3>Cuándo y dónde</h3>
      ${enIns ? htmlCalendario(b, 'data-ajuste') : `<p>${esc(t.fechaTexto)} desde ${textoHora(t.inicio1)}${t.fecha2 ? `; copas el ${esc(t.fecha2Texto)} desde ${textoHora(t.inicio2)}` : ''}.</p>`}
      <div class="fila-config"><span>Nombre</span><input class="campo" data-ajuste="nombre" value="${esc(t.nombre)}" ${enIns ? '' : 'disabled'}></div>
      <div class="fila-config"><span>Cupo de parejas</span>
        <input class="campo mini" type="number" min="6" max="48" data-ajuste="maxParejas" value="${t.maxParejas}" ${enIns ? '' : 'disabled'}></div>
      ${h ? `<p class="poco">Con ${nParejas(n)}: los grupos van de ${textoHora(h.dia1.inicio)} a <b>${textoHora(h.dia1.fin)}</b>; las copas de ${textoHora(h.dia2.inicio)} a <b>${textoHora(h.dia2.fin)}</b>${t.fecha2 ? '' : ' (el mismo día)'}.</p>` : ''}
      ${t.estado === 'inscripcion' && operar() ? '<button class="btn" data-t="cancelar-torneo">Cancelar el torneo</button>' : ''}
    </div>
    <div class="caja-config"><h3>¿Cómo se arma con ${nParejas(n)}?</h3>
      ${t.inscritas < 6 ? `<p class="poco">Todavía hay ${nParejas(t.inscritas)}: esto es cómo quedaría con el cupo lleno. En cuanto haya 6 o más, se calcula con las inscritas.</p>` : ''}
      ${usa.opciones.length ? `<div class="estructuras">${usa.opciones.map((o) => `
        <button class="estructura ${usa.elegida?.grupos === o.grupos ? 'on' : ''}" data-t="estructura" data-v="${o.grupos}" ${enIns ? '' : 'disabled'}>
          <b>${o.grupos} grupos ${tamanos(o.tam)}${o.recomendada ? ' <span class="chip chip-juego">recomendada</span>' : ''}</b>
          <span>${o.partidos} partidos el ${t.fecha2 ? 'primer día' : 'torneo'} en ${o.turnos} turnos · cada pareja juega ${o.minJ === o.maxJ ? o.minJ : `${o.minJ} o ${o.maxJ}`}</span>
          <span>Copas: Oro ${o.copas.oro}${o.copas.plata ? ` · Plata ${o.copas.plata}` : ''}${o.copas.bronce ? ` · Bronce ${o.copas.bronce}` : ''} → ${o.domingo} partidos más</span>
        </button>`).join('')}</div>` : '<p class="poco">Hacen falta al menos 6 parejas para armar grupos.</p>'}
      <p class="poco">La recomendada busca que cada pareja juegue unos 4 partidos de grupo, como en tu Fall Brawl, sin alargar el día.</p>
    </div>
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
      ${inscritas.length ? `<div class="tabla-desliza"><table class="tabla-torneo">
        <thead><tr><th>#</th><th>Pareja</th><th>Nivel</th><th>Grupo</th><th>Inscripción</th><th></th></tr></thead>
        <tbody>${inscritas.map((p, i) => `<tr>
          <td>${i + 1}</td>
          <td>${operar() ? `<button class="enlace" data-t="renombrar" data-id="${p.id}">${esc(p.nombre)}</button>` : esc(p.nombre)}</td>
          <td><select class="campo mini" data-nivel="${p.id}" ${operar() ? '' : 'disabled'}>${[1, 2, 3, 4, 5].map((k) =>
            `<option value="${k}" ${p.nivel === k ? 'selected' : ''}>${'★'.repeat(k)}</option>`).join('')}</select></td>
          <td>${nGrupos ? `<select class="campo mini" data-grupo="${p.id}" ${enIns ? '' : 'disabled'}>
              <option value="">—</option>${Array.from({ length: nGrupos }, (_, k) =>
              `<option value="${k + 1}" ${p.grupo === k + 1 ? 'selected' : ''}>Grupo ${String.fromCharCode(65 + k)}</option>`).join('')}</select>` : '<span class="poco">—</span>'}</td>
          <td>${p.pago ? '<span class="chip chip-juego">pagó</span>'
            : p.cuentaId ? `<button class="btn btn-chico" data-t="cuenta" data-id="${p.cuentaId}">⛓ Ver su cuenta · ${formatear(p.precio ?? t.cuota)}</button>`
            : operar() ? `<button class="btn btn-chico btn-verde" data-t="cobrar" data-id="${p.id}">Cobrar ${formatear(t.cuota)}</button>` : '<span class="poco">sin cuenta</span>'}</td>
          <td>${enIns && !p.pago ? `<button class="btn btn-chico" data-t="baja" data-id="${p.id}" aria-label="Dar de baja">✕</button>` : ''}</td>
        </tr>`).join('')}</tbody></table></div>`
        : '<p class="poco">Todavía no hay parejas. Pégalas a la derecha, una por renglón.</p>'}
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
      </div>` : ''}
      <div class="caja-config"><h3>¿Cómo armar los grupos?</h3>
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

  const cajaPremios = `<div class="caja-config"><h3>🏆 Premios en efectivo</h3>
    ${COPAS.filter(([c]) => !est || est.copas[c] || t.premios[c].length).map(([c, nombre]) => `
      <span class="chip copa-${c}">${nombre}</span>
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
  const cajaCuentas = `<div class="caja-config"><h3>Las cuentas del torneo (${nParejas(d.parejas)})</h3>
    <table class="tabla-torneo cuentas"><tbody>
      ${r('Inscripciones', d.ingresos, 'fuerte')}
      ${r(`− Lo que incluye${t.incluye.length ? ` (${t.incluye.map((x) => esc(x.nombre)).join(', ')})` : ''}`, d.incluido)}
      ${r('− Premios en efectivo', d.premios)}
      ${r('− Otros gastos', d.otros)}
      ${t.contarRenta ? r('− Renta de canchas que no se cobra', d.renta) : ''}
      ${r('= Queda del torneo', d.utilidad, 'fuerte')}
      ${r(`+ Ganancia estimada del bar (${d.jugadores} jugadores × ${formatear(t.consumoPersona)} × ${t.margen} %)`, d.bar)}
      ${r('= Lo que deja el fin de semana', d.total, 'fuerte')}
    </tbody></table>
    <p class="poco">${d.equilibrio == null
      ? '<b>Ojo:</b> la cuota no alcanza ni para lo que incluye la inscripción; el torneo pierde con cualquier número de parejas.'
      : `<b>Punto de equilibrio:</b> con <b>${nParejas(d.equilibrio)}</b> el torneo deja de perder (sin contar el bar).`}</p>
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
      <div><b>${formatear(d.costos)}</b><small>cuesta el torneo</small></div>
      <div><b class="${d.utilidad < 0 ? 'pierde' : 'gana'}">${formatear(d.utilidad)}</b><small>queda del torneo</small></div>
      <div><b>${formatear(d.total)}</b><small>con lo que dejaría el bar (estimado)</small></div>
    </div>
    <p class="poco">Las cuentas son con el cupo lleno (${nParejas(t.maxParejas)}). La tabla de abajo enseña qué pasa con menos.</p>
    <div class="tres-cajas">${cajaIncluye}${cajaPremios}${cajaOtros}</div>
    <div class="dos-cajas">${cajaCuentas}${cajaEscenarios}</div>`;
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
  } catch (e) { avisar(e.message, true); return null; }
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
    const hecho = await mandar('/api/torneos', { ...x, fecha2: x.dosDias ? x.fecha2 : null }, 'Torneo creado. Ahora inscribe las parejas.');
    if (hecho) { T.creando = false; T.paso = 'inscripcion'; T.ultimo = null; }
    return repintar();
  }
  if (que === 'abrir') { T.ultimo = null; await cargar(id, { cerrar: true }); T.paso = T.torneo?.inscritas ? 'inscripcion' : 'armar'; return repintar(); }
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
  if (que === 'estructura') return ajustar({ grupos: Number(b.dataset.v) }, 'Listo: así se arma el torneo');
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
  if (que === 'grupos') return mandar(`/api/torneos/${t.id}/grupos`, { modo: b.dataset.v }, 'Grupos armados');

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
    return repintar();
  }
  if (el.dataset.dinero) {
    const v = aCentavos(el.value || '0');
    if (v == null) { avisar('Esa cantidad no se entiende. Escribe sólo números, por ejemplo 1200.', true); return repintar(); }
    const campo = el.dataset.dinero;
    if (T.creando) { T.borrador[campo] = v; return repintar(); }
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
    const v = ['nombre', 'fecha1', 'fecha2'].includes(c) ? el.value : Number(el.value);
    return ajustar({ [c]: v });
  }
  if (el.dataset.ajusteCheck) return ajustar({ [el.dataset.ajusteCheck]: el.checked });
  if (el.dataset.nivel) return mandar(`/api/torneos/${t.id}/pareja`, { parejaId: Number(el.dataset.nivel), nivel: Number(el.value) }, null);
  if (el.dataset.grupo) {
    return mandar(`/api/torneos/${t.id}/pareja`, { parejaId: Number(el.dataset.grupo), grupo: el.value ? Number(el.value) : null }, null);
  }
}

