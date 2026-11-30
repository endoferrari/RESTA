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
    // Abierta desde el botón «📺 Tele» de una reta, trae ?reta=N: enseña ésa.
    const reta = new URLSearchParams(location.search).get('reta');
    const r = await fetch(`/api/tablero${reta ? `?reta=${encodeURIComponent(reta)}` : ''}`, { signal: AbortSignal.timeout(6000) });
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

/**
 * La reta en la tele (Rosendo, 30-nov-2026). Dos pantallas que se turnan
 * solas cada 15 s:
 *  1. Las canchas: quién juega en cada una y cómo van (los puntos salen en
 *     cuanto caja toca ＋), y quién sigue esperando, con nombre.
 *  2. La tabla de la reta: partidos jugados y ganados de cada quien. Sólo si
 *     ya hay marcadores; sin ellos se queda fija en las canchas.
 * Sin reloj: en las retas se juega todo el horario.
 */
const CADA_VISTA = 15000;

function pintarRetaLibre(r) {
  $('tb-titulo').textContent = `🏆 ${r.titulo} · ${r.fechaTexto ?? ''}`;
  const hayTabla = r.marcadores !== false && r.tabla.length > 0;
  // Ya cerrada, nadie está en las canchas (y quizá ya juegan otros): durante
  // la hora en que todavía se ve, sólo los resultados. Antes seguía turnando
  // con las canchas y enseñaba a los últimos que jugaron.
  const cerrada = r.estado === 'cerrada';
  const vista = cerrada || (hayTabla && Math.floor(Date.now() / CADA_VISTA) % 2 === 1) ? 'tabla' : 'canchas';
  const n = r.vivo.canchas.length;
  const cab = `<div class="tb-ronda"><div class="tb-ronda-num"><small>todos contra todos</small>${cerrada ? 'Resultados' : vista === 'tabla' ? 'Tabla de la reta' : 'En la cancha'}</div>
    <div class="tb-crono">${cerrada ? '¡Terminó!' : `${hora(r.inicio)} a ${hora(r.fin)}`}</div></div>
    ${hayTabla && !cerrada ? `<div class="tb-puntitos" aria-hidden="true"><i class="${vista === 'canchas' ? 'on' : ''}"></i><i class="${vista === 'tabla' ? 'on' : ''}"></i></div>` : ''}`;

  if (vista === 'tabla') {
    const filas = r.tabla.map((x, i) => `<tr class="p${i + 1}"><td class="n">${i + 1}</td><td>${esc(x.nombre)}</td><td>${x.jugados}</td><td class="g">${x.ganados}</td><td>${x.diferencia > 0 ? '+' : ''}${x.diferencia}</td></tr>`);
    const mitad = Math.ceil(filas.length / 2);
    const tabla = (lista) => `<table><thead><tr><th>#</th><th>${r.formato === 'parejas' ? 'Pareja' : 'Jugador'}</th><th>Jugados</th><th>Ganados</th><th>Dif</th></tr></thead><tbody>${lista.join('')}</tbody></table>`;
    $('tb-cuerpo').innerHTML = `${cab}<div class="tb-tabla tb-tabla-grande">${filas.length > 10
      ? `<div class="tb-dos">${tabla(filas.slice(0, mitad))}${tabla(filas.slice(mitad))}</div>` : tabla(filas)}</div>`;
    return;
  }

  const canchas = r.vivo.canchas.map((c) => {
    const izq = c.lugares.slice(0, 2).filter(Boolean), der = c.lugares.slice(2).filter(Boolean);
    const nombre = esc(r.nombresCanchas[c.cancha] ?? `Cancha ${c.cancha}`);
    if (!izq.length && !der.length) return `<div class="tb-cancha"><div class="tb-cancha-cab"><span>${nombre}</span><span>🏓</span></div>
      <div class="tb-equipo"><span class="tb-nombres">Libre</span><span class="tb-pts"></span></div></div>`;
    // Los puntos salen cuando ya se anotó alguno; antes, sólo los nombres.
    const pts = (lado) => (r.marcadores !== false && (c.p[0] || c.p[1]) ? c.p[lado] : '');
    return `<div class="tb-cancha"><div class="tb-cancha-cab"><span>${nombre}</span><span>🏓</span></div>
      ${equipo(izq.length ? izq : ['—'], pts(0), c.p[0] > c.p[1])}${equipo(der.length ? der : ['—'], pts(1), c.p[1] > c.p[0])}</div>`;
  }).join('');
  const fila = r.vivo.fila;
  const sigue = fila.length
    ? `<div class="tb-sigue"><h3>Siguen · esperan su turno</h3><ol class="tb-fila">${fila.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
       ${r.vivo.esperan > fila.length ? `<div class="tb-descansan">y ${r.vivo.esperan - fila.length} más</div>` : ''}</div>`
    : `<div class="tb-sigue"><h3>Siguen</h3><p class="tb-descansan">Todos están jugando.</p></div>`;
  $('tb-cuerpo').innerHTML = `${cab}<div class="tb-izq tb-izq-ancha"><div class="tb-canchas" style="--n:${n}">${canchas}</div>${sigue}</div>`;
}

function pintarReta(r) {
  if (r.organiza === 'libre' && r.vivo) return pintarRetaLibre(r);
  $('tb-titulo').textContent = `🏆 ${r.titulo}`;
  // Cerrada, ya no hay nadie en las canchas: queda la tabla (los resultados).
  const ronda = r.estado === 'cerrada' ? null : r.ronda ?? null;
  const n = Object.keys(r.nombresCanchas).length;
  // Las retas sin rondas no llevan reloj: se juega todo el horario.
  const cronoHtml = r.organiza === 'libre' ? `<div class="tb-crono">${hora(r.inicio)} a ${hora(r.fin)}</div>`
    : r.estado === 'jugando' && r.cronometro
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
      ${r.estado === 'jugando' ? (r.organiza === 'libre' ? 'Retas' : `Ronda ${r.rondaActual} de ${r.totalRondas}`) : r.estado === 'abierta' ? `${hora(r.inicio)} a ${hora(r.fin)}` : 'Resultados'}</div>${cronoHtml}</div>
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
// La reta turna canchas y tabla aunque no llegue nada nuevo de la caja.
setInterval(() => { if (datos?.reta?.organiza === 'libre') pintar(); }, CADA_VISTA);
