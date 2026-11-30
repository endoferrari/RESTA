/**
 * PRUEBAS · REVISIÓN DEL DINERO ANTES DE ENTRAR A PRODUCCIÓN (2.1.5 → 2.1.6)
 * ─────────────────────────────────────────────────────────────────────────────
 * Se recorrieron el cobro, las cuentas de mesa y el corte buscando dónde se
 * pierde o se inventa un peso. Cada prueba de aquí es una falla que se
 * encontró así, comprobada antes de arreglarla, y que no debe volver.
 *
 * Unas van directo contra los repositorios (lo que se guarda); otras levantan
 * el servidor de verdad y le hablan como la tablet (lo que contesta la ruta).
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-revision-216-'));
process.env.RESTA_DATOS = CARPETA;
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');

let abrirBase, cerrarBase, base;
let cuentas, cobro, turnos, nucleo, plantillas, documento;
let app, PASE, CAJA;
let cerveza, papas, whisky;

/** Abre una mesa con lo que se le diga: [[producto, cantidad], …], un renglón por producto. */
function mesaCon(nombre, cosas) {
  const { cuenta } = cuentas.abrirCuenta({ nombre, usuario: CAJA });
  for (const [p, cant] of cosas) {
    cuentas.anotarLinea({ cuentaId: cuenta.id, productoId: p.id, cant, usuario: CAJA });
  }
  return cuentas.buscarCuenta(cuenta.id);
}

/** Le habla al servidor como lo haría la tablet de la caja. */
function pedir(metodo, url, payload, folio = null) {
  const headers = { 'x-pase': PASE };
  if (folio) headers['x-folio-operacion'] = folio;
  return app.inject({ method: metodo, url, payload, headers });
}

/** El turno que esté abierto, o uno nuevo sin fondo. */
const turnoActual = () => turnos.turnoAbierto() ?? turnos.abrirTurno({ fondo: 0, usuario: CAJA });

/** Cobra o cancela todo lo que quede abierto, para poder cerrar el turno. */
function vaciarMesas() {
  for (const c of cuentas.cuentasAbiertas()) {
    if (c.totales.restante > 0) cobro.registrarCobro({ cuentaId: c.id, metodo: 'tarjeta', usuario: CAJA });
    else if (c.totales.pagado === 0) cuentas.cancelarCuenta({ cuentaId: c.id, motivo: 'limpieza de la prueba', usuario: CAJA });
  }
}

before(async () => {
  ({ abrirBase, cerrarBase, base } = await import('../datos/conexion.js'));
  cuentas = await import('../datos/repos/cuentas.js');
  cobro = await import('../datos/repos/cobro.js');
  turnos = await import('../datos/repos/turnos.js');
  nucleo = await import('../nucleo/cuenta.js');
  plantillas = await import('../impresion/plantillas.js');
  documento = await import('../impresion/documento.js');
  const { crearUsuario } = await import('../datos/repos/usuarios.js');
  const { listarProductos } = await import('../datos/repos/productos.js');
  const { escribirAjuste } = await import('../datos/repos/ajustes.js');
  const { crearServidor } = await import('../servidor/index.js');

  abrirBase({ silencioso: true });
  // Sin papel: aquí sólo importa lo que se guarda y lo que contesta la ruta.
  escribirAjuste('impresora.activa', '0');

  CAJA = crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });

  const bebidas = listarProductos({ familia: 'Bebidas' });
  cerveza = bebidas.find((p) => p.nombre === 'Cerveza');          // $40
  whisky  = bebidas.find((p) => p.nombre === 'Whisky Chivas');    // $150
  papas   = listarProductos({ familia: 'Comida' }).find((p) => p.nombre === 'Papas'); // $25

  app = await crearServidor();
  const entrada = await app.inject({ method: 'POST', url: '/api/sesion', payload: { pin: '2222' } });
  PASE = entrada.json().pase;
});

after(async () => {
  await app?.close();
  cerrarBase();
  rmSync(CARPETA, { recursive: true, force: true });
});

/* ── «Cada quien lo suyo» dejaba un centavo colgado ───────────────────── */

test('cada quien lo suyo, con descuento y propina: el último que paga cierra la cuenta al centavo', () => {
  turnoActual();
  // $215 de consumo, $10 de descuento y 10% de propina: $225.50.
  const c = mesaCon('R216-1', [[cerveza, 1], [papas, 1], [whisky, 1]]);
  cuentas.ponerDescuento({ cuentaId: c.id, tipo: 'monto', valor: 1000, motivo: 'promo', usuario: CAJA });
  cuentas.ponerPropina({ cuentaId: c.id, tipo: 'porcentaje', valor: 10, usuario: CAJA });

  let r;
  for (const l of c.items) {
    r = cobro.registrarCobro({ cuentaId: c.id, metodo: 'tarjeta', lineas: [l.id], usuario: CAJA });
  }

  // Antes: $41.95 + $26.22 + $157.32 = $225.49, y la mesa se quedaba abierta
  // debiendo un centavo, sin dejar cerrar la caja.
  assert.equal(r.cuenta.estado, 'cobrada', 'el tercero pagó lo suyo y ya no falta nada');
  assert.ok(r.ticket, 'nació el ticket');
  const pagado = r.cuenta.pagos.reduce((s, p) => s + p.monto, 0);
  assert.equal(pagado, r.ticket.totales.total, 'la suma de los pagos es el total del ticket');
});

test('cada quien lo suyo: $35 + $45 con $10 de descuento suma $70, no $69.99', () => {
  const cuenta = {
    items: [{ id: 1, precio: 3500, cant: 1 }, { id: 2, precio: 4500, cant: 1 }],
    pagos: [],
    descuento: { tipo: 'monto', valor: 1000 },
  };
  const primero = nucleo.totalDeSeleccion(cuenta, [1]);
  cuenta.pagos.push({ monto: primero });
  cuenta.items[0].pagado = true;
  const segundo = nucleo.totalDeSeleccion(cuenta, [2]);

  assert.equal(primero + segundo, 7000);
  assert.equal(nucleo.calcularCuenta({ ...cuenta, pagos: [{ monto: primero }, { monto: segundo }] }).restante, 0);
});

/* ── Cancelar una cuenta con dinero ya cobrado ─────────────────────────── */

test('cancelar una cuenta que ya tiene un pago no se puede: el corte perdía ese efectivo', () => {
  const turno = turnoActual();
  const antes = turnos.corteDeTurno(turno.id).efectivoEsperado;

  const c = mesaCon('R216-2', [[cerveza, 5]]);                       // $200
  cobro.registrarCobro({ cuentaId: c.id, metodo: 'efectivo', monto: 10000, usuario: CAJA });

  assert.throws(
    () => cuentas.cancelarCuenta({ cuentaId: c.id, motivo: 'se fueron', usuario: CAJA }),
    /ya tiene \$100\.00 cobrados/,
  );
  assert.equal(cuentas.buscarCuenta(c.id).estado, 'abierta', 'la cuenta no se tocó');

  // Lo que sí funciona: cobrar lo que falta, y el corte espera los $100.
  cobro.registrarCobro({ cuentaId: c.id, metodo: 'tarjeta', usuario: CAJA });
  assert.equal(turnos.corteDeTurno(turno.id).efectivoEsperado - antes, 10000);
});

/* ── La cuenta trabada: ya pagada pero abierta, o pagada de más ────────── */

test('regalar lo último que faltaba, después de que los demás pagaron lo suyo, cierra la cuenta', async () => {
  turnoActual();
  const c = mesaCon('R216-3', [[cerveza, 1], [papas, 1], [whisky, 1]]);
  const [laCerveza, lasPapas, elWhisky] = c.items;
  cobro.registrarCobro({ cuentaId: c.id, metodo: 'efectivo', lineas: [laCerveza.id], usuario: CAJA });
  cobro.registrarCobro({ cuentaId: c.id, metodo: 'efectivo', lineas: [lasPapas.id], usuario: CAJA });
  const version = cuentas.buscarCuenta(c.id).version;

  // El whisky es del cumpleañero: va de cortesía.
  const res = await pedir('POST', `/api/cuentas/${c.id}/cortesia`,
    { lineaId: elWhisky.id, esCortesia: true, motivo: 'Cumpleaños', version });

  assert.equal(res.statusCode, 200, res.body);
  const r = res.json();
  // Antes: quedaba abierta en $0. Cobrar $0 no se puede, «cerrar de
  // cortesía» la rechazaba porque sí entró dinero, y la caja no cerraba.
  assert.equal(r.cuenta.estado, 'cobrada');
  assert.ok(r.ticket, 'nació su ticket');
  assert.equal(r.ticket.totales.total, 6500);
  assert.equal(r.ticket.totales.cortesias, 15000);
});

test('con la cuenta ya pagada por la cortesía, la caja cierra y cuadra', () => {
  vaciarMesas();
  const turno = turnoActual();
  const corte = turnos.corteDeTurno(turno.id);
  const cerrado = turnos.cerrarTurno({
    turnoId: turno.id, efectivoContado: corte.efectivoEsperado, usuario: CAJA,
  });
  assert.equal(cerrado.diferencia, 0);
  assert.equal(cerrado.cuentasAbiertas, 0);
});

test('un descuento después de un pago parcial no puede dejar lo pagado arriba de lo que se debe', () => {
  turnoActual();
  const c = mesaCon('R216-4', [[whisky, 1]]);                        // $150
  cobro.registrarCobro({ cuentaId: c.id, metodo: 'efectivo', monto: 10000, usuario: CAJA });

  // 50% dejaría la cuenta en $75 con $100 ya pagados: el bar debería $25.
  assert.throws(
    () => cuentas.ponerDescuento({ cuentaId: c.id, tipo: 'porcentaje', valor: 50, motivo: 'x', usuario: CAJA }),
    /quedaría en \$75\.00/,
  );
  const despues = cuentas.buscarCuenta(c.id);
  assert.equal(despues.totales.descuento, 0, 'el descuento no se aplicó');
  assert.equal(despues.totales.restante, 5000);
});

test('quitar un renglón o la propina después de un pago tampoco deja la cuenta pagada de más', () => {
  turnoActual();
  const c = mesaCon('R216-5', [[cerveza, 1], [whisky, 1]]);          // $190
  cuentas.ponerPropina({ cuentaId: c.id, tipo: 'monto', valor: 2000, usuario: CAJA });  // $210
  cobro.registrarCobro({ cuentaId: c.id, metodo: 'efectivo', monto: 20000, usuario: CAJA });
  const elWhisky = c.items.find((l) => l.productoId === whisky.id);

  assert.throws(
    () => cuentas.quitarLinea({ cuentaId: c.id, lineaId: elWhisky.id, usuario: CAJA }),
    /se le estaría debiendo dinero/,
  );
  assert.throws(
    () => cuentas.ponerPropina({ cuentaId: c.id, tipo: 'monto', valor: 0, usuario: CAJA }),
    /se le estaría debiendo dinero/,
  );
  assert.equal(cuentas.buscarCuenta(c.id).totales.restante, 1000, 'nada cambió');
});

test('quitar por la ruta lo último que faltaba, con lo demás pagado, también cierra la cuenta', async () => {
  turnoActual();
  const c = mesaCon('R216-6', [[cerveza, 1], [papas, 1]]);
  const [laCerveza, lasPapas] = c.items;
  cobro.registrarCobro({ cuentaId: c.id, metodo: 'efectivo', lineas: [laCerveza.id], usuario: CAJA });

  // Las papas nunca salieron de cocina: se quitan.
  const res = await pedir('DELETE', `/api/cuentas/${c.id}/lineas/${lasPapas.id}`,
    { version: cuentas.buscarCuenta(c.id).version });

  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().cuenta.estado, 'cobrada');
  assert.equal(res.json().ticket.totales.total, 4000);
});

/* ── Deshacer un pago de un turno ya contado ───────────────────────────── */

test('deshacer un cobro de un turno ya cerrado no se puede: el turno de hoy pedía dinero que nunca entró', () => {
  vaciarMesas();
  let turno = turnoActual();
  turnos.cerrarTurno({ turnoId: turno.id, efectivoContado: turnos.corteDeTurno(turno.id).efectivoEsperado, usuario: CAJA });

  // Ayer: $80 en efectivo, la caja cuadró y se cerró.
  const ayer = turnos.abrirTurno({ fondo: 0, usuario: CAJA });
  const c = mesaCon('R216-7', [[cerveza, 2]]);
  cobro.registrarCobro({ cuentaId: c.id, metodo: 'efectivo', usuario: CAJA });
  turnos.cerrarTurno({ turnoId: ayer.id, efectivoContado: 8000, usuario: CAJA });

  // Hoy: alguien quiere «deshacer» ese cobro y volverlo a cobrar.
  turno = turnos.abrirTurno({ fondo: 0, usuario: CAJA });
  assert.throws(
    () => cobro.anularUltimoPago({ cuentaId: c.id, motivo: 'error', usuario: CAJA }),
    new RegExp(`turno #${ayer.id}, que ya se cerró`),
  );
  assert.equal(cuentas.buscarCuenta(c.id).estado, 'cobrada', 'la cuenta sigue cobrada');
  assert.equal(cuentas.buscarCuenta(c.id).pagos.length, 1, 'el pago sigue ahí');
  assert.equal(turnos.corteDeTurno(ayer.id).efectivoEsperado, 8000, 'el corte de ayer no cambió');
  assert.equal(turnos.corteDeTurno(turno.id).efectivoEsperado, 0, 'el de hoy no pide esos $80');
});

test('deshacer el último cobro en el MISMO turno sigue funcionando', () => {
  turnoActual();
  const c = mesaCon('R216-8', [[cerveza, 1]]);
  cobro.registrarCobro({ cuentaId: c.id, metodo: 'tarjeta', usuario: CAJA });
  const reabierta = cobro.anularUltimoPago({ cuentaId: c.id, motivo: 'era efectivo', usuario: CAJA });
  assert.equal(reabierta.estado, 'abierta');
  cobro.registrarCobro({ cuentaId: c.id, metodo: 'efectivo', usuario: CAJA });
});

/* ── Números que no son números ────────────────────────────────────────── */

test('un texto en el descuento, la propina o «cuántas quito» da un aviso claro, no un error de la base', () => {
  turnoActual();
  const c = mesaCon('R216-9', [[cerveza, 3]]);
  const linea = c.items[0];

  const avisoClaro = (fn, patron) => assert.throws(fn, (e) => {
    // Antes era «NOT NULL constraint failed», que en la caja sale como
    // «Algo falló en el servidor».
    assert.equal(e.constructor, Error, `debió ser un aviso, fue ${e.constructor.name}: ${e.message}`);
    assert.match(e.message, patron);
    return true;
  });

  avisoClaro(() => cuentas.ponerDescuento({ cuentaId: c.id, tipo: 'monto', valor: 'cincuenta', usuario: CAJA }), /no es una cantidad válida/);
  avisoClaro(() => cuentas.ponerPropina({ cuentaId: c.id, tipo: 'porcentaje', valor: 'diez', usuario: CAJA }), /no es una cantidad válida/);
  avisoClaro(() => cuentas.quitarLinea({ cuentaId: c.id, lineaId: linea.id, cant: 'dos', usuario: CAJA }), /no es válida/);
  assert.equal(cuentas.buscarCuenta(c.id).totales.total, 12000, 'la cuenta no se tocó');
});

test('anotar una cantidad absurda de cervezas no se puede: los totales dejaban de ser exactos', () => {
  const c = mesaCon('R216-10', [[cerveza, 1]]);
  assert.throws(
    () => cuentas.anotarLinea({ cuentaId: c.id, productoId: cerveza.id, cant: 1e15, usuario: CAJA }),
    /no es razonable/,
  );
  assert.equal(cuentas.buscarCuenta(c.id).totales.total, 4000);
  // Lo normal sigue igual.
  assert.equal(cuentas.anotarLinea({ cuentaId: c.id, productoId: cerveza.id, cant: 12, usuario: CAJA }).totales.total, 52000);
});

test('un «recibido» de billones se rechaza en vez de imprimir un cambio de billones', () => {
  turnoActual();
  const c = mesaCon('R216-11', [[cerveza, 1]]);
  assert.throws(
    () => cobro.registrarCobro({ cuentaId: c.id, metodo: 'efectivo', recibido: 1e15, usuario: CAJA }),
    /recibida no es válida/,
  );
  assert.equal(cuentas.buscarCuenta(c.id).pagos.length, 0);
});

/* ── La cuenta impresa ─────────────────────────────────────────────────── */

test('la cuenta que pide el cliente, con una parte ya pagada, dice cuánto FALTA', () => {
  turnoActual();
  const c = mesaCon('R216-12', [[whisky, 2]]);                       // $300
  const r = cobro.registrarCobro({ cuentaId: c.id, metodo: 'tarjeta', monto: 10000, usuario: CAJA });

  const papel = documento.aTexto(plantillas.cuenta({ negocio: 'ONCE', cuenta: r.cuenta }));
  assert.match(papel, /TOTAL\s+\$300\.00/);
  assert.match(papel, /Ya pagado\s+-\$100\.00/);
  assert.match(papel, /FALTA\s+\$200\.00/);
});

/* ── El folio de la operación ──────────────────────────────────────────── */

test('el mismo cobro repetido con su folio devuelve lo guardado, no «esta cuenta cambió»', async () => {
  turnoActual();
  const c = mesaCon('R216-13', [[cerveza, 2]]);                      // $80
  const cuerpo = { metodo: 'efectivo', recibido: 10000, version: c.version };

  const primera = await pedir('POST', `/api/cuentas/${c.id}/cobrar`, cuerpo, 'folio-r216-cobro');
  const segunda = await pedir('POST', `/api/cuentas/${c.id}/cobrar`, cuerpo, 'folio-r216-cobro');

  assert.equal(primera.statusCode, 200, primera.body);
  // Antes: 409, y la tablet nunca enseñaba el cambio que había que dar.
  assert.equal(segunda.statusCode, 200, segunda.body);
  assert.equal(segunda.json().repetida, true);
  assert.equal(segunda.json().pago.cambio, 2000, 'el mismo cambio de la primera vez');
  assert.equal(cuentas.buscarCuenta(c.id).pagos.length, 1, 'se cobró UNA vez');
});

test('dos cobros con folios distintos y la misma versión no cobran doble', async () => {
  turnoActual();
  const c = mesaCon('R216-14', [[whisky, 2]]);                       // $300
  const cuerpo = { metodo: 'efectivo', monto: 10000, version: c.version };

  const primera = await pedir('POST', `/api/cuentas/${c.id}/cobrar`, cuerpo, 'folio-r216-a');
  const segunda = await pedir('POST', `/api/cuentas/${c.id}/cobrar`, cuerpo, 'folio-r216-b');

  assert.equal(primera.statusCode, 200, primera.body);
  assert.equal(segunda.statusCode, 409, 'el segundo toque ve que la cuenta ya cambió');
  assert.equal(cuentas.buscarCuenta(c.id).totales.pagado, 10000);
});

/* ── Lo que teclea la caja en pesos ────────────────────────────────────── */

test('las pantallas de cobro y de corte leen los pesos tecleados con aCentavos()', async () => {
  // Leían «quitar todo lo que no sea número y multiplicar por 100»: un
  // descuento de «50.50» eran $5,050 (la cuenta entera gratis), una propina de
  // «20.50» sumaba $2,050, y un fondo de «1000.50» eran $100,050.
  const { aCentavos } = await import('../nucleo/dinero.js');
  assert.equal(aCentavos('50.50'), 5050);
  assert.equal(aCentavos('1,000'), 100000);
  assert.equal(aCentavos('150'), 15000);

  // «.replace(/[^\d]/g, ''))» y, a lo más dos renglones abajo, «* 100».
  const multiplicaDigitos = /replace\(\/\[\^\\d\]\/g, ''\)\)(?:[^\n]*\n){0,2}[^\n]*\* 100/;
  for (const archivo of ['cliente/js/vistas/cobro.js', 'cliente/js/vistas/corte.js']) {
    const fuente = readFileSync(join(RAIZ, archivo), 'utf8');
    assert.doesNotMatch(fuente, multiplicaDigitos, `${archivo} todavía multiplica los dígitos por 100`);
    assert.match(fuente, /aCentavos/, `${archivo} debe usar aCentavos()`);
  }
});

test('la pantalla de cobro estima «sólo unos productos» con la misma cuenta que el servidor', () => {
  const fuente = readFileSync(join(RAIZ, 'cliente/js/vistas/cobro.js'), 'utf8');
  assert.match(fuente, /import \{ totalDeSeleccion \} from '\/nucleo\/cuenta\.js'/);
  assert.match(fuente, /totalDeSeleccion\(c, seleccion\)/);
});
