/**
 * NÚCLEO · RANKING E HISTORIAL
 * ─────────────────────────────────────────────────────────────────────────────
 * Rosendo escogió «las dos» (29-nov-2026):
 *
 *  · PUNTOS, los que se enseñan y se presumen: suman por jugar, por ganar y
 *    por los lugares de los torneos. Nunca bajan: premian venir seguido.
 *  · NIVEL, por dentro: un número que sube al ganar y baja al perder, y que
 *    sube MÁS si le ganas a alguien mejor (el sistema Elo del ajedrez). Se
 *    enseña como 1 a 5 ★ y sirve para armar canchas parejas.
 *
 * Todo se calcula desde lo que ya está guardado (marcadores de retas y
 * torneos), así nunca se descuadra. Lo único que se guarda aparte es el
 * nivel de inicio que caja le pone a alguien nuevo.
 */

import { plano } from './retas.js';

export const PUNTOS = {
  ganado: 3, perdido: 1,              // por partido
  reta: 2,                            // por ir a una reta
  torneo: 5,                          // por jugar un torneo
  copa: {                             // campeón / subcampeón
    oro: [30, 20], plata: [20, 12], bronce: [12, 6],
  },
};

const BASE = 1000;                    // el nivel de quien empieza: 3 ★
const POR_ESTRELLA = 100;

export const nivelDeEstrellas = (e) => BASE + (Math.round(e) - 3) * POR_ESTRELLA;

/** 1 a 5 ★: cada 100 puntos de nivel es una estrella; 1000 = 3 ★. */
export function estrellasDe(nivel) {
  return Math.max(1, Math.min(5, Math.round((nivel - BASE) / POR_ESTRELLA) + 3));
}

/** La clave de una persona: su nombre sin acentos ni mayúsculas, siguiendo las uniones. */
export function claveDe(nombre, uniones = {}) {
  let k = plano(nombre);
  for (let i = 0; i < 10 && uniones[k]; i++) k = uniones[k];
  return k;
}

/**
 * El ranking completo.
 *
 * @param partidos  [{ fecha, orden, evento, tipo: 'reta'|'torneo', equipoA: [nombres], equipoB: [nombres], puntosA, puntosB }]
 *                  en cualquier orden: aquí se ordenan por fecha.
 * @param extras    [{ fecha, nombre, puntos, motivo, tipo }]  premios de copas y asistencia
 * @param jugadores { clave: { nombre, estrellas } }  lo que caja ajustó a mano
 * @param uniones   { clave: claveBuena }  «Carlos» es el mismo que «Carlos Luna»
 */
export function calcularRanking(partidos, extras = [], jugadores = {}, uniones = {}) {
  const tabla = new Map();
  const de = (nombre) => {
    const k = claveDe(nombre, uniones);
    if (!tabla.has(k)) {
      const ajuste = jugadores[k];
      const nivel = ajuste?.estrellas ? nivelDeEstrellas(ajuste.estrellas) : BASE;
      tabla.set(k, {
        clave: k, nombre: ajuste?.nombre || String(nombre).trim(), nivel, nivelInicial: nivel,
        estrellasInicio: ajuste?.estrellas ?? null,
        puntos: 0, partidos: 0, ganados: 0, perdidos: 0, racha: 0, mejorRacha: 0,
        eventos: new Set(), trofeos: [], ultimo: null, historial: [],
      });
    }
    const j = tabla.get(k);
    // Unidos: se enseña el nombre bueno («Carlos Luna»), no el del alias que
    // apareció primero («Carlos»). Con el del alias la ficha no dejaba ponerle
    // su nivel de inicio («sólo se pueden cambiar mayúsculas y acentos»).
    if (!jugadores[k]?.nombre && plano(j.nombre) !== k && plano(nombre) === k) j.nombre = String(nombre).trim();
    return j;
  };

  // Los que caja ya dio de alta con su nivel, aunque todavía no jueguen.
  for (const [k, a] of Object.entries(jugadores)) if (!uniones[k]) de(a.nombre || k);

  const ordenados = partidos.filter((p) => p.puntosA != null && p.puntosB != null && p.puntosA !== p.puntosB)
    .slice().sort((x, y) => (x.fecha < y.fecha ? -1 : x.fecha > y.fecha ? 1 : (x.orden ?? 0) - (y.orden ?? 0)));

  for (const p of ordenados) {
    const A = p.equipoA.filter(Boolean).map(de), B = p.equipoB.filter(Boolean).map(de);
    if (!A.length || !B.length) continue;
    const ra = A.reduce((s, j) => s + j.nivel, 0) / A.length;
    const rb = B.reduce((s, j) => s + j.nivel, 0) / B.length;
    const esperadoA = 1 / (1 + 10 ** ((rb - ra) / 400));
    const ganaA = p.puntosA > p.puntosB;
    for (const [equipo, gano, esperado, rivales, compas, mios, suyos] of [
      [A, ganaA, esperadoA, B, A, p.puntosA, p.puntosB],
      [B, !ganaA, 1 - esperadoA, A, B, p.puntosB, p.puntosA],
    ]) {
      for (const j of equipo) {
        // Los primeros 10 partidos mueven más: así un nuevo encuentra pronto su nivel.
        const K = j.partidos < 10 ? 32 : 20;
        const cambio = Math.round(K * ((gano ? 1 : 0) - esperado));
        j.nivel += cambio;
        j.partidos++;
        j.puntos += gano ? PUNTOS.ganado : PUNTOS.perdido;
        if (gano) { j.ganados++; j.racha = Math.max(1, j.racha + 1); } else { j.perdidos++; j.racha = Math.min(-1, j.racha - 1); }
        j.mejorRacha = Math.max(j.mejorRacha, j.racha);
        j.eventos.add(`${p.tipo}:${p.evento}`);
        j.ultimo = p.fecha;
        j.historial.push({
          fecha: p.fecha, tipo: p.tipo, evento: p.nombreEvento ?? '', etapa: p.etapa ?? '',
          con: compas.filter((x) => x !== j).map((x) => x.nombre),
          contra: rivales.map((x) => x.nombre), gano, marcador: `${mios}–${suyos}`, cambio,
        });
      }
    }
  }

  for (const x of extras) {
    const j = de(x.nombre);
    j.puntos += x.puntos;
    if (x.trofeo) j.trofeos.push({ fecha: x.fecha, texto: x.motivo });
    j.historial.push({ fecha: x.fecha, tipo: x.tipo, evento: x.motivo, premio: x.puntos });
  }

  const lista = [...tabla.values()].map((j) => ({
    ...j,
    eventos: j.eventos.size,
    estrellas: estrellasDe(j.nivel),
    // Con menos de 5 partidos el nivel todavía es una suposición.
    provisional: j.partidos < 5,
    pct: j.partidos ? Math.round((j.ganados / j.partidos) * 100) : 0,
    historial: j.historial.sort((x, y) => (x.fecha < y.fecha ? 1 : x.fecha > y.fecha ? -1 : 0)),
  }));
  lista.sort((x, y) => y.puntos - x.puntos || y.nivel - x.nivel || x.nombre.localeCompare(y.nombre, 'es'));
  lista.forEach((j, i) => { j.lugar = i + 1; });
  return lista;
}

/** El nivel de una pareja en 1 a 5 ★: el promedio de los dos (los que no aparecen cuentan como 3 ★). */
export function estrellasDePareja(nombres, porClave, uniones = {}) {
  const niveles = nombres.filter(Boolean).map((n) => porClave.get(claveDe(n, uniones))?.nivel ?? BASE);
  if (!niveles.length) return 3;
  return estrellasDe(niveles.reduce((s, x) => s + x, 0) / niveles.length);
}
