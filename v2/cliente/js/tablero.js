/**
 * LA PANTALLA DE LA TELE
 * ─────────────────────────────────────────────────────────────────────────────
 * Pregunta a la caja cada 5 segundos cómo va todo, y entre pregunta y
 * pregunta mueve el cronómetro sola, segundo a segundo, para que se vea
 * correr. No pide PIN y no sabe nada de dinero.
 *
 * Si hay una reta hoy, enseña la ronda, el cronómetro, los marcadores, quién
 * sigue, quién descansa y la tabla. Si no, cómo van las canchas: quién
 * juega, cuánto le queda y quién sigue.
 */

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hora = (m) => `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, '0')}`;
const mmss = (s) => `${s < 0 ? '+' : ''}${Math.floor(Math.abs(s) / 60)}:${String(Math.abs(s) % 60).padStart(2, '0')}`;

let datos = null;
let recibido = 0;

async function preguntar() {
  try {
    const r = await fetch('/api/tablero', { signal: AbortSignal.timeout(6000) });
    const d = await r.json();
    if (!r.ok || !d.ok) {
      // La caja SÍ contestó, pero no sabe de esta pantalla: casi siempre es
      // que RESTA sigue corriendo con una versión anterior. Se dice tal cual,
      // en vez de «sin conexión», que manda a revisar el WiFi.
      $('tb-sin-red').textContent = d.error || 'La caja no pudo contestar.';
      $('tb-sin-red').hidden = false;
      if (!datos) $('tb-cuerpo').innerHTML = `<p class="tb-espera">${esc(d.error || 'La caja no pudo contestar.')}</p>`;
      return;
    }
    datos = d;
    recibido = Date.now();
    $('tb-sin-red').hidden = true;
    pintar();
  } catch {
    $('tb-sin-red').textContent = 'Sin conexión con la caja · reintentando…';
    $('tb-sin-red').hidden = false;
  }
}

/** Los segundos que han pasado desde la última respuesta de la caja. */
const desde = () => Math.floor((Date.now() - recibido) / 1000);

function pintarReloj() {
  const d = new Date();
  $('tb-reloj').textContent = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  const c = document.querySelector('[data-crono]');
  if (c && datos?.reta?.cronometro) {
    const k = datos.reta.cronometro;
    if (k.tipo === 'cuenta-atras') {
      const s = k.segundos - desde();
      c.textContent = s > 0 ? mmss(s) : '¡TIEMPO!';
      c.classList.toggle('poco', s > 0 && s <= 60);
      c.classList.toggle('fin', s <= 0);
    } else {
      c.textContent = mmss(k.segundos + desde());
    }
  }
  document.querySelectorAll('[data-falta]').forEach((el) => {
    const min = Number(el.dataset.falta) - Math.floor(desde() / 60);
    el.textContent = min >= 0 ? `faltan ${min} min` : `+${-min} min`;
    el.classList.toggle('extra', min < 0);
  });
}

function equipo(nombres, pts, gana) {
  return `<div class="tb-equipo${gana ? ' gana' : ''}"><span class="tb-nombres">${nombres.map(esc).join('<br>')}</span>
    <span class="tb-pts">${pts ?? '–'}</span></div>`;
}

function pintarReta(r) {
  $('tb-titulo').textContent = `🏆 ${r.titulo}`;
  const ronda = r.ronda ?? (r.estado === 'abierta' ? null : null);
  const n = Object.keys(r.nombresCanchas).length;
  const cronoHtml = r.estado === 'jugando' && r.cronometro
    ? `<div class="tb-crono" data-crono>--:--</div>`
    : r.estado === 'abierta' ? `<div class="tb-crono">Empieza a las ${hora(r.inicio)}</div>`
    : '<div class="tb-crono">¡Terminó!</div>';

  // Reta libre: las canchas como van AHORA (quién está en cada lado y cuánto llevan).
  const enVivo = r.vivo ? r.vivo.canchas.map((c) => {
    const arriba = c.lugares.slice(0, 2).filter(Boolean), abajo = c.lugares.slice(2).filter(Boolean);
    const g1 = c.p[0] > c.p[1], g2 = c.p[1] > c.p[0];
    return `<div class="tb-cancha"><div class="tb-cancha-cab"><span>${esc(r.nombresCanchas[c.cancha] ?? `Cancha ${c.cancha}`)}</span><span>${c.minutos != null ? `${c.minutos} min` : '🏓'}</span></div>
      ${arriba.length || abajo.length
        ? `${equipo(arriba.length ? arriba : ['—'], r.marcadores === false ? '' : c.p[0], g1)}${equipo(abajo.length ? abajo : ['—'], r.marcadores === false ? '' : c.p[1], g2)}`
        : '<div class="tb-equipo"><span class="tb-nombres">Libre</span><span class="tb-pts"></span></div>'}</div>`;
  }).join('') : null;
  // Todas las canchas de la reta: la que no tiene partido en esta ronda dice «Libre».
  const canchas = enVivo ?? (ronda ? [...new Set([...Object.keys(r.nombresCanchas).map(Number), ...ronda.partidos.map((p) => p.cancha)])].map((n) => {
    const p = ronda.partidos.find((x) => x.cancha === n);
    if (!p) return `<div class="tb-cancha"><div class="tb-cancha-cab"><span>${esc(r.nombresCanchas[n] ?? `Cancha ${n}`)}</span><span>🏓</span></div>
      <div class="tb-equipo"><span class="tb-nombres">Libre</span><span class="tb-pts"></span></div></div>`;
    const g1 = p.puntos1 != null && p.puntos1 > p.puntos2, g2 = p.puntos2 != null && p.puntos2 > p.puntos1;
    return `<div class="tb-cancha"><div class="tb-cancha-cab"><span>${esc(r.nombresCanchas[p.cancha] ?? `Cancha ${p.cancha}`)}</span><span>🏓</span></div>
      ${equipo(p.equipo1.length ? p.equipo1 : ['—'], p.puntos1, g1)}${equipo(p.equipo2.length ? p.equipo2 : ['—'], p.puntos2, g2)}</div>`;
  }).join('') : '');

  const sigue = r.vivo
    ? (r.vivo.fila.length ? `<div class="tb-sigue" style="--n:${n}"><h3>Siguen</h3><ul>${r.vivo.fila.map((x, k) => `<li>${k + 1}. ${esc(x)}</li>`).join('')}</ul>
      ${r.vivo.esperan > r.vivo.fila.length ? `<div class="tb-descansan">y ${r.vivo.esperan - r.vivo.fila.length} más esperando</div>` : ''}</div>` : '')
    : r.siguiente
    ? `<div class="tb-sigue" style="--n:${n}"><h3>${r.estado === 'abierta' ? 'Primera ronda' : 'Siguiente ronda'}</h3><ul>${r.siguiente.partidos.map((p) =>
      `<li>${esc(p.equipo1.join(' y '))}<small>contra ${esc(p.equipo2.join(' y '))} · ${esc(r.nombresCanchas[p.cancha] ?? '')}</small></li>`).join('')}</ul>
      ${r.siguiente.descansan?.length ? `<div class="tb-descansan">🪑 Descansan: ${r.siguiente.descansan.map(esc).join(', ')}</div>` : ''}</div>`
    : '';

  const tabla = r.tabla.length
    ? `<table><thead><tr><th>#</th><th>${r.formato === 'parejas' ? 'Pareja' : 'Jugador'}</th><th>PJ</th><th>Dif</th><th style="text-align:right">G</th></tr></thead><tbody>${
      r.tabla.slice(0, 10).map((x, i) => `<tr class="p${i + 1}"><td class="n">${i + 1}</td><td>${esc(x.nombre)}</td><td>${x.jugados}</td><td>${x.diferencia > 0 ? '+' : ''}${x.diferencia}</td><td class="g">${x.ganados}</td></tr>`).join('')}</tbody></table>`
    : `<p class="tb-descansan">${r.marcadores === false ? 'Hoy se juega sin marcadores.' : 'La tabla aparece con los primeros marcadores.'} ${r.jugadores} jugadores anotados.</p>`;

  $('tb-cuerpo').innerHTML = `
    <div class="tb-ronda"><div class="tb-ronda-num"><small>${r.organiza === 'libre' ? 'todos contra todos' : r.partido === 'tiempo' ? `partidos de ${r.minutos} min` : `partidos a ${r.puntos} puntos`}</small>
      ${r.estado === 'jugando' ? (r.organiza === 'libre' ? 'Juego libre' : `Ronda ${r.rondaActual} de ${r.totalRondas}`) : r.estado === 'abierta' ? `${hora(r.inicio)} a ${hora(r.fin)}` : 'Resultados'}</div>${cronoHtml}</div>
    <div class="tb-grid"><div class="tb-izq">
      ${canchas ? `<div class="tb-canchas" style="--n:${n}">${canchas}</div>` : ''}
      ${sigue}
      ${ronda?.descansan?.length ? `<div class="tb-descansan">🪑 Esta ronda descansan: ${ronda.descansan.map(esc).join(', ')}</div>` : ''}
    </div><div class="tb-tabla"><h3>🏆 Tabla</h3>${tabla}</div></div>`;
}

function pintarCanchas(d) {
  $('tb-titulo').textContent = 'Canchas';
  $('tb-cuerpo').innerHTML = `<div class="tb-libres" style="--n:${d.canchas.length}">${d.canchas.map((c) => {
    if (!c.activa) return `<div class="tb-libre apagada"><h2>${esc(c.nombre)}</h2><div class="quien">🔧 Fuera de servicio</div></div>`;
    const j = c.juega;
    let medio;
    if (!j) medio = '<div class="disp">Disponible</div>';
    else if (j.fin == null) medio = `<div class="quien">${esc(j.nombre)}</div><div class="tiempo">${j.jugados} min</div>`;
    else medio = `<div class="quien">${esc(j.nombre)}</div><div class="tiempo" data-falta="${j.fin - d.minuto}"></div>`;
    return `<div class="tb-libre"><h2>${esc(c.nombre)}</h2>${medio}
      <div class="luego">${c.sigue ? `Sigue: <b>${esc(c.sigue.nombre)}</b> a las ${hora(c.sigue.inicio)}` : j ? 'Nadie sigue después' : 'Libre el resto del día'}</div></div>`;
  }).join('')}</div>`;
}

function pintar() {
  if (!datos) return;
  $('tb-negocio').textContent = (datos.negocio || 'ONCE').toUpperCase();
  if (datos.reta && datos.reta.estado !== 'cerrada') pintarReta(datos.reta);
  else if (datos.reta && datos.reta.estado === 'cerrada' && datos.reta.tabla.length && (datos.minuto - datos.reta.fin) < 60) pintarReta(datos.reta);
  else pintarCanchas(datos);
  pintarReloj();
}

// Pantalla completa con un toque, y que la tele no se apague sola.
$('tb-completa').addEventListener('click', () => {
  document.documentElement.requestFullscreen?.().catch(() => {});
  navigator.wakeLock?.request('screen').catch(() => {});
});
document.addEventListener('fullscreenchange', () => { $('tb-completa').hidden = Boolean(document.fullscreenElement); });

preguntar();
setInterval(preguntar, 5000);
setInterval(pintarReloj, 1000);
