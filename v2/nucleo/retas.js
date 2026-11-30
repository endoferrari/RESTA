/**
 * NÚCLEO · RETAS (todos contra todos)
 * ─────────────────────────────────────────────────────────────────────────────
 * Lo que decidió Rosendo el 29-nov-2026:
 *
 *  · Los jugadores se anotan en el grupo de WhatsApp escribiendo sólo «yo»,
 *    «yo + Ana» o «ya no voy». Ya nadie copia y pega la lista entera, que es
 *    como se pierden nombres. Caja pega el chat en RESTA y RESTA arma la lista.
 *  · No hay pagos anticipados: cada quien paga al llegar, en su propia cuenta.
 *  · Cada reta escoge: individual (la pareja cambia cada ronda) o parejas
 *    fijas; partidos por tiempo o a puntos; precio fijo por persona o la
 *    renta de las canchas repartida entre los que llegaron.
 *
 * Cálculo puro: ni pantallas, ni base de datos, ni reloj. Mismo texto de
 * entrada, mismo resultado, para poder probarlo.
 */

import { DIAS, diaDeLaSemana } from './canchas.js';

/**
 * El nombre que trae una reta nueva si nadie le escribe otro: «Retas lunes»,
 * según el día escogido. Antes era siempre «Retas domingo»: al cambiar la
 * fecha a un lunes, la invitación decía «*RETAS DOMINGO*» y «📅 lunes 30».
 */
export function tituloDeFabrica(fecha) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(fecha ?? '')) ? `Retas ${DIAS[diaDeLaSemana(fecha)].toLowerCase()}` : 'Retas';
}

/** Sin acentos, sin mayúsculas, sin espacios de sobra: «Andrés » = «andres». */
export function plano(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

/* ── Leer el chat pegado ─────────────────────────────────────────────────── */

// Los formatos en que WhatsApp entrega un chat: «Exportar chat» en Android y
// en iPhone, y lo que sale al seleccionar mensajes y copiarlos en la
// computadora. Lo que no tenga remitente se ignora, salvo las listas
// numeradas viejas («1. Carlos luna»), por si alguien pega la lista de antes.
const ANDROID = /^\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?\s?m\.?)?\s*-\s*([^:]+?):\s?(.*)$/i;
const CORCHETES = /^\[[^\]]*\d{1,2}:\d{2}[^\]]*\]\s*([^:]+?):\s?(.*)$/;
const NUMERADA = /^\s*\d{1,2}[.)-]\s*(.+)$/;

// «Siempre no» es como se baja medio México, y «ya no vamos» quien se había
// anotado con alguien (revisión 2.1.6: se quedaban en la lista apartando lugar).
const BAJA = /\b(ya no voy|no voy|me bajo|bajame|borrame|cancelo|no podre|no puedo ir|ya no puedo|no voy a poder|no asisto|no ire|siempre no|ya no vamos|no vamos a poder|no vamos a ir|no podremos)\b/;
// Casi siempre son una baja, pero no cuando el mensaje empieza diciendo que
// sí: «yo, pero no llego antes de las 3» o «voy, no puedo faltar». Antes eso
// sacaba de la lista a quien ya se había anotado, y llegaba sin lugar.
const BAJA_DUDOSA = /\b(no puedo|no alcanzo|no llego)\b/;

// Lo que viene después de «con», «y», «más» o «+» y NO es el nombre de una
// pareja: «llego más tarde», «voy con todo», «yo y ella». Encontrado en la
// revisión del 29-nov-2026: creaba jugadores fantasma («tarde», «todo»).
const NO_ES_NOMBRE = new Set(['a', 'de', 'para', 'por', 'si', 'no', 'en', 'al', 'tarde', 'temprano', 'todo', 'toda', 'todos', 'todas', 'gusto', 'ganas', 'mucho', 'poco',
  'rato', 'retraso', 'ustedes', 'ellos', 'ellas', 'ella', 'el', 'la', 'los', 'las', 'mi', 'mis', 'un', 'una', 'alguien',
  'quien', 'pareja', 'cualquiera', 'que', 'lo', 'nosotros', 'gente', 'hambre', 'sed', 'pala', 'palas', 'raqueta',
  'tiempo', 'calma', 'prisa', 'retardo', 'bebida', 'cerveza', 'amigos', 'amigo', 'amiga', 'otro', 'otra', 'uno',
  // «voy con Ana y llego tarde», «voy con Ana y su hermana»: tampoco son nombres.
  'llego', 'llegamos', 'voy', 'vamos', 'nos', 'me', 'su', 'sus', 'tu', 'tus']);
const ALTA = /^(yo|voy|va|vamos|me apunto|me anoto|apuntame|anotame|\+ ?1|presente|dentro|confirmo|entro|yo voy|yo entro|cuenten conmigo)\b/;
// Empiezan como una alta pero no lo son: «yo no», «yo paso», «va a llover?»,
// «vamos a ganar», «voy a ver si puedo», «dentro de una hora les digo».
// Quedaban anotados, ocupaban lugar y a la hora de la reta no llegaba nadie.
const NO_ES_ALTA = /^(yo (no|paso|tampoco|creo que no|igual no|ya no)\b|va a |vamos a |voy a (ver|checar|revisar|tratar|intentar|avisar|confirmar|preguntar)\b|dentro de )/;
// Cualquier letra (\p{L}), no sólo las del español: «yo + Zoë» perdía a Zoë.
// Hasta 60 letras, para que quepan dos: «yo + Ana López y Beto Ruiz».
const PAREJA = /(?:\+\s*1?\s*|\s(?:y|con|m[aá]s)\s+)(\p{L}[\p{L} .'’]{1,60})$/iu;

/**
 * «Ana y Beto» son dos personas que vienen con quien escribió. Antes entraban
 * como UN jugador llamado «Ana y Beto»: ocupaba un lugar y pagaba una entrada.
 * La «e» sólo separa antes de «i» («Ana e Isabel»), como se escribe en español.
 */
function separarInvitados(texto) {
  return String(texto ?? '').split(/\s+(?:y|&)\s+|\s+e\s+(?=h?[ií])/iu)
    .map((n) => n.trim().replace(/(?<=\p{L}{3})\.$/u, '').trim())
    .filter((n) => plano(n) && !NO_ES_NOMBRE.has(plano(n).split(' ')[0]));
}

function limpiarMensaje(t) {
  // Fuera emojis y signos: «Yo 🙋‍♂️!!» es «yo».
  return plano(t).replace(/[^\p{L}\p{N}+ ]/gu, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Lee un chat y dice quién está dentro, quién en espera, quién se bajó,
 * quién está repetido y qué mensajes no eran para anotarse.
 *
 * @param {string} texto           el chat tal como se pegó
 * @param {object} opciones
 *   formato   'individual' | 'parejas'
 *   max       lugares (personas, no parejas)
 *   ignorar   remitentes que no son jugadores (el propio bar)
 */
export function leerChat(texto, { formato = 'individual', max = 18, ignorar = [] } = {}) {
  const fuera = new Set(ignorar.map(plano));
  const lista = [];
  const porClave = new Map();
  const res = { dentro: [], espera: [], bajas: [], repetidos: [], dudas: [], personas: 0 };

  // «- Oscar González» o «• Ana»: la raya de una lista pegada no es parte del nombre.
  const limpiarNombre = (n) => String(n ?? '').replace(/^[\s\-–—•*·]+/, '').replace(/\s*\(con [^)]*\)\s*$/i, '')
    .replace(/[\s,;]+$/, '').replace(/(?<=\p{L}{3})\.$/u, '').trim();

  // En parejas fijas: `j` juega con `pareja`. Si esa persona estaba anotada
  // sola, su renglón suelto desaparece: ahora viene dentro del de `j`.
  const juntar = (j, pareja) => {
    const kp = plano(pareja);
    if (!kp || kp === plano(j.nombre)) return;
    const suelta = lista.findIndex((x) => x !== j && plano(x.nombre) === kp && !x.pareja);
    if (suelta >= 0) { porClave.delete(kp); lista.splice(suelta, 1); }
    else if (porClave.has(kp) || lista.some((x) => x !== j && x.pareja && plano(x.pareja) === kp)) {
      // Esa persona ya juega con alguien más: quien escribe entra solo.
      res.dudas.push({ nombre: j.nombre, texto: `${pareja} ya estaba en otra pareja; ${j.nombre} quedó sin pareja` });
      return;
    }
    j.pareja = pareja;
    delete j.sinPareja;
  };

  // Quien viene «con Ana» trae a otra persona, que cuenta sola (en individual;
  // en parejas fijas, el tercero de «yo + Ana y Beto»).
  const invitar = (n, por) => {
    const kp = plano(n);
    if (!kp || porClave.has(kp) || lista.some((x) => x.pareja && plano(x.pareja) === kp)) return;
    const p = { nombre: n, pareja: null, invitadoPor: por };
    porClave.set(kp, p);
    lista.push(p);
  };

  const alta = (nombre, invitados, origen) => {
    nombre = limpiarNombre(nombre);
    const k = plano(nombre);
    if (!k) return;
    const traidos = invitados.map(limpiarNombre).filter((n) => plano(n));
    // En parejas fijas, el primero que trae es su pareja; los demás llegan solos.
    const pareja = formato === 'parejas' ? (traidos.shift() ?? null) : null;
    let j = porClave.get(k);
    if (j) {
      res.repetidos.push({ nombre, origen });
      // «Carlos: yo» y más tarde «Carlos: voy con Ana»: Ana también viene.
      // Antes el segundo mensaje se tiraba entero y Ana no apartaba lugar (y en
      // parejas fijas, si Ana se había anotado sola, contaba dos veces).
      if (pareja && !j.pareja) juntar(j, pareja);
    } else {
      if (formato === 'parejas') {
        // «Juan: yo + Ana» y luego «Ana: yo»: Ana ya está, con Juan. Anotarla
        // otra vez le abría una segunda cuenta y la reta se cobraba doble.
        const suPareja = lista.find((x) => x.pareja && plano(x.pareja) === k);
        if (suPareja) {
          res.repetidos.push({ nombre, origen });
          // «Ana: yo + Beto» cuando Juan ya la había anotado: se queda con Juan,
          // y eso hay que decirlo para que caja lo aclare en el grupo.
          if (pareja && plano(pareja) !== plano(suPareja.nombre)) {
            res.dudas.push({ nombre, texto: `ya estaba anotada como pareja de ${suPareja.nombre}; no se cambió por ${pareja}` });
          }
          return;
        }
      }
      j = { nombre, pareja: null, invitadoPor: null };
      // Al revés: «Ana: yo» y luego «Juan: yo + Ana» (lo resuelve `juntar`).
      if (pareja) juntar(j, pareja);
      porClave.set(k, j);
      lista.push(j);
    }
    for (const n of traidos) invitar(n, j.nombre);
  };

  const quitar = (j, origen) => {
    res.bajas.push({ nombre: j.nombre, origen });
    porClave.delete(plano(j.nombre));
    lista.splice(lista.indexOf(j), 1);
  };

  const baja = (nombre, origen, conLosQueTrajo = false) => {
    const k = plano(nombre);
    const j = lista.find((x) => plano(x.nombre) === k);
    if (!j) {
      // En parejas fijas, quien se baja puede ser «la pareja de»: su
      // compañero se queda, pero solo. Antes el «ya no voy» se perdía.
      // `sinPareja`: al guardar la lista no se le regresa la pareja que tenía
      // en la base (volvía, y a quien se quedó le cobraban dos entradas).
      const con = lista.find((x) => x.pareja && plano(x.pareja) === k);
      if (con) { res.bajas.push({ nombre: con.pareja, origen }); con.pareja = null; con.sinPareja = true; }
      return;
    }
    quitar(j, origen);
    // «Ya no vamos»: tampoco vienen los que había anotado con él.
    if (conLosQueTrajo) for (const x of lista.filter((y) => y.invitadoPor && plano(y.invitadoPor) === k)) quitar(x, origen);
  };

  // Una lista copiada a veces pierde el salto de renglón y pega dos
  // anotados: «18.- Mariana y Arturo Cordera19.- Begoña y Mariano». Cada
  // «19.-» (o «19.» pegado a una letra) empieza un renglón nuevo; si no, los
  // cuatro quedaban como una sola pareja con un nombre de dos renglones.
  const separado = String(texto ?? '')
    .replace(/(?<=\S)\s*(?=\d{1,2}\s*[.)]\s*[-–—]\s*\p{L})/gu, '\n')
    .replace(/(?<=\p{L})(?=\d{1,2}[.)]\s*\p{L})/gu, '\n');
  for (const cruda of separado.split(/\r?\n/)) {
    const linea = cruda.replace(/[‎‏‪-‮]/g, '').trim();
    if (!linea) continue;

    const m = linea.match(ANDROID) ?? linea.match(CORCHETES);
    if (!m) {
      const n = linea.match(NUMERADA);
      if (n) {
        let [nom, par] = n[1].split(/\s*🤝\s*/);
        // «1.- Erika Toral y Omar López»: en una lista numerada, «y» (o «e»,
        // «&», «/») junta a DOS personas. Antes entraban como un solo nombre:
        // la pareja ocupaba un lugar en vez de dos y pagaba una entrada.
        if (!par) {
          const dos = nom.match(/^(.*?\p{L}.*?)\s+(?:y|e|&|\/|con|\+)\s+(\p{L}.*)$/iu);
          if (dos) [nom, par] = [dos[1], dos[2]];
        }
        if (limpiarMensaje(nom)) alta(nom.trim(), par?.trim() ? [par.trim()] : [], linea);
      }
      continue;
    }

    const de = m[1].replace(/^~\s*/, '').trim();
    const msg = m[2].trim();
    if (fuera.has(plano(de))) continue;

    const t = limpiarMensaje(msg);
    const esAlta = (ALTA.test(t) || t === '+1') && !NO_ES_ALTA.test(t) && !/[?¿]/.test(msg);
    if (BAJA.test(t) || (BAJA_DUDOSA.test(t) && !esAlta)) { baja(de, linea, /\b(vamos|podremos)\b/.test(t)); continue; }
    if (esAlta) {
      // Lo que va después del nombre no es parte de él: «yo + Ana 🎾» o
      // «yo con Luisa 😁». Antes el emoji hacía que Ana no apartara lugar.
      const p = msg.replace(/[^\p{L}\p{N}]+$/u, '').trim().match(PAREJA);
      alta(de, p ? separarInvitados(p[1]) : [], linea);
      continue;
    }
    res.dudas.push({ nombre: de, texto: msg });
  }

  // El máximo cuenta PERSONAS: en parejas fijas, una pareja ocupa dos lugares.
  for (const j of lista) {
    const ocupa = j.pareja ? 2 : 1;
    if (res.personas + ocupa <= max) { res.dentro.push(j); res.personas += ocupa; }
    else res.espera.push(j);
  }
  return res;
}

/* ── Cuántas rondas caben ────────────────────────────────────────────────── */

/**
 * Por tiempo: el partido más 3 minutos de cambio de cancha.
 * A puntos: un partido a 11 tarda unos 15 minutos; se escala con los puntos.
 */
export function rondasQueCaben({ inicio, fin, partido, minutos = 15, puntos = 11 }) {
  const dura = partido === 'puntos' ? Math.max(8, Math.round(puntos * 1.4)) + 3 : minutos + 3;
  return Math.max(1, Math.floor((fin - inicio) / dura));
}

/* ── Armar las rondas ────────────────────────────────────────────────────── */

const clave = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * Individual («americano»): cada ronda juegan los que llevan menos partidos
 * —así nadie descansa dos veces seguidas si se puede evitar— y se buscan
 * parejas y rivales que todavía no se hayan tocado.
 */
export function rondasIndividual(nombres, canchas, cuantas, niveles = null, previos = [], { singles = true } = {}) {
  // Con el ranking, además de no repetir pareja, se buscan partidos parejos:
  // cada 50 puntos de diferencia entre las dos parejas pesan como un rival
  // repetido. Sin niveles, todo queda como antes.
  const nivel = (i) => niveles?.[nombres[i]] ?? 0;
  const disparejo = (a, b, c, d) => (niveles ? Math.floor(Math.abs(nivel(a) + nivel(b) - nivel(c) - nivel(d)) / 50) : 0);
  const n = nombres.length;
  const jugados = Array(n).fill(0);
  const juntos = {}, contra = {};
  const rondas = [];
  const porCancha = Math.min(canchas, Math.floor(n / 4));
  // Las canchas que sobran se usan con 1 contra 1, para que descanse el menos
  // posible: con 7 y 3 canchas, un 2 contra 2 y un 1 contra 1 (antes, uno solo
  // y dos canchas vacías). Se puede apagar por reta.
  const sencillos = singles ? Math.min(canchas - porCancha, Math.floor((n - porCancha * 4) / 2)) : 0;
  if (!porCancha && !sencillos) return rondas;
  let descansoAnterior = new Set();

  // Lo que ya se jugó cuenta: al rehacer las rondas (llegó alguien tarde) no
  // se repiten las parejas de antes. Antes se empezaba de cero y volvía a
  // salir la pareja Ana/Beto de la ronda 1.
  const idx = new Map(nombres.map((n, i) => [n, i]));
  for (const p of previos ?? []) {
    const e1 = (p.equipo1 ?? []).map((n) => idx.get(n)).filter((x) => x != null);
    const e2 = (p.equipo2 ?? []).map((n) => idx.get(n)).filter((x) => x != null);
    if (e1.length === 2) juntos[clave(e1[0], e1[1])] = (juntos[clave(e1[0], e1[1])] ?? 0) + 1;
    if (e2.length === 2) juntos[clave(e2[0], e2[1])] = (juntos[clave(e2[0], e2[1])] ?? 0) + 1;
    for (const x of e1) for (const y of e2) contra[clave(x, y)] = (contra[clave(x, y)] ?? 0) + 1;
    for (const x of [...e1, ...e2]) jugados[x]++;
  }

  for (let r = 0; r < cuantas; r++) {
    // Juegan primero los que llevan menos partidos; entre iguales, quien
    // descansó la ronda pasada. El desempate final rota con la ronda para
    // que no descansen siempre los mismos de abajo de la lista.
    const orden = [...Array(n).keys()].sort((a, b) =>
      jugados[a] - jugados[b]
      || (descansoAnterior.has(b) ? 1 : 0) - (descansoAnterior.has(a) ? 1 : 0)
      || ((a + r * 5) % n) - ((b + r * 5) % n));
    const juegan = orden.slice(0, porCancha * 4);
    const enSingles = orden.slice(porCancha * 4, porCancha * 4 + sencillos * 2);
    const descansan = orden.slice(porCancha * 4 + sencillos * 2);

    // Se prueban varias maneras de juntarlos y se queda la que menos repite
    // pareja (pesa mucho) y rival (pesa poco). Con números fijos, no al
    // azar: la misma lista arma siempre las mismas rondas.
    let mejor = null;
    let mejorCosto = Infinity;
    const azar = aleatorio(r * 7919 + n);
    for (let intento = 0; intento < 80 && mejorCosto > 0; intento++) {
      const libres = intento === 0 ? [...juegan] : barajar(juegan, azar);
      const partidos = [];
      let costo = 0;
      while (libres.length >= 4) {
        const a = libres.shift();
        let bi = 0, cb = Infinity;
        libres.forEach((b, i) => { const c = juntos[clave(a, b)] ?? 0; if (c < cb) { cb = c; bi = i; } });
        const b = libres.splice(bi, 1)[0];
        let par = [0, 1], cp = Infinity;
        for (let i = 0; i < libres.length; i++) {
          for (let j = i + 1; j < libres.length; j++) {
            const c = libres[i], d = libres[j];
            const k = (juntos[clave(c, d)] ?? 0) * 100
              + (contra[clave(a, c)] ?? 0) + (contra[clave(a, d)] ?? 0)
              + (contra[clave(b, c)] ?? 0) + (contra[clave(b, d)] ?? 0)
              + disparejo(a, b, c, d);
            if (k < cp) { cp = k; par = [i, j]; }
          }
        }
        const d = libres.splice(par[1], 1)[0];
        const c = libres.splice(par[0], 1)[0];
        costo += (juntos[clave(a, b)] ?? 0) * 100 + cp;
        partidos.push([a, b, c, d]);
      }
      if (costo < mejorCosto) { mejorCosto = costo; mejor = partidos; }
    }

    for (const [a, b, c, d] of mejor) {
      juntos[clave(a, b)] = (juntos[clave(a, b)] ?? 0) + 1;
      juntos[clave(c, d)] = (juntos[clave(c, d)] ?? 0) + 1;
      for (const x of [a, b]) for (const y of [c, d]) contra[clave(x, y)] = (contra[clave(x, y)] ?? 0) + 1;
      for (const x of [a, b, c, d]) jugados[x]++;
    }
    // Los de 1 contra 1: cada quien contra el que menos ha enfrentado.
    const uno = [];
    const libresS = [...enSingles];
    while (libresS.length >= 2) {
      const a = libresS.shift();
      let bi = 0, cb = Infinity;
      libresS.forEach((b, i) => { const c = contra[clave(a, b)] ?? 0; if (c < cb) { cb = c; bi = i; } });
      const b = libresS.splice(bi, 1)[0];
      contra[clave(a, b)] = (contra[clave(a, b)] ?? 0) + 1;
      jugados[a]++; jugados[b]++;
      uno.push([a, b]);
    }
    descansoAnterior = new Set(descansan);
    rondas.push({
      partidos: [
        ...mejor.map(([a, b, c, d]) => ({ equipo1: [nombres[a], nombres[b]], equipo2: [nombres[c], nombres[d]] })),
        ...uno.map(([a, b]) => ({ equipo1: [nombres[a]], equipo2: [nombres[b]] })),
      ],
      descansan: descansan.map((i) => nombres[i]),
    });
  }
  return rondas;
}

/** Números «al azar» que salen siempre iguales con la misma semilla. */
function aleatorio(semilla) {
  let t = semilla >>> 0;
  return () => {
    t = (t + 0x6D2B79F5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function barajar(lista, azar) {
  const a = [...lista];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(azar() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Parejas fijas: todas contra todas por el método del círculo, y luego se
 * acomodan en tandas del tamaño de las canchas que hay, sin que una pareja
 * juegue dos partidos en la misma tanda.
 */
export function rondasParejas(parejas, canchas, cuantas = Infinity, previos = []) {
  // Los duelos que ya tienen marcador no se vuelven a programar: al llegar
  // una pareja tarde y rehacer, A contra D se jugaba dos veces.
  const firma = (p) => p.map(plano).sort().join('+');
  const yaJugaron = new Set(previos.map((x) => [firma(x.equipo1), firma(x.equipo2)].sort().join(' vs ')));
  const eq = parejas.map((_, i) => i);
  if (eq.length % 2) eq.push(null);
  const n = eq.length;
  const pendientes = [];
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = eq[i], b = eq[n - 1 - i];
      if (a !== null && b !== null && !yaJugaron.has([firma(parejas[a]), firma(parejas[b])].sort().join(' vs '))) pendientes.push([a, b]);
    }
    eq.splice(1, 0, eq.pop());
  }

  const rondas = [];
  // Sólo las rondas que caben en el horario: con 9 parejas y una cancha salían
  // 36 rondas (11 horas) para una reta de dos, y la tele decía «Ronda 1 de 36».
  while (pendientes.length && rondas.length < cuantas) {
    const usados = new Set();
    const partidos = [];
    for (let i = 0; i < pendientes.length && partidos.length < canchas;) {
      const [a, b] = pendientes[i];
      if (!usados.has(a) && !usados.has(b)) {
        pendientes.splice(i, 1);
        usados.add(a); usados.add(b);
        partidos.push({ equipo1: parejas[a], equipo2: parejas[b] });
      } else i++;
    }
    rondas.push({
      partidos,
      descansan: parejas.filter((_, i) => !usados.has(i)).map((p) => p.join(' / ')),
    });
  }
  return rondas;
}

/* ── La tabla de posiciones ──────────────────────────────────────────────── */

/**
 * Orden: más partidos ganados, luego mejor diferencia de puntos, luego más
 * puntos a favor. En individual cada jugador suma lo de su equipo; en
 * parejas, la pareja es una sola fila.
 */
export function tablaDePosiciones(partidos, formato = 'individual') {
  const t = new Map();
  const sumar = (nombre, favor, contra) => {
    if (!t.has(nombre)) t.set(nombre, { nombre, jugados: 0, ganados: 0, favor: 0, contra: 0 });
    const x = t.get(nombre);
    x.jugados++; x.favor += favor; x.contra += contra;
    if (favor > contra) x.ganados++;
  };
  for (const p of partidos) {
    if (p.puntos1 == null || p.puntos2 == null) continue;
    const q1 = formato === 'parejas' ? [p.equipo1.join(' / ')] : p.equipo1;
    const q2 = formato === 'parejas' ? [p.equipo2.join(' / ')] : p.equipo2;
    q1.forEach((q) => sumar(q, p.puntos1, p.puntos2));
    q2.forEach((q) => sumar(q, p.puntos2, p.puntos1));
  }
  return [...t.values()]
    .map((x) => ({ ...x, diferencia: x.favor - x.contra }))
    .sort((a, b) => b.ganados - a.ganados || b.diferencia - a.diferencia || b.favor - a.favor
      || a.nombre.localeCompare(b.nombre, 'es'));
}

/* ── La renta repartida ──────────────────────────────────────────────────── */

/**
 * La renta que falta, repartida renglón por renglón, en centavos enteros.
 *
 * `pesos` dice cuántas personas paga cada renglón, en el orden en que
 * llegaron: 1, o 2 si es una pareja fija (su renglón lleva cant 2 y el precio
 * es POR PERSONA). `sinRenglon` son los que cuentan en el reparto pero todavía
 * no tienen cuenta (anotados que no han llegado). Devuelve el precio por
 * persona de cada renglón.
 *
 * Por qué no basta con `repartir()`: ése da un centavo de más a cada una de
 * las primeras personas, y a una pareja le tocaba el precio de su PRIMERA
 * persona por dos. Si el centavo sobrante caía justo en ella (−1 de su
 * compañero), la pareja pagaba un centavo de más y la suma de las cuentas se
 * pasaba de la renta. Aquí a una pareja sólo se le sube de dos en dos (un
 * centavo a cada uno), y el centavo suelto se lo lleva alguien que paga solo.
 * Nadie paga más de un centavo arriba de otro.
 *
 * Si sobra un centavo suelto y TODOS los que faltan son parejas, no hay forma
 * de cobrarlo con un precio por persona (dos veces algo siempre es par): se
 * queda sin cobrar, nunca se cobra de más. Sólo pasa con una renta de
 * centavos nones.
 */
export function repartirPorRenglon(total, pesos, sinRenglon = 0) {
  const t = Math.max(0, Math.trunc(total));
  const personas = pesos.reduce((s, w) => s + w, 0) + Math.max(0, Math.trunc(sinRenglon));
  if (personas < 1) return pesos.map(() => 0);
  const base = Math.floor(t / personas);
  const sobra = t - base * personas;
  // Cuántas parejas y cuántos solos se llevan un centavo más: primero las
  // parejas (de dos en dos), y el centavo non, a alguien solo. Lo que no
  // quepa es de los que todavía no llegan (o, sin ellos, el centavo imposible).
  const parejas = pesos.filter((w) => w === 2).length;
  const solos = pesos.length - parejas;
  let paraParejas = Math.min(parejas, Math.floor(sobra / 2));
  let paraSolos = Math.min(solos, sobra - 2 * paraParejas);
  return pesos.map((w) => {
    if (w === 2 && paraParejas > 0) { paraParejas--; return base + 1; }
    if (w !== 2 && paraSolos > 0) { paraSolos--; return base + 1; }
    return base;
  });
}

/* ── Los mensajes para el grupo ──────────────────────────────────────────── */

const hora = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

function textoPartido(reta) {
  return reta.partido === 'puntos' ? `partidos a ${reta.puntos} puntos` : `partidos de ${reta.minutos} min`;
}

function textoFormato(reta) {
  return reta.formato === 'parejas' ? 'en parejas fijas, todas contra todas' : 'individual: tu pareja cambia cada ronda';
}

function textoCobro(reta, formatear) {
  if (reta.cobro === 'repartir') return 'la renta de las canchas se reparte entre los que lleguen';
  return `${formatear(reta.precio)} por persona${reta.bebida ? ' · incluye una bebida de cortesía' : ''}`;
}

export function textoInvitacion(reta, { negocio, fechaTexto, formatear }) {
  return [
    `🏓 *${reta.titulo.toUpperCase()}* 🏓`,
    negocio,
    '',
    `📅 ${fechaTexto}`,
    `🕑 ${hora(reta.inicio)} a ${hora(reta.fin)} · ${reta.canchas.length} ${reta.canchas.length === 1 ? 'cancha' : 'canchas'}`,
    reta.organiza === 'libre'
      ? `🎾 Todos contra todos: pagas tu entrada y juegas todo lo que puedas de ${hora(reta.inicio)} a ${hora(reta.fin)}`
      : `🎾 ${textoFormato(reta)}, ${textoPartido(reta)}`,
    `💵 ${textoCobro(reta, formatear)}`,
    `👥 Máximo ${reta.max} jugadores`,
    '',
    '✍️ *Para anotarte sólo escribe «yo»*',
    '   o «yo + Ana» si traes pareja.',
    '   Para darte de baja: «ya no voy».',
    '💳 Se paga al llegar, en tu cuenta.',
    '',
    '_No copies ni pegues la lista: aquí se publica actualizada._',
  ].join('\n');
}

export function textoLista(reta, jugadores, { fechaTexto, formatear, horaTexto }) {
  const dentro = jugadores.filter((j) => j.estado === 'dentro');
  const espera = jugadores.filter((j) => j.estado === 'espera');
  const personas = dentro.reduce((s, j) => s + (j.pareja ? 2 : 1), 0);
  const libres = Math.max(0, reta.max - personas);
  const lineas = [
    `🏓 *${reta.titulo.toUpperCase()}* · ${fechaTexto} · ${hora(reta.inicio)} a ${hora(reta.fin)}`,
    `📋 *Lista al ${horaTexto}* · ${personas}/${reta.max}`,
    '',
    ...dentro.map((j, i) => `${String(i + 1).padStart(2, ' ')}. ${j.nombre}${j.pareja ? ` 🤝 ${j.pareja}` : ''}${j.invitadoPor ? ` (con ${j.invitadoPor})` : ''}`),
    '',
    libres ? `🟢 Quedan *${libres}* ${libres === 1 ? 'lugar' : 'lugares'}. Escribe «yo».` : '🔴 *Lista llena.*',
  ];
  if (espera.length) {
    lineas.push('', '⏳ *Lista de espera*', ...espera.map((j, i) => `${i + 1}. ${j.nombre}`));
  }
  lineas.push('', `💵 ${textoCobro(reta, formatear)} · se paga al llegar`);
  return lineas.join('\n');
}

export function textoResultados(reta, tabla, { fechaTexto, jugaron }) {
  const medallas = ['🥇', '🥈', '🥉'];
  return [
    `🏆 *RESULTADOS · ${reta.titulo.toUpperCase()}*`,
    fechaTexto,
    '',
    ...tabla.slice(0, 3).map((x, i) =>
      `${medallas[i]} ${x.nombre} — ${x.ganados} ${x.ganados === 1 ? 'ganado' : 'ganados'} (${x.diferencia > 0 ? '+' : ''}${x.diferencia})`),
    '',
    `¡Gracias a los ${jugaron} que jugaron! 🏓`,
    'La próxima reta se publica aquí mismo.',
  ].join('\n');
}
