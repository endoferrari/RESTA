/**
 * CLIENTE · PIEZAS DE PANTALLA COMPARTIDAS
 * ─────────────────────────────────────────────────────────────────────────────
 * Los avisos, las preguntas y las ventanitas que usan todas las pantallas.
 *
 * Están aquí para que un "¿seguro?" se vea y se comporte igual en toda la
 * aplicación, y para que ninguna pantalla use `alert()` del navegador, que en
 * una tablet se ve horrible y bloquea todo.
 */

export const $ = (id) => document.getElementById(id);

/** Escapa el HTML. Nada de lo que teclea una persona se pinta sin pasar por aquí. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

/* ── Avisos que se van solos ───────────────────────────────────────────── */

let temporizadorAviso = null;

export function avisar(texto, esError = false) {
  const caja = $('avisos');
  caja.className = 'aviso ' + (esError ? 'aviso-mal' : 'aviso-bien');
  caja.textContent = texto;
  caja.hidden = false;

  clearTimeout(temporizadorAviso);
  // Los errores se quedan más tiempo: hay que alcanzar a leerlos.
  temporizadorAviso = setTimeout(() => { caja.hidden = true; }, esError ? 6000 : 2600);
}

/* ── Ventanitas ────────────────────────────────────────────────────────── */

let cerrarActual = null;

/**
 * Abre una ventanita con el contenido que se le pase.
 * Devuelve una promesa que se resuelve con lo que conteste la persona
 * (o null si cerró sin contestar).
 */
export function ventana({ titulo, cuerpo, botones = [], alAbrir = null }) {
  cerrarVentana();

  return new Promise((resolver) => {
    const fondo = document.createElement('div');
    fondo.className = 'fondo-ventana';
    fondo.innerHTML = `
      <div class="ventana" role="dialog" aria-modal="true">
        <div class="ventana-cabeza">
          <span>${esc(titulo)}</span>
          <button class="cerrar-ventana" aria-label="Cerrar">✕</button>
        </div>
        <div class="ventana-cuerpo">${cuerpo}</div>
        <div class="ventana-pie"></div>
      </div>`;

    const pie = fondo.querySelector('.ventana-pie');
    botones.forEach((b) => {
      const btn = document.createElement('button');
      btn.className = 'btn ' + (b.clase ?? '');
      btn.textContent = b.texto;
      btn.addEventListener('click', () => {
        const valor = b.valor instanceof Function ? b.valor(fondo) : b.valor;
        if (valor === undefined) return;     // el botón decidió no cerrar
        terminar(valor);
      });
      pie.appendChild(btn);
    });

    function terminar(valor) {
      document.removeEventListener('keydown', alTeclear);
      fondo.remove();
      cerrarActual = null;
      resolver(valor);
    }

    function alTeclear(e) {
      if (e.key === 'Escape') terminar(null);
    }

    fondo.querySelector('.cerrar-ventana').addEventListener('click', () => terminar(null));
    fondo.addEventListener('click', (e) => { if (e.target === fondo) terminar(null); });
    document.addEventListener('keydown', alTeclear);

    document.body.appendChild(fondo);
    cerrarActual = () => terminar(null);

    // A `alAbrir` se le pasa `terminar` para las ventanas que se cierran solas
    // al elegir (por ejemplo "¿cuántas quitas?"): un toque en vez de dos.
    alAbrir?.(fondo, terminar);
  });
}

export function cerrarVentana() {
  cerrarActual?.();
}

/** Un sí/no. Devuelve true sólo si la persona confirmó. */
export function confirmar(titulo, texto, textoSi = 'Sí') {
  return ventana({
    titulo,
    cuerpo: `<p class="texto-ventana">${texto}</p>`,
    botones: [
      { texto: 'Cancelar', valor: false },
      { texto: textoSi, valor: true, clase: 'btn-ambar' },
    ],
  }).then((r) => r === true);
}

/**
 * Pide un texto obligatorio (por ejemplo, el motivo de una cancelación).
 * Devuelve el texto, o null si se arrepintió.
 */
export function pedirTexto(titulo, etiqueta, { sugerencias = [], valor = '', opcional = false } = {}) {
  const chips = sugerencias.length
    ? `<div class="sugerencias">${sugerencias
        .map((s) => `<button type="button" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div>`
    : '';

  return ventana({
    titulo,
    cuerpo: `
      <label class="etiqueta-campo">${esc(etiqueta)}</label>
      <input type="text" id="campo-ventana" class="campo" autocomplete="off" value="${esc(valor)}">
      ${chips}
      <div class="error-campo" id="error-ventana" hidden></div>`,
    botones: [
      { texto: 'Cancelar', valor: null },
      {
        texto: 'Aceptar',
        clase: 'btn-ambar',
        valor: (fondo) => {
          const valor = fondo.querySelector('#campo-ventana').value.trim();
          // Un campo opcional acepta vacío (devuelve ''), y así «Cancelar»
          // (que devuelve null) puede querer decir de verdad «no sigas».
          if (!valor && !opcional) {
            const err = fondo.querySelector('#error-ventana');
            err.textContent = 'Hace falta escribir algo.';
            err.hidden = false;
            fondo.querySelector('#campo-ventana').focus();
            return undefined;              // no cierra
          }
          return valor;
        },
      },
    ],
    alAbrir(fondo) {
      const campo = fondo.querySelector('#campo-ventana');
      campo.focus();
      fondo.querySelectorAll('[data-sug]').forEach((b) => {
        b.addEventListener('click', () => { campo.value = b.dataset.sug; campo.focus(); });
      });
    },
  });
}

/**
 * Redibujar una zona sin perder lo que alguien está escribiendo en ella.
 * Cuando otra tablet cambia algo, la pantalla se vuelve a pintar; sin esto
 * se borraba el chat a medio pegar, el nombre a medio escribir o el
 * marcador, y el cursor se iba. Se respetan: el campo que tiene el cursor y
 * los recuadros de texto largos (textarea) que traían algo escrito.
 */
export function pintarConservando(zona, html) {
  if (!zona) return;
  const clave = (el) => el.id ? `#${el.id}` : [...el.attributes].filter((a) => a.name.startsWith('data-')).map((a) => `[${a.name}="${a.value}"]`).join('');
  const activo = zona.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) ? document.activeElement : null;
  const guardados = [];
  for (const el of zona.querySelectorAll('textarea')) if (el.value && clave(el)) guardados.push([clave(el), el.value]);
  // Lo tecleado y todavía sin mandar en los cuadros de texto (un marcador a
  // medias: ya escribió el «11» y va por el otro lado). Si otra tablet anota
  // algo en ese momento, la pantalla se redibuja y ese «11» desaparecía.
  // `defaultValue` es lo que mandó el servidor; si difiere, lo puso la persona.
  // Sólo los marcadores: un «agregar a mano» sí debe quedar vacío al redibujar,
  // o el mismo nombre se agregaría dos veces.
  const tecleados = [];
  for (const el of zona.querySelectorAll('input[data-partido], input[data-marcador]')) {
    if (el === activo || !clave(el)) continue;
    if (el.value !== el.defaultValue) tecleados.push([clave(el), el.value, el.defaultValue]);
  }
  const foco = activo && clave(activo) ? { k: clave(activo), v: activo.value, i: activo.selectionStart, f: activo.selectionEnd } : null;
  zona.innerHTML = html;
  for (const [k, v] of guardados) { const el = zona.querySelector(k); if (el && el.tagName === 'TEXTAREA') el.value = v; }
  for (const [k, v, antes] of tecleados) {
    const el = zona.querySelector(k);
    // Sólo si el servidor no trae ya otro valor para ese cuadro: lo que llegó
    // guardado manda sobre lo que se estaba tecleando.
    if (el && el.tagName === 'INPUT' && el.defaultValue === antes) el.value = v;
  }
  if (foco) {
    const el = zona.querySelector(foco.k);
    if (el) {
      el.value = foco.v;
      el.focus();
      try { el.setSelectionRange(foco.i, foco.f); } catch { /* number/date no dejan */ }
    }
  }
}
