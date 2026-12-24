/**
 * CLIENTE · 📌 CUENTAS POR COBRAR
 * ─────────────────────────────────────────────────────────────────────────────
 * Lo que pidió Rosendo el 30-nov-2026: las cuentas que quedan sin pagar se
 * guardan «hasta que regresa el cliente o hasta finalizar la cuenta, ya sea
 * por el cobro o incobrable, y apartarla por si algún día regresa poder
 * revivirla y hacer el cobro».
 *
 * Tres piezas, las tres sólo para caja y administración:
 *
 *  · 📌 Apartar (desde la cuenta o el cobro): la cuenta sale de Mesas con lo
 *    que debe, y ya no estorba para cerrar la caja.
 *  · La lista «📌 Por cobrar», abajo de las mesas: quién debe, desde cuándo,
 *    cuánto falta y por qué. Las incobrables («se fueron sin pagar») también.
 *  · 🗑 Quitar de la lista: ya no debe estar. No borra nada; se puede ver y
 *    regresar desde Corte de caja («Quitadas de Por cobrar»).
 *  · ↩ Revivir: regresó a pagar. La cuenta vuelve a Mesas y se cobra como
 *    cualquier otra.
 *
 * Esta pantalla no calcula nada: «debe» y «abonaron» llegan del servidor.
 */

import { api } from '../api.js';
import { estado, puede } from '../estado.js';
import { $, esc, avisar, ventana, confirmar } from '../ui.js';
import { formatear } from '/nucleo/dinero.js';
import { esNombreDeMesa } from '/nucleo/clientes.js';

let alAbrirCuenta = null;
let lista = { cuentas: [], resumen: { apartadas: 0, incobrables: 0, debenApartadas: 0, debenIncobrables: 0 } };

// Cada tablet recuerda si dejó la lista abierta o guardada.
const LLAVE_ABIERTA = 'resta_por_cobrar_cerrada';
function estaGuardada() {
  try { return localStorage.getItem(LLAVE_ABIERTA) === '1'; } catch { return false; }
}

const MOTIVOS = ['Quedó a deber', 'Regresa mañana a pagar', 'Fue al cajero', 'Se fue sin pagar'];

export function iniciarPorCobrar(cuandoAbra) {
  alAbrirCuenta = cuandoAbra;
  $('por-cobrar').addEventListener('click', alTocar);
}

/* ── Cargar y pintar ───────────────────────────────────────────────────── */

export async function cargarPorCobrar() {
  if (!puede('cuenta.apartar')) {
    lista = { cuentas: [], resumen: lista.resumen };
    $('por-cobrar').hidden = true;
    return;
  }
  try {
    lista = await api.porCobrar();
  } catch (e) {
    if (e.codigo !== 401 && e.codigo !== 403) avisar(e.message, true);
    return;
  }
  pintarPorCobrar();
}

const diaYHora = (m) => (m ? `${m.slice(8, 10)}/${m.slice(5, 7)} ${m.slice(11, 16)}` : '');

export function pintarPorCobrar() {
  const caja = $('por-cobrar');
  const { cuentas, resumen } = lista;
  caja.hidden = !puede('cuenta.apartar') || cuentas.length === 0;
  if (caja.hidden) return;

  const guardada = estaGuardada();
  const partes = [];
  if (resumen.apartadas) {
    partes.push(`${resumen.apartadas} apartada${resumen.apartadas === 1 ? '' : 's'} · deben <b class="dinero">${formatear(resumen.debenApartadas)}</b>`);
  }
  if (resumen.incobrables) {
    partes.push(`${resumen.incobrables} incobrable${resumen.incobrables === 1 ? '' : 's'} · ${formatear(resumen.debenIncobrables)}`);
  }

  caja.innerHTML = `
    <button type="button" class="por-cobrar-cabeza" data-plegar aria-expanded="${!guardada}">
      <span class="por-cobrar-titulo">📌 Por cobrar</span>
      <span class="por-cobrar-resumen">${partes.join(' · ')}</span>
      <span aria-hidden="true">${guardada ? '▼' : '▲'}</span>
    </button>
    <div class="por-cobrar-lista" ${guardada ? 'hidden' : ''}>
      ${cuentas.map(renglon).join('')}
      ${resumen.incobrables > 1 && puede('cuenta.cancelar') ? `
        <div class="deuda-todas"><button type="button" class="btn btn-chico" data-quitar-todas>
          🗑 Quitar de la lista las ${resumen.incobrables} canceladas</button></div>` : ''}
    </div>`;
}

function renglon(c) {
  const apartada = c.tipo === 'apartada';
  const quien = [c.quien, c.telefono ? `📱 ${c.telefono}` : null].filter(Boolean).join(' · ');
  return `
    <div class="deuda ${apartada ? '' : 'deuda-incobrable'}">
      <div class="deuda-datos">
        <div class="deuda-nombre">
          <b>${esc(c.nombre)}</b>
          ${apartada
            ? '<span class="marca marca-pendiente">📌 apartada</span>'
            : '<span class="marca marca-incobrable">✖ incobrable</span>'}
        </div>
        ${quien ? `<div class="deuda-nota">${esc(quien)}</div>` : ''}
        <div class="deuda-nota">
          ${apartada ? 'desde' : 'se canceló'} ${esc(diaYHora(c.desde))}
          ${c.motivo ? ` · «${esc(c.motivo)}»` : ''}
          ${c.por ? ` · ${apartada ? 'apartó' : 'canceló'} ${esc(c.por)}` : ''}
        </div>
      </div>
      <div class="deuda-dinero">
        <div class="deuda-debe dinero">${formatear(c.debe)}</div>
        <div class="deuda-nota">${c.abonado
          ? `de ${formatear(c.total)} · ya abonaron ${formatear(c.abonado)}`
          : `${c.articulos} producto${c.articulos === 1 ? '' : 's'}`}</div>
      </div>
      <div class="deuda-botones">
        <button type="button" class="btn btn-chico" data-ver="${c.id}">Ver la cuenta</button>
        <button type="button" class="btn btn-chico btn-ambar" data-revivir="${c.id}">↩ Revivir</button>
        ${apartada && !c.abonado && puede('cuenta.cancelar')
          ? `<button type="button" class="btn btn-chico" data-perdida="${c.id}">✖ Ya no va a pagar</button>`
          : ''}
        ${!apartada && puede('cuenta.cancelar')
          ? `<button type="button" class="btn btn-chico" data-quitar="${c.id}">🗑 Quitar de la lista</button>`
          : ''}
      </div>
    </div>`;
}

/* ── Tocar ─────────────────────────────────────────────────────────────── */

function alTocar(e) {
  if (e.target.closest('[data-plegar]')) {
    try {
      if (estaGuardada()) localStorage.removeItem(LLAVE_ABIERTA);
      else localStorage.setItem(LLAVE_ABIERTA, '1');
    } catch { /* si no deja guardar, igual cambia ahora */ }
    pintarPorCobrar();
    return;
  }
  if (e.target.closest('[data-quitar-todas]')) {
    quitar(lista.cuentas.filter((x) => x.tipo === 'incobrable'));
    return;
  }
  const b = e.target.closest('[data-ver],[data-revivir],[data-perdida],[data-quitar]');
  if (!b) return;
  const c = lista.cuentas.find((x) => x.id === Number(b.dataset.ver ?? b.dataset.revivir ?? b.dataset.perdida ?? b.dataset.quitar));
  if (!c) return;
  if (b.dataset.ver) verCuenta(c);
  else if (b.dataset.revivir) revivir(c);
  else if (b.dataset.quitar) quitar([c]);
  else darPorPerdida(c);
}

/** Ya no debe estar en la lista. Va con las que se ven, nunca con «todas». */
async function quitar(cuentas) {
  if (!cuentas.length) return;
  const una = cuentas.length === 1;
  const total = cuentas.reduce((s, c) => s + c.debe, 0);
  const si = await confirmar(
    una ? `🗑 Quitar «${cuentas[0].nombre}» de la lista` : `🗑 Quitar ${cuentas.length} cuentas de la lista`,
    `${una ? '' : `${cuentas.map((c) => `«${esc(c.nombre)}»`).join(', ')}.<br><br>`}
     ${una ? 'Deja' : 'Dejan'} de salir en Por cobrar (<b>${formatear(total)}</b>). No se borra nada:
     ${una ? 'sigue' : 'siguen'} en el corte de su día y se ${una ? 'puede' : 'pueden'} regresar desde
     <b>Corte de caja → Quitadas de Por cobrar</b>.`,
    '🗑 Quitar',
  );
  if (!si) return;
  try {
    await api.quitarDePorCobrar(cuentas.map((c) => c.id));
    avisar(una ? `«${cuentas[0].nombre}» ya no sale en la lista.` : 'Listo: ya no salen en la lista.');
  } catch (e) {
    avisar(e.message, true);
  }
  cargarPorCobrar();
}

/** Desde Corte de caja: las que se quitaron, por si fue sin querer. */
export async function verQuitadas() {
  let quitadas;
  try {
    ({ cuentas: quitadas } = await api.quitadasDePorCobrar());
  } catch (e) {
    avisar(e.message, true);
    return;
  }
  const id = await ventana({
    titulo: '🗑 Quitadas de Por cobrar',
    cuerpo: quitadas.length ? quitadas.map((c) => `
      <div class="deuda">
        <div class="deuda-datos"><b>${esc(c.nombre)}</b> · <span class="dinero">${formatear(c.debe)}</span>
          <div class="deuda-nota">se canceló ${esc(diaYHora(c.desde))}${c.motivo ? ` · «${esc(c.motivo)}»` : ''}</div></div>
        <button type="button" class="btn btn-chico" data-regresar="${c.id}">↩ Regresar a la lista</button>
      </div>`).join('') : '<p class="sutil">No se ha quitado ninguna.</p>',
    botones: [{ texto: 'Cerrar', valor: null }],
    alAbrir(fondo, terminar) {
      fondo.querySelectorAll('[data-regresar]').forEach((b) =>
        b.addEventListener('click', () => terminar(Number(b.dataset.regresar))));
    },
  });
  if (!id) return;
  try {
    await api.quitarDePorCobrar([id], true);
    avisar('Regresó a 📌 Por cobrar, abajo de las mesas.');
  } catch (e) {
    avisar(e.message, true);
  }
  verQuitadas();
}

/** La cuenta como quedó: qué se tomaron, qué abonaron y cuánto falta. */
async function verCuenta(c) {
  let cuenta;
  try {
    ({ cuenta } = await api.cuenta(c.id));
  } catch (e) {
    avisar(e.message, true);
    return;
  }
  const t = cuenta.totales;
  const renglones = cuenta.items.map((l) => `
    <div class="fila-total sutil">
      <span>${l.cant} × ${esc(l.icono)} ${esc(l.nombre)}${l.cortesia ? ' · 🎁 cortesía' : ''}</span>
      <span class="dinero">${formatear(l.precio * l.cant)}</span>
    </div>`).join('');
  const pagos = cuenta.pagos.map((p) => `
    <div class="fila-total sutil">
      <span>${esc(diaYHora(p.momento))} · ${esc(p.metodo)}${p.cobradoPor ? ` · ${esc(p.cobradoPor)}` : ''}</span>
      <span class="dinero">${formatear(p.monto)}</span>
    </div>`).join('');

  const r = await ventana({
    titulo: `${c.tipo === 'apartada' ? '📌' : '✖'} ${c.nombre}`,
    cuerpo: `
      <p class="sutil">Se abrió el ${esc(diaYHora(cuenta.creada))}${c.quien ? ` · debe ${esc(c.quien)}` : ''}${c.telefono ? ` · 📱 ${esc(c.telefono)}` : ''}</p>
      ${renglones || '<p class="sutil">No tiene renglones.</p>'}
      ${t.cortesias ? `<div class="fila-total sutil"><span>Cortesías</span><span class="dinero">− ${formatear(t.cortesias)}</span></div>` : ''}
      ${t.descuento ? `<div class="fila-total sutil"><span>Descuento</span><span class="dinero">− ${formatear(t.descuento)}</span></div>` : ''}
      ${t.propina ? `<div class="fila-total sutil"><span>Propina</span><span class="dinero">${formatear(t.propina)}</span></div>` : ''}
      <div class="fila-total"><span><b>Total</b></span><span class="dinero"><b>${formatear(t.total)}</b></span></div>
      ${pagos ? `<div class="titulo-bloque">Ya abonaron</div>${pagos}` : ''}
      <div class="fila-total fila-gran"><span>Falta</span><span class="dinero">${formatear(c.debe)}</span></div>
      ${c.tipo === 'apartada' && c.abonado ? `<p class="sutil">Ya tiene abonos, así que no se puede dar por
        perdida (ese dinero ya está en el corte de su día). Si ya no va a pagar lo que falta, revívela y
        ponle un descuento por esa cantidad, con el motivo.</p>` : ''}`,
    botones: [
      { texto: 'Cerrar', valor: null },
      { texto: '↩ Revivir', valor: 'revivir', clase: 'btn-ambar' },
    ],
  });
  if (r === 'revivir') revivir(c);
}

/** Regresó a pagar: la cuenta vuelve a Mesas y se abre para cobrarla. */
async function revivir(c) {
  const si = await confirmar(
    `↩ Revivir «${c.nombre}»`,
    `¿Regresó a pagar? La cuenta vuelve a <b>Mesas</b> con lo que debe
     (<b>${formatear(c.debe)}</b>) y se cobra como cualquier otra: con descuento,
     propina o por partes.`,
    '↩ Revivir',
  );
  if (!si) return;
  try {
    const r = await api.revivirCuenta(c.id, c.version);
    avisar(r.renombrada
      ? `Volvió a Mesas como «${r.cuenta.nombre}».`
      : `«${r.cuenta.nombre}» volvió a Mesas.`);
    await cargarPorCobrar();
    alAbrirCuenta?.(r.cuenta);
  } catch (e) {
    avisar(e.message, true);
    cargarPorCobrar();
  }
}

/** Una apartada sin abonos que ya no va a volver: se cancela. */
async function darPorPerdida(c) {
  const que = await ventana({
    titulo: `✖ «${c.nombre}» ya no va a pagar`,
    cuerpo: `<p class="texto-ventana">Se cancela y la mercancía se descuenta del almacén como merma.
      ¿La dejas en esta lista por si algún día regresa?</p>`,
    botones: [
      { texto: 'Regresar', valor: null },
      { texto: 'Dejarla en la lista', valor: 'dejar' },
      { texto: '🗑 Quitarla de la lista', valor: 'quitar', clase: 'btn-ambar' },
    ],
  });
  if (!que) return;
  try {
    await api.cancelarCuenta(c.id, c.motivo ? `Incobrable: ${c.motivo}` : 'Se fue sin pagar', true, c.version);
    if (que === 'quitar') await api.quitarDePorCobrar([c.id]);
    avisar(que === 'quitar' ? `«${c.nombre}» ya no sale en la lista.` : `«${c.nombre}» quedó como incobrable.`);
  } catch (e) {
    avisar(e.message, true);
  }
  cargarPorCobrar();
}

/* ── Apartar ───────────────────────────────────────────────────────────── */

/**
 * 📌 Apartar: quedó a deber. Se pregunta por qué y, si se sabe, quién debe y
 * su teléfono. Devuelve true si se apartó (quien llama regresa a Mesas).
 */
export async function apartar(cuenta) {
  const t = cuenta.totales;
  // Si la cuenta tiene nombre de persona, ya es quien debe; «Mesa 4» no.
  const quien = cuenta.apartada?.quien
    ?? (esNombreDeMesa(cuenta.nombre) || /·/.test(cuenta.nombre) ? '' : cuenta.nombre);

  const datos = await ventana({
    titulo: `📌 Apartar «${cuenta.nombre}»`,
    cuerpo: `
      <p class="texto-ventana">
        Debe <b class="dinero">${formatear(t.restante)}</b>${t.pagado ? `
        (de ${formatear(t.total)}; ya abonaron ${formatear(t.pagado)}, y eso se queda en el corte de hoy)` : ''}.
      </p>
      <p class="sutil">
        Sale de Mesas y se guarda en <b>📌 Por cobrar</b> (abajo de las mesas) hasta que
        regrese a pagar. Ya no estorba para cerrar la caja.
      </p>
      <label class="etiqueta-campo" for="apartar-motivo">¿Por qué?</label>
      <input type="text" id="apartar-motivo" class="campo" autocomplete="off" maxlength="200">
      <div class="sugerencias">${MOTIVOS.map((m) => `<button type="button" data-sug="${esc(m)}">${esc(m)}</button>`).join('')}</div>
      <label class="etiqueta-campo" for="apartar-quien">¿Quién debe? (opcional)</label>
      <input type="text" id="apartar-quien" class="campo" autocomplete="off" maxlength="60" value="${esc(quien)}">
      <label class="etiqueta-campo" for="apartar-telefono">Su teléfono (opcional)</label>
      <input type="tel" id="apartar-telefono" class="campo" autocomplete="off" inputmode="tel" maxlength="20">
      <div class="error-campo" id="apartar-error" hidden></div>`,
    botones: [
      { texto: 'Cancelar', valor: null },
      {
        texto: '📌 Apartar',
        clase: 'btn-ambar',
        valor: (fondo) => {
          const motivo = fondo.querySelector('#apartar-motivo').value.trim();
          if (!motivo) {
            const err = fondo.querySelector('#apartar-error');
            err.textContent = 'Escribe por qué se aparta.';
            err.hidden = false;
            fondo.querySelector('#apartar-motivo').focus();
            return undefined;
          }
          return {
            motivo,
            quien: fondo.querySelector('#apartar-quien').value.trim() || null,
            telefono: fondo.querySelector('#apartar-telefono').value.trim() || null,
          };
        },
      },
    ],
    alAbrir(fondo) {
      const campo = fondo.querySelector('#apartar-motivo');
      campo.focus();
      fondo.querySelectorAll('[data-sug]').forEach((b) => {
        b.addEventListener('click', () => { campo.value = b.dataset.sug; campo.focus(); });
      });
    },
  });
  if (!datos) return false;

  estado.cerrandoAqui = cuenta.id;
  try {
    await api.apartarCuenta(cuenta.id, { ...datos, version: cuenta.version });
    avisar(`«${cuenta.nombre}» quedó apartada en 📌 Por cobrar.`);
    return true;
  } catch (e) {
    estado.cerrandoAqui = null;
    avisar(e.message, true);
    return false;
  }
}
