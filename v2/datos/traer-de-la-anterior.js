/**
 * DATOS · TRAER TODO DE LA RESTA ANTERIOR
 * ─────────────────────────────────────────────────────────────────────────────
 * La primera vez que se abre RESTA 3.0 no tiene nada. Aquí se busca la base de
 * la RESTA que ya estaba instalada y se saca una COPIA completa: productos,
 * precios, usuarios, cuentas cobradas, cuentas abiertas, clientes, ajustes.
 *
 * LA REGLA: a la anterior sólo se le LEE.
 *   · Cerrada (no hay archivo `-wal`): se copia el archivo tal cual y ni
 *     siquiera se abre como base de datos.
 *   · Abierta: se usa la copia en caliente de SQLite, en modo sólo lectura.
 *     Copiar el archivo a pelo dejaría fuera lo último que se anotó.
 * Todo lo demás —contar, revisar, actualizar el esquema— se hace en la copia.
 */

import Database from 'better-sqlite3';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { join, resolve, dirname } from 'node:path';

/** Dónde puede vivir la anterior en la laptop del bar. */
export function carpetasPosibles({ env = process.env, propia } = {}) {
  const vistas = new Set([resolve(propia).toLowerCase()]);
  return [env.RESTA_DATOS, 'C:\\RESTA-V2', 'C:\\RESTA']
    .filter(Boolean)
    .filter((c) => {
      const clave = resolve(c).toLowerCase();
      if (vistas.has(clave)) return false;
      vistas.add(clave);
      return existsSync(join(c, 'resta.db'));
    });
}

/** Saca la copia de una base sin tocarla. */
async function fotografiar(origen, destino) {
  if (!existsSync(`${origen}-wal`)) {
    copyFileSync(origen, destino);
    return;
  }
  try {
    const bd = new Database(origen, { readonly: true, fileMustExist: true });
    try { await bd.backup(destino); } finally { bd.close(); }
  } catch {
    // Se fue la luz y quedó un `-wal` que en sólo lectura no se pudo abrir:
    // se copian los dos archivos juntos y SQLite los une en la copia.
    rmSync(destino, { force: true });
    copyFileSync(origen, destino);
    copyFileSync(`${origen}-wal`, `${destino}-wal`);
  }
}

/** Qué trae una copia. Devuelve null si no es una base de RESTA sana. */
function resumir(ruta) {
  let bd;
  try {
    bd = new Database(ruta, { fileMustExist: true });
    // Que la copia sea un solo archivo, sin `-wal` suelto que se quede atrás
    // al cambiarla de nombre.
    bd.pragma('journal_mode = DELETE');
    if (bd.pragma('integrity_check', { simple: true }) !== 'ok') return null;

    const uno = (sql) => { try { return bd.prepare(sql).pluck().get() ?? 0; } catch { return 0; } };
    const existe = (t) => uno(`SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = '${t}'`) > 0;
    if (!existe('cuentas') || !existe('productos')) return null;

    return {
      productos: uno('SELECT count(*) FROM productos WHERE activo = 1'),
      cuentas: uno('SELECT count(*) FROM cuentas'),
      abiertas: uno("SELECT count(*) FROM cuentas WHERE estado = 'abierta'"),
      cobradas: uno("SELECT count(*) FROM cuentas WHERE estado = 'cobrada'"),
      tickets: uno('SELECT count(*) FROM tickets'),
      vendido: uno('SELECT coalesce(sum(total), 0) FROM tickets WHERE anulado = 0'),
      usuarios: uno('SELECT count(*) FROM usuarios'),
      clientes: uno('SELECT count(*) FROM clientes'),
      turnoAbierto: uno('SELECT count(*) FROM turnos WHERE cerrado IS NULL') > 0,
      ultima: uno('SELECT max(creada) FROM cuentas') || null,
      impresora: describirImpresora((clave) => uno(`SELECT max(valor) FROM ajustes WHERE clave = 'impresora.${clave}'`) || ''),
    };
  } catch {
    return null;
  } finally {
    try { bd?.close(); } catch { /* ya estaba cerrada */ }
  }
}

/**
 * Cómo imprime la anterior, en palabras. La configuración viaja en la copia;
 * se enseña para notar ANTES de cobrar si algo no es lo de siempre.
 */
function describirImpresora(ajuste) {
  // Sin guardar, el valor de fábrica es encendida: no es lo mismo que '0'.
  if (ajuste('activa') === '0') return 'apagada en los ajustes';
  switch (ajuste('modo')) {
    case 'com': return `Bluetooth, puerto ${ajuste('com') || 'automático'}`;
    case 'windows': return `por Windows, «${ajuste('nombre') || 'POS-80'}»`;
    case 'red': return `por red, ${ajuste('host')}`;
    default: return 'sin configurar (no sale papel)';
  }
}

/**
 * Saca una copia de cada base encontrada, la revisa y propone la buena.
 *
 * Se elige la que tuvo movimiento más reciente, no la primera: en la laptop
 * del bar hay una `C:\RESTA\resta.db` abandonada, casi vacía, y tomar ésa
 * sería empezar sin nada creyendo que ya se trajo todo.
 */
export async function buscarAnterior({ carpetas, propia }) {
  mkdirSync(propia, { recursive: true });
  const encontradas = [];
  for (const carpeta of carpetas) {
    const temporal = mkdtempSync(join(propia, 'copiando-'));
    const copia = join(temporal, 'resta.db');
    let resumen = null;
    try {
      await fotografiar(join(carpeta, 'resta.db'), copia);
      resumen = resumir(copia);
    } catch { /* no se pudo leer: se descarta */ }
    if (resumen) encontradas.push({ carpeta, copia, resumen });
    else rmSync(temporal, { recursive: true, force: true });
  }

  const cuando = (e) => e.resumen.ultima ?? '';
  encontradas.sort((a, b) =>
    cuando(b).localeCompare(cuando(a)) || b.resumen.cuentas - a.resumen.cuentas);
  return encontradas;
}

/** Tira las copias que no se usaron. */
export function descartar(encontradas) {
  for (const e of encontradas) rmSync(dirname(e.copia), { recursive: true, force: true });
}

/**
 * Deja la copia elegida como la base de esta instalación.
 * Guarda además otra igualita, aparte y sin actualizar, por si algún día hay
 * que volver a mirar cómo estaba todo el día del cambio. Esa no caduca: vive
 * fuera de `respaldos`, que es la carpeta que se limpia a los 30 días.
 */
export function usarCopia({ elegida, propia, ahora = new Date() }) {
  const base = join(propia, 'resta.db');
  if (existsSync(base)) throw new Error('Esta RESTA ya tiene sus propios datos: no se copia nada encima.');

  const sello = ahora.toLocaleString('sv-SE').replace(' ', '_').replaceAll(':', '-');
  const guardada = join(propia, 'copia-de-la-anterior');
  mkdirSync(guardada, { recursive: true });
  const respaldo = join(guardada, `resta-anterior_${sello}.db`);
  copyFileSync(elegida.copia, respaldo);

  const r = elegida.resumen;
  writeFileSync(join(guardada, `resta-anterior_${sello}.txt`), [
    `Copia de la RESTA anterior (${elegida.carpeta})`,
    `Hecha el ${ahora.toLocaleString('es-MX')}`,
    '',
    ...renglones(r),
    '',
  ].join('\r\n'), 'utf8');

  // Hasta el final y de un solo movimiento: si algo falla antes, no queda una
  // base a medias y la próxima vez se vuelve a intentar desde cero.
  renameSync(elegida.copia, base);
  rmSync(dirname(elegida.copia), { recursive: true, force: true });
  return { base, respaldo };
}

/** Lo que se le enseña a la persona, para que lo compare con la anterior. */
export function renglones(r) {
  const dinero = (r.vendido / 100).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  return [
    `Productos a la venta: ${r.productos}`,
    `Cuentas cobradas: ${r.cobradas}`,
    `Cuentas abiertas (sin pagar): ${r.abiertas}`,
    `Tickets: ${r.tickets} · vendido en total ${dinero}`,
    `Personas con PIN: ${r.usuarios}`,
    `Impresora: ${r.impresora}`,
    `Última cuenta: ${r.ultima ?? 'ninguna'}`,
  ];
}
