/**
 * CLIENTE · MOVERSE EN EL TELÉFONO
 * ─────────────────────────────────────────────────────────────────────────────
 * Rosendo, 24-dic-2026, desde un iPhone: «no puedo ver la barra lateral ni
 * cómo regresar». El menú iba acostado arriba, se comía media pantalla y al
 * bajar se perdía de vista. Aquí vive la barra fija de abajo y su «Atrás».
 *
 * «Atrás» no lleva su propia cuenta de por dónde se pasó: aprieta el botón de
 * regresar que ya tiene cada pantalla. Así nunca hacen cosas distintas.
 *
 * Y el gesto de regresar del teléfono (deslizar desde la orilla, o la flecha
 * del navegador) hace lo mismo. RESTA es una sola página: sin esto, deslizar
 * el dedo se salía de RESTA a media cuenta.
 */

import { cerrarVentana } from './ui.js';

const $ = (id) => document.getElementById(id);

let vistaActual = () => 'pin';
let hayQueNavegar = () => false;

const seVe = (e) => Boolean(e && !e.disabled && e.getClientRects().length);

/** El botón «←» que se ve en la pantalla de ahora, si tiene. */
function botonDeRegresar() {
  const pantalla = $(`pantalla-${vistaActual()}`);
  if (!pantalla) return null;
  // Primero lo de más adentro: de una reta a Retas, y de Retas a donde se estaba.
  const adentro = [...pantalla.querySelectorAll(
    '[data-r="cancelar-nueva"], [data-t="cancelar-nuevo"], [data-r="volver"], [data-t="volver"], [data-accion-volver]')].find(seVe);
  if (adentro) return adentro;
  const suyo = [...pantalla.querySelectorAll('[id^="volver-"]')].find(seVe);
  if (suyo) return suyo;
  return vistaActual() === 'canchas' ? $('arranque-canchas') : null;
}

function menuAbierto() { return $('app').classList.contains('menu-abierto'); }

function abrirMenu(si) {
  $('app').classList.toggle('menu-abierto', si);
  $('movil-menu').setAttribute('aria-expanded', String(si));
  $('movil-menu').classList.toggle('activo', si);
  if (si) $('lateral').scrollTop = 0;
}

/** Un paso atrás: el menú, la ventanita o la pantalla, lo que esté encima. */
export function regresar() {
  if (menuAbierto()) return abrirMenu(false);
  if (document.querySelector('.fondo-ventana')) return cerrarVentana();
  botonDeRegresar()?.click();
}

/**
 * Se deja una «página» de más en el historial del navegador. El gesto de
 * regresar se gasta en ésa, RESTA da su paso atrás y se vuelve a poner.
 * En la pantalla del PIN no se pone: de ahí sí se puede salir.
 */
function ponerTope() {
  if (hayQueNavegar() && history.state?.resta !== 'dentro') history.pushState({ resta: 'dentro' }, '');
}

/** Pone al día la barra de abajo. La llama `ir()` cada vez que se cambia de pantalla. */
export function pintarNavegacion() {
  const v = vistaActual();
  abrirMenu(false);
  $('movil-canchas').hidden = $('arranque-canchas').hidden;
  $('movil-corte').hidden = $('boton-ir-corte').hidden;
  const donde = { mesas: 'mesas', cuenta: 'mesas', cobro: 'mesas', canchas: 'canchas', corte: 'corte', vendido: 'corte' }[v];
  for (const b of ['mesas', 'canchas', 'corte']) $(`movil-${b}`).classList.toggle('activo', b === donde);
  // En Mesas no hay a dónde regresar: se ve apagado, no desaparece, para que
  // los demás botones no cambien de lugar bajo el dedo.
  $('movil-atras').disabled = v === 'mesas';
  ponerTope();
}

export function iniciarNavegacion({ vista, hayQueNavegar: hay }) {
  vistaActual = vista;
  hayQueNavegar = hay;

  $('movil-atras').addEventListener('click', regresar);
  $('movil-mesas').addEventListener('click', () => $('boton-ir-mesas').click());
  $('movil-corte').addEventListener('click', () => $('boton-ir-corte').click());
  $('movil-canchas').addEventListener('click', () => {
    // El de arranque va y viene; éste siempre lleva a Canchas.
    if (vistaActual() !== 'canchas') $('arranque-canchas').click(); else abrirMenu(false);
  });
  $('movil-menu').addEventListener('click', () => abrirMenu(!menuAbierto()));
  $('fondo-menu').addEventListener('click', () => abrirMenu(false));
  // Cualquier cosa que se escoja en el menú lo cierra (aunque ya se esté ahí).
  $('lateral').addEventListener('click', (e) => { if (e.target.closest('button')) abrirMenu(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menuAbierto()) abrirMenu(false); });

  // Los botones de Canchas y del inventario pueden aparecer después de entrar.
  new MutationObserver(() => { $('movil-canchas').hidden = $('arranque-canchas').hidden; })
    .observe($('arranque-canchas'), { attributes: true, attributeFilter: ['hidden'] });
  // La luz de la impresora queda dentro del menú: si algo anda mal, se avisa en ☰.
  new MutationObserver(() => {
    const f = $('foquito');
    $('movil-menu').classList.toggle('con-aviso', !f.hidden && f.classList.contains('foquito-rojo'));
  }).observe($('foquito'), { attributes: true, attributeFilter: ['class', 'hidden'] });

  globalThis.addEventListener('popstate', () => {
    if (!hayQueNavegar()) return;
    regresar();
    ponerTope();
  });
}
