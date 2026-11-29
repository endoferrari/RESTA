/**
 * ESCRITORIO · PUENTE SEGURO
 * ─────────────────────────────────────────────────────────────────────────────
 * El único punto de contacto entre la pantalla y Windows.
 *
 * La pantalla NO tiene acceso al sistema de archivos ni a nada de la máquina.
 * Sólo puede llamar a lo que expongamos aquí, a propósito. Así, aunque la
 * misma pantalla se abra en la tablet de un mesero, no hay diferencia de
 * permisos: las dos hablan con el servidor y nada más.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('resta', {
  /** true cuando la pantalla corre dentro de la ventana de la caja */
  esCaja: true,

  /** Versión de la aplicación instalada */
  version: () => ipcRenderer.invoke('resta:version'),

  /**
   * WhatsApp Web en un panel a la derecha de la ventana (para las retas).
   * `alternar()` lo abre o lo esconde; devuelve { abierto, ancho } para que
   * la pantalla se recorra y no quede nada tapado.
   */
  whatsapp: {
    alternar: (abrir) => ipcRenderer.invoke('resta:whatsapp', abrir),
    alCambiarAncho: (fn) => ipcRenderer.on('resta:whatsapp-ancho', (_e, ancho) => fn(ancho)),
  },
});
