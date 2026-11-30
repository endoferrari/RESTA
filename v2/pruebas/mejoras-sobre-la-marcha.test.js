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
  const r = R.crearReta({ fecha: '2026-12-07', inicio: h(14), fin: h(16), canchas: [1], max: 12, cobro: 'repartir', organiza: 'resta', usuario: CAJA, ahora: a(1, 10) });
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
  const r = R.crearReta({ fecha: '2026-12-08', inicio: h(14), fin: h(16), canchas: [1], max: 12, cobro: 'repartir', organiza: 'resta', usuario: CAJA, ahora: a(1, 10) });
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
  const r = R.crearReta({ fecha: '2026-12-09', inicio: h(14), fin: h(16), canchas: [1], max: 12, precio: 15000, organiza: 'resta', usuario: CAJA, ahora: a(1, 10) });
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
  // Se va otro: quedan 3; con 1 contra 1 siguen jugando dos y descansa uno.
  const otro = R.seFue({ id: r.id, jugadorId: x.jugadores.find((j) => j.nombre === 'J2').id, usuario: CAJA });
  assert.equal(otro.aviso, null);
  assert.ok(otro.reta.rondas.filter((ro) => ro.numero > 1).every((ro) => ro.partidos.length === 1 && ro.partidos[0].equipo1.length === 1));
  // Sin 1 contra 1, con 3 ya no alcanza para rehacer: se avisa, no truena.
  const sin = R.ajustarReta({ id: r.id, singles: false, usuario: CAJA });
  assert.match(sin.aviso, /al menos 4/);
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

/* ── Las tres que seguían sin existir (30-nov-2026) ────────────────────── */

test('repetir cada semana aparta todas las semanas; la que ya está ocupada se salta y se avisa', () => {
  C.crearReserva({ fecha: '2027-07-20', cancha: 1, inicio: h(18), fin: h(19), nombre: 'Estorbo', usuario: CAJA, ahora: a(1, 10) });
  const r = C.crearReserva({ fecha: '2027-07-06', cancha: 1, inicio: h(18), fin: h(19), nombre: 'Clase de los martes',
    semanal: true, semanas: 4, usuario: CAJA, ahora: a(1, 10) });
  assert.deepEqual(r.serie.creadas, ['2027-07-06', '2027-07-13', '2027-07-27']);
  assert.deepEqual(r.serie.saltadas.map((x) => x.fecha), ['2027-07-20']);
  assert.equal(C.buscarReserva(r.id).serieSiguen, 2);
  // Cancelar sólo una deja las demás; cancelar «ésta y las que siguen» se lleva el resto.
  const segunda = C.reservasDelDia('2027-07-13', a(1, 10)).find((x) => x.nombre === 'Clase de los martes');
  const hecho = C.cancelar({ id: segunda.id, motivo: 'Se acabó la clase', serie: true, usuario: CAJA });
  assert.equal(hecho.canceladasDeLaSerie, 1);
  assert.equal(C.buscarReserva(r.id).estado, 'reservada', 'la anterior no se toca');
  assert.equal(C.reservasDelDia('2027-07-27', a(1, 10)).filter((x) => x.estado === 'reservada').length, 0);
});

test('una pareja entra con el TORNEO empezado: juega contra todo su grupo, sin encimarse con nadie', () => {
  const t = T.crearTorneo({ nombre: 'Copa Tardía', fecha1: '2027-08-07', inicio1: h(12), minutos1: 20, fecha2: '2027-08-08',
    inicio2: h(10), minutos2: 25, canchas: [1, 2, 3], maxParejas: 8, cuota: 0, usuario: CAJA });
  T.agregarParejas({ id: t.id, usuario: CAJA, texto: Array.from({ length: 8 }, (_, i) => `Tar${i}A y Tar${i}B`).join('\n') });
  T.armarGrupos({ id: t.id, modo: 'nivel', usuario: CAJA });
  T.generarRol({ id: t.id, usuario: CAJA });
  T.empezarTorneo({ id: t.id, usuario: CAJA, ahora: new Date(2027, 7, 7, 12).getTime() });
  let x = T.buscarTorneo(t.id);
  for (const p of x.rol.partidos.filter((y) => y.turno === 1)) T.marcadorTorneo({ id: t.id, partidoId: p.id, puntosA: 11, puntosB: 4, usuario: CAJA });
  const antes = x.rol.partidos.length;
  assert.throws(() => T.altaTardia({ id: t.id, nombres: 'Tar0A y Nueva', usuario: CAJA }), /ya está en este/);
  const r = T.altaTardia({ id: t.id, nombres: 'Tarde Uno y Tarde Dos', grupo: 1, usuario: CAJA });
  x = r.torneo;
  const nueva = x.parejas.find((p) => p.jugador1 === 'Tarde Uno');
  const suyos = x.rol.partidos.filter((p) => p.a === nueva.id || p.b === nueva.id);
  assert.equal(suyos.length, 4, 'contra las 4 de su grupo');
  assert.equal(x.rol.partidos.length, antes + 4);
  assert.ok(suyos.every((p) => p.turno >= 2), 'nada en el turno que ya se jugó');
  // Nadie juega dos veces en un turno ni hay dos partidos en la misma cancha.
  for (const k of new Set(x.rol.partidos.map((p) => p.turno))) {
    const enTurno = x.rol.partidos.filter((p) => p.turno === k);
    const ids = enTurno.flatMap((p) => [p.a, p.b]);
    assert.equal(new Set(ids).size, ids.length, `turno ${k}: una pareja dos veces`);
    assert.equal(new Set(enTurno.map((p) => p.cancha)).size, enTurno.length, `turno ${k}: cancha repetida`);
  }
  assert.equal(x.maxParejas, 9, 'el cupo creció con ella');
});

test('una pareja entra con la LIGA empezada: un partido por jornada, y jornadas nuevas si no alcanzan', () => {
  const L = T.crearTorneo({ nombre: 'Liga con alta', tipo: 'liga', fecha1: '2027-09-07', inicio1: h(19), minutos1: 30,
    canchas: [1, 2, 3], maxParejas: 6, cuota: 0, ligaCada: 7, ligaVueltas: 1, ligaLiguilla: 4, usuario: CAJA });
  T.agregarParejas({ id: L.id, usuario: CAJA, texto: Array.from({ length: 6 }, (_, i) => `Alta${i}A y Alta${i}B`).join('\n') });
  T.armarGrupos({ id: L.id, modo: 'nivel', usuario: CAJA });
  let x = T.generarRol({ id: L.id, usuario: CAJA });
  const jornadasAntes = x.rol.jornadas;                    // 5
  T.empezarTorneo({ id: L.id, usuario: CAJA, ahora: new Date(2027, 8, 7, 19).getTime() });
  for (const p of T.buscarTorneo(L.id).rol.partidos.filter((y) => y.jornada === 1)) T.marcadorTorneo({ id: L.id, partidoId: p.id, puntosA: 11, puntosB: 5, usuario: CAJA });
  const r = T.altaTardia({ id: L.id, nombres: 'Nueva Uno y Nueva Dos', usuario: CAJA });
  x = r.torneo;
  const nueva = x.parejas.find((p) => p.jugador1 === 'Nueva Uno');
  const suyos = x.rol.partidos.filter((p) => p.a === nueva.id || p.b === nueva.id);
  assert.equal(suyos.length, 6);
  assert.ok(suyos.every((p) => p.jornada >= 2), 'no se le pone nada en la jornada ya jugada');
  assert.equal(new Set(suyos.map((p) => p.jornada)).size, 6, 'un partido por jornada');
  assert.equal(x.rol.jornadas, jornadasAntes + 2, 'jornadas 2 a 7: dos nuevas al final');
  assert.equal(r.alta.jornadasNuevas, 2);
  // Las canchas de las jornadas nuevas y de la liguilla recorrida quedaron apartadas.
  const apartadas = (f) => C.reservasDelDia(f, Date.now()).filter((q) => q.torneoId === L.id && q.estado === 'reservada').length;
  const ultima = x.rol.lista.filter((k) => k.jornada === x.rol.jornadas)[0].fecha;
  assert.equal(apartadas(ultima), 3);
  assert.ok(x.horario.dia2.fecha > ultima, 'la liguilla va después de la última jornada');
  assert.equal(apartadas(x.horario.dia2.fecha), 3);
});

test('si el bar cierra de madrugada, un torneo puede acabar después de la medianoche; si no, se rechaza', () => {
  const armar = (nombre, fecha) => {
    const t = T.crearTorneo({ nombre, fecha1: fecha, inicio1: h(21), minutos1: 30, fecha2: null,
      canchas: [1], maxParejas: 6, cuota: 0, usuario: CAJA });
    T.agregarParejas({ id: t.id, usuario: CAJA, texto: Array.from({ length: 6 }, (_, i) => `${nombre}${i}A y ${nombre}${i}B`).join('\n') });
    T.guardarTorneo({ id: t.id, grupos: 2, usuario: CAJA });
    T.armarGrupos({ id: t.id, modo: 'nivel', usuario: CAJA });
    return t;
  };
  // 6 partidos en una cancha desde las 21:00, de 30 min: los grupos acaban a las 24:00 y las copas se pasan.
  const uno = armar('Noche', '2027-10-02');
  assert.throws(() => T.generarRol({ id: uno.id, usuario: CAJA }), /madrugada/);
  C.guardarConfig({ config: { ...C.leerConfig(), cierra: 30 * 60 }, usuario: CAJA });
  const x = T.generarRol({ id: uno.id, usuario: CAJA });
  assert.ok(x.horario.dia2.fin > 24 * 60, 'las copas acaban de madrugada');
  const res = C.reservasDelDia('2027-10-02', Date.now()).filter((q) => q.torneoId === uno.id);
  assert.ok(res.some((q) => q.fin > 24 * 60), 'y sus canchas quedan apartadas hasta esa hora, en la misma noche');
  C.guardarConfig({ config: { ...C.leerConfig(), cierra: 24 * 60 }, usuario: CAJA });
});

/* ── Retas donde se organizan solos (30-nov-2026) ──────────────────────── */

test('reta libre: no lleva rondas, empieza con quien llegó, y los partidos se anotan cuando los dictan', () => {
  const r = R.crearReta({ fecha: '2026-12-13', inicio: h(8), fin: h(10), canchas: [1, 2], max: 12, precio: 15000,
    organiza: 'libre', marcadores: true, usuario: CAJA, ahora: a(1, 10) });
  assert.equal(r.organiza, 'libre');
  assert.match(r.textos.invitacion, /juegas todo lo que puedas de 8:00 a 10:00/);
  let x = R.guardarLista({ id: r.id, texto: chat(['Ana: yo', 'Beto: yo', 'Caro: yo', 'Dani: yo']), usuario: CAJA }).reta;
  assert.throws(() => R.empezarReta({ id: r.id, usuario: CAJA }), /no llega nadie/);
  for (const j of x.jugadores) R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  assert.throws(() => R.armarRondas({ id: r.id, usuario: CAJA }), /se organizan solos/);
  x = R.empezarReta({ id: r.id, usuario: CAJA, ahora: a(13, 8) });
  assert.equal(x.estado, 'jugando');
  assert.equal(x.llegaron, 4, 'las cuentas se abrieron igual que siempre');
  assert.equal(R.buscarReta(r.id, a(13, 8, 10)).cronometro.segundos, 600);
  x = R.anotarPartido({ id: r.id, equipo1: ['Ana', 'Beto'], equipo2: ['Caro', 'Dani'], puntos1: 11, puntos2: 7, cancha: 2, usuario: CAJA });
  assert.equal(x.partidosLibres.length, 1);
  assert.equal(x.tabla.find((f) => f.nombre === 'Ana').ganados, 1);
  assert.throws(() => R.anotarPartido({ id: r.id, equipo1: ['Ana'], equipo2: ['Fantasma'], puntos1: 11, puntos2: 2, usuario: CAJA }), /no está en la lista/);
  assert.throws(() => R.anotarPartido({ id: r.id, equipo1: ['Ana', 'Beto'], equipo2: ['Ana', 'Dani'], puntos1: 11, puntos2: 2, usuario: CAJA }), /dos veces/);
  // La tele enseña «juego libre» con el último partido, sin dinero.
  const tele = R.tablero(a(13, 8, 20)).reta;
  assert.equal(tele.organiza, 'libre');
  assert.equal(tele.ronda.partidos.length, 1);
  assert.equal(tele.siguiente, null);
  x = R.quitarPartido({ id: r.id, partidoId: x.partidosLibres[0].id, usuario: CAJA });
  assert.equal(x.partidosLibres.length, 0);
  assert.equal(R.cerrarReta({ id: r.id, usuario: CAJA }).estado, 'cerrada');
});

test('reta libre sin marcadores: sólo lista, llegadas y cuentas', () => {
  const r = R.crearReta({ fecha: '2026-12-14', inicio: h(8), fin: h(10), canchas: [1], max: 12, precio: 10000,
    organiza: 'libre', marcadores: false, usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['Uno: yo', 'Dos: yo']), usuario: CAJA }).reta;
  for (const j of x.jugadores) x = R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  x = R.empezarReta({ id: r.id, usuario: CAJA });
  assert.equal(x.marcadores, false);
  assert.throws(() => R.anotarPartido({ id: r.id, equipo1: ['Uno'], equipo2: ['Dos'], puntos1: 11, puntos2: 2, usuario: CAJA }), /sin marcadores/);
  assert.ok(x.jugadores.every((j) => j.cuentaId && j.precio === 10000));
});

test('una reta normal sigue igual, y la raya de una lista pegada no queda en el nombre', () => {
  const r = R.crearReta({ fecha: '2026-12-15', inicio: h(8), fin: h(10), canchas: [1], max: 12, organiza: 'resta', usuario: CAJA, ahora: a(1, 10) });
  assert.equal(r.organiza, 'resta');
  assert.equal(r.marcadores, true);
  const x = R.guardarLista({ id: r.id, texto: '1. - Oscar González\n2. - Carlos Ruiz.\n3. • Jesus R.', usuario: CAJA }).reta;
  assert.deepEqual(x.jugadores.map((j) => j.nombre), ['Oscar González', 'Carlos Ruiz', 'Jesus R.']);
});

/* ── Las canchas en vivo de una reta (30-nov-2026) ─────────────────────── */

test('canchas en vivo: poner, intercambiar, puntos con − y ＋, terminar y decidir quién se queda', () => {
  const r = R.crearReta({ fecha: '2026-12-16', inicio: h(8), fin: h(10), canchas: [1, 2], max: 12, precio: 15000,
    organiza: 'libre', marcadores: true, usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['V1: yo', 'V2: yo', 'V3: yo', 'V4: yo', 'V5: yo', 'V6: yo']), usuario: CAJA }).reta;
  for (const j of x.jugadores) R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  x = R.empezarReta({ id: r.id, usuario: CAJA, ahora: a(16, 8) });
  assert.deepEqual(x.vivo.fila, ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'], 'todos esperan, por orden de llegada');
  const mover = (c) => R.moverVivo({ id: r.id, usuario: CAJA, ahora: a(16, 8, 5), ...c }).reta;
  x = mover({ accion: 'acomodar' });
  assert.deepEqual(x.vivo.canchas[0].lugares, ['V1', 'V2', 'V3', 'V4']);
  assert.deepEqual(x.vivo.canchas[1].lugares, ['V5', null, 'V6', null], 'con 2 que sobran: 1 contra 1, uno de cada lado');
  // Intercambiar a dos de canchas distintas, y poner a uno en un lugar libre.
  x = mover({ accion: 'cambiar', a: 'V4', b: 'V5' });
  assert.equal(x.vivo.canchas[0].lugares[3], 'V5');
  assert.equal(x.vivo.canchas[1].lugares[0], 'V4');
  x = mover({ accion: 'poner', nombre: 'V6', cancha: 2, lugar: 2 });
  assert.deepEqual(x.vivo.canchas[1].lugares, ['V4', null, 'V6', null]);
  // Puntos: no bajan de cero.
  x = mover({ accion: 'punto', cancha: 1, lado: 0, delta: -1 });
  assert.deepEqual(x.vivo.canchas[0].p, [0, 0]);
  for (let i = 0; i < 11; i++) x = mover({ accion: 'punto', cancha: 1, lado: 0, delta: 1 });
  for (let i = 0; i < 6; i++) x = mover({ accion: 'punto', cancha: 1, lado: 1, delta: 1 });
  assert.deepEqual(x.vivo.canchas[0].p, [11, 6]);
  // Termina: se anota el partido y se quedan los que ganaron (V1 y V2).
  x = mover({ accion: 'terminar', cancha: 1, quedan: 'ganadores' });
  assert.deepEqual(x.vivo.canchas[0].lugares, ['V1', 'V2', null, null]);
  assert.deepEqual(x.vivo.canchas[0].p, [0, 0]);
  assert.deepEqual(x.vivo.fila, ['V3', 'V5'], 'los que perdieron pasan al final de la fila');
  assert.equal(x.partidosLibres.length, 1);
  assert.equal(x.tabla.find((f) => f.nombre === 'V1').ganados, 1);
  // «Le toca primero»: ellos deciden el orden.
  x = mover({ accion: 'sigue', nombre: 'V5' });
  assert.deepEqual(x.vivo.fila, ['V5', 'V3']);
  // Quien se va deja su lugar solo; la tele ve las canchas y quién sigue, sin dinero.
  R.seFue({ id: r.id, jugadorId: x.jugadores.find((j) => j.nombre === 'V2').id, usuario: CAJA });
  x = R.buscarReta(r.id);
  assert.deepEqual(x.vivo.canchas[0].lugares, ['V1', null, null, null]);
  const tele = R.tablero(a(16, 8, 30)).reta;
  assert.equal(tele.vivo.canchas.length, 2);
  assert.deepEqual(tele.vivo.fila, ['V5', 'V3']);
  assert.ok(!JSON.stringify(tele).includes('precio') && !JSON.stringify(tele).includes('cuenta'));
  assert.throws(() => mover({ accion: 'poner', nombre: 'Colado', cancha: 1, lugar: 1 }), /no está en la reta/);
});

test('canchas en vivo en una reta con rondas: marcador con ＋ y cambiar a un jugador por el que descansa', () => {
  const r = R.crearReta({ fecha: '2026-12-17', inicio: h(8), fin: h(10), canchas: [1], max: 12, precio: 15000, organiza: 'resta', usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['R1: yo', 'R2: yo', 'R3: yo', 'R4: yo', 'R5: yo']), usuario: CAJA }).reta;
  for (const j of x.jugadores) R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  R.armarRondas({ id: r.id, usuario: CAJA });
  x = R.empezarReta({ id: r.id, usuario: CAJA, ahora: a(17, 8) });
  const p = x.rondas[0].partidos[0], descansa = x.rondas[0].descansan[0], sale = p.equipo1[0];
  x = R.moverVivo({ id: r.id, accion: 'cambiar', a: sale, b: descansa, ronda: 1, usuario: CAJA }).reta;
  assert.equal(x.rondas[0].partidos[0].equipo1[0], descansa);
  assert.deepEqual(x.rondas[0].descansan, [sale]);
  x = R.moverVivo({ id: r.id, accion: 'punto', partidoId: p.id, lado: 1, delta: 1, ronda: 1, usuario: CAJA }).reta;
  assert.deepEqual([x.rondas[0].partidos[0].puntos1, x.rondas[0].partidos[0].puntos2], [0, 1]);
  assert.throws(() => R.moverVivo({ id: r.id, accion: 'terminar', cancha: 1, usuario: CAJA }), /lo demás lo arma RESTA/);
});

/* ── Que jueguen todos: 3 canchas, 1 contra 1 y ajustes (30-nov-2026) ──── */

test('reta de 7 con 3 canchas: un 2 contra 2 y un 1 contra 1; se mete al que descansa en la cancha libre', () => {
  const r = R.crearReta({ fecha: '2026-12-18', inicio: h(8), fin: h(10), canchas: [1, 2, 3], max: 18, precio: 15000, organiza: 'resta', usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['S1: yo', 'S2: yo', 'S3: yo', 'S4: yo', 'S5: yo', 'S6: yo', 'S7: yo']), usuario: CAJA }).reta;
  for (const j of x.jugadores) R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  x = R.armarRondas({ id: r.id, usuario: CAJA });
  const ronda1 = x.rondas[0];
  assert.deepEqual(ronda1.partidos.map((p) => `${p.equipo1.length}v${p.equipo2.length}`), ['2v2', '1v1']);
  assert.equal(ronda1.descansan.length, 1);
  // La cancha 3 quedó libre: caja mete al que descansa (contra nadie todavía) y lo regresa a la banca.
  const quien = ronda1.descansan[0];
  x = R.moverVivo({ id: r.id, accion: 'poner', nombre: quien, cancha: 3, lugar: 0, ronda: 1, usuario: CAJA }).reta;
  assert.deepEqual(x.rondas[0].partidos.find((p) => p.cancha === 3).equipo1, [quien]);
  assert.deepEqual(x.rondas[0].descansan, []);
  assert.throws(() => R.moverVivo({ id: r.id, accion: 'punto', partidoId: x.rondas[0].partidos.find((p) => p.cancha === 3).id, lado: 0, delta: 1, ronda: 1, usuario: CAJA }), /Falta gente/);
  x = R.moverVivo({ id: r.id, accion: 'sacar', nombre: quien, ronda: 1, usuario: CAJA }).reta;
  assert.equal(x.rondas[0].partidos.find((p) => p.cancha === 3), undefined, 'el partido vacío se quita');
  assert.deepEqual(x.rondas[0].descansan, [quien]);
  // Sin 1 contra 1: un solo partido y descansan tres.
  x = R.ajustarReta({ id: r.id, singles: false, usuario: CAJA }).reta;
  assert.equal(x.rondas[0].partidos.length, 1);
  assert.equal(x.rondas[0].descansan.length, 3);
});

test('ajustes de la reta: agregar y quitar canchas mueve lo apartado en la agenda', () => {
  const r = R.crearReta({ fecha: '2026-12-19', inicio: h(8), fin: h(10), canchas: [1], max: 18, usuario: CAJA, ahora: a(1, 10) });
  C.crearReserva({ fecha: '2026-12-19', cancha: 3, inicio: h(9), fin: h(10), nombre: 'Ocupa la 3', usuario: CAJA, ahora: a(1, 10) });
  assert.throws(() => R.ajustarReta({ id: r.id, canchas: [1, 3], usuario: CAJA }), /Ocupa la 3/);
  let x = R.ajustarReta({ id: r.id, canchas: [1, 2], max: 10, usuario: CAJA }).reta;
  assert.deepEqual(x.canchas, [1, 2]);
  assert.equal(x.max, 10);
  const apartadas = () => C.reservasDelDia('2026-12-19', a(1, 10)).filter((q) => q.retaId === r.id && q.estado === 'reservada').map((q) => q.cancha).sort();
  assert.deepEqual(apartadas(), [1, 2]);
  x = R.ajustarReta({ id: r.id, canchas: [2], usuario: CAJA }).reta;
  assert.deepEqual(apartadas(), [2], 'la cancha 1 quedó libre para rentar');
});

/* ── Retas sin rondas ni reloj (30-nov-2026) ────────────────────────────── */

test('reta sin rondas: acomodar la pone en juego sola, y un partido sin marcador queda en el historial sin contar', () => {
  const r = R.crearReta({ fecha: '2026-12-20', inicio: h(8), fin: h(10), canchas: [1, 2, 3], max: 18, precio: 15000,
    organiza: 'libre', usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['L1: yo', 'L2: yo', 'L3: yo', 'L4: yo']), usuario: CAJA }).reta;
  for (const j of x.jugadores) R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  assert.equal(R.buscarReta(r.id).estado, 'abierta');
  x = R.moverVivo({ id: r.id, accion: 'acomodar', usuario: CAJA, ahora: a(20, 8) }).reta;
  assert.equal(x.estado, 'jugando', 'sin botón de empezar: al acomodar ya está en juego');
  x = R.moverVivo({ id: r.id, accion: 'terminar', cancha: 1, quedan: 'nadie', usuario: CAJA }).reta;
  assert.equal(x.partidosLibres.length, 1);
  assert.equal(x.partidosLibres[0].puntos1, null, 'no usaron ＋: queda sin resultado');
  assert.equal(x.tabla.length, 0, 'y no cuenta en la tabla');
  assert.deepEqual(x.vivo.fila, ['L1', 'L2', 'L3', 'L4']);
});

test('«que RESTA los acomode» con 7 y 3 canchas: un 2 contra 2, un 1 contra 1 y espera uno (nunca 2 contra 1)', () => {
  const r = R.crearReta({ fecha: '2026-12-21', inicio: h(8), fin: h(10), canchas: [1, 2, 3], max: 18, precio: 15000,
    organiza: 'libre', usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['A1: yo', 'A2: yo', 'A3: yo', 'A4: yo', 'A5: yo', 'A6: yo', 'A7: yo']), usuario: CAJA }).reta;
  for (const j of x.jugadores) R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  x = R.moverVivo({ id: r.id, accion: 'acomodar', usuario: CAJA }).reta;
  const lados = x.vivo.canchas.map((c) => [c.lugares.slice(0, 2).filter(Boolean).length, c.lugares.slice(2).filter(Boolean).length].join('v'));
  assert.deepEqual(lados, ['2v2', '1v1', '0v0']);
  assert.deepEqual(x.vivo.fila, ['A7']);
});

test('la tele: enseña la reta de su botón, y si hoy no hay reta, la que está en juego aunque sea de otra fecha', () => {
  // Hoy (para la prueba) es el 29-nov; la reta es del 6-dic y ya la están jugando.
  const hoy = new Date(2026, 10, 29, 23, 13).getTime();
  const r = R.crearReta({ fecha: '2026-12-06', inicio: h(14), fin: h(17), canchas: [1, 2, 3], max: 18, precio: 15000,
    organiza: 'libre', titulo: 'Reta del 6', usuario: CAJA, ahora: a(1, 10) });
  const x = R.guardarLista({ id: r.id, texto: chat(['T1: yo', 'T2: yo', 'T3: yo', 'T4: yo', 'T5: yo']), usuario: CAJA }).reta;
  for (const j of x.jugadores) R.llego({ id: r.id, jugadorId: j.id, usuario: CAJA });
  R.moverVivo({ id: r.id, accion: 'acomodar', usuario: CAJA, ahora: hoy });
  const t = R.tablero(hoy).reta;
  assert.equal(t?.titulo, 'Reta del 6', 'no hay reta hoy: enseña la que está en juego');
  assert.match(t.fechaTexto, /6 de diciembre/);
  assert.deepEqual(t.vivo.fila, ['T5']);
  // Con ?reta=N, siempre ésa.
  assert.equal(R.tablero(hoy, r.id).reta.titulo, 'Reta del 6');
  R.cerrarReta({ id: r.id, usuario: CAJA });
});

test('la lista numerada de parejas: «A y B» son dos personas, y dos anotados pegados en un renglón se separan', async () => {
  const { leerChat } = await import('../nucleo/retas.js');
  const t = ['1.- Erika Toral y Omar López', '2.- Majo Vega e Isaac Luz',
    '18.- Mariana Ruiz y Arturo Cordera19.- Begoña Garcia y Mariano Martinez'].join('\n');
  const r = leerChat(t, { formato: 'parejas', max: 36 });
  assert.deepEqual(r.dentro.map((j) => [j.nombre, j.pareja]), [
    ['Erika Toral', 'Omar López'], ['Majo Vega', 'Isaac Luz'],
    ['Mariana Ruiz', 'Arturo Cordera'], ['Begoña Garcia', 'Mariano Martinez'],
  ]);
  // Cada pareja ocupa dos lugares: con cupo de 6 personas entran 3 parejas.
  assert.equal(r.personas, 8);
  const corto = leerChat(t, { formato: 'parejas', max: 6 });
  assert.equal(corto.dentro.length, 3);
  assert.equal(corto.espera[0].nombre, 'Begoña Garcia');
  // En individual, cada quien es un jugador.
  assert.equal(leerChat(t, { formato: 'individual', max: 36 }).dentro.length, 8);
});
