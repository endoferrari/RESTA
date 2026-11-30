/**
 * IMPRESIÓN · PLANTILLAS
 * ─────────────────────────────────────────────────────────────────────────────
 * Los papeles que salen de la miniprinter:
 *
 *   · comanda → a barra o cocina. SIN precios: al cantinero no le importa
 *               cuánto cuesta, le importa qué preparar y para qué mesa.
 *   · cuenta  → la que pide el cliente antes de pagar. No es comprobante.
 *   · ticket  → el comprobante de que ya pagó, con su folio.
 *   · corte   → el del cierre de caja.
 *   · vendido → lo que salió en la noche, producto por producto.
 *   · prueba  → una tira con todos los formatos, para calibrar la impresora
 *               sin tener que cobrarle a nadie.
 *
 * Todas devuelven un documento (lista de bloques). Quien lo manda a la
 * impresora, o lo vuelca a texto, es otro archivo.
 */

import { formatear } from '../nucleo/dinero.js';
import { soloImprimible } from './escpos.js';
import {
  texto, titulo, dosColumnas, separador, salto, cortar, logo, columnas,
} from './documento.js';

/** La fecha y hora como se leen en el bar, no como las guarda la base. */
function ahora() {
  const d = new Date();
  const dosDigitos = (n) => String(n).padStart(2, '0');
  return {
    fecha: `${dosDigitos(d.getDate())}/${dosDigitos(d.getMonth() + 1)}/${d.getFullYear()}`,
    hora: `${dosDigitos(d.getHours())}:${dosDigitos(d.getMinutes())}`,
  };
}

/**
 * «2026-09-02 21:34:07» → «02/09/2026 21:34».
 * Hace falta para las copias: si el cliente vuelve mañana por su
 * comprobante, la fecha que importa es la del cobro, no la del papel.
 */
function momentoLegible(momento) {
  const [dia, hora = ''] = String(momento).split(/[ T]/);
  const [anio, mes, num] = dia.split('-');
  if (!anio || !mes || !num) return String(momento);
  return `${num}/${mes}/${anio} ${hora.slice(0, 5)}`.trim();
}

/** El encabezado que llevan todos: logo, nombre del negocio y fecha. */
function encabezado(negocio, subtitulo = null, raster = null) {
  const { fecha, hora } = ahora();
  const bloques = [
    logo(raster),
    titulo(soloImprimible(negocio)),
    salto(),
  ];
  if (subtitulo) {
    bloques.push(texto(soloImprimible(subtitulo), { alinear: 'centro', negrita: true }));
  }
  bloques.push(texto(`${fecha}   ${hora}`, { alinear: 'centro' }));
  bloques.push(separador());
  return bloques;
}

/**
 * Un renglón de producto: cantidad, nombre y (si lleva) el detalle debajo.
 * El detalle va en su propio renglón para que no empuje el importe.
 */
function renglonProducto(linea, { conPrecio = true } = {}) {
  const bloques = [];
  const nombre = `${linea.cant} ${soloImprimible(linea.nombre)}`;

  if (conPrecio) {
    const importe = linea.cortesia ? 'CORTESIA' : formatear(linea.precio * linea.cant);
    bloques.push(dosColumnas(nombre, importe));
  } else {
    bloques.push(texto(nombre, { negrita: true }));
  }

  if (linea.detalle) {
    bloques.push(texto(soloImprimible(linea.detalle), { sangria: 3 }));
  }
  return bloques;
}

/* ── COMANDA (a barra o cocina) ────────────────────────────────────────── */

/**
 * Lo que se acaba de mandar a preparar.
 *
 * La mesa va en letras grandes ARRIBA Y ABAJO. Eso lo pidió la v1.2.1 por una
 * razón muy concreta: en la barra los papeles se acumulan encimados, y si la
 * mesa sólo estuviera arriba, el cantinero tendría que separarlos para saber
 * de quién es cada bebida.
 */
export function comanda({ negocio, cuenta, salieron, mesero }) {
  const { hora } = ahora();
  const doc = [
    titulo(soloImprimible(cuenta.nombre)),
    salto(),
    texto(`${hora}   ${soloImprimible(mesero ?? '')}`, { alinear: 'centro' }),
    separador('='),
    salto(),
  ];

  for (const linea of salieron) {
    doc.push(...renglonProducto(linea, { conPrecio: false }));
    doc.push(salto());
  }

  doc.push(separador('='));
  doc.push(titulo(soloImprimible(cuenta.nombre)));
  doc.push(cortar());
  return doc;
}

/* ── CUENTA (la que pide el cliente) ───────────────────────────────────── */

export function cuenta({ negocio, cuenta: c, pie, logoRaster = null }) {
  const t = c.totales;
  const doc = [...encabezado(negocio, 'CUENTA', logoRaster)];

  doc.push(texto(soloImprimible(c.nombre), { negrita: true }));
  doc.push(separador());

  for (const linea of c.items) {
    doc.push(...renglonProducto(linea));
  }

  doc.push(separador());
  doc.push(...totales(t));

  // Si una parte ya se pagó («cada quien lo suyo», o la mitad con tarjeta),
  // el papel tiene que decir cuánto FALTA. Antes sólo decía el TOTAL completo:
  // los que quedaban en la mesa juntaban dinero para la cuenta entera y le
  // reclamaban a la caja cuando les cobraba otra cosa.
  if (t.pagado > 0) {
    doc.push(dosColumnas('Ya pagado', `-${formatear(t.pagado)}`));
    doc.push(dosColumnas('FALTA', formatear(Math.max(0, t.restante)), { negrita: true }));
  }

  doc.push(salto());
  doc.push(texto('Esta NO es su comprobante de pago.', { alinear: 'centro' }));
  doc.push(texto('Pase a la caja, por favor.', { alinear: 'centro' }));

  if (pie) {
    doc.push(salto());
    doc.push(texto(soloImprimible(pie), { alinear: 'centro' }));
  }

  doc.push(cortar());
  return doc;
}

/* ── TICKET (ya pagó) ──────────────────────────────────────────────────── */

export function ticket({ negocio, ticket: t, cuenta: c, pie, logoRaster = null, copia = false, anchoMm = 80 }) {
  // La copia se marca desde arriba, antes que nada. Dos papeles idénticos con
  // el mismo folio son un agujero en la caja: el día que se cuadre a mano,
  // uno de los dos se contaría de más. Y si el ticket está anulado eso pesa
  // todavía más que la copia: ese cobro se deshizo, no es comprobante de nada.
  const marca = t.anulado ? 'TICKET ANULADO' : copia ? 'COPIA' : null;
  const doc = [...encabezado(negocio, marca, logoRaster)];

  // El folio y el nombre de la cuenta van juntos sólo si caben. En un mismo
  // renglón se recorta lo de la izquierda, y lo de la izquierda es el FOLIO:
  // «Torneo · Fernanda López y Alejandro Martínez» dejaba «Tic» en vez de
  // «Ticket 1234», y en el papel de 58 mm «Cancha 2 · Familia Ruiz» dejaba
  // «Ticket 1» — un folio que existe y es de otra cuenta. Si no caben, cada
  // uno en su renglón: el nombre se parte, el folio sale entero.
  const folio = `Ticket ${t.folio}`;
  const nombreCuenta = soloImprimible(t.nombre);
  if (folio.length + 1 + nombreCuenta.length <= columnas(anchoMm)) {
    doc.push(dosColumnas(folio, nombreCuenta, { negrita: true }));
  } else {
    doc.push(texto(folio, { negrita: true }));
    doc.push(texto(nombreCuenta, { negrita: true }));
  }

  // En una copia, la fecha del encabezado es la de HOY —la del papel—, no la
  // del cobro. Si el cliente vuelve al día siguiente, la que vale es ésta.
  if (copia && t.momento) doc.push(texto(`Cobrado el ${momentoLegible(t.momento)}`));

  if (t.cerradoPor) doc.push(texto(`Le atendió: ${soloImprimible(t.cerradoPor)}`));
  doc.push(separador());

  for (const linea of (c?.items ?? [])) {
    doc.push(...renglonProducto(linea));
  }

  doc.push(separador());
  doc.push(...totales(t.totales));

  // Cómo pagó y cuánto se le regresó.
  if (t.pagos?.length) {
    doc.push(salto());
    for (const p of t.pagos) {
      doc.push(dosColumnas(nombreMetodo(p.metodo), formatear(p.monto)));
      if (p.recibido) {
        doc.push(dosColumnas('Recibido', formatear(p.recibido), { sangria: 2 }));
        doc.push(dosColumnas('Cambio', formatear(p.cambio), { sangria: 2 }));
      }
      if (p.referencia) doc.push(texto(`Ref: ${soloImprimible(p.referencia)}`, { sangria: 2 }));
    }
  }

  doc.push(salto());
  if (copia) {
    doc.push(texto(`Copia del ticket ${t.folio}. No es un cobro nuevo.`, { alinear: 'centro' }));
  }
  doc.push(texto(soloImprimible(pie ?? '¡Gracias por su visita!'), { alinear: 'centro' }));
  doc.push(cortar());
  return doc;
}

const nombreMetodo = (m) => ({
  efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia',
}[m] ?? m);

/** El bloque de totales, igual en la cuenta y en el ticket. */
function totales(t) {
  const filas = [];

  // Con cortesías, el primer renglón es TODO lo anotado (con lo regalado):
  // así «Consumo − Cortesías = Total» sí da. Antes salía el consumo ya sin
  // la cortesía y debajo se le volvía a restar: $150 − $15 = $150, y el
  // cliente que hace la cuenta en la mesa cree que le están cobrando de más.
  filas.push(dosColumnas('Consumo', formatear(t.cortesias ? t.bruto ?? t.consumo + t.cortesias : t.consumo)));
  if (t.cortesias) filas.push(dosColumnas('Cortesias', `-${formatear(t.cortesias)}`));
  if (t.descuento) filas.push(dosColumnas('Descuento', `-${formatear(t.descuento)}`));
  if (t.descuento) filas.push(dosColumnas('Subtotal', formatear(t.subtotal)));
  if (t.propina)   filas.push(dosColumnas('Propina', formatear(t.propina)));

  filas.push(separador());
  filas.push(dosColumnas('TOTAL', formatear(t.total), { negrita: true }));
  return filas;
}

/* ── CORTE DE CAJA ─────────────────────────────────────────────────────── */

/**
 * El papel que se guarda al cerrar la caja.
 *
 * Lo que se busca con la vista al leerlo es una sola cosa: si cuadró o no.
 * Por eso la diferencia va en letras grandes al final, y si falta dinero lo
 * dice con todas sus letras en vez de con un número negativo.
 */
/** En qué quedó la cuenta de un abono, en pocas letras (el rollo cuesta). */
function estadoDeAbono(cuenta) {
  if (!cuenta) return 'sigue abierta';
  if (cuenta.estado === 'apartada') return 'apartada, por cobrar';
  if (cuenta.estado === 'cobrada') {
    return `se cobró después${cuenta.folio ? ` (ticket ${cuenta.folio})` : ''}`;
  }
  return 'sigue abierta';
}

export function corte({ negocio, corte: c, logoRaster = null }) {
  const t = c.turno;
  const doc = [...encabezado(negocio, 'CORTE DE CAJA', logoRaster)];

  doc.push(dosColumnas('Turno', `#${t.id}`, { negrita: true }));
  doc.push(dosColumnas('Abrió', soloImprimible(t.abiertoPor ?? '—')));
  doc.push(texto(`   ${t.abierto ?? ''}`));
  if (t.cerrado) {
    doc.push(dosColumnas('Cerró', soloImprimible(t.cerradoPor ?? '—')));
    doc.push(texto(`   ${t.cerrado}`));
  }

  doc.push(separador());
  doc.push(texto('VENTAS', { negrita: true }));
  doc.push(dosColumnas('Cuentas cobradas', String(c.tickets)));
  doc.push(dosColumnas('Productos', String(c.articulos)));
  doc.push(dosColumnas('Consumo cobrado', formatear(c.consumo)));
  if (c.descuento) doc.push(dosColumnas('Descuentos', `-${formatear(c.descuento)}`));
  if (c.propina)   doc.push(dosColumnas('Propinas', formatear(c.propina)));
  doc.push(dosColumnas('TOTAL VENDIDO', formatear(c.total), { negrita: true }));

  // Las cortesías van APARTE, sin signo de menos: nunca estuvieron dentro del
  // total. Ponerlas como resta hace creer que el total sería mayor sin ellas.
  if (c.cortesias) {
    doc.push(salto());
    doc.push(dosColumnas('Se regaló en cortesías', formatear(c.cortesias)));
  }

  doc.push(separador());
  doc.push(texto('CÓMO PAGARON', { negrita: true }));
  doc.push(dosColumnas('Efectivo', formatear(c.porMetodo.efectivo ?? 0)));
  doc.push(dosColumnas('Tarjeta', formatear(c.porMetodo.tarjeta ?? 0)));
  // La transferencia sólo se imprime si se usó: si no, es un renglón en cero
  // que gasta papel todos los días.
  if ((c.porMetodo.transferencia ?? 0) > 0) {
    doc.push(dosColumnas('Transferencia', formatear(c.porMetodo.transferencia)));
  }

  // Con cuentas por cobrar, «Total vendido» y lo que entró ya no son lo
  // mismo. El papel dice de dónde sale la diferencia, renglón por renglón,
  // para que quien cuadra a mano no crea que falta o sobra dinero.
  const abonos = c.abonos?.monto ?? 0;
  const antes = c.cobradoAntes?.monto ?? 0;
  if (abonos || antes) {
    doc.push(salto());
    doc.push(dosColumnas('Total vendido', formatear(c.total)));
    for (const x of c.cobradoAntes?.lista ?? []) {
      doc.push(dosColumnas(`- Ya pagado otro turno`, `-${formatear(x.monto)}`));
      doc.push(texto(`${soloImprimible(x.nombre)} · ticket ${x.folio}`, { sangria: 3 }));
    }
    for (const x of c.abonos?.lista ?? []) {
      doc.push(dosColumnas('+ Abono, cuenta sin cerrar', formatear(x.monto)));
      doc.push(texto(`${soloImprimible(x.nombre)} · ${estadoDeAbono(x.cuenta)}`, { sangria: 3 }));
    }
    doc.push(dosColumnas('ENTRÓ EN ESTE TURNO', formatear(c.entro), { negrita: true }));
  }

  doc.push(separador());
  doc.push(texto('EL CAJÓN', { negrita: true }));
  doc.push(dosColumnas('Fondo con que se abrió', formatear(c.fondo)));
  doc.push(dosColumnas('Entró en efectivo', formatear(c.porMetodo.efectivo ?? 0)));
  doc.push(dosColumnas('DEBE HABER', formatear(c.efectivoEsperado), { negrita: true }));

  if (c.efectivoContado !== null) {
    doc.push(dosColumnas('Se contó', formatear(c.efectivoContado)));
    doc.push(salto());
    if (c.diferencia === 0) {
      doc.push(titulo('CUADRA'));
    } else if (c.diferencia < 0) {
      doc.push(titulo('FALTAN'));
      doc.push(titulo(formatear(Math.abs(c.diferencia))));
    } else {
      doc.push(titulo('SOBRAN'));
      doc.push(titulo(formatear(c.diferencia)));
    }
  } else {
    doc.push(salto());
    doc.push(texto('Falta contar el efectivo.', { alinear: 'centro' }));
  }

  // Lo que no se cobró: es donde se busca cuando algo no cuadra.
  if (c.canceladas?.cuantas) {
    doc.push(separador());
    doc.push(texto('CUENTAS CANCELADAS', { negrita: true }));
    for (const x of c.canceladas.lista) {
      doc.push(dosColumnas(soloImprimible(x.nombre), formatear(x.total)));
      doc.push(texto(`${soloImprimible(x.motivo ?? '')} · ${soloImprimible(x.usuario ?? '')}`, { sangria: 3 }));
    }
    doc.push(dosColumnas('Total no cobrado', formatear(c.canceladas.monto), { negrita: true }));
  }

  if (c.anulados) {
    doc.push(separador());
    doc.push(texto(`${c.anulados} ticket(s) anulado(s) en este turno.`));
  }

  // Las apartadas no detienen el cierre, pero el papel las recuerda: es
  // dinero que el bar espera cobrar otro día.
  if (c.porCobrar?.cuantas && !t.cerrado) {
    doc.push(separador());
    doc.push(dosColumnas(`POR COBRAR (${c.porCobrar.cuantas})`, formatear(c.porCobrar.debe), { negrita: true }));
    doc.push(texto('Cuentas apartadas: se cobran el día que regresen.', { sangria: 3 }));
  }

  if (c.masVendido?.length) {
    doc.push(separador());
    doc.push(texto('LO MÁS VENDIDO', { negrita: true }));
    for (const p of c.masVendido) {
      // Un producto regalado entero saldría con importe 0 y se leería como
      // un error. Se dice qué fue.
      const importe = p.importe === 0 && p.regaladas
        ? 'cortesía'
        : formatear(p.importe);
      doc.push(dosColumnas(`${p.piezas} ${soloImprimible(p.nombre)}`, importe));
    }
  }

  if (t.notas) {
    doc.push(separador());
    doc.push(texto('NOTAS', { negrita: true }));
    doc.push(texto(soloImprimible(t.notas)));
  }

  doc.push(separador());
  doc.push(texto('Firma: ______________________', { alinear: 'centro' }));
  doc.push(cortar());
  return doc;
}

/* ── LO VENDIDO (producto por producto) ────────────────────────────────── */

/** «10 cobradas · 2 en mesas · 1 de cortesía», sin los montones en cero. */
function partesVendidas(x) {
  return [
    x.cobrado ? `${x.cobrado} cobrada${x.cobrado === 1 ? '' : 's'}` : '',
    x.abierto ? `${x.abierto} en mesas` : '',
    x.cortesia ? `${x.cortesia} de cortesía` : '',
  ].filter(Boolean).join(' · ');
}

/**
 * La lista de 📊 Lo vendido hoy, para el pedido del proveedor o para dejarla
 * en la barra.
 *
 * La cantidad va pegada a la derecha, como el importe en un ticket: es lo
 * que se busca con el dedo al leerla. Debajo de cada producto, sus variantes
 * («Heineken 5 · Sol 7»); y sólo si no todo está cobrado, cuánto sigue en
 * mesas y cuánto fue de cortesía. Si todo está cobrado, ese renglón sobra:
 * el papel cuesta.
 */
export function vendido({ negocio, vendido: v, logoRaster = null }) {
  const doc = [...encabezado(negocio, 'LO VENDIDO', logoRaster)];
  const t = v.totales;

  doc.push(texto(soloImprimible(v.periodo.titulo), { negrita: true }));
  if (v.periodo.nota) doc.push(texto(soloImprimible(v.periodo.nota)));
  doc.push(separador());

  doc.push(dosColumnas('Cobrado', String(t.cobrado)));
  if (v.periodo.conMesasAbiertas || t.abierto) doc.push(dosColumnas('En mesas abiertas', String(t.abierto)));
  doc.push(dosColumnas('De cortesía', String(t.cortesia)));
  doc.push(dosColumnas('SALIÓ EN TOTAL', String(t.total), { negrita: true }));
  const cuentas = [
    `${v.cuentas.cobradas} cuenta(s) cobrada(s)`,
    v.periodo.conMesasAbiertas ? `${v.cuentas.abiertas} mesa(s) abierta(s)` : '',
  ].filter(Boolean).join(' · ');
  doc.push(texto(cuentas));

  if (!v.familias.length) {
    doc.push(separador());
    doc.push(texto('Todavía no sale nada.', { alinear: 'centro' }));
  }

  for (const f of v.familias) {
    doc.push(separador('='));
    doc.push(dosColumnas(soloImprimible(f.nombre).toUpperCase(), String(f.total), { negrita: true }));
    for (const p of f.productos) {
      doc.push(dosColumnas(soloImprimible(p.nombre), String(p.total)));
      if (p.variantes.length) {
        doc.push(texto(p.variantes.map((x) => `${soloImprimible(x.etiqueta)} ${x.total}`).join(' · '), { sangria: 3 }));
      }
      if (p.cobrado !== p.total) doc.push(texto(partesVendidas(p), { sangria: 3 }));
    }
  }

  doc.push(separador());
  doc.push(texto('Lo cancelado no cuenta.', { alinear: 'centro' }));
  doc.push(cortar());
  return doc;
}

/* ── PRUEBA (para calibrar) ────────────────────────────────────────────── */

/**
 * Una tira con todo lo que la impresora tiene que saber hacer.
 * Sirve para comprobar de un vistazo tres cosas que suelen fallar:
 *   · que los acentos y la ñ salgan bien (no en chino),
 *   · que el ancho del papel esté bien configurado,
 *   · que el corte no se coma el último renglón.
 */
export function prueba({ negocio, anchoMm, logoRaster = null }) {
  const { fecha, hora } = ahora();

  return [
    ...encabezado(negocio, 'PRUEBA DE IMPRESION', logoRaster),

    texto('Si lees esto completo y derecho,', { alinear: 'centro' }),
    texto('la impresora esta bien configurada.', { alinear: 'centro' }),
    salto(),

    separador(),
    texto('ACENTOS Y SIGNOS', { negrita: true }),
    texto('aeiou con acento: á é í ó ú'),
    texto('la eñe: ñ Ñ  ·  Mañana, Piña, Jalapeño'),
    texto('signos: ¡Buenas! ¿Cuánto? 100°'),
    texto('Si aquí ves letras chinas, avísame.'),
    salto(),

    separador(),
    texto('ANCHO DEL PAPEL', { negrita: true }),
    texto(`Configurado en ${anchoMm} mm`),
    texto('La línea de guiones de arriba debe'),
    texto('llegar justo al borde del papel,'),
    texto('sin doblarse al siguiente renglón.'),
    salto(),

    separador(),
    texto('IMPORTES ALINEADOS', { negrita: true }),
    dosColumnas('1 Cerveza', formatear(4000)),
    dosColumnas('2 Whisky Buchanan\'s 12 años', formatear(30000)),
    dosColumnas('1 Papas a la francesa (200 g)', formatear(7000)),
    separador(),
    dosColumnas('TOTAL', formatear(41000), { negrita: true }),
    salto(),

    separador(),
    texto('LETRA GRANDE (asi sale la mesa'),
    texto('en la comanda de la barra)'),
    titulo('Mesa 4'),
    salto(),

    texto(`${fecha}  ${hora}`, { alinear: 'centro' }),
    texto('Fin de la prueba', { alinear: 'centro' }),
    cortar(),
  ];
}
