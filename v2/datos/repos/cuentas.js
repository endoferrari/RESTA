/**
 * DATOS · CUENTAS ABIERTAS
 * ─────────────────────────────────────────────────────────────────────────────
 * Una cuenta es una mesa abierta. Aquí se abre, se le anota, se le quita y se
 * manda su comanda a barra/cocina.
 *
 * Tres cosas que este archivo cuida y que son la razón de que exista v2:
 *
 *  1. **El precio se congela al anotar.** Si a media noche sube el precio de
 *     la cerveza, las cuentas ya abiertas conservan el precio de cuando se
 *     anotaron. El cliente paga lo que vio.
 *
 *  2. **Cada cambio sube la versión de la cuenta.** Es lo que permite avisar
 *     "esta cuenta cambió" cuando dos meseros la tocan a la vez, en vez de
 *     que uno le pise la comanda al otro.
 *
 *  3. **Nada se borra.** Quitar una línea la borra de la cuenta pero deja el
 *     renglón en `eventos`, con quién la quitó y por qué.
 */

import { base, enTransaccion } from '../conexion.js';
import { calcularCuenta } from '../../nucleo/cuenta.js';
import { MAXIMO_CENTAVOS, esValido, formatear } from '../../nucleo/dinero.js';
import { anotarEvento } from './eventos.js';
import { descontarPorCancelacion } from './almacen.js';
import { leerAjuste } from './ajustes.js';
import { normalizarTelefono, nombreCompleto, telefonoBonito } from '../../nucleo/clientes.js';

/** Quita acentos y mayúsculas, para que «Mesa 4» y «mesa 4» sean la misma.
 *  Se exporta porque el importador de la v1 tiene que calcular la misma clave:
 *  si ahí se normalizara distinto, una «Mesa 4» importada podría convivir con
 *  otra «mesa 4» abierta en la v2 y la comanda se partiría en dos. */
export const claveDeCuenta = (s) =>
  String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

/** El día de hoy en la laptop, no en hora del meridiano. */
const hoy = () => new Date().toLocaleDateString('sv-SE');   // 'sv-SE' da AAAA-MM-DD

/**
 * Un «4» a secas se entiende como «Mesa 4»: es lo que teclea un mesero con
 * prisa. Un nombre de persona se respeta tal cual.
 */
export function nombreDeCuenta(texto) {
  const limpio = String(texto ?? '').trim().replace(/\s+/g, ' ');
  if (!limpio) return null;
  return /^\d+$/.test(limpio) ? `Mesa ${limpio}` : limpio;
}

/* ── Leer ──────────────────────────────────────────────────────────────── */

function lineasDe(cuentaId) {
  return base().prepare(`
    SELECT id, producto_id, nombre, icono, familia, detalle, precio, cant,
           cortesia, cortesia_motivo, pagado, comandada_cant, anotada_nom, creada
      FROM lineas
     WHERE cuenta_id = ?
     ORDER BY id
  `).all(cuentaId).map((l) => ({
    id: l.id,
    productoId: l.producto_id,
    nombre: l.nombre,
    icono: l.icono,
    familia: l.familia,
    detalle: l.detalle,
    precio: l.precio,
    cant: l.cant,
    cortesia: l.cortesia === 1,
    cortesiaMotivo: l.cortesia_motivo,
    pagado: l.pagado === 1,
    comandadaCant: l.comandada_cant,
    // Lo que todavía NO ha salido a barra/cocina
    porComandar: l.cant - l.comandada_cant,
    anotadaPor: l.anotada_nom,
    creada: l.creada,
  }));
}

function pagosDe(cuentaId) {
  return base().prepare(`
    SELECT id, metodo, monto, recibido, cambio, referencia, cobrado_nom, momento
      FROM pagos
     WHERE cuenta_id = ?
     ORDER BY id
  `).all(cuentaId).map((p) => ({
    id: p.id,
    metodo: p.metodo,
    monto: p.monto,
    recibido: p.recibido,
    cambio: p.cambio,
    referencia: p.referencia,
    cobradoPor: p.cobrado_nom,
    momento: p.momento,
  }));
}

function armar(fila) {
  if (!fila) return null;

  const items = lineasDe(fila.id);

  const cuenta = {
    id: fila.id,
    nombre: fila.nombre,
    estado: fila.estado,
    version: fila.version,
    abiertaPor: fila.abierta_nom,
    fecha: fila.fecha,
    creada: fila.creada,
    cerrada: fila.cerrada,
    motivo: fila.motivo,
    cuentaImpresa: fila.cuenta_impresa,
    // Apartada en «📌 Por cobrar»: sigue abierta, pero fuera de Mesas. El
    // teléfono de quien debe NO va aquí: esta cuenta la puede pedir un mesero,
    // y el teléfono completo sólo lo ve la caja (en la lista de por cobrar).
    apartada: fila.apartada ? {
      desde: fila.apartada,
      motivo: fila.apartada_motivo,
      por: fila.apartada_nom,
      quien: fila.debe_nombre,
    } : null,
    incobrable: fila.incobrable === 1,
    items,
    pagos: pagosDe(fila.id),
    descuento: fila.descuento_tipo
      ? { tipo: fila.descuento_tipo, valor: fila.descuento_valor } : null,
    propina: fila.propina_tipo
      ? { tipo: fila.propina_tipo, valor: fila.propina_valor } : null,
  };

  // Los números los calcula SIEMPRE el núcleo, nunca la pantalla.
  cuenta.totales = calcularCuenta(cuenta);
  return cuenta;
}

export function buscarCuenta(id) {
  return armar(base().prepare('SELECT * FROM cuentas WHERE id = ?').get(id));
}

/**
 * Las mesas que están abiertas ahora mismo, como las pinta la pantalla.
 * Las apartadas («📌 Por cobrar») no: el que se fue debiendo el sábado no
 * tiene por qué ocupar un lugar en el tablero de toda la semana.
 */
export function cuentasAbiertas() {
  return base()
    .prepare(`SELECT * FROM cuentas WHERE estado = 'abierta' AND apartada IS NULL ORDER BY id`)
    .all()
    .map(armar);
}

/* ── Abrir ─────────────────────────────────────────────────────────────── */

/**
 * Abre una cuenta. Si esa mesa ya estaba abierta, NO crea otra: devuelve la
 * que ya existe. Es lo correcto en el bar — dos «Mesa 4» a la vez es cómo se
 * pierde una comanda.
 */
export function abrirCuenta({ nombre, usuario }) {
  const limpio = nombreDeCuenta(nombre);
  if (!limpio) throw new Error('Escribe el número de mesa o el nombre del cliente.');

  const clave = claveDeCuenta(limpio);

  return enTransaccion(() => {
    // Una apartada con el mismo nombre NO es «la que ya estaba»: la Mesa 4
    // que quedó a deber el sábado no es la gente que hoy se sienta en la 4.
    const yaAbierta = base()
      .prepare(`SELECT * FROM cuentas WHERE nombre_clave = ? AND estado = 'abierta' AND apartada IS NULL`)
      .get(clave);

    if (yaAbierta) return { cuenta: armar(yaAbierta), yaEstaba: true };

    const r = base().prepare(`
      INSERT INTO cuentas (nombre, nombre_clave, abierta_por, abierta_nom, fecha)
      VALUES (?, ?, ?, ?, ?)
    `).run(limpio, clave, usuario?.id ?? null, usuario?.nombre ?? null, hoy());

    const id = Number(r.lastInsertRowid);
    anotarEvento({ tipo: 'cuenta.abrir', referencia: id, usuario, detalle: { nombre: limpio } });

    return { cuenta: buscarCuenta(id), yaEstaba: false };
  });
}

/* ── Anotar ────────────────────────────────────────────────────────────── */

/** Sube la versión: cualquiera que tenga la cuenta en pantalla se entera. */
export function tocar(cuentaId) {
  base().prepare(`UPDATE cuentas SET version = version + 1 WHERE id = ?`).run(cuentaId);
}

/**
 * La cuenta tiene que estar abierta para tocarla.
 *
 * Una apartada tampoco se toca: está «congelada» con lo que debía el día que
 * se fue. Si se le pudiera anotar o cobrar desde una tablet que todavía la
 * tenía en pantalla, la deuda cambiaría sin que nadie la reviviera, y el
 * cobro no saldría en ningún turno con su nombre. `apartadaTambien` lo usa
 * sólo cancelar: una apartada sin abonos se puede dar por incobrable.
 */
export function exigirAbierta(cuentaId, { apartadaTambien = false } = {}) {
  const fila = base().prepare('SELECT * FROM cuentas WHERE id = ?').get(cuentaId);
  if (!fila) throw new Error('Esa cuenta no existe.');
  if (fila.estado !== 'abierta') {
    throw new Error(
      fila.estado === 'cobrada'
        ? 'Esa cuenta ya se cobró.'
        : 'Esa cuenta está cancelada.'
    );
  }
  if (fila.apartada && !apartadaTambien) {
    throw new Error(
      `«${fila.nombre}» está apartada en 📌 Por cobrar. Para anotarle o cobrarla, ` +
      'primero revívela (Mesas → 📌 Por cobrar → ↩ Revivir).'
    );
  }
  return fila;
}

/**
 * Si ya entró dinero a la cuenta, lo que se debe no puede quedar por DEBAJO
 * de lo pagado: el bar terminaría debiéndole al cliente y la mesa no habría
 * forma de cerrarla —no hay nada que cobrar, y «cerrar de cortesía» no aplica
 * porque sí entró dinero—, así que tampoco se podría cerrar la caja.
 *
 * Pasaba con un descuento, una cortesía o un renglón quitado DESPUÉS de un
 * pago parcial. Se llama al final del cambio, dentro de su transacción: si no
 * cuadra, se deshace el cambio completo y se explica qué hacer.
 */
function cuidarLoPagado(cuentaId) {
  const cuenta = buscarCuenta(cuentaId);
  const { pagado, total } = cuenta.totales;
  if (pagado > 0 && total < pagado) {
    throw new Error(
      `Ya se pagaron ${formatear(pagado)} y con este cambio la cuenta quedaría en ` +
      `${formatear(total)}: se le estaría debiendo dinero al cliente. Primero deshaz ` +
      'el último pago (Cobrar → Deshacer el último pago) y vuelve a cobrar.'
    );
  }
  return cuenta;
}

/**
 * Anota un producto en la cuenta.
 *
 * El precio y el nombre se COPIAN del producto en este momento y ya no
 * cambian. Si el producto se renombra o cambia de precio mañana, esta línea
 * se queda como está.
 *
 * Si ya hay una línea igual (mismo producto, mismo detalle, no pagada y que
 * todavía no salió a barra), se le suma la cantidad en vez de hacer un
 * renglón nuevo. Así el ticket no se llena de «Cerveza x1» repetidas.
 */
export function anotarLinea({ cuentaId, productoId, detalle = '', cant = 1, usuario }) {
  return enTransaccion(() => {
    exigirAbierta(cuentaId);

    const p = base()
      .prepare('SELECT * FROM productos WHERE id = ? AND activo = 1')
      .get(productoId);
    if (!p) throw new Error('Ese producto ya no está en la carta.');

    const piezas = Math.trunc(cant);
    if (!Number.isSafeInteger(piezas) || piezas < 1) throw new Error('La cantidad no es válida.');
    // Un renglón de más de $1,000,000 es un dedazo, no un pedido. Sin este
    // freno se anotaban mil billones de cervezas y los totales dejaban de ser
    // números exactos: ni el ticket ni el corte habrían cuadrado nunca.
    if (!esValido(p.precio * piezas)) {
      throw new Error(`¿${piezas} × ${p.nombre}? Esa cantidad no es razonable; revísala.`);
    }

    // Con la comanda activa, un renglón que YA salió completo a barra/cocina
    // no se toca: lo nuevo se anota aparte hasta que se mande.
    const comandaActiva = leerAjuste('ticket.comanda', '0') === '1';

    // Ojo con `precio = ?`: sólo se une a un renglón que tenga EL MISMO
    // precio que el producto tiene ahora. Si a media noche subieron la
    // cerveza, la nueva NO se suma al renglón viejo —eso la cobraría al
    // precio de antes y el bar perdería la diferencia sin que nadie lo vea—:
    // se anota en un renglón aparte, con su precio nuevo.
    const igual = base().prepare(`
      SELECT * FROM lineas
       WHERE cuenta_id = ? AND producto_id = ? AND detalle = ? AND precio = ?
         AND pagado = 0 AND cortesia = 0
         ${comandaActiva ? 'AND cant > comandada_cant' : ''}
       ORDER BY id DESC LIMIT 1
    `).get(cuentaId, productoId, detalle ?? '', p.precio);

    if (igual) {
      if (!esValido(p.precio * (igual.cant + piezas))) {
        throw new Error(`¿${igual.cant + piezas} × ${p.nombre}? Esa cantidad no es razonable; revísala.`);
      }
      base().prepare('UPDATE lineas SET cant = cant + ? WHERE id = ?').run(piezas, igual.id);
    } else {
      base().prepare(`
        INSERT INTO lineas
          (cuenta_id, producto_id, nombre, icono, familia, detalle, precio, cant,
           anotada_por, anotada_nom)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        cuentaId, p.id, p.nombre, p.icono, p.familia, detalle ?? '', p.precio, piezas,
        usuario?.id ?? null, usuario?.nombre ?? null,
      );
    }

    tocar(cuentaId);
    anotarEvento({
      tipo: 'linea.anotar', referencia: cuentaId, usuario,
      detalle: { producto: p.nombre, detalle: detalle || null, cant: piezas, precio: p.precio },
    });

    return buscarCuenta(cuentaId);
  });
}

/**
 * Quita una línea (o parte de su cantidad).
 *
 * Lo que ya salió a barra/cocina NO lo puede quitar un mesero: si ya se está
 * preparando, tiene que enterarse la caja. Esa comprobación la hace quien
 * llama, según el rol.
 */
export function quitarLinea({ cuentaId, lineaId, cant = null, motivo = null, usuario, desdeCanchas = false }) {
  return enTransaccion(() => {
    exigirAbierta(cuentaId);

    const l = base()
      .prepare('SELECT * FROM lineas WHERE id = ? AND cuenta_id = ?')
      .get(lineaId, cuentaId);
    if (!l) throw new Error('Ese renglón ya no está en la cuenta.');
    if (l.pagado) throw new Error('Ese renglón ya se cobró; no se puede quitar.');
    // La renta de la cancha la lleva el reloj: si se borrara aquí, la cancha
    // quedaría jugada y sin cobrar. Se regala o se cancela desde Canchas.
    if (l.familia === 'canchas') {
      throw new Error('La renta de la cancha se maneja desde Canchas: ahí se le pone cortesía o se cancela.');
    }
    // La reta y la inscripción al torneo están atadas a su jugador o pareja:
    // borradas desde aquí, Canchas seguiría creyendo que tienen su renglón (y
    // la base ni siquiera lo deja). Se quitan dando de baja desde Canchas.
    if (!desdeCanchas && l.familia === 'torneos') {
      throw new Error('La inscripción se quita desde 🏓 Canchas → Torneos, dando de baja a la pareja. Si es cortesía, ponle cortesía.');
    }
    if (!desdeCanchas && l.familia === 'retas') {
      throw new Error('La reta no se quita de la cuenta: si no se le cobra, ponle cortesía.');
    }

    const quitar = cant === null ? l.cant : Math.trunc(cant);
    // `!Number.isInteger`: un «dos» en vez de 2 pasaba las dos comparaciones
    // (NaN no es menor ni mayor que nada) y tronaba en la base con un error
    // que nadie en la caja entiende.
    if (!Number.isInteger(quitar) || quitar < 1 || quitar > l.cant) {
      throw new Error('La cantidad a quitar no es válida.');
    }

    if (quitar === l.cant) {
      base().prepare('DELETE FROM lineas WHERE id = ?').run(lineaId);
    } else {
      base().prepare(`
        UPDATE lineas
           SET cant = cant - ?,
               comandada_cant = MIN(comandada_cant, cant - ?)
         WHERE id = ?
      `).run(quitar, quitar, lineaId);
    }

    tocar(cuentaId);
    // Desde Canchas (cancelar la reta, la baja del torneo) no se frena: aquí
    // tumbaría la cancelación de TODA la reta por un solo jugador que ya abonó.
    if (!desdeCanchas) cuidarLoPagado(cuentaId);

    // Aquí es donde queda el rastro: la línea desaparece de la cuenta, pero
    // no de la historia.
    anotarEvento({
      tipo: 'linea.quitar', referencia: cuentaId, usuario,
      detalle: {
        producto: l.nombre, detalle: l.detalle || null, cant: quitar,
        precio: l.precio, yaComandada: l.comandada_cant > 0, motivo,
      },
    });

    return buscarCuenta(cuentaId);
  });
}

/* ── Comanda ───────────────────────────────────────────────────────────── */

/**
 * Marca como enviado a barra/cocina todo lo que estaba pendiente, y devuelve
 * qué fue exactamente lo que salió (para imprimirlo en la fase 5).
 */
export function marcarComandado({ cuentaId, usuario }) {
  return enTransaccion(() => {
    exigirAbierta(cuentaId);

    const pendientes = base().prepare(`
      SELECT id, nombre, icono, detalle, cant, comandada_cant
        FROM lineas
       WHERE cuenta_id = ? AND cant > comandada_cant
       ORDER BY id
    `).all(cuentaId);

    if (pendientes.length === 0) {
      throw new Error('No hay nada nuevo que mandar a barra o cocina.');
    }

    const salieron = pendientes.map((l) => ({
      nombre: l.nombre,
      icono: l.icono,
      detalle: l.detalle,
      cant: l.cant - l.comandada_cant,
    }));

    base().prepare(`
      UPDATE lineas SET comandada_cant = cant
       WHERE cuenta_id = ? AND cant > comandada_cant
    `).run(cuentaId);

    tocar(cuentaId);
    anotarEvento({ tipo: 'cuenta.comandar', referencia: cuentaId, usuario, detalle: { salieron } });

    return { cuenta: buscarCuenta(cuentaId), salieron };
  });
}

/* ── Cancelar ──────────────────────────────────────────────────────────── */

/**
 * Cancelar NO borra: marca la cuenta como cancelada, con motivo y responsable.
 * Cuando falte dinero en la caja, aquí es donde se busca.
 */
export function cancelarCuenta({ cuentaId, motivo, seConsumio = false, quedaDebiendo = seConsumio, usuario }) {
  return enTransaccion(() => {
    // Una apartada también: «ya no va a volver» la vuelve incobrable.
    const fila = exigirAbierta(cuentaId, { apartadaTambien: true });

    if (!motivo?.trim()) throw new Error('Escribe por qué se cancela la cuenta.');

    const cuenta = armar(fila);

    // Con dinero ya cobrado, cancelar lo hacía desaparecer: el corte sólo
    // cuenta los pagos de cuentas con ticket, así que esos pesos entraban al
    // cajón y el corte nunca se enteraba (salía «sobran», o nadie notaba si
    // alguien se los llevaba). Además la lista de canceladas decía «no se
    // cobró» el total completo, aunque una parte sí se cobró.
    if (cuenta.totales.pagado > 0) {
      throw new Error(
        `Esta cuenta ya tiene ${formatear(cuenta.totales.pagado)} cobrados. ` +
        'Primero deshaz esos pagos (Cobrar → Deshacer el último pago) o cobra lo que falta.'
      );
    }

    // ── ¿Se lo tomaron o no? ──
    //
    // Cancelar una cuenta tiene dos casos que no se parecen en nada:
    //
    //  · Se fueron ANTES de que les sirvieran, o se anotó en la mesa
    //    equivocada. Nada salió del refrigerador y el almacén no se toca.
    //  · **Se lo tomaron y se fueron sin pagar.** El dinero se perdió, pero
    //    esas cervezas SÍ salieron. Si no se descuentan, el inventario las
    //    sigue contando y al mes nadie entiende por qué nunca cuadra.
    //
    // Antes sólo existía el primer caso, y el segundo es el que de verdad
    // pasa en un bar.
    if (seConsumio) {
      descontarPorCancelacion({ cuenta, motivo: motivo.trim(), usuario });
    }

    // Incobrable = se lo tomaron, debían algo y no pagaron. Va a la lista de
    // «📌 Por cobrar» por si algún día regresan. Una cuenta en $0 (sólo la
    // bebida de cortesía de una reta cancelada) no le debe nada a nadie.
    //
    // «Se lo tomaron» NO quiere decir «lo deben». Rosendo, 24-dic-2026: «Se
    // cobró con nota» y «Pago en efectivo» acababan en la lista de deudores,
    // porque la única forma de descontar la mercancía era decir «sí, se lo
    // tomaron». Son dos preguntas: `seConsumio` es del almacén y
    // `quedaDebiendo` es de la lista.
    const incobrable = seConsumio && quedaDebiendo && cuenta.totales.total > 0;

    base().prepare(`
      UPDATE cuentas
         SET estado = 'cancelada',
             motivo = ?,
             incobrable = ?,
             quitada = NULL,
             cerrada = datetime('now','localtime'),
             version = version + 1
       WHERE id = ?
    `).run(motivo.trim(), incobrable ? 1 : 0, cuentaId);

    anotarEvento({
      tipo: 'cuenta.cancelar', referencia: cuentaId, usuario,
      detalle: {
        nombre: cuenta.nombre,
        motivo: motivo.trim(),
        seIba: cuenta.totales.total,          // cuánto se dejó de cobrar
        articulos: cuenta.totales.articulos,
        seConsumio,                           // si además se perdió mercancía
        incobrable,
        estabaApartada: Boolean(fila.apartada),
      },
    });

    return buscarCuenta(cuentaId);
  });
}

/* ── Cuentas por cobrar ────────────────────────────────────────────────── */

/**
 * APARTAR: quedó a deber.
 *
 * Rosendo, 30-nov-2026: la cuenta se guarda «hasta que regresa el cliente o
 * hasta finalizar la cuenta, ya sea por el cobro o incobrable».
 *
 * La cuenta NO se cancela ni se cobra: sigue abierta con todo lo que tenía
 * —renglones, descuento, propina y los abonos de los que sí pagaron—, pero
 * sale del tablero de Mesas y ya no estorba para cerrar la caja. Lo que ya
 * abonaron se queda en el corte del turno en que entró; lo que falta se
 * cobrará el día que regrese.
 *
 * El almacén no se toca: la mercancía sale del almacén al cobrar (o, si se
 * da por incobrable, como merma). Apartar no es ninguna de las dos.
 *
 * Quien llama ya revisó que no sea una cancha en juego (`antesDeCobrar`).
 */
export function apartarCuenta({ cuentaId, motivo, quien = null, telefono = null, usuario }) {
  return enTransaccion(() => {
    const fila = exigirAbierta(cuentaId);

    const porque = String(motivo ?? '').trim().slice(0, 200);
    if (!porque) throw new Error('Escribe por qué se aparta (por ejemplo: «quedó a deber»).');

    const cuenta = armar(fila);
    if (cuenta.items.length === 0) {
      throw new Error('Esta cuenta no tiene nada anotado: no hay nada que apartar.');
    }
    if (cuenta.totales.restante <= 0) {
      throw new Error('Esta cuenta ya no debe nada: no hay nada que apartar.');
    }

    const nombreQuien = String(quien ?? '').trim().replace(/\s+/g, ' ').slice(0, 60) || null;
    let tel = null;
    if (String(telefono ?? '').trim()) {
      tel = normalizarTelefono(telefono);
      if (!tel) throw new Error('Ese teléfono no se entiende. Escribe los 10 dígitos, o déjalo vacío.');
    }

    base().prepare(`
      UPDATE cuentas
         SET apartada = datetime('now','localtime'),
             apartada_motivo = ?, apartada_por = ?, apartada_nom = ?,
             debe_nombre = ?, debe_telefono = ?,
             version = version + 1
       WHERE id = ?
    `).run(porque, usuario?.id ?? null, usuario?.nombre ?? null, nombreQuien, tel, cuentaId);

    anotarEvento({
      tipo: 'cuenta.apartar', referencia: cuentaId, usuario,
      detalle: {
        nombre: cuenta.nombre, motivo: porque, quien: nombreQuien, telefono: tel,
        debe: cuenta.totales.restante, total: cuenta.totales.total, abonado: cuenta.totales.pagado,
      },
    });

    return buscarCuenta(cuentaId);
  });
}

/** «30/11» de un «2026-11-30 22:15:00». */
const diaMes = (momento) => `${String(momento).slice(8, 10)}/${String(momento).slice(5, 7)}`;

/** ¿Hay otra cuenta en Mesas (abierta y no apartada) con este nombre? */
export function nombreOcupado(nombre, salvoId) {
  return Boolean(base().prepare(`
    SELECT 1 FROM cuentas
     WHERE nombre_clave = ? AND estado = 'abierta' AND apartada IS NULL AND id <> ?
  `).get(claveDeCuenta(nombre), salvoId));
}

/** Ese nombre, o «nombre 2», «nombre 3»… si ya hay otra en Mesas que se llame así. */
export function nombreLibre(nombre, salvoId) {
  let libre = nombre;
  for (let n = 2; nombreOcupado(libre, salvoId); n++) libre = `${nombre} ${n}`;
  return libre;
}

/**
 * Cambiarle el nombre a una cuenta abierta. El nombre y su clave van SIEMPRE
 * juntos: la clave es con la que se busca «¿ya está abierta la 4?». Cambiar
 * sólo el nombre dejaba la cuenta respondiendo al nombre viejo, y la siguiente
 * pareja que se llamara así caía en la cuenta de otros.
 */
export function renombrarCuenta(cuentaId, nombre) {
  const limpio = nombreLibre(nombreDeCuenta(nombre), cuentaId);
  base().prepare("UPDATE cuentas SET nombre = ?, nombre_clave = ?, version = version + 1 WHERE id = ? AND estado = 'abierta'")
    .run(limpio, claveDeCuenta(limpio), cuentaId);
}

/**
 * El nombre con el que la cuenta vuelve a Mesas.
 *
 * Si se revive OTRO día, lleva «(debía del 30/11)»: una «Mesa 4» de la semana
 * pasada que regresara a Mesas como «Mesa 4» se llevaría la comanda de la
 * gente que hoy está sentada en la 4 (el mesero teclea «4» y cae en la vieja).
 * Además, no puede chocar con una cuenta abierta del mismo nombre: el candado
 * de la base no lo permite y la caja no sabría cuál es cuál.
 *
 * La fecha es la de cuando se abrió (`creada`, que nunca cambia): así una
 * cuenta revivida, vuelta a apartar y revivida otra vez sigue diciendo de
 * qué día es la deuda.
 */
function nombreAlRevivir(fila) {
  const limpio = fila.nombre.replace(/\s*\(debía del \d{2}\/\d{2}\)(\s+\d+)?$/, '').trim() || fila.nombre;
  const abierta = fila.creada ?? fila.fecha;
  const conDia = `${limpio} (debía del ${diaMes(abierta)})`;
  let nombre = String(abierta).slice(0, 10) === hoy() ? fila.nombre : conDia;
  if (nombreOcupado(nombre, fila.id)) nombre = conDia;
  return nombreLibre(nombre, fila.id);
}

/**
 * REVIVIR: regresó a pagar.
 *
 * La cuenta apartada —o la incobrable, la que se canceló porque se fueron
 * sin pagar— vuelve a Mesas como una cuenta abierta normal, para cobrarla
 * como cualquier otra: con descuento, propina, por partes, lo que sea.
 *
 * Su `fecha` pasa a ser HOY. Es la que copia el ticket cuando se cobre, y la
 * que usa «Ventas de un día»: si el ticket se quedara con la fecha vieja, las
 * ventas del 30/11 cambiarían el día que alguien paga lo que debía, y la caja
 * no encontraría el ticket en «Últimos tickets» de hoy para darle su
 * comprobante. La fecha original no se pierde: está en `creada`, en el nombre
 * («debía del 30/11») y en el evento.
 *
 * El almacén no se toca aquí. Si al cancelarla se descontó como merma («se
 * lo tomaron»), al cobrarla esa merma se vuelve venta (`descontarVenta`),
 * sin descontar dos veces.
 */
export function revivirCuenta({ cuentaId, usuario }) {
  return enTransaccion(() => {
    const fila = base().prepare('SELECT * FROM cuentas WHERE id = ?').get(cuentaId);
    if (!fila) throw new Error('Esa cuenta no existe.');

    const eraApartada = fila.estado === 'abierta' && Boolean(fila.apartada);
    const eraIncobrable = fila.estado === 'cancelada' && fila.incobrable === 1;
    if (!eraApartada && !eraIncobrable) {
      throw new Error(fila.estado === 'abierta'
        ? 'Esa cuenta ya está en Mesas.'
        : fila.estado === 'cobrada'
          ? 'Esa cuenta ya se cobró.'
          : 'Esa cuenta se canceló sin que se la tomaran: no hay nada que cobrar.');
    }

    const antes = armar(fila);
    const nombre = nombreAlRevivir(fila);

    base().prepare(`
      UPDATE cuentas
         SET estado = 'abierta', apartada = NULL, incobrable = 0, quitada = NULL,
             cerrada = NULL, motivo = NULL,
             nombre = ?, nombre_clave = ?, fecha = ?,
             version = version + 1
       WHERE id = ?
    `).run(nombre, claveDeCuenta(nombre), hoy(), cuentaId);

    anotarEvento({
      tipo: 'cuenta.revivir', referencia: cuentaId, usuario,
      detalle: {
        de: eraApartada ? 'apartada' : 'incobrable',
        nombreAntes: fila.nombre, nombre,
        fechaAntes: fila.fecha,
        motivoAntes: eraApartada ? fila.apartada_motivo : fila.motivo,
        debe: antes.totales.restante,
        abonado: antes.totales.pagado,
      },
    });

    return { cuenta: buscarCuenta(cuentaId), renombrada: nombre !== fila.nombre };
  });
}

/**
 * LA LISTA «📌 POR COBRAR»: las apartadas y las incobrables.
 *
 * Sólo la ve la caja (lleva el teléfono completo de quien debe). Va de la
 * más reciente a la más vieja. «Debe» es lo que FALTA: si tres de cuatro ya
 * pagaron su parte, la deuda es la del cuarto, no la cuenta entera.
 */
export function cuentasPorCobrar({ quitadas = false } = {}) {
  const filas = base().prepare(`
    SELECT * FROM cuentas
     WHERE (estado = 'abierta' AND apartada IS NOT NULL)
        OR (estado = 'cancelada' AND incobrable = 1 AND quitada IS NULL)
     -- Primero las apartadas (las que esperan que regresen), luego las que se
     -- dieron por perdidas; dentro de cada una, la más reciente arriba.
     ORDER BY CASE estado WHEN 'abierta' THEN 0 ELSE 1 END,
              CASE estado WHEN 'abierta' THEN apartada ELSE cerrada END DESC, id DESC
  `).all();
  // Las que se quitaron de la lista, por si una se quitó sin querer o regresa.
  if (quitadas) {
    filas.splice(0, filas.length, ...base().prepare(`
      SELECT * FROM cuentas
       WHERE estado = 'cancelada' AND incobrable = 1 AND quitada IS NOT NULL
       ORDER BY quitada DESC, id DESC LIMIT 100
    `).all());
  }

  const clientesDe = base().prepare(`
    SELECT c.nombre, c.distintivo, c.telefono FROM clientes_cuentas cc
      JOIN clientes c ON c.id = cc.cliente_id
     WHERE cc.cuenta_id = ?
     ORDER BY c.id
  `);
  const cancelacion = base().prepare(`
    SELECT usuario_nom FROM eventos
     WHERE referencia = ? AND tipo = 'cuenta.cancelar'
     ORDER BY id DESC LIMIT 1
  `);

  const cuentas = filas.map((f) => {
    const c = armar(f);
    const apartada = f.estado === 'abierta';
    const fichas = clientesDe.all(f.id);
    const tel = f.debe_telefono ?? fichas.find((x) => x.telefono)?.telefono ?? null;
    return {
      id: c.id,
      nombre: c.nombre,
      tipo: apartada ? 'apartada' : 'incobrable',
      desde: apartada ? f.apartada : f.cerrada,
      fecha: f.fecha,
      creada: f.creada,
      motivo: apartada ? f.apartada_motivo : f.motivo,
      por: apartada ? f.apartada_nom : (cancelacion.get(String(f.id))?.usuario_nom ?? null),
      quien: f.debe_nombre ?? (fichas.length ? fichas.map(nombreCompleto).join(' y ') : null),
      telefono: tel ? telefonoBonito(tel) : null,
      debe: Math.max(0, c.totales.restante),
      abonado: c.totales.pagado,
      total: c.totales.total,
      articulos: c.totales.articulos,
      version: c.version,
    };
  });

  const apartadas = cuentas.filter((c) => c.tipo === 'apartada');
  const incobrables = cuentas.filter((c) => c.tipo === 'incobrable');
  return {
    cuentas,
    resumen: {
      apartadas: apartadas.length,
      incobrables: incobrables.length,
      debenApartadas: apartadas.reduce((s, c) => s + c.debe, 0),
      debenIncobrables: incobrables.reduce((s, c) => s + c.debe, 0),
    },
  };
}

/**
 * QUITAR DE LA LISTA (o regresar a ella): «ya no deben estar».
 *
 * Sólo las que ya están canceladas. Una apartada es una cuenta ABIERTA con
 * mercancía sin descontar: primero se da por perdida y luego se quita, para
 * que el almacén se entere.
 *
 * Se manda la lista de las que la caja está VIENDO, no «todas»: una que se
 * canceló en otra tablet hace un segundo no se va sin que nadie la mire.
 * Quitar una que ya estaba quitada (o que revivió) no es un error: se salta.
 */
export function quitarDePorCobrar({ ids, regresar = false, usuario }) {
  const lista = [...new Set(Array.isArray(ids) ? ids : [])];
  if (!lista.length || lista.some((x) => !Number.isInteger(x))) {
    throw new Error('No se escogió ninguna cuenta.');
  }
  return enTransaccion(() => {
    let cuantas = 0;
    for (const id of lista) {
      const fila = base().prepare('SELECT * FROM cuentas WHERE id = ?').get(id);
      if (!fila) throw new Error('Esa cuenta no existe.');
      if (fila.estado === 'abierta' && fila.apartada) {
        throw new Error(`«${fila.nombre}» está apartada: primero toca «Ya no va a pagar».`);
      }
      if (fila.estado !== 'cancelada' || fila.incobrable !== 1) continue;
      if (Boolean(fila.quitada) !== regresar) continue;
      base().prepare(`
        UPDATE cuentas SET quitada = ${regresar ? 'NULL' : "datetime('now','localtime')"}, version = version + 1
         WHERE id = ?
      `).run(id);
      anotarEvento({
        tipo: regresar ? 'por-cobrar.regresar' : 'por-cobrar.quitar', referencia: id, usuario,
        detalle: { nombre: fila.nombre, motivo: fila.motivo },
      });
      cuantas++;
    }
    return { cuantas };
  });
}

/* ── Cortesías ─────────────────────────────────────────────────────────── */

/**
 * Marca (o desmarca) un renglón como cortesía.
 *
 * Una cortesía NO se borra de la cuenta: se sigue viendo y se sigue
 * imprimiendo, pero no se cobra. Eso importa porque al final del turno hay
 * que poder contestar «¿cuánto se regaló hoy y quién lo autorizó?».
 */
export function ponerCortesia({ cuentaId, lineaId, esCortesia, motivo = null, usuario }) {
  return enTransaccion(() => {
    exigirAbierta(cuentaId);

    const l = base()
      .prepare('SELECT * FROM lineas WHERE id = ? AND cuenta_id = ?')
      .get(lineaId, cuentaId);
    if (!l) throw new Error('Ese renglón ya no está en la cuenta.');
    if (l.pagado) throw new Error('Ese renglón ya se cobró; ya no se puede regalar.');
    if (l.familia === 'canchas') {
      throw new Error('La cortesía de la cancha se pone desde Canchas, con «Cortesía / promo».');
    }

    if (esCortesia && !motivo?.trim()) {
      throw new Error('Escribe por qué se regala este producto.');
    }

    base().prepare(`
      UPDATE lineas
         SET cortesia = ?, cortesia_motivo = ?, cortesia_por = ?
       WHERE id = ?
    `).run(
      esCortesia ? 1 : 0,
      esCortesia ? motivo.trim() : null,
      esCortesia ? (usuario?.nombre ?? null) : null,
      lineaId,
    );

    tocar(cuentaId);
    cuidarLoPagado(cuentaId);
    anotarEvento({
      tipo: esCortesia ? 'linea.cortesia' : 'linea.cortesia.quitar',
      referencia: cuentaId, usuario,
      detalle: {
        producto: l.nombre, cant: l.cant,
        seRegala: esCortesia ? l.precio * l.cant : 0,
        motivo: esCortesia ? motivo.trim() : null,
      },
    });

    return buscarCuenta(cuentaId);
  });
}

/* ── Descuento y propina de toda la cuenta ─────────────────────────────── */

/**
 * Pone (o quita, con valor 0) el descuento de la cuenta.
 * El núcleo se encarga de que nunca sea mayor que el consumo: una cuenta no
 * puede quedar en negativo y el bar terminar debiéndole al cliente.
 */
export function ponerDescuento({ cuentaId, tipo, valor, motivo = null, usuario }) {
  return enTransaccion(() => {
    exigirAbierta(cuentaId);

    const cantidad = Math.trunc(valor ?? 0);
    // Un texto («diez») daba NaN, pasaba todas las comparaciones y tronaba en
    // la base. Una cantidad de más de $1,000,000 es un dedazo.
    if (!Number.isInteger(cantidad) || cantidad > MAXIMO_CENTAVOS) {
      throw new Error('El descuento no es una cantidad válida.');
    }
    if (cantidad < 0) throw new Error('El descuento no puede ser negativo.');
    if (cantidad > 0 && !['porcentaje', 'monto'].includes(tipo)) {
      throw new Error('El descuento tiene que ser por porcentaje o por cantidad.');
    }
    if (tipo === 'porcentaje' && cantidad > 100) {
      throw new Error('El descuento no puede pasar del 100%.');
    }

    base().prepare(`
      UPDATE cuentas SET descuento_tipo = ?, descuento_valor = ?, version = version + 1
       WHERE id = ?
    `).run(cantidad > 0 ? tipo : null, cantidad, cuentaId);

    const cuenta = cuidarLoPagado(cuentaId);
    anotarEvento({
      tipo: cantidad > 0 ? 'cuenta.descuento' : 'cuenta.descuento.quitar',
      referencia: cuentaId, usuario,
      detalle: {
        tipo: cantidad > 0 ? tipo : null, valor: cantidad, motivo,
        seDescuenta: cuenta.totales.descuento,
      },
    });

    return cuenta;
  });
}

/** Pone (o quita, con valor 0) la propina. Se calcula sobre el subtotal. */
export function ponerPropina({ cuentaId, tipo, valor, usuario }) {
  return enTransaccion(() => {
    exigirAbierta(cuentaId);

    const cantidad = Math.trunc(valor ?? 0);
    // Igual que en el descuento: un texto daba NaN y tronaba en la base.
    if (!Number.isInteger(cantidad) || cantidad > MAXIMO_CENTAVOS) {
      throw new Error('La propina no es una cantidad válida.');
    }
    if (cantidad < 0) throw new Error('La propina no puede ser negativa.');
    if (cantidad > 0 && !['porcentaje', 'monto'].includes(tipo)) {
      throw new Error('La propina tiene que ser por porcentaje o por cantidad.');
    }

    base().prepare(`
      UPDATE cuentas SET propina_tipo = ?, propina_valor = ?, version = version + 1
       WHERE id = ?
    `).run(cantidad > 0 ? tipo : null, cantidad, cuentaId);

    // Quitar la propina después de un pago también puede dejar lo pagado por
    // encima de lo que se debe.
    const cuenta = cuidarLoPagado(cuentaId);
    anotarEvento({
      tipo: 'cuenta.propina', referencia: cuentaId, usuario,
      detalle: { tipo: cantidad > 0 ? tipo : null, valor: cantidad, propina: cuenta.totales.propina },
    });

    return cuenta;
  });
}

/** Marca que el cliente ya pidió su cuenta (se le imprimió, aún no paga). */
export function marcarCuentaImpresa({ cuentaId, usuario }) {
  return enTransaccion(() => {
    exigirAbierta(cuentaId);
    base().prepare(`
      UPDATE cuentas
         SET cuenta_impresa = datetime('now','localtime'), version = version + 1
       WHERE id = ?
    `).run(cuentaId);
    anotarEvento({ tipo: 'cuenta.imprimir', referencia: cuentaId, usuario });
    return buscarCuenta(cuentaId);
  });
}
