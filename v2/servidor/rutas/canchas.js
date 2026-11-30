/**
 * SERVIDOR · RUTAS DE LAS CANCHAS
 * ─────────────────────────────────────────────────────────────────────────────
 * Quién puede qué (lo decidió Rosendo el 29-nov-2026):
 *   · ver cómo van las canchas → todos, también el mesero
 *   · reservar, empezar, prestar, mover, cortesías → caja
 *   · precios y forma de cobrar → administrador
 *
 * La tablet nunca manda un precio. Manda «empezaron», «terminaron», «se
 * pasaron a la cancha 3»; el servidor calcula cuánto cuesta.
 */

import {
  leerConfig, guardarConfig, canchasActivas, cambiarCanchasActivas,
  reservasDelDia, buscarReserva, reservaDeCuenta, marcasDeCuentas,
  crearReserva, empezar, jugarAhora, prestar, devolver, alargar, mover, reprogramar,
  ponerPromo, terminar, noLlego, cancelar, clientePorTelefono, semana,
  resumenCanchas, mensajeConfirmacion, hoyCanchas, minutoDelDia, revisarRelojes, sinTelefono,
  palasFueraDelBar,
} from '../../datos/repos/canchas.js';
import { exigir } from '../auth.js';
import { puede } from '../../nucleo/permisos.js';
import { conFolio } from '../idempotencia.js';
import { avisarATodos } from '../tiempo-real.js';

const fechaValida = (f) => (/^\d{4}-\d{2}-\d{2}$/.test(String(f ?? '')) ? f : hoyCanchas());

/** Después de cualquier cambio: que todas las tablets se enteren. */
function avisar(reserva) {
  avisarATodos('canchas.cambio', { reservaId: reserva?.id ?? null });
  if (reserva?.cuentaId) {
    avisarATodos('cuenta.cambio', { cuentaId: reserva.cuentaId });
    avisarATodos('cuentas.cambio', {});
  }
}

/** Lo que ve cada quien de una reserva: sólo caja ve el teléfono completo. */
const ve = (usuario) => (r) => (puede(usuario.rol, 'canchas.operar') ? r : sinTelefono(r));

export function registrarRutasCanchas(app) {

  /** Lo que pide cada tablet al entrar: ¿hay canchas?, y su configuración. */
  app.get('/api/canchas/estado', async (peticion) => {
    exigir(peticion, 'cuenta.ver');
    return { ok: true, activo: canchasActivas(), config: leerConfig() };
  });

  /** Las reservas de un día, con su reloj y su cobro al momento. */
  app.get('/api/canchas', async (peticion) => {
    const usuario = exigir(peticion, 'canchas.ver');
    const ahora = Date.now();
    const fecha = fechaValida(peticion.query.fecha);
    const fuera = palasFueraDelBar(ahora);
    return {
      ok: true, fecha, hoy: hoyCanchas(ahora), ahora, minuto: minutoDelDia(ahora),
      // El mesero ve la agenda para contestar «¿a qué hora hay cancha?», pero
      // no los teléfonos completos de los clientes.
      config: leerConfig(), reservas: reservasDelDia(fecha, ahora).map(ve(usuario)),
      // Las palas fuera de TODOS los días, no sólo del que se mira: el botón
      // de arranque y «quedan N palas» tienen que decir lo que hay en el bar.
      palasFuera: { ...fuera, quienes: fuera.quienes.map(ve(usuario)) },
    };
  });

  app.get('/api/canchas/semana', async (peticion) => {
    exigir(peticion, 'canchas.ver');
    return { ok: true, ...semana(fechaValida(peticion.query.lunes)) };
  });

  /** Las marcas 🏓 que van en las tarjetas de Mesas. */
  app.get('/api/canchas/marcas', async (peticion) => {
    exigir(peticion, 'cuenta.ver');
    return { ok: true, marcas: marcasDeCuentas() };
  });

  /** La franja de la cancha dentro de una cuenta. */
  app.get('/api/canchas/de-cuenta/:id', async (peticion) => {
    exigir(peticion, 'cuenta.ver');
    return { ok: true, reserva: reservaDeCuenta(Number(peticion.params.id)) };
  });

  app.get('/api/canchas/cliente', async (peticion) => {
    exigir(peticion, 'canchas.operar');
    return { ok: true, cliente: clientePorTelefono(peticion.query.telefono) };
  });

  app.get('/api/canchas/:id/whatsapp', async (peticion) => {
    exigir(peticion, 'canchas.operar');
    return { ok: true, texto: mensajeConfirmacion(Number(peticion.params.id)) };
  });

  app.get('/api/canchas/corte', async (peticion) => {
    exigir(peticion, 'corte.ver');
    return { ok: true, ...resumenCanchas(fechaValida(peticion.query.fecha)) };
  });

  /* ── Configuración (administrador) ───────────────────────────────────── */

  app.put('/api/canchas/config', async (peticion) => {
    const usuario = exigir(peticion, 'ajustes.cambiar');
    const config = guardarConfig({ config: peticion.body?.config ?? {}, usuario });
    avisarATodos('canchas.cambio', { config: true });
    return { ok: true, config };
  });

  app.put('/api/canchas/activo', async (peticion) => {
    const usuario = exigir(peticion, 'ajustes.cambiar');
    const activo = cambiarCanchasActivas({ activo: peticion.body?.activo === true, usuario });
    avisarATodos('canchas.cambio', { activo });
    return { ok: true, activo };
  });

  /* ── Lo que hace caja ────────────────────────────────────────────────── */

  // Todas las acciones pasan por el folio: un toque repetido por mala señal
  // no puede abrir dos cuentas ni prestar las palas dos veces.
  const accion = (ruta, hacer) => app.post(ruta, async (peticion) => {
    const usuario = exigir(peticion, 'canchas.operar');
    const cuerpo = peticion.body ?? {};
    const id = peticion.params.id ? Number(peticion.params.id) : null;
    let r;
    try {
      // La hora la pone la laptop, nunca la tablet: `ahora` venía en el cuerpo
      // y pisaba al reloj del servidor. Un «terminaron» con la hora de antes de
      // empezar dejaba la renta en 0 minutos jugados.
      r = conFolio(peticion, ruta, () => ({ reserva: hacer({ ...cuerpo, id, usuario, ahora: Date.now() }) }));
    } catch (e) {
      // Los «no se puede» de las cuentas (una mesa con ese nombre, una cuenta
      // ya cobrada) vienen sin código; son avisos para la persona, no fallas.
      if (!e.statusCode) e.statusCode = 400;
      throw e;
    }
    avisar(r.reserva);
    return { ok: true, ...r };
  });

  // La fecha va tal cual: si viene vacía o mal (el campo de fecha borrado en
  // la tablet), crearReserva la rechaza. Cambiarla en silencio por «hoy»
  // apartaba la cancha de hoy a quien la pidió para otro día.
  accion('/api/canchas', ({ fecha, cancha, inicio, fin, nombre, telefono, semanal, semanas, usuario, ahora }) =>
    crearReserva({ fecha, cancha, inicio, fin, nombre, telefono, semanal, semanas, usuario, ahora }));
  accion('/api/canchas/jugar-ahora', (c) => jugarAhora(c));
  accion('/api/canchas/:id/empezar', (c) => empezar(c));
  accion('/api/canchas/:id/prestar', (c) => prestar(c));
  accion('/api/canchas/:id/devolver', (c) => devolver(c));
  accion('/api/canchas/:id/alargar', (c) => alargar(c));
  accion('/api/canchas/:id/mover', (c) => mover(c));
  accion('/api/canchas/:id/reprogramar', (c) => reprogramar(c));
  accion('/api/canchas/:id/promo', (c) => ponerPromo(c));
  accion('/api/canchas/:id/terminar', (c) => terminar(c));
  accion('/api/canchas/:id/no-llego', (c) => noLlego(c));
  accion('/api/canchas/:id/cancelar', (c) => cancelar(c));

  app.get('/api/canchas/:id', async (peticion) => {
    const usuario = exigir(peticion, 'canchas.ver');
    return { ok: true, reserva: ve(usuario)(buscarReserva(Number(peticion.params.id))) };
  });
}

/**
 * Cada 30 segundos: el precio de las canchas en juego al día, y los avisos
 * de «cumplió la hora». Lo hace la laptop, no la tablet: si una tablet se
 * apaga o se va el WiFi, el reloj sigue contando bien.
 */
export function arrancarRelojDeCanchas({ cadaMs = 30_000 } = {}) {
  const t = setInterval(() => {
    try {
      const { cambiaron, avisos } = revisarRelojes();
      for (const cuentaId of cambiaron) avisarATodos('cuenta.cambio', { cuentaId });
      if (cambiaron.length) avisarATodos('canchas.cambio', {});
      for (const a of avisos) avisarATodos('canchas.aviso', a);
    } catch (e) {
      console.error('✗ Reloj de canchas:', e.message);
    }
  }, cadaMs);
  t.unref?.();
  return t;
}
