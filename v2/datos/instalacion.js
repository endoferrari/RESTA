/**
 * DATOS · QUÉ INSTALACIÓN ES ÉSTA
 * ─────────────────────────────────────────────────────────────────────────────
 * RESTA 3.0 vive en la MISMA laptop que la RESTA anterior y no la puede tocar:
 * Rosendo quiere que la de antes se quede intacta, como respaldo (24-dic-2026).
 *
 * Para Windows son dos programas distintos: otro nombre, otra carpeta de
 * datos, otro puerto. Lo que las distingue se decide aquí y en ningún otro
 * lado (el instalador repite el puerto y la carpeta; lo vigila una prueba).
 */

export const NOMBRE = 'RESTA 3.0';

/** Lo que Windows usa para saber que son dos programas y no uno repetido. */
export const ID_WINDOWS = 'mx.oncesociallounge.resta3';

export const CARPETA_WINDOWS = 'C:\\RESTA-3';

/** La anterior usa el 8080. Con otro puerto pueden estar abiertas las dos. */
export const PUERTO_DE_FABRICA = 8090;
export const PUERTO_DE_LA_ANTERIOR = 8080;

/** ¿Corre como programa instalado (no en desarrollo ni en las pruebas)? */
export function esInstalada(proceso = process) {
  return Boolean(proceso.versions?.electron) && !proceso.defaultApp;
}

/**
 * La carpeta de los datos, o null para usar la de desarrollo.
 *
 * ⚠️ Instalada, IGNORA `RESTA_DATOS`. En la laptop del bar esa variable está
 * puesta para todo Windows y vale `C:\RESTA-V2`: son los datos de la RESTA
 * anterior. Si esta versión la obedeciera, le escribiría encima.
 */
export function carpetaDeDatos({ env, windows, instalada }) {
  if (instalada) return env.RESTA3_DATOS || (windows ? CARPETA_WINDOWS : null);
  return env.RESTA_DATOS || (windows ? CARPETA_WINDOWS : null);
}

/** Igual con el puerto: el de la anterior no se hereda. */
export function puertoDeEscucha({ env, instalada }) {
  return Number(instalada ? env.RESTA3_PUERTO : env.RESTA_PUERTO) || PUERTO_DE_FABRICA;
}
