/**
 * SERVIDOR · RUTAS DE LOS TORNEOS
 * ─────────────────────────────────────────────────────────────────────────────
 * Ver el torneo: todos los que ven canchas (el mesero también, para contestar
 * «¿contra quién me toca?»). Armarlo, inscribir, cobrar y premios: caja.
 *
 * El costo-beneficio va dentro del torneo y lo ve quien ve canchas. Si algún
 * día se quiere esconder al mesero, es aquí donde se recorta.
 */

import {
  listarTorneos, buscarTorneo, crearTorneo, guardarTorneo, sugerirPremios, cancelarTorneo,
  agregarParejas, editarPareja, bajaPareja, retirarPareja, posponerJornada, altaTardia, armarGrupos, abrirCuentaPareja,
  generarRol, empezarTorneo, cambiarTurno, marcadorTorneo, moverPartido, rehacerRol, desempatar,
  armarCopas, deshacerCopas, empezarCopas, cerrarTorneo, tableroTorneo,
} from '../../datos/repos/torneos.js';
import { exigir } from '../auth.js';
import { conFolio } from '../idempotencia.js';
import { avisarATodos } from '../tiempo-real.js';

export function registrarRutasTorneos(app) {

  // La tele de los jugadores: sin PIN, igual que /api/tablero de las retas.
  // Sólo nombres, marcadores, horas y tablas; nada de dinero.
  app.get('/api/tablero/torneo', async () => ({ ok: true, ...tableroTorneo() }));
  app.get('/api/tablero/torneo/:id', async (peticion) => ({ ok: true, ...tableroTorneo(Number(peticion.params.id)) }));

  app.get('/api/torneos', async (peticion) => {
    exigir(peticion, 'canchas.ver');
    return { ok: true, torneos: listarTorneos() };
  });

  app.get('/api/torneos/:id', async (peticion) => {
    exigir(peticion, 'canchas.ver');
    const torneo = buscarTorneo(Number(peticion.params.id));
    if (!torneo) { const e = new Error('Ese torneo ya no existe.'); e.statusCode = 404; throw e; }
    return { ok: true, torneo };
  });

  const accion = (ruta, hacer) => app.post(ruta, async (peticion) => {
    const usuario = exigir(peticion, 'canchas.operar');
    const id = peticion.params.id ? Number(peticion.params.id) : null;
    // La hora la pone SIEMPRE la laptop: los repos aceptan `ahora` para las
    // pruebas, y una tablet con el reloj mal (o que lo mandara) apuntaba la
    // hora real de «Siguiente turno» o de «Empezar» que ella quisiera.
    const { ahora: _ignorada, ...cuerpo } = peticion.body ?? {};
    let r;
    try {
      r = conFolio(peticion, ruta, () => {
        const hecho = hacer({ ...cuerpo, id, usuario });
        return hecho.torneo ? hecho : { torneo: hecho };
      });
    } catch (e) {
      // Los avisos del repositorio («ya no hay cupo») son para la persona, no fallas.
      if (!e.statusCode) e.statusCode = 400;
      throw e;
    }
    avisarATodos('torneos.cambio', { torneoId: r.torneo?.id ?? id });
    // Generar el rol aparta canchas: la agenda de las otras pantallas se entera.
    avisarATodos('canchas.cambio', {});
    avisarATodos('cuentas.cambio', {});
    return { ok: true, ...r };
  });

  accion('/api/torneos', (c) => crearTorneo(c));
  accion('/api/torneos/:id/ajustes', (c) => guardarTorneo(c));
  accion('/api/torneos/:id/premios-sugeridos', (c) => sugerirPremios(c));
  accion('/api/torneos/:id/cancelar', (c) => cancelarTorneo(c));
  accion('/api/torneos/:id/parejas', (c) => agregarParejas(c));
  accion('/api/torneos/:id/pareja', (c) => editarPareja(c));
  accion('/api/torneos/:id/baja', (c) => bajaPareja(c));
  accion('/api/torneos/:id/alta', (c) => altaTardia(c));
  accion('/api/torneos/:id/retirar', (c) => retirarPareja(c));
  accion('/api/torneos/:id/posponer', (c) => posponerJornada(c));
  accion('/api/torneos/:id/grupos', (c) => armarGrupos(c));
  accion('/api/torneos/:id/cuenta', (c) => abrirCuentaPareja(c));
  accion('/api/torneos/:id/rol', (c) => generarRol(c));
  accion('/api/torneos/:id/empezar', (c) => empezarTorneo(c));
  accion('/api/torneos/:id/turno', (c) => cambiarTurno(c));
  accion('/api/torneos/:id/marcador', (c) => marcadorTorneo(c));
  accion('/api/torneos/:id/mover', (c) => moverPartido(c));
  accion('/api/torneos/:id/rehacer', (c) => rehacerRol(c));
  accion('/api/torneos/:id/desempate', (c) => desempatar(c));
  accion('/api/torneos/:id/copas', (c) => armarCopas(c));
  accion('/api/torneos/:id/deshacer-copas', (c) => deshacerCopas(c));
  accion('/api/torneos/:id/empezar-copas', (c) => empezarCopas(c));
  accion('/api/torneos/:id/cerrar', (c) => cerrarTorneo(c));
}
