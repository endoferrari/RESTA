/**
 * SERVIDOR · ARRANQUE
 * ─────────────────────────────────────────────────────────────────────────────
 * El corazón de RESTA. Levanta el servidor que atiende a la caja y a las
 * tablets, abre la base de datos y se apaga limpio cuando se lo piden.
 *
 * Se puede correr solo (para desarrollo):   npm run servidor
 * O dentro de la ventana de Windows:        npm run dev
 */

import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import Fastify from 'fastify';
import estaticos from '@fastify/static';
import websocket from '@fastify/websocket';

import { PUERTO, DIRECCION, VERSION, ES_DESARROLLO } from './config.js';
import { resumenRed } from './red.js';
import { abrirBase, cerrarBase } from '../datos/conexion.js';
import { RAIZ, RUTA_BASE } from '../datos/rutas-datos.js';
import { registrarRutasSalud } from './rutas/salud.js';
import { registrarRutasMenu } from './rutas/menu.js';
import { registrarRutasSesion } from './rutas/sesion.js';
import { registrarRutasCuentas } from './rutas/cuentas.js';
import { registrarRutasCobro } from './rutas/cobro.js';
import { registrarRutasImpresion } from './rutas/impresion.js';
import { registrarRutasTurnos } from './rutas/turnos.js';
import { registrarRutasConfiguracion } from './rutas/configuracion.js';
import { registrarRutasAlmacen } from './rutas/almacen.js';
import { registrarRutasCanchas, arrancarRelojDeCanchas } from './rutas/canchas.js';
import { registrarRutasRetas } from './rutas/retas.js';
import { registrarRutasTorneos } from './rutas/torneos.js';
import { registrarRutasRanking } from './rutas/ranking.js';
import { registrarRutasClientes } from './rutas/clientes.js';
import {
  arrancarRespaldoAutomatico, detenerRespaldoAutomatico, respaldarAhora, RESPALDO_CADA_MINUTOS,
} from '../datos/respaldo.js';
import { cerrarSesionesSinUso, horasParaPedirPin } from '../datos/repos/usuarios.js';
import { anotarEvento } from '../datos/repos/eventos.js';
import { alCambiarEstado } from '../impresion/index.js';
import { alAvanzarLaDescarga } from './actualizaciones.js';
import { registrarTiempoReal, avisarATodos } from './tiempo-real.js';
import { limpiarFoliosViejos } from './idempotencia.js';

const AQUI = dirname(fileURLToPath(import.meta.url));
const DIR_CLIENTE = join(AQUI, '..', 'cliente');
const DIR_NUCLEO = join(AQUI, '..', 'nucleo');

/**
 * ¿Este error es un aviso escrito para la persona, o una falla de verdad?
 *
 * Los repos de cuentas, cobro, turnos, almacén y carta avisan con un
 * `new Error('Escribe por qué se cancela la cuenta.')` simple, sin código.
 * Antes, todo error sin `statusCode` salía como 500 y la caja leía «Algo
 * falló en el servidor» justo cuando RESTA tenía algo útil que decirle
 * (p. ej. al cobrar en efectivo con menos de lo que falta).
 *
 * Una falla de programación nunca es un `Error` simple: es `TypeError`,
 * `ReferenceError`, `SqliteError`… (otra clase), o trae `.code` (los del
 * sistema: ENOENT, EADDRINUSE…). Ésas siguen saliendo como 500, sin enseñar
 * detalles internos.
 */
export function esAvisoParaLaPersona(error) {
  return Boolean(error)
    && Object.getPrototypeOf(error) === Error.prototype
    && error.code === undefined
    && typeof error.message === 'string'
    && error.message.trim() !== '';
}

export async function crearServidor() {
  const app = Fastify({
    logger: ES_DESARROLLO
      ? { transport: undefined, level: 'warn' }
      : { level: 'error' },
    // Si una tablet manda algo enorme, lo cortamos. Un pedido no pesa 1 MB.
    bodyLimit: 1_048_576,
    // Al apagar, las conexiones que sigan abiertas se cortan en vez de
    // esperarlas: si una tablet se quedó a media petición, RESTA no se puede
    // quedar eternamente «cerrándose» — sobre todo cuando el instalador de
    // la actualización está esperando afuera a que suelte los archivos.
    forceCloseConnections: true,
  });

  // ── Errores: nunca dejamos que un error tumbe el servidor ──────────────
  app.setErrorHandler((error, peticion, respuesta) => {
    const codigo = error.statusCode && error.statusCode < 500
      ? error.statusCode
      : (esAvisoParaLaPersona(error) ? 400 : 500);
    if (codigo >= 500) {
      console.error(`✗ Error en ${peticion.method} ${peticion.url}:`, error.message);
    }
    const cuerpo = {
      ok: false,
      error: codigo >= 500 ? 'Algo falló en el servidor' : error.message,
    };

    // Cuando dos meseros tocan la misma cuenta, además del aviso se manda la
    // cuenta como está AHORA, para que la pantalla se corrija sola en vez de
    // dejar a la persona mirando datos viejos.
    if (error.cuenta) cuerpo.cuenta = error.cuenta;

    respuesta.code(codigo).send(cuerpo);
  });

  app.setNotFoundHandler((peticion, respuesta) => {
    // Las rutas del API responden JSON; cualquier otra cosa devuelve la app
    // (para que funcionen las direcciones internas del cliente).
    if (peticion.url.startsWith('/api/')) {
      // El mensaje dice qué hacer, no sólo qué falló. Este error aparece
      // sobre todo cuando la pantalla ya tiene una parte nueva y el servidor
      // todavía no: la pantalla se lee del disco en cada recarga, pero el
      // servidor sólo al arrancar. Decir «esa ruta no existe» dejaba a
      // cualquiera sin saber qué hacer.
      return respuesta.code(404).send({
        ok: false,
        error: 'Esa parte del sistema no está disponible. ' +
               'Si acabas de actualizar RESTA, ciérralo y vuelve a abrirlo.',
      });
    }
    return respuesta.sendFile('index.html');
  });

  await app.register(websocket);

  // maxAge 0: cada pantalla pregunta «¿cambió este archivo?» antes de usar
  // su copia. Sin esto, tras actualizar RESTA las tablets se quedaban DÍAS
  // enseñando la versión vieja que tenían guardada, sin los botones nuevos.
  // En la red del local esa pregunta cuesta milisegundos y casi siempre se
  // contesta «usa la que tienes» sin volver a mandar nada.
  await app.register(estaticos, { root: DIR_CLIENTE, prefix: '/', maxAge: 0 });

  // El núcleo también se sirve al navegador. NO es para que el cliente calcule
  // cobros —eso lo decide siempre el servidor—, sino para que el formato del
  // dinero y el submenú del mesero salgan del MISMO archivo en la pantalla y
  // en la caja. Si estuvieran duplicados, un día mostrarían cosas distintas.
  await app.register(estaticos, {
    root: DIR_NUCLEO,
    prefix: '/nucleo/',
    maxAge: 0,                   // mismo motivo que arriba
    decorateReply: false,        // ya lo decoró el registro de arriba
  });

  registrarRutasSalud(app);
  registrarRutasMenu(app);
  registrarRutasSesion(app);
  registrarRutasCuentas(app);
  registrarRutasCobro(app);
  registrarRutasImpresion(app);
  registrarRutasTurnos(app);
  registrarRutasConfiguracion(app);
  registrarRutasAlmacen(app);
  registrarRutasCanchas(app);
  registrarRutasRetas(app);
  registrarRutasTorneos(app);
  registrarRutasRanking(app);
  registrarRutasClientes(app);
  registrarTiempoReal(app);

  // El reloj de las canchas: cada 30 s pone al día lo que se debe de cancha
  // y avisa a todas las pantallas cuando alguien cumple la hora o la media.
  const reloj = arrancarRelojDeCanchas();
  app.addHook('onClose', async () => clearInterval(reloj));

  // Los folios de cada acción (`X-Folio-Operacion`) se guardan con su
  // resultado entero —la cuenta completa, unos 2 KB— para contestar igual si
  // la misma petición llega repetida. Un reintento llega en segundos, pero
  // `limpiarFoliosViejos()` nunca se llamaba: la base crecía ~2 KB por cada
  // cerveza anotada, para siempre, y cada respaldo automático copiaba todo
  // eso. Se limpia al arrancar y luego cada 6 horas (deja los de 3 días).
  const limpiarFolios = () => {
    try { limpiarFoliosViejos(); } catch { /* limpiar es de lujo; atender no */ }
  };
  limpiarFolios();
  const relojFolios = setInterval(limpiarFolios, 6 * 60 * 60 * 1000);
  relojFolios.unref?.();
  app.addHook('onClose', async () => clearInterval(relojFolios));

  // «Pedir el PIN otra vez después de N horas sin usar la tablet»
  // (Configuración → Quién entra, apagado de fábrica). Encendido, se revisa
  // al arrancar y cada 10 minutos: con 4 horas como lo más corto, diez
  // minutos de más no los nota nadie, y revisar es una consulta de nada.
  // Si la laptop estuvo apagada toda la noche, al prender ya se cierran las
  // de ayer.
  const vencerSesiones = () => {
    try {
      const cerradas = cerrarSesionesSinUso();
      if (cerradas > 0) {
        anotarEvento({ tipo: 'sesion.vencer', detalle: { cerradas, horas: horasParaPedirPin() } });
        // Las tablets cuyo pase se acaba de cerrar se van al PIN ya, sin
        // esperar a que alguien toque y le salga «tu sesión terminó».
        avisarATodos('sesiones.cerradas');
      }
    } catch { /* revisar es de lujo; atender no */ }
  };
  vencerSesiones();
  const relojSesiones = setInterval(vencerSesiones, 10 * 60 * 1000);
  relojSesiones.unref?.();
  app.addHook('onClose', async () => clearInterval(relojSesiones));

  // El foquito de la impresora se enciende y se apaga solo en todas las
  // pantallas: quien esté en la caja se entera de que falta papel sin tener
  // que ir a ver la impresora.
  alCambiarEstado((estado) => avisarATodos('impresion.estado', { estado }));

  // La barra de la actualización avanza sola en todas las pantallas. Bajar
  // 100 MB por el WiFi del bar tarda; sin ver una barra moverse, cualquiera
  // supone que se atoró y le da otra vez al botón.
  alAvanzarLaDescarga((avance) => avisarATodos('actualizacion.avance', { avance }));

  return app;
}

export async function arrancar() {
  console.log('');
  console.log('  ╭──────────────────────────────────────────╮');
  console.log('  │  RESTA · Punto de venta                  │');
  console.log(`  │  versión ${VERSION.padEnd(31)}│`);
  console.log('  ╰──────────────────────────────────────────╯');
  console.log('');

  console.log('▸ Base de datos');
  console.log(`   carpeta: ${RAIZ}`);
  abrirBase();
  console.log(`   archivo: ${RUTA_BASE}`);

  // Copia de seguridad cada media hora, mientras RESTA esté prendido.
  arrancarRespaldoAutomatico();
  console.log(`   respaldo automático: cada ${RESPALDO_CADA_MINUTOS} minutos`);

  const app = await crearServidor();
  await app.listen({ port: PUERTO, host: DIRECCION });

  const red = resumenRed();
  console.log('');
  console.log('▸ RESTA está funcionando');
  console.log(`   en esta computadora ... http://localhost:${PUERTO}`);
  if (red.hayRed) {
    console.log(`   para las tablets ...... ${red.principal.url}`);
  } else {
    console.log('   ⚠️  Sin red: las tablets no van a poder conectarse.');
  }
  console.log('');
  console.log('   (Ctrl+C para detener)');
  console.log('');

  return app;
}

/** Apaga todo en orden: primero deja de aceptar peticiones, luego cierra la base. */
export async function detener(app) {
  console.log('\n▸ Cerrando RESTA…');
  try {
    if (app) await app.close();
    console.log('   servidor detenido');
  } catch (e) {
    console.error('   el servidor no cerró limpio:', e.message);
  }
  detenerRespaldoAutomatico();

  // Un último respaldo antes de apagar. Si algo le pasa a la laptop mientras
  // está apagada, la copia ya está hecha.
  try {
    const r = await respaldarAhora('al-apagar');
    console.log(`   respaldo guardado: ${r.archivo}`);
  } catch (e) {
    console.error('   no se pudo respaldar al apagar:', e.message);
  }

  cerrarBase();
  console.log('   base de datos cerrada correctamente');
}

/**
 * Windows se está apagando (o reiniciando, o cerrando la sesión).
 *
 * Electron NO avisa `before-quit` en un apagado de Windows, así que
 * `detener()` nunca corría: ni el último respaldo ni el cierre de la base.
 * Aquí se hace lo único que da tiempo, y sin esperar nada: en cuanto la
 * ventana le contesta a Windows, Windows puede matar el proceso en cualquier
 * momento, y un `await` a medias no termina nunca.
 *
 *  · Se para el reloj del respaldo, para que no empiece una copia que se
 *    quedaría cortada a la mitad.
 *  · Se cierra la base: el WAL entra al archivo principal y `resta.db` queda
 *    completo por sí solo. El respaldo de al apagar NO se hace —es asíncrono
 *    y no alcanzaría—; el último automático tiene, a lo mucho, media hora.
 *
 * Se puede llamar dos veces: la segunda no hace nada.
 */
export function cerrarAlApagarWindows() {
  try { detenerRespaldoAutomatico(); } catch { /* sigue */ }
  try { cerrarBase(); } catch { /* ya no hay a quién avisarle */ }
}

// ── Si este archivo se ejecuta directamente (npm run servidor) ────────────
const ejecutadoDirecto =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (ejecutadoDirecto) {
  const app = await arrancar();

  let cerrando = false;
  const salir = async () => {
    if (cerrando) return;
    cerrando = true;
    await detener(app);
    process.exit(0);
  };

  process.on('SIGINT', salir);
  process.on('SIGTERM', salir);

  // Si algo truena sin que nadie lo atrape, lo anotamos pero NO nos caemos:
  // en un bar, que el punto de venta se cierre solo es peor que un error.
  process.on('uncaughtException', (e) => {
    console.error('✗ Error no atrapado (RESTA sigue funcionando):', e);
  });
  process.on('unhandledRejection', (e) => {
    console.error('✗ Promesa rechazada sin atender (RESTA sigue funcionando):', e);
  });
}
