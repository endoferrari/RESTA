/**
 * SERVIDOR · RUTAS DEL RANKING
 * ─────────────────────────────────────────────────────────────────────────────
 * Verlo: quien ve canchas (el mesero también: «¿en qué lugar voy?»).
 * Ajustar el nivel de inicio o unir dos nombres: caja.
 */

import { ranking, fichaJugador, ajustarJugador, unirJugadores, separarJugador } from '../../datos/repos/ranking.js';
import { nivelesDelRanking } from '../../datos/repos/torneos.js';
import { exigir } from '../auth.js';
import { conFolio } from '../idempotencia.js';
import { avisarATodos } from '../tiempo-real.js';

export function registrarRutasRanking(app) {
  app.get('/api/ranking', async (peticion) => {
    exigir(peticion, 'canchas.ver');
    const desde = /^\d{4}-\d{2}-\d{2}$/.test(String(peticion.query?.desde ?? '')) ? peticion.query.desde : undefined;
    // El historial completo de cada quien pesa mucho: en la lista va sin él.
    return { ok: true, jugadores: ranking({ desde }).map(({ historial, ...j }) => ({ ...j, ultimos: historial.slice(0, 5) })) };
  });

  app.get('/api/ranking/:clave', async (peticion) => {
    exigir(peticion, 'canchas.ver');
    const desde = /^\d{4}-\d{2}-\d{2}$/.test(String(peticion.query?.desde ?? '')) ? peticion.query.desde : undefined;
    const jugador = fichaJugador(String(peticion.params.clave), { desde });
    if (!jugador) { const e = new Error('Ese jugador no aparece en el ranking.'); e.statusCode = 404; throw e; }
    return { ok: true, jugador };
  });

  const accion = (ruta, hacer, aviso = 'ranking.cambio') => app.post(ruta, async (peticion) => {
    const usuario = exigir(peticion, 'canchas.operar');
    // Igual que en torneos: la hora no la decide la tablet.
    const { ahora: _ignorada, ...cuerpo } = peticion.body ?? {};
    let r;
    try {
      r = conFolio(peticion, ruta, () => hacer({ ...cuerpo, id: peticion.params.id ? Number(peticion.params.id) : null, usuario }));
    } catch (e) {
      if (!e.statusCode) e.statusCode = 400;
      throw e;
    }
    avisarATodos(aviso, {});
    return { ok: true, ...r };
  });

  accion('/api/ranking/ajustar', (c) => ({ jugador: ajustarJugador(c) }));
  accion('/api/ranking/unir', (c) => ({ jugador: unirJugadores(c) }));
  accion('/api/ranking/separar', (c) => ({ jugador: separarJugador(c) }));
  accion('/api/torneos/:id/niveles', (c) => nivelesDelRanking(c), 'torneos.cambio');
}
