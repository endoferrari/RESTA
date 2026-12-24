/**
 * CLIENTE · APLICACIÓN
 * ─────────────────────────────────────────────────────────────────────────────
 * Junta las piezas: la línea con la caja, quién entró y qué pantalla se ve.
 *
 * El recorrido de una noche:
 *   PIN → Mesas → Cuenta → (mandar comanda) → Mesas → …
 *
 * Todas las pantallas viven la misma realidad: cuando alguien anota algo en
 * su tablet, el servidor avisa por la línea abierta y las demás pantallas se
 * actualizan solas, sin que nadie recargue nada.
 */

import { api, paseGuardado, guardarPase } from './api.js';
import { conectar } from './conexion.js';
import { estado, ponerMenu } from './estado.js';
import { $, esc, avisar, cerrarVentana } from './ui.js';
import { svgQR } from './qr.js';
import { LOGO_COLOR } from './logo-once.js';

import { iniciarPin, pintarPin } from './vistas/pin.js';
import { iniciarMesas, cargarMesas, pintarMesas } from './vistas/mesas.js';
import { iniciarCuenta, pintarCuenta } from './vistas/cuenta.js';
import { iniciarCarta, cargarCarta, pintarCarta, limpiarResultadoCarta } from './vistas/carta.js';
import { iniciarCobro, empezarCobro, pintarCobro } from './vistas/cobro.js';
import {
  iniciarImpresora, iniciarAncho, cargarImpresora, pintarImpresora,
  ponerEstadoImpresion, alTocarFoquito, puedeVerImpresora,
} from './vistas/impresora.js';
import {
  iniciarCorte, cargarCorte, pintarCorte, pintarAvisoDeCaja, hayCaja,
} from './vistas/corte.js';
import {
  iniciarConfiguracion, cargarConfiguracion, pintarConfiguracion,
  ponerAvanceDeActualizacion,
} from './vistas/configuracion.js';
import { iniciarAlmacen, cargarAlmacen, pintarAlmacen } from './vistas/almacen.js';
import { iniciarNavegacion, pintarNavegacion } from './navegacion.js';
import { iniciarVendido, abrirVendido, pintarVendido, refrescarVendido } from './vistas/vendido.js';
import { iniciarClientes, cargarClientes, pintarClientes } from './vistas/clientes.js';
import {
  iniciarCanchas, cargarEstadoCanchas, refrescarCanchas, pintarCanchas, alEntrarACanchas,
  alAvisoDelReloj, marcarArranque, revisarAntesDeCobrar, canchasActivas, alCambiarLasRetas, alCambiarLosTorneos,
} from './vistas/canchas.js';

/* ── Cambiar de pantalla ────────────────────────────────────────────────── */

const PANTALLAS = ['pin', 'mesas', 'cuenta', 'cobro', 'carta', 'impresora', 'corte', 'vendido', 'config', 'almacen', 'canchas', 'clientes'];

// A dónde regresa el botón de arranque cuando se le toca estando en Canchas.
let antesDeCanchas = 'mesas';

function ir(vista) {
  // Cada pantalla se empieza a leer por arriba. Al salir de la carta desde el
  // fondo, en el teléfono se caía a la mitad de la siguiente, sin su título.
  if (estado.vista !== vista) globalThis.scrollTo(0, 0);
  estado.vista = vista;

  // Ojo: aquí NO se cierran las ventanitas abiertas.
  // Al cobrar, el servidor avisa por la línea que la cuenta se cerró y esta
  // pantalla se va sola a Mesas; si eso cerrara la ventana, el cambio para
  // el cliente desaparecería antes de que a nadie le diera tiempo de leerlo.
  // Las ventanas se cierran solas al contestarlas, o al salir de la sesión.

  for (const p of PANTALLAS) {
    $(`pantalla-${p}`).hidden = p !== vista;
  }

  // La barra lateral no se enseña en la pantalla del PIN: quien no ha
  // entrado no tiene por qué ver el nombre de nadie.
  $('lateral').hidden = vista === 'pin';
  aplicarBarra();

  // Se marca en ámbar dónde estás. Sin esto, con la barra a un lado uno se
  // pierde: todas las pantallas se parecen desde lejos.
  const DONDE_ESTOY = {
    mesas: 'boton-ir-mesas', cuenta: 'boton-ir-mesas', cobro: 'boton-ir-mesas',
    corte: 'boton-ir-corte', vendido: 'boton-ir-vendido', carta: 'boton-ir-carta', config: 'boton-ir-config',
    almacen: 'boton-ir-almacen', clientes: 'boton-ir-clientes',
  };
  for (const id of ['boton-ir-mesas', 'boton-ir-corte', 'boton-ir-vendido', 'boton-ir-almacen', 'boton-ir-clientes',
                    'boton-ir-carta', 'boton-ir-config']) {
    $(id).classList.toggle('activo', DONDE_ESTOY[vista] === id);
  }

  if (vista === 'pin')    pintarPin();
  if (vista === 'mesas')  pintarMesas();
  if (vista === 'cuenta') pintarCuenta();
  if (vista === 'cobro')  pintarCobro();
  if (vista === 'carta')  pintarCarta();
  if (vista === 'impresora') pintarImpresora();
  if (vista === 'corte') pintarCorte();
  if (vista === 'vendido') pintarVendido();
  if (vista === 'config') pintarConfiguracion();
  if (vista === 'almacen') pintarAlmacen();
  if (vista === 'clientes') pintarClientes();
  if (vista === 'canchas') pintarCanchas();
  pintarNavegacion();
  marcarArranque(vista === 'canchas', NOMBRE_DE_PANTALLA[destinoDelArranque()] ?? 'A MESAS');
}

// El botón de arranque dice a dónde regresa DE VERDAD. Decía siempre «a
// Mesas», aunque uno hubiera llegado desde el corte o desde una cuenta.
const NOMBRE_DE_PANTALLA = {
  mesas: 'A MESAS', cuenta: 'A LA CUENTA', cobro: 'AL COBRO', corte: 'AL CORTE', vendido: 'A LO VENDIDO', carta: 'A LA CARTA',
  config: 'A CONFIGURAR', almacen: 'AL ALMACÉN', clientes: 'A CLIENTES', impresora: 'A IMPRESORA',
};

function destinoDelArranque() {
  const volver = ['cuenta', 'cobro'].includes(antesDeCanchas) && !estado.cuenta ? 'mesas' : antesDeCanchas;
  return PANTALLAS.includes(volver) && volver !== 'pin' && volver !== 'canchas' ? volver : 'mesas';
}

// ¿La cuenta que se está mirando se abrió desde Canchas (una reta, un torneo,
// una reserva)? Entonces «atrás» y el final del cobro regresan ahí. Sin esto,
// cobrar a los 18 de una reta era 18 veces: Mesas → Canchas → Retas → la reta
// → Llegadas, para volver al mismo renglón de donde se había salido.
let cuentaDesdeCanchas = false;

async function irACuenta(cuenta, { desdeCanchas = false } = {}) {
  cuentaDesdeCanchas = desdeCanchas;
  $('volver-mesas').textContent = desdeCanchas ? '← Canchas' : '← Mesas';
  estado.cuenta = cuenta;
  estado.cerrandoAqui = null;
  ir('cuenta');
  // Se vuelve a pedir al servidor por si cambió entre el clic y ahora.
  await refrescarCuenta();
}

/** Sale de la cuenta hacia donde se abrió: Canchas o Mesas. */
async function volverDeCuenta() {
  // Al cobrar llegan DOS avisos de salida: el de la línea («esa cuenta ya se
  // cobró») y el de la ventana del cambio al cerrarla. El segundo no debe
  // mover a nadie: ya se salió de la cuenta con el primero.
  if (!['cuenta', 'cobro'].includes(estado.vista)) return;
  if (!cuentaDesdeCanchas || !canchasActivas()) return volverAMesas();
  cuentaDesdeCanchas = false;
  estado.cuenta = null;
  await cargarMesas();
  pintarAvisoDeCaja();
  ir('canchas');
  alEntrarACanchas();
  // Lo que se cobró o se anotó en la cuenta cambia lo que enseña la reta o
  // el torneo («ya pagó»): se vuelve a pedir en vez de enseñar lo de antes.
  alCambiarLasRetas();
  alCambiarLosTorneos();
}

async function volverAMesas() {
  cuentaDesdeCanchas = false;
  estado.cuenta = null;
  await cargarMesas();
  pintarAvisoDeCaja();
  ir('mesas');
}

/* ── Quién entró ───────────────────────────────────────────────────────── */

function ponerUsuario(r) {
  estado.usuario  = r.usuario;
  estado.permisos = r.permisos ?? [];
  $('quien-soy').innerHTML =
    `<b>${esc(r.usuario.nombre)}</b> <span class="rol">${esc(r.usuario.rol)}</span>`;

  // La carta sólo la administra quien puede tocarla.
  $('boton-ir-carta').hidden = !estado.permisos.includes('menu.ver');
  // El foquito de la impresora sólo le sirve a quien puede hacer algo con él.
  if (!puedeVerImpresora()) $('foquito').hidden = true;
  // El corte es de caja y administración: el mesero no lo ve.
  $('boton-ir-corte').hidden = !estado.permisos.includes('corte.ver');
  // Lo vendido es parte del corte: lo ven los mismos (caja y administración).
  $('boton-ir-vendido').hidden = !estado.permisos.includes('corte.ver');
  $('boton-ir-clientes').hidden = !estado.permisos.includes('clientes.ver');
  // Configurar la carta y dar de alta gente es sólo del administrador.
  $('boton-ir-config').hidden = !estado.permisos.includes('ajustes.cambiar');
  aplicarBotonAlmacen();
  pintarNavegacion();
}

/**
 * El botón del almacén aparece si se cumplen DOS cosas: que este bar lleve
 * inventario y que la persona sea de caja o administración (es quien está de
 * noche y necesita saber si aguanta hasta mañana).
 *
 * Con el inventario apagado no se enseña a nadie: un bar que apenas está
 * aprendiendo a cobrar no tiene por qué cargar con un módulo que todavía no
 * puede mantener. Se enciende en Configuración → El sistema.
 */
function aplicarBotonAlmacen() {
  $('boton-ir-almacen').hidden =
    !estado.almacen.activo || !estado.permisos.includes('corte.ver');
}

/** Le pregunta al servidor si este bar lleva inventario. */
export async function cargarEstadoAlmacen() {
  try {
    const r = await api.estadoAlmacen();
    estado.almacen = {
      activo: r.activo, arqueoHecho: r.arqueoHecho,
      arqueoFecha: r.arqueoFecha, controlados: r.controlados,
    };
  } catch { /* si no se pudo preguntar, se queda como estaba */ }

  aplicarBotonAlmacen();

  // Si estaba mirando el almacén justo cuando lo apagaron desde otra tablet,
  // no puede quedarse ahí: se va a Mesas, que siempre existe.
  if (!estado.almacen.activo && estado.vista === 'almacen') volverAMesas();
}

async function entrar(r) {
  ponerUsuario(r);
  await Promise.all([
    cargarCarta(), cargarMesas(), cargarImpresora(), cargarCorte(),
    cargarEstadoAlmacen(), cargarEstadoCanchas(),
  ]);

  // Si mientras cargaba se cerró la sesión, ya está el PIN enfrente: no se
  // le pone encima una pantalla de Mesas que no va a dejar hacer nada.
  if (!estado.usuario) return;

  // Si la caja no está abierta, no tiene sentido enseñar las mesas: lo
  // primero de la noche es abrir la caja. Se entra directo a esa pantalla,
  // y en cuanto se abre, la app se va sola a Mesas.
  if (!hayCaja() && estado.permisos.includes('turno.cerrar')) {
    ir('corte');
    return;
  }

  ir('mesas');
}

async function salir() {
  try { await api.salir(); } catch { /* si no se pudo avisar, igual salimos */ }
  cerrarVentana();
  guardarPase(null);
  estado.usuario = null;
  estado.permisos = [];
  estado.cuenta = null;
  ir('pin');
}

/* ── La línea con la caja ──────────────────────────────────────────────── */

conectar({
  alCambiarEstado(conectado) {
    $('sin-conexion').hidden = conectado;
    if (conectado && estado.usuario) refrescarTodo();
  },

  alRecibir(mensaje) {
    if (!estado.usuario) return;

    // El servidor cerró sesiones: venció el «pedir el PIN otra vez», le
    // cambiaron el PIN a alguien o lo dieron de baja. Cada tablet pregunta si
    // la suya fue una de ésas; si sí, se va al PIN ya, sin esperar a que
    // alguien toque y le salga el aviso a media comanda.
    if (mensaje.tipo === 'sesiones.cerradas') {
      api.quienSoy()
        .then((r) => {
          if (r.usuario) return;
          guardarPase(null);
          globalThis.dispatchEvent(new CustomEvent('resta:sesion-caida'));
        })
        .catch(() => { /* sin red: ya lo dirá la barra roja */ });
      return;
    }

    // Otra pantalla cambió la carta (o se importó un respaldo).
    if (mensaje.tipo === 'menu.cambio') cargarCarta();

    // La impresora cambió de estado: se apagó, se quedó sin papel, o ya salió.
    if (mensaje.tipo === 'impresion.estado') ponerEstadoImpresion(mensaje.estado);

    // Va bajando la versión nueva. La barra se mueve sola: bajar 100 MB por
    // el WiFi del bar tarda, y sin verla moverse cualquiera supone que se
    // atoró y le da otra vez al botón.
    if (mensaje.tipo === 'actualizacion.avance') ponerAvanceDeActualizacion(mensaje.avance);

    // Se abrió o se cerró la caja desde otra pantalla.
    if (mensaje.tipo === 'turno.cambio') cargarCorte();

    // Otra pantalla movió el almacén (llegó un pedido, se anotó una merma).
    if (mensaje.tipo === 'almacen.cambio') {
      // Si lo que cambió fue el interruptor —lo encendieron o lo apagaron—,
      // la barra lateral de TODAS las tablets tiene que enterarse, estén
      // donde estén.
      if ('activo' in mensaje) cargarEstadoAlmacen();
      else if (estado.vista === 'almacen') cargarAlmacen();
    }

    // Se abrió o se cerró una mesa.
    if (mensaje.tipo === 'cuentas.cambio') cargarMesas();
    // La lista de clientes se mueve sola (alguien se anotó, se cobró una cuenta).
    if (estado.vista === 'clientes' && ['clientes.cambio', 'retas.cambio', 'torneos.cambio', 'cuentas.cambio'].includes(mensaje.tipo)) cargarClientes();

    // Algo cambió en las canchas (reservaron, empezaron, cambiaron precios).
    // Se recargan aunque no se esté mirando: los foquitos del botón de
    // arranque tienen que decir la verdad desde cualquier pantalla.
    if (mensaje.tipo === 'canchas.cambio') {
      if ('activo' in mensaje || mensaje.config) cargarEstadoCanchas();
      else refrescarCanchas();
    }
    // Otra tablet movió una reta (llegó alguien, un marcador, otra ronda).
    if (mensaje.tipo === 'retas.cambio') alCambiarLasRetas();
    if (mensaje.tipo === 'torneos.cambio' || mensaje.tipo === 'ranking.cambio' || mensaje.tipo === 'retas.cambio') alCambiarLosTorneos();
    // El reloj de una cancha cumplió la hora o la media: sale en todas.
    if (mensaje.tipo === 'canchas.aviso' && canchasActivas()) alAvisoDelReloj(mensaje);

    // Cambió una cuenta: si es la que tengo abierta, la refresco; si no,
    // basta con actualizar la lista de mesas.
    if (mensaje.tipo === 'cuenta.cambio') {
      if (estado.cuenta && mensaje.cuentaId === estado.cuenta.id) refrescarCuenta();
      else cargarMesas();
    }

    // Si alguien está mirando el corte mientras en la caja se cobra, los
    // números tienen que moverse solos. Si no, se cerraría la caja contra un
    // total viejo y parecería que falta dinero.
    if (estado.vista === 'corte' &&
        ['cuenta.cambio', 'cuentas.cambio'].includes(mensaje.tipo)) {
      cargarCorte();
    }
    // Lo mismo con lo vendido: si en la barra anotan otra cerveza mientras se
    // está haciendo el pedido, la lista tiene que decirlo.
    if (estado.vista === 'vendido' &&
        ['cuenta.cambio', 'cuentas.cambio', 'turno.cambio'].includes(mensaje.tipo)) {
      refrescarVendido();
    }
  },
});

async function refrescarCuenta() {
  if (!estado.cuenta) return;
  try {
    const { cuenta } = await api.cuenta(estado.cuenta.id);
    // La está cancelando o apartando ESTA pantalla: ella misma avisa y regresa.
    // El aviso del servidor llega antes que su respuesta, y salía «se canceló
    // desde otra pantalla» a quien la acababa de cancelar.
    if (estado.cerrandoAqui === cuenta.id && (cuenta.estado !== 'abierta' || cuenta.apartada)) return;
    estado.cuenta = cuenta;

    // Otra pantalla pudo cobrarla o cancelarla mientras esta la tenía
    // abierta. En ese caso no tiene sentido quedarse ahí.
    if ((cuenta.estado !== 'abierta' || cuenta.apartada) && ['cuenta', 'cobro'].includes(estado.vista)) {
      avisar(cuenta.apartada
        ? `${cuenta.nombre} está apartada en 📌 Por cobrar (abajo de las mesas).`
        : cuenta.estado === 'cobrada'
          ? `${cuenta.nombre} ya se cobró desde otra pantalla.`
          : `${cuenta.nombre} se canceló desde otra pantalla.`);
      volverDeCuenta();
      return;
    }

    if (estado.vista === 'cuenta') pintarCuenta();
    if (estado.vista === 'cobro')  pintarCobro();
  } catch (e) {
    if (e.codigo === 404) {
      avisar('Esa cuenta ya no está abierta.', true);
      volverDeCuenta();
    }
  }
}

async function refrescarTodo() {
  await Promise.all([cargarMesas(), refrescarCuenta()]);
  if (estado.vista === 'mesas') pintarMesas();
}

/* ── Si la sesión se cae, se vuelve al PIN ─────────────────────────────── */

globalThis.addEventListener('resta:sesion-caida', () => {
  if (estado.vista === 'pin') return;
  cerrarVentana();
  estado.usuario = null;
  estado.permisos = [];
  estado.cuenta = null;
  avisar('Tu sesión terminó. Vuelve a entrar con tu PIN.', true);
  ir('pin');
});

/* ── Diagnóstico (lo de la fase 0, ahora guardado abajo) ───────────────── */

async function revisar() {
  try {
    const d = await api.diagnostico();
    $('version').textContent = d.version;

    $('revisiones').innerHTML = d.revisiones.map((r) => `
      <div class="revision ${r.bien ? '' : 'mal'}">
        <span class="marca-estado">${r.bien ? '✅' : '❌'}</span>
        <span class="texto">
          <span class="nombre">${esc(r.nombre)}</span>
          <span class="detalle">${esc(r.detalle)}</span>
        </span>
      </div>`).join('');

    // El QR se calcula aquí dentro, sin internet: el día de la instalación
    // es justo cuando no hay red y cuando más falta hace.
    $('red').innerHTML = d.red?.hayRed
      ? `<div class="caja-red">
           <div class="et">Apúntale la cámara de la tablet</div>
           <div class="qr-tablet">${svgQR(d.red.principal.url)}</div>
           <div class="url">${esc(d.red.principal.url)}</div>
           <div class="nota">
             Si la cámara no lo lee, escribe esa dirección en el navegador.<br>
             Equipo: ${esc(d.red.equipo)} · Red: ${esc(d.red.principal.interfaz)}
           </div>
         </div>`
      : `<div class="caja-aviso">
           La laptop no está conectada a ninguna red. Conéctala al WiFi del local
           para que las tablets puedan entrar.
         </div>`;

    if (!d.ok) $('caja-diagnostico').open = true;
  } catch (e) {
    $('revisiones').innerHTML =
      `<div class="revision mal"><span class="marca-estado">✗</span>
        <span class="texto"><span class="nombre">No pude hablar con la caja</span>
        <span class="detalle">${esc(e.message)}</span></span></div>`;
    $('caja-diagnostico').open = true;
  }
}

/* ── Arranque ───────────────────────────────────────────────────────────── */

iniciarPin(entrar);
iniciarMesas(irACuenta);
iniciarCuenta(volverDeCuenta);
iniciarCarta(volverAMesas);
iniciarCobro(() => ir('cuenta'), volverDeCuenta);
iniciarImpresora(volverAMesas);
iniciarAncho();
alTocarFoquito(() => { cargarImpresora(); ir('impresora'); });
iniciarCorte(volverAMesas, volverAMesas, async (noche) => {
  await abrirVendido({ ...noche, vieneDe: 'corte' });
  ir('vendido');
});
iniciarVendido(async (vieneDe) => {
  if (vieneDe !== 'corte') return volverAMesas();
  await cargarCorte();
  ir('corte');
});
iniciarConfiguracion(volverAMesas, async () => {
  await cargarAlmacen();
  ir('almacen');
});
iniciarAlmacen(volverAMesas);
iniciarClientes(volverAMesas);
iniciarCanchas((cuenta) => irACuenta(cuenta, { desdeCanchas: true }));

/* ── El botón de arranque ──────────────────────────────────────────────── */
/* Rosendo lo pidió así: un toque te lleva a Canchas, otro toque te regresa
   a donde estabas (la mesa que estabas anotando, o Mesas). */
function irACanchas() {
  if (estado.vista !== 'canchas') antesDeCanchas = estado.vista;
  ir('canchas');
  alEntrarACanchas();
}

$('arranque-canchas').addEventListener('click', () => {
  if (estado.vista === 'canchas') {
    const volver = destinoDelArranque();
    if (volver === 'mesas') volverAMesas();
    else if (volver === 'cuenta') { ir('cuenta'); refrescarCuenta(); }
    else ir(volver);
  } else {
    irACanchas();
  }
});
$('palas-fuera').addEventListener('click', irACanchas);
globalThis.addEventListener('resta:ir-canchas', irACanchas);
globalThis.addEventListener('resta:cuenta-refrescar', () => { refrescarCuenta(); });

// Alguien encendió o apagó el inventario desde Configuración: la barra
// lateral se rehace en el acto.
globalThis.addEventListener('resta:almacen-cambio', () => { cargarEstadoAlmacen(); });

$('boton-ir-clientes').addEventListener('click', () => {
  ir('clientes');
  cargarClientes();
});

$('boton-ir-almacen').addEventListener('click', async () => {
  await cargarAlmacen();
  ir('almacen');
});

$('boton-ir-config').addEventListener('click', async () => {
  await cargarConfiguracion();
  ir('config');
});

$('boton-ir-corte').addEventListener('click', async () => {
  await cargarCorte();
  ir('corte');
});

$('boton-ir-vendido').addEventListener('click', async () => {
  await abrirVendido();
  ir('vendido');
});

$('boton-ir-cobrar').addEventListener('click', async () => {
  // Cuenta de cancha: que ya hayan terminado, y que no se vayan con las palas.
  if (!(await revisarAntesDeCobrar(estado.cuenta))) return;
  empezarCobro();
  ir('cobro');
});

// Pantalla completa: en la tablet quita la barra del navegador, que roba
// espacio y por la que un dedo distraído se sale de RESTA a media venta.
// Instalada desde «Agregar a pantalla principal» ya abre así sola; estos
// botones son para cuando se usa el navegador normal.
/* ── La barra lateral se puede guardar ─────────────────────────────────── */
/* Anotando en la carta, el menú de la izquierda estorba toda la noche y se
   usa una vez cada media hora. Cada tablet recuerda cómo la dejó su dueño:
   la de la barra la quiere guardada, la de la caja la quiere a la vista. */

const LLAVE_BARRA = 'resta_barra_guardada';

function barraGuardada() {
  try { return localStorage.getItem(LLAVE_BARRA) === '1'; } catch { return false; }
}

function aplicarBarra() {
  const guardada = barraGuardada();
  $('app').classList.toggle('barra-guardada', guardada);

  // El botón redondo sólo aparece si de verdad hace falta: con la barra a la
  // vista sobra, y en la pantalla del PIN no hay adónde navegar todavía.
  $('boton-mostrar-barra').hidden = !guardada || estado.vista === 'pin';
  $('barra-movil').hidden = estado.vista === 'pin';
}

function alternarBarra() {
  try {
    if (barraGuardada()) localStorage.removeItem(LLAVE_BARRA);
    else localStorage.setItem(LLAVE_BARRA, '1');
  } catch { /* si el navegador no deja guardar, al menos cambia ahora */ }
  aplicarBarra();
}

$('boton-ocultar-barra').addEventListener('click', alternarBarra);
$('boton-mostrar-barra').addEventListener('click', alternarBarra);

iniciarNavegacion({
  hayQueNavegar: () => estado.vista !== 'pin',
  vista: () => estado.vista,
});

const LLAVE_PANTALLA = 'resta_pantalla_completa';

// El iPhone no deja poner una página en pantalla completa: el botón no hacía
// nada. Ahí se consigue con Compartir → «Agregar a inicio».
if (!document.fullscreenEnabled) {
  $('boton-pantalla-completa').hidden = true;
  $('boton-pantalla-completa-pin').hidden = true;
}

function alternarPantallaCompleta() {
  if (document.fullscreenElement) {
    try { localStorage.removeItem(LLAVE_PANTALLA); } catch { /* da igual */ }
    document.exitFullscreen();
  } else {
    try { localStorage.setItem(LLAVE_PANTALLA, '1'); } catch { /* da igual */ }
    document.documentElement.requestFullscreen().catch(() => {});
  }
}
$('boton-pantalla-completa').addEventListener('click', alternarPantallaCompleta);
$('boton-pantalla-completa-pin').addEventListener('click', alternarPantallaCompleta);

// La pantalla completa se pierde al recargar o al apagarse la tablet, y el
// navegador sólo deja volver a entrar en respuesta a un toque. Así que si
// esta tablet la tenía puesta, el PRIMER toque donde sea la recupera: el
// mesero toca su primera tecla del PIN y la pantalla ya está completa.
document.addEventListener('pointerdown', () => {
  try {
    if (localStorage.getItem(LLAVE_PANTALLA) && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  } catch { /* navegador sin permiso: se queda como está */ }
});

$('boton-salir').addEventListener('click', salir);
$('boton-ir-carta').addEventListener('click', () => {
  // Se entra limpio: el aviso de la vez pasada no tiene por qué seguir ahí.
  limpiarResultadoCarta();
  cargarCarta();
  ir('carta');
});
$('boton-ir-mesas').addEventListener('click', volverAMesas);

async function arrancar() {
  // El logo de ONCE, dibujado. No es un archivo: no hay nada que se pueda
  // perder ni que se vea borroso en una pantalla grande.
  $('logo-lateral').innerHTML = LOGO_COLOR;

  // La pantalla del PIN se enseña ANTES de preguntarle nada al servidor.
  // Si la red anda mal, lo peor que se ve es el teclado unos segundos antes
  // de que entre la sesión guardada; lo que nunca se vuelve a ver es una
  // pantalla vacía y muda mientras una llamada se atora.
  ir('pin');

  // Señal para el vigilante de index.html: la aplicación sí llegó a arrancar.
  globalThis.__restaArranco = true;

  revisar();

  try {
    const { ajustes } = await api.ajustes();
    if (ajustes['negocio.nombre']) {
      estado.negocio = ajustes['negocio.nombre'];
      $('nombre-negocio').textContent = estado.negocio;
      document.title = estado.negocio + ' — RESTA 3.0';
    }
  } catch { /* si falla, se queda el nombre de fábrica */ }

  const paseAlAbrir = paseGuardado();
  try {
    const quien = await api.quienSoy();
    // Con el WiFi lento, alguien puede teclear su PIN antes de que llegue esta
    // respuesta. Esa persona YA entró: lo que diga de antes no cuenta.
    if (estado.usuario || paseGuardado() !== paseAlAbrir) return;
    estado.hayUsuarios = quien.hayUsuarios;

    // Si la tablet ya tenía pase guardado y sigue sirviendo, entra directo:
    // el mesero no teclea su PIN cada vez que se recarga la pantalla.
    if (quien.usuario) {
      await entrar(quien);
      return;
    }
  } catch { /* sin conexión: la barra roja ya lo está avisando */ }

  if (estado.usuario || paseGuardado() !== paseAlAbrir) return;
  guardarPase(null);
  // Si resultó ser una instalación nueva, la misma pantalla del PIN cambia
  // sola al formulario de crear al administrador. Si no, no se vuelve a
  // pintar: borraría los números que alguien ya lleva tecleados.
  if (estado.vista === 'pin' && !estado.hayUsuarios) pintarPin();
}

arrancar();
