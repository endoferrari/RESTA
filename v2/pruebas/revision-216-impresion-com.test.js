/**
 * PRUEBAS · EL PUERTO COM NO SE CORTA ANTES DE TIEMPO
 * ─────────────────────────────────────────────────────────────────────────────
 * El guion de PowerShell que escribe en el puerto COM tiene sus propias
 * esperas: abrir (con reintentos), escribir y esperar a que la radio se
 * vacíe. Si Node lo mata antes de que acabe, el ticket ya salió por la
 * impresora pero la cola lo da por fallido y lo vuelve a mandar: dos tickets
 * iguales y la caja cuadra mal a mano.
 *
 * El guion no se puede correr en Linux, así que se lee el texto: la suma de
 * sus esperas tiene que caber, con holgura, en el límite que le pone Node.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const salidas = readFileSync(join(AQUI, '..', 'impresion', 'salidas.js'), 'utf8');

test('el límite de Node al guion del puerto COM es mayor que todas sus esperas juntas', () => {
  const inicio = salidas.indexOf('New-Object System.IO.Ports.SerialPort');
  assert.ok(inicio > 0, 'encontré el guion del puerto COM');
  const resto = salidas.slice(inicio);

  const abrir = Number(resto.match(/\$limite = \[DateTime\]::UtcNow\.AddSeconds\((\d+)\)/)[1]);
  const escribir = Number(resto.match(/\$sp\.WriteTimeout = (\d+)/)[1]) / 1000;
  const vaciar = Number(resto.match(/\$limiteVaciado = \[DateTime\]::UtcNow\.AddSeconds\((\d+)\)/)[1]);
  const limiteNode = Number(resto.match(/timeout: (\d+)_?(\d*)/).slice(1).join('')) / 1000;

  // + 5 s para que PowerShell arranque y cierre el puerto.
  assert.ok(limiteNode >= abrir + escribir + vaciar + 5,
    `Node corta a los ${limiteNode} s y el guion puede tardar ${abrir + escribir + vaciar} s`);
});
