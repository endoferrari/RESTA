/**
 * PRUEBAS · UNA NOCHE COMPLETA, POR LA MISMA PUERTA QUE LA TABLET
 * ─────────────────────────────────────────────────────────────────────────────
 * Las demás pruebas llaman a los repos directo. Ésta entra por HTTP, con PIN,
 * pase y folio, como la caja de verdad: abre la caja, anota en una mesa,
 * descuenta, pone propina, cobra mitad con tarjeta y mitad en efectivo, y
 * cierra el turno comparando el cajón.
 *
 * Nació en la revisión de la 2.1.6: al cobrar en efectivo con menos de lo que
 * faltaba, la caja leía «Algo falló en el servidor» en vez de «El cliente
 * dio menos de lo que se cobra». Ese tipo de fallas sólo se ven entrando por
 * la puerta de la tablet, no llamando a los repos.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-http-'));
process.env.RESTA_DATOS = CARPETA;

let app, abrirBase, cerrarBase, esAvisoParaLaPersona;
let pase = null;
let folios = 0;

/** Pide como la tablet: con pase y, si cambia algo, con folio único. */
async function pedir(method, url, payload, { folio = method !== 'GET', pase: p = pase } = {}) {
  const headers = {};
  if (p) headers['x-pase'] = p;
  if (folio) headers['x-folio-operacion'] = `prueba-${++folios}`;
  const r = await app.inject({ method, url, payload, headers });
  return { codigo: r.statusCode, cuerpo: r.json() };
}

before(async () => {
  ({ abrirBase, cerrarBase } = await import('../datos/conexion.js'));
  const servidor = await import('../servidor/index.js');
  esAvisoParaLaPersona = servidor.esAvisoParaLaPersona;
  abrirBase({ silencioso: true });
  app = await servidor.crearServidor();
  await app.ready();
});

after(async () => {
  // La cola de impresión sigue trabajando en segundo plano (en modo simulado
  // escribe archivos); se vacía para que la prueba termine sin esperarla.
  const { vaciar } = await import('../impresion/index.js');
  vaciar();
  await app.close();
  cerrarBase();
  rmSync(CARPETA, { recursive: true, force: true });
});

test('qué error es un aviso para la persona y cuál una falla de verdad', () => {
  assert.equal(esAvisoParaLaPersona(new Error('Escribe por qué se cancela la cuenta.')), true);
  assert.equal(esAvisoParaLaPersona(new TypeError('x is undefined')), false);
  const sistema = new Error('ENOENT: no such file'); sistema.code = 'ENOENT';
  assert.equal(esAvisoParaLaPersona(sistema), false);
  assert.equal(esAvisoParaLaPersona(new Error('')), false);
  class SqliteError extends Error {}
  assert.equal(esAvisoParaLaPersona(new SqliteError('no such column')), false);
});

test('una noche completa: mesa, descuento, propina, pago mixto y corte que cuadra', async () => {
  let r = await pedir('POST', '/api/usuarios/primero', { nombre: 'Rosendo', pin: '1111' });
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));
  r = await pedir('POST', '/api/sesion', { pin: '1111' }, { folio: false });
  pase = r.cuerpo.pase;
  assert.ok(pase);

  r = await pedir('POST', '/api/turno', { fondo: 100000 });
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));

  r = await pedir('POST', '/api/cuentas', { nombre: '4' });
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));
  const id = r.cuerpo.cuenta.id;

  const menu = (await pedir('GET', '/api/menu')).cuerpo;
  const productos = menu.productos ?? menu.menu?.productos ?? [];
  const vino = productos.find((p) => /Vino Cune/.test(p.nombre));
  const cerveza = productos.find((p) => p.nombre === 'Cerveza');
  assert.ok(vino && cerveza, 'la carta de ONCE trae vino y cerveza');

  r = await pedir('POST', `/api/cuentas/${id}/lineas`, { productoId: vino.id, cant: 3 });
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));
  r = await pedir('POST', `/api/cuentas/${id}/lineas`, { productoId: cerveza.id, detalle: 'Heineken', cant: 2 });
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));
  r = await pedir('POST', `/api/cuentas/${id}/comanda`);
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));

  // 3 × $500 + 2 × $40 = $1,580; −10 % = $1,422; +10 % de propina = $142.20.
  r = await pedir('POST', `/api/cuentas/${id}/descuento`, { tipo: 'porcentaje', valor: 10, motivo: 'Cliente frecuente' });
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));
  r = await pedir('POST', `/api/cuentas/${id}/propina`, { tipo: 'porcentaje', valor: 10 });
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));
  assert.equal(r.cuerpo.cuenta.totales.total, 156420);

  r = await pedir('POST', `/api/cuentas/${id}/cobrar`, { metodo: 'tarjeta', monto: 100000, referencia: '4321' });
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));
  assert.equal(r.cuerpo.cuenta.totales.restante, 56420);
  assert.equal(r.cuerpo.impresion, null, 'un abono con tarjeta no abre el cajón');

  // Uno de la mesa paga su parte en efectivo: $64.20 con un billete de $100.
  // No sale ticket (la cuenta sigue abierta), pero el cajón SÍ se abre para
  // guardar el billete y darle sus $35.80.
  r = await pedir('POST', `/api/cuentas/${id}/cobrar`, { metodo: 'efectivo', monto: 6420, recibido: 10000 });
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));
  assert.equal(r.cuerpo.pago.cambio, 3580);
  assert.equal(r.cuerpo.ticket ?? null, null);
  assert.equal(r.cuerpo.impresion?.impreso, true, 'el pago parcial en efectivo abre el cajón');
  assert.equal(r.cuerpo.cuenta.totales.restante, 50000);

  // Le dan $400 por los $500 que faltan: es un aviso, no una falla.
  r = await pedir('POST', `/api/cuentas/${id}/cobrar`, { metodo: 'efectivo', recibido: 40000 });
  assert.equal(r.codigo, 400, 'no es una falla del servidor');
  assert.equal(r.cuerpo.error, 'El cliente dio menos de lo que se cobra');

  // Cancelar sin motivo también avisa, no truena.
  r = await pedir('POST', `/api/cuentas/${id}/cancelar`, { motivo: '' });
  assert.equal(r.codigo, 400);
  assert.match(r.cuerpo.error, /por qué/);

  r = await pedir('POST', `/api/cuentas/${id}/cobrar`, { metodo: 'efectivo', recibido: 60000 });
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));
  assert.equal(r.cuerpo.cuenta.estado, 'cobrada');

  // El cajón: $1,000 de fondo + $64.20 + $500 en efectivo. La tarjeta no entra al cajón.
  r = await pedir('GET', '/api/corte');
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));
  const corte = r.cuerpo.corte;
  const enCajon = corte.cajon?.esperado ?? corte.efectivoEsperado ?? corte.esperado;
  assert.equal(enCajon, 100000 + 56420, JSON.stringify(corte).slice(0, 600));

  r = await pedir('POST', '/api/turno/cerrar', { efectivoContado: 156420 });
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));
});

test('repetir la misma acción con el mismo folio no cobra dos veces', async () => {
  let r = await pedir('POST', '/api/turno', { fondo: 50000 });
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo));
  r = await pedir('POST', '/api/cuentas', { nombre: 'Barra' });
  const id = r.cuerpo.cuenta.id;
  const menu = (await pedir('GET', '/api/menu')).cuerpo;
  const cerveza = (menu.productos ?? []).find((p) => p.nombre === 'Cerveza');
  await pedir('POST', `/api/cuentas/${id}/lineas`, { productoId: cerveza.id, detalle: 'Sol', cant: 1 });

  const headers = { 'x-pase': pase, 'x-folio-operacion': 'el-mismo-folio' };
  const una = await app.inject({ method: 'POST', url: `/api/cuentas/${id}/cobrar`, headers, payload: { metodo: 'efectivo', recibido: 5000 } });
  const otra = await app.inject({ method: 'POST', url: `/api/cuentas/${id}/cobrar`, headers, payload: { metodo: 'efectivo', recibido: 5000 } });
  assert.equal(una.statusCode, 200, una.body);
  assert.equal(otra.statusCode, 200, otra.body);
  assert.equal(una.json().ticket.folio, otra.json().ticket.folio);
  // El primero imprime; el repetido no saca otro papel con el mismo folio.
  assert.ok(una.json().impresion, 'el cobro de verdad sí manda el ticket');
  assert.equal(otra.json().repetida, true);
  assert.equal(otra.json().impresion, null, 'el repetido no vuelve a imprimir');

  const corte = (await pedir('GET', '/api/corte')).cuerpo.corte;
  const enCajon = corte.cajon?.esperado ?? corte.efectivoEsperado ?? corte.esperado;
  assert.equal(enCajon, 50000 + 4000, 'la cerveza se cobró una sola vez');
});
