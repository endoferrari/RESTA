/**
 * DATOS · ALMACÉN
 * ─────────────────────────────────────────────────────────────────────────────
 * Entradas, salidas y existencias.
 *
 * La existencia NO se guarda en ninguna columna: se suma de la tabla de
 * movimientos. Así siempre se puede contestar «¿y por qué hay 38?» renglón
 * por renglón, en vez de tener un número suelto que alguien cambió y nadie
 * sabe cuándo. Un bar hace unos cientos de movimientos por noche; sumarlos
 * es instantáneo.
 *
 * Los números —cobertura, proyección, lista de compra— los calcula
 * `nucleo/almacen.js`, que es cálculo puro y está probado. Aquí sólo se
 * consulta y se guarda.
 */

import { base, enTransaccion } from '../conexion.js';
import {
  diasDeCobertura, semaforo, listaDeCompra, revisarConteo, enEnvases, textoEnvases,
} from '../../nucleo/almacen.js';
import { anotarEvento } from './eventos.js';
import { leerAjuste, escribirAjuste } from './ajustes.js';

const hoy = () => new Date().toLocaleDateString('sv-SE');

/* ── ¿Este bar lleva inventario? ───────────────────────────────────────── */

/**
 * El interruptor general.
 *
 * Apagado, el almacén NO se enseña por ningún lado: ni el botón de la barra
 * lateral, ni las existencias, ni la lista de compras. Un bar que apenas está
 * aprendiendo a cobrar no tiene por qué cargar con un inventario que todavía
 * no puede mantener.
 *
 * Lo que NO se apaga es el registro: lo que ya está marcado para controlar
 * sigue anotando sus salidas por dentro. Eso no le cuesta nada a nadie y hace
 * que, el día que se encienda, la lista de «qué comprar» ya sepa cuánto se
 * vende un sábado en vez de tener que aprenderlo durante dos semanas.
 */
export function almacenActivo() {
  return leerAjuste('almacen.activo', '0') === '1';
}

/** La foto de cómo está el módulo, para que la pantalla sepa qué enseñar. */
export function estadoDelAlmacen() {
  const arqueo = leerAjuste('almacen.arqueo_inicial', '');
  return {
    activo: almacenActivo(),
    // Sin arqueo, los números del almacén no valen: no hubo un día en que
    // alguien contara de verdad y dijera «de aquí para adelante».
    arqueoHecho: !!arqueo,
    arqueoFecha: arqueo || null,
    controlados: base()
      .prepare('SELECT count(*) AS n FROM productos WHERE controla_stock = 1 AND activo = 1')
      .get().n,
  };
}

/** Enciende o apaga el módulo. Queda registrado quién y cuándo. */
export function cambiarAlmacenActivo({ activo, usuario }) {
  escribirAjuste('almacen.activo', activo ? '1' : '0');

  anotarEvento({
    tipo: activo ? 'almacen.encender' : 'almacen.apagar', usuario,
    detalle: estadoDelAlmacen(),
  });

  return estadoDelAlmacen();
}

export const MOTIVOS_MERMA = [
  'Se cayó / se rompió',
  'Se sirvió mal',
  'Se echó a perder',
  'Se lo llevó un cliente sin pagar',
  'Prueba o degustación',
];

/* ── Qué productos se controlan ────────────────────────────────────────── */

function aProductoDeAlmacen(fila) {
  return {
    id: fila.id,
    nombre: fila.nombre,
    icono: fila.icono,
    familia: fila.familia,
    porcionesPorEnvase: fila.porciones_por_envase,
    envase: fila.envase,
    unidad: fila.unidad,
    activo: fila.activo === 1,
  };
}

export function productosControlados() {
  return base().prepare(`
    SELECT * FROM productos
     WHERE controla_stock = 1 AND activo = 1
     ORDER BY familia, orden, id
  `).all().map(aProductoDeAlmacen);
}

/**
 * A qué producto le baja la existencia cuando se vende éste.
 * La michelada apunta a la cerveza; lo demás se apunta a sí mismo.
 * Devuelve null si ese producto no mueve almacén.
 */
export function aQuienDescuenta(productoId) {
  const p = base()
    .prepare('SELECT id, controla_stock, gasta_producto_id FROM productos WHERE id = ?')
    .get(productoId);
  if (!p) return null;

  if (p.gasta_producto_id) {
    const otro = base()
      .prepare('SELECT id, controla_stock FROM productos WHERE id = ?')
      .get(p.gasta_producto_id);
    return otro?.controla_stock ? otro.id : null;
  }

  return p.controla_stock ? p.id : null;
}

/* ── Existencias ───────────────────────────────────────────────────────── */

/**
 * Lo que hay de un producto. Con `hasta` (el id de un movimiento), lo que
 * había justo después de ese movimiento: es lo que decía la hoja de Excel
 * que se bajó en ese momento.
 */
export function existenciaDe(productoId, { hasta = null } = {}) {
  const { total } = base()
    .prepare(`
      SELECT COALESCE(sum(cantidad), 0) AS total FROM movimientos_stock
       WHERE producto_id = ? AND (? IS NULL OR id <= ?)`)
    .get(productoId, hasta, hasta);
  return total;
}

/**
 * ¿Alguien ha dicho alguna vez cuánto hay de este producto?
 *
 * Con el inventario apagado, lo que ya se controla sigue anotando sus
 * ventas por dentro (para que la proyección aprenda), así que su existencia
 * baja de cero sin que nadie lo haya contado nunca: −3 botellas de vino.
 * Ese número no es de nadie. Sólo un conteo (arqueo, conteo o la hoja) o un
 * pedido que alguien recibió dicen algo de lo que hay en la bodega.
 */
export function seSabeCuantoHay(productoId) {
  return !!base().prepare(`
    SELECT 1 FROM movimientos_stock
     WHERE producto_id = ? AND tipo IN ('conteo', 'compra') LIMIT 1
  `).get(productoId);
}

/** El último movimiento del almacén, para marcar hasta dónde va una hoja. */
export function ultimoMovimiento() {
  return base().prepare('SELECT COALESCE(max(id), 0) AS n FROM movimientos_stock').get().n;
}

/**
 * Las ventas por día de un producto, para proyectar el consumo.
 *
 * Devuelve además la VENTANA observada: desde cuándo se lleva registro de
 * este producto. Sin ella, el promedio por día de la semana se dividiría
 * entre «los sábados que vendieron» en vez de «todos los sábados», y saldría
 * inflado — se compraría de más para siempre.
 */
function ventasPorFecha(productoId, dias) {
  const filas = base().prepare(`
    SELECT fecha, -sum(cantidad) AS vendido
      FROM movimientos_stock
     WHERE producto_id = ? AND tipo = 'venta'
       AND fecha >= date('now','localtime', ?)
     GROUP BY fecha
  `).all(productoId, `-${dias} days`);

  // La ventana empieza cuando empezó a moverse este producto, no hace ocho
  // semanas: uno que se controla desde ayer no se puede promediar sobre
  // ocho sábados que nadie miró.
  //
  // Pero el primer movimiento se busca en TODA la historia, no sólo dentro
  // de las ocho semanas. Antes se buscaba adentro, y en un licor que se
  // lleva desde hace meses y sólo vendió dos copas hace dos días, la ventana
  // empezaba en esa venta: la proyección creía que se venden dos copas CADA
  // semana y la lista de compras pedía de más. La ventana es lo más tarde
  // entre «cuando empezó a llevarse» y «hace `dias` días».
  const { desde } = base().prepare(`
    SELECT max(min(fecha), date('now','localtime', ?)) AS desde
      FROM movimientos_stock
     WHERE producto_id = ?
  `).get(`-${dias} days`, productoId);

  return {
    ventas: Object.fromEntries(filas.map((f) => [f.fecha, f.vendido])),
    ventana: desde ? { desde, hasta: hoy() } : {},
  };
}

/**
 * La foto del almacén: qué hay, para cuántos días alcanza y de qué color.
 * Es lo que pinta la pantalla principal.
 */
export function existencias({ diasACubrir = null } = {}) {
  const cubrir = diasACubrir ?? Number(leerAjuste('almacen.dias_a_cubrir', '7'));
  const historia = Number(leerAjuste('almacen.dias_de_historia', '56'));
  const diaHoy = new Date().getDay();

  return productosControlados().map((p) => {
    const existencia = existenciaDe(p.id);
    const { ventas, ventana } = ventasPorFecha(p.id, historia);

    // Lo que nunca se ha contado NO «se acabó»: no se sabe cuánto hay. Antes
    // salía en rojo («-3 botellas · se acabó») y en la lista de compras, justo
    // lo que el arqueo promete que no pasa con lo que se deja en blanco. Se
    // pinta gris, como lo que todavía no tiene ventas, hasta que alguien lo
    // cuente. Las ventas sí se guardan: el día que se cuente, la proyección
    // ya sabe cuánto se vende.
    if (!seSabeCuantoHay(p.id)) {
      return {
        ...p,
        existencia,
        enEnvases: enEnvases(existencia, p.porcionesPorEnvase),
        texto: 'sin contar',
        dias: null,
        semaforo: { color: 'gris', texto: 'sin contar todavía' },
        sinContar: true,
        ventasPorFecha: ventas,
        ventana,
      };
    }

    const dias = diasDeCobertura(existencia, ventas, diaHoy, ventana);

    return {
      ...p,
      existencia,
      enEnvases: enEnvases(existencia, p.porcionesPorEnvase),
      texto: textoEnvases(existencia, p),
      dias: dias === Infinity ? null : dias,
      semaforo: semaforo(dias, cubrir),
      sinContar: false,
      ventasPorFecha: ventas,
      ventana,
    };
  });
}

/** Qué comprar y cuánto, para llegar cubierto los próximos días. */
export function queComprar({ diasACubrir = null } = {}) {
  const cubrir = diasACubrir ?? Number(leerAjuste('almacen.dias_a_cubrir', '7'));

  return {
    diasACubrir: cubrir,
    // Sin saber cuánto hay no se puede decir cuánto falta: lo que nunca se
    // ha contado no se pide (sale en gris en «Qué hay», para contarlo).
    lista: listaDeCompra(existencias({ diasACubrir: cubrir }).filter((p) => !p.sinContar), {
      diasACubrir: cubrir,
      desdeDiaSemana: new Date().getDay(),
    }),
  };
}

/* ── Mover el almacén ──────────────────────────────────────────────────── */

function anotarMovimiento({ productoId, tipo, cantidad, motivo = null, referencia = null, usuario }) {
  base().prepare(`
    INSERT INTO movimientos_stock
      (producto_id, tipo, cantidad, motivo, referencia, usuario_id, usuario_nom, fecha)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    productoId, tipo, Math.trunc(cantidad), motivo, referencia,
    usuario?.id ?? null, usuario?.nombre ?? null, hoy(),
  );
}

/**
 * LLEGÓ EL PEDIDO.
 * Se captura en ENVASES —«3 cajas»— que es como llega y como se cuenta al
 * recibirlo. El sistema lo pasa a porciones.
 *
 * @param compras [{ productoId, envases }]
 */
export function registrarCompra({ compras, usuario }) {
  return enTransaccion(() => {
    const guardadas = [];

    for (const { productoId, envases } of compras) {
      const cuantos = Math.trunc(envases);
      if (!Number.isInteger(cuantos) || cuantos === 0) continue;

      const p = base()
        .prepare('SELECT * FROM productos WHERE id = ? AND controla_stock = 1')
        .get(productoId);
      if (!p) throw new Error('Ese producto no se controla en el almacén.');

      const porciones = cuantos * p.porciones_por_envase;

      anotarMovimiento({
        productoId, tipo: 'compra', cantidad: porciones,
        motivo: `${cuantos} ${p.envase}(s)`, usuario,
      });

      guardadas.push({
        producto: p.nombre, envases: cuantos, porciones,
        existencia: existenciaDe(productoId),
      });
    }

    if (guardadas.length === 0) throw new Error('No anotaste ninguna cantidad.');

    anotarEvento({
      tipo: 'almacen.compra', usuario,
      detalle: { productos: guardadas.length, lista: guardadas },
    });

    return guardadas;
  });
}

/**
 * MERMA: se cayó una botella, se sirvió mal un trago.
 * Tiene que ser de un toque o nadie la anota, y si nadie la anota el
 * inventario se desfasa y en dos meses ya no sirve.
 */
export function registrarMerma({ productoId, porciones, motivo, usuario }) {
  return enTransaccion(() => {
    const cuantas = Math.trunc(porciones);
    if (!Number.isInteger(cuantas) || cuantas <= 0) {
      throw new Error('¿Cuántas se perdieron?');
    }
    if (!motivo?.trim()) throw new Error('Escribe qué pasó.');

    const p = base()
      .prepare('SELECT * FROM productos WHERE id = ? AND controla_stock = 1')
      .get(productoId);
    if (!p) throw new Error('Ese producto no se controla en el almacén.');

    anotarMovimiento({
      productoId, tipo: 'merma', cantidad: -cuantas, motivo: motivo.trim(), usuario,
    });

    anotarEvento({
      tipo: 'almacen.merma', referencia: `producto:${productoId}`, usuario,
      detalle: { producto: p.nombre, porciones: cuantas, motivo: motivo.trim() },
    });

    return { producto: p.nombre, existencia: existenciaDe(productoId) };
  });
}

/**
 * CONTEO FÍSICO.
 * Se cuenta de verdad y el sistema anota la diferencia. Esto es lo que
 * mantiene vivo el inventario: sin un conteo cada tanto la cuenta se desfasa
 * y nadie vuelve a creerle.
 *
 * @param conteos [{ productoId, contado }]  contado en PORCIONES
 */
export function registrarConteo({ conteos, usuario }) {
  return enTransaccion(() => {
    const resultado = [];

    for (const { productoId, contado } of conteos) {
      if (contado === null || contado === undefined || contado === '') continue;

      const p = base()
        .prepare('SELECT * FROM productos WHERE id = ? AND controla_stock = 1')
        .get(productoId);
      if (!p) continue;

      const segunSistema = existenciaDe(productoId);
      const r = revisarConteo({
        contado: Math.trunc(contado),
        segunSistema,
        porcionesPorEnvase: p.porciones_por_envase,
      });

      // Un conteo que cuadra no inventa movimientos… salvo el primero: ése
      // deja dicho que alguien contó, y desde ahí el producto tiene números.
      if (!r.cuadra || !seSabeCuantoHay(productoId)) {
        anotarMovimiento({
          productoId, tipo: 'conteo', cantidad: r.diferencia,
          motivo: r.cuadra
            ? 'Primer conteo: cuadró con lo que decía el sistema'
            : r.falta
              ? `Faltaron ${Math.abs(r.diferencia)} al contar`
              : `Sobraron ${r.diferencia} al contar`,
          usuario,
        });
      }

      resultado.push({ producto: p.nombre, ...r });
    }

    if (resultado.length === 0) throw new Error('No contaste ningún producto.');

    const descuadrados = resultado.filter((r) => !r.cuadra);
    anotarEvento({
      tipo: 'almacen.conteo', usuario,
      detalle: {
        contados: resultado.length,
        descuadrados: descuadrados.length,
        lista: descuadrados.map((r) => ({ producto: r.producto, diferencia: r.diferencia })),
      },
    });

    return resultado;
  });
}

/**
 * Deja la existencia EXACTAMENTE en lo que se contó, anotando la diferencia.
 *
 * Es la pieza que comparten el arqueo y la plantilla de Excel: los dos dicen
 * «hay 84», y los dos tienen que dejar registrado de dónde salió ese 84 para
 * que después se pueda contestar «¿y por qué hay 84?».
 */
export function fijarExistencia({ productoId, contado, motivo, usuario = null, esConteo = false }) {
  const antes = existenciaDe(productoId);
  const diferencia = Math.trunc(contado) - antes;

  // En el arqueo (`esConteo`), el PRIMER conteo queda anotado aunque cuadre:
  // contar 0 de algo que nunca se vendió no deja diferencia, pero sí deja
  // dicho que alguien lo contó; sin ese renglón seguiría «sin contar». La
  // hoja de Excel NO lo pide: su columna Existencia viene llena de fábrica
  // con lo que decía RESTA, y subirla sin tocar no es contar.
  if (diferencia !== 0 || (esConteo && !seSabeCuantoHay(productoId))) {
    anotarMovimiento({ productoId, tipo: 'conteo', cantidad: diferencia, motivo, usuario });
  }

  return { antes, diferencia, cambio: diferencia !== 0 };
}

/**
 * EL ARQUEO INICIAL: la primera vez que se cuenta todo.
 *
 * Es distinto del conteo de cada semana en una cosa que importa mucho: aquí
 * **anotar una cantidad da de alta el producto en el almacén**. Si hubiera
 * que ir primero a «Qué se controla», marcar 40 productos uno por uno y
 * después volver a contarlos, nadie llegaría al final. Se cuenta lo que hay
 * en la bodega, renglón por renglón, y lo que se contó queda controlado.
 *
 * Lo que se deja en blanco NO se toca: ni se controla ni se descontrola. Para
 * decir «de esto no queda nada» se escribe 0, que es distinto de no contarlo.
 *
 * @param conteos [{ productoId, contado }]  contado en la unidad que se vende
 */
export function arqueoInicial({ conteos, usuario }) {
  return enTransaccion(() => {
    const resultado = [];

    for (const { productoId, contado } of conteos) {
      if (contado === null || contado === undefined || contado === '') continue;

      const cuantos = Math.trunc(Number(contado));
      if (!Number.isInteger(cuantos) || cuantos < 0) {
        throw new Error('Las cantidades del arqueo tienen que ser números de 0 en adelante.');
      }

      const p = base().prepare('SELECT * FROM productos WHERE id = ? AND activo = 1').get(productoId);
      if (!p) continue;

      // Una michelada no se guarda en el refrigerador: la cerveza sí. Contar
      // «micheladas» dejaría una existencia que nadie puede reponer.
      if (p.gasta_producto_id) {
        resultado.push({
          producto: p.nombre, omitido: true,
          motivo: 'sale de otro producto, no tiene existencia propia',
        });
        continue;
      }

      const eraNuevo = p.controla_stock !== 1;
      if (eraNuevo) {
        base().prepare(`
          UPDATE productos SET controla_stock = 1, actualizado = datetime('now','localtime')
           WHERE id = ?
        `).run(productoId);
      }

      // La diferencia contra lo que creía el sistema queda anotada, igual que
      // en un conteo normal. Con el almacén recién encendido eso es todo lo
      // que había: la existencia queda exactamente en lo que se contó.
      const { antes, diferencia } = fijarExistencia({
        productoId, contado: cuantos, motivo: 'Arqueo inicial', usuario, esConteo: true,
      });

      resultado.push({ producto: p.nombre, contado: cuantos, antes, diferencia, eraNuevo });
    }

    if (resultado.length === 0) throw new Error('No anotaste ninguna cantidad.');

    // A partir de este día los números del almacén significan algo: hubo
    // alguien que contó de verdad y dijo «de aquí para adelante».
    escribirAjuste('almacen.arqueo_inicial', hoy());

    anotarEvento({
      tipo: 'almacen.arqueo', usuario,
      detalle: {
        contados: resultado.filter((r) => !r.omitido).length,
        dadosDeAlta: resultado.filter((r) => r.eraNuevo).length,
      },
    });

    return resultado;
  });
}

/**
 * LA VENTA DESCUENTA SOLA.
 * Se llama al cerrar el ticket. Nadie captura nada: la salida de mercancía
 * ya quedó registrada al cobrar.
 *
 * Las cortesías TAMBIÉN descuentan: una cerveza regalada salió del
 * refrigerador igual que una vendida.
 */
export function descontarVenta({ cuenta, folio, usuario }) {
  const movidos = [];

  // Una incobrable que se revivió y hoy se cobra: el día que se fueron sin
  // pagar, su mercancía ya salió como MERMA. Si ahora también saliera como
  // venta, las mismas cervezas se descontarían dos veces. Esa merma se
  // regresa (con su misma fecha, igual que `devolverVenta`) y abajo sale como
  // venta: el almacén no cambia, pero ya se sabe que se vendió y no se perdió.
  const regresar = base().prepare(`
    INSERT INTO movimientos_stock
      (producto_id, tipo, cantidad, motivo, referencia, usuario_id, usuario_nom, fecha)
    VALUES (?, 'merma', ?, ?, ?, ?, ?, ?)
  `);
  for (const m of mermaPendiente(cuenta.id)) {
    regresar.run(
      m.producto_id, -m.neto, `Se cobró después (ticket ${folio}): ya no es merma`,
      `cuenta:${cuenta.id}`, usuario?.id ?? null, usuario?.nombre ?? null, m.fecha,
    );
  }

  for (const linea of cuenta.items) {
    const destino = aQuienDescuenta(linea.productoId);
    if (!destino) continue;

    anotarMovimiento({
      productoId: destino,
      tipo: 'venta',
      cantidad: -Math.trunc(linea.cant),
      motivo: linea.nombre,
      referencia: `ticket:${folio}`,
      usuario,
    });

    movidos.push({ productoId: destino, cant: linea.cant });
  }

  return movidos;
}

/**
 * SE ANULÓ EL TICKET: lo que descontó regresa al almacén.
 *
 * Anular el último pago de una cuenta ya cobrada anula su ticket y REABRE la
 * cuenta para cobrarla bien. Al volver a cobrarla, `descontarVenta` corre
 * otra vez. Sin esto las mismas dos cervezas salían dos veces del
 * refrigerador: el inventario quedaba debiendo lo que nunca se fue, y la
 * proyección creía que ese día se vendió el doble.
 *
 * Se regresa como «venta» en positivo, con la MISMA fecha y la misma
 * referencia del ticket: así lo vendido de ese día queda como si no se
 * hubiera cobrado, y el ticket anulado suma cero en el almacén. Nada se
 * borra: el renglón original sigue ahí, con su contraparte al lado.
 */
export function devolverVenta({ folio, motivo = null, usuario }) {
  const referencia = `ticket:${folio}`;

  // Por producto y por día, lo que el ticket dejó fuera. Si ya se había
  // regresado (suma cero), no se vuelve a regresar.
  const pendientes = base().prepare(`
    SELECT producto_id, fecha, sum(cantidad) AS neto
      FROM movimientos_stock
     WHERE referencia = ? AND tipo = 'venta'
     GROUP BY producto_id, fecha
    HAVING neto <> 0
  `).all(referencia);

  const regresar = base().prepare(`
    INSERT INTO movimientos_stock
      (producto_id, tipo, cantidad, motivo, referencia, usuario_id, usuario_nom, fecha)
    VALUES (?, 'venta', ?, ?, ?, ?, ?, ?)
  `);

  for (const m of pendientes) {
    regresar.run(
      m.producto_id, -m.neto,
      `Ticket ${folio} anulado${motivo ? ` · ${motivo}` : ''}`,
      referencia, usuario?.id ?? null, usuario?.nombre ?? null, m.fecha,
    );
  }

  return pendientes.map((m) => ({ productoId: m.producto_id, cant: -m.neto }));
}

/**
 * EL CLIENTE SE FUE SIN PAGAR.
 *
 * La cuenta se cancela —el dinero no entró y así queda registrado— pero la
 * mercancía SÍ salió del refrigerador. Se descuenta como merma, no como
 * venta, porque no se vendió: se perdió.
 *
 * Que sea merma y no venta importa para las cuentas del almacén: si entrara
 * como venta, la proyección de consumo creería que ese día se vendió más de
 * lo real y haría comprar de más para siempre.
 */
export function descontarPorCancelacion({ cuenta, motivo, usuario }) {
  const movidos = [];

  // Lo que ESTA cuenta ya tiene descontado como merma y no ha regresado: una
  // incobrable que se revivió y se volvió a dar por perdida. Esa mercancía
  // ya salió una vez; no sale otra.
  const yaSalio = new Map();
  for (const m of mermaPendiente(cuenta.id)) {
    yaSalio.set(m.producto_id, (yaSalio.get(m.producto_id) ?? 0) - m.neto);
  }

  for (const linea of cuenta.items) {
    const destino = aQuienDescuenta(linea.productoId);
    if (!destino) continue;

    const descontada = Math.min(Math.trunc(linea.cant), yaSalio.get(destino) ?? 0);
    yaSalio.set(destino, (yaSalio.get(destino) ?? 0) - descontada);
    const cant = Math.trunc(linea.cant) - descontada;
    if (cant <= 0) continue;

    anotarMovimiento({
      productoId: destino,
      tipo: 'merma',
      cantidad: -cant,
      motivo: `Se consumió sin pagar · ${linea.nombre} · ${motivo}`,
      referencia: `cuenta:${cuenta.id}`,
      usuario,
    });

    movidos.push({ productoId: destino, cant });
  }

  return movidos;
}

/**
 * Lo que una cuenta tiene descontado como merma «se consumió sin pagar» y
 * todavía no ha regresado, por producto y por día. Sólo existe en las
 * cuentas que se cancelaron como incobrables.
 */
function mermaPendiente(cuentaId) {
  return base().prepare(`
    SELECT producto_id, fecha, sum(cantidad) AS neto
      FROM movimientos_stock
     WHERE referencia = ? AND tipo = 'merma'
     GROUP BY producto_id, fecha
    HAVING neto < 0
  `).all(`cuenta:${cuentaId}`);
}

/* ── Historia ──────────────────────────────────────────────────────────── */

/** Los últimos movimientos de un producto, para contestar «¿por qué hay 38?». */
export function movimientosDe(productoId, cuantos = 50) {
  return base().prepare(`
    SELECT tipo, cantidad, motivo, referencia, usuario_nom, momento
      FROM movimientos_stock
     WHERE producto_id = ?
     ORDER BY id DESC LIMIT ?
  `).all(productoId, cuantos);
}

// «Lo que se vendió hoy, con cantidades» ya no sale de aquí: los
// movimientos del almacén sólo ven lo que se controla, por día de calendario,
// y una michelada sale como cerveza. Vive en `datos/repos/vendido.js`, que
// lee los renglones de las cuentas.

/* ── Configurar qué se controla ────────────────────────────────────────── */

export function configurarProducto({ id, controla, porcionesPorEnvase, envase, unidad, gastaDe }) {
  const p = base().prepare('SELECT * FROM productos WHERE id = ?').get(id);
  if (!p) throw new Error('Ese producto ya no existe.');

  if (porcionesPorEnvase !== undefined) {
    const n = Math.trunc(porcionesPorEnvase);
    if (!Number.isInteger(n) || n < 1) {
      throw new Error('¿Cuántas porciones trae lo que compras? Tiene que ser 1 o más.');
    }
    if (n > 1000) throw new Error('Ese número es demasiado grande. ¿Sobran ceros?');
  }

  // Que un producto no se gaste a sí mismo por una vuelta rara
  if (gastaDe) {
    if (Number(gastaDe) === Number(id)) {
      throw new Error('Un producto no puede gastar de sí mismo; deja el campo vacío.');
    }
    const otro = base()
      .prepare('SELECT nombre, controla_stock, gasta_producto_id FROM productos WHERE id = ?')
      .get(gastaDe);
    if (!otro) throw new Error('Ese producto no existe.');
    if (otro.gasta_producto_id) {
      throw new Error('Ese producto ya gasta de otro. Apunta directo al que se compra.');
    }
    // Sin esto la cadena se rompe en silencio: la michelada apuntaría a una
    // cerveza que nadie cuenta, y al vender no bajaría nada de nada.
    if (!otro.controla_stock) {
      throw new Error(`Primero hay que controlar «${otro.nombre}» en el almacén.`);
    }
  }

  // Lo que gasta de otro NO lleva existencia propia: la michelada no se
  // guarda en el refrigerador, la cerveza sí.
  const controlaFinal = gastaDe ? false : controla;

  base().prepare(`
    UPDATE productos
       SET controla_stock       = COALESCE(?, controla_stock),
           porciones_por_envase = COALESCE(?, porciones_por_envase),
           envase               = COALESCE(?, envase),
           unidad               = COALESCE(?, unidad),
           gasta_producto_id    = ?,
           actualizado          = datetime('now','localtime')
     WHERE id = ?
  `).run(
    controlaFinal === undefined ? null : (controlaFinal ? 1 : 0),
    porcionesPorEnvase === undefined ? null : Math.trunc(porcionesPorEnvase),
    envase === undefined ? null : String(envase).trim(),
    unidad === undefined ? null : String(unidad).trim(),
    gastaDe === undefined ? p.gasta_producto_id : (gastaDe || null),
    id,
  );

  return base().prepare('SELECT * FROM productos WHERE id = ?').get(id);
}

/** Todos los productos con su configuración de almacén, para la pantalla. */
export function configuracionDeAlmacen() {
  return base().prepare(`
    SELECT p.id, p.nombre, p.icono, p.familia, p.activo,
           p.controla_stock, p.porciones_por_envase, p.envase, p.unidad,
           p.gasta_producto_id,
           (SELECT nombre FROM productos q WHERE q.id = p.gasta_producto_id) AS gasta_nombre
      FROM productos p
     WHERE p.activo = 1
     ORDER BY p.familia, p.orden, p.id
  `).all().map((p) => ({
    id: p.id,
    nombre: p.nombre,
    icono: p.icono,
    familia: p.familia,
    controla: p.controla_stock === 1,
    porcionesPorEnvase: p.porciones_por_envase,
    envase: p.envase,
    unidad: p.unidad,
    gastaDe: p.gasta_producto_id,
    gastaNombre: p.gasta_nombre,
  }));
}

/**
 * La lista para el arqueo: TODA la carta, con lo que el sistema cree que hay.
 *
 * Van todos los productos y no sólo los controlados a propósito. El arqueo es
 * el momento en que se decide qué se lleva y qué no, caminando por la bodega
 * con la tablet en la mano; si la lista sólo trajera lo ya marcado, habría que
 * adivinar antes de contar.
 */
export function paraElArqueo() {
  return configuracionDeAlmacen().map((p) => ({
    ...p,
    existencia: p.controla ? existenciaDe(p.id) : 0,
  }));
}
