/**
 * SERVIDOR · RUTAS DE LAS RETAS
 * ─────────────────────────────────────────────────────────────────────────────
 * Ver la reta: todos (el mesero también, para contestar «¿cuándo me toca?»).
 * Armarla, pegar la lista, marcar llegadas, rondas y marcadores: caja.
 *
 * Y una ruta SIN PIN: `/api/tablero`, para la tele de los jugadores. Sólo
 * enseña lo que de todos modos se ve desde la cancha —nombres, marcadores,
 * tiempos—, nada de dinero, cuentas ni teléfonos. Igual que `/api/red`, que
 * tampoco pide PIN.
 */

import {
  listarRetas, buscarReta, crearReta, cancelarReta, guardarLista, agregarJugador, darDeBaja,
  llego, seFue, moverVivo, ajustarReta, anotarPartido, quitarPartido, armarRondas, empezarReta, cambiarRonda, marcador, cerrarReta, tablero,
} from '../../datos/repos/retas.js';
import { exigir } from '../auth.js';
import { conFolio } from '../idempotencia.js';
import { avisarATodos } from '../tiempo-real.js';

export function registrarRutasRetas(app) {

  // ?reta=N: la tele de esa reta en particular (el botón «📺 Tele» de la reta).
  app.get('/api/tablero', async (peticion) => ({ ok: true, ...tablero(Date.now(), Number(peticion.query?.reta) || null) }));

  app.get('/api/retas', async (peticion) => {
    exigir(peticion, 'canchas.ver');
    return { ok: true, retas: listarRetas() };
  });

  app.get('/api/retas/:id', async (peticion) => {
    exigir(peticion, 'canchas.ver');
    const reta = buscarReta(Number(peticion.params.id));
    if (!reta) { const e = new Error('Esa reta ya no existe.'); e.statusCode = 404; throw e; }
    return { ok: true, reta };
  });

  const accion = (ruta, hacer) => app.post(ruta, async (peticion) => {
    const usuario = exigir(peticion, 'canchas.operar');
    const id = peticion.params.id ? Number(peticion.params.id) : null;
    // La hora la pone SIEMPRE la laptop. Los repos aceptan `ahora` para las
    // pruebas; si una tablet con el reloj mal (o una pantalla vieja) lo
    // mandaba en el cuerpo, la llegada, el inicio de la reta y el tablero
    // quedaban con SU hora. Igual que en las rutas de canchas.
    const { ahora: _ahora, ...cuerpo } = peticion.body ?? {};
    let r;
    try {
      r = conFolio(peticion, ruta, () => {
        const hecho = hacer({ ...cuerpo, id, usuario });
        return hecho.reta ? hecho : { reta: hecho };
      });
    } catch (e) {
      if (!e.statusCode) e.statusCode = 400;
      throw e;
    }
    avisarATodos('retas.cambio', { retaId: r.reta?.id ?? id });
    avisarATodos('canchas.cambio', {});
    avisarATodos('cuentas.cambio', {});
    return { ok: true, ...r };
  });

  accion('/api/retas', (c) => crearReta(c));
  accion('/api/retas/:id/cancelar', (c) => cancelarReta(c));
  accion('/api/retas/:id/lista', (c) => guardarLista(c));
  accion('/api/retas/:id/agregar', (c) => agregarJugador(c));
  accion('/api/retas/:id/baja', (c) => darDeBaja(c));
  accion('/api/retas/:id/llego', (c) => llego(c));
  accion('/api/retas/:id/se-fue', (c) => seFue(c));
  accion('/api/retas/:id/rondas', (c) => armarRondas(c));
  accion('/api/retas/:id/empezar', (c) => empezarReta(c));
  accion('/api/retas/:id/ronda', (c) => cambiarRonda(c));
  accion('/api/retas/:id/marcador', (c) => marcador(c));
  accion('/api/retas/:id/vivo', (c) => moverVivo(c));
  accion('/api/retas/:id/ajustes', (c) => ajustarReta(c));
  accion('/api/retas/:id/partido', (c) => anotarPartido(c));
  accion('/api/retas/:id/quitar-partido', (c) => quitarPartido(c));
  accion('/api/retas/:id/cerrar', (c) => cerrarReta(c));
}
