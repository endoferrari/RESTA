/**
 * PRUEBAS · RETAS: DOS PERSONAS CON EL MISMO NOMBRE (y los pendientes de la revisión 2.1.6)
 * ─────────────────────────────────────────────────────────────────────────────
 * «Llegó» abre la cuenta «Reta · Carlos», y en Mesas sólo puede haber UNA
 * cuenta abierta con cada nombre. Si ya había otra «Reta · Carlos» abierta
 * (de otra reta, de otro día, o abierta a mano), los dos Carlos acababan en
 * la misma cuenta: uno salía pagado sin pagar y cancelar a uno cancelaba al
 * otro. Rosendo decidió (30-nov-2026): «sí, fusionar los nombres, o poner
 * apodo, o nombre y apellido». Ahora caja ve la pregunta «¿Es la misma
 * persona?»: «Sí, es él» junta las dos en una cuenta; «No, es otro» le pone
 * apellido o apodo y su cuenta es «Reta · Carlos Luna».
 *
 * Después, cada pendiente que dejó la revisión anterior, con la prueba que lo
 * repetía antes de su arreglo.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { repartirPorRenglon } from '../nucleo/retas.js';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-retas-mismo-nombre-'));
process.env.RESTA_DATOS = CARPETA;

let con, R, cuentas, cobro, clientes, CAJA, app;
let pase = null;
let folios = 0;
const h = (hh, mm = 0) => hh * 60 + mm;
const a = (dia, hh, mm = 0) => new Date(2026, 11, dia, hh, mm).getTime();
const chat = (lineas) => lineas.map((l, i) => `6/12/26, 3:${String(i).padStart(2, '0')} p. m. - ${l}`).join('\n');

/** Pide como la tablet: con pase y folio único. */
async function pedir(method, url, payload) {
  const headers = { 'x-pase': pase };
  if (method !== 'GET') headers['x-folio-operacion'] = `mismo-nombre-${++folios}`;
  const r = await app.inject({ method, url, payload, headers });
  return { codigo: r.statusCode, cuerpo: r.json() };
}

before(async () => {
  con = await import('../datos/conexion.js');
  R = await import('../datos/repos/retas.js');
  cuentas = await import('../datos/repos/cuentas.js');
  cobro = await import('../datos/repos/cobro.js');
  clientes = await import('../datos/repos/clientes.js');
  const { crearUsuario } = await import('../datos/repos/usuarios.js');
  const servidor = await import('../servidor/index.js');
  con.abrirBase({ silencioso: true });
  CAJA = crearUsuario({ nombre: 'Caja', pin: '2468', rol: 'admin' });
  app = await servidor.crearServidor();
  await app.ready();
  const r = await app.inject({ method: 'POST', url: '/api/sesion', payload: { pin: '2468' } });
  pase = r.json().pase;
});

after(async () => {
  const { vaciar } = await import('../impresion/index.js');
  vaciar();
  await app.close();
  con.cerrarBase();
  rmSync(CARPETA, { recursive: true, force: true });
});

/** Una reta de canchas en vivo con su lista ya pegada. */
function reta({ fecha, lista, canchas = [1], ...mas }) {
  const r = R.crearReta({ fecha, inicio: h(14), fin: h(16), canchas, max: 18, cobro: 'fijo', precio: 10000,
    usuario: CAJA, ahora: a(1, 10), ...mas });
  return R.guardarLista({ id: r.id, texto: chat(lista), usuario: CAJA, ahora: a(1, 10) }).reta;
}
const jugador = (x, nombre) => x.jugadores.find((j) => j.nombre === nombre);
const lineasDe = (cuentaId) => cuentas.buscarCuenta(cuentaId).items.filter((i) => i.familia === 'retas');
const llega = (x, nombre, mas = {}) => R.llego({ id: x.id, jugadorId: jugador(x, nombre).id, usuario: CAJA, ...mas });

/* ── 1 · Dos personas con el mismo nombre ──────────────────────────────── */

test('mismo nombre: si ya hay una «Reta · Carlos» abierta de otra reta, pregunta antes de juntarlos', () => {
  const domingo = reta({ fecha: '2026-12-06', titulo: 'Retas domingo', lista: ['Carlos: yo', 'Ana: yo'] });
  const d = llega(domingo, 'Carlos');
  const suya = jugador(d, 'Carlos').cuentaId;
  assert.equal(cuentas.buscarCuenta(suya).nombre, 'Reta · Carlos');

  // Una semana después, otro «Carlos» (o el mismo) llega a la reta del 13.
  const otra = reta({ fecha: '2026-12-13', lista: ['Carlos: yo', 'Beto: yo'] });
  const p = llega(otra, 'Carlos');
  assert.ok(p.mismoNombre, 'no lo mete a ciegas en la cuenta del otro Carlos');
  assert.equal(p.mismoNombre.cuentaId, suya);
  assert.equal(p.mismoNombre.cuenta, 'Reta · Carlos');
  assert.equal(p.mismoNombre.puedeJuntar, true);
  assert.match(p.mismoNombre.pregunta, /Ya hay una cuenta abierta «Reta · Carlos» \(de «Retas domingo», domingo 6 de diciembre/);
  assert.match(p.mismoNombre.pregunta, /¿Es la misma persona\?/);
  // Mientras no contesten, no se hizo nada.
  assert.equal(jugador(p.reta, 'Carlos').llego, false);
  assert.equal(lineasDe(suya).length, 1);
});

test('«Sí, es él»: se junta en la cuenta que ya tenía, con las dos retas', () => {
  const otra = R.listarRetas(a(1, 10)).find((x) => x.fecha === '2026-12-13');
  let x = R.buscarReta(otra.id);
  const suya = R.listarRetas(a(1, 10)).map((y) => R.buscarReta(y.id)).find((y) => y.fecha === '2026-12-06').jugadores
    .find((j) => j.nombre === 'Carlos').cuentaId;
  x = llega(x, 'Carlos', { juntarCon: suya });
  assert.equal(x.mismoNombre, undefined);
  assert.equal(jugador(x, 'Carlos').llego, true);
  assert.equal(jugador(x, 'Carlos').cuentaId, suya, 'es la misma cuenta');
  assert.equal(lineasDe(suya).length, 2, 'una reta de cada día');
  assert.equal(cuentas.buscarCuenta(suya).totales.total, 20000);
  // Al pagar, las dos retas lo ven pagado: de verdad es la misma persona.
  cobro.registrarCobro({ cuentaId: suya, metodo: 'efectivo', recibido: 20000, usuario: CAJA });
  assert.equal(jugador(R.buscarReta(otra.id), 'Carlos').pago, true);
});

test('«No, es otro»: se le pone apellido, su cuenta es «Reta · Carlos Luna» y no se toca la del otro', () => {
  const lunes = reta({ fecha: '2026-12-14', lista: ['Carlos: yo', 'Dani: yo'] });
  const primero = jugador(llega(lunes, 'Carlos'), 'Carlos');
  const otra = reta({ fecha: '2026-12-15', lista: ['Carlos: yo', 'Eva: yo'] });
  assert.ok(llega(otra, 'Carlos').mismoNombre);

  let x = llega(otra, 'Carlos', { otroNombre: 'Carlos Luna' });
  assert.equal(x.mismoNombre, undefined);
  const luna = jugador(x, 'Carlos Luna');
  assert.ok(luna, 'en la lista de la reta ya se llama Carlos Luna');
  assert.equal(jugador(x, 'Carlos'), undefined);
  assert.notEqual(luna.cuentaId, primero.cuentaId);
  assert.equal(cuentas.buscarCuenta(luna.cuentaId).nombre, 'Reta · Carlos Luna');
  assert.equal(luna.cuentaNombre, 'Reta · Carlos Luna');

  // Pagar uno no paga al otro; cancelar uno no cancela al otro.
  cobro.registrarCobro({ cuentaId: luna.cuentaId, metodo: 'efectivo', recibido: 10000, usuario: CAJA });
  assert.equal(jugador(R.buscarReta(lunes.id), 'Carlos').pago, false);
  cuentas.cancelarCuenta({ cuentaId: primero.cuentaId, motivo: 'se fue sin jugar', usuario: CAJA });
  assert.equal(jugador(R.buscarReta(otra.id), 'Carlos Luna').cuentaCancelada, false);

  // En Clientes son dos (se pueden unir después si resulta que es el mismo),
  // y esta reta queda en la ficha de Carlos Luna, no en la del otro Carlos.
  const lista = clientes.listarClientes().filter((c) => !c.distintivo);
  const retasDe = (n) => clientes.fichaCliente(lista.find((c) => c.nombre === n).id).historialEventos.map((e) => e.fecha);
  assert.ok(retasDe('Carlos Luna').includes('2026-12-15'));
  assert.ok(!retasDe('Carlos').includes('2026-12-15'));
  assert.ok(retasDe('Carlos').includes('2026-12-14'), 'la suya sí la conserva');
});

test('«No, es otro»: volver a pegar el chat («Carlos: yo») no lo vuelve a anotar como Carlos', () => {
  const otra = R.listarRetas(a(1, 10)).find((x) => x.fecha === '2026-12-15');
  const x = R.guardarLista({ id: otra.id, texto: chat(['Carlos: yo', 'Eva: yo', 'Fer: yo']), usuario: CAJA }).reta;
  assert.deepEqual(x.jugadores.filter((j) => j.estado === 'dentro').map((j) => j.nombre).sort(), ['Carlos Luna', 'Eva', 'Fer']);
  assert.equal(x.personas, 3);
  // Y agregarlo a mano con cualquiera de sus dos nombres tampoco lo duplica.
  assert.equal(R.agregarJugador({ id: otra.id, nombre: 'Carlos', usuario: CAJA }).jugadores.length, 3);
  assert.equal(R.agregarJugador({ id: otra.id, nombre: 'carlos luna', usuario: CAJA }).jugadores.length, 3);
});

test('«No, es otro»: el nombre nuevo tiene que distinguirlo, y si también choca vuelve a preguntar', () => {
  const x = reta({ fecha: '2026-12-16', lista: ['Carlos: yo', 'Gil: yo'] });
  assert.throws(() => llega(x, 'Carlos', { otroNombre: '  ' }), /apellido o un apodo/);
  assert.throws(() => llega(x, 'Carlos', { otroNombre: 'carlos' }), /mismo nombre/);
  assert.throws(() => llega(x, 'Carlos', { otroNombre: 'Gil' }), /Ya hay un «Gil» en la lista/);
  // «Reta · Carlos Ruiz» también está abierta (la abrieron a mano en Mesas): se pregunta por ésa.
  cuentas.abrirCuenta({ nombre: 'Reta · Carlos Ruiz', usuario: CAJA });
  const p = llega(x, 'Carlos', { otroNombre: 'Carlos Ruiz' });
  assert.equal(p.mismoNombre.cuenta, 'Reta · Carlos Ruiz');
  assert.match(p.mismoNombre.pregunta, /abierta en Mesas por Caja/);
  assert.equal(jugador(p.reta, 'Carlos').llego, false, 'nada se guardó');
  const y = llega(x, 'Carlos', { otroNombre: 'Carlos (el alto)' });
  assert.equal(cuentas.buscarCuenta(jugador(y, 'Carlos (el alto)').cuentaId).nombre, 'Reta · Carlos (el alto)');
});

test('mismo nombre en la MISMA reta (dos números que acaban igual): sólo se puede distinguir, no juntar', () => {
  const x = reta({ fecha: '2026-12-17', lista: ['+52 55 1111 2222: yo', '+52 33 9999 2222: yo'] });
  const [uno, dos] = x.jugadores.filter((j) => j.estado === 'dentro');
  const y = R.llego({ id: x.id, jugadorId: uno.id, usuario: CAJA });
  const suya = y.jugadores.find((j) => j.id === uno.id).cuentaId;
  const p = R.llego({ id: x.id, jugadorId: dos.id, usuario: CAJA });
  assert.equal(p.mismoNombre.cuenta, 'Reta · …2222');
  assert.equal(p.mismoNombre.puedeJuntar, false);
  assert.match(p.mismoNombre.pregunta, /de esta misma reta/);
  assert.throws(() => R.llego({ id: x.id, jugadorId: dos.id, juntarCon: suya, usuario: CAJA }), /misma reta/);
  const z = R.llego({ id: x.id, jugadorId: dos.id, otroNombre: 'Pepe', usuario: CAJA });
  const pepe = z.jugadores.find((j) => j.id === dos.id);
  assert.equal(pepe.nombre, 'Pepe');
  assert.equal(cuentas.buscarCuenta(pepe.cuentaId).nombre, 'Reta · Pepe');
  // El número con que escribió se le queda a Pepe en Clientes.
  const ficha = clientes.listarClientes().find((c) => c.nombre === 'Pepe');
  assert.match(String(ficha?.telefono ?? ''), /2222$/);
});

test('por la puerta de la tablet: la pregunta llega como aviso y la respuesta viaja en la petición', async () => {
  const x = reta({ fecha: '2026-12-18', lista: ['Ana: yo', 'Hugo: yo'] });
  // La Ana del domingo 6 ya llegó y su cuenta sigue abierta.
  llega(R.buscarReta(R.listarRetas(a(1, 10)).find((y) => y.fecha === '2026-12-06').id), 'Ana');
  let r = await pedir('POST', `/api/retas/${x.id}/llego`, { jugadorId: jugador(x, 'Ana').id });
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));
  assert.equal(r.cuerpo.ok, true);
  assert.equal(r.cuerpo.mismoNombre.cuenta, 'Reta · Ana');
  assert.equal(jugador(r.cuerpo.reta, 'Ana').llego, false);
  r = await pedir('POST', `/api/retas/${x.id}/llego`, { jugadorId: jugador(x, 'Ana').id, otroNombre: 'Ana Ruiz' });
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));
  assert.equal(r.cuerpo.mismoNombre, undefined);
  assert.equal(jugador(r.cuerpo.reta, 'Ana Ruiz').llego, true);
});

/* ── 2 · Los pendientes de la revisión anterior ────────────────────────── */

test('la renta repartida en parejas fijas da la renta exacta (ni un centavo de más)', () => {
  // El núcleo: una pareja sólo sube de dos en dos.
  assert.deepEqual(repartirPorRenglon(80000, [1, 2, 2, 2]), [11428, 11429, 11429, 11428]);
  assert.deepEqual(repartirPorRenglon(80001, [2, 1, 2]), [16000, 16001, 16000], 'el centavo non, a quien paga solo');
  assert.deepEqual(repartirPorRenglon(1000, [2], 3), [200], 'los que no han llegado también cuentan');
  assert.equal([1, 2, 2, 2].reduce((s, w, i) => s + w * repartirPorRenglon(80000, [1, 2, 2, 2])[i], 0), 80000);
  assert.deepEqual(repartirPorRenglon(101, [2, 2]), [25, 25], 'un centavo suelto entre puras parejas: no se cobra de más');

  // Llega primero uno sin pareja y luego tres parejas: 7 personas.
  const r = R.crearReta({ fecha: '2026-12-20', inicio: h(14), fin: h(16), canchas: [1], max: 18, formato: 'parejas',
    cobro: 'repartir', usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['Solo: yo', 'Juan: yo + Ana', 'Pedro: yo + Luisa', 'Beto: yo + Caro']), usuario: CAJA }).reta;
  for (const n of ['Solo', 'Juan', 'Pedro', 'Beto']) x = llega(x, n);
  x = R.moverVivo({ id: r.id, accion: 'acomodar', usuario: CAJA, ahora: a(20, 14) }).reta;
  const lineas = x.jugadores.filter((j) => j.llego).map((j) => lineasDe(j.cuentaId)[0]);
  const suma = lineas.reduce((s, l) => s + l.precio * l.cant, 0);
  assert.equal(suma, x.renta, `las cuentas suman ${suma} y la renta es ${x.renta}`);
});

test('una cuenta de reta cancelada en Mesas: su parte de la renta se reparte al momento', async () => {
  const r = R.crearReta({ fecha: '2026-12-21', inicio: h(14), fin: h(16), canchas: [1], max: 18, cobro: 'repartir',
    usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['K1: yo', 'K2: yo', 'K3: yo', 'K4: yo']), usuario: CAJA }).reta;
  for (const n of ['K1', 'K2', 'K3', 'K4']) x = llega(x, n);
  x = R.moverVivo({ id: r.id, accion: 'acomodar', usuario: CAJA, ahora: a(21, 14) }).reta;
  const k1 = jugador(x, 'K1');
  cobro.registrarCobro({ cuentaId: k1.cuentaId, metodo: 'efectivo', recibido: k1.precio, usuario: CAJA });
  // Caja cancela en Mesas la cuenta de K4 (por la puerta de la tablet).
  const k4 = jugador(x, 'K4');
  const c = await pedir('POST', `/api/cuentas/${k4.cuentaId}/cancelar`, { motivo: 'no vino, era otro' });
  assert.equal(c.codigo, 200, JSON.stringify(c.cuerpo));
  // Sin otra llegada ni cierre: K2 y K3 ya traen lo que falta. Si pagan ahora, la renta entra completa.
  x = R.buscarReta(r.id);
  for (const n of ['K2', 'K3']) {
    const j = jugador(x, n);
    cobro.registrarCobro({ cuentaId: j.cuentaId, metodo: 'efectivo', recibido: cuentas.buscarCuenta(j.cuentaId).totales.total, usuario: CAJA });
  }
  x = R.buscarReta(r.id);
  assert.equal(x.cobrado, x.renta, 'el bar no pone la parte de la cuenta cancelada');
});

test('«5 · Cierre»: quien tiene la cuenta cancelada no sale en «Falta que paguen»', () => {
  const x = reta({ fecha: '2026-12-22', lista: ['M1: yo', 'M2: yo', 'M3: yo'] });
  let y = x;
  for (const n of ['M1', 'M2', 'M3']) y = llega(y, n);
  cuentas.cancelarCuenta({ cuentaId: jugador(y, 'M3').cuentaId, motivo: 'se equivocó de reta', usuario: CAJA });
  cobro.registrarCobro({ cuentaId: jugador(y, 'M1').cuentaId, metodo: 'efectivo', recibido: 10000, usuario: CAJA });
  y = R.buscarReta(x.id);
  assert.deepEqual(y.faltanDePagar, ['M2']);
});

test('al cerrar la reta, la tele ya no enseña jugadores en las canchas', () => {
  const x = reta({ fecha: '2026-12-23', lista: ['N1: yo', 'N2: yo', 'N3: yo', 'N4: yo', 'N5: yo'] });
  let y = x;
  for (const n of ['N1', 'N2', 'N3', 'N4', 'N5']) y = llega(y, n);
  const ahora = a(23, 15);
  R.moverVivo({ id: x.id, accion: 'acomodar', usuario: CAJA, ahora });
  R.moverVivo({ id: x.id, accion: 'punto', cancha: 1, lado: 0, delta: 1, usuario: CAJA, ahora });
  R.moverVivo({ id: x.id, accion: 'terminar', cancha: 1, quedan: 'todos', usuario: CAJA, ahora });
  assert.ok(R.tablero(ahora, x.id).reta.vivo.canchas[0].lugares.some(Boolean), 'en juego sí se ven');
  R.cerrarReta({ id: x.id, usuario: CAJA, ahora: a(23, 16) });
  const t = R.tablero(a(23, 16, 10), x.id).reta;
  assert.equal(t.estado, 'cerrada');
  assert.deepEqual(t.vivo.canchas.flatMap((c) => c.lugares.filter(Boolean)), []);
  assert.deepEqual(t.vivo.fila, []);
  assert.equal(t.tabla.length, 4, 'la tabla (los resultados) sí se queda');
});

test('«Terminó el partido» en una cancha que otra pantalla quitó: avisa qué pasó', () => {
  const x = reta({ fecha: '2026-12-24', canchas: [1, 2], lista: ['Q1: yo', 'Q2: yo', 'Q3: yo', 'Q4: yo'] });
  let y = x;
  for (const n of ['Q1', 'Q2', 'Q3', 'Q4']) y = llega(y, n);
  const ahora = a(24, 15);
  R.moverVivo({ id: x.id, accion: 'poner', nombre: 'Q1', cancha: 2, lugar: 0, usuario: CAJA, ahora });
  R.moverVivo({ id: x.id, accion: 'poner', nombre: 'Q2', cancha: 2, lugar: 2, usuario: CAJA, ahora });
  // La otra tablet quita la cancha 2 de la reta.
  R.ajustarReta({ id: x.id, canchas: [1], usuario: CAJA, ahora });
  assert.throws(() => R.moverVivo({ id: x.id, accion: 'terminar', cancha: 2, quedan: 'nadie', esperado: ['Q1', null, 'Q2', null], puntos: [0, 0], usuario: CAJA, ahora }),
    /ya no es de esta reta/);
});

test('«cobrado de la reta» con descuento de monto fijo: lo que de verdad entró', () => {
  const x = reta({ fecha: '2026-12-25', lista: ['P1: yo'] });
  const y = llega(x, 'P1');
  const id = jugador(y, 'P1').cuentaId;
  // Se toma una cerveza ($50 aparte) y caja le hace $60 de descuento a la cuenta.
  const cerveza = con.base().prepare("SELECT id, precio FROM productos WHERE activo = 1 AND nombre = 'Cerveza'").get();
  cuentas.anotarLinea({ cuentaId: id, productoId: cerveza.id, cant: 1, usuario: CAJA });
  cuentas.ponerDescuento({ cuentaId: id, tipo: 'monto', valor: 6000, motivo: 'cliente frecuente', usuario: CAJA });
  const c = cuentas.buscarCuenta(id);
  cobro.registrarCobro({ cuentaId: id, metodo: 'efectivo', recibido: c.totales.total, usuario: CAJA });
  // La reta es 10000 de un consumo de 10000 + cerveza: le toca su parte del descuento.
  const esperado = Math.round(10000 * (c.totales.consumo - 6000) / c.totales.consumo);
  assert.equal(R.buscarReta(x.id).cobrado, esperado);
  assert.ok(esperado < 10000);
});

test('una reta nueva sin decir cómo se organiza es de canchas en vivo («libre»)', () => {
  const r = R.crearReta({ fecha: '2026-12-26', inicio: h(14), fin: h(16), canchas: [1], usuario: CAJA, ahora: a(1, 10) });
  assert.equal(r.organiza, 'libre');
});
