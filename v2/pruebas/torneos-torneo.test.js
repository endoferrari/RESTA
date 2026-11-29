/**
 * PRUEBAS · UN TORNEO, DE LA INSCRIPCIÓN AL COBRO
 * ─────────────────────────────────────────────────────────────────────────────
 * Con la base de verdad: armarlo, pegar las 20 parejas del Fall Brawl,
 * repartir grupos, abrirles cuenta, cobrar y ver que cuadren las cuentas.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CARPETA = mkdtempSync(join(tmpdir(), 'resta-torneos-'));
process.env.RESTA_DATOS = CARPETA;

let abrirBase, cerrarBase, T, C, cuentas, cobro, CAJA;
const h = (hh, mm = 0) => hh * 60 + mm;

const PAREJAS = [
  'Mariana Ruiz y Arturo Cordera', 'Majo Vega y Isaac Luz', 'Jannet Justo y Chencho', 'Kléber y Julieta',
  'Paty y Gordo', 'Ana y Rubén', 'Sab y Jairo', 'Lupita y Marco', 'Dahm y Vladimir', 'Iván y JR',
  'Carlos Luna y Mimi', 'Lalo y Noé', 'Abel y GCO', 'Chemy y Fer', 'Toño y Lety', 'Rocío y Pepe',
  'Beto y Sandra', 'Raúl y Elena', 'Hugo y Vero', 'Memo y Caro',
].map((p, i) => `${i + 1}. ${p}`).join('\n');

before(async () => {
  ({ abrirBase, cerrarBase } = await import('../datos/conexion.js'));
  T = await import('../datos/repos/torneos.js');
  C = await import('../datos/repos/canchas.js');
  cuentas = await import('../datos/repos/cuentas.js');
  cobro = await import('../datos/repos/cobro.js');
  const { crearUsuario } = await import('../datos/repos/usuarios.js');
  abrirBase({ silencioso: true });
  CAJA = crearUsuario({ nombre: 'Caja', pin: '2222', rol: 'caja' });
});

after(() => { cerrarBase(); rmSync(CARPETA, { recursive: true, force: true }); });

let t;

test('crear el torneo con sábado y domingo', () => {
  t = T.crearTorneo({ nombre: 'Fall Brawl', categoria: 'Mixto', fecha1: '2026-12-12', inicio1: h(16), minutos1: 20,
    fecha2: '2026-12-13', inicio2: h(10), minutos2: 25, canchas: [1, 2, 3], maxParejas: 20, cuota: 120000, usuario: CAJA });
  assert.equal(t.estado, 'inscripcion');
  assert.equal(t.inscritas, 0);
  // Sin parejas todavía, ya dice cómo quedaría con el cupo lleno.
  assert.equal(t.estructuraLleno.elegida.grupos, 4);
  assert.equal(t.estructuraLleno.elegida.turnos, 14);
  assert.equal(t.dineroLleno.ingresos, 2400000);
});

test('no deja crear un torneo con las copas antes que los grupos', () => {
  assert.throws(() => T.crearTorneo({ nombre: 'X', fecha1: '2026-12-12', fecha2: '2026-12-11', usuario: CAJA }), /antes que los grupos/);
});

test('pegar la lista inscribe las 20 parejas y no repite', () => {
  const r = T.agregarParejas({ id: t.id, texto: PAREJAS, usuario: CAJA });
  assert.equal(r.agregadas.length, 20);
  assert.equal(r.torneo.inscritas, 20);
  const otra = T.agregarParejas({ id: t.id, texto: 'Arturo Cordera y Mariana Ruiz\nNueva y Pareja', usuario: CAJA });
  assert.deepEqual(otra.repetidas, ['Arturo Cordera y Mariana Ruiz']);   // al revés también es la misma
  assert.deepEqual(otra.sinCupo, ['Nueva y Pareja']);
});

test('los grupos salen de 5 y parejos en nivel', () => {
  let x = T.buscarTorneo(t.id);
  x.parejas.slice(0, 4).forEach((p) => T.editarPareja({ id: t.id, parejaId: p.id, nivel: 5, usuario: CAJA }));
  x = T.armarGrupos({ id: t.id, modo: 'nivel', usuario: CAJA });
  assert.equal(x.grupos.length, 4);
  assert.ok(x.grupos.every((g) => g.parejas.length === 5));
  // Las cuatro de nivel 5 quedaron una en cada grupo.
  assert.ok(x.grupos.every((g) => g.parejas.filter((p) => p.nivel === 5).length === 1));
  assert.equal(x.sinGrupo, 0);
});

test('abrir la cuenta de una pareja le pone la inscripción', () => {
  const p = T.buscarTorneo(t.id).parejas[0];
  const { cuentaId, torneo } = T.abrirCuentaPareja({ id: t.id, parejaId: p.id, usuario: CAJA });
  const c = cuentas.buscarCuenta(cuentaId);
  assert.equal(c.nombre, 'Torneo · Mariana Ruiz y Arturo Cordera');
  assert.equal(c.totales.total, 120000);
  assert.equal(torneo.conCuenta, 1);
  // Tocar otra vez no abre otra cuenta.
  assert.equal(T.abrirCuentaPareja({ id: t.id, parejaId: p.id, usuario: CAJA }).cuentaId, cuentaId);
});

test('si cambia la cuota, a quien no ha pagado se le pone al día', () => {
  const p = T.buscarTorneo(t.id).parejas[0];
  T.guardarTorneo({ id: t.id, cuota: 100000, usuario: CAJA });
  assert.equal(cuentas.buscarCuenta(p.cuentaId).totales.total, 100000);
  T.guardarTorneo({ id: t.id, cuota: 120000, usuario: CAJA });
});

test('al cobrar la cuenta, la pareja queda como pagada', () => {
  const p = T.buscarTorneo(t.id).parejas[0];
  cobro.registrarCobro({ cuentaId: p.cuentaId, metodo: 'efectivo', recibido: 120000, usuario: CAJA });
  const x = T.buscarTorneo(t.id);
  assert.equal(x.pagaron, 1);
  assert.equal(x.cobrado, 120000);
  // Y ya pagada, la cuota nueva no le toca.
  T.guardarTorneo({ id: t.id, cuota: 130000, usuario: CAJA });
  assert.equal(T.buscarTorneo(t.id).cobrado, 120000);
  T.guardarTorneo({ id: t.id, cuota: 120000, usuario: CAJA });
});

test('dar de baja quita el renglón sin pagar; la que ya pagó no se puede', () => {
  const [pagada, otra] = T.buscarTorneo(t.id).parejas;
  assert.throws(() => T.bajaPareja({ id: t.id, parejaId: pagada.id, usuario: CAJA }), /ya pagó/);
  const { cuentaId } = T.abrirCuentaPareja({ id: t.id, parejaId: otra.id, usuario: CAJA });
  const x = T.bajaPareja({ id: t.id, parejaId: otra.id, usuario: CAJA });
  assert.equal(x.inscritas, 19);
  assert.equal(cuentas.buscarCuenta(cuentaId).totales.total, 0);
  // Vuelve a inscribirse con la lista: ahora sí hay cupo.
  assert.equal(T.agregarParejas({ id: t.id, texto: 'Majo Vega y Isaac Luz', usuario: CAJA }).agregadas.length, 1);
  // Y al volver, la inscripción regresa a su misma cuenta.
  assert.equal(T.abrirCuentaPareja({ id: t.id, parejaId: otra.id, usuario: CAJA }).cuentaId, cuentaId);
  assert.equal(cuentas.buscarCuenta(cuentaId).totales.total, 120000);
});

test('premios, lo que incluye y el costo-beneficio', () => {
  let x = T.guardarTorneo({ id: t.id, usuario: CAJA,
    incluye: [{ nombre: 'Playera', costo: 15000, por: 'jugador' }],
    otros: [{ nombre: 'Pelotas', monto: 60000 }],
    consumoPersona: 25000, margen: 60, contarRenta: false });
  x = T.sugerirPremios({ id: t.id, pct: 50, usuario: CAJA });
  const premios = Object.values(x.premios).flat().reduce((s, p) => s + p.monto, 0);
  assert.equal(premios, 1200000);                            // la mitad de 20 × $1,200
  assert.equal(x.dineroLleno.costos, 20 * 30000 + 1200000 + 60000);
  assert.equal(x.dineroLleno.utilidad, 2400000 - x.dineroLleno.costos);
  assert.equal(x.dineroLleno.bar, 40 * 25000 * 0.6);
  assert.ok(x.dineroLleno.equilibrio > 0);
  const de12 = x.escenarios.find((e) => e.parejas === 12);
  assert.ok(de12.utilidad < x.dineroLleno.utilidad, "con menos parejas queda menos");
  assert.ok(x.escenarios.some((e) => e.cupo));
});

test('contar la renta suma lo que las canchas dejan de rentar', () => {
  const x = T.guardarTorneo({ id: t.id, contarRenta: true, usuario: CAJA });
  assert.ok(x.dineroLleno.renta > 0);
  assert.equal(x.horario.dia1.fin, h(16) + 14 * 20);         // 14 turnos de 20 min
});

test('la inscripción no se borra desde Mesas: se da de baja desde Torneos', () => {
  const p = T.buscarTorneo(t.id).parejas.find((q) => q.cuentaId && !q.pago);
  const c = cuentas.buscarCuenta(p.cuentaId);
  const l = c.items.find((i) => i.familia === 'torneos');
  assert.throws(() => cuentas.quitarLinea({ cuentaId: c.id, lineaId: l.id, usuario: CAJA }), /Canchas → Torneos/);
});

test('no se cancela con una inscripción sin cobrar en una cuenta abierta', () => {
  const p = T.buscarTorneo(t.id).parejas.find((q) => !q.cuentaId);
  T.abrirCuentaPareja({ id: t.id, parejaId: p.id, usuario: CAJA });
  assert.throws(() => T.cancelarTorneo({ id: t.id, motivo: 'Lluvia', usuario: CAJA }), /sigue abierta/);
});

/* ── Parte 2: el sábado ─────────────────────────────────────────────────── */

const sab = (hh, mm = 0) => new Date(2026, 11, 12, hh, mm).getTime();

test('sin todas las parejas en un grupo no se genera el rol', () => {
  assert.throws(() => T.generarRol({ id: t.id, usuario: CAJA }), /por acomodar en un grupo/);
});

test('generar el rol: 40 partidos en 14 turnos y las canchas apartadas los dos días', () => {
  T.armarGrupos({ id: t.id, modo: 'nivel', usuario: CAJA });
  const x = T.generarRol({ id: t.id, usuario: CAJA });
  assert.equal(x.rol.partidos.length, 40);
  assert.equal(x.rol.turnos, 14);
  assert.ok(x.rol.esperaMax <= 3);
  assert.equal(x.rol.tablas.length, 4);
  const sabado = C.reservasDelDia('2026-12-12', sab(10)).filter((r) => r.torneoId === t.id);
  const domingo = C.reservasDelDia('2026-12-13', sab(10)).filter((r) => r.torneoId === t.id);
  assert.equal(sabado.length, 3);
  assert.equal(domingo.length, 3);
  assert.equal(sabado[0].fin, h(16) + 14 * 20);
  assert.equal(sabado[0].cobro, null);             // no se cobra como renta
  assert.throws(() => C.crearReserva({ fecha: '2026-12-12', cancha: 2, inicio: h(17), fin: h(18), nombre: 'Encima', usuario: CAJA, ahora: sab(10) }), /choca/);
});

test('generarlo otra vez no duplica partidos ni reservas', () => {
  const x = T.generarRol({ id: t.id, usuario: CAJA });
  assert.equal(x.rol.partidos.length, 40);
  assert.equal(C.reservasDelDia('2026-12-12', sab(10)).filter((r) => r.torneoId === t.id && r.estado === 'reservada').length, 3);
});

test('mover a una pareja de grupo tira el rol y suelta las canchas', () => {
  const x = T.buscarTorneo(t.id);
  const p = x.grupos[0].parejas[0];
  let y = T.editarPareja({ id: t.id, parejaId: p.id, grupo: 2, usuario: CAJA });
  assert.equal(y.rol, null);
  assert.equal(C.reservasDelDia('2026-12-12', sab(10)).filter((r) => r.torneoId === t.id && r.estado === 'reservada').length, 0);
  T.editarPareja({ id: t.id, parejaId: p.id, grupo: 1, usuario: CAJA });
  y = T.generarRol({ id: t.id, usuario: CAJA });
  assert.equal(y.rol.partidos.length, 40);
});

test('empezar: el turno 1 apunta su hora real y recorre los siguientes', () => {
  const x = T.empezarTorneo({ id: t.id, usuario: CAJA, ahora: sab(16, 5) });
  assert.equal(x.estado, 'grupos');
  assert.equal(x.turnoActual, 1);
  assert.equal(x.rol.lista[0].real, h(16, 5));
  assert.equal(x.rol.lista[1].hora, h(16, 25));
  assert.equal(x.rol.atraso, 5);
});

test('el marcador: no se vale empatar, y la tabla del grupo se mueve', () => {
  const p = T.buscarTorneo(t.id).rol.lista[0].partidos[0];
  assert.throws(() => T.marcadorTorneo({ id: t.id, partidoId: p.id, puntosA: 9, puntosB: 9, usuario: CAJA }), /empatado/);
  const x = T.marcadorTorneo({ id: t.id, partidoId: p.id, puntosA: 11, puntosB: 6, usuario: CAJA });
  const tabla = x.rol.tablas.find((g) => g.numero === p.grupo).filas;
  assert.equal(tabla[0].id, p.a);
  assert.equal(tabla[0].dif, 5);
  assert.equal(x.rol.jugados, 1);
  // Con marcador ya no se mueve.
  assert.throws(() => T.moverPartido({ id: t.id, partidoId: p.id, turno: 5, cancha: 1, usuario: CAJA }), /ya tiene marcador/);
});

test('mover un partido: si el lugar está ocupado, se intercambian', () => {
  const x = T.buscarTorneo(t.id);
  const [p, q] = x.rol.lista[4].partidos;                  // turno 5
  const y = T.moverPartido({ id: t.id, partidoId: p.id, turno: 5, cancha: q.cancha, usuario: CAJA });
  assert.equal(y.rol.partidos.find((z) => z.id === p.id).cancha, q.cancha);
  assert.equal(y.rol.partidos.find((z) => z.id === q.id).cancha, p.cancha);
});

test('no deja que una pareja juegue dos partidos en el mismo turno', () => {
  const x = T.buscarTorneo(t.id);
  const p = x.rol.lista[5].partidos[0];                     // turno 6
  // Un turno donde juega alguna de las dos parejas de p, en otra cancha libre o ocupada.
  const destino = x.rol.lista.find((k) => k.numero > 6 && k.partidos.some((z) => [z.a, z.b].includes(p.a) && z.id !== p.id));
  const otro = destino.partidos.find((z) => ![z.a, z.b].includes(p.a));
  assert.throws(() => T.moverPartido({ id: t.id, partidoId: p.id, turno: destino.numero, cancha: otro?.cancha ?? 9, usuario: CAJA }),
    /dos partidos en el turno|no es del torneo/);
});

test('pasar de turno apunta la hora real; regresar no la borra', () => {
  let x = T.cambiarTurno({ id: t.id, delta: 1, usuario: CAJA, ahora: sab(16, 35) });
  assert.equal(x.turnoActual, 2);
  assert.equal(x.rol.atraso, 15);
  assert.equal(x.rol.lista[2].hora, h(16, 55));
  x = T.cambiarTurno({ id: t.id, delta: -1, usuario: CAJA, ahora: sab(16, 36) });
  assert.equal(x.turnoActual, 1);
  assert.equal(x.rol.lista[1].real, h(16, 35));
  T.cambiarTurno({ id: t.id, delta: 1, usuario: CAJA, ahora: sab(16, 37) });
});

test('se descompone la cancha 3: rehacer lo que falta con dos canchas', () => {
  const antes = T.buscarTorneo(t.id);
  const x = T.rehacerRol({ id: t.id, canchas: [1, 2], usuario: CAJA });
  const futuros = x.rol.partidos.filter((p) => p.turno > 2);
  assert.ok(futuros.every((p) => [1, 2].includes(p.cancha)));
  assert.equal(x.rol.partidos.length, 40);
  // Lo de los turnos 1 y 2 no se tocó.
  for (const p of antes.rol.partidos.filter((z) => z.turno <= 2)) {
    const ahora = x.rol.partidos.find((z) => z.id === p.id);
    assert.deepEqual([ahora.turno, ahora.cancha], [p.turno, p.cancha]);
  }
  assert.ok(x.rol.turnos > 14);                             // con dos canchas tarda más
  assert.deepEqual(x.canchas, [1, 2]);
});

test('desempate a mano', () => {
  const g = T.buscarTorneo(t.id).grupos[0].parejas.map((p) => p.id);
  const x = T.desempatar({ id: t.id, orden: g.slice().reverse(), usuario: CAJA });
  assert.equal(x.parejas.find((p) => p.id === g[g.length - 1]).desempate, 1);
});
