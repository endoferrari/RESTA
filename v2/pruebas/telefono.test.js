/**
 * PRUEBAS · RESTA EN EL TELÉFONO
 * ─────────────────────────────────────────────────────────────────────────────
 * Rosendo, 24-dic-2026, desde un iPhone: «no puedo ver la barra lateral ni
 * cómo regresar». El menú iba arriba, ocupaba media pantalla y se perdía al
 * bajar. El recorrido con el dedo se hizo en un navegador del tamaño del
 * iPhone; aquí se cuida que nadie quite lo que lo hace funcionar.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const url = (ruta) => new URL(`../${ruta}`, import.meta.url);
const leer = (ruta) => readFileSync(url(ruta), 'utf8');
const html = leer('cliente/index.html');
const movil = leer('cliente/css/movil.css');

test('la barra de abajo existe, va fija y trae «Atrás» y el menú', () => {
  for (const id of ['movil-atras', 'movil-mesas', 'movil-canchas', 'movil-corte', 'movil-menu']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.match(movil, /#barra-movil \{\s*position: fixed/);
});

test('las medidas del teléfono mandan: su hoja de estilos es la última', () => {
  const hojas = [...html.matchAll(/href="\/css\/([a-z]+)\.css"/g)].map((m) => m[1]);
  assert.equal(hojas.at(-1), 'movil');
});

test('se respeta el hueco de la cámara y la raya de abajo del iPhone', () => {
  assert.match(html, /viewport-fit=cover/);
  assert.match(movil, /safe-area-inset-top/);
  assert.match(movil, /safe-area-inset-bottom/);
});

test('ninguna casilla mide menos de 16 px: el iPhone acercaría la pantalla', () => {
  assert.match(movil, /select, textarea \{ font-size: 16px !important/);
});

test('ninguna rejilla obliga a la página a ser más ancha que el teléfono', () => {
  // `minmax(380px, 1fr)` en las tablas de los grupos medía más que el iPhone.
  for (const hoja of readdirSync(url('cliente/css'))) {
    const mala = leer(`cliente/css/${hoja}`).match(/auto-fi(?:ll|t), minmax\((\d+)px/g) ?? [];
    for (const m of mala) assert.ok(Number(m.match(/(\d+)px/)[1]) < 210, `${hoja}: ${m} — usa minmax(min(…, 100%), 1fr)`);
  }
});

test('todas las pantallas tienen cómo regresar', () => {
  const pantallas = [...html.matchAll(/<section id="pantalla-([a-z]+)"[\s\S]*?<\/section>/g)];
  assert.ok(pantallas.length >= 12);
  for (const [todo, nombre] of pantallas) {
    if (['pin', 'mesas', 'canchas', 'clientes'].includes(nombre)) continue; // mesas es la raíz; las otras lo pintan solas
    assert.match(todo, /id="volver-/, nombre);
  }
  assert.match(leer('cliente/js/navegacion.js'), /popstate/, 'el gesto de regresar no se sale de RESTA');
});

test('el icono de la pantalla de inicio del iPhone es un PNG de 180', () => {
  assert.match(html, /apple-touch-icon" href="\/icono-iphone\.png"/);
  const png = readFileSync(url('cliente/icono-iphone.png'));
  assert.equal(png.readUInt32BE(16), 180);
  assert.equal(png.readUInt32BE(20), 180);
});

test('donde no hay pantalla completa (iPhone) no se ofrece el botón', () => {
  assert.match(leer('cliente/js/app.js'), /if \(!document\.fullscreenEnabled\)/);
});
