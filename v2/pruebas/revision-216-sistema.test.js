/**
 * PRUEBAS · REVISIÓN ANTES DE PRODUCCIÓN (2.1.6) · EL SISTEMA
 * ─────────────────────────────────────────────────────────────────────────────
 * Se corren con:   npm test
 *
 * La revisión de clientes, usuarios, impresión, respaldos, actualizador y
 * arranque antes de que la 2.1.x entre a la laptop del bar. Cada prueba de
 * aquí es una falla que se comprobó ANTES de arreglarla: con el código de la
 * 2.1.5 todas fallan.
 *
 *   1. Quitar de la cola el papel que se está imprimiendo se llevaba al de
 *      atrás, que nunca salía.
 *   2. Un nombre de cuenta largo se comía el FOLIO del ticket.
 *   3. El actualizador: el fallo de antes de bajar (la publicación todavía
 *      sin .exe) no se veía en pantalla, y dos toques al botón bajaban el
 *      archivo dos veces encima del mismo.
 *   4. Nada impedía dar de alta más de 10 personas, y el freno a los PIN
 *      dejaba probar ~500 por hora desde una tablet.
 *   5. Los folios de cada acción no se limpiaban nunca: la base crecía ~2 KB
 *      por cerveza anotada.
 *   6. 30 días de respaldos cada hora eran 720 copias completas de la base.
 *   7. Clientes: «¡Hola 55!» y el teléfono entero como nombre de la cuenta.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync, utimesSync, readdirSync, mkdirSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// La carpeta se fija ANTES de importar nada del proyecto: `rutas-datos.js`
// la lee en cuanto se carga (ver pruebas/correr.js).
const CARPETA = mkdtempSync(join(tmpdir(), 'resta-revision-216-'));
process.env.RESTA_DATOS = CARPETA;

let con, rutas, cola, impresion, plantillas, documento, actualizaciones, usuarios, respaldo, K;
let ADMIN, PASE;
let app = null;

before(async () => {
  con = await import('../datos/conexion.js');
  rutas = await import('../datos/rutas-datos.js');
  cola = await import('../impresion/cola.js');
  impresion = await import('../impresion/index.js');
  plantillas = await import('../impresion/plantillas.js');
  documento = await import('../impresion/documento.js');
  actualizaciones = await import('../servidor/actualizaciones.js');
  usuarios = await import('../datos/repos/usuarios.js');
  respaldo = await import('../datos/respaldo.js');
  K = await import('../datos/repos/clientes.js');

  con.abrirBase({ silencioso: true });
  ADMIN = usuarios.crearUsuario({ nombre: 'Rosendo', pin: '9999', rol: 'admin' });
  PASE = usuarios.abrirSesion(ADMIN.id, '127.0.0.1');
});

after(async () => {
  if (app) await app.close();
  cola.vaciar();
  con.cerrarBase();
  rmSync(CARPETA, { recursive: true, force: true });
});

/** Espera a que la cola de impresión se quede vacía (o se rinde a los 3 s). */
async function esperarCola() {
  for (let i = 0; i < 150; i++) {
    const e = cola.estadoImpresion();
    if (e.pendientes === 0 && !e.imprimiendo) return;
    await new Promise((listo) => setTimeout(listo, 20));
  }
}

/** Todo lo que salió «en papel» en modo simulada. */
const loImpreso = () => {
  const archivo = join(rutas.DIR_TICKETS, 'todos.txt');
  return existsSync(archivo) ? readFileSync(archivo, 'utf8') : '';
};

/** El servidor de verdad, sin abrir puerto: se le habla con `inject`. */
async function servidor() {
  if (!app) {
    const { crearServidor } = await import('../servidor/index.js');
    app = await crearServidor();
  }
  return app;
}

/* ── 1. La cola de impresión ───────────────────────────────────────────── */

test('quitar de la cola el papel que se está imprimiendo no se lleva al de atrás', async () => {
  cola.configurarSalida(() => ({ modo: 'simulada' }));
  const { texto } = documento;

  // El primero ya va en camino a la impresora en cuanto se encola…
  const a = cola.encolar({ documento: [texto('PAPEL-A-ZQX')], nombre: 'a', descripcion: 'papel A', configuracion: { anchoMm: 80 } });
  cola.encolar({ documento: [texto('PAPEL-B-ZQX')], nombre: 'b', descripcion: 'papel B', configuracion: { anchoMm: 80 } });

  // …y la caja lo quita mientras se manda (por Bluetooth eso tarda segundos).
  assert.equal(cola.cancelar(a.id), true);
  await esperarCola();

  assert.ok(loImpreso().includes('PAPEL-B-ZQX'),
    'el papel B nadie lo quitó: tiene que salir, no desaparecer de la cola');
  assert.equal(cola.estadoImpresion().pendientes, 0);
});

test('vaciar la cola a media impresión no se lleva al que se encola después', async () => {
  const { texto } = documento;
  cola.encolar({ documento: [texto('PAPEL-C-ZQX')], nombre: 'c', descripcion: 'papel C', configuracion: { anchoMm: 80 } });
  cola.vaciar();                       // se tira la cola con C en camino
  cola.encolar({ documento: [texto('PAPEL-D-ZQX')], nombre: 'd', descripcion: 'papel D', configuracion: { anchoMm: 80 } });
  await esperarCola();

  assert.ok(loImpreso().includes('PAPEL-D-ZQX'), 'D se mandó después de vaciar: tiene que salir');
});

/* ── 2. El folio del ticket ────────────────────────────────────────────── */

const TICKET = {
  folio: 1234, nombre: 'Torneo · Fernanda López y Alejandro Martínez',
  momento: '2026-11-30 21:00:00',
  totales: { bruto: 50000, consumo: 50000, subtotal: 50000, total: 50000 },
  pagos: [{ metodo: 'tarjeta', monto: 50000 }],
};

test('un nombre de cuenta largo no se come el folio del ticket (80 mm)', () => {
  const papel = documento.aTexto(
    plantillas.ticket({ negocio: 'ONCE', ticket: TICKET, cuenta: { items: [] }, pie: 'Gracias' }),
    { anchoMm: 80 },
  );
  assert.ok(papel.includes('Ticket 1234'), `el folio tiene que salir entero:\n${papel}`);
  for (const palabra of ['Fernanda', 'López', 'Alejandro', 'Martínez']) {
    assert.ok(papel.includes(palabra), `y el nombre también: falta «${palabra}»`);
  }
  assert.ok(papel.split('\n').every((r) => r.length <= 48), 'ningún renglón se sale del papel');
});

test('en papel de 58 mm el folio no sale con un número que es de otro ticket', () => {
  const t = { ...TICKET, nombre: 'Cancha 2 · Familia Ruiz' };
  const papel = documento.aTexto(
    plantillas.ticket({ negocio: 'ONCE', ticket: t, cuenta: { items: [] }, pie: 'Gracias', anchoMm: 58 }),
    { anchoMm: 58 },
  );
  // Antes salía «Ticket 1 Cancha 2 · Familia Ruiz»: el folio 1 existe y es de otra cuenta.
  assert.ok(papel.includes('Ticket 1234'), `el folio tiene que salir entero:\n${papel}`);
  assert.ok(papel.includes('Familia Ruiz'));
});

test('el ticket que sale al cobrar en 58 mm también trae su folio entero', async () => {
  impresion.guardarConfiguracion({ modo: 'simulada', anchoMm: 58, ticket: true, activa: true });
  impresion.imprimirTicket({ ticket: { ...TICKET, folio: 98765, nombre: 'Cancha 2 · Familia Ruiz' }, cuenta: { items: [] } });
  await esperarCola();
  assert.ok(loImpreso().includes('Ticket 98765'), 'imprimirTicket tiene que decirle a la plantilla de qué ancho es el papel');
  impresion.guardarConfiguracion({ anchoMm: 80 });
});

test('«Jägermeister» sale con su ä, no como «Jgermeister»', async () => {
  const { soloImprimible, aBytes } = await import('../impresion/escpos.js');
  // Nombres de botella que sí se venden en un bar: la letra se perdía del papel.
  for (const nombre of ['Jägermeister', 'Moët & Chandon', 'Crème de cassis', 'Brûlée', 'Façon']) {
    assert.equal(soloImprimible(nombre), nombre);
  }
  // Y en los bytes va la letra de la página CP850 (ä = 0x84), no se omite.
  const bytes = aBytes([documento.texto('Jäger')]);
  assert.ok(bytes.includes(0x84));
});

/* ── 3. El actualizador ────────────────────────────────────────────────── */

test('si la publicación todavía no trae el .exe, la pantalla se entera', async () => {
  // Es lo normal durante el rato en que GitHub está compilando: la versión ya
  // está publicada pero el instalador todavía no.
  const sinExe = {
    sePudo: true, hayNueva: true, ultima: '9.9.9', nombreArchivo: null,
    descarga: 'https://github.com/endoferrari/RESTA/releases/tag/v9.9.9',
  };
  await assert.rejects(() => actualizaciones.descargarActualizacion({ publicacion: sinExe }), /no trae instalador/);

  // La ruta NO espera a la descarga: lo único que ve la pantalla es este estado.
  const e = actualizaciones.estadoDeLaDescarga();
  assert.equal(e.estado, 'error', 'si se queda en «quieta», el botón vuelve a salir y no pasa nada');
  assert.match(e.error, /no trae instalador/);
});

test('dos toques seguidos al botón de bajar no bajan el archivo dos veces', async () => {
  const contenido = 'MZ-instalador-de-mentira-216';
  const publicacion = {
    sePudo: true, hayNueva: true, ultima: '9.9.9',
    nombreArchivo: 'RESTA-Setup-9.9.9.exe',
    descarga: 'https://github.com/endoferrari/RESTA/releases/download/v9.9.9/RESTA-Setup-9.9.9.exe',
    tamano: Buffer.byteLength(contenido),
    firma: `sha256:${createHash('sha256').update(contenido).digest('hex')}`,
  };
  let pedidas = 0;
  const traer = async () => {
    pedidas++;
    return { ok: true, status: 200, body: (async function* () { yield Buffer.from(contenido); })() };
  };

  const primero = actualizaciones.descargarActualizacion({ publicacion, traer });
  // El segundo toque llega mientras el primero apenas empieza.
  const segundo = actualizaciones.descargarActualizacion({ publicacion, traer });
  assert.equal((await segundo).estado, 'bajando', 'el segundo toque se entera de que ya va');
  await primero;

  assert.equal(pedidas, 1, 'son más de 100 MB: una sola descarga');
  assert.equal(actualizaciones.estadoDeLaDescarga().estado, 'lista');
  const archivo = join(rutas.DIR_ACTUALIZACIONES, 'RESTA-Setup-9.9.9.exe');
  assert.equal(readFileSync(archivo, 'utf8'), contenido);
});

/* ── 4 y 5. El arranque del servidor y los usuarios ────────────────────── */

test('al arrancar se tiran los folios de hace días, y los de hoy se quedan', async () => {
  const b = con.base();
  b.prepare(`INSERT INTO operaciones (folio, momento, ruta, resultado)
             VALUES ('folio-viejo', datetime('now','localtime','-10 days'), '/api/cuentas', '{}')`).run();
  b.prepare(`INSERT INTO operaciones (folio, ruta, resultado) VALUES ('folio-de-hoy', '/api/cuentas', '{}')`).run();

  await servidor();

  const quedan = b.prepare('SELECT folio FROM operaciones').all().map((f) => f.folio);
  assert.ok(!quedan.includes('folio-viejo'), 'un reintento llega en segundos, no en diez días');
  assert.ok(quedan.includes('folio-de-hoy'), 'el de hoy todavía puede llegar repetido');
});

test('no se pueden dar de alta más de 10 personas', async () => {
  const s = await servidor();
  // Rosendo + 9 = 10 personas activas.
  for (let i = 1; i <= 9; i++) {
    usuarios.crearUsuario({ nombre: `Mesero ${i}`, pin: String(1000 + i), rol: 'mesero' });
  }
  const alta = (nombre, pin) => s.inject({
    method: 'POST', url: '/api/usuarios',
    headers: { 'x-pase': PASE, 'content-type': 'application/json' },
    payload: { nombre, pin, rol: 'mesero' },
  });

  const once = await alta('Mesero 11', '2011');
  assert.equal(once.statusCode, 400, once.body);
  assert.match(once.json().error, /máximo/);

  // Dar de baja a alguien libera su lugar.
  const sobra = usuarios.listarUsuarios().find((u) => u.nombre === 'Mesero 1');
  usuarios.apagarUsuario(sobra.id);
  const otra = await alta('Mesero 11', '2011');
  assert.equal(otra.statusCode, 200, otra.body);
});

/* ── 4b. El freno a los PIN ────────────────────────────────────────────── */

/** Corre `fn` con el reloj en la mano: `avanzar(ms)` mueve la hora. */
function conReloj(fn) {
  const real = Date.now;
  let t = real();
  Date.now = () => t;
  try { return fn((ms) => { t += ms; }); } finally { Date.now = real; }
}

test('el freno a los PIN no deja probar cientos por hora desde una tablet', async () => {
  const { frenoActivo, anotarIntentoFallido } = await import('../servidor/auth.js');
  const probados = conReloj((avanzar) => {
    let n = 0;
    // Una hora entera probando un PIN por segundo, esperando cada castigo.
    for (let s = 0; s < 3600; s++) {
      if (frenoActivo('10.0.0.66')) { avanzar(1000); continue; }
      anotarIntentoFallido('10.0.0.66');
      n++;
      avanzar(1000);
    }
    return n;
  });
  // Antes eran 5 cada 35 s: ~500 por hora, y con 4 personas en el sistema
  // en un par de horas se atinaba al PIN de alguien.
  assert.ok(probados <= 60, `en una hora se probaron ${probados} PIN`);
});

test('pero al mesero que se equivoca cinco veces sólo lo frena medio minuto', async () => {
  const { frenoActivo, anotarIntentoFallido, limpiarIntentos } = await import('../servidor/auth.js');
  conReloj((avanzar) => {
    for (let i = 0; i < 5; i++) anotarIntentoFallido('10.0.0.7');
    assert.ok(frenoActivo('10.0.0.7') <= 30, 'la primera vez, medio minuto');
    avanzar(31_000);
    assert.equal(frenoActivo('10.0.0.7'), 0);
    // Entra bien: queda en ceros, la siguiente vez vuelve a ser medio minuto.
    limpiarIntentos('10.0.0.7');
    for (let i = 0; i < 5; i++) anotarIntentoFallido('10.0.0.7');
    assert.ok(frenoActivo('10.0.0.7') <= 30);
  });
});

/* ── 6. Los respaldos ──────────────────────────────────────────────────── */

test('los respaldos de cada hora no se guardan los 30 días: de los días pasados queda uno por día', () => {
  const dir = rutas.DIR_RESPALDOS;
  mkdirSync(dir, { recursive: true });
  const ahora = Date.now();
  const HORA = 3600_000;
  const dd = (n) => String(n).padStart(2, '0');

  // Diez días de respaldos cada hora, más el del cierre de turno de cada día.
  for (let h = 0; h < 10 * 24; h++) {
    const d = new Date(ahora - h * HORA - 60_000);
    const marca = `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}_${dd(d.getHours())}-${dd(d.getMinutes())}-00`;
    const nombre = h % 24 === 5 ? `resta-${marca}_cierre-de-turno.db` : `resta-${marca}_automatico.db`;
    const ruta = join(dir, nombre);
    writeFileSync(ruta, 'copia');
    utimesSync(ruta, d, d);
  }

  respaldo.limpiarViejos();

  const quedan = respaldo.listar();
  const dia = (m) => new Date(m).toLocaleDateString('sv-SE');
  const hace48 = ahora - 48 * HORA;
  const automaticosViejos = quedan.filter((r) => r.momento < hace48 && r.nombre.endsWith('_automatico.db'));
  const porDia = new Map();
  for (const r of automaticosViejos) porDia.set(dia(r.momento), (porDia.get(dia(r.momento)) ?? 0) + 1);

  assert.ok([...porDia.values()].every((n) => n === 1), `de cada día pasado, una sola automática: ${JSON.stringify([...porDia])}`);
  assert.ok(porDia.size >= 7, 'pero de cada día queda una');
  assert.equal(quedan.filter((r) => r.nombre.endsWith('_cierre-de-turno.db')).length, 10,
    'las del cierre de turno no se tocan');
  assert.ok(quedan.filter((r) => r.momento >= hace48).length >= 47, 'las de las últimas 48 horas se quedan todas');
  // 48 de las últimas 48 h + de cada día pasado su automática y su cierre.
  assert.ok(readdirSync(dir).length <= 70, `de 240 copias quedan las que sirven (${readdirSync(dir).length})`);
});

/* ── 7. Clientes ───────────────────────────────────────────────────────── */

test('al que sólo tiene su número no le llega «¡Hola 55!»', async () => {
  const { personalizar } = await import('../nucleo/clientes.js');
  assert.equal(personalizar('¡Hola {nombre}! 👋', { nombre: '55 1234 5678' }), '¡Hola! 👋');
  assert.equal(personalizar('Hola {nombre}, un aviso', { nombre: '…5678' }), 'Hola, un aviso');
  // Con nombre de verdad, igual que siempre.
  assert.equal(personalizar('¡Hola {nombre}! 👋', { nombre: 'Lupita Ruiz' }), '¡Hola Lupita! 👋');
});

test('el cliente que sólo tiene su número no deja ese número de nombre de la cuenta', () => {
  K.registrar({ nombre: '+52 1 33 4444 7777', origen: 'reta' });
  const [c] = K.buscarClientes('3344447777', { verTelefono: true });
  assert.ok(c, 'la caja lo encuentra por su número');
  // Lo que se escoge de la lista se vuelve el nombre de la mesa, y Mesas lo ven los meseros.
  assert.ok(!c.nombre.replace(/\D/g, '').includes('33444477'), `el nombre no lleva el número entero: «${c.nombre}»`);
  assert.equal(c.nombre, '…7777');
  assert.equal(c.telefono, '33 4444 7777', 'la caja sí ve el teléfono completo, aparte');
});
