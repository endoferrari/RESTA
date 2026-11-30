/**
 * PRUEBAS · EL CAMPEÓN DE LA LIGA Y LOS PENDIENTES DE TORNEOS (30-nov-2026)
 * ─────────────────────────────────────────────────────────────────────────────
 * Rosendo: «es liga, no liguilla». Una liga que se cierra sin liguilla tiene
 * campeón: el 1.º de la tabla. Antes el ranking sólo premiaba las finales, y el
 * que ganaba la liga se iba sin sus puntos de campeón.
 *
 * Cada prueba es algo que le pasaba al bar y fallaba antes del arreglo:
 *
 *  · El 1.º de una liga sin liguilla no recibía puntos de campeón (ni el 2.º
 *    de subcampeón). Con divisiones: A como Oro, B como Plata, C como Bronce.
 *  · «Terminó · los premios» de la liga sólo veía la tabla de la división A,
 *    y la tele sólo enseñaba al 1.º de la A, aunque se hubiera retirado.
 *  · Los premios de la división B no contaban en el costo del torneo.
 *  · Una liga con liguilla que, por los retiros, ya no dejaba a nadie fuera:
 *    «Armar la liguilla» decía «cierra con la tabla» y cerrar no se dejaba.
 *  · Alta tardía: la pareja nueva no recibía su partido contra una pareja ya
 *    retirada (las demás sí lo habían ganado 11–0).
 *  · Un suplente anotado después de jugarlo todo se llevaba los 5 puntos de
 *    «jugó el torneo» sin haber jugado.
 *  · Tras «rehacer lo que falta» la cancha que se quitó seguía apartada todo
 *    el día en la agenda.
 *  · Con «cada quien lo suyo» y descuento, «cobrado» contaba la inscripción
 *    completa hasta que la cuenta se cerraba.
 *  · La tele de una liga de 2 divisiones y de una copa con una pareja retirada:
 *    que no truene y que no salga dinero ni teléfonos. Se encontró que en
 *    «Sigue» anunciaba los partidos regalados de la retirada (como si hubiera
 *    que jugarlos), salía un «Sigue» vacío en la liga tras una alta tardía, y
 *    la jornada de la semana que entra se anunciaba como «turno 3 · 19:00».
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-ligas-campeon-'));
process.env.RESTA_DATOS = CARPETA;

let cerrarBase, base, T, C, K, N, cuentas, cobro, productos, CAJA;
const h = (hh, mm = 0) => hh * 60 + mm;

before(async () => {
  const con = await import('../datos/conexion.js');
  cerrarBase = con.cerrarBase;
  base = con.base;
  T = await import('../datos/repos/torneos.js');
  C = await import('../datos/repos/canchas.js');
  K = await import('../datos/repos/ranking.js');
  N = await import('../nucleo/torneos.js');
  cuentas = await import('../datos/repos/cuentas.js');
  cobro = await import('../datos/repos/cobro.js');
  productos = await import('../datos/repos/productos.js');
  const U = await import('../datos/repos/usuarios.js');
  con.abrirBase({ silencioso: true });
  CAJA = U.crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });
});

after(() => { cerrarBase(); rmSync(CARPETA, { recursive: true, force: true }); });

/* ── Ayudas ────────────────────────────────────────────────────────────── */

const enLaFecha = (fecha, hh = 19, mm = 0) => {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(a, m - 1, d, hh, mm).getTime();
};

/** Una liga con sus divisiones puestas a mano, con el calendario hecho y empezada. */
function liga(nombre, fecha1, divisiones, extra = {}) {
  const todas = divisiones.flat();
  const L = T.crearTorneo({ nombre, tipo: 'liga', fecha1, inicio1: h(19), minutos1: 30, canchas: [1, 2, 3],
    maxParejas: Math.max(4, todas.length), cuota: 0, ligaCada: 7, ligaVueltas: 1, ligaLiguilla: 0, usuario: CAJA, ...extra });
  T.agregarParejas({ id: L.id, texto: todas.join('\n'), usuario: CAJA });
  T.guardarTorneo({ id: L.id, grupos: divisiones.length, usuario: CAJA });
  for (const p of T.buscarTorneo(L.id).parejas) {
    const g = divisiones.findIndex((d) => d.includes(p.nombre));
    T.editarPareja({ id: L.id, parejaId: p.id, grupo: g + 1, usuario: CAJA });
  }
  T.generarRol({ id: L.id, usuario: CAJA });
  T.empezarTorneo({ id: L.id, usuario: CAJA, ahora: enLaFecha(fecha1) });
  return L.id;
}

/** Un torneo de copas (grupos por nivel), con el rol hecho y empezado. */
function torneo(nombre, fecha1, parejas, extra = {}) {
  const t = T.crearTorneo({ nombre, fecha1, inicio1: h(12), minutos1: 20, fecha2: null, canchas: [1, 2, 3],
    maxParejas: Math.max(6, parejas.length), cuota: 0, usuario: CAJA, ...extra });
  T.agregarParejas({ id: t.id, usuario: CAJA, texto: parejas.join('\n') });
  T.armarGrupos({ id: t.id, modo: 'nivel', usuario: CAJA });
  T.generarRol({ id: t.id, usuario: CAJA });
  T.empezarTorneo({ id: t.id, usuario: CAJA, ahora: enLaFecha(fecha1, 12) });
  return t.id;
}

const idDe = (id, j1) => T.buscarTorneo(id).parejas.find((p) => p.jugador1 === j1).id;

/** El partido entre dos parejas (por el primer nombre), con la ganadora 11–`pierde`. */
function gana(id, ganadora, perdedora, pierde = 5) {
  const x = T.buscarTorneo(id);
  const g = idDe(id, ganadora), pe = idDe(id, perdedora);
  const p = x.rol.partidos.find((z) => (z.a === g && z.b === pe) || (z.a === pe && z.b === g));
  assert.ok(p, `no hay partido ${ganadora} – ${perdedora}`);
  T.marcadorTorneo({ id, partidoId: p.id, puntosA: p.a === g ? 11 : pierde, puntosB: p.a === g ? pierde : 11, usuario: CAJA });
}

/** Lo que falte de los grupos, y los empates a mano. */
function jugarLoQueFalta(id) {
  for (const p of T.buscarTorneo(id).rol.partidos.filter((x) => !x.jugado)) {
    T.marcadorTorneo({ id, partidoId: p.id, puntosA: 11, puntosB: (p.id * 7) % 10, usuario: CAJA });
  }
  for (const g of T.buscarTorneo(id).rol.tablas) {
    const e = g.filas.filter((f) => f.empate);
    if (e.length) T.desempatar({ id, orden: e.map((f) => f.id), usuario: CAJA });
  }
}

const jugador = (nombre) => K.ranking().find((j) => j.nombre === nombre);
const puntos = (nombre) => jugador(nombre)?.puntos ?? 0;

/** Ninguna cancha con dos partidos en un turno, ni una pareja jugando dos (los regalados no se juegan). */
function sinEncimados(rol) {
  for (const k of rol.lista) {
    const canchas = k.partidos.map((p) => p.cancha);
    assert.equal(new Set(canchas).size, canchas.length, `turno ${k.numero}: dos partidos en la misma cancha`);
    const ids = k.partidos.filter((p) => !p.wo).flatMap((p) => [p.a, p.b]);
    assert.equal(new Set(ids).size, ids.length, `turno ${k.numero}: una pareja en dos partidos`);
  }
}

/* ── 1 · El campeón de la liga ─────────────────────────────────────────── */

const DIV_A = ['Ana Liga y Abel Liga', 'Beto Liga y Bere Liga', 'Caro Liga y Ciro Liga'];
const DIV_B = ['Dani Liga y Dora Liga', 'Eva Liga y Emi Liga', 'Fer Liga y Fito Liga'];
let dos;

test('liga sin liguilla de 2 divisiones: al cerrarse, A paga como Oro y B como Plata', () => {
  dos = liga('Liga de dos divisiones', '2027-01-05', [DIV_A, DIV_B]);
  gana(dos, 'Ana Liga', 'Beto Liga'); gana(dos, 'Ana Liga', 'Caro Liga'); gana(dos, 'Beto Liga', 'Caro Liga');
  gana(dos, 'Dani Liga', 'Eva Liga'); gana(dos, 'Dani Liga', 'Fer Liga'); gana(dos, 'Eva Liga', 'Fer Liga');
  const nombres = ['Ana Liga', 'Abel Liga', 'Beto Liga', 'Bere Liga', 'Caro Liga', 'Dani Liga', 'Dora Liga', 'Eva Liga', 'Emi Liga', 'Fer Liga'];
  const antes = Object.fromEntries(nombres.map((n) => [n, puntos(n)]));
  assert.ok(!jugador('Ana Liga').trofeos.length, 'sin cerrar todavía no hay campeón');

  T.cerrarTorneo({ id: dos, usuario: CAJA });
  const ganó = (n) => puntos(n) - antes[n];
  // División A = Oro (30 / 20); División B = Plata (20 / 12): lo mismo que las copas.
  assert.equal(ganó('Ana Liga'), 30);
  assert.equal(ganó('Abel Liga'), 30, 'los dos de la pareja');
  assert.equal(ganó('Beto Liga'), 20);
  assert.equal(ganó('Bere Liga'), 20);
  assert.equal(ganó('Dani Liga'), 20);
  assert.equal(ganó('Dora Liga'), 20);
  assert.equal(ganó('Eva Liga'), 12);
  assert.equal(ganó('Emi Liga'), 12);
  assert.equal(ganó('Caro Liga'), 0);
  assert.equal(ganó('Fer Liga'), 0);
  assert.match(jugador('Ana Liga').trofeos[0].texto, /Campeón de la División A · Liga de dos divisiones/);
  assert.match(jugador('Dani Liga').trofeos[0].texto, /Campeón de la División B/);
  assert.equal(jugador('Beto Liga').trofeos.length, 0, 'el subcampeón no lleva trofeo, igual que en las copas');
});

test('el campeón de la liga se calcula, no se guarda: corregir un marcador lo cambia solo', () => {
  // La corrección se hace directo en la base: lo único que importa es que el
  // ranking lo lea de los marcadores y no de algo apuntado aparte.
  const ana = idDe(dos, 'Ana Liga'), beto = idDe(dos, 'Beto Liga');
  const p = base().prepare("SELECT * FROM torneos_partidos WHERE torneo_id = ? AND fase = 'grupos' AND ((pareja_a = ? AND pareja_b = ?) OR (pareja_a = ? AND pareja_b = ?))")
    .get(dos, ana, beto, beto, ana);
  base().prepare('UPDATE torneos_partidos SET puntos_a = ?, puntos_b = ? WHERE id = ?').run(p.puntos_b, p.puntos_a, p.id);
  try {
    assert.match(jugador('Beto Liga').trofeos[0]?.texto ?? '', /Campeón de la División A/);
    assert.equal(jugador('Ana Liga').trofeos.length, 0);
  } finally {
    base().prepare('UPDATE torneos_partidos SET puntos_a = ?, puntos_b = ? WHERE id = ?').run(p.puntos_a, p.puntos_b, p.id);
  }
  assert.match(jugador('Ana Liga').trofeos[0].texto, /Campeón de la División A/);
});

test('una división: el 1.º es el campeón de la liga, y una pareja retirada no puede serlo', () => {
  const id = liga('Liga con retiro', '2027-02-02', [['Rafa Ret y Rita Ret', 'Xavi Ret y Xime Ret', 'Yago Ret y Yola Ret', 'Zoe Ret y Zeno Ret']]);
  // Rafa y Rita ganan sus dos primeros 11–0 y se retiran: con el regalado a
  // Zoe siguen arriba de la tabla, pero no terminaron la liga.
  gana(id, 'Rafa Ret', 'Xavi Ret', 0); gana(id, 'Rafa Ret', 'Yago Ret', 0);
  T.retirarPareja({ id, parejaId: idDe(id, 'Rafa Ret'), usuario: CAJA });
  gana(id, 'Xavi Ret', 'Yago Ret'); gana(id, 'Xavi Ret', 'Zoe Ret'); gana(id, 'Yago Ret', 'Zoe Ret');
  assert.equal(T.buscarTorneo(id).rol.tablas[0].filas[0].nombre, 'Rafa Ret y Rita Ret');
  const antes = { xavi: puntos('Xavi Ret'), zoe: puntos('Zoe Ret'), rafa: puntos('Rafa Ret') };
  const x = T.cerrarTorneo({ id, usuario: CAJA });
  assert.equal(puntos('Xavi Ret') - antes.xavi, 30);
  assert.equal(puntos('Zoe Ret') - antes.zoe, 20);
  assert.equal(puntos('Rafa Ret') - antes.rafa, 0, 'la retirada no se lleva nada');
  assert.match(jugador('Xavi Ret').trofeos[0].texto, /Campeón de la liga · Liga con retiro/);
  // La tele y la pantalla dicen lo mismo.
  assert.deepEqual(T.tableroTorneo(id).torneo.campeones, [{ titulo: 'La liga', campeon: 'Xavi Ret y Xime Ret', subcampeon: 'Zoe Ret y Zeno Ret' }]);
  assert.equal(x.premiosFinales.length, 0, 'sin premios escritos no hay renglones');
});

test('liga con liguilla que se queda sin a quién dejar fuera: se cierra con la tabla y hay campeón', () => {
  // 4 parejas y liguilla de los 4 mejores (queda de 2); se retiran dos, y una
  // liguilla de 2 con 2 parejas no deja a nadie fuera. «Armar la liguilla»
  // decía «cierra la liga con la tabla»… y cerrar decía «primero se juegan las copas».
  const id = liga('Liga que se vació', '2027-02-16', [['Uno Lq y Una Lq', 'Dos Lq y Dosa Lq', 'Tres Lq y Tresa Lq', 'Cuatro Lq y Cuatra Lq']], { ligaLiguilla: 4 });
  gana(id, 'Uno Lq', 'Dos Lq');
  T.retirarPareja({ id, parejaId: idDe(id, 'Tres Lq'), usuario: CAJA });
  T.retirarPareja({ id, parejaId: idDe(id, 'Cuatro Lq'), usuario: CAJA });
  assert.equal(T.buscarTorneo(id).sinLiguilla, true);
  assert.throws(() => T.armarCopas({ id, usuario: CAJA }), /cierra la liga con la tabla/);
  const antes = { uno: puntos('Uno Lq'), dos: puntos('Dos Lq') };
  assert.equal(T.cerrarTorneo({ id, usuario: CAJA }).estado, 'cerrado');
  assert.equal(puntos('Uno Lq') - antes.uno, 30);
  assert.equal(puntos('Dos Lq') - antes.dos, 20);
});

/* ── 1b · Los premios de cada división ─────────────────────────────────── */

test('los premios de la liga: cada división con su tabla, y los de la B cuentan en el costo', () => {
  const D1 = ['Gil Pre y Gala Pre', 'Hector Pre y Hilda Pre', 'Ivan Pre y Ines Pre'];
  const D2 = ['Joel Pre y Juana Pre', 'Kike Pre y Karla Pre', 'Leo Pre y Lola Pre'];
  const id = liga('Liga con premios', '2027-03-02', [D1, D2]);
  const premios = {
    oro: [{ lugar: '1.º', monto: 300000 }, { lugar: '2.º', monto: 150000 }],
    plata: [{ lugar: '1.º', monto: 200000 }, { lugar: '2.º', monto: 100000 }],
    bronce: [],
  };
  let x = T.guardarTorneo({ id, premios, usuario: CAJA });
  // Antes sólo contaba la lista de Oro: «Total en premios» decía $4,500 y se pagaban $7,500.
  assert.equal(x.dinero.premios, 750000);
  gana(id, 'Gil Pre', 'Hector Pre'); gana(id, 'Gil Pre', 'Ivan Pre'); gana(id, 'Hector Pre', 'Ivan Pre');
  gana(id, 'Kike Pre', 'Joel Pre'); gana(id, 'Kike Pre', 'Leo Pre'); gana(id, 'Joel Pre', 'Leo Pre');
  x = T.cerrarTorneo({ id, usuario: CAJA });
  assert.deepEqual(x.premiosFinales.map((p) => [p.copa, p.lugar, p.pareja, p.monto]), [
    ['División A', '1.º', 'Gil Pre y Gala Pre', 300000],
    ['División A', '2.º', 'Hector Pre y Hilda Pre', 150000],
    ['División B', '1.º', 'Kike Pre y Karla Pre', 200000],
    ['División B', '2.º', 'Joel Pre y Juana Pre', 100000],
  ]);
  assert.deepEqual(T.tableroTorneo(id).torneo.campeones.map((c) => [c.titulo, c.campeon]), [
    ['División A', 'Gil Pre y Gala Pre'], ['División B', 'Kike Pre y Karla Pre'],
  ]);
});

test('el atajo de premios por % reparte entre las divisiones, sin pasarse de la bolsa', () => {
  // Con 2 divisiones (en el núcleo): la A como Oro y la B como Plata.
  const veces = N.premiosPorDivision(2);
  const p = N.premiosPorPorcentaje(1000000, 50, { oro: 0, plata: 0, bronce: 0 }, veces);
  const suma = (l) => l.reduce((s, x) => s + x.monto, 0);
  assert.equal(suma(p.oro) + suma(p.plata) * veces.plata + suma(p.bronce) * veces.bronce, 500000);
  assert.ok(p.plata.length === 2 && p.oro[1].monto >= p.plata[0].monto, 'nadie de la B gana más que el 2.º de la A');
  // 4 divisiones: la C y la D cobran cada una la lista de Bronce.
  const cuatro = N.premiosPorDivision(4);
  assert.deepEqual(cuatro, { oro: 1, plata: 1, bronce: 2 });
  const q = N.premiosPorPorcentaje(1000000, 50, { oro: 0, plata: 0, bronce: 0 }, cuatro);
  assert.equal(suma(q.oro) + suma(q.plata) + suma(q.bronce) * 2, 500000);
  assert.equal(N.cuentasDelTorneo({ parejas: 8, cuota: 0, premios: q, veces: cuatro }).premios, 500000);
});

/* ── 2a · Alta tardía con una pareja retirada ──────────────────────────── */

test('alta tardía: la pareja nueva también le gana 11–0 a la que ya se retiró, como las demás', () => {
  const id = torneo('Copa del retiro', '2027-04-03', Array.from({ length: 8 }, (_, i) => `Ret${i}A y Ret${i}B`));
  let x = T.buscarTorneo(id);
  const grupo1 = x.grupos.find((g) => g.numero === 1).parejas;
  const retirada = grupo1[0];
  T.retirarPareja({ id, parejaId: retirada.id, usuario: CAJA });
  x = T.altaTardia({ id, nombres: 'Tarde Ret y Tardia Ret', grupo: 1, usuario: CAJA }).torneo;
  const nueva = x.parejas.find((p) => p.jugador1 === 'Tarde Ret');
  const suyos = x.rol.partidos.filter((p) => p.a === nueva.id || p.b === nueva.id);
  assert.equal(suyos.length, 4, 'contra las 4 de su grupo, la retirada también');
  const regalado = suyos.find((p) => p.a === retirada.id || p.b === retirada.id);
  assert.ok(regalado?.wo, 'el de la retirada ya va ganado');
  assert.equal(regalado.a === nueva.id ? regalado.puntosA : regalado.puntosB, 11);
  sinEncimados(x.rol);
  jugarLoQueFalta(id);
  const tabla = T.buscarTorneo(id).rol.tablas.find((g) => g.numero === 1).filas;
  assert.deepEqual([...new Set(tabla.map((f) => f.jugados))], [4], 'en el grupo todas jugaron lo mismo');
});

/* ── 2b · Los 5 puntos de «jugó el torneo» ─────────────────────────────── */

test('los 5 puntos de «jugó el torneo» son de quien jugó al menos un partido, no del suplente de después', () => {
  const id = torneo('Copa del suplente', '2027-04-10', Array.from({ length: 6 }, (_, i) => `Sup${i}A y Sup${i}B`));
  assert.equal(puntos('Sup0A'), 0, 'inscrito sin jugar todavía no suma');
  jugarLoQueFalta(id);
  const antes = puntos('Sup0B');
  assert.ok(antes >= 5 + 2, 'jugó: sus partidos y los 5 del torneo');
  // Sup0B se va; anotan a un suplente que ya no juega nada.
  T.editarPareja({ id, parejaId: idDe(id, 'Sup0A'), jugador2: 'Suplente Tardio', suplente: true, usuario: CAJA });
  assert.equal(puntos('Suplente Tardio'), 0, 'no jugó ni un partido');
  assert.equal(puntos('Sup0B'), antes, 'el que jugó conserva todo');
});

/* ── 2c · Rehacer suelta la cancha que se quitó ────────────────────────── */

test('rehacer lo que falta con menos canchas: la que se quitó queda libre en la agenda', () => {
  const fecha = '2027-04-17';
  const id = torneo('Copa de la cancha rota', fecha, Array.from({ length: 8 }, (_, i) => `Rot${i}A y Rot${i}B`));
  for (const p of T.buscarTorneo(id).rol.partidos.filter((y) => y.turno === 1)) {
    T.marcadorTorneo({ id, partidoId: p.id, puntosA: 11, puntosB: 4, usuario: CAJA });
  }
  T.cambiarTurno({ id, usuario: CAJA, ahora: enLaFecha(fecha, 12, 20) });
  // Se descompone la 3 durante el turno 2: lo que falta se juega en la 1 y la 2.
  const x = T.rehacerRol({ id, canchas: [1, 2], usuario: CAJA });
  assert.ok(x.rol.partidos.filter((p) => p.turno >= 3).every((p) => p.cancha !== 3));
  const del = (c) => C.reservasDelDia(fecha, Date.now()).filter((r) => r.torneoId === id && r.estado === 'reservada' && r.cancha === c);
  // La 3 queda apartada sólo hasta que acaba el turno 2 (12:40): de ahí en adelante se puede rentar.
  assert.deepEqual(del(3).map((r) => [r.inicio, r.fin]), [[h(12), h(12, 40)]]);
  // La 1 y la 2, hasta el final de los grupos y luego las copas, que se juegan sólo en ellas.
  for (const c of [1, 2]) assert.ok(del(c).some((r) => r.inicio === h(12) && r.fin === x.horario.dia1.fin), `cancha ${c}`);
  assert.ok(x.horario.dia1.fin > h(12, 40));
  // Otro «rehacer» o mover un partido no la vuelve a apartar todo el día.
  T.moverPartido({ id, partidoId: x.rol.partidos.find((p) => p.turno >= 3 && !p.jugado).id, turno: x.rol.turnos + 1, cancha: 1, usuario: CAJA });
  assert.deepEqual(del(3).map((r) => [r.inicio, r.fin]), [[h(12), h(12, 40)]]);
});

/* ── 2d · «Cobrado» con «cada quien lo suyo» y descuento ──────────────── */

test('«cobrado» es lo que de verdad entró: la inscripción pagada sola en una cuenta con descuento', () => {
  const t = T.crearTorneo({ nombre: 'Copa del descuento', fecha1: '2027-04-24', cuota: 120000, usuario: CAJA });
  const ps = T.agregarParejas({ id: t.id, texto: 'Des1 y Des2\nDes3 y Des4\nDes5 y Des6', usuario: CAJA }).torneo.parejas;
  const cuentaId = T.abrirCuentaPareja({ id: t.id, parejaId: ps[0].id, usuario: CAJA }).cuentaId;
  const cerveza = productos.listarProductos({ familia: 'Bebidas' }).find((p) => p.nombre === 'Cerveza');
  cuentas.anotarLinea({ cuentaId, productoId: cerveza.id, cant: 1, usuario: CAJA });
  cuentas.ponerDescuento({ cuentaId, tipo: 'porcentaje', valor: 10, motivo: 'Cliente frecuente', usuario: CAJA });
  const inscripcion = cuentas.buscarCuenta(cuentaId).items.find((l) => l.familia === 'torneos');
  // «Cada quien lo suyo»: paga sólo la inscripción, con su 10 % de descuento.
  const r = cobro.registrarCobro({ cuentaId, metodo: 'efectivo', lineas: [inscripcion.id], usuario: CAJA });
  assert.equal(r.pago.monto, 108000);
  assert.equal(r.cuenta.estado, 'abierta', 'falta la cerveza');
  // Antes decía $1,200 hasta que se cerraba la cuenta.
  assert.equal(T.buscarTorneo(t.id).cobrado, 108000);
  cobro.registrarCobro({ cuentaId, metodo: 'efectivo', usuario: CAJA });
  assert.equal(T.buscarTorneo(t.id).cobrado, 108000, 'y lo mismo con la cuenta ya cerrada');
});

/* ── 2e · La tele, con lo más enredado ─────────────────────────────────── */

/**
 * Pinta la tele de verdad (`cliente/js/torneo-tele.js`) con lo que el
 * servidor le manda, sin navegador: un `document` de mentira que sólo guarda
 * lo que se escribe. Si algo truena, truena aquí.
 */
async function pintarTele(id, vista) {
  const datos = JSON.parse(JSON.stringify({ ok: true, ...T.tableroTorneo(id) }));
  const nodos = {};
  const nodo = (k) => (nodos[k] ??= { textContent: '', innerHTML: '', hidden: false, addEventListener() {} });
  const antes = { document: globalThis.document, location: globalThis.location, fetch: globalThis.fetch, setInterval: globalThis.setInterval };
  const errores = [];
  globalThis.document = { getElementById: nodo, addEventListener() {}, documentElement: {}, fullscreenElement: null };
  globalThis.location = { search: `?id=${id}&vista=${vista}` };
  globalThis.fetch = async () => ({ ok: true, json: async () => datos });
  globalThis.setInterval = () => 0;
  try {
    await import(`../cliente/js/torneo-tele.js?prueba=${id}-${vista}-${Math.random()}`);
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  } catch (e) {
    errores.push(e);
  } finally {
    Object.assign(globalThis, antes);
  }
  if (errores.length) throw errores[0];
  return { html: nodos['tb-cuerpo'].innerHTML, aviso: nodos['tb-sin-red'].hidden ? '' : nodos['tb-sin-red'].textContent, datos };
}

/** Lo que nunca puede salir en la tele: dinero, cuentas, ni el teléfono de nadie. */
function sinDineroNiTelefonos(texto, que) {
  for (const prohibido of ['cuota', 'precio', 'premio', 'monto', 'cobrado', 'porcobrar', 'cuenta', 'telefono', '$']) {
    assert.ok(!texto.toLowerCase().includes(prohibido), `${que}: la tele no debe llevar «${prohibido}»`);
  }
  assert.ok(!/4431112222|443 111 2222|111 2222/.test(texto), `${que}: salió el teléfono`);
}

test('la tele de una liga de 2 divisiones (con retiro y alta tardía) y de una copa con una retirada', async () => {
  // La liga: con cuota, premios, un teléfono por nombre, una pareja que se retira y otra que entra tarde.
  const L = liga('Liga de la tele', '2027-05-04', [
    ['+52 443 111 2222 y Ana Tele', 'Beto Tele y Bea Tele', 'Caro Tele y Ciro Tele'],
    ['Dani Tele y Dora Tele', 'Eva Tele y Emi Tele', 'Fer Tele y Fito Tele'],
  ], { cuota: 90000 });
  T.guardarTorneo({ id: L, premios: { oro: [{ lugar: '1.º', monto: 400000 }], plata: [{ lugar: '1.º', monto: 200000 }], bronce: [] }, usuario: CAJA });
  for (const p of T.buscarTorneo(L).rol.partidos.filter((y) => y.jornada === 1)) {
    T.marcadorTorneo({ id: L, partidoId: p.id, puntosA: 11, puntosB: 6, usuario: CAJA });
  }
  T.retirarPareja({ id: L, parejaId: idDe(L, 'Beto Tele'), usuario: CAJA });
  const alta = T.altaTardia({ id: L, nombres: 'Gil Tele y Gala Tele', grupo: 1, usuario: CAJA });
  const nueva = alta.torneo.parejas.find((p) => p.jugador1 === 'Gil Tele');
  const suyos = alta.torneo.rol.partidos.filter((p) => p.a === nueva.id || p.b === nueva.id);
  assert.equal(suyos.length, 3, 'en la liga también juega contra la retirada (regalado)');
  assert.equal(suyos.filter((p) => p.wo).length, 1);
  sinEncimados(alta.torneo.rol);

  for (const vista of ['rol', 'grupos', 'llaves', 'rotar']) {
    const { html, aviso, datos } = await pintarTele(L, vista);
    assert.equal(aviso, '', `liga · ${vista}: ${aviso}`);
    assert.ok(html.length > 50, `liga · ${vista}: no pintó nada`);
    sinDineroNiTelefonos(html, `liga · ${vista}`);
    sinDineroNiTelefonos(JSON.stringify(datos), 'liga · lo que manda el servidor');
  }
  assert.match((await pintarTele(L, 'grupos')).html, /División A[\s\S]*División B/);
  assert.match((await pintarTele(L, 'grupos')).html, /Jugador ···2222 y Ana Tele/);
  // «Sigue»: la jornada que viene dice qué martes es, sin turnos vacíos, y el
  // regalado a Gil (Beto se retiró) no se anuncia como si hubiera que jugarlo.
  const rol = (await pintarTele(L, 'rol')).html;
  const siguen = rol.split('<div class="tb-sigue">').slice(1);
  assert.ok(siguen.length && siguen.every((x) => !x.includes('<ul style="--n:3"></ul>')), 'un «Sigue» vacío');
  assert.match(siguen[0], /Sigue · jornada 2, martes 11 de mayo · turno 1/);
  assert.ok(siguen.every((x) => !x.includes('Beto Tele')), 'se anunció el partido regalado de la retirada');

  // Termina: cada división enseña a su campeón.
  jugarLoQueFalta(L);
  T.cerrarTorneo({ id: L, usuario: CAJA });
  const fin = await pintarTele(L, 'rol');
  sinDineroNiTelefonos(fin.html, 'liga cerrada');
  const campeones = T.tableroTorneo(L).torneo.campeones;
  assert.deepEqual(campeones.map((c) => c.titulo), ['División A', 'División B']);
  for (const c of campeones) assert.ok(fin.html.includes(c.campeon.replace(/</g, '&lt;')), `falta ${c.campeon}`);
  assert.ok(!fin.html.includes('Beto Tele'), 'la retirada no sale de campeona');

  // La copa: una pareja se retira en los grupos y se juega hasta las copas.
  const id = torneo('Copa de la tele', '2027-05-08', [...Array.from({ length: 7 }, (_, i) => `Tv${i}A y Tv${i}B`), '4431112222 y Tel Copa'], { cuota: 120000 });
  T.retirarPareja({ id, parejaId: idDe(id, 'Tv0A'), usuario: CAJA });
  for (const vista of ['rol', 'grupos', 'llaves']) {
    const { html, aviso } = await pintarTele(id, vista);
    assert.equal(aviso, '', `copa · ${vista}`);
    sinDineroNiTelefonos(html, `copa · ${vista}`);
  }
  // Sus partidos que faltan no se juegan: en la cancha dicen «sin jugar» y no salen en «Sigue».
  const rolCopa = (await pintarTele(id, 'rol')).html;
  const [ahora, ...despues] = rolCopa.split('<div class="tb-sigue">');
  assert.ok(despues.every((x) => !x.includes('Tv0A')), 'se anunció un partido de la retirada');
  if (ahora.includes('Tv0A')) assert.match(ahora, /sin jugar, se retiró/);
  jugarLoQueFalta(id);
  T.armarCopas({ id, usuario: CAJA });
  T.empezarCopas({ id, usuario: CAJA, ahora: enLaFecha('2027-05-08', 16) });
  // Y otra se retira ya en las copas: su rival pasa solo a la siguiente ronda.
  const enCopa = T.buscarTorneo(id).copas.partidos.find((p) => p.listo && !p.jugado);
  T.retirarPareja({ id, parejaId: enCopa.a, usuario: CAJA });
  assert.equal(T.buscarTorneo(id).copas.partidos.find((p) => p.id === enCopa.id).wo, true);
  for (const vista of ['rol', 'grupos', 'llaves', 'rotar']) {
    const { html, aviso, datos } = await pintarTele(id, vista);
    assert.equal(aviso, '', `copas · ${vista}`);
    assert.ok(html.length > 50, `copas · ${vista}: no pintó nada`);
    sinDineroNiTelefonos(html, `copas · ${vista}`);
    sinDineroNiTelefonos(JSON.stringify(datos), 'copas · lo que manda el servidor');
  }
  // Hasta las finales: la tele cierra con el campeón de cada copa.
  for (let p; (p = T.buscarTorneo(id).copas.partidos.find((x) => x.listo && !x.jugado));) {
    T.marcadorTorneo({ id, partidoId: p.id, puntosA: 11, puntosB: 7, usuario: CAJA });
  }
  assert.equal(T.cerrarTorneo({ id, usuario: CAJA }).campeones.length, 2, 'con 7 que siguen: Oro y Plata');
  const final = await pintarTele(id, 'rol');
  sinDineroNiTelefonos(final.html, 'copa cerrada');
  for (const c of T.tableroTorneo(id).torneo.campeones) assert.ok(final.html.includes(`<h3>${c.titulo}</h3>`) && final.html.includes(c.campeon), c.titulo);
});
