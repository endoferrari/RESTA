/**
 * NÚCLEO · CLIENTES
 * ─────────────────────────────────────────────────────────────────────────────
 * Lo puro de la lista de clientes: reconocer un teléfono, escribirlo para
 * WhatsApp, separar «Carlos (el alto)» en nombre y distintivo, y armar el
 * texto de un aviso con el nombre de cada quien.
 */

import { plano } from './retas.js';

/**
 * El teléfono como se guarda: sólo dígitos; los de México, en sus 10
 * dígitos (WhatsApp los escribe «+52 1 55 1234 5678»). Null si no parece
 * teléfono.
 */
export function normalizarTelefono(texto) {
  let d = String(texto ?? '').replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('521')) d = d.slice(3);
  else if (d.length === 12 && d.startsWith('52')) d = d.slice(2);
  if (d.length < 8 || d.length > 15) return null;
  return d;
}

/** ¿Es un número de teléfono y nada más? (en WhatsApp, quien no está guardado sale así) */
export function esTelefono(texto) {
  const t = String(texto ?? '').trim();
  return /^\+?[\d\s()-]{8,}$/.test(t) && normalizarTelefono(t) != null;
}

/**
 * Para las pantallas que ve todo el bar (la tele de retas y de torneos, sin
 * PIN): cada teléfono escrito dentro de un nombre («+52 55 1111 2222», o
 * «+52 55 1111 2222 y Ana» en una pareja) sale como «Jugador ···2222». Él se
 * reconoce y nadie más puede copiar el número. Caja sigue viendo el completo.
 */
export function taparTelefonos(texto) {
  if (texto == null) return texto;
  return String(texto).replace(/\+?\(?\d[\d\s().-]{5,}\d/g, (m) => {
    const d = m.replace(/\D/g, '');
    return d.length >= 7 ? `Jugador ···${d.slice(-4)}` : m;
  });
}

/** El número para abrir un chat de WhatsApp: con 52 delante si es de México. */
export function telefonoWhatsapp(tel) {
  if (!tel) return null;
  return tel.length === 10 ? `52${tel}` : tel;
}

/** «55 1234 5678» para leerlo de un vistazo. */
export function telefonoBonito(tel) {
  if (!tel) return '';
  return tel.length === 10 ? `${tel.slice(0, 2)} ${tel.slice(2, 6)} ${tel.slice(6)}` : tel;
}

/** «Carlos (el alto)» → { nombre: 'Carlos', distintivo: 'el alto' }. */
export function separarNombre(texto) {
  const t = String(texto ?? '').trim().replace(/\s+/g, ' ');
  const m = t.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  return m ? { nombre: m[1].trim(), distintivo: m[2].trim() } : { nombre: t, distintivo: null };
}

export const claveCliente = (nombre, distintivo) => plano([nombre, distintivo].filter(Boolean).join(' '));

export const nombreCompleto = (c) => (c.distintivo ? `${c.nombre} (${c.distintivo})` : c.nombre);

/** El nombre de una cuenta que NO es de un cliente: «Mesa 4», «4», «Barra». */
export function esNombreDeMesa(texto) {
  const p = plano(texto);
  // Hasta 3 cifras es una mesa; más, es un teléfono que se está buscando.
  return /^(mesa\s*)?\d{1,3}$/.test(p) || /^(barra|terraza|para llevar|llevar)(\s*\d+)?$/.test(p);
}

/** El aviso con el nombre de cada quien: «Hola {nombre}» → «Hola Carlos». */
export function personalizar(texto, cliente) {
  const primero = String(cliente.nombre ?? '').split(' ')[0];
  // Quien llegó del chat sin estar guardado tiene su NÚMERO por nombre
  // («55 1234 5678»), y el aviso le llegaba como «¡Hola 55!». Sin un nombre
  // de verdad se quita el hueco entero: «¡Hola!», «Hola, un aviso…».
  if (!/\p{L}/u.test(primero)) return String(texto ?? '').replace(/\s*\{nombre\}/gi, '');
  return String(texto ?? '').replace(/\{nombre\}/gi, primero);
}
