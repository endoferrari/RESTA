/**
 * PRUEBAS · RANKING E HISTORIAL
 * ─────────────────────────────────────────────────────────────────────────────
 * Los puntos que se presumen y el nivel que se ajusta solo.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { calcularRanking, estrellasDe, nivelDeEstrellas, claveDe, estrellasDePareja, PUNTOS } from '../nucleo/ranking.js';
import { rondasIndividual } from '../nucleo/retas.js';

const p = (fecha, A, B, pa, pb, tipo = 'reta', evento = 1) => ({ fecha, tipo, evento, equipoA: A, equipoB: B, puntosA: pa, puntosB: pb });

test('ganar da 3 puntos y perder 1: nunca se pierden puntos por venir', () => {
  const r = calcularRanking([p('2026-11-01', ['Ana', 'Beto'], ['Carla', 'Dani'], 11, 5)]);
  const ana = r.find((j) => j.nombre === 'Ana'), carla = r.find((j) => j.nombre === 'Carla');
  assert.equal(ana.puntos, PUNTOS.ganado);
  assert.equal(carla.puntos, PUNTOS.perdido);
  assert.ok(ana.nivel > 1000 && carla.nivel < 1000);
  assert.equal(ana.lugar, 1);
});

test('ganarle a alguien mejor sube más el nivel', () => {
  const jugadores = { fuerte: { estrellas: 5 }, debil: { estrellas: 1 } };
  const sorpresa = calcularRanking([p('2026-11-01', ['Débil'], ['Fuerte'], 11, 9)], [], jugadores);
  const normal = calcularRanking([p('2026-11-01', ['Fuerte'], ['Débil'], 11, 9)], [], jugadores);
  const subeDebil = sorpresa.find((j) => j.clave === 'debil').nivel - nivelDeEstrellas(1);
  const subeFuerte = normal.find((j) => j.clave === 'fuerte').nivel - nivelDeEstrellas(5);
  assert.ok(subeDebil > subeFuerte * 3, `${subeDebil} vs ${subeFuerte}`);
});

test('las estrellas: 1000 son 3, cada 100 una más o una menos', () => {
  assert.equal(estrellasDe(1000), 3);
  assert.equal(estrellasDe(1140), 4);
  assert.equal(estrellasDe(1300), 5);
  assert.equal(estrellasDe(700), 1);
  assert.equal(nivelDeEstrellas(4), 1100);
});

test('«Carlos» y «carlos luna» se pueden unir en una sola persona', () => {
  const uniones = { carlos: 'carlos luna' };
  assert.equal(claveDe('Carlos', uniones), 'carlos luna');
  const r = calcularRanking([
    p('2026-11-01', ['Carlos'], ['Beto'], 11, 3),
    p('2026-11-08', ['Carlos Luna'], ['Beto'], 11, 4),
  ], [], {}, uniones);
  assert.equal(r.find((j) => j.clave === 'carlos luna').partidos, 2);
  assert.ok(!r.some((j) => j.clave === 'carlos'));
});

test('los premios de copa y la asistencia suman, y el historial va del más nuevo al más viejo', () => {
  const r = calcularRanking(
    [p('2026-11-01', ['Ana'], ['Beto'], 11, 3), p('2026-11-15', ['Ana'], ['Beto'], 4, 11)],
    [{ fecha: '2026-11-16', nombre: 'Ana', puntos: 30, motivo: 'Campeona Copa Oro', trofeo: true, tipo: 'torneo' }],
  );
  const ana = r.find((j) => j.nombre === 'Ana');
  assert.equal(ana.puntos, 3 + 1 + 30);
  assert.equal(ana.trofeos.length, 1);
  assert.equal(ana.historial[0].fecha, '2026-11-16');
  assert.equal(ana.racha, -1);
  assert.equal(ana.mejorRacha, 1);
});

test('sin marcador o empatado no cuenta', () => {
  const r = calcularRanking([p('2026-11-01', ['Ana'], ['Beto'], null, null), p('2026-11-01', ['Ana'], ['Beto'], 9, 9)]);
  assert.equal(r.length, 0);
});

test('el nivel de una pareja es el promedio de los dos', () => {
  const r = calcularRanking([], [], { ana: { estrellas: 5 }, beto: { estrellas: 3 } });
  const porClave = new Map(r.map((j) => [j.clave, j]));
  assert.equal(estrellasDePareja(['Ana', 'Beto'], porClave), 4);
  assert.equal(estrellasDePareja(['Nadie', 'Otro'], porClave), 3);
});

test('en la reta, con niveles las parejas que rotan quedan más parejas', () => {
  const nombres = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const niveles = { A: 1400, B: 1300, C: 1000, D: 1000, E: 1000, F: 1000, G: 700, H: 600 };
  const dif = (rondas) => rondas.flatMap((r) => r.partidos).reduce((s, pt) =>
    s + Math.abs(pt.equipo1.reduce((x, n) => x + niveles[n], 0) - pt.equipo2.reduce((x, n) => x + niveles[n], 0)), 0);
  const sin = rondasIndividual(nombres, 2, 4);
  const con = rondasIndividual(nombres, 2, 4, niveles);
  assert.ok(dif(con) <= dif(sin), `${dif(con)} vs ${dif(sin)}`);
});
