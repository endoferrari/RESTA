/**
 * PRUEBAS · UNA RETA DE DOMINGO, DE PRINCIPIO A FIN
 * ─────────────────────────────────────────────────────────────────────────────
 * Con la base de verdad: armarla, pegar el chat, que lleguen y paguen,
 * jugar las rondas y cerrar. El reloj se mueve a mano.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-retas-'));
process.env.RESTA_DATOS = CARPETA;

let abrirBase, cerrarBase, R, C, cuentas, cobro, productos, CAJA;

const FECHA = '2026-12-06';                     // domingo
const a = (hh, mm = 0) => new Date(2026, 11, 6, hh, mm).getTime();
const h = (hh, mm = 0) => hh * 60 + mm;

const CHAT = [
  'Carlos Luna: yo', 'Carlos Perdomo: yo', 'Ana: me apunto con Janet', 'Chemy: voy', 'Gordo: yo +1 Rubén',
  'Noé: ¿a qué hora?', 'Abel Triana: +1', 'GCO: apúntame', 'Sab: yo', 'Jairo: va', 'JR: yo', 'Iván: yo',
  'Vladimir: me anoto', 'Dahm: yo', 'Marco: yo', 'Paty: yo', 'Lupita: yo', 'Rubén: yo', 'GCO: ya no voy',
].map((l, i) => `6/12/26, 3:${String(i).padStart(2, '0')} p. m. - ${l}`).join('\n');

before(async () => {
  ({ abrirBase, cerrarBase } = await import('../datos/conexion.js'));
  R = await import('../datos/repos/retas.js');
  C = await import('../datos/repos/canchas.js');
  cuentas = await import('../datos/repos/cuentas.js');
  cobro = await import('../datos/repos/cobro.js');
  productos = await import('../datos/repos/productos.js');
  const { crearUsuario } = await import('../datos/repos/usuarios.js');
  abrirBase({ silencioso: true });
  CAJA = crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });
});

after(() => { cerrarBase(); rmSync(CARPETA, { recursive: true, force: true }); });

let reta;

test('crear la reta aparta las canchas en la agenda', () => {
  reta = R.crearReta({ titulo: 'Retas domingo', fecha: FECHA, inicio: h(14), fin: h(17), canchas: [1, 2, 3],
    max: 18, formato: 'individual', organiza: 'resta', partido: 'tiempo', minutos: 15, cobro: 'fijo', precio: 15000, bebida: true,
    usuario: CAJA, ahora: a(10) });
  const reservas = C.reservasDelDia(FECHA, a(10)).filter((x) => x.retaId === reta.id);
  assert.equal(reservas.length, 3);
  assert.throws(() => C.crearReserva({ fecha: FECHA, cancha: 2, inicio: h(15), fin: h(16), nombre: 'Encima', usuario: CAJA, ahora: a(10) }), /choca/);
});

test('no se puede armar una reta encima de una reserva', () => {
  C.crearReserva({ fecha: FECHA, cancha: 1, inicio: h(18), fin: h(19), nombre: 'Marco', usuario: CAJA, ahora: a(10) });
  assert.throws(() => R.crearReta({ fecha: FECHA, inicio: h(17), fin: h(19), canchas: [1], usuario: CAJA, ahora: a(10) }), /apartada por Marco/);
});

test('la invitación sale lista para pegar en el grupo', () => {
  assert.match(reta.textos.invitacion, /domingo 6 de diciembre/);
  assert.match(reta.textos.invitacion, /\$150\.00 por persona · incluye una bebida/);
});

test('pegar el chat arma la lista', () => {
  const { reta: r, leido } = R.guardarLista({ id: reta.id, texto: CHAT, usuario: CAJA, ahora: a(16) });
  assert.equal(leido.bajas[0].nombre, 'GCO');
  assert.equal(r.personas, 17);
  assert.ok(r.jugadores.some((j) => j.nombre === 'Janet' && j.invitadoPor === 'Ana'));
  assert.match(r.textos.lista, /Quedan \*1\* lugar/);
});

test('pegar el chat otra vez no duplica a nadie', () => {
  const { reta: r } = R.guardarLista({ id: reta.id, texto: CHAT + '\n6/12/26, 4:10 p. m. - Lalo: yo\n6/12/26, 4:11 p. m. - Mimi: yo', usuario: CAJA, ahora: a(16) });
  assert.equal(r.personas, 18);
  assert.deepEqual(r.jugadores.filter((j) => j.estado === 'espera').map((j) => j.nombre), ['Mimi']);
});

test('si alguien se baja, sube el primero de la espera', () => {
  const lalo = R.buscarReta(reta.id).jugadores.find((j) => j.nombre === 'Lalo');
  const r = R.darDeBaja({ id: reta.id, jugadorId: lalo.id, usuario: CAJA, ahora: a(16) });
  assert.equal(r.jugadores.find((j) => j.nombre === 'Mimi').estado, 'dentro');
});

test('al llegar se le abre su cuenta con la reta y su bebida de cortesía', () => {
  const cerveza = productos.listarProductos({ familia: 'Bebidas' })[0];
  const carlos = R.buscarReta(reta.id).jugadores.find((j) => j.nombre === 'Carlos Luna');
  const r = R.llego({ id: reta.id, jugadorId: carlos.id, productoId: cerveza.id, usuario: CAJA, ahora: a(13, 50) });
  const j = r.jugadores.find((x) => x.nombre === 'Carlos Luna');
  const c = cuentas.buscarCuenta(j.cuentaId);
  assert.equal(c.nombre, 'Reta · Carlos Luna');
  assert.equal(c.items.find((i) => i.familia === 'retas').precio, 15000);
  const bebida = c.items.find((i) => i.productoId === cerveza.id);
  assert.equal(bebida.cortesia, true);
  assert.equal(c.totales.total, 15000, 'la bebida no se cobra');
});

test('al cobrar su cuenta, la reta lo marca como pagado', () => {
  const j = R.buscarReta(reta.id).jugadores.find((x) => x.nombre === 'Carlos Luna');
  cobro.registrarCobro({ cuentaId: j.cuentaId, metodo: 'efectivo', recibido: 20000, usuario: CAJA });
  const r = R.buscarReta(reta.id);
  assert.equal(r.pagaron, 1);
  assert.equal(r.cobrado, 15000);
});

test('con menos de 4 presentes: sin 1 contra 1 no se arman rondas; con 1 contra 1 sí', () => {
  // De fábrica la reta usa las canchas que sobran con 1 contra 1 (Rosendo, 30-nov-2026).
  R.ajustarReta({ id: reta.id, singles: false, usuario: CAJA });
  assert.throws(() => R.armarRondas({ id: reta.id, usuario: CAJA }), /al menos 4/);
  R.ajustarReta({ id: reta.id, singles: true, usuario: CAJA });
  // Aquí sólo ha llegado uno: ni para 1 contra 1.
  assert.throws(() => R.armarRondas({ id: reta.id, usuario: CAJA }), /al menos 2/);
});

test('llegan los demás, se arman las rondas y empieza', () => {
  for (const j of R.buscarReta(reta.id).jugadores.filter((x) => x.estado === 'dentro' && !x.llego).slice(0, 15)) {
    R.llego({ id: reta.id, jugadorId: j.id, usuario: CAJA, ahora: a(13, 55) });
  }
  let r = R.armarRondas({ id: reta.id, usuario: CAJA, ahora: a(13, 58) });
  assert.equal(r.llegaron, 16);
  assert.equal(r.totalRondas, 10);                       // 3 h de 15 + 3 min
  assert.equal(r.rondas[0].partidos.length, 3);
  assert.equal(r.rondas[0].descansan.length, 4);
  r = R.empezarReta({ id: reta.id, usuario: CAJA, ahora: a(14) });
  assert.equal(r.estado, 'jugando');
  assert.equal(r.rondaActual, 1);
  // Las canchas siguen «reservadas» en su horario: marcarlas «jugando» al empezar
  // temprano las bloqueaba fuera de la hora de la reta (revisión del 29-nov-2026).
  assert.equal(C.reservasDelDia(FECHA, a(14)).filter((x) => x.retaId && x.estado === 'reservada').length, 3);
});

test('el cronómetro de la ronda cuenta hacia atrás', () => {
  const r = R.buscarReta(reta.id, a(14, 10));
  assert.equal(r.cronometro.tipo, 'cuenta-atras');
  assert.equal(r.cronometro.segundos, 5 * 60);
});

test('los marcadores arman la tabla', () => {
  let r = R.buscarReta(reta.id, a(14, 15));
  const p = r.rondas[0].partidos[0];
  r = R.marcador({ id: reta.id, partidoId: p.id, puntos1: 11, puntos2: 7, usuario: CAJA, ahora: a(14, 15) });
  assert.equal(r.tabla[0].ganados, 1);
  assert.ok(p.equipo1.includes(r.tabla[0].nombre));
  assert.throws(() => R.marcador({ id: reta.id, partidoId: p.id, puntos1: 5, puntos2: '', usuario: CAJA }), /dos equipos/);
});

test('llega alguien tarde: entra en las rondas que faltan, lo jugado no se toca', () => {
  const antes = R.buscarReta(reta.id, a(14, 20));
  const jugado = antes.rondas[0].partidos[0];
  const tarde = antes.jugadores.find((j) => j.estado === 'dentro' && !j.llego);
  R.llego({ id: reta.id, jugadorId: tarde.id, usuario: CAJA, ahora: a(14, 20) });
  const r = R.armarRondas({ id: reta.id, usuario: CAJA, ahora: a(14, 20) });
  assert.deepEqual(r.rondas[0].partidos[0].equipo1, jugado.equipo1);
  assert.equal(r.rondas[0].partidos[0].puntos1, 11);
  const enLasQueSiguen = r.rondas.slice(1).some((x) => x.partidos.some((p) => [...p.equipo1, ...p.equipo2].includes(tarde.nombre)));
  assert.ok(enLasQueSiguen);
});

test('siguiente ronda reinicia el cronómetro', () => {
  const r = R.cambiarRonda({ id: reta.id, delta: 1, usuario: CAJA, ahora: a(14, 18) });
  assert.equal(r.rondaActual, 2);
  assert.equal(R.buscarReta(reta.id, a(14, 19)).cronometro.segundos, 14 * 60);
});

test('la pantalla de la tele enseña la ronda, quién sigue y la tabla, sin dinero', () => {
  const t = R.tablero(a(14, 19));
  assert.equal(t.reta.rondaActual, 2);
  assert.equal(t.reta.ronda.partidos.length, 3);
  assert.ok(t.reta.siguiente);
  assert.ok(t.reta.tabla.length > 0);
  assert.equal(JSON.stringify(t).includes('precio'), false);
  assert.equal(JSON.stringify(t).includes('telefono'), false);
});

test('cerrar la reta libera las canchas y deja los resultados', () => {
  const r = R.cerrarReta({ id: reta.id, usuario: CAJA, ahora: a(17) });
  assert.equal(r.estado, 'cerrada');
  assert.match(r.textos.resultados, /🥇/);
  assert.equal(C.reservasDelDia(FECHA, a(17)).filter((x) => x.retaId && x.estado === 'jugando').length, 0);
});

test('repartir la renta: el precio baja con cada uno que llega y la suma cuadra', () => {
  const otra = R.crearReta({ titulo: 'Reta martes', fecha: '2026-12-08', inicio: h(10), fin: h(12), canchas: [2],
    max: 8, cobro: 'repartir', usuario: CAJA, ahora: a(10) });
  const renta = otra.renta;
  assert.equal(renta, 2 * 20000);                       // 2 h de mañana entre semana
  const chat = ['A: yo', 'B: yo', 'C: yo'].map((l, i) => `8/12/26, 9:0${i} a. m. - ${l}`).join('\n');
  R.guardarLista({ id: otra.id, texto: chat, usuario: CAJA, ahora: a(10) });
  const js = R.buscarReta(otra.id).jugadores;
  for (const j of js) R.llego({ id: otra.id, jugadorId: j.id, usuario: CAJA, ahora: a(10) });
  const precios = R.buscarReta(otra.id).jugadores.map((j) => j.precio);
  assert.equal(precios.reduce((s, p) => s + p, 0), renta);
  assert.deepEqual(precios, [13334, 13333, 13333]);
});

test('el renglón de la reta no se borra desde Mesas (sólo cortesía)', () => {
  // Una cuenta que siga abierta: las cobradas ya no dejan quitar nada.
  const c = R.buscarReta(reta.id).jugadores.filter((x) => x.cuentaId)
    .map((x) => cuentas.buscarCuenta(x.cuentaId)).find((k) => k.estado === 'abierta');
  const l = c.items.find((i) => i.familia === 'retas');
  assert.throws(() => cuentas.quitarLinea({ cuentaId: c.id, lineaId: l.id, usuario: CAJA }), /cortesía/);
});
