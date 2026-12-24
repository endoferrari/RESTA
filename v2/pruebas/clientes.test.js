/**
 * PRUEBAS · CLIENTES
 * ─────────────────────────────────────────────────────────────────────────────
 * La lista se llena sola (chat de la reta, mesas, torneos, reservas) y de
 * sus cuentas cobradas sale cuánto vienen, cuánto gastan y qué piden.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { normalizarTelefono, esTelefono, separarNombre, telefonoWhatsapp, esNombreDeMesa, personalizar } from '../nucleo/clientes.js';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-clientes-'));
process.env.RESTA_DATOS = CARPETA;

let con, K, cuentas, cobro, R, T, C, CAJA;

before(async () => {
  con = await import('../datos/conexion.js');
  K = await import('../datos/repos/clientes.js');
  cuentas = await import('../datos/repos/cuentas.js');
  cobro = await import('../datos/repos/cobro.js');
  R = await import('../datos/repos/retas.js');
  T = await import('../datos/repos/torneos.js');
  C = await import('../datos/repos/canchas.js');
  const { crearUsuario } = await import('../datos/repos/usuarios.js');
  con.abrirBase({ silencioso: true });
  CAJA = crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });
});

after(() => { con.cerrarBase(); rmSync(CARPETA, { recursive: true, force: true }); });

/* ── Lo puro ─────────────────────────────────────────────────────────── */

test('teléfonos como los escribe WhatsApp', () => {
  assert.equal(normalizarTelefono('+52 1 55 1234 5678'), '5512345678');
  assert.equal(normalizarTelefono('+52 55 1234 5678'), '5512345678');
  assert.equal(normalizarTelefono('55-1234-5678'), '5512345678');
  assert.equal(normalizarTelefono('hola'), null);
  assert.ok(esTelefono('+52 1 55 1234 5678'));
  assert.ok(!esTelefono('Carlos 2'));
  assert.equal(telefonoWhatsapp('5512345678'), '525512345678');
});

test('el nombre y algo más para distinguirlo', () => {
  assert.deepEqual(separarNombre('Carlos (el alto)'), { nombre: 'Carlos', distintivo: 'el alto' });
  assert.deepEqual(separarNombre('  Carlos   Luna '), { nombre: 'Carlos Luna', distintivo: null });
  assert.ok(esNombreDeMesa('Mesa 4') && esNombreDeMesa('12') && esNombreDeMesa('Barra'));
  assert.ok(!esNombreDeMesa('Carlos'));
  assert.ok(!esNombreDeMesa('5512345'));            // un teléfono a medio escribir
  assert.equal(personalizar('Hola {nombre}, te esperamos', { nombre: 'Carlos Luna' }), 'Hola Carlos, te esperamos');
});

/* ── Con la base ─────────────────────────────────────────────────────── */

test('primero llega sólo su número por el chat; luego su nombre, y es la misma persona', () => {
  const a = K.registrar({ nombre: '+52 1 55 1234 5678', origen: 'reta' });
  const b = K.registrar({ nombre: 'Majo Vega', telefono: '5512345678' });
  assert.equal(a, b);
  const f = K.fichaCliente(a);
  assert.equal(f.nombre, 'Majo Vega');
  assert.equal(f.telefono, '5512345678');
});

test('dos «Carlos» son el mismo hasta que se distinguen', () => {
  const a = K.registrar({ nombre: 'Carlos' });
  assert.equal(K.registrar({ nombre: 'carlos' }), a);
  assert.notEqual(K.registrar({ nombre: 'Carlos (el alto)' }), a);
  assert.notEqual(K.registrar({ nombre: 'Carlos Luna' }), a);
});

test('abrir una mesa con su nombre lo liga; «Mesa 4» no es cliente', () => {
  const { cuenta } = cuentas.abrirCuenta({ nombre: 'Rosa Pérez', usuario: CAJA });
  const id = K.clienteDeCuentaNueva({ cuentaId: cuenta.id, nombre: 'Rosa Pérez' });
  assert.ok(id);
  const { cuenta: mesa } = cuentas.abrirCuenta({ nombre: 'Mesa 4', usuario: CAJA });
  assert.equal(K.clienteDeCuentaNueva({ cuentaId: mesa.id, nombre: 'Mesa 4' }), null);

  // Consume y paga: su ficha ya dice cuánto gastó y qué pidió.
  const prod = con.base().prepare('SELECT id, nombre, precio FROM productos WHERE activo = 1 ORDER BY id LIMIT 1').get();
  cuentas.anotarLinea({ cuentaId: cuenta.id, productoId: prod.id, cant: 3, usuario: CAJA });
  const total = cuentas.buscarCuenta(cuenta.id).totales.total;
  cobro.registrarCobro({ cuentaId: cuenta.id, metodo: 'efectivo', recibido: total, usuario: CAJA });
  const f = K.fichaCliente(id);
  assert.equal(f.visitas, 1);
  assert.equal(f.gasto, total);
  assert.equal(f.promedio, total);
  assert.equal(f.favoritos[0].nombre, prod.nombre);
  assert.equal(f.favoritos[0].cant, 3);
  assert.ok(f.etiquetas.includes('nuevo'));
});

test('al escoger de la lista se liga a ese cliente aunque el nombre de la cuenta sea otro', () => {
  const id = K.registrar({ nombre: 'Don Pepe', telefono: '5598765432' });
  const { cuenta } = cuentas.abrirCuenta({ nombre: 'Don Pepe · terraza', usuario: CAJA });
  assert.equal(K.clienteDeCuentaNueva({ cuentaId: cuenta.id, nombre: 'Don Pepe · terraza', clienteId: id }), id);
});

test('buscar letra por letra o por teléfono; el mesero ve sólo los últimos 4', () => {
  assert.ok(K.buscarClientes('ros').some((c) => c.nombre === 'Rosa Pérez'));
  assert.ok(K.buscarClientes('perez').some((c) => c.nombre === 'Rosa Pérez'));       // sin acento
  const porTel = K.buscarClientes('9876');
  assert.equal(porTel[0].nombre, 'Don Pepe');
  assert.equal(porTel[0].telefono, '…5432');
  assert.equal(K.buscarClientes('9876', { verTelefono: true })[0].telefono, '55 9876 5432');
});

test('pegar el chat de una reta da de alta a todos, con su número si no estaban guardados', () => {
  const reta = R.crearReta({ titulo: 'Retas domingo', fecha: '2026-12-06', inicio: 14 * 60, fin: 17 * 60, canchas: [1, 2], usuario: CAJA });
  const chat = ['Lalo Ruiz: yo', '+52 1 33 1111 2222: yo', 'Paty: yo + Gordo', 'Majo Vega: yo']
    .map((l, i) => `6/12/26, 3:0${i} p. m. - ${l}`).join('\n');
  R.guardarLista({ id: reta.id, texto: chat, usuario: CAJA });
  const lista = K.listarClientes();
  assert.ok(lista.some((c) => c.nombre === 'Lalo Ruiz' && c.eventos.reta === 1));
  assert.ok(lista.some((c) => c.telefono === '3311112222'));
  assert.ok(lista.some((c) => c.nombre === 'Gordo'));
  // Majo ya existía (con su teléfono): no se duplica.
  assert.equal(lista.filter((c) => c.nombre === 'Majo Vega').length, 1);
  assert.ok(lista.find((c) => c.nombre === 'Majo Vega').etiquetas.includes('juega pickleball'));
});

test('la cuenta de una pareja de torneo cuenta para los dos', () => {
  const t = T.crearTorneo({ nombre: 'Copa', fecha1: '2026-12-12', cuota: 100000, usuario: CAJA });
  const r = T.agregarParejas({ id: t.id, texto: 'Ana Gil y Beto Paz', usuario: CAJA });
  const { cuentaId } = T.abrirCuentaPareja({ id: t.id, parejaId: r.torneo.parejas[0].id, usuario: CAJA });
  cobro.registrarCobro({ cuentaId, metodo: 'efectivo', recibido: 100000, usuario: CAJA });
  const ana = K.listarClientes().find((c) => c.nombre === 'Ana Gil');
  const beto = K.listarClientes().find((c) => c.nombre === 'Beto Paz');
  assert.equal(ana.gasto, 50000);
  assert.equal(beto.gasto, 50000);
  assert.equal(ana.eventos.torneo, 1);
});

test('reservar cancha con teléfono lo deja en Clientes', () => {
  // Con su hora fija: los días que ya pasaron no se reservan, y sin ella esta
  // prueba empezaba a fallar sola el 21 de diciembre.
  C.crearReserva({ fecha: '2026-12-20', cancha: 1, inicio: 10 * 60, fin: 11 * 60, nombre: 'Familia Ruiz', telefono: '55 4444 3333', usuario: CAJA,
    ahora: new Date(2026, 10, 30, 12, 0).getTime() });
  assert.ok(K.listarClientes().some((c) => c.nombre === 'Familia Ruiz' && c.telefono === '5544443333' && c.eventos.cancha === 1));
});

test('corregir, distinguir, archivar y unir', () => {
  const lista = K.listarClientes();
  const carlos = lista.find((c) => c.nombre === 'Carlos');
  assert.throws(() => K.guardarCliente({ id: carlos.id, distintivo: 'el alto', usuario: CAJA }), /Ya hay otro cliente/);
  const x = K.guardarCliente({ id: carlos.id, distintivo: 'de la barra', telefono: '55 1212 3434', notas: 'Le gusta la cerveza bien fría', usuario: CAJA });
  assert.equal(x.nombre, 'Carlos (de la barra)');
  assert.throws(() => K.guardarCliente({ id: carlos.id, telefono: '5512345678', usuario: CAJA }), /ya es de Majo Vega/);
  const alto = lista.find((c) => c.nombre === 'Carlos (el alto)');
  const unido = K.unirClientes({ id: alto.id, con: carlos.id, usuario: CAJA });
  assert.equal(unido.id, carlos.id);
  assert.ok(!K.listarClientes().some((c) => c.id === alto.id));
  assert.ok(K.listarClientes({ incluirArchivados: true }).some((c) => c.id === alto.id && c.archivado));
});

test('los eventos próximos salen para escribir la invitación, y el aviso queda apuntado', () => {
  const ev = K.eventosProximos('2026-12-01'); // fecha fija: con la de hoy, la prueba caducaba
  assert.ok(ev.some((e) => e.tipo === 'reta'));
  assert.ok(ev.some((e) => e.tipo === 'torneo'));
  assert.deepEqual(K.registrarAviso({ ids: [1, 2], texto: 'Hola {nombre}', usuario: CAJA }), { avisados: 2 });
  assert.throws(() => K.registrarAviso({ ids: [], texto: 'x', usuario: CAJA }), /Escoge/);
});
