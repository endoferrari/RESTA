/**
 * CLIENTE · PANTALLA DE LA CUENTA
 * ─────────────────────────────────────────────────────────────────────────────
 * La pantalla donde se pasa la noche: los productos a la izquierda, la cuenta
 * a la derecha. Se toca un producto y se anota.
 *
 * Dos cosas que NO hace esta pantalla, a propósito:
 *
 *  · No calcula el total. Los números llegan calculados del servidor
 *    (`cuenta.totales`). Una tablet con un error no puede descuadrar una cuenta.
 *  · No decide quién puede qué. Esconde los botones que el mesero no puede
 *    usar, pero el que manda es el servidor: aunque alguien se saltara la
 *    pantalla, la acción se rechaza allá.
 */

import { api } from '../api.js';
import { estado, puede, producto } from '../estado.js';
import { $, esc, avisar, ventana, confirmar, pedirTexto } from '../ui.js';
import { laComandaImprime } from './impresora.js';
import { pintarFranjaDeCuenta } from './canchas.js';
import { apartar } from './por-cobrar.js';
import { formatear } from '/nucleo/dinero.js';
import { preguntaAplica, resumirEleccion } from '/nucleo/opciones.js';

let alVolver = null;

const RAZONES_CANCELACION = [
  'El cliente se arrepintió',
  'Se anotó en la mesa equivocada',
  'Producto agotado',
  'Se fueron sin pagar',
  'Se cobró con nota',
];

/* Lo tecleado en el buscador. Vive aquí y no en el DOM para que sobreviva a
   los repintados: la cuenta se vuelve a pintar con cada cambio que llega del
   servidor, y perder la búsqueda a media palabra sería desesperante. */
let busqueda = '';

/* De qué cuenta es la búsqueda. Al abrir OTRA mesa se borra: lo que se
   buscaba para la 4 no tiene por qué seguir puesto en la 7. */
let cuentaDeLaBusqueda = null;

export function iniciarCuenta(cuandoVuelva) {
  alVolver = cuandoVuelva;

  $('familias-cuenta').addEventListener('click', alTocarFamilia);
  $('productos-cuenta').addEventListener('click', alTocarProducto);
  $('ticket-lineas').addEventListener('click', alTocarLinea);

  $('buscar-producto').addEventListener('input', (e) => {
    busqueda = e.target.value;
    pintarProductos();
  });
  $('buscar-producto').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') limpiarBusqueda();
    // En la tablet, Enter («Buscar» en el teclado de pantalla) esconde el
    // teclado para que se vean los productos encontrados.
    if (e.key === 'Enter') e.target.blur();
  });
  $('limpiar-busqueda').addEventListener('click', limpiarBusqueda);

  // La pastilla del total (pantallas angostas) baja hasta la cuenta completa.
  // Con la cuenta ya a la vista, la pastilla sobra: tapaba «Cancelar cuenta».
  if ('IntersectionObserver' in globalThis) {
    new IntersectionObserver(([e]) => $('total-flotante').classList.toggle('sobra', e.isIntersecting))
      .observe($('boton-ir-cobrar'));
  }
  $('total-flotante').addEventListener('click', () =>
    document.querySelector('.columna-ticket')
      .scrollIntoView({ behavior: 'smooth', block: 'start' }));

  $('volver-mesas').addEventListener('click', () => alVolver?.());
  $('boton-comandar').addEventListener('click', mandarComanda);
  $('boton-pedir-cuenta').addEventListener('click', pedirLaCuenta);
  $('boton-cancelar-cuenta').addEventListener('click', cancelar);
  $('boton-apartar-cuenta').addEventListener('click', async () => {
    if (await apartar(estado.cuenta)) alVolver?.();
  });
}

/* ── Pintar ────────────────────────────────────────────────────────────── */

export function pintarCuenta() {
  const c = estado.cuenta;
  if (!c) return;

  $('titulo-cuenta').textContent = c.nombre;
  $('sub-cuenta').textContent =
    `abrió ${c.abiertaPor ?? '—'} · ${c.creada?.slice(11, 16) ?? ''}`;

  if (cuentaDeLaBusqueda !== c.id) {
    cuentaDeLaBusqueda = c.id;
    busqueda = '';
    $('buscar-producto').value = '';
  }

  pintarFamilias();
  pintarProductos();
  pintarTicket();
  pintarBotones();
  pintarFranjaDeCuenta(c);
}

function pintarFamilias() {
  $('familias-cuenta').innerHTML = estado.menu.familias.map((f) => `
    <button data-familia="${esc(f.clave)}" class="${f.clave === estado.familiaActiva ? 'activo' : ''}">
      ${esc(f.emoji)} ${esc(f.nombre)}
    </button>`).join('');
}

/**
 * El texto «aplanado» para buscar: sin acentos, sin mayúsculas, y con todo
 * lo que no sea letra o número convertido en espacio.
 *
 * Se hace letra por letra, SIN cambiar el largo del texto, para que la
 * posición donde se encontró sirva para subrayar en el nombre original.
 * Así «cafe» encuentra «Café latte» y «coca cola» encuentra «Coca-Cola».
 */
function aplanar(texto) {
  let r = '';
  for (const ch of String(texto)) {
    const base = ch.normalize('NFD')[0].toLowerCase();
    r += /[a-z0-9]/.test(base) ? base : ' ';
  }
  return r;
}

function limpiarBusqueda() {
  busqueda = '';
  $('buscar-producto').value = '';
  pintarProductos();
}

/**
 * En la tablet, el teclado de pantalla se queda abierto tapando media
 * rejilla hasta que uno toca fuera del campo. Al tocar un producto o una
 * familia ya se encontró lo que se buscaba: el teclado sobra.
 */
function esconderTeclado() {
  if (document.activeElement === $('buscar-producto')) $('buscar-producto').blur();
}

/**
 * Lo que coincide con la búsqueda, en toda la carta.
 * Primero los que EMPIEZAN con lo tecleado (o alguna de sus palabras),
 * después los que lo traen en medio: con «cola» sale Coca-Cola antes que
 * cualquier «...chocolate».
 */
function productosQueCoinciden(q) {
  const todos = estado.menu.productos.filter((p) => aplanar(p.nombre).includes(q));
  const alPrincipio = todos.filter((p) => {
    const n = aplanar(p.nombre);
    return n.startsWith(q) || n.includes(' ' + q);
  });
  return [...alPrincipio, ...todos.filter((p) => !alPrincipio.includes(p))];
}

function mosaico(p, i, q) {
  let nombre = esc(p.nombre);
  let familia = '';

  if (q) {
    // Se subraya lo tecleado dentro del nombre, y se dice de qué familia es:
    // si hay un «Agua» en Refrescos y otra en Tienda, sin eso se confunden.
    const ix = aplanar(p.nombre).indexOf(q);
    if (ix >= 0) {
      nombre = esc(p.nombre.slice(0, ix))
        + `<mark>${esc(p.nombre.slice(ix, ix + q.length))}</mark>`
        + esc(p.nombre.slice(ix + q.length));
    }
    const f = estado.menu.familias.find((x) => x.clave === p.familia);
    familia = `<span class="fam">${esc(f?.emoji ?? '')} ${esc(f?.nombre ?? p.familia)}</span>`;
  }

  return `
    <button class="prod-tile c${(i % 8) + 1}" data-producto="${p.id}">
      ${p.opciones ? '<span class="tiene-submenu">⚙️</span>' : ''}
      <span class="ic">${esc(p.icono || '🍽️')}</span>
      <span class="nm">${nombre}</span>
      <span class="pr dinero">${formatear(p.precio)}</span>
      ${familia}
    </button>`;
}

function pintarProductos() {
  const q = aplanar(busqueda).trim();
  $('columna-productos-cuenta').classList.toggle('buscando', q.length > 0);
  $('buscador-cuenta').classList.toggle('con-texto', busqueda.trim().length > 0);

  if (q) {
    const lista = productosQueCoinciden(q);
    const familias = new Set(lista.map((p) => p.familia));
    const dicho = esc(busqueda.trim());

    $('resumen-busqueda').innerHTML = lista.length
      ? `<b>${lista.length}</b> ${lista.length === 1 ? 'producto' : 'productos'} con «${dicho}»`
        + (familias.size > 1 ? ` · en ${familias.size} familias` : '')
      : `Nada con «${dicho}»`;

    $('productos-cuenta').innerHTML = lista.length
      ? lista.map((p, i) => mosaico(p, i, q)).join('')
      : `<div class="vacio sin-resultados">
           <div class="vacio-icono">🔍</div>
           <div class="vacio-titulo">No hay ningún producto con «${dicho}»</div>
           <div class="vacio-nota">Revisa cómo está escrito, o búscalo por familia.</div>
           <button type="button" class="btn" data-limpiar-busqueda>Borrar búsqueda</button>
         </div>`;
    return;
  }

  const dela = estado.menu.productos.filter((p) => p.familia === estado.familiaActiva);

  // Una familia recién creada no tiene nada. Se dice, en vez de dejar el
  // hueco en blanco y que uno crea que algo falló.
  if (dela.length === 0) {
    const familia = estado.menu.familias.find((f) => f.clave === estado.familiaActiva);
    $('productos-cuenta').innerHTML = `
      <div class="vacio">
        <div class="vacio-icono">${esc(familia?.emoji ?? '🍽️')}</div>
        <div class="vacio-titulo">«${esc(familia?.nombre ?? '')}» todavía no tiene productos</div>
        <div class="vacio-nota">
          Se agregan en <b>⚙️ Configurar → Productos</b>.
        </div>
      </div>`;
    return;
  }

  $('productos-cuenta').innerHTML = dela.map((p, i) => mosaico(p, i, '')).join('');
}

/**
 * La cantidad del renglón, con un − y un ＋ a los lados.
 *
 * Es lo que pasa toda la noche: la mesa pide otra igual. Sin estos botones
 * había que volver a buscar el producto en la rejilla y, si tenía submenú,
 * volver a contestar «derecho o puesto», para repetir algo que el cliente ya
 * había pedido exactamente igual.
 *
 * Un renglón ya cobrado no lleva botones: ni se le suma ni se le quita.
 */
function pasosDeLinea(l) {
  // La renta de la cancha la lleva el reloj, y la reta y la inscripción al
  // torneo van atadas a su jugador: ninguna se suma ni se quita a mano.
  if (l.pagado || ['canchas', 'retas', 'torneos'].includes(l.familia)) return `<span class="linea-cant">${l.cant}</span>`;

  return `
    <span class="pasos">
      <button type="button" class="paso paso-menos" data-paso="menos"
              aria-label="Quitar uno de ${esc(l.nombre)}">−</button>
      <span class="linea-cant">${l.cant}</span>
      <button type="button" class="paso paso-mas" data-paso="mas"
              aria-label="Otro ${esc(l.nombre)}">＋</button>
    </span>`;
}

function pintarTicket() {
  const c = estado.cuenta;

  if (c.items.length === 0) {
    $('ticket-lineas').innerHTML =
      '<div class="ticket-vacio">Todavía no hay nada anotado.<br>Toca un producto para empezar.</div>';
  } else {
    $('ticket-lineas').innerHTML = c.items.map((l) => `
      <div class="linea ${l.porComandar > 0 ? 'linea-nueva' : ''}" data-linea="${l.id}">
        ${pasosDeLinea(l)}
        <span class="linea-texto">
          <span class="linea-nombre">${esc(l.icono)} ${esc(l.nombre)}</span>
          ${l.detalle ? `<span class="linea-detalle">${esc(l.detalle)}</span>` : ''}
          ${l.porComandar > 0
            ? `<span class="linea-marca">🔔 ${l.porComandar} sin mandar</span>` : ''}
          ${l.cortesia ? '<span class="linea-marca cortesia">🎁 cortesía</span>' : ''}
        </span>
        <span class="linea-importe dinero">${formatear(l.precio * l.cant)}</span>
      </div>`).join('');
  }

  const t = c.totales;
  const filas = [];

  if (t.cortesias) filas.push(['Cortesías', `− ${formatear(t.cortesias)}`, 'sutil']);
  if (t.descuento) filas.push(['Descuento', `− ${formatear(t.descuento)}`, 'sutil']);
  if (t.propina)   filas.push(['Propina', formatear(t.propina), 'sutil']);

  $('ticket-totales').innerHTML =
    filas.map(([et, val, clase]) =>
      `<div class="fila-total ${clase}"><span>${et}</span><span class="dinero">${val}</span></div>`).join('') +
    `<div class="fila-total fila-gran">
       <span>Total</span><span class="dinero">${formatear(t.total)}</span>
     </div>`;

  // El mismo total, en la pastilla flotante de las pantallas angostas.
  $('total-flotante-monto').textContent = formatear(t.total);
}

function pintarBotones() {
  const c = estado.cuenta;
  const pendientes = c.items.reduce((n, i) => n + i.porComandar, 0);

  const comandar = $('boton-comandar');
  comandar.disabled = pendientes === 0;

  // Cuando la comanda está puesta en «sin papel», el botón lo dice. Si no, el
  // mesero toca y se queda esperando junto a una impresora que no va a sonar,
  // y a la tercera vez la toca dos veces «por si acaso».
  const conPapel = laComandaImprime();
  comandar.textContent = pendientes > 0
    ? `🔔 Mandar a barra (${pendientes})${conPapel ? '' : ' · sin papel'}`
    : '🔔 Nada nuevo que mandar';

  // Los botones de dinero sólo se le enseñan a quien puede usarlos.
  // Aunque alguien se saltara la pantalla, el servidor los rechaza igual.
  $('boton-ir-cobrar').hidden = !puede('cobro.registrar');
  $('boton-pedir-cuenta').hidden = !puede('cuenta.imprimir');
  $('boton-cancelar-cuenta').hidden = !puede('cuenta.cancelar');
  // 📌 Apartar sólo tiene sentido si algo se debe: una cuenta vacía se
  // cancela, una pagada se cierra sola.
  $('boton-apartar-cuenta').hidden = !puede('cuenta.apartar') || c.totales.restante <= 0;
}

/* ── Tocar cosas ───────────────────────────────────────────────────────── */

function alTocarFamilia(e) {
  const b = e.target.closest('[data-familia]');
  if (!b) return;
  esconderTeclado();
  estado.familiaActiva = b.dataset.familia;
  pintarFamilias();
  pintarProductos();
}

async function alTocarProducto(e) {
  if (e.target.closest('[data-limpiar-busqueda]')) return limpiarBusqueda();

  const b = e.target.closest('[data-producto]');
  if (!b) return;
  esconderTeclado();

  const p = producto(b.dataset.producto);
  if (!p) return;

  // Si el producto pregunta algo (cómo va el whisky, qué marca de cerveza),
  // se abre el submenú antes de anotar.
  const detalle = p.opciones ? await preguntarOpciones(p) : '';
  if (detalle === null) return;              // se arrepintió

  await anotar(p, detalle);
}

async function anotar(p, detalle) {
  try {
    const r = await api.anotar(estado.cuenta.id, p.id, detalle);
    estado.cuenta = r.cuenta;
    pintarCuenta();
    avisar(`${p.icono} ${p.nombre}${detalle ? ` (${detalle})` : ''} anotado`);
  } catch (err) {
    avisar(err.message, true);
  }
}

/* ── El submenú del mesero ─────────────────────────────────────────────── */

/**
 * Abre las preguntas del producto. Las preguntas que dependen de otra
 * («¿con qué refresco?» sólo si pidió puesto) aparecen y desaparecen
 * conforme se va contestando.
 *
 * Devuelve el detalle ya resumido («Puesto · Coca · Con hielo») o null.
 */
export function preguntarOpciones(p) {
  const elegidas = new Map();       // pregunta → respuesta (o lista)

  const respuestasPlanas = () => [...elegidas.values()].flat();

  // Qué grupo tiene abierto el campo de «otra». Sólo uno a la vez.
  let grupoEscribiendo = null;

  function html() {
    return p.opciones.map((preg, i) => {
      if (!preguntaAplica(preg, respuestasPlanas())) return '';
      const puestas = elegidas.get(preg.g) ?? (preg.multi ? [] : null);

      // El campo para la petición especial del cliente. Lo que se escriba
      // aquí queda guardado como una opción más de este producto, así la
      // próxima vez ya sale con su botón.
      const otra = grupoEscribiendo === preg.g
        ? `<span class="caja-otra">
             <input type="text" class="campo-otra" data-otra-campo="${esc(preg.g)}"
                    maxlength="60" autocomplete="off"
                    placeholder="Escribe lo que pidió y Enter…">
             <button type="button" class="op op-ok" data-otra-ok="${esc(preg.g)}">✔</button>
           </span>`
        : `<button type="button" class="op op-otra" data-otra="${esc(preg.g)}"
             title="Algo que no está en la lista. Queda guardado para la próxima.">＋ Otra…</button>`;

      return `
        <div class="grupo-opciones">
          <div class="grupo-titulo">
            ${esc(preg.g)}${preg.multi ? ' <span class="grupo-nota">(puedes marcar varias)</span>' : ''}
          </div>
          <div class="grupo-botones">
            ${preg.ops.map((op) => {
              const activo = preg.multi ? puestas.includes(op) : puestas === op;
              return `<button type="button" class="op ${activo ? 'activo' : ''}"
                        data-preg="${i}" data-op="${esc(op)}">${esc(op)}</button>`;
            }).join('')}
            ${otra}
          </div>
        </div>`;
    }).join('');
  }

  /** El resumen se arma en el orden de las preguntas, no en el que se tocó. */
  function detalleActual() {
    const partes = [];
    for (const preg of p.opciones) {
      if (!preguntaAplica(preg, respuestasPlanas())) continue;
      const v = elegidas.get(preg.g);
      if (!v) continue;
      partes.push(...(Array.isArray(v) ? v : [v]));
    }
    return resumirEleccion(partes);
  }

  return ventana({
    titulo: `${p.icono} ${p.nombre} — ${formatear(p.precio)}`,
    cuerpo: `<div id="opciones-cuerpo">${html()}</div>`,
    botones: [
      { texto: 'Cancelar', valor: null },
      { texto: 'Anotar', clase: 'btn-ambar', valor: () => detalleActual() },
    ],
    alAbrir(fondo) {
      const cuerpo = fondo.querySelector('#opciones-cuerpo');

      /** Repinta y, si hay un campo de «otra» abierto, le deja el cursor. */
      function repintar() {
        cuerpo.innerHTML = html();
        const campo = cuerpo.querySelector('[data-otra-campo]');
        if (campo) setTimeout(() => campo.focus(), 30);
      }

      /** Guarda la petición especial y la deja elegida. */
      async function guardarOtra(grupo) {
        const campo = cuerpo.querySelector(`[data-otra-campo="${CSS.escape(grupo)}"]`);
        if (!campo) return;

        const texto = campo.value.trim();
        if (!texto) { campo.focus(); return; }

        try {
          const r = await api.agregarOpcion(p.id, grupo, texto);

          // El producto de esta pantalla se actualiza con la opción nueva,
          // para que aparezca su botón sin tener que recargar nada.
          p.opciones = r.producto.opciones;

          const preg = p.opciones.find((o) => o.g === grupo);
          if (preg?.multi) {
            const lista = elegidas.get(grupo) ?? [];
            if (!lista.includes(r.opcion)) lista.push(r.opcion);
            elegidas.set(grupo, lista);
          } else {
            elegidas.set(grupo, r.opcion);
          }

          grupoEscribiendo = null;
          repintar();
          if (r.esNueva) avisar(`«${r.opcion}» queda guardado para la próxima`);
        } catch (err) {
          avisar(err.message, true);
        }
      }

      cuerpo.addEventListener('keydown', (e) => {
        if (!e.target.matches('[data-otra-campo]')) return;
        if (e.key === 'Enter') { e.preventDefault(); guardarOtra(e.target.dataset.otraCampo); }
        // Escape cierra el campo, no la ventana entera.
        if (e.key === 'Escape') { e.stopPropagation(); grupoEscribiendo = null; repintar(); }
      });

      cuerpo.addEventListener('click', (e) => {
        // ── Abrir el campo de petición especial ──
        const abrir = e.target.closest('[data-otra]');
        if (abrir) { grupoEscribiendo = abrir.dataset.otra; repintar(); return; }

        const ok = e.target.closest('[data-otra-ok]');
        if (ok) { guardarOtra(ok.dataset.otraOk); return; }

        const b = e.target.closest('[data-op]');
        if (!b) return;

        const preg = p.opciones[Number(b.dataset.preg)];
        const op = b.dataset.op;

        if (preg.multi) {
          const lista = elegidas.get(preg.g) ?? [];
          const i = lista.indexOf(op);
          if (i >= 0) lista.splice(i, 1); else lista.push(op);
          elegidas.set(preg.g, lista);
        } else {
          // Volver a tocar la misma respuesta la quita.
          elegidas.set(preg.g, elegidas.get(preg.g) === op ? null : op);
        }

        // Al cambiar una respuesta puede dejar de tener sentido otra
        // (pidió "derecho" después de haber elegido refresco): se limpia.
        for (const preg2 of p.opciones) {
          if (!preguntaAplica(preg2, respuestasPlanas())) elegidas.delete(preg2.g);
        }

        repintar();
      });
    },
  });
}

/* ── Sumar y quitar ────────────────────────────────────────────────────── */

/**
 * Los ＋ y − se atienden de uno en uno, en el orden en que se tocaron.
 *
 * Sin esto, tocar ＋ tres veces seguidas manda tres peticiones a la vez: la
 * segunda y la tercera salen con la versión vieja de la cuenta y el servidor
 * las rechaza con «esta cuenta cambió mientras la tenías abierta». Se vería
 * como una falla de la tablet, cuando el único que la estaba tocando era uno
 * mismo. Puestas en fila, cada una sale ya sabiendo lo que hizo la anterior.
 */
let filaDePasos = Promise.resolve();

function enFila(tarea) {
  filaDePasos = filaDePasos.then(tarea).catch(() => {});
}

async function alTocarLinea(e) {
  const b = e.target.closest('[data-linea]');
  if (!b) return;

  const linea = estado.cuenta.items.find((l) => l.id === Number(b.dataset.linea));
  if (!linea) return;

  // Los ＋/− viven DENTRO del renglón. Sin esta salida, tocarlos abriría
  // además la ventana de quitar, encima de lo que se acaba de hacer.
  const paso = e.target.closest('[data-paso]');
  if (paso) {
    enFila(paso.dataset.paso === 'mas'
      ? () => sumarUno(linea)
      : () => quitarUno(linea.id));
    return;
  }

  if (linea.pagado) return avisar('Ese renglón ya se cobró.', true);
  if (linea.familia === 'canchas') {
    return avisar('La renta de la cancha la lleva el reloj. Cortesías y cambios, desde 🏓 Canchas.', true);
  }
  if (linea.familia === 'torneos') {
    return avisar('La inscripción se quita desde 🏓 Canchas → Torneos, dando de baja a la pareja.', true);
  }
  if (linea.familia === 'retas') {
    return avisar('La reta no se quita de la cuenta: si no se le cobra, ponle cortesía.', true);
  }
  if (!loPuedeQuitar(linea)) return;

  const cuantas = linea.cant === 1
    ? 1
    : await preguntarCuantas(linea);
  if (!cuantas) return;

  let motivo = null;
  if (tocaLoYaMandado(linea, cuantas)) {
    motivo = await pedirMotivoDeBaja(linea);
    if (!motivo) return;
  } else {
    const seguro = await confirmar(
      'Quitar de la cuenta',
      `¿Quitar ${cuantas} × ${esc(linea.nombre)}?`,
      'Quitar',
    );
    if (!seguro) return;
  }

  if (await mandarQuitar(linea, cuantas, motivo)) avisar('Renglón quitado');
}

/**
 * El ＋ del renglón: otro igual, con el mismo detalle.
 *
 * No pasa por el submenú a propósito. «Otro igual» ya trae contestado
 * «puesto, con Coca, sin hielo»; volver a preguntarlo es justo el trabajo que
 * este botón viene a quitar. Quien quiera uno distinto lo pide desde la
 * rejilla de productos, como siempre.
 */
async function sumarUno(linea) {
  try {
    const r = await api.anotar(
      estado.cuenta.id, linea.productoId, linea.detalle ?? '', 1);
    estado.cuenta = r.cuenta;
    pintarCuenta();
    // Un renglón regalado no se copia regalado: la cortesía se dio a ESE
    // trago, no al producto. Se dice en el aviso para que la caja no se
    // encuentre la sorpresa hasta el momento de cobrar.
    avisar(linea.cortesia
      ? `${conIcono(linea)}${linea.nombre} · uno más (éste sí se cobra)`
      : `${conIcono(linea)}${linea.nombre} · uno más`);
  } catch (err) {
    avisar(err.message, true);
  }
}

/**
 * El − del renglón: uno menos, sin preguntar «¿seguro?».
 *
 * Sin confirmación a propósito: el ＋ está pegado al lado y devuelve al
 * instante lo que se quitó de más. Preguntar por cada unidad convertiría el
 * atajo en dos toques, que es justo lo que se quería evitar.
 *
 * Lo que YA salió a barra sigue pidiendo motivo, como siempre: ahí no se
 * está corrigiendo un dedazo, se está anulando algo que la barra prepara.
 */
async function quitarUno(lineaId) {
  // La cuenta pudo cambiar mientras esta orden esperaba su turno en la fila.
  const linea = estado.cuenta?.items.find((l) => l.id === lineaId);
  // Ese renglón ya se acabó (el − anterior se llevó la última). No hay nada
  // que quitar ni nada que explicarle a nadie.
  if (!linea) return;

  if (linea.pagado) return avisar('Ese renglón ya se cobró.', true);
  if (!loPuedeQuitar(linea)) return;

  let motivo = null;
  if (tocaLoYaMandado(linea, 1)) {
    motivo = await pedirMotivoDeBaja(linea);
    if (!motivo) return;
  }

  const quedan = linea.cant - 1;
  if (await mandarQuitar(linea, 1, motivo)) {
    avisar(quedan === 0
      ? `${conIcono(linea)}${linea.nombre} · fuera de la cuenta`
      : `${conIcono(linea)}${linea.nombre} · quedan ${quedan}`);
  }
}

/**
 * ¿Quitar esas piezas alcanza a algo que la barra ya está preparando?
 *
 * El servidor quita primero lo que NO ha salido, así que un renglón con
 * «2 sin mandar» aguanta dos bajas sin tocar la comanda. Sólo a partir de ahí
 * se está anulando trabajo hecho, y entonces sí hace falta el motivo.
 *
 * Antes bastaba con que el renglón tuviera algo mandado para preguntar. Con
 * el − eso se volvió un estorbo diario: el mesero manda la comanda, el cliente
 * pide otra, toca ＋ y se arrepiente — y le salía una ventana pidiendo razones
 * por una bebida que nadie llegó a preparar.
 */
const tocaLoYaMandado = (linea, cuantas) => cuantas > linea.porComandar;

/** El emoji del producto, con su espacio, o nada si ese producto no tiene. */
const conIcono = (l) => (l.icono ? `${l.icono} ` : '');

/**
 * Avisa y devuelve false si este renglón no lo puede quitar quien está en la
 * tablet. Lo que ya salió a barra no lo quita un mesero: si lo pudiera
 * borrar solo, la barra prepararía algo que nadie va a pagar y nadie se
 * enteraría. El servidor lo rechaza igual; esto sólo lo explica antes.
 */
function loPuedeQuitar(linea) {
  if (estado.usuario.rol === 'mesero' && linea.comandadaCant > 0) {
    avisar(`«${linea.nombre}» ya salió a barra. Pídele a la caja que lo quite.`, true);
    return false;
  }
  return true;
}

const pedirMotivoDeBaja = (linea) => pedirTexto(
  'Ya salió a barra o cocina',
  `¿Por qué se quita «${linea.nombre}»?`,
  { sugerencias: RAZONES_CANCELACION },
);

/** Manda el quitar y repinta. Devuelve si se pudo. */
async function mandarQuitar(linea, cuantas, motivo) {
  try {
    const r = await api.quitar(estado.cuenta.id, linea.id, {
      cant: cuantas, motivo, version: estado.cuenta.version,
    });
    estado.cuenta = r.cuenta;
    // Si lo demás ya estaba pagado, quitar esto dejó la cuenta liquidada y el
    // servidor la cerró con su ticket: la mesa ya no está abierta.
    if (r.ticket) {
      avisar(`${r.cuenta.nombre} quedó pagada · ticket ${r.ticket.folio}`);
      alVolver?.();
      return false;
    }
    pintarCuenta();
    return true;
  } catch (err) {
    // Si otro mesero cambió la cuenta mientras tanto, el servidor manda la
    // cuenta como está ahora y la pantalla se corrige sola.
    if (err.cuenta) {
      estado.cuenta = err.cuenta;
      pintarCuenta();
    }
    avisar(err.message, true);
    return false;
  }
}

function preguntarCuantas(linea) {
  return ventana({
    titulo: `Quitar ${linea.nombre}`,
    cuerpo: `
      <p class="texto-ventana">Hay ${linea.cant}. ¿Cuántas quitas?</p>
      <div class="grupo-botones" id="cuantas">
        ${Array.from({ length: linea.cant }, (_, i) => i + 1)
          .map((n) => `<button type="button" class="op" data-n="${n}">${n}</button>`).join('')}
      </div>`,
    botones: [{ texto: 'Cancelar', valor: null }],
    alAbrir(fondo, terminar) {
      // Se cierra sola al elegir el número: un toque en vez de dos.
      fondo.querySelector('#cuantas').addEventListener('click', (e) => {
        const b = e.target.closest('[data-n]');
        if (b) terminar(Number(b.dataset.n));
      });
    },
  });
}

/* ── Comanda, cuenta y cancelación ─────────────────────────────────────── */

async function mandarComanda() {
  try {
    const r = await api.comandar(estado.cuenta.id);
    estado.cuenta = r.cuenta;
    pintarCuenta();
    const piezas = r.salieron.reduce((n, s) => n + s.cant, 0);
    avisar(r.impresion?.impreso === false && !laComandaImprime()
      ? `${piezas} producto(s) anotados para barra (sin papel)`
      : `${piezas} producto(s) mandados a barra/cocina`);
  } catch (e) {
    avisar(e.message, true);
  }
}

async function pedirLaCuenta() {
  try {
    const r = await api.pedirCuenta(estado.cuenta.id);
    estado.cuenta = r.cuenta;
    pintarCuenta();
    avisar('Anotado: el cliente pidió su cuenta');
  } catch (e) {
    avisar(e.message, true);
  }
}

async function cancelar() {
  const c = estado.cuenta;

  const motivo = await pedirTexto(
    `Cancelar «${c.nombre}»`,
    `Se dejarán de cobrar ${formatear(c.totales.total)}. ¿Por qué se cancela?`,
    { sugerencias: RAZONES_CANCELACION },
  );
  if (!motivo) return;

  // La segunda pregunta es la que salva el inventario.
  //
  // Cancelar sin más sirve cuando se anotó en la mesa equivocada o el cliente
  // se fue antes de que le sirvieran. Pero el caso que de verdad pasa en un
  // bar es el otro: se lo tomaron y se fueron. Ahí el dinero se perdió Y la
  // mercancía salió del refrigerador. Si no se descuenta, el almacén las
  // sigue contando y al mes nadie entiende por qué nunca cuadra.
  //
  // Y son TRES casos, no dos: «se lo tomaron» no quiere decir «lo deben».
  // Lo que se cobró con nota salía en «Por cobrar» como si se hubieran ido.
  const que = await ventana({
    titulo: '¿Qué pasó con lo que pidieron?',
    cuerpo: `
      <p class="texto-ventana">
        «${esc(c.nombre)}» tiene <b>${c.totales.articulos} artículo(s)</b> anotados.
      </p>
      <button type="button" class="btn opcion-cancelar" data-que="no">
        <b>🚫 No se sirvió nada</b><small>El almacén no cambia.</small></button>
      <button type="button" class="btn opcion-cancelar" data-que="nada">
        <b>🧾 Se lo tomaron y no deben nada</b><small>Ya pagaron por otro lado (con nota) o fue por cuenta de la casa.</small></button>
      <button type="button" class="btn opcion-cancelar" data-que="deben">
        <b>📌 Se lo tomaron y se fueron sin pagar</b><small>Se guarda en «Por cobrar», por si regresan.</small></button>
      <p class="sutil">Si te pagaron en la caja, mejor regresa y toca <b>Cobrar</b>:
        una cuenta cancelada no suma en el corte y el dinero saldría de sobra.</p>`,
    botones: [{ texto: '← Regresar', valor: null }],
    alAbrir(fondo, terminar) {
      fondo.querySelectorAll('[data-que]').forEach((b) =>
        b.addEventListener('click', () => terminar(b.dataset.que)));
    },
  });
  if (!que) return;               // cerró la ventana: no se cancela nada

  estado.cerrandoAqui = c.id;
  try {
    await api.cancelarCuenta(c.id, motivo, que !== 'no', c.version, que === 'deben');
    avisar(que === 'deben'
      ? 'Cuenta cancelada. Quedó en 📌 Por cobrar.'
      : 'Cuenta cancelada. Queda registrada con el motivo.');
    alVolver?.();
  } catch (e) {
    if (e.cuenta) { estado.cuenta = e.cuenta; pintarCuenta(); }
    estado.cerrandoAqui = null;
    avisar(e.message, true);
  }
}
