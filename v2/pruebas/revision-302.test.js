/**
 * PRUEBAS · REVISIÓN DEL 24-DIC-2026 (3.0.2)
 * ─────────────────────────────────────────────────────────────────────────────
 * Se simularon noches enteras del bar al azar (mesas, cobros, precios, retas,
 * torneos y ligas). Salió una falla y tres parientes suyos, todos del mismo
 * tema: en Mesas no puede haber dos cuentas abiertas con el mismo nombre.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-302-'));
process.env.RESTA_DATOS = CARPETA;

let app, base, abrirBase, cerrarBase;
let usuarios;
let ADMIN, CAJA;
let cerveza;
let folios = 0;

/** Pide como la tablet: con pase y, si cambia algo, con folio único. */
async function pedir(method, url, payload, { pase = CAJA.pase, folio = method !== 'GET' } = {}) {
  const headers = {};
  if (pase) headers['x-pase'] = pase;
  if (folio) headers['x-folio-operacion'] = typeof folio === 'string' ? folio : `r302-${++folios}`;
  const r = await app.inject({ method, url, payload, headers });
  return { codigo: r.statusCode, cuerpo: r.json() };
}

/** Igual, pero exige que salga bien y devuelve el cuerpo. */
async function bien(method, url, payload, opciones) {
  const r = await pedir(method, url, payload, opciones);
  assert.equal(r.codigo, 200, `${method} ${url}: ${JSON.stringify(r.cuerpo)}`);
  return r.cuerpo;
}

before(async () => {
  ({ abrirBase, cerrarBase, base } = await import('../datos/conexion.js'));
  const servidor = await import('../servidor/index.js');
  usuarios = await import('../datos/repos/usuarios.js');
  abrirBase({ silencioso: true });
  app = await servidor.crearServidor();
  await app.ready();

  const r = await app.inject({ method: 'POST', url: '/api/usuarios/primero', payload: { nombre: 'Rosendo', pin: '1111' } });
  ADMIN = { ...r.json().usuario, pase: r.json().pase };
  const caja = usuarios.crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });
  CAJA = { ...caja, pase: usuarios.abrirSesion(caja.id) };

  const menu = await bien('GET', '/api/menu');
  cerveza = menu.productos.find((p) => p.nombre === 'Cerveza');
  assert.equal(cerveza.precio, 4000, 'la cerveza de ONCE cuesta $40');
});

after(async () => {
  const { vaciar } = await import('../impresion/index.js');
  vaciar();
  await app.close();
  cerrarBase();
  rmSync(CARPETA, { recursive: true, force: true });
});


async function mesa(nombre, cervezas = 1) {
  const { cuenta } = await bien('POST', '/api/cuentas', { nombre });
  if (cervezas) await bien('POST', `/api/cuentas/${cuenta.id}/lineas`, { productoId: cerveza.id, detalle: 'Sol', cant: cervezas });
  return cuenta.id;
}
const abiertas = async () => (await bien('GET', '/api/cuentas')).cuentas;

test('deshacer el cobro de la Mesa 4 cuando ya hay otra gente en la 4', async () => {
  await bien('POST', '/api/turno', { fondo: 0 });
  const vieja = await mesa('4', 2);
  await bien('POST', `/api/cuentas/${vieja}/cobrar`, { metodo: 'efectivo' });
  const nueva = await mesa('4', 1);
  assert.notEqual(nueva, vieja);

  // Antes: «Algo falló en el servidor», y no había forma de corregir el cobro.
  const r = await bien('POST', `/api/cuentas/${vieja}/anular-pago`, { motivo: 'era con tarjeta' });
  assert.equal(r.cuenta.estado, 'abierta');
  assert.equal(r.cuenta.nombre, 'Mesa 4 (cobro deshecho)');
  assert.equal(r.cuenta.totales.restante, 8000);

  // La de quien está sentado no cambia, y cada nombre abre la suya.
  const lista = await abiertas();
  assert.equal(lista.find((c) => c.id === nueva).nombre, 'Mesa 4');
  assert.equal((await bien('POST', '/api/cuentas', { nombre: '4' })).cuenta.id, nueva);
  assert.equal((await bien('POST', '/api/cuentas', { nombre: 'Mesa 4 (cobro deshecho)' })).cuenta.id, vieja);

  // Y si pasa otra vez, tampoco choca.
  await bien('POST', `/api/cuentas/${nueva}/cobrar`, { metodo: 'efectivo' });
  const tercera = await mesa('4', 1);
  assert.equal((await bien('POST', `/api/cuentas/${nueva}/anular-pago`, { motivo: 'error' })).cuenta.nombre, 'Mesa 4 (cobro deshecho) 2');
  for (const id of [vieja, nueva, tercera]) await bien('POST', `/api/cuentas/${id}/cobrar`, { metodo: 'tarjeta', referencia: '1' });
});

test('sin nadie más en esa mesa, deshacer el cobro la regresa con su mismo nombre', async () => {
  const id = await mesa('9', 1);
  await bien('POST', `/api/cuentas/${id}/cobrar`, { metodo: 'efectivo' });
  assert.equal((await bien('POST', `/api/cuentas/${id}/anular-pago`, { motivo: 'error' })).cuenta.nombre, 'Mesa 9');
  await bien('POST', `/api/cuentas/${id}/cobrar`, { metodo: 'efectivo' });
});

const dentroDe = (dias) => { const d = new Date(Date.now() + dias * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

test('cambiar el nombre de una pareja cambia también con qué nombre se encuentra su cuenta', async () => {
  let t = (await bien('POST', '/api/torneos', { nombre: 'Navideño', fecha1: dentroDe(5), fecha2: dentroDe(6), cuota: 60000, maxParejas: 8 })).torneo;
  t = (await bien('POST', `/api/torneos/${t.id}/parejas`, { texto: 'Ana Ruiz y Beto Luna\nCaro Gil y Dani Paz' })).torneo;
  const ana = t.parejas.find((p) => p.nombre.startsWith('Ana'));
  const { cuentaId } = await bien('POST', `/api/torneos/${t.id}/cuenta`, { parejaId: ana.id });
  await bien('POST', `/api/torneos/${t.id}/pareja`, { parejaId: ana.id, jugador1: 'Ana Ruiz', jugador2: 'Hugo Soto' });

  // Con el nombre nuevo se entra a SU cuenta; el viejo queda libre.
  assert.equal((await bien('POST', '/api/cuentas', { nombre: 'Torneo · Ana Ruiz y Hugo Soto' })).cuenta.id, cuentaId);
  const otra = await bien('POST', '/api/cuentas', { nombre: 'Torneo · Ana Ruiz y Beto Luna' });
  assert.notEqual(otra.cuenta.id, cuentaId, 'el nombre viejo ya no lleva a la cuenta de otros');

  // Y regresar al nombre que ya tomó otra cuenta no truena: se distingue.
  await bien('POST', `/api/torneos/${t.id}/pareja`, { parejaId: ana.id, jugador1: 'Ana Ruiz', jugador2: 'Beto Luna' });
  assert.equal((await abiertas()).find((c) => c.id === cuentaId).nombre, 'Torneo · Ana Ruiz y Beto Luna 2');
});

test('la reta no pregunta por una cuenta apartada: a ésa no se le puede anotar', async () => {
  const debe = await mesa('Reta · Carlos', 1);
  await bien('POST', `/api/cuentas/${debe}/apartar`, { motivo: 'Quedó a deber' });
  let r = (await bien('POST', '/api/retas', { titulo: 'Retas', fecha: dentroDe(1), inicio: 18 * 60, fin: 20 * 60, canchas: [1], cobro: 'fijo', precio: 10000, maxJugadores: 8 })).reta;
  r = (await bien('POST', `/api/retas/${r.id}/agregar`, { nombre: 'Carlos' })).reta;
  const x = await bien('POST', `/api/retas/${r.id}/llego`, { jugadorId: r.jugadores[0].id });
  assert.equal(x.mismoNombre, undefined, 'no hay nada que preguntar');
  assert.ok(x.reta.jugadores[0].cuentaId && x.reta.jugadores[0].cuentaId !== debe);
});
