/**
 * LA TELE DEL TORNEO
 * ─────────────────────────────────────────────────────────────────────────────
 * Las cuatro vistas que escogió Rosendo (29-nov-2026):
 *   rol     → el turno que se juega: canchas, marcadores, quién sigue y a qué hora
 *   grupos  → las tablas de los grupos
 *   llaves  → las copas del domingo
 *   rotar   → va pasando entre las de arriba cada 15 segundos
 *
 * Pregunta a la caja cada 5 segundos. Sin PIN, sin dinero: el servidor ni
 * siquiera se lo manda.
 */

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hora = (m) => (m == null ? '' : `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, '0')}`);

const params = new URLSearchParams(location.search);
const id = params.get('id');
const vistaPedida = params.get('vista') || 'rotar';
let datos = null;
let giro = 0;

async function preguntar() {
  try {
    const r = await fetch(id ? `/api/tablero/torneo/${encodeURIComponent(id)}` : '/api/tablero/torneo', { signal: AbortSignal.timeout(6000) });
    const d = await r.json();
    if (!r.ok || !d.ok) {
      $('tb-sin-red').textContent = d.error || 'La caja no pudo contestar.';
      $('tb-sin-red').hidden = false;
      if (!datos) $('tb-cuerpo').innerHTML = `<p class="tb-espera">${esc(d.error || 'La caja no pudo contestar.')}</p>`;
      return;
    }
    datos = d.torneo;
    $('tb-sin-red').hidden = true;
    pintar();
  } catch {
    $('tb-sin-red').textContent = 'Sin conexión con la caja · reintentando…';
    $('tb-sin-red').hidden = false;
  }
}

/** En «rotar», qué vistas tienen algo que enseñar ahora. */
function vistasDisponibles(t) {
  const v = [];
  if (t.juego) v.push('rol');
  if (t.tablas.length) v.push('grupos');
  if (t.llaves.length) v.push('llaves');
  return v.length ? v : ['rol'];
}

function pintar() {
  const t = datos;
  if (!t) { $('tb-cuerpo').innerHTML = '<p class="tb-espera">No hay torneo por ahora.</p>'; return; }
  $('tb-titulo').textContent = `${t.nombre}${t.categoria ? ` · ${t.categoria}` : ''}`;
  let vista = vistaPedida;
  if (vista === 'rotar') { const d = vistasDisponibles(t); vista = d[giro % d.length]; }
  const html = { rol: htmlRol, grupos: htmlGrupos, llaves: htmlLlaves }[vista]?.(t) ?? htmlRol(t);
  $('tb-cuerpo').innerHTML = html;
}

/* ── Rol en vivo ─────────────────────────────────────────────────────── */

function cancha(t, n) { return t.canchas.find((c) => c.numero === n)?.nombre ?? `Cancha ${n}`; }

function tarjeta(t, p) {
  const ganaA = p.jugado && p.puntosA > p.puntosB, ganaB = p.jugado && p.puntosB > p.puntosA;
  // Un regalado (el rival se retiró) ocupa su lugar del rol, pero nadie lo juega.
  return `<div class="tb-cancha">
    <div class="tb-cancha-cab"><span>${esc(cancha(t, p.cancha))}</span><span>${esc(p.etiqueta)}${p.wo ? ' · sin jugar, se retiró' : ''}</span></div>
    <div class="tb-equipo ${ganaA ? 'gana' : ''}"><span class="tb-nombres">${esc(p.nombreA)}</span><span class="tb-pts">${p.puntosA ?? ''}</span></div>
    <div class="tb-equipo ${ganaB ? 'gana' : ''}"><span class="tb-nombres">${esc(p.nombreB)}</span><span class="tb-pts">${p.puntosB ?? ''}</span></div>
  </div>`;
}

function htmlRol(t) {
  const j = t.juego;
  // Una liga sin liguilla, ya cerrada, no trae «juego»: igual hay campeón que enseñar.
  if (!j && t.estado !== 'cerrado') return '<p class="tb-espera">El rol todavía no está listo.</p>';
  // Ya terminó: los campeones, no «empiezan a las…». El servidor dice quién
  // ganó cada copa o, en una liga sin liguilla, cada división (sin contar a
  // las retiradas). Antes la liga enseñaba sólo al 1.º de la división A, aunque
  // se hubiera retirado.
  if (t.estado === 'cerrado') {
    const campeones = t.campeones ?? t.llaves.map((l) => ({ titulo: l.nombre, campeon: l.campeon, subcampeon: l.subcampeon }));
    return `<div class="tb-ronda"><div class="tb-ronda-num"><small>terminó</small>¡Gracias por jugar!</div></div>
      ${campeones.map((c) => `<div class="tb-sigue"><h3>${esc(c.titulo)}</h3><ul style="--n:1"><li>🏆 ${esc(c.campeon ?? '')}<small>${c.subcampeon ? `2.º ${esc(c.subcampeon)}` : ''}</small></li></ul></div>`).join('')}`;
  }
  const actual = j.empezo ? j.lista[j.actual - 1] : j.lista[0];
  // «Sigue»: sólo lo que de verdad se va a jugar. Un regalado por retiro no
  // se anuncia (la pareja creía que le tocaba), y un turno que se quedó sin
  // partidos (en la liga, al agregar un turno por jornada) no sale vacío.
  const siguen = j.lista.slice(j.empezo ? j.actual : 1)
    .map((k) => ({ ...k, partidos: k.partidos.filter((p) => !p.wo) }))
    .filter((k) => k.partidos.length).slice(0, 2);
  const atraso = j.empezo && j.atraso > 0 ? ` · vamos ${j.atraso} min tarde` : '';
  // En la liga, «terminan» es la jornada de hoy, no la última de la temporada.
  const delDia = actual?.jornada ? j.lista.filter((k) => k.jornada === actual.jornada && k.partidos.length) : j.lista;
  const fin = delDia.length ? delDia[delDia.length - 1].hora + j.minutos : null;
  // Otra jornada es otro día: se dice cuál, no «turno 3 · 19:00» como si fuera hoy.
  const cuando = (k) => (k.jornada && k.jornada !== actual?.jornada
    ? `jornada ${k.jornada}${k.fechaTexto ? `, ${esc(k.fechaTexto)}` : ''} · turno ${k.local}`
    : `turno ${k.local ?? k.numero}`);
  return `<div class="tb-ronda">
      <div class="tb-ronda-num"><small>${esc(j.que)}${actual?.jornada ? ` · jornada ${actual.jornada}, ${esc(actual.fechaTexto ?? '')}` : ''}${j.empezo ? '' : ' · empieza a las ' + hora(actual?.hora)}</small>Turno ${actual?.local ?? actual?.numero ?? '–'} de ${actual?.local ? t.porJornada : j.total}</div>
      <div class="tt-fin">Terminan ≈ <b>${hora(fin)}</b>${atraso}</div>
    </div>
    <div class="tb-canchas" style="--n:${Math.max(t.canchas.length, actual?.partidos.length ?? 0)}">${(actual?.partidos ?? []).map((p) => tarjeta(t, p)).join('')}</div>
    ${siguen.map((k) => `<div class="tb-sigue"><h3>Sigue · ${cuando(k)} · ${hora(k.hora)}</h3>
      <ul style="--n:${t.canchas.length}">${k.partidos.map((p) => `<li>${esc(p.nombreA)} <small>vs</small> ${esc(p.nombreB)}<small>${esc(cancha(t, p.cancha))} · ${esc(p.etiqueta)}</small></li>`).join('')}</ul></div>`).join('')}`;
}

/* ── Grupos ──────────────────────────────────────────────────────────── */

function htmlGrupos(t) {
  if (!t.tablas.length) return '<p class="tb-espera">Los grupos salen cuando esté el rol.</p>';
  return `<div class="tt-grupos" style="--g:${Math.min(4, t.tablas.length)}">${t.tablas.map((g) => `
    <div class="tb-tabla"><h3>${t.tipo === 'liga' ? (t.tablas.length > 1 ? `División ${esc(g.letra)}` : 'Tabla general') : `Grupo ${esc(g.letra)}`}</h3>
      <table><thead><tr><th></th><th>Pareja</th><th>J</th><th>G</th><th>P</th><th>Dif</th></tr></thead>
      <tbody>${g.filas.map((f) => `<tr><td>${f.lugar}</td><td>${esc(f.nombre)}</td><td>${f.jugados}</td><td><b>${f.ganados}</b></td><td>${f.perdidos}</td><td>${f.dif > 0 ? '+' : ''}${f.dif}</td></tr>`).join('')}</tbody></table>
    </div>`).join('')}</div>`;
}

/* ── Llaves ──────────────────────────────────────────────────────────── */

function htmlLlaves(t) {
  if (!t.llaves.length) {
    return `<p class="tb-espera">${t.tipo === 'liga'
      ? `La liguilla se arma al terminar las jornadas${t.fechaLiguilla ? ` · ${t.fechaLiguilla.split('-').reverse().join('/')}` : ''}.`
      : 'Las copas se arman al terminar los grupos.'}</p>`;
  }
  // Las tres copas juntas no caben en una tele: va una a la vez, en grande,
  // y cambia sola cada 12 segundos (por la hora, así no se reinicia con cada
  // pregunta a la caja).
  const l1 = t.llaves[Math.floor(Date.now() / 12000) % t.llaves.length];
  return `<div class="tt-copas">${[l1].map((l) => `
    <section class="tt-copa tt-${l.fase}"><h3>${esc(l.nombre)}${l.campeon ? ` · 🏆 ${esc(l.campeon)}` : ''}
      ${t.llaves.length > 1 ? `<small>${t.llaves.map((x) => (x === l ? '●' : '○')).join(' ')}</small>` : ''}</h3>
      <div class="tt-rondas" style="--r:${l.rondas.length}">${l.rondas.map((r) => `
        <div class="tt-ronda"><h4>${esc(r.nombre)}</h4>${r.partidos.map((p) => `
          <div class="tt-partido ${p.jugado ? 'jugado' : ''}">
            <small>${hora(p.hora)} · ${esc(cancha(t, p.cancha))}</small>
            <span class="${p.jugado && p.puntosA > p.puntosB ? 'gana' : ''}">${esc(p.nombreA)}<b>${p.puntosA ?? ''}</b></span>
            <span class="${p.jugado && p.puntosB > p.puntosA ? 'gana' : ''}">${esc(p.nombreB)}<b>${p.puntosB ?? ''}</b></span>
          </div>`).join('')}</div>`).join('')}</div>
    </section>`).join('')}</div>`;
}

/* ── Reloj, pantalla completa y vueltas ──────────────────────────────── */

function reloj() {
  const d = new Date();
  $('tb-reloj').textContent = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

$('tb-completa').addEventListener('click', () => {
  document.documentElement.requestFullscreen?.().catch(() => {});
});
document.addEventListener('fullscreenchange', () => { $('tb-completa').hidden = Boolean(document.fullscreenElement); });

reloj();
setInterval(reloj, 10000);
preguntar();
setInterval(preguntar, 5000);
if (vistaPedida === 'rotar') setInterval(() => { giro++; pintar(); }, 15000);
if (vistaPedida === 'llaves') setInterval(pintar, 12000);
