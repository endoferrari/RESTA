/**
 * PRUEBAS · UNA LIGA DE PRINCIPIO A FIN
 * ─────────────────────────────────────────────────────────────────────────────
 * 8 parejas, martes a las 7 de la noche cada semana, todos contra todos y
 * liguilla de los 4 mejores.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-ligas-'));
process.env.RESTA_DATOS = CARPETA;

let cerrarBase, T, C, CAJA, L;
const h = (hh, mm = 0) => hh * 60 + mm;
const PAREJAS = ['Ana y Beto', 'Carla y Dani', 'Eva y Fito', 'Gina y Hugo', 'Iris y Juan', 'Kari y Luis', 'Mara y Nico', 'Olga y Paco'].join('\n');

before(async () => {
  const con = await import('../datos/conexion.js');
  cerrarBase = con.cerrarBase;
  T = await import('../datos/repos/torneos.js');
  C = await import('../datos/repos/canchas.js');
  const { crearUsuario } = await import('../datos/repos/usuarios.js');
  con.abrirBase({ silencioso: true });
  CAJA = crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });
});

after(() => { cerrarBase(); rmSync(CARPETA, { recursive: true, force: true }); });

test('crear la liga y armar su calendario: 7 jornadas, una cada martes', () => {
  L = T.crearTorneo({ nombre: 'Liga de los martes', tipo: 'liga', fecha1: '2027-01-05', inicio1: h(19), minutos1: 30,
    canchas: [1, 2], maxParejas: 8, cuota: 50000, ligaCada: 7, ligaVueltas: 1, ligaLiguilla: 4, usuario: CAJA });
  T.agregarParejas({ id: L.id, texto: PAREJAS, usuario: CAJA });
  T.armarGrupos({ id: L.id, modo: 'nivel', usuario: CAJA });
  const x = T.generarRol({ id: L.id, usuario: CAJA });
  assert.equal(x.grupos.length, 1);                        // una sola división
  assert.equal(x.rol.jornadas, 7);
  assert.equal(x.rol.porJornada, 2);                       // 4 partidos en 2 canchas
  assert.equal(x.rol.partidos.length, 28);
  // Cada jornada, en su martes y a las 7.
  const j3 = x.rol.lista.find((k) => k.jornada === 3);
  assert.equal(j3.fecha, '2027-01-19');
  assert.equal(j3.hora, h(19));
  // Las canchas apartadas cada martes, y la liguilla una semana después de la última.
  assert.equal(C.reservasDelDia('2027-01-19', Date.now()).filter((r) => r.torneoId === L.id).length, 2);
  assert.equal(x.horario.dia2.fecha, '2027-02-23');
  assert.equal(C.reservasDelDia('2027-02-23', Date.now()).filter((r) => r.torneoId === L.id).length, 2);
});

test('en cada jornada cada pareja juega una vez', () => {
  const x = T.buscarTorneo(L.id);
  for (let j = 1; j <= 7; j++) {
    const ids = x.rol.partidos.filter((p) => p.jornada === j).flatMap((p) => [p.a, p.b]);
    assert.equal(ids.length, 8);
    assert.equal(new Set(ids).size, 8);
  }
  assert.match(x.rol.partidos[0].etiqueta, /^Jornada 1$/);
});

test('un partido sólo se mueve dentro de su jornada', () => {
  const x = T.buscarTorneo(L.id);
  const p = x.rol.partidos.find((z) => z.jornada === 1);
  assert.throws(() => T.moverPartido({ id: L.id, partidoId: p.id, turno: 3, cancha: 1, usuario: CAJA }), /dentro de su jornada/);
});

test('jugar la liga: el atraso de un martes no recorre el martes siguiente', () => {
  T.empezarTorneo({ id: L.id, usuario: CAJA, ahora: new Date(2027, 0, 5, 19, 20).getTime() });
  let x = T.buscarTorneo(L.id);
  assert.equal(x.rol.atraso, 20);
  assert.equal(x.rol.lista[1].hora, h(19, 50));            // el 2.º turno del primer martes se recorre
  assert.equal(x.rol.lista[2].hora, h(19));                 // el primero del martes siguiente, no
  for (const p of x.rol.partidos) T.marcadorTorneo({ id: L.id, partidoId: p.id, puntosA: 11, puntosB: (p.id * 3) % 10, usuario: CAJA });
  for (const g of T.buscarTorneo(L.id).rol.tablas) {
    const e = g.filas.filter((f) => f.empate);
    if (e.length) T.desempatar({ id: L.id, orden: e.map((f) => f.id), usuario: CAJA });
  }
  x = T.armarCopas({ id: L.id, usuario: CAJA });
  assert.equal(x.copas.llaves.length, 1);
  assert.equal(x.copas.llaves[0].rondas.map((r) => r.partidos.length).join(), '2,1');   // semis y final
  const tabla = x.rol.tablas[0].filas;
  const enLiguilla = x.copas.llaves[0].rondas[0].partidos.flatMap((p) => [p.a, p.b]);
  assert.deepEqual(enLiguilla.sort(), tabla.slice(0, 4).map((f) => f.id).sort());
});

test('una liga sin liguilla se cierra al terminar las jornadas', () => {
  const s = T.crearTorneo({ nombre: 'Liga corta', tipo: 'liga', fecha1: '2027-03-02', inicio1: h(19), minutos1: 30,
    canchas: [1], maxParejas: 4, ligaLiguilla: 0, usuario: CAJA });
  T.agregarParejas({ id: s.id, texto: 'A1 y A2\nB1 y B2\nC1 y C2\nD1 y D2', usuario: CAJA });
  T.armarGrupos({ id: s.id, usuario: CAJA });
  T.generarRol({ id: s.id, usuario: CAJA });
  T.empezarTorneo({ id: s.id, usuario: CAJA, ahora: new Date(2027, 2, 2, 19).getTime() });
  assert.throws(() => T.armarCopas({ id: s.id, usuario: CAJA }), /no lleva liguilla/);
  assert.throws(() => T.cerrarTorneo({ id: s.id, usuario: CAJA }), /Faltan partidos/);
  let x = T.buscarTorneo(s.id);
  x.rol.partidos.forEach((p, i) => T.marcadorTorneo({ id: s.id, partidoId: p.id, puntosA: 11, puntosB: i, usuario: CAJA }));
  for (const g of T.buscarTorneo(s.id).rol.tablas) {
    const e = g.filas.filter((f) => f.empate);
    if (e.length) T.desempatar({ id: s.id, orden: e.map((f) => f.id), usuario: CAJA });
  }
  x = T.cerrarTorneo({ id: s.id, usuario: CAJA });
  assert.equal(x.estado, 'cerrado');
});
