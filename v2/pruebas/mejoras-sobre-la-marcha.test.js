/**
 * PRUEBAS · LAS SEIS MEJORAS QUE PIDIÓ ROSENDO TRAS LA REVISIÓN (30-nov-2026)
 * ─────────────────────────────────────────────────────────────────────────────
 *  1. La renta repartida, ya empezada la reta, es entre los que SÍ llegaron.
 *  2. «Se fue»: sale de las rondas que faltan sin tocar su cuenta.
 *  3. La bebida de cortesía sale de una lista que él escoge.
 *  4. El suplente no hereda el historial del lesionado.
 *  5. Las canchas pueden cerrar de madrugada.
 *  6. Mover una reserva de día u hora, posponer una jornada, retirar una pareja.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-mejoras-'));
process.env.RESTA_DATOS = CARPETA;

let cerrarBase, base, R, T, C, K, cobro, CAJA;
const h = (hh, mm = 0) => hh * 60 + mm;
const a = (dia, hh, mm = 0) => new Date(2026, 11, dia, hh, mm).getTime();
const chat = (lineas) => lineas.map((l, i) => `6/12/26, 3:${String(i).padStart(2, '0')} p. m. - ${l}`).join('\n');

before(async () => {
  const con = await import('../datos/conexion.js');
  ({ cerrarBase, base } = con);
  R = await import('../datos/repos/retas.js');
  T = await import('../datos/repos/torneos.js');
  C = await import('../datos/repos/canchas.js');
  K = await import('../datos/repos/ranking.js');
  cobro = await import('../datos/repos/cobro.js');
  const { crearUsuario } = await import('../datos/repos/usuarios.js');
  con.abrirBase({ silencioso: true });
  CAJA = crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });
});

after(() => { cerrarBase(); rmSync(CARPETA, { recursive: true, force: true }); });

/* ── 1 · La renta entre los que llegaron ───────────────────────────────── */

test('renta repartida: al empezar, se reparte sólo entre los que llegaron', () => {
  const r = R.crearReta({ fecha: '2026-12-07', inicio: h(14), fin: h(16), canchas: [1], max: 12, cobro: 'repartir', usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['A: yo', 'B: yo', 'C: yo', 'D: yo', 'E: yo', 'F: yo', 'G: yo', 'H: yo']), usuario: CAJA }).reta;
  for (const n of ['A', 'B', 'C', 'D']) x = R.llego({ id: r.id, jugadorId: x.jugadores.find((j) => j.nombre === n).id, usuario: CAJA });
  // Antes de empezar: entre los 8 anotados.
  assert.equal(x.jugadores.find((j) => j.nombre === 'A').precio * 8, x.renta);
  R.armarRondas({ id: r.id, usuario: CAJA });
  x = R.empezarReta({ id: r.id, usuario: CAJA, ahora: a(7, 14) });
  const suma = x.jugadores.filter((j) => j.llego).reduce((s, j) => s + j.precio, 0);
  assert.equal(suma, x.renta, 'los 4 que vinieron pagan la renta completa');
});

test('renta repartida: si uno pagó temprano, los demás pagan lo que FALTA (nunca de más)', () => {
  const r = R.crearReta({ fecha: '2026-12-08', inicio: h(14), fin: h(16), canchas: [1], max: 12, cobro: 'repartir', usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['P1: yo', 'P2: yo']), usuario: CAJA }).reta;
  x = R.llego({ id: r.id, jugadorId: x.jugadores[0].id, usuario: CAJA });
  const p1 = x.jugadores[0];
  cobro.registrarCobro({ cuentaId: p1.cuentaId, metodo: 'efectivo', recibido: p1.precio, usuario: CAJA });
  for (const n of ['P3', 'P4', 'P5']) R.agregarJugador({ id: r.id, nombre: n, usuario: CAJA });
  x = R.buscarReta(r.id);
  for (const j of x.jugadores.filter((y) => !y.llego)) x = R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  R.armarRondas({ id: r.id, usuario: CAJA });
  x = R.empezarReta({ id: r.id, usuario: CAJA, ahora: a(8, 14) });
  assert.equal(x.jugadores.reduce((s, j) => s + j.precio, 0), x.renta);
});

/* ── 2 · Se fue ────────────────────────────────────────────────────────── */

test('«se fue»: ya no sale en las rondas que faltan, su cuenta no se toca, y puede regresar', () => {
  const r = R.crearReta({ fecha: '2026-12-09', inicio: h(14), fin: h(16), canchas: [1], max: 12, precio: 15000, usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['J1: yo', 'J2: yo', 'J3: yo', 'J4: yo', 'J5: yo']), usuario: CAJA }).reta;
  for (const j of x.jugadores) R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  R.armarRondas({ id: r.id, usuario: CAJA });
  x = R.empezarReta({ id: r.id, usuario: CAJA, ahora: a(9, 14) });
  const j1 = x.jugadores.find((j) => j.nombre === 'J1');
  const hecho = R.seFue({ id: r.id, jugadorId: j1.id, usuario: CAJA, ahora: a(9, 14, 5) });
  assert.equal(hecho.aviso, null);
  const futuras = hecho.reta.rondas.filter((ro) => ro.numero > 1).flatMap((ro) => ro.partidos).flatMap((p) => [...p.equipo1, ...p.equipo2]);
  assert.ok(futuras.length > 0);
  assert.ok(!futuras.includes('J1'));
  assert.equal(hecho.reta.jugadores.find((j) => j.nombre === 'J1').cuentaId, j1.cuentaId);
  assert.equal(hecho.reta.llegaron, 5, 'sigue contando como que vino (y paga)');
  // Se va otro: quedan 3 y ya no alcanza para rehacer; se avisa, no truena.
  const otro = R.seFue({ id: r.id, jugadorId: x.jugadores.find((j) => j.nombre === 'J2').id, usuario: CAJA });
  assert.match(otro.aviso, /al menos 4/);
  const vuelve = R.seFue({ id: r.id, jugadorId: j1.id, regreso: true, usuario: CAJA });
  assert.equal(vuelve.reta.jugadores.find((j) => j.nombre === 'J1').seFue, false);
});

/* ── 3 · La bebida de cortesía ─────────────────────────────────────────── */

test('la bebida de cortesía sale sólo de la lista que escogió Rosendo', () => {
  const [agua, otra] = base().prepare('SELECT id FROM productos WHERE activo = 1 AND precio > 0 AND precio <= 15000 ORDER BY precio LIMIT 2').all();
  C.guardarConfig({ config: { ...C.leerConfig(), bebidasReta: [agua.id] }, usuario: CAJA });
  const r = R.crearReta({ fecha: '2026-12-10', inicio: h(14), fin: h(16), canchas: [1], max: 12, precio: 15000, bebida: true, usuario: CAJA, ahora: a(1, 10) });
  const x = R.guardarLista({ id: r.id, texto: chat(['B1: yo', 'B2: yo']), usuario: CAJA }).reta;
  assert.throws(() => R.llego({ id: r.id, jugadorId: x.jugadores[0].id, productoId: otra.id, usuario: CAJA }), /bebidas de cortesía/);
  assert.equal(R.llego({ id: r.id, jugadorId: x.jugadores[0].id, productoId: agua.id, usuario: CAJA }).llegaron, 1);
  C.guardarConfig({ config: { ...C.leerConfig(), bebidasReta: [] }, usuario: CAJA });
  assert.equal(R.llego({ id: r.id, jugadorId: x.jugadores[1].id, productoId: otra.id, usuario: CAJA }).llegaron, 2);
});

/* ── 4 · El suplente ───────────────────────────────────────────────────── */

let torneo;

test('el suplente no hereda lo que ganó el lesionado; una corrección de nombre sí se lleva todo', () => {
  torneo = T.crearTorneo({ nombre: 'Copa Suplentes', fecha1: '2027-03-06', inicio1: h(16), minutos1: 20, fecha2: '2027-03-07',
    inicio2: h(10), minutos2: 25, canchas: [1, 2, 3], maxParejas: 8, cuota: 0, usuario: CAJA });
  T.agregarParejas({ id: torneo.id, usuario: CAJA,
    texto: 'Ana Uno y Betto Uno\nCarla Dos y Dani Dos\nEva Tres y Fer Tres\nGaby Cuatro y Hugo Cuatro\nIris Cinco y Ivan Cinco\nJuana Seis y Kike Seis' });
  T.armarGrupos({ id: torneo.id, modo: 'nivel', usuario: CAJA });
  T.generarRol({ id: torneo.id, usuario: CAJA });
  T.empezarTorneo({ id: torneo.id, usuario: CAJA, ahora: new Date(2027, 2, 6, 16).getTime() });
  let x = T.buscarTorneo(torneo.id);
  const pareja = x.parejas.find((p) => p.jugador1 === 'Ana Uno');
  const primero = x.rol.partidos.find((p) => p.a === pareja.id || p.b === pareja.id);
  const esA = primero.a === pareja.id;
  T.marcadorTorneo({ id: torneo.id, partidoId: primero.id, puntosA: esA ? 11 : 3, puntosB: esA ? 3 : 11, usuario: CAJA });

  // Corrección: «Betto» era «Beto». El partido ganado se va con el nombre bueno.
  T.editarPareja({ id: torneo.id, parejaId: pareja.id, jugador2: 'Beto Uno', usuario: CAJA });
  let rk = K.ranking();
  const de = (n) => rk.find((j) => j.nombre === n);
  assert.equal(de('Beto Uno')?.ganados, 1);
  assert.equal(de('Betto Uno'), undefined);

  // Suplente: Beto se lesiona y entra Zeta. Lo ganado es de Beto.
  T.editarPareja({ id: torneo.id, parejaId: pareja.id, jugador2: 'Zeta Suplente', suplente: true, usuario: CAJA });
  rk = K.ranking();
  assert.equal(de('Beto Uno')?.ganados, 1, 'Beto conserva su partido');
  assert.ok(!de('Zeta Suplente')?.partidos, 'el suplente no ha jugado nada');
});

/* ── 6c · La pareja que se retira ──────────────────────────────────────── */

test('una pareja se retira: sus partidos pendientes se dan al rival, no clasifica, y el ranking no los cuenta', () => {
  let x = T.buscarTorneo(torneo.id);
  const fuera = x.parejas.find((p) => p.jugador1 === 'Carla Dos');
  x = T.retirarPareja({ id: torneo.id, parejaId: fuera.id, usuario: CAJA });
  const suyos = x.rol.partidos.filter((p) => p.a === fuera.id || p.b === fuera.id);
  assert.ok(suyos.length > 0 && suyos.every((p) => p.jugado && p.wo));
  assert.ok(suyos.every((p) => (p.a === fuera.id ? p.puntosA : p.puntosB) === 0));
  assert.ok(!K.ranking().find((j) => j.nombre === 'Carla Dos')?.partidos);
  // Regresa: vuelven a quedar pendientes.
  x = T.retirarPareja({ id: torneo.id, parejaId: fuera.id, regreso: true, usuario: CAJA });
  assert.ok(x.rol.partidos.filter((p) => p.a === fuera.id || p.b === fuera.id).every((p) => !p.jugado));
  // Se retira de verdad, se juega lo demás y se arman las copas: no entra a ninguna.
  T.retirarPareja({ id: torneo.id, parejaId: fuera.id, usuario: CAJA });
  x = T.buscarTorneo(torneo.id);
  for (const p of x.rol.partidos.filter((y) => !y.jugado)) T.marcadorTorneo({ id: torneo.id, partidoId: p.id, puntosA: 11, puntosB: (p.id * 3) % 10, usuario: CAJA });
  for (const g of T.buscarTorneo(torneo.id).rol.tablas) {
    const e = g.filas.filter((f) => f.empate);
    if (e.length) T.desempatar({ id: torneo.id, orden: e.map((f) => f.id), usuario: CAJA });
  }
  x = T.armarCopas({ id: torneo.id, usuario: CAJA });
  assert.ok(!x.copas.partidos.some((p) => p.a === fuera.id || p.b === fuera.id));
});

/* ── 6b · Posponer una jornada ─────────────────────────────────────────── */

test('posponer una jornada de liga recorre ésa y las que siguen, y mueve las canchas apartadas', () => {
  const L = T.crearTorneo({ nombre: 'Liga con lluvia', tipo: 'liga', fecha1: '2027-05-04', inicio1: h(19), minutos1: 30,
    canchas: [1, 2], maxParejas: 8, cuota: 0, ligaCada: 7, ligaVueltas: 1, ligaLiguilla: 4, usuario: CAJA });
  T.agregarParejas({ id: L.id, usuario: CAJA, texto: Array.from({ length: 8 }, (_, i) => `Liga${i}A y Liga${i}B`).join('\n') });
  T.armarGrupos({ id: L.id, modo: 'nivel', usuario: CAJA });
  let x = T.generarRol({ id: L.id, usuario: CAJA });
  const fecha = (j) => T.buscarTorneo(L.id).rol.lista.find((k) => k.jornada === j).fecha;
  assert.equal(fecha(3), '2027-05-18');
  const liguillaAntes = x.horario.dia2.fecha;
  x = T.posponerJornada({ id: L.id, jornada: 3, usuario: CAJA });
  assert.equal(fecha(2), '2027-05-11', 'las de antes no se mueven');
  assert.equal(fecha(3), '2027-05-25');
  assert.equal(fecha(4), '2027-06-01');
  assert.notEqual(x.horario.dia2.fecha, liguillaAntes);
  const apartadas = (f) => C.reservasDelDia(f, Date.now()).filter((r) => r.torneoId === L.id && r.estado === 'reservada').length;
  assert.equal(apartadas('2027-05-18'), 0, 'la fecha vieja quedó libre');
  assert.equal(apartadas('2027-05-25'), 2);
  assert.equal(apartadas(x.horario.dia2.fecha), 2);
});

/* ── 6a · Mover una reserva de día u hora ──────────────────────────────── */

test('una reserva se cambia de día y hora sin cancelarla; no cae encima de otra', () => {
  const r = C.crearReserva({ fecha: '2026-12-20', cancha: 1, inicio: h(18), fin: h(19, 30), nombre: 'Familia Ruiz', usuario: CAJA, ahora: a(1, 10) });
  C.crearReserva({ fecha: '2026-12-21', cancha: 1, inicio: h(17), fin: h(18), nombre: 'Otros', usuario: CAJA, ahora: a(1, 10) });
  assert.throws(() => C.reprogramar({ id: r.id, fecha: '2026-12-21', inicio: h(16, 30), usuario: CAJA, ahora: a(1, 10) }), /choca/);
  const x = C.reprogramar({ id: r.id, fecha: '2026-12-21', inicio: h(18), usuario: CAJA, ahora: a(1, 10) });
  assert.deepEqual([x.fecha, x.inicio, x.fin, x.estado], ['2026-12-21', h(18), h(19, 30), 'reservada']);
  assert.throws(() => C.reprogramar({ id: r.id, fecha: '2026-11-01', inicio: h(18), usuario: CAJA, ahora: a(1, 10) }), /ya pasó/);
});

/* ── 5 · Después de la medianoche ──────────────────────────────────────── */

test('si el bar cierra a las 2 am, las 0:40 siguen siendo la noche anterior', () => {
  C.guardarConfig({ config: { ...C.leerConfig(), cierra: 26 * 60 }, usuario: CAJA });
  const madrugada = new Date(2026, 11, 13, 0, 40).getTime();   // domingo 0:40
  assert.equal(C.hoyCanchas(madrugada), '2026-12-12');          // sigue siendo sábado
  assert.equal(C.minutoDelDia(madrugada), 24 * 60 + 40);
  const r = C.jugarAhora({ cancha: 3, nombre: 'Trasnochados', duracion: 60, usuario: CAJA, ahora: madrugada });
  assert.equal(r.fecha, '2026-12-12');
  assert.equal(r.inicio, 24 * 60 + 40);
  assert.equal(r.reloj.tipo, 'normal');
  assert.equal(r.reloj.faltan, 60);
  // Una reserva del sábado a la 1:00 am se puede hacer y empezar a su hora.
  const res = C.crearReserva({ fecha: '2026-12-12', cancha: 2, inicio: 25 * 60, fin: 26 * 60, nombre: 'La de la una', usuario: CAJA, ahora: madrugada });
  assert.equal(C.empezar({ id: res.id, usuario: CAJA, ahora: new Date(2026, 11, 13, 1, 0).getTime() }).estado, 'jugando');
  // A mediodía del domingo ya es domingo.
  assert.equal(C.hoyCanchas(new Date(2026, 11, 13, 12, 0).getTime()), '2026-12-13');
  C.terminar({ id: r.id, usuario: CAJA, ahora: new Date(2026, 11, 13, 1, 40).getTime() });
  C.guardarConfig({ config: { ...C.leerConfig(), cierra: 24 * 60 }, usuario: CAJA });
});
