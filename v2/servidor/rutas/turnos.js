/**
 * SERVIDOR · RUTAS DE TURNO Y CORTE
 * ─────────────────────────────────────────────────────────────────────────────
 * Abrir la caja, ver cómo va la noche, y cerrarla contando el dinero.
 *
 * El corte se puede consultar en cualquier momento con el turno abierto: sirve
 * para ver cómo va sin tener que cerrar nada. Cerrar es lo irreversible, y por
 * eso pide contar el efectivo y no deja hacerlo con mesas abiertas.
 */

import {
  turnoAbierto, buscarTurno, ultimosTurnos, abrirTurno, cerrarTurno,
  corteDeTurno, ticketsSinTurno,
} from '../../datos/repos/turnos.js';
import { resumenDelDia } from '../../datos/repos/cobro.js';
import { loVendido } from '../../datos/repos/vendido.js';
import { respaldarAhora, resumenRespaldos } from '../../datos/respaldo.js';
import { leerAjuste } from '../../datos/repos/ajustes.js';
import { imprimirCorte, imprimirVendido } from '../../impresion/index.js';
import { exigir } from '../auth.js';
import { conFolio } from '../idempotencia.js';
import { avisarATodos } from '../tiempo-real.js';

function alto(mensaje, codigo = 400) {
  const e = new Error(mensaje);
  e.statusCode = codigo;
  return e;
}

/**
 * De qué noche se pide lo vendido: `turno=12`, `fecha=2026-11-29` o nada (la
 * de ahora). Lo demás lo valida el repo, con un aviso que se entiende.
 */
function periodoPedido(datos = {}) {
  const turno = datos.turno ?? null;
  return {
    turnoId: turno === null || turno === '' ? null : Number(turno),
    fecha: datos.fecha ? String(datos.fecha) : null,
  };
}

export function registrarRutasTurnos(app) {

  /** ¿Hay caja abierta? Lo consulta la pantalla al entrar. */
  app.get('/api/turno', async (peticion) => {
    exigir(peticion, 'cuenta.ver');
    const turno = turnoAbierto();
    return {
      ok: true,
      turno,
      fondoSugerido: Number(leerAjuste('turno.fondo_sugerido', '0')),
      sinTurno: turno ? 0 : ticketsSinTurno().length,
    };
  });

  /** Abrir la caja. */
  app.post('/api/turno', async (peticion) => {
    const usuario = exigir(peticion, 'turno.cerrar');
    const { fondo = null } = peticion.body ?? {};

    const turno = conFolio(peticion, '/api/turno', () =>
      abrirTurno({ fondo: fondo === null ? null : Math.trunc(fondo), usuario }));

    avisarATodos('turno.cambio', { turnoId: turno.id, abierto: true });
    return { ok: true, turno };
  });

  /** Cómo va el turno. Se puede pedir cuantas veces se quiera. */
  app.get('/api/corte', async (peticion) => {
    exigir(peticion, 'corte.ver');

    const id = peticion.query.turno ? Number(peticion.query.turno) : turnoAbierto()?.id;
    if (!id) throw alto('No hay ningún turno abierto.', 404);

    return { ok: true, corte: corteDeTurno(id) };
  });

  /**
   * Todo lo vendido en un día, con sus totales.
   *
   * Aparte del corte por turno porque las ventas importadas de la v1 no
   * pertenecen a ningún turno: sin esto quedarían guardadas y correctas,
   * pero invisibles. Es también la pantalla con la que se comprueba una
   * migración contra el corte que imprimió la v1 ese mismo día.
   */
  app.get('/api/ventas', async (peticion) => {
    exigir(peticion, 'corte.ver');

    const fecha = String(peticion.query.fecha ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
      throw alto('Elige un día para ver sus ventas.', 400);
    }
    return { ok: true, dia: resumenDelDia(fecha) };
  });

  /**
   * LO VENDIDO, producto por producto: cobrado, en mesas abiertas y de
   * cortesía. Sin nada, la noche de ahora (el turno abierto); con `turno` o
   * `fecha`, otra. La pantalla sólo pinta lo que sale de aquí.
   */
  app.get('/api/vendido', async (peticion) => {
    exigir(peticion, 'corte.ver');
    return { ok: true, vendido: loVendido(periodoPedido(peticion.query)) };
  });

  /** La misma lista, en la térmica. */
  app.post('/api/vendido/imprimir', async (peticion) => {
    exigir(peticion, 'corte.ver');
    const vendido = loVendido(periodoPedido(peticion.body ?? {}));

    // El mismo toque repetido (el WiFi parpadeó y la tablet reintentó) no
    // saca otra tira de papel: el folio ya dice que se imprimió.
    const r = conFolio(peticion, '/api/vendido/imprimir', () => ({ mandado: true }));
    const impresion = r.repetida ? null : imprimirVendido({ vendido });
    return { ok: true, impresion };
  });

  /** Los turnos anteriores, para volver a ver un corte pasado. */
  app.get('/api/turnos', async (peticion) => {
    exigir(peticion, 'corte.ver');
    return { ok: true, turnos: ultimosTurnos(30) };
  });

  /**
   * Cerrar la caja.
   * Al cerrar se hacen tres cosas juntas: se guarda el corte, se respalda la
   * base y sale el papel. Es el momento del día en que más importa que quede
   * todo asentado.
   */
  app.post('/api/turno/cerrar', async (peticion) => {
    const usuario = exigir(peticion, 'turno.cerrar');
    const { efectivoContado, notas = null } = peticion.body ?? {};

    const turno = turnoAbierto();
    if (!turno) throw alto('No hay ningún turno abierto.', 404);

    if (efectivoContado === undefined || efectivoContado === null) {
      throw alto('Cuenta el efectivo del cajón antes de cerrar.');
    }

    const corte = conFolio(peticion, '/api/turno/cerrar', () =>
      cerrarTurno({
        turnoId: turno.id,
        efectivoContado: Math.trunc(efectivoContado),
        notas,
        usuario,
      }));

    // Si el cierre llegó repetido, el turno ya estaba cerrado y su corte ya
    // salió y se respaldó: no se repite ni el papel ni el respaldo.
    if (corte.repetida) {
      return { ok: true, corte, impresion: null, respaldo: null };
    }
    const impresion = imprimirCorte({ corte });

    // El respaldo va después y sin esperarlo: si el disco está lento, que no
    // se quede nadie mirando la pantalla con el corte ya hecho.
    let respaldo = null;
    try {
      respaldo = await respaldarAhora('cierre-de-turno');
    } catch (e) {
      respaldo = { error: e.message };
    }

    avisarATodos('turno.cambio', { turnoId: turno.id, abierto: false });

    return { ok: true, corte, impresion, respaldo };
  });

  /** Volver a imprimir un corte. */
  app.post('/api/turno/:id/imprimir', async (peticion) => {
    exigir(peticion, 'corte.ver');
    const id = Number(peticion.params.id);

    if (!buscarTurno(id)) throw alto('Ese turno no existe.', 404);

    const impresion = imprimirCorte({ corte: corteDeTurno(id) });
    return { ok: true, impresion };
  });

  /* ── Respaldos ───────────────────────────────────────────────────────── */

  app.get('/api/respaldos', async (peticion) => {
    exigir(peticion, 'corte.ver');
    return { ok: true, ...resumenRespaldos() };
  });

  /** Respaldar ahora mismo, a mano. */
  app.post('/api/respaldos', async (peticion) => {
    exigir(peticion, 'ajustes.cambiar');
    try {
      return { ok: true, respaldo: await respaldarAhora('manual') };
    } catch (e) {
      throw alto(`No se pudo respaldar: ${e.message}`, 500);
    }
  });
}
