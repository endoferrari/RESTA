/**
 * PRUEBAS · 📌 CUENTAS POR COBRAR
 * ─────────────────────────────────────────────────────────────────────────────
 * Rosendo, 30-nov-2026: las cuentas que quedan sin pagar se guardan «hasta
 * que regresa el cliente o hasta finalizar la cuenta, ya sea por el cobro o
 * incobrable, y apartarla por si algún día regresa poder revivirla y hacer
 * el cobro».
 *
 * Lo que más importa aquí es que EL CORTE CUADRE AL CENTAVO en los dos
 * turnos: el de la noche en que tres amigos abonaron su parte y el cuarto se
 * fue debiendo, y el del día en que el cuarto regresó a pagar. El cajón se
 * calcula con los pagos que entraron en cada turno; las ventas, con los
 * tickets.
 *
 * Casi todo entra por HTTP, con pase y folio, como la tablet de la caja.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-por-cobrar-'));
process.env.RESTA_DATOS = CARPETA;

const AQUI = dirname(fileURLToPath(import.meta.url));

let app, base, abrirBase, cerrarBase;
let usuarios, almacen, canchas, cobro;
let ADMIN, CAJA, MESERO;
let cerveza;
let folios = 0;

/** Pide como la tablet: con pase y, si cambia algo, con folio único. */
async function pedir(method, url, payload, { pase = CAJA.pase, folio = method !== 'GET' } = {}) {
  const headers = {};
  if (pase) headers['x-pase'] = pase;
  if (folio) headers['x-folio-operacion'] = typeof folio === 'string' ? folio : `por-cobrar-${++folios}`;
  const r = await app.inject({ method, url, payload, headers });
  return { codigo: r.statusCode, cuerpo: r.json() };
}

/** Igual, pero exige que salga bien y devuelve el cuerpo. */
async function bien(method, url, payload, opciones) {
  const r = await pedir(method, url, payload, opciones);
  assert.equal(r.codigo, 200, `${method} ${url}: ${JSON.stringify(r.cuerpo)}`);
  return r.cuerpo;
}

const corte = async (turnoId) => (await bien('GET', `/api/corte?turno=${turnoId}`)).corte;
const abrirCaja = async (fondo) => (await bien('POST', '/api/turno', { fondo })).turno;
const cerrarCaja = async (contado) => (await bien('POST', '/api/turno/cerrar', { efectivoContado: contado })).corte;

async function mesaCon(nombre, cervezas) {
  const { cuenta } = await bien('POST', '/api/cuentas', { nombre });
  await bien('POST', `/api/cuentas/${cuenta.id}/lineas`, { productoId: cerveza.id, detalle: 'Heineken', cant: cervezas });
  return (await bien('GET', `/api/cuentas/${cuenta.id}`)).cuenta;
}

/** total vendido − cobrado en otro turno + abonos = lo que entró. */
function cuadraPorDentro(c) {
  assert.equal(c.total - c.cobradoAntes.monto + c.abonos.monto, c.entro,
    'del vendido a lo que entró tiene que dar exacto');
  assert.equal(c.entro, Object.values(c.porMetodo).reduce((s, v) => s + v, 0));
  assert.equal(c.efectivoEsperado, c.fondo + c.porMetodo.efectivo);
}

before(async () => {
  ({ abrirBase, cerrarBase, base } = await import('../datos/conexion.js'));
  const servidor = await import('../servidor/index.js');
  usuarios = await import('../datos/repos/usuarios.js');
  almacen = await import('../datos/repos/almacen.js');
  canchas = await import('../datos/repos/canchas.js');
  cobro = await import('../datos/repos/cobro.js');
  abrirBase({ silencioso: true });
  app = await servidor.crearServidor();
  await app.ready();

  const r = await app.inject({ method: 'POST', url: '/api/usuarios/primero', payload: { nombre: 'Rosendo', pin: '1111' } });
  ADMIN = { ...r.json().usuario, pase: r.json().pase };
  const caja = usuarios.crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });
  CAJA = { ...caja, pase: usuarios.abrirSesion(caja.id) };
  const mesero = usuarios.crearUsuario({ nombre: 'Ana', pin: '3333', rol: 'mesero' });
  MESERO = { ...mesero, pase: usuarios.abrirSesion(mesero.id) };

  const menu = await bien('GET', '/api/menu');
  cerveza = (menu.productos ?? menu.menu?.productos ?? []).find((p) => p.nombre === 'Cerveza');
  assert.equal(cerveza.precio, 4000, 'la cerveza de ONCE cuesta $40');
});

after(async () => {
  const { vaciar } = await import('../impresion/index.js');
  vaciar();
  await app.close();
  cerrarBase();
  rmSync(CARPETA, { recursive: true, force: true });
});

/* ── El caso de Rosendo: tres pagan, el cuarto se va debiendo ──────────── */

let turnoSabado, turnoDeRegreso, amigosId;

test('sábado: tres amigos abonan, el cuarto se va debiendo y el corte cuadra con lo que entró', async () => {
  turnoSabado = await abrirCaja(50000);                        // $500 de fondo

  const amigos = await mesaCon('Los amigos', 10);              // 10 × $40 = $400
  amigosId = amigos.id;
  assert.equal(amigos.totales.total, 40000);

  // Cada quien su cuarta parte: $100. El segundo paga con $200 y se le dan $100.
  await bien('POST', `/api/cuentas/${amigosId}/cobrar`, { metodo: 'efectivo', monto: 10000, recibido: 10000 });
  const r2 = await bien('POST', `/api/cuentas/${amigosId}/cobrar`, { metodo: 'efectivo', monto: 10000, recibido: 20000 });
  assert.equal(r2.pago.cambio, 10000);
  const r3 = await bien('POST', `/api/cuentas/${amigosId}/cobrar`, { metodo: 'efectivo', monto: 10000 });
  assert.equal(r3.cuenta.totales.restante, 10000, 'falta la parte del cuarto');

  // Otra mesa normal de esa noche, con tarjeta.
  const mesa2 = await mesaCon('2', 1);
  await bien('POST', `/api/cuentas/${mesa2.id}/cobrar`, { metodo: 'tarjeta', referencia: '4321' });

  // Con «Los amigos» abierta, la caja no cierra.
  const atorada = await pedir('POST', '/api/turno/cerrar', { efectivoContado: 80000 });
  assert.equal(atorada.codigo, 400);
  assert.match(atorada.cuerpo.error, /1 mesa\(s\) abierta\(s\)[\s\S]*apártala/);

  // 📌 Apartar: quedó a deber el cuarto, Beto.
  const { cuenta: apartada } = await bien('POST', `/api/cuentas/${amigosId}/apartar`, {
    motivo: 'Quedó a deber', quien: 'Beto', telefono: '55 1234 5678', version: r3.cuenta.version,
  });
  assert.equal(apartada.estado, 'abierta', 'apartar no cancela ni cobra');
  assert.equal(apartada.apartada.motivo, 'Quedó a deber');
  assert.equal(apartada.apartada.por, 'Caja');

  // Sale del tablero de Mesas y entra a «Por cobrar».
  const { cuentas } = await bien('GET', '/api/cuentas');
  assert.ok(!cuentas.some((c) => c.id === amigosId), 'ya no estorba en Mesas');
  const lista = await bien('GET', '/api/cuentas/por-cobrar');
  const deuda = lista.cuentas.find((c) => c.id === amigosId);
  assert.equal(deuda.tipo, 'apartada');
  assert.equal(deuda.debe, 10000, 'debe lo que falta, no la cuenta entera');
  assert.equal(deuda.abonado, 30000);
  assert.equal(deuda.quien, 'Beto');
  assert.equal(deuda.telefono, '55 1234 5678');
  assert.equal(lista.resumen.apartadas, 1);
  assert.equal(lista.resumen.debenApartadas, 10000);

  // Beto queda en la lista de clientes, ligado a su deuda (junto al cliente
  // «Los amigos» con el que se abrió la cuenta, que se respeta).
  const ligados = base().prepare(`
    SELECT c.nombre, c.telefono FROM clientes_cuentas cc JOIN clientes c ON c.id = cc.cliente_id
     WHERE cc.cuenta_id = ? ORDER BY c.id
  `).all(amigosId);
  assert.deepEqual(ligados.map((x) => x.nombre), ['Los amigos', 'Beto']);
  assert.equal(ligados[1].telefono, '5512345678');

  // EL CORTE DEL SÁBADO: vendió $40 (la mesa 2); entraron $300 en efectivo
  // (los tres abonos) y $40 con tarjeta. En el cajón: $500 + $300 = $800.
  const c = await corte(turnoSabado.id);
  assert.equal(c.tickets, 1);
  assert.equal(c.total, 4000);
  assert.equal(c.porMetodo.efectivo, 30000);
  assert.equal(c.porMetodo.tarjeta, 4000);
  assert.equal(c.cambioEntregado, 10000);
  assert.equal(c.efectivoEsperado, 80000);
  assert.equal(c.abonos.monto, 30000);
  assert.equal(c.abonos.lista.length, 1);
  assert.equal(c.abonos.lista[0].nombre, 'Los amigos');
  assert.equal(c.abonos.lista[0].cuenta.estado, 'apartada');
  assert.equal(c.cobradoAntes.monto, 0);
  assert.equal(c.entro, 34000);
  assert.equal(c.cuentasAbiertas, 0, 'la apartada no cuenta como mesa abierta');
  assert.deepEqual(c.porCobrar, { cuantas: 1, debe: 10000 });
  cuadraPorDentro(c);

  // Y la caja cierra con la apartada afuera, cuadrando exacto.
  const cerrado = await cerrarCaja(80000);
  assert.equal(cerrado.diferencia, 0, 'el cajón del sábado cuadra');
});

test('miércoles: regresa el cuarto, se revive, se cobra y los DOS cortes cuadran', async () => {
  // Pasan días: una noche sin nada que ver con él.
  await abrirCaja(50000);
  assert.equal((await cerrarCaja(50000)).diferencia, 0);

  turnoDeRegreso = await abrirCaja(50000);

  // Hoy se sientan otros en una mesa que también se llama «Los amigos»: NO
  // cae en la cuenta apartada (el candado del nombre deja fuera a las apartadas).
  const otros = await bien('POST', '/api/cuentas', { nombre: 'los AMIGOS' });
  assert.equal(otros.yaEstaba, false);
  assert.notEqual(otros.cuenta.id, amigosId);

  // ↩ Revivir: como ya hay «Los amigos» abierta, vuelve con su marca.
  const rev = await bien('POST', `/api/cuentas/${amigosId}/revivir`, {});
  assert.equal(rev.renombrada, true);
  const hoy = new Date().toLocaleDateString('sv-SE');
  assert.equal(rev.cuenta.nombre, `Los amigos (debía del ${hoy.slice(8, 10)}/${hoy.slice(5, 7)})`);
  assert.equal(rev.cuenta.apartada, null);
  assert.equal(rev.cuenta.fecha, hoy, 'el ticket va a salir con la fecha del día en que pagó');
  assert.equal(rev.cuenta.totales.restante, 10000);
  const enMesas = (await bien('GET', '/api/cuentas')).cuentas.map((c) => c.id);
  assert.ok(enMesas.includes(amigosId) && enMesas.includes(otros.cuenta.id), 'las dos en Mesas');

  // Paga su parte: da $200 por los $100 que debe.
  const pago = await bien('POST', `/api/cuentas/${amigosId}/cobrar`, { metodo: 'efectivo', recibido: 20000 });
  assert.equal(pago.pago.monto, 10000);
  assert.equal(pago.pago.cambio, 10000);
  assert.equal(pago.cuenta.estado, 'cobrada');
  assert.equal(pago.ticket.totales.total, 40000, 'el ticket es la cuenta completa');
  assert.equal(pago.ticket.fecha, hoy);

  // EL CORTE DEL REGRESO: vendió $400 (la cuenta entera), pero en el cajón
  // sólo entraron los $100 del cuarto: $500 + $100 = $600.
  const c = await corte(turnoDeRegreso.id);
  assert.equal(c.total, 40000);
  assert.equal(c.porMetodo.efectivo, 10000);
  assert.equal(c.efectivoEsperado, 60000);
  assert.equal(c.cobradoAntes.monto, 30000, 'de esta cuenta ya se habían cobrado $300 en otro turno');
  assert.equal(c.cobradoAntes.lista[0].folio, pago.ticket.folio);
  assert.equal(c.abonos.monto, 0);
  assert.equal(c.entro, 10000);
  cuadraPorDentro(c);

  // El del sábado, ya firmado, no se movió un centavo.
  const sabado = await corte(turnoSabado.id);
  assert.equal(sabado.efectivoEsperado, 80000);
  assert.equal(sabado.diferencia, 0);
  assert.equal(sabado.total, 4000);
  assert.equal(sabado.abonos.monto, 30000);
  assert.equal(sabado.abonos.lista[0].cuenta.estado, 'cobrada', 'el sábado ya sabe que se terminó de cobrar');
  assert.equal(sabado.abonos.lista[0].cuenta.folio, pago.ticket.folio);

  // «Ventas de un día» lo dice también.
  const dia = (await bien('GET', `/api/ventas?fecha=${hoy}`)).dia;
  assert.equal(dia.cobradoAntes, 30000);

  // Ya no está por cobrar.
  const lista = await bien('GET', '/api/cuentas/por-cobrar');
  assert.ok(!lista.cuentas.some((x) => x.id === amigosId));
});

test('deshacer el pago del regreso: el corte de hoy sigue cuadrando y los abonos del sábado no se tocan', async () => {
  const r = await bien('POST', `/api/cuentas/${amigosId}/anular-pago`, { motivo: 'era con tarjeta' });
  assert.equal(r.cuenta.estado, 'abierta');
  assert.equal(r.cuenta.totales.restante, 10000);

  let c = await corte(turnoDeRegreso.id);
  assert.equal(c.total, 0, 'el ticket se anuló');
  assert.equal(c.anulados, 1);
  assert.equal(c.porMetodo.efectivo, 0);
  assert.equal(c.efectivoEsperado, 50000);
  assert.equal(c.cobradoAntes.monto, 0);
  assert.equal(c.abonos.monto, 0, 'los abonos del sábado son del sábado');
  cuadraPorDentro(c);

  // El siguiente «último pago» es un abono del sábado: ése ya no se deshace.
  const otra = await pedir('POST', `/api/cuentas/${amigosId}/anular-pago`, { motivo: 'error' });
  assert.equal(otra.codigo, 400);
  assert.match(otra.cuerpo.error, new RegExp(`turno #${turnoSabado.id}, que ya se cerró`));
  assert.equal((await bien('GET', `/api/cuentas/${amigosId}`)).cuenta.pagos.length, 3);

  const sabado = await corte(turnoSabado.id);
  assert.equal(sabado.efectivoEsperado, 80000);
  assert.equal(sabado.abonos.lista[0].cuenta.estado, 'abierta');

  // Se vuelve a cobrar, ahora sí con tarjeta.
  const bueno = await bien('POST', `/api/cuentas/${amigosId}/cobrar`, { metodo: 'tarjeta', referencia: '9876' });
  assert.equal(bueno.cuenta.estado, 'cobrada');
  c = await corte(turnoDeRegreso.id);
  assert.equal(c.total, 40000);
  assert.equal(c.porMetodo.tarjeta, 10000);
  assert.equal(c.porMetodo.efectivo, 0);
  assert.equal(c.efectivoEsperado, 50000);
  assert.equal(c.cobradoAntes.monto, 30000);
  cuadraPorDentro(c);

  // Los otros «Los amigos» se fueron sin pedir nada: se cancela, y la caja cierra.
  const otros = (await bien('GET', '/api/cuentas')).cuentas.find((x) => x.nombre === 'los AMIGOS');
  await bien('POST', `/api/cuentas/${otros.id}/cancelar`, { motivo: 'Se fueron', seConsumio: false });
  assert.equal((await cerrarCaja(50000)).diferencia, 0);
  assert.equal((await corte(turnoSabado.id)).efectivoEsperado, 80000, 'y el sábado sigue igual');
});

/* ── Incobrable ────────────────────────────────────────────────────────── */

test('se fueron sin pagar: incobrable, se revive, se cobra, y el almacén no descuenta dos veces', async () => {
  const turno = await abrirCaja(0);
  almacen.registrarCompra({ compras: [{ productoId: cerveza.id, envases: 1 }], usuario: CAJA });
  const antes = almacen.existenciaDe(cerveza.id);

  const mesa = await mesaCon('9', 3);                            // 3 × $40 = $120
  await bien('POST', `/api/cuentas/${mesa.id}/cancelar`, { motivo: 'Se fueron sin pagar', seConsumio: true });
  assert.equal(almacen.existenciaDe(cerveza.id), antes - 3, 'se lo tomaron: sale como merma');

  const lista = await bien('GET', '/api/cuentas/por-cobrar');
  const deuda = lista.cuentas.find((c) => c.id === mesa.id);
  assert.equal(deuda.tipo, 'incobrable');
  assert.equal(deuda.debe, 12000);
  assert.equal(deuda.motivo, 'Se fueron sin pagar');
  assert.equal(deuda.por, 'Caja');

  let c = await corte(turno.id);
  assert.equal(c.canceladas.cuantas, 1);
  assert.equal(c.canceladas.monto, 12000);

  // Regresaron (el mismo día): vuelve como «Mesa 9», sin marca.
  const rev = await bien('POST', `/api/cuentas/${mesa.id}/revivir`, {});
  assert.equal(rev.cuenta.estado, 'abierta');
  assert.equal(rev.cuenta.incobrable, false);
  assert.equal(rev.cuenta.nombre, 'Mesa 9');
  assert.equal(almacen.existenciaDe(cerveza.id), antes - 3, 'revivir no regresa ni descuenta');

  // La cancelación de esa noche sigue en su corte: pasó.
  c = await corte(turno.id);
  assert.equal(c.canceladas.cuantas, 1);

  const pago = await bien('POST', `/api/cuentas/${mesa.id}/cobrar`, { metodo: 'efectivo' });
  assert.equal(pago.ticket.totales.total, 12000);
  assert.equal(almacen.existenciaDe(cerveza.id), antes - 3, 'las mismas tres cervezas, una sola vez');

  // La merma se volvió venta: el almacén sabe que se vendieron, no que se perdieron.
  const mov = base().prepare(`
    SELECT tipo, sum(cantidad) AS neto FROM movimientos_stock
     WHERE producto_id = ? AND referencia IN (?, ?) GROUP BY tipo ORDER BY tipo
  `).all(cerveza.id, `cuenta:${mesa.id}`, `ticket:${pago.ticket.folio}`);
  assert.deepEqual(mov, [{ tipo: 'merma', neto: 0 }, { tipo: 'venta', neto: -3 }]);

  c = await corte(turno.id);
  assert.equal(c.total, 12000);
  assert.equal(c.efectivoEsperado, 12000);
  cuadraPorDentro(c);
  assert.ok(!(await bien('GET', '/api/cuentas/por-cobrar')).cuentas.some((x) => x.id === mesa.id));
});

test('una incobrable revivida que se vuelve a ir sin pagar no descuenta la merma dos veces', async () => {
  const antes = almacen.existenciaDe(cerveza.id);
  const mesa = await mesaCon('10', 2);
  await bien('POST', `/api/cuentas/${mesa.id}/cancelar`, { motivo: 'Se fueron sin pagar', seConsumio: true });
  await bien('POST', `/api/cuentas/${mesa.id}/revivir`, {});
  await bien('POST', `/api/cuentas/${mesa.id}/cancelar`, { motivo: 'Otra vez', seConsumio: true });
  assert.equal(almacen.existenciaDe(cerveza.id), antes - 2);
  assert.equal((await bien('GET', `/api/cuentas/${mesa.id}`)).cuenta.incobrable, true);
});

test('apartar y revivir no mueven el almacén; cobrar sí, una vez', async () => {
  const antes = almacen.existenciaDe(cerveza.id);
  const mesa = await mesaCon('11', 2);
  await bien('POST', `/api/cuentas/${mesa.id}/apartar`, { motivo: 'Fue al cajero' });
  assert.equal(almacen.existenciaDe(cerveza.id), antes);
  await bien('POST', `/api/cuentas/${mesa.id}/revivir`, {});
  assert.equal(almacen.existenciaDe(cerveza.id), antes);
  await bien('POST', `/api/cuentas/${mesa.id}/cobrar`, { metodo: 'efectivo' });
  assert.equal(almacen.existenciaDe(cerveza.id), antes - 2);
});

/* ── Mientras está apartada ────────────────────────────────────────────── */

test('apartada no se le anota, no se cobra, no se deshace nada; sí se puede dar por perdida', async () => {
  const mesa = await mesaCon('12', 1);
  await bien('POST', `/api/cuentas/${mesa.id}/apartar`, { motivo: 'Quedó a deber' });

  const anotar = await pedir('POST', `/api/cuentas/${mesa.id}/lineas`, { productoId: cerveza.id, cant: 1 }, { pase: MESERO.pase });
  assert.equal(anotar.codigo, 400);
  assert.match(anotar.cuerpo.error, /apartada en 📌 Por cobrar/);

  const cobrar = await pedir('POST', `/api/cuentas/${mesa.id}/cobrar`, { metodo: 'efectivo' });
  assert.equal(cobrar.codigo, 400);
  assert.match(cobrar.cuerpo.error, /revívela/);

  const descuento = await pedir('POST', `/api/cuentas/${mesa.id}/descuento`, { tipo: 'porcentaje', valor: 10 });
  assert.equal(descuento.codigo, 400);

  const otraVez = await pedir('POST', `/api/cuentas/${mesa.id}/apartar`, { motivo: 'x' });
  assert.equal(otraVez.codigo, 400);

  // Sin abonos, «ya no va a pagar» la vuelve incobrable.
  const perdida = await bien('POST', `/api/cuentas/${mesa.id}/cancelar`, { motivo: 'Incobrable: quedó a deber', seConsumio: true });
  assert.equal(perdida.cuenta.estado, 'cancelada');
  const deuda = (await bien('GET', '/api/cuentas/por-cobrar')).cuentas.find((c) => c.id === mesa.id);
  assert.equal(deuda.tipo, 'incobrable');
  assert.equal(deuda.debe, 4000);
});

test('una apartada con abonos no se cancela: lo abonado ya está en un corte', async () => {
  const mesa = await mesaCon('13', 2);
  await bien('POST', `/api/cuentas/${mesa.id}/cobrar`, { metodo: 'efectivo', monto: 4000 });
  await bien('POST', `/api/cuentas/${mesa.id}/apartar`, { motivo: 'Quedó a deber' });
  const r = await pedir('POST', `/api/cuentas/${mesa.id}/cancelar`, { motivo: 'ya no viene', seConsumio: true });
  assert.equal(r.codigo, 400);
  assert.match(r.cuerpo.error, /ya tiene \$40\.00 cobrados/);
});

test('no se aparta lo que no debe nada', async () => {
  const { cuenta } = await bien('POST', '/api/cuentas', { nombre: 'Vacía' });
  const r = await pedir('POST', `/api/cuentas/${cuenta.id}/apartar`, { motivo: 'Quedó a deber' });
  assert.equal(r.codigo, 400);
  assert.match(r.cuerpo.error, /nada anotado/);

  const sinMotivo = await pedir('POST', `/api/cuentas/${(await mesaCon('14', 1)).id}/apartar`, { motivo: '  ' });
  assert.equal(sinMotivo.codigo, 400);
  assert.match(sinMotivo.cuerpo.error, /por qué/);
});

/* ── El candado del nombre ─────────────────────────────────────────────── */

test('el nombre: una apartada no ocupa la mesa, y al revivir no choca con la de hoy', async () => {
  const vieja = await mesaCon('7', 1);
  await bien('POST', `/api/cuentas/${vieja.id}/apartar`, { motivo: 'Quedó a deber' });

  // Teclear «7» abre una cuenta NUEVA: la de hoy no cae en la deuda.
  const nueva = await bien('POST', '/api/cuentas', { nombre: '7' });
  assert.equal(nueva.yaEstaba, false);
  assert.equal(nueva.cuenta.nombre, 'Mesa 7');

  // Otra Mesa 7 que también queda a deber: dos apartadas con el mismo nombre.
  await bien('POST', `/api/cuentas/${nueva.cuenta.id}/lineas`, { productoId: cerveza.id, detalle: 'Sol', cant: 1 });
  await bien('POST', `/api/cuentas/${nueva.cuenta.id}/apartar`, { motivo: 'Quedó a deber' });
  const tercera = await bien('POST', '/api/cuentas', { nombre: 'Mesa 7' });
  assert.equal(tercera.yaEstaba, false);

  // Se reviven las dos: cada una con un nombre distinto, sin romper el candado.
  const a = await bien('POST', `/api/cuentas/${vieja.id}/revivir`, {});
  const b = await bien('POST', `/api/cuentas/${nueva.cuenta.id}/revivir`, {});
  const hoy = new Date().toLocaleDateString('sv-SE');
  const marca = `Mesa 7 (debía del ${hoy.slice(8, 10)}/${hoy.slice(5, 7)})`;
  assert.equal(a.cuenta.nombre, marca);
  assert.equal(b.cuenta.nombre, `${marca} 2`);
  const abiertas = (await bien('GET', '/api/cuentas')).cuentas.filter((c) => c.nombre.startsWith('Mesa 7'));
  assert.equal(abiertas.length, 3);

  // El candado sigue para las de Mesas: dos «Mesa 7» abiertas a la vez, no.
  assert.throws(() => base().prepare(`
    INSERT INTO cuentas (nombre, nombre_clave, fecha) VALUES ('Mesa 7', 'mesa 7', ?)
  `).run(hoy), /UNIQUE/);

  // Apartar y revivir la misma otra vez no le encima otra marca.
  await bien('POST', `/api/cuentas/${a.cuenta.id}/apartar`, { motivo: 'Otra vez' });
  const otraVez = await bien('POST', `/api/cuentas/${a.cuenta.id}/revivir`, {});
  assert.equal(otraVez.cuenta.nombre, marca);
});

/* ── Quién puede ───────────────────────────────────────────────────────── */

/* ── Quitar de la lista (24-dic-2026) ──────────────────────────────────── */

const enLista = async (id) => (await bien('GET', '/api/cuentas/por-cobrar')).cuentas.some((c) => c.id === id);
const enQuitadas = async (id) => (await bien('GET', '/api/cuentas/por-cobrar?quitadas=1')).cuentas.some((c) => c.id === id);

test('«se cobró con nota»: se lo tomaron pero no deben, baja del almacén y NO sale en Por cobrar', async () => {
  const antes = almacen.existenciaDe(cerveza.id);
  const mesa = await mesaCon('Ana Nota', 2);
  const { cuenta } = await bien('POST', `/api/cuentas/${mesa.id}/cancelar`,
    { motivo: 'Se cobró con nota', seConsumio: true, quedaDebiendo: false });
  assert.equal(cuenta.incobrable, false);
  assert.equal(almacen.existenciaDe(cerveza.id), antes - 2, 'las cervezas sí salieron');
  assert.equal(await enLista(mesa.id), false);
});

test('quitar de la lista: ya no sale, no se borra, y se puede regresar', async () => {
  const a = await mesaCon('Lucia Nota', 1);
  const b = await mesaCon('Otra Nota', 1);
  for (const m of [a, b]) await bien('POST', `/api/cuentas/${m.id}/cancelar`, { motivo: 'Pago en efectivo', seConsumio: true });
  const existencia = almacen.existenciaDe(cerveza.id);
  assert.equal(await enLista(a.id), true, 'así salía en la captura de Rosendo');

  const r = await bien('POST', '/api/cuentas/por-cobrar/quitar', { ids: [a.id, b.id] });
  assert.equal(r.cuantas, 2);
  assert.equal(await enLista(a.id), false);
  assert.equal(await enLista(b.id), false);
  assert.equal(await enQuitadas(a.id), true);
  assert.equal(almacen.existenciaDe(cerveza.id), existencia, 'quitarla de la lista no mueve el almacén');
  assert.equal((await bien('GET', `/api/cuentas/${a.id}`)).cuenta.estado, 'cancelada', 'sigue guardada');
  // Tocar otra vez (o desde otra tablet) no falla ni la cuenta dos veces.
  assert.equal((await bien('POST', '/api/cuentas/por-cobrar/quitar', { ids: [a.id] })).cuantas, 0);

  await bien('POST', '/api/cuentas/por-cobrar/quitar', { ids: [a.id], regresar: true });
  assert.equal(await enLista(a.id), true);
  assert.equal(await enQuitadas(a.id), false);

  // Quitada, revivida y otra vez sin pagar: es una deuda nueva, sí sale.
  await bien('POST', `/api/cuentas/${b.id}/revivir`, {});
  await bien('POST', `/api/cuentas/${b.id}/cancelar`, { motivo: 'Se fueron sin pagar', seConsumio: true, quedaDebiendo: true });
  assert.equal(await enLista(b.id), true);
  await bien('POST', '/api/cuentas/por-cobrar/quitar', { ids: [a.id, b.id] });
});

test('una apartada no se quita sin cancelarla antes; el mesero no quita nada', async () => {
  const mesa = await mesaCon('Apartada Nota', 1);
  await bien('POST', `/api/cuentas/${mesa.id}/apartar`, { motivo: 'Quedó a deber' });
  const r = await pedir('POST', '/api/cuentas/por-cobrar/quitar', { ids: [mesa.id] });
  assert.equal(r.codigo, 400);
  assert.match(JSON.stringify(r.cuerpo), /Ya no va a pagar/);
  assert.equal(await enLista(mesa.id), true);
  assert.equal((await pedir('POST', '/api/cuentas/por-cobrar/quitar', { ids: [mesa.id] }, { pase: MESERO.pase })).codigo, 403);
  assert.equal((await pedir('POST', '/api/cuentas/por-cobrar/quitar', { ids: [] })).codigo, 400);
  await bien('POST', `/api/cuentas/${mesa.id}/cancelar`, { motivo: 'Ya no va a pagar', seConsumio: true });
  await bien('POST', '/api/cuentas/por-cobrar/quitar', { ids: [mesa.id] });
  assert.equal(await enLista(mesa.id), false);
});

test('el mesero no aparta, no revive y no ve la lista; la caja y el administrador sí', async () => {
  const mesa = await mesaCon('15', 1);

  for (const [metodo, url, cuerpo] of [
    ['GET', '/api/cuentas/por-cobrar', undefined],
    ['POST', `/api/cuentas/${mesa.id}/apartar`, { motivo: 'Quedó a deber' }],
    ['POST', `/api/cuentas/${mesa.id}/revivir`, {}],
  ]) {
    const r = await pedir(metodo, url, cuerpo, { pase: MESERO.pase });
    assert.equal(r.codigo, 403, `${metodo} ${url}`);
    assert.match(r.cuerpo.error, /caja/);
  }

  await bien('POST', `/api/cuentas/${mesa.id}/apartar`, { motivo: 'Quedó a deber' }, { pase: ADMIN.pase });
  await bien('POST', `/api/cuentas/${mesa.id}/revivir`, {}, { pase: CAJA.pase });
  await bien('POST', `/api/cuentas/${mesa.id}/cobrar`, { metodo: 'efectivo' });
});

/* ── El folio ──────────────────────────────────────────────────────────── */

test('apartar o revivir dos veces con el mismo folio lo hace una sola vez', async () => {
  const mesa = await mesaCon('16', 1);
  const eventos = (tipo) => base().prepare('SELECT count(*) AS n FROM eventos WHERE tipo = ? AND referencia = ?')
    .get(tipo, String(mesa.id)).n;

  const una = await pedir('POST', `/api/cuentas/${mesa.id}/apartar`, { motivo: 'Quedó a deber' }, { folio: 'apartar-16' });
  const otra = await pedir('POST', `/api/cuentas/${mesa.id}/apartar`, { motivo: 'Quedó a deber' }, { folio: 'apartar-16' });
  assert.equal(una.codigo, 200);
  assert.equal(otra.codigo, 200, JSON.stringify(otra.cuerpo));
  assert.equal(otra.cuerpo.cuenta.repetida, true);
  assert.equal(eventos('cuenta.apartar'), 1);

  const r1 = await pedir('POST', `/api/cuentas/${mesa.id}/revivir`, {}, { folio: 'revivir-16' });
  const r2 = await pedir('POST', `/api/cuentas/${mesa.id}/revivir`, {}, { folio: 'revivir-16' });
  assert.equal(r1.codigo, 200);
  assert.equal(r2.codigo, 200, JSON.stringify(r2.cuerpo));
  assert.equal(r2.cuerpo.repetida, true);
  assert.equal(r2.cuerpo.cuenta.nombre, r1.cuerpo.cuenta.nombre);
  assert.equal(eventos('cuenta.revivir'), 1);
  await bien('POST', `/api/cuentas/${mesa.id}/cobrar`, { metodo: 'efectivo' });
});

/* ── Canchas ───────────────────────────────────────────────────────────── */

test('una cuenta de cancha en juego no se aparta; terminada sí, y la renta se queda quieta', async () => {
  const mediodia = new Date(); mediodia.setHours(12, 0, 0, 0);
  const reserva = canchas.jugarAhora({ cancha: 1, nombre: 'Familia Ruiz', duracion: 60, usuario: CAJA, ahora: mediodia.getTime() });
  assert.equal(reserva.estado, 'jugando');

  const r = await pedir('POST', `/api/cuentas/${reserva.cuentaId}/apartar`, { motivo: 'Quedó a deber' });
  assert.equal(r.codigo, 400);
  assert.match(r.cuerpo.error, /Terminaron de jugar/);

  canchas.terminar({ id: reserva.id, usuario: CAJA, ahora: mediodia.getTime() + 60 * 60000 });
  const apartada = (await bien('POST', `/api/cuentas/${reserva.cuentaId}/apartar`, { motivo: 'Quedó a deber' })).cuenta;
  const renta = apartada.totales.total;
  assert.ok(renta > 0);

  // Una promo sobre la renta de una deuda apartada no se aplica.
  assert.throws(
    () => canchas.ponerPromo({ id: reserva.id, nombre: 'Promo', pct: 50, motivo: 'x', usuario: CAJA }),
    /apartada en 📌 Por cobrar/,
  );
  assert.equal(canchas.sincronizar(reserva.id), false, 'el reloj ya no la toca');
  assert.equal((await bien('GET', `/api/cuentas/${reserva.cuentaId}`)).cuenta.totales.total, renta);

  await bien('POST', `/api/cuentas/${reserva.cuentaId}/revivir`, {});
  const cobrada = await bien('POST', `/api/cuentas/${reserva.cuentaId}/cobrar`, { metodo: 'efectivo' });
  assert.equal(cobrada.ticket.totales.total, renta);
});

/* ── Lo de antes no cambia ─────────────────────────────────────────────── */

test('un pago viejo, sin turno, se sigue contando en el turno donde se cerró su cuenta', async () => {
  const turno = (await bien('GET', '/api/turno')).turno;
  const antes = await corte(turno.id);
  const mesa = await mesaCon('17', 1);
  await bien('POST', `/api/cuentas/${mesa.id}/cobrar`, { metodo: 'efectivo' });
  const con = await corte(turno.id);
  assert.equal(con.efectivoEsperado, antes.efectivoEsperado + 4000);

  // Así quedaron todos los pagos de antes de la migración 027.
  base().prepare('UPDATE pagos SET turno_id = NULL WHERE cuenta_id = ?').run(mesa.id);
  const sin = await corte(turno.id);
  assert.equal(sin.efectivoEsperado, con.efectivoEsperado);
  assert.equal(sin.entro, con.entro);
  assert.equal(sin.abonos.monto, con.abonos.monto);
  assert.equal(sin.cobradoAntes.monto, con.cobradoAntes.monto);
  cuadraPorDentro(sin);
});

test('el corte sin pagos (como lo pedían antes) da lo mismo que siempre', async () => {
  const { calcularCorte } = await import('../nucleo/corte.js');
  const t = { folio: 1, cuentaId: 1, nombre: 'Mesa 1', anulado: false,
    totales: { consumo: 10000, cortesias: 0, descuento: 0, propina: 0, total: 10000, articulos: 2 },
    pagos: [{ id: 1, metodo: 'efectivo', monto: 6000, cambio: 0 }, { id: 2, metodo: 'tarjeta', monto: 4000 }] };
  const viejo = calcularCorte({ tickets: [t], fondo: 100 });
  assert.equal(viejo.efectivoEsperado, 6100);
  assert.equal(viejo.abonos.monto, 0);
  assert.equal(viejo.cobradoAntes.monto, 0);
  // Con los pagos del turno: el de tarjeta entró en otro turno.
  const nuevo = calcularCorte({ tickets: [t], pagos: [{ ...t.pagos[0], cuentaId: 1, nombre: 'Mesa 1' }], fondo: 100 });
  assert.equal(nuevo.porMetodo.tarjeta, 0);
  assert.equal(nuevo.cobradoAntes.monto, 4000);
  assert.equal(nuevo.total - nuevo.cobradoAntes.monto + nuevo.abonos.monto, nuevo.entro);
});

test('el papel del corte dice de dónde sale la diferencia', async () => {
  const { corte: papel } = await import('../impresion/plantillas.js');
  const { aTexto } = await import('../impresion/documento.js');
  const doc = papel({ negocio: 'ONCE', corte: await corte(turnoSabado.id) });
  // Los renglones largos se parten en dos: se junta todo en una sola línea.
  const texto = aTexto(doc).replace(/\s+/g, ' ');
  assert.match(texto, /Abono, cuenta sin cerrar \$300\.00/);
  assert.match(texto, /ENTR. EN ESTE TURNO \$340\.00/);
  assert.match(texto, /se cobr. despu.s \(ticket \d+\)/);
  const regreso = aTexto(papel({ negocio: 'ONCE', corte: await corte(turnoDeRegreso.id) })).replace(/\s+/g, ' ');
  assert.match(regreso, /Ya pagado otro turno -\$300\.00/);
});

/* ── La migración sobre una base con meses de ventas ───────────────────── */

test('la migración 027 marca los abonos del turno abierto y las incobrables de antes, sin tocar lo demás', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { aplicarMigraciones } = await import('../datos/migrador.js');
  const bd = new Database(join(CARPETA, 'vieja.db'));
  const dir = join(AQUI, '..', 'datos', 'migraciones');

  // Una base como la del bar antes de esta versión: todo hasta la 026.
  bd.exec(`CREATE TABLE migraciones (archivo TEXT PRIMARY KEY, aplicada TEXT NOT NULL DEFAULT (datetime('now','localtime')))`);
  for (const archivo of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (archivo >= '027') break;
    bd.exec(readFileSync(join(dir, archivo), 'utf8'));
    bd.prepare('INSERT INTO migraciones (archivo) VALUES (?)').run(archivo);
  }

  // El viernes (cerrado): una mesa cobrada. Hoy (abierto): una mesa con un abono.
  bd.exec(`
    INSERT INTO turnos (id, fecha, abierto, cerrado) VALUES (1, '2026-11-27', '2026-11-27 18:00:00', '2026-11-28 02:00:00');
    INSERT INTO turnos (id, fecha, abierto) VALUES (2, '2026-11-29', '2026-11-29 18:00:00');
    INSERT INTO cuentas (id, nombre, nombre_clave, estado, fecha, cerrada) VALUES (1, 'Mesa 1', 'mesa 1', 'cobrada', '2026-11-27', '2026-11-27 23:00:00');
    INSERT INTO pagos (cuenta_id, metodo, monto, momento) VALUES (1, 'efectivo', 5000, '2026-11-27 23:00:00');
    INSERT INTO tickets (folio, cuenta_id, nombre, fecha, bruto, cortesias, consumo, descuento, subtotal, propina, total, articulos, turno_id)
      VALUES (1, 1, 'Mesa 1', '2026-11-27', 5000, 0, 5000, 0, 5000, 0, 5000, 1, 1);
    INSERT INTO cuentas (id, nombre, nombre_clave, estado, fecha) VALUES (2, 'Mesa 2', 'mesa 2', 'abierta', '2026-11-29');
    INSERT INTO pagos (cuenta_id, metodo, monto, momento) VALUES (2, 'efectivo', 3000, '2026-11-29 20:00:00');
    INSERT INTO cuentas (id, nombre, nombre_clave, estado, fecha, cerrada) VALUES (3, 'Se fue', 'se fue', 'cancelada', '2026-11-27', '2026-11-27 22:00:00');
    INSERT INTO eventos (tipo, referencia, detalle) VALUES ('cuenta.cancelar', '3', '{"seIba":8000,"seConsumio":true}');
    INSERT INTO cuentas (id, nombre, nombre_clave, estado, fecha, cerrada) VALUES (4, 'Equivocada', 'equivocada', 'cancelada', '2026-11-27', '2026-11-27 22:00:00');
    INSERT INTO eventos (tipo, referencia, detalle) VALUES ('cuenta.cancelar', '4', '{"seIba":8000,"seConsumio":false}');
    INSERT INTO cuentas (id, nombre, nombre_clave, estado, fecha, cerrada) VALUES (5, 'Reta', 'reta', 'cancelada', '2026-11-27', '2026-11-27 22:00:00');
    INSERT INTO eventos (tipo, referencia, detalle) VALUES ('cuenta.cancelar', '5', '{"seIba":0,"seConsumio":true}');
  `);

  const { aplicadas } = aplicarMigraciones(bd, { silencioso: true });
  // Se aplica la 027 (y las que vengan después, que no le toca revisar aquí).
  assert.ok(aplicadas.includes('027_cuentas_por_cobrar.sql'), JSON.stringify(aplicadas));

  const turnoDe = (cuenta) => bd.prepare('SELECT turno_id FROM pagos WHERE cuenta_id = ?').get(cuenta).turno_id;
  assert.equal(turnoDe(1), null, 'el pago viejo se queda sin turno: cuenta donde se cerró su cuenta, como antes');
  assert.equal(turnoDe(2), 2, 'el abono de la mesa abierta es del turno abierto');
  const incobrables = bd.prepare('SELECT id FROM cuentas WHERE incobrable = 1 ORDER BY id').all().map((x) => x.id);
  assert.deepEqual(incobrables, [3], 'sólo la que se lo tomó y debía algo');

  // Ya puede haber una «Mesa 2» en Mesas mientras otra «Mesa 2» está apartada.
  bd.prepare("UPDATE cuentas SET apartada = '2026-11-29 23:00:00' WHERE id = 2").run();
  bd.prepare("INSERT INTO cuentas (nombre, nombre_clave, fecha) VALUES ('Mesa 2', 'mesa 2', '2026-11-30')").run();
  assert.throws(() => bd.prepare("INSERT INTO cuentas (nombre, nombre_clave, fecha) VALUES ('Mesa 2', 'mesa 2', '2026-11-30')").run(), /UNIQUE/);
  bd.close();
});
