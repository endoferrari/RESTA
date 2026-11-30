/**
 * PRUEBAS · LO QUE ENCONTRÓ LA REVISIÓN DEL 29-NOV-2026
 * ─────────────────────────────────────────────────────────────────────────────
 * Cada prueba repite un fallo que se encontró jugando como en el bar, para
 * que no vuelva a pasar sin que nadie se entere.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { leerChat } from '../nucleo/retas.js';
import { leerParejas, repartoDeCopas } from '../nucleo/torneos.js';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-revision-'));
process.env.RESTA_DATOS = CARPETA;

let con, R, T, K, Rk, cuentas, cobro, CAJA;
const h = (hh, mm = 0) => hh * 60 + mm;
const chat = (lineas) => lineas.map((l, i) => `6/12/26, 3:${String(i).padStart(2, '0')} p. m. - ${l}`).join('\n');

before(async () => {
  con = await import('../datos/conexion.js');
  R = await import('../datos/repos/retas.js');
  T = await import('../datos/repos/torneos.js');
  K = await import('../datos/repos/clientes.js');
  Rk = await import('../datos/repos/ranking.js');
  cuentas = await import('../datos/repos/cuentas.js');
  cobro = await import('../datos/repos/cobro.js');
  const { crearUsuario } = await import('../datos/repos/usuarios.js');
  con.abrirBase({ silencioso: true });
  CAJA = crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });
});

after(() => { con.cerrarBase(); rmSync(CARPETA, { recursive: true, force: true }); });

/* ── El chat ─────────────────────────────────────────────────────────── */

test('el chat no inventa jugadores con frases comunes', () => {
  const r = leerChat(chat(['Juan: Yo, llego más tarde', 'Pedro: voy con todo', 'Luis: yo no puedo, lo siento', 'Ana: yo + Carla']), { formato: 'parejas' });
  assert.deepEqual(r.dentro.map((j) => [j.nombre, j.pareja]), [['Juan', null], ['Pedro', null], ['Ana', 'Carla']]);
});

test('parejas: inicial «E» y la coma', () => {
  assert.deepEqual(leerParejas('Juan E Pérez y Marta')[0], { jugador1: 'Juan E Pérez', jugador2: 'Marta' });
  assert.deepEqual(leerParejas('Pepe,Toña')[0], { jugador1: 'Pepe', jugador2: 'Toña' });
  assert.deepEqual(leerParejas('Majo Vega e Isaac Luz')[0], { jugador1: 'Majo Vega', jugador2: 'Isaac Luz' });
});

test('con 6 o 7 parejas nadie se queda sin jugar el domingo', () => {
  assert.deepEqual(repartoDeCopas(6), { oro: 4, plata: 2, bronce: 0 });
  assert.deepEqual(repartoDeCopas(7), { oro: 4, plata: 3, bronce: 0 });
});

/* ── Retas ───────────────────────────────────────────────────────────── */

test('parejas fijas: llegan juntas, juegan juntas y pagan las dos personas', () => {
  const r = R.crearReta({ titulo: 'Parejas', fecha: '2026-12-13', inicio: h(10), fin: h(12), canchas: [1], formato: 'parejas', cobro: 'fijo', precio: 10000, organiza: 'resta', usuario: CAJA });
  R.guardarLista({ id: r.id, texto: chat(['Juan: yo + Ana', 'Pedro: yo y Luisa', 'Mario: yo con Sofía']), usuario: CAJA });
  let x = R.buscarReta(r.id);
  for (const j of x.jugadores) R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  x = R.armarRondas({ id: r.id, usuario: CAJA });
  const equipos = x.rondas.flatMap((k) => k.partidos.flatMap((p) => [p.equipo1.join('/'), p.equipo2.join('/')]));
  assert.ok(equipos.every((e) => ['Juan/Ana', 'Pedro/Luisa', 'Mario/Sofía'].includes(e)), equipos.join(', '));
  assert.equal(x.llegaron, 6);
  const juan = x.jugadores.find((j) => j.nombre === 'Juan');
  const c = cuentas.buscarCuenta(juan.cuentaId);
  assert.equal(c.nombre, 'Reta · Juan y Ana');
  assert.equal(c.totales.total, 20000);                      // las dos personas
});

test('repartir la renta nunca le cambia el precio a una cuenta ya cobrada', () => {
  const r = R.crearReta({ titulo: 'Reparto', fecha: '2026-12-13', inicio: h(13), fin: h(15), canchas: [2], cobro: 'repartir', usuario: CAJA });
  R.guardarLista({ id: r.id, texto: chat(['A: yo', 'B: yo', 'C: yo', 'D: yo']), usuario: CAJA });
  let x = R.buscarReta(r.id);
  R.llego({ id: r.id, jugadorId: x.jugadores[0].id, usuario: CAJA });
  x = R.buscarReta(r.id);
  const primero = x.jugadores.find((j) => j.llego);
  const total = cuentas.buscarCuenta(primero.cuentaId).totales.total;
  // Se reparte entre los 4 anotados, no se le carga toda la renta al primero.
  assert.equal(total, Math.ceil(x.renta / 4));
  cobro.registrarCobro({ cuentaId: primero.cuentaId, metodo: 'efectivo', recibido: total, usuario: CAJA });
  for (const j of x.jugadores.filter((q) => !q.llego)) R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  R.agregarJugador({ id: r.id, nombre: 'E', usuario: CAJA });
  const e = R.buscarReta(r.id).jugadores.find((j) => j.nombre === 'E');
  R.llego({ id: r.id, jugadorId: e.id, usuario: CAJA });
  assert.equal(cuentas.buscarCuenta(primero.cuentaId).totales.total, total);
});

test('cancelar la reta le quita la reta a la cuenta de quien ya llegó', () => {
  const r = R.crearReta({ titulo: 'Lluvia', fecha: '2026-12-14', inicio: h(10), fin: h(12), canchas: [1], cobro: 'fijo', precio: 15000, usuario: CAJA });
  R.agregarJugador({ id: r.id, nombre: 'Zoe', usuario: CAJA });
  const z = R.buscarReta(r.id).jugadores[0];
  R.llego({ id: r.id, jugadorId: z.id, usuario: CAJA });
  const cuentaId = R.buscarReta(r.id).jugadores[0].cuentaId;
  R.cancelarReta({ id: r.id, motivo: 'Lluvia', usuario: CAJA });
  assert.equal(cuentas.buscarCuenta(cuentaId).totales.total, 0);
});

test('pegar el chat otra vez respeta lo que caja hizo a mano', () => {
  const r = R.crearReta({ titulo: 'Mano', fecha: '2026-12-15', inicio: h(10), fin: h(12), canchas: [3], usuario: CAJA });
  const texto = chat(['Beto: yo', 'Carla: yo']);
  R.guardarLista({ id: r.id, texto, usuario: CAJA });
  R.agregarJugador({ id: r.id, nombre: 'Zoe', usuario: CAJA });
  const beto = R.buscarReta(r.id).jugadores.find((j) => j.nombre === 'Beto');
  R.darDeBaja({ id: r.id, jugadorId: beto.id, usuario: CAJA });
  const x = R.guardarLista({ id: r.id, texto, usuario: CAJA }).reta;
  assert.equal(x.jugadores.find((j) => j.nombre === 'Zoe').estado, 'dentro');
  assert.equal(x.jugadores.find((j) => j.nombre === 'Beto').estado, 'baja');
});

test('marcador de reta con letras no guarda medio resultado', () => {
  const r = R.crearReta({ titulo: 'Letras', fecha: '2026-12-16', inicio: h(10), fin: h(12), canchas: [1], organiza: 'resta', usuario: CAJA });
  R.guardarLista({ id: r.id, texto: chat(['A1: yo', 'B1: yo', 'C1: yo', 'D1: yo']), usuario: CAJA });
  for (const j of R.buscarReta(r.id).jugadores) R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  const p = R.armarRondas({ id: r.id, usuario: CAJA }).rondas[0].partidos[0];
  assert.throws(() => R.marcador({ id: r.id, partidoId: p.id, puntos1: 'x', puntos2: 7, usuario: CAJA }), /números/);
  assert.throws(() => R.crearReta({ fecha: '2026-13-45', inicio: h(10), fin: h(12), usuario: CAJA }), /fecha/);
});

/* ── Torneos ─────────────────────────────────────────────────────────── */

test('«cobrado» cuenta lo que de verdad entró: la cortesía no suma', () => {
  const t = T.crearTorneo({ nombre: 'Dinero', fecha1: '2026-12-19', cuota: 120000, usuario: CAJA });
  const ps = T.agregarParejas({ id: t.id, texto: 'A y B\nC y D', usuario: CAJA }).torneo.parejas;
  const c1 = T.abrirCuentaPareja({ id: t.id, parejaId: ps[0].id, usuario: CAJA }).cuentaId;
  const c2 = T.abrirCuentaPareja({ id: t.id, parejaId: ps[1].id, usuario: CAJA }).cuentaId;
  cobro.registrarCobro({ cuentaId: c1, metodo: 'efectivo', recibido: 120000, usuario: CAJA });
  const l2 = cuentas.buscarCuenta(c2).items.find((l) => l.familia === 'torneos');
  cuentas.ponerCortesia({ cuentaId: c2, lineaId: l2.id, esCortesia: true, motivo: 'Patrocinio', usuario: CAJA });
  cobro.cerrarSinCobro({ cuentaId: c2, motivo: 'Patrocinio', usuario: CAJA });
  assert.equal(T.buscarTorneo(t.id).cobrado, 120000);
});

test('no se da de baja ni se le cambia la cuota a quien ya abonó', () => {
  const t = T.crearTorneo({ nombre: 'Abonos', fecha1: '2026-12-20', cuota: 120000, usuario: CAJA });
  const p = T.agregarParejas({ id: t.id, texto: 'E y F', usuario: CAJA }).torneo.parejas[0];
  const cuentaId = T.abrirCuentaPareja({ id: t.id, parejaId: p.id, usuario: CAJA }).cuentaId;
  const prod = con.base().prepare('SELECT id FROM productos WHERE activo = 1 LIMIT 1').get();
  cuentas.anotarLinea({ cuentaId, productoId: prod.id, usuario: CAJA });
  cobro.registrarCobro({ cuentaId, metodo: 'efectivo', monto: 120000, recibido: 120000, usuario: CAJA });
  T.guardarTorneo({ id: t.id, cuota: 150000, usuario: CAJA });
  const linea = cuentas.buscarCuenta(cuentaId).items.find((l) => l.familia === 'torneos');
  assert.equal(linea.precio, 120000);
  assert.throws(() => T.bajaPareja({ id: t.id, parejaId: p.id, usuario: CAJA }), /abonó|pagó/);
});

test('el cupo no puede quedar menor que las inscritas, y nada se pasa de medianoche', () => {
  const t = T.crearTorneo({ nombre: 'Noche', fecha1: '2026-12-26', inicio1: h(21), minutos1: 20, canchas: [1, 2, 3], maxParejas: 20, usuario: CAJA });
  T.agregarParejas({ id: t.id, texto: Array.from({ length: 20 }, (_, i) => `J${i}a y J${i}b`).join('\n'), usuario: CAJA });
  assert.throws(() => T.guardarTorneo({ id: t.id, maxParejas: 10, usuario: CAJA }), /no puede ser menor/);
  T.armarGrupos({ id: t.id, usuario: CAJA });
  assert.throws(() => T.generarRol({ id: t.id, usuario: CAJA }), /madrugada/);
});

/* ── Ligas y ranking ─────────────────────────────────────────────────── */

test('en la liga, «siguiente turno» no apunta la hora de hoy en la jornada de otra semana', () => {
  const L = T.crearTorneo({ nombre: 'Liga', tipo: 'liga', fecha1: '2027-01-05', inicio1: h(19), minutos1: 30, canchas: [1, 2], maxParejas: 4, ligaLiguilla: 0, usuario: CAJA });
  T.agregarParejas({ id: L.id, texto: 'L1 y L2\nL3 y L4\nL5 y L6\nL7 y L8', usuario: CAJA });
  T.armarGrupos({ id: L.id, usuario: CAJA });
  T.generarRol({ id: L.id, usuario: CAJA });
  T.empezarTorneo({ id: L.id, usuario: CAJA, ahora: new Date(2027, 0, 5, 19).getTime() });
  const x = T.cambiarTurno({ id: L.id, delta: 1, usuario: CAJA, ahora: new Date(2027, 0, 5, 22, 22).getTime() });
  const k = x.rol.lista[x.turnoActual - 1];
  assert.equal(k.jornada, 2);
  assert.equal(k.hora, h(19));                             // su martes, a su hora
  // Y en el ranking cada partido lleva la fecha de su jornada.
  for (const p of x.rol.partidos) T.marcadorTorneo({ id: L.id, partidoId: p.id, puntosA: 11, puntosB: 3, usuario: CAJA });
  const ana = Rk.ranking({ desde: '2027-01-15' }).find((j) => j.clave === 'l1');
  assert.ok(ana && ana.partidos >= 1, 'hay partidos de la jornada 3 en adelante');
});

/* ── Clientes ────────────────────────────────────────────────────────── */

test('un cliente unido a otro ya no se queda con las visitas nuevas', () => {
  const caro = K.registrar({ nombre: 'Caro', telefono: '5511112222' });
  const lupita = K.registrar({ nombre: 'Lupita', telefono: '5533334444' });
  K.unirClientes({ id: caro, con: lupita, usuario: CAJA });
  assert.equal(K.registrar({ nombre: 'Caro' }), lupita);
  assert.equal(K.registrar({ nombre: '+52 1 55 1111 2222' }), lupita);
  assert.throws(() => K.unirClientes({ id: lupita, con: caro, usuario: CAJA }), /archivado/);
});

test('buscar con +52 y no dar de alta un número como cliente', () => {
  K.registrar({ nombre: 'Rocío', telefono: '5577778888' });
  assert.equal(K.buscarClientes('+52 55 7777')[0]?.nombre, 'Rocío');
  assert.equal(K.buscarClientes('%').length, 0);
  const { cuenta } = cuentas.abrirCuenta({ nombre: '1234', usuario: CAJA });
  assert.equal(K.clienteDeCuentaNueva({ cuentaId: cuenta.id, nombre: '1234' }), null);
  assert.throws(() => K.crearCliente({ nombre: 'Zulema', telefono: '5577778888', usuario: CAJA }), /ya es de Rocío/);
});

test('la liguilla siempre deja a alguien fuera: de 8 con 7 parejas se baja a 4', async () => {
  const { tamLiguilla } = await import('../nucleo/torneos.js');
  assert.equal(tamLiguilla(8, 7), 4);
  assert.equal(tamLiguilla(8, 16), 8);
  assert.equal(tamLiguilla(4, 4), 2);
  assert.equal(tamLiguilla(2, 2), 0);
  assert.equal(tamLiguilla(0, 20), 0);
});
