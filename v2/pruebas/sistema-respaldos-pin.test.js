/**
 * PRUEBAS · RESPALDOS CADA MEDIA HORA, EL PIN QUE SE VUELVE A PEDIR Y LO QUE
 *           QUEDABA PENDIENTE DEL SISTEMA (impresora, red, apagado)
 * ─────────────────────────────────────────────────────────────────────────────
 * Se corren con:   npm test
 *
 * Lo que pidió Rosendo el 30-nov-2026, y lo que la revisión de la 2.1.6 dejó
 * apuntado. Las pruebas de cada falla se escribieron ANTES del arreglo y
 * fallaban con el código de la 2.1.6; las pocas que dicen «como siempre»,
 * «va al final» o «se enseña igual» pasaban ya, y están para que el arreglo
 * no rompa lo que sí servía:
 *
 *   1. Respaldos: cada 30 minutos (eran cada hora) y que NADA pase de 30
 *      días. Con `respaldo.dias_a_guardar` en 0, en 90 o mal escrito, las
 *      copias se juntaban para siempre.
 *   2. El PIN: de fábrica no se vuelve a pedir (como siempre). Encendido, el
 *      servidor cierra las sesiones de las tablets que nadie ha tocado en N
 *      horas. Una tablet que sólo se refresca sola (Canchas pregunta cada
 *      30 s) no cuenta como «usada». Y al cambiarle el PIN a alguien se le
 *      cierran sus sesiones en las OTRAS tablets.
 *   3. Impresora por puerto COM: con el puerto vacío o escrito «COM 4», RESTA
 *      se negaba a imprimir sin preguntarle a Windows dónde está la
 *      impresora. Y el modo Windows (spooler) dejaba sus archivos temporales
 *      tirados para siempre.
 *   4. La dirección para las tablets: un adaptador de VMware, VirtualBox o
 *      de una VPN podía salir como «la» dirección, y ninguna tablet llega ahí.
 *   5. Al apagar Windows, RESTA no cerraba la base: Electron no avisa
 *      `before-quit` en un apagado de Windows.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync, rmSync, readFileSync, writeFileSync, utimesSync, readdirSync, mkdirSync,
  existsSync, chmodSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import os from 'node:os';
import { syncBuiltinESMExports } from 'node:module';
import { join, dirname, delimiter } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ_V2 = join(AQUI, '..');

// La carpeta se fija ANTES de importar nada del proyecto: `rutas-datos.js`
// la lee en cuanto se carga (ver pruebas/correr.js).
const CARPETA = mkdtempSync(join(tmpdir(), 'resta-sistema-pin-'));
process.env.RESTA_DATOS = CARPETA;

let con, rutas, usuarios, respaldo, ajustes, red, salidas;
let ADMIN, CAJA, MESERO, PASE_ADMIN;
let app = null;

before(async () => {
  con = await import('../datos/conexion.js');
  rutas = await import('../datos/rutas-datos.js');
  usuarios = await import('../datos/repos/usuarios.js');
  respaldo = await import('../datos/respaldo.js');
  ajustes = await import('../datos/repos/ajustes.js');
  red = await import('../servidor/red.js');
  salidas = await import('../impresion/salidas.js');

  con.abrirBase({ silencioso: true });
  ADMIN = usuarios.crearUsuario({ nombre: 'Rosendo', pin: '9999', rol: 'admin' });
  CAJA = usuarios.crearUsuario({ nombre: 'Lupita', pin: '2222', rol: 'caja' });
  MESERO = usuarios.crearUsuario({ nombre: 'Beto', pin: '3333', rol: 'mesero' });
  PASE_ADMIN = usuarios.abrirSesion(ADMIN.id, '10.0.0.1');
});

after(async () => {
  respaldo.detenerRespaldoAutomatico();
  if (app) await app.close();
  con.cerrarBase();
  rmSync(CARPETA, { recursive: true, force: true });
});

/** El servidor de verdad, sin abrir puerto: se le habla con `inject`. */
async function servidor() {
  if (!app) {
    const { crearServidor } = await import('../servidor/index.js');
    app = await crearServidor();
  }
  return app;
}

/** Una petición con el pase de una tablet. */
async function pedir(pase, method, url, payload, cabeceras = {}) {
  const s = await servidor();
  return s.inject({
    method, url,
    headers: {
      'x-pase': pase,
      'x-folio-operacion': `prueba-${Math.random().toString(36).slice(2)}`,
      ...(payload !== undefined ? { 'content-type': 'application/json' } : {}),
      ...cabeceras,
    },
    ...(payload !== undefined ? { payload } : {}),
  });
}

/** Hace como que esa tablet lleva `horas` sin que nadie la toque. */
function envejecer(pase, horas) {
  con.base()
    .prepare(`UPDATE sesiones SET ultimo_uso = datetime('now','localtime', ?) WHERE token = ?`)
    .run(`-${horas} hours`, pase);
}

const sigueAbierta = (pase) => usuarios.usuarioDeSesion(pase) !== null;

/* ══ 1. Respaldos ═════════════════════════════════════════════════════════ */

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;
const dd = (n) => String(n).padStart(2, '0');

/** Escribe un respaldo de mentira con la fecha que se le diga. */
function respaldoDeMentira(momento, motivo) {
  const d = new Date(momento);
  const marca = `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}` +
                `_${dd(d.getHours())}-${dd(d.getMinutes())}-${dd(d.getSeconds())}`;
  const ruta = join(rutas.DIR_RESPALDOS, `resta-${marca}_${motivo}.db`);
  writeFileSync(ruta, 'copia');
  utimesSync(ruta, d, d);
  return ruta;
}

function vaciarRespaldos() {
  rmSync(rutas.DIR_RESPALDOS, { recursive: true, force: true });
  mkdirSync(rutas.DIR_RESPALDOS, { recursive: true });
}

/** Corre `fn` anotando cada `setInterval` que se pida mientras tanto. */
async function anotandoRelojes(fn) {
  const real = globalThis.setInterval;
  const pedidos = [];
  globalThis.setInterval = (callback, ms, ...resto) => {
    pedidos.push({ callback, ms });
    return real(callback, ms, ...resto);
  };
  try { await fn(); } finally { globalThis.setInterval = real; }
  return pedidos;
}

test('el respaldo automático se hace cada 30 minutos, no cada hora', async () => {
  const pedidos = await anotandoRelojes(() => {
    respaldo.arrancarRespaldoAutomatico({ silencioso: true });
  });
  respaldo.detenerRespaldoAutomatico();

  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].ms, 30 * MINUTO, `el reloj del respaldo va cada ${pedidos[0].ms / MINUTO} min`);

  // Y el arranque de RESTA no le pide otra cosa ni presume «cada hora».
  const arranque = readFileSync(join(RAIZ_V2, 'servidor', 'index.js'), 'utf8');
  assert.doesNotMatch(arranque, /cadaMinutos:\s*60/);
  assert.doesNotMatch(arranque, /respaldo automático: cada hora/);

  // Configuración → El sistema lo dice a la vista, con lo que dice la laptop.
  const r = await pedir(PASE_ADMIN, 'GET', '/api/respaldos');
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().cadaMinutos, 30);
  assert.equal(r.json().diasMaximos, 30);
});

test('ningún respaldo pasa de 30 días, diga lo que diga el ajuste', () => {
  // El ajuste no se ve en ninguna pantalla, pero vive en la base. Con «0»
  // (o mal escrito) la limpieza se rendía sin tirar nada, y con «90» se
  // guardaban tres meses de copias completas en la laptop del bar.
  for (const valor of ['30', '90', '0', '-5', 'treinta']) {
    vaciarRespaldos();
    ajustes.escribirAjuste('respaldo.dias_a_guardar', valor);
    const ahora = Date.now();
    for (const motivo of ['automatico', 'cierre-de-turno', 'al-apagar', 'manual']) {
      respaldoDeMentira(ahora - 31 * DIA, motivo);
      respaldoDeMentira(ahora - 45 * DIA, motivo);
      respaldoDeMentira(ahora - 400 * DIA, motivo);
      respaldoDeMentira(ahora - 29 * DIA, motivo);     // éste sí se queda
    }

    respaldo.limpiarViejos();

    const quedan = respaldo.listar();
    const viejos = quedan.filter((r) => r.momento < ahora - 30 * DIA);
    assert.deepEqual(viejos.map((r) => r.nombre), [],
      `con el ajuste en «${valor}» se quedaron copias de más de 30 días`);
    // Las de 29 días se quedan: el cierre, el apagado y la manual enteras, y
    // de las automáticas, la de ese día.
    assert.equal(quedan.length, 4, `con «${valor}» tenían que quedar las 4 de hace 29 días`);
  }
  ajustes.escribirAjuste('respaldo.dias_a_guardar', '30');
});

test('cada media hora sin llenar el disco: todo lo de 48 h y, más atrás, una por día', () => {
  vaciarRespaldos();
  const ahora = Date.now();

  // Diez días de RESTA prendido, un respaldo cada 30 minutos, más el cierre
  // de turno de cada noche.
  for (let i = 0; i < 10 * 48; i++) {
    respaldoDeMentira(ahora - i * 30 * MINUTO - MINUTO, 'automatico');
  }
  for (let d = 0; d < 10; d++) respaldoDeMentira(ahora - d * DIA - 3 * HORA, 'cierre-de-turno');

  respaldo.limpiarViejos();

  const quedan = respaldo.listar();
  const hace48 = ahora - 48 * HORA;
  const recientes = quedan.filter((r) => r.momento >= hace48 && r.nombre.endsWith('_automatico.db'));
  assert.ok(recientes.length >= 95, `las de las últimas 48 h se quedan todas (${recientes.length})`);

  const dia = (m) => new Date(m).toLocaleDateString('sv-SE');
  const porDia = new Map();
  for (const r of quedan.filter((r) => r.momento < hace48 && r.nombre.endsWith('_automatico.db'))) {
    porDia.set(dia(r.momento), (porDia.get(dia(r.momento)) ?? 0) + 1);
  }
  assert.ok([...porDia.values()].every((n) => n === 1), `de cada día pasado, una sola: ${JSON.stringify([...porDia])}`);
  assert.ok(porDia.size >= 7, 'pero de cada día pasado queda una');
  assert.equal(quedan.filter((r) => r.nombre.endsWith('_cierre-de-turno.db')).length, 10,
    'los del cierre de turno no se tocan');
  assert.ok(readdirSync(rutas.DIR_RESPALDOS).length <= 96 + 10 + 10,
    `de 490 copias quedan las que sirven (${readdirSync(rutas.DIR_RESPALDOS).length})`);
});

test('al arrancar, RESTA ya tira lo que pasó de 30 días (aunque la laptop haya estado apagada)', () => {
  vaciarRespaldos();
  const viejo = respaldoDeMentira(Date.now() - 45 * DIA, 'cierre-de-turno');
  const bueno = respaldoDeMentira(Date.now() - 2 * DIA, 'cierre-de-turno');

  respaldo.arrancarRespaldoAutomatico({ silencioso: true });
  respaldo.detenerRespaldoAutomatico();

  assert.equal(existsSync(viejo), false, 'el de hace 45 días ya no está');
  assert.equal(existsSync(bueno), true);
});

/* ══ 2. El PIN ════════════════════════════════════════════════════════════ */

test('de fábrica el PIN no se vuelve a pedir: ninguna sesión se cierra por estar quieta', async () => {
  const quieta = usuarios.abrirSesion(MESERO.id, '10.0.0.20');
  envejecer(quieta, 30);

  assert.equal(usuarios.cerrarSesionesSinUso(), 0);
  assert.equal(sigueAbierta(quieta), true, 'la tablet quieta 30 h sigue entrando, como siempre');

  const r = await pedir(PASE_ADMIN, 'GET', '/api/usuarios');
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().pedirPin, 0, 'apagado de fábrica');
  assert.deepEqual(r.json().opcionesPedirPin, [4, 8, 12, 24]);
});

test('sólo el administrador enciende «pedir el PIN otra vez», y sólo con 4, 8, 12 o 24 horas', async () => {
  const paseCaja = usuarios.abrirSesion(CAJA.id, '10.0.0.30');
  const paseMesero = usuarios.abrirSesion(MESERO.id, '10.0.0.31');

  const deCaja = await pedir(paseCaja, 'PUT', '/api/sesion/pedir-pin', { horas: 8 });
  assert.equal(deCaja.statusCode, 403, deCaja.body);
  const deMesero = await pedir(paseMesero, 'PUT', '/api/sesion/pedir-pin', { horas: 8 });
  assert.equal(deMesero.statusCode, 403, deMesero.body);

  const raro = await pedir(PASE_ADMIN, 'PUT', '/api/sesion/pedir-pin', { horas: 5 });
  assert.equal(raro.statusCode, 400, raro.body);

  const bueno = await pedir(PASE_ADMIN, 'PUT', '/api/sesion/pedir-pin', { horas: 8 });
  assert.equal(bueno.statusCode, 200, bueno.body);
  assert.equal(bueno.json().horas, 8);
  assert.equal((await pedir(PASE_ADMIN, 'GET', '/api/usuarios')).json().pedirPin, 8);

  // Y se puede volver a dejar como estaba.
  const apagar = await pedir(PASE_ADMIN, 'PUT', '/api/sesion/pedir-pin', { horas: 0 });
  assert.equal(apagar.statusCode, 200, apagar.body);
  assert.equal(apagar.json().horas, 0);
});

test('encendido en 8 h, se cierra la tablet que nadie ha tocado en 9 h y la de 7 h no', async () => {
  ajustes.escribirAjuste('sesion.pedir_pin_horas', '8');
  const olvidada = usuarios.abrirSesion(MESERO.id, '10.0.0.40');
  const enUso = usuarios.abrirSesion(MESERO.id, '10.0.0.41');
  envejecer(olvidada, 9);
  envejecer(enUso, 7);

  assert.ok(usuarios.cerrarSesionesSinUso() >= 1);

  const r = await pedir(olvidada, 'GET', '/api/cuentas');
  assert.equal(r.statusCode, 401, 'la tablet olvidada vuelve a pedir el PIN');
  assert.equal((await pedir(enUso, 'GET', '/api/cuentas')).statusCode, 200);
});

test('una tablet que sólo se refresca sola no cuenta como usada; un toque sí', async () => {
  ajustes.escribirAjuste('sesion.pedir_pin_horas', '8');

  // La pantalla de Canchas pregunta cada 30 s y cada aviso de otra tablet
  // recarga las mesas. Si eso contara como «uso», una tablet olvidada en la
  // barra con Canchas abierta no pediría el PIN nunca.
  const sola = usuarios.abrirSesion(MESERO.id, '10.0.0.50');
  envejecer(sola, 9);
  assert.equal((await pedir(sola, 'GET', '/api/cuentas')).statusCode, 200);

  // Alguien la tocó hace un momento: la pantalla lo dice en la petición.
  const tocada = usuarios.abrirSesion(MESERO.id, '10.0.0.51');
  envejecer(tocada, 9);
  assert.equal((await pedir(tocada, 'GET', '/api/cuentas', undefined, { 'x-en-uso': '1' })).statusCode, 200);

  // Cambiar algo siempre es una persona (también desde una pantalla vieja
  // que todavía no manda la marca).
  const cambio = usuarios.abrirSesion(ADMIN.id, '10.0.0.52');
  envejecer(cambio, 9);
  assert.equal((await pedir(cambio, 'PUT', '/api/sesion/pedir-pin', { horas: 8 })).statusCode, 200);

  usuarios.cerrarSesionesSinUso();

  assert.equal(sigueAbierta(sola), false, 'la que sólo se refrescaba sola se cerró');
  assert.equal(sigueAbierta(tocada), true, 'la que alguien tocó sigue');
  assert.equal(sigueAbierta(cambio), true, 'la que cambió algo sigue');
});

test('el servidor cierra las sesiones olvidadas solo: al arrancar y cada rato', async () => {
  ajustes.escribirAjuste('sesion.pedir_pin_horas', '4');
  const deAyer = usuarios.abrirSesion(MESERO.id, '10.0.0.60');
  envejecer(deAyer, 20);

  const { crearServidor } = await import('../servidor/index.js');
  let otro;
  const relojes = await anotandoRelojes(async () => { otro = await crearServidor(); });
  try {
    assert.equal(sigueAbierta(deAyer), false, 'al arrancar ya se cerró la de ayer');

    // Y después, sin que nadie haga nada, cada rato.
    const deHoy = usuarios.abrirSesion(MESERO.id, '10.0.0.61');
    envejecer(deHoy, 5);
    const frecuentes = relojes.filter((r) => r.ms <= 15 * MINUTO);
    for (const r of frecuentes) await r.callback();
    assert.equal(sigueAbierta(deHoy), false, 'uno de los relojes del servidor la cerró');
  } finally {
    await otro.close();
    ajustes.escribirAjuste('sesion.pedir_pin_horas', '0');
  }
});

test('al cambiarle el PIN a alguien se cierran sus sesiones en las otras tablets', async () => {
  const barra = usuarios.abrirSesion(MESERO.id, '10.0.0.70');
  const terraza = usuarios.abrirSesion(MESERO.id, '10.0.0.71');

  const r = await pedir(PASE_ADMIN, 'POST', `/api/usuarios/${MESERO.id}/pin`, { pin: '4545' });
  assert.equal(r.statusCode, 200, r.body);

  assert.equal((await pedir(barra, 'GET', '/api/cuentas')).statusCode, 401,
    'con el PIN viejo ya no se queda nadie adentro');
  assert.equal((await pedir(terraza, 'GET', '/api/cuentas')).statusCode, 401);
  assert.equal((await pedir(PASE_ADMIN, 'GET', '/api/cuentas')).statusCode, 200,
    'quien hizo el cambio sigue adentro');
});

test('si el administrador cambia SU PIN, sigue en su tablet y sale de las demás', async () => {
  const caja = usuarios.abrirSesion(ADMIN.id, '10.0.0.80');
  const otraTablet = usuarios.abrirSesion(ADMIN.id, '10.0.0.81');

  const r = await pedir(caja, 'POST', `/api/usuarios/${ADMIN.id}/pin`, { pin: '8787' });
  assert.equal(r.statusCode, 200, r.body);

  assert.equal((await pedir(caja, 'GET', '/api/cuentas')).statusCode, 200, 'en la que hizo el cambio sigue');
  assert.equal((await pedir(otraTablet, 'GET', '/api/cuentas')).statusCode, 401, 'en la otra se pide el PIN');
  assert.ok(usuarios.usuarioConPin('8787')?.id === ADMIN.id);
});

/* ══ 3. La impresora ══════════════════════════════════════════════════════ */

/*
 * En Linux no hay PowerShell ni puertos COM. Para probar el camino de verdad
 * —`enviar()` entero, con su pregunta a Windows y su escritura al puerto— se
 * corre en otro proceso que se hace pasar por Windows, con un `powershell.exe`
 * de mentira adelante en el PATH. El de mentira contesta la lista de puertos
 * Bluetooth que se le diga, anota a qué puerto le pidieron escribir y dice
 * «OK». Los guiones de PowerShell NO se tocan: se leen tal cual los arma RESTA.
 */

const ID_ENTRANTE = String.raw`BTHENUM\{00001101-0000-1000-8000-00805F9B34FB}_LOCALMFG&0000\7&29CE4050&0&000000000000_00000024`;
const ID_IMPRESORA = String.raw`BTHENUM\{00001101-0000-1000-8000-00805F9B34FB}_LOCALMFG&005D\7&29CE4050&0&6632419C81FD_C00000000`;

let TALLER = null;

function taller() {
  if (TALLER) return TALLER;
  const dir = join(CARPETA, 'windows-de-mentira');
  const bin = join(dir, 'bin');
  mkdirSync(bin, { recursive: true });

  const falso = join(bin, 'powershell.exe');
  writeFileSync(falso, `#!${process.execPath}
const fs = require('fs');
const args = process.argv.slice(2);
const anotar = (o) => fs.appendFileSync(process.env.FALSO_LOG, JSON.stringify(o) + '\\n');
const i = args.indexOf('-File');
if (i >= 0) {
  const guion = fs.readFileSync(args[i + 1], 'utf8');
  const com = guion.match(/SerialPort ("COM\\d+")/);
  const bytes = guion.match(/ReadAllBytes\\(("(?:[^"\\\\]|\\\\.)*")\\)/);
  anotar({ tipo: com ? 'com' : 'windows', puerto: com ? JSON.parse(com[1]) : null,
           bytesListos: bytes ? fs.existsSync(JSON.parse(bytes[1])) : false });
  console.log('OK');
  process.exit(0);
}
const c = args[args.indexOf('-Command') + 1] || '';
if (c.includes('Get-PnpDevice')) { anotar({ tipo: 'buscar' }); process.stdout.write(process.env.FALSO_PUERTOS || ''); }
process.exit(0);
`);
  chmodSync(falso, 0o755);

  const ayudante = join(dir, 'imprimir.mjs');
  writeFileSync(ayudante, `
Object.defineProperty(process, 'platform', { value: 'win32' });
const { enviar } = await import(process.argv[2]);
try {
  const r = await enviar({ bytes: Buffer.from('HOLA'), vistaTexto: 'HOLA', nombre: 'prueba',
                           configuracion: JSON.parse(process.argv[3]) });
  console.log(JSON.stringify({ ok: true, r }));
} catch (e) {
  console.log(JSON.stringify({ ok: false, error: e.message }));
}
`);
  TALLER = { dir, bin, ayudante };
  return TALLER;
}

/**
 * Imprime «como en Windows». Devuelve lo que contestó `enviar()`, lo que el
 * PowerShell de mentira anotó y lo que quedó en la carpeta temporal.
 */
function imprimirComoEnWindows(configuracion, { puertos = [] } = {}) {
  const t = taller();
  const temp = mkdtempSync(join(t.dir, 'temp-'));
  const log = join(temp, '..', `log-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  writeFileSync(log, '');

  const salida = execFileSync(process.execPath, [
    t.ayudante,
    pathToFileURL(join(RAIZ_V2, 'impresion', 'salidas.js')).href,
    JSON.stringify(configuracion),
  ], {
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      ...process.env,
      PATH: `${t.bin}${delimiter}${process.env.PATH}`,
      TEMP: temp, TMP: temp, TMPDIR: temp,
      FALSO_LOG: log,
      FALSO_PUERTOS: puertos.map((p) => `${p.puerto}|${p.id}`).join('\r\n'),
    },
  });

  const resultado = JSON.parse(salida.trim().split('\n').pop());
  const anotado = readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  return { resultado, anotado, sobras: readdirSync(temp) };
}

test('el puerto COM escrito a medias se entiende: «COM 4», «com4», «COM4:»', () => {
  assert.equal(salidas.normalizarPuertoCom('COM 4'), 'COM4');
  assert.equal(salidas.normalizarPuertoCom('com4'), 'COM4');
  assert.equal(salidas.normalizarPuertoCom(' COM4: '), 'COM4');
  assert.equal(salidas.normalizarPuertoCom('\\\\.\\COM12'), 'COM12');
  assert.equal(salidas.normalizarPuertoCom('COM04'), 'COM4');
  assert.equal(salidas.normalizarPuertoCom('4'), 'COM4');
  assert.equal(salidas.normalizarPuertoCom(''), null);
  assert.equal(salidas.normalizarPuertoCom(null), null);
  assert.equal(salidas.normalizarPuertoCom('la impresora'), null);
  assert.equal(salidas.normalizarPuertoCom('COM0'), null);
});

test('sin puerto escrito, la búsqueda por dirección Bluetooth decide', () => {
  const plan = salidas.decidirPuerto([
    { puerto: 'COM4', id: ID_ENTRANTE },
    { puerto: 'COM3', id: ID_IMPRESORA },
  ], null);
  assert.equal(plan.usar, 'COM3');
  assert.equal(plan.corregido, 'COM3', 'y se apunta, para que Configuración diga la verdad');

  // Sin impresora a la vista y sin puerto escrito: se dice qué pasa con
  // palabras, nunca un «null».
  const nada = salidas.decidirPuerto([], null);
  assert.equal(nada.usar, null);
  assert.match(nada.aviso, /emparejada/);
  assert.match(nada.aviso, /COM/);
});

test('modo COM con el puerto vacío: le pregunta a Windows y el ticket sale por el bueno', () => {
  const { resultado, anotado } = imprimirComoEnWindows({ modo: 'com', com: '' }, {
    puertos: [{ puerto: 'COM4', id: ID_ENTRANTE }, { puerto: 'COM3', id: ID_IMPRESORA }],
  });
  assert.equal(resultado.ok, true, resultado.error);
  assert.equal(resultado.r.destino, 'COM3');
  assert.equal(resultado.r.corregido, 'COM3');
  assert.ok(anotado.some((a) => a.tipo === 'buscar'), 'le preguntó a Windows');
  assert.deepEqual(anotado.filter((a) => a.tipo === 'com').map((a) => a.puerto), ['COM3']);
});

test('modo COM con «COM 4» escrito: sale por COM4 y se apunta bien escrito', () => {
  // Windows no ve ninguna impresora Bluetooth (pasa): se usa lo escrito.
  const { resultado, anotado } = imprimirComoEnWindows({ modo: 'com', com: 'COM 4' });
  assert.equal(resultado.ok, true, resultado.error);
  assert.equal(resultado.r.destino, 'COM4');
  assert.equal(resultado.r.corregido, 'COM4', 'para que Configuración diga «COM4» y no «COM 4»');
  assert.deepEqual(anotado.filter((a) => a.tipo === 'com').map((a) => a.puerto), ['COM4']);
});

test('modo COM con algo que no es un puerto: igual busca a la impresora por su dirección', () => {
  const { resultado } = imprimirComoEnWindows({ modo: 'com', com: 'la de la barra' }, {
    puertos: [{ puerto: 'COM5', id: ID_IMPRESORA }],
  });
  assert.equal(resultado.ok, true, resultado.error);
  assert.equal(resultado.r.destino, 'COM5');
});

test('modo COM sin puerto y sin impresora a la vista: un aviso que se entiende', () => {
  const { resultado, anotado } = imprimirComoEnWindows({ modo: 'com', com: '' });
  assert.equal(resultado.ok, false);
  assert.match(resultado.error, /emparejada/);
  assert.doesNotMatch(resultado.error, /null|undefined/);
  assert.equal(anotado.filter((a) => a.tipo === 'com').length, 0, 'no escribió a ciegas');
});

test('modo COM: los archivos temporales se borran al terminar (como siempre)', () => {
  const { resultado, sobras } = imprimirComoEnWindows({ modo: 'com', com: 'COM3' }, {
    puertos: [{ puerto: 'COM3', id: ID_IMPRESORA }],
  });
  assert.equal(resultado.ok, true, resultado.error);
  assert.deepEqual(sobras, []);
});

test('modo Windows (spooler): los .bin y .ps1 temporales se borran al terminar', () => {
  // Cada ticket dejaba dos archivos en la carpeta temporal de Windows, para
  // siempre: con 200 tickets al día, 73 mil archivos al año.
  const { resultado, anotado, sobras } = imprimirComoEnWindows({ modo: 'windows', impresora: 'POS-80' });
  assert.equal(resultado.ok, true, resultado.error);
  const envio = anotado.find((a) => a.tipo === 'windows');
  assert.ok(envio?.bytesListos, 'mientras PowerShell imprimía, los bytes sí estaban');
  assert.deepEqual(sobras, [], 'y al terminar no quedó nada tirado');
});

/* ══ 4. La dirección para las tablets ═════════════════════════════════════ */

/** Corre `fn` como si la laptop tuviera estos adaptadores de red. */
function conAdaptadores(adaptadores, fn) {
  const real = os.networkInterfaces;
  os.networkInterfaces = () => adaptadores;
  syncBuiltinESMExports();
  try { return fn(); } finally {
    os.networkInterfaces = real;
    syncBuiltinESMExports();
  }
}

const v4 = (address, mac) => ({
  address, netmask: '255.255.255.0', family: 'IPv4', mac, internal: false, cidr: `${address}/24`,
});
const LOOPBACK = { 'Loopback Pseudo-Interface 1': [{ ...v4('127.0.0.1', '00:00:00:00:00:00'), internal: true }] };
const WIFI = { 'Wi-Fi': [v4('192.168.1.74', '3c:91:80:12:ab:cd')] };

test('VMware y VirtualBox no salen como la dirección para las tablets: sale el WiFi', () => {
  const p = conAdaptadores({
    ...LOOPBACK,
    'VMware Network Adapter VMnet1': [v4('192.168.217.1', '00:50:56:c0:00:01')],
    'VMware Network Adapter VMnet8': [v4('192.168.40.1', '00:50:56:c0:00:08')],
    'VirtualBox Host-Only Network': [v4('192.168.56.1', '0a:00:27:00:00:0d')],
    ...WIFI,
  }, () => red.direccionPrincipal());
  assert.equal(p?.ip, '192.168.1.74');
  assert.equal(p.interfaz, 'Wi-Fi');
});

test('tampoco un VirtualBox o una VPN que Windows llamó «Ethernet 2» (se reconocen por su MAC)', () => {
  const p = conAdaptadores({
    'Ethernet 2': [v4('192.168.56.1', '0a:00:27:00:00:0d')],    // VirtualBox Host-Only
    'Ethernet 3': [v4('10.8.0.6', '00:ff:5a:12:34:56')],        // VPN (TAP-Windows)
    'vEthernet (Default Switch)': [v4('172.21.48.1', '00:15:5d:a1:b2:c3')],  // Hyper-V
    'vEthernet (WSL)': [v4('172.29.112.1', '00:15:5d:01:02:03')],
    'Tailscale': [v4('100.101.5.9', '7a:11:22:33:44:55')],
    'Ethernet': [v4('192.168.0.15', 'd8:bb:c1:00:11:22')],       // el cable de verdad
    ...WIFI,
  }, () => red.resumenRed());
  assert.ok(['192.168.0.15', '192.168.1.74'].includes(p.principal?.ip),
    `salió ${p.principal?.interfaz} ${p.principal?.ip}`);
});

test('una dirección 169.254 (el router no le dio IP) va al final', () => {
  const p = conAdaptadores({
    'Ethernet': [v4('169.254.10.20', 'd8:bb:c1:00:11:22')],
    ...WIFI,
  }, () => red.direccionPrincipal());
  assert.equal(p?.ip, '192.168.1.74');
});

test('si lo único que hay es un adaptador «virtual», se enseña igual (no se queda «sin red»)', () => {
  // Una laptop dentro de una máquina virtual tiene una tarjeta con MAC de
  // VMware y es la de verdad. Preferir no es descartar.
  const p = conAdaptadores({ ...LOOPBACK, 'Ethernet0': [v4('192.168.10.30', '00:0c:29:aa:bb:cc')] },
    () => red.resumenRed());
  assert.equal(p.hayRed, true);
  assert.equal(p.principal.ip, '192.168.10.30');
});

/* ══ 5. Al apagar Windows ═════════════════════════════════════════════════ */

test('la ventana atiende el apagado de Windows sin estorbarlo', () => {
  const fuente = readFileSync(join(RAIZ_V2, 'escritorio', 'principal.js'), 'utf8');
  assert.match(fuente, /\.on\('session-end'/, 'cierra la base cuando Windows se apaga');
  assert.match(fuente, /\.on\('query-session-end'/);

  // «query-session-end» no debe frenar el apagado: con preventDefault Windows
  // enseña «RESTA impide que se apague» y la persona termina forzándolo.
  const inicio = fuente.indexOf(".on('query-session-end'");
  const bloque = fuente.slice(inicio, fuente.indexOf('});', inicio));
  assert.doesNotMatch(bloque, /preventDefault/);
});

// Ésta va al final: cierra la base de las pruebas.
test('cerrar al apagar Windows es inmediato, deja la base cerrada y se puede llamar dos veces', async () => {
  const { cerrarAlApagarWindows } = await import('../servidor/index.js');
  respaldo.arrancarRespaldoAutomatico({ silencioso: true });

  const r = cerrarAlApagarWindows();
  assert.equal(r instanceof Promise, false, 'no espera nada: Windows no da tiempo');
  assert.throws(() => con.base(), /no está abierta/);
  assert.doesNotThrow(() => cerrarAlApagarWindows());

  // El WAL quedó metido en la base: no queda un resta.db-wal con datos.
  const wal = `${rutas.RUTA_BASE}-wal`;
  assert.ok(!existsSync(wal) || readFileSync(wal).length === 0, 'el WAL quedó vacío');
});
