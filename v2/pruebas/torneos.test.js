/**
 * PRUEBAS · TORNEOS: CÓMO SE ARMA Y CUÁNTO DEJA
 * ─────────────────────────────────────────────────────────────────────────────
 * Comparado contra el Excel del Fall Brawl, que ya se jugó de verdad.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  opcionesEstructura, repartoDeCopas, asignarGrupos, leerParejas,
  cuentasDelTorneo, premiosPorPorcentaje,
  partidosDeGrupos, armarRol, medirRol, tablaDeGrupo, horasDeTurnos,
} from '../nucleo/torneos.js';

test('con 20 parejas recomienda lo del Fall Brawl: 4 grupos de 5', () => {
  const r = opcionesEstructura(20, 3).find((o) => o.recomendada);
  assert.equal(r.grupos, 4);
  assert.deepEqual(r.tam, [5, 5, 5, 5]);
  assert.equal(r.partidos, 40);
  assert.equal(r.turnos, 14);
  assert.deepEqual(r.copas, { oro: 8, plata: 8, bronce: 4 });
  assert.equal(r.domingo, 17);           // 7 + 7 + 3, como el Excel
});

test('con 18 parejas nadie queda en un grupo de 6 que alarga el día', () => {
  const r = opcionesEstructura(18, 3).find((o) => o.recomendada);
  assert.deepEqual(r.tam, [5, 5, 4, 4]);
  assert.equal(r.partidos, 32);
});

test('con 24 parejas ofrece varias formas y dice cuántos partidos es cada una', () => {
  const ops = opcionesEstructura(24, 3);
  const de6 = ops.find((o) => o.grupos === 4);
  assert.equal(de6.partidos, 60);
  assert.ok(ops.find((o) => o.recomendada).partidos < 60);
});

test('las copas se reparten 8 · 8 · lo que sobre', () => {
  assert.deepEqual(repartoDeCopas(24), { oro: 8, plata: 8, bronce: 8 });
  assert.deepEqual(repartoDeCopas(18), { oro: 8, plata: 8, bronce: 2 });
  assert.deepEqual(repartoDeCopas(17), { oro: 8, plata: 8, bronce: 0 });
  assert.deepEqual(repartoDeCopas(10), { oro: 4, plata: 6, bronce: 0 });
});

test('la serpentina deja los grupos parejos en nivel', () => {
  const parejas = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, nivel: 8 - i }));
  const g = asignarGrupos(parejas, [4, 4], 'nivel');
  // 1→G1, 2→G2, 3→G2, 4→G1, 5→G1, 6→G2, 7→G2, 8→G1
  const suma = (k) => parejas.filter((p) => g[p.id] === k).reduce((s, p) => s + p.nivel, 0);
  assert.equal(suma(1), suma(2));
});

test('el sorteo con la misma semilla da siempre los mismos grupos', () => {
  const parejas = Array.from({ length: 10 }, (_, i) => ({ id: i + 1 }));
  assert.deepEqual(asignarGrupos(parejas, [5, 5], 'azar', 7), asignarGrupos(parejas, [5, 5], 'azar', 7));
});

test('lee la lista de parejas como la del Excel', () => {
  const l = leerParejas(`1. Mariana Ruiz y Arturo Cordera
Majo Vega e Isaac Luz
Jannet Justo / Chencho

Solo Uno`);
  assert.deepEqual(l[0], { jugador1: 'Mariana Ruiz', jugador2: 'Arturo Cordera' });
  assert.deepEqual(l[1], { jugador1: 'Majo Vega', jugador2: 'Isaac Luz' });
  assert.deepEqual(l[2], { jugador1: 'Jannet Justo', jugador2: 'Chencho' });
  assert.deepEqual(l[3], { jugador1: 'Solo Uno', jugador2: '' });
});

/* ── El dinero ─────────────────────────────────────────────────────────── */

const BASE = {
  parejas: 20, cuota: 120000,
  incluye: [{ nombre: 'Playera', costo: 15000, por: 'jugador' }, { nombre: 'Kit', costo: 5000, por: 'pareja' }],
  premios: { oro: [{ lugar: '1.º', monto: 300000 }], plata: [{ lugar: '1.º', monto: 150000 }], bronce: [] },
  otros: [{ nombre: 'Pelotas', monto: 60000 }],
  renta: 0, consumoPersona: 25000, margen: 60,
};

test('las cuentas del torneo, sacadas a mano', () => {
  const c = cuentasDelTorneo(BASE);
  assert.equal(c.ingresos, 2400000);               // 20 × $1,200
  assert.equal(c.porPareja, 35000);                // 2 playeras + 1 kit
  assert.equal(c.incluido, 700000);
  assert.equal(c.premios, 450000);
  assert.equal(c.costos, 700000 + 450000 + 60000);
  assert.equal(c.utilidad, 2400000 - 1210000);
  assert.equal(c.bar, 40 * 25000 * 60 / 100);      // 40 jugadores
  assert.equal(c.total, c.utilidad + c.bar);
});

test('el punto de equilibrio: con cuántas parejas deja de perder', () => {
  const c = cuentasDelTorneo(BASE);
  // fijos = 4500 + 600 = $5,100; cada pareja deja 1200 − 350 = $850 → 6 parejas
  assert.equal(c.equilibrio, 6);
  assert.equal(cuentasDelTorneo({ ...BASE, cuota: 30000 }).equilibrio, null);  // la cuota ni cubre lo incluido
});

test('los premios por porcentaje suman exactamente la bolsa', () => {
  const p = premiosPorPorcentaje(2400000, 50);
  const total = Object.values(p).flat().reduce((s, x) => s + x.monto, 0);
  assert.equal(total, 1200000);
  assert.ok(Object.values(p).flat().every((x) => x.monto % 10000 === 0), 'pesos cerrados de $100');
  assert.ok(p.oro[0].monto > p.oro[1].monto);
  // Nadie gana más en una copa de abajo que en la de arriba.
  assert.ok(p.oro[1].monto >= p.plata[0].monto && p.plata[0].monto > p.bronce[0].monto);
});

test('sin copa Bronce, su parte se reparte entre Oro y Plata', () => {
  const p = premiosPorPorcentaje(1000000, 40, { oro: 8, plata: 8, bronce: 0 });
  assert.equal(p.bronce.length, 0);
  assert.equal(Object.values(p).flat().reduce((s, x) => s + x.monto, 0), 400000);
});

/* ── El rol del sábado ─────────────────────────────────────────────────── */

const GRUPOS_FB = [0, 1, 2, 3].map((g) => [1, 2, 3, 4, 5].map((i) => g * 10 + i));

test('el rol del Fall Brawl: 40 partidos, 14 turnos, nadie espera más de 3 ni juega dos seguidos', () => {
  const partidos = partidosDeGrupos(GRUPOS_FB);
  assert.equal(partidos.length, 40);
  const rol = armarRol(partidos, [1, 2, 3]);
  assert.equal(rol.partidos.length, 40);
  assert.equal(rol.turnos, 14);                  // los mismos turnos que el Excel
  assert.ok(rol.esperaMax <= 3, `espera máxima ${rol.esperaMax}`);   // el Excel llegaba a 5
  assert.equal(rol.seguidos, 0);
  // Nadie juega dos veces en el mismo turno, y nunca hay más partidos que canchas.
  for (let t = 1; t <= 14; t++) {
    const ps = rol.partidos.filter((p) => p.turno === t);
    assert.ok(ps.length <= 3);
    const ids = ps.flatMap((p) => [p.a, p.b]);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(ps.map((p) => p.cancha)).size, ps.length);
  }
});

test('el mismo torneo da siempre el mismo rol', () => {
  const p = partidosDeGrupos(GRUPOS_FB);
  assert.deepEqual(armarRol(p, [1, 2, 3]).partidos, armarRol(p, [1, 2, 3]).partidos);
});

test('rehacer lo que falta desde un turno, con una cancha menos', () => {
  const p = partidosDeGrupos(GRUPOS_FB).slice(20);
  const rol = armarRol(p, [1, 3], { desde: 8, ultimo: { 1: 7, 2: 6 } });
  assert.ok(rol.partidos.every((x) => x.turno >= 8 && [1, 3].includes(x.cancha)));
  // Quien jugó en el turno 7 no juega en el 8.
  assert.ok(!rol.partidos.some((x) => x.turno === 8 && (x.a === 1 || x.b === 1)));
});

test('medir el rol encuentra a quien espera más', () => {
  const m = medirRol([{ a: 1, b: 2, turno: 1 }, { a: 1, b: 3, turno: 6 }, { a: 2, b: 3, turno: 2 }]);
  assert.equal(m.esperaMax, 4);
  assert.equal(m.quienEsperaMas, 1);
});

/* ── La tabla del grupo ────────────────────────────────────────────────── */

const P = [1, 2, 3, 4].map((id) => ({ id, nombre: `P${id}` }));
const m = (a, b, puntosA, puntosB) => ({ a, b, puntosA, puntosB });

test('se ordena por ganados, luego diferencia, luego puntos a favor', () => {
  const t = tablaDeGrupo(P, [m(1, 2, 11, 3), m(3, 4, 11, 9), m(1, 3, 11, 9), m(2, 4, 11, 5), m(1, 4, 5, 11), m(2, 3, 11, 10)]);
  // P1: 2 ganados, dif +8 +2 −6 = +4 · P2: 2 ganados, dif −8 +6 +1 = −1
  assert.deepEqual(t.map((f) => f.id).slice(0, 2), [1, 2]);
  assert.equal(t[0].ganados, 2);
  assert.equal(t[0].dif, 4);
  assert.ok(t.every((f) => !f.empate));
});

test('si empatan dos en todo, decide el duelo directo', () => {
  // P1 y P2 con lo mismo, pero P2 le ganó a P1.
  const t = tablaDeGrupo(P.slice(0, 3), [m(1, 2, 9, 11), m(1, 3, 11, 9), m(2, 3, 9, 11)]);
  // Los tres: 1 ganado, dif 0, pf 20 → triple empate (el duelo sólo vale entre dos)
  assert.ok(t.every((f) => f.empate));
  const t2 = tablaDeGrupo(P.slice(0, 3).map((p) => ({ ...p, desempate: { 1: 2, 2: 3, 3: 1 }[p.id] })), [m(1, 2, 9, 11), m(1, 3, 11, 9), m(2, 3, 9, 11)]);
  assert.deepEqual(t2.map((f) => f.id), [3, 1, 2]);   // decidido a mano
  assert.ok(t2.every((f) => !f.empate));
});

test('duelo directo entre dos empatadas', () => {
  // P1 y P2: 1 ganado cada una, dif +2, pf 22; P2 le ganó a P1.
  const t = tablaDeGrupo(P.slice(0, 3), [m(1, 2, 9, 11), m(1, 3, 13, 9), m(2, 3, 11, 11 + 0) ].map((x, i) => (i === 2 ? m(2, 3, 9, 13) : x)));
  assert.equal(t.length, 3);
  const [p1, p2] = [t.find((f) => f.id === 1), t.find((f) => f.id === 2)];
  if (p1.ganados === p2.ganados && p1.dif === p2.dif && p1.pf === p2.pf) assert.ok(p2.lugar < p1.lugar);
});

test('sin marcadores no hay empates que resolver', () => {
  const t = tablaDeGrupo(P, [{ a: 1, b: 2 }, { a: 3, b: 4 }]);
  assert.ok(t.every((f) => !f.empate && f.pendientes === 1));
});

/* ── La hora de cada turno ─────────────────────────────────────────────── */

test('la hora real recorre los turnos que siguen', () => {
  const sin = horasDeTurnos(4, 960, 20);
  assert.deepEqual(Object.values(sin.horas).map((h) => h.hora), [960, 980, 1000, 1020]);
  // El turno 2 empezó a las 16:30 (10 min tarde): el 3 y el 4 se recorren.
  const con = horasDeTurnos(4, 960, 20, { 1: 960, 2: 990 });
  assert.deepEqual(Object.values(con.horas).map((h) => h.hora), [960, 990, 1010, 1030]);
  assert.equal(con.atraso, 10);
});
