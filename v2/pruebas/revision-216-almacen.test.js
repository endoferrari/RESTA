/**
 * PRUEBAS · REVISIÓN 2.1.6 · ALMACÉN, CARTA Y PLANTILLA
 * ─────────────────────────────────────────────────────────────────────────────
 * Se corren con:   npm test
 *
 * Cada prueba de este archivo nació de una falla que se reprodujo ANTES de
 * arreglarla. Dicen, en el nombre, lo que le pasaba al bar.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-rev216-almacen-'));
process.env.RESTA_DATOS = CARPETA;

let abrirBase, cerrarBase, base;
let abrirCuenta, anotarLinea, buscarCuenta;
let registrarCobro, anularUltimoPago, abrirTurno;
let existenciaDe, registrarCompra, existencias, cambiarAlmacenActivo, movimientosDe;
let arqueoInicial, registrarConteo, queComprar;
let listarProductos, buscarProducto, menuCompleto, editarFamilia, agregarOpcion;
let filasDeLaPlantilla, aplicarPlantilla, marcaDeLaHoja;
let interpretar, leerCSV, precioDeTexto, renglonesDeLaPlantilla, hojaCSV;
let ayudaDeLaPlantilla, COLUMNAS;
let parseOpciones, textoOpciones;

let ANA, CAJA, ADMIN;
let cerveza, whisky;

/** El renglón de la hoja tal como lo manda la pantalla al servidor. */
const renglon = (f) => ({
  id: f.id ?? null, nombre: f.nombre, precio: f.precio, familia: f.familia,
  icono: f.icono ?? '', submenu: f.submenu ?? '',
  inventario: f.inventario ?? '', existencia: f.existencia ?? '',
  unidad: f.unidad ?? '', envase: f.envase ?? '', porciones: f.porciones ?? '',
});

/** La carta de hoy como renglones, como si se acabara de bajar la hoja. */
function laHojaDeHoy() {
  return filasDeLaPlantilla().map((f) => renglon({
    ...f,
    // En la hoja el precio va en pesos con dos decimales; la pantalla lo
    // vuelve a centavos partiendo el texto.
    precio: Number(f.precio.replace('.', '')),
  }));
}

function venderYCobrar(nombre, cosas) {
  const { cuenta } = abrirCuenta({ nombre, usuario: ANA });
  for (const [p, cant] of cosas) {
    anotarLinea({ cuentaId: cuenta.id, productoId: p.id, cant, usuario: ANA });
  }
  const total = buscarCuenta(cuenta.id).totales.total;
  const r = registrarCobro({ cuentaId: cuenta.id, metodo: 'efectivo', recibido: total, usuario: CAJA });
  return { cuentaId: cuenta.id, ...r };
}

before(async () => {
  ({ abrirBase, cerrarBase, base } = await import('../datos/conexion.js'));
  ({ abrirCuenta, anotarLinea, buscarCuenta } = await import('../datos/repos/cuentas.js'));
  ({ registrarCobro, anularUltimoPago } = await import('../datos/repos/cobro.js'));
  ({ abrirTurno } = await import('../datos/repos/turnos.js'));
  ({ existenciaDe, registrarCompra, existencias, cambiarAlmacenActivo, movimientosDe,
    arqueoInicial, registrarConteo, queComprar } = await import('../datos/repos/almacen.js'));
  ({ listarProductos, buscarProducto, menuCompleto, editarFamilia, agregarOpcion } =
    await import('../datos/repos/productos.js'));
  ({ filasDeLaPlantilla, aplicarPlantilla, marcaDeLaHoja } = await import('../datos/plantilla-carta.js'));
  ({ interpretar, leerCSV, precioDeTexto, renglonesDeLaPlantilla } =
    await import('../cliente/js/leer-tabla.js'));
  ({ hojaCSV } = await import('../cliente/js/escribir-tabla.js'));
  ({ ayudaDeLaPlantilla, COLUMNAS } = await import('../datos/plantilla-carta.js'));
  ({ parseOpciones, textoOpciones } = await import('../nucleo/opciones.js'));
  const { crearUsuario } = await import('../datos/repos/usuarios.js');

  abrirBase({ silencioso: true });

  ANA   = crearUsuario({ nombre: 'Ana',     pin: '1111', rol: 'mesero' });
  CAJA  = crearUsuario({ nombre: 'Caja',    pin: '2222', rol: 'caja' });
  ADMIN = crearUsuario({ nombre: 'Rosendo', pin: '9999', rol: 'admin' });
  abrirTurno({ fondo: 0, usuario: CAJA });

  const bebidas = listarProductos({ familia: 'Bebidas' });
  cerveza = bebidas.find((p) => p.nombre === 'Cerveza');
  whisky  = bebidas.find((p) => p.nombre === 'Whisky Chivas');
});

after(() => {
  cerrarBase();
  rmSync(CARPETA, { recursive: true, force: true });
});

/* ── El almacén al anular un cobro ─────────────────────────────────────── */

test('anular el cobro y volver a cobrar NO descuenta dos veces las cervezas', () => {
  registrarCompra({ compras: [{ productoId: cerveza.id, envases: 1 }], usuario: ADMIN });
  const antes = existenciaDe(cerveza.id);

  const { cuentaId, ticket } = venderYCobrar('Mesa 31', [[cerveza, 2]]);
  assert.ok(ticket, 'la cuenta se cerró');
  assert.equal(existenciaDe(cerveza.id), antes - 2);

  // Se cobró en efectivo y era con tarjeta: se anula el pago, la cuenta se
  // reabre y se vuelve a cobrar bien. Las dos cervezas salieron UNA vez.
  anularUltimoPago({ cuentaId, motivo: 'era con tarjeta', usuario: CAJA });
  const total = buscarCuenta(cuentaId).totales.total;
  registrarCobro({ cuentaId, metodo: 'tarjeta', monto: total, usuario: CAJA });

  assert.equal(existenciaDe(cerveza.id), antes - 2,
    'el refrigerador perdió 2 cervezas, no 4');
});

/* ── La lista del proveedor no es la plantilla ─────────────────────────── */

test('la lista del proveedor con columna «Código» NO se toma como la plantilla de RESTA', () => {
  // Así mandan sus precios casi todos los proveedores: con SU código. Tomarlo
  // por la Clave de RESTA renombraba el producto 1, el 2, el 3… de la carta
  // con los nombres del proveedor, y ofrecía dar de baja todo lo demás.
  const filas = leerCSV(
    'Código,Producto,Precio\n' +
    '1,Corona 355 ml,18.50\n' +
    '2,Victoria 355 ml,17.00\n' +
    '3,Modelo Especial,19.00\n');

  const r = interpretar(filas);
  assert.equal(r.productos.length, 3);
  assert.equal(r.esPlantilla, false, 'el código del proveedor no es la Clave de RESTA');
});

test('una columna «ID» de otro sistema tampoco se toma como la Clave de RESTA', () => {
  const r = interpretar(leerCSV('ID;Nombre;Precio\n7;Agua;20\n8;Refresco;25\n'));
  assert.equal(r.esPlantilla, false);
});

test('la plantilla de RESTA, con su columna «Clave», sí se reconoce', () => {
  const r = interpretar(leerCSV('Clave;Producto;Precio;Familia\n35;Cerveza;45.00;Bebidas\n'));
  assert.equal(r.esPlantilla, true);
  assert.equal(r.productos[0].clave, '35');
});

/* ── Leer el precio de una celda ───────────────────────────────────────── */

test('un precio calculado con fórmula en Excel no pierde un centavo', () => {
  // Subir 16 % la carta con «=D5*1.16» deja en la celda 57.99999999999999,
  // y Excel lo guarda así aunque enseñe $58.00. Cortando en dos decimales
  // salía $57.99: la regla de `aCentavos()` es que el tercero decide.
  assert.equal(precioDeTexto('57.999999999999993'), 5800);
  assert.equal(precioDeTexto('28.749999999999996'), 2875);
  assert.equal(precioDeTexto('49.500000000000007'), 4950);
});

test('los precios de siempre se siguen leyendo igual', () => {
  assert.equal(precioDeTexto('45'), 4500);
  assert.equal(precioDeTexto('45.50'), 4550);
  assert.equal(precioDeTexto('45.5'), 4550);
  assert.equal(precioDeTexto('$1,250'), 125000);
  assert.equal(precioDeTexto('1,250.50'), 125050);
  assert.equal(precioDeTexto('45,50'), 4550);
  assert.equal(precioDeTexto('$ 45.00 MXN'), 4500);
  assert.equal(precioDeTexto(''), null);
  assert.equal(precioDeTexto('N/A'), null);
});

test('un renglón de la hoja con precio ilegible NO sale como «ya no viene en la hoja»', () => {
  // Si se le borró el precio a la Coca, ese renglón no entra… pero tampoco
  // se puede tomar por «falta en la hoja»: con la casilla de bajas marcada
  // (por otro producto que sí se quitó), la Coca se daba de baja.
  const { productos } = interpretar(leerCSV(
    'Clave;Producto;Precio;Familia\n' +
    '35;Cerveza;45.00;Bebidas\n' +
    '36;Coca-Cola;;Bebidas\n'));

  const { renglones, malos } = renglonesDeLaPlantilla(productos);

  assert.equal(malos.length, 1, 'se avisa por nombre que no va a entrar');
  const coca = renglones.find((r) => r.nombre === 'Coca-Cola');
  assert.ok(coca, 'pero viaja al servidor, que la reconoce como presente');
  assert.equal(coca.id, '36');
  assert.equal(coca.precio, null, 'sin inventarle un precio');
});

test('subir la lista del proveedor NO regresa a la carta lo que se dio de baja', async () => {
  // El proveedor manda TODO lo que vende, también lo que el bar ya dejó de
  // vender. Antes, cualquier producto dado de baja que viniera en su lista
  // volvía a la pantalla de venta sin que nadie lo pidiera.
  const { crearServidor } = await import('../servidor/index.js');
  const { abrirSesion } = await import('../datos/repos/usuarios.js');
  const { apagarProducto } = await import('../datos/repos/productos.js');

  const vino = listarProductos({ familia: 'Bebidas' }).find((p) => /Vino/.test(p.nombre));
  apagarProducto(vino.id);

  const app = await crearServidor();
  try {
    const r = await app.inject({
      method: 'POST', url: '/api/productos/importar',
      headers: { 'x-pase': abrirSesion(ADMIN.id) },
      payload: { renglones: [
        { nombre: vino.nombre, precio: 99000, familia: 'Bebidas' },
        // Y un renglón sin precio no da de alta un producto en $0.
        { nombre: 'Agua del proveedor', precio: null, familia: 'Bebidas' },
      ] },
    });
    assert.equal(r.statusCode, 200);

    const despues = buscarProducto(vino.id);
    assert.equal(despues.activo, false, 'sigue dado de baja');
    assert.equal(despues.precio, 99000, 'pero con el precio nuevo, por si vuelve');

    assert.ok(!listarProductos().some((p) => p.nombre === 'Agua del proveedor'),
      'sin precio no entra');
    assert.ok(r.json().informe.omitidos.some((o) => o.nombre === 'Agua del proveedor'));
  } finally {
    await app.close();
  }
});

/* ── La plantilla: renglones copiados, submenús y existencias ──────────── */

test('copiar un renglón en Excel (con la misma Clave) NO le cambia el nombre al original', () => {
  // Lo natural para dar de alta «Whisky Chivas 18» es copiar el renglón del
  // Chivas y cambiarle el nombre. La copia se lleva la Clave del original, y
  // antes el segundo renglón RENOMBRABA el Chivas: la carta se quedaba sin él.
  const hoja = laHojaDeHoy();
  const chivas = hoja.find((r) => r.id === whisky.id);
  hoja.push({ ...chivas, nombre: 'Whisky Chivas 18', precio: 18000 });

  const informe = aplicarPlantilla({ renglones: hoja, usuario: ADMIN });

  assert.equal(buscarProducto(whisky.id).nombre, 'Whisky Chivas', 'el original sigue igual');
  assert.equal(buscarProducto(whisky.id).precio, whisky.precio);
  const nuevo = listarProductos({ familia: 'Bebidas' }).find((p) => p.nombre === 'Whisky Chivas 18');
  assert.ok(nuevo, 'la copia entró como producto nuevo');
  assert.equal(nuevo.precio, 18000);
  assert.equal(informe.nuevos, 1);
});

test('un submenú mal escrito en la hoja NO borra el submenú que ya tenía', () => {
  const conSubmenu = listarProductos({ familia: 'Bebidas' }).find((p) => p.opciones?.length > 1);
  const antes = buscarProducto(conSubmenu.id).opciones;

  const hoja = laHojaDeHoy();
  // Se le borraron los dos puntos a una pregunta al corregir en Excel.
  const r = hoja.find((x) => x.id === conSubmenu.id);
  r.submenu = r.submenu.replace(':', '');

  const informe = aplicarPlantilla({ renglones: hoja, usuario: ADMIN });

  assert.deepEqual(buscarProducto(conSubmenu.id).opciones, antes,
    'el mesero dejaría de preguntar «¿derecho o puesto?» sin que nadie lo note');
  assert.ok(informe.avisos.some((o) => o.nombre === conSubmenu.nombre && /submen/i.test(o.motivo)),
    'y se avisa que ese submenú no se entendió');
  assert.ok(!informe.omitidos.some((o) => o.nombre === conSubmenu.nombre),
    'el renglón sí entró: sólo su submenú no se usó');
});

test('un precio vacío que llegue al servidor NO deja el producto en $0', () => {
  // `Number(null)` y `Number('')` dan 0, que pasa por un precio válido: la
  // cerveza quedaba regalada. Un precio que no viene se omite, como uno en letras.
  const papas = listarProductos({ familia: 'Comida' }).find((p) => p.nombre === 'Papas');
  const hoja = laHojaDeHoy();
  const r = hoja.find((x) => x.id === papas.id);
  r.precio = null;

  const informe = aplicarPlantilla({ renglones: hoja, usuario: ADMIN });

  assert.equal(buscarProducto(papas.id).precio, papas.precio);
  assert.ok(informe.omitidos.some((o) => o.nombre === 'Papas'));

  r.precio = '';
  aplicarPlantilla({ renglones: hoja, usuario: ADMIN });
  assert.equal(buscarProducto(papas.id).precio, papas.precio);
});

/* ── La plantilla y el inventario encendido ────────────────────────────── */

test('una existencia con decimales en la hoja NO se lee multiplicada por diez', () => {
  cambiarAlmacenActivo({ activo: true, usuario: ADMIN });

  const hoja = laHojaDeHoy();
  const r = hoja.find((x) => x.id === whisky.id);
  r.existencia = '30.0';          // así lo escribe Excel con formato de un decimal

  aplicarPlantilla({ renglones: hoja, usuario: ADMIN });
  assert.equal(existenciaDe(whisky.id), 30, '«30.0» son 30 copas, no 300');

  r.existencia = '12.5';          // media copa no existe: no se adivina
  aplicarPlantilla({ renglones: hoja, usuario: ADMIN });
  assert.equal(existenciaDe(whisky.id), 30, '«12.5» no se vuelve 125 copas');

  r.existencia = '1,250';         // los miles sí se entienden
  aplicarPlantilla({ renglones: hoja, usuario: ADMIN });
  assert.equal(existenciaDe(whisky.id), 1250);

  r.existencia = '30 copas';      // con la unidad escrita, también
  aplicarPlantilla({ renglones: hoja, usuario: ADMIN });
  assert.equal(existenciaDe(whisky.id), 30);
});

test('subir en la noche la hoja bajada en la tarde NO regresa al almacén lo que se vendió', () => {
  cambiarAlmacenActivo({ activo: true, usuario: ADMIN });

  // En la tarde se baja la hoja para corregir precios. Trae la existencia
  // de ese momento.
  const marca = marcaDeLaHoja();
  const hoja = laHojaDeHoy();
  const enLaHoja = Number(hoja.find((x) => x.id === cerveza.id).existencia);
  assert.equal(enLaHoja, existenciaDe(cerveza.id));

  // Mientras se corrige en Excel, el bar sigue trabajando: salen 3 cervezas.
  venderYCobrar('Mesa 32', [[cerveza, 3]]);
  assert.equal(existenciaDe(cerveza.id), enLaHoja - 3);

  // En la noche se sube con un precio cambiado y la existencia sin tocar.
  hoja.find((x) => x.id === cerveza.id).precio += 500;
  const informe = aplicarPlantilla({ renglones: hoja, usuario: ADMIN, marca });

  assert.equal(existenciaDe(cerveza.id), enLaHoja - 3,
    'esas 3 cervezas ya no están en el refrigerador');
  assert.equal(informe.inventario.ajustados, 0);
});

test('la marca viaja escrita en la hoja y se vuelve a leer al subirla', async () => {
  // Es la misma hoja que arma la pantalla: ayuda arriba, títulos, renglones.
  const marca = marcaDeLaHoja();
  const filas = [
    ...ayudaDeLaPlantilla({ conInventario: true, marca }),
    COLUMNAS.map((c) => c.titulo),
    ...filasDeLaPlantilla().map((f) => COLUMNAS.map((c) => f[c.clave] ?? '')),
  ];

  const leida = interpretar(leerCSV(await hojaCSV(filas).text()));
  assert.equal(leida.esPlantilla, true);
  assert.equal(leida.marca, marca);
  assert.equal(leida.productos.length, filasDeLaPlantilla().length,
    'el renglón de la marca no se confunde con un producto');

  // Una hoja sin ese renglón (vieja, o se borró) sigue sirviendo, como antes.
  assert.equal(interpretar(leerCSV('Clave;Producto;Precio\n35;Cerveza;45\n')).marca, null);
});

test('lo que sí se CONTÓ y se escribió en la hoja sí ajusta la existencia', () => {
  const marca = marcaDeLaHoja();
  const hoja = laHojaDeHoy();
  venderYCobrar('Mesa 33', [[cerveza, 1]]);

  hoja.find((x) => x.id === cerveza.id).existencia = '7';
  const informe = aplicarPlantilla({ renglones: hoja, usuario: ADMIN, marca });

  assert.equal(existenciaDe(cerveza.id), 7);
  assert.equal(informe.inventario.ajustados, 1);
});

/* ── Lo que nadie ha contado ───────────────────────────────────────────── */

test('lo que nunca se ha contado NO sale «se acabó» ni en la lista de compras', () => {
  // Con el inventario apagado se venden 3 copas de ron: por dentro se anotan,
  // y su existencia queda en −3. Se enciende el inventario y en el arqueo se
  // cuenta SÓLO la cerveza. El ron y el tequila, que nadie contó, salían en
  // rojo «se acabó» (el ron como «-3 copas») y en «Qué comprar», aunque la
  // pantalla del arqueo promete «lo que dejes vacío, RESTA ni lo mira».
  const bebidas = listarProductos({ familia: 'Bebidas' });
  const ron = bebidas.find((p) => p.nombre === 'Ron Bacardí blanco');
  const tequila = bebidas.find((p) => p.nombre === 'Tequila Don Julio 70');

  cambiarAlmacenActivo({ activo: false, usuario: ADMIN });
  venderYCobrar('Mesa 40', [[ron, 3]]);
  cambiarAlmacenActivo({ activo: true, usuario: ADMIN });
  arqueoInicial({ conteos: [{ productoId: cerveza.id, contado: 48 }], usuario: ADMIN });

  for (const p of [ron, tequila]) {
    const fila = existencias().find((x) => x.id === p.id);
    assert.ok(fila, `${p.nombre} se sigue controlando: el arqueo no lo tocó`);
    assert.equal(fila.semaforo.color, 'gris', `${p.nombre}: no se sabe cuánto hay, y se dice`);
    assert.doesNotMatch(fila.texto, /-/, 'sin números negativos que nadie contó');
    assert.ok(!queComprar({ diasACubrir: 7 }).lista.some((x) => x.id === p.id),
      `${p.nombre} no se pide sin saber cuánto hay`);
  }

  // En cuanto alguien lo cuenta, el ron vuelve a tener números.
  registrarConteo({ conteos: [{ productoId: ron.id, contado: 4 }], usuario: ADMIN });
  const elRon = existencias().find((x) => x.id === ron.id);
  assert.notEqual(elRon.semaforo.color, 'gris');
  assert.equal(elRon.existencia, 4);

  // Y contar 0 también es contar —«no queda nada»—, aunque el sistema ya
  // dijera 0 y no haya diferencia que anotar.
  arqueoInicial({ conteos: [{ productoId: tequila.id, contado: 0 }], usuario: ADMIN });
  assert.equal(existencias().find((x) => x.id === tequila.id).semaforo.color, 'rojo');
});

/* ── La proyección: cuánto se vende de verdad ──────────────────────────── */

test('un licor que casi no se vende NO parece venderse cada semana', () => {
  // Se lleva desde hace meses; en las últimas ocho semanas sólo salieron dos
  // copas, hace dos días. Antes la ventana empezaba en esa venta y la
  // proyección creía que se venden 2 copas CADA semana: se compraba de más.
  const licor = listarProductos({ familia: 'Bebidas' }).find((p) => p.nombre === 'Licor 43');
  const dia = (n) => base().prepare(`SELECT date('now','localtime', ?) AS d`).get(`${n} days`).d;
  const mover = base().prepare(`
    INSERT INTO movimientos_stock (producto_id, tipo, cantidad, motivo, fecha)
    VALUES (?, ?, ?, 'prueba', ?)`);
  mover.run(licor.id, 'conteo', 30, dia(-120));
  mover.run(licor.id, 'venta', -2, dia(-2));

  const fila = existencias().find((p) => p.id === licor.id);
  const historia = 56;
  assert.equal(fila.ventana.desde, dia(-historia),
    'la ventana es de las ocho semanas que se miraron, no de dos días');
});

/* ── Lo que está escondido no se vende ─────────────────────────────────── */

test('los productos de una familia apagada NO salen en la venta (ni en el buscador)', () => {
  const souvenirs = listarProductos().find((p) => p.familia !== 'Bebidas' && p.familia !== 'Comida');
  assert.ok(souvenirs, 'hay productos fuera de Bebidas y Comida');
  editarFamilia({ clave: souvenirs.familia, activa: false });

  const menu = menuCompleto();
  assert.ok(!menu.familias.some((f) => f.clave === souvenirs.familia), 'la pestaña ya no sale');
  assert.ok(!menu.productos.some((p) => p.familia === souvenirs.familia),
    'y sus productos tampoco: el buscador los encontraba igual');

  editarFamilia({ clave: souvenirs.familia, activa: true });
  assert.ok(menuCompleto().productos.some((p) => p.id === souvenirs.id), 'al prenderla regresan');
});

/* ── Nombres repetidos ─────────────────────────────────────────────────── */

test('«PIÑA COLADA» en mayúsculas no se da de alta junto a «Piña colada»', async () => {
  // SQLite sólo baja a minúsculas la A–Z sin acentos: «PIÑA» quedaba «piÑa»
  // y no chocaba con «piña». En la carta salían dos piñas coladas, y al
  // anotar el mesero tocaba la que fuera.
  const { crearProducto, crearFamilia, editarProducto } = await import('../datos/repos/productos.js');

  crearProducto({ nombre: 'Piña colada', precio: 9000, familia: 'Bebidas' });
  assert.throws(
    () => crearProducto({ nombre: 'PIÑA COLADA', precio: 9000, familia: 'Bebidas' }),
    /ya está en esa familia/);

  const otra = crearProducto({ nombre: 'Agua de jamaica', precio: 3000, familia: 'Bebidas' });
  assert.throws(
    () => editarProducto({ id: otra.id, nombre: 'PIÑA COLADA' }),
    /Ya hay otro/);

  crearFamilia({ nombre: 'Cafés' });
  assert.throws(() => crearFamilia({ nombre: 'CAFÉS' }), /Ya existe una familia/);
});

/* ── La petición especial del mesero ───────────────────────────────────── */

test('la petición del mesero con una coma no se parte en dos botones al guardar el producto', () => {
  const p = listarProductos({ familia: 'Bebidas' }).find((x) => x.opciones?.some((o) => o.g === 'Hielo'));
  const { opcion } = agregarOpcion({ productoId: p.id, grupo: 'Hielo', opcion: 'Poco hielo, sin popote' });

  // Configuración y la hoja de Excel guardan el submenú como TEXTO; al
  // volverlo a leer, la coma partía la petición en dos respuestas distintas.
  const ida = buscarProducto(p.id).opciones;
  const vuelta = parseOpciones(textoOpciones(ida));
  assert.deepEqual(vuelta, ida, 'el submenú se lee igual de ida y de vuelta');
  assert.ok(vuelta.find((o) => o.g === 'Hielo').ops.includes(opcion));
});
