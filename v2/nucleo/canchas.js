/**
 * NÚCLEO · CANCHAS DE PICKLEBALL
 * ─────────────────────────────────────────────────────────────────────────────
 * Cuánto se cobra por usar una cancha, cómo va su reloj y cuándo hay que
 * avisar. Cálculo puro: no sabe de pantallas ni de base de datos, así que se
 * prueba entero sin levantar nada.
 *
 * LAS HORAS VAN EN MINUTOS DEL DÍA (0 = medianoche, 1080 = 18:00, 1440 = 24:00).
 * Pasada la medianoche siguen contando: 1500 = la 1:00 de la madrugada de esa
 * misma noche (ver «el día de las canchas» en datos/repos/canchas.js).
 * Con enteros no hay «18.5» que redondear mal, y comparar dos horarios es
 * comparar dos números.
 *
 * LAS TRES FORMAS DE COBRAR (las escoge Rosendo en Configuración):
 *
 *   · mixto   → lo reservado como MÍNIMO, y si se pasan de la gracia, lo
 *               jugado. Es la de fábrica: quien aparta una hora y se va a
 *               los 40 minutos igual dejó la cancha apartada; quien se queda
 *               1 h 40 usó la cancha 1 h 40.
 *   · reserva → sólo lo apartado. El tiempo extra se agrega a mano con «＋30».
 *   · jugado  → sólo lo que marcó el reloj. Para canchas que se usan sin cita.
 *
 * Quien juega en «tiempo libre» (sin hora de fin) siempre paga lo jugado,
 * con cualquiera de las tres: no hay nada reservado que cobrar como mínimo.
 */

import { porcentaje, sumar } from './dinero.js';

export const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const MODOS = ['mixto', 'reserva', 'jugado'];
export const UNIDADES = [60, 30];

/**
 * La configuración de fábrica. Los precios son de ejemplo hasta que Rosendo
 * ponga los suyos: entre semana más barato, fin de semana y tarde más caro.
 * `tarifas[unidad][día][franja]` → centavos. Día 0 = lunes. Franja 0 = mañana.
 *
 * Hay DOS tablas (hora y media hora) y no una que se parta a la mitad: la
 * media hora casi nunca cuesta exactamente la mitad, cuesta un poco más.
 */
export const CONFIG_FABRICA = Object.freeze({
  modo: 'mixto',
  unidad: 60,
  gracia: 10,
  abre: 8 * 60,
  cierra: 24 * 60,
  cambioTarde: 15 * 60,
  primerAviso: 60,
  cadaAviso: 30,
  seguirContando: true,
  rentaPalas: false,
  precioPala: 4000,
  reposicionPala: 60000,
  palas: 12,
  palasDanadas: 0,
  pelotas: 24,
  tarifas: {
    60: [
      [20000, 28000], [20000, 28000], [20000, 28000], [20000, 28000],
      [22000, 30000], [25000, 32000], [25000, 32000],
    ],
    30: [
      [11000, 15000], [11000, 15000], [11000, 15000], [11000, 15000],
      [12000, 16000], [13500, 17000], [13500, 17000],
    ],
  },
  promos: [
    { nombre: 'Cortesía de la casa', pct: 100 },
    { nombre: 'Liga / socio', pct: 20 },
  ],
  canchas: [
    { nombre: 'Cancha 1', activa: true },
    { nombre: 'Cancha 2', activa: true },
    { nombre: 'Cancha 3', activa: true },
  ],
});

/* ── Lo que se guarda tiene que estar sano ───────────────────────────────── */

const entero = (v, min, max, siNo) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : siNo;
};

/**
 * Completa y limpia una configuración. Lo que venga mal o no venga se toma
 * de fábrica, en vez de tronar: una tarifa vacía en la tabla no puede dejar
 * la cancha cobrando $0.
 */
export function normalizarConfig(entrada = {}) {
  const f = CONFIG_FABRICA;
  const e = entrada ?? {};
  const cfg = {
    modo: MODOS.includes(e.modo) ? e.modo : f.modo,
    unidad: UNIDADES.includes(Number(e.unidad)) ? Number(e.unidad) : f.unidad,
    gracia: entero(e.gracia, 0, 30, f.gracia),
    abre: entero(e.abre, 0, 23 * 60, f.abre),
    // Hasta las 6:00 de la madrugada (30 h): el bar que cierra a las 2 am
    // sigue rentando canchas después de la medianoche.
    cierra: entero(e.cierra, 60, 30 * 60, f.cierra),
    cambioTarde: entero(e.cambioTarde, 0, 24 * 60, f.cambioTarde),
    primerAviso: entero(e.primerAviso, 15, 240, f.primerAviso),
    cadaAviso: entero(e.cadaAviso, 10, 120, f.cadaAviso),
    seguirContando: typeof e.seguirContando === 'boolean' ? e.seguirContando : f.seguirContando,
    rentaPalas: typeof e.rentaPalas === 'boolean' ? e.rentaPalas : f.rentaPalas,
    precioPala: entero(e.precioPala, 0, 10_000_00, f.precioPala),
    reposicionPala: entero(e.reposicionPala, 0, 100_000_00, f.reposicionPala),
    palas: entero(e.palas, 0, 500, f.palas),
    palasDanadas: entero(e.palasDanadas, 0, 500, f.palasDanadas),
    pelotas: entero(e.pelotas, 0, 2000, f.pelotas),
    // Las bebidas que se pueden dar de cortesía al llegar a una reta (ids de
    // producto). Vacía = cualquiera que cueste hasta lo que vale la reta.
    bebidasReta: [...new Set((Array.isArray(e.bebidasReta) ? e.bebidasReta : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200),
    tarifas: {},
    promos: [],
    canchas: [],
  };
  if (cfg.cierra <= cfg.abre) { cfg.abre = f.abre; cfg.cierra = f.cierra; }
  // Más de 24 horas entre abrir y cerrar se encima consigo mismo (ver
  // problemaDeHorario). Guardarlo ya no se deja; esto es para un horario que
  // quedó guardado antes de esa regla: se recorre la hora de ABRIR, porque la
  // de cerrar es la que hace que la noche del bar llegue a la madrugada.
  if (cfg.cierra - cfg.abre > 24 * 60) cfg.abre = cfg.cierra - 24 * 60;
  if (cfg.palasDanadas > cfg.palas) cfg.palasDanadas = cfg.palas;

  for (const u of UNIDADES) {
    cfg.tarifas[u] = f.tarifas[u].map((dia, d) => dia.map((precio, franja) =>
      entero(e.tarifas?.[u]?.[d]?.[franja], 0, 100_000_00, precio)));
  }

  const promos = Array.isArray(e.promos) ? e.promos : f.promos;
  for (const p of promos) {
    const nombre = String(p?.nombre ?? '').trim().slice(0, 40);
    const pct = entero(p?.pct, 1, 100, null);
    if (nombre && pct) cfg.promos.push({ nombre, pct });
  }

  const canchas = Array.isArray(e.canchas) && e.canchas.length ? e.canchas : f.canchas;
  canchas.slice(0, 8).forEach((c, i) => {
    cfg.canchas.push({
      nombre: String(c?.nombre ?? '').trim().slice(0, 30) || `Cancha ${i + 1}`,
      activa: c?.activa !== false,
    });
  });

  return cfg;
}

/** «24:00», «2:00 de la madrugada» o «23:30»: la hora de cerrar como se dice en el bar. */
export function textoCierre(cierra) {
  if (cierra === 24 * 60) return '24:00';
  return cierra > 24 * 60 ? `${textoHora(cierra)} de la madrugada` : textoHora(cierra);
}

/**
 * ¿El horario que se quiere guardar tiene sentido? Devuelve el aviso para la
 * persona, o null si está bien.
 *
 * Lo que se rechaza es que entre abrir y cerrar haya MÁS DE 24 HORAS. Con
 * «abren 0:00, cierran 2:00 de la madrugada», de 0:00 a 2:00 existe dos
 * veces: como madrugada de la noche anterior (minuto 1440–1560 del día de
 * ayer) y como mañana de hoy (minuto 0–120). Son la misma hora del reloj, así
 * que la agenda deja apartar la misma cancha dos veces a la misma hora, una
 * en cada día, y el reloj no sabe a cuál de los dos le toca la tarifa.
 *
 * También se avisa cuando la hora de cerrar queda antes de la de abrir: hasta
 * ahora se regresaba en silencio al horario de fábrica (8:00 a 24:00), y quien
 * quiso escoger «la 1:00 de la madrugada» y tocó «1:00» nunca supo por qué su
 * horario no se guardó.
 */
export function problemaDeHorario(entrada = {}) {
  const f = CONFIG_FABRICA;
  const abre = entero(entrada?.abre, 0, 23 * 60, f.abre);
  const cierra = entero(entrada?.cierra, 60, 30 * 60, f.cierra);

  if (cierra <= abre) {
    return `Cierran (${textoCierre(cierra)}) antes de abrir (${textoHora(abre)}). ` +
      'Si cierran pasada la medianoche, escoge en «Cierran» la hora que dice «de la madrugada».';
  }
  if (cierra - abre > 24 * 60) {
    const tope = cierra - 24 * 60;
    return `Abren a las ${textoHora(abre)} y cierran a las ${textoCierre(cierra)}: son ` +
      `${textoDuracion(cierra - abre)} y el día sólo tiene 24. De ${textoHora(abre)} a ${textoHora(tope)} ` +
      'contaría dos veces —como madrugada de la noche anterior y como mañana del día siguiente— y se ' +
      'podría apartar la misma cancha dos veces a la misma hora. ' +
      `Para cerrar a las ${textoCierre(cierra)}, que abran a las ${textoHora(tope)} o más tarde.`;
  }
  return null;
}

/* ── Fechas y horas ──────────────────────────────────────────────────────── */

/** «2026-12-03» → 3 (jueves). Lunes = 0, como la tabla de tarifas. */
export function diaDeLaSemana(fecha) {
  const [a, m, d] = String(fecha).split('-').map(Number);
  const js = new Date(Date.UTC(a, m - 1, d)).getUTCDay();   // domingo = 0
  return (js + 6) % 7;
}

/** 1110 → «18:30». Pasada la medianoche sigue contando (1500 → «25:00» no; «1:00»). */
export function textoHora(minutos) {
  const m = ((Math.round(minutos) % 1440) + 1440) % 1440;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

/** 95 → «1 h 35 min» · 30 → «30 min» · 120 → «2 h» */
export function textoDuracion(minutos) {
  const m = Math.max(0, Math.round(minutos));
  const h = Math.floor(m / 60), r = m % 60;
  if (!h) return `${r} min`;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** ¿Este minuto del día cobra tarifa de tarde? */
export function esTarde(cfg, minuto) {
  return minuto >= cfg.cambioTarde;
}

/* ── Cuánto se cobra ─────────────────────────────────────────────────────── */

/**
 * Cuántas fracciones se cobran por un tiempo jugado, después de la gracia.
 * Siempre al menos una: quien pisó la cancha la usó.
 */
export function fraccionesJugadas(minutos, unidad, gracia) {
  const neto = Math.max(0, Math.round(minutos) - gracia);
  return Math.max(1, Math.ceil(neto / unidad));
}

/**
 * El cobro de la cancha.
 *
 * @param {object} cfg       configuración normalizada
 * @param {object} uso
 *   dia          0–6 (lunes = 0)
 *   inicio       minuto del día en que empieza lo reservado (o en que empezaron, si es libre)
 *   fin          minuto en que termina lo reservado; null = tiempo libre
 *   jugados      minutos que lleva o llevó el reloj
 *   empezo       minuto del día en que de verdad empezaron (para tarifar lo jugado)
 *   promo        { nombre, pct } o null
 *
 * Devuelve el total, cuántas fracciones, por qué y el desglose por franja,
 * todo en centavos enteros.
 */
export function cobroDeCancha(cfg, uso) {
  const u = cfg.unidad;
  const jugados = Math.max(0, Math.round(uso.jugados ?? 0));
  const reservados = uso.fin == null ? 0 : Math.max(0, uso.fin - uso.inicio);
  const empezo = uso.empezo ?? uso.inicio;

  let unidades;
  let porQue;
  let desde;

  if (!reservados || cfg.modo === 'jugado') {
    unidades = fraccionesJugadas(jugados, u, cfg.gracia);
    porQue = `lo jugado (${textoDuracion(jugados)})`;
    desde = empezo;
  } else if (cfg.modo === 'reserva') {
    unidades = Math.ceil(reservados / u);
    porQue = 'lo reservado';
    desde = uso.inicio;
  } else {
    const base = Math.ceil(reservados / u);
    const extra = jugados - reservados;
    unidades = extra > cfg.gracia ? Math.max(base, fraccionesJugadas(jugados, u, cfg.gracia)) : base;
    porQue = unidades > base
      ? `lo reservado + ${textoDuracion(extra)} extra`
      : 'lo reservado';
    // Si se cobra lo JUGADO (se pasaron de lo reservado), las fracciones se
    // cuentan desde que de verdad empezaron, igual que en «sólo lo jugado».
    // Contadas desde la hora reservada, quien empezó a las 17:30 una reserva
    // de 18:00 a 19:00 pagaba «18:00 y 19:00» —dos horas de tarde, una que
    // nunca existió— en vez de 17:30 (mañana) y 18:30 (tarde).
    desde = unidades > base ? empezo : uso.inicio;
  }

  // Cada fracción paga la tarifa de SU momento: un juego de 14:30 a 16:30
  // con cambio a las 15:00 paga media hora de mañana y lo demás de tarde.
  // Se mira el INICIO de cada fracción.
  const precios = [];
  const desglose = { manana: { cant: 0, precio: 0 }, tarde: { cant: 0, precio: 0 } };
  for (let k = 0; k < unidades; k++) {
    const t = desde + k * u;
    const franja = esTarde(cfg, t) ? 1 : 0;
    const precio = cfg.tarifas[u][uso.dia][franja];
    precios.push(precio);
    const d = franja ? desglose.tarde : desglose.manana;
    d.cant += 1;
    d.precio = precio;
  }
  const bruto = sumar(precios);

  const pct = uso.promo?.pct ?? 0;
  const descuento = pct >= 100 ? bruto : porcentaje(bruto, pct);

  return {
    unidad: u,
    unidades,
    minutosCobrados: unidades * u,
    jugados,
    porQue,
    bruto,
    descuento,
    total: bruto - descuento,
    desglose,
  };
}

/** «2 × hora de tarde ($280.00)» para el renglón de la cuenta. */
export function textoDesglose(cobro, formatear) {
  const nombre = cobro.unidad === 60 ? 'hora' : '½ hora';
  const partes = [];
  for (const [clave, txt] of [['manana', 'mañana'], ['tarde', 'tarde']]) {
    const d = cobro.desglose[clave];
    if (d.cant) partes.push(`${d.cant} × ${nombre} de ${txt} (${formatear(d.precio)})`);
  }
  return partes.join(' + ');
}

/** «1½ h», «2 h», «3 × ½ h»: lo que se ve como nombre del renglón. */
export function textoTiempoCobrado(cobro) {
  const min = cobro.minutosCobrados;
  if (cobro.unidad === 30) {
    const h = Math.floor(min / 60), media = min % 60 ? '½' : '';
    return h ? `${h}${media} h` : '½ h';
  }
  return `${min / 60} h`;
}

/* ── El reloj ────────────────────────────────────────────────────────────── */

/**
 * Cómo va una cancha en juego.
 *   normal  → todavía dentro de lo reservado (cuenta regresiva)
 *   extra   → ya pasó su hora y sigue jugando (cuenta hacia arriba)
 *   libre   → juega sin hora de fin
 *   detenido→ pasó su hora y «seguir contando» está apagado
 */
export function estadoDelReloj(cfg, { fin, ahora, jugados }) {
  if (fin == null) return { tipo: 'libre', jugados };
  if (ahora < fin) return { tipo: 'normal', jugados, faltan: fin - ahora };
  return {
    tipo: cfg.seguirContando ? 'extra' : 'detenido',
    jugados,
    extra: ahora - fin,
  };
}

/**
 * Los avisos que ya tocan: al cumplir la primera hora y luego cada media hora
 * (o lo que diga la configuración). Devuelve los minutos de cada aviso.
 *
 * Pidió Rosendo que sean pocos y con ritmo fijo, para que nadie se pase una
 * hora de más sin que caja se entere, y para que el aviso no se vuelva ruido.
 */
export function avisosQueTocan(cfg, jugados) {
  const marcas = [];
  for (let t = cfg.primerAviso; t <= jugados; t += cfg.cadaAviso) marcas.push(t);
  return marcas;
}

/** El último aviso que ya debió salir, o null. */
export function ultimoAviso(cfg, jugados) {
  const m = avisosQueTocan(cfg, jugados);
  return m.length ? m[m.length - 1] : null;
}

/** Cuándo toca el siguiente aviso (minutos jugados). */
export function siguienteAviso(cfg, jugados) {
  if (jugados < cfg.primerAviso) return cfg.primerAviso;
  return cfg.primerAviso + (Math.floor((jugados - cfg.primerAviso) / cfg.cadaAviso) + 1) * cfg.cadaAviso;
}

/* ── Choques de horario ──────────────────────────────────────────────────── */

/** ¿Se enciman dos tramos [inicio, fin)? Tocarse en la orilla no es encimarse. */
export function seEnciman(a, b) {
  return a.inicio < b.fin && b.inicio < a.fin;
}

/**
 * Con quién choca un horario en una cancha. `otras` son las reservas de ese
 * día; las que ya terminaron, se cobraron o no llegaron no estorban.
 * Una en tiempo libre ocupa hasta `ahora + 60` para no apartar encima de ella.
 */
export function choqueCon(nueva, otras, ahora = null) {
  for (const o of otras) {
    if (o.id != null && o.id === nueva.id) continue;
    if (o.cancha !== nueva.cancha) continue;
    if (!['reservada', 'jugando'].includes(o.estado)) continue;
    const fin = o.fin ?? Math.max((ahora ?? o.inicio) + 60, o.inicio + 60);
    if (seEnciman(nueva, { inicio: o.inicio, fin })) return o;
  }
  return null;
}

/* ── Palas y pelotas ─────────────────────────────────────────────────────── */

export function palasFuera(r) {
  return Math.max(0, (r.palasPrestadas ?? 0) + (r.palasRentadas ?? 0) - (r.palasDevueltas ?? 0));
}

export function pelotasFuera(r) {
  return Math.max(0, (r.pelotasPrestadas ?? 0) - (r.pelotasDevueltas ?? 0));
}

/* ── El mensaje de WhatsApp ──────────────────────────────────────────────── */

/**
 * El texto que se copia para confirmarle al cliente su reserva. No se manda
 * solo: RESTA no tiene internet ni WhatsApp. Se copia y se pega.
 */
export function textoConfirmacion({ negocio, cancha, fecha, inicio, fin, nombre }) {
  const [a, m, d] = String(fecha).split('-').map(Number);
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
    'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const dia = DIAS[diaDeLaSemana(fecha)].toLowerCase();
  const horario = fin == null ? `desde las ${textoHora(inicio)}` : `de ${textoHora(inicio)} a ${textoHora(fin)}`;
  // Una reserva de la 1:00 de la madrugada vive en la agenda de la NOCHE
  // ANTERIOR (minuto 1500 del sábado), pero el cliente lee el calendario:
  // «sábado 12, de 1:00 a 2:00» lo hacía llegar la madrugada del sábado,
  // 24 horas antes. Se le dice el día de verdad y de qué noche es.
  let cuando = `${dia} ${d} de ${meses[m - 1]}`;
  if (inicio >= 24 * 60) {
    const real = new Date(Date.UTC(a, m - 1, d + 1));
    cuando = `${DIAS[(real.getUTCDay() + 6) % 7].toLowerCase()} ${real.getUTCDate()} de ${meses[real.getUTCMonth()]}, de madrugada (la noche del ${dia} ${d})`;
  }
  return [
    `🏓 *${negocio}*`,
    `Hola ${nombre}, tu cancha quedó apartada:`,
    `📅 ${cuando}`,
    `🕒 ${horario}`,
    `📍 ${cancha}`,
    'Si no vas a poder llegar, avísanos para liberarla. ¡Te esperamos!',
  ].join('\n');
}
