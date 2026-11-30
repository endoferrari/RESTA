/**
 * CLIENTE · RETAS
 * ─────────────────────────────────────────────────────────────────────────────
 * La pestaña 🏆 Retas dentro de Canchas. Cinco pasos, los mismos del
 * prototipo que escogió Rosendo:
 *
 *   1. Invitación  → RESTA la escribe, caja la pega en el grupo
 *   2. Lista       → caja pega el chat, RESTA arma la lista
 *   3. Llegadas    → «Llegó» abre su cuenta con la reta (y su bebida)
 *   4. Rondas      → cronómetro, marcadores y tabla
 *   5. Cierre      → ganadores y el mensaje de resultados
 *
 * Igual que todo el cliente: no calcula dinero ni arma rondas. Manda lo que
 * pasó y pinta lo que el servidor contesta.
 */

import { api } from '../api.js';
import { estado, puede } from '../estado.js';
import { $, esc, avisar, ventana, confirmar, pedirTexto, pintarConservando } from '../ui.js';
import { formatear, aCentavos } from '/nucleo/dinero.js';
import { textoHora } from '/nucleo/canchas.js';
import { tituloDeFabrica } from '/nucleo/retas.js';
import { svgQR } from '../qr.js';
import { preguntarOpciones } from './cuenta.js';

const R = {
  lista: null,       // las retas de la semana
  reta: null,        // la que se está mirando
  paso: 'invitacion',
  leido: null,       // lo que entendió RESTA del último chat pegado
  creando: false,
  borrador: null,
  error: null,       // si la caja no contestó, qué decirle a la persona
  cargando: false,
};

let config = () => null;          // la configuración de canchas, la presta canchas.js
let alAbrirCuenta = null;
let temporizador = null;

const operar = () => puede('canchas.operar');
const PASOS = [['invitacion', '1 · Invitación'], ['lista', '2 · Lista'], ['llegadas', '3 · Llegadas'], ['rondas', '4 · Rondas'], ['cierre', '5 · Cierre']];

let irAPrecios = () => {};

export function iniciarRetas({ leerConfig, abrirCuenta, irAPrecios: alPrecios }) {
  config = leerConfig;
  if (alPrecios) irAPrecios = alPrecios;
  alAbrirCuenta = abrirCuenta;
  const pantalla = $('pantalla-canchas');
  pantalla.addEventListener('click', (e) => { if (e.target.closest('#retas-zona')) alTocar(e); });
  pantalla.addEventListener('change', (e) => { if (e.target.closest('#retas-zona')) alCambiar(e); });
  // Pegar el chat ya lo lee: un paso menos con el grupo abierto al lado.
  pantalla.addEventListener('paste', (e) => {
    if (e.target.id === 'reta-chat' && operar()) setTimeout(leerPegado, 60);
  });
  globalThis.resta?.whatsapp?.alCambiarAncho?.(ponerAnchoWhatsapp);
}

/* ── WhatsApp al lado ──────────────────────────────────────────────────────
   En la ventana de la caja (la laptop), WhatsApp Web se abre como panel a la
   derecha de la MISMA ventana y RESTA se recorre para no quedar tapado. En un
   navegador (tablet, otra computadora) no se puede meter WhatsApp adentro
   —WhatsApp lo prohíbe—, así que se abre en una ventana aparte, acomodada a
   la derecha de la pantalla. */
const enLaCaja = () => Boolean(globalThis.resta?.whatsapp);
let whatsappAbierto = false;

function ponerAnchoWhatsapp(ancho) {
  whatsappAbierto = ancho > 0;
  document.documentElement.style.setProperty('--ancho-whatsapp', `${ancho}px`);
  document.body.classList.toggle('con-whatsapp', whatsappAbierto);
  // Fuera de Retas también tiene que haber cómo cerrarlo.
  let x = document.getElementById('cerrar-whatsapp');
  if (!x) {
    x = document.createElement('button');
    x.id = 'cerrar-whatsapp';
    x.className = 'cerrar-whatsapp';
    x.textContent = '✕ Cerrar WhatsApp';
    x.addEventListener('click', () => alternarWhatsapp(false));
    document.body.appendChild(x);
  }
  x.hidden = !whatsappAbierto;
}

async function alternarWhatsapp(abrir) {
  if (enLaCaja()) {
    try {
      const r = await globalThis.resta.whatsapp.alternar(abrir);
      ponerAnchoWhatsapp(r.ancho);
      if (r.abierto) avisar('WhatsApp al lado. La primera vez escanea el código con tu teléfono; después ya no.');
    } catch (e) { avisar(`No se pudo abrir WhatsApp: ${e.message}`, true); }
    return repintar();
  }
  const ancho = Math.round(Math.min(640, Math.max(420, screen.availWidth * 0.38)));
  const v = window.open('https://web.whatsapp.com/', 'resta-whatsapp',
    `popup,width=${ancho},height=${screen.availHeight},left=${screen.availWidth - ancho},top=0`);
  if (!v) avisar('El navegador no dejó abrir la ventana. Permite las ventanas emergentes para RESTA y vuelve a tocar el botón.', true);
}

async function leerPegado() {
  const r = R.reta;
  const texto = $('reta-chat')?.value ?? '';
  if (!r || !texto.trim()) return;
  return mandar(`/api/retas/${r.id}/lista`, { texto }, 'Lista al día');
}

async function pegarYLeer() {
  try {
    const texto = await navigator.clipboard.readText();
    if (!texto.trim()) return avisar('No hay nada copiado. Selecciona los mensajes en WhatsApp y cópialos.', true);
    $('reta-chat').value = texto;
    return leerPegado();
  } catch {
    $('reta-chat')?.focus();
    avisar('Este navegador no deja leer lo copiado: pega con Ctrl+V dentro del recuadro y se lee solo.', true);
  }
}

/** Cuando otra tablet cambió una reta. */
export async function alCambiarRetas() {
  if (!document.getElementById('retas-zona')) return;
  await cargar();
}

export async function abrirReta(id) {
  R.creando = false;
  await cargar(id, { cerrar: true });
  if (R.reta) { R.paso = pasoSugerido(R.reta); repintar(); }
}

async function cargar(id = R.reta?.id ?? null, { cerrar = false } = {}) {
  try {
    R.lista = (await api.obtener('/api/retas')).retas;
    // El aviso de «algo cambió» puede llegar ANTES que la respuesta de lo que
    // esta misma tablet hizo: si mientras tanto se abrió una reta, no se cierra.
    const quiero = cerrar ? id : (R.reta?.id ?? id);
    R.reta = quiero ? (await api.obtener(`/api/retas/${quiero}`)).reta : null;
    recibido = Date.now();
    if (R.reta && !id) R.paso = pasoSugerido(R.reta);
    R.error = null;
  } catch (e) {
    // Sin esto la pantalla se quedaba para siempre en «Cargando…» sin decir
    // nada. Pasó el 29-nov-2026: RESTA seguía corriendo con la versión de
    // antes de las retas, y el servidor sí lo decía, pero nadie lo veía.
    R.error = e.message;
    if (R.lista === null) R.lista = [];
  }
  repintar();
}

function pasoSugerido(r) {
  if (r.estado === 'cerrada') return 'cierre';
  if (r.estado === 'jugando') return 'rondas';
  if (r.llegaron) return 'llegadas';
  if (r.jugadores.length) return 'lista';
  return 'invitacion';
}

function repintar() {
  const zona = document.getElementById('retas-zona');
  if (zona) pintarConservando(zona, htmlInterior());
  // El cronómetro corre solo mientras se mira una reta en juego.
  clearInterval(temporizador);
  if (R.reta?.estado === 'jugando') { temporizador = setInterval(moverCronometro, 1000); moverCronometro(); }
}

/** Lo que canchas.js pone dentro de su pantalla cuando la pestaña es 🏆. */
export function htmlRetas() {
  if (R.lista === null && !R.cargando) { R.cargando = true; cargar().finally(() => { R.cargando = false; }); }
  return `<div id="retas-zona">${htmlInterior()}</div>`;
}

function htmlInterior() {
  if (R.error) {
    return `<div class="vacio"><div class="vacio-icono">⚠️</div><div class="vacio-titulo">No pude traer las retas</div>
      <div class="vacio-nota">${esc(R.error)}</div>
      <button class="btn btn-ambar" data-r="reintentar" style="margin-top:12px">Volver a intentar</button></div>`;
  }
  if (R.lista === null) return '<p class="vacio">Cargando las retas…</p>';
  if (R.creando) return htmlNueva();
  if (R.reta) return htmlReta(R.reta);
  return htmlListaDeRetas();
}

/* ── La lista de retas ─────────────────────────────────────────────────── */

function htmlListaDeRetas() {
  const ESTADO = { abierta: ['Anotándose', 'chip-res'], jugando: ['● Jugando', 'chip-juego'], cerrada: ['Terminó', 'chip-fin'] };
  return `<div class="retas-arriba">
      ${operar() ? '<button class="btn btn-ambar" data-r="nueva">＋ Nueva reta</button>' : ''}
      <button class="btn" data-r="tele">📺 Pantalla para la tele</button>
      ${puede('ajustes.cambiar') ? '<button class="btn" data-r="precios">⚙️ Precios y reglas</button>' : ''}
    </div>
    ${R.lista.length ? `<div class="retas-lista">${R.lista.map((r) => `
      <button class="reta-tarjeta" data-r="abrir" data-id="${r.id}">
        <span class="reta-titulo">🏆 ${esc(r.titulo)}</span>
        <span class="poco">${esc(r.fechaTexto)} · ${textoHora(r.inicio)} a ${textoHora(r.fin)} · ${r.canchas.length} ${r.canchas.length === 1 ? 'cancha' : 'canchas'}</span>
        <span class="chips"><span class="chip ${ESTADO[r.estado][1]}">${ESTADO[r.estado][0]}</span>
          <span class="chip chip-libre">${r.personas}/${r.max} anotados</span>
          ${r.llegaron ? `<span class="chip chip-termino">${r.llegaron} llegaron</span>` : ''}</span>
      </button>`).join('')}</div>`
      : `<div class="vacio"><div class="vacio-icono">🏆</div><div class="vacio-titulo">No hay retas próximas</div>
         <div class="vacio-nota">Arma una con «＋ Nueva reta»: RESTA escribe la invitación para el grupo.</div></div>`}`;
}

/* ── Nueva reta ────────────────────────────────────────────────────────── */

function borradorNuevo() {
  const cfg = config();
  const hoy = new Date();
  // De fábrica, el próximo domingo de 2 a 5, como la reta de ONCE.
  const domingo = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + ((7 - hoy.getDay()) % 7 || 7));
  const fecha = domingo.toLocaleDateString('sv-SE');
  return {
    // El nombre sigue al día escogido mientras nadie escriba otro (`tituloAMano`).
    titulo: tituloDeFabrica(fecha), tituloAMano: false, fecha, inicio: 14 * 60, fin: 17 * 60,
    canchas: cfg.canchas.map((c, i) => (c.activa ? i + 1 : null)).filter(Boolean),
    max: 18, formato: 'individual', partido: 'tiempo', minutos: 15, puntos: 11,
    cobro: 'fijo', precio: 15000, bebida: true,
    // De fábrica, como siempre: RESTA arma las rondas, con marcador.
    // Sin rondas: las retas se llevan en las canchas en vivo (Rosendo, 30-nov-2026).
    organiza: 'libre', marcadores: 'si', singles: 'si',
  };
}

function htmlNueva() {
  const b = R.borrador ?? (R.borrador = borradorNuevo());
  const cfg = config();
  const seg = (campo, ops) => `<span class="seg">${ops.map(([v, t]) =>
    `<button type="button" class="${b[campo] === v ? 'on' : ''}" data-r="set" data-campo="${campo}" data-v="${v}">${t}</button>`).join('')}</span>`;
  const horas = [];
  for (let t = cfg.abre; t <= cfg.cierra; t += 30) horas.push(t);
  const listaHoras = (campo) => `<select class="campo corto" data-campo-r="${campo}">${horas.map((t) =>
    `<option value="${t}" ${b[campo] === t ? 'selected' : ''}>${t === 1440 ? '24:00' : textoHora(t)}</option>`).join('')}</select>`;

  return `<div class="config-canchas">
    <div class="caja-config"><h3>La reta</h3>
      <div class="fila-config"><span>Nombre</span><input class="campo" data-campo-r="titulo" value="${esc(b.titulo)}"></div>
      <div class="fila-config"><span>Día</span><input class="campo corto" type="date" data-campo-r="fecha" value="${b.fecha}"></div>
      <div class="fila-config"><span>De</span>${listaHoras('inicio')}<span>a</span>${listaHoras('fin')}</div>
      <div class="fila-config"><span>Canchas</span><span class="seg">${cfg.canchas.map((c, i) =>
        `<button type="button" class="${b.canchas.includes(i + 1) ? 'on' : ''}" data-r="cancha" data-v="${i + 1}" ${c.activa ? '' : 'disabled'}>${esc(c.nombre)}</button>`).join('')}</span></div>
      <div class="fila-config"><span>Máximo de jugadores</span><input class="campo corto" type="number" min="4" max="64" data-campo-r="max" value="${b.max}"></div>
    </div>
    <div class="caja-config"><h3>Cómo se juega</h3>
      <p class="poco">Pagan su entrada al llegar y juegan todo lo que puedan de ${textoHora(b.inicio)} a ${textoHora(b.fin)}. Tú los acomodas en las canchas; el marcador lo llevan si quieren.</p>
      <div class="fila-config"><span>Llegan</span>${seg('formato', [['individual', 'Cada quien por su cuenta'], ['parejas', 'En pareja (pagan los dos)']])}</div>
      <div class="fila-config"><span>Se cobra</span>${seg('cobro', [['fijo', 'Precio fijo por persona'], ['repartir', 'Repartir la renta']])}</div>
      ${b.cobro === 'fijo'
        ? `<div class="fila-config"><span>Precio por persona</span><label class="precio">$<input inputmode="decimal" data-campo-r="precio" value="${(b.precio / 100).toFixed(2)}"></label></div>
           <label class="interruptor-config"><span>Incluye una bebida de cortesía<small>Al llegar se escoge cuál; se anota de cortesía en su cuenta.</small></span>
           <input type="checkbox" data-campo-r="bebida" ${b.bebida ? 'checked' : ''}></label>`
        : '<p class="poco">La renta de las canchas (según tus precios) se divide entre los que lleguen, sin perder centavos. Cada vez que llega alguien, a los que no han pagado les baja.</p>'}
    </div>
    <div class="barra-guardar"><button class="btn" data-r="cancelar-nueva">Cancelar</button>
      <button class="btn btn-ambar" data-r="crear">Crear la reta y apartar las canchas</button></div>
  </div>`;
}

/* ── Una reta ──────────────────────────────────────────────────────────── */

function htmlReta(r) {
  const ESTADO = { abierta: ['Anotándose', 'chip-res'], jugando: ['● Jugando', 'chip-juego'], cerrada: ['Terminó', 'chip-fin'], cancelada: ['Cancelada', 'chip-pala'] };
  const cuerpo = { invitacion: htmlInvitacion, lista: htmlLista, llegadas: htmlLlegadas, rondas: htmlRondas, cierre: htmlCierre }[R.paso](r);
  return `<div class="reta-cabeza">
      <button class="btn btn-chico" data-r="volver">← Retas</button>
      <div><h2>🏆 ${esc(r.titulo)} <span class="chip ${ESTADO[r.estado][1]}">${ESTADO[r.estado][0]}</span></h2>
        <div class="poco">${esc(r.fechaTexto)} · ${textoHora(r.inicio)} a ${textoHora(r.fin)} · ${r.canchas.map((c) => esc(config().canchas[c - 1]?.nombre ?? c)).join(', ')} ·
          ${r.organiza === 'libre' ? `juego libre · ${r.marcadores ? 'con marcador' : 'sin marcadores'}` : `${r.formato === 'parejas' ? 'parejas fijas' : 'individual'} · ${r.partido === 'tiempo' ? `${r.minutos} min` : `a ${r.puntos} puntos`}`} ·
          ${r.cobro === 'fijo' ? `${formatear(r.precio)} por persona` : 'renta repartida'}</div></div>
      <button class="btn btn-chico btn-wa" data-r="whatsapp">${whatsappAbierto ? '✕ Cerrar WhatsApp' : '💬 WhatsApp al lado'}</button>
      <button class="btn btn-chico" data-r="tele">📺 Tele</button>
      ${operar() && ['abierta', 'jugando'].includes(r.estado) ? '<button class="btn btn-chico" data-r="ajustes">⚙️ Ajustes</button>' : ''}
    </div>
    <div class="resumen-semana">
      <div><b>${r.personas}/${r.max}</b><small>anotados</small></div>
      <div><b>${r.llegaron}</b><small>llegaron</small></div>
      <div><b>${r.pagaron}</b><small>ya pagaron</small></div>
      <div><b>${formatear(r.cobrado)}</b><small>cobrado de la reta</small></div>
    </div>
    <div class="pestanas-canchas">${PASOS.map(([k, t]) => [k, k === 'rondas' && r.organiza === 'libre' ? '4 · Canchas' : t]).map(([k, t]) =>
      `<button class="pestana" aria-selected="${R.paso === k}" data-r="paso" data-v="${k}">${t}</button>`).join('')}</div>
    ${cuerpo}`;
}

function htmlInvitacion(r) {
  return `<div class="dos-cajas">
    <div class="caja-config"><h3>El mensaje para el grupo</h3>
      <div class="mensaje-wa">${esc(r.textos.invitacion)}</div>
      <button class="btn btn-wa" data-r="copiar" data-texto="invitacion">📋 Copiar para WhatsApp</button>
      <p class="poco">Cópialo y pégalo en el grupo. RESTA no manda mensajes solo: no tiene internet ni WhatsApp.</p></div>
    <div class="caja-config"><h3>Cómo se anotan</h3>
      <p>Ya nadie copia y pega la lista. En el grupo cada quien escribe sólo:</p>
      <ul class="como-se-anotan"><li><b>«yo»</b> para anotarse</li><li><b>«yo + Ana»</b> si trae pareja</li><li><b>«ya no voy»</b> para darse de baja</li></ul>
      <p class="poco">Cuando quieras ver cómo va, pasa al paso 2 y pega el chat.</p>
      ${r.estado === 'abierta' && operar() ? '<button class="btn" data-r="cancelar-reta">Cancelar la reta</button>' : ''}</div></div>`;
}

function htmlLista(r) {
  const L = R.leido;
  const dentro = r.jugadores.filter((j) => j.estado === 'dentro');
  const espera = r.jugadores.filter((j) => j.estado === 'espera');
  const bajas = r.jugadores.filter((j) => j.estado === 'baja');
  return `<div class="dos-cajas">
    <div class="caja-config"><h3>Pega aquí el chat del grupo</h3>
      <p class="poco"><b>Desde la caja:</b> toca «💬 WhatsApp al lado», en el grupo selecciona los mensajes desde la invitación y cópialos (Ctrl+C). Al pegarlos aquí, RESTA los lee solo.<br>
        <b>Desde el celular:</b> grupo → ⋮ → Más → <b>Exportar chat</b> → sin archivos.</p>
      ${operar() ? '<button class="btn btn-wa" data-r="pegar">📋 Pegar lo copiado y leer</button>' : ''}
      <textarea class="campo texto-chat" id="reta-chat" placeholder="6/12/26, 3:05 p. m. - Carlos Luna: yo&#10;6/12/26, 3:07 p. m. - Ana: yo + Janet&#10;…"></textarea>
      ${operar() ? '<button class="btn btn-ambar" data-r="leer">🔎 Leer la lista</button>' : ''}
      ${L ? `<div class="leido-resumen"><b>Lo que entendió RESTA del chat:</b>
        <span class="chip chip-juego">${L.dentro.length} dentro</span><span class="chip chip-termino">${L.espera.length} en espera</span>
        <span class="chip chip-pala">${L.bajas.length} se bajaron</span><span class="chip chip-fin">${L.repetidos.length} repetidos</span>
        ${L.dudas.length ? `<p class="poco">No eran para anotarse: ${L.dudas.map((d) => `${esc(d.nombre)} («${esc(d.texto.slice(0, 40))}»)`).join(', ')}</p>` : ''}</div>` : ''}
    </div>
    <div class="caja-config"><h3>La lista</h3>
      <div class="lista-reta">${dentro.map((j, i) => filaJugador(j, i + 1)).join('')}
        ${espera.length ? `<div class="ficha-t">Lista de espera</div>${espera.map((j, i) => filaJugador(j, `E${i + 1}`)).join('')}` : ''}
        ${bajas.length ? `<div class="ficha-t">Se bajaron</div>${bajas.map((j) => filaJugador(j, '✕')).join('')}` : ''}
        ${!r.jugadores.length ? '<p class="poco">Todavía no hay nadie. Pega el chat o agrega a mano.</p>' : ''}</div>
      ${operar() ? `<div class="fila-config"><input class="campo" id="reta-nombre" placeholder="Agregar a mano (llegó sin anotarse)">
        <button class="btn btn-chico" data-r="agregar">＋</button></div>` : ''}
      <button class="btn btn-wa" data-r="copiar" data-texto="lista">📋 Copiar la lista para el grupo</button>
    </div></div>`;
}

function filaJugador(j, n) {
  const chip = j.estado === 'baja' ? '<span class="chip chip-pala">baja</span>'
    : j.llego ? '<span class="chip chip-juego">llegó</span>'
    : j.estado === 'espera' ? '<span class="chip chip-termino">espera</span>' : '<span class="chip chip-res">dentro</span>';
  return `<div class="fila-jugador"><span class="n">${n}</span>
    <span class="q">${esc(j.nombre)}${j.pareja ? ` 🤝 ${esc(j.pareja)}` : ''}${j.invitadoPor ? `<small>lo trajo ${esc(j.invitadoPor)}</small>` : ''}</span>
    ${chip}${operar() && j.estado !== 'baja' && !j.llego ? `<button class="quitar" data-r="baja" data-id="${j.id}" aria-label="Dar de baja a ${esc(j.nombre)}">✕</button>` : ''}</div>`;
}

function htmlLlegadas(r) {
  const anotados = r.jugadores.filter((j) => j.estado !== 'baja');
  return `<div class="caja-config">
    <h3>Toca «Llegó» y se le abre su cuenta</h3>
    <p class="poco">Cada jugador queda con su cuenta en Mesas («Reta · Carlos Luna») con la reta a ${formatear(r.precioPorPersona)}${r.cobro === 'repartir' ? ' (la renta repartida entre los que van llegando)' : ''}${r.bebida ? ' y su bebida de cortesía' : ''}. Lo que pida aparte se suma ahí. Se paga al llegar o al irse.</p>
    ${r.sobraSinPareja ? `<p class="nota-roja">${esc(r.sobraSinPareja)} llegó sin pareja: en parejas fijas no puede jugar hasta que llegue alguien más.</p>` : ''}
    <div class="jugadores-reta">${anotados.map((j) => `<div class="jug-reta${j.llego ? ' llego' : ''}">
      <div class="top"><b>${esc(j.nombre)}${r.formato === 'parejas' && j.pareja ? ` 🤝 ${esc(j.pareja)}` : ''}</b>${j.seFue ? '<span class="chip chip-fin">se fue</span>' : ''}${j.cuentaCancelada ? '<span class="chip chip-pala">cuenta cancelada</span>' : j.pago ? '<span class="chip chip-juego">pagó</span>' : j.llego ? '<span class="chip chip-termino">por pagar</span>' : j.estado === 'espera' ? '<span class="chip chip-fin">en espera</span>' : '<span class="chip chip-libre">no ha llegado</span>'}</div>
      ${j.cuentaCancelada ? '<span class="poco">Su cuenta se canceló en Mesas: no juega ni paga. Si fue un error, toca «Llegó» y se le abre otra.</span>'
        : j.llego ? `<span class="poco">⛓ ${esc(j.cuentaNombre ?? `Reta · ${j.nombre}`)}${j.precio != null ? ` — ${j.cortesia ? 'de cortesía' : formatear(j.precio)}` : ''}</span>` : ''}
      <div class="acc">${(!j.llego || j.cuentaCancelada) && operar() ? `<button class="btn btn-oscuro" data-r="llego" data-id="${j.id}">Llegó</button>`
        : j.llego && !j.pago ? `<button class="btn" data-r="cuenta" data-id="${j.cuentaId}">Abrir su cuenta</button>` : ''}
        ${j.llego && !j.cuentaCancelada && operar() && r.estado !== 'cerrada' ? `<button class="btn btn-chico" data-r="${j.seFue ? 'regreso' : 'se-fue'}" data-id="${j.id}">${j.seFue ? '↩ Regresó' : 'Se fue'}</button>` : ''}</div></div>`).join('')}</div>
    ${!anotados.length ? '<p class="poco">Primero arma la lista en el paso 2.</p>' : ''}
    ${r.organiza === 'libre' ? (r.llegaron ? '<button class="btn btn-ambar" data-r="paso" data-v="rondas">Ir al juego →</button>' : '')
      : operar() && r.puedeArmar ? `<button class="btn btn-ambar" data-r="armar">Armar las rondas con los ${r.llegaron} que llegaron →</button>` : ''}
  </div>`;
}

function htmlRondas(r) {
  if (r.organiza === 'libre') return htmlJuegoLibre(r);
  if (!r.rondas.length) {
    return `<div class="caja-config"><h3>Todavía no hay rondas</h3>
      <p class="poco">Se arman solas con los que ya llegaron: ${r.formato === 'individual' ? 'cada ronda te toca otra pareja y nadie descansa dos veces seguidas si se puede evitar' : 'cada pareja juega contra todas las demás'}.</p>
      ${operar() ? `<button class="btn btn-ambar" data-r="armar" ${r.puedeArmar ? '' : 'disabled'}>Armar las rondas (${r.llegaron} llegaron)</button>` : ''}</div>`;
  }
  // La ronda que se juega (la que enseña la tele) y la que se está MIRANDO
  // aquí pueden ser distintas: para corregir un marcador de la ronda pasada
  // había que regresar la reta entera, y eso movía la tele y reiniciaba el
  // cronómetro de todos. Ahora ‹ › sólo cambian lo que ve esta pantalla.
  const actual = r.estado === 'jugando' ? r.rondaActual : 1;
  const viendo = Math.min(r.totalRondas, Math.max(1, R.verRonda ?? actual));
  const ronda = r.rondas.find((x) => x.numero === viendo) ?? r.rondas[0];
  const otra = r.estado === 'jugando' && viendo !== actual;
  const nombre = (c) => esc(config().canchas[c - 1]?.nombre ?? `Cancha ${c}`);
  return `<div class="rondas-reta con-tablero">
    <div class="caja-config">
      <div class="ronda-cabeza"><h3>Ronda ${ronda.numero} de ${r.totalRondas}</h3>
        ${r.estado === 'jugando' && !otra ? `<span class="crono" id="reta-crono">--:--</span>` : ''}
        <span><button class="btn btn-chico" data-r="ver-ronda" data-v="${viendo - 1}" ${viendo > 1 ? '' : 'disabled'} aria-label="Ver la ronda anterior">‹</button>
          <button class="btn btn-chico" data-r="ver-ronda" data-v="${viendo + 1}" ${viendo < r.totalRondas ? '' : 'disabled'} aria-label="Ver la ronda siguiente">›</button>
          ${r.estado === 'jugando' && operar() && !otra ? `<button class="btn btn-chico btn-ambar" data-r="ronda" data-v="1" ${actual < r.totalRondas ? '' : 'disabled'}>Siguiente ronda ›</button>` : ''}</span></div>
      ${otra ? `<p class="nota-roja">Estás viendo la ronda ${viendo}. En la cancha (y en la tele) va la ${actual}.
        <button class="btn btn-chico" data-r="ver-ronda" data-v="">Volver a la ${actual}</button>
        ${operar() ? `<button class="btn btn-chico" data-r="ronda" data-v="${viendo - actual}">Poner la ${viendo} en la cancha</button>` : ''}</p>` : ''}
      ${r.estado === 'abierta' && operar() ? `<div class="fila-config"><button class="btn btn-ambar" data-r="empezar">▶ Empezar la reta (arranca el cronómetro)</button>
        <button class="btn" data-r="armar">Rehacer las rondas</button></div>` : ''}
      ${htmlTablero(r, tableroDeRonda(r, ronda), { ronda: ronda.numero })}
      ${r.estado === 'jugando' && operar() ? `<div class="fila-config"><button class="btn" data-r="armar">Llegó alguien: rehacer las rondas que faltan</button>
        <button class="btn btn-oscuro" data-r="paso" data-v="cierre">Terminar la reta →</button></div>` : ''}
    </div>
    <div class="caja-config"><h3>📊 Tabla</h3>${htmlTabla(r)}</div></div>`;
}

/* ── Las canchas en vivo ───────────────────────────────────────────────── */
/* Rosendo lo pidió con un boceto que probó tocando (30-nov-2026): la reta
   se lleva MIRANDO las canchas. Cada jugador es una ficha; se toca una y
   luego se toca a dónde va (un lugar libre, u otro jugador para cambiarlos).
   El marcador va con − y ＋ en la misma cancha. Lo que se toca viaja al
   servidor: la caja, las tablets y la tele ven siempre lo mismo. */

/** El tablero de una ronda armada por RESTA, con la misma forma que el de una reta libre. */
function tableroDeRonda(r, ronda) {
  const enCancha = new Set();
  // TODAS las canchas de la reta, aunque la ronda no traiga partido en alguna:
  // antes sólo salían las que tenían partido, y con 7 jugadores se veía una
  // sola cancha y no había dónde meter a los que descansaban.
  const numeros = [...new Set([...r.canchas, ...ronda.partidos.map((p) => p.cancha)])];
  const canchas = numeros.map((n) => {
    const p = ronda.partidos.find((x) => x.cancha === n);
    if (!p) return { cancha: n, partidoId: null, minutos: null, sinMarcador: true, lugares: [null, null, null, null], p: [0, 0] };
    for (const x of [...p.equipo1, ...p.equipo2]) enCancha.add(x);
    return { cancha: p.cancha, partidoId: p.id, minutos: null, sinMarcador: p.puntos1 == null,
      lugares: [p.equipo1[0] ?? null, p.equipo1[1] ?? null, p.equipo2[0] ?? null, p.equipo2[1] ?? null],
      p: [p.puntos1 ?? 0, p.puntos2 ?? 0] };
  });
  const presentes = r.jugadores.filter((j) => j.llego && !j.cuentaCancelada && !j.seFue).flatMap((j) => [j.nombre, j.pareja].filter(Boolean));
  return { canchas, fila: presentes.filter((n) => !enCancha.has(n)) };
}

/** De quién es esta ficha: su renglón en la lista (para la cuenta) y lo que lleva hoy. */
function datosDeJugador(r, nombre) {
  const j = r.jugadores.find((x) => x.nombre === nombre || x.pareja === nombre);
  const t = r.tabla.find((x) => x.nombre === nombre) ?? r.tabla.find((x) => x.nombre.split(' / ').includes(nombre));
  return { j, pj: t?.jugados ?? 0, g: t?.ganados ?? 0, dif: t?.diferencia ?? 0 };
}

/** La cancha vista desde arriba, igual que en «Las canchas en vivo»: 44 × 20 pies, la cocina a cada lado de la red. */
function svgPista() {
  return `<svg viewBox="-3 -3 50 26" preserveAspectRatio="none" aria-hidden="true">
    <rect x="-3" y="-3" width="50" height="26" fill="var(--pista-afuera)"/>
    <rect x="0" y="0" width="44" height="20" fill="var(--pista)" stroke="var(--pista-raya)" stroke-width=".35"/>
    <rect x="15" y="0" width="14" height="20" fill="var(--pista-cocina)" stroke="var(--pista-raya)" stroke-width=".35"/>
    <line x1="0" y1="10" x2="15" y2="10" stroke="var(--pista-raya)" stroke-width=".35"/>
    <line x1="29" y1="10" x2="44" y2="10" stroke="var(--pista-raya)" stroke-width=".35"/>
    <line x1="22" y1="-1.2" x2="22" y2="21.2" stroke="var(--cromo-3)" stroke-width=".7" stroke-dasharray=".6 .3"/></svg>`;
}

function htmlTablero(r, t, { ronda = null }) {
  const libre = r.organiza === 'libre';
  const puedo = operar() && r.estado !== 'cerrada';
  const nombreC = (c) => esc(config().canchas[c - 1]?.nombre ?? `Cancha ${c}`);
  const sel = R.sel;
  const ficha = (n, enFila, k) => {
    const d = datosDeJugador(r, n);
    const debe = d.j && !d.j.pago;
    return `<button type="button" class="ficha-vivo${enFila ? ' en-fila' : ''}${sel === n ? ' sel' : ''}${sel && sel !== n ? ' destino' : ''}${debe ? ' debe' : ''}${enFila && k < 4 ? ' sigue' : ''}"
      data-r="vivo-ficha" data-n="${esc(n)}" ${puedo ? '' : 'disabled'}>${esc(n)}<small>${enFila && k < 4 ? 'sigue · ' : ''}${debe ? 'debe' : 'pagó'}${r.marcadores ? ` · ${d.pj} PJ` : ''}</small></button>`;
  };
  const canchas = t.canchas.map((c) => {
    const lugar = (i) => (c.lugares[i] ? ficha(c.lugares[i], false, 9)
      : `<button type="button" class="hueco-vivo${sel ? ' destino' : ''}" data-r="vivo-hueco" data-c="${c.cancha}" data-i="${i}" ${puedo ? '' : 'disabled'}>${sel ? 'Aquí' : 'Libre'}</button>`);
    const lista = c.lugares.slice(0, 2).some(Boolean) && c.lugares.slice(2).some(Boolean);
    const pt = (lado) => `<div class="puntos-vivo${c.p[lado] > c.p[1 - lado] ? ' gana' : ''}">
        <button type="button" class="paso-vivo menos" data-r="vivo-punto" data-c="${c.cancha}" data-pid="${c.partidoId ?? ''}" data-lado="${lado}" data-d="-1" ${puedo ? '' : 'disabled'} aria-label="Quitar un punto ${lado ? 'a la derecha' : 'a la izquierda'}" ${lista ? '' : 'disabled'}>−</button>
        <b>${c.sinMarcador && !c.p[0] && !c.p[1] ? '–' : c.p[lado]}</b>
        <button type="button" class="paso-vivo mas" data-r="vivo-punto" data-c="${c.cancha}" data-pid="${c.partidoId ?? ''}" data-lado="${lado}" data-d="1" ${puedo ? '' : 'disabled'} aria-label="Punto ${lado ? 'a la derecha' : 'a la izquierda'}" ${lista ? '' : 'disabled'}>＋</button></div>`;
    return `<section class="cancha-vivo" aria-label="${nombreC(c.cancha)}">
      <header><b>${nombreC(c.cancha)}</b>${lista ? ''
        : !c.lugares.some(Boolean) ? '<span class="chip chip-libre">Libre ahora</span>' : !lista ? '<span class="chip chip-libre">faltan jugadores</span>' : ''}</header>
      <div class="pista-vivo">${svgPista()}<div class="lados-vivo"><div class="lado-vivo">${lugar(0)}${lugar(1)}</div><div class="lado-vivo">${lugar(2)}${lugar(3)}</div></div></div>
      ${r.marcadores ? `<div class="marcador-vivo">${pt(0)}${pt(1)}</div>` : ''}
      ${libre && puedo ? `<div class="fila-config"><button class="btn btn-oscuro" data-r="vivo-terminar" data-c="${c.cancha}" ${lista ? '' : 'disabled'}>✔ Terminó el partido</button>
        <button class="btn btn-chico" data-r="vivo-vaciar" data-c="${c.cancha}" ${c.lugares.some(Boolean) ? '' : 'disabled'}>Vaciar</button></div>` : ''}
    </section>`;
  }).join('');
  const dsel = sel ? datosDeJugador(r, sel) : null;
  const enFilaSel = sel && t.fila.includes(sel);
  return `<div class="tablero-vivo" data-ronda="${ronda ?? ''}">
    ${sel ? `<div class="aviso-vivo"><span><b>${esc(sel)}</b>: toca un lugar libre de cualquier cancha para ponerlo ahí, o a otro jugador para intercambiarlos.</span>
      <span>${libre && enFilaSel ? '<button type="button" data-r="vivo-sigue">⏫ Le toca primero</button>' : ''}
        ${!enFilaSel ? '<button type="button" data-r="vivo-sacar">A la banca</button>' : ''}
        <button type="button" data-r="vivo-ver">👤 Su ficha</button>
        ${dsel?.j?.cuentaId && !dsel.j.pago ? `<button type="button" data-r="cuenta" data-id="${dsel.j.cuentaId}">Abrir su cuenta</button>` : ''}
        <button type="button" data-r="vivo-soltar">Cancelar</button></span></div>` : ''}
    ${R.fichaDe ? htmlFichaVivo(r) : ''}
    <div class="canchas-vivo" style="--n:${t.canchas.length}">${canchas}</div>
    <div class="banca-vivo"><div class="fila-config"><b>🪑 ${libre ? 'Esperan su turno' : 'Descansan esta ronda'}${t.fila.length ? ` · ${t.fila.length}` : ''}</b>
        ${libre && puedo ? `<button class="btn btn-chico" data-r="vivo-acomodar" ${t.fila.length ? '' : 'disabled'}>🎲 Que RESTA los acomode</button>` : ''}</div>
      ${t.fila.length ? `<div class="fichas-banca">${t.fila.map((n, k) => ficha(n, libre, k)).join('')}</div>`
        : `<p class="poco">${libre ? 'Todos los que llegaron están en una cancha.' : 'Nadie descansa en esta ronda.'}</p>`}
      ${t.fila.length ? `<p class="poco">${libre ? 'El que más lleva esperando va primero. Toca a alguien y «⏫ Le toca primero» si ellos deciden otro orden.'
        : 'Si una cancha quedó libre, toca a uno que descansa y luego un lugar libre: así juegan todos.'}</p>` : ''}</div>
  </div>`;
}

/** La ficha del jugador escogido: su cuenta, lo de hoy y su ranking. */
function htmlFichaVivo(r) {
  const n = R.fichaDe.nombre, d = datosDeJugador(r, n), k = R.fichaDe.ranking;
  return `<div class="ficha-vivo-panel"><div class="fila-config"><b>👤 ${esc(n)}</b><button class="btn btn-chico" data-r="vivo-cerrar-ficha">Cerrar</button></div>
    <div class="dato"><span>Su cuenta</span><span class="chip ${d.j?.pago ? 'chip-juego' : 'chip-termino'}">${!d.j ? 'sin cuenta' : d.j.pago ? 'pagada' : `debe ${d.j.precio != null ? formatear(d.j.precio) : ''}`}</span></div>
    <div class="dato"><span>Hoy</span><b>${d.pj} jugados · ${d.g} ganados · ${d.dif > 0 ? '+' : ''}${d.dif}</b></div>
    <div class="dato"><span>Ranking</span><b>${k === undefined ? 'buscando…' : k ? `${'★'.repeat(k.estrellas ?? 3)} · ${k.puntos ?? 0} pts · ${k.partidos ?? 0} partidos` : 'todavía no aparece'}</b></div>
    ${d.j?.cuentaId && !d.j.pago ? `<button class="btn btn-ambar" data-r="cuenta" data-id="${d.j.cuentaId}">Abrir su cuenta</button>` : ''}</div>`;
}

/** Reta libre: se organizan ellos. Sólo arrancar, y anotar partidos si se llevan marcadores. */
function htmlJuegoLibre(r) {
  const nombre = (c) => esc(config().canchas[c - 1]?.nombre ?? `Cancha ${c}`);
  const cerrada = r.estado === 'cerrada';
  // Quién puede salir en un partido: los que llegaron (y su pareja, si vienen en pareja).
  const presentes = r.jugadores.filter((j) => j.llego && !j.cuentaCancelada).flatMap((j) => [j.nombre, j.pareja].filter(Boolean));
  const elegir = (id) => `<select class="campo" id="${id}"><option value="">—</option>${presentes.map((n) => `<option>${esc(n)}</option>`).join('')}</select>`;
  // Sin reloj ni «empezar» (Rosendo, 30-nov-2026): juegan todo lo que puedan
  // en el horario de la reta. En cuanto alguien entra a una cancha, está en juego.
  const arriba = cerrada ? '<p class="poco">La reta terminó.</p>'
    : `<p class="poco">De ${textoHora(r.inicio)} a ${textoHora(r.fin)} · ${r.llegaron} ${r.llegaron === 1 ? 'llegó' : 'llegaron'}.
        ${r.llegaron ? 'Acomódalos en las canchas; el marcador lo llevan si quieren.' : 'Marca quién llegó en el paso 3 y aquí aparecen para acomodarlos.'}</p>
       ${r.estado === 'jugando' && operar() ? '<div class="fila-config"><button class="btn btn-oscuro" data-r="paso" data-v="cierre">Terminar la reta →</button></div>' : ''}`;
  const anotar = r.marcadores && operar() && r.estado !== 'abierta' ? `<details class="caja-config"><summary><b>Anotar a mano un partido que no pasó por el tablero</b></summary>
      <p class="poco">Cuando te digan cómo quedaron. Uno contra uno, o dos contra dos (deja vacío el segundo de cada lado si fue uno contra uno).</p>
      <div class="partido-libre">
        <div class="lado-libre">${elegir('pl-a1')}${elegir('pl-a2')}<input class="pts" id="pl-p1" inputmode="numeric" placeholder="pts" aria-label="Puntos del primer equipo"></div>
        <div class="poco" style="text-align:center">contra</div>
        <div class="lado-libre">${elegir('pl-b1')}${elegir('pl-b2')}<input class="pts" id="pl-p2" inputmode="numeric" placeholder="pts" aria-label="Puntos del segundo equipo"></div>
      </div>
      <div class="fila-config"><span>Cancha</span><select class="campo" id="pl-cancha" style="max-width:220px">${r.canchas.map((c) => `<option value="${c}">${nombre(c)}</option>`).join('')}</select>
        <button class="btn btn-ambar" data-r="anotar-partido">Anotar</button></div>
    </details>` : '';
  const lista = r.partidosLibres.length ? `<div class="caja-config"><h3>Partidos de hoy (${r.partidosLibres.length})</h3>
      <div class="partidos-reta">${r.partidosLibres.map((p) => {
        const g1 = p.puntos1 != null && p.puntos1 > p.puntos2, g2 = p.puntos2 != null && p.puntos2 > p.puntos1;
        return `<div class="partido-reta"><div class="pcab">${nombre(p.cancha)} 🏓${p.puntos1 == null ? ' <small>sin marcador</small>' : ''} ${operar() ? `<button class="quitar" data-r="quitar-partido" data-id="${p.id}" aria-label="Quitar este partido">✕</button>` : ''}</div>
          <div class="equipo-reta${g1 ? ' gana' : ''}"><span>${p.equipo1.map(esc).join('<br>')}</span>
            <input inputmode="numeric" class="pts" data-partido="${p.id}" data-lado="1" value="${p.puntos1 ?? ''}" ${operar() ? '' : 'disabled'} aria-label="Puntos"></div>
          <div class="equipo-reta${g2 ? ' gana' : ''}"><span>${p.equipo2.map(esc).join('<br>')}</span>
            <input inputmode="numeric" class="pts" data-partido="${p.id}" data-lado="2" value="${p.puntos2 ?? ''}" ${operar() ? '' : 'disabled'} aria-label="Puntos"></div></div>`;
      }).join('')}</div></div>` : '';
  return `<div class="rondas-reta con-tablero">
    <div><div class="caja-config"><div class="ronda-cabeza"><h3>🏓 Las canchas</h3></div>${arriba}
      ${r.vivo && r.llegaron && r.estado !== 'cerrada' ? htmlTablero(r, r.vivo, {}) : ''}</div>
      ${anotar}${lista}</div>
    ${r.marcadores ? `<div class="caja-config"><h3>📊 Tabla</h3>${htmlTabla(r)}</div>` : ''}</div>`;
}

function htmlTabla(r) {
  if (!r.tabla.length) return '<p class="poco">Aparece en cuanto se anoten marcadores.</p>';
  return `<table class="tarifas"><thead><tr><th>#</th><th>${r.formato === 'parejas' ? 'Pareja' : 'Jugador'}</th><th>PJ</th><th>G</th><th>Dif</th></tr></thead><tbody>${
    r.tabla.map((x, i) => `<tr><td><b>${['🥇', '🥈', '🥉'][i] ?? i + 1}</b></td><td>${esc(x.nombre)}</td><td>${x.jugados}</td><td><b>${x.ganados}</b></td><td>${x.diferencia > 0 ? '+' : ''}${x.diferencia}</td></tr>`).join('')}</tbody></table>`;
}

function htmlCierre(r) {
  // Lo dice el servidor: quien tiene la cuenta cancelada no debe nada (antes
  // salía aquí aunque no hubiera cuenta que cobrarle).
  const sinPagar = r.faltanDePagar ?? [];
  return `<div class="dos-cajas">
    <div class="caja-config"><h3>🏆 Ganadores</h3>${htmlTabla(r)}
      ${sinPagar.length ? `<p class="nota-roja">⚠ Falta que paguen: ${sinPagar.map(esc).join(', ')}. Sus cuentas siguen abiertas en Mesas.</p>` : r.llegaron ? '<p class="nota-verde">✓ Todos pagaron.</p>' : ''}
      ${r.estado !== 'cerrada' && operar() ? '<button class="btn btn-ambar" data-r="cerrar">Cerrar la reta y liberar las canchas</button>' : ''}</div>
    <div class="caja-config"><h3>El mensaje de resultados</h3><div class="mensaje-wa">${esc(r.textos.resultados)}</div>
      <button class="btn btn-wa" data-r="copiar" data-texto="resultados">📋 Copiar para WhatsApp</button></div></div>`;
}

/* ── El cronómetro de la ronda ─────────────────────────────────────────── */

let recibido = Date.now();
function moverCronometro() {
  const el = document.getElementById('reta-crono');
  const k = R.reta?.cronometro;
  if (!el || !k) return;
  const pasa = Math.floor((Date.now() - recibido) / 1000);
  const s = k.tipo === 'cuenta-atras' ? k.segundos - pasa : k.segundos + pasa;
  const t = `${Math.floor(Math.abs(s) / 60)}:${String(Math.abs(s) % 60).padStart(2, '0')}`;
  el.textContent = k.tipo === 'cuenta-atras' && s <= 0 ? '¡Tiempo!' : t;
  el.classList.toggle('poco', k.tipo === 'cuenta-atras' && s > 0 && s <= 60);
  el.classList.toggle('fin', k.tipo === 'cuenta-atras' && s <= 0);
}

/* ── Toques ────────────────────────────────────────────────────────────── */

async function mandar(ruta, cuerpo, ok) {
  try {
    const r = await api.enviar(ruta, cuerpo);
    if (r.reta) { R.reta = r.reta; recibido = Date.now(); }
    if (r.leido) R.leido = r.leido;
    R.lista = (await api.obtener('/api/retas')).retas;
    if (ok) avisar(ok);
    repintar();
    return r;
  } catch (e) { avisar(e.message, true); return null; }
}

/**
 * Los ajustes de una reta ya creada: canchas, máximo, 1 contra 1, marcador.
 * Antes no había forma de cambiarlos, y «⚙️ Precios y reglas» sólo estaba en
 * la lista de retas; desde aquí se llega a los dos.
 */
async function ajustesVentana(r) {
  const cfg = config();
  const valor = await ventana({
    titulo: `⚙️ Ajustes de «${r.titulo}»`,
    cuerpo: `<label class="etiqueta-campo">Canchas de la reta</label>
      <div class="opciones-duracion">${cfg.canchas.map((c, i) => `<label class="check-cancha"><input type="checkbox" value="${i + 1}" data-aj-cancha ${r.canchas.includes(i + 1) ? 'checked' : ''} ${c.activa ? '' : 'disabled'}> ${esc(c.nombre)}${c.activa ? '' : ' (fuera de servicio)'}</label>`).join('')}</div>
      <p class="poco">Agregar una cancha la aparta en la agenda de ${textoHora(r.inicio)} a ${textoHora(r.fin)}; quitarla la deja libre para rentar.</p>
      <label class="etiqueta-campo">Máximo de jugadores</label><input class="campo corto" type="number" min="4" max="64" id="aj-max" value="${r.max}">
      ${r.organiza === 'resta' ? `<label class="interruptor-config"><span>Si sobran jugadores, juegan 1 contra 1 en las canchas libres
          <small>Así descansa el menos posible: con 7 y 3 canchas, un 2 contra 2 y un 1 contra 1.</small></span>
          <input type="checkbox" id="aj-singles" ${r.singles ? 'checked' : ''}></label>` : ''}`,
    botones: [
      ...(puede('ajustes.cambiar') ? [{ texto: '⚙️ Precios y reglas', valor: 'precios' }] : []),
      { texto: 'Cancelar', valor: null },
      { texto: 'Guardar', clase: 'btn-ambar', valor: (fondo) => ({
        canchas: [...fondo.querySelectorAll('[data-aj-cancha]:checked')].map((x) => Number(x.value)),
        max: Number(fondo.querySelector('#aj-max').value),
        ...(fondo.querySelector('#aj-singles') ? { singles: fondo.querySelector('#aj-singles').checked } : {}),
        ...(fondo.querySelector('#aj-marcadores') ? { marcadores: fondo.querySelector('#aj-marcadores').checked } : {}),
      }) },
    ],
  });
  if (!valor) return;
  if (valor === 'precios') return irAPrecios();
  if (!valor.canchas.length) return avisar('Escoge al menos una cancha.', true);
  const hecho = await mandar(`/api/retas/${r.id}/ajustes`, valor, null);
  if (hecho) avisar(hecho.aviso ? `Guardado, pero las rondas no se pudieron rehacer: ${hecho.aviso}` : 'Ajustes guardados', Boolean(hecho.aviso));
}

/** Un toque en las canchas en vivo. */
async function tocarVivo(que, b, r) {
  const ronda = Number(b.closest('.tablero-vivo')?.dataset.ronda) || null;
  // Si no se pudo (p. ej. otra pantalla ya cambió esa cancha), se vuelve a
  // traer la reta para que lo que se ve aquí sea lo de verdad.
  const mover = async (cuerpo) => {
    R.sel = null;
    const h = await mandar(`/api/retas/${r.id}/vivo`, { ...cuerpo, ronda }, null);
    if (!h) await cargar();
    return h;
  };
  if (que === 'vivo-soltar') { R.sel = null; return repintar(); }
  if (que === 'vivo-cerrar-ficha') { R.fichaDe = null; return repintar(); }
  if (que === 'vivo-ficha') {
    const n = b.dataset.n;
    if (!R.sel) { R.sel = n; return repintar(); }
    if (R.sel === n) { R.sel = null; return repintar(); }
    return mover({ accion: 'cambiar', a: R.sel, b: n });
  }
  // Cómo se ve AQUÍ esa cancha: si en otra pantalla ya cambió, el servidor no
  // lo hace a ciegas (avisa y esta pantalla se pone al día).
  const comoSeVe = (c) => r.vivo?.canchas.find((x) => x.cancha === Number(c))?.lugares;
  if (que === 'vivo-hueco') {
    if (!R.sel) return avisar('Primero toca al jugador que va en ese lugar.');
    // `habia: null`: aquí ese lugar se veía libre.
    return mover({ accion: 'poner', nombre: R.sel, cancha: Number(b.dataset.c), lugar: Number(b.dataset.i), ...(r.vivo ? { habia: null } : {}) });
  }
  if (que === 'vivo-sigue') { const n = R.sel; const h = await mover({ accion: 'sigue', nombre: n }); if (h) avisar(`${n} es el siguiente`); return h; }
  if (que === 'vivo-sacar') return mover({ accion: 'sacar', nombre: R.sel });
  if (que === 'vivo-ver') {
    const n = R.sel; R.sel = null; R.fichaDe = { nombre: n, ranking: undefined }; repintar();
    try { R.fichaDe.ranking = (await api.obtener(`/api/ranking/${encodeURIComponent(n)}`)).jugador; } catch { if (R.fichaDe?.nombre === n) R.fichaDe.ranking = null; }
    return repintar();
  }
  if (que === 'vivo-punto') {
    const h = await mandar(`/api/retas/${r.id}/vivo`, { accion: 'punto', cancha: Number(b.dataset.c), partidoId: Number(b.dataset.pid) || null,
      lado: Number(b.dataset.lado), delta: Number(b.dataset.d), ronda, esperado: comoSeVe(b.dataset.c) }, null);
    if (!h) await cargar();
    return h;
  }
  if (que === 'vivo-acomodar') return mover({ accion: 'acomodar' });
  if (que === 'vivo-vaciar') return mover({ accion: 'vaciar', cancha: Number(b.dataset.c) });
  if (que === 'vivo-terminar') {
    const c = r.vivo?.canchas.find((x) => x.cancha === Number(b.dataset.c));
    // La cancha ya no es de la reta (otra pantalla la quitó en ⚙️ Ajustes y
    // aquí todavía se veía): antes el toque tronaba sin decir nada.
    if (!c) {
      avisar('Esa cancha ya no es de esta reta: la quitaron en ⚙️ Ajustes, quizá en otra pantalla. Los que estaban ahí pasaron a esperar su turno.', true);
      return cargar();
    }
    const hayGanador = r.marcadores && c.p[0] !== c.p[1];
    // No es torneo: quién se queda en la cancha lo deciden ellos (o caja) cada vez.
    const quedan = await ventana({
      titulo: 'Terminó el partido',
      cuerpo: `<p class="texto-ventana">${hayGanador || (r.marcadores && (c.p[0] || c.p[1])) ? `Quedaron <b>${c.p[0]} – ${c.p[1]}</b>: se anota en la tabla y cuenta para el ranking.` : 'No llevaron marcador: queda en su historial como jugado, sin resultado.'}<br>¿Quién se queda en la cancha?</p>`,
      botones: [{ texto: 'Cancelar', valor: null }, { texto: 'Se quedan los cuatro', valor: 'todos' },
        ...(hayGanador ? [{ texto: 'Se quedan los que ganaron', valor: 'ganadores' }] : []),
        { texto: 'Salen todos', valor: 'nadie', clase: 'btn-ambar' }],
    });
    if (!quedan) return;
    return mover({ accion: 'terminar', cancha: c.cancha, quedan, esperado: c.lugares, puntos: c.p });
  }
}

async function copiar(texto) {
  try { await navigator.clipboard.writeText(texto); avisar('Copiado. Ahora pégalo en el grupo de WhatsApp.'); }
  catch {
    await ventana({ titulo: 'Copia este mensaje', cuerpo: `<textarea class="campo texto-whatsapp" rows="10" readonly>${esc(texto)}</textarea>`,
      botones: [{ texto: 'Listo', valor: true }], alAbrir: (f) => f.querySelector('textarea').select() });
  }
}

async function alTocar(e) {
  const b = e.target.closest('[data-r]');
  if (!b || b.disabled) return;
  const que = b.dataset.r, id = Number(b.dataset.id);
  const r = R.reta;

  if (que === 'reintentar') { R.error = null; R.lista = null; repintar(); return cargar(); }
  if (que === 'precios') return irAPrecios();
  if (que === 'nueva') { R.creando = true; R.borrador = null; return repintar(); }
  if (que === 'cancelar-nueva') { R.creando = false; return repintar(); }
  if (que === 'set') { const v = b.dataset.v; R.borrador[b.dataset.campo] = isNaN(Number(v)) ? v : Number(v); return repintar(); }
  if (que === 'cancha') {
    const n = Number(b.dataset.v), c = R.borrador.canchas;
    R.borrador.canchas = c.includes(n) ? c.filter((x) => x !== n) : [...c, n].sort();
    return repintar();
  }
  if (que === 'crear') {
    const hecho = await mandar('/api/retas', { ...R.borrador, marcadores: R.borrador.marcadores !== 'no', singles: R.borrador.singles !== 'no' }, 'Reta creada: las canchas quedaron apartadas en la agenda');
    if (hecho) { R.creando = false; R.paso = 'invitacion'; }
    return repintar();
  }
  if (que === 'abrir') { R.verRonda = null; R.paso = 'invitacion'; await cargar(id, { cerrar: true }); R.paso = pasoSugerido(R.reta); return repintar(); }
  if (que === 'volver') { R.reta = null; R.leido = null; R.verRonda = null; return cargar(null, { cerrar: true }); }
  if (que === 'paso') { R.paso = b.dataset.v; return repintar(); }
  if (que === 'tele') return ventanaTele(R.reta?.id ?? null);
  if (que === 'copiar') return copiar(r.textos[b.dataset.texto]);
  if (que === 'cancelar-reta') {
    const motivo = await pedirTexto('Cancelar la reta', '¿Por qué se cancela?', { sugerencias: ['Lluvia', 'No se juntaron suficientes', 'Se cambió de día'] });
    if (motivo) { await mandar(`/api/retas/${r.id}/cancelar`, { motivo }, 'Reta cancelada: las canchas quedaron libres'); R.reta = null; return cargar(null, { cerrar: true }); }
    return;
  }
  if (que === 'leer') {
    if (!$('reta-chat').value.trim()) return avisar('Primero pega el chat del grupo.', true);
    return leerPegado();
  }
  if (que === 'pegar') return pegarYLeer();
  if (que === 'whatsapp') return alternarWhatsapp();
  if (que === 'agregar') {
    const nombre = $('reta-nombre').value.trim();
    if (!nombre) return avisar('Escribe el nombre.', true);
    return mandar(`/api/retas/${r.id}/agregar`, { nombre }, `${nombre} quedó en la lista`);
  }
  if (que === 'baja') {
    const j = r.jugadores.find((x) => x.id === id);
    if (await confirmar('Dar de baja', `¿Quitar a ${esc(j.nombre)} de la lista? Sube el primero de la espera.`, 'Quitar')) {
      return mandar(`/api/retas/${r.id}/baja`, { jugadorId: id }, `${j.nombre} salió de la lista`);
    }
    return;
  }
  if (que === 'se-fue' || que === 'regreso') {
    const j = r.jugadores.find((x) => x.id === id);
    const regreso = que === 'regreso';
    if (!regreso && !(await confirmar(`${esc(j.nombre)} se fue`,
      `Ya no sale en las rondas que faltan${r.estado === 'jugando' ? ', que se rehacen solas' : ''}. Su cuenta y su pago quedan como están. Si regresa, toca «↩ Regresó».`, 'Se fue'))) return;
    try {
      const hecho = await api.enviar(`/api/retas/${r.id}/se-fue`, { jugadorId: id, regreso });
      R.reta = hecho.reta;
      avisar(hecho.aviso ? `Anotado, pero las rondas no se pudieron rehacer: ${hecho.aviso}` : regreso ? `${j.nombre} regresó: entra en las rondas que faltan` : `${j.nombre} ya no sale en las rondas que faltan`, Boolean(hecho.aviso));
    } catch (err) { avisar(err.message, true); }
    return repintar();
  }
  if (que === 'llego') return llegoVentana(r, id);
  if (que === 'cuenta') {
    try { const { cuenta } = await api.cuenta(id); alAbrirCuenta?.(cuenta); } catch (err) { avisar(err.message, true); }
    return;
  }
  if (que === 'armar') {
    const hecho = await mandar(`/api/retas/${r.id}/rondas`, {}, 'Rondas armadas');
    if (hecho) R.paso = 'rondas';
    return repintar();
  }
  if (que === 'empezar') return mandar(`/api/retas/${r.id}/empezar`, {}, r.organiza === 'libre' ? '▶ ¡A jugar! Se organizan entre ellos' : '▶ ¡A jugar! Corre el cronómetro de la primera ronda');
  if (que.startsWith('vivo-')) return tocarVivo(que, b, r);
  if (que === 'ajustes') return ajustesVentana(r);
  if (que === 'anotar-partido') {
    const v = (x) => $(x).value.trim();
    const hecho = await mandar(`/api/retas/${r.id}/partido`, {
      equipo1: [v('pl-a1'), v('pl-a2')].filter(Boolean), equipo2: [v('pl-b1'), v('pl-b2')].filter(Boolean),
      puntos1: v('pl-p1'), puntos2: v('pl-p2'), cancha: Number(v('pl-cancha')),
    }, 'Partido anotado');
    return hecho;
  }
  if (que === 'quitar-partido') {
    if (await confirmar('Quitar el partido', 'Se quita de la tabla y del ranking. Si sólo está mal el marcador, mejor corrígelo en su cuadro.', 'Quitar')) {
      return mandar(`/api/retas/${r.id}/quitar-partido`, { partidoId: id }, 'Partido quitado');
    }
    return;
  }
  if (que === 'ver-ronda') { R.verRonda = b.dataset.v ? Number(b.dataset.v) : null; return repintar(); }
  if (que === 'ronda') { R.verRonda = null; return mandar(`/api/retas/${r.id}/ronda`, { delta: Number(b.dataset.v) }, null); }
  if (que === 'cerrar') {
    const tope = r.estado === 'jugando' ? r.rondaActual : 0;
    const faltan = r.rondas.filter((x) => x.numero <= tope).flatMap((x) => x.partidos).filter((x) => x.puntos1 == null).length;
    const aviso = faltan ? `<b>Faltan ${faltan} ${faltan === 1 ? 'marcador' : 'marcadores'} de las rondas que ya se jugaron</b>: sin ellos esos partidos no cuentan en la tabla ni en el ranking. Puedes anotarlos después desde «4 · Rondas».<br><br>` : '';
    if (await confirmar('Cerrar la reta', `${aviso}Las canchas quedan libres y la tabla queda como resultado final.`, 'Cerrar')) {
      return mandar(`/api/retas/${r.id}/cerrar`, {}, 'Reta cerrada. Copia los resultados para el grupo.');
    }
  }
}

async function alCambiar(e) {
  const t = e.target;
  if (t.dataset.campoR && R.borrador) {
    const c = t.dataset.campoR;
    if (c === 'bebida') R.borrador.bebida = t.checked;
    else if (c === 'precio') {
      const v = aCentavos(t.value);
      if (v == null) return avisar('Ese precio no se entiende. Escribe sólo números, por ejemplo 150.', true);
      R.borrador.precio = v;
    } else if (['inicio', 'fin', 'max'].includes(c)) R.borrador[c] = Number(t.value);
    else if (c === 'titulo') {
      R.borrador.titulo = t.value;
      // Si lo borró o dejó el de fábrica, el nombre sigue siendo el del día.
      R.borrador.tituloAMano = Boolean(t.value.trim()) && t.value.trim() !== tituloDeFabrica(R.borrador.fecha);
    } else if (c === 'fecha') {
      R.borrador.fecha = t.value;
      // Cambió el día y el nombre no lo escribió nadie: «Retas domingo» pasa a
      // «Retas lunes». Antes se creaba «Retas domingo» para un lunes.
      if (!R.borrador.tituloAMano) {
        R.borrador.titulo = tituloDeFabrica(t.value);
        const campo = document.querySelector('[data-campo-r="titulo"]');
        if (campo) campo.value = R.borrador.titulo;
      }
    } else R.borrador[c] = t.value;
    // Sin redibujar: el «change» llega al salir del campo, justo cuando se toca
    // otro botón, y redibujar hacía que ese primer toque se perdiera.
    return;
  }
  if (t.dataset.partido) {
    // Se manda cuando están los dos marcadores del partido.
    const id = Number(t.dataset.partido);
    const p1 = document.querySelector(`[data-partido="${id}"][data-lado="1"]`).value.trim();
    const p2 = document.querySelector(`[data-partido="${id}"][data-lado="2"]`).value.trim();
    if ((p1 === '') !== (p2 === '')) return;
    return mandar(`/api/retas/${R.reta.id}/marcador`, { partidoId: id, puntos1: p1, puntos2: p2 }, null);
  }
}

async function llegoVentana(r, jugadorId) {
  const j = r.jugadores.find((x) => x.id === jugadorId);
  let productoId = null;
  if (r.bebida) {
    // La bebida de cortesía: se escoge cuál, para que salga a barra y el
    // almacén sepa qué se fue, aunque no se cobre.
    // Sólo las que no cuestan más que la reta (el servidor también lo revisa):
    // así no se va de cortesía una botella de vino.
    // Si en ⚙️ Precios y reglas se escogió cuáles entran, sólo ésas.
    const escogidas = config().bebidasReta ?? [];
    const bebidas = estado.menu.productos.filter((p) => (escogidas.length ? escogidas.includes(p.id) : ['Bebidas', 'Refrescos'].includes(p.familia))
      && (r.cobro !== 'fijo' || p.precio <= r.precio));
    productoId = await ventana({
      titulo: `${j.nombre} llegó · ¿qué bebida de cortesía?`,
      cuerpo: `<p class="poco">Se anota de cortesía en su cuenta. Lo demás que pida se cobra normal.</p>
        <input class="campo" id="beb-buscar" placeholder="Buscar… (cerveza, agua)" autocomplete="off">
        <div class="opciones-duracion" id="beb-lista">${bebidas.map((p) => `<button type="button" class="opcion" data-beb="${p.id}" data-n="${esc(p.nombre.toLowerCase())}">${esc(p.icono ?? '')} ${esc(p.nombre)}</button>`).join('')}</div>`,
      botones: [{ texto: 'Cancelar', valor: null }, { texto: 'Después, sin bebida', valor: 0 }],
      alAbrir: (f, terminar) => {
        f.querySelectorAll('[data-beb]').forEach((x) => x.addEventListener('click', () => terminar(Number(x.dataset.beb))));
        f.querySelector('#beb-buscar').addEventListener('input', (e) => {
          const q = e.target.value.toLowerCase().trim();
          f.querySelectorAll('[data-beb]').forEach((x) => { x.hidden = q && !x.dataset.n.includes(q); });
        });
      },
    });
    if (productoId === null) return;
  }
  // La bebida pregunta su submenú (qué cerveza, cómo va) igual que al anotarla en la cuenta:
  // antes salía a barra sin decir cuál.
  let detalle = '';
  const prod = productoId ? estado.menu.productos.find((p) => p.id === productoId) : null;
  if (prod?.opciones) {
    detalle = await preguntarOpciones(prod);
    if (detalle === null) return;
  }
  return mandarLlego(r, j, { jugadorId, productoId: productoId || null, detalle });
}

/**
 * «Llegó», con la pregunta de los nombres repetidos (Rosendo, 30-nov-2026).
 * En Mesas sólo puede haber una cuenta abierta con cada nombre: si ya hay
 * otra «Reta · Carlos» (de otra reta, de otro día), el servidor no hace nada
 * y contesta `mismoNombre`. Caja decide: «Sí, es él» la junta en esa cuenta;
 * «No, es otro» le pone apellido o apodo y tiene la suya. La decisión viaja
 * en la misma petición, así que dos tablets no se pisan.
 */
async function mandarLlego(r, j, cuerpo) {
  for (;;) {
    let hecho;
    try {
      hecho = await api.enviar(`/api/retas/${r.id}/llego`, cuerpo);
    } catch (e) {
      avisar(e.message, true);
      // Si lo que no sirvió fue el nombre nuevo («ya hay un Gil»), se vuelve a pedir.
      if (!cuerpo.otroNombre) return null;
      const otro = await pedirOtroNombre(cuerpo.otroNombre);
      if (!otro) return null;
      cuerpo = { ...cuerpo, otroNombre: otro };
      continue;
    }
    if (hecho.reta) { R.reta = hecho.reta; recibido = Date.now(); }
    try { R.lista = (await api.obtener('/api/retas')).retas; } catch { /* la lista se pone al día con el siguiente aviso */ }
    repintar();
    const m = hecho.mismoNombre;
    if (!m) {
      const ya = hecho.reta?.jugadores.find((x) => x.id === j.id);
      avisar(`${ya?.nombre ?? j.nombre} llegó: su cuenta ya está abierta en Mesas`);
      return hecho;
    }
    const decision = await ventana({
      titulo: m.puedeJuntar ? '¿Es la misma persona?' : 'Dos jugadores con el mismo nombre',
      cuerpo: `<p class="texto-ventana">${esc(m.pregunta)}</p>
        ${m.puedeJuntar ? `<p class="poco"><b>Sí, es él:</b> su reta se suma a esa cuenta y paga todo junto.<br>
          <b>No, es otro:</b> le pones su apellido o un apodo y tiene su propia cuenta.</p>` : ''}`,
      botones: [{ texto: 'Cancelar', valor: null }, { texto: 'No, es otro', valor: 'otro' },
        ...(m.puedeJuntar ? [{ texto: 'Sí, es él', valor: 'juntar', clase: 'btn-ambar' }] : [])],
    });
    if (!decision) return null;
    if (decision === 'juntar') { cuerpo = { ...cuerpo, juntarCon: m.cuentaId }; continue; }
    const otro = await pedirOtroNombre(m.nombre ?? j.nombre);
    if (!otro) return null;
    cuerpo = { ...cuerpo, otroNombre: otro, juntarCon: null };
  }
}

/** «No, es otro»: su nombre con apellido o apodo, como en Clientes. */
function pedirOtroNombre(actual) {
  // Si llegó del chat con su número, se escribe el nombre desde cero.
  const base = /^[+\d…]/.test(actual) ? '' : `${String(actual).replace(/\s+\(.*\)$/, '')} `;
  return pedirTexto('No, es otro', `¿Cómo lo distinguimos? Con su apellido o un apodo, por ejemplo «${base.trim() || 'Pepe'} Luna» o «${base.trim() || 'Pepe'} (el alto)». Así sale en la lista y en su cuenta.`, { valor: base });
}

async function ventanaTele(retaId = null) {
  // Desde una reta, la tele queda fija en ESA reta (aunque sea de otra fecha).
  const cola = retaId ? `?reta=${retaId}` : '';
  let url = `${location.protocol}//${location.host}/tablero.html${cola}`;
  try {
    const red = await api.red();
    if (red?.principal?.url) url = `${red.principal.url.replace(/\/$/, '')}/tablero.html${cola}`;
  } catch { /* se queda la de esta pantalla */ }
  await ventana({
    titulo: '📺 Pantalla para la tele de los jugadores',
    cuerpo: `<p>Ábrela en cualquier tele con navegador, una computadora vieja o una tablet conectada al WiFi del bar. <b>No pide PIN</b> y no enseña nada de dinero: sólo tiempos, marcadores, quién sigue y la tabla. Si no hay reta, enseña cómo van las canchas.</p>
      <div class="tele-qr">${svgQR(url)}</div>
      <p class="url-tele"><b>${esc(url)}</b></p>
      <p class="poco">Escríbela en el navegador de la tele, o escanea el código con la tablet. Luego toca «Pantalla completa».</p>`,
    botones: [{ texto: 'Abrir aquí', valor: 'abrir' }, { texto: 'Listo', clase: 'btn-ambar', valor: true }],
  }).then((v) => { if (v === 'abrir') window.open(`/tablero.html${cola}`, '_blank'); });
}
