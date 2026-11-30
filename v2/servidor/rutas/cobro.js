/**
 * SERVIDOR · RUTAS DEL COBRO
 * ─────────────────────────────────────────────────────────────────────────────
 * Todo lo que toca dinero: cortesías, descuentos, propinas y el cobro mismo.
 *
 * Nada de esto lo puede hacer un mesero. No es desconfianza: es que cuando
 * falte dinero en la caja tiene que haber una lista corta de quién pudo
 * haberlo movido.
 *
 * La pantalla NUNCA manda el total. Manda "cobra $200 en efectivo, me dieron
 * $500" o "cobra estos tres renglones", y el servidor calcula el resto con
 * `nucleo/cuenta.js`. Una tablet con un error no puede descuadrar una caja.
 */

import { buscarCuenta, ponerCortesia, ponerDescuento, ponerPropina } from '../../datos/repos/cuentas.js';
import {
  registrarCobro, cerrarSinCobro, anularUltimoPago, buscarTicket, cerrarSiQuedoPagada,
} from '../../datos/repos/cobro.js';
import { dividirRestante } from '../../nucleo/cuenta.js';
import { exigir } from '../auth.js';
import { conFolio } from '../idempotencia.js';
import { avisarATodos } from '../tiempo-real.js';
import { imprimirTicket, abrirCajonDePago } from '../../impresion/index.js';
import { antesDeCobrar, despuesDeCobrar, despuesDeAnularPago } from '../../datos/repos/canchas.js';

function alto(mensaje, codigo = 400) {
  const e = new Error(mensaje);
  e.statusCode = codigo;
  return e;
}

/** Igual que en las rutas de cuentas: no pisar lo que otro acaba de hacer. */
function revisarVersion(cuenta, versionQueTraia) {
  if (versionQueTraia === undefined || versionQueTraia === null) return;
  if (Number(versionQueTraia) === cuenta.version) return;

  const e = new Error('Esta cuenta cambió mientras la tenías abierta. Revísala y vuelve a intentar.');
  e.statusCode = 409;
  e.cuenta = cuenta;
  throw e;
}

function traerCuenta(id, version) {
  const cuenta = buscarCuenta(id);
  if (!cuenta) throw alto('Esa cuenta no existe.', 404);
  revisarVersion(cuenta, version);
  return cuenta;
}

/**
 * Después de una cortesía, un descuento, una propina o un renglón quitado:
 * si lo que ya pagaron cubre todo lo que se debe, la cuenta se cierra con su
 * ticket, igual que cuando entra el último pago. Sin esto la mesa se quedaba
 * abierta en $0 —sin nada que cobrar— y no dejaba cerrar la caja.
 *
 * Va DENTRO del folio de la acción, para que la repetición devuelva lo mismo.
 * Devuelve { cuenta, ticket } (ticket null si no tocaba cerrar).
 */
export function cerrarSiYaQuedoPagada(cuentaId, usuario) {
  // Una cancha que sigue en juego todavía suma renta: esa no se cierra sola.
  try { antesDeCobrar(cuentaId); } catch { return { cuenta: buscarCuenta(cuentaId), ticket: null }; }
  const ticket = cerrarSiQuedoPagada({ cuentaId, usuario });
  if (ticket) despuesDeCobrar(cuentaId);
  return { cuenta: buscarCuenta(cuentaId), ticket };
}

/** Lo que se hace al salir, cuando la acción dejó la cuenta cerrada. */
export function avisarSiSeCerro(r, cuentaId) {
  if (!r.ticket) return null;
  avisarATodos('cuentas.cambio', { cerro: cuentaId });
  avisarATodos('canchas.cambio', {});
  // Una repetición del mismo folio no vuelve a sacar el papel.
  return r.repetida ? null : imprimirTicket({ ticket: r.ticket, cuenta: r.cuenta });
}

export function registrarRutasCobro(app) {

  /* ── Cortesía ────────────────────────────────────────────────────────── */

  app.post('/api/cuentas/:id/cortesia', async (peticion) => {
    const usuario = exigir(peticion, 'cuenta.cortesia');
    const cuentaId = Number(peticion.params.id);
    const { lineaId, esCortesia = true, motivo = null, version } = peticion.body ?? {};

    if (!lineaId) throw alto('Falta decir qué renglón se regala.');

    const r = conFolio(peticion, '/api/cuentas/:id/cortesia', () => {
      traerCuenta(cuentaId, version);
      ponerCortesia({ cuentaId, lineaId: Number(lineaId), esCortesia, motivo, usuario });
      return cerrarSiYaQuedoPagada(cuentaId, usuario);
    });

    avisarATodos('cuenta.cambio', { cuentaId, version: r.cuenta.version });
    const impresion = avisarSiSeCerro(r, cuentaId);
    return { ok: true, cuenta: r.cuenta, ticket: r.ticket, impresion };
  });

  /* ── Descuento ───────────────────────────────────────────────────────── */

  app.post('/api/cuentas/:id/descuento', async (peticion) => {
    const usuario = exigir(peticion, 'cuenta.descuento');
    const cuentaId = Number(peticion.params.id);
    const { tipo, valor, motivo = null, version } = peticion.body ?? {};

    const r = conFolio(peticion, '/api/cuentas/:id/descuento', () => {
      traerCuenta(cuentaId, version);
      ponerDescuento({ cuentaId, tipo, valor, motivo, usuario });
      return cerrarSiYaQuedoPagada(cuentaId, usuario);
    });

    avisarATodos('cuenta.cambio', { cuentaId, version: r.cuenta.version });
    const impresion = avisarSiSeCerro(r, cuentaId);
    return { ok: true, cuenta: r.cuenta, ticket: r.ticket, impresion };
  });

  /* ── Propina ─────────────────────────────────────────────────────────── */

  app.post('/api/cuentas/:id/propina', async (peticion) => {
    const usuario = exigir(peticion, 'cuenta.propina');
    const cuentaId = Number(peticion.params.id);
    const { tipo, valor, version } = peticion.body ?? {};

    const r = conFolio(peticion, '/api/cuentas/:id/propina', () => {
      traerCuenta(cuentaId, version);
      ponerPropina({ cuentaId, tipo, valor, usuario });
      return cerrarSiYaQuedoPagada(cuentaId, usuario);
    });

    avisarATodos('cuenta.cambio', { cuentaId, version: r.cuenta.version });
    const impresion = avisarSiSeCerro(r, cuentaId);
    return { ok: true, cuenta: r.cuenta, ticket: r.ticket, impresion };
  });

  /* ── Dividir entre personas ──────────────────────────────────────────── */

  /**
   * Cuánto le toca a cada quien de lo que FALTA por pagar.
   * Lo calcula el servidor para que los centavos sobrantes se repartan
   * siempre igual: $100 entre 3 son 33.34, 33.33 y 33.33, nunca 33.33 tres
   * veces (eso dejaría un centavo sin cobrar en cada cuenta partida).
   */
  app.get('/api/cuentas/:id/dividir', async (peticion) => {
    exigir(peticion, 'cobro.registrar');
    const cuenta = buscarCuenta(Number(peticion.params.id));
    if (!cuenta) throw alto('Esa cuenta no existe.', 404);

    const personas = Number(peticion.query.personas ?? 2);
    if (!Number.isInteger(personas) || personas < 2 || personas > 50) {
      throw alto('Entre cuántas personas: de 2 a 50.');
    }

    return { ok: true, personas, partes: dividirRestante(cuenta, personas) };
  });

  /* ── El cobro ────────────────────────────────────────────────────────── */

  app.post('/api/cuentas/:id/cobrar', async (peticion) => {
    const usuario = exigir(peticion, 'cobro.registrar');
    const cuentaId = Number(peticion.params.id);
    const {
      metodo, monto = null, recibido = null,
      lineas = null, referencia = null, version,
    } = peticion.body ?? {};

    // Si es cuenta de cancha: que ya hayan terminado de jugar, y la renta con
    // su precio final. Va ANTES de revisar la versión: si la renta cambió
    // (alguien movió los precios), la caja ve «esta cuenta cambió» y revisa
    // el total nuevo en vez de cobrar el viejo.
    try { antesDeCobrar(cuentaId); } catch (e) { throw alto(e.message); }

    const r = conFolio(peticion, '/api/cuentas/:id/cobrar', () => {
      // La versión se revisa DENTRO del folio: si este mismo cobro llega
      // repetido, la cuenta ya cambió (por el propio cobro) y la repetición
      // contestaba «esta cuenta cambió» en vez del cobro guardado, con su
      // cambio para el cliente.
      traerCuenta(cuentaId, version);
      const hecho = registrarCobro({ cuentaId, metodo, monto, recibido, lineas, referencia, usuario });
      despuesDeCobrar(cuentaId);
      return hecho;
    });

    avisarATodos('cuenta.cambio', { cuentaId, version: r.cuenta.version });

    let impresion = null;
    // `repetida`: la tablet volvió a mandar el MISMO cobro (tocaron dos veces o
    // el WiFi parpadeó). El cobro no se repite, y el papel tampoco: antes salía
    // un segundo ticket con el mismo folio y al cuadrar a mano se contaba doble.
    if (r.ticket && !r.repetida) {
      avisarATodos('cuentas.cambio', { cerro: cuentaId });
      // El ticket sale sólo cuando la cuenta quedó liquidada. Un pago parcial
      // no imprime nada: el cliente todavía no se va.
      impresion = imprimirTicket({ ticket: r.ticket, cuenta: r.cuenta });
    } else if (!r.ticket && !r.repetida && r.pago?.metodo === 'efectivo') {
      // Pago parcial en efectivo: no sale papel, pero el cajón sí se abre
      // para guardar el billete y dar el cambio.
      impresion = abrirCajonDePago({ cuenta: r.cuenta });
    }

    return { ok: true, ...r, impresion };
  });

  /**
   * CERRAR UNA MESA QUE VA TODA DE CORTESÍA.
   * No hay nada que cobrar, pero la mercancía sí salió: hay que cerrarla para
   * que el almacén se entere y para que la mesa se libere.
   */
  app.post('/api/cuentas/:id/cerrar-cortesia', async (peticion) => {
    const usuario = exigir(peticion, 'cobro.registrar');
    const cuentaId = Number(peticion.params.id);
    const { motivo = null, version } = peticion.body ?? {};

    // Igual que al cobrar: si es de cancha, que ya hayan terminado y la renta
    // traiga su precio final. Cerrar así con el reloj corriendo dejaba el
    // ticket con una hora regalada y la cancha «ocupada» para siempre.
    try { antesDeCobrar(cuentaId); } catch (e) { throw alto(e.message); }

    const r = conFolio(peticion, '/api/cuentas/:id/cerrar-cortesia', () => {
      traerCuenta(cuentaId, version);
      const hecho = cerrarSinCobro({ cuentaId, motivo, usuario });
      despuesDeCobrar(cuentaId);
      return hecho;
    });
    avisarATodos('canchas.cambio', {});

    avisarATodos('cuenta.cambio', { cuentaId, version: r.cuenta.version });
    avisarATodos('cuentas.cambio', { cerro: cuentaId });

    // Repetida = el mismo toque que llegó dos veces: no sale otro papel.
    const impresion = r.repetida ? null : imprimirTicket({ ticket: r.ticket, cuenta: r.cuenta });
    return { ok: true, ...r, impresion };
  });

  /** Deshacer el último pago (se tecleó mal, o se cobró en la mesa equivocada). */
  app.post('/api/cuentas/:id/anular-pago', async (peticion) => {
    const usuario = exigir(peticion, 'cobro.registrar');
    const cuentaId = Number(peticion.params.id);
    const { motivo, version } = peticion.body ?? {};

    const cuenta = conFolio(peticion, '/api/cuentas/:id/anular-pago', () => {
      traerCuenta(cuentaId, version);
      const hecho = anularUltimoPago({ cuentaId, motivo, usuario });
      despuesDeAnularPago(cuentaId);
      return hecho;
    });
    avisarATodos('canchas.cambio', {});

    avisarATodos('cuenta.cambio', { cuentaId, version: cuenta.version });
    return { ok: true, cuenta };
  });

  /* ── Tickets ─────────────────────────────────────────────────────────── */

  app.get('/api/tickets/:folio', async (peticion) => {
    exigir(peticion, 'cuenta.ver');
    const ticket = buscarTicket(Number(peticion.params.folio));
    if (!ticket) throw alto('Ese ticket no existe.', 404);
    return { ok: true, ticket };
  });
}
