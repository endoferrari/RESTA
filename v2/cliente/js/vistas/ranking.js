/**
 * CLIENTE · RANKING E HISTORIAL
 * ─────────────────────────────────────────────────────────────────────────────
 * Pestaña 📈 Ranking de Canchas. La tabla de PUNTOS (lo que se presume), el
 * NIVEL en estrellas (lo que sirve para armar canchas parejas) y la ficha de
 * cada jugador con su historial. Caja puede poner el nivel de inicio de
 * alguien nuevo y unir dos nombres que son la misma persona.
 *
 * Nada se calcula aquí: lo manda el servidor desde los marcadores.
 */

import { api } from '../api.js';
import { puede } from '../estado.js';
import { esc, avisar, confirmar, pintarConservando } from '../ui.js';

const K = { lista: null, error: null, cargando: false, periodo: 'todo', buscar: '', sel: null, ficha: null };
const operar = () => puede('canchas.operar');
const estrellas = (n) => '★'.repeat(n) + '<span class="apagada">' + '★'.repeat(5 - n) + '</span>';
const fechaCorta = (f) => (f ? f.split('-').reverse().slice(0, 2).join('/') : '');

export function iniciarRanking() {
  const pantalla = document.getElementById('pantalla-canchas');
  pantalla.addEventListener('click', (e) => { if (e.target.closest('#ranking-zona')) alTocar(e); });
  pantalla.addEventListener('change', (e) => { if (e.target.closest('#ranking-zona')) alCambiar(e); });
  pantalla.addEventListener('input', (e) => {
    if (e.target.id === 'ranking-buscar') { K.buscar = e.target.value; pintarTabla(); }
  });
}

export async function alCambiarRanking() {
  if (document.getElementById('ranking-zona')) await cargar();
}

function desde() {
  const hoy = new Date();
  if (K.periodo === 'anio') return `${hoy.getFullYear()}-01-01`;
  if (K.periodo === 'tres') return new Date(hoy.getFullYear(), hoy.getMonth() - 3, hoy.getDate()).toLocaleDateString('sv-SE');
  return null;
}

async function cargar() {
  try {
    const d = desde();
    K.lista = (await api.obtener(`/api/ranking${d ? `?desde=${d}` : ''}`)).jugadores;
    if (K.sel) K.ficha = (await api.obtener(`/api/ranking/${encodeURIComponent(K.sel)}${d ? `?desde=${d}` : ''}`)).jugador;
    K.error = null;
  } catch (e) {
    K.error = e.message;
    if (K.lista === null) K.lista = [];
  }
  repintar();
}

function repintar() {
  const z = document.getElementById('ranking-zona');
  if (z) pintarConservando(z, htmlInterior());
}

export function htmlRanking() {
  if (K.lista === null && !K.cargando) { K.cargando = true; cargar().finally(() => { K.cargando = false; }); }
  return `<div id="ranking-zona">${htmlInterior()}</div>`;
}

function htmlInterior() {
  if (K.error) {
    return `<div class="vacio"><div class="vacio-icono">⚠️</div><div class="vacio-titulo">No pude traer el ranking</div>
      <div class="vacio-nota">${esc(K.error)}</div><button class="btn btn-ambar" data-k="reintentar" style="margin-top:12px">Volver a intentar</button></div>`;
  }
  if (K.lista === null) return '<p class="vacio">Calculando el ranking…</p>';
  const seg = [['todo', 'Siempre'], ['anio', 'Este año'], ['tres', 'Últimos 3 meses']];
  return `<div class="ranking-arriba">
      <span class="seg">${seg.map(([v, t]) => `<button type="button" class="${K.periodo === v ? 'on' : ''}" data-k="periodo" data-v="${v}">${t}</button>`).join('')}</span>
      <input id="ranking-buscar" class="campo" placeholder="Buscar jugador…" value="${esc(K.buscar)}">
      ${operar() ? '<button class="btn" data-k="alta">＋ Jugador nuevo con su nivel</button>' : ''}
    </div>
    <p class="poco"><b>Puntos</b> (lo que se presume): ganar 3 · perder 1 · ir a una reta 2 · jugar un torneo o liga 5 (con al menos un partido jugado) · campeón de Oro 30, Plata 20, Bronce 12 (subcampeón 20, 12, 6). En una liga sin liguilla gana el 1.º de la tabla: la división A cuenta como Oro, la B como Plata y la C como Bronce. Nunca bajan.
      <b>Nivel ★</b> (para armar canchas parejas): sube al ganar y baja al perder; sube más si le ganas a alguien mejor. Con menos de 5 partidos todavía es «nuevo».</p>
    <div class="ranking-cuerpo"><div id="ranking-tabla">${htmlTabla()}</div><aside class="ficha-ranking">${htmlFicha()}</aside></div>`;
}

function pintarTabla() {
  const t = document.getElementById('ranking-tabla');
  if (t) t.innerHTML = htmlTabla();
}

function htmlTabla() {
  if (!K.lista.length) {
    return `<div class="vacio"><div class="vacio-icono">📈</div><div class="vacio-titulo">Todavía no hay partidos con marcador</div>
      <div class="vacio-nota">El ranking se llena solo con los marcadores de las retas y los torneos.</div></div>`;
  }
  const q = K.buscar.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const lista = q ? K.lista.filter((j) => j.clave.includes(q)) : K.lista;
  return `<div class="tabla-desliza"><table class="tabla-torneo ranking">
    <thead><tr><th>#</th><th>Jugador</th><th>Nivel</th><th>Puntos</th><th>Partidos</th><th>G–P</th><th>Racha</th><th>Último</th></tr></thead>
    <tbody>${lista.map((j) => `<tr class="${K.sel === j.clave ? 'sel' : ''}" data-k="ficha" data-v="${esc(j.clave)}">
      <td>${j.lugar <= 3 ? ['🥇', '🥈', '🥉'][j.lugar - 1] : j.lugar}</td>
      <td><b>${esc(j.nombre)}</b>${j.trofeos.length ? ` <span title="Copas ganadas">🏆${j.trofeos.length > 1 ? `×${j.trofeos.length}` : ''}</span>` : ''}</td>
      <td class="estrellas">${estrellas(j.estrellas)}${j.provisional ? ' <small>nuevo</small>' : ''}</td>
      <td><b>${j.puntos}</b></td><td>${j.partidos}</td><td>${j.ganados}–${j.perdidos}</td>
      <td>${j.racha >= 2 ? `🔥 ${j.racha}` : j.racha <= -2 ? `❄️ ${-j.racha}` : ''}</td>
      <td>${fechaCorta(j.ultimo)}</td></tr>`).join('')}</tbody></table></div>`;
}

function htmlFicha() {
  const j = K.ficha;
  if (!j) return '<p class="poco">Toca a un jugador para ver su historial.</p>';
  const otros = K.lista.filter((x) => x.clave !== j.clave).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return `<div class="ficha-ranking-cabeza"><h3>${esc(j.nombre)}</h3>
      <span class="estrellas grande">${estrellas(j.estrellas)}</span>
      <span class="poco">${j.lugar}.º lugar · ${j.puntos} puntos · ${j.partidos} partidos (${j.pct} % ganados) · ${j.eventos} ${j.eventos === 1 ? 'evento' : 'eventos'}</span>
      ${j.trofeos.map((t) => `<span class="chip chip-termino">${esc(t.texto)}</span>`).join('')}
    </div>
    ${operar() ? `<div class="ficha-ranking-caja">
      <div class="fila-config"><span>Nivel de inicio</span><select class="campo mini" data-k-cambio="estrellas">
        <option value="">Según sus partidos</option>${[1, 2, 3, 4, 5].map((e) => `<option value="${e}" ${j.estrellasInicio === e ? 'selected' : ''}>${'★'.repeat(e)}</option>`).join('')}</select></div>
      <p class="poco">Para alguien nuevo que ya se sabe que juega bien (o que apenas empieza). Después el nivel se mueve solo con sus partidos.</p>
      <div class="fila-config"><span>Es la misma persona que…</span><select class="campo" data-k-cambio="unir">
        <option value="">—</option>${otros.map((o) => `<option value="${esc(o.clave)}">${esc(o.nombre)}</option>`).join('')}</select></div>
      ${j.alias?.length ? `<p class="poco">También aparece como: ${j.alias.map((a) => `<button class="btn btn-chico" data-k="separar" data-v="${esc(a)}">${esc(a)} ✕</button>`).join(' ')}</p>` : ''}
    </div>` : ''}
    <h4>Historial</h4>
    <div class="historial-ranking">${j.historial.map((h) => h.premio != null
      ? `<div class="renglon-dinero"><span>${fechaCorta(h.fecha)} · ${esc(h.evento)}</span><b>+${h.premio}</b></div>`
      : `<div class="renglon-dinero"><span>${fechaCorta(h.fecha)} · ${h.tipo === 'reta' ? '🏆' : '🏅'} ${esc(h.evento)} <small>${esc(h.etapa)}</small><br>
          <small>${h.con.length ? `con ${esc(h.con.join(' y '))} ` : ''}vs ${esc(h.contra.join(' y '))}</small></span>
          <span class="${h.gano ? 'gano' : 'perdio'}">${h.gano ? 'ganó' : 'perdió'} ${h.marcador}</span></div>`).join('') || '<p class="poco">Sin partidos todavía.</p>'}</div>`;
}

async function abrirFicha(clave) {
  K.sel = clave;
  const d = desde();
  try { K.ficha = (await api.obtener(`/api/ranking/${encodeURIComponent(clave)}${d ? `?desde=${d}` : ''}`)).jugador; } catch (e) { avisar(e.message, true); }
  repintar();
  // En una tablet parada la ficha queda abajo de la tabla: se lleva la vista hasta ella.
  if (window.innerWidth < 1000) document.querySelector('.ficha-ranking')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function mandar(ruta, cuerpo, ok) {
  try {
    const r = await api.enviar(ruta, cuerpo);
    if (r.jugador) { K.sel = r.jugador.clave; K.ficha = r.jugador; }
    if (ok) avisar(ok);
    await cargar();
    return r;
  } catch (e) { avisar(e.message, true); return null; }
}

async function alTocar(e) {
  const b = e.target.closest('[data-k]');
  if (!b) return;
  const que = b.dataset.k, v = b.dataset.v;
  if (que === 'reintentar') { K.error = null; K.lista = null; repintar(); return cargar(); }
  if (que === 'periodo') { K.periodo = v; return cargar(); }
  if (que === 'ficha') return abrirFicha(v);
  if (que === 'separar') return mandar('/api/ranking/separar', { clave: v }, `«${v}» vuelve a contar aparte`);
  if (que === 'alta') {
    const { pedirTexto } = await import('../ui.js');
    const nombre = await pedirTexto('Jugador nuevo', 'Su nombre, como se anota en las retas');
    if (!nombre) return;
    // Si ya existe, se abre su ficha: antes se le reiniciaba el nivel a 3 ★ sin avisar.
    const plano = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
    if (K.lista.some((j) => j.clave === plano)) { avisar(`${nombre} ya está en el ranking: aquí está su ficha.`); return abrirFicha(plano); }
    return mandar('/api/ranking/ajustar', { nombre, estrellas: 3 }, `${nombre} quedó dado de alta. Ponle su nivel de inicio.`);
  }
}

async function alCambiar(e) {
  const el = e.target;
  const j = K.ficha;
  if (!j || !el.dataset.kCambio) return;
  if (el.dataset.kCambio === 'estrellas') {
    return mandar('/api/ranking/ajustar', { clave: j.clave, nombre: j.nombre, estrellas: el.value || null }, 'Nivel de inicio guardado');
  }
  if (el.dataset.kCambio === 'unir' && el.value) {
    const otro = K.lista.find((x) => x.clave === el.value);
    if (!(await confirmar('Unir jugadores', `¿«${esc(j.nombre)}» y «${esc(otro.nombre)}» son la misma persona? Sus partidos se juntan en «${esc(otro.nombre)}». Se puede deshacer.`, 'Unir'))) { el.value = ''; return; }
    return mandar('/api/ranking/unir', { clave: j.clave, con: otro.clave }, `Listo: todo cuenta para ${otro.nombre}`);
  }
}
