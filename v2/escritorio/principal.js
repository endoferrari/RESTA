/**
 * ESCRITORIO · VENTANA DE WINDOWS
 * ─────────────────────────────────────────────────────────────────────────────
 * Esto es lo que ve la persona en la caja: una ventana limpia, sin barras de
 * navegador, que además lleva el servidor adentro.
 *
 * Lo que resuelve, además de mostrar la app:
 *  · Que RESTA no se abra dos veces (dos servidores en el mismo puerto = caos)
 *  · Que la laptop NO se duerma mientras el bar está abierto
 *  · Un icono junto al reloj para minimizar sin cerrar
 *  · Cerrar la base de datos correctamente al apagar
 */

import { app, BrowserWindow, WebContentsView, Tray, Menu, dialog, shell, clipboard, powerSaveBlocker, ipcMain } from 'electron';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { arrancar, detener, cerrarAlApagarWindows } from '../servidor/index.js';
import { PUERTO } from '../servidor/config.js';
import { existsSync } from 'node:fs';
import { ID_WINDOWS, NOMBRE, PUERTO_DE_LA_ANTERIOR } from '../datos/instalacion.js';
import { RAIZ, RUTA_BASE } from '../datos/rutas-datos.js';
import {
  buscarAnterior, carpetasPosibles, descartar, renglones, usarCopia,
} from '../datos/traer-de-la-anterior.js';
import { resumenRed } from '../servidor/red.js';
import { alPedirInstalar } from '../servidor/actualizaciones.js';

const AQUI = dirname(fileURLToPath(import.meta.url));

// El mismo nombre interno que el instalador le pone a los accesos directos.
// Sin esto, Windows no sabe que la ventana abierta y el icono del menú
// Inicio son el mismo programa: al anclarlo salen dos iconos, y los avisos
// del sistema no encuentran a quién pertenecen.
app.setAppUserModelId(ID_WINDOWS);

// Carpeta interna propia (candado de «una sola copia», sesión de WhatsApp).
// Con la misma que la RESTA anterior, el candado de abajo creería que ésta ya
// está abierta y no arrancaría. Tiene que ir ANTES del candado.
app.setName(NOMBRE);
app.setPath('userData', join(app.getPath('appData'), 'RESTA-3'));

let ventana = null;
let bandeja = null;
let servidor = null;
let bloqueoSuspension = null;
let cerrandoDeVerdad = false;

/* ── Una sola instancia ──────────────────────────────────────────────────
   Si alguien hace doble clic al icono con RESTA ya abierto, en vez de
   levantar un segundo servidor, traemos al frente el que ya está. */
const soyLaPrimera = app.requestSingleInstanceLock();

if (!soyLaPrimera) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!ventana) return;
    if (ventana.isMinimized()) ventana.restore();
    ventana.show();
    ventana.focus();
  });
}

function crearVentana() {
  ventana = new BrowserWindow({
    width: 1280,
    height: 820,
    // Con Windows al 150 % la pantalla de la laptop mide menos de 700 de alto:
    // un mínimo mayor metía el pie de RESTA debajo de la barra de tareas.
    minWidth: 900,
    minHeight: 540,
    title: `${NOMBRE} — Punto de venta`,
    // El .exe empaquetado ya trae el icono adentro, pero la ventana lo lleva
    // también por su cuenta: así sale bien aunque RESTA arranque solo al
    // prender la laptop (sin pasar por ningún acceso directo) o en desarrollo.
    icon: join(AQUI, process.platform === 'win32' ? 'icono.ico' : 'icono-256.png'),
    backgroundColor: '#f3f2ed',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(AQUI, 'precarga.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  ventana.loadURL(`http://localhost:${PUERTO}`);

  // Si el panel de WhatsApp está abierto, se acomoda cada vez que cambia el
  // tamaño de la ventana, y le avisa a RESTA cuánto espacio le deja.
  ventana.on('resize', () => {
    acomodarWhatsapp();
    if (whatsappAbierto) ventana.webContents.send('resta:whatsapp-ancho', anchoWhatsapp());
  });
  ventana.once('ready-to-show', () => {
    ventana.show();
    ventana.maximize();
  });

  // Los enlaces externos se abren en el navegador, no dentro de la caja
  ventana.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // La X minimiza a la bandeja en vez de cerrar. Para cerrar de verdad hay
  // que usar el menú del icono junto al reloj: evita apagar el punto de
  // venta sin querer a media noche del sábado.
  ventana.on('close', (evento) => {
    if (cerrandoDeVerdad) return;
    evento.preventDefault();
    ventana.hide();
  });

  // ── Cuando Windows se apaga, reinicia o cierra la sesión ──────────────
  // En un apagado de Windows, Electron NO avisa `before-quit`: el cierre
  // ordenado de abajo nunca corría, y la base se quedaba sin cerrar. Windows
  // les avisa a las ventanas (también a las escondidas, como ésta cuando la
  // ✕ la manda junto al reloj), y ahí se cierra lo que se pueda SIN esperar.
  if (process.platform === 'win32') {
    // La pregunta «¿me puedo apagar?». Se contesta que sí, siempre: frenar
    // el apagado (preventDefault) hace que Windows enseñe «RESTA impide que
    // se apague», y la persona termina forzándolo, que es peor. Además el
    // apagado todavía se puede cancelar aquí: no se toca nada.
    ventana.on('query-session-end', () => { /* que se apague */ });

    // Ya no tiene vuelta atrás. En cuanto esto termina, Windows puede matar
    // el proceso: sólo cabe lo que no espera nada.
    ventana.on('session-end', () => {
      try {
        cerrandoDeVerdad = 'listo';
        cerrarAlApagarWindows();
      } catch { /* apagándose, ya no hay a quién avisarle */ }
    });
  }
}

/* ── WhatsApp Web, pegado a la derecha ───────────────────────────────────
   Rosendo lo pidió el 29-nov-2026 para las retas: ver el chat del grupo y
   copiar de ahí sin andar con el teléfono en la mano.

   No se puede meter dentro de la página de RESTA: WhatsApp prohíbe que lo
   muestren adentro de otra página y sale en blanco. Lo que sí se puede es
   que la ventana de la caja lo muestre como un panel suyo, a la derecha.

   · Se escanea el QR UNA vez: la sesión se guarda aparte («persist:whatsapp»)
     y no se mezcla con nada de RESTA.
   · Se presenta como Chrome: con el nombre de Electron, WhatsApp contesta
     «actualiza tu navegador» y no deja entrar.
   · Esconderlo no cierra la sesión: el panel se quita de la vista pero sigue
     vivo, y al volver a abrirlo el chat está donde se dejó. */
let whatsapp = null;
let whatsappAbierto = false;

function anchoWhatsapp() {
  const { width } = ventana.getContentBounds();
  return Math.round(Math.min(640, Math.max(420, width * 0.38)));
}

function acomodarWhatsapp() {
  if (!whatsapp || !whatsappAbierto) return;
  const { width, height } = ventana.getContentBounds();
  const ancho = anchoWhatsapp();
  whatsapp.setBounds({ x: width - ancho, y: 0, width: ancho, height });
}

function alternarWhatsapp(abrir) {
  if (!ventana) return { abierto: false, ancho: 0 };
  const quiere = typeof abrir === 'boolean' ? abrir : !whatsappAbierto;
  if (quiere && !whatsapp) {
    whatsapp = new WebContentsView({
      webPreferences: { partition: 'persist:whatsapp', contextIsolation: true, nodeIntegration: false },
    });
    // Los enlaces que manden en el grupo se abren en el navegador, no aquí.
    whatsapp.webContents.setWindowOpenHandler(({ url }) => {
      shell.openExternal(url);
      return { action: 'deny' };
    });
    whatsapp.webContents.loadURL('https://web.whatsapp.com/', {
      userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`,
    });
  }
  if (quiere && !whatsappAbierto) {
    ventana.contentView.addChildView(whatsapp);
    whatsappAbierto = true;
    acomodarWhatsapp();
  } else if (!quiere && whatsappAbierto) {
    ventana.contentView.removeChildView(whatsapp);
    whatsappAbierto = false;
  }
  return { abierto: whatsappAbierto, ancho: whatsappAbierto ? anchoWhatsapp() : 0 };
}

ipcMain.handle('resta:whatsapp', (_e, abrir) => alternarWhatsapp(abrir));

/* Abrir el chat de UN cliente con el aviso ya escrito (Clientes → avisar).
   Se carga en el mismo panel —con la sesión ya escaneada— y caja sólo da
   «enviar». Nunca por el navegador: en la laptop del bar Windows perdió con
   qué abrir un enlace (25-ago-2026) y el botón no haría nada. Sólo se
   aceptan dígitos en el número: el texto va codificado y no puede cambiar
   a qué página se va. */
ipcMain.handle('resta:whatsapp-chat', (_e, numero, texto) => {
  const tel = String(numero ?? '').replace(/\D/g, '');
  if (tel.length < 8 || tel.length > 15) return { abierto: false };
  const r = alternarWhatsapp(true);
  // La pantalla de RESTA se recorre para no quedar tapada por el panel.
  ventana?.webContents.send('resta:whatsapp-ancho', r.ancho);
  whatsapp?.webContents.loadURL(`https://web.whatsapp.com/send?phone=${tel}&text=${encodeURIComponent(String(texto ?? '').slice(0, 4000))}`, {
    userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`,
  });
  return r;
});
ipcMain.handle('resta:version', () => app.getVersion());

function crearBandeja() {
  try {
    bandeja = new Tray(join(AQUI, 'icono-256.png'));
  } catch {
    return; // sin icono no pasa nada grave, la app funciona igual
  }

  const red = resumenRed();
  const direccion = red.hayRed ? red.principal.url : 'sin red';

  bandeja.setToolTip(`${NOMBRE} · ${direccion}`);
  bandeja.setContextMenu(Menu.buildFromTemplate([
    { label: `Tablets: ${direccion}`, enabled: false },
    { type: 'separator' },
    { label: `Abrir ${NOMBRE}`, click: () => { ventana?.show(); ventana?.focus(); } },
    {
      label: 'Copiar dirección para tablets',
      enabled: red.hayRed,
      click: () => clipboard.writeText(direccion),
    },
    { type: 'separator' },
    {
      label: `Cerrar ${NOMBRE}`,
      click: async () => {
        const r = await dialog.showMessageBox(ventana, {
          type: 'question',
          buttons: ['No, seguir abierto', 'Sí, cerrar'],
          defaultId: 0,
          cancelId: 0,
          title: `Cerrar ${NOMBRE}`,
          message: '¿Seguro que quieres cerrar el punto de venta?',
          detail: 'Las tablets van a dejar de funcionar hasta que lo vuelvas a abrir.',
        });
        if (r.response === 1) {
          cerrandoDeVerdad = true;
          app.quit();
        }
      },
    },
  ]));

  bandeja.on('double-click', () => { ventana?.show(); ventana?.focus(); });
}

app.whenReady().then(async () => {
  // Si RESTA ya estaba abierto, esta segunda copia NO levanta nada: la de
  // arriba ya recibió el aviso y se puso al frente.
  //
  // Sin esta línea, la segunda copia seguía adelante e intentaba levantar el
  // servidor en un puerto que ya estaba ocupado. El resultado era la ventana
  // roja de «RESTA no pudo arrancar · address already in use», que aparecía
  // cada vez que alguien le daba al acceso directo creyendo que RESTA estaba
  // cerrado — porque la ✕ no lo cierra, lo esconde junto al reloj. El
  // candado de una sola instancia estaba puesto desde el principio, pero
  // esta parte del arranque se le escapaba.
  if (!soyLaPrimera) return;

  try {
    if (!existsSync(RUTA_BASE) && !(await traerDatosDeLaAnterior())) { app.exit(0); return; }
  } catch (e) {
    dialog.showErrorBox(
      'No se pudieron copiar los datos',
      `${e.message}\n\nA la RESTA anterior no se le tocó nada. Vuelve a abrir ${NOMBRE} para intentarlo otra vez.`
    );
    app.exit(1);
    return;
  }

  try {
    servidor = await arrancar();
  } catch (e) {
    dialog.showErrorBox(
      `${NOMBRE} no pudo arrancar`,
      `${e.message}\n\n` +
      `Lo más común es que el puerto ${PUERTO} ya esté ocupado porque RESTA ` +
      `ya está abierto en otra ventana.`
    );
    app.quit();
    return;
  }

  // Que la laptop no se duerma mientras el bar está abierto
  bloqueoSuspension = powerSaveBlocker.start('prevent-app-suspension');

  crearVentana();
  crearBandeja();
  prepararLaActualizacion();
});

/** ¿Está abierta ahorita la RESTA anterior? */
async function anteriorAbierta() {
  try {
    const r = await fetch(`http://127.0.0.1:${PUERTO_DE_LA_ANTERIOR}/api/salud`,
      { signal: AbortSignal.timeout(1500) });
    return (await r.json())?.ok === true;
  } catch { return false; }
}

/**
 * LA PRIMERA VEZ: traerse una copia de todo lo de la RESTA anterior.
 *
 * Se pregunta con los números enfrente (cuántas cuentas, cuánto vendido, la
 * fecha de la última) porque es la única forma de que Rosendo compruebe a
 * simple vista que es SU información y no una base vieja olvidada.
 * Devuelve false si la persona prefiere no abrir todavía.
 */
async function traerDatosDeLaAnterior() {
  // Para la prueba automática en Windows, donde nadie puede tocar botones.
  const sinPreguntar = process.argv.includes('--copiar-sin-preguntar');
  let carpetas = carpetasPosibles({ propia: RAIZ });

  for (;;) {
    // Abierta se copia igual de bien, pero lo que se cobre allá después ya no
    // pasa para acá: mejor cerrarla antes que descubrirlo en el corte.
    if (!sinPreguntar && await anteriorAbierta()) {
      const { response } = await dialog.showMessageBox({
        type: 'warning', title: NOMBRE, noLink: true, defaultId: 0, cancelId: 2,
        buttons: ['Ya la cerré, revisar otra vez', 'Copiar así como está', 'Salir'],
        message: 'La RESTA anterior está abierta',
        detail: 'Ciérrala primero: icono junto al reloj → clic derecho → «Cerrar RESTA» (la ✕ sólo la esconde).\n\n' +
          'Lo que se anote o se cobre allá después de copiar NO va a aparecer aquí.',
      });
      if (response === 2) return false;
      if (response === 0) continue;
    }

    const encontradas = await buscarAnterior({ carpetas, propia: RAIZ });
    const elegida = encontradas[0];

    if (sinPreguntar) {
      if (!elegida) throw new Error('No encontré la RESTA anterior.');
      descartar(encontradas.slice(1));
      usarCopia({ elegida, propia: RAIZ });
      return true;
    }

    const { response } = await dialog.showMessageBox(elegida ? {
      type: 'question', title: NOMBRE, noLink: true, defaultId: 0, cancelId: 2,
      buttons: ['Sí, copiar todo', 'No es ésa, elegir carpeta…', 'Salir'],
      message: `Encontré tus datos en ${elegida.carpeta}`,
      detail: `${renglones(elegida.resumen).join('\n')}\n\n` +
        (elegida.resumen.turnoAbierto ? '⚠️ La caja está abierta allá. Aquí también va a quedar abierta.\n\n' : '') +
        '¿Los copio? La RESTA anterior se queda exactamente como está.',
    } : {
      type: 'warning', title: NOMBRE, noLink: true, defaultId: 0, cancelId: 2,
      buttons: ['Elegir carpeta…', 'Empezar vacía', 'Salir'],
      message: 'No encontré los datos de la RESTA anterior',
      detail: 'Elige la carpeta donde está el archivo «resta.db» (normalmente C:\\RESTA-V2).',
    });

    if (elegida && response === 0) {
      descartar(encontradas.slice(1));
      const { respaldo } = usarCopia({ elegida, propia: RAIZ });
      await dialog.showMessageBox({
        type: 'info', title: NOMBRE, buttons: ['Empezar'],
        message: 'Listo: ya está todo copiado',
        detail: 'Entra con el mismo PIN de siempre.\n\n' +
          `TABLETAS Y TELÉFONOS: la dirección nueva es\n${resumenRed().principal?.url ?? '(sin red ahorita)'}\n` +
          'En la pantalla del PIN abre «Revisiones» y escanea el código con cada uno. ' +
          'La dirección que tenían guardada abre la RESTA anterior.\n\n' +
          'IMPRESORA: quedó igual que en la anterior. Toca su foquito y luego «Imprimir prueba».\n\n' +
          `Además guardé una copia aparte de cómo estaba hoy:\n${respaldo}`,
      });
      return true;
    }

    descartar(encontradas);
    if (response === 2) return false;
    if (!elegida && response === 1) return true;

    const { filePaths } = await dialog.showOpenDialog({
      title: '¿Dónde está el archivo resta.db de la anterior?', properties: ['openDirectory'],
    });
    if (filePaths[0]) carpetas = [filePaths[0]];
  }
}

/**
 * CERRAR RESTA E INSTALAR LA VERSIÓN NUEVA.
 *
 * El servidor baja el instalador y lo verifica; lo único que hace falta de
 * este lado es abrirlo y apartarse, porque el instalador no puede reemplazar
 * archivos que RESTA tenga en uso.
 *
 * Se lanza por su RUTA y no como un enlace, y ahí está toda la gracia: en la
 * laptop del bar, Windows se quedó sin saber con qué abrir una página web
 * —desapareció Chrome— y eso dejó muerto al botón viejo, que le pedía al
 * navegador que bajara el archivo. Abrir un programa por su ruta no depende
 * de nada de eso.
 */
function prepararLaActualizacion() {
  alPedirInstalar(async (ruta) => {
    // Se abre como si la persona le hiciera doble clic en el Explorador
    // (shell.openPath), NO con spawn(). La diferencia importa: el instalador
    // necesita permiso de administrador, y spawn() no sabe pedirlo — Windows
    // lo rechazaba por dentro, la pregunta de administrador nunca aparecía,
    // y RESTA se quedaba congelado a medio cerrar con el instalador sin
    // abrir. Por este camino Windows enseña su pregunta de siempre
    // («¿Quieres permitir que esta aplicación haga cambios?») y de ahí
    // sigue la instalación normal.
    const problema = await shell.openPath(ruta);

    if (problema) {
      // También llega aquí si la persona contesta «No» a la pregunta de
      // administrador: entonces RESTA se queda abierto y no pasa nada.
      dialog.showErrorBox(
        'No se pudo abrir el instalador',
        `${problema}\n\nCierra RESTA y ábrelo a mano:\n${ruta}`
      );
      return;
    }

    cerrandoDeVerdad = true;
    app.quit();
  });
}

app.on('window-all-closed', () => { /* la bandeja mantiene la app viva */ });

let apagandose = false;

app.on('before-quit', (evento) => {
  if (cerrandoDeVerdad === 'listo') return;
  evento.preventDefault();

  // Si el apagado ya empezó, no se arranca dos veces: cerrar la base de
  // datos dos veces a la vez sí puede hacer daño.
  if (apagandose) return;
  apagandose = true;

  (async () => {
    if (bloqueoSuspension !== null && powerSaveBlocker.isStarted(bloqueoSuspension)) {
      powerSaveBlocker.stop(bloqueoSuspension);
    }

    // Con un límite de tiempo: si una tablet no suelta su conexión, RESTA
    // se cierra igual a los 8 segundos. Sin este límite se quedaba abierto
    // esperando para siempre — y con el instalador de la actualización
    // parado afuera, sin poder reemplazar los archivos de un programa que
    // sigue corriendo.
    try {
      await Promise.race([
        detener(servidor),
        new Promise((sigue) => setTimeout(sigue, 8000)),
      ]);
    } catch { /* apagándose, ya no hay a quién avisarle */ }

    cerrandoDeVerdad = 'listo';
    app.quit();
  })();
});
