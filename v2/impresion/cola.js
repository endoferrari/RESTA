/**
 * IMPRESIÓN · LA COLA
 * ─────────────────────────────────────────────────────────────────────────────
 * Los tickets NO se imprimen en el momento de cobrar. Se meten a una cola y
 * se van imprimiendo de uno en uno.
 *
 * La razón es concreta: si la impresora está apagada, sin papel, o la
 * desconectaron sin querer, el cobro NO se puede quedar esperando a que
 * alguien la arregle — el cliente ya pagó y hay gente formada. El ticket se
 * queda en la cola, la caja sigue funcionando, y en cuanto la impresora
 * vuelve, sale solo.
 *
 * Reintentos: rapidísimos al principio y cada vez más espaciados. No se rinde
 * nunca por sí sola; el trabajo se queda ahí hasta que salga o hasta que
 * alguien lo cancele desde la pantalla.
 *
 * Un foquito en pantalla dice cómo va:
 *    verde = lista · ámbar = imprimiendo o esperando · rojo = revisa la impresora
 */

import { enviar } from './salidas.js';
import { aBytes } from './escpos.js';
import { aTexto } from './documento.js';

/**
 * Cuánto se espera entre intento e intento.
 *
 * Antes eran 5, 15 y 30 segundos. Con una impresora BLUETOOTH eso salía
 * carísimo: la radio de la impresora se duerme sola, el primer intento la
 * despierta pero no alcanza a contestar, y el ticket no salía hasta el cuarto
 * intento — casi un minuto de reloj con el cliente parado en la caja.
 *
 * Ahora el primer reintento entra a los ocho décimos de segundo. Despertar la
 * impresora cuesta lo mismo, pero el papel sale en tres o cuatro segundos en
 * vez de en cincuenta. Los intentos largos siguen ahí abajo para el caso de
 * verdad —la impresora apagada o sin papel—, donde insistir cada segundo no
 * arregla nada y sólo calienta la laptop.
 */
const ESPERAS_MS = [800, 1_500, 3_000, 6_000, 12_000, 30_000];
const ESPERA_LARGA_MS = 60_000;

/**
 * Cuántos tropiezos se aguantan antes de prender el foco rojo.
 *
 * Que una impresora Bluetooth falle el primer intento NO es una avería: es
 * que estaba dormida. Pintar la pantalla de rojo por eso enseña a la caja a
 * ignorar el foquito, y el día que la impresora se quede sin papel de verdad
 * nadie le va a hacer caso. Los primeros segundos se ven en ámbar
 * —«despertando»— y sólo si sigue fallando se prende la alarma.
 */
const INTENTOS_ANTES_DE_ALARMAR = 3;

let siguienteId = 1;
const cola = [];

let trabajando = false;
let temporizador = null;
let alCambiar = null;          // para avisarle a las pantallas
let leerConfiguracion = null;  // de dónde salen los datos de la impresora
let alCorregir = null;         // para apuntar el puerto si Windows se lo cambió

/** Cómo está la impresión ahora mismo. */
const estado = {
  luz: 'verde',                // 'verde' | 'ambar' | 'rojo'
  mensaje: 'Lista',
  pendientes: 0,
  ultimoError: null,
  ultimoExito: null,
  imprimiendo: null,
};

export function estadoImpresion() {
  return { ...estado, pendientes: cola.length, cola: cola.map(resumir) };
}

const resumir = (t) => ({
  id: t.id,
  nombre: t.nombre,
  descripcion: t.descripcion,
  intentos: t.intentos,
  error: t.ultimoError,
  creado: t.creado,
});

/** La app registra aquí qué hacer cuando cambia el estado (avisar por WebSocket). */
export function alCambiarEstado(fn) {
  alCambiar = fn;
}

/**
 * De dónde se leen los datos de la impresora al momento de enviar.
 *
 * A propósito NO se usa la configuración que había cuando se encoló: si un
 * ticket se quedó atorado porque la IP estaba mal escrita, corregirla en la
 * pantalla tiene que hacer que ese ticket salga. Con la configuración vieja
 * seguiría intentando contra la impresora equivocada para siempre.
 *
 * (El FORMATO del papel sí queda congelado: los bytes se calculan al encolar,
 * así un ticket cobrado en 80 mm no cambia si después se pasa a 58 mm.)
 */
export function configurarSalida(fn) {
  leerConfiguracion = fn;
}

/**
 * Qué hacer cuando la impresora resultó estar en OTRO puerto del apuntado.
 *
 * Windows le cambia el número de puerto COM a la impresora Bluetooth cada vez
 * que se vuelve a emparejar. `salidas.js` ya lo detecta y manda el ticket por
 * el bueno, así que el papel sale igual — pero si el número nuevo no se
 * apunta, CADA ticket vuelve a pagar la búsqueda y la pantalla de
 * Configuración sigue enseñando el puerto viejo. La caja acaba desconfiando
 * de lo que lee, que es peor que el error original.
 */
export function alCorregirPuerto(fn) {
  alCorregir = fn;
}

function marcar(luz, mensaje, extra = {}) {
  estado.luz = luz;
  estado.mensaje = mensaje;
  Object.assign(estado, extra);
  estado.pendientes = cola.length;
  try { alCambiar?.(estadoImpresion()); } catch { /* que un aviso no tumbe la cola */ }
}

/* ── Meter un trabajo ──────────────────────────────────────────────────── */

/**
 * Encola un documento.
 *
 * Los bytes se calculan AQUÍ, no al imprimir. Así, si alguien cambia el
 * ancho del papel mientras un ticket espera en la cola, ese ticket sale con
 * el formato que tenía cuando se cobró, que es el correcto.
 */
export function encolar({ documento, nombre, descripcion, configuracion, abrirCajon = false }) {
  const anchoMm = Number(configuracion?.anchoMm ?? 80);

  const trabajo = {
    id: siguienteId++,
    nombre,
    descripcion: descripcion ?? nombre,
    bytes: aBytes(documento, { anchoMm, abrirCajon }),
    vistaTexto: aTexto(documento, { anchoMm }),
    intentos: 0,
    ultimoError: null,
    creado: new Date().toISOString(),
  };

  cola.push(trabajo);
  marcar('ambar', `${cola.length} en cola`);

  arrancar();
  return { id: trabajo.id, enCola: cola.length };
}

/** Quita un trabajo de la cola (la impresora se quedó sin papel y ya no sirve). */
export function cancelar(id) {
  const i = cola.findIndex((t) => t.id === Number(id));
  if (i < 0) return false;
  cola.splice(i, 1);
  marcar(cola.length ? 'ambar' : 'verde', cola.length ? `${cola.length} en cola` : 'Lista');
  return true;
}

/** Tira toda la cola. Se usa cuando la impresora se cambió de sitio. */
export function vaciar() {
  const cuantos = cola.length;
  cola.length = 0;
  clearTimeout(temporizador);
  marcar('verde', 'Lista', { ultimoError: null });
  return cuantos;
}

/** Vuelve a intentar ya, sin esperar. Es el botón «reintentar» de la pantalla. */
export function reintentarYa() {
  clearTimeout(temporizador);
  arrancar();
  return estadoImpresion();
}

/* ── El motor ──────────────────────────────────────────────────────────── */

function arrancar() {
  if (trabajando || cola.length === 0) return;
  trabajando = true;
  procesar();
}

async function procesar() {
  while (cola.length > 0) {
    const trabajo = cola[0];

    marcar('ambar', `Imprimiendo ${trabajo.descripcion}`, { imprimiendo: trabajo.id });

    try {
      const r = await enviar({
        bytes: trabajo.bytes,
        vistaTexto: trabajo.vistaTexto,
        nombre: trabajo.nombre,
        // Se lee AHORA, no cuando se encoló: si se corrigió la impresora,
        // este intento ya sale por la buena.
        configuracion: leerConfiguracion ? leerConfiguracion() : { modo: 'simulada' },
      });

      // Si el ticket salió por un puerto distinto al apuntado, se apunta el
      // bueno. Que un fallo aquí no tumbe nada: el papel YA salió, que era lo
      // que importaba.
      if (r?.corregido) {
        try { alCorregir?.(r.corregido); } catch { /* apuntar es de lujo; imprimir no */ }
      }

      // Se quita ESTE trabajo, buscándolo, y no «el primero de la fila». Por
      // Bluetooth un envío tarda segundos, y en ese rato la caja puede tocar
      // «Quitar» en el que se está imprimiendo (o vaciar la cola): ya no está
      // adelante, y un `cola.shift()` se llevaba al ticket de atrás, que nunca
      // salía en papel y desaparecía de la lista sin que nadie lo tocara.
      const i = cola.indexOf(trabajo);
      if (i >= 0) cola.splice(i, 1);
      marcar(
        cola.length ? 'ambar' : 'verde',
        cola.length ? `${cola.length} en cola` : 'Lista',
        {
          ultimoError: null,
          imprimiendo: null,
          ultimoExito: { descripcion: trabajo.descripcion, destino: r?.destino, momento: new Date().toISOString() },
        },
      );
    } catch (e) {
      // Si lo quitaron de la cola mientras se intentaba, su fallo ya no le
      // importa a nadie: se sigue con el siguiente sin esperar ni prender el
      // foco rojo por un papel que la caja ya dio por perdido.
      if (!cola.includes(trabajo)) continue;

      trabajo.intentos++;
      trabajo.ultimoError = e.message;

      const espera = ESPERAS_MS[trabajo.intentos - 1] ?? ESPERA_LARGA_MS;

      // Los primeros tropiezos se enseñan como «despertando», no como avería.
      // El error de verdad igual queda guardado en `ultimoError`, que es lo
      // que se lee en la pantalla de la impresora cuando algo se atora.
      const despertando = trabajo.intentos < INTENTOS_ANTES_DE_ALARMAR;

      marcar(
        despertando ? 'ambar' : 'rojo',
        despertando ? `Despertando la impresora… (${trabajo.descripcion})` : e.message,
        {
          imprimiendo: null,
          ultimoError: {
            mensaje: e.message,
            descripcion: trabajo.descripcion,
            intentos: trabajo.intentos,
            siguienteIntentoEn: Math.max(1, Math.round(espera / 1000)),
          },
        },
      );

      // Se espera y se vuelve a intentar con el MISMO trabajo, sin pasar al
      // siguiente: si la impresora está caída, los de atrás tampoco van a
      // salir, y así los tickets conservan su orden.
      trabajando = false;
      temporizador = setTimeout(arrancar, espera);
      return;
    }
  }

  trabajando = false;
}
