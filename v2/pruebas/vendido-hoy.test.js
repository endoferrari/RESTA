/**
 * PRUEBAS · 📊 LO VENDIDO HOY, Y LO QUE FALTABA DE CANCHAS
 * ─────────────────────────────────────────────────────────────────────────────
 * Se corren con:   npm test
 *
 * Primera parte: la lista de «lo vendido hoy» con cantidades que pidió
 * Rosendo. Lo que se comprueba es lo que le importa al bar:
 *   · salen TODOS los productos (no sólo los 17 del almacén), por familia, y
 *     cada uno con sus variantes del submenú (Cerveza: Heineken · Sol);
 *   · lo cobrado, lo que sigue en mesas abiertas y lo de cortesía van aparte,
 *     y lo cancelado no cuenta;
 *   · «hoy» es la noche del bar (el turno), no el día del calendario: el
 *     turno del sábado que se cerró a las 2:30 del domingo es «el de hoy» el
 *     domingo a mediodía;
 *   · una michelada es michelada, no cerveza (el almacén la contaba así).
 *
 * Segunda parte: cuatro pendientes de canchas de la revisión anterior, cada
 * uno con la prueba que fallaba antes del arreglo.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-vendido-'));
process.env.RESTA_DATOS = CARPETA;

let abrirBase, cerrarBase, base;
let cuentas, cobro, turnos, C, N, corte, plantillas, documento;
let loVendido, Fastify, registrarRutasTurnos, registrarRutasCanchas, registrarRutasCuentas;
let escribirAjuste;
let usuarios, ANA, CAJA, JEFE;
let cerveza, michelada, whisky, papas;

const h = (hh, mm = 0) => hh * 60 + mm;
// Febrero de 2027, en hora de la laptop: lejos de cualquier fecha real, para
// que las pruebas de canchas no dependan de cuándo se corran.
const feb = (dia, hh, mm = 0) => new Date(2027, 1, dia, hh, mm).getTime();

before(async () => {
  ({ abrirBase, cerrarBase, base } = await import('../datos/conexion.js'));
  cuentas = await import('../datos/repos/cuentas.js');
  cobro = await import('../datos/repos/cobro.js');
  turnos = await import('../datos/repos/turnos.js');
  C = await import('../datos/repos/canchas.js');
  N = await import('../nucleo/canchas.js');
  corte = await import('../nucleo/corte.js');
  plantillas = await import('../impresion/plantillas.js');
  documento = await import('../impresion/documento.js');
  usuarios = await import('../datos/repos/usuarios.js');
  ({ loVendido } = await import('../datos/repos/vendido.js'));
  ({ escribirAjuste } = await import('../datos/repos/ajustes.js'));
  ({ default: Fastify } = await import('fastify'));
  ({ registrarRutasTurnos } = await import('../servidor/rutas/turnos.js'));
  ({ registrarRutasCanchas } = await import('../servidor/rutas/canchas.js'));
  ({ registrarRutasCuentas } = await import('../servidor/rutas/cuentas.js'));
  const { listarProductos } = await import('../datos/repos/productos.js');

  abrirBase({ silencioso: true });
  // Sin papel: aquí importa lo que se cuenta y lo que contesta la ruta.
  escribirAjuste('impresora.activa', '0');

  ANA  = usuarios.crearUsuario({ nombre: 'Ana',  pin: '1111', rol: 'mesero' });
  CAJA = usuarios.crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });
  JEFE = usuarios.crearUsuario({ nombre: 'Rosendo', pin: '3333', rol: 'admin' });

  const bebidas = listarProductos({ familia: 'Bebidas' });
  cerveza   = bebidas.find((p) => p.nombre === 'Cerveza');
  michelada = bebidas.find((p) => p.nombre === 'Michelada (salsas)');
  whisky    = bebidas.find((p) => p.nombre === 'Whisky Chivas');
  papas     = listarProductos({ familia: 'Comida' }).find((p) => p.nombre === 'Papas');
});

after(() => {
  cerrarBase();
  rmSync(CARPETA, { recursive: true, force: true });
});

/** Un servidor con las rutas que hacen falta aquí, sin el reloj de canchas corriendo. */
async function servidor() {
  const app = Fastify();
  app.setErrorHandler((e, _p, r) => r.code(e.statusCode && e.statusCode < 500 ? e.statusCode : 500)
    .send({ ok: false, error: e.message }));
  registrarRutasTurnos(app);
  registrarRutasCanchas(app);
  registrarRutasCuentas(app);
  await app.ready();
  return app;
}

/** Abre una mesa y le anota. `cosas`: [producto, cantidad, detalle]. */
function mesa(nombre, cosas, usuario = ANA) {
  const { cuenta } = cuentas.abrirCuenta({ nombre, usuario });
  for (const [p, cant, detalle = ''] of cosas) {
    cuentas.anotarLinea({ cuentaId: cuenta.id, productoId: p.id, cant, detalle, usuario });
  }
  return cuentas.buscarCuenta(cuenta.id);
}

const cobrar = (c) => cobro.registrarCobro({ cuentaId: c.id, metodo: 'tarjeta', usuario: CAJA });
const familia = (v, clave) => v.familias.find((f) => f.clave === clave);
const producto = (v, clave, nombre) => familia(v, clave)?.productos.find((p) => p.nombre === nombre);

/* ══ 1 · El cálculo, sin base de datos ══════════════════════════════════ */

test('agruparVendido separa cobrado, en mesas y cortesía, y desglosa las variantes', () => {
  const r = corte.agruparVendido([
    { clave: 'p:1', nombre: 'Cerveza', familia: 'Bebidas', detalle: 'Heineken', cant: 3 },
    { clave: 'p:1', nombre: 'Cerveza', familia: 'Bebidas', detalle: 'Sol', cant: 2 },
    { clave: 'p:1', nombre: 'Cerveza', familia: 'Bebidas', detalle: 'Sol', cant: 2, abierta: true },
    // Una cortesía en una mesa abierta es cortesía: nunca se va a cobrar.
    { clave: 'p:2', nombre: 'Papas', familia: 'Comida', detalle: '', cant: 1, cortesia: true, abierta: true },
    { clave: 'p:2', nombre: 'Papas', familia: 'Comida', detalle: '', cant: 2 },
    { clave: 'x', nombre: 'Algo raro', familia: null, detalle: '', cant: 1 },
  ], [{ clave: 'Bebidas', nombre: 'Bebidas', emoji: '🍹' }, { clave: 'Comida', nombre: 'Comida', emoji: '🍔' }]);

  assert.deepEqual(r.totales, { cobrado: 8, abierto: 2, cortesia: 1, total: 11 });
  assert.deepEqual(r.familias.map((f) => f.nombre), ['Bebidas', 'Comida', 'Otros'], 'en el orden de la carta, «Otros» al final');

  const cerv = r.familias[0].productos[0];
  assert.deepEqual([cerv.cobrado, cerv.abierto, cerv.cortesia, cerv.total], [5, 2, 0, 7]);
  assert.deepEqual(cerv.variantes.map((v) => `${v.etiqueta} ${v.total}`), ['Sol 4', 'Heineken 3'], 'la que más salió primero');

  const pap = r.familias[1].productos[0];
  assert.deepEqual([pap.cobrado, pap.abierto, pap.cortesia], [2, 0, 1]);
  assert.deepEqual(pap.variantes, [], '«Papas: sin especificar 3» no dice nada');
});

/* ══ 2 · La noche con la caja abierta ═══════════════════════════════════ */

let mesa1, mesa2;

test('salen TODOS los productos con sus variantes; lo cancelado no cuenta', () => {
  turnos.abrirTurno({ fondo: 0, usuario: CAJA });

  mesa1 = mesa('Mesa 1', [[cerveza, 3, 'Heineken'], [cerveza, 2, 'Sol'], [michelada, 1, 'Indio']]);
  cobrar(mesa1);

  // Sigue abierta: dos Sol anotadas y unas papas de cortesía.
  mesa2 = mesa('Mesa 2', [[cerveza, 2, 'Sol'], [papas, 1]]);
  const lineaPapas = mesa2.items.find((l) => l.nombre === 'Papas');
  cuentas.ponerCortesia({ cuentaId: mesa2.id, lineaId: lineaPapas.id, esCortesia: true, motivo: 'cumpleaños', usuario: CAJA });

  // Se fueron sin pedir nada: se cancela. Esas cuatro Indio no salieron.
  const mesa3 = mesa('Mesa 3', [[cerveza, 4, 'Indio']]);
  cuentas.cancelarCuenta({ cuentaId: mesa3.id, motivo: 'se equivocaron de mesa', usuario: CAJA });

  // Dos whiskys, uno de cortesía.
  const mesa4 = mesa('Mesa 4', [[whisky, 1], [whisky, 1, 'Derecho']]);
  const regalado = mesa4.items.find((l) => l.detalle === 'Derecho');
  cuentas.ponerCortesia({ cuentaId: mesa4.id, lineaId: regalado.id, esCortesia: true, motivo: 'cliente de la casa', usuario: CAJA });
  cobrar(cuentas.buscarCuenta(mesa4.id));

  const v = loVendido();
  assert.equal(v.periodo.motivo, 'abierto');
  assert.equal(v.periodo.conMesasAbiertas, true);

  const cerv = producto(v, 'Bebidas', 'Cerveza');
  assert.deepEqual([cerv.cobrado, cerv.abierto, cerv.cortesia, cerv.total], [5, 2, 0, 7], 'las 4 Indio canceladas no cuentan');
  assert.deepEqual(cerv.variantes.map((x) => `${x.etiqueta} ${x.total}`), ['Sol 4', 'Heineken 3']);

  // La michelada es michelada: en el almacén salía como cerveza.
  assert.equal(producto(v, 'Bebidas', 'Michelada (salsas)').cobrado, 1);

  const wh = producto(v, 'Bebidas', 'Whisky Chivas');
  assert.deepEqual([wh.cobrado, wh.cortesia, wh.total], [1, 1, 2]);

  const pap = producto(v, 'Comida', 'Papas');
  assert.deepEqual([pap.abierto, pap.cortesia], [0, 1], 'una cortesía en mesa abierta va como cortesía');

  assert.deepEqual(v.totales, { cobrado: 7, abierto: 2, cortesia: 2, total: 11 });
  assert.deepEqual(v.cuentas, { cobradas: 2, abiertas: 1 });
  assert.ok(familia(v, 'Bebidas') && v.familias.indexOf(familia(v, 'Bebidas')) < v.familias.indexOf(familia(v, 'Comida')),
    'las familias en el orden de la carta');
});

test('un cobro deshecho no cuenta dos veces: vuelve a «en mesas» y al cobrarlo regresa', () => {
  const m1 = cuentas.buscarCuenta(mesa1.id);
  cobro.anularUltimoPago({ cuentaId: m1.id, motivo: 'se cobró con la tarjeta equivocada', usuario: CAJA });

  let cerv = producto(loVendido(), 'Bebidas', 'Cerveza');
  assert.deepEqual([cerv.cobrado, cerv.abierto, cerv.total], [0, 7, 7], 'las 5 de la Mesa 1 volvieron a la mesa abierta');

  cobrar(cuentas.buscarCuenta(m1.id));
  cerv = producto(loVendido(), 'Bebidas', 'Cerveza');
  assert.deepEqual([cerv.cobrado, cerv.abierto, cerv.total], [5, 2, 7], 'y al volver a cobrarla, no se suman dos veces');
});

test('la ruta sólo la ve caja o administración, y el mismo toque no imprime dos veces', async () => {
  const app = await servidor();
  try {
    const caja = usuarios.abrirSesion(CAJA.id);
    const mesero = usuarios.abrirSesion(ANA.id);

    const r = await app.inject({ method: 'GET', url: '/api/vendido', headers: { 'x-pase': caja } });
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().vendido.totales.total, 11);

    const prohibido = await app.inject({ method: 'GET', url: '/api/vendido', headers: { 'x-pase': mesero } });
    assert.equal(prohibido.statusCode, 403, 'el mesero no ve lo vendido, igual que el corte');

    const malDia = await app.inject({ method: 'GET', url: '/api/vendido?fecha=2027-02-30', headers: { 'x-pase': caja } });
    assert.equal(malDia.statusCode, 400);

    const imprimir = () => app.inject({
      method: 'POST', url: '/api/vendido/imprimir', payload: {},
      headers: { 'x-pase': caja, 'x-folio-operacion': 'vendido-1' },
    });
    const primera = (await imprimir()).json();
    assert.equal(primera.impresion.impreso, false, 'la impresora está apagada en esta prueba');
    const repetida = (await imprimir()).json();
    assert.equal(repetida.impresion, null, 'el folio repetido no saca otra tira');
  } finally {
    await app.close();
  }
});

test('el papel sale en 80 y en 58 mm, con variantes y lo que falta cobrar', () => {
  const v = loVendido();
  for (const anchoMm of [80, 58]) {
    const papel = documento.aTexto(plantillas.vendido({ negocio: 'ONCE Social Lounge', vendido: v }), { anchoMm });
    const renglones = papel.split('\n');
    const ancho = documento.columnas(anchoMm);
    assert.ok(renglones.every((x) => x.length <= ancho), `nada se sale del papel de ${anchoMm} mm`);
    assert.match(papel, /LO VENDIDO/);
    assert.match(papel, /BEBIDAS\s+10/);
    assert.match(papel, /Cerveza\s+7/);
    assert.match(papel, /Sol 4 · Heineken 3/);
    assert.match(papel, /5 cobradas · 2 en mesas/);
    assert.match(papel, /1 cobrada · 1 de cortesía/, 'el whisky');
    assert.match(papel, /SALIÓ EN TOTAL\s+11/);
    assert.doesNotMatch(papel, /🍺|🍹/, 'los dibujitos no van al papel');
  }
});

/* ══ 3 · «Hoy» es la noche, no el calendario ════════════════════════════ */

let turnoSabado;

test('sin caja abierta, «hoy» es el turno que se cerró hoy, aunque se haya abierto ayer', () => {
  // Se cobra lo que quedaba y se cierra la caja.
  cobrar(cuentas.buscarCuenta(mesa2.id));
  const [t] = turnos.ultimosTurnos(1);
  turnos.cerrarTurno({ turnoId: t.id, efectivoContado: 0, usuario: CAJA });
  turnoSabado = t.id;

  // Ahora mismo: es el turno de hoy, ya cerrado, y no hay nada en mesas.
  let v = loVendido();
  assert.equal(v.periodo.motivo, 'hoy');
  assert.equal(v.periodo.conMesasAbiertas, false);
  assert.deepEqual(v.totales, { cobrado: 9, abierto: 0, cortesia: 2, total: 11 });

  // El bar cierra pasada la medianoche: se abrió el sábado 6 a las 6 de la
  // tarde y se cerró el domingo 7 a las 2:30. El domingo a mediodía, «lo
  // vendido hoy» es ESE turno. Por calendario, el domingo saldría vacío.
  base().prepare(`UPDATE turnos SET fecha = '2027-03-06', abierto = '2027-03-06 18:00:00',
                  cerrado = '2027-03-07 02:30:00' WHERE id = ?`).run(turnoSabado);
  v = loVendido({ ahora: new Date(2027, 2, 7, 13, 0).getTime() });
  assert.equal(v.periodo.motivo, 'hoy');
  assert.equal(v.periodo.turnos[0].id, turnoSabado);
  assert.equal(v.totales.total, 11);

  // El martes, sin caja ese día: sale el último turno, y se dice que es eso.
  v = loVendido({ ahora: new Date(2027, 2, 9, 13, 0).getTime() });
  assert.equal(v.periodo.motivo, 'ultimo');
  assert.match(v.periodo.nota, /no se ha abierto la caja/);
  assert.equal(v.totales.total, 11);
});

test('se puede escoger otro turno o un día entero, con lo cobrado sin caja', () => {
  assert.equal(loVendido({ turnoId: turnoSabado }).periodo.motivo, 'elegido');
  assert.throws(() => loVendido({ turnoId: 9999 }), /no existe/);

  // El sábado 6 entero: su turno.
  const sab = loVendido({ fecha: '2027-03-06' });
  assert.equal(sab.periodo.tipo, 'dia');
  assert.equal(sab.totales.total, 11);

  // Sin caja abierta se cobra igual (la caja lo avisa): eso no es de ningún
  // turno, pero el día entero sí lo enseña.
  const hoy = new Date().toLocaleDateString('sv-SE');
  const suelta = mesa('Barra', [[cerveza, 1, 'Amstel Ultra']], CAJA);
  cobrar(suelta);
  const dia = loVendido({ fecha: hoy });
  assert.equal(producto(dia, 'Bebidas', 'Cerveza').variantes[0].etiqueta, 'Amstel Ultra');
  assert.equal(dia.totales.total, 1, 'el turno del sábado no es de hoy');

  // Y una mesa abierta sin caja se avisa, para que nadie crea que se perdió.
  mesa('Mesa 9', [[papas, 1]]);
  assert.equal(loVendido().mesasSinTurno, 1);
});

/* ══ 4 · Canchas: lo que faltaba de la revisión anterior ═══════════════ */

test('las palas que no regresaron OTRO día cuentan en el botón de arranque', async () => {
  // El lunes 1 la Familia Ruiz se llevó 4 palas y se fue sin regresarlas.
  const r = C.jugarAhora({ cancha: 1, nombre: 'Familia Ruiz', duracion: 60, palas: 4, usuario: CAJA, ahora: feb(1, 18) });
  C.terminar({ id: r.id, usuario: CAJA, ahora: feb(1, 19) });

  // La pantalla mira HOY, y la reserva es de otro día: antes el botón sólo
  // sumaba las reservas del día a la vista y decía «0 palas fuera».
  const app = await servidor();
  try {
    const res = await app.inject({ method: 'GET', url: '/api/canchas', headers: { 'x-pase': usuarios.abrirSesion(CAJA.id) } });
    const d = res.json();
    assert.ok(!d.reservas.some((x) => x.nombre === 'Familia Ruiz'), 'no es del día que se mira');
    assert.equal(d.palasFuera?.palas, 4, 'el servidor manda el total de palas fuera, de cualquier día');
    assert.equal(d.palasFuera.quienes[0].nombre, 'Familia Ruiz');
    assert.equal(d.palasFuera.quienes[0].fecha, '2027-02-01');
  } finally {
    await app.close();
  }
  assert.equal(C.palasFueraDelBar(feb(3, 12)).palas, 4);

  // Y no se prestan las que no están: de 12, quedan 8.
  const otra = C.crearReserva({ fecha: '2027-02-03', cancha: 2, inicio: h(18), fin: h(19), nombre: 'Los del miércoles', usuario: CAJA, ahora: feb(3, 12) });
  assert.throws(() => C.empezar({ id: otra.id, palas: 10, usuario: CAJA, ahora: feb(3, 18) }), /Sólo quedan 8/);

  // Las regresan dos días después: ya no falta ninguna.
  C.devolver({ id: r.id, palas: 4, usuario: CAJA, ahora: feb(3, 12) });
  assert.equal(C.palasFueraDelBar(feb(3, 12)).palas, 0);
});

test('un horario de más de 24 horas se rechaza, con un aviso que dice cómo arreglarlo', async () => {
  const antes = C.leerConfig();

  // Abren 0:00 y cierran 2:00 de la madrugada: de 0:00 a 2:00 existe dos veces.
  assert.throws(
    () => C.guardarConfig({ config: { ...antes, abre: 0, cierra: h(26) }, usuario: JEFE }),
    (e) => e.statusCode === 400 && /26 h/.test(e.message) && /dos veces/.test(e.message) && /2:00 o más tarde/.test(e.message),
  );
  assert.deepEqual([C.leerConfig().abre, C.leerConfig().cierra], [antes.abre, antes.cierra], 'no se guardó nada');

  // Cerrar antes de abrir ya no regresa en silencio al horario de fábrica.
  assert.throws(() => C.guardarConfig({ config: { ...antes, abre: h(8), cierra: h(1) }, usuario: JEFE }), /antes de abrir[\s\S]*de la madrugada/);

  // Exactamente 24 horas sí: abren a las 2:00 y cierran a las 2:00 de la madrugada.
  assert.equal(C.guardarConfig({ config: { ...antes, abre: h(2), cierra: h(26) }, usuario: JEFE }).cierra, h(26));
  C.guardarConfig({ config: antes, usuario: JEFE });

  // Un horario así que ya estuviera guardado no se encima al leerlo.
  const n = N.normalizarConfig({ abre: 0, cierra: h(26) });
  assert.ok(n.cierra - n.abre <= h(24));
  assert.equal(N.problemaDeHorario(N.CONFIG_FABRICA), null);

  // Por la ruta, el administrador lee el aviso (400), no «algo falló».
  const app = await servidor();
  try {
    const res = await app.inject({
      method: 'PUT', url: '/api/canchas/config', headers: { 'x-pase': usuarios.abrirSesion(JEFE.id) },
      payload: { config: { ...antes, abre: 0, cierra: h(26) } },
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.json().error, /dos veces/);
  } finally {
    await app.close();
  }
});

test('no se reservan días que ya pasaron (con la hora de la laptop)', async () => {
  const lunes15 = feb(15, 12);
  assert.throws(
    () => C.crearReserva({ fecha: '2027-02-14', cancha: 3, inicio: h(18), fin: h(19), nombre: 'Tarde', usuario: CAJA, ahora: lunes15 }),
    /14\/02\/2027 ya pasó/,
  );
  assert.ok(C.crearReserva({ fecha: '2027-02-15', cancha: 3, inicio: h(18), fin: h(19), nombre: 'Hoy', usuario: CAJA, ahora: lunes15 }).id);
  assert.ok(C.crearReserva({ fecha: '2027-02-16', cancha: 3, inicio: h(18), fin: h(19), nombre: 'Mañana', usuario: CAJA, ahora: lunes15 }).id);

  // Con cierre a las 2:00, a las 0:40 del martes todavía es la noche del lunes:
  // lo que falta de ella se puede apartar.
  const antes = C.leerConfig();
  C.guardarConfig({ config: { ...antes, cierra: h(26) }, usuario: JEFE });
  try {
    const madrugada = feb(16, 0, 40);
    assert.ok(C.crearReserva({ fecha: '2027-02-15', cancha: 1, inicio: h(25), fin: h(26), nombre: 'Trasnochados', usuario: CAJA, ahora: madrugada }).id);
    assert.throws(() => C.crearReserva({ fecha: '2027-02-14', cancha: 1, inicio: h(20), fin: h(21), nombre: 'Tarde', usuario: CAJA, ahora: madrugada }), /ya pasó/);
  } finally {
    C.guardarConfig({ config: antes, usuario: JEFE });
  }

  // Por la ruta la hora la pone el servidor: anteayer no se reserva.
  const app = await servidor();
  try {
    const d = new Date(); d.setDate(d.getDate() - 2);
    const res = await app.inject({
      method: 'POST', url: '/api/canchas', headers: { 'x-pase': usuarios.abrirSesion(CAJA.id) },
      payload: { fecha: d.toLocaleDateString('sv-SE'), cancha: 1, inicio: h(18), fin: h(19), nombre: 'Atrasado' },
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.json().error, /ya pasó/);
  } finally {
    await app.close();
  }
});

test('en tiempo libre la versión de la cuenta sólo sube cuando cambia el precio de la renta', async () => {
  const empezo = feb(19, 10);
  const r = C.jugarAhora({ cancha: 2, nombre: 'Libres', duracion: null, usuario: CAJA, ahora: empezo });
  const conCerveza = cuentas.anotarLinea({ cuentaId: r.cuentaId, productoId: cerveza.id, cant: 1, detalle: 'Sol', usuario: ANA });
  const v0 = conCerveza.version;
  const renta = () => cuentas.buscarCuenta(r.cuentaId).items.find((l) => l.familia === 'canchas');
  const precio0 = renta().precio;

  // Cada minuto el detalle cambia («lo jugado (5 min)»), el precio no.
  assert.equal(C.sincronizar(r.id, empezo + 5 * 60_000), true, 'el texto nuevo se guarda y se avisa');
  assert.match(renta().detalle, /5 min/);
  assert.equal(renta().precio, precio0);
  assert.equal(cuentas.buscarCuenta(r.cuentaId).version, v0, 'sin cambio de precio no sube la versión');

  // El mesero quita la cerveza con la versión que tenía: antes daba «esta cuenta cambió».
  const app = await servidor();
  try {
    const sol = conCerveza.items.find((l) => l.nombre === 'Cerveza');
    const res = await app.inject({
      method: 'DELETE', url: `/api/cuentas/${r.cuentaId}/lineas/${sol.id}`,
      headers: { 'x-pase': usuarios.abrirSesion(CAJA.id) }, payload: { version: v0 },
    });
    assert.equal(res.statusCode, 200, res.body);
  } finally {
    await app.close();
  }

  // A la hora y cuarto (pasada la gracia) se cobra otra hora: eso sí cambia la cuenta.
  const v1 = cuentas.buscarCuenta(r.cuentaId).version;
  C.sincronizar(r.id, empezo + 75 * 60_000);
  assert.ok(renta().precio > precio0);
  assert.ok(cuentas.buscarCuenta(r.cuentaId).version > v1, 'con precio nuevo, la versión sube');
});

test('la renta de la cancha sale en lo vendido como «Renta de cancha», por cancha', () => {
  // Con la caja abierta, la cuenta de «Libres» (sigue jugando) va «en mesas».
  turnos.abrirTurno({ fondo: 0, usuario: CAJA });
  const v = loVendido();
  const renta = producto(v, 'canchas', 'Renta de cancha');
  assert.ok(renta, 'las canchas tienen su familia');
  assert.ok(renta.variantes.some((x) => x.etiqueta === 'Cancha 2'), 'la variante es la cancha, no los minutos');
  assert.ok(renta.abierto >= 1);
  assert.equal(familia(v, 'canchas').nombre, 'Canchas');
});
