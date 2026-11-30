/**
 * PRUEBAS · REVISIÓN DE TORNEOS, LIGAS Y RANKING ANTES DE PRODUCCIÓN (2.1.6)
 * ─────────────────────────────────────────────────────────────────────────────
 * Cada prueba es una falla que se encontró jugando torneos como en el bar, y
 * que fallaba antes del arreglo:
 *
 *  · Copas con grupos de distinto tamaño: pasaba a Oro el equivocado.
 *  · Una pareja que se retira esperando a su rival se quedaba en la llave.
 *  · Mover un partido a un turno nuevo antes de empezar no apartaba ese turno.
 *  · «Rehacer lo que falta» encimaba partidos (con un retiro, o tras «◀»).
 *  · Tras un retiro no se podía usar el hueco que dejaba.
 *  · Premios por % en una liga sin liguilla: $0.
 *  · «Por cobrar» lo calculaba la pantalla, y contaba las cortesías.
 *  · Ranking: el unido salía con el nombre del alias, el empate en puntos no
 *    respetaba el nivel que se enseña, y el suplente se llevaba el trofeo.
 *  · Un juego en tiempo libre no frenaba apartar su cancha para el torneo.
 *  · Una tablet podía mandar la hora («ahora») y mover el reloj del torneo.
 *  · La tele sin PIN enseñaba el teléfono de quien se inscribió con su número.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-revision-216-torneos-'));
process.env.RESTA_DATOS = CARPETA;

let cerrarBase, T, C, K, N, NR, cuentas, CAJA, abrirSesion;
const h = (hh, mm = 0) => hh * 60 + mm;

before(async () => {
  const con = await import('../datos/conexion.js');
  cerrarBase = con.cerrarBase;
  T = await import('../datos/repos/torneos.js');
  C = await import('../datos/repos/canchas.js');
  K = await import('../datos/repos/ranking.js');
  N = await import('../nucleo/torneos.js');
  NR = await import('../nucleo/ranking.js');
  cuentas = await import('../datos/repos/cuentas.js');
  const U = await import('../datos/repos/usuarios.js');
  abrirSesion = U.abrirSesion;
  con.abrirBase({ silencioso: true });
  CAJA = U.crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });
});

after(() => { cerrarBase(); rmSync(CARPETA, { recursive: true, force: true }); });

/* ── Ayudas ────────────────────────────────────────────────────────────── */

/** Un torneo con sus parejas inscritas y en grupos (por nivel). */
function armado(nombre, fecha1, parejas, extra = {}) {
  const t = T.crearTorneo({ nombre, fecha1, inicio1: h(12), minutos1: 20, fecha2: null, canchas: [1, 2, 3],
    maxParejas: Math.max(6, parejas.length), cuota: 0, usuario: CAJA, ...extra });
  T.agregarParejas({ id: t.id, usuario: CAJA, texto: parejas.join('\n') });
  T.armarGrupos({ id: t.id, modo: 'nivel', usuario: CAJA });
  return t.id;
}

const nombres = (prefijo, n) => Array.from({ length: n }, (_, i) => `${prefijo}${i}A y ${prefijo}${i}B`);

/** Un torneo con los grupos puestos a mano, con el rol hecho y empezado. */
function conGrupos(nombre, fecha1, grupos) {
  const todas = grupos.flat();
  const t = T.crearTorneo({ nombre, fecha1, inicio1: h(12), minutos1: 20, fecha2: null, canchas: [1, 2, 3],
    maxParejas: Math.max(6, todas.length), cuota: 0, usuario: CAJA });
  T.agregarParejas({ id: t.id, usuario: CAJA, texto: todas.join('\n') });
  T.guardarTorneo({ id: t.id, grupos: grupos.length, usuario: CAJA });
  for (const p of T.buscarTorneo(t.id).parejas) {
    const g = grupos.findIndex((lista) => lista.includes(p.nombre));
    T.editarPareja({ id: t.id, parejaId: p.id, grupo: g + 1, usuario: CAJA });
  }
  T.generarRol({ id: t.id, usuario: CAJA });
  const [a, m, d] = fecha1.split('-').map(Number);
  T.empezarTorneo({ id: t.id, usuario: CAJA, ahora: new Date(a, m - 1, d, 12).getTime() });
  return t.id;
}

/** El partido entre dos parejas (por el primer nombre), con la ganadora 11–5. */
function gana(id, ganadora, perdedora) {
  const x = T.buscarTorneo(id);
  const q = (j1) => x.parejas.find((p) => p.jugador1 === j1).id;
  const g = q(ganadora), pe = q(perdedora);
  const p = x.rol.partidos.find((z) => (z.a === g && z.b === pe) || (z.a === pe && z.b === g));
  T.marcadorTorneo({ id, partidoId: p.id, puntosA: p.a === g ? 11 : 5, puntosB: p.a === g ? 5 : 11, usuario: CAJA });
}

/** Todos los marcadores de los grupos que falten, y los empates a mano. */
function jugarGrupos(id) {
  for (const p of T.buscarTorneo(id).rol.partidos.filter((x) => !x.jugado)) {
    T.marcadorTorneo({ id, partidoId: p.id, puntosA: 11, puntosB: (p.id * 7) % 10, usuario: CAJA });
  }
  for (const g of T.buscarTorneo(id).rol.tablas) {
    const e = g.filas.filter((f) => f.empate);
    if (e.length) T.desempatar({ id, orden: e.map((f) => f.id), usuario: CAJA });
  }
}

/** Ninguna cancha con dos partidos en un turno, ni una pareja jugando dos (los regalados no se juegan). */
function sinEncimados(rol) {
  for (const k of rol.lista) {
    const canchas = k.partidos.map((p) => p.cancha);
    assert.equal(new Set(canchas).size, canchas.length, `turno ${k.numero}: dos partidos en la misma cancha`);
    const ids = k.partidos.filter((p) => !p.wo).flatMap((p) => [p.a, p.b]);
    assert.equal(new Set(ids).size, ids.length, `turno ${k.numero}: una pareja en dos partidos`);
  }
}

const apartadas = (fecha, id) => C.reservasDelDia(fecha, Date.now())
  .filter((r) => r.torneoId === id && r.estado === 'reservada').sort((x, y) => x.inicio - y.inicio || x.cancha - y.cancha);

/* ── Las copas ─────────────────────────────────────────────────────────── */

test('copas con grupos de distinto tamaño: un 2–1 del grupo de 4 le gana el lugar a un 2–2 del grupo de 5', () => {
  // 14 parejas = grupos de 5, 5 y 4: a Oro van los 1.º, los 2.º y dos de los tres 3.º.
  const f = (id, lugar, ganados, jugados, dif, pf) => ({ id, nombre: id, lugar, ganados, jugados, dif, pf });
  const tablas = [
    { numero: 1, filas: [f('A1', 1, 4, 4, 20, 44), f('A2', 2, 3, 4, 10, 40), f('A3', 3, 2, 4, 14, 40)] },
    { numero: 2, filas: [f('B1', 1, 4, 4, 18, 44), f('B2', 2, 3, 4, 9, 40), f('B3', 3, 2, 4, 13, 40)] },
    { numero: 3, filas: [f('C1', 1, 3, 3, 20, 33), f('C2', 2, 2, 3, 8, 30), f('C3', 3, 2, 3, 12, 30)] },
  ];
  const c = N.clasificar(tablas, { oro: 8, plata: 1, bronce: 0 });
  // C3 ganó 2 de 3 (67 %); A3 y B3, 2 de 4 (50 %). A secas, A3 y B3 tenían
  // más diferencia (jugaron un partido más) y C3 se iba a Plata.
  assert.ok(c.oro.some((x) => x.id === 'C3'), 'el 3.º del grupo chico va a Oro');
  assert.deepEqual(c.plata.map((x) => x.id), ['B3']);
  // Con grupos iguales no cambia nada: el orden de siempre.
  const iguales = [1, 2].map((g) => ({ numero: g, filas: [f(`${g}a`, 1, 3, 3, 10 + g, 33), f(`${g}b`, 2, 1, 3, -g, 20)] }));
  assert.deepEqual(N.clasificar(iguales, { oro: 4, plata: 0, bronce: 0 }).oro.map((x) => x.id), ['2a', '1a', '1b', '2b']);
});

let copa;   // el torneo de 8 parejas con las copas armadas, para las dos que siguen

test('se retira la pareja que ya esperaba en la final: su rival pasa solo, sin inventar marcador', () => {
  copa = armado('Retiro en la final', '2027-02-06', nombres('Rf', 8), { fecha2: '2027-02-07', inicio2: h(10), minutos2: 25 });
  T.generarRol({ id: copa, usuario: CAJA });
  T.empezarTorneo({ id: copa, usuario: CAJA, ahora: new Date(2027, 1, 6, 12).getTime() });
  jugarGrupos(copa);
  T.armarCopas({ id: copa, usuario: CAJA });
  T.empezarCopas({ id: copa, usuario: CAJA, ahora: new Date(2027, 1, 7, 10).getTime() });
  let x = T.buscarTorneo(copa);
  const [semi1, semi2] = x.copas.llaves[0].rondas[0].partidos;
  T.marcadorTorneo({ id: copa, partidoId: semi1.id, puntosA: 11, puntosB: 2, usuario: CAJA });
  const fuera = semi1.a;
  // Ganó su semifinal y se lesionó: se retira antes de saber contra quién es la final.
  T.retirarPareja({ id: copa, parejaId: fuera, usuario: CAJA });
  x = T.marcadorTorneo({ id: copa, partidoId: semi2.id, puntosA: 11, puntosB: 5, usuario: CAJA });
  let final = x.copas.llaves[0].rondas[1].partidos[0];
  assert.ok(final.jugado && final.wo, 'la final se da por ganada al que llegó');
  assert.equal(final.ganador, semi2.a);
  assert.equal(x.copas.llaves[0].campeon, x.parejas.find((p) => p.id === semi2.a).nombre);
  // Si se corrige la semifinal, el regalo pasa al nuevo ganador (antes: «ya se jugó»).
  x = T.marcadorTorneo({ id: copa, partidoId: semi2.id, puntosA: 4, puntosB: 11, usuario: CAJA });
  final = x.copas.llaves[0].rondas[1].partidos[0];
  assert.ok(final.wo && final.ganador === semi2.b);
  // La final regalada no cuenta en el ranking de nadie.
  const enFinal = K.ranking().filter((j) => j.historial.some((e) => e.etapa === 'Copa Oro · final'));
  assert.equal(enFinal.length, 0);
  // Y en la tele no sale pendiente con la pareja que se fue.
  const tele = T.tableroTorneo(copa).torneo.llaves[0].rondas[1].partidos[0];
  assert.ok(tele.jugado);
});

test('el trofeo es de quien jugó la final, no del suplente anotado después', () => {
  let x = T.buscarTorneo(copa);
  const plata = x.copas.llaves[1];
  for (const p of plata.rondas[0].partidos) T.marcadorTorneo({ id: copa, partidoId: p.id, puntosA: 11, puntosB: 3, usuario: CAJA });
  x = T.buscarTorneo(copa);
  const final = x.copas.llaves[1].rondas[1].partidos[0];
  T.marcadorTorneo({ id: copa, partidoId: final.id, puntosA: 11, puntosB: 6, usuario: CAJA });
  const campeona = T.buscarTorneo(copa).parejas.find((p) => p.id === final.a);
  T.editarPareja({ id: copa, parejaId: campeona.id, jugador2: 'Suplente Tardío', suplente: true, usuario: CAJA });
  const rk = K.ranking();
  assert.ok(!rk.find((j) => j.nombre === 'Suplente Tardío')?.trofeos.length, 'el suplente no jugó la final');
  assert.equal(rk.find((j) => j.nombre === campeona.jugador2).trofeos.length, 1, 'el que la jugó conserva su trofeo');
});

/* ── El rol: mover y rehacer ───────────────────────────────────────────── */

test('mover un partido a un turno nuevo ANTES de empezar aparta ese turno y recorre las copas', () => {
  const id = armado('Mover antes', '2027-02-13', nombres('Mv', 8), { inicio1: h(16) });
  let x = T.generarRol({ id, usuario: CAJA });
  const total = x.rol.turnos;
  x = T.moverPartido({ id, partidoId: x.rol.partidos[0].id, turno: total + 1, cancha: 1, usuario: CAJA });
  const fin1 = h(16) + (total + 1) * 20;
  const grupos = apartadas('2027-02-13', id).filter((r) => r.inicio === h(16));
  assert.ok(grupos.length && grupos.every((r) => r.fin === fin1), 'el último turno queda apartado');
  const copas = apartadas('2027-02-13', id).filter((r) => r.inicio !== h(16));
  assert.ok(copas.length && copas.every((r) => r.inicio === fin1), 'las copas del mismo día empiezan al acabar los grupos');
});

test('antes de empezar, mover un partido a un turno que se pasa del cierre se rechaza', () => {
  // 6 parejas en 3 turnos de 20 desde las 23:00: los grupos acaban justo a las 24:00.
  const id = armado('Mover tarde', '2027-02-20', nombres('Mt', 6), { inicio1: h(23), fecha2: '2027-02-21', inicio2: h(10), minutos2: 25 });
  const x = T.generarRol({ id, usuario: CAJA });
  assert.equal(h(23) + x.rol.turnos * 20, 24 * 60);
  assert.throws(() => T.moverPartido({ id, partidoId: x.rol.partidos[0].id, turno: x.rol.turnos + 1, cancha: 1, usuario: CAJA }), /medianoche|cierran/);
});

test('rehacer lo que falta tras un retiro: nada encimado en la misma cancha', () => {
  const id = armado('Rehacer con retiro', '2027-03-13', nombres('Rr', 8));
  T.generarRol({ id, usuario: CAJA });
  T.empezarTorneo({ id, usuario: CAJA, ahora: new Date(2027, 2, 13, 12).getTime() });
  let x = T.buscarTorneo(id);
  for (const p of x.rol.lista[0].partidos) T.marcadorTorneo({ id, partidoId: p.id, puntosA: 11, puntosB: 4, usuario: CAJA });
  // Se va una pareja que no jugó en el primer turno: sus tres partidos quedan regalados.
  const enT1 = new Set(x.rol.lista[0].partidos.flatMap((p) => [p.a, p.b]));
  const fuera = x.parejas.find((p) => !enT1.has(p.id));
  T.retirarPareja({ id, parejaId: fuera.id, usuario: CAJA });
  x = T.rehacerRol({ id, canchas: [1, 2], usuario: CAJA });
  sinEncimados(x.rol);
  assert.equal(x.rol.partidos.length, 12);
});

test('rehacer después de regresar un turno con «◀» no encima partidos sobre los ya jugados', () => {
  const id = armado('Rehacer tras regresar', '2027-03-20', nombres('Rg', 8));
  T.generarRol({ id, usuario: CAJA });
  T.empezarTorneo({ id, usuario: CAJA, ahora: new Date(2027, 2, 20, 12).getTime() });
  let x = T.buscarTorneo(id);
  for (const k of x.rol.lista.slice(0, 2)) for (const p of k.partidos) T.marcadorTorneo({ id, partidoId: p.id, puntosA: 11, puntosB: 4, usuario: CAJA });
  T.cambiarTurno({ id, delta: 1, usuario: CAJA, ahora: new Date(2027, 2, 20, 12, 20).getTime() });
  T.cambiarTurno({ id, delta: -1, usuario: CAJA, ahora: new Date(2027, 2, 20, 12, 21).getTime() });   // por error
  x = T.rehacerRol({ id, canchas: [1, 2], usuario: CAJA });
  sinEncimados(x.rol);
  // Lo jugado del turno 2 se quedó donde estaba.
  assert.ok(x.rol.lista[1].partidos.filter((p) => p.jugado).length === 3);
});

test('tras un retiro, el hueco se puede usar: el rival juega otro partido en ese turno', () => {
  // Grupos de 3: cada turno lleva un partido por grupo y la cancha 3 queda libre.
  const id = armado('Hueco del retiro', '2027-03-27', nombres('Hr', 6));
  T.generarRol({ id, usuario: CAJA });
  T.empezarTorneo({ id, usuario: CAJA, ahora: new Date(2027, 2, 27, 12).getTime() });
  let x = T.buscarTorneo(id);
  for (const p of x.rol.lista[0].partidos) T.marcadorTorneo({ id, partidoId: p.id, puntosA: 11, puntosB: 4, usuario: CAJA });
  const p1 = x.rol.lista[0].partidos[0];
  const grupo = x.grupos.find((g) => g.numero === p1.grupo).parejas.map((p) => p.id);
  const tercera = grupo.find((q) => q !== p1.a && q !== p1.b);
  T.retirarPareja({ id, parejaId: p1.a, usuario: CAJA });
  x = T.buscarTorneo(id);
  const regalado = x.rol.partidos.find((p) => p.wo && [p.a, p.b].includes(tercera));
  const suyo = x.rol.partidos.find((p) => !p.jugado && [p.a, p.b].includes(tercera) && [p.a, p.b].includes(p1.b));
  const libre = x.canchas.find((c) => !x.rol.partidos.some((p) => p.turno === regalado.turno && p.cancha === c));
  x = T.moverPartido({ id, partidoId: suyo.id, turno: regalado.turno, cancha: libre, usuario: CAJA });
  assert.equal(x.rol.partidos.find((p) => p.id === suyo.id).turno, regalado.turno);
});

/* ── El dinero ─────────────────────────────────────────────────────────── */

test('premios por porcentaje en una liga sin liguilla: son los lugares de la tabla, no $0', () => {
  const L = T.crearTorneo({ nombre: 'Liga sin liguilla', tipo: 'liga', fecha1: '2027-04-06', inicio1: h(19), minutos1: 30,
    canchas: [1, 2], maxParejas: 6, cuota: 100000, ligaCada: 7, ligaVueltas: 1, ligaLiguilla: 0, usuario: CAJA });
  const x = T.sugerirPremios({ id: L.id, pct: 50, usuario: CAJA });
  const total = Object.values(x.premios).flat().reduce((s, p) => s + p.monto, 0);
  assert.equal(total, 300000);                                   // la mitad de 6 × $1,000
  assert.deepEqual(x.premios.oro.map((p) => p.lugar), ['1.º', '2.º']);
  assert.ok(x.premios.oro[0].monto > x.premios.oro[1].monto);
  assert.equal(x.dineroLleno.premios, 300000);
});

test('«por cobrar» lo da el servidor y no cuenta una inscripción de cortesía', () => {
  const t = T.crearTorneo({ nombre: 'Por cobrar', fecha1: '2027-04-10', cuota: 120000, usuario: CAJA });
  const ps = T.agregarParejas({ id: t.id, texto: 'Pc1 y Pc2\nPc3 y Pc4\nPc5 y Pc6', usuario: CAJA }).torneo.parejas;
  const c1 = T.abrirCuentaPareja({ id: t.id, parejaId: ps[0].id, usuario: CAJA }).cuentaId;
  const l1 = cuentas.buscarCuenta(c1).items.find((l) => l.familia === 'torneos');
  cuentas.ponerCortesia({ cuentaId: c1, lineaId: l1.id, esCortesia: true, motivo: 'Patrocinio', usuario: CAJA });
  T.abrirCuentaPareja({ id: t.id, parejaId: ps[1].id, usuario: CAJA });
  const x = T.buscarTorneo(t.id);
  // La pantalla hacía (3 sin pagar) × $1,200 = $3,600; la de cortesía no debe nada.
  assert.equal(x.porCobrar, 240000);
});

/* ── El ranking ────────────────────────────────────────────────────────── */

test('ranking: con los mismos puntos va primero el de más nivel, el nivel que se enseña', () => {
  // 2026: Ana pierde (su nivel de toda la historia queda más abajo).
  const viejo = conGrupos('Ranking 2026', '2026-06-13', [
    ['Ana Equis y Otro Uno', 'Gana Uno y Gana Dos', 'Relleno Uno y Relleno Dos'],
    ['Carlos y Compa Uno', 'Pierde Uno y Pierde Dos', 'Relleno Tres y Relleno Cuatro'],
  ]);
  gana(viejo, 'Gana Uno', 'Ana Equis');
  gana(viejo, 'Carlos', 'Pierde Uno');
  // 2027: Ana y Zoe ganan un partido cada una: los mismos puntos del año.
  const nuevo = conGrupos('Ranking 2027', '2027-03-06', [
    ['Ana Equis y Bea Equis', 'Zeta Uno y Zeta Dos', 'Cero Uno y Cero Dos'],
    ['Zoe Ye y Yuri Ye', 'Wen Uno y Wen Dos', 'Carlos Luna y Compa Dos', 'Vic Uno y Vic Dos'],
  ]);
  gana(nuevo, 'Ana Equis', 'Zeta Uno');
  gana(nuevo, 'Zoe Ye', 'Wen Uno');
  gana(nuevo, 'Carlos Luna', 'Vic Uno');
  const rk = K.ranking({ desde: '2027-01-01' });
  const ana = rk.find((j) => j.nombre === 'Ana Equis'), zoe = rk.find((j) => j.nombre === 'Zoe Ye');
  assert.equal(ana.puntos, zoe.puntos);
  assert.ok(ana.nivel < zoe.nivel);
  assert.ok(zoe.lugar < ana.lugar, 'con los mismos puntos, primero el de más nivel');
  for (let i = 1; i < rk.length; i++) {
    assert.ok(rk[i - 1].puntos > rk[i].puntos || rk[i - 1].nivel >= rk[i].nivel, `${rk[i - 1].nombre} / ${rk[i].nombre}`);
  }
});

test('ranking: el unido sale con el nombre bueno y se le puede poner su nivel de inicio', () => {
  // En el núcleo: «Carlos» jugó primero, «Carlos Luna» después.
  const r = NR.calcularRanking([
    { fecha: '2026-11-01', tipo: 'reta', evento: 1, equipoA: ['Carlos'], equipoB: ['Beto'], puntosA: 11, puntosB: 3 },
    { fecha: '2026-11-08', tipo: 'reta', evento: 2, equipoA: ['Carlos Luna'], equipoB: ['Beto'], puntosA: 11, puntosB: 4 },
  ], [], {}, { carlos: 'carlos luna' });
  assert.equal(r.find((j) => j.clave === 'carlos luna').nombre, 'Carlos Luna');
  // Con la base (los torneos de la prueba de arriba): Rosendo une a «Carlos» con «Carlos Luna».
  const unido = K.unirJugadores({ clave: 'carlos', con: 'carlos luna', usuario: CAJA });
  assert.equal(unido.nombre, 'Carlos Luna');
  assert.equal(K.ranking().find((j) => j.clave === 'carlos luna').nombre, 'Carlos Luna');
  // Antes: «Sólo se pueden cambiar mayúsculas y acentos del nombre».
  const ficha = K.ajustarJugador({ clave: unido.clave, nombre: unido.nombre, estrellas: 4, usuario: CAJA });
  assert.equal(ficha.estrellasInicio, 4);
});

/* ── Las canchas y la hora ─────────────────────────────────────────────── */

test('un juego en tiempo libre que sigue en la cancha frena apartarla para el torneo', () => {
  // Desde las 4 en tiempo libre; a las 6:45 siguen jugando. El torneo es a las 7.
  C.jugarAhora({ cancha: 1, nombre: 'Siguen jugando', duracion: null, usuario: CAJA, ahora: new Date(2027, 5, 5, 16, 0).getTime() });
  const id = armado('Encima del tiempo libre', '2027-06-05', nombres('Tl', 6), { inicio1: h(19) });
  assert.throws(() => T.generarRol({ id, usuario: CAJA, ahora: new Date(2027, 5, 5, 18, 45).getTime() }), /ya está apartada/);
  // Otro día (sin nadie jugando ahora) sí se aparta.
  const otro = armado('Otro sábado', '2027-06-12', nombres('Ts', 6), { inicio1: h(19) });
  assert.ok(T.generarRol({ id: otro, usuario: CAJA, ahora: new Date(2027, 5, 5, 18, 45).getTime() }).rol);
});

test('la hora la pone la laptop: una tablet no puede mandar «ahora» al empezar', async () => {
  const { default: Fastify } = await import('fastify');
  const { registrarRutasTorneos } = await import('../servidor/rutas/torneos.js');
  const app = Fastify();
  registrarRutasTorneos(app);
  await app.ready();
  try {
    const id = armado('Reloj de la tablet', '2027-07-03', nombres('Rt', 6));
    T.generarRol({ id, usuario: CAJA });
    const antes = C.minutoDelDia(Date.now());
    const r = await app.inject({
      method: 'POST', url: `/api/torneos/${id}/empezar`, headers: { 'x-pase': abrirSesion(CAJA.id) },
      payload: { ahora: new Date(2020, 0, 1, 3, 7).getTime() },        // 3:07 de la madrugada
    });
    const despues = C.minutoDelDia(Date.now());
    assert.equal(r.statusCode, 200, r.body);
    const real = T.buscarTorneo(id).turnosReales[1];
    assert.notEqual(real, h(3, 7));
    assert.ok(real === antes || real === despues, `${real} no es la hora de la laptop`);
  } finally {
    await app.close();
  }
});

/* ── La tele ───────────────────────────────────────────────────────────── */

test('la tele sin PIN no enseña el teléfono de quien se inscribió con su número', () => {
  const id = armado('Con teléfono', '2027-07-10', ['+52 55 1111 2222 y Ana Tel', ...nombres('Tf', 5)]);
  T.generarRol({ id, usuario: CAJA });
  const texto = JSON.stringify(T.tableroTorneo(id).torneo);
  assert.ok(!/1111|5511112222|55 1111/.test(texto), 'el número no sale en la tele');
  assert.ok(texto.includes('Jugador ···2222 y Ana Tel'));
  // Caja sí lo sigue viendo completo.
  assert.ok(T.buscarTorneo(id).parejas.some((p) => p.jugador1 === '+52 55 1111 2222'));
});
