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
