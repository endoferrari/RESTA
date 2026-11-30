/**
 * DATOS · CANCHAS DE PICKLEBALL
 * ─────────────────────────────────────────────────────────────────────────────
 * Reservas, el reloj de cada cancha, palas y pelotas, y el renglón de la
 * renta dentro de la cuenta.
 *
 * LA RENTA ES UN RENGLÓN DE LA CUENTA. Cuando empiezan a jugar se abre una
 * cuenta normal («Cancha 2 · Familia Ruiz») y se le pone un renglón 🏓 cuyo
 * precio calcula `nucleo/canchas.js`. Ese renglón es el ÚNICO que cambia de
 * precio con la cuenta abierta, porque el reloj sigue corriendo; lo cambia
 * `sincronizar()`, nunca la tablet. Así el cobro, el ticket, los pagos por
 * partes y el corte ya existentes lo cobran sin enterarse de que es una
 * cancha.
 *
 * EL TIEMPO SE INYECTA (`ahora`, en milisegundos). En producción es
 * Date.now(); en las pruebas se le pasa la hora que haga falta, para probar
 * «pasaron dos horas» sin esperar dos horas.
 */

import { registrarSinFallar, vincularCuenta, anotarEventoCliente } from './clientes.js';
import { base, enTransaccion } from '../conexion.js';
import { anotarEvento } from './eventos.js';
import { leerAjuste, escribirAjuste } from './ajustes.js';
import { abrirCuenta, buscarCuenta, tocar, claveDeCuenta } from './cuentas.js';
import {
  normalizarConfig, cobroDeCancha, diaDeLaSemana, estadoDelReloj,
  ultimoAviso, siguienteAviso, choqueCon, palasFuera, pelotasFuera,
  textoDesglose, textoTiempoCobrado, textoHora, textoConfirmacion,
  textoCierre, problemaDeHorario,
} from '../../nucleo/canchas.js';
import { formatear } from '../../nucleo/dinero.js';

export const FAMILIA_CANCHA = 'canchas';
export const FAMILIA_RENTA = 'canchas-renta';

/*
 * EL DÍA DE LAS CANCHAS NO ACABA A MEDIANOCHE SI EL BAR CIERRA DESPUÉS.
 *
 * Con «Cierran: 2:00 de la madrugada» (cierra = 1560 minutos), lo que pasa a
 * las 0:40 del domingo sigue siendo LA NOCHE DEL SÁBADO: su fecha es la del
 * sábado y su minuto es 1480, no 40. Así la agenda del sábado llega hasta las
 * 2:00, la tarifa es la de sábado en la tarde, y «Jugar ahora» a las 0:40 no
 * inventa una reserva de las 8 de la mañana del domingo (que era lo que
 * pasaba). Es la misma idea del «día del negocio» de los turnos de caja.
 *
 * Con cierre a las 24:00 o antes, nada cambia.
 */
const minutoNatural = (ms) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };
const esMadrugada = (ms) => minutoNatural(ms) < leerConfig().cierra - 24 * 60;
const hoy = (ms = Date.now()) => {
  if (!esMadrugada(ms)) return new Date(ms).toLocaleDateString('sv-SE');
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1).toLocaleDateString('sv-SE');
};
const minutoDelDia = (ms) => minutoNatural(ms) + (esMadrugada(ms) ? 24 * 60 : 0);
const soloDigitos = (t) => String(t ?? '').replace(/\D/g, '');

const APARTADA = 'La cuenta de esta reserva está apartada en 📌 Por cobrar. Para moverle algo, primero revívela (Mesas → 📌 Por cobrar).';

/** ¿La cuenta de esta reserva está apartada («📌 Por cobrar»)? */
function cuentaApartada(cuentaId) {
  if (!cuentaId) return false;
  return Boolean(base().prepare(
    "SELECT 1 FROM cuentas WHERE id = ? AND estado = 'abierta' AND apartada IS NOT NULL"
  ).get(cuentaId));
}

function alto(mensaje) {
  const e = new Error(mensaje);
  e.statusCode = 400;
  return e;
}

/*
 * EL HORARIO. Fuera de él no se reserva ni se empieza a jugar. Antes, «Jugar
 * ahora» a las 0:10 (cierre a las 24:00) se recorría a la hora de abrir e
 * inventaba un juego de 8:00 a 9:00 que ya iba corriendo: «faltan 530 min»,
 * la cancha apartada en la mañana y la renta cobrada como «lo reservado».
 * El mensaje dice dónde se cambia, porque si el bar de verdad cierra de
 * madrugada lo que hay que mover es la hora de cierre, no la reserva.
 */
const horaDeCierre = (cfg) => textoCierre(cfg.cierra);
const dondeSeCambia = (cfg) => (cfg.cierra <= 24 * 60
  ? 'Si el bar cierra de madrugada, cámbialo en 🏆 Retas → ⚙️ Precios y reglas → «Cierran».'
  : 'El horario se cambia en 🏆 Retas → ⚙️ Precios y reglas.');

function exigirAbierto(cfg, minuto) {
  if (minuto >= cfg.abre && minuto < cfg.cierra) return;
  throw alto(`Las canchas están cerradas a esta hora: abren de ${textoHora(cfg.abre)} a ${horaDeCierre(cfg)}. ${dondeSeCambia(cfg)}`);
}

/** ¿Existe ese día en el calendario? «2027-02-30» pasa la forma, pero no existe. */
function fechaQueExiste(fecha) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha))) return false;
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(a, m - 1, d).toLocaleDateString('sv-SE') === fecha;
}

/* ── Configuración ─────────────────────────────────────────────────────── */

export function leerConfig() {
  const crudo = leerAjuste('canchas.config', '');
  let guardada = {};
  if (crudo) { try { guardada = JSON.parse(crudo); } catch { guardada = {}; } }
  return normalizarConfig(guardada);
}

export function guardarConfig({ config, usuario }) {
  // Un horario que se encima (más de 24 h entre abrir y cerrar) o que cierra
  // antes de abrir se rechaza con su explicación, en vez de guardarse y que
  // la agenda deje apartar la misma cancha dos veces a la misma hora.
  const problema = problemaDeHorario(config);
  if (problema) throw alto(problema);
  const limpia = normalizarConfig(config);
  escribirAjuste('canchas.config', JSON.stringify(limpia));
  anotarEvento({ tipo: 'canchas.config', usuario, detalle: { modo: limpia.modo, unidad: limpia.unidad } });
  return limpia;
}

export function canchasActivas() {
  return leerAjuste('canchas.activo', '1') === '1';
}

export function cambiarCanchasActivas({ activo, usuario }) {
  escribirAjuste('canchas.activo', activo ? '1' : '0');
  anotarEvento({ tipo: 'canchas.activo', usuario, detalle: { activo } });
  return canchasActivas();
}

/* ── Leer ──────────────────────────────────────────────────────────────── */

function fila(id) {
  return base().prepare('SELECT * FROM reservas_cancha WHERE id = ?').get(id);
}

function tramosDe(id) {
  return base().prepare(
    'SELECT cancha, desde_ms AS desde, hasta_ms AS hasta FROM tramos_cancha WHERE reserva_id = ? ORDER BY id'
  ).all(id);
}

/** Los precios con que empezaron; si todavía no empiezan, los de hoy. */
function configDe(f, cfg) {
  if (!f.config_usada) return cfg;
  try { return normalizarConfig(JSON.parse(f.config_usada)); } catch { return cfg; }
}

/** Minutos que lleva (o llevó) el reloj. */
export function minutosJugados(f, cfgHoy, ahora) {
  const cfg = configDe(f, cfgHoy);
  if (f.minutos_jugados != null) return f.minutos_jugados;
  if (f.empezo_ms == null) return 0;
  const hasta = f.termino_ms ?? ahora;
  let min = Math.max(0, Math.floor((hasta - f.empezo_ms) / 60000));
  // Con «seguir contando» apagado, el reloj se detiene en su hora.
  if (!cfg.seguirContando && f.fin != null) {
    const tope = Math.max(0, f.fin - minutoDelDia(f.empezo_ms));
    min = Math.min(min, tope);
  }
  return min;
}

/** Lo que cuesta esta reserva AHORA, según la configuración vigente. */
function cobroDe(f, cfgHoy, ahora) {
  if (!['jugando', 'terminada', 'cobrada'].includes(f.estado)) return null;
  // Las canchas de una reta o un torneo no se cobran como renta: cada quien
  // paga su reta o su inscripción.
  if (f.reta_id || f.torneo_id) return null;
  const cfg = configDe(f, cfgHoy);
  return cobroDeCancha(cfg, {
    dia: diaDeLaSemana(f.fecha),
    inicio: f.inicio,
    fin: f.fin,
    jugados: minutosJugados(f, cfg, ahora),
    empezo: f.empezo_ms != null ? minutoDelDia(f.empezo_ms) : f.inicio,
    promo: f.promo_pct ? { nombre: f.promo_nombre, pct: f.promo_pct } : null,
  });
}

function armar(f, cfg, ahora) {
  if (!f) return null;
  const r = {
    id: f.id, fecha: f.fecha, cancha: f.cancha, inicio: f.inicio, fin: f.fin,
    nombre: f.nombre, telefono: f.telefono, estado: f.estado,
    empezoMs: f.empezo_ms, terminoMs: f.termino_ms,
    cuentaId: f.cuenta_id, lineaId: f.linea_id,
    promo: f.promo_pct ? { nombre: f.promo_nombre, pct: f.promo_pct, motivo: f.promo_motivo } : null,
    palasPrestadas: f.palas_prestadas, palasRentadas: f.palas_rentadas, palasDevueltas: f.palas_devueltas,
    pelotasPrestadas: f.pelotas_prestadas, pelotasDevueltas: f.pelotas_devueltas,
    semanal: f.semanal === 1, serieId: f.serie_id ?? null, motivo: f.motivo, creadaPor: f.creada_nom, version: f.version,
    retaId: f.reta_id ?? null,
    torneoId: f.torneo_id ?? null,
    tramos: tramosDe(f.id),
  };
  // De su serie semanal, cuántas quedan después de ésta («y 5 semanas más»).
  if (f.serie_id && f.estado === 'reservada') {
    r.serieSiguen = base().prepare("SELECT COUNT(*) AS n FROM reservas_cancha WHERE serie_id = ? AND estado = 'reservada' AND fecha > ?").get(f.serie_id, f.fecha).n;
  }
  r.palasFuera = palasFuera(r);
  r.pelotasFuera = pelotasFuera(r);
  r.jugados = minutosJugados(f, cfg, ahora);
  if (f.estado === 'jugando') {
    // Con los precios y reglas con que EMPEZÓ (los mismos que usa el cobro):
    // si se apagaba «seguir contando» a medio juego, la pantalla decía
    // «detenido» y la cuenta seguía subiendo. Y si ya pasó la medianoche, el
    // minuto del día dio la vuelta a 0: se le suman las 24 h, o un juego que
    // lleva 40 min de tiempo extra salía como «faltan 1400 min».
    const pasoMedianoche = f.fecha < hoy(ahora) ? 24 * 60 : 0;
    r.reloj = estadoDelReloj(configDe(f, cfg), { fin: f.fin, ahora: minutoDelDia(ahora) + pasoMedianoche, jugados: r.jugados });
    r.ultimoAviso = ultimoAviso(cfg, r.jugados);
    r.siguienteAviso = siguienteAviso(cfg, r.jugados);
  }
  r.cobro = cobroDe(f, cfg, ahora);
  if (f.cuenta_id) {
    const c = buscarCuenta(f.cuenta_id);
    r.cuenta = c ? { id: c.id, nombre: c.nombre, estado: c.estado, total: c.totales.total, restante: c.totales.restante } : null;
  }
  return r;
}

export function buscarReserva(id, ahora = Date.now()) {
  return armar(fila(id), leerConfig(), ahora);
}

export function reservasDelDia(fecha, ahora = Date.now()) {
  const cfg = leerConfig();
  // «Hoy» incluye lo que empezó ayer y SIGUE jugando pasada la medianoche. Sin
  // eso la cancha se veía libre, pero «Jugar ahora» contestaba «está ocupada»
  // y nadie encontraba a quién terminarle el reloj.
  const deAyer = fecha === hoy(ahora)
    ? base().prepare("SELECT * FROM reservas_cancha WHERE fecha < ? AND estado = 'jugando' ORDER BY cancha, id").all(fecha)
    : [];
  return [...deAyer, ...base().prepare(
    'SELECT * FROM reservas_cancha WHERE fecha = ? ORDER BY inicio, cancha, id'
  ).all(fecha)].map((f) => armar(f, cfg, ahora));
}

/**
 * TODAS las palas y pelotas que están fuera del bar, de cualquier día.
 *
 * El botón de arranque y «quedan N palas» se calculaban con las reservas del
 * día que se estaba mirando: las que alguien se llevó ayer y no regresó no
 * contaban en ningún lado. El sábado decía «12 palas en el bar» con 4 en la
 * cajuela de alguien, y prestaba palas que no estaban.
 */
export function palasFueraDelBar(ahora = Date.now()) {
  const cfg = leerConfig();
  const quienes = base().prepare(`
    SELECT * FROM reservas_cancha
     WHERE palas_prestadas + palas_rentadas > palas_devueltas OR pelotas_prestadas > pelotas_devueltas
     ORDER BY fecha, id
  `).all().map((f) => armar(f, cfg, ahora));
  return {
    palas: quienes.reduce((s, r) => s + r.palasFuera, 0),
    pelotas: quienes.reduce((s, r) => s + r.pelotasFuera, 0),
    quienes,
  };
}

/** La reserva ligada a una cuenta, si la hay (para la franja dentro de Mesas). */
export function reservaDeCuenta(cuentaId, ahora = Date.now()) {
  const f = base().prepare(
    'SELECT * FROM reservas_cancha WHERE cuenta_id = ? ORDER BY id DESC LIMIT 1'
  ).get(cuentaId);
  return f ? armar(f, leerConfig(), ahora) : null;
}

/** Qué cuentas abiertas son de cancha, y cómo van: para las tarjetas de Mesas. */
export function marcasDeCuentas(ahora = Date.now()) {
  const cfg = leerConfig();
  const filas = base().prepare(`
    SELECT r.* FROM reservas_cancha r JOIN cuentas c ON c.id = r.cuenta_id
     WHERE c.estado = 'abierta' AND r.estado IN ('jugando','terminada')
  `).all();
  const marcas = {};
  for (const f of filas) {
    const r = armar(f, cfg, ahora);
    marcas[f.cuenta_id] = {
      reservaId: r.id, cancha: r.cancha, nombreCancha: cfg.canchas[r.cancha - 1]?.nombre ?? `Cancha ${r.cancha}`,
      estado: r.estado, reloj: r.reloj ?? null, palasFuera: r.palasFuera, pelotasFuera: r.pelotasFuera,
    };
  }
  return marcas;
}

/* ── Validaciones ──────────────────────────────────────────────────────── */

function exigirCancha(cfg, cancha) {
  const c = cfg.canchas[cancha - 1];
  if (!c) throw alto('Esa cancha no existe.');
  if (!c.activa) throw alto(`${c.nombre} está fuera de servicio. Se activa en Configurar.`);
  return c;
}

function exigirReserva(id, estados, { deReta = false } = {}) {
  const f = fila(id);
  if (!f) throw alto('Esa reserva ya no existe.');
  // Las canchas apartadas por una reta se manejan desde la reta.
  if (f.reta_id && !deReta) throw alto('Esa cancha es de una reta: se maneja desde 🏆 Retas.');
  if (f.torneo_id && !deReta) throw alto('Esa cancha es de un torneo: se maneja desde 🏅 Torneos.');
  if (estados && !estados.includes(f.estado)) {
    const dice = {
      reservada: 'todavía no empieza', jugando: 'está jugando', terminada: 'ya terminó',
      cobrada: 'ya se cobró', no_llego: 'se marcó como que no llegó', cancelada: 'está cancelada',
    };
    throw alto(`Esa reserva ${dice[f.estado] ?? f.estado}.`);
  }
  return f;
}

function exigirLibre({ id = null, fecha, cancha, inicio, fin }, ahora) {
  const otras = base().prepare(
    "SELECT * FROM reservas_cancha WHERE fecha = ? AND cancha = ? AND estado IN ('reservada','jugando')"
  ).all(fecha, cancha).map((f) => ({ ...f, id: f.id }));
  const ahoraMin = fecha === hoy(ahora) ? minutoDelDia(ahora) : null;
  const choque = choqueCon({ id, cancha, inicio, fin: fin ?? inicio + 60 }, otras, ahoraMin);
  if (choque) {
    const hasta = choque.fin == null ? 'tiempo libre' : textoHora(choque.fin);
    throw alto(`Esa hora choca con ${choque.nombre} (${textoHora(choque.inicio)}–${hasta}). Prueba otra cancha u otra hora.`);
  }
}

/* ── Reservar ──────────────────────────────────────────────────────────── */

export function crearReserva({ fecha, cancha, inicio, fin = null, nombre, telefono = '', semanal = false, semanas = null, usuario, ahora = Date.now() }) {
  const cfg = leerConfig();
  const limpio = String(nombre ?? '').trim().replace(/\s+/g, ' ');
  if (!limpio) throw alto('Escribe a nombre de quién es la reserva.');
  // Que el día exista: «2027-02-30» pasaba, y el cliente recibía por WhatsApp
  // una cancha para un día que no llega nunca.
  if (!fechaQueExiste(fecha)) throw alto('La fecha no es válida.');
  // Un día que ya pasó no se reserva: la cancha de ayer no se puede usar, y
  // la reserva quedaba en la agenda de ese día como «reservada» para siempre
  // (nadie la empieza: sólo se empieza el día que toca), y contaba en la
  // ficha del cliente como una reserva más. «Hoy» es el de la laptop
  // y el de la noche del bar: a las 0:40, con cierre a las 2:00, todavía es
  // la noche de ayer y se puede apartar lo que falta de ella.
  if (fecha < hoy(ahora)) {
    throw alto(`El ${fecha.split('-').reverse().join('/')} ya pasó: las canchas se reservan de hoy en adelante. Revisa la fecha.`);
  }
  cancha = Math.trunc(Number(cancha));
  inicio = Math.trunc(Number(inicio));
  fin = fin == null ? null : Math.trunc(Number(fin));
  exigirCancha(cfg, cancha);
  if (!Number.isFinite(inicio) || inicio < cfg.abre || inicio >= cfg.cierra) {
    throw alto(`Las canchas abren de ${textoHora(cfg.abre)} a ${horaDeCierre(cfg)}. ${dondeSeCambia(cfg)}`);
  }
  // Una salida que no es número (NaN) pasaba las dos comparaciones, se
  // guardaba como «tiempo libre» y, peor, no chocaba con nada: se podía
  // apartar encima de otra reserva.
  if (fin != null && (!Number.isFinite(fin) || fin <= inicio || fin > cfg.cierra)) {
    throw alto(`La hora de salida tiene que ser después de la de entrada y antes de las ${horaDeCierre(cfg)}.`);
  }

  // «Repetir cada semana»: cuántas semanas en total, contando ésta (de 2 a 26).
  // Sin número, 8: dos meses, que es lo que dura una clase o un grupo fijo
  // antes de que alguien pregunte si siguen.
  const veces = semanal ? Math.min(26, Math.max(2, Math.trunc(Number(semanas)) || 8)) : 1;

  return enTransaccion(() => {
    exigirLibre({ fecha, cancha, inicio, fin }, ahora);
    const meter = base().prepare(`
      INSERT INTO reservas_cancha (fecha, cancha, inicio, fin, nombre, telefono, telefono_clave, semanal, serie_id, creada_por, creada_nom)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const datos = [limpio, String(telefono ?? '').trim(), soloDigitos(telefono), semanal ? 1 : 0];
    const id = Number(meter.run(fecha, cancha, inicio, fin, ...datos, null, usuario?.id ?? null, usuario?.nombre ?? null).lastInsertRowid);
    // Quien reserva queda en Clientes (con su teléfono, si lo dio).
    anotarEventoCliente(registrarSinFallar({ nombre: limpio, telefono, origen: 'cancha' }), 'cancha', id, fecha);

    // Las semanas que siguen, mismo día y hora. La que choque con algo ya
    // apartado (un torneo, otra reserva) NO se crea y se avisa cuál fue:
    // mejor una semana sin cancha, dicha desde hoy, que una reserva encimada.
    const creadas = [fecha], saltadas = [];
    if (veces > 1) {
      base().prepare('UPDATE reservas_cancha SET serie_id = ? WHERE id = ?').run(id, id);
      const [a, m, d] = fecha.split('-').map(Number);
      for (let k = 1; k < veces; k++) {
        const otra = new Date(a, m - 1, d + 7 * k).toLocaleDateString('sv-SE');
        try { exigirLibre({ fecha: otra, cancha, inicio, fin }, ahora); } catch (e) { saltadas.push({ fecha: otra, porque: e.message }); continue; }
        meter.run(otra, cancha, inicio, fin, ...datos, id, usuario?.id ?? null, usuario?.nombre ?? null);
        creadas.push(otra);
      }
    }
    anotarEvento({ tipo: 'cancha.reservar', referencia: `reserva:${id}`, usuario,
      detalle: { fecha, cancha, inicio, fin, nombre: limpio, ...(veces > 1 ? { semanas: creadas.length, saltadas: saltadas.map((x) => x.fecha) } : {}) } });
    const r = buscarReserva(id, ahora);
    return veces > 1 ? { ...r, serie: { creadas, saltadas } } : r;
  });
}

/* ── Empezar a jugar ───────────────────────────────────────────────────── */

function nombreDeCuentaDe(cfg, cancha, nombre) {
  return `${cfg.canchas[cancha - 1]?.nombre ?? `Cancha ${cancha}`} · ${nombre}`;
}

function prestarEnFila(f, { palas = 0, rentadas = 0, pelotas = 0 }, cfg, usuario) {
  palas = Math.max(0, Math.trunc(Number(palas) || 0));
  rentadas = Math.max(0, Math.trunc(Number(rentadas) || 0));
  pelotas = Math.max(0, Math.trunc(Number(pelotas) || 0));
  if (rentadas && !cfg.rentaPalas) throw alto('La renta de palas está apagada. Se enciende en Configurar.');

  // No prestar palas que no hay: si el bar tiene 12 y 10 están fuera, sólo
  // quedan 2. Mejor saberlo en la tablet que en la cancha.
  const fuera = base().prepare(`
    SELECT COALESCE(SUM(palas_prestadas + palas_rentadas - palas_devueltas), 0) AS n
      FROM reservas_cancha WHERE palas_prestadas + palas_rentadas > palas_devueltas
      -- Las que no regresaron siguen fuera aunque la cuenta ya se haya cobrado:
      -- antes volvían a «haber» y se prestaban palas que no estaban (19 fuera, 12 prestadas más).
  `).get().n;
  const disponibles = cfg.palas - cfg.palasDanadas - fuera;
  if (palas + rentadas > disponibles) {
    throw alto(`Sólo quedan ${Math.max(0, disponibles)} palas en el bar.`);
  }

  base().prepare(`
    UPDATE reservas_cancha
       SET palas_prestadas = palas_prestadas + ?, palas_rentadas = palas_rentadas + ?,
           pelotas_prestadas = pelotas_prestadas + ?, version = version + 1
     WHERE id = ?
  `).run(palas, rentadas, pelotas, f.id);

  if (rentadas && f.cuenta_id) {
    // La cuenta tiene que seguir abierta: rentar palas a una reserva cuya
    // cuenta ya se cobró metía $80 en un ticket cerrado, que no caían en
    // ningún corte.
    const suCuenta = base().prepare('SELECT estado, apartada FROM cuentas WHERE id = ?').get(f.cuenta_id);
    if (suCuenta?.estado !== 'abierta') throw alto('La cuenta de esta reserva ya se cerró: la renta de palas anótala en una cuenta nueva en Mesas.');
    if (suCuenta.apartada) throw alto(APARTADA);
    // La renta de palas va en su propio renglón, a precio fijo: no cambia con el reloj.
    const ya = base().prepare(
      'SELECT id FROM lineas WHERE cuenta_id = ? AND familia = ? AND pagado = 0'
    ).get(f.cuenta_id, FAMILIA_RENTA);
    if (ya) {
      base().prepare('UPDATE lineas SET cant = cant + ?, comandada_cant = comandada_cant + ? WHERE id = ?').run(rentadas, rentadas, ya.id);
    } else {
      base().prepare(`
        INSERT INTO lineas (cuenta_id, producto_id, nombre, icono, familia, detalle, precio, cant, comandada_cant, anotada_por, anotada_nom)
        VALUES (?, NULL, 'Renta de pala', '🏓', ?, '', ?, ?, ?, ?, ?)
      `).run(f.cuenta_id, FAMILIA_RENTA, cfg.precioPala, rentadas, rentadas, usuario?.id ?? null, usuario?.nombre ?? null);
    }
    tocar(f.cuenta_id);
  }
  if (palas || rentadas || pelotas) {
    anotarEvento({ tipo: 'cancha.prestar', referencia: `reserva:${f.id}`, usuario, detalle: { palas, rentadas, pelotas } });
  }
}

export function empezar({ id, palas = 0, rentadas = 0, pelotas = 0, usuario, ahora = Date.now() }) {
  const cfg = leerConfig();
  return enTransaccion(() => {
    const f = exigirReserva(id, ['reservada']);
    exigirCancha(cfg, f.cancha);
    if (f.fecha !== hoy(ahora)) throw alto(`Esa reserva es del ${f.fecha.split('-').reverse().join('/')}: sólo se empieza el día que toca.`);
    const ahoraMin = minutoDelDia(ahora);
    exigirAbierto(cfg, ahoraMin);
    const ocupada = base().prepare(
      "SELECT nombre FROM reservas_cancha WHERE cancha = ? AND estado = 'jugando' AND id <> ?"
    ).get(f.cancha, id);
    if (ocupada) throw alto(`${cfg.canchas[f.cancha - 1].nombre} está ocupada por ${ocupada.nombre}. Pásalos a otra cancha primero.`);
    // Empezar ANTES de su hora ocupa la cancha desde ya: no puede ser encima de
    // quien la tiene apartada ahora (otra reserva, una reta, un torneo). Antes
    // sólo se revisaba quién estaba «jugando», y la reta —que no marca sus
    // canchas jugando— o el cliente de las 6 que aún no llegaba se quedaban
    // sin cancha mientras el reloj de otro corría en ella.
    if (ahoraMin < f.inicio) {
      const otras = base().prepare(
        "SELECT * FROM reservas_cancha WHERE fecha = ? AND cancha = ? AND estado IN ('reservada','jugando') AND id <> ?"
      ).all(f.fecha, f.cancha, id);
      const choque = choqueCon({ cancha: f.cancha, inicio: ahoraMin, fin: f.inicio }, otras, ahoraMin);
      if (choque) {
        throw alto(`Todavía no es su hora (${textoHora(f.inicio)}): antes, ${cfg.canchas[f.cancha - 1].nombre} es de ${choque.nombre} (${textoHora(choque.inicio)}–${choque.fin == null ? 'tiempo libre' : textoHora(choque.fin)}). Espera a su hora o pásalos a otra cancha libre.`);
      }
    }

    let { cuenta } = abrirCuenta({ nombre: nombreDeCuentaDe(cfg, f.cancha, f.nombre), usuario });
    // Otra «Ana» terminó en esta cancha y sigue con su cuenta abierta: la Ana
    // que llega ahora NO es ella. Compartían cuenta, con dos rentas, y la
    // primera no podía pagar («siguen jugando»). Se le abre la suya, con la hora.
    const deOtra = base().prepare(
      "SELECT 1 FROM reservas_cancha WHERE cuenta_id = ? AND id <> ? AND estado IN ('jugando','terminada')"
    ).get(cuenta.id, id);
    if (deOtra) {
      ({ cuenta } = abrirCuenta({ nombre: `${nombreDeCuentaDe(cfg, f.cancha, f.nombre)} (${textoHora(minutoDelDia(ahora))})`, usuario }));
    }
    if (!f.reta_id && !f.torneo_id) {
      const cli = registrarSinFallar({ nombre: f.nombre, telefono: f.telefono, origen: 'cancha' });
      vincularCuenta(cli, cuenta.id);
      anotarEventoCliente(cli, 'cancha', f.id, f.fecha);
    }
    // El renglón de la cancha nunca va a la comanda de barra: nace «ya mandado».
    const l = base().prepare(`
      INSERT INTO lineas (cuenta_id, producto_id, nombre, icono, familia, detalle, precio, cant, comandada_cant, anotada_por, anotada_nom)
      VALUES (?, NULL, ?, '🏓', ?, '', 0, 1, 1, ?, ?)
    `).run(cuenta.id, nombreDeCuentaDe(cfg, f.cancha, 'renta'), FAMILIA_CANCHA, usuario?.id ?? null, usuario?.nombre ?? null);

    base().prepare(`
      UPDATE reservas_cancha
         SET estado = 'jugando', empezo_ms = ?, cuenta_id = ?, linea_id = ?,
             config_usada = ?, version = version + 1
       WHERE id = ?
    `).run(ahora, cuenta.id, Number(l.lastInsertRowid), JSON.stringify(cfg), id);

    prestarEnFila(fila(id), { palas, rentadas, pelotas }, cfg, usuario);
    anotarEvento({ tipo: 'cancha.empezar', referencia: `reserva:${id}`, usuario, detalle: { cuentaId: cuenta.id } });
    sincronizar(id, ahora);
    return buscarReserva(id, ahora);
  });
}

/** «Jugar ahora»: sin reserva previa, desde ya, con hora de fin o en tiempo libre. */
export function jugarAhora({ cancha, nombre, telefono = '', duracion = null, palas = 0, rentadas = 0, pelotas = 0, usuario, ahora = Date.now() }) {
  const cfg = leerConfig();
  // Empieza AHORA o no empieza: recorrerlo a la hora de abrir inventaba una
  // reserva de 8:00 a 9:00 con el reloj ya corriendo (ver exigirAbierto).
  const inicio = minutoDelDia(ahora);
  exigirAbierto(cfg, inicio);
  const fin = duracion == null ? null : Math.min(cfg.cierra, inicio + Math.trunc(Number(duracion)));
  return enTransaccion(() => {
    const r = crearReserva({ fecha: hoy(ahora), cancha, inicio, fin, nombre, telefono, usuario, ahora });
    return empezar({ id: r.id, palas, rentadas, pelotas, usuario, ahora });
  });
}

/* ── Mientras juegan ───────────────────────────────────────────────────── */

export function prestar({ id, palas = 0, rentadas = 0, pelotas = 0, usuario, ahora = Date.now() }) {
  const cfg = leerConfig();
  return enTransaccion(() => {
    const f = exigirReserva(id, ['jugando', 'terminada']);
    prestarEnFila(f, { palas, rentadas, pelotas }, cfg, usuario);
    return buscarReserva(id, ahora);
  });
}

export function devolver({ id, palas = 0, pelotas = 0, usuario, ahora = Date.now() }) {
  return enTransaccion(() => {
    const f = exigirReserva(id, null, { deReta: true });
    const r = armar(f, leerConfig(), ahora);
    palas = Math.min(r.palasFuera, Math.max(0, Math.trunc(Number(palas) || 0)));
    pelotas = Math.min(r.pelotasFuera, Math.max(0, Math.trunc(Number(pelotas) || 0)));
    base().prepare(`
      UPDATE reservas_cancha
         SET palas_devueltas = palas_devueltas + ?, pelotas_devueltas = pelotas_devueltas + ?, version = version + 1
       WHERE id = ?
    `).run(palas, pelotas, id);
    anotarEvento({ tipo: 'cancha.devolver', referencia: `reserva:${id}`, usuario, detalle: { palas, pelotas } });
    return buscarReserva(id, ahora);
  });
}

export function alargar({ id, minutos = 30, usuario, ahora = Date.now() }) {
  const cfg = leerConfig();
  return enTransaccion(() => {
    const f = exigirReserva(id, ['reservada', 'jugando']);
    if (f.fin == null) throw alto('Juegan en tiempo libre: el reloj ya cuenta todo lo que jueguen.');
    // Sólo se alarga. Con minutos negativos la salida quedaba ANTES de la
    // entrada (de 18:00 a 17:30): la cancha se veía libre, el reloj marcaba
    // tiempo extra desde antes de empezar y la renta se cobraba como libre.
    const mas = Math.trunc(Number(minutos) || 30);
    if (!(mas > 0)) throw alto('Sólo se puede alargar: escribe cuántos minutos más.');
    const nuevoFin = f.fin + mas;
    if (nuevoFin > cfg.cierra) throw alto(`Las canchas cierran a las ${horaDeCierre(cfg)}. ${dondeSeCambia(cfg)}`);
    exigirLibre({ id, fecha: f.fecha, cancha: f.cancha, inicio: f.fin, fin: nuevoFin }, ahora);
    base().prepare('UPDATE reservas_cancha SET fin = ?, version = version + 1 WHERE id = ?').run(nuevoFin, id);
    anotarEvento({ tipo: 'cancha.alargar', referencia: `reserva:${id}`, usuario, detalle: { fin: nuevoFin } });
    sincronizar(id, ahora);
    return buscarReserva(id, ahora);
  });
}

/**
 * Pasar a otra cancha. Si están jugando, el reloj NO se reinicia: se anota
 * el tramo jugado en la cancha vieja y siguen en la misma cuenta.
 */
export function mover({ id, cancha, usuario, ahora = Date.now() }) {
  const cfg = leerConfig();
  cancha = Math.trunc(Number(cancha));
  return enTransaccion(() => {
    const f = exigirReserva(id, ['reservada', 'jugando']);
    if (cancha === f.cancha) throw alto('Ya están en esa cancha.');
    exigirCancha(cfg, cancha);

    if (f.estado === 'jugando') {
      const ocupada = base().prepare(
        "SELECT nombre FROM reservas_cancha WHERE cancha = ? AND estado = 'jugando'"
      ).get(cancha);
      if (ocupada) throw alto(`${cfg.canchas[cancha - 1].nombre} está ocupada por ${ocupada.nombre}.`);
      const desde = Math.max(minutoDelDia(ahora), f.inicio);
      exigirLibre({ id, fecha: f.fecha, cancha, inicio: desde, fin: Math.max(f.fin ?? 0, desde + 30) }, ahora);
      const ultimo = base().prepare('SELECT MAX(hasta_ms) AS m FROM tramos_cancha WHERE reserva_id = ?').get(id).m;
      base().prepare('INSERT INTO tramos_cancha (reserva_id, cancha, desde_ms, hasta_ms) VALUES (?, ?, ?, ?)')
        .run(id, f.cancha, ultimo ?? f.empezo_ms, ahora);
    } else {
      exigirLibre({ id, fecha: f.fecha, cancha, inicio: f.inicio, fin: f.fin }, ahora);
    }

    base().prepare('UPDATE reservas_cancha SET cancha = ?, version = version + 1 WHERE id = ?').run(cancha, id);

    if (f.cuenta_id) {
      // La cuenta cambia de nombre con la cancha, para que en Mesas se lea dónde están.
      const nombre = nombreDeCuentaDe(cfg, cancha, f.nombre);
      try {
        base().prepare("UPDATE cuentas SET nombre = ?, nombre_clave = ? WHERE id = ? AND estado = 'abierta'")
          .run(nombre, claveDeCuenta(nombre), f.cuenta_id);
      } catch { /* ya hay otra cuenta con ese nombre: se queda el nombre viejo */ }
    }
    anotarEvento({ tipo: 'cancha.mover', referencia: `reserva:${id}`, usuario, detalle: { de: f.cancha, a: cancha } });
    sincronizar(id, ahora);
    return buscarReserva(id, ahora);
  });
}

/**
 * Cambiar de día o de hora una reserva que todavía no empieza. Dura lo mismo
 * que duraba. Antes había que cancelarla y hacerla otra vez, y la cancelada
 * le quedaba al cliente en su historial como si hubiera faltado.
 */
export function reprogramar({ id, fecha, inicio, cancha = null, usuario, ahora = Date.now() }) {
  const cfg = leerConfig();
  return enTransaccion(() => {
    const f = exigirReserva(id, ['reservada']);
    if (f.reta_id || f.torneo_id) throw alto('Esa hora es de una reta o un torneo: se cambia desde ahí.');
    fecha = fecha ?? f.fecha;
    const d = new Date(`${fecha}T12:00:00`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha)) || Number.isNaN(d.getTime()) || d.toLocaleDateString('sv-SE') !== fecha) {
      throw alto('Esa fecha no existe.');
    }
    if (fecha < hoy(ahora)) throw alto('Ese día ya pasó.');
    inicio = Math.trunc(Number(inicio));
    cancha = cancha == null ? f.cancha : Math.trunc(Number(cancha));
    exigirCancha(cfg, cancha);
    const fin = f.fin == null ? null : inicio + (f.fin - f.inicio);
    if (!Number.isFinite(inicio) || inicio < cfg.abre || inicio >= cfg.cierra || (fin != null && fin > cfg.cierra)) {
      throw alto(`Las canchas abren de ${textoHora(cfg.abre)} a ${textoHora(cfg.cierra)}, y esa reserva dura ${f.fin == null ? 'tiempo libre' : `${f.fin - f.inicio} min`}.`);
    }
    if (fecha === f.fecha && inicio === f.inicio && cancha === f.cancha) throw alto('Ya está a esa hora y en esa cancha.');
    exigirLibre({ id, fecha, cancha, inicio, fin }, ahora);
    base().prepare('UPDATE reservas_cancha SET fecha = ?, inicio = ?, fin = ?, cancha = ?, version = version + 1 WHERE id = ?')
      .run(fecha, inicio, fin, cancha, id);
    anotarEvento({ tipo: 'cancha.reprogramar', referencia: `reserva:${id}`, usuario,
      detalle: { de: { fecha: f.fecha, inicio: f.inicio, cancha: f.cancha }, a: { fecha, inicio, cancha } } });
    return buscarReserva(id, ahora);
  });
}

export function ponerPromo({ id, nombre = null, pct = null, motivo = '', usuario, ahora = Date.now() }) {
  return enTransaccion(() => {
    const antes = exigirReserva(id, ['reservada', 'jugando', 'terminada']);
    // La renta de una cuenta apartada es parte de lo que se debe: una promo
    // ahí cambiaría la deuda sin que nadie la reviviera.
    if (cuentaApartada(antes.cuenta_id)) throw alto(APARTADA);
    // Si la renta ya se pagó, una cortesía ya no regala nada: el dinero entró.
    // Se aceptaba, y el corte de canchas reportaba un regalo que no existió.
    const pagada = antes.linea_id ? base().prepare('SELECT pagado FROM lineas WHERE id = ?').get(antes.linea_id) : null;
    if (pagada?.pagado) throw alto('La renta de esta cancha ya se cobró. Para regalarla, primero anula ese pago en su cuenta.');
    if (pct == null) {
      base().prepare('UPDATE reservas_cancha SET promo_nombre = NULL, promo_pct = NULL, promo_motivo = NULL, version = version + 1 WHERE id = ?').run(id);
      anotarEvento({ tipo: 'cancha.promo.quitar', referencia: `reserva:${id}`, usuario });
    } else {
      const p = Math.trunc(Number(pct));
      if (!(p >= 1 && p <= 100)) throw alto('El porcentaje va de 1 a 100.');
      const m = String(motivo ?? '').trim();
      if (!m) throw alto('Falta el motivo: sin motivo no se aplica una cortesía.');
      base().prepare('UPDATE reservas_cancha SET promo_nombre = ?, promo_pct = ?, promo_motivo = ?, version = version + 1 WHERE id = ?')
        .run(String(nombre ?? 'Promoción').trim().slice(0, 40), p, m, id);
      anotarEvento({ tipo: 'cancha.promo', referencia: `reserva:${id}`, usuario, detalle: { nombre, pct: p, motivo: m } });
    }
    sincronizar(id, ahora);
    // Un abono a cuenta (pago por cantidad) no marca el renglón como pagado,
    // así que la revisión de arriba no lo ve. Si con la cortesía la cuenta
    // queda pagada de más —o justo pagada sin haberse cerrado—, ya no hay
    // forma de cerrarla: «Cobrar» dice que no hay nada que cobrar y «Cerrar
    // de cortesía» que todavía debe. Se detiene aquí (la transacción deshace
    // la cortesía) y se dice qué hacer.
    if (antes.cuenta_id) {
      const t = buscarCuenta(antes.cuenta_id)?.totales;
      if (t && t.pagado > 0 && t.restante <= 0) {
        throw alto(`Esta cuenta ya tiene ${formatear(t.pagado)} abonados: con esa cortesía quedaría pagada de más y no se podría cerrar. Primero anula ese pago en su cuenta y luego aplica la cortesía.`);
      }
    }
    return buscarReserva(id, ahora);
  });
}

export function terminar({ id, usuario, ahora = Date.now() }) {
  const cfg = leerConfig();
  return enTransaccion(() => {
    const f = exigirReserva(id, ['jugando']);
    // Se congelan los minutos: el cobro ya no cambia aunque se cobre al rato.
    const jugados = minutosJugados({ ...f, termino_ms: ahora }, cfg, ahora);
    const ultimo = base().prepare('SELECT MAX(hasta_ms) AS m FROM tramos_cancha WHERE reserva_id = ?').get(id).m;
    if (ultimo != null) {
      base().prepare('INSERT INTO tramos_cancha (reserva_id, cancha, desde_ms, hasta_ms) VALUES (?, ?, ?, ?)')
        .run(id, f.cancha, ultimo, ahora);
    }
    base().prepare(`
      UPDATE reservas_cancha SET estado = 'terminada', termino_ms = ?, minutos_jugados = ?, version = version + 1
       WHERE id = ?
    `).run(ahora, jugados, id);
    anotarEvento({ tipo: 'cancha.terminar', referencia: `reserva:${id}`, usuario, detalle: { jugados } });
    sincronizar(id, ahora);
    return buscarReserva(id, ahora);
  });
}

export function noLlego({ id, usuario, ahora = Date.now() }) {
  exigirReserva(id, ['reservada']);
  base().prepare("UPDATE reservas_cancha SET estado = 'no_llego', version = version + 1 WHERE id = ?").run(id);
  anotarEvento({ tipo: 'cancha.no_llego', referencia: `reserva:${id}`, usuario });
  return buscarReserva(id, ahora);
}

export function cancelar({ id, motivo = '', serie = false, usuario, ahora = Date.now() }) {
  const f = exigirReserva(id, ['reservada']);
  const m = String(motivo ?? '').trim();
  if (!m) throw alto('Escribe por qué se cancela.');
  return enTransaccion(() => {
    base().prepare("UPDATE reservas_cancha SET estado = 'cancelada', motivo = ?, version = version + 1 WHERE id = ?").run(m, id);
    // «Ésta y las que siguen»: el resto de la serie semanal, de esta fecha en adelante.
    let tambien = 0;
    if (serie && f.serie_id) {
      tambien = base().prepare(`
        UPDATE reservas_cancha SET estado = 'cancelada', motivo = ?, version = version + 1
         WHERE serie_id = ? AND estado = 'reservada' AND fecha > ?`).run(m, f.serie_id, f.fecha).changes;
    }
    anotarEvento({ tipo: 'cancha.cancelar', referencia: `reserva:${id}`, usuario, detalle: { motivo: m, ...(tambien ? { deLaSerie: tambien } : {}) } });
    return { ...buscarReserva(id, ahora), canceladasDeLaSerie: tambien };
  });
}

/* ── El renglón de la cuenta ───────────────────────────────────────────── */

/**
 * Pone el precio del renglón 🏓 al día. Devuelve true si cambió.
 * Una cortesía del 100% se marca como cortesía del renglón (se ve en el
 * ticket y en el corte con su motivo); un porcentaje baja el precio y lo
 * explica en el detalle.
 */
export function sincronizar(id, ahora = Date.now()) {
  const f = fila(id);
  if (!f || !f.linea_id) return false;
  // Apartada en «📌 Por cobrar»: la renta se quedó con el precio del día en
  // que se apartó. Si cambian las tarifas mientras tanto, lo que debe no se
  // mueve; al revivirla se cobra como cualquier cuenta terminada.
  if (cuentaApartada(f.cuenta_id)) return false;
  const l = base().prepare('SELECT * FROM lineas WHERE id = ?').get(f.linea_id);
  if (!l || l.pagado) return false;

  const cfg = leerConfig();
  const k = cobroDe(f, cfg, ahora);
  if (!k) return false;


  const cortesia = f.promo_pct === 100;
  const precio = cortesia ? k.bruto : k.total;
  const nombre = `${cfg.canchas[f.cancha - 1]?.nombre ?? `Cancha ${f.cancha}`} · ${textoTiempoCobrado(k)}`;
  const partes = [`Se cobra ${k.porQue}`, textoDesglose(k, formatear)];
  if (f.promo_pct && !cortesia) partes.push(`${f.promo_nombre} −${f.promo_pct}% (${f.promo_motivo})`);
  if (f.estado === 'jugando') partes.push('el reloj sigue corriendo');
  const detalle = partes.join(' · ');
  const motivo = cortesia ? `${f.promo_nombre}: ${f.promo_motivo}` : null;

  // Lo que se cobra: el precio, o que pase a ser (o deje de ser) cortesía.
  const cambiaElCobro = l.precio !== precio || l.cortesia !== (cortesia ? 1 : 0);
  if (!cambiaElCobro && l.nombre === nombre && l.detalle === detalle
      && (l.cortesia_motivo ?? null) === motivo) {
    return false;
  }
  base().prepare(`
    UPDATE lineas SET precio = ?, nombre = ?, detalle = ?, cortesia = ?, cortesia_motivo = ? WHERE id = ?
  `).run(precio, nombre, detalle, cortesia ? 1 : 0, motivo, l.id);
  // La versión de la cuenta sube SÓLO si cambió lo que se cobra. En tiempo
  // libre o en tiempo extra el detalle dice «lo jugado (1 h 23 min)» y cambia
  // cada minuto: con cada cambio subía la versión, y el mesero que quitaba
  // una cerveza de esa cuenta se topaba con «esta cuenta cambió» sin que
  // nadie la hubiera tocado. El texto nuevo se guarda igual (y se avisa a las
  // tablets, que lo vuelven a pedir), pero no choca con nadie.
  if (cambiaElCobro) tocar(f.cuenta_id);
  return true;
}

/**
 * Lo que corre cada minuto en el servidor: pone al día el precio de las
 * canchas en juego y dice qué avisos nuevos hay que dar. Devuelve las
 * cuentas que cambiaron (para avisar a las tablets) y los avisos.
 */
export function revisarRelojes(ahora = Date.now()) {
  const cfg = leerConfig();
  const cambiaron = [];
  const avisos = [];
  const jugando = base().prepare("SELECT * FROM reservas_cancha WHERE estado = 'jugando' AND reta_id IS NULL AND torneo_id IS NULL").all();
  for (const f of jugando) {
    if (sincronizar(f.id, ahora)) cambiaron.push(f.cuenta_id);
    const jug = minutosJugados(f, cfg, ahora);
    const marca = ultimoAviso(cfg, jug);
    if (marca == null) continue;
    let dados = [];
    try { dados = JSON.parse(f.avisos_dados); } catch { dados = []; }
    if (dados.includes(marca)) continue;
    dados.push(marca);
    base().prepare('UPDATE reservas_cancha SET avisos_dados = ? WHERE id = ?').run(JSON.stringify(dados), f.id);
    avisos.push({ reservaId: f.id, cancha: f.cancha, nombre: f.nombre, minutos: marca });
  }
  return { cambiaron, avisos };
}

/* ── Cobro ─────────────────────────────────────────────────────────────── */

/**
 * Antes de cobrar una cuenta de cancha: que ya hayan terminado de jugar
 * (si no, el reloj seguiría cobrando después de cerrar el ticket) y que el
 * renglón tenga el precio final.
 */
export function antesDeCobrar(cuentaId, ahora = Date.now()) {
  const jugando = base().prepare(
    "SELECT nombre FROM reservas_cancha WHERE cuenta_id = ? AND estado = 'jugando'"
  ).get(cuentaId);
  if (jugando) {
    throw alto('Siguen jugando: primero toca «Terminaron de jugar» para que el reloj se detenga.');
  }
  const ids = base().prepare(
    "SELECT id FROM reservas_cancha WHERE cuenta_id = ? AND estado = 'terminada'"
  ).all(cuentaId);
  for (const { id } of ids) sincronizar(id, ahora);
}

/** Cuando la cuenta quedó cobrada, sus reservas también. */
export function despuesDeCobrar(cuentaId) {
  const c = base().prepare('SELECT estado FROM cuentas WHERE id = ?').get(cuentaId);
  if (c?.estado !== 'cobrada') return;
  base().prepare(
    "UPDATE reservas_cancha SET estado = 'cobrada', version = version + 1 WHERE cuenta_id = ? AND estado = 'terminada'"
  ).run(cuentaId);
}

/**
 * Antes de CANCELAR una cuenta en Mesas: si es de una cancha que sigue en
 * juego, no se puede. La cuenta desaparecía y la cancha se quedaba «ocupada»
 * con un reloj que ya no le cobraba a nadie.
 */
export function antesDeCancelarCuenta(cuentaId) {
  const jugando = base().prepare(
    "SELECT nombre FROM reservas_cancha WHERE cuenta_id = ? AND estado = 'jugando'"
  ).get(cuentaId);
  if (jugando) throw alto('Esta cuenta es de una cancha que sigue en juego: primero toca «Terminaron de jugar» en 🏓 Canchas.');
}

/** Cancelada la cuenta, sus reservas ya terminadas se cierran con ese motivo. */
export function despuesDeCancelarCuenta(cuentaId, motivo = '') {
  base().prepare(`
    UPDATE reservas_cancha SET estado = 'cancelada', motivo = ?, version = version + 1
     WHERE cuenta_id = ? AND estado = 'terminada'
  `).run(`Se canceló su cuenta: ${String(motivo ?? '').trim()}`.slice(0, 200), cuentaId);
}

/** Se anuló el pago y la cuenta volvió a abrirse: la reserva vuelve a deber. */
export function despuesDeAnularPago(cuentaId) {
  const c = base().prepare('SELECT estado FROM cuentas WHERE id = ?').get(cuentaId);
  if (c?.estado !== 'abierta') return;
  base().prepare(`
    UPDATE reservas_cancha SET estado = 'terminada', version = version + 1
     WHERE cuenta_id = ? AND estado = 'cobrada' AND reta_id IS NULL AND torneo_id IS NULL
  `).run(cuentaId);
}

/** Sólo los últimos 4 del teléfono, para quien no es de caja. */
export function sinTelefono(r) {
  if (!r || !r.telefono) return r;
  const d = String(r.telefono).replace(/\D/g, '');
  return { ...r, telefono: d.length >= 4 ? `…${d.slice(-4)}` : null };
}

/* ── Clientes frecuentes ───────────────────────────────────────────────── */

/** Al escribir el teléfono: quién es, cuántas veces ha venido y si suele faltar. */
export function clientePorTelefono(telefono) {
  const clave = soloDigitos(telefono);
  if (clave.length < 7) return null;
  const filas = base().prepare(
    'SELECT nombre, fecha, estado FROM reservas_cancha WHERE telefono_clave = ? ORDER BY fecha DESC, id DESC'
  ).all(clave);
  if (!filas.length) return null;
  return {
    nombre: filas[0].nombre,
    veces: filas.filter((f) => ['jugando', 'terminada', 'cobrada'].includes(f.estado)).length,
    noLlego: filas.filter((f) => f.estado === 'no_llego').length,
    ultima: filas[0].fecha,
  };
}

/* ── La semana ─────────────────────────────────────────────────────────── */

/** Minutos ocupados por cancha y por día, de lunes a domingo, para la vista semanal. */
export function semana(lunes, ahora = Date.now()) {
  const cfg = leerConfig();
  const [a, m, d] = String(lunes).split('-').map(Number);
  const dias = [];
  for (let k = 0; k < 7; k++) {
    const fecha = new Date(a, m - 1, d + k).toLocaleDateString('sv-SE');
    const filas = base().prepare(
      "SELECT * FROM reservas_cancha WHERE fecha = ? AND estado IN ('reservada','jugando','terminada','cobrada')"
    ).all(fecha);
    const porCancha = cfg.canchas.map((_, i) => {
      const deEsta = filas.filter((f) => f.cancha === i + 1);
      const horas = Array(Math.ceil((cfg.cierra - cfg.abre) / 60)).fill(false);
      let minutos = 0;
      for (const f of deEsta) {
        const fin = f.fin ?? (f.inicio + Math.max(60, minutosJugados(f, cfg, ahora)));
        minutos += fin - f.inicio;
        for (let t = f.inicio; t < fin; t += 60) {
          const idx = Math.floor((t - cfg.abre) / 60);
          if (idx >= 0 && idx < horas.length) horas[idx] = true;
        }
      }
      return { minutos, reservas: deEsta.length, horas };
    });
    dias.push({ fecha, porCancha });
  }
  return { abre: cfg.abre, cierra: cfg.cierra, dias };
}

/* ── El corte ──────────────────────────────────────────────────────────── */

/** Lo de canchas que va en el corte de un día. */
export function resumenCanchas(fecha, ahora = Date.now()) {
  const lista = reservasDelDia(fecha, ahora);
  const usadas = lista.filter((r) => ['jugando', 'terminada', 'cobrada'].includes(r.estado));
  return {
    usos: usadas.length,
    minutos: usadas.reduce((s, r) => s + r.jugados, 0),
    cobrado: usadas.filter((r) => r.estado === 'cobrada').reduce((s, r) => s + (r.cobro?.total ?? 0), 0),
    porCobrar: usadas.filter((r) => r.estado !== 'cobrada').reduce((s, r) => s + (r.cobro?.total ?? 0), 0),
    cortesias: usadas.filter((r) => r.promo).map((r) => ({
      nombre: r.nombre, promo: r.promo.nombre, pct: r.promo.pct, motivo: r.promo.motivo, descuento: r.cobro?.descuento ?? 0,
    })),
    noLlegaron: lista.filter((r) => r.estado === 'no_llego').map((r) => r.nombre),
    palasFuera: base().prepare(`
      SELECT id, nombre, cancha, palas_prestadas + palas_rentadas - palas_devueltas AS palas,
             pelotas_prestadas - pelotas_devueltas AS pelotas
        FROM reservas_cancha
       WHERE palas_prestadas + palas_rentadas > palas_devueltas OR pelotas_prestadas > pelotas_devueltas
    `).all(),
  };
}

/** El texto para pegar en WhatsApp. */
export function mensajeConfirmacion(id) {
  const f = fila(id);
  if (!f) throw alto('Esa reserva ya no existe.');
  const cfg = leerConfig();
  return textoConfirmacion({
    negocio: leerAjuste('negocio.nombre', 'ONCE Social Lounge'),
    cancha: cfg.canchas[f.cancha - 1]?.nombre ?? `Cancha ${f.cancha}`,
    fecha: f.fecha, inicio: f.inicio, fin: f.fin, nombre: f.nombre,
  });
}

export { hoy as hoyCanchas, minutoDelDia };
