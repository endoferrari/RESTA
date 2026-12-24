/**
 * DATOS · DÓNDE VIVE TODO
 * ─────────────────────────────────────────────────────────────────────────────
 * Un solo lugar decide en qué carpeta se guardan la base de datos, los
 * respaldos y la bitácora. Así nunca hay dos partes del código apuntando
 * a rutas distintas.
 *
 * REGLA CRÍTICA: la base de datos NUNCA debe quedar dentro de OneDrive,
 * Dropbox, Google Drive ni una unidad de red. SQLite se corrompe ahí.
 * No es exageración: es la causa #1 de bases rotas.
 */

import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { carpetaDeDatos, esInstalada } from './instalacion.js';

/** true si estamos en la laptop del bar (Windows), false si es la PC de desarrollo */
export const esWindows = process.platform === 'win32';

/**
 * Carpeta raíz de los datos.
 *  · Windows  → C:\RESTA-3 (la RESTA anterior usa C:\RESTA-V2: no se toca)
 *  · Linux/Mac (desarrollo) → ./datos-dev  dentro del proyecto
 *  · Se puede forzar con RESTA_DATOS, pero SÓLO en desarrollo y pruebas.
 *    Instalada la ignora: ver el aviso en `instalacion.js`.
 */
export const RAIZ = resolve(
  carpetaDeDatos({ env: process.env, windows: esWindows, instalada: esInstalada() }) ||
  join(process.cwd(), 'datos-dev')
);

export const RUTA_BASE = join(RAIZ, 'resta.db');
export const DIR_RESPALDOS = join(RAIZ, 'respaldos');
export const DIR_BITACORA = join(RAIZ, 'bitacora');

/**
 * Donde caen los tickets cuando la impresora está en modo «simulada».
 * Es la forma de revisar que el ticket salga bien formado sin gastar papel
 * —y la única manera de probarlo en la computadora de desarrollo, que no
 * tiene la térmica conectada.
 */
export const DIR_TICKETS = join(RAIZ, 'tickets');

/**
 * Donde RESTA guarda el instalador que se baja solo.
 *
 * Va en la carpeta de datos y NO en Descargas a propósito: aquí manda el
 * programa, no la persona. Descargas es de quien usa la laptop —se limpia,
 * se llena, cambia de sitio— y el instalador tiene que estar donde RESTA lo
 * pueda encontrar sin preguntarle a nadie.
 */
export const DIR_ACTUALIZACIONES = join(RAIZ, 'actualizaciones');

/** Crea las carpetas si no existen. Se llama una vez al arrancar. */
export function prepararCarpetas() {
  for (const dir of [RAIZ, DIR_RESPALDOS, DIR_BITACORA, DIR_TICKETS, DIR_ACTUALIZACIONES]) {
    mkdirSync(dir, { recursive: true });
  }
  return { RAIZ, RUTA_BASE, DIR_RESPALDOS, DIR_BITACORA, DIR_TICKETS, DIR_ACTUALIZACIONES };
}

/**
 * Avisa si la carpeta de datos está en un lugar peligroso.
 * Devuelve un texto de advertencia, o null si todo bien.
 */
export function revisarUbicacion() {
  const r = RAIZ.toLowerCase();
  const peligrosas = ['onedrive', 'dropbox', 'google drive', 'googledrive', 'icloud'];
  for (const p of peligrosas) {
    if (r.includes(p)) {
      return `La base de datos está dentro de ${p}. SQLite se corrompe en carpetas ` +
             `que se sincronizan solas. Muévela a C:\\RESTA-3.`;
    }
  }
  if (esWindows && r.startsWith('\\\\')) {
    return 'La base de datos está en una unidad de red. Muévela a un disco local.';
  }
  if (!esWindows && r.startsWith(join(homedir(), 'OneDrive').toLowerCase())) {
    return 'La base de datos está dentro de OneDrive. Muévela fuera.';
  }
  return null;
}
