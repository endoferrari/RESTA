/**
 * SERVIDOR · RUTAS DE CUENTAS
 * ─────────────────────────────────────────────────────────────────────────────
 * Lo que hace un mesero toda la noche: abrir mesas, anotar, quitar lo que se
 * equivocó y mandar la comanda.
 *
 * La tablet manda «producto 37 a la cuenta 4». NO manda el precio. El precio
 * lo busca el servidor en la base. Una tablet con el menú viejo en pantalla,
 * o alguien jugando con la dirección del navegador, no puede cambiar lo que
 * cuesta una cerveza.
 */

import { clienteDeCuentaNueva, registrarSinFallar, vincularCuenta } from '../../datos/repos/clientes.js';
import {
  cuentasAbiertas, buscarCuenta, abrirCuenta, anotarLinea, quitarLinea,
  marcarComandado, cancelarCuenta, marcarCuentaImpresa,
  apartarCuenta, revivirCuenta, cuentasPorCobrar, quitarDePorCobrar,
} from '../../datos/repos/cuentas.js';
import { antesDeCancelarCuenta, despuesDeCancelarCuenta, antesDeCobrar } from '../../datos/repos/canchas.js';
import { despuesDeCancelarCuentaDeReta } from '../../datos/repos/retas.js';
import { cerrarSiYaQuedoPagada, avisarSiSeCerro } from './cobro.js';
import { exigir } from '../auth.js';
import { conFolio } from '../idempotencia.js';
import { avisarATodos } from '../tiempo-real.js';
import { imprimirComanda, imprimirCuenta } from '../../impresion/index.js';

function alto(mensaje, codigo = 400) {
  const e = new Error(mensaje);
  e.statusCode = codigo;
  return e;
}

/**
 * Bloqueo optimista.
 *
 * Si la tablet trae la versión que ella tenía en pantalla y la cuenta ya
 * cambió (otro mesero anotó algo), no se ejecuta a ciegas: se le contesta
 * "esto cambió, mira lo nuevo" y la pantalla se actualiza sola.
 *
 * Sólo se exige en lo que puede pisar el trabajo de otro (quitar, cancelar).
 * Anotar es seguro: dos meseros anotando suman, no se pisan.
 */
function revisarVersion(cuenta, versionQueTraia) {
  if (versionQueTraia === undefined || versionQueTraia === null) return;
  if (Number(versionQueTraia) === cuenta.version) return;

  const e = new Error('Esta cuenta cambió mientras la tenías abierta. Revísala y vuelve a intentar.');
  e.statusCode = 409;
  e.cuenta = cuenta;
  throw e;
}

/** Avisa a todas las pantallas que esta cuenta (y la lista de mesas) cambió. */
function avisarCambio(cuenta) {
  avisarATodos('cuenta.cambio', { cuentaId: cuenta.id, version: cuenta.version });
}

export function registrarRutasCuentas(app) {

  /** Las mesas abiertas ahora mismo. */
  app.get('/api/cuentas', async (peticion) => {
    exigir(peticion, 'cuenta.ver');
    return { ok: true, cuentas: cuentasAbiertas() };
  });

  /**
   * «📌 Por cobrar»: las que quedaron a deber (apartadas) y las que se dieron
   * por perdidas (incobrables). Sólo caja: lleva el teléfono de quien debe.
   */
  app.get('/api/cuentas/por-cobrar', async (peticion) => {
    exigir(peticion, 'cuenta.apartar');
    return { ok: true, ...cuentasPorCobrar({ quitadas: peticion.query?.quitadas === '1' }) };
  });

  /** Quitar canceladas de «Por cobrar», o regresarlas. No borra nada. */
  app.post('/api/cuentas/por-cobrar/quitar', async (peticion) => {
    const usuario = exigir(peticion, 'cuenta.cancelar');
    const { ids, regresar = false } = peticion.body ?? {};
    const r = conFolio(peticion, '/api/cuentas/por-cobrar/quitar', () =>
      quitarDePorCobrar({ ids, regresar: regresar === true, usuario }));
    avisarATodos('cuentas.cambio', {});
    return { ok: true, ...r };
  });

  /**
   * APARTAR: quedó a deber. La cuenta sale de Mesas y deja de estorbar para
   * cerrar la caja; lo que ya abonaron se queda en el corte de hoy.
   */
  app.post('/api/cuentas/:id/apartar', async (peticion) => {
    const usuario = exigir(peticion, 'cuenta.apartar');
    const cuentaId = Number(peticion.params.id);
    const { motivo, quien = null, telefono = null, version } = peticion.body ?? {};

    // Una cancha en juego no se aparta: el reloj seguiría sumando renta a una
    // deuda que ya nadie mira. Primero «Terminaron de jugar». Va antes del
    // folio, igual que al cobrar: deja la renta con su precio final.
    const actual = buscarCuenta(cuentaId);
    if (!actual) throw alto('Esa cuenta no existe.', 404);
    if (actual.estado === 'abierta' && !actual.apartada) {
      try { antesDeCobrar(cuentaId); } catch (e) { throw alto(e.message); }
    }

    const cuenta = conFolio(peticion, '/api/cuentas/:id/apartar', () => {
      const c = buscarCuenta(cuentaId);
      revisarVersion(c, version);
      const hecha = apartarCuenta({ cuentaId, motivo, quien, telefono, usuario });
      // Si la caja escribió quién debe, se liga a su ficha de cliente (o se
      // da de alta): así, cuando vuelva, su ficha dice que debe. Un cliente
      // que ya estaba ligado se respeta; éste se agrega.
      if (String(quien ?? '').trim() || String(telefono ?? '').trim()) {
        const cliente = registrarSinFallar({ nombre: quien, telefono, origen: 'debe' });
        vincularCuenta(cliente, cuentaId);
      }
      return hecha;
    });

    avisarCambio(cuenta);
    avisarATodos('cuentas.cambio', { aparto: cuentaId });
    avisarATodos('canchas.cambio', {});
    return { ok: true, cuenta };
  });

  /**
   * REVIVIR: regresó a pagar. La apartada (o la incobrable) vuelve a Mesas
   * como cuenta abierta, para cobrarla como cualquier otra.
   */
  app.post('/api/cuentas/:id/revivir', async (peticion) => {
    const usuario = exigir(peticion, 'cuenta.apartar');
    const cuentaId = Number(peticion.params.id);
    const { version } = peticion.body ?? {};

    const r = conFolio(peticion, '/api/cuentas/:id/revivir', () => {
      const c = buscarCuenta(cuentaId);
      if (!c) throw alto('Esa cuenta no existe.', 404);
      revisarVersion(c, version);
      return revivirCuenta({ cuentaId, usuario });
    });

    avisarCambio(r.cuenta);
    avisarATodos('cuentas.cambio', { revivio: cuentaId });
    avisarATodos('canchas.cambio', {});
    avisarATodos('retas.cambio', {});
    avisarATodos('torneos.cambio', {});
    return { ok: true, ...r };
  });

  /** Una cuenta en particular. */
  app.get('/api/cuentas/:id', async (peticion) => {
    exigir(peticion, 'cuenta.ver');
    const cuenta = buscarCuenta(Number(peticion.params.id));
    if (!cuenta) throw alto('Esa cuenta no existe.', 404);
    return { ok: true, cuenta };
  });

  /** Abrir una mesa. */
  app.post('/api/cuentas', async (peticion) => {
    const usuario = exigir(peticion, 'cuenta.abrir');
    const { nombre, clienteId = null } = peticion.body ?? {};

    const r = conFolio(peticion, '/api/cuentas', () => {
      const hecho = abrirCuenta({ nombre, usuario });
      // La cuenta queda ligada a su cliente (escogido de la lista o por su nombre):
      // así se sabe cuánto viene y qué pide. «Mesa 4» no es un cliente.
      if (!hecho.yaEstaba) clienteDeCuentaNueva({ cuentaId: hecho.cuenta.id, nombre, clienteId: clienteId ? Number(clienteId) : null });
      return hecho;
    });

    if (!r.yaEstaba) avisarATodos('cuentas.cambio', { abrio: r.cuenta.id });
    return { ok: true, ...r };
  });

  /** Anotar un producto. */
  app.post('/api/cuentas/:id/lineas', async (peticion) => {
    const usuario = exigir(peticion, 'cuenta.anotar');
    const cuentaId = Number(peticion.params.id);
    const { productoId, detalle = '', cant = 1 } = peticion.body ?? {};

    if (!productoId) throw alto('Falta decir qué producto se anota.');

    const cuenta = conFolio(peticion, '/api/cuentas/:id/lineas', () =>
      anotarLinea({ cuentaId, productoId, detalle, cant, usuario }));

    avisarCambio(cuenta);
    return { ok: true, cuenta };
  });

  /** Quitar un renglón (o parte de su cantidad). */
  app.delete('/api/cuentas/:id/lineas/:lineaId', async (peticion) => {
    const usuario = exigir(peticion, 'cuenta.quitar');
    const cuentaId = Number(peticion.params.id);
    const lineaId  = Number(peticion.params.lineaId);
    const { cant = null, motivo = null, version } = peticion.body ?? {};

    // Se revisa DENTRO del folio: si este mismo «quitar» llega repetido, el
    // renglón ya no existe (y la versión ya cambió), y la repetición contestaba
    // «ese renglón ya no está» en vez de lo que se hizo la primera vez.
    const revisar = () => {
      const actual = buscarCuenta(cuentaId);
      if (!actual) throw alto('Esa cuenta no existe.', 404);
      revisarVersion(actual, version);

      const linea = actual.items.find((l) => l.id === lineaId);
      if (!linea) throw alto('Ese renglón ya no está en la cuenta.', 404);

      // Lo que ya salió a barra/cocina se está preparando. Si el mesero lo
      // pudiera borrar solo, la barra haría una bebida que nadie va a pagar y
      // nadie se enteraría. Que lo quite la caja.
      if (usuario.rol === 'mesero' && linea.comandadaCant > 0) {
        throw alto(
          `«${linea.nombre}» ya salió a barra o cocina. Pídele a la caja que lo quite.`,
          403
        );
      }
    };

    let r;
    try {
      r = conFolio(peticion, '/api/cuentas/:id/lineas/:lineaId', () => {
        revisar();
        quitarLinea({ cuentaId, lineaId, cant, motivo, usuario });
        // Si ya habían pagado lo demás, quitar lo último que faltaba deja la
        // cuenta pagada: se cierra con su ticket en vez de quedarse en $0.
        return cerrarSiYaQuedoPagada(cuentaId, usuario);
      });
    } catch (e) {
      // «La reta no se quita de la cuenta…» es un aviso para la persona, no una
      // falla: sin esto salía «Algo falló» (revisión del 29-nov-2026).
      if (!e.statusCode) e.statusCode = 400;
      throw e;
    }

    avisarCambio(r.cuenta);
    const impresion = avisarSiSeCerro(r, cuentaId);
    return { ok: true, cuenta: r.cuenta, ticket: r.ticket, impresion };
  });

  /** Mandar a barra/cocina lo que esté pendiente. */
  app.post('/api/cuentas/:id/comanda', async (peticion) => {
    const usuario = exigir(peticion, 'cuenta.comandar');
    const cuentaId = Number(peticion.params.id);

    const r = conFolio(peticion, '/api/cuentas/:id/comanda', () =>
      marcarComandado({ cuentaId, usuario }));

    avisarCambio(r.cuenta);

    // El papel sale a barra/cocina. Va DESPUÉS de haberlo guardado y no se
    // espera a que termine: si la impresora está apagada, la comanda se
    // queda en la cola y sale sola cuando vuelva, pero el mesero no se queda
    // parado mirando la tablet.
    // Si el mismo «Mandar a barra» llegó dos veces (el WiFi parpadeó), la
    // segunda no imprime: en la barra una comanda repetida son dos tragos.
    const impresion = r.repetida ? null : imprimirComanda({
      cuenta: r.cuenta, salieron: r.salieron, mesero: usuario.nombre,
    });

    return { ok: true, ...r, impresion };
  });

  /** El cliente pidió su cuenta (se imprime, todavía no paga). */
  app.post('/api/cuentas/:id/imprimir', async (peticion) => {
    const usuario = exigir(peticion, 'cuenta.imprimir');
    const cuentaId = Number(peticion.params.id);

    const cuenta = conFolio(peticion, '/api/cuentas/:id/imprimir', () =>
      marcarCuentaImpresa({ cuentaId, usuario }));

    avisarCambio(cuenta);
    // El mismo toque repetido no saca otra cuenta en papel.
    const impresion = cuenta.repetida ? null : imprimirCuenta({ cuenta });

    return { ok: true, cuenta, impresion };
  });

  /** Cancelar la cuenta. Sólo caja o administrador, y siempre con motivo. */
  app.post('/api/cuentas/:id/cancelar', async (peticion) => {
    const usuario = exigir(peticion, 'cuenta.cancelar');
    const cuentaId = Number(peticion.params.id);
    // Una tablet sin recargar no manda `quedaDebiendo`: vale lo mismo que antes.
    const { motivo, seConsumio = false, quedaDebiendo = seConsumio, version } = peticion.body ?? {};

    const cuenta = conFolio(peticion, '/api/cuentas/:id/cancelar', () => {
      // Dentro del folio, igual que al cobrar: la repetición de esta misma
      // cancelación devuelve lo guardado en vez de «esta cuenta cambió».
      const actual = buscarCuenta(cuentaId);
      if (!actual) throw alto('Esa cuenta no existe.', 404);
      revisarVersion(actual, version);
      try { antesDeCancelarCuenta(cuentaId); } catch (e) { throw alto(e.message); }

      const hecha = cancelarCuenta({
        cuentaId, motivo, seConsumio: !!seConsumio, quedaDebiendo: !!quedaDebiendo, usuario,
      });
      despuesDeCancelarCuenta(cuentaId, motivo);
      // Si era de una reta con la renta repartida, los demás absorben su parte
      // ya, no hasta la siguiente llegada (si pagaban antes, la ponía el bar).
      despuesDeCancelarCuentaDeReta(cuentaId);
      return hecha;
    });
    avisarATodos('canchas.cambio', {});
    avisarATodos('retas.cambio', {});
    avisarATodos('torneos.cambio', {});

    avisarCambio(cuenta);
    avisarATodos('cuentas.cambio', { cerro: cuentaId });
    return { ok: true, cuenta };
  });
}
