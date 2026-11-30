/**
 * DATOS · RANKING E HISTORIAL
 * ─────────────────────────────────────────────────────────────────────────────
 * Junta todos los marcadores de retas y torneos y se los pasa a
 * `nucleo/ranking.js`. No guarda puntos ni niveles: los calcula cada vez, así
 * corregir un marcador de hace un mes corrige el ranking solo.
 */

import { base, enTransaccion } from '../conexion.js';
import { anotarEvento } from './eventos.js';
import { plano } from '../../nucleo/retas.js';
import { calcularRanking, claveDe, PUNTOS } from '../../nucleo/ranking.js';
import { tablaDeGrupo, podioDeLiga } from '../../nucleo/torneos.js';

function alto(mensaje) {
  const e = new Error(mensaje);
  e.statusCode = 400;
  return e;
}

const NOMBRE_COPA = { oro: 'Copa Oro', plata: 'Copa Plata', bronce: 'Copa Bronce' };
const NOMBRE_RONDA = { cuartos: 'cuartos', semis: 'semifinal', final: 'final' };

/* ── Lo guardado a mano ────────────────────────────────────────────────── */

function ajustes() {
  const filas = base().prepare('SELECT * FROM jugadores').all();
  const jugadores = {}, uniones = {};
  for (const f of filas) {
    if (f.unido_a) uniones[f.clave] = f.unido_a;
    else jugadores[f.clave] = { nombre: f.nombre, estrellas: f.estrellas };
  }
  return { jugadores, uniones };
}

/* ── Juntar los marcadores ─────────────────────────────────────────────── */

function partidosDeRetas(desde) {
  return base().prepare(`
    SELECT p.*, r.fecha, r.titulo FROM retas_partidos p JOIN retas r ON r.id = p.reta_id
     WHERE r.estado <> 'cancelada' AND r.fecha >= ? AND p.puntos1 IS NOT NULL AND p.puntos2 IS NOT NULL
  `).all(desde).map((p) => ({
    fecha: p.fecha, orden: p.ronda * 10 + p.cancha, tipo: 'reta', evento: p.reta_id, nombreEvento: p.titulo,
    etapa: `ronda ${p.ronda}`,
    equipoA: JSON.parse(p.equipo1), equipoB: JSON.parse(p.equipo2), puntosA: p.puntos1, puntosB: p.puntos2,
  }));
}

function partidosDeTorneos(desde) {
  return base().prepare(`
    SELECT p.*, t.nombre AS torneo, t.fecha1, t.fecha2, t.tipo, t.liga_cada, t.liga_pausas,
           (SELECT MAX(x.dia) FROM torneos_partidos x WHERE x.torneo_id = t.id AND x.fase = 'grupos') AS jornadas,
           a.jugador1 AS a1, a.jugador2 AS a2, b.jugador1 AS b1, b.jugador2 AS b2
      FROM torneos_partidos p
      JOIN torneos t ON t.id = p.torneo_id
      JOIN torneos_parejas a ON a.id = p.pareja_a
      JOIN torneos_parejas b ON b.id = p.pareja_b
     WHERE t.estado <> 'cancelado' AND p.puntos_a IS NOT NULL AND p.puntos_b IS NOT NULL
       -- Un partido regalado porque el rival se retiró no se jugó: no le sube ni le baja el nivel a nadie.
       AND p.wo = 0
  `).all().map((p) => ({
    fecha: fechaDePartido(p),
    orden: (p.dia ?? 1) * 1000 + (p.turno ?? 0) * 10 + (p.cancha ?? 0),
    tipo: 'torneo', evento: p.torneo_id, nombreEvento: p.torneo,
    etapa: p.tipo === 'liga'
      ? (p.fase === 'grupos' ? `jornada ${p.dia ?? 1}` : `liguilla · ${NOMBRE_RONDA[p.ronda] ?? p.ronda}`)
      : p.fase === 'grupos' ? `grupo ${String.fromCharCode(64 + (p.llave ?? 1))}` : `${NOMBRE_COPA[p.fase]} · ${NOMBRE_RONDA[p.ronda] ?? p.ronda}`,
    // Quien lo jugó de verdad (guardado con el marcador); si es de antes de
    // que se guardara, los nombres de la pareja como está hoy.
    equipoA: nombresGuardados(p.nombres_a) ?? [p.a1, p.a2], equipoB: nombresGuardados(p.nombres_b) ?? [p.b1, p.b2],
    puntosA: p.puntos_a, puntosB: p.puntos_b,
  })).filter((p) => p.fecha >= desde);
}

function nombresGuardados(texto) {
  if (!texto) return null;
  try { const l = JSON.parse(texto); return Array.isArray(l) && l.length ? l : null; } catch { return null; }
}

function sumarDias(fecha, dias) {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(a, m - 1, d + dias).toLocaleDateString('sv-SE');
}

/**
 * La fecha en que se jugó. En una liga, `dia` es la jornada: cada una en su
 * semana, y la liguilla una jornada después de la última. Antes todos los
 * partidos de la liga quedaban en la fecha de la jornada 1, y el nivel se
 * calculaba en desorden.
 */
function fechaDePartido(p) {
  if (p.tipo === 'liga') {
    // Las jornadas pospuestas recorren a las que siguen (igual que en torneos.js).
    let pausas = [];
    try { pausas = JSON.parse(p.liga_pausas ?? '[]'); } catch { pausas = []; }
    const de = (j) => sumarDias(p.fecha1, ((j - 1) + pausas.filter((x) => x <= j).length) * (p.liga_cada ?? 7));
    if (p.fase === 'grupos') return de(p.dia ?? 1);
    return p.fecha2 || de((p.jornadas ?? 1) + 1);
  }
  return p.dia === 2 ? (p.fecha2 || p.fecha1) : p.fecha1;
}

/** Lo que suma sin ser partido: ir a una reta, jugar un torneo, quedar en una copa. */
function extras(desde) {
  const out = [];
  for (const j of base().prepare(`
    SELECT j.nombre, r.fecha, r.titulo FROM retas_jugadores j JOIN retas r ON r.id = j.reta_id
      LEFT JOIN cuentas c ON c.id = j.cuenta_id
     WHERE j.llego = 1 AND r.estado IN ('jugando','cerrada') AND COALESCE(c.estado, '') <> 'cancelada'
       AND r.fecha >= ?`).all(desde)) {
    out.push({ fecha: j.fecha, nombre: j.nombre, puntos: PUNTOS.reta, motivo: `Fue a ${j.titulo}`, tipo: 'reta' });
  }
  // «Jugó el torneo»: a quien jugó al menos un partido de verdad (con
  // marcador, no regalado por un retiro). Los nombres salen de lo guardado
  // con cada marcador; los partidos de antes de que se guardaran, con la
  // pareja como está hoy. Antes se le daban a toda pareja inscrita, y un
  // suplente anotado después de jugarlo todo se llevaba los 5 puntos sin
  // haber pisado la cancha. El lesionado al que sustituyó sí los conserva.
  const yaContado = new Set();
  for (const p of base().prepare(`
    SELECT p.torneo_id, p.nombres_a, p.nombres_b, t.nombre, t.fecha1, t.tipo,
           a.jugador1 AS a1, a.jugador2 AS a2, b.jugador1 AS b1, b.jugador2 AS b2
      FROM torneos_partidos p JOIN torneos t ON t.id = p.torneo_id
      JOIN torneos_parejas a ON a.id = p.pareja_a JOIN torneos_parejas b ON b.id = p.pareja_b
     WHERE p.wo = 0 AND p.puntos_a IS NOT NULL AND p.puntos_b IS NOT NULL
       AND t.estado IN ('grupos','copas','cerrado') AND t.fecha1 >= ?
     ORDER BY p.id`).all(desde)) {
    for (const n of [...(nombresGuardados(p.nombres_a) ?? [p.a1, p.a2]), ...(nombresGuardados(p.nombres_b) ?? [p.b1, p.b2])].filter(Boolean)) {
      const k = `${p.torneo_id}|${plano(n)}`;
      if (yaContado.has(k)) continue;
      yaContado.add(k);
      out.push({ fecha: p.fecha1, nombre: n, puntos: PUNTOS.torneo, motivo: `Jugó ${p.tipo === 'liga' ? 'la liga' : 'el torneo'} ${p.nombre}`, tipo: 'torneo' });
    }
  }
  // Campeones y subcampeones de cada copa: las finales con marcador.
  for (const f of base().prepare(`
    SELECT p.fase, p.puntos_a, p.puntos_b, p.dia, p.nombres_a, p.nombres_b, t.nombre, t.fecha1, t.fecha2, t.tipo, t.liga_cada, t.liga_pausas,
           (SELECT MAX(x.dia) FROM torneos_partidos x WHERE x.torneo_id = t.id AND x.fase = 'grupos') AS jornadas,
           a.jugador1 AS a1, a.jugador2 AS a2, b.jugador1 AS b1, b.jugador2 AS b2
      FROM torneos_partidos p JOIN torneos t ON t.id = p.torneo_id
      JOIN torneos_parejas a ON a.id = p.pareja_a JOIN torneos_parejas b ON b.id = p.pareja_b
     WHERE p.ronda = 'final' AND p.fase IN ('oro','plata','bronce') AND p.puntos_a IS NOT NULL
       AND t.estado <> 'cancelado'`).all().map((f) => ({ ...f, fecha: fechaDePartido(f) })).filter((f) => f.fecha >= desde)) {
    // Campeón es quien jugó la final (sus nombres se guardaron con el
    // marcador), no quien esté hoy en la pareja: un suplente anotado después
    // de la final se llevaba el trofeo y los 30 puntos sin haberla jugado.
    const A = nombresGuardados(f.nombres_a) ?? [f.a1, f.a2], B = nombresGuardados(f.nombres_b) ?? [f.b1, f.b2];
    const [campeon, sub] = f.puntos_a > f.puntos_b ? [A, B] : [B, A];
    const [pc, ps] = PUNTOS.copa[f.fase];
    const copa = f.tipo === 'liga' ? 'de la liga' : NOMBRE_COPA[f.fase];
    for (const n of campeon.filter(Boolean)) out.push({ fecha: f.fecha, nombre: n, puntos: pc, motivo: `🏆 Campeón ${copa} · ${f.nombre}`, trofeo: true, tipo: 'torneo' });
    for (const n of sub.filter(Boolean)) out.push({ fecha: f.fecha, nombre: n, puntos: ps, motivo: `🥈 Subcampeón ${copa} · ${f.nombre}`, tipo: 'torneo' });
  }
  out.push(...campeonesDeLiga(desde));
  return out;
}

/**
 * «Es liga, no liguilla» (Rosendo): una liga que se cerró sin liguilla tiene
 * campeón, el 1.º de la tabla, con los mismos puntos que una copa. Con
 * divisiones, la A paga como Oro, la B como Plata y la C en adelante como
 * Bronce (`copaDeDivision()`). La tabla se arma aquí cada vez desde los
 * marcadores, como todo el ranking: nada se apunta aparte, así corregir un
 * marcador cambia al campeón solo.
 *
 * El trofeo es de quien jugó con esa pareja al menos un partido de la liga
 * (nombres guardados con cada marcador), no de un suplente que se anotó
 * cuando ya no quedaba nada por jugar.
 */
function campeonesDeLiga(desde) {
  const out = [];
  const ligas = base().prepare(`
    SELECT t.* FROM torneos t
     WHERE t.tipo = 'liga' AND t.estado = 'cerrado'
       AND NOT EXISTS (SELECT 1 FROM torneos_partidos x WHERE x.torneo_id = t.id AND x.fase <> 'grupos')`).all();
  for (const t of ligas) {
    const parejas = base().prepare("SELECT * FROM torneos_parejas WHERE torneo_id = ? AND estado = 'inscrita' AND grupo IS NOT NULL").all(t.id);
    const partidos = base().prepare("SELECT * FROM torneos_partidos WHERE torneo_id = ? AND fase = 'grupos'").all(t.id);
    if (!parejas.length || !partidos.length) continue;
    // El día del campeón es el de la última jornada que se jugó.
    const fecha = partidos.map((p) => fechaDePartido({ ...p, tipo: 'liga', fecha1: t.fecha1, liga_cada: t.liga_cada, liga_pausas: t.liga_pausas }))
      .sort().at(-1);
    if (fecha < desde) continue;
    const numeros = [...new Set(parejas.map((p) => p.grupo))].sort((x, y) => x - y);
    const tablas = numeros.map((numero) => ({
      numero,
      filas: tablaDeGrupo(
        parejas.filter((p) => p.grupo === numero).map((p) => ({ id: p.id, nombre: p.jugador1, desempate: p.desempate })),
        partidos.filter((p) => p.llave === numero).map((p) => ({ a: p.pareja_a, b: p.pareja_b, puntosA: p.puntos_a, puntosB: p.puntos_b })),
      ),
    }));
    const retiradas = new Set(parejas.filter((p) => p.retirada).map((p) => p.id));
    const porId = new Map(parejas.map((p) => [p.id, p]));
    // Quién jugó con cada pareja: de lo guardado con los marcadores.
    const jugaron = (id) => {
      const nombres = new Map();
      for (const p of partidos.filter((x) => !x.wo && x.puntos_a != null && (x.pareja_a === id || x.pareja_b === id))) {
        const q = porId.get(id);
        const suyos = nombresGuardados(p.pareja_a === id ? p.nombres_a : p.nombres_b) ?? [q.jugador1, q.jugador2];
        for (const n of suyos.filter(Boolean)) if (!nombres.has(plano(n))) nombres.set(plano(n), n);
      }
      if (!nombres.size) return [porId.get(id).jugador1, porId.get(id).jugador2].filter(Boolean);
      return [...nombres.values()];
    };
    const varias = tablas.length > 1;
    for (const d of podioDeLiga(tablas, retiradas)) {
      const [pc, ps] = PUNTOS.copa[d.copa];
      const cual = varias ? `de la División ${String.fromCharCode(64 + d.numero)}` : 'de la liga';
      if (d.campeon) for (const n of jugaron(d.campeon.id)) out.push({ fecha, nombre: n, puntos: pc, motivo: `🏆 Campeón ${cual} · ${t.nombre}`, trofeo: true, tipo: 'torneo' });
      if (d.subcampeon) for (const n of jugaron(d.subcampeon.id)) out.push({ fecha, nombre: n, puntos: ps, motivo: `🥈 Subcampeón ${cual} · ${t.nombre}`, tipo: 'torneo' });
    }
  }
  return out;
}

/* ── Leer ──────────────────────────────────────────────────────────────── */

/**
 * El ranking. `desde` = AAAA-MM-DD para «este año» o «los últimos 3 meses».
 * El NIVEL se calcula siempre con toda la historia (un buen jugador no deja
 * de serlo porque cambie el periodo); los PUNTOS, sólo con el periodo.
 */
export function ranking({ desde = '0000-01-01' } = {}) {
  const { jugadores, uniones } = ajustes();
  const todo = calcularRanking([...partidosDeRetas('0000-01-01'), ...partidosDeTorneos('0000-01-01')], [], jugadores, uniones);
  const periodo = calcularRanking([...partidosDeRetas(desde), ...partidosDeTorneos(desde)], extras(desde), jugadores, uniones);
  const nivel = new Map(todo.map((j) => [j.clave, j]));
  const lista = periodo.map((j) => {
    const t = nivel.get(j.clave);
    // El nombre también de toda la historia: en el periodo puede que sólo
    // aparezca su alias de un unido.
    return { ...j, nombre: t?.nombre ?? j.nombre, nivel: t?.nivel ?? j.nivel, estrellas: t?.estrellas ?? j.estrellas, provisional: t?.provisional ?? true };
  });
  // El empate en puntos se desempata con el nivel que SE ENSEÑA (el de toda
  // la historia). Se ordenaba con el nivel del periodo y la tabla salía con
  // uno de nivel más bajo arriba de otro con los mismos puntos.
  lista.sort((x, y) => y.puntos - x.puntos || y.nivel - x.nivel || x.nombre.localeCompare(y.nombre, 'es'));
  lista.forEach((j, i) => { j.lugar = i + 1; });
  return lista;
}

/** Un jugador con todo su historial. */
export function fichaJugador(clave, { desde } = {}) {
  const { uniones } = ajustes();
  const k = claveDe(clave, uniones);
  // Con el mismo periodo que la tabla: antes la tabla decía 72 puntos y la ficha 88.
  const j = ranking({ desde }).find((x) => x.clave === k);
  if (!j) return null;
  const alias = Object.entries(uniones).filter(([, v]) => v === k).map(([a]) => a);
  return { ...j, alias };
}

/** El nivel por dentro de cada nombre: { nombre: nivel }. Para armar canchas parejas. */
export function nivelesPorNombre(nombres) {
  const { uniones } = ajustes();
  const porClave = new Map(ranking().map((j) => [j.clave, j.nivel]));
  return Object.fromEntries(nombres.map((n) => [n, porClave.get(claveDe(n, uniones)) ?? 1000]));
}

/* ── Lo que caja ajusta ────────────────────────────────────────────────── */

/** El nivel de inicio de alguien (y cómo se escribe su nombre). Vacío = 3 ★. */
export function ajustarJugador({ clave, nombre, estrellas, usuario }) {
  const k = plano(clave ?? nombre);
  if (!k) throw alto('Escribe el nombre del jugador.');
  const e = estrellas == null || estrellas === '' ? null : Math.trunc(Number(estrellas));
  if (e != null && !(e >= 1 && e <= 5)) throw alto('El nivel va de 1 a 5 estrellas.');
  const ya = base().prepare('SELECT * FROM jugadores WHERE clave = ?').get(k);
  const limpio = String(nombre ?? ya?.nombre ?? clave).trim().replace(/\s+/g, ' ').slice(0, 40);
  if (plano(limpio) !== k) throw alto('Sólo se pueden cambiar mayúsculas y acentos del nombre; si es otra persona, únelos.');
  base().prepare(`
    INSERT INTO jugadores (clave, nombre, estrellas) VALUES (?, ?, ?)
    ON CONFLICT(clave) DO UPDATE SET nombre = excluded.nombre, estrellas = excluded.estrellas, cambiado = datetime('now','localtime')
  `).run(k, limpio, e);
  anotarEvento({ tipo: 'jugador.ajustar', referencia: `jugador:${k}`, usuario, detalle: { estrellas: e } });
  return fichaJugador(k);
}

/**
 * «Carlos» es el mismo que «Carlos Luna»: lo de `clave` pasa a contar para
 * `con`. No se pierde nada: se deshace con `separarJugador`.
 */
export function unirJugadores({ clave, con, usuario }) {
  const { uniones } = ajustes();
  const k = plano(clave), destino = claveDe(con, uniones);
  if (!k || !destino) throw alto('Escoge a las dos personas.');
  if (k === destino) throw alto('Es la misma persona.');
  return enTransaccion(() => {
    // El nombre como se ve en el ranking («Carlos Luna»), no la clave en minúsculas.
    const nombre = base().prepare('SELECT nombre FROM jugadores WHERE clave = ?').get(k)?.nombre
      ?? ranking().find((x) => x.clave === k)?.nombre ?? clave;
    base().prepare(`
      INSERT INTO jugadores (clave, nombre, unido_a) VALUES (?, ?, ?)
      ON CONFLICT(clave) DO UPDATE SET unido_a = excluded.unido_a, cambiado = datetime('now','localtime')
    `).run(k, String(nombre).trim(), destino);
    // Quien apuntaba al que se une, ahora apunta al bueno.
    base().prepare('UPDATE jugadores SET unido_a = ? WHERE unido_a = ?').run(destino, k);
    anotarEvento({ tipo: 'jugador.unir', referencia: `jugador:${k}`, usuario, detalle: { con: destino } });
    return fichaJugador(destino);
  });
}

export function separarJugador({ clave, usuario }) {
  const k = plano(clave);
  const r = base().prepare("UPDATE jugadores SET unido_a = NULL, cambiado = datetime('now','localtime') WHERE clave = ? AND unido_a IS NOT NULL").run(k);
  if (!r.changes) throw alto('Ese nombre no estaba unido con nadie.');
  anotarEvento({ tipo: 'jugador.separar', referencia: `jugador:${k}`, usuario, detalle: {} });
  return fichaJugador(k);
}
