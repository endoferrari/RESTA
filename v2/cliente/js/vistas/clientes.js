/**
 * CLIENTES
 * ─────────────────────────────────────────────────────────────────────────────
 * La lista que se llena sola (retas, ligas, torneos, reservas y mesas con
 * nombre), la ficha de cada quien con lo que se sabe de él —cuánto viene,
 * cuánto gasta, qué pide, qué juega y su ranking— y los avisos: escoger a
 * quién, escribir el mensaje y mandarlo por WhatsApp, en grupo o uno por uno.
 *
 * RESTA no manda mensajes solo: deja el chat de cada persona abierto con el
 * mensaje escrito, y caja lo envía. En la caja se abre en el panel de
 * WhatsApp de al lado; en una tablet, en WhatsApp.
 */

import { api } from '../api.js';
import { puede } from '../estado.js';
import { $, esc, avisar, ventana, confirmar } from '../ui.js';
import { formatear } from '/nucleo/dinero.js';
import { telefonoWhatsapp, personalizar } from '/nucleo/clientes.js';
import { textoHora } from '/nucleo/canchas.js';

const K = {
  lista: null, eventos: [], error: null,
  filtro: 'todos', buscar: '', orden: 'gasto',
  sel: new Set(),          // a quién se le va a avisar
  ficha: null,
  archivados: false,
};

const FILTROS = [
  ['todos', 'Todos'], ['juega pickleball', '🏓 Juegan pickleball'], ['frecuente', '⭐ Frecuentes'],
  ['no ha vuelto', '⏳ No han vuelto'], ['nuevo', '🆕 Nuevos'], ['gasta más', '💰 Gastan más'], ['telefono', '📱 Con teléfono'],
];
const ORDENES = [['gasto', 'Gasto'], ['visitas', 'Visitas'], ['ultima', 'Última visita'], ['nombre', 'Nombre']];
const fechaCorta = (f) => (f ? f.split('-').reverse().join('/') : '—');

let volver = () => {};

export function iniciarClientes(alVolver) {
  volver = alVolver;
  const p = $('pantalla-clientes');
  p.addEventListener('click', alTocar);
  p.addEventListener('change', alCambiar);
  p.addEventListener('input', (e) => { if (e.target.id === 'clientes-buscar') { K.buscar = e.target.value; pintarLista(); } });
}

export async function cargarClientes() {
  try {
    const r = await api.obtener(`/api/clientes${K.archivados ? '?archivados=1' : ''}`);
    K.lista = r.clientes;
    K.eventos = r.eventos;
    if (K.ficha) K.ficha = (await api.obtener(`/api/clientes/${K.ficha.id}`)).cliente;
    K.error = null;
  } catch (e) { K.error = e.message; K.lista ??= []; }
  pintarClientes();
}

export function pintarClientes() {
  const cont = $('clientes-contenido');
  if (!cont) return;
  if (K.error) { cont.innerHTML = `<div class="vacio"><div class="vacio-icono">⚠️</div><div class="vacio-titulo">No pude traer los clientes</div><div class="vacio-nota">${esc(K.error)}</div></div>`; return; }
  if (!K.lista) { cont.innerHTML = '<p class="vacio">Cargando los clientes…</p>'; return; }
  const total = K.lista.length;
  const conTel = K.lista.filter((c) => c.telefono).length;
  const juegan = K.lista.filter((c) => c.juega).length;
  const frecuentes = K.lista.filter((c) => c.etiquetas.includes('frecuente')).length;
  cont.innerHTML = `
    <div class="resumen-semana">
      <div><b>${total}</b><small>clientes</small></div>
      <div><b>${conTel}</b><small>con teléfono para avisarles</small></div>
      <div><b>${juegan}</b><small>juegan pickleball</small></div>
      <div><b>${frecuentes}</b><small>vienen seguido (4+ veces en 3 meses)</small></div>
    </div>
    <div class="clientes-arriba">
      <input id="clientes-buscar" class="campo" placeholder="Buscar por nombre o teléfono…" value="${esc(K.buscar)}">
      <select class="campo mini" data-k-orden>${ORDENES.map(([v, t]) => `<option value="${v}" ${K.orden === v ? 'selected' : ''}>Ordenar: ${t}</option>`).join('')}</select>
      <button class="btn" data-k="nuevo">＋ Cliente</button>
      <label class="check-archivados"><input type="checkbox" data-k-archivados ${K.archivados ? 'checked' : ''}> Ver archivados</label>
    </div>
    <div class="seg filtros-clientes">${FILTROS.map(([v, t]) => `<button type="button" class="${K.filtro === v ? 'on' : ''}" data-k="filtro" data-v="${esc(v)}">${t}</button>`).join('')}</div>
    <div class="barra-aviso" id="barra-aviso">${htmlBarraAviso()}</div>
    <div class="clientes-cuerpo"><div id="clientes-lista">${htmlLista()}</div><aside class="ficha-ranking ficha-cliente" id="ficha-cliente">${htmlFicha()}</aside></div>`;
}

function filtrados() {
  const q = K.buscar.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  let dig = K.buscar.replace(/\D/g, '');
  if (dig.length > 10 && dig.startsWith('52')) dig = dig.slice(-10);
  let l = K.lista.filter((c) => (K.filtro === 'todos' ? true : K.filtro === 'telefono' ? c.telefono : c.etiquetas.includes(K.filtro)));
  if (q) {
    l = l.filter((c) => c.nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(q)
      || (dig.length >= 3 && c.telefono?.includes(dig)));
  }
  const por = {
    gasto: (a, b) => b.gasto - a.gasto, visitas: (a, b) => b.visitas - a.visitas,
    ultima: (a, b) => (b.ultima ?? '').localeCompare(a.ultima ?? ''), nombre: (a, b) => a.nombre.localeCompare(b.nombre, 'es'),
  }[K.orden];
  return l.slice().sort(por);
}

function pintarLista() {
  const x = $('clientes-lista');
  if (x) x.innerHTML = htmlLista();
  const b = $('barra-aviso');
  if (b) b.innerHTML = htmlBarraAviso();
}

function htmlBarraAviso() {
  const n = K.sel.size;
  const visibles = filtrados();
  return `<label class="check-todos"><input type="checkbox" data-k-todos ${visibles.length && visibles.every((c) => K.sel.has(c.id)) ? 'checked' : ''}> Escoger a los ${visibles.length} de la lista</label>
    ${n ? `<b>${n} ${n === 1 ? 'escogido' : 'escogidos'}</b>` : '<span class="poco">Escoge a quién avisarle: una persona, varias o la lista entera.</span>'}
    ${n && puede('clientes.avisar') ? '<button class="btn btn-wa" data-k="avisar">📣 Escribir el aviso</button><button class="btn btn-chico" data-k="limpiar">Quitar selección</button>' : ''}`;
}

function htmlLista() {
  const l = filtrados();
  if (!K.lista.length) {
    return `<div class="vacio"><div class="vacio-icono">👥</div><div class="vacio-titulo">Todavía no hay clientes</div>
      <div class="vacio-nota">Se llena sola: cada quien que se anota en una reta, liga o torneo, que reserva cancha o al que se le abre una cuenta con su nombre.</div></div>`;
  }
  if (!l.length) return '<p class="vacio">Nadie con ese filtro.</p>';
  return `<div class="tabla-desliza"><table class="tabla-torneo ranking clientes">
    <thead><tr><th></th><th>Cliente</th><th>Visitas</th><th>Gasto</th><th>Promedio</th><th>Última</th><th>Juega</th></tr></thead>
    <tbody>${l.map((c) => `<tr class="${K.ficha?.id === c.id ? 'sel' : ''}" data-k="ficha" data-v="${c.id}">
      <td><input type="checkbox" data-k-sel="${c.id}" ${K.sel.has(c.id) ? 'checked' : ''} aria-label="Escoger a ${esc(c.nombre)}"></td>
      <td><b>${esc(c.nombre)}</b>${c.telefono ? ' <small>📱</small>' : ''}${!c.aceptaAvisos ? ' <small title="No quiere avisos">🔕</small>' : ''}
        <div class="etiquetas">${c.etiquetas.map((e) => `<span class="chip chip-res">${esc(e)}</span>`).join('')}</div></td>
      <td>${c.visitas}</td><td>${formatear(c.gasto)}</td><td>${c.visitas ? formatear(c.promedio) : '—'}</td>
      <td>${fechaCorta(c.ultima)}</td>
      <td>${c.ranking ? `<span class="estrellas">${'★'.repeat(c.ranking.estrellas)}</span> <small>${c.ranking.lugar}.º</small>` : c.juega ? '🏓' : ''}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

function htmlFicha() {
  const c = K.ficha;
  if (!c) return '<p class="poco">Toca a un cliente para ver su ficha: cuánto viene, cuánto gasta, qué le gusta y qué juega.</p>';
  const otros = K.lista.filter((x) => x.id !== c.id).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const ev = c.eventos;
  return `<div class="ficha-ranking-cabeza"><h3>${esc(c.nombre)}</h3>
      <span class="poco">${c.telefono ? `📱 ${esc(c.telefonoBonito)}` : 'Sin teléfono'} · desde ${fechaCorta(c.creado?.slice(0, 10))}${c.origen ? ` (${esc(c.origen)})` : ''}</span>
      <div class="etiquetas">${c.etiquetas.map((e) => `<span class="chip chip-res">${esc(e)}</span>`).join('')}</div></div>
    <div class="numeros-cliente">
      <div><b>${c.visitas}</b><small>visitas</small></div>
      <div><b>${formatear(c.gasto)}</b><small>ha gastado</small></div>
      <div><b>${c.visitas ? formatear(c.promedio) : '—'}</b><small>por visita</small></div>
      <div><b>${c.diasSinVenir == null ? '—' : c.diasSinVenir === 0 ? 'hoy' : `${c.diasSinVenir} d`}</b><small>desde su última visita</small></div>
    </div>
    ${c.diaFavorito ? `<p class="poco">Suele venir en <b>${esc(c.diaFavorito)}</b>${c.horaFavorita != null ? ` como a las <b>${textoHora(c.horaFavorita * 60)}</b>` : ''}. ${c.visitas90} ${c.visitas90 === 1 ? 'visita' : 'visitas'} en los últimos 3 meses.${c.propina ? ` Propinas: ${formatear(c.propina)}.` : ''}</p>` : ''}
    ${c.favoritos?.length ? `<h4>Lo que más pide</h4><div class="favoritos">${c.favoritos.map((f) => `<span class="chip chip-libre">${esc(f.icono ?? '')} ${esc(f.nombre)} ×${f.cant}</span>`).join('')}</div>` : ''}
    <h4>Pickleball</h4>
    <p class="poco">${[ev.reta && `${ev.reta} ${ev.reta === 1 ? 'reta' : 'retas'}`, ev.torneo && `${ev.torneo} ${ev.torneo === 1 ? 'torneo' : 'torneos'}`,
      ev.liga && `${ev.liga} ${ev.liga === 1 ? 'liga' : 'ligas'}`, ev.cancha && `${ev.cancha} ${ev.cancha === 1 ? 'reserva' : 'reservas'} de cancha`].filter(Boolean).join(' · ') || 'Todavía no juega con nosotros.'}
      ${c.ranking ? `<br>Ranking: <b>${c.ranking.lugar}.º</b> · ${c.ranking.puntos} puntos · <span class="estrellas">${'★'.repeat(c.ranking.estrellas)}</span>` : ''}</p>
    ${c.historialEventos?.length ? `<div class="historial-ranking corto">${c.historialEventos.map((e) => `<div class="renglon-dinero"><span>${fechaCorta(e.fecha)} · ${{ reta: '🏆', torneo: '🏅', liga: '🏅', cancha: '🏓' }[e.tipo]} ${esc(e.nombre ?? e.tipo)}</span></div>`).join('')}</div>` : ''}
    ${c.visitasRecientes?.length ? `<h4>Sus últimas cuentas</h4><div class="historial-ranking corto">${c.visitasRecientes.map((v) => `<div class="renglon-dinero"><span>${fechaCorta(v.fecha)} · ${esc(v.cuenta)}${v.compartida ? ' <small>(compartida)</small>' : ''}</span><b>${v.gasto == null ? 'abierta' : formatear(v.gasto)}</b></div>`).join('')}</div>` : ''}
    <h4>Datos</h4>
    <div class="fila-config"><span>Nombre</span><input class="campo" data-k-campo="nombre" value="${esc(c.nombreSolo)}"></div>
    <div class="fila-config"><span>Para distinguirlo</span><input class="campo" data-k-campo="distintivo" placeholder="apellido, apodo…" value="${esc(c.distintivo ?? '')}"></div>
    <div class="fila-config"><span>Teléfono</span><input class="campo" inputmode="tel" data-k-campo="telefono" value="${esc(c.telefono ?? '')}"></div>
    <div class="fila-config"><span>Cumpleaños</span><input class="campo corto" type="date" data-k-campo="cumple" value="${c.cumple ? `2000-${c.cumple}` : ''}"></div>
    <div class="fila-config columna"><span>Notas y gustos</span><textarea class="campo" rows="2" data-k-campo="notas" placeholder="Siempre pide la mesa 4, le gusta la cerveza bien fría…">${esc(c.notas ?? '')}</textarea></div>
    <label class="interruptor-config chico"><span>Quiere recibir avisos y promociones</span><input type="checkbox" data-k-campo="aceptaAvisos" ${c.aceptaAvisos ? 'checked' : ''}></label>
    <div class="fila-config"><span>Es la misma persona que…</span><select class="campo" data-k-unir><option value="">—</option>${otros.map((o) => `<option value="${o.id}">${esc(o.nombre)}</option>`).join('')}</select></div>
    <div class="retas-arriba">
      ${c.telefono && puede('clientes.avisar') ? `<button class="btn btn-wa" data-k="chat" data-v="${c.id}">💬 Escribirle</button>` : ''}
      <button class="btn btn-chico" data-k="archivar" data-v="${c.archivado ? 0 : 1}">${c.archivado ? 'Sacar del archivo' : 'Archivar (no es cliente)'}</button>
    </div>`;
}

/* ── Avisar ────────────────────────────────────────────────────────────── */

/** Un chat de WhatsApp con el mensaje ya escrito: en la caja, en el panel de al lado. */
function abrirChat(telefono, texto) {
  const numero = telefonoWhatsapp(telefono);
  if (globalThis.resta?.whatsapp?.chat) return globalThis.resta.whatsapp.chat(numero, texto);
  window.open(`https://wa.me/${numero}?text=${encodeURIComponent(texto)}`, '_blank');
}

function plantillas() {
  const neg = 'ONCE';
  const ev = K.eventos.map((e) => {
    const [a, m, d] = e.fecha.split('-').map(Number);
    const dia = new Date(a, m - 1, d).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
    const que = { reta: '🏆 Reta', torneo: '🏅 Torneo', liga: '🏅 Liga' }[e.tipo];
    return [`${que}: ${e.nombre}`, `¡Hola {nombre}! 👋\n\nTe invitamos a ${e.tipo === 'reta' ? 'la reta' : e.tipo === 'liga' ? 'la liga' : 'el torneo'} *${e.nombre}* en ${neg}:\n📅 ${dia}\n🕑 ${textoHora(e.inicio)}\n\n¿Te apuntamos? Contéstanos por aquí. 🏓`];
  });
  return [
    ...ev,
    ['Promoción', '¡Hola {nombre}! 👋\n\nEsta semana en ONCE: \n\nTe esperamos. 🍻'],
    ['Cambio de horario o fecha', 'Hola {nombre}, un aviso importante:\n\n\nPerdón por el cambio. ¡Nos vemos!'],
    ['Te extrañamos', '¡Hola {nombre}! Hace rato que no te vemos por ONCE 🙂\n\n'],
    ['Escribir yo', ''],
  ];
}

async function ventanaAviso() {
  const escogidos = K.lista.filter((c) => K.sel.has(c.id));
  const conTel = escogidos.filter((c) => c.telefono && c.aceptaAvisos);
  const sinTel = escogidos.filter((c) => !c.telefono);
  const noQuieren = escogidos.filter((c) => c.telefono && !c.aceptaAvisos);
  const pls = plantillas();
  await ventana({
    titulo: `📣 Aviso para ${escogidos.length} ${escogidos.length === 1 ? 'persona' : 'personas'}`,
    cuerpo: `<div class="aviso-cliente">
      <label class="etiqueta-campo">Empieza con…</label>
      <select class="campo" id="aviso-plantilla">${pls.map(([t], i) => `<option value="${i}">${esc(t)}</option>`).join('')}</select>
      <label class="etiqueta-campo">El mensaje <small>({nombre} se cambia por el nombre de cada quien)</small></label>
      <textarea class="campo" id="aviso-texto" rows="8">${esc(pls[0]?.[1] ?? '')}</textarea>
      <div class="retas-arriba">
        <button type="button" class="btn btn-wa" id="aviso-grupo">📋 Copiar para el grupo</button>
        <button type="button" class="btn" id="aviso-numeros">📋 Copiar los ${conTel.length} números</button>
      </div>
      <p class="poco">Uno por uno: toca «💬» y se abre su chat con el mensaje ya escrito; tú le das enviar.${globalThis.resta?.whatsapp ? ' Se abre en el WhatsApp de al lado.' : ''}</p>
      <div class="lista-aviso">${conTel.map((c) => `<div class="renglon-dinero"><span>${esc(c.nombre)} <small>${esc(c.telefonoBonito)}</small></span>
        <button type="button" class="btn btn-chico btn-wa" data-chat="${c.id}">💬</button></div>`).join('')}</div>
      ${sinTel.length ? `<p class="poco">Sin teléfono (sólo por el grupo): ${sinTel.map((c) => esc(c.nombre)).join(', ')}</p>` : ''}
      ${noQuieren.length ? `<p class="poco">🔕 No quieren avisos: ${noQuieren.map((c) => esc(c.nombre)).join(', ')}</p>` : ''}
    </div>`,
    alAbrir: (f) => {
      const texto = f.querySelector('#aviso-texto');
      f.querySelector('#aviso-plantilla').addEventListener('change', (e) => { texto.value = pls[Number(e.target.value)][1]; });
      const copiar = async (t, ok) => {
        try { await navigator.clipboard.writeText(t); avisar(ok); } catch { avisar('No pude copiar: selecciona el texto y cópialo a mano.', true); }
      };
      f.querySelector('#aviso-grupo').addEventListener('click', () => copiar(texto.value.replace(/\{nombre\}/gi, 'todos'), 'Copiado: pégalo en el grupo de WhatsApp'));
      f.querySelector('#aviso-numeros').addEventListener('click', () => copiar(conTel.map((c) => `+${telefonoWhatsapp(c.telefono)}`).join('\n'), 'Números copiados (para una lista de difusión)'));
      f.querySelectorAll('[data-chat]').forEach((b) => b.addEventListener('click', () => {
        const c = conTel.find((x) => x.id === Number(b.dataset.chat));
        abrirChat(c.telefono, personalizar(texto.value, { nombre: c.nombreSolo }));
        b.textContent = '✓';
        b.classList.remove('btn-wa');
      }));
    },
    botones: [{ texto: 'Cerrar', valor: null }, {
      texto: 'Listo, ya avisé', clase: 'btn-ambar',
      valor: (f) => f.querySelector('#aviso-texto').value,
    }],
  }).then(async (texto) => {
    if (!texto) return;
    try {
      await api.enviar('/api/clientes/aviso', { ids: escogidos.map((c) => c.id), texto });
      avisar('Aviso apuntado');
      K.sel.clear();
      pintarLista();
    } catch (e) { avisar(e.message, true); }
  });
}

/* ── Toques ────────────────────────────────────────────────────────────── */

async function abrirFicha(id) {
  try { K.ficha = (await api.obtener(`/api/clientes/${id}`)).cliente; } catch (e) { avisar(e.message, true); }
  $('ficha-cliente').innerHTML = htmlFicha();
  pintarLista();
  // En una tablet parada la ficha queda muy abajo: se lleva la vista hasta ella.
  if (window.innerWidth < 1000) $('ficha-cliente').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function guardar(cambios, ok = null) {
  try {
    const r = await api.enviar(`/api/clientes/${K.ficha.id}`, cambios);
    K.ficha = r.cliente;
    if (ok) avisar(ok);
    await cargarClientes();
  } catch (e) { avisar(e.message, true); $('ficha-cliente').innerHTML = htmlFicha(); }
}

async function alTocar(e) {
  if (e.target.closest('#volver-de-clientes')) return volver();
  if (e.target.matches('input[type=checkbox]')) return;
  const b = e.target.closest('[data-k]');
  if (!b) return;
  const que = b.dataset.k, v = b.dataset.v;
  if (que === 'filtro') { K.filtro = v; return pintarClientes(); }
  if (que === 'ficha') return abrirFicha(Number(v));
  if (que === 'avisar') return ventanaAviso();
  if (que === 'limpiar') { K.sel.clear(); return pintarLista(); }
  // Con `personalizar`, igual que los avisos: a quien sólo tiene su número no le llega «¡Hola 55!».
  if (que === 'chat') return abrirChat(K.ficha.telefono, personalizar('¡Hola {nombre}! ', { nombre: K.ficha.nombreSolo }));
  if (que === 'archivar') {
    if (v === '1' && !(await confirmar('Archivar', `«${esc(K.ficha.nombre)}» deja de salir en la lista y en las búsquedas. No se borra nada.`, 'Archivar'))) return;
    return guardar({ archivado: v === '1' }, v === '1' ? 'Archivado' : 'De vuelta en la lista');
  }
  if (que === 'nuevo') {
    const r = await ventana({
      titulo: 'Cliente nuevo',
      cuerpo: `<label class="etiqueta-campo">Nombre (y algo para distinguirlo: «Carlos (el alto)»)</label><input class="campo" id="nc-nombre">
        <label class="etiqueta-campo">Teléfono (opcional)</label><input class="campo" id="nc-tel" inputmode="tel">`,
      botones: [{ texto: 'Cancelar', valor: null }, { texto: 'Guardar', clase: 'btn-ambar', valor: (f) => ({ nombre: f.querySelector('#nc-nombre').value, telefono: f.querySelector('#nc-tel').value }) }],
    });
    if (!r) return;
    try {
      const x = await api.enviar('/api/clientes', r);
      K.ficha = x.cliente;
      avisar('Cliente guardado');
      await cargarClientes();
    } catch (err) { avisar(err.message, true); }
  }
}

async function alCambiar(e) {
  const el = e.target;
  if (el.dataset.kSel) {
    const id = Number(el.dataset.kSel);
    if (el.checked) K.sel.add(id); else K.sel.delete(id);
    $('barra-aviso').innerHTML = htmlBarraAviso();
    return;
  }
  if (el.dataset.kTodos !== undefined) {
    for (const c of filtrados()) if (el.checked) K.sel.add(c.id); else K.sel.delete(c.id);
    return pintarLista();
  }
  if (el.dataset.kOrden !== undefined) { K.orden = el.value; return pintarLista(); }
  if (el.dataset.kArchivados !== undefined) { K.archivados = el.checked; return cargarClientes(); }
  if (el.dataset.kCampo && K.ficha) {
    const c = el.dataset.kCampo;
    const v = c === 'aceptaAvisos' ? el.checked : c === 'cumple' ? (el.value ? el.value.slice(5) : null) : el.value;
    return guardar({ [c]: v }, 'Guardado');
  }
  if (el.dataset.kUnir !== undefined && el.value && K.ficha) {
    const otro = K.lista.find((x) => x.id === Number(el.value));
    if (!(await confirmar('Unir clientes', `¿«${esc(K.ficha.nombre)}» y «${esc(otro.nombre)}» son la misma persona? Sus cuentas y eventos se juntan en «${esc(otro.nombre)}».`, 'Unir'))) { el.value = ''; return; }
    try {
      const r = await api.enviar(`/api/clientes/${K.ficha.id}/unir`, { con: otro.id });
      K.ficha = r.cliente;
      avisar(`Listo: todo quedó en ${otro.nombre}`);
      await cargarClientes();
    } catch (err) { avisar(err.message, true); }
  }
}
