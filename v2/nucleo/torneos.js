/**
 * NÚCLEO · TORNEOS Y LIGAS
 * ─────────────────────────────────────────────────────────────────────────────
 * Basado en el Excel del Fall Brawl que Rosendo ya usó en un torneo real
 * (noviembre de 2026): grupos el sábado (todos contra todos), copas Oro,
 * Plata y Bronce el domingo. Lo que agrega RESTA:
 *
 *  · Cuántas parejas se inscribieron decide cómo se arma: RESTA calcula
 *    todas las formas posibles y recomienda una.
 *  · Grupos parejos por nivel (serpentina), al azar, o a mano.
 *  · Premios, lo que incluye la inscripción y el costo-beneficio, con punto
 *    de equilibrio («con X parejas dejas de perder»).
 *
 * Cálculo puro, dinero en centavos enteros.
 */

import { sumar } from './dinero.js';

/* ── Cómo se arma según cuántas parejas hay ──────────────────────────────── */

/**
 * Todas las formas de repartir n parejas en grupos de 3 a 6, con lo que
 * implica cada una: partidos del sábado, cuántos juega cada pareja, turnos,
 * y cuántas parejas van a cada copa del domingo.
 *
 * La recomendada busca que cada pareja juegue unos 4 partidos (como en el
 * Fall Brawl) sin alargar el día.
 */
export function opcionesEstructura(n, canchas = 3) {
  const ops = [];
  for (let g = 2; g <= 8; g++) {
    const base = Math.floor(n / g), sobra = n % g;
    const tam = Array.from({ length: g }, (_, i) => base + (i < sobra ? 1 : 0));
    if (Math.min(...tam) < 3 || Math.max(...tam) > 6) continue;
    const partidos = tam.reduce((s, t) => s + (t * (t - 1)) / 2, 0);
    const turnos = Math.ceil(partidos / canchas);
    const copas = repartoDeCopas(n);
    const domingo = Object.values(copas).reduce((s, k) => s + (k ? k - 1 : 0), 0);
    const minJ = Math.min(...tam) - 1, maxJ = Math.max(...tam) - 1;
    ops.push({
      grupos: g, tam, partidos, turnos, minJ, maxJ, copas, domingo,
      turnosDomingo: Math.ceil(domingo / canchas) + 1,
      puntaje: Math.abs(minJ - 4) * 10 + Math.abs(maxJ - 4) * 5 + turnos * 0.1,
    });
  }
  const mejor = Math.min(...ops.map((o) => o.puntaje));
  for (const o of ops) o.recomendada = o.puntaje === mejor;
  return ops;
}

/**
 * Cuántas parejas van a cada copa. Oro y Plata de 8 (cuartos, semis y
 * final); Bronce con las que sobren, si son al menos 2. Con 20 parejas sale
 * como el Fall Brawl: 8 · 8 · 4.
 */
export function repartoDeCopas(n) {
  if (n < 4) return { oro: n, plata: 0, bronce: 0 };
  const oro = n >= 12 ? 8 : 4;
  const plata = Math.min(8, n - oro);
  if (plata < 4) return { oro, plata: 0, bronce: 0 };
  const bronce = Math.min(8, n - oro - plata);
  return { oro, plata, bronce: bronce >= 2 ? bronce : 0 };
}

/* ── Los grupos ──────────────────────────────────────────────────────────── */

/**
 * Reparte parejas en grupos de los tamaños dados.
 *   · nivel  → serpentina: la mejor al grupo 1, la 2.ª al 2… y de regreso.
 *              Así ningún grupo queda «de la muerte».
 *   · azar   → sorteo con semilla: el mismo sorteo da siempre lo mismo, para
 *              que dos tablets no enseñen grupos distintos.
 * Devuelve { idPareja: númeroDeGrupo }.
 */
export function asignarGrupos(parejas, tam, modo = 'nivel', semilla = 1) {
  let orden;
  if (modo === 'azar') {
    const az = aleatorio(semilla);
    orden = parejas.map((p) => ({ p, r: az() })).sort((a, b) => a.r - b.r).map((x) => x.p);
  } else {
    orden = parejas.slice().sort((a, b) => (b.nivel ?? 0) - (a.nivel ?? 0) || a.id - b.id);
  }
  const lugares = tam.slice();
  const grupos = {};
  let i = 0, vuelta = 0;
  while (i < orden.length && lugares.some((l) => l > 0)) {
    const fila = vuelta % 2 === 0 ? [...lugares.keys()] : [...lugares.keys()].reverse();
    for (const k of fila) {
      if (lugares[k] > 0 && i < orden.length) { grupos[orden[i++].id] = k + 1; lugares[k]--; }
    }
    vuelta++;
  }
  return grupos;
}

/** Números «al azar» que salen siempre iguales con la misma semilla. */
export function aleatorio(semilla) {
  let t = semilla >>> 0;
  return () => {
    t = (t + 0x6D2B79F5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/* ── Leer la lista de parejas ────────────────────────────────────────────── */

/**
 * «Mariana Ruiz y Arturo Cordera», una por renglón, como en la hoja Parejas
 * del Excel. Acepta «y», «e», «/», «&», «+» o «-» entre los dos nombres y
 * quita la numeración («1. …»).
 */
export function leerParejas(texto) {
  const parejas = [];
  for (const cruda of String(texto ?? '').split(/\r?\n/)) {
    const linea = cruda.replace(/^\s*\d+[.)-]?\s*/, '').trim();
    if (!linea) continue;
    const partes = linea.split(/\s+(?:y|e|&|\+|\/|-)\s+|\s*\/\s*/i).map((x) => x.trim()).filter(Boolean);
    if (partes.length >= 2) parejas.push({ jugador1: partes[0], jugador2: partes.slice(1).join(' ') });
    else parejas.push({ jugador1: partes[0], jugador2: '' });
  }
  return parejas;
}

/* ── El dinero ───────────────────────────────────────────────────────────── */

/**
 * Las cuentas del torneo.
 *
 * @param {object} t
 *   parejas         cuántas parejas
 *   cuota           centavos por pareja
 *   incluye         [{ nombre, costo, por: 'jugador'|'pareja' }]
 *   premios         { oro: [{ lugar, monto }], plata: [...], bronce: [...] }
 *   otros           [{ nombre, monto }]
 *   renta           centavos de canchas que se dejan de rentar (0 si no se cuenta)
 *   consumoPersona  centavos que consume en promedio cada jugador en el bar
 *   margen          % de ganancia del bar sobre ese consumo
 */
export function cuentasDelTorneo(t) {
  const n = Math.max(0, Math.trunc(t.parejas ?? 0));
  const jugadores = n * 2;
  const ingresos = n * (t.cuota ?? 0);
  const porPareja = sumar((t.incluye ?? []).map((x) => (x.costo ?? 0) * (x.por === 'pareja' ? 1 : 2)));
  const incluido = porPareja * n;
  const premios = sumar(Object.values(t.premios ?? {}).flat().map((x) => x.monto ?? 0));
  const otros = sumar((t.otros ?? []).map((x) => x.monto ?? 0));
  const renta = Math.max(0, Math.trunc(t.renta ?? 0));
  const costos = incluido + premios + otros + renta;
  // La ganancia del bar se redondea al centavo una sola vez, al final.
  const bar = Math.round((jugadores * (t.consumoPersona ?? 0) * (t.margen ?? 0)) / 100);
  const fijos = premios + otros + renta;
  const sobra = (t.cuota ?? 0) - porPareja;
  return {
    parejas: n, jugadores, ingresos, porPareja, incluido, premios, otros, renta, costos,
    utilidad: ingresos - costos,
    bar,
    total: ingresos - costos + bar,
    // Con cuántas parejas el torneo deja de perder, sin contar el bar.
    equilibrio: sobra > 0 ? Math.ceil(fijos / sobra) : null,
  };
}

/**
 * Los premios como un porcentaje de lo que entra por inscripciones.
 * Oro se lleva el 55 % de la bolsa (35 al 1.º, 20 al 2.º), Plata el 32 %
 * (20 y 12) y Bronce el 13 % al 1.º: cada lugar gana menos que el de la copa
 * de arriba, para que nadie prefiera quedar en Bronce. Si no hay alguna
 * copa, su parte se reparte entre las demás en la misma proporción. Redondeado a pesos cerrados de
 * $100 para no andar dando monedas; lo que se pierda en el redondeo se le
 * suma al campeón de Oro, para que la bolsa anunciada sea exacta.
 */
export function premiosPorPorcentaje(ingresos, pct, copas = { oro: 8, plata: 8, bronce: 4 }) {
  const bolsa = Math.round((ingresos * pct) / 100);
  const cien = (c) => Math.floor(c / 10000) * 10000;
  const reparto = [
    ['oro', '1.º', 35], ['oro', '2.º', 20],
    ['plata', '1.º', 20], ['plata', '2.º', 12],
    ['bronce', '1.º', 13],
  ].filter(([copa]) => copas[copa]);
  const totalPct = reparto.reduce((s, [, , p]) => s + p, 0);
  const premios = { oro: [], plata: [], bronce: [] };
  let repartido = 0;
  for (const [copa, lugar, p] of reparto) {
    const monto = cien((bolsa * p) / totalPct);
    premios[copa].push({ lugar, monto });
    repartido += monto;
  }
  if (premios.oro[0]) premios.oro[0].monto += cien(bolsa) - repartido;
  return premios;
}
