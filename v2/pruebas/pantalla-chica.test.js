/**
 * PRUEBAS · LA PANTALLA CHICA
 * ─────────────────────────────────────────────────────────────────────────────
 * El 23-dic-2026, recién instalada la 3.0 en la laptop del bar, el menú se
 * salía de su barra: «Configurar» cortado y la impresora, el nombre y «Salir»
 * ilegibles sobre el fondo claro. Windows va al 150 % y a RESTA le quedan unos
 * 620 px de alto; con «Lo vendido hoy» y «Clientes» el menú pide más de 950.
 *
 * El acomodo se mide en un navegador de verdad. Aquí sólo se cuida que nadie
 * quite, sin darse cuenta, lo que lo hace caber.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (ruta) => readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8');
const css = leer('cliente/css/pantallas.css');

test('la barra lateral se recorre si no cabe: nunca se sale de su fondo', () => {
  const regla = css.match(/\n#lateral \{([^}]*)\}/)[1];
  assert.match(regla, /overflow-y:\s*auto/);
});

test('hay un acomodo para laptops bajas y otro más apretado', () => {
  assert.match(css, /@media \(min-width: 821px\) and \(max-height: 1160px\) \{\s*#lateral \{/);
  assert.match(css, /@media \(min-width: 821px\) and \(max-height: 760px\) \{\s*#lateral \{/);
});

test('la ventana puede medir lo que mide la pantalla de la laptop al 150 %', () => {
  const alto = Number(leer('escritorio/principal.js').match(/minHeight:\s*(\d+)/)[1]);
  assert.ok(alto <= 620, `minHeight ${alto} mete el pie de RESTA debajo de la barra de tareas`);
});

test('quien teclea su PIN antes de que conteste la caja se queda adentro', () => {
  // La respuesta de «¿quién soy?» pedida al abrir llegaba tarde y borraba el
  // pase recién dado: «Tu sesión terminó» un segundo después de entrar.
  const arranque = leer('cliente/js/app.js').split('async function arrancar()')[1];
  const revisa = arranque.indexOf('paseGuardado() !== paseAlAbrir');
  assert.ok(revisa > 0 && revisa < arranque.indexOf('guardarPase(null)'));
});

test('al mesero no se le pinta un corte que no puede ver', () => {
  // Le salía «Cannot read properties of null (reading 'fondo')» al entrar.
  const cargar = leer('cliente/js/vistas/corte.js').split('async function cargarCorte()')[1];
  const permiso = cargar.indexOf("if (!puede('corte.ver')) return");
  assert.ok(permiso > 0 && permiso < cargar.indexOf('pintarCorte()'));
});
