/**
 * DATOS · RESPALDOS
 * ─────────────────────────────────────────────────────────────────────────────
 * Copias de seguridad de `resta.db`.
 *
 * Esta es LA razón de ser de la v2. Hoy, en la v1, todo vive en el
 * localStorage de Chrome: si alguien limpia el historial o cambia de perfil,
 * se borran todas las ventas y no hay nada que hacer.
 *
 * Aquí se copia el archivo completo, EN CALIENTE —con el bar lleno, sin
 * detener nada— usando la copia que trae SQLite. No es un `cp`: SQLite se
 * encarga de que la copia quede íntegra aunque se esté escribiendo en ese
 * mismo momento.
 *
 * Cuándo se respalda:
 *   · al cerrar el turno (el momento más importante del día),
 *   · cada 30 minutos mientras RESTA esté prendido (Rosendo, 30-nov-2026:
 *     si la laptop se muere a media noche, se pierde a lo mucho media hora),
 *   · al apagar la aplicación.
 *
 * Ninguna copia pasa de 30 días. Un respaldo de un bar pesa poco, pero
 * tampoco tiene sentido acumular tres años de copias en la laptop. Y las
 * automáticas sólo se guardan todas las últimas 48 horas: de ahí para atrás,
 * una por día (ver `limpiarViejos`).
 */

import { readdirSync, statSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { base } from './conexion.js';
import { DIR_RESPALDOS } from './rutas-datos.js';
import { leerAjuste } from './repos/ajustes.js';

const PREFIJO = 'resta-';

/** Nombre con fecha y hora, para que se ordenen solos y no se pisen. */
function nombreDeRespaldo(motivo) {
  const d = new Date();
  const dd = (n) => String(n).padStart(2, '0');
  const marca = `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}` +
                `_${dd(d.getHours())}-${dd(d.getMinutes())}-${dd(d.getSeconds())}`;
  return `${PREFIJO}${marca}_${motivo}.db`;
}

/**
 * Hace un respaldo AHORA.
 *
 * Devuelve una promesa: la copia de SQLite es asíncrona a propósito, para no
 * congelar la caja mientras se copia una base grande.
 */
export async function respaldarAhora(motivo = 'manual') {
  const destino = join(DIR_RESPALDOS, nombreDeRespaldo(motivo));

  // `.backup()` de SQLite copia la base página por página y espera si alguien
  // está escribiendo. Por eso se puede hacer con el bar lleno.
  await base().backup(destino);

  const tam = existsSync(destino) ? statSync(destino).size : 0;
  const borrados = limpiarViejos();

  return { archivo: destino, bytes: tam, borrados };
}

/** Cada cuánto se respalda solo, mientras RESTA esté prendido. */
export const RESPALDO_CADA_MINUTOS = 30;

/**
 * El tope: ninguna copia vive más que esto, diga lo que diga el ajuste.
 * Rosendo lo pidió así: «que duren 30 días».
 */
export const DIAS_MAXIMOS = 30;

/**
 * Cuántos días se guardan TODAS las copias automáticas. Más atrás, de las
 * automáticas sólo se queda la última de cada día.
 */
const DIAS_CON_TODAS_LAS_COPIAS = 2;
const UN_DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Cuántos días se guardan. El ajuste `respaldo.dias_a_guardar` no se enseña
 * en ninguna pantalla, pero vive en la base: con «0» o mal escrito, antes la
 * limpieza se rendía sin tirar nada y las copias se juntaban PARA SIEMPRE;
 * con «90» se guardaban tres meses. Ahora un valor raro vale 30, y nada pasa
 * de 30. Menos de 30 sí se respeta: es quedarse con menos, no con más.
 */
function diasAGuardar() {
  const dias = Number(leerAjuste('respaldo.dias_a_guardar', String(DIAS_MAXIMOS)));
  if (!Number.isFinite(dias) || dias <= 0) return DIAS_MAXIMOS;
  return Math.min(dias, DIAS_MAXIMOS);
}

/**
 * Tira los respaldos más viejos que el plazo, y entre los que se quedan, las
 * copias automáticas que ya sobran.
 *
 * Con el respaldo cada media hora y la laptop prendida día y noche, «30 días»
 * serían 1440 copias COMPLETAS de la base: con una base de 50 MB, 72 GB de
 * disco, y creciendo con la base. El día que el disco se llena SQLite ya no
 * puede escribir y no se puede cobrar. Las copias de las últimas 48 horas se
 * quedan todas (son las que sirven si algo se rompió hoy, ~96); de ahí para
 * atrás basta la última de cada día. Las del cierre de turno, la de al apagar
 * y las manuales no se adelgazan: se guardan los 30 días enteros.
 */
export function limpiarViejos() {
  const dias = diasAGuardar();

  const ahora = Date.now();
  const limite = ahora - dias * UN_DIA_MS;
  const recientes = ahora - DIAS_CON_TODAS_LAS_COPIAS * UN_DIA_MS;
  const diasConSuCopia = new Set();
  let borrados = 0;

  // `listar()` viene del más nuevo al más viejo: la primera automática que
  // aparece de cada día es la última que se hizo ese día, y ésa se queda.
  for (const archivo of listar()) {
    let sobra = archivo.momento < limite;
    if (!sobra && archivo.momento < recientes && archivo.nombre.endsWith('_automatico.db')) {
      const dia = new Date(archivo.momento).toLocaleDateString('sv-SE');
      sobra = diasConSuCopia.has(dia);
      diasConSuCopia.add(dia);
    }
    if (sobra) {
      try { unlinkSync(archivo.ruta); borrados++; } catch { /* si no se pudo, será la próxima */ }
    }
  }

  return borrados;
}

/** Los respaldos que hay, del más nuevo al más viejo. */
export function listar() {
  if (!existsSync(DIR_RESPALDOS)) return [];

  return readdirSync(DIR_RESPALDOS)
    .filter((f) => f.startsWith(PREFIJO) && f.endsWith('.db'))
    .map((f) => {
      const ruta = join(DIR_RESPALDOS, f);
      const s = statSync(ruta);
      return { nombre: f, ruta, bytes: s.size, momento: s.mtimeMs };
    })
    .sort((a, b) => b.momento - a.momento);
}

/**
 * Un resumen para la pantalla de diagnóstico y para Configuración → El
 * sistema, donde se ve a simple vista que el respaldo sí se está haciendo.
 * «Hace cuántos minutos» lo calcula la laptop: la hora de la tablet no manda.
 */
export function resumenRespaldos() {
  const todos = listar();
  const ultimo = todos[0] ?? null;

  return {
    carpeta: DIR_RESPALDOS,
    cuantos: todos.length,
    cadaMinutos: RESPALDO_CADA_MINUTOS,
    diasMaximos: diasAGuardar(),
    ultimo: ultimo && {
      nombre: ultimo.nombre,
      cuando: new Date(ultimo.momento).toISOString(),
      haceMinutos: Math.max(0, Math.round((Date.now() - ultimo.momento) / 60_000)),
      kb: Math.round(ultimo.bytes / 1024),
    },
  };
}

/* ── El reloj ──────────────────────────────────────────────────────────── */

let reloj = null;

/**
 * Empieza a respaldar cada 30 minutos.
 * Se llama al arrancar el servidor y se detiene al apagarlo.
 */
export function arrancarRespaldoAutomatico({ cadaMinutos = RESPALDO_CADA_MINUTOS, silencioso = false } = {}) {
  detenerRespaldoAutomatico();

  // Lo vencido se tira YA, no hasta la primera copia: si la laptop estuvo
  // días apagada, o si el respaldo falla (disco lleno), las de hace más de
  // 30 días se quedarían ahí ocupando justo el espacio que falta.
  try { limpiarViejos(); } catch { /* limpiar es de lujo; arrancar no */ }

  reloj = setInterval(async () => {
    try {
      const r = await respaldarAhora('automatico');
      if (!silencioso) console.log(`   ✓ respaldo automático: ${r.archivo}`);
    } catch (e) {
      // Que falle un respaldo NO puede tumbar el punto de venta. Pero se
      // limpia igual: si falló por falta de disco, tirar lo vencido es lo
      // que deja que el siguiente sí se pueda hacer.
      console.error('✗ No se pudo respaldar:', e.message);
      try { limpiarViejos(); } catch { /* será la próxima */ }
    }
  }, cadaMinutos * 60_000);

  // Que el respaldo no impida que la aplicación se cierre.
  reloj.unref?.();
  return reloj;
}

export function detenerRespaldoAutomatico() {
  if (reloj) clearInterval(reloj);
  reloj = null;
}
