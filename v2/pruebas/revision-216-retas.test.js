/**
 * PRUEBAS · REVISIÓN DE LAS RETAS ANTES DE PRODUCCIÓN (versión 2.1.5 → 2.1.6)
 * ─────────────────────────────────────────────────────────────────────────────
 * Cada prueba repite una falla encontrada al revisar las retas como se juegan
 * en el bar: el chat de WhatsApp tal como lo escribe la gente, el cupo y la
 * lista de espera, la renta repartida, las canchas en vivo con dos pantallas
 * a la vez y la tele. Todas fallaban antes de su arreglo.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { leerChat, tituloDeFabrica } from '../nucleo/retas.js';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-revision-216-retas-'));
process.env.RESTA_DATOS = CARPETA;

let con, R, cuentas, CAJA;
const h = (hh, mm = 0) => hh * 60 + mm;
const a = (dia, hh, mm = 0) => new Date(2026, 11, dia, hh, mm).getTime();
// Como lo exporta Android en México: «p. m.» con espacios que no se ven.
const chat = (lineas) => lineas.map((l, i) => `6/12/26, 3:${String(i).padStart(2, '0')} p. m. - ${l}`).join('\n');
const nombres = (r) => r.dentro.map((j) => j.nombre);

before(async () => {
  con = await import('../datos/conexion.js');
  R = await import('../datos/repos/retas.js');
  cuentas = await import('../datos/repos/cuentas.js');
  const { crearUsuario } = await import('../datos/repos/usuarios.js');
  con.abrirBase({ silencioso: true });
  CAJA = crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });
});

after(() => { con.cerrarBase(); rmSync(CARPETA, { recursive: true, force: true }); });

/**
 * «Llegó». Estas pruebas usan los mismos nombres («A», «Ana») en retas
 * distintas y sus cuentas siguen abiertas: antes se juntaban en silencio en
 * una sola cuenta. Ahora RESTA pregunta «¿Es la misma persona?» (30-nov-2026);
 * aquí se contesta «Sí, es él», que es lo que pasaba antes y no cambia lo que
 * prueban (ver `pruebas/retas-mismo-nombre.test.js`).
 */
function llegar(datos) {
  const x = R.llego(datos);
  return x.mismoNombre ? R.llego({ ...datos, juntarCon: x.mismoNombre.cuentaId }) : x;
}

/** Una reta de canchas en vivo (como todas las nuevas) con gente que ya llegó. */
function retaLibre({ fecha = '2026-12-06', canchas = [1], lista, llegan = lista, ...mas }) {
  const r = R.crearReta({ fecha, inicio: h(14), fin: h(17), canchas, max: 18, cobro: 'fijo', precio: 10000,
    organiza: 'libre', usuario: CAJA, ahora: a(1, 10), ...mas });
  let x = R.guardarLista({ id: r.id, texto: chat(lista.map((n) => `${n}: yo`)), usuario: CAJA, ahora: a(1, 10) }).reta;
  for (const n of llegan) x = llegar({ id: r.id, jugadorId: x.jugadores.find((j) => j.nombre === n).id, usuario: CAJA, ahora: a(6, 14) });
  return x;
}
const vivo = (id, accion, d = {}) => R.moverVivo({ id, accion, usuario: CAJA, ahora: a(6, 14, 30), ...d }).reta;

/* ── El chat de WhatsApp ───────────────────────────────────────────────── */

test('chat: «yo + Ana 🎾» también anota a Ana (el emoji la dejaba fuera)', () => {
  const r = leerChat(chat(['Carlos: yo + Ana 🎾', 'Beto: yo con Luisa 😁', 'Paty: yo + Zoë']));
  assert.deepEqual(nombres(r), ['Carlos', 'Ana', 'Beto', 'Luisa', 'Paty', 'Zoë']);
  assert.equal(r.dentro.find((j) => j.nombre === 'Ana').invitadoPor, 'Carlos');
});

test('chat: «yo» y más tarde «voy con Ana»: Ana aparta su lugar', () => {
  const r = leerChat(chat(['Carlos: yo', 'Carlos: voy con Ana 😊']));
  assert.deepEqual(nombres(r), ['Carlos', 'Ana']);
  assert.equal(r.personas, 2);
});

test('chat en parejas: Ana sola y luego «Carlos: yo + Ana» no cuenta a Ana dos veces', () => {
  const r = leerChat(chat(['Ana: yo', 'Carlos: yo', 'Carlos: yo + Ana']), { formato: 'parejas' });
  assert.deepEqual(r.dentro.map((j) => [j.nombre, j.pareja]), [['Carlos', 'Ana']]);
  assert.equal(r.personas, 2, 'dos personas, no tres');
});

test('chat: «yo + Ana y Beto» son dos personas más, no una llamada «Ana y Beto»', () => {
  const r = leerChat(chat(['Carlos: yo + Ana y Beto']));
  assert.deepEqual(nombres(r), ['Carlos', 'Ana', 'Beto']);
  assert.equal(r.personas, 3);
  // Lo que no es nombre sigue sin entrar.
  assert.deepEqual(nombres(leerChat(chat(['Juan: voy con Ana y llego tarde']))), ['Juan', 'Ana']);
});

test('chat: «yo, pero no llego antes de las 3» es un sí; no lo saca de la lista', () => {
  const r = leerChat(chat(['Juan: yo', 'Juan: yo, pero no llego antes de las 3', 'Pepe: voy! no puedo faltar', 'Luis: no puedo, perdón']));
  assert.deepEqual(nombres(r), ['Juan', 'Pepe']);
  assert.equal(r.bajas.length, 0, 'Luis nunca se anotó: no hay a quién bajar');
});

test('chat: «siempre no» y «ya no vamos» son bajas (y «ya no vamos» se lleva a quien trajo)', () => {
  const r = leerChat(chat(['Carlos: yo', 'Gordo: yo + Rubén', 'Ana: yo', 'Carlos: siempre no 😞', 'Gordo: ya no vamos']));
  assert.deepEqual(nombres(r), ['Ana']);
  assert.deepEqual(r.bajas.map((b) => b.nombre), ['Carlos', 'Gordo', 'Rubén']);
  // «ya no voy» (singular) sigue bajando sólo a quien lo escribe.
  assert.deepEqual(nombres(leerChat(chat(['Gordo: yo + Rubén', 'Gordo: ya no voy']))), ['Rubén']);
});

test('parejas: «Ana: ya no voy» después de anotarla con Carlos: Carlos paga UNA entrada', () => {
  const r = R.crearReta({ fecha: '2026-12-08', inicio: h(14), fin: h(16), canchas: [3], max: 8, formato: 'parejas',
    cobro: 'fijo', precio: 10000, organiza: 'libre', usuario: CAJA, ahora: a(1, 10) });
  const antes = ['Carlos: yo + Ana', 'Pedro: yo + Luisa'];
  R.guardarLista({ id: r.id, texto: chat(antes), usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat([...antes, 'Ana: ya no voy']), usuario: CAJA, ahora: a(1, 11) }).reta;
  assert.equal(x.personas, 3);
  assert.equal(x.jugadores.find((j) => j.nombre === 'Carlos').pareja, null);
  x = llegar({ id: r.id, jugadorId: x.jugadores.find((j) => j.nombre === 'Carlos').id, usuario: CAJA, ahora: a(8, 14) });
  const c = cuentas.buscarCuenta(x.jugadores.find((j) => j.nombre === 'Carlos').cuentaId);
  assert.equal(c.nombre, 'Reta · Carlos');
  assert.equal(c.totales.total, 10000, 'antes: $200, la entrada de Ana que no vino');
});

/* ── El cupo y la lista de espera ──────────────────────────────────────── */

test('subir el máximo en ⚙️ Ajustes sube a los de la lista de espera', () => {
  const r = R.crearReta({ fecha: '2026-12-09', inicio: h(14), fin: h(16), canchas: [2], max: 4, cobro: 'fijo', precio: 10000,
    organiza: 'libre', usuario: CAJA, ahora: a(1, 10) });
  R.guardarLista({ id: r.id, texto: chat(['A: yo', 'B: yo', 'C: yo', 'D: yo', 'E: yo', 'F: yo']), usuario: CAJA, ahora: a(1, 10) });
  const x = R.ajustarReta({ id: r.id, max: 6, usuario: CAJA, ahora: a(1, 11) }).reta;
  assert.equal(x.personas, 6);
  assert.equal(x.jugadores.filter((j) => j.estado === 'espera').length, 0);
  assert.doesNotMatch(x.textos.lista, /Quedan \*2\* lugares/, 'el grupo leía «quedan 2» con dos en espera');
});

test('si se baja una pareja (2 lugares) suben los dos siguientes de la espera', () => {
  const r = R.crearReta({ fecha: '2026-12-10', inicio: h(14), fin: h(16), canchas: [1], max: 4, formato: 'parejas',
    cobro: 'fijo', precio: 10000, organiza: 'libre', usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['Juan: yo + Sofi', 'Mario: yo + Paty', 'Leo: yo', 'Toño: yo']), usuario: CAJA, ahora: a(1, 10) }).reta;
  x = R.darDeBaja({ id: r.id, jugadorId: x.jugadores.find((j) => j.nombre === 'Juan').id, usuario: CAJA, ahora: a(1, 11) });
  assert.deepEqual(x.jugadores.filter((j) => j.estado === 'dentro').map((j) => j.nombre), ['Mario', 'Leo', 'Toño']);
  assert.equal(x.personas, 4);
});

/* ── La renta repartida ────────────────────────────────────────────────── */

test('renta repartida en una reta de canchas en vivo: al acomodar, la pagan los que SÍ llegaron', () => {
  const r = R.crearReta({ fecha: '2026-12-06', inicio: h(14), fin: h(16), canchas: [1], max: 12, cobro: 'repartir',
    organiza: 'libre', usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['Ra: yo', 'Rb: yo', 'Rc: yo', 'Rd: yo', 'Re: yo', 'Rf: yo', 'Rg: yo', 'Rh: yo']), usuario: CAJA, ahora: a(1, 10) }).reta;
  for (const n of ['Ra', 'Rb', 'Rc']) x = llegar({ id: r.id, jugadorId: x.jugadores.find((j) => j.nombre === n).id, usuario: CAJA, ahora: a(6, 14) });
  // Sin rondas no hay «▶ Empezar»: la reta empieza al acomodar al primero.
  x = vivo(r.id, 'acomodar');
  assert.equal(x.estado, 'jugando');
  const suma = x.jugadores.filter((j) => j.llego).reduce((s, j) => s + cuentas.buscarCuenta(j.cuentaId).totales.total, 0);
  assert.equal(suma, x.renta, 'antes cada uno seguía con 1/8 de la renta y el bar ponía el resto');
  assert.equal(x.jugadores.find((j) => j.nombre === 'Ra').precio, x.precioPorPersona, 'lo que dice la pantalla es lo que trae la cuenta');
});

test('renta repartida: agregar una cancha en ⚙️ Ajustes pone al día las cuentas que no han pagado', () => {
  const r = R.crearReta({ fecha: '2026-12-11', inicio: h(10), fin: h(12), canchas: [1], max: 12, cobro: 'repartir',
    organiza: 'libre', usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['Ximena: yo', 'Yahir: yo']), usuario: CAJA, ahora: a(1, 10) }).reta;
  for (const j of x.jugadores) x = llegar({ id: r.id, jugadorId: j.id, usuario: CAJA, ahora: a(11, 10) });
  const antes = x.renta;
  x = R.ajustarReta({ id: r.id, canchas: [1, 2], usuario: CAJA, ahora: a(11, 10, 5) }).reta;
  assert.equal(x.renta, antes * 2);
  const suma = x.jugadores.reduce((s, j) => s + cuentas.buscarCuenta(j.cuentaId).totales.total, 0);
  assert.equal(suma, x.renta, 'la segunda cancha la ponía el bar');
});

/* ── Las canchas en vivo ───────────────────────────────────────────────── */

test('«Se fue» en una reta de canchas en vivo no avisa en rojo de rondas que no existen', () => {
  const x = retaLibre({ fecha: '2026-12-12', canchas: [2], lista: ['A', 'B', 'C', 'D'] });
  vivo(x.id, 'acomodar');
  vivo(x.id, 'terminar', { cancha: 2, quedan: 'todos' });
  const hecho = R.seFue({ id: x.id, jugadorId: x.jugadores.find((j) => j.nombre === 'A').id, usuario: CAJA, ahora: a(12, 15) });
  assert.equal(hecho.aviso, null, 'decía «las rondas no se pudieron rehacer»');
  assert.ok(!hecho.reta.vivo.canchas[0].lugares.includes('A'), 'y sale de la cancha');
});

test('🎲 Que RESTA los acomode: nunca 2 contra 1, ni con los que ganaron esperando rival', () => {
  let x = retaLibre({ fecha: '2026-12-13', lista: ['A', 'B', 'C', 'D', 'E'] });
  x = vivo(x.id, 'acomodar');
  x = vivo(x.id, 'punto', { cancha: 1, lado: 0, delta: 1 });
  // Ganaron A y B y se quedan; C y D se van a su casa: sólo E espera.
  x = vivo(x.id, 'terminar', { cancha: 1, quedan: 'ganadores' });
  for (const n of ['C', 'D']) x = R.seFue({ id: x.id, jugadorId: x.jugadores.find((j) => j.nombre === n).id, usuario: CAJA, ahora: a(13, 14, 31) }).reta;
  x = vivo(x.id, 'acomodar');
  const [c] = x.vivo.canchas;
  const izq = c.lugares.slice(0, 2).filter(Boolean).length, der = c.lugares.slice(2).filter(Boolean).length;
  assert.ok(!(Math.max(izq, der) === 2 && Math.min(izq, der) === 1), `quedó ${izq} contra ${der}`);
  assert.deepEqual(x.vivo.fila, ['E']);
});

test('intercambiar a dos que esperan los cambia de lugar en la fila', () => {
  let x = retaLibre({ fecha: '2026-12-14', lista: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7'] });
  x = vivo(x.id, 'acomodar');
  x = vivo(x.id, 'terminar', { cancha: 1, quedan: 'nadie' });
  const antes = x.vivo.fila;                      // Q5 Q6 Q7 (no han jugado) y luego Q1…Q4
  x = vivo(x.id, 'cambiar', { a: antes[0], b: antes[5] });
  const esperado = [...antes];
  [esperado[0], esperado[5]] = [esperado[5], esperado[0]];
  assert.deepEqual(x.vivo.fila, esperado);
});

test('dos pantallas: un «Terminó el partido» atrasado no termina el partido nuevo', () => {
  let x = retaLibre({ fecha: '2026-12-15', canchas: [3], lista: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] });
  x = vivo(x.id, 'acomodar');
  const visto = x.vivo.canchas[0];                // lo que tiene la tablet en pantalla
  // La caja termina ese partido y RESTA acomoda a los que esperaban.
  vivo(x.id, 'terminar', { cancha: 3, quedan: 'nadie', esperado: visto.lugares, puntos: visto.p });
  x = vivo(x.id, 'acomodar');
  const nuevo = x.vivo.canchas[0].lugares;
  // La tablet, atrasada, toca «Terminó» del partido viejo.
  assert.throws(() => vivo(x.id, 'terminar', { cancha: 3, quedan: 'nadie', esperado: visto.lugares, puntos: visto.p }), /otra pantalla/);
  x = R.buscarReta(x.id, a(6, 14, 31));
  assert.deepEqual(x.vivo.canchas[0].lugares, nuevo, 'los que acababan de entrar siguen jugando');
  assert.equal(x.partidosLibres.length, 1);
});

test('dos pantallas: «Se quedan los cuatro» y un segundo «Terminó» no anota el partido dos veces', () => {
  let x = retaLibre({ fecha: '2026-12-16', canchas: [3], lista: ['A', 'B', 'C', 'D'] });
  x = vivo(x.id, 'acomodar');
  for (let i = 0; i < 3; i++) x = vivo(x.id, 'punto', { cancha: 3, lado: 1, delta: 1 });
  const visto = x.vivo.canchas[0];
  vivo(x.id, 'terminar', { cancha: 3, quedan: 'todos', esperado: visto.lugares, puntos: visto.p });
  assert.throws(() => vivo(x.id, 'terminar', { cancha: 3, quedan: 'todos', esperado: visto.lugares, puntos: visto.p }), /otra pantalla/);
  assert.equal(R.buscarReta(x.id).partidosLibres.length, 1);
});

test('dos pantallas: poner a alguien en un lugar «Libre» que otra ya llenó no saca a ése', () => {
  let x = retaLibre({ fecha: '2026-12-17', canchas: [2], lista: ['A', 'B', 'C'] });
  x = vivo(x.id, 'poner', { nombre: 'A', cancha: 2, lugar: 0, habia: null });
  // En la caja ponen a B en el lugar 2; la tablet todavía lo ve libre y pone a C.
  vivo(x.id, 'poner', { nombre: 'B', cancha: 2, lugar: 2, habia: null });
  assert.throws(() => vivo(x.id, 'poner', { nombre: 'C', cancha: 2, lugar: 2, habia: null }), /otra pantalla/);
  assert.deepEqual(R.buscarReta(x.id).vivo.canchas[0].lugares, ['A', null, 'B', null]);
  // Y un punto tocado sobre una cancha que ya cambió tampoco va a dar al partido equivocado.
  assert.throws(() => vivo(x.id, 'punto', { cancha: 2, lado: 0, delta: 1, esperado: ['A', null, null, null] }), /otra pantalla/);
});

test('anotar a mano un partido sólo con gente que llegó (no con uno en espera)', () => {
  const r = R.crearReta({ fecha: '2026-12-18', inicio: h(14), fin: h(16), canchas: [1], max: 4, cobro: 'fijo', precio: 10000,
    organiza: 'libre', usuario: CAJA, ahora: a(1, 10) });
  let x = R.guardarLista({ id: r.id, texto: chat(['A: yo', 'B: yo', 'C: yo', 'D: yo', 'E: yo']), usuario: CAJA, ahora: a(1, 10) }).reta;
  for (const n of ['A', 'B']) x = llegar({ id: r.id, jugadorId: x.jugadores.find((j) => j.nombre === n).id, usuario: CAJA, ahora: a(18, 14) });
  vivo(r.id, 'acomodar');
  assert.throws(() => R.anotarPartido({ id: r.id, equipo1: ['A'], equipo2: ['E'], puntos1: 11, puntos2: 3, usuario: CAJA }), /no está en la lista/);
  assert.equal(R.anotarPartido({ id: r.id, equipo1: ['A'], equipo2: ['B'], puntos1: 11, puntos2: 3, usuario: CAJA }).tabla.length, 2);
});

/* ── La tele ───────────────────────────────────────────────────────────── */

test('la tele no enseña el teléfono de quien se anotó sin estar guardado', () => {
  const r = R.crearReta({ fecha: '2026-12-19', inicio: h(14), fin: h(17), canchas: [1, 2], max: 18, cobro: 'fijo', precio: 10000,
    organiza: 'libre', usuario: CAJA, ahora: a(1, 10) });
  const texto = ['29/11/26, 10:03 p. m. - +52 55 1111 2222: yo', '29/11/26, 10:04 p. m. - Ana: yo',
    '29/11/26, 10:05 p. m. - Beto: yo', '29/11/26, 10:06 p. m. - +52 1 33 4444 5555: yo'].join('\n');
  let x = R.guardarLista({ id: r.id, texto, usuario: CAJA, ahora: a(1, 10) }).reta;
  assert.ok(x.jugadores.some((j) => j.nombre === '+52 55 1111 2222'), 'en caja sí llega con su número');
  for (const j of x.jugadores) x = llegar({ id: r.id, jugadorId: j.id, usuario: CAJA, ahora: a(19, 14) });
  x = vivo(r.id, 'poner', { nombre: '+52 55 1111 2222', cancha: 1, lugar: 0 });
  x = vivo(r.id, 'poner', { nombre: 'Ana', cancha: 1, lugar: 2 });
  x = vivo(r.id, 'punto', { cancha: 1, lado: 1, delta: 1 });
  x = vivo(r.id, 'terminar', { cancha: 1, quedan: 'todos' });   // va a la tabla: Ana 1-0
  const t = R.tablero(a(19, 15), r.id);
  const todo = JSON.stringify(t);
  for (const pedazo of ['1111', '2222 ', '5511112222', '4444', '3344445555']) assert.ok(!todo.includes(pedazo), `se ve «${pedazo}» en la tele`);
  assert.ok(t.reta.tabla.some((f) => f.nombre === 'Jugador ···2222'), 'en la tabla sale disfrazado');
  assert.ok(t.reta.vivo.canchas[0].lugares.includes('Jugador ···2222'), 'y en la cancha');
  assert.ok(t.reta.vivo.fila.includes('Jugador ···5555'), 'y en «Siguen»');
  assert.equal(todo.includes('precio'), false);
});

/* ── Nueva reta ────────────────────────────────────────────────────────── */

test('el nombre de fábrica sigue al día escogido («Retas lunes», no «Retas domingo»)', () => {
  assert.equal(tituloDeFabrica('2026-11-30'), 'Retas lunes');
  assert.equal(tituloDeFabrica('2026-12-06'), 'Retas domingo');
  assert.equal(tituloDeFabrica('2026-12-05'), 'Retas sábado');
  // La pantalla lo usa al cambiar la fecha si nadie escribió el nombre.
  const vista = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../cliente/js/vistas/retas.js'), 'utf8');
  assert.doesNotMatch(vista, /titulo: 'Retas domingo'/);
  assert.match(vista, /if \(!R\.borrador\.tituloAMano\)[\s\S]{0,80}tituloDeFabrica\(t\.value\)/);
});

/* ── Lo que manda la tablet y las canchas que aparta la reta ───────────── */

test('la hora la pone la laptop: un `ahora` en lo que manda la tablet no cambia la llegada', async () => {
  const { default: Fastify } = await import('fastify');
  const { registrarRutasRetas } = await import('../servidor/rutas/retas.js');
  const { abrirSesion } = await import('../datos/repos/usuarios.js');
  const app = Fastify();
  registrarRutasRetas(app);
  try {
    const r = R.crearReta({ fecha: '2026-12-21', inicio: h(14), fin: h(16), canchas: [1], max: 8, precio: 10000,
      organiza: 'libre', usuario: CAJA, ahora: a(1, 10) });
    const x = R.guardarLista({ id: r.id, texto: chat(['Horacio: yo']), usuario: CAJA, ahora: a(1, 10) }).reta;
    const viejo = new Date(2020, 0, 1).getTime();
    const antes = Date.now();
    const res = await app.inject({ method: 'POST', url: `/api/retas/${r.id}/llego`,
      headers: { 'x-pase': abrirSesion(CAJA.id) }, payload: { jugadorId: x.jugadores[0].id, ahora: viejo } });
    assert.equal(res.statusCode, 200, res.body);
    const llegoMs = R.buscarReta(r.id).jugadores[0].llegoMs;
    assert.ok(llegoMs >= antes, `llegó «el 1 de enero de 2020» (${new Date(llegoMs).toISOString()})`);
  } finally { await app.close(); }
});

test('la reta no aparta una cancha donde están jugando en tiempo libre', async () => {
  const C = await import('../datos/repos/canchas.js');
  // Desde la 1 de la tarde juegan en la cancha 2 sin hora de salida; son las 2:30.
  C.jugarAhora({ cancha: 2, nombre: 'Walk-in libre', duracion: null, usuario: CAJA, ahora: a(20, 13) });
  assert.throws(() => R.crearReta({ fecha: '2026-12-20', inicio: h(14, 30), fin: h(17), canchas: [2], usuario: CAJA,
    organiza: 'libre', ahora: a(20, 14, 30) }), /Walk-in libre/);
  const r = R.crearReta({ fecha: '2026-12-20', inicio: h(14, 30), fin: h(17), canchas: [3], usuario: CAJA,
    organiza: 'libre', ahora: a(20, 14, 30) });
  assert.throws(() => R.ajustarReta({ id: r.id, canchas: [2, 3], usuario: CAJA, ahora: a(20, 14, 35) }), /Walk-in libre/);
});

test('la cuenta en Mesas de quien llegó con su número dice «Reta · …2222», no el teléfono entero', () => {
  // Las cuentas de Mesas las ven todos, meseros incluidos. En la lista de la
  // reta (sólo caja) el número sigue completo.
  const x = retaLibre({ fecha: '2026-12-27', lista: ['+52 55 1111 2222', 'Ana'] });
  const jugador = x.jugadores.find((j) => j.nombre.includes('1111'));
  assert.ok(jugador, 'en la lista de caja sigue el número');
  const cuenta = cuentas.buscarCuenta(jugador.cuentaId ?? jugador.cuenta_id);
  assert.equal(cuenta.nombre, 'Reta · …2222');
});
