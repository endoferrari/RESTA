/**
 * SERVIDOR · RUTAS DE CLIENTES
 * ─────────────────────────────────────────────────────────────────────────────
 * Buscar (al abrir una mesa): todos los que abren cuentas; el mesero ve sólo
 * los últimos 4 dígitos del teléfono.
 * La lista, su consumo, corregir y avisar: caja.
 */

import {
  buscarClientes, listarClientes, fichaCliente, guardarCliente, crearCliente, unirClientes,
  eventosProximos, registrarAviso,
} from '../../datos/repos/clientes.js';
import { exigir } from '../auth.js';
import { puede } from '../../nucleo/permisos.js';
import { conFolio } from '../idempotencia.js';
import { avisarATodos } from '../tiempo-real.js';

export function registrarRutasClientes(app) {
  app.get('/api/clientes/buscar', async (peticion) => {
    const usuario = exigir(peticion, 'clientes.buscar');
    return { ok: true, clientes: buscarClientes(String(peticion.query?.q ?? ''), { verTelefono: puede(usuario.rol, 'clientes.ver') }) };
  });

  app.get('/api/clientes', async (peticion) => {
    exigir(peticion, 'clientes.ver');
    return { ok: true, clientes: listarClientes({ incluirArchivados: peticion.query?.archivados === '1' }), eventos: eventosProximos() };
  });

  app.get('/api/clientes/:id', async (peticion) => {
    exigir(peticion, 'clientes.ver');
    const cliente = fichaCliente(Number(peticion.params.id));
    if (!cliente) { const e = new Error('Ese cliente ya no existe.'); e.statusCode = 404; throw e; }
    return { ok: true, cliente };
  });

  const accion = (ruta, permiso, hacer) => app.post(ruta, async (peticion) => {
    const usuario = exigir(peticion, permiso);
    let r;
    try {
      r = conFolio(peticion, ruta, () => hacer({ ...(peticion.body ?? {}), id: peticion.params.id ? Number(peticion.params.id) : null, usuario }));
    } catch (e) {
      if (!e.statusCode) e.statusCode = 400;
      throw e;
    }
    avisarATodos('clientes.cambio', {});
    return { ok: true, ...r };
  });

  accion('/api/clientes', 'clientes.ver', (c) => ({ cliente: crearCliente(c) }));
  accion('/api/clientes/aviso', 'clientes.avisar', (c) => registrarAviso(c));
  accion('/api/clientes/:id', 'clientes.ver', (c) => ({ cliente: guardarCliente(c) }));
  accion('/api/clientes/:id/unir', 'clientes.ver', (c) => ({ cliente: unirClientes(c) }));
}
