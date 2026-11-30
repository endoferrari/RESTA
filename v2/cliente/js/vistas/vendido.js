/**
 * CLIENTE · 📊 LO VENDIDO HOY
 * ─────────────────────────────────────────────────────────────────────────────
 * Todo lo que salió en la noche, por familia y producto, con sus variantes
 * debajo («Cerveza 12 · Heineken 5 · Sol 7»), separando lo cobrado, lo que
 * sigue en mesas abiertas y lo de cortesía. Lo cancelado no cuenta.
 *
 * Lo pidió Rosendo para hacer el pedido del proveedor y para contestar
 * «¿cuántas alitas salieron?» sin ponerse a sumar tickets.
 *
 * «Hoy» lo decide la laptop: es la noche del bar (el turno de caja), no el día
 * del calendario. Esta pantalla no suma nada: pide la lista ya armada y la
 * pinta. El buscador sólo esconde renglones, no cuenta.
 */

import { api } from '../api.js';
import { $, esc, avisar } from '../ui.js';

let alVolver = null;
let desde = 'mesas';      // a dónde regresa «←»: al corte, si de ahí se vino
let noche = {};           // { turno } · { fecha } · {} = la noche de ahora
let datos = null;
let buscado = '';

const sinAcentos = (s) =>
  String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function iniciarVendido(cuandoVuelva) {
  alVolver = cuandoVuelva;

  $('volver-de-vendido').addEventListener('click', () => alVolver?.(desde));
  $('boton-imprimir-vendido').addEventListener('click', imprimir);

  $('vendido-turnos').addEventListener('click', (e) => {
    const b = e.target.closest('[data-noche]');
    if (!b) return;
    noche = b.dataset.noche === 'ahora' ? {} : { turno: Number(b.dataset.noche) };
    cargarVendido();
  });

  $('boton-vendido-dia').addEventListener('click', () => {
    const fecha = $('vendido-fecha').value;
    if (!fecha) { avisar('Escoge un día', true); return; }
    noche = { fecha };
    cargarVendido();
  });

  // Se filtra al teclear: con 137 productos, «¿cuántas alitas?» no puede
  // costar recorrer seis familias con el dedo.
  $('buscar-vendido').addEventListener('input', (e) => {
    buscado = e.target.value;
    pintarFamilias();
  });
}

/**
 * Entra a la pantalla con la noche que se quiere ver: sin nada, la de ahora;
 * desde el corte, la de ese turno o de ese día.
 */
export async function abrirVendido({ turno = null, fecha = null, vieneDe = 'mesas' } = {}) {
  noche = turno ? { turno } : fecha ? { fecha } : {};
  desde = vieneDe;
  buscado = '';
  $('buscar-vendido').value = '';
  $('volver-de-vendido').textContent = desde === 'corte' ? '← Corte' : '← Mesas';
  await cargarVendido();
}

export async function cargarVendido() {
  try {
    const r = await api.loVendido(noche);
    datos = r.vendido;
    pintarVendido();
  } catch (e) {
    if (e.codigo !== 401 && e.codigo !== 403) avisar(e.message, true);
  }
}

/**
 * Otra tablet cobró, anotó o abrió la caja: la lista se pone al día sola.
 * Se espera un momento porque un cobro manda varios avisos seguidos, y con
 * uno solo basta.
 */
let pendiente = null;
export function refrescarVendido() {
  clearTimeout(pendiente);
  pendiente = setTimeout(cargarVendido, 600);
}

/* ── Pintar ────────────────────────────────────────────────────────────── */

export function pintarVendido() {
  if (!datos) return;
  const p = datos.periodo;

  $('sub-vendido').textContent = p.titulo;

  // ── ¿De qué noche? ──
  const turnos = datos.turnosRecientes.slice(0, 8);
  $('vendido-turnos').innerHTML = [
    `<button class="op op-chico ${!noche.turno && !noche.fecha ? 'activo' : ''}" data-noche="ahora">Ahora</button>`,
    ...turnos.map((t) =>
      `<button class="op op-chico ${noche.turno === t.id ? 'activo' : ''}" data-noche="${t.id}">${esc(t.etiqueta)}</button>`),
  ].join('');
  if (!$('vendido-fecha').value || !noche.fecha) $('vendido-fecha').value = p.fecha;

  // ── Lo que hay que saber antes de leer la lista ──
  const avisos = [];
  if (p.motivo === 'ultimo' || p.motivo === 'sin-turnos') avisos.push(esc(p.nota));
  if (datos.mesasSinTurno) {
    avisos.push(`Hay <b>${datos.mesasSinTurno} mesa(s) abierta(s)</b> sin caja abierta: lo anotado ahí
      todavía no es de ningún turno. Sale aquí en cuanto se abra la caja.`);
  }
  $('vendido-aviso').hidden = avisos.length === 0;
  $('vendido-aviso').innerHTML = avisos.join('<br>');

  // ── Los tres montones ──
  const t = datos.totales;
  const conMesas = p.conMesasAbiertas || t.abierto > 0;
  const fila = (etiqueta, valor, nota = '') =>
    `<div class="fila-total sutil"><span>${etiqueta}${nota ? ` <span class="sutil">· ${nota}</span>` : ''}</span>
       <span class="dinero"><b>${valor}</b></span></div>`;

  $('vendido-resumen').innerHTML = `
    <div class="titulo-bloque">${esc(p.titulo)}</div>
    ${p.motivo !== 'ultimo' && p.motivo !== 'sin-turnos' ? `<p class="sutil">${esc(p.nota)}</p>` : ''}
    ${fila('✅ Cobrado', t.cobrado, `en ${datos.cuentas.cobradas} cuenta(s)`)}
    ${conMesas ? fila('🍽️ En mesas abiertas', t.abierto,
      `anotado, falta cobrar · ${datos.cuentas.abiertas} mesa(s)`) : ''}
    ${fila('🎁 De cortesía', t.cortesia)}
    <div class="fila-total fila-gran"><span>Salió en total</span>
      <span class="dinero">${t.total}</span></div>
    <p class="sutil">
      ${datos.productos} producto(s) distinto(s). Lo cancelado no cuenta.
    </p>`;

  pintarFamilias();
}

/** Un número de la tabla: el cero se ve como raya, para que salte lo que sí hay. */
const n = (x) => (x ? String(x) : '<span class="sutil">—</span>');

function pintarFamilias() {
  const caja = $('vendido-familias');
  if (!datos) return;

  if (!datos.familias.length) {
    caja.innerHTML = `
      <div class="vacio">
        <div class="vacio-icono">📊</div>
        <div class="vacio-titulo">Todavía no sale nada</div>
        <div class="vacio-nota">En cuanto se anote o se cobre algo, aparece aquí.</div>
      </div>`;
    return;
  }

  const q = sinAcentos(buscado.trim());
  const coincide = (p) => !q || sinAcentos(p.nombre).includes(q)
    || p.variantes.some((v) => sinAcentos(v.etiqueta).includes(q));
  const conMesas = datos.periodo.conMesasAbiertas || datos.totales.abierto > 0;

  const familias = datos.familias
    .map((f) => ({ ...f, productos: f.productos.filter(coincide) }))
    .filter((f) => f.productos.length);

  if (!familias.length) {
    caja.innerHTML = `<div class="vacio"><div class="vacio-icono">🔍</div>
      <div class="vacio-titulo">Nada con ese nombre</div>
      <div class="vacio-nota">Esa noche no salió nada que se llame así.</div></div>`;
    return;
  }

  // Las columnas de números con el mismo ancho en todas las familias: así
  // «Cobrado» de Bebidas queda justo encima del de Comida y se lee de corrido.
  const derecha = 'style="text-align:right"';
  const columna = 'style="text-align:right;width:13%"';
  caja.innerHTML = familias.map((f) => `
    <div class="tarjeta bloque-corte">
      <div class="titulo-bloque">${esc(f.emoji)} ${esc(f.nombre)} · ${f.total}</div>
      <div class="tabla-desliza">
        <table class="tabla-torneo cuentas">
          <thead><tr>
            <th>Producto</th>
            <th ${columna}>Cobrado</th>
            ${conMesas ? `<th ${columna}>En mesas</th>` : ''}
            <th ${columna}>Cortesía</th>
            <th ${columna}>Total</th>
          </tr></thead>
          <tbody>
            ${f.productos.map((p) => `
              <tr>
                <td>
                  <b>${esc(p.icono)} ${esc(p.nombre)}</b>
                  ${p.variantes.length ? `<div class="linea-detalle">${p.variantes
                    .map((v) => `${esc(v.etiqueta)} <b>${v.total}</b>`).join(' · ')}</div>` : ''}
                </td>
                <td class="dinero" ${derecha}>${n(p.cobrado)}</td>
                ${conMesas ? `<td class="dinero" ${derecha}>${n(p.abierto)}</td>` : ''}
                <td class="dinero" ${derecha}>${n(p.cortesia)}</td>
                <td class="dinero"><b>${p.total}</b></td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>`).join('');
}

/* ── Imprimir ──────────────────────────────────────────────────────────── */

async function imprimir() {
  try {
    const r = await api.imprimirVendido(noche);
    if (r.impresion?.impreso) avisar('La lista va en camino a la impresora');
    else if (r.impresion) avisar(r.impresion.motivo ?? 'La impresora está apagada', true);
  } catch (e) {
    avisar(e.message, true);
  }
}
