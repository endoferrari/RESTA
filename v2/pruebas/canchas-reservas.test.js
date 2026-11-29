/**
 * PRUEBAS · UNA NOCHE DE CANCHAS, DE PRINCIPIO A FIN
 * ─────────────────────────────────────────────────────────────────────────────
 * Con la base de datos de verdad y el reloj movido a mano: reservar, empezar,
 * pasarse de su hora, cambiar de cancha, devolver palas y cobrar junto con
 * lo que pidieron del bar.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-canchas-'));
process.env.RESTA_DATOS = CARPETA;

let abrirBase, cerrarBase;
let C, cuentas, cobro, productos;
let CAJA;

// El jueves 3 de diciembre de 2026, en hora de la laptop
const FECHA = '2026-12-03';
const a = (hh, mm = 0) => new Date(2026, 11, 3, hh, mm).getTime();
const h = (hh, mm = 0) => hh * 60 + mm;

before(async () => {
  ({ abrirBase, cerrarBase } = await import('../datos/conexion.js'));
  C = await import('../datos/repos/canchas.js');
  cuentas = await import('../datos/repos/cuentas.js');
  cobro = await import('../datos/repos/cobro.js');
  productos = await import('../datos/repos/productos.js');
  const { crearUsuario } = await import('../datos/repos/usuarios.js');
  abrirBase({ silencioso: true });
  CAJA = crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });
});

after(() => {
  cerrarBase();
  rmSync(CARPETA, { recursive: true, force: true });
});

test('la configuración de fábrica trae 3 canchas y modo mixto', () => {
  const cfg = C.leerConfig();
  assert.equal(cfg.canchas.length, 3);
  assert.equal(cfg.modo, 'mixto');
  assert.equal(C.canchasActivas(), true);
});

test('no se puede apartar encima de otra reserva', () => {
  C.crearReserva({ fecha: FECHA, cancha: 1, inicio: h(20), fin: h(21), nombre: 'Marco', usuario: CAJA, ahora: a(12) });
  assert.throws(
    () => C.crearReserva({ fecha: FECHA, cancha: 1, inicio: h(20, 30), fin: h(21, 30), nombre: 'Otro', usuario: CAJA, ahora: a(12) }),
    /choca con Marco/,
  );
});

test('fuera del horario no se reserva', () => {
  assert.throws(
    () => C.crearReserva({ fecha: FECHA, cancha: 2, inicio: h(6), fin: h(7), nombre: 'Madrugador', usuario: CAJA, ahora: a(12) }),
    /abren de 8:00/,
  );
});

test('empezar abre la cuenta con la renta y las palas anotadas', () => {
  const r0 = C.crearReserva({ fecha: FECHA, cancha: 2, inicio: h(17, 30), fin: h(19), nombre: 'Familia Ruiz', telefono: '443 123 4567', usuario: CAJA, ahora: a(12) });
  const r = C.empezar({ id: r0.id, palas: 4, pelotas: 6, usuario: CAJA, ahora: a(17, 30) });

  assert.equal(r.estado, 'jugando');
  assert.equal(r.palasFuera, 4);
  assert.equal(r.pelotasFuera, 6);
  assert.equal(r.reloj.tipo, 'normal');

  const cuenta = cuentas.buscarCuenta(r.cuentaId);
  assert.equal(cuenta.nombre, 'Cancha 2 · Familia Ruiz');
  const renta = cuenta.items.find((i) => i.familia === 'canchas');
  // 1½ h reservadas en horas completas = 2 horas de tarde del jueves
  assert.equal(renta.precio, 2 * 28000);
  assert.equal(renta.porComandar, 0, 'la renta nunca va a la comanda de barra');
});

test('el reloj sigue contando y la renta sube cuando se pasan de la gracia', () => {
  const r = C.reservasDelDia(FECHA, a(19, 45)).find((x) => x.nombre === 'Familia Ruiz');
  assert.equal(r.reloj.tipo, 'extra');
  assert.equal(r.reloj.extra, 45);

  // 2 h 15 jugadas, reservaron 1½: pasaron la gracia, se cobra lo jugado (3 h)
  const { cambiaron, avisos } = C.revisarRelojes(a(19, 45));
  assert.ok(cambiaron.includes(r.cuentaId));
  assert.ok(avisos.some((x) => x.reservaId === r.id && x.minutos === 120));

  const renta = cuentas.buscarCuenta(r.cuentaId).items.find((i) => i.familia === 'canchas');
  assert.equal(renta.precio, 3 * 28000);
  assert.match(renta.nombre, /3 h/);
});

test('el mismo aviso no sale dos veces', () => {
  const { avisos } = C.revisarRelojes(a(19, 46));
  assert.equal(avisos.length, 0);
});

test('se pasan a otra cancha y el reloj NO se reinicia', () => {
  const r0 = C.reservasDelDia(FECHA, a(19, 50)).find((x) => x.nombre === 'Familia Ruiz');
  const r = C.mover({ id: r0.id, cancha: 3, usuario: CAJA, ahora: a(19, 50) });
  assert.equal(r.cancha, 3);
  assert.equal(r.tramos.length, 1);
  assert.equal(r.tramos[0].cancha, 2);
  assert.equal(r.jugados, 140);
  assert.equal(cuentas.buscarCuenta(r.cuentaId).nombre, 'Cancha 3 · Familia Ruiz');
});

test('no se puede mover a una cancha fuera de servicio', () => {
  const cfg = C.leerConfig();
  cfg.canchas[0].activa = false;
  C.guardarConfig({ config: cfg, usuario: CAJA });
  const r0 = C.reservasDelDia(FECHA, a(19, 51)).find((x) => x.nombre === 'Familia Ruiz');
  assert.throws(() => C.mover({ id: r0.id, cancha: 1, usuario: CAJA, ahora: a(19, 51) }), /fuera de servicio/);
  cfg.canchas[0].activa = true;
  C.guardarConfig({ config: cfg, usuario: CAJA });
});

test('la renta de la cancha no se puede quitar desde Mesas', () => {
  const r = C.reservasDelDia(FECHA, a(19, 52)).find((x) => x.nombre === 'Familia Ruiz');
  assert.throws(
    () => cuentas.quitarLinea({ cuentaId: r.cuentaId, lineaId: r.lineaId, usuario: CAJA }),
    /desde Canchas/,
  );
});

test('no se cobra mientras siguen jugando', () => {
  const r = C.reservasDelDia(FECHA, a(19, 53)).find((x) => x.nombre === 'Familia Ruiz');
  assert.throws(() => C.antesDeCobrar(r.cuentaId, a(19, 53)), /Terminaron de jugar/);
});

test('terminan, se quedan a consumir, y la renta ya no cambia', () => {
  const r0 = C.reservasDelDia(FECHA, a(20)).find((x) => x.nombre === 'Familia Ruiz');
  const r = C.terminar({ id: r0.id, usuario: CAJA, ahora: a(20) });
  assert.equal(r.estado, 'terminada');
  assert.equal(r.jugados, 150);

  // Una hora después siguen tomando: la renta sigue igual
  const cerveza = productos.listarProductos({ familia: 'Bebidas' })[0];
  cuentas.anotarLinea({ cuentaId: r.cuentaId, productoId: cerveza.id, cant: 2, usuario: CAJA });
  C.antesDeCobrar(r.cuentaId, a(21));
  const renta = cuentas.buscarCuenta(r.cuentaId).items.find((i) => i.familia === 'canchas');
  assert.equal(renta.precio, 3 * 28000);
});

test('devolver palas descuenta lo que tienen fuera, y no de más', () => {
  const r0 = C.reservasDelDia(FECHA, a(21)).find((x) => x.nombre === 'Familia Ruiz');
  const r = C.devolver({ id: r0.id, palas: 99, pelotas: 5, usuario: CAJA, ahora: a(21) });
  assert.equal(r.palasFuera, 0);
  assert.equal(r.pelotasFuera, 1);
});

test('una cortesía del 100% deja la renta en cero con su motivo', () => {
  const r0 = C.reservasDelDia(FECHA, a(21)).find((x) => x.nombre === 'Familia Ruiz');
  assert.throws(() => C.ponerPromo({ id: r0.id, nombre: 'Cortesía', pct: 100, motivo: '', usuario: CAJA }), /motivo/);
  C.ponerPromo({ id: r0.id, nombre: 'Cortesía', pct: 100, motivo: 'Cumpleaños', usuario: CAJA, ahora: a(21) });
  const cuenta = cuentas.buscarCuenta(r0.cuentaId);
  const renta = cuenta.items.find((i) => i.familia === 'canchas');
  assert.equal(renta.cortesia, true);
  assert.match(renta.cortesiaMotivo, /Cumpleaños/);
  // Lo que queda por cobrar es sólo lo del bar
  const bar = cuenta.items.filter((i) => i.familia !== 'canchas').reduce((s, i) => s + i.precio * i.cant, 0);
  assert.equal(cuenta.totales.total, bar);
});

test('al cobrar, la reserva queda cobrada', () => {
  const r0 = C.reservasDelDia(FECHA, a(21)).find((x) => x.nombre === 'Familia Ruiz');
  C.antesDeCobrar(r0.cuentaId, a(21));
  cobro.registrarCobro({ cuentaId: r0.cuentaId, metodo: 'tarjeta', usuario: CAJA });
  C.despuesDeCobrar(r0.cuentaId);
  assert.equal(C.buscarReserva(r0.id, a(21)).estado, 'cobrada');
});

test('jugar ahora en tiempo libre cobra lo jugado', () => {
  const r = C.jugarAhora({ cancha: 2, nombre: 'Walk-in', duracion: null, palas: 2, usuario: CAJA, ahora: a(21, 0) });
  assert.equal(r.fin, null);
  assert.equal(r.reloj.tipo, 'libre');
  const r2 = C.terminar({ id: r.id, usuario: CAJA, ahora: a(21, 35) });
  // 35 min − 10 de gracia = 25 → 1 hora
  assert.equal(r2.cobro.unidades, 1);
});

test('el cliente frecuente se reconoce por su teléfono, escrito como sea', () => {
  const c = C.clientePorTelefono('(443) 123-4567');
  assert.equal(c.nombre, 'Familia Ruiz');
  assert.equal(c.veces, 1);
});

test('quien no llegó queda anotado y libera la cancha', () => {
  const r0 = C.reservasDelDia(FECHA, a(21)).find((x) => x.nombre === 'Marco');
  C.noLlego({ id: r0.id, usuario: CAJA, ahora: a(21) });
  // Ahora sí se puede apartar esa hora
  const otra = C.crearReserva({ fecha: FECHA, cancha: 1, inicio: h(20), fin: h(21), nombre: 'Nuevo', usuario: CAJA, ahora: a(12) });
  assert.equal(otra.estado, 'reservada');
  assert.deepEqual(C.resumenCanchas(FECHA, a(22)).noLlegaron, ['Marco']);
});

test('no se prestan más palas de las que hay en el bar', () => {
  const r0 = C.crearReserva({ fecha: FECHA, cancha: 1, inicio: h(22), fin: h(23), nombre: 'Liga', usuario: CAJA, ahora: a(12) });
  assert.throws(() => C.empezar({ id: r0.id, palas: 50, usuario: CAJA, ahora: a(22) }), /Sólo quedan/);
});

test('la renta de palas sólo se cobra si está encendida', () => {
  const r = C.jugarAhora({ cancha: 3, nombre: 'Rentan', duracion: 60, usuario: CAJA, ahora: a(22) });
  assert.throws(() => C.prestar({ id: r.id, rentadas: 2, usuario: CAJA, ahora: a(22) }), /apagada/);
  const cfg = C.leerConfig();
  cfg.rentaPalas = true;
  C.guardarConfig({ config: cfg, usuario: CAJA });
  C.prestar({ id: r.id, rentadas: 2, usuario: CAJA, ahora: a(22) });
  const renta = cuentas.buscarCuenta(r.cuentaId).items.find((i) => i.familia === 'canchas-renta');
  assert.equal(renta.cant, 2);
  assert.equal(renta.precio, 4000);
});

test('el mensaje de WhatsApp sale con el nombre y la hora', () => {
  const r = C.crearReserva({ fecha: FECHA, cancha: 2, inicio: h(23), fin: h(24), nombre: 'Paty', usuario: CAJA, ahora: a(12) });
  assert.match(C.mensajeConfirmacion(r.id), /Paty[\s\S]*de 23:00 a 0:00/);
});

test('subir los precios a media partida no le cambia el cobro a quien ya juega', () => {
  const r = C.jugarAhora({ cancha: 1, nombre: 'Precio viejo', duracion: 60, usuario: CAJA, ahora: a(23) });
  const antes = cuentas.buscarCuenta(r.cuentaId).items.find((i) => i.familia === 'canchas').precio;
  const cfg = C.leerConfig();
  cfg.tarifas[60][3][1] = 99900;
  C.guardarConfig({ config: cfg, usuario: CAJA });
  C.revisarRelojes(a(23, 10));
  const despues = cuentas.buscarCuenta(r.cuentaId).items.find((i) => i.familia === 'canchas').precio;
  assert.equal(despues, antes);
  assert.equal(C.buscarReserva(r.id, a(23, 10)).cobro.total, antes);
});
