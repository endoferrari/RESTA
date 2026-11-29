/**
 * DATOS · TORNEOS Y LIGAS
 * ─────────────────────────────────────────────────────────────────────────────
 * Parte 1: armar el torneo, inscribir y cobrar parejas, premios y
 * costo-beneficio. Lo que se calcula —cómo se arma según cuántas parejas
 * hay, los grupos, las cuentas— vive en `nucleo/torneos.js`; aquí sólo se
 * guarda y se lee.
 *
 * El momento se inyecta (`ahora`) igual que en canchas y retas.
 */

import { base, enTransaccion } from '../conexion.js';
import { anotarEvento } from './eventos.js';
import { abrirCuenta, quitarLinea, tocar } from './cuentas.js';
import { leerConfig } from './canchas.js';
import { plano } from '../../nucleo/retas.js';
import { cobroDeCancha, diaDeLaSemana, textoHora, DIAS } from '../../nucleo/canchas.js';
import {
  opcionesEstructura, asignarGrupos, leerParejas, cuentasDelTorneo, premiosPorPorcentaje,
} from '../../nucleo/torneos.js';

export const FAMILIA_TORNEO = 'torneos';

function alto(mensaje) {
  const e = new Error(mensaje);
  e.statusCode = 400;
  return e;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function fechaTexto(fecha) {
  if (!fecha) return '';
  const [, m, d] = fecha.split('-').map(Number);
  return `${DIAS[diaDeLaSemana(fecha)].toLowerCase()} ${d} de ${MESES[m - 1]}`;
}

/* ── Leer ──────────────────────────────────────────────────────────────── */

const fila = (id) => base().prepare('SELECT * FROM torneos WHERE id = ?').get(id);

function comoTorneo(f) {
  return {
    id: f.id, nombre: f.nombre, tipo: f.tipo, categoria: f.categoria,
    fecha1: f.fecha1, inicio1: f.inicio1, minutos1: f.minutos1,
    fecha2: f.fecha2, inicio2: f.inicio2, minutos2: f.minutos2,
    canchas: JSON.parse(f.canchas), maxParejas: f.max_parejas, grupos: f.grupos,
    cuota: f.cuota, incluye: JSON.parse(f.incluye), premios: JSON.parse(f.premios),
    otros: JSON.parse(f.otros), contarRenta: f.contar_renta === 1,
    consumoPersona: f.consumo_persona, margen: f.margen,
    estado: f.estado, motivo: f.motivo, creadaPor: f.creada_nom,
  };
}

function parejasDe(id) {
  return base().prepare(`
    SELECT p.*, l.precio AS linea_precio, l.pagado AS linea_pagada, c.estado AS cuenta_estado
      FROM torneos_parejas p
      LEFT JOIN lineas l ON l.id = p.linea_id
      LEFT JOIN cuentas c ON c.id = p.cuenta_id
     WHERE p.torneo_id = ?
     ORDER BY CASE p.estado WHEN 'inscrita' THEN 0 ELSE 1 END, p.orden, p.id
  `).all(id).map((p) => ({
    id: p.id, jugador1: p.jugador1, jugador2: p.jugador2,
    nombre: p.jugador2 ? `${p.jugador1} y ${p.jugador2}` : p.jugador1,
    nivel: p.nivel, grupo: p.grupo, estado: p.estado,
    cuentaId: p.cuenta_id, cuentaAbierta: p.cuenta_estado === 'abierta',
    precio: p.linea_precio ?? null,
    // «Pagó» = su cuenta ya se cobró, o al menos el renglón de la inscripción.
    pago: p.cuenta_estado === 'cobrada' || p.linea_pagada === 1,
  }));
}

/**
 * Cuándo se juega cada día con una estructura dada. Si las copas no tienen
 * fecha propia se juegan el mismo día, al terminar los grupos.
 */
function horario(t, est) {
  if (!est) return null;
  const d1 = { fecha: t.fecha1, inicio: t.inicio1, fin: Math.min(24 * 60, t.inicio1 + est.turnos * t.minutos1) };
  const fecha2 = t.fecha2 || t.fecha1;
  const inicio2 = t.fecha2 ? (t.inicio2 ?? t.inicio1) : d1.fin;
  const d2 = { fecha: fecha2, inicio: inicio2, fin: Math.min(24 * 60, inicio2 + est.turnosDomingo * t.minutos2) };
  return { dia1: d1, dia2: d2 };
}

/**
 * Lo que dejan de rentar las canchas del torneo, con los precios de la
 * configuración de canchas («sólo lo reservado», por hora). Es un costo
 * real: ese rato no se le puede rentar a nadie más.
 */
function rentaDe(t, est) {
  const h = horario(t, est);
  if (!h || !t.contarRenta) return 0;
  const cfg = { ...leerConfig(), modo: 'reserva', unidad: 60 };
  let total = 0;
  for (const d of [h.dia1, h.dia2]) {
    if (d.fin <= d.inicio) continue;
    const una = cobroDeCancha(cfg, { dia: diaDeLaSemana(d.fecha), inicio: d.inicio, fin: d.fin, jugados: d.fin - d.inicio }).total;
    total += una * t.canchas.length;
  }
  return total;
}

function estructuraPara(t, n) {
  if (n < 6) return { opciones: [], elegida: null };
  const opciones = opcionesEstructura(n, t.canchas.length);
  const elegida = opciones.find((o) => o.grupos === t.grupos) ?? opciones.find((o) => o.recomendada) ?? null;
  return { opciones, elegida };
}

function dinero(t, n, est) {
  return cuentasDelTorneo({
    parejas: n, cuota: t.cuota, incluye: t.incluye, premios: t.premios, otros: t.otros,
    renta: rentaDe(t, est), consumoPersona: t.consumoPersona, margen: t.margen,
  });
}

function armar(f) {
  if (!f) return null;
  const t = comoTorneo(f);
  const parejas = parejasDe(t.id);
  const inscritas = parejas.filter((p) => p.estado === 'inscrita');
  const n = inscritas.length;

  // Con las inscritas, y con el cupo lleno: así se ve «cómo va» y «cómo quedaría».
  const ahora = estructuraPara(t, n);
  const lleno = estructuraPara(t, t.maxParejas);

  const grupos = [];
  for (const p of inscritas) {
    if (!p.grupo) continue;
    let g = grupos.find((x) => x.numero === p.grupo);
    if (!g) { g = { numero: p.grupo, letra: String.fromCharCode(64 + p.grupo), parejas: [] }; grupos.push(g); }
    g.parejas.push(p);
  }
  grupos.sort((a, b) => a.numero - b.numero);

  const pagaron = inscritas.filter((p) => p.pago);
  return {
    ...t,
    fechaTexto: fechaTexto(t.fecha1),
    fecha2Texto: fechaTexto(t.fecha2),
    parejas,
    inscritas: n,
    estructura: ahora,
    estructuraLleno: lleno,
    horario: horario(t, ahora.elegida ?? lleno.elegida),
    grupos,
    sinGrupo: inscritas.filter((p) => !p.grupo).length,
    conCuenta: inscritas.filter((p) => p.cuentaId).length,
    pagaron: pagaron.length,
    cobrado: pagaron.reduce((s, p) => s + (p.precio ?? 0), 0),
    dinero: dinero(t, n, ahora.elegida),
    dineroLleno: dinero(t, t.maxParejas, lleno.elegida),
    // «¿Y si se inscriben más o menos?»: los premios no bajan aunque lleguen
    // menos, y esta tabla es la que enseña cuándo empieza a perder.
    escenarios: [...new Set([12, 16, 18, 20, 24, t.maxParejas, n].filter((k) => k >= 6 && k <= 48))]
      .sort((a, b) => a - b)
      .map((k) => ({ parejas: k, actual: k === n, cupo: k === t.maxParejas, ...dinero(t, k, estructuraPara(t, k).elegida) })),
  };
}

export function buscarTorneo(id) {
  return armar(fila(id));
}

/** Los torneos de un mes para atrás en adelante, los que van primero. */
export function listarTorneos(ahora = Date.now()) {
  const desde = new Date(ahora - 30 * 86400000).toLocaleDateString('sv-SE');
  return base().prepare(`
    SELECT * FROM torneos WHERE COALESCE(fecha2, fecha1) >= ? AND estado <> 'cancelado'
     ORDER BY CASE estado WHEN 'cerrado' THEN 1 ELSE 0 END, fecha1, inicio1
  `).all(desde).map((f) => {
    const t = comoTorneo(f);
    const c = base().prepare(`
      SELECT COUNT(*) AS n FROM torneos_parejas WHERE torneo_id = ? AND estado = 'inscrita'`).get(t.id);
    return { ...t, fechaTexto: fechaTexto(t.fecha1), fecha2Texto: fechaTexto(t.fecha2), inscritas: c.n };
  });
}

function exigirTorneo(id, estados) {
  const f = fila(id);
  if (!f) throw alto('Ese torneo ya no existe.');
  if (estados && !estados.includes(f.estado)) {
    const dice = {
      inscripcion: 'todavía está en inscripciones', grupos: 'ya empezó', copas: 'ya está en las copas',
      cerrado: 'ya terminó', cancelado: 'está cancelado',
    };
    throw alto(`Ese torneo ${dice[f.estado]}.`);
  }
  return f;
}

/* ── Validar lo que manda la pantalla ──────────────────────────────────── */

const esFecha = (x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x));
const entero = (x) => Math.trunc(Number(x));

function centavos(x, que) {
  const v = Math.trunc(Number(x));
  if (!Number.isInteger(v) || v < 0) throw alto(`${que} no es una cantidad válida.`);
  return v;
}

function limpiarIncluye(lista) {
  if (!Array.isArray(lista)) throw alto('Lo que incluye la inscripción no se entiende.');
  return lista.slice(0, 20).map((x) => ({
    nombre: String(x?.nombre ?? '').trim().slice(0, 40),
    costo: centavos(x?.costo ?? 0, 'El costo'),
    por: x?.por === 'pareja' ? 'pareja' : 'jugador',
  })).filter((x) => x.nombre);
}

function limpiarOtros(lista) {
  if (!Array.isArray(lista)) throw alto('Los otros gastos no se entienden.');
  return lista.slice(0, 20).map((x) => ({
    nombre: String(x?.nombre ?? '').trim().slice(0, 40),
    monto: centavos(x?.monto ?? 0, 'El gasto'),
  })).filter((x) => x.nombre);
}

function limpiarPremios(p) {
  const out = { oro: [], plata: [], bronce: [] };
  for (const copa of Object.keys(out)) {
    const lista = Array.isArray(p?.[copa]) ? p[copa] : [];
    out[copa] = lista.slice(0, 4).map((x, i) => ({
      lugar: String(x?.lugar ?? `${i + 1}.º`).trim().slice(0, 12) || `${i + 1}.º`,
      monto: centavos(x?.monto ?? 0, 'El premio'),
      extra: String(x?.extra ?? '').trim().slice(0, 40),       // «+ medallas», «+ trofeo»
    }));
  }
  return out;
}

function validarCalendario({ fecha1, inicio1, minutos1, fecha2, inicio2, minutos2 }) {
  if (!esFecha(fecha1)) throw alto('La fecha del torneo no es válida.');
  if (fecha2 && !esFecha(fecha2)) throw alto('La fecha de las copas no es válida.');
  if (fecha2 && fecha2 < fecha1) throw alto('Las copas no pueden ser antes que los grupos.');
  const cfg = leerConfig();
  for (const [h, que] of [[inicio1, 'de los grupos'], ...(fecha2 ? [[inicio2, 'de las copas']] : [])]) {
    if (!(h >= cfg.abre && h < cfg.cierra)) {
      throw alto(`La hora ${que} tiene que estar entre ${textoHora(cfg.abre)} y ${textoHora(cfg.cierra)}.`);
    }
  }
  for (const m of [minutos1, minutos2]) {
    if (!(m >= 10 && m <= 90)) throw alto('Cada turno dura de 10 a 90 minutos.');
  }
}

/* ── Crear y ajustar ───────────────────────────────────────────────────── */

export function crearTorneo({
  nombre, tipo = 'torneo', categoria = '', fecha1, inicio1 = 16 * 60, minutos1 = 20,
  fecha2 = null, inicio2 = 10 * 60, minutos2 = 25, canchas = [1, 2, 3], maxParejas = 20,
  cuota = 0, usuario,
}) {
  const cfg = leerConfig();
  nombre = String(nombre ?? '').trim().slice(0, 50);
  if (!nombre) throw alto('Escribe el nombre del torneo.');
  if (!['torneo', 'liga'].includes(tipo)) throw alto('Escoge si es torneo o liga.');
  inicio1 = entero(inicio1); minutos1 = entero(minutos1);
  inicio2 = fecha2 ? entero(inicio2) : null; minutos2 = entero(minutos2);
  validarCalendario({ fecha1, inicio1, minutos1, fecha2, inicio2, minutos2 });
  canchas = [...new Set((canchas ?? []).map(Number))].filter((c) => cfg.canchas[c - 1]?.activa).sort();
  if (!canchas.length) throw alto('Escoge al menos una cancha en servicio.');
  maxParejas = entero(maxParejas);
  if (!(maxParejas >= 6 && maxParejas <= 48)) throw alto('El cupo va de 6 a 48 parejas.');
  cuota = centavos(cuota, 'La cuota');

  const r = base().prepare(`
    INSERT INTO torneos (nombre, tipo, categoria, fecha1, inicio1, minutos1, fecha2, inicio2, minutos2,
                         canchas, max_parejas, cuota, creada_por, creada_nom)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(nombre, tipo, String(categoria ?? '').trim().slice(0, 30) || null, fecha1, inicio1, minutos1,
    fecha2 || null, inicio2, minutos2, JSON.stringify(canchas), maxParejas, cuota,
    usuario?.id ?? null, usuario?.nombre ?? null);
  const id = Number(r.lastInsertRowid);
  anotarEvento({ tipo: 'torneo.crear', referencia: `torneo:${id}`, usuario, detalle: { nombre, fecha1, fecha2 } });
  return buscarTorneo(id);
}

/**
 * Cambiar lo que se quiera del torneo. Cada campo es opcional: la pantalla
 * manda sólo lo que se tocó. Si cambia la cuota, a las parejas que todavía
 * no pagan se les pone al día el renglón de su cuenta (igual que una reta
 * con la renta repartida); a las que ya pagaron no se les toca.
 */
export function guardarTorneo({ id, usuario, ...c }) {
  const f = exigirTorneo(id, ['inscripcion', 'grupos', 'copas']);
  const t = comoTorneo(f);
  const nuevo = { ...t };
  const enInscripcion = f.estado === 'inscripcion';

  if (c.nombre !== undefined) {
    nuevo.nombre = String(c.nombre ?? '').trim().slice(0, 50);
    if (!nuevo.nombre) throw alto('Escribe el nombre del torneo.');
  }
  if (c.categoria !== undefined) nuevo.categoria = String(c.categoria ?? '').trim().slice(0, 30) || null;
  if (c.tipo !== undefined) {
    if (!['torneo', 'liga'].includes(c.tipo)) throw alto('Escoge si es torneo o liga.');
    nuevo.tipo = c.tipo;
  }
  const calendario = ['fecha1', 'inicio1', 'minutos1', 'fecha2', 'inicio2', 'minutos2'];
  if (calendario.some((k) => c[k] !== undefined)) {
    for (const k of calendario) if (c[k] !== undefined) nuevo[k] = k.startsWith('fecha') ? (c[k] || null) : entero(c[k]);
    if (nuevo.fecha2 && nuevo.inicio2 == null) nuevo.inicio2 = 10 * 60;
    if (!nuevo.fecha2) nuevo.inicio2 = null;
    validarCalendario(nuevo);
  }
  if (c.canchas !== undefined) {
    if (!enInscripcion) throw alto('Las canchas se cambian antes de empezar.');
    const cfg = leerConfig();
    nuevo.canchas = [...new Set((c.canchas ?? []).map(Number))].filter((k) => cfg.canchas[k - 1]?.activa).sort();
    if (!nuevo.canchas.length) throw alto('Escoge al menos una cancha en servicio.');
  }
  if (c.maxParejas !== undefined) {
    nuevo.maxParejas = entero(c.maxParejas);
    if (!(nuevo.maxParejas >= 6 && nuevo.maxParejas <= 48)) throw alto('El cupo va de 6 a 48 parejas.');
  }
  if (c.grupos !== undefined) {
    if (!enInscripcion) throw alto('Los grupos se escogen antes de empezar.');
    nuevo.grupos = c.grupos == null ? null : entero(c.grupos);
  }
  if (c.cuota !== undefined) nuevo.cuota = centavos(c.cuota, 'La cuota');
  if (c.incluye !== undefined) nuevo.incluye = limpiarIncluye(c.incluye);
  if (c.premios !== undefined) nuevo.premios = limpiarPremios(c.premios);
  if (c.otros !== undefined) nuevo.otros = limpiarOtros(c.otros);
  if (c.contarRenta !== undefined) nuevo.contarRenta = Boolean(c.contarRenta);
  if (c.consumoPersona !== undefined) nuevo.consumoPersona = centavos(c.consumoPersona, 'El consumo');
  if (c.margen !== undefined) {
    nuevo.margen = entero(c.margen);
    if (!(nuevo.margen >= 0 && nuevo.margen <= 100)) throw alto('La ganancia del bar va de 0 a 100 %.');
  }

  return enTransaccion(() => {
    base().prepare(`
      UPDATE torneos SET nombre = ?, tipo = ?, categoria = ?, fecha1 = ?, inicio1 = ?, minutos1 = ?,
             fecha2 = ?, inicio2 = ?, minutos2 = ?, canchas = ?, max_parejas = ?, grupos = ?, cuota = ?,
             incluye = ?, premios = ?, otros = ?, contar_renta = ?, consumo_persona = ?, margen = ?
       WHERE id = ?
    `).run(nuevo.nombre, nuevo.tipo, nuevo.categoria, nuevo.fecha1, nuevo.inicio1, nuevo.minutos1,
      nuevo.fecha2, nuevo.inicio2, nuevo.minutos2, JSON.stringify(nuevo.canchas), nuevo.maxParejas,
      nuevo.grupos, nuevo.cuota, JSON.stringify(nuevo.incluye), JSON.stringify(nuevo.premios),
      JSON.stringify(nuevo.otros), nuevo.contarRenta ? 1 : 0, nuevo.consumoPersona, nuevo.margen, id);

    if (nuevo.cuota !== t.cuota) {
      const pendientes = base().prepare(`
        SELECT p.cuenta_id, p.linea_id FROM torneos_parejas p
          JOIN lineas l ON l.id = p.linea_id
          JOIN cuentas c ON c.id = p.cuenta_id
         WHERE p.torneo_id = ? AND l.pagado = 0 AND c.estado = 'abierta'
      `).all(id);
      for (const p of pendientes) {
        base().prepare('UPDATE lineas SET precio = ? WHERE id = ?').run(nuevo.cuota, p.linea_id);
        tocar(p.cuenta_id);
      }
    }
    const cambios = Object.keys(c).filter((k) => c[k] !== undefined && k !== 'ahora');
    anotarEvento({ tipo: 'torneo.ajustar', referencia: `torneo:${id}`, usuario, detalle: { cambios } });
    return buscarTorneo(id);
  });
}

/**
 * Premios sugeridos: un porcentaje de lo que entra por inscripciones, con
 * el cupo lleno o con las que ya hay. Rosendo los corrige después a mano.
 */
export function sugerirPremios({ id, pct = 50, conCupo = true, usuario }) {
  exigirTorneo(id, ['inscripcion', 'grupos', 'copas']);
  const t = buscarTorneo(id);
  pct = entero(pct);
  if (!(pct >= 0 && pct <= 100)) throw alto('El porcentaje va de 0 a 100.');
  const n = conCupo ? t.maxParejas : t.inscritas;
  const est = (conCupo ? t.estructuraLleno : t.estructura).elegida;
  const premios = premiosPorPorcentaje(n * t.cuota, pct, est?.copas ?? { oro: 8, plata: 8, bronce: 4 });
  return guardarTorneo({ id, premios, usuario });
}

export function cancelarTorneo({ id, motivo = '', usuario }) {
  exigirTorneo(id, ['inscripcion']);
  const m = String(motivo ?? '').trim();
  if (!m) throw alto('Escribe por qué se cancela el torneo.');
  const pendiente = base().prepare(`
    SELECT p.jugador1, p.jugador2 FROM torneos_parejas p
      JOIN lineas l ON l.id = p.linea_id
      JOIN cuentas c ON c.id = p.cuenta_id
     WHERE p.torneo_id = ? AND p.estado = 'inscrita' AND l.pagado = 0 AND c.estado = 'abierta' LIMIT 1
  `).get(id);
  if (pendiente) {
    throw alto(`La cuenta de ${pendiente.jugador1}${pendiente.jugador2 ? ` y ${pendiente.jugador2}` : ''} sigue abierta con la inscripción. Dala de baja primero (así se le quita el renglón).`);
  }
  base().prepare("UPDATE torneos SET estado = 'cancelado', motivo = ? WHERE id = ?").run(m, id);
  anotarEvento({ tipo: 'torneo.cancelar', referencia: `torneo:${id}`, usuario, detalle: { motivo: m } });
  return buscarTorneo(id);
}

/* ── Las parejas ───────────────────────────────────────────────────────── */

const claveDe = (j1, j2) => [plano(j1), plano(j2)].sort().join('|');

/**
 * Pegar la lista (una pareja por renglón, como la hoja Parejas del Excel).
 * Las que ya estaban no se repiten; una que se había dado de baja vuelve.
 * Pasado el cupo, no se inscribe nadie más: se avisa quiénes no cupieron.
 */
export function agregarParejas({ id, texto, usuario }) {
  const f = exigirTorneo(id, ['inscripcion']);
  const leidas = leerParejas(texto);
  if (!leidas.length) throw alto('No encontré ninguna pareja. Escribe una por renglón: «Ana Ruiz y Beto Luna».');

  return enTransaccion(() => {
    const agregadas = [], repetidas = [], sinCupo = [], incompletas = [];
    let n = base().prepare("SELECT COUNT(*) AS n FROM torneos_parejas WHERE torneo_id = ? AND estado = 'inscrita'").get(id).n;
    let orden = base().prepare('SELECT COALESCE(MAX(orden), 0) AS o FROM torneos_parejas WHERE torneo_id = ?').get(id).o;
    for (const p of leidas) {
      const nombre = p.jugador2 ? `${p.jugador1} y ${p.jugador2}` : p.jugador1;
      if (!p.jugador2) incompletas.push(nombre);
      const k = claveDe(p.jugador1, p.jugador2);
      const ya = base().prepare('SELECT * FROM torneos_parejas WHERE torneo_id = ? AND clave = ?').get(id, k);
      if (ya && ya.estado === 'inscrita') { repetidas.push(nombre); continue; }
      if (n >= f.max_parejas) { sinCupo.push(nombre); continue; }
      if (ya) {
        base().prepare("UPDATE torneos_parejas SET estado = 'inscrita', orden = ? WHERE id = ?").run(++orden, ya.id);
      } else {
        base().prepare(`
          INSERT INTO torneos_parejas (torneo_id, jugador1, jugador2, clave, orden) VALUES (?, ?, ?, ?, ?)
        `).run(id, p.jugador1.slice(0, 40), p.jugador2.slice(0, 40), k, ++orden);
      }
      agregadas.push(nombre);
      n++;
    }
    anotarEvento({ tipo: 'torneo.parejas', referencia: `torneo:${id}`, usuario,
      detalle: { agregadas: agregadas.length, repetidas: repetidas.length, sinCupo: sinCupo.length } });
    return { torneo: buscarTorneo(id), agregadas, repetidas, sinCupo, incompletas };
  });
}

/** Corregir los nombres, el nivel o el grupo de una pareja. */
export function editarPareja({ id, parejaId, jugador1, jugador2, nivel, grupo, usuario }) {
  const f = exigirTorneo(id, ['inscripcion', 'grupos', 'copas']);
  const p = base().prepare('SELECT * FROM torneos_parejas WHERE id = ? AND torneo_id = ?').get(parejaId, id);
  if (!p) throw alto('Esa pareja no está en el torneo.');
  const j1 = jugador1 !== undefined ? String(jugador1 ?? '').trim().slice(0, 40) : p.jugador1;
  const j2 = jugador2 !== undefined ? String(jugador2 ?? '').trim().slice(0, 40) : p.jugador2;
  if (!j1) throw alto('Escribe el nombre del primer jugador.');
  const nv = nivel !== undefined ? entero(nivel) : p.nivel;
  if (!(nv >= 1 && nv <= 5)) throw alto('El nivel va de 1 a 5.');
  let gr = p.grupo;
  if (grupo !== undefined) {
    if (f.estado !== 'inscripcion') throw alto('Los grupos se mueven antes de empezar.');
    gr = grupo == null ? null : entero(grupo);
    if (gr != null && !(gr >= 1 && gr <= 8)) throw alto('Ese grupo no existe.');
  }
  const k = claveDe(j1, j2);
  const otra = base().prepare('SELECT id FROM torneos_parejas WHERE torneo_id = ? AND clave = ? AND id <> ?').get(id, k, parejaId);
  if (otra) throw alto('Ya hay otra pareja con esos mismos nombres.');

  return enTransaccion(() => {
    base().prepare('UPDATE torneos_parejas SET jugador1 = ?, jugador2 = ?, clave = ?, nivel = ?, grupo = ? WHERE id = ?')
      .run(j1, j2, k, nv, gr, parejaId);
    // El nombre de la cuenta sigue al de la pareja, para que en Mesas se encuentre.
    if (p.cuenta_id && (j1 !== p.jugador1 || j2 !== p.jugador2)) {
      base().prepare("UPDATE cuentas SET nombre = ? WHERE id = ? AND estado = 'abierta'")
        .run(`Torneo · ${j2 ? `${j1} y ${j2}` : j1}`, p.cuenta_id);
      tocar(p.cuenta_id);
    }
    anotarEvento({ tipo: 'torneo.pareja', referencia: `torneo:${id}`, usuario, detalle: { parejaId, nivel: nv, grupo: gr } });
    return buscarTorneo(id);
  });
}

/**
 * Darla de baja. Si ya tiene su cuenta con la inscripción sin pagar, el
 * renglón se le quita (queda en el historial con el motivo); si ya pagó, no
 * se puede desde aquí: el dinero se devuelve en caja.
 */
export function bajaPareja({ id, parejaId, usuario }) {
  exigirTorneo(id, ['inscripcion']);
  const p = base().prepare(`
    SELECT p.*, l.pagado AS linea_pagada, c.estado AS cuenta_estado
      FROM torneos_parejas p
      LEFT JOIN lineas l ON l.id = p.linea_id
      LEFT JOIN cuentas c ON c.id = p.cuenta_id
     WHERE p.id = ? AND p.torneo_id = ?`).get(parejaId, id);
  if (!p) throw alto('Esa pareja no está en el torneo.');
  if (p.estado === 'baja') return buscarTorneo(id);
  if (p.cuenta_estado === 'cobrada' || p.linea_pagada === 1) {
    throw alto('Esa pareja ya pagó la inscripción. Si se baja, la devolución se hace en caja.');
  }
  return enTransaccion(() => {
    // Primero se suelta el renglón: mientras la pareja lo apunte, la base no deja quitarlo.
    base().prepare("UPDATE torneos_parejas SET estado = 'baja', grupo = NULL, linea_id = NULL WHERE id = ?").run(parejaId);
    if (p.linea_id && p.cuenta_estado === 'abierta' && p.linea_pagada === 0) {
      quitarLinea({ cuentaId: p.cuenta_id, lineaId: p.linea_id, motivo: 'Se dio de baja del torneo', usuario, desdeCanchas: true });
    }
    anotarEvento({ tipo: 'torneo.baja', referencia: `torneo:${id}`, usuario, detalle: { parejaId } });
    return buscarTorneo(id);
  });
}

/**
 * Repartir las parejas en grupos, con la estructura escogida (o la
 * recomendada). `nivel` = serpentina, para que ningún grupo sea «el de la
 * muerte»; `azar` = sorteo. Después se pueden mover a mano.
 */
export function armarGrupos({ id, modo = 'nivel', semilla = null, usuario, ahora = Date.now() }) {
  exigirTorneo(id, ['inscripcion']);
  const t = buscarTorneo(id);
  const est = t.estructura.elegida;
  if (!est) throw alto('Hacen falta al menos 6 parejas inscritas para armar los grupos.');
  if (!['nivel', 'azar'].includes(modo)) throw alto('Escoge cómo se reparten.');
  const parejas = t.parejas.filter((p) => p.estado === 'inscrita');
  const reparto = asignarGrupos(parejas, est.tam, modo, semilla ?? (ahora % 100000));
  return enTransaccion(() => {
    for (const p of parejas) {
      base().prepare('UPDATE torneos_parejas SET grupo = ? WHERE id = ?').run(reparto[p.id] ?? null, p.id);
    }
    anotarEvento({ tipo: 'torneo.grupos', referencia: `torneo:${id}`, usuario, detalle: { modo, grupos: est.grupos } });
    return buscarTorneo(id);
  });
}

/* ── El cobro ──────────────────────────────────────────────────────────── */

/**
 * Le abre su cuenta a la pareja con la inscripción. Lo que consuman en el
 * torneo se anota ahí mismo, y se paga cuando quieran: al llegar o al irse.
 */
export function abrirCuentaPareja({ id, parejaId, usuario }) {
  const f = exigirTorneo(id, ['inscripcion', 'grupos', 'copas']);
  const t = comoTorneo(f);
  return enTransaccion(() => {
    const p = base().prepare('SELECT * FROM torneos_parejas WHERE id = ? AND torneo_id = ?').get(parejaId, id);
    if (!p) throw alto('Esa pareja no está en el torneo.');
    if (p.estado === 'baja') throw alto('Esa pareja está dada de baja.');
    if (p.linea_id) return { torneo: buscarTorneo(id), cuentaId: p.cuenta_id };
    const nombre = p.jugador2 ? `${p.jugador1} y ${p.jugador2}` : p.jugador1;
    // Si se dio de baja y volvió, su cuenta puede seguir abierta: la inscripción va ahí.
    const previa = p.cuenta_id && base().prepare("SELECT id FROM cuentas WHERE id = ? AND estado = 'abierta'").get(p.cuenta_id);
    const cuenta = previa ?? abrirCuenta({ nombre: `Torneo · ${nombre}`, usuario }).cuenta;
    const l = base().prepare(`
      INSERT INTO lineas (cuenta_id, producto_id, nombre, icono, familia, detalle, precio, cant, comandada_cant, anotada_por, anotada_nom)
      VALUES (?, NULL, ?, '🏅', ?, ?, ?, 1, 1, ?, ?)
    `).run(cuenta.id, `Inscripción · ${t.nombre}`, FAMILIA_TORNEO,
      `Por pareja · ${fechaTexto(t.fecha1)}`, t.cuota, usuario?.id ?? null, usuario?.nombre ?? null);
    base().prepare('UPDATE torneos_parejas SET cuenta_id = ?, linea_id = ? WHERE id = ?')
      .run(cuenta.id, Number(l.lastInsertRowid), parejaId);
    tocar(cuenta.id);
    anotarEvento({ tipo: 'torneo.cuenta', referencia: `torneo:${id}`, usuario, detalle: { pareja: nombre, cuentaId: cuenta.id } });
    return { torneo: buscarTorneo(id), cuentaId: cuenta.id };
  });
}
