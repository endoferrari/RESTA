/**
 * SERVIDOR · RED LOCAL
 * ─────────────────────────────────────────────────────────────────────────────
 * Averigua con qué dirección deben entrar las tablets.
 *
 * Esto resuelve una molestia real: nadie sabe cuál es la IP de la laptop,
 * y cuando el router se la cambia, todas las tablets dejan de conectar sin
 * explicación. RESTA la muestra en pantalla y avisa cuando cambió.
 */

import { networkInterfaces, hostname } from 'node:os';
import { PUERTO } from './config.js';

/*
 * ¿Este adaptador es de mentira?
 *
 * Windows crea tarjetas de red VIRTUALES que no llevan a ningún lado fuera de
 * la laptop: las de VMware y VirtualBox, las de Hyper-V y WSL («vEthernet»),
 * las de las VPN (TAP, WireGuard, Tailscale, ZeroTier…). Casi todas tienen
 * direcciones que parecen de un WiFi de local (192.168.56.1, 172.29.x), así
 * que antes podían salir como LA dirección para las tablets: el QR apuntaba
 * a un sitio al que ninguna tablet llega, y no se entendía por qué.
 *
 * Se reconocen por el nombre y, como Windows a veces les pone «Ethernet 2»,
 * también por el principio de su MAC, que es de cada fabricante.
 */
const NOMBRE_VIRTUAL = new RegExp([
  '^docker', '^br-', '^veth', '^virbr', '^lo$', '^lo\\d', 'loopback', 'pseudo-interface',
  'vmware', 'vmnet', 'virtualbox', 'vbox', 'host-only', 'hyper-v', 'vethernet', '\\bwsl\\b',
  '\\btap\\b', 'tap-windows', '\\btun\\d*\\b', 'vpn', 'wireguard', 'wintun', 'tailscale',
  'zerotier', 'hamachi', 'nordlynx', 'forti', 'anyconnect', 'globalprotect', 'pangp',
  'npcap', 'bluetooth', 'local area connection\\*', 'conexi[oó]n de [aá]rea local\\*',
].join('|'), 'i');

const MAC_VIRTUAL = [
  '00:50:56', '00:0c:29', '00:05:69', '00:1c:14',   // VMware
  '0a:00:27', '08:00:27',                           // VirtualBox
  '00:15:5d',                                       // Hyper-V y WSL
  '00:1c:42',                                       // Parallels
  '02:42:',                                         // Docker
  '00:ff:',                                         // TAP-Windows (OpenVPN y otras VPN)
];

/** El WiFi o el cable de siempre, por su nombre (en inglés y en español). */
const NOMBRE_DE_VERDAD = /wi-?fi|wlan|wireless|inal[aá]mbric|ethernet|^eth\d|^en[ops]?\d|^wl/i;

export function esAdaptadorVirtual(nombre, mac) {
  if (NOMBRE_VIRTUAL.test(String(nombre ?? ''))) return true;
  const m = String(mac ?? '').toLowerCase();
  return MAC_VIRTUAL.some((prefijo) => m.startsWith(prefijo));
}

/**
 * Qué tan buena es una dirección para dársela a las tablets (menos es mejor).
 *   0 · el WiFi o el cable de verdad, con dirección de local
 *   1 · otro adaptador de verdad con dirección de local
 *   2 · uno de verdad con dirección pública
 *   3 · uno virtual (VMware, VPN…): sólo si no hay nada más
 *   4 · 169.254.x: el router no le dio dirección; no sirve para nada
 *
 * Preferir no es descartar: una laptop que corre DENTRO de una máquina
 * virtual tiene una tarjeta con MAC de VMware y es la de verdad. Si es lo
 * único que hay, se enseña.
 */
function rango({ interfaz, mac, ip, esPrivada }) {
  if (/^169\.254\./.test(ip)) return 4;
  if (esAdaptadorVirtual(interfaz, mac)) return 3;
  if (!esPrivada) return 2;
  return NOMBRE_DE_VERDAD.test(interfaz) ? 0 : 1;
}

/**
 * Devuelve las direcciones por las que se puede entrar a RESTA desde la red,
 * la mejor primero. Descarta la interna (127.0.0.1) y deja al final las de
 * los adaptadores virtuales.
 */
export function direccionesLocales() {
  const encontradas = [];
  const interfaces = networkInterfaces();

  for (const [nombre, lista] of Object.entries(interfaces)) {
    if (!lista) continue;

    for (const dir of lista) {
      // Node 18.0–18.3 decía 4 en vez de 'IPv4'.
      if (dir.family !== 'IPv4' && dir.family !== 4) continue;
      if (dir.internal) continue;
      encontradas.push({
        interfaz: nombre,
        ip: dir.address,
        url: `http://${dir.address}:${PUERTO}`,
        // Las 192.168.x / 10.x / 172.16-31.x son las típicas de un WiFi de local
        esPrivada: /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(dir.address),
        mac: dir.mac,
      });
    }
  }

  // La mejor primero. A igual rango se respeta el orden en que Windows las
  // da (el sort de JavaScript no revuelve los empates).
  const conRango = encontradas.map((d) => ({ d, r: rango(d) }));
  conRango.sort((a, b) => a.r - b.r);
  return conRango.map(({ d: { mac, ...resto }, r }) => ({ ...resto, virtual: r >= 3 }));
}

/** La dirección que hay que darle a los meseros. null si no hay red. */
export function direccionPrincipal() {
  return direccionesLocales()[0] ?? null;
}

/** Resumen para mostrar en pantalla y en la bitácora. */
export function resumenRed() {
  const principal = direccionPrincipal();
  return {
    equipo: hostname(),
    puerto: PUERTO,
    principal,
    todas: direccionesLocales(),
    hayRed: Boolean(principal),
  };
}
