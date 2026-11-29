/**
 * PRUEBAS · LAS CUENTAS DE LAS CANCHAS
 * ─────────────────────────────────────────────────────────────────────────────
 * Lo que se cobra por usar una cancha, sacado a mano con lápiz y papel, y
 * comparado con lo que calcula RESTA. Cálculo puro: sin base y sin servidor.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CONFIG_FABRICA, normalizarConfig, cobroDeCancha, fraccionesJugadas,
  diaDeLaSemana, textoHora, textoDuracion, estadoDelReloj, avisosQueTocan,
  siguienteAviso, choqueCon, seEnciman, palasFuera, pelotasFuera,
  textoConfirmacion, textoTiempoCobrado,
} from '../nucleo/canchas.js';

const JUEVES = 3, SABADO = 5;
const h = (hh, mm = 0) => hh * 60 + mm;
const cfg = (cambios = {}) => normalizarConfig({ ...CONFIG_FABRICA, ...cambios });

/* ── Configuración ─────────────────────────────────────────────────────── */

test('una configuración vacía queda igual a la de fábrica', () => {
  const c = normalizarConfig({});
  assert.equal(c.modo, 'mixto');
  assert.equal(c.unidad, 60);
  assert.equal(c.tarifas[60][JUEVES][1], 28000);
  assert.equal(c.canchas.length, 3);
});

test('una tarifa mal escrita no deja la cancha cobrando $0', () => {
  const t = structuredClone(CONFIG_FABRICA.tarifas);
  t[60][JUEVES][1] = 'abc';
  const c = normalizarConfig({ tarifas: t });
  assert.equal(c.tarifas[60][JUEVES][1], 28000);
});

test('una promoción sin nombre o con 0% no se guarda', () => {
  const c = normalizarConfig({ promos: [{ nombre: '', pct: 20 }, { nombre: 'X', pct: 0 }, { nombre: 'Liga', pct: 20 }] });
  assert.deepEqual(c.promos, [{ nombre: 'Liga', pct: 20 }]);
});

test('no puede haber más palas dañadas que palas', () => {
  assert.equal(normalizarConfig({ palas: 4, palasDanadas: 9 }).palasDanadas, 4);
});

/* ── Fechas y textos ───────────────────────────────────────────────────── */

test('el 3 de diciembre de 2026 es jueves', () => {
  assert.equal(diaDeLaSemana('2026-12-03'), JUEVES);
  assert.equal(diaDeLaSemana('2026-11-30'), 0);   // lunes
  assert.equal(diaDeLaSemana('2026-12-06'), 6);   // domingo
});

test('las horas y duraciones se leen como las diría una persona', () => {
  assert.equal(textoHora(h(18, 30)), '18:30');
  assert.equal(textoHora(h(9, 5)), '9:05');
  assert.equal(textoDuracion(95), '1 h 35 min');
  assert.equal(textoDuracion(120), '2 h');
  assert.equal(textoDuracion(30), '30 min');
});

/* ── Lo jugado ─────────────────────────────────────────────────────────── */

test('con 10 de gracia, pasarse 8 minutos no cobra otra hora', () => {
  assert.equal(fraccionesJugadas(68, 60, 10), 1);
  assert.equal(fraccionesJugadas(71, 60, 10), 2);
});

test('quien pisó la cancha paga al menos una fracción', () => {
  assert.equal(fraccionesJugadas(3, 60, 10), 1);
  assert.equal(fraccionesJugadas(0, 30, 0), 1);
});

/* ── Modo mixto (el de fábrica) ────────────────────────────────────────── */

test('mixto: reservó 1 h y se fue a los 40 minutos, paga su hora', () => {
  const k = cobroDeCancha(cfg(), { dia: JUEVES, inicio: h(18), fin: h(19), jugados: 40 });
  assert.equal(k.unidades, 1);
  assert.equal(k.total, 28000);
  assert.equal(k.porQue, 'lo reservado');
});

test('mixto: reservó 1 h y jugó 1 h 40, paga 2 horas', () => {
  const k = cobroDeCancha(cfg(), { dia: JUEVES, inicio: h(18), fin: h(19), jugados: 100 });
  assert.equal(k.unidades, 2);
  assert.equal(k.total, 56000);
  assert.match(k.porQue, /40 min extra/);
});

test('mixto: reservó 1 h y se pasó 8 minutos, la gracia lo cubre', () => {
  const k = cobroDeCancha(cfg(), { dia: JUEVES, inicio: h(18), fin: h(19), jugados: 68 });
  assert.equal(k.unidades, 1);
});

test('mixto por media hora: reservó 1 h y jugó 1 h 25, paga 3 medias horas', () => {
  const k = cobroDeCancha(cfg({ unidad: 30 }), { dia: JUEVES, inicio: h(18), fin: h(19), jugados: 85 });
  // 85 − 10 de gracia = 75 → 3 medias horas
  assert.equal(k.unidades, 3);
  assert.equal(k.total, 3 * 15000);
  assert.equal(textoTiempoCobrado(k), '1½ h');
});

/* ── Modo sólo lo reservado ────────────────────────────────────────────── */

test('reserva: se cobra lo apartado aunque jueguen de más', () => {
  const k = cobroDeCancha(cfg({ modo: 'reserva' }), { dia: JUEVES, inicio: h(18), fin: h(19, 30), jugados: 150 });
  assert.equal(k.unidades, 2);                  // 1 h 30 en horas completas = 2
  assert.equal(k.porQue, 'lo reservado');
});

/* ── Modo sólo lo jugado ───────────────────────────────────────────────── */

test('jugado: reservó 2 h y jugó 50 min, paga una hora', () => {
  const k = cobroDeCancha(cfg({ modo: 'jugado' }), { dia: JUEVES, inicio: h(18), fin: h(20), jugados: 50, empezo: h(18) });
  assert.equal(k.unidades, 1);
});

test('tiempo libre paga lo jugado aunque el modo sea «sólo lo reservado»', () => {
  const k = cobroDeCancha(cfg({ modo: 'reserva' }), { dia: JUEVES, inicio: h(18), fin: null, jugados: 95, empezo: h(18) });
  assert.equal(k.unidades, 2);
  assert.match(k.porQue, /lo jugado/);
});

/* ── Tarifas por día y por horario ─────────────────────────────────────── */

test('el sábado cuesta lo del sábado', () => {
  const k = cobroDeCancha(cfg(), { dia: SABADO, inicio: h(10), fin: h(11), jugados: 60 });
  assert.equal(k.total, 25000);
});

test('un juego que cruza el cambio de tarifa paga cada hora a su precio', () => {
  // 14:00 a 16:00, la tarde empieza a las 15:00: una de mañana + una de tarde
  const k = cobroDeCancha(cfg(), { dia: JUEVES, inicio: h(14), fin: h(16), jugados: 120 });
  assert.equal(k.total, 20000 + 28000);
  assert.equal(k.desglose.manana.cant, 1);
  assert.equal(k.desglose.tarde.cant, 1);
});

test('se cobra la tarifa del momento en que EMPIEZA cada fracción', () => {
  // 14:30 a 15:30 en medias horas: 14:30 es mañana, 15:00 ya es tarde
  const k = cobroDeCancha(cfg({ unidad: 30 }), { dia: JUEVES, inicio: h(14, 30), fin: h(15, 30), jugados: 60 });
  assert.equal(k.total, 11000 + 15000);
});

/* ── Cortesías y promociones ───────────────────────────────────────────── */

test('una cortesía deja la cancha en $0 pero se ve cuánto valía', () => {
  const k = cobroDeCancha(cfg(), { dia: JUEVES, inicio: h(18), fin: h(19), jugados: 60, promo: { nombre: 'Cortesía', pct: 100 } });
  assert.equal(k.bruto, 28000);
  assert.equal(k.descuento, 28000);
  assert.equal(k.total, 0);
});

test('una promoción del 20% descuenta en centavos exactos', () => {
  const k = cobroDeCancha(cfg(), { dia: JUEVES, inicio: h(18), fin: h(19, 30), jugados: 90, promo: { nombre: 'Liga', pct: 20 } });
  // 2 horas de tarde = 56000; 20% = 11200
  assert.equal(k.descuento, 11200);
  assert.equal(k.total, 44800);
  assert.ok(Number.isInteger(k.total));
});

/* ── El reloj y los avisos ─────────────────────────────────────────────── */

test('dentro de su hora el reloj cuenta hacia atrás', () => {
  const e = estadoDelReloj(cfg(), { fin: h(19), ahora: h(18, 20), jugados: 50 });
  assert.equal(e.tipo, 'normal');
  assert.equal(e.faltan, 40);
});

test('pasada su hora y sin nadie después, sigue contando', () => {
  const e = estadoDelReloj(cfg(), { fin: h(19), ahora: h(19, 25), jugados: 115 });
  assert.equal(e.tipo, 'extra');
  assert.equal(e.extra, 25);
});

test('con «seguir contando» apagado, el reloj se marca detenido', () => {
  const e = estadoDelReloj(cfg({ seguirContando: false }), { fin: h(19), ahora: h(19, 25), jugados: 115 });
  assert.equal(e.tipo, 'detenido');
});

test('avisa al cumplir la primera hora y luego cada media hora', () => {
  assert.deepEqual(avisosQueTocan(cfg(), 59), []);
  assert.deepEqual(avisosQueTocan(cfg(), 60), [60]);
  assert.deepEqual(avisosQueTocan(cfg(), 125), [60, 90, 120]);
  assert.equal(siguienteAviso(cfg(), 125), 150);
  assert.equal(siguienteAviso(cfg(), 10), 60);
});

/* ── Choques ───────────────────────────────────────────────────────────── */

test('dos reservas que sólo se tocan en la orilla no chocan', () => {
  assert.equal(seEnciman({ inicio: h(18), fin: h(19) }, { inicio: h(19), fin: h(20) }), false);
  assert.equal(seEnciman({ inicio: h(18), fin: h(19, 30) }, { inicio: h(19), fin: h(20) }), true);
});

test('no se puede apartar encima de otra, pero sí encima de una que no llegó', () => {
  const otras = [
    { id: 1, cancha: 1, inicio: h(18), fin: h(19), estado: 'reservada', nombre: 'Ana' },
    { id: 2, cancha: 1, inicio: h(20), fin: h(21), estado: 'no_llego', nombre: 'Beto' },
  ];
  assert.equal(choqueCon({ cancha: 1, inicio: h(18, 30), fin: h(19, 30) }, otras).nombre, 'Ana');
  assert.equal(choqueCon({ cancha: 1, inicio: h(20), fin: h(21) }, otras), null);
  assert.equal(choqueCon({ cancha: 2, inicio: h(18), fin: h(19) }, otras), null);
});

/* ── Palas ─────────────────────────────────────────────────────────────── */

test('las palas fuera cuentan prestadas y rentadas menos devueltas', () => {
  const r = { palasPrestadas: 4, palasRentadas: 2, palasDevueltas: 3, pelotasPrestadas: 6, pelotasDevueltas: 6 };
  assert.equal(palasFuera(r), 3);
  assert.equal(pelotasFuera(r), 0);
});

/* ── WhatsApp ──────────────────────────────────────────────────────────── */

test('el mensaje de confirmación trae día, hora y cancha', () => {
  const t = textoConfirmacion({ negocio: 'ONCE', cancha: 'Cancha 2', fecha: '2026-12-05', inicio: h(18), fin: h(19, 30), nombre: 'Paty' });
  assert.match(t, /sábado 5 de diciembre/);
  assert.match(t, /de 18:00 a 19:30/);
  assert.match(t, /Cancha 2/);
});
