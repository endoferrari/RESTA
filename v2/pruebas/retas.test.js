/**
 * PRUEBAS · LAS RETAS
 * ─────────────────────────────────────────────────────────────────────────────
 * Leer el chat como lo pega caja, armar rondas que no repitan a nadie de más
 * y sacar la tabla de posiciones como la sacaría uno con papel.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  leerChat, rondasIndividual, rondasParejas, tablaDePosiciones, rondasQueCaben,
  textoInvitacion, textoLista, plano,
} from '../nucleo/retas.js';

const ANDROID = `6/12/26, 3:05 p. m. - ONCE Social Lounge: 🏓 *RETAS DOMINGO*
Para anotarte escribe «yo»
6/12/26, 3:06 p. m. - Carlos Luna: yo
6/12/26, 3:07 p. m. - Carlos Perdomo: Yo 🙋‍♂️
6/12/26, 3:08 p. m. - Ana: me apunto con Janet
6/12/26, 3:09 p. m. - Chemy: voy
6/12/26, 3:10 p. m. - Gordo: yo +1 Rubén
6/12/26, 3:11 p. m. - Noé: ¿a qué hora es?
6/12/26, 3:12 p. m. - Chemy: voy!!
6/12/26, 3:13 p. m. - ~ Abel Triana: +1
6/12/26, 3:14 p. m. - GCO: apúntame
6/12/26, 3:20 p. m. - GCO: ya no voy, perdón`;

test('lee el chat exportado de Android', () => {
  const r = leerChat(ANDROID, { ignorar: ['ONCE Social Lounge'] });
  const nombres = r.dentro.map((j) => j.nombre);
  assert.deepEqual(nombres, ['Carlos Luna', 'Carlos Perdomo', 'Ana', 'Janet', 'Chemy', 'Gordo', 'Rubén', 'Abel Triana']);
});

test('quien escribe dos veces cuenta una', () => {
  const r = leerChat(ANDROID, { ignorar: ['ONCE Social Lounge'] });
  assert.equal(r.repetidos.length, 1);
  assert.equal(r.repetidos[0].nombre, 'Chemy');
});

test('«ya no voy» saca a quien se había anotado', () => {
  const r = leerChat(ANDROID, { ignorar: ['ONCE Social Lounge'] });
  assert.ok(!r.dentro.some((j) => j.nombre === 'GCO'));
  assert.equal(r.bajas[0].nombre, 'GCO');
});

test('una pregunta no anota a nadie', () => {
  const r = leerChat(ANDROID, { ignorar: ['ONCE Social Lounge'] });
  assert.equal(r.dudas[0].nombre, 'Noé');
});

test('en individual, quien trae pareja suma a otra persona que juega sola', () => {
  const r = leerChat(ANDROID, { ignorar: ['ONCE Social Lounge'] });
  const rub = r.dentro.find((j) => j.nombre === 'Rubén');
  assert.equal(rub.invitadoPor, 'Gordo');
  assert.equal(r.dentro.find((j) => j.nombre === 'Gordo').pareja, null);
});

test('en parejas fijas, la pareja va junta y ocupa dos lugares', () => {
  const r = leerChat(ANDROID, { formato: 'parejas', max: 4, ignorar: ['ONCE Social Lounge'] });
  // Carlos Luna (1) + Carlos Perdomo (1) + Ana y Janet (2) = 4 personas: lleno
  assert.deepEqual(r.dentro.map((j) => j.nombre), ['Carlos Luna', 'Carlos Perdomo', 'Ana']);
  assert.equal(r.dentro[2].pareja, 'Janet');
  assert.equal(r.personas, 4);
  assert.equal(r.espera[0].nombre, 'Chemy');
});

test('lee el formato de iPhone y el de copiar en la computadora', () => {
  const t = `[6/12/26, 3:05:12 p.m.] Paty: yo
[3:06 p.m., 6/12/2026] Lupita: me anoto`;
  assert.deepEqual(leerChat(t).dentro.map((j) => j.nombre), ['Paty', 'Lupita']);
});

test('también entiende la lista numerada vieja, sin los «(con …)»', () => {
  const t = `Retas de domingo 22 de nov.
1. Carlos luna
2. Carlos perdomo
3. Janet (con Ana)
4.
5.`;
  assert.deepEqual(leerChat(t).dentro.map((j) => j.nombre), ['Carlos luna', 'Carlos perdomo', 'Janet']);
});

test('cuando se llena, los demás van a la lista de espera en orden', () => {
  const t = Array.from({ length: 20 }, (_, i) => `6/12/26, 3:${String(i).padStart(2, '0')} p. m. - J${i + 1}: yo`).join('\n');
  const r = leerChat(t, { max: 18 });
  assert.equal(r.dentro.length, 18);
  assert.deepEqual(r.espera.map((j) => j.nombre), ['J19', 'J20']);
});

test('sin acentos ni mayúsculas, «Andrés» y «andres» son el mismo', () => {
  assert.equal(plano(' Andrés '), 'andres');
  const t = `6/12/26, 3:05 p. m. - Andrés: yo\n6/12/26, 3:06 p. m. - andres: yo`;
  assert.equal(leerChat(t).dentro.length, 1);
});

/* ── Rondas ────────────────────────────────────────────────────────────── */

const DIECISEIS = Array.from({ length: 16 }, (_, i) => `J${i + 1}`);

test('en cada ronda nadie juega dos veces y caben las canchas que hay', () => {
  const rondas = rondasIndividual(DIECISEIS, 3, 9);
  assert.equal(rondas.length, 9);
  for (const r of rondas) {
    assert.equal(r.partidos.length, 3);
    const enCancha = r.partidos.flatMap((p) => [...p.equipo1, ...p.equipo2]);
    assert.equal(new Set(enCancha).size, 12);
    assert.equal(r.descansan.length, 4);
  }
});

test('los partidos se reparten parejo: nadie juega dos más que otro', () => {
  const rondas = rondasIndividual(DIECISEIS, 3, 8);
  const cuenta = {};
  rondas.forEach((r) => r.partidos.forEach((p) => [...p.equipo1, ...p.equipo2].forEach((n) => { cuenta[n] = (cuenta[n] ?? 0) + 1; })));
  const v = Object.values(cuenta);
  assert.ok(Math.max(...v) - Math.min(...v) <= 1, `reparto: ${v.join(',')}`);
});

test('nadie descansa dos rondas seguidas si sobran lugares', () => {
  const rondas = rondasIndividual(DIECISEIS, 3, 8);
  for (let i = 1; i < rondas.length; i++) {
    const seguidas = rondas[i].descansan.filter((n) => rondas[i - 1].descansan.includes(n));
    assert.deepEqual(seguidas, [], `ronda ${i + 1}`);
  }
});

test('con 12 jugadores y 3 canchas, nadie repite pareja en 5 rondas', () => {
  const doce = DIECISEIS.slice(0, 12);
  const rondas = rondasIndividual(doce, 3, 5);
  const vistas = new Set();
  for (const r of rondas) for (const p of r.partidos) for (const e of [p.equipo1, p.equipo2]) {
    const k = [...e].sort().join('+');
    assert.ok(!vistas.has(k), `se repitió ${k}`);
    vistas.add(k);
  }
});

test('con menos de 4 presentes: sin singles no se arma nada; con singles juegan 1 contra 1', () => {
  assert.deepEqual(rondasIndividual(['A', 'B', 'C'], 3, 5, null, [], { singles: false }), []);
  // Rosendo, 30-nov-2026: que juegue el que se pueda. Con 3, dos juegan 1 contra 1 y uno descansa (rotando).
  const r = rondasIndividual(['A', 'B', 'C'], 3, 3);
  assert.equal(r.length, 3);
  assert.ok(r.every((x) => x.partidos.length === 1 && x.partidos[0].equipo1.length === 1 && x.descansan.length === 1));
  assert.equal(new Set(r.map((x) => x.descansan[0])).size, 3, 'descansa cada vez uno distinto');
});

test('parejas fijas: cada pareja juega una vez contra cada otra', () => {
  const parejas = [['A', 'B'], ['C', 'D'], ['E', 'F'], ['G', 'H'], ['I', 'J']];
  const rondas = rondasParejas(parejas, 2);
  const vistos = new Set();
  for (const r of rondas) {
    assert.ok(r.partidos.length <= 2);
    for (const p of r.partidos) {
      const k = [p.equipo1.join(''), p.equipo2.join('')].sort().join('-');
      assert.ok(!vistos.has(k));
      vistos.add(k);
    }
  }
  assert.equal(vistos.size, 10);       // 5 parejas → 10 partidos
});

test('cuántas rondas caben en 3 horas de 15 minutos', () => {
  assert.equal(rondasQueCaben({ inicio: 840, fin: 1020, partido: 'tiempo', minutos: 15 }), 10);
});

/* ── Tabla ─────────────────────────────────────────────────────────────── */

test('la tabla ordena por ganados y luego por diferencia', () => {
  const t = tablaDePosiciones([
    { equipo1: ['A', 'B'], equipo2: ['C', 'D'], puntos1: 11, puntos2: 5 },
    { equipo1: ['A', 'C'], equipo2: ['B', 'D'], puntos1: 11, puntos2: 9 },
    { equipo1: ['A', 'D'], equipo2: ['B', 'C'], puntos1: null, puntos2: null },
  ]);
  assert.equal(t[0].nombre, 'A');
  assert.equal(t[0].ganados, 2);
  assert.equal(t[0].diferencia, 8);
  assert.equal(t.find((x) => x.nombre === 'D').ganados, 0);
  // B y C ganaron 1 cada uno: B con +4, C con −4
  assert.ok(t.findIndex((x) => x.nombre === 'B') < t.findIndex((x) => x.nombre === 'C'));
});

/* ── Mensajes ──────────────────────────────────────────────────────────── */

const RETA = { titulo: 'Retas domingo', inicio: 840, fin: 1020, canchas: [1, 2, 3], max: 18,
  formato: 'individual', partido: 'tiempo', minutos: 15, puntos: 11, cobro: 'fijo', precio: 15000, bebida: true };
const f = (c) => `$${(c / 100).toFixed(2)}`;

test('la invitación dice cómo anotarse y que se paga al llegar', () => {
  const t = textoInvitacion(RETA, { negocio: 'ONCE', fechaTexto: 'domingo 6 de diciembre', formatear: f });
  assert.match(t, /14:00 a 17:00/);
  assert.match(t, /\$150\.00 por persona/);
  assert.match(t, /escribe «yo»/);
  assert.match(t, /Se paga al llegar/);
});

test('la lista dice cuántos lugares quedan', () => {
  const t = textoLista(RETA, [{ nombre: 'Ana', estado: 'dentro' }, { nombre: 'Beto', estado: 'espera' }],
    { fechaTexto: 'dom 6', formatear: f, horaTexto: '4:00 p.m.' });
  assert.match(t, /1\/18/);
  assert.match(t, /Quedan \*17\* lugares/);
  assert.match(t, /Lista de espera\*\n1\. Beto/);
});

test('lo que RESTA publica se puede volver a pegar sin duplicar a nadie', () => {
  const lista = textoLista(RETA, [{ nombre: 'Ana', estado: 'dentro' }, { nombre: 'Rubén', invitadoPor: 'Gordo', estado: 'dentro' }],
    { fechaTexto: 'dom 6', formatear: f, horaTexto: '4:00 p.m.' });
  const r = leerChat(lista);
  assert.deepEqual(r.dentro.map((j) => j.nombre), ['Ana', 'Rubén']);
});
