/**
 * CLIENTE · PANTALLA DE COBRO
 * ─────────────────────────────────────────────────────────────────────────────
 * Donde se cierra la noche, mesa por mesa.
 *
 * Está pensada para alguien con gente formada enfrente: lo que más se usa
 * (cobrar todo en efectivo) es un botón grande, y lo raro (dividir entre 4,
 * cada quien lo suyo, descuento) está a un toque pero no estorba.
 *
 * IMPORTANTE: esta pantalla no calcula NADA de dinero. Ni el total, ni el
 * cambio, ni cuánto le toca a cada quien. Todo eso lo pide al servidor y sólo
 * lo pinta. Si esta pantalla tuviera un error, la caja seguiría cuadrando.
 */

import { api } from '../api.js';
import { estado, puede } from '../estado.js';
import { $, esc, avisar, confirmar, pedirTexto, ventana } from '../ui.js';
import { pedirComprobante } from '../comprobante.js';
import { apartar } from './por-cobrar.js';
import { formatear, aCentavos } from '/nucleo/dinero.js';
// La misma cuenta que hace el servidor al cobrar «sólo unos productos». Una
// copia a mano aquí se quedó atrás el día que el último renglón empezó a
// cobrar lo que falta al centavo: la pantalla habría dicho un centavo menos.
import { totalDeSeleccion } from '/nucleo/cuenta.js';

let alVolver = null;
let alCerrarCuenta = null;

/** Cómo se está decidiendo cuánto cobrar en este momento. */
let modo = 'todo';              // 'todo' · 'parte' · 'renglones'
let montoParte = 0;             // centavos, cuando modo = 'parte'
let seleccion = new Set();      // ids de renglones, cuando modo = 'renglones'
let metodo = 'efectivo';
let recibido = '';              // lo que teclea la caja, como texto
let ultimaFueBillete = false;   // para que $500 + $100 sumen $600
// La división en curso: { cuentaId, personas, cobradas }. Se recuerda para
// que «Dividir» con la 2.ª persona ofrezca su parte de una vez. Antes volvía
// a preguntar «¿entre cuántas?», la caja tocaba 3 otra vez (lo natural) y a
// la 2.ª persona le tocaba un tercio de lo que FALTABA: $64.45 en vez de
// $96.67 de una cuenta de $290. Nadie perdía dinero, pero las partes salían
// disparejas y el último pagaba de menos.
let division = null;
let parteDeDivision = false;    // el pago que se va a hacer es una de esas partes

const MOTIVOS_CORTESIA = [
  'Se tardó mucho', 'Cumpleaños', 'Vino mal preparado',
  'Cliente frecuente', 'Cortesía de la casa',
];

export function iniciarCobro(cuandoVuelva, cuandoCierre) {
  alVolver = cuandoVuelva;
  alCerrarCuenta = cuandoCierre;

  $('volver-de-cobro').addEventListener('click', () => alVolver?.());
  $('cobro-renglones').addEventListener('click', alTocarRenglon);
  $('cobro-modos').addEventListener('click', alTocarModo);
  $('cobro-metodos').addEventListener('click', alTocarMetodo);
  $('cobro-teclado').addEventListener('click', alTocarTecla);
  $('boton-cobrar').addEventListener('click', cobrar);
  $('boton-descuento').addEventListener('click', preguntarDescuento);
  $('boton-propina').addEventListener('click', preguntarPropina);
  $('boton-anular-pago').addEventListener('click', anularPago);
  // Tres pagaron su parte y el cuarto se fue: lo que falta se aparta y la
  // mesa se libera. Lo abonado se queda en el corte de hoy.
  $('boton-apartar-cobro').addEventListener('click', async () => {
    if (await apartar(estado.cuenta)) { division = null; alCerrarCuenta?.(); }
  });

  // El teclado de la laptop. En la caja se cobra con las dos manos y buscar
  // los números en pantalla con el ratón es lento; teclearlos es inmediato.
  document.addEventListener('keydown', alTeclarFisico);
}

/**
 * Teclado físico, sólo mientras se está en la pantalla de cobro.
 * Si hay una ventanita abierta no se toca nada: ahí manda ella.
 */
function alTeclarFisico(e) {
  if (estado.vista !== 'cobro') return;
  if (document.querySelector('.fondo-ventana')) return;

  // Si se está escribiendo en un campo, las teclas son suyas.
  // (Se comprueba que sea un elemento: cuando la tecla no viene de ninguno,
  //  `e.target` es el documento y no tiene `matches`.)
  if (e.target instanceof Element && e.target.matches('input, textarea, select')) return;

  if (/^\d$/.test(e.key) && metodo === 'efectivo') {
    e.preventDefault();
    meterTecla(e.key);
  } else if (e.key === 'Backspace' && metodo === 'efectivo') {
    e.preventDefault();
    meterTecla('borrar');
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (!$('boton-cobrar').disabled) cobrar();
  } else if (e.key === 'Escape' && recibido) {
    e.preventDefault();
    meterTecla('limpiar');
  }
}

/** Se llama al entrar a la pantalla: deja todo como recién abierto. */
export function empezarCobro() {
  modo = 'todo';
  montoParte = 0;
  seleccion = new Set();
  metodo = 'efectivo';
  recibido = '';
  pintarCobro();
}

/* ── Cuánto se está cobrando ───────────────────────────────────────────── */

/**
 * Lo que se va a cobrar según el modo.
 * Ojo: en «cada quien lo suyo» esto es sólo una ESTIMACIÓN para que la
 * pantalla enseñe algo. El monto bueno lo calcula el servidor repartiendo el
 * descuento y la propina en proporción.
 */
function aCobrar() {
  const c = estado.cuenta;
  if (!c) return 0;

  if (modo === 'parte') return Math.min(montoParte, c.totales.restante);

  if (modo === 'renglones') return totalDeSeleccion(c, seleccion);

  return c.totales.restante;
}

/* ── Pintar ────────────────────────────────────────────────────────────── */

export function pintarCobro() {
  const c = estado.cuenta;
  if (!c) return;

  $('titulo-cobro').textContent = `Cobrar ${c.nombre}`;

  pintarRenglones();
  pintarResumen();
  pintarModos();
  pintarMetodos();
  pintarEfectivo();
  pintarPagos();

  const monto = aCobrar();

  // El importe a cobrar, en grande y arriba de todo. Es lo primero que se
  // busca con la vista al llegar a esta pantalla.
  $('a-cobrar-valor').textContent = formatear(monto);
  $('a-cobrar-et').textContent = c.totales.pagado > 0 ? 'A cobrar ahora' : 'A cobrar';
  $('a-cobrar-valor').classList.toggle('en-cero', monto <= 0);

  // Una mesa 100% de cortesía —la del dueño, la del cumpleaños— no se cobra,
  // pero SÍ hay que cerrarla: si no, la mesa se queda ocupada para siempre y
  // esas cervezas nunca salen del almacén aunque salieron del refrigerador.
  todoCortesia = c.items.length > 0 && c.totales.total === 0 && c.totales.pagado === 0;

  $('boton-cobrar').disabled = !todoCortesia && monto <= 0;
  $('boton-cobrar').classList.toggle('btn-ambar', !todoCortesia);
  $('boton-cobrar').textContent = todoCortesia
    ? '🎁 Cerrar: todo va de cortesía'
    : monto > 0
      ? `Cobrar ${formatear(monto)}`
      : 'Elige cuánto cobrar';
}

/** ¿Esta cuenta se cierra sin cobrar? Lo decide pintarTotales. */
let todoCortesia = false;

/** Cerrar sin cobrar. Se confirma: no hay vuelta atrás y no entra dinero. */
async function cerrarPorCortesia() {
  const c = estado.cuenta;

  const seguro = await confirmar(
    'Cerrar sin cobrar',
    `${c.items.length === 1 ? 'El único renglón' : `Los ${c.items.length} renglones`} ` +
    `de «${esc(c.nombre)}» va${c.items.length === 1 ? '' : 'n'} de cortesía: ` +
    'no entra nada a la caja.<br><br>' +
    'La mercancía <b>sí</b> se descuenta del almacén — salió del refrigerador igual.',
    'Sí, cerrar de cortesía',
  );
  if (!seguro) return;

  try {
    const r = await api.cerrarCortesia(c.id, 'Cuenta completa de cortesía', c.version);

    await ventana({
      titulo: `Cuenta cerrada · ticket ${r.ticket.folio}`,
      cuerpo: `<p class="texto-ventana" style="text-align:center">
                 <b>${esc(r.cuenta.nombre)}</b> se cerró de cortesía.<br>
                 <span class="sutil" id="estado-comprobante">No entró dinero. El almacén ya se ajustó.</span>
               </p>`,
      botones: [
        {
          texto: '🧾 Comprobante',
          valor: (fondo) => { pedirComprobante(r.ticket.folio, fondo); return undefined; },
        },
        { texto: 'Listo', valor: true, clase: 'btn-ambar' },
      ],
    });

    alCerrarCuenta?.();
  } catch (e) {
    avisar(e.message, true);
  }
}

function pintarRenglones() {
  const c = estado.cuenta;
  const eligiendo = modo === 'renglones';

  $('cobro-renglones').innerHTML = c.items.map((l) => {
    const marcado = seleccion.has(l.id);
    const clases = ['linea'];
    if (l.pagado) clases.push('linea-pagada');
    if (eligiendo && marcado) clases.push('linea-elegida');

    return `
      <div class="${clases.join(' ')}" data-linea="${l.id}">
        ${eligiendo && !l.pagado && !l.cortesia
          ? `<span class="casilla">${marcado ? '☑' : '☐'}</span>` : ''}
        <span class="linea-cant">${l.cant}</span>
        <span class="linea-texto">
          <span class="linea-nombre">${esc(l.icono)} ${esc(l.nombre)}</span>
          ${l.detalle ? `<span class="linea-detalle">${esc(l.detalle)}</span>` : ''}
          ${l.cortesia
            ? `<span class="linea-marca cortesia">🎁 cortesía — ${esc(l.cortesiaMotivo ?? '')}</span>` : ''}
          ${l.pagado ? '<span class="linea-marca pagada">✔ ya se cobró</span>' : ''}
        </span>
        <span class="linea-importe dinero ${l.cortesia ? 'tachado' : ''}">
          ${formatear(l.precio * l.cant)}
        </span>
        ${puede('cuenta.cortesia') && !l.pagado
          ? `<button class="boton-regalo" data-regalo="${l.id}"
               title="${l.cortesia ? 'Quitar la cortesía' : 'Regalar este renglón'}">🎁</button>`
          : ''}
      </div>`;
  }).join('');
}

function pintarResumen() {
  const t = estado.cuenta.totales;
  const filas = [];

  // Con cortesías se enseña todo lo anotado, para que la resta de abajo dé.
  filas.push(['Consumo', formatear(t.cortesias ? t.bruto : t.consumo)]);
  if (t.cortesias) filas.push(['Cortesías (no se cobran)', `− ${formatear(t.cortesias)}`]);
  if (t.descuento) filas.push(['Descuento', `− ${formatear(t.descuento)}`]);
  if (t.propina)   filas.push(['Propina', `+ ${formatear(t.propina)}`]);
  if (t.pagado)    filas.push(['Ya pagado', `− ${formatear(t.pagado)}`]);

  $('cobro-resumen').innerHTML =
    filas.map(([et, v]) =>
      `<div class="fila-total sutil"><span>${et}</span><span class="dinero">${v}</span></div>`).join('') +
    `<div class="fila-total fila-gran">
       <span>${t.pagado ? 'Falta' : 'Total'}</span>
       <span class="dinero">${formatear(t.restante)}</span>
     </div>`;
}

const EXPLICA_MODO = {
  todo:      'Se cobra todo lo que falta de esta cuenta.',
  parte:     'Se cobra sólo la cantidad que escribiste; la cuenta sigue abierta con el resto.',
  renglones: 'Marca arriba los productos que se pagan ahora. Los demás quedan pendientes y la mesa sigue abierta. El descuento y la propina se reparten en proporción.',
};

function pintarModos() {
  const opciones = [
    ['todo', 'Todo'],
    ['parte', 'Una cantidad'],
    ['renglones', 'Sólo unos productos'],
  ];
  $('cobro-modos').innerHTML = opciones.map(([clave, texto]) =>
    `<button class="op ${modo === clave ? 'activo' : ''}" data-modo="${clave}">${texto}</button>`
  ).join('') + '<button class="op" data-modo="dividir">Dividir entre…</button>';

  $('explica-modo-cobro').textContent = EXPLICA_MODO[modo] ?? '';
}

function pintarMetodos() {
  // Sin transferencia: en ONCE no se usa y era un botón más que estorbaba.
  // El servidor la sigue aceptando, así que si algún día se ocupa se vuelve
  // a poner aquí y ya está.
  const opciones = [
    ['efectivo', '💵 Efectivo'],
    ['tarjeta', '💳 Tarjeta'],
  ];
  $('cobro-metodos').innerHTML = opciones.map(([clave, texto]) =>
    `<button class="op ${metodo === clave ? 'activo' : ''}" data-metodo="${clave}">${texto}</button>`
  ).join('');
}

/** El teclado y el cambio sólo tienen sentido si paga en efectivo. */
function pintarEfectivo() {
  const esEfectivo = metodo === 'efectivo';
  $('cobro-efectivo').hidden = !esEfectivo;
  if (!esEfectivo) return;

  const monto = aCobrar();
  const dieron = aCentavosDelTeclado(recibido);

  $('cobro-recibido').textContent = recibido ? formatear(dieron) : '—';

  if (dieron === 0) {
    $('cobro-cambio').innerHTML =
      '<span class="cambio-nota">Si te dan una cantidad, tecléala y te digo el cambio.</span>';
  } else if (dieron < monto) {
    $('cobro-cambio').innerHTML =
      `<span class="cambio-falta">Faltan ${formatear(monto - dieron)}</span>`;
  } else {
    $('cobro-cambio').innerHTML =
      `<span class="cambio-et">Cambio</span>
       <span class="cambio-valor dinero">${formatear(dieron - monto)}</span>`;
  }
}

function pintarPagos() {
  const pagos = estado.cuenta.pagos;
  $('cobro-pagos').hidden = pagos.length === 0;
  if (pagos.length === 0) return;

  // Un abono de otro día (la cuenta se apartó y se revivió) lleva su fecha:
  // ese dinero está en el cajón de aquel día, no en el de hoy.
  const hoy = new Date().toLocaleDateString('sv-SE');
  $('lista-pagos').innerHTML = pagos.map((p) => `
    <div class="pago">
      <span>${nombreMetodo(p.metodo)}${p.momento && p.momento.slice(0, 10) !== hoy
        ? ` <span class="pago-quien">· ${esc(p.momento.slice(8, 10))}/${esc(p.momento.slice(5, 7))}</span>` : ''}</span>
      <span class="dinero">${formatear(p.monto)}</span>
      <span class="pago-quien">${esc(p.cobradoPor ?? '')}</span>
    </div>`).join('');
  $('boton-apartar-cobro').hidden = !puede('cuenta.apartar') || estado.cuenta.totales.restante <= 0;
}

const nombreMetodo = (m) => ({
  efectivo: '💵 Efectivo', tarjeta: '💳 Tarjeta', transferencia: '📱 Transferencia',
}[m] ?? m);

/* ── El teclado de cantidades ──────────────────────────────────────────── */

/**
 * Lo tecleado se lee como centavos, igual que en las cajas registradoras:
 * teclear 1 0 0 0 son $10.00. Así nadie tiene que buscar el punto decimal
 * con prisa.
 */
function aCentavosDelTeclado(texto) {
  const soloNumeros = String(texto).replace(/\D/g, '');
  return soloNumeros ? Number(soloNumeros) : 0;
}

function alTocarTecla(e) {
  const b = e.target.closest('[data-tecla]');
  if (b) meterTecla(b.dataset.tecla);
}

function meterTecla(t) {
  if (t === 'borrar') recibido = recibido.slice(0, -1);
  else if (t === 'limpiar') recibido = '';
  else if (t === 'exacto') recibido = String(aCobrar());       // pagó justo
  else if (t.startsWith('billete')) {
    // Los billetes se SUMAN: si pagan $593.90 con uno de $500 y uno de $100,
    // la caja toca $500 y $100 y ve $600. Antes el segundo reemplazaba al
    // primero ($100, «Faltan $493.90») y había que borrar y teclear todo.
    // Si lo último fue teclear a mano, el billete empieza de cero.
    const previo = ultimaFueBillete ? aCentavosDelTeclado(recibido) : 0;
    recibido = String(previo + Number(t.split(':')[1]));
  }
  else if (recibido.length < 8) recibido += t;

  ultimaFueBillete = t.startsWith('billete');
  pintarCobro();
}

/* ── Tocar cosas ───────────────────────────────────────────────────────── */

async function alTocarModo(e) {
  const b = e.target.closest('[data-modo]');
  if (!b) return;

  if (b.dataset.modo === 'dividir') return preguntarDivision();

  modo = b.dataset.modo;
  parteDeDivision = false;
  seleccion = new Set();
  recibido = '';

  if (modo === 'parte') {
    const monto = await preguntarCantidad();
    if (monto === null) { modo = 'todo'; }
    else montoParte = monto;
  }

  pintarCobro();
}

function alTocarMetodo(e) {
  const b = e.target.closest('[data-metodo]');
  if (!b) return;
  metodo = b.dataset.metodo;
  recibido = '';
  pintarCobro();
}

async function alTocarRenglon(e) {
  const regalo = e.target.closest('[data-regalo]');
  if (regalo) return alternarCortesia(Number(regalo.dataset.regalo));

  if (modo !== 'renglones') return;

  const b = e.target.closest('[data-linea]');
  if (!b) return;

  const id = Number(b.dataset.linea);
  const linea = estado.cuenta.items.find((l) => l.id === id);
  if (!linea || linea.pagado || linea.cortesia) return;

  if (seleccion.has(id)) seleccion.delete(id);
  else seleccion.add(id);

  pintarCobro();
}

/**
 * Si con la cortesía, el descuento o la propina lo ya pagado cubrió todo, el
 * servidor cerró la cuenta con su ticket: aquí ya no queda nada que cobrar.
 */
function seCerroSola(r) {
  if (!r.ticket) return false;
  avisar(`${r.cuenta.nombre} quedó pagada · ticket ${r.ticket.folio}`);
  alCerrarCuenta?.();
  return true;
}

/* ── Cortesía ──────────────────────────────────────────────────────────── */

async function alternarCortesia(lineaId) {
  const c = estado.cuenta;
  const linea = c.items.find((l) => l.id === lineaId);
  if (!linea) return;

  let motivo = null;

  if (!linea.cortesia) {
    motivo = await pedirTexto(
      `Regalar ${linea.nombre}`,
      `Se dejarán de cobrar ${formatear(linea.precio * linea.cant)}. ¿Por qué se regala?`,
      { sugerencias: MOTIVOS_CORTESIA },
    );
    if (!motivo) return;
  } else {
    const seguro = await confirmar(
      'Quitar la cortesía',
      `«${esc(linea.nombre)}» volvería a cobrarse. ¿Seguro?`,
      'Quitar cortesía',
    );
    if (!seguro) return;
  }

  try {
    const r = await api.cortesia(c.id, lineaId, !linea.cortesia, motivo, c.version);
    estado.cuenta = r.cuenta;
    if (seCerroSola(r)) return;
    pintarCobro();
    avisar(linea.cortesia ? 'Cortesía quitada' : 'Renglón regalado');
  } catch (err) {
    if (err.cuenta) { estado.cuenta = err.cuenta; pintarCobro(); }
    avisar(err.message, true);
  }
}

/* ── Descuento y propina ───────────────────────────────────────────────── */

function preguntarDescuento() {
  return preguntarPorcentajeOMonto({
    titulo: 'Descuento',
    explica: 'Se aplica sobre el consumo, antes de la propina.',
    porcentajes: [10, 15, 20, 50],
    async alElegir(tipo, valor) {
      const motivo = valor > 0
        ? await pedirTexto('Descuento', '¿Por qué se hace el descuento?', {
            sugerencias: ['Cliente frecuente', 'Promoción', 'Se tardó el servicio', 'Cortesía de la casa'],
          })
        : null;
      if (valor > 0 && !motivo) return;

      try {
        const c = estado.cuenta;
        const r = await api.descuento(c.id, tipo, valor, motivo, c.version);
        estado.cuenta = r.cuenta;
        if (seCerroSola(r)) return;
        pintarCobro();
        avisar(valor > 0 ? 'Descuento aplicado' : 'Descuento quitado');
      } catch (err) {
        if (err.cuenta) { estado.cuenta = err.cuenta; pintarCobro(); }
        avisar(err.message, true);
      }
    },
  });
}

function preguntarPropina() {
  return preguntarPorcentajeOMonto({
    titulo: 'Propina',
    explica: 'Se calcula sobre el subtotal, o sea después del descuento.',
    porcentajes: [10, 15, 20],
    async alElegir(tipo, valor) {
      try {
        const c = estado.cuenta;
        const r = await api.propina(c.id, tipo, valor, c.version);
        estado.cuenta = r.cuenta;
        if (seCerroSola(r)) return;
        pintarCobro();
        avisar(valor > 0 ? 'Propina agregada' : 'Propina quitada');
      } catch (err) {
        if (err.cuenta) { estado.cuenta = err.cuenta; pintarCobro(); }
        avisar(err.message, true);
      }
    },
  });
}

function preguntarPorcentajeOMonto({ titulo, explica, porcentajes, alElegir }) {
  return ventana({
    titulo,
    cuerpo: `
      <p class="texto-ventana">${esc(explica)}</p>
      <div class="grupo-titulo" style="margin-top:14px">Por porcentaje</div>
      <div class="grupo-botones" id="pct">
        ${porcentajes.map((p) => `<button type="button" class="op" data-pct="${p}">${p}%</button>`).join('')}
      </div>
      <div class="grupo-titulo" style="margin-top:16px">Por cantidad</div>
      <label class="etiqueta-campo" for="campo-monto">En pesos</label>
      <input class="campo" id="campo-monto" type="text" inputmode="numeric" autocomplete="off"
             placeholder="Por ejemplo: 50">
      <div class="grupo-botones" style="margin-top:14px">
        <button type="button" class="op" id="quitar-esto">Quitar</button>
      </div>`,
    botones: [
      { texto: 'Cerrar', valor: null },
      {
        texto: 'Aplicar cantidad',
        clase: 'btn-ambar',
        valor: (fondo) => {
          // aCentavos y no «quitar todo lo que no sea número»: así «50.50»
          // eran 5050 PESOS, y un descuento de $50.50 regalaba la cuenta entera
          // (o una propina de $20.50 le sumaba $2,050 al cliente).
          const centavos = aCentavos(fondo.querySelector('#campo-monto').value);
          if (!centavos) return undefined;
          alElegir('monto', centavos);
          return true;
        },
      },
    ],
    alAbrir(fondo, terminar) {
      fondo.querySelector('#pct').addEventListener('click', (e) => {
        const b = e.target.closest('[data-pct]');
        if (!b) return;
        alElegir('porcentaje', Number(b.dataset.pct));
        terminar(true);
      });
      fondo.querySelector('#quitar-esto').addEventListener('click', () => {
        alElegir('porcentaje', 0);
        terminar(true);
      });
    },
  });
}

/* ── Dividir entre N ───────────────────────────────────────────────────── */

async function preguntarDivision() {
  const c = estado.cuenta;
  const enCurso = division && division.cuentaId === c.id
    && division.cobradas > 0 && division.cobradas < division.personas
    && c.totales.restante > 0;
  if (enCurso) {
    const r = await elegirParte(division.personas, division.cobradas);
    if (r !== 'otra') return;
  }

  const personas = await ventana({
    titulo: 'Dividir la cuenta',
    cuerpo: `
      <p class="texto-ventana">¿Entre cuántas personas se divide lo que falta?</p>
      <div class="grupo-botones" id="personas">
        ${[2, 3, 4, 5, 6, 8, 10].map((n) =>
          `<button type="button" class="op" data-n="${n}">${n}</button>`).join('')}
      </div>`,
    botones: [{ texto: 'Cancelar', valor: null }],
    alAbrir(fondo, terminar) {
      fondo.querySelector('#personas').addEventListener('click', (e) => {
        const b = e.target.closest('[data-n]');
        if (b) terminar(Number(b.dataset.n));
      });
    },
  });

  if (!personas) return;
  division = { cuentaId: c.id, personas, cobradas: 0 };
  await elegirParte(personas, 0);
}

/**
 * Enseña las partes que faltan de una división y deja lista la que se toque.
 * Lo que falta se reparte entre los que faltan: con 3 personas y una ya
 * pagada, lo que queda entre 2 da las mismas partes que al principio.
 * Devuelve 'otra' si la caja quiere dividir de otra forma.
 */
async function elegirParte(personas, cobradas) {
  try {
    // El reparto lo hace el servidor: los centavos sobrantes se reparten
    // siempre igual y la suma da exacto.
    const faltan = personas - cobradas;
    // A la última persona le toca justo lo que falta: no hay nada que
    // repartir (y el servidor sólo divide entre 2 o más).
    const r = faltan > 1
      ? await api.dividir(estado.cuenta.id, faltan)
      : { partes: [estado.cuenta.totales.restante] };

    const elegida = await ventana({
      titulo: cobradas ? `Entre ${personas} · ya pagaron ${cobradas}` : `Entre ${personas}`,
      cuerpo: `
        <p class="texto-ventana">
          ${cobradas
            ? `Lo que falta, entre ${faltan === 1 ? 'la última persona' : `las ${faltan} que faltan`}.`
            : 'A cada quien le toca esto. Toca la parte que vas a cobrar ahora; las demás se cobran una por una.'}
        </p>
        <div class="grupo-botones" id="partes">
          ${r.partes.map((p, i) =>
            `<button type="button" class="op" data-parte="${p}">
               ${cobradas + i + 1}ª · ${formatear(p)}
             </button>`).join('')}
        </div>`,
      botones: [
        ...(cobradas ? [{ texto: 'Dividir distinto', valor: 'otra' }] : []),
        { texto: 'Cancelar', valor: null },
      ],
      alAbrir(fondo, terminar) {
        fondo.querySelector('#partes').addEventListener('click', (e) => {
          const b = e.target.closest('[data-parte]');
          if (b) terminar(Number(b.dataset.parte));
        });
      },
    });

    if (elegida === 'otra') return 'otra';
    if (!elegida) return null;

    modo = 'parte';
    montoParte = elegida;
    parteDeDivision = true;
    recibido = '';
    pintarCobro();
    return elegida;
  } catch (e) {
    avisar(e.message, true);
    return null;
  }
}

async function preguntarCantidad() {
  const texto = await pedirTexto('¿Cuánto se cobra?', 'La cantidad en pesos');
  if (!texto) return null;
  // Con «150.50» salían $15,050: el servidor lo ajustaba a todo lo que faltaba
  // y la mesa entera quedaba cobrada con UNA forma de pago, aunque el resto
  // fuera a pagarse en efectivo. El corte ya no cuadraba por método.
  const centavos = aCentavos(texto);
  return centavos ? centavos : null;
}

/* ── Cobrar ────────────────────────────────────────────────────────────── */

async function cobrar() {
  if (todoCortesia) return cerrarPorCortesia();

  const c = estado.cuenta;
  const cuerpo = { metodo, version: c.version };

  if (modo === 'renglones') {
    if (seleccion.size === 0) return avisar('Marca arriba qué productos se cobran.', true);
    cuerpo.lineas = [...seleccion];
  } else if (modo === 'parte') {
    cuerpo.monto = montoParte;
  }

  if (metodo === 'efectivo' && recibido) {
    cuerpo.recibido = aCentavosDelTeclado(recibido);
  }

  if (metodo === 'tarjeta') {
    // Antes el campo «opcional» no dejaba seguir vacío, y «Cancelar» cobraba
    // de todas formas: quien tocaba Cancelar para arrepentirse de la tarjeta
    // dejaba la cuenta cobrada con tarjeta. Ahora vacío se acepta y Cancelar
    // no cobra nada.
    const ref = await pedirTexto('Tarjeta', 'Últimos 4 números (opcional, para aclaraciones)', { opcional: true });
    if (ref === null) return;
    if (ref) cuerpo.referencia = ref;
  }

  try {
    const r = await api.cobrar(c.id, cuerpo);
    estado.cuenta = r.cuenta;

    if (r.aviso) avisar(r.aviso);

    // Una sola ventana con lo que hace falta saber. Van juntas a propósito:
    // el cambio es lo primero que se busca con la vista, y si fueran dos
    // ventanas habría que tocar dos veces con el cliente esperando.
    if (r.pago.cambio > 0 || r.ticket) {
      const partes = [];

      if (r.pago.cambio > 0) {
        partes.push(`
          <div class="cambio-et" style="text-align:center">Cambio para el cliente</div>
          <div class="cambio-grande dinero">${formatear(r.pago.cambio)}</div>`);
      }

      if (r.ticket) {
        // Se dice qué pasó con el papel de verdad: si la impresora está
        // apagada en los ajustes, o si el ticket quedó en la cola esperando,
        // quien cobró tiene que enterarse ahí mismo.
        //
        // Y si el comprobante está en «sólo si lo piden», este renglón es el
        // que le dice a la caja qué botón tocar cuando el cliente lo pida.
        const papel = r.impresion?.impreso
          ? `Ticket ${r.ticket.folio} · va en camino a la impresora.`
          : `Ticket ${r.ticket.folio} guardado. ${esc(r.impresion?.motivo ?? 'No se imprimió.')} ` +
            'Si el cliente lo pide, toca «Comprobante».';

        partes.push(`
          <p class="texto-ventana" style="text-align:center">
            <b>${esc(r.cuenta.nombre)}</b> quedó pagada ·
            total <b>${formatear(r.ticket.totales.total)}</b><br>
            <span id="estado-comprobante"
                  style="color:var(--tinta-suave);font-size:.88rem">${papel}</span>
          </p>`);
      }

      await ventana({
        titulo: r.ticket ? `Cuenta cerrada · ticket ${r.ticket.folio}` : 'Cobrado',
        cuerpo: partes.join(''),
        // El botón del comprobante NO cierra la ventana: si el papel sale
        // mordido —o la impresora estaba dormida— se toca otra vez sin tener
        // que ir a buscar el ticket a ninguna parte.
        botones: [
          ...(r.ticket ? [{
            texto: '🧾 Comprobante',
            valor: (fondo) => { pedirComprobante(r.ticket.folio, fondo); return undefined; },
          }] : []),
          { texto: 'Listo', valor: true, clase: 'btn-ambar' },
        ],
      });
    }

    if (r.ticket) {
      division = null;
      parteDeDivision = false;
      alCerrarCuenta?.();
      return;
    }

    // Una parte de la división quedó pagada: la próxima vez que toquen
    // «Dividir» sale directo la parte de la siguiente persona.
    if (parteDeDivision && division?.cuentaId === r.cuenta.id) division.cobradas += 1;
    parteDeDivision = false;

    // Pago parcial: se sigue cobrando lo que falta.
    modo = 'todo';
    seleccion = new Set();
    recibido = '';
    pintarCobro();
    avisar(`Cobrado ${formatear(r.pago.monto)}. Faltan ${formatear(r.cuenta.totales.restante)}.`);
  } catch (err) {
    if (err.cuenta) { estado.cuenta = err.cuenta; pintarCobro(); }
    avisar(err.message, true);
  }
}

/* ── Deshacer ──────────────────────────────────────────────────────────── */

async function anularPago() {
  const motivo = await pedirTexto(
    'Deshacer el último pago',
    '¿Por qué se deshace?',
    { sugerencias: ['Se tecleó de más', 'Era otra mesa', 'El pago no pasó', 'Cambió de forma de pago'] },
  );
  if (!motivo) return;

  try {
    const c = estado.cuenta;
    const r = await api.anularPago(c.id, motivo, c.version);
    estado.cuenta = r.cuenta;
    // Con un pago deshecho ya no se sabe quién de la división falta:
    // la próxima vez «Dividir» vuelve a preguntar entre cuántos.
    division = null;
    pintarCobro();
    // Si en su mesa ya hay otra gente, regresa con otro nombre: hay que decir cuál.
    avisar(r.cuenta.nombre !== c.nombre
      ? `Pago deshecho. Ya hay otra «${c.nombre}» abierta: ésta quedó como «${r.cuenta.nombre}».`
      : 'Pago deshecho. Queda registrado.');
  } catch (err) {
    if (err.cuenta) { estado.cuenta = err.cuenta; pintarCobro(); }
    avisar(err.message, true);
  }
}
