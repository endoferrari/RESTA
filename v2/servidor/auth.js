/**
 * SERVIDOR · QUIÉN ESTÁ USANDO CADA TABLET
 * ─────────────────────────────────────────────────────────────────────────────
 * El mesero teclea su PIN de 4 dígitos y la tablet recibe un pase. Ese pase
 * viaja en cada petición (cabecera `X-Pase`), y por eso el servidor siempre
 * sabe quién anotó cada cerveza.
 *
 * Dos cosas que aquí se cuidan:
 *
 *  1. El PIN nunca viaja más que al entrar, y nunca se guarda (ver
 *     datos/repos/usuarios.js).
 *  2. Nadie puede sentarse a probar PIN uno por uno. Son sólo 10,000
 *     combinaciones: a mano, alguien podría probarlas todas en una noche.
 *     Por eso, tras varios intentos fallidos desde la misma tablet, se frena.
 */

import { usuarioDeSesion } from '../datos/repos/usuarios.js';
import { puede, motivoNegado } from '../nucleo/permisos.js';

/* ── Freno a los intentos de PIN ───────────────────────────────────────── */

const INTENTOS_LIBRES = 5;
const VENTANA_MS      = 60_000;   // los intentos se olvidan al minuto
const CASTIGO_MS      = 30_000;   // y si se pasa, espera medio minuto

// El castigo se DOBLA cada vez que se vuelve a pasar sin haber entrado bien
// (30 s, 1 min, 2, 4, 8, hasta 15 min). Con el medio minuto fijo, quien se
// sentara a probar podía meter ~500 PIN por hora desde una tablet, y con
// cuatro personas en el sistema atinaba al de alguien en un par de horas. Al
// mesero que se equivoca no le cambia nada: su primer freno sigue siendo de
// medio minuto, y entrar bien (o una hora sin fallar) lo deja en ceros.
const CASTIGO_MAXIMO_MS = 15 * 60_000;
const OLVIDO_MS         = 60 * 60_000;

// En memoria a propósito: si se reinicia el servidor el castigo se pierde,
// pero también se pierde el ataque. No vale la pena ensuciar la base.
const intentos = new Map();

export function frenoActivo(desde) {
  const r = intentos.get(desde);
  if (!r) return 0;
  if (r.bloqueadoHasta && r.bloqueadoHasta > Date.now()) {
    return Math.ceil((r.bloqueadoHasta - Date.now()) / 1000);
  }
  return 0;
}

export function anotarIntentoFallido(desde) {
  const ahora = Date.now();
  const r = intentos.get(desde) ?? { fallos: 0, desde: ahora, castigos: 0, ultimoFallo: ahora };

  // Una hora sin fallar y los castigos de antes se olvidan.
  if (ahora - (r.ultimoFallo ?? ahora) > OLVIDO_MS) r.castigos = 0;
  r.ultimoFallo = ahora;

  // Si el último intento fue hace rato, se empieza a contar de nuevo.
  if (ahora - r.desde > VENTANA_MS) {
    r.fallos = 0;
    r.desde = ahora;
  }

  r.fallos++;
  if (r.fallos >= INTENTOS_LIBRES) {
    const castigos = r.castigos ?? 0;
    r.bloqueadoHasta = ahora + Math.min(CASTIGO_MS * 2 ** castigos, CASTIGO_MAXIMO_MS);
    r.castigos = castigos + 1;
    r.fallos = 0;
    r.desde = ahora;
  }

  intentos.set(desde, r);
}

export function limpiarIntentos(desde) {
  intentos.delete(desde);
}

/* ── Quién manda esta petición ─────────────────────────────────────────── */

/**
 * ¿Detrás de esta petición hay una persona, o es la pantalla refrescándose
 * sola? Cambiar algo (POST, PUT, DELETE) siempre es una persona. Una lectura
 * cuenta sólo si la pantalla dice que la tocaron hace un momento
 * (`X-En-Uso: 1`, ver cliente/js/api.js). Así una tablet olvidada con
 * Canchas abierta, que pregunta sola cada 30 s, sí acaba pidiendo el PIN.
 *
 * Una pantalla vieja, que todavía no manda la marca, sigue contando como
 * usada en cuanto anota algo: lo peor que le pasa es pedir el PIN a quien
 * sólo estuvo mirando N horas.
 */
function hayAlguien(peticion) {
  if (peticion.method !== 'GET' && peticion.method !== 'HEAD') return true;
  return peticion.headers['x-en-uso'] === '1';
}

/** Lee el pase de la petición y devuelve el usuario, o null si no hay. */
export function usuarioDe(peticion) {
  const pase = peticion.headers['x-pase'];
  if (!pase) return null;
  return usuarioDeSesion(pase, { enUso: hayAlguien(peticion) });
}

/**
 * Exige que quien manda la petición tenga permiso para esta acción.
 * Si no, corta con un mensaje en español que se le puede enseñar tal cual
 * a quien esté en la tablet.
 *
 * Devuelve el usuario, para que la ruta lo use al registrar el evento.
 */
export function exigir(peticion, accion) {
  const usuario = usuarioDe(peticion);

  if (!usuario) {
    const e = new Error('Entra con tu PIN para continuar.');
    e.statusCode = 401;
    throw e;
  }

  if (!puede(usuario.rol, accion)) {
    const e = new Error(motivoNegado(usuario.rol, accion));
    e.statusCode = 403;
    throw e;
  }

  return usuario;
}
