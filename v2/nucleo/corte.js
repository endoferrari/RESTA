/**
 * NÚCLEO · CORTE DE CAJA
 * ─────────────────────────────────────────────────────────────────────────────
 * Las cuentas del día, o del turno: cuánto se vendió, cómo pagó la gente,
 * cuánto se regaló, y —lo que de verdad importa— **cuánto dinero debería
 * haber en el cajón**.
 *
 * La pregunta que este archivo contesta es siempre la misma:
 *
 *      fondo con el que se abrió
 *    + todo lo que entró en efectivo
 *    = lo que debe haber
 *
 * Si lo que hay es menos, falta dinero. Y como cada peso viene de un pago
 * registrado en una cuenta, y cada cortesía y cada cancelación quedaron
 * registradas con nombre y motivo, siempre hay a dónde ir a ver.
 *
 * Este archivo NO sabe de base de datos ni de impresora. Recibe la lista de
 * tickets y de pagos y devuelve números. Por eso se puede probar entero sin
 * vender nada.
 */

import { sumar } from './dinero.js';

export const METODOS = ['efectivo', 'tarjeta', 'transferencia'];

/**
 * EL CORTE.
 *
 * Dos preguntas distintas, que antes salían de lo mismo:
 *
 *   · ¿Cuánto se VENDIÓ? → los tickets: una cuenta se vende cuando se
 *     liquida. Consumo, descuentos, propinas, lo más vendido.
 *   · ¿Cuánto ENTRÓ al cajón? → los pagos que de verdad se recibieron en el
 *     turno, se haya liquidado su cuenta o no.
 *
 * Mientras toda cuenta se cobraba entera en la misma noche las dos daban
 * igual. Con las cuentas por cobrar ya no: tres amigos pagan su parte el
 * sábado y el cuarto se va debiendo. El efectivo de los tres está en el cajón
 * del sábado, pero la cuenta no se vende sino hasta el miércoles, cuando
 * regresa el cuarto. Si el cajón se calculara con los tickets, el sábado
 * saldría «sobran» y el miércoles «faltan».
 *
 * @param tickets       los tickets del periodo (los anulados NO se pasan)
 * @param pagos         los pagos que ENTRARON en el periodo:
 *                      [{ id, cuentaId, nombre, metodo, monto, cambio, cuenta }].
 *                      Si no se pasan (null), son los de los tickets, como
 *                      antes: así se sigue pudiendo pedir el corte de una
 *                      lista de tickets sueltos.
 * @param cancelados    [{ nombre, motivo, total, usuario }] cuentas canceladas
 * @param fondo         con cuánto se abrió la caja, en centavos
 * @param efectivoContado lo que se contó al cerrar (null si aún no se cierra)
 */
export function calcularCorte({
  tickets = [], pagos = null, cancelados = [], fondo = 0, efectivoContado = null,
} = {}) {
  const buenos = tickets.filter((t) => !t.anulado);

  /* ── Lo que se vendió ────────────────────────────────────────────── */
  const consumo   = sumar(buenos.map((t) => t.totales.consumo));
  const cortesias = sumar(buenos.map((t) => t.totales.cortesias));
  const descuento = sumar(buenos.map((t) => t.totales.descuento));
  const propina   = sumar(buenos.map((t) => t.totales.propina));
  const total     = sumar(buenos.map((t) => t.totales.total));
  const articulos = sumar(buenos.map((t) => t.totales.articulos));

  /* ── Lo que entró, y cómo pagó la gente ──────────────────────────── */
  const conPagos = Array.isArray(pagos);
  const entraron = conPagos
    ? pagos
    : buenos.flatMap((t) => (t.pagos ?? []).map((p) => ({ ...p, cuentaId: t.cuentaId, nombre: t.nombre })));

  const porMetodo = Object.fromEntries(METODOS.map((m) => [m, 0]));
  let cambioEntregado = 0;

  for (const p of entraron) {
    if (porMetodo[p.metodo] === undefined) porMetodo[p.metodo] = 0;
    porMetodo[p.metodo] += Math.trunc(p.monto);
    cambioEntregado += Math.trunc(p.cambio ?? 0);
  }
  const entro = sumar(entraron.map((p) => Math.trunc(p.monto)));

  /* ── Del vendido a lo que entró ──────────────────────────────────── */
  // Las dos diferencias posibles, cada una con nombre para que nadie se
  // confunda al ver que «Total vendido» y «Cómo pagaron» no dan lo mismo:
  //
  //   · abonos: entraron aquí, pero su cuenta no se liquidó en este turno
  //     (sigue abierta, se apartó, o se terminó de cobrar en otro turno).
  //   · cobrado antes: la cuenta se liquidó aquí, pero una parte ya se había
  //     pagado en otro turno (y está en el cajón de ese turno).
  //
  //   total vendido − cobrado antes + abonos = lo que entró
  const abonos = { monto: 0, lista: [] };
  const cobradoAntes = { monto: 0, lista: [] };

  if (conPagos) {
    const conTicket = new Set(buenos.map((t) => t.cuentaId));
    const porCuenta = new Map();
    for (const p of entraron) {
      if (conTicket.has(p.cuentaId)) continue;
      const x = porCuenta.get(p.cuentaId) ?? { cuentaId: p.cuentaId, nombre: p.nombre, monto: 0, cuenta: p.cuenta ?? null };
      x.monto += Math.trunc(p.monto);
      porCuenta.set(p.cuentaId, x);
    }
    abonos.lista = [...porCuenta.values()];
    abonos.monto = sumar(abonos.lista.map((x) => x.monto));

    const aqui = new Set(entraron.map((p) => p.id));
    for (const t of buenos) {
      const antes = sumar((t.pagos ?? []).filter((p) => !aqui.has(p.id)).map((p) => Math.trunc(p.monto)));
      if (antes) cobradoAntes.lista.push({ folio: t.folio, nombre: t.nombre, monto: antes });
    }
    cobradoAntes.monto = sumar(cobradoAntes.lista.map((x) => x.monto));
  }

  /* ── El cajón ────────────────────────────────────────────────────── */
  // El cambio NO se resta: `monto` es lo que se quedó el bar. Si el cliente
  // dio $200 por una cuenta de $150, entraron $200 y salieron $50 — al final
  // en el cajón quedaron los $150 que dice `monto`.
  const efectivoEsperado = Math.trunc(fondo) + porMetodo.efectivo;

  const seContó = Number.isInteger(efectivoContado);
  const diferencia = seContó ? efectivoContado - efectivoEsperado : null;

  /* ── Lo que no se cobró ──────────────────────────────────────────── */
  const canceladas = {
    cuantas: cancelados.length,
    monto: sumar(cancelados.map((c) => Math.trunc(c.total ?? 0))),
    lista: cancelados,
  };

  return {
    tickets: buenos.length,
    anulados: tickets.length - buenos.length,
    articulos,

    consumo,
    cortesias,
    descuento,
    propina,
    total,

    porMetodo,
    cambioEntregado,
    entro,
    abonos,
    cobradoAntes,

    fondo: Math.trunc(fondo),
    efectivoEsperado,
    efectivoContado: seContó ? efectivoContado : null,
    diferencia,
    // Banderas listas, para que la pantalla no tenga que pensar
    cuadra: seContó ? diferencia === 0 : null,
    falta: seContó ? diferencia < 0 : null,

    canceladas,
  };
}

/**
 * Lo más vendido, de mayor a menor.
 *
 * Se cuenta por PIEZAS, no por dinero: al bar le sirve saber que se fueron
 * 80 cervezas para pedirle al proveedor, aunque el whisky haya dejado más.
 * El importe va incluido para poder ver las dos cosas.
 *
 * @param lineas [{ nombre, cant, precio, cortesia }]
 */
export function loMasVendido(lineas = [], cuantos = 10) {
  const por = new Map();

  for (const l of lineas) {
    const clave = l.nombre;
    const actual = por.get(clave) ?? { nombre: clave, piezas: 0, importe: 0, regaladas: 0 };

    actual.piezas += Math.trunc(l.cant);
    if (l.cortesia) actual.regaladas += Math.trunc(l.cant);
    else actual.importe += Math.trunc(l.precio) * Math.trunc(l.cant);

    por.set(clave, actual);
  }

  return [...por.values()]
    .sort((a, b) => b.piezas - a.piezas || b.importe - a.importe)
    .slice(0, cuantos);
}

/**
 * LO VENDIDO, CON CANTIDADES: todo lo que salió, por familia y producto, y
 * debajo de cada producto sus variantes del submenú («Cerveza 12: Heineken 5
 * · Sol 7»).
 *
 * Es la lista que Rosendo pidió para el pedido del proveedor y para contestar
 * «¿cuántas alitas salieron?». A diferencia de `loMasVendido` (que es del
 * papel del corte y sólo ve lo cobrado), aquí cada pieza cae en UNO de tres
 * montones, y los tres suman lo que salió de la barra y la cocina:
 *
 *   · cobrado   → en una cuenta ya pagada
 *   · abierto   → anotado en una mesa que sigue abierta: ya salió, falta
 *                 cobrarlo (y todavía puede cambiar)
 *   · cortesia  → regalado, esté la cuenta cobrada o abierta: no se va a
 *                 cobrar nunca, así que no se mezcla con «en mesas»
 *
 * Lo cancelado no llega aquí: quien junta los renglones ya lo dejó fuera.
 * Se cuenta por PIEZAS, igual que `loMasVendido`, por lo mismo: al proveedor
 * se le piden cervezas, no pesos.
 *
 * @param lineas [{ clave, nombre, icono, familia, detalle, cant, cortesia, abierta, conVariantes }]
 *   clave         qué producto es; junta los renglones del mismo producto
 *   conVariantes  false cuando el detalle NO es una respuesta del submenú
 *                 (la entrada a una reta trae la fecha): no se desglosa
 * @param familias [{ clave, nombre, emoji }] en el orden en que se enseñan
 */
export function agruparVendido(lineas = [], familias = []) {
  const cero = () => ({ cobrado: 0, abierto: 0, cortesia: 0, total: 0 });
  const sumarA = (t, parte, n) => { t[parte] += n; t.total += n; };
  const totales = cero();
  const porFamilia = new Map();

  for (const l of lineas) {
    const n = Math.trunc(l.cant);
    if (!(n > 0)) continue;
    const parte = l.cortesia ? 'cortesia' : l.abierta ? 'abierto' : 'cobrado';
    const claveFamilia = l.familia ?? '';

    let f = porFamilia.get(claveFamilia);
    if (!f) porFamilia.set(claveFamilia, f = { ...cero(), productos: new Map() });

    let p = f.productos.get(l.clave);
    if (!p) {
      f.productos.set(l.clave, p = {
        clave: l.clave, nombre: l.nombre, icono: l.icono ?? '', ...cero(),
        conVariantes: l.conVariantes !== false, variantes: new Map(),
      });
    }
    // El nombre que se queda es el del renglón más nuevo: si renombraron el
    // producto a media noche, la lista habla como la carta de ahora.
    p.nombre = l.nombre;
    p.icono = l.icono ?? p.icono;

    const detalle = String(l.detalle ?? '').trim();
    let v = p.variantes.get(detalle);
    if (!v) p.variantes.set(detalle, v = { detalle, etiqueta: detalle || 'sin especificar', ...cero() });

    for (const t of [totales, f, p, v]) sumarA(t, parte, n);
  }

  const mayorPrimero = (a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre, 'es');
  const armarFamilia = (clave, datos, f) => ({
    clave,
    nombre: datos?.nombre ?? (clave || 'Otros'),
    emoji: datos?.emoji ?? '',
    cobrado: f.cobrado, abierto: f.abierto, cortesia: f.cortesia, total: f.total,
    productos: [...f.productos.values()].map((p) => {
      const variantes = [...p.variantes.values()]
        .sort((a, b) => b.total - a.total || a.etiqueta.localeCompare(b.etiqueta, 'es'));
      // Desglosar sólo dice algo si hay de dónde escoger: «Papas: sin
      // especificar 4» debajo de «Papas 4» es ruido.
      const sirve = p.conVariantes && (variantes.length > 1 || variantes[0]?.detalle !== '');
      return {
        clave: p.clave, nombre: p.nombre, icono: p.icono,
        cobrado: p.cobrado, abierto: p.abierto, cortesia: p.cortesia, total: p.total,
        variantes: sirve ? variantes : [],
      };
    }).sort(mayorPrimero),
  });

  // Primero las familias en el orden de la carta (siempre en el mismo lugar,
  // noche tras noche); luego las que ya no existen, y «Otros» al final.
  const conocidas = new Map(familias.map((f) => [f.clave, f]));
  const salida = [];
  for (const f of familias) {
    if (porFamilia.has(f.clave)) salida.push(armarFamilia(f.clave, f, porFamilia.get(f.clave)));
  }
  const sueltas = [...porFamilia.keys()].filter((k) => !conocidas.has(k))
    .sort((a, b) => (a === '') - (b === '') || a.localeCompare(b, 'es'));
  for (const k of sueltas) salida.push(armarFamilia(k, null, porFamilia.get(k)));

  return {
    totales,
    productos: salida.reduce((n, f) => n + f.productos.length, 0),
    familias: salida,
  };
}

/**
 * Un resumen en frases, para leerlo de un vistazo.
 * Lo usa la pantalla y también el ticket del corte.
 */
export function resumirCorte(corte) {
  const lineas = [];

  lineas.push(`${corte.tickets} cuenta(s) cobrada(s), ${corte.articulos} producto(s)`);

  if (corte.cortesias) lineas.push(`Se regalaron ${(corte.cortesias / 100).toFixed(2)} en cortesías`);
  if (corte.descuento) lineas.push(`Se descontaron ${(corte.descuento / 100).toFixed(2)}`);
  if (corte.abonos?.monto) {
    lineas.push(`Abonos de cuentas que no se cerraron en este turno: ${(corte.abonos.monto / 100).toFixed(2)}`);
  }
  if (corte.cobradoAntes?.monto) {
    lineas.push(`De las cuentas cobradas, ${(corte.cobradoAntes.monto / 100).toFixed(2)} ya se habían pagado en otro turno`);
  }
  if (corte.canceladas.cuantas) {
    lineas.push(`${corte.canceladas.cuantas} cuenta(s) cancelada(s) por ${(corte.canceladas.monto / 100).toFixed(2)}`);
  }
  if (corte.anulados) lineas.push(`${corte.anulados} ticket(s) anulado(s)`);

  if (corte.diferencia === null) {
    lineas.push('Falta contar el efectivo del cajón');
  } else if (corte.diferencia === 0) {
    lineas.push('La caja cuadra exacto');
  } else if (corte.diferencia < 0) {
    lineas.push(`FALTAN ${(Math.abs(corte.diferencia) / 100).toFixed(2)} en el cajón`);
  } else {
    lineas.push(`SOBRAN ${(corte.diferencia / 100).toFixed(2)} en el cajón`);
  }

  return lineas;
}
