/**
 * DATOS · CLIENTES
 * ─────────────────────────────────────────────────────────────────────────────
 * La lista se llena SOLA: cada vez que alguien aparece —en el chat de una
 * reta, en la lista de un torneo o liga, en una reserva, al abrir su cuenta
 * con su nombre— se busca por teléfono, luego por nombre, y si no está se da
 * de alta. Lo que se sabe de cada quien (visitas, gasto, lo que pide, sus
 * eventos, su ranking) se CALCULA de sus cuentas cobradas, no se captura.
 *
 * Un fallo aquí nunca debe tumbar una reta ni un cobro: por eso registrar
 * no lanza errores hacia afuera (`registrarSinFallar`).
 */

import { base, enTransaccion } from '../conexion.js';
import { anotarEvento } from './eventos.js';
import { ranking } from './ranking.js';
import { plano } from '../../nucleo/retas.js';
import {
  normalizarTelefono, esTelefono, separarNombre, claveCliente, nombreCompleto, telefonoBonito, esNombreDeMesa,
} from '../../nucleo/clientes.js';

function alto(mensaje) {
  const e = new Error(mensaje);
  e.statusCode = 400;
  return e;
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const fila = (id) => base().prepare('SELECT * FROM clientes WHERE id = ?').get(id);

/* ── Dar de alta solo ──────────────────────────────────────────────────── */

/**
 * Encuentra o crea al cliente. `nombre` puede venir como «Carlos (el alto)»
 * o, si llegó del chat sin estar guardado en el teléfono, como un número.
 * Devuelve su id.
 */
export function registrar({ nombre, telefono = null, origen = 'a mano' }) {
  let texto = String(nombre ?? '').trim().replace(/\s+/g, ' ');
  let tel = normalizarTelefono(telefono);
  if (esTelefono(texto)) { tel ??= normalizarTelefono(texto); texto = ''; }
  if (!texto && !tel) return null;
  const { nombre: n, distintivo } = separarNombre(texto);
  const clave = texto ? claveCliente(n, distintivo) : `tel ${tel}`;

  const porTel = tel ? seguirUnion(base().prepare('SELECT * FROM clientes WHERE telefono = ?').get(tel)) : null;
  if (porTel) {
    // Llegó primero sólo con su número: ahora que se sabe su nombre, se le pone.
    if (texto && porTel.clave.startsWith('tel ')
        && !base().prepare('SELECT 1 FROM clientes WHERE clave = ?').get(clave)) {
      base().prepare("UPDATE clientes SET nombre = ?, distintivo = ?, clave = ?, cambiado = datetime('now','localtime') WHERE id = ?")
        .run(n.slice(0, 40), distintivo?.slice(0, 30) ?? null, clave, porTel.id);
    }
    return porTel.id;
  }
  const porNombre = seguirUnion(base().prepare('SELECT * FROM clientes WHERE clave = ?').get(clave));
  if (porNombre) {
    // Mismo nombre pero OTRO teléfono: es otra persona. Antes los dos «Carlos»
    // quedaban en una sola ficha, con las visitas y el gasto de los dos, y el
    // aviso de WhatsApp le llegaba al Carlos equivocado. Al nuevo se le
    // distingue por los últimos 4 de su número, que caja puede cambiar luego.
    if (tel && porNombre.telefono && porNombre.telefono !== tel) {
      const d = distintivo ?? `…${tel.slice(-4)}`;
      const clave2 = claveCliente(n, d);
      const ya = seguirUnion(base().prepare('SELECT * FROM clientes WHERE clave = ?').get(clave2));
      if (ya) return ya.id;
      const nuevo = base().prepare('INSERT INTO clientes (nombre, distintivo, clave, telefono, origen) VALUES (?, ?, ?, ?, ?)')
        .run(n.slice(0, 40), d.slice(0, 30), clave2, tel, origen);
      return Number(nuevo.lastInsertRowid);
    }
    if (tel && !porNombre.telefono) {
      base().prepare("UPDATE clientes SET telefono = ?, cambiado = datetime('now','localtime') WHERE id = ?").run(tel, porNombre.id);
    }
    return porNombre.id;
  }
  const r = base().prepare('INSERT INTO clientes (nombre, distintivo, clave, telefono, origen) VALUES (?, ?, ?, ?, ?)')
    .run((texto ? n : telefonoBonito(tel)).slice(0, 40), distintivo?.slice(0, 30) ?? null, clave, tel, origen);
  return Number(r.lastInsertRowid);
}

/** Si este cliente se unió con otro, el bueno es el otro (se sigue la flecha). */
function seguirUnion(c) {
  for (let i = 0; c?.unido_a && i < 10; i++) c = fila(c.unido_a) ?? c;
  return c;
}

/** Igual, pero si algo sale mal no detiene lo que se estaba haciendo (una reta, un cobro). */
export function registrarSinFallar(datos) {
  try { return registrar(datos); } catch { return null; }
}

export function vincularCuenta(clienteId, cuentaId) {
  if (!clienteId || !cuentaId) return;
  base().prepare('INSERT OR IGNORE INTO clientes_cuentas (cliente_id, cuenta_id) VALUES (?, ?)').run(clienteId, cuentaId);
}

export function anotarEventoCliente(clienteId, tipo, referencia, fecha) {
  if (!clienteId) return;
  base().prepare('INSERT OR IGNORE INTO clientes_eventos (cliente_id, tipo, referencia, fecha) VALUES (?, ?, ?, ?)')
    .run(clienteId, tipo, referencia, fecha);
}

/**
 * Al abrir una cuenta desde Mesas: si se escogió de la lista, se liga a ése;
 * si se escribió un nombre (no «Mesa 4»), se busca o se da de alta.
 */
export function clienteDeCuentaNueva({ cuentaId, nombre, clienteId = null }) {
  try {
    const id = clienteId && fila(clienteId) ? clienteId
      : esNombreDeMesa(nombre) || /^\d+$/.test(String(nombre ?? '').trim()) ? null : registrar({ nombre, origen: 'mesa' });
    vincularCuenta(id, cuentaId);
    return id;
  } catch { return null; }
}

/* ── Buscar (al abrir una mesa) ────────────────────────────────────────── */

/**
 * Lo que sale en la lista desplegable de Mesas, letra por letra o por
 * teléfono. El mesero ve sólo los últimos 4 dígitos del teléfono.
 */
export function buscarClientes(q, { verTelefono = false, limite = 8 } = {}) {
  // «%» y «_» son comodines del buscador: se quitan para que no salgan todos.
  const texto = plano(q).replace(/[%_]/g, '');
  let digitos = String(q ?? '').replace(/\D/g, '');
  // «+52 55…» o «521…»: se buscan sus 10 dígitos, que es como se guardan.
  if (/^\s*\+/.test(String(q ?? '')) || digitos.length > 10) digitos = digitos.replace(/^52(1(?=\d{3}))?/, '');
  if (!texto && digitos.length < 3) return [];
  const filas = base().prepare(`
    SELECT c.*,
           (SELECT MAX(cu.fecha) FROM clientes_cuentas cc JOIN cuentas cu ON cu.id = cc.cuenta_id WHERE cc.cliente_id = c.id) AS ultima,
           (SELECT COUNT(DISTINCT cu.fecha) FROM clientes_cuentas cc JOIN cuentas cu ON cu.id = cc.cuenta_id
             WHERE cc.cliente_id = c.id AND cu.estado = 'cobrada') AS visitas
      FROM clientes c
     WHERE c.archivado = 0
       AND ((? <> '' AND c.clave LIKE ?) OR (? <> '' AND c.telefono LIKE ?))
     ORDER BY CASE WHEN c.clave LIKE ? THEN 0 ELSE 1 END, visitas DESC, c.nombre
     LIMIT ?
  `).all(texto, `%${texto}%`, digitos.length >= 3 ? digitos : '', `%${digitos}%`, `${texto}%`, limite);
  return filas.map((c) => ({
    // Quien llegó sólo con su número tiene el número POR NOMBRE, y ese nombre
    // es el que se vuelve el de la cuenta al escogerlo: si la caja lo abría
    // así, la mesa «33 1111 2222» le enseñaba el número entero a todos los
    // meseros en Mesas. Como nombre va sólo con sus últimos 4, también para
    // la caja; el número completo la caja lo sigue viendo en `telefono`.
    id: c.id, nombre: c.clave.startsWith('tel ') && c.telefono ? `…${c.telefono.slice(-4)}` : nombreCompleto(c),
    visitas: c.visitas ?? 0, ultima: c.ultima,
    telefono: c.telefono ? (verTelefono ? telefonoBonito(c.telefono) : `…${c.telefono.slice(-4)}`) : null,
  }));
}

/* ── La lista con sus números ──────────────────────────────────────────── */

const hoy = () => new Date().toLocaleDateString('sv-SE');
const haceDias = (n) => new Date(Date.now() - n * 86400000).toLocaleDateString('sv-SE');

/** Visitas y gasto de cada cliente, de una sola pasada. */
function numeros() {
  const hace90 = haceDias(90);
  const m = new Map();
  for (const r of base().prepare(`
    WITH cc AS (
      SELECT cc.cliente_id, cu.id AS cuenta_id, cu.fecha,
             (SELECT COUNT(*) FROM clientes_cuentas x WHERE x.cuenta_id = cu.id) AS n
        FROM clientes_cuentas cc JOIN cuentas cu ON cu.id = cc.cuenta_id
       WHERE cu.estado = 'cobrada')
    SELECT cc.cliente_id,
           COUNT(DISTINCT cc.fecha) AS visitas,
           COUNT(DISTINCT CASE WHEN cc.fecha >= ? THEN cc.fecha END) AS visitas90,
           -- La cuenta de una pareja se reparte entre los dos (estimado).
           COALESCE(SUM(CAST(t.subtotal / cc.n AS INTEGER)), 0) AS gasto,
           COALESCE(SUM(CAST(t.propina / cc.n AS INTEGER)), 0) AS propina,
           MIN(cc.fecha) AS primera, MAX(cc.fecha) AS ultima
      FROM cc LEFT JOIN tickets t ON t.cuenta_id = cc.cuenta_id AND t.anulado = 0
     GROUP BY cc.cliente_id`).all(hace90)) m.set(r.cliente_id, r);
  const ev = new Map();
  for (const r of base().prepare('SELECT cliente_id, tipo, COUNT(*) AS n FROM clientes_eventos GROUP BY cliente_id, tipo').all()) {
    const x = ev.get(r.cliente_id) ?? { reta: 0, torneo: 0, liga: 0, cancha: 0 };
    x[r.tipo] = r.n;
    ev.set(r.cliente_id, x);
  }
  return { m, ev };
}

function rankingPorClave() {
  try { return new Map(ranking().map((j) => [j.clave, j])); } catch { return new Map(); }
}

function resumen(c, n, ev, rk) {
  const v = n.m.get(c.id) ?? { visitas: 0, visitas90: 0, gasto: 0, propina: 0, primera: null, ultima: null };
  const e = n.ev.get(c.id) ?? { reta: 0, torneo: 0, liga: 0, cancha: 0 };
  // «Carlos (el alto)» NO es «Carlos»: se busca por el nombre completo y sólo
  // si no tiene distintivo, por el nombre solo.
  const jugador = rk.get(plano(nombreCompleto(c))) ?? rk.get(c.clave) ?? (c.distintivo ? null : rk.get(plano(c.nombre))) ?? null;
  const dias = v.ultima ? Math.round((Date.parse(hoy()) - Date.parse(v.ultima)) / 86400000) : null;
  const juega = e.reta + e.torneo + e.liga + e.cancha > 0 || Boolean(jugador?.partidos);
  return {
    id: c.id, nombre: nombreCompleto(c), nombreSolo: c.nombre, distintivo: c.distintivo,
    telefono: c.telefono, telefonoBonito: telefonoBonito(c.telefono),
    aceptaAvisos: c.acepta_avisos === 1, archivado: c.archivado === 1, origen: c.origen, creado: c.creado,
    notas: c.notas, cumple: c.cumple,
    visitas: v.visitas, visitas90: v.visitas90, gasto: v.gasto, propina: v.propina,
    promedio: v.visitas ? Math.round(v.gasto / v.visitas) : 0,
    primera: v.primera, ultima: v.ultima, diasSinVenir: dias,
    eventos: e, juega,
    ranking: jugador ? { lugar: jugador.lugar, puntos: jugador.puntos, estrellas: jugador.estrellas, partidos: jugador.partidos } : null,
    etiquetas: [
      v.visitas90 >= 4 && 'frecuente',
      v.visitas >= 2 && dias != null && dias > 30 && 'no ha vuelto',
      v.primera && v.primera >= haceDias(30) && 'nuevo',
      juega && 'juega pickleball',
    ].filter(Boolean),
  };
}

/** Todos, con sus números. `incluirArchivados` para la pestaña de archivados. */
export function listarClientes({ incluirArchivados = false } = {}) {
  const n = numeros();
  const rk = rankingPorClave();
  const lista = base().prepare(`SELECT * FROM clientes ${incluirArchivados ? '' : 'WHERE archivado = 0'} ORDER BY nombre`).all()
    .map((c) => resumen(c, n, null, rk));
  // Los que más gastan: el 10 % de arriba (al menos 1 si alguien ya gastó).
  const conGasto = lista.filter((c) => c.gasto > 0).sort((a, b) => b.gasto - a.gasto);
  const corte = conGasto[Math.max(0, Math.ceil(conGasto.length * 0.1) - 1)]?.gasto ?? Infinity;
  for (const c of lista) if (c.gasto > 0 && c.gasto >= corte) c.etiquetas.push('gasta más');
  return lista;
}

/** La ficha completa de un cliente: lo de la lista más sus gustos y su historial. */
export function fichaCliente(id) {
  const c = fila(id);
  if (!c) return null;
  const r = resumen(c, numeros(), null, rankingPorClave());
  r.favoritos = base().prepare(`
    SELECT l.nombre, l.icono, SUM(l.cant) AS cant
      FROM lineas l JOIN clientes_cuentas cc ON cc.cuenta_id = l.cuenta_id JOIN cuentas cu ON cu.id = l.cuenta_id
     WHERE cc.cliente_id = ? AND cu.estado = 'cobrada' AND l.producto_id IS NOT NULL
     GROUP BY l.producto_id ORDER BY cant DESC LIMIT 6`).all(id);
  const dia = base().prepare(`
    SELECT CAST(strftime('%w', cu.fecha) AS INTEGER) AS d, COUNT(DISTINCT cu.fecha) AS n
      FROM clientes_cuentas cc JOIN cuentas cu ON cu.id = cc.cuenta_id
     WHERE cc.cliente_id = ? AND cu.estado = 'cobrada' GROUP BY d ORDER BY n DESC LIMIT 1`).get(id);
  r.diaFavorito = dia ? DIAS[dia.d] : null;
  const hora = base().prepare(`
    SELECT CAST(strftime('%H', cu.creada) AS INTEGER) AS h, COUNT(*) AS n
      FROM clientes_cuentas cc JOIN cuentas cu ON cu.id = cc.cuenta_id
     WHERE cc.cliente_id = ? AND cu.estado = 'cobrada' GROUP BY h ORDER BY n DESC LIMIT 1`).get(id);
  r.horaFavorita = hora ? hora.h : null;
  r.visitasRecientes = base().prepare(`
    SELECT cu.id, cu.fecha, cu.nombre, t.subtotal, t.folio,
           (SELECT COUNT(*) FROM clientes_cuentas x WHERE x.cuenta_id = cu.id) AS n
      FROM clientes_cuentas cc JOIN cuentas cu ON cu.id = cc.cuenta_id
      LEFT JOIN tickets t ON t.cuenta_id = cu.id AND t.anulado = 0
     WHERE cc.cliente_id = ? AND cu.estado <> 'cancelada'
     ORDER BY cu.fecha DESC, cu.id DESC LIMIT 12`).all(id)
    .map((v) => ({ fecha: v.fecha, cuenta: v.nombre, gasto: v.subtotal == null ? null : Math.trunc(v.subtotal / v.n), compartida: v.n > 1, folio: v.folio }));
  r.historialEventos = base().prepare(`
    SELECT e.tipo, e.fecha,
           CASE e.tipo WHEN 'reta' THEN (SELECT titulo FROM retas WHERE id = e.referencia)
                       WHEN 'cancha' THEN (SELECT 'Cancha ' || cancha FROM reservas_cancha WHERE id = e.referencia)
                       ELSE (SELECT nombre FROM torneos WHERE id = e.referencia) END AS nombre
      FROM clientes_eventos e WHERE e.cliente_id = ? ORDER BY e.fecha DESC LIMIT 15`).all(id);
  return r;
}

/* ── Lo que caja corrige a mano ────────────────────────────────────────── */

export function guardarCliente({ id, nombre, distintivo, telefono, notas, cumple, aceptaAvisos, archivado, usuario }) {
  const c = fila(id);
  if (!c) throw alto('Ese cliente ya no existe.');
  const n = nombre !== undefined ? String(nombre ?? '').trim().replace(/\s+/g, ' ').slice(0, 40) : c.nombre;
  if (!n) throw alto('Escribe el nombre.');
  const d = distintivo !== undefined ? (String(distintivo ?? '').trim().slice(0, 30) || null) : c.distintivo;
  const clave = claveCliente(n, d);
  const otra = base().prepare('SELECT id FROM clientes WHERE clave = ? AND id <> ?').get(clave, id);
  if (otra) throw alto(`Ya hay otro cliente que se llama «${nombreCompleto({ nombre: n, distintivo: d })}». Agrégale algo para distinguirlo, o únelos si son la misma persona.`);
  let tel = c.telefono;
  if (telefono !== undefined) {
    tel = telefono ? normalizarTelefono(telefono) : null;
    if (telefono && !tel) throw alto('Ese teléfono no se entiende. Escribe los 10 dígitos.');
    const conEse = tel && base().prepare('SELECT nombre FROM clientes WHERE telefono = ? AND id <> ?').get(tel, id);
    if (conEse) throw alto(`Ese teléfono ya es de ${conEse.nombre}. Si son la misma persona, únelos.`);
  }
  const cu = cumple !== undefined ? (cumple ? String(cumple).slice(-5) : null) : c.cumple;
  const [mm, dd] = (cu ?? '').split('-').map(Number);
  if (cu && !(/^\d{2}-\d{2}$/.test(cu) && mm >= 1 && mm <= 12 && dd >= 1 && dd <= new Date(2024, mm, 0).getDate())) throw alto('Ese cumpleaños no existe.');
  base().prepare(`
    UPDATE clientes SET nombre = ?, distintivo = ?, clave = ?, telefono = ?, notas = ?, cumple = ?,
           acepta_avisos = ?, archivado = ?, cambiado = datetime('now','localtime') WHERE id = ?
  `).run(n, d, clave, tel, notas !== undefined ? (String(notas ?? '').slice(0, 500) || null) : c.notas, cu,
    aceptaAvisos !== undefined ? (aceptaAvisos ? 1 : 0) : c.acepta_avisos,
    archivado !== undefined ? (archivado ? 1 : 0) : c.archivado, id);
  anotarEvento({ tipo: 'cliente.guardar', referencia: `cliente:${id}`, usuario, detalle: { nombre: n } });
  return fichaCliente(id);
}

export function crearCliente({ nombre, telefono, usuario }) {
  if (!String(nombre ?? '').trim() && !telefono) throw alto('Escribe el nombre o el teléfono.');
  const tel = telefono ? normalizarTelefono(telefono) : null;
  if (telefono && !tel) throw alto('Ese teléfono no se entiende. Escribe los 10 dígitos.');
  const conEse = tel && base().prepare('SELECT nombre, distintivo FROM clientes WHERE telefono = ?').get(tel);
  if (conEse) throw alto(`Ese teléfono ya es de ${nombreCompleto(conEse)}. Búscalo en la lista.`);
  const id = registrar({ nombre, telefono: tel, origen: 'a mano' });
  anotarEvento({ tipo: 'cliente.crear', referencia: `cliente:${id}`, usuario, detalle: { nombre } });
  return fichaCliente(id);
}

/**
 * Son la misma persona («Caro» y «Carolina Ruiz»): todo lo de `id` pasa a
 * `con`, y `id` queda archivado con la nota. No se borra nada.
 */
export function unirClientes({ id, con, usuario }) {
  const a = fila(id), b = fila(con);
  if (!a || !b) throw alto('Escoge a los dos clientes.');
  if (a.id === b.id) throw alto('Es el mismo cliente.');
  if (b.archivado) throw alto(`${nombreCompleto(b)} está archivado: escoge a la persona que sigue activa.`);
  return enTransaccion(() => {
    base().prepare('INSERT OR IGNORE INTO clientes_cuentas (cliente_id, cuenta_id) SELECT ?, cuenta_id FROM clientes_cuentas WHERE cliente_id = ?').run(b.id, a.id);
    base().prepare('DELETE FROM clientes_cuentas WHERE cliente_id = ?').run(a.id);
    base().prepare('INSERT OR IGNORE INTO clientes_eventos (cliente_id, tipo, referencia, fecha) SELECT ?, tipo, referencia, fecha FROM clientes_eventos WHERE cliente_id = ?').run(b.id, a.id);
    base().prepare('DELETE FROM clientes_eventos WHERE cliente_id = ?').run(a.id);
    if (a.telefono && !b.telefono) {
      base().prepare('UPDATE clientes SET telefono = NULL WHERE id = ?').run(a.id);
      base().prepare('UPDATE clientes SET telefono = ? WHERE id = ?').run(a.telefono, b.id);
    }
    // La flecha: lo que llegue a nombre de «a» (o desde su número) cae en «b».
    base().prepare('UPDATE clientes SET unido_a = ? WHERE id = ? OR unido_a = ?').run(b.id, a.id, a.id);
    base().prepare(`UPDATE clientes SET archivado = 1, notas = TRIM(COALESCE(notas, '') || ' · Unido con ' || ?), cambiado = datetime('now','localtime') WHERE id = ?`)
      .run(nombreCompleto(b), a.id);
    anotarEvento({ tipo: 'cliente.unir', referencia: `cliente:${a.id}`, usuario, detalle: { con: b.id } });
    return fichaCliente(b.id);
  });
}

/* ── Avisos ────────────────────────────────────────────────────────────── */

/** Lo que viene, para escribir la invitación en un toque. */
export function eventosProximos() {
  const desde = hoy();
  return [
    ...base().prepare("SELECT id, titulo AS nombre, fecha, inicio FROM retas WHERE estado = 'abierta' AND fecha >= ? ORDER BY fecha").all(desde)
      .map((r) => ({ ...r, tipo: 'reta' })),
    ...base().prepare("SELECT id, nombre, fecha1 AS fecha, inicio1 AS inicio, tipo FROM torneos WHERE estado = 'inscripcion' AND fecha1 >= ? ORDER BY fecha1").all(desde),
  ];
}

/** Se apunta a quién se le avisó y qué (RESTA no manda mensajes solo: caja los manda). */
export function registrarAviso({ ids, texto, canal = 'whatsapp', usuario }) {
  if (!Array.isArray(ids) || !ids.length) throw alto('Escoge a quién avisarle.');
  if (!String(texto ?? '').trim()) throw alto('Escribe el aviso.');
  anotarEvento({ tipo: 'clientes.aviso', referencia: 'clientes', usuario,
    detalle: { canal, cuantos: ids.length, ids: ids.slice(0, 500), texto: String(texto).slice(0, 1000) } });
  return { avisados: ids.length };
}
