/**
 * PRUEBAS · RESTA 3.0 JUNTO A LA ANTERIOR, SIN TOCARLA
 * ─────────────────────────────────────────────────────────────────────────────
 * Lo que se vigila: que la 3.0 no herede la carpeta ni el puerto de la que ya
 * está instalada, que se traiga TODO, y que a la otra no le cambie ni un byte.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, existsSync, copyFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

import {
  carpetaDeDatos, puertoDeEscucha, CARPETA_WINDOWS, PUERTO_DE_FABRICA, PUERTO_DE_LA_ANTERIOR, ID_WINDOWS, NOMBRE,
} from '../datos/instalacion.js';
import { aplicarMigraciones } from '../datos/migrador.js';
import { buscarAnterior, carpetasPosibles, descartar, usarCopia } from '../datos/traer-de-la-anterior.js';

const V2 = join(dirname(fileURLToPath(import.meta.url)), '..');
const LUGAR = mkdtempSync(join(tmpdir(), 'resta-aparte-'));
after(() => rmSync(LUGAR, { recursive: true, force: true }));

let n = 0;
const carpeta = (nombre) => { const c = join(LUGAR, `${++n}-${nombre}`); mkdirSync(c, { recursive: true }); return c; };
const huella = (r) => createHash('sha256').update(readFileSync(r)).digest('hex');

/** Una RESTA con carta, una cuenta cobrada y otra sin pagar. */
function sembrar(dir, { creada = '2026-12-20 21:00:00' } = {}) {
  const bd = new Database(join(dir, 'resta.db'));
  bd.pragma('journal_mode = WAL');
  aplicarMigraciones(bd, { silencioso: true });
  bd.exec(`
    INSERT INTO usuarios (nombre, pin_hash, pin_salt, rol) VALUES ('Rosendo', 'x', 'y', 'admin');
  `);
  bd.exec("INSERT OR REPLACE INTO ajustes (clave, valor) VALUES ('impresora.modo', 'com'), ('impresora.com', 'COM3'), ('ticket.logo_raster', '{}')");
  const cuenta = bd.prepare('INSERT INTO cuentas (nombre, nombre_clave, estado, fecha, creada) VALUES (?, ?, ?, ?, ?)');
  const dia = creada.slice(0, 10);
  const { lastInsertRowid: id } = cuenta.run('Mesa 1', 'mesa 1', 'cobrada', dia, creada);
  cuenta.run('Mesa 2', 'mesa 2', 'abierta', dia, creada);
  bd.prepare(`INSERT INTO tickets (folio, cuenta_id, nombre, fecha, bruto, cortesias, consumo, descuento, subtotal, propina, total, articulos)
              VALUES (1, ?, 'Mesa 1', ?, 9000, 0, 9000, 0, 9000, 0, 9000, 2)`).run(id, dia);
  return bd;
}

test('instalada, NO obedece a RESTA_DATOS: en la laptop del bar apunta a los datos de la anterior', () => {
  const env = { RESTA_DATOS: 'C:\\RESTA-V2', RESTA_PUERTO: '8080' };
  assert.equal(carpetaDeDatos({ env, windows: true, instalada: true }), CARPETA_WINDOWS);
  assert.equal(puertoDeEscucha({ env, instalada: true }), PUERTO_DE_FABRICA);
  assert.equal(carpetaDeDatos({ env, windows: false, instalada: false }), 'C:\\RESTA-V2', 'en las pruebas sí manda');
});

test('para Windows es otro programa: ni nombre, ni ejecutable, ni carpeta, ni puerto de la anterior', () => {
  const { build } = JSON.parse(readFileSync(join(V2, 'package.json'), 'utf8'));
  assert.equal(build.appId, ID_WINDOWS);
  assert.notEqual(build.appId, 'mx.oncesociallounge.resta', 'con el mismo id, el instalador REEMPLAZA a la anterior');
  assert.equal(build.productName, NOMBRE);
  assert.equal(build.nsis.shortcutName, NOMBRE);
  assert.notEqual(build.win.executableName, 'RESTA');

  const nsh = readFileSync(join(V2, 'escritorio', 'instalador.nsh'), 'utf8')
    .split('\n').filter((l) => !l.trim().startsWith(';')).join('\n');
  assert.ok(nsh.includes(`localport=${PUERTO_DE_FABRICA}`));
  assert.ok(!nsh.includes(String(PUERTO_DE_LA_ANTERIOR)));
  assert.ok(nsh.includes(CARPETA_WINDOWS));
  assert.doesNotMatch(nsh, /C:\\RESTA(?!-3)/);
  assert.doesNotMatch(nsh, /name="RESTA punto de venta"/);
  assert.doesNotMatch(nsh, /Run" "RESTA"/);
});

test('cerrada: se copia todo y a la anterior no le cambia ni un byte ni le aparece un archivo', async () => {
  const vieja = carpeta('vieja'); const nueva = carpeta('nueva');
  sembrar(vieja).close();
  const antes = huella(join(vieja, 'resta.db')); const archivos = readdirSync(vieja);

  const [e] = await buscarAnterior({ carpetas: [vieja], propia: nueva });
  assert.deepEqual([e.resumen.cobradas, e.resumen.abiertas, e.resumen.vendido, e.resumen.usuarios], [1, 1, 9000, 1]);
  const { base, respaldo } = usarCopia({ elegida: e, propia: nueva });

  assert.equal(e.resumen.impresora, 'Bluetooth, puerto COM3');
  const copia = new Database(base, { readonly: true });
  assert.equal(copia.prepare("SELECT count(*) FROM ajustes WHERE clave IN ('impresora.modo', 'impresora.com', 'ticket.logo_raster')").pluck().get(), 3,
    'la impresora y el logo viajan con los datos');
  copia.close();

  assert.equal(huella(join(vieja, 'resta.db')), antes);
  assert.deepEqual(readdirSync(vieja), archivos);
  assert.equal(huella(base), huella(respaldo));
  assert.deepEqual(readdirSync(nueva).sort(), ['copia-de-la-anterior', 'resta.db'], 'no deja carpetas a medias');
  await assert.rejects(async () => usarCopia({ elegida: e, propia: nueva }), /no se copia nada encima/);
});

test('abierta: también se trae lo que todavía está en el -wal', async () => {
  const vieja = carpeta('viva'); const nueva = carpeta('nueva');
  const bd = sembrar(vieja);
  assert.ok(existsSync(join(vieja, 'resta.db-wal')));
  const antes = huella(join(vieja, 'resta.db'));
  const [e] = await buscarAnterior({ carpetas: [vieja], propia: nueva });
  assert.equal(e.resumen.cuentas, 2);
  assert.equal(huella(join(vieja, 'resta.db')), antes);
  bd.prepare("UPDATE cuentas SET motivo = 'sigue trabajando' WHERE id = 1").run();
  bd.close();
  descartar([e]);
});

test('se fue la luz: con un -wal huérfano tampoco se pierde lo último', async () => {
  const viva = carpeta('viva'); const muerta = carpeta('muerta'); const nueva = carpeta('nueva');
  const bd = sembrar(viva);
  for (const f of ['resta.db', 'resta.db-wal']) copyFileSync(join(viva, f), join(muerta, f));
  bd.close();
  const [e] = await buscarAnterior({ carpetas: [muerta], propia: nueva });
  assert.equal(e.resumen.cuentas, 2);
});

test('entre dos carpetas gana la del último movimiento, y una rota o vacía se descarta', async () => {
  const abandonada = carpeta('abandonada'); const buena = carpeta('buena');
  const rota = carpeta('rota'); const nueva = carpeta('nueva');
  sembrar(abandonada, { creada: '2026-08-25 20:00:00' }).close();
  sembrar(buena, { creada: '2026-12-23 23:00:00' }).close();
  const bd = new Database(join(rota, 'resta.db')); bd.exec('CREATE TABLE x (y)'); bd.close();
  const r = await buscarAnterior({ carpetas: [abandonada, rota, buena], propia: nueva });
  assert.deepEqual(r.map((e) => e.carpeta), [buena, abandonada]);
});

test('nunca se propone a sí misma como origen', () => {
  const yo = carpeta('yo'); sembrar(yo).close();
  assert.deepEqual(carpetasPosibles({ env: { RESTA_DATOS: yo }, propia: yo }), []);
});
