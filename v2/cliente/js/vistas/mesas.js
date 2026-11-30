/**
 * CLIENTE · PANTALLA DE MESAS
 * ─────────────────────────────────────────────────────────────────────────────
 * La primera pantalla de la noche: qué mesas están abiertas, cuánto lleva
 * cada una, y el campo para abrir una nueva.
 *
 * Escribir «4» abre «Mesa 4». Escribir «Sr. López» abre una cuenta a ese
 * nombre. Si esa mesa ya estaba abierta, no se crea otra: te lleva a la que
 * ya existe. Dos «Mesa 4» a la vez es como se pierde una comanda.
 */

import { api } from '../api.js';
import { estado, puede } from '../estado.js';
import { $, esc, avisar } from '../ui.js';
import { formatear } from '/nucleo/dinero.js';
import { esNombreDeMesa } from '/nucleo/clientes.js';
import { cargarMarcas, marcasDeMesa, esMesaDeCancha } from './canchas.js';
import { iniciarPorCobrar, cargarPorCobrar } from './por-cobrar.js';

let alAbrirCuenta = null;

export function iniciarMesas(cuandoAbra) {
  alAbrirCuenta = cuandoAbra;
  $('form-nueva-mesa').addEventListener('submit', abrirMesa);
  $('lista-mesas').addEventListener('click', alTocarMesa);
  iniciarSugerencias();
  // La lista «📌 Por cobrar» vive abajo de las mesas; al revivir una cuenta
  // se abre igual que si se hubiera tocado su mesa.
  iniciarPorCobrar(cuandoAbra);
}

/* ── Escoger al cliente ya registrado ──────────────────────────────────────
   Rosendo lo pidió el 29-nov-2026: al escribir el nombre, una lista que se
   va filtrando con cada letra (o con el teléfono) para escoger al cliente
   que ya existe. Así su cuenta queda ligada a su ficha (cuánto viene, qué
   pide). Si no está, se escribe su nombre «y algo más» —apellido o apodo:
   «Carlos (el alto)»— y queda dado de alta solo. Un número solo («4») sigue
   siendo una mesa y no busca nada. */
const S = { clientes: [], marcado: -1, escogido: null, espera: null, pide: 0 };

function iniciarSugerencias() {
  const campo = $('nueva-mesa');
  const caja = document.createElement('div');
  caja.id = 'sugerencias-mesa';
  caja.className = 'sugerencias-mesa';
  caja.hidden = true;
  campo.parentElement.style.position = 'relative';
  campo.after(caja);

  campo.addEventListener('input', () => {
    S.escogido = null;
    clearTimeout(S.espera);
    S.espera = setTimeout(buscar, 150);
  });
  campo.addEventListener('keydown', (e) => {
    if (caja.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = S.clientes.length;
      if (!n) return;
      S.marcado = (S.marcado + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      pintarSugerencias();
    } else if (e.key === 'Enter' && S.marcado >= 0) {
      e.preventDefault();
      escoger(S.clientes[S.marcado]);
    } else if (e.key === 'Escape') {
      cerrarSugerencias();
    }
  });
  // pointerdown y no click: el click llega después de que el campo pierde el foco.
  caja.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-cliente]');
    if (!b) return;
    e.preventDefault();
    escoger(S.clientes[Number(b.dataset.cliente)]);
  });
  campo.addEventListener('blur', () => setTimeout(cerrarSugerencias, 150));
}

async function buscar() {
  const q = $('nueva-mesa').value.trim();
  // De 1 a 3 cifras es una mesa; desde 4 cifras ya se busca por teléfono.
  if (!q || /^(mesa\s*)?\d{1,3}$/i.test(q) || (esNombreDeMesa(q) && !/^\d+$/.test(q)) || !puede('clientes.buscar')) { S.clientes = []; return cerrarSugerencias(); }
  const turno = ++S.pide;
  try {
    const { clientes } = await api.obtener(`/api/clientes/buscar?q=${encodeURIComponent(q)}`);
    if (turno !== S.pide) return;              // ya se escribió otra letra
    S.clientes = clientes;
    S.marcado = -1;
    pintarSugerencias();
  } catch { cerrarSugerencias(); }
}

function pintarSugerencias() {
  const caja = $('sugerencias-mesa');
  const q = $('nueva-mesa').value.trim();
  const plano = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const exacto = S.clientes.some((c) => plano(c.nombre) === plano(q));
  const fecha = (f) => (f ? f.split('-').reverse().slice(0, 2).join('/') : '');
  caja.innerHTML = `${S.clientes.map((c, i) => `
      <button type="button" class="sugerencia ${i === S.marcado ? 'marcada' : ''}" data-cliente="${i}">
        <b>${esc(c.nombre)}</b>
        <small>${c.telefono ? `📱 ${esc(c.telefono)} · ` : ''}${c.visitas ? `${c.visitas} ${c.visitas === 1 ? 'visita' : 'visitas'}` : 'nuevo'}${c.ultima ? ` · última ${fecha(c.ultima)}` : ''}</small>
      </button>`).join('')}
    ${!exacto && !esNombreDeMesa(q) && !/^[\d\s+()-]+$/.test(q) ? `<div class="sugerencia-nueva">＋ «${esc(q)}» se guarda como cliente nuevo al abrir.${S.clientes.length ? ' Si es otra persona con el mismo nombre, agrégale apellido o apodo: «Carlos (el alto)».' : ''}</div>` : ''}`;
  caja.hidden = !S.clientes.length && (exacto || esNombreDeMesa(q) || !q);
}

function cerrarSugerencias() {
  const caja = $('sugerencias-mesa');
  if (caja) caja.hidden = true;
  S.marcado = -1;
}

function escoger(c) {
  if (!c) return;
  S.escogido = c;
  $('nueva-mesa').value = c.nombre;
  cerrarSugerencias();
  $('form-nueva-mesa').requestSubmit();
}

export async function cargarMesas() {
  try {
    // Las apartadas no vienen en `cuentas`: tienen su propia lista abajo.
    const [{ cuentas }] = await Promise.all([api.cuentas(), cargarMarcas(), cargarPorCobrar()]);
    estado.cuentas = cuentas;
    pintarMesas();
  } catch (e) {
    if (e.codigo !== 401) avisar(e.message, true);
  }
}

export function pintarMesas() {
  const lista = $('lista-mesas');

  if (estado.cuentas.length === 0) {
    lista.innerHTML = `
      <div class="vacio">
        <div class="vacio-icono">🍽️</div>
        <div class="vacio-titulo">No hay mesas abiertas</div>
        <div class="vacio-nota">Escribe el número de mesa arriba para empezar.</div>
      </div>`;
    return;
  }

  lista.innerHTML = estado.cuentas.map((c) => {
    const t = c.totales;
    const pendientes = c.items.reduce((n, i) => n + i.porComandar, 0);

    return `
      <button class="mesa${esMesaDeCancha(c.id) ? ' mesa-cancha' : ''}" data-cuenta="${c.id}">
        <div class="mesa-nombre">${esc(c.nombre)}</div>
        <div class="mesa-total dinero">${formatear(t.total)}</div>
        <div class="mesa-datos">
          ${t.articulos} ${t.articulos === 1 ? 'producto' : 'productos'}
          · abrió ${esc(c.abiertaPor ?? '—')}
        </div>
        <div class="mesa-marcas">
          ${pendientes > 0
            ? `<span class="marca marca-pendiente">🔔 ${pendientes} por mandar</span>` : ''}
          ${c.cuentaImpresa
            ? '<span class="marca marca-cuenta">🧾 pidió la cuenta</span>' : ''}
          ${t.tienePagoParcial
            // Con una parte pagada, el total grande ya no es lo que se debe:
            // sin esta marca la caja le pedía la cuenta entera a la mesa.
            ? `<span class="marca marca-cuenta">💵 ya pagaron parte · falta ${formatear(t.restante)}</span>` : ''}
          ${marcasDeMesa(c.id)}
        </div>
      </button>`;
  }).join('');
}

/* ── Acciones ──────────────────────────────────────────────────────────── */

async function abrirMesa(e) {
  e.preventDefault();

  const campo = $('nueva-mesa');
  const nombre = campo.value.trim();
  if (!nombre) {
    avisar('Escribe el número de mesa o el nombre del cliente.', true);
    campo.focus();
    return;
  }

  try {
    // Un número de 4 cifras o más es un teléfono que se está buscando, no una mesa:
    // antes abría «Mesa 3311112222».
    if (/^\d{4,}$/.test(nombre.replace(/[\s+()-]/g, '')) && !S.escogido) {
      if (S.clientes.length) return escoger(S.clientes[0]);
      avisar('No hay ningún cliente con ese teléfono. Escribe su nombre para abrirle la cuenta.', true);
      return;
    }
    // Si se escogió de la lista (y no se cambió el texto), la cuenta va ligada a ese cliente.
    const clienteId = S.escogido && S.escogido.nombre === nombre ? S.escogido.id : null;
    const r = await api.abrirCuenta(nombre, clienteId);
    campo.value = '';
    S.escogido = null;
    cerrarSugerencias();
    if (r.yaEstaba) avisar('Esa cuenta ya estaba abierta; aquí la tienes.');
    alAbrirCuenta?.(r.cuenta);
  } catch (err) {
    avisar(err.message, true);
  }
}

function alTocarMesa(e) {
  const boton = e.target.closest('[data-cuenta]');
  if (!boton) return;

  const cuenta = estado.cuentas.find((c) => c.id === Number(boton.dataset.cuenta));
  if (cuenta) alAbrirCuenta?.(cuenta);
}
