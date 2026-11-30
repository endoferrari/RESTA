/**
 * PRUEBAS · REVISIÓN 2.1.6 · CANCHAS Y RESERVAS
 * ─────────────────────────────────────────────────────────────────────────────
 * Antes de entrar a producción se revisaron las canchas buscando dónde el bar
 * cobraba mal, se encimaban reservas o el servidor creía lo que no debía.
 * Cada prueba es una falla que se comprobó (fallaba antes del arreglo) y que
 * no debe volver.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-rev216-canchas-'));
process.env.RESTA_DATOS = CARPETA;

let abrirBase, cerrarBase, base, C, N, cuentas, cobro, usuarios, Fastify, registrarRutasCanchas;
let CAJA;
const h = (hh, mm = 0) => hh * 60 + mm;
// Enero de 2027, en hora de la laptop. El 7 es jueves.
const a = (dia, hh, mm = 0) => new Date(2027, 0, dia, hh, mm).getTime();
const F = (dia) => `2027-01-${String(dia).padStart(2, '0')}`;
const JUEVES = 3;

before(async () => {
  ({ abrirBase, cerrarBase, base } = await import('../datos/conexion.js'));
  C = await import('../datos/repos/canchas.js');
  N = await import('../nucleo/canchas.js');
  cuentas = await import('../datos/repos/cuentas.js');
  cobro = await import('../datos/repos/cobro.js');
  usuarios = await import('../datos/repos/usuarios.js');
  ({ default: Fastify } = await import('fastify'));
  ({ registrarRutasCanchas } = await import('../servidor/rutas/canchas.js'));
  abrirBase({ silencioso: true });
  CAJA = usuarios.crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });
});

after(() => { cerrarBase(); rmSync(CARPETA, { recursive: true, force: true }); });

/** Un servidor con sólo las rutas de canchas, para probar lo que manda la tablet. */
async function servidorDeCanchas() {
  const app = Fastify();
  app.setErrorHandler((e, _p, r) => r.code(e.statusCode && e.statusCode < 500 ? e.statusCode : 500).send({ ok: false, error: e.message }));
  registrarRutasCanchas(app);
  await app.ready();
  return { app, pase: usuarios.abrirSesion(CAJA.id) };
}

/* ── Fuera del horario (hallazgo del coordinador, 30-nov-2026) ─────────── */

test('«Jugar ahora» a las 0:10 con cierre a las 24:00 avisa que está cerrado y dice dónde se cambia', () => {
  // Configuración de fábrica: abren 8:00, cierran 24:00. Lunes 30-nov, 0:10.
  const madrugada = new Date(2026, 10, 30, 0, 10).getTime();
  assert.throws(
    () => C.jugarAhora({ cancha: 1, nombre: 'Familia Ruiz', duracion: 60, palas: 4, usuario: CAJA, ahora: madrugada }),
    (e) => /cerradas/.test(e.message) && /Precios y reglas/.test(e.message) && /Cierran/.test(e.message),
  );
  // Y no quedó inventado un juego de 8:00 a 9:00 con el reloj corriendo.
  assert.equal(C.reservasDelDia('2026-11-30', madrugada).length, 0);
});

test('una reserva de hoy tampoco se empieza con las canchas cerradas, y «＋30» dice dónde cambiar el cierre', () => {
  const r = C.crearReserva({ fecha: '2026-11-30', cancha: 2, inicio: h(8), fin: h(9), nombre: 'Tempranero', usuario: CAJA, ahora: new Date(2026, 10, 29, 20, 0).getTime() });
  assert.throws(() => C.empezar({ id: r.id, usuario: CAJA, ahora: new Date(2026, 10, 30, 0, 10).getTime() }), /cerradas/);
  assert.equal(C.buscarReserva(r.id).estado, 'reservada');

  const tarde = C.crearReserva({ fecha: '2026-11-30', cancha: 3, inicio: h(23), fin: h(24), nombre: 'Noctámbulos', usuario: CAJA, ahora: new Date(2026, 10, 30, 12, 0).getTime() });
  assert.throws(() => C.alargar({ id: tarde.id, minutos: 30, usuario: CAJA, ahora: new Date(2026, 10, 30, 12, 0).getTime() }), /cierran a las 24:00[\s\S]*Precios y reglas/);
});

/* ── Reservas que se enciman ───────────────────────────────────────────── */

test('empezar antes de su hora no puede ser encima de quien tiene la cancha apartada', () => {
  C.crearReserva({ fecha: F(5), cancha: 1, inicio: h(18), fin: h(19), nombre: 'La de las 6', usuario: CAJA, ahora: a(5, 10) });
  const ana = C.crearReserva({ fecha: F(5), cancha: 1, inicio: h(19), fin: h(20), nombre: 'Ana', usuario: CAJA, ahora: a(5, 10) });
  assert.throws(() => C.empezar({ id: ana.id, usuario: CAJA, ahora: a(5, 18, 5) }), /Todavía no es su hora[\s\S]*La de las 6/);
  assert.equal(C.buscarReserva(ana.id).estado, 'reservada');

  // Con la cancha libre, empezar un rato antes sí se puede.
  const beto = C.crearReserva({ fecha: F(5), cancha: 2, inicio: h(19), fin: h(20), nombre: 'Beto', usuario: CAJA, ahora: a(5, 10) });
  assert.equal(C.empezar({ id: beto.id, usuario: CAJA, ahora: a(5, 18, 40) }).estado, 'jugando');
  C.terminar({ id: beto.id, usuario: CAJA, ahora: a(5, 20) });
});

test('una hora de salida que no es número no aparta encima de otra', () => {
  C.crearReserva({ fecha: F(6), cancha: 1, inicio: h(18), fin: h(19), nombre: 'Primero', usuario: CAJA, ahora: a(6, 10) });
  assert.throws(() => C.crearReserva({ fecha: F(6), cancha: 1, inicio: h(18), fin: 'abc', nombre: 'Encima', usuario: CAJA, ahora: a(6, 10) }), /salida/);
  assert.throws(() => C.jugarAhora({ cancha: 1, nombre: 'Encima', duracion: 'abc', usuario: CAJA, ahora: a(6, 17, 50) }), /salida/);
  assert.deepEqual(C.reservasDelDia(F(6), a(6, 10)).map((r) => r.nombre), ['Primero']);
});

test('«＋30» con minutos negativos no deja la salida antes de la entrada', () => {
  const r = C.crearReserva({ fecha: F(8), cancha: 1, inicio: h(18), fin: h(19), nombre: 'Acortado', usuario: CAJA, ahora: a(8, 10) });
  assert.throws(() => C.alargar({ id: r.id, minutos: -90, usuario: CAJA, ahora: a(8, 10) }), /Sólo se puede alargar/);
  assert.equal(C.buscarReserva(r.id).fin, h(19));
});

test('una fecha que no existe no se aparta', () => {
  assert.throws(() => C.crearReserva({ fecha: '2027-02-30', cancha: 1, inicio: h(18), fin: h(19), nombre: 'Fantasma', usuario: CAJA, ahora: a(8, 10) }), /fecha no es válida/);
});

/* ── Lo que manda la tablet ────────────────────────────────────────────── */

test('la hora la pone el servidor: un «terminaron» con la hora de la tablet no le borra los minutos jugados', async () => {
  // Abierto todo el día, para que la prueba no dependa de a qué hora se corra.
  const fabrica = C.leerConfig();
  C.guardarConfig({ config: { ...fabrica, abre: 0, cierra: 24 * 60 }, usuario: CAJA });
  const { app, pase } = await servidorDeCanchas();
  try {
    const r = C.jugarAhora({ cancha: 3, nombre: 'Reloj de la tablet', duracion: 60, usuario: CAJA });
    const res = await app.inject({
      method: 'POST', url: `/api/canchas/${r.id}/terminar`, headers: { 'x-pase': pase },
      payload: { ahora: r.empezoMs - 5 * 3600_000 },
    });
    assert.equal(res.statusCode, 200);
    const t = res.json().reserva;
    assert.ok(t.terminoMs >= t.empezoMs, 'terminó después de empezar, no 5 horas antes');
    assert.ok(Math.abs(t.terminoMs - Date.now()) < 60_000, 'con la hora de la laptop');
  } finally {
    await app.close();
    C.guardarConfig({ config: fabrica, usuario: CAJA });
  }
});

test('con la fecha vacía la reserva se rechaza, no se aparta en silencio para hoy', async () => {
  const { app, pase } = await servidorDeCanchas();
  try {
    const res = await app.inject({
      method: 'POST', url: '/api/canchas', headers: { 'x-pase': pase },
      payload: { fecha: '', cancha: 1, inicio: h(18), fin: h(19), nombre: 'Sin fecha' },
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.json().error, /fecha/);
    assert.equal(base().prepare("SELECT COUNT(*) AS n FROM reservas_cancha WHERE nombre = 'Sin fecha'").get().n, 0);
  } finally {
    await app.close();
  }
});

/* ── El cobro ──────────────────────────────────────────────────────────── */

test('mixto: quien empezó antes y se pasó paga cada fracción a la tarifa de cuando de verdad la jugó', () => {
  // Reservó de 18:00 a 19:00, la tarde empieza a las 18:00, y empezó a las
  // 17:30: jugó 17:30 (mañana) y 18:30 (tarde). Antes se cobraban «18:00 y
  // 19:00», dos horas de tarde, una de ellas inexistente.
  const cfg = N.normalizarConfig({ cambioTarde: h(18) });
  const k = N.cobroDeCancha(cfg, { dia: JUEVES, inicio: h(18), fin: h(19), jugados: 90, empezo: h(17, 30) });
  assert.equal(k.unidades, 2);
  assert.equal(k.total, 20000 + 28000);
  assert.deepEqual([k.desglose.manana.cant, k.desglose.tarde.cant], [1, 1]);
  // Sin pasarse, se cobra lo reservado tal cual: su hora de tarde.
  const justo = N.cobroDeCancha(cfg, { dia: JUEVES, inicio: h(18), fin: h(19), jugados: 60, empezo: h(17, 30) });
  assert.equal(justo.total, 28000);
});

test('una cortesía después de un abono no deja la cuenta trabada sin poderse cerrar', () => {
  const r = C.jugarAhora({ cancha: 3, nombre: 'Abonaron', duracion: 60, usuario: CAJA, ahora: a(7, 12) });
  const t = C.terminar({ id: r.id, usuario: CAJA, ahora: a(7, 13) });
  const prod = base().prepare('SELECT id FROM productos WHERE activo = 1 AND precio > 0 LIMIT 1').get();
  cuentas.anotarLinea({ cuentaId: t.cuentaId, productoId: prod.id, usuario: CAJA });
  const bar = cuentas.buscarCuenta(t.cuentaId).totales.total - t.cobro.total;
  // Pagan lo del bar como abono (por cantidad, sin escoger renglones).
  cobro.registrarCobro({ cuentaId: t.cuentaId, metodo: 'efectivo', monto: bar, recibido: bar, usuario: CAJA });

  // Antes: la cortesía entraba, la cuenta quedaba en $0 por cobrar y abierta;
  // «Cobrar» decía que no había nada y «Cerrar de cortesía» que todavía debía.
  assert.throws(() => C.ponerPromo({ id: r.id, nombre: 'Casa', pct: 100, motivo: 'dueño', usuario: CAJA, ahora: a(7, 13) }), /abonados/);
  assert.equal(C.buscarReserva(r.id).promo, null, 'la cortesía no quedó a medias');

  // Lo que dice el mensaje funciona: se anula el abono, se regala y se cobra lo del bar.
  cobro.anularUltimoPago({ cuentaId: t.cuentaId, motivo: 'para la cortesía', usuario: CAJA });
  C.ponerPromo({ id: r.id, nombre: 'Casa', pct: 100, motivo: 'dueño', usuario: CAJA, ahora: a(7, 13) });
  const hecho = cobro.registrarCobro({ cuentaId: t.cuentaId, metodo: 'efectivo', usuario: CAJA });
  assert.ok(hecho.ticket, 'la cuenta se cerró');
  assert.equal(hecho.ticket.totales.total, bar);
});

/* ── El mensaje de WhatsApp ────────────────────────────────────────────── */

test('la confirmación de una reserva de madrugada dice el día de verdad', () => {
  // La 1:00 de la noche del sábado 12 es el DOMINGO 13 en el calendario. Decía
  // «sábado 12 de diciembre, de 1:00 a 2:00»: el cliente llegaba un día antes.
  const t = N.textoConfirmacion({ negocio: 'ONCE', cancha: 'Cancha 1', fecha: '2026-12-12', inicio: 25 * 60, fin: 26 * 60, nombre: 'Leo' });
  assert.match(t, /domingo 13 de diciembre, de madrugada \(la noche del sábado 12\)/);
  assert.match(t, /de 1:00 a 2:00/);
  // A las 23:00 sigue siendo el sábado, como siempre.
  const normal = N.textoConfirmacion({ negocio: 'ONCE', cancha: 'Cancha 1', fecha: '2026-12-12', inicio: 23 * 60, fin: 24 * 60, nombre: 'Leo' });
  assert.match(normal, /📅 sábado 12 de diciembre\n/);
});
