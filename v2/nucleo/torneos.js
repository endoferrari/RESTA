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
      turnosDomingo: turnosDeCopas(copas, Array.from({ length: canchas }, (_, k) => k + 1)).turnos,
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
  // Una Plata de 2 o 3 también se juega (final, o semifinal con pase directo):
  // antes, con 6 o 7 parejas, 2 o 3 se quedaban sin jugar el domingo.
  if (plata < 2) return { oro, plata: 0, bronce: 0 };
  if (plata < 4) return { oro, plata, bronce: 0 };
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
    // «e» sólo antes de i/hi («Majo Vega e Isaac»): «Juan E Pérez» es una inicial.
    // La coma también separa («Pepe,Toña»).
    const partes = linea.split(/\s+(?:y|Y|&|\+|\/|-)\s+|\s+e\s+(?=h?[iíIÍ])|\s*\/\s*|\s*,\s*/).map((x) => x.trim()).filter(Boolean);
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
  // Sólo los premios de las copas que de verdad se juegan con esas parejas
  // (con 12 no hay Bronce y no se paga su premio). En una liga sin liguilla
  // (`veces`), cada lista se paga tantas veces como divisiones la usan: con 4
  // divisiones la de Bronce va a la C y a la D.
  const copas = t.copas ?? { oro: 1, plata: 1, bronce: 1 };
  const premios = t.veces
    ? sumar(Object.entries(t.premios ?? {}).map(([c, l]) => sumar(l.map((x) => x.monto ?? 0)) * (t.veces[c] ?? 0)))
    : sumar(Object.entries(t.premios ?? {}).filter(([c]) => c === 'oro' || copas[c]).flatMap(([, l]) => l).map((x) => x.monto ?? 0));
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
export function premiosPorPorcentaje(ingresos, pct, copas = { oro: 8, plata: 8, bronce: 4 }, veces = null) {
  const bolsa = Math.round((ingresos * pct) / 100);
  const cien = (c) => Math.floor(c / 10000) * 10000;
  // `veces`: en una liga sin liguilla, cuántas divisiones cobran cada lista
  // (`premiosPorDivision()`). Sin él, una por copa que se juegue.
  const cuantas = (copa) => (veces ? veces[copa] ?? 0 : copa === 'oro' || copas[copa] ? 1 : 0);
  const reparto = [
    ['oro', '1.º', 35], ['oro', '2.º', 20],
    ['plata', '1.º', 20], ['plata', '2.º', 12],
    ['bronce', '1.º', 13],
  // Oro siempre: en una liga sin liguilla no hay copas (oro: 0) y sus premios
  // son los lugares de la tabla. Antes el atajo daba $0 a todos.
  ].filter(([copa]) => copa === 'oro' || cuantas(copa) > 0);
  const totalPct = reparto.reduce((s, [copa, , p]) => s + p * Math.max(1, cuantas(copa)), 0);
  const premios = { oro: [], plata: [], bronce: [] };
  let repartido = 0;
  for (const [copa, lugar, p] of reparto) {
    const monto = cien((bolsa * p) / totalPct);
    premios[copa].push({ lugar, monto });
    repartido += monto * Math.max(1, cuantas(copa));
  }
  if (premios.oro[0]) premios.oro[0].monto += cien(bolsa) - repartido;
  return premios;
}

/* ── La liga sin liguilla: cada división es su copa ───────────────────── */

/**
 * En una liga que se cierra sin liguilla no hay final: el campeón es el 1.º
 * de la tabla («es liga, no liguilla», Rosendo). Con varias divisiones cada
 * una es «su copa», con la misma escalera que las copas de un torneo: la A
 * se lleva los premios y los puntos de Oro, la B los de Plata, y la C y las
 * que sigan los de Bronce. Así nadie de una división de abajo gana más que
 * uno de arriba. (La liguilla no tiene equivalencia por división: junta a
 * los mejores de todas en una sola llave, que paga como Oro.)
 */
export function copaDeDivision(numero) {
  return numero <= 1 ? 'oro' : numero === 2 ? 'plata' : 'bronce';
}

/** Cuántas divisiones cobran cada lista de premios en una liga sin liguilla de n divisiones. */
export function premiosPorDivision(divisiones) {
  const n = Math.max(1, Math.trunc(divisiones ?? 1));
  return { oro: 1, plata: n >= 2 ? 1 : 0, bronce: Math.max(0, n - 2) };
}

/**
 * Campeón y subcampeón de cada división: el 1.º y el 2.º de su tabla, sin
 * contar a las que se retiraron (no terminaron la liga, igual que no
 * clasifican a una liguilla aunque sus primeros partidos las dejen arriba).
 *
 * `tablas` = [{ numero, filas }] ya ordenadas (`tablaDeGrupo()`)
 * `retiradas` = Set con los ids de las parejas retiradas
 */
export function podioDeLiga(tablas, retiradas = new Set()) {
  return tablas.map((g) => {
    const filas = g.filas.filter((f) => !retiradas.has(f.id));
    return { numero: g.numero, copa: copaDeDivision(g.numero), campeon: filas[0] ?? null, subcampeon: filas[1] ?? null, filas };
  });
}

/* ── El rol: quién juega en qué turno y en qué cancha ────────────────────── */

/** Todos contra todos dentro de cada grupo. `grupos` = [[idPareja, …], …]. */
export function partidosDeGrupos(grupos) {
  const partidos = [];
  grupos.forEach((g, k) => {
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length; j++) partidos.push({ grupo: k + 1, a: g[i], b: g[j] });
    }
  });
  return partidos;
}

/**
 * Acomoda los partidos en turnos y canchas para que nadie espere de más.
 *
 * Es el «rol B» que escogió Rosendo: con su Excel, la pareja que más
 * esperaba pasaba 5 turnos sentada (100 minutos); así, en los mismos 14
 * turnos, la que más espera son 3 y nadie juega dos seguidos.
 *
 * Prueba muchos órdenes (con semilla fija: el mismo torneo da siempre el
 * mismo rol) y se queda con el de menos turnos, luego menos espera máxima,
 * luego menos tiempo entre el primer y el último partido de cada pareja.
 *
 *   desde   el primer turno libre (para rehacer lo que falta a media tarde)
 *   ultimo  { idPareja: turno en que jugó por última vez } en ese caso
 *
 * Devuelve [{ a, b, grupo, turno, cancha }] más las medidas del rol.
 */
export function armarRol(partidos, canchas, { desde = 1, ultimo = {}, intentos = 2000 } = {}) {
  const C = Math.max(1, canchas.length);
  let mejor = null;
  for (let k = 0; k < intentos; k++) {
    const az = aleatorio(k * 7919 + 13);
    const pend = partidos.map((p) => ({ ...p, r: az() }));
    const ult = { ...ultimo };
    const turnos = [];
    let t = desde - 1;
    while (pend.length && t < desde + 400) {
      t++;
      const usados = new Set();
      const este = [];
      const prio = (p) => {
        const wa = t - (ult[p.a] ?? desde - 1), wb = t - (ult[p.b] ?? desde - 1);
        const seguido = ult[p.a] === t - 1 || ult[p.b] === t - 1;
        return (seguido ? -100 : 0) + wa * wa + wb * wb + p.r;
      };
      pend.sort((x, y) => prio(y) - prio(x));
      for (let i = 0; i < pend.length && este.length < C;) {
        const p = pend[i];
        if (!usados.has(p.a) && !usados.has(p.b)) { este.push(p); usados.add(p.a); usados.add(p.b); pend.splice(i, 1); } else i++;
      }
      for (const p of este) { ult[p.a] = t; ult[p.b] = t; }
      turnos.push(este);
    }
    const m = medirRol(turnos.flatMap((ps, i) => ps.map((p) => ({ ...p, turno: desde + i }))), ultimo);
    const costo = turnos.length * 10000 + m.seguidos * 1500 + m.esperaMax * 1000 + m.rangoMax * 200 + m.rangoTotal;
    if (!mejor || costo < mejor.costo) mejor = { costo, turnos, ...m };
  }
  const rol = [];
  mejor.turnos.forEach((ps, i) => ps.forEach((p, j) => {
    rol.push({ a: p.a, b: p.b, grupo: p.grupo, turno: desde + i, cancha: canchas[j] ?? j + 1 });
  }));
  return { partidos: rol, turnos: mejor.turnos.length, esperaMax: mejor.esperaMax, seguidos: mejor.seguidos };
}

/**
 * Qué tan bueno es un rol: la espera más larga entre dos partidos de la
 * misma pareja (en turnos sentados), cuántas veces alguien juega dos
 * seguidos, y cuánto se le estira el día a cada una.
 */
export function medirRol(partidos, ultimo = {}) {
  const juega = {};
  for (const p of partidos) {
    (juega[p.a] ??= []).push(p.turno);
    (juega[p.b] ??= []).push(p.turno);
  }
  for (const [id, t] of Object.entries(ultimo)) (juega[id] ??= []).push(t);
  let esperaMax = 0, seguidos = 0, rangoMax = 0, rangoTotal = 0, quien = null;
  for (const [id, ts] of Object.entries(juega)) {
    ts.sort((x, y) => x - y);
    for (let i = 1; i < ts.length; i++) {
      const sentado = ts[i] - ts[i - 1] - 1;
      if (sentado > esperaMax) { esperaMax = sentado; quien = id; }
      if (sentado === 0) seguidos++;
    }
    const r = ts[ts.length - 1] - ts[0];
    rangoMax = Math.max(rangoMax, r);
    rangoTotal += r;
  }
  return { esperaMax, seguidos, rangoMax, rangoTotal, quienEsperaMas: quien == null ? null : Number(quien) };
}

/* ── La tabla de un grupo ────────────────────────────────────────────────── */

/**
 * Las posiciones de un grupo, con los desempates de la hoja Clasificación
 * del Excel: partidos ganados → diferencia de puntos → puntos a favor →
 * duelo directo (si empatan sólo dos) → desempate a mano (`desempate`,
 * 1 = primero). Si aun así siguen empatadas, se marcan con `empate` para
 * que caja decida antes de armar las copas.
 *
 * `parejas` = [{ id, nombre, desempate }]
 * `partidos` = [{ a, b, puntosA, puntosB }]   (sin marcador = no cuenta)
 */
export function tablaDeGrupo(parejas, partidos) {
  const filas = new Map(parejas.map((p) => [p.id, {
    id: p.id, nombre: p.nombre, desempate: p.desempate ?? null,
    jugados: 0, ganados: 0, perdidos: 0, pf: 0, pc: 0, dif: 0, pendientes: 0,
  }]));
  const jugados = partidos.filter((p) => p.puntosA != null && p.puntosB != null);
  for (const p of partidos) {
    if (p.puntosA == null || p.puntosB == null) {
      for (const id of [p.a, p.b]) if (filas.has(id)) filas.get(id).pendientes++;
      continue;
    }
    const A = filas.get(p.a), B = filas.get(p.b);
    if (!A || !B) continue;
    A.jugados++; B.jugados++;
    A.pf += p.puntosA; A.pc += p.puntosB; B.pf += p.puntosB; B.pc += p.puntosA;
    if (p.puntosA > p.puntosB) { A.ganados++; B.perdidos++; } else { B.ganados++; A.perdidos++; }
  }
  for (const f of filas.values()) f.dif = f.pf - f.pc;

  const clave = (f) => [f.ganados, f.dif, f.pf];
  const igual = (x, y) => clave(x).every((v, i) => v === clave(y)[i]);
  const orden = [...filas.values()].sort((x, y) => {
    for (let i = 0; i < 3; i++) if (clave(x)[i] !== clave(y)[i]) return clave(y)[i] - clave(x)[i];
    return 0;
  });

  // Resolver los bloques que siguen empatados en lo de arriba.
  const final = [];
  for (let i = 0; i < orden.length;) {
    let j = i + 1;
    while (j < orden.length && igual(orden[i], orden[j])) j++;
    let bloque = orden.slice(i, j);
    if (bloque.length === 2) {
      const [x, y] = bloque;
      const duelo = jugados.find((p) => (p.a === x.id && p.b === y.id) || (p.a === y.id && p.b === x.id));
      if (duelo) {
        const ganoX = (duelo.a === x.id) === (duelo.puntosA > duelo.puntosB);
        bloque = ganoX ? [x, y] : [y, x];
        bloque[0].porDuelo = true;
      }
    }
    if (bloque.length > 1 && !bloque[0].porDuelo) {
      if (bloque.every((f) => f.desempate != null)) {
        bloque.sort((x, y) => x.desempate - y.desempate);
      } else if (bloque.some((f) => f.jugados > 0)) {
        for (const f of bloque) f.empate = true;
      }
    }
    final.push(...bloque);
    i = j;
  }
  final.forEach((f, k) => { f.lugar = k + 1; delete f.porDuelo; });
  return final;
}

/* ── La hora de cada turno ───────────────────────────────────────────────── */

/**
 * A qué hora va cada turno. Lo planeado es inicio + (turno − 1) × minutos;
 * pero en cuanto un turno empieza de verdad, los que siguen se recorren
 * desde ahí (la «hora real» del Excel, que recorría los siguientes).
 *
 * `reales` = { turno: minutoDelDía en que empezó de verdad }
 * Devuelve { [turno]: { plan, hora, real } } y el atraso del último que empezó.
 */
export function horasDeTurnos(total, inicio, minutos, reales = {}) {
  const horas = {};
  let base = null;            // { turno, hora } del último que empezó
  for (let t = 1; t <= total; t++) {
    const plan = inicio + (t - 1) * minutos;
    const real = reales[t] ?? null;
    if (real != null) base = { turno: t, hora: real };
    const hora = real ?? (base ? base.hora + (t - base.turno) * minutos : plan);
    horas[t] = { plan, hora, real };
  }
  const ultimo = Object.keys(reales).map(Number).sort((x, y) => y - x)[0];
  const atraso = ultimo ? reales[ultimo] - (inicio + (ultimo - 1) * minutos) : 0;
  return { horas, atraso };
}

/* ── Las copas del domingo ───────────────────────────────────────────────── */

const RONDAS = { 1: ['final'], 2: ['semis', 'final'], 3: ['cuartos', 'semis', 'final'] };
const ORDEN_SEMILLAS = { 2: [1, 2], 4: [1, 4, 2, 3], 8: [1, 8, 4, 5, 2, 7, 3, 6] };

/**
 * Quién va a qué copa. Se ordenan todas las parejas por su lugar en el
 * grupo y, entre las del mismo lugar, por ganados → diferencia → puntos a
 * favor. Las primeras van a Oro, las siguientes a Plata, el resto a Bronce.
 * Con 4 grupos de 5 sale como el Excel: 1.º y 2.º a Oro, 3.º y 4.º a Plata,
 * 5.º a Bronce. Cada pareja lleva su número de siembra dentro de su copa.
 *
 * `tablas` = [{ numero, filas: [{ id, nombre, lugar, ganados, dif, pf }] }]
 */
export function clasificar(tablas, copas) {
  const todas = tablas.flatMap((g) => g.filas.map((f) => ({ ...f, grupo: g.numero })));
  // Entre grupos de distinto tamaño (14 parejas: 5, 5 y 4) se compara POR
  // PARTIDO JUGADO: el de un grupo de 5 jugó uno más y a secas siempre suma
  // más ganados y más diferencia. Antes un 2–2 del grupo grande le quitaba el
  // lugar en Oro a un 2–1 del chico. Se multiplica en cruz para no usar
  // decimales; con grupos iguales da exactamente el mismo orden que antes.
  const jug = (f) => Math.max(1, f.jugados ?? 1);
  const mejor = (k) => (x, y) => y[k] * jug(x) - x[k] * jug(y);
  todas.sort((x, y) => x.lugar - y.lugar || mejor('ganados')(x, y) || mejor('dif')(x, y) || mejor('pf')(x, y) || x.grupo - y.grupo);
  const out = { oro: [], plata: [], bronce: [] };
  let i = 0;
  for (const copa of ['oro', 'plata', 'bronce']) {
    out[copa] = todas.slice(i, i + (copas[copa] ?? 0)).map((f, k) => ({ ...f, semilla: k + 1 }));
    i += copas[copa] ?? 0;
  }
  return out;
}

/**
 * La llave de una copa: cruces de la primera ronda por siembra (1 contra la
 * última, como en el tenis) y, si se cruzan dos del mismo grupo, se cambia
 * la de abajo por otra de abajo para que no repitan partido del sábado.
 * Si no son 2, 4 u 8, las mejores pasan directo a la siguiente ronda.
 *
 * Devuelve los partidos: { ronda, llave, a, b } — `a`/`b` vacíos se llenan
 * con el ganador de la ronda anterior. `pasan` = las que entran sin jugar.
 */
export function armarLlave(sembradas) {
  const n = sembradas.length;
  if (n < 2) return { partidos: [], rondas: [] };
  const P = n <= 2 ? 2 : n <= 4 ? 4 : 8;
  const niveles = Math.log2(P);
  const rondas = RONDAS[niveles];
  const porSemilla = new Map(sembradas.map((s) => [s.semilla, s]));
  const orden = ORDEN_SEMILLAS[P].slice();

  // Que no se crucen dos del mismo grupo en la primera ronda.
  const cruces = [];
  for (let k = 0; k < P; k += 2) cruces.push([orden[k], orden[k + 1]]);
  const grupo = (sem) => porSemilla.get(sem)?.grupo;
  for (let k = 0; k < cruces.length; k++) {
    const [x, y] = cruces[k];
    if (!porSemilla.has(y) || grupo(x) !== grupo(y)) continue;
    for (let j = cruces.length - 1; j >= 0; j--) {
      if (j === k) continue;
      const [u, v] = cruces[j];
      if (!porSemilla.has(v)) continue;
      if (grupo(x) !== grupo(v) && grupo(u) !== grupo(y)) { cruces[k] = [x, v]; cruces[j] = [u, y]; break; }
    }
  }

  const partidos = [];
  const pasan = [];
  cruces.forEach(([x, y], k) => {
    const A = porSemilla.get(x), B = porSemilla.get(y);
    if (A && B) partidos.push({ ronda: rondas[0], nivel: 1, llave: k + 1, a: A.id, b: B.id });
    else pasan.push({ id: (A ?? B).id, llave: Math.floor(k / 2) + 1, lado: k % 2 ? 'b' : 'a' });
  });
  for (let nivel = 2; nivel <= niveles; nivel++) {
    const cuantos = P / 2 ** nivel;
    for (let k = 1; k <= cuantos; k++) {
      const p = { ronda: rondas[nivel - 1], nivel, llave: k, a: null, b: null };
      if (nivel === 2) for (const s of pasan.filter((x) => x.llave === k)) p[s.lado] = s.id;
      partidos.push(p);
    }
  }
  return { partidos, rondas, pasan };
}

/** Dónde cae el ganador de un partido de copa: la llave y el lado en la siguiente ronda. */
export function siguienteDeLlave(llave) {
  return { llave: Math.ceil(llave / 2), lado: llave % 2 ? 'a' : 'b' };
}

/**
 * Los turnos del domingo. Cada partido va en el primer turno con cancha
 * libre que sea DESPUÉS de los partidos que lo alimentan (no se puede
 * jugar la semifinal sin saber quién ganó los cuartos). Las finales van al
 * final, y la de Oro la última, para cerrar con la principal. No se deja
 * sola en su turno: con el Fall Brawl eso alargaba el domingo un turno
 * entero (7 en vez de los 6 del Excel).
 *
 * `partidos` = [{ id, copa, nivel, llave, alimentan: [id, …] }]
 */
export function rolDeCopas(partidos, canchas, { desde = 1, ocupados = {} } = {}) {
  const C = Math.max(1, canchas.length);
  const pesoCopa = { bronce: 0, plata: 1, oro: 2 };
  const orden = partidos.slice().sort((x, y) => x.nivel - y.nivel || (x.esFinal && y.esFinal
    ? pesoCopa[x.copa] - pesoCopa[y.copa] : pesoCopa[y.copa] - pesoCopa[x.copa]) || x.llave - y.llave);
  const turnoDe = {};
  const uso = {};          // turno → canchas usadas
  for (const [t, n] of Object.entries(ocupados)) uso[t] = n;
  const out = [];
  for (const p of orden) {
    let t = Math.max(desde, ...((p.alimentan ?? []).map((id) => (turnoDe[id] ?? desde - 1) + 1)));
    while ((uso[t] ?? 0) >= C) t++;
    uso[t] = (uso[t] ?? 0) + 1;
    turnoDe[p.id] = t;
    out.push({ id: p.id, turno: t, cancha: canchas[(uso[t] - 1) % C] });
  }
  const turnos = out.length ? Math.max(...out.map((x) => x.turno)) - desde + 1 : 0;
  return { partidos: out, turnos };
}

/** Los turnos que tomarían las copas, sin haberlas armado (para planear). */
export function turnosDeCopas(copas, canchas) {
  const lista = [];
  let id = 0;
  for (const copa of ['oro', 'plata', 'bronce']) {
    const n = copas[copa] ?? 0;
    if (n < 2) continue;
    const sembradas = Array.from({ length: n }, (_, k) => ({ id: `${copa}${k}`, semilla: k + 1, grupo: k }));
    const { partidos } = armarLlave(sembradas);
    const ids = new Map();
    for (const p of partidos) ids.set(`${p.nivel}-${p.llave}`, ++id);
    for (const p of partidos) {
      const alimentan = p.nivel > 1 ? [`${p.nivel - 1}-${p.llave * 2 - 1}`, `${p.nivel - 1}-${p.llave * 2}`].map((k) => ids.get(k)).filter(Boolean) : [];
      lista.push({ id: ids.get(`${p.nivel}-${p.llave}`), copa, nivel: p.nivel, llave: p.llave, esFinal: p.ronda === 'final', alimentan });
    }
  }
  return { partidos: lista.length, turnos: rolDeCopas(lista, canchas).turnos };
}

/* ── Planear el día ──────────────────────────────────────────────────────── */

/**
 * A qué hora termina un día y, si hay hora meta («que el domingo acabe a
 * la 1»), qué hacer para llegar: empezar antes, o turnos más cortos. Lo que
 * se sugiere va redondeado a 5 minutos, siempre hacia el lado seguro.
 */
export function planDelDia({ inicio, minutos, turnos, meta = null }) {
  const fin = inicio + turnos * minutos;
  const plan = { inicio, minutos, turnos, fin, meta, sobra: meta == null ? null : meta - fin };
  if (meta != null && fin > meta && turnos > 0) {
    plan.inicioParaMeta = Math.floor((meta - turnos * minutos) / 5) * 5;
    const m = Math.floor((meta - inicio) / turnos);
    plan.minutosParaMeta = m >= 10 ? m : null;   // menos de 10 minutos por partido no es un partido
  }
  return plan;
}

/* ── Ligas: jornadas cada semana ─────────────────────────────────────────── */

/**
 * Todos contra todos por el método del círculo: en cada ronda cada pareja
 * juega UNA vez (si son impares, una descansa). Con ida y vuelta se repite
 * con los lados cambiados.
 */
export function rondasLiga(ids, vueltas = 1) {
  const lista = ids.slice();
  if (lista.length % 2) lista.push(null);            // la que «juega» contra null descansa
  const n = lista.length;
  const rondas = [];
  let giro = lista.slice();
  for (let r = 0; r < n - 1; r++) {
    const ronda = [];
    for (let i = 0; i < n / 2; i++) {
      const a = giro[i], b = giro[n - 1 - i];
      if (a != null && b != null) ronda.push(r % 2 ? [b, a] : [a, b]);
    }
    rondas.push(ronda);
    giro = [giro[0], giro[n - 1], ...giro.slice(1, n - 1)];
  }
  const todas = rondas.slice();
  for (let v = 1; v < vueltas; v++) todas.push(...rondas.map((r) => r.map(([a, b]) => [b, a])));
  return todas;
}

/**
 * Cómo se puede armar una liga con n parejas: en 1 a 4 divisiones de 3 a
 * 10. Cada jornada cada pareja juega un partido. La recomendada es la de
 * menos divisiones en la que nadie tenga que jugar más de 7 jornadas por
 * vuelta (con más, la liga se hace eterna y la gente deja de venir).
 */
export function opcionesLiga(n, canchas = 3, vueltas = 1, liguilla = 4) {
  const ops = [];
  for (let g = 1; g <= 4; g++) {
    const base = Math.floor(n / g), sobra = n % g;
    const tam = Array.from({ length: g }, (_, i) => base + (i < sobra ? 1 : 0));
    if (Math.min(...tam) < 3 || Math.max(...tam) > 10) continue;
    const max = Math.max(...tam);
    const jornadas = (max % 2 ? max : max - 1) * vueltas;
    const porJornada = tam.reduce((s, t) => s + Math.floor(t / 2), 0);
    const turnos = Math.ceil(porJornada / canchas);
    const L = tamLiguilla(liguilla, n);
    ops.push({
      grupos: g, tam, jornadas, porJornada, turnos,
      partidos: tam.reduce((s, t) => s + (t * (t - 1)) / 2, 0) * vueltas,
      minJ: (Math.min(...tam) - 1) * vueltas, maxJ: (max - 1) * vueltas,
      copas: { oro: L, plata: 0, bronce: 0 }, domingo: L ? L - 1 : 0,
      turnosDomingo: L ? turnosDeCopas({ oro: L }, Array.from({ length: canchas }, (_, k) => k + 1)).turnos : 0,
      puntaje: (Math.ceil(jornadas / vueltas) > 7 ? 100 : 0) + g * 10 + turnos,
    });
  }
  const mejor = Math.min(...ops.map((o) => o.puntaje));
  for (const o of ops) o.recomendada = o.puntaje === mejor;
  return ops;
}

/**
 * Cuántos pasan a la liguilla de verdad: la que se pidió (2, 4 u 8) pero
 * siempre MENOS que las parejas inscritas. Una liguilla de 8 con 7 parejas
 * es pura vuelta de más: entraban todas. Se baja a la siguiente que deje
 * a alguien fuera.
 */
export function tamLiguilla(liguilla, n) {
  for (const k of [8, 4, 2]) if (k <= liguilla && k < n) return k;
  return 0;
}

/**
 * El calendario de la liga: la jornada k junta la ronda k de cada división.
 * Dentro de la jornada, los partidos llenan las canchas turno por turno.
 * Todas las jornadas usan los mismos turnos (`turnosPorJornada`), y el turno
 * global es (jornada − 1) × turnosPorJornada + turno de la jornada.
 */
export function calendarioLiga(divisiones, canchas, vueltas = 1) {
  const C = Math.max(1, canchas.length);
  const porDivision = divisiones.map((ids) => rondasLiga(ids, vueltas));
  const jornadas = Math.max(0, ...porDivision.map((r) => r.length));
  const turnosPorJornada = Math.max(1, ...Array.from({ length: jornadas }, (_, j) =>
    Math.ceil(porDivision.reduce((s, r) => s + (r[j]?.length ?? 0), 0) / C)));
  const partidos = [];
  for (let j = 0; j < jornadas; j++) {
    // Se intercalan las divisiones para que ninguna se quede con el último turno.
    const deLaJornada = [];
    const colas = porDivision.map((r, d) => (r[j] ?? []).map(([a, b]) => ({ a, b, grupo: d + 1 })));
    while (colas.some((c) => c.length)) for (const c of colas) if (c.length) deLaJornada.push(c.shift());
    deLaJornada.forEach((p, i) => {
      const local = Math.floor(i / C) + 1;
      partidos.push({ ...p, jornada: j + 1, turnoLocal: local, turno: j * turnosPorJornada + local, cancha: canchas[i % C] });
    });
  }
  return { partidos, jornadas, turnosPorJornada };
}
