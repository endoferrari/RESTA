/**
 * PRUEBAS · LO QUE SALIÓ EN LA REVISIÓN ANTES DE LA PRUEBA DE FUEGO
 * ─────────────────────────────────────────────────────────────────────────────
 * El 30-nov-2026 se recorrieron retas, torneos, ligas, canchas y clientes como
 * los usaría el bar una noche de verdad, buscando dónde tronaban. Cada prueba
 * de aquí es una falla que se encontró así y que no debe volver.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-fuego-'));
process.env.RESTA_DATOS = CARPETA;

let abrirBase, cerrarBase, base, R, T, C, K, cuentas, cobro, N, CAJA;
const h = (hh, mm = 0) => hh * 60 + mm;
const a = (dia, hh, mm = 0) => new Date(2026, 11, dia, hh, mm).getTime();
const chat = (lineas) => lineas.map((l, i) => `6/12/26, 3:${String(i).padStart(2, '0')} p. m. - ${l}`).join('\n');

before(async () => {
  ({ abrirBase, cerrarBase, base } = await import('../datos/conexion.js'));
  R = await import('../datos/repos/retas.js');
  T = await import('../datos/repos/torneos.js');
  C = await import('../datos/repos/canchas.js');
  K = await import('../datos/repos/clientes.js');
  N = await import('../nucleo/retas.js');
  cuentas = await import('../datos/repos/cuentas.js');
  cobro = await import('../datos/repos/cobro.js');
  const { crearUsuario } = await import('../datos/repos/usuarios.js');
  abrirBase({ silencioso: true });
  CAJA = crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });
});

after(() => { cerrarBase(); rmSync(CARPETA, { recursive: true, force: true }); });

/* ── El chat ───────────────────────────────────────────────────────────── */

test('parejas fijas: si los dos escriben en el grupo, es UNA pareja y no se cobra doble', () => {
  const l = N.leerChat(chat(['Juan: yo + Ana', 'Ana: yo', 'Mari: yo', 'Luis: yo con Mari']), { formato: 'parejas', max: 8 });
  assert.deepEqual(l.dentro.map((j) => [j.nombre, j.pareja]), [['Juan', 'Ana'], ['Luis', 'Mari']]);
  assert.equal(l.personas, 4);
});

test('parejas fijas: «ya no voy» de la pareja deja solo a su compañero', () => {
  const l = N.leerChat(chat(['Juan: yo + Ana', 'Ana: ya no voy']), { formato: 'parejas', max: 8 });
  assert.deepEqual(l.dentro.map((j) => [j.nombre, j.pareja]), [['Juan', null]]);
  assert.equal(l.bajas.length, 1);
});

test('«yo no», «yo paso», «va a llover?» y «voy a ver si puedo» no anotan a nadie', () => {
  const l = N.leerChat(chat(['Ana: yo no', 'Beto: yo paso', 'Caro: va a llover?', 'Dani: voy a ver si puedo',
    'Eva: yo tampoco', 'Fer: vamos a ganar!', 'Gil: yo']), { max: 18 });
  assert.deepEqual(l.dentro.map((j) => j.nombre), ['Gil']);
});

/* ── Retas ─────────────────────────────────────────────────────────────── */

test('quitar a alguien a mano y volver a pegar el chat no deja un lugar vacío', () => {
  const r = R.crearReta({ fecha: '2026-12-06', inicio: h(8), fin: h(10), canchas: [1], max: 4, usuario: CAJA, ahora: a(1, 10) });
  const texto = chat(['Ana: yo', 'Beto: yo', 'Caro: yo', 'Dani: yo', 'Eva: yo', 'Fer: yo']);
  let x = R.guardarLista({ id: r.id, texto, usuario: CAJA }).reta;
  x = R.darDeBaja({ id: r.id, jugadorId: x.jugadores.find((j) => j.nombre === 'Beto').id, usuario: CAJA });
  x = R.guardarLista({ id: r.id, texto, usuario: CAJA }).reta;
  assert.deepEqual(x.jugadores.filter((j) => j.estado === 'dentro').map((j) => j.nombre), ['Ana', 'Caro', 'Dani', 'Eva']);
  assert.equal(x.personas, 4);
  // Y con dos agregados a mano, el chat no pasa la lista del cupo.
  const r2 = R.crearReta({ fecha: '2026-12-06', inicio: h(10), fin: h(12), canchas: [1], max: 4, usuario: CAJA, ahora: a(1, 10) });
  R.agregarJugador({ id: r2.id, nombre: 'Manual1', usuario: CAJA });
  R.agregarJugador({ id: r2.id, nombre: 'Manual2', usuario: CAJA });
  assert.equal(R.guardarLista({ id: r2.id, texto, usuario: CAJA }).reta.personas, 4);
});

test('renta repartida: si se bajan los que no vinieron, a los demás les sube su parte', () => {
  const r = R.crearReta({ fecha: '2026-12-07', inicio: h(14), fin: h(16), canchas: [1], max: 8, cobro: 'repartir', usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['A: yo', 'B: yo', 'C: yo', 'D: yo']), usuario: CAJA }).reta;
  for (const n of ['A', 'B']) x = R.llego({ id: r.id, jugadorId: x.jugadores.find((j) => j.nombre === n).id, usuario: CAJA });
  for (const n of ['C', 'D']) x = R.darDeBaja({ id: r.id, jugadorId: x.jugadores.find((j) => j.nombre === n).id, usuario: CAJA });
  const enCuentas = x.jugadores.filter((j) => j.llego).reduce((s, j) => s + j.precio, 0);
  assert.equal(enCuentas, x.renta, 'lo que dicen las cuentas es la renta completa');
});

test('le cancelaron la cuenta por error: «Llegó» otra vez le abre una nueva', () => {
  const r = R.crearReta({ fecha: '2026-12-08', inicio: h(14), fin: h(16), canchas: [1], max: 8, precio: 15000, usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['Ana: yo', 'Beto: yo']), usuario: CAJA }).reta;
  const beto = x.jugadores.find((j) => j.nombre === 'Beto');
  x = R.llego({ id: r.id, jugadorId: beto.id, usuario: CAJA });
  const vieja = x.jugadores.find((j) => j.nombre === 'Beto').cuentaId;
  cuentas.cancelarCuenta({ cuentaId: vieja, motivo: 'me equivoqué', usuario: CAJA });
  assert.equal(R.buscarReta(r.id).llegaron, 0);
  x = R.llego({ id: r.id, jugadorId: beto.id, usuario: CAJA });
  const b = x.jugadores.find((j) => j.nombre === 'Beto');
  assert.notEqual(b.cuentaId, vieja);
  assert.equal(b.cuentaCancelada, false);
  assert.equal(x.llegaron, 1);
});

test('«cobrado de la reta» es lo que entró: sin la cortesía', () => {
  const r = R.crearReta({ fecha: '2026-12-09', inicio: h(14), fin: h(16), canchas: [1], max: 8, precio: 15000, usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['Paga: yo', 'Invitado: yo']), usuario: CAJA }).reta;
  for (const j of x.jugadores) x = R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  const [ana, beto] = x.jugadores;
  cobro.registrarCobro({ cuentaId: ana.cuentaId, metodo: 'efectivo', recibido: 15000, usuario: CAJA });
  const linea = base().prepare('SELECT id FROM lineas WHERE cuenta_id = ?').get(beto.cuentaId).id;
  cuentas.ponerCortesia({ cuentaId: beto.cuentaId, lineaId: linea, esCortesia: true, motivo: 'invitado', usuario: CAJA });
  cobro.cerrarSinCobro({ cuentaId: beto.cuentaId, motivo: 'invitado', usuario: CAJA });
  x = R.buscarReta(r.id);
  assert.equal(x.pagaron, 2);
  assert.equal(x.cobrado, 15000);
});

test('cancelar la reta no deja cuentas en $0 abiertas (no dejarían cerrar la caja)', () => {
  const r = R.crearReta({ fecha: '2026-12-10', inicio: h(14), fin: h(16), canchas: [1], max: 8, precio: 15000, usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['Uno: yo', 'Dos: yo']), usuario: CAJA }).reta;
  for (const j of x.jugadores) x = R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  const ids = x.jugadores.map((j) => j.cuentaId);
  R.cancelarReta({ id: r.id, motivo: 'Lluvia', usuario: CAJA });
  for (const id of ids) assert.equal(base().prepare('SELECT estado FROM cuentas WHERE id = ?').get(id).estado, 'cancelada');
});

test('parejas fijas: las rondas caben en el horario y no repiten un duelo ya jugado', () => {
  const parejas = Array.from({ length: 9 }, (_, i) => [`A${i}`, `B${i}`]);
  assert.equal(N.rondasParejas(parejas, 1, 6).length, 6);
  const cuatro = parejas.slice(0, 4);
  const todas = N.rondasParejas(cuatro, 2);
  const jugado = todas[0].partidos[0];
  const resto = N.rondasParejas(cuatro, 2, Infinity, [jugado]).flatMap((x) => x.partidos);
  const firma = (p) => [p.equipo1[0], p.equipo2[0]].sort().join('-');
  assert.ok(!resto.some((p) => firma(p) === firma(jugado)));
  assert.equal(resto.length, 5);
});

test('«siguiente» en la última ronda no reinicia el cronómetro', () => {
  const r = R.crearReta({ fecha: '2026-12-11', inicio: h(14), fin: h(14, 20), canchas: [1], max: 8, minutos: 15, organiza: 'resta', usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['A: yo', 'B: yo', 'C: yo', 'D: yo']), usuario: CAJA }).reta;
  for (const j of x.jugadores) R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  R.armarRondas({ id: r.id, usuario: CAJA });
  x = R.empezarReta({ id: r.id, usuario: CAJA, ahora: a(11, 14) });
  assert.equal(x.totalRondas, 1);
  x = R.cambiarRonda({ id: r.id, delta: 1, usuario: CAJA, ahora: a(11, 14, 10) });
  assert.equal(x.cronometro.segundos, 5 * 60);
});

/* ── Torneos y ligas ───────────────────────────────────────────────────── */

test('un jugador no puede quedar en dos parejas del mismo torneo', () => {
  const t = T.crearTorneo({ nombre: 'Dobles', fecha1: '2027-01-09', inicio1: h(16), minutos1: 20, fecha2: '2027-01-10',
    inicio2: h(10), minutos2: 25, canchas: [1, 2, 3], maxParejas: 12, cuota: 100000, usuario: CAJA });
  const r = T.agregarParejas({ id: t.id, texto: 'Ana Ruiz y Beto Luna\nAna Ruíz y Carlos Paz\nDani Sol y Eva Mar', usuario: CAJA });
  assert.equal(r.agregadas.length, 2);
  assert.match(r.repetidas[0], /ya está en/);
  const dani = r.torneo.parejas.find((p) => p.jugador1 === 'Dani Sol');
  assert.throws(() => T.editarPareja({ id: t.id, parejaId: dani.id, jugador2: 'Beto Luna', usuario: CAJA }), /ya está en otra pareja/);
});

test('se dio de baja, pagó su consumo y volvió: NO sale como que pagó la inscripción', () => {
  const t = T.crearTorneo({ nombre: 'Regreso', fecha1: '2027-01-16', inicio1: h(16), minutos1: 20, fecha2: '2027-01-17',
    inicio2: h(10), minutos2: 25, canchas: [1, 2, 3], maxParejas: 12, cuota: 100000, usuario: CAJA });
  let x = T.agregarParejas({ id: t.id, texto: 'Lola Pi y Memo Tu', usuario: CAJA }).torneo;
  const p = x.parejas[0];
  const { cuentaId } = T.abrirCuentaPareja({ id: t.id, parejaId: p.id, usuario: CAJA });
  const agua = base().prepare("SELECT id, precio FROM productos WHERE activo = 1 AND precio > 0 LIMIT 1").get();
  cuentas.anotarLinea({ cuentaId, productoId: agua.id, cant: 1, usuario: CAJA });
  T.bajaPareja({ id: t.id, parejaId: p.id, usuario: CAJA });
  cobro.registrarCobro({ cuentaId, metodo: 'efectivo', recibido: agua.precio, usuario: CAJA });
  x = T.agregarParejas({ id: t.id, texto: 'Lola Pi y Memo Tu', usuario: CAJA }).torneo;
  assert.equal(x.parejas[0].pago, false);
  // Y «Cobrar» le abre una cuenta nueva con la inscripción (antes tronaba).
  const nueva = T.abrirCuentaPareja({ id: t.id, parejaId: p.id, usuario: CAJA });
  assert.notEqual(nueva.cuentaId, cuentaId);
});

test('una liga que sigue viva no desaparece de la lista al mes de empezar', () => {
  const t = T.crearTorneo({ nombre: 'Liga larga', tipo: 'liga', fecha1: '2026-10-01', inicio1: h(19), minutos1: 20,
    canchas: [1, 2, 3], maxParejas: 8, cuota: 50000, usuario: CAJA });
  assert.ok(T.listarTorneos(a(20, 12)).some((x) => x.id === t.id));
});

test('el punto de equilibrio es de verdad: con esas parejas ya no pierde, con una menos sí', () => {
  const t = T.crearTorneo({ nombre: 'Cuentas', fecha1: '2027-02-06', inicio1: h(16), minutos1: 20, fecha2: '2027-02-07',
    inicio2: h(10), minutos2: 25, canchas: [1, 2, 3], maxParejas: 24, cuota: 120000, usuario: CAJA });
  const x = T.guardarTorneo({ id: t.id, usuario: CAJA, contarRenta: true,
    premios: { oro: [{ lugar: 1, monto: 600000 }], plata: [{ lugar: 1, monto: 300000 }], bronce: [{ lugar: 1, monto: 150000 }] } });
  const eq = x.dinero.equilibrio;
  const con = (n) => x.escenarios.find((e) => e.parejas === n);
  for (const e of x.escenarios) {
    if (eq != null && e.parejas >= eq) assert.ok(e.utilidad >= 0 || e.parejas > eq, `con ${e.parejas} no debería decir que ya salió`);
    if (eq == null || e.parejas < eq) assert.ok(e.utilidad < 0, `con ${e.parejas} todavía pierde`);
  }
  assert.ok(con(24));
});

test('copas el mismo día con hora propia: se rechaza (apartaba dos veces las canchas)', () => {
  assert.throws(() => T.crearTorneo({ nombre: 'Encimado', fecha1: '2027-03-06', inicio1: h(16), minutos1: 20,
    fecha2: '2027-03-06', inicio2: h(17), minutos2: 25, canchas: [1, 2, 3], maxParejas: 12, cuota: 1000, usuario: CAJA }), /mismo día/);
});

/* ── Canchas y clientes ────────────────────────────────────────────────── */

test('dos clientes con el mismo nombre en la misma cancha: cada quien su cuenta', () => {
  const ahora = a(14, 10);
  const una = C.jugarAhora({ cancha: 2, nombre: 'Ana', duracion: 60, usuario: CAJA, ahora });
  C.terminar({ id: una.id, usuario: CAJA, ahora: a(14, 11) });
  const otra = C.jugarAhora({ cancha: 2, nombre: 'Ana', duracion: 60, usuario: CAJA, ahora: a(14, 11, 5) });
  assert.notEqual(otra.cuentaId, una.cuentaId);
});

test('con la renta ya pagada no se puede poner cortesía (reportaba un regalo que no existió)', () => {
  const r = C.jugarAhora({ cancha: 3, nombre: 'Pagador', duracion: 60, usuario: CAJA, ahora: a(15, 10) });
  const t = C.terminar({ id: r.id, usuario: CAJA, ahora: a(15, 11) });
  cobro.registrarCobro({ cuentaId: t.cuentaId, metodo: 'efectivo', lineas: [t.lineaId], recibido: 100000, usuario: CAJA });
  assert.throws(() => C.ponerPromo({ id: r.id, nombre: 'Casa', pct: 100, motivo: 'dueño', usuario: CAJA }), /ya se cobró/);
});

test('cancelar en Mesas la cuenta de una cancha en juego no se puede; anular el pago regresa la deuda', () => {
  const r = C.jugarAhora({ cancha: 1, nombre: 'Jugando', duracion: 60, usuario: CAJA, ahora: a(16, 10) });
  assert.throws(() => C.antesDeCancelarCuenta(r.cuentaId), /sigue en juego/);
  const t = C.terminar({ id: r.id, usuario: CAJA, ahora: a(16, 11) });
  C.antesDeCobrar(t.cuentaId, a(16, 11));
  const total = cuentas.buscarCuenta(t.cuentaId).totales.total;
  cobro.registrarCobro({ cuentaId: t.cuentaId, metodo: 'efectivo', recibido: total, usuario: CAJA });
  C.despuesDeCobrar(t.cuentaId);
  assert.equal(C.buscarReserva(r.id).estado, 'cobrada');
  cobro.anularUltimoPago({ cuentaId: t.cuentaId, motivo: 'era la otra mesa', usuario: CAJA });
  C.despuesDeAnularPago(t.cuentaId);
  assert.equal(C.buscarReserva(r.id).estado, 'terminada');
});

test('pasada la medianoche, la cancha que sigue en juego se ve en «hoy» y su reloj va en tiempo extra', () => {
  const r = C.jugarAhora({ cancha: 3, nombre: 'Nocturnos', duracion: 60, usuario: CAJA, ahora: a(19, 23) });
  const hoy = C.reservasDelDia('2026-12-20', a(20, 0, 40));
  const sigue = hoy.find((x) => x.id === r.id);
  assert.ok(sigue, 'aparece en el día siguiente');
  assert.equal(sigue.reloj.tipo, 'extra');
  C.terminar({ id: r.id, usuario: CAJA, ahora: a(20, 0, 41) });
});

test('mismo nombre con otro teléfono es otra persona; el mesero sólo ve los últimos 4', () => {
  const uno = K.registrar({ nombre: 'Carlos', telefono: '4431110001' });
  const dos = K.registrar({ nombre: 'Carlos', telefono: '4432220002' });
  assert.notEqual(uno, dos);
  assert.equal(K.registrar({ nombre: 'Carlos', telefono: '4432220002' }), dos);
  assert.equal(C.sinTelefono({ telefono: '443 555 1234' }).telefono, '…1234');
});
