# RESTA — Contexto del proyecto

Punto de venta para **ONCE Social Lounge** (bar restaurante).
Se está reconstruyendo desde cero en `v2/`. La versión vieja (`RESTA.html`)
sigue en producción y **no se toca**.

---

## Con quién estás trabajando

**Rosendo no es programador.** Trabaja por vibecoding: tiene ideas y
necesidades del negocio, no conocimientos técnicos.

- **Responde siempre en español.**
- Explica las decisiones por su **consecuencia práctica en el bar**
  ("si se va la luz, pasa X"), no por su nombre técnico.
- No des por hecho que puede depurar un error. Si algo falla, dale el
  comando exacto y qué debe salir.
- Cada bloque de trabajo debe terminar en **algo que él pueda comprobar a
  simple vista**, no en "confía en mí, ya casi".
- No le pidas que elija entre opciones técnicas sin explicarle el costo
  de cada una en términos del negocio.

---

## Estado actual

| Fase | Qué es | Estado |
|---|---|---|
| 0 | Esqueleto: servidor, base de datos, migraciones, diagnóstico | ✅ hecho |
| 1 | Menú, familias, importador de datos de la v1.3.0 | ✅ hecho — la carta real de ONCE ya está adentro |
| 2 | Núcleo de dinero: cortesías, descuentos, propinas, división | ✅ hecho |
| 3 | Mesas y cuentas en vivo, PIN de mesero | ✅ hecho |
| 4 | Cobro completo (efectivo, tarjeta, mixto, parciales) | ✅ hecho |
| 5 | Impresión ESC/POS configurable | ✅ hecho — con logo |
| 6 | Corte del día, turnos, respaldos automáticos | ✅ hecho |
| 7 | Empaquetado final e instalador | ⬜ siguiente |

El plan completo está en `PROPUESTA-RESTA-v2.md`.

**Lo siguiente: Fase 7 (instalador y empaquetado).**

⚠️ **Pendientes que faltan para dar la v2 por terminada:**

1. ~~El actualizador desde GitHub~~ ✅ **hecho, y mejor que el de la v1**:
   RESTA se baja su propio instalador (`servidor/actualizaciones.js`), le
   comprueba el tamaño y la huella sha256 que publica GitHub, y con un botón
   se cierra y lo abre. **No usa el navegador**: el 25-ago-2026 desapareció
   Chrome de la laptop del bar, Windows se quedó sin saber con qué abrir un
   enlace, y el botón viejo —que era un `<a target="_blank">`— dejó de hacer
   absolutamente nada, sin error ni aviso.
2. **Canchas:** ya no falta nada de lo pedido: reservas cada semana, retas,
   la pantalla de la tele (29 y 30-nov-2026).
   **Torneos** se construye por partes (pedido el 29-nov-2026, con el Excel
   del Fall Brawl): ✅ parte 1 (armar, inscripción y cobro, premios y
   costo-beneficio) · ✅ parte 2 (rol, en vivo, grupos) · ✅ parte 3
   (copas del domingo, horario de cada día con hora meta, tele) ·
   ✅ parte 4 (ranking e historial) · ✅ parte 5 (ligas).
3. ~~La lista de «lo vendido hoy» con cantidades~~ ✅ **hecho** (30-nov-2026,
   2.1.7): botón «📊 Lo vendido hoy» en la barra lateral. Ver la fila «Lo
   vendido hoy» en las decisiones.

✅ **El logo del ticket YA sale** (comprobado el 29-jul-2026). Se convierte a
puntos en el NAVEGADOR con canvas —Node no puede dibujar— una sola vez desde
`cliente/js/logo-once.js`, se guarda en `ajustes.ticket_logo_raster` y de ahí
va en los bytes de la térmica como `GS v 0`: 72 bytes de ancho × 161 de alto.

⚠️ **Pero va en TIRAS de 24 filas, no de un golpe** (arreglado el 2-sep-2026,
`FILAS_POR_BANDA` en `impresion/escpos.js`). En un solo `GS v 0` de 161 filas
la POS-80 sale con **puras rayas**: los 11.592 bytes no le caben en la memoria
de imagen, tira lo que sobra y lo que imprime queda descuadrado. **No avisa de
nada** —ni RESTA ni la impresora— el ticket sale entero y sólo el logo está
roto. En tiras de 1.728 bytes le cabe cada una, y en el papel se ven pegadas
porque entre tira y tira la impresora no avanza. Comprobado imprimiendo las
dos formas una debajo de la otra.

⚠️ **Y hay un SEGUNDO motivo de que salga a rayas, que se ve igualito: que
lo guardado no sea un logo.** El 2-sep-2026 una prueba escribió en la base
del bar un relleno de 11.592 bytes de `0x0F` —`00001111`, o sea rayas
verticales de 4 puntos— y ahí se quedó **dieciséis días**. El código de
impresión estaba perfecto: imprimía con toda fidelidad lo que le habían
dado. Se culpó a la impresora tres veces.

Antes de tocar `escpos.js`, **mirar QUÉ hay guardado**: si
`new Set(bytes).size` vale 1, no es un logo, es un relleno — y se arregla
volviéndolo a mandar desde la pantalla, no tocando código. Ahora
`guardarLogo()` rechaza un raster de un solo valor, y la prueba que fabricaba
ese relleno ya no lo da por bueno.

✅ **La fase 7 ya está armada a medias:** existen `escritorio/principal.js`,
`escritorio/instalador.nsh`, los iconos, el script `npm run empaquetar` y
`.github/workflows/compilar-windows.yml`. Lo que falta es que el `.exe` se
compile de verdad y se pruebe en la laptop del bar.

Nada de la impresión se puede probar de verdad en Linux. Para eso está el
modo `simulada`, que escribe el papel a `datos-dev/tickets/`.

La fase 1 estaba dada por bloqueada por falta del respaldo `.json`, pero no
hacía falta: **el menú real de ONCE estaba escrito dentro del código de la
v1.3.0** (`MENU_ONCE`, 55 productos con sus precios y submenús). De ahí se
sacó. El respaldo `.json` sigue siendo útil, pero sólo para dos cosas: los
productos que Rosendo haya capturado a mano después de la v1.3.0, y el
historial de ventas (que se importa hasta la fase 4, cuando existan sus
tablas).

---

## Reglas que no se rompen

1. **Todo el dinero en centavos enteros.** Nunca decimales, nunca floats.
   Para leer lo que teclea una persona se usa `aCentavos()` de
   `nucleo/dinero.js`, que parte el texto y **nunca multiplica por 100**
   (`1.005 * 100` da `100.49999999999999` y se pierde un centavo).

2. **Las dependencias van en un solo sentido:**
   `cliente → servidor → nucleo → datos`
   `nucleo/` no importa nada de `servidor/` ni de `datos/`. Es cálculo puro.
   Por eso se puede probar sin levantar nada.

3. **El cliente no calcula dinero.** La tablet manda "agregué 2 cervezas a la
   mesa 4"; el servidor decide precio, descuento y total. Una tablet con
   datos viejos no puede corromper una cuenta.

4. **`npm test` debe pasar antes de cualquier commit.** Si falla, no se sube.

5. **Nada se borra: todo se registra.** Cancelar una cuenta la marca como
   cancelada con motivo y responsable. La tabla `eventos` sólo crece.

6. **Cada acción del cliente lleva folio único** (cabecera
   `X-Folio-Operacion`). Si llega repetida, el servidor devuelve el resultado
   guardado en vez de volver a ejecutarla. Sin esto habrá cobros duplicados.

7. **El diseño no cambia.** Los colores de `cliente/css/tokens.css` son los
   de la v1, copiados literalmente. Ningún archivo escribe un color a mano.

8. **Las migraciones ya aplicadas no se editan.** Si hay que cambiar el
   esquema, se crea `002_...sql`. La laptop del bar tendrá meses de ventas.

9. **Los comentarios del código se escriben en español**, explicando el
   *porqué* de la decisión, no el *qué* hace la línea.

---

## Comandos

```bash
cd v2
npm install          # una sola vez
npm test             # las pruebas (deben pasar todas: 882 o más)
npm run servidor     # levanta RESTA en http://localhost:8090
npm run dev          # lo mismo, en la ventana de escritorio
```

Requiere **Node 22 o superior**.

---

## Estructura

```
v2/
├─ nucleo/       Reglas puras de negocio. Sin pantallas, sin base de datos.
│   ├─ dinero.js     centavos, formato, reparto sin perder centavos
│   ├─ cuenta.js     cortesías, descuentos, propinas, cobro, cambio
│   ├─ opciones.js   el submenú del mesero (derecho/puesto/campechano…)
│   ├─ permisos.js   quién puede qué (mesero anota, caja cobra)
│   ├─ corte.js      totales del turno y cuánto debe haber en el cajón
│   └─ almacen.js    porciones, cobertura y proyección por día de semana
├─ datos/        SQLite y migraciones
│   ├─ rutas-datos.js   dónde vive todo (C:\RESTA-3 en Windows)
│   ├─ conexion.js      WAL, pragmas, transacciones
│   ├─ migrador.js      aplica los .sql pendientes, una vez cada uno
│   ├─ menu-once.js     la carta real de ONCE (55 productos, en centavos)
│   ├─ sembrar-menu.js  pone la carta si la base está vacía
│   ├─ importar-v1.js   lee el respaldo .json de la v1.3.0
│   ├─ respaldo.js      copia en caliente de resta.db, retención 30 días
│   ├─ repos/           una función por consulta, nada de SQL suelto
│   └─ migraciones/
├─ servidor/     Fastify + WebSocket
│   ├─ index.js         arranque y apagado limpio
│   ├─ red.js           IP para las tablets
│   ├─ idempotencia.js  el folio por acción, para no cobrar dos veces
│   ├─ tiempo-real.js   avisa a todas las pantallas cuando algo cambia
│   ├─ auth.js          el pase de cada tablet y el freno a los PIN
│   └─ rutas/           salud · menu · sesion · cuentas · cobro ·
│                        impresion · turnos · configuracion · almacen
├─ cliente/      Lo que se ve. JS con módulos ES, SIN paso de build.
│   ├─ estado.js        qué sabe esta tablet ahora mismo
│   ├─ ui.js            avisos y ventanitas (nada de alert())
│   └─ vistas/          pin · mesas · cuenta · cobro · carta ·
│                        impresora · corte · configuracion · almacen
│   └─ qr.js            el QR de las tablets, calculado sin internet
├─ impresion/    La miniprinter
│   ├─ documento.js   bloques del papel + vista en texto (para probar sin papel)
│   ├─ escpos.js      bytes de la térmica, CP850, el arreglo del modo chino
│   ├─ salidas.js     simulada · red 9100 · spooler Windows · puerto COM
│   ├─ plantillas.js  ticket · cuenta · comanda · corte · prueba
│   └─ cola.js        reintentos y el foquito de estado
├─ escritorio/   Ventana Electron, bandeja, instalador NSIS
└─ pruebas/      node:test
```

---

## Decisiones ya tomadas (no volver a preguntar)

| Tema | Decisión |
|---|---|
| Instalación | Instalador `.exe` único (NSIS), arranca solo al prender la laptop |
| Base de datos | SQLite en modo WAL, en `C:\RESTA-3\resta.db` (la anterior: `C:\RESTA-V2`). Nunca en OneDrive. |
| Tablets | Navegador contra `http://IP-LAPTOP:8090`. No instalan nada. |
| Sin WiFi | La tablet **se bloquea** con barra roja. No hay modo offline. |
| Meseros | PIN de 4 dígitos. Máximo 10, normalmente 2. Roles: admin / caja / mesero. |
| Meseros NO pueden | Cobrar, aplicar descuentos ni cancelar. Sólo anotar y mandar comanda. |
| Propina | Se calcula sobre el **subtotal** (después del descuento), no sobre el bruto. |
| Descuento al pagar por partes | Se reparte proporcionalmente, para que la suma cuadre con el total. |
| Impresión | ESC/POS RAW. Tres salidas configurables desde la interfaz: red (TCP 9100), spooler de Windows, puerto COM (Bluetooth). |
| Firma de código | **No se paga.** Windows mostrará SmartScreen; está documentado en `v2/LEEME.md`. |
| Compilar el `.exe` | **Siempre en GitHub Actions**, nunca en Linux. Ver `.github/workflows/`. |
| Módulos nuevos | **Almacén SÍ** (29-jul-2026). **Canchas de pickleball SÍ, con reservas** (29-nov-2026): es la única reservación que existe. Sin CFDI ni nube. |
| Inventario | **Se puede apagar** (`almacen.activo`, de fábrica en `0`). Apagado no se enseña por ningún lado, pero por dentro se sigue anotando lo que sale de lo ya controlado. Se enciende en Configuración → El sistema, y se arranca con un **arqueo** (`almacen.arqueo_inicial`). |
| Arqueo | Anotar una cantidad **da de alta** ese producto en el almacén. Sin eso habría que marcar 40 casillas antes de poder contar la primera botella, y nadie llega al final. |
| Comanda sin papel | `impresora.comanda` apaga SÓLO la comanda de barra/cocina. El ticket del cobro, la cuenta del cliente y el corte siguen saliendo. «Mandar a barra» sigue marcando qué salió. |
| Comprobante sin papel | `impresora.ticket` apaga SÓLO el ticket del cobro (de fábrica encendido). Apagado, la cuenta se cierra igual y el ticket queda guardado con su folio; lo único que no pasa es que salga papel. **El cajón de dinero se sigue abriendo** al cobrar en efectivo: se manda el pulso solo, sin papel, porque hay que dar el cambio. |
| Comprobante a petición | Al que lo pide se le imprime con un botón, en dos sitios: la ventana de «cuenta cerrada» (donde pasa casi siempre, con el cambio en la mano) y **Corte de caja → Últimos tickets**, para el que regresa al rato. Ese botón **fuerza** el papel aunque el comprobante esté apagado — si respetara el interruptor no haría nada justo cuando hace falta. |
| Últimos tickets | Viven en **Corte de caja**, que es donde Rosendo dijo que era el sitio (2-sep-2026). Se llenan **solos al entrar**, con los de hoy y los más recientes arriba: buscar un ticket para reimprimirlo no puede costar teclear una fecha, porque quien va a esa pantalla ya tiene a alguien esperando enfrente. El bloque va FUERA de «turno abierto» —el cliente puede volver antes de que se abra la caja— y se refresca solo cada vez que se cobra una mesa, porque `app.js` recarga el corte con cada `cuenta.cambio`. Los días de atrás siguen en «Ventas de un día», justo debajo. |
| Copia marcada | Todo comprobante reimpreso sale con **COPIA** en el encabezado, la fecha del cobro (no la del papel) y el renglón «no es un cobro nuevo». Sin esa marca habría dos tickets con el mismo folio sueltos por el bar, y al cuadrar la caja a mano uno de los dos se contaría de más. Un ticket anulado se marca **TICKET ANULADO**, que pesa más que la copia. |
| Actualizarse | RESTA **se baja su propio instalador** y lo abre. Nunca por el navegador: en la laptop del bar Windows perdió con qué abrir un enlace y el botón viejo murió en silencio. Antes de ejecutarlo comprueba que venga de las publicaciones de RESTA, que pese lo que GitHub dijo y que la huella sha256 coincida. |
| Submenús | Se arman **tocando**, en `cliente/js/vistas/submenu-editor.js`: las respuestas son etiquetas y la condición «sólo si antes eligió…» se marca de una lista con las respuestas que ya existen, así no se puede escribir mal. Trae plantillas (copa, cerveza, digestivo) y **copiar el submenú de otro producto**. El formato guardado NO cambió: sigue siendo el texto de siempre, y el modo texto sigue ahí para quien lo prefiera. |
| El logo, en tiras | El logo va a la impresora partido en **tiras de 24 filas** (`FILAS_POR_BANDA`), un `GS v 0` por tira. Entero de un golpe no le cabe en la memoria de imagen a la POS-80 y sale a rayas, sin ningún error: el ticket sale completo y sólo el dibujo está roto. Si algún día el logo vuelve a salir a rayas, lo primero que hay que mirar es que nadie haya «simplificado» esto a un solo bloque. |
| El puerto se pregunta ANTES, no después | `salidas.js` le pregunta a Windows por cuál puerto anda la impresora **antes de escribir**, y manda por ése aunque la configuración diga otro. Antes sólo preguntaba DESPUÉS de fallar, y ahí estaba el agujero: el puerto ENTRANTE del Bluetooth **a veces no falla** —abre, se traga los 12 KB del ticket y contesta que todo bien—, así que RESTA marcaba verde y el papel nunca salía. La respuesta de Windows se guarda (cuesta ~1 s) y se tira en cuanto algo falla. |
| El spooler miente | El modo `windows` **acepta el trabajo aunque el puerto de la impresora esté muerto**: lo guarda en su cola y contesta «OK». RESTA daba eso por impreso. Ahora, antes de entregarle los bytes, comprueba que el puerto de la impresora de Windows sea el de verdad, y si no, se niega con el número bueno en el mensaje. La comprobación va **antes** de mandar, nunca después: revisar después obligaría a reintentar, y reintentar lo que el spooler ya tiene saca el ticket dos veces. |
| Contrabarras en los guiones | Los guiones de PowerShell que van dentro de un **template literal** de JavaScript (los de comilla invertida) necesitan las contrabarras **dobladas**: `\\d`, `HKLM:\\SYSTEM\\...`. En un template literal, `\d` se convierte en `d` y `\SYSTEM` en `SYSTEM`, así que la ruta del registro sale rota y la consulta no devuelve nada — sin error, sin aviso, sólo una lista vacía. Pasó el 18-sep-2026 y costó tres intentos darse cuenta. Los guiones armados con cadenas normales unidas con `join` ya llevan las dobles y no se tocan. |
| `ForEach-Object` no deja variables | En PowerShell, `ForEach-Object` corre su bloque en un **ámbito hijo**: un `$x = ...` de adentro crea otra variable y la de afuera se queda en `$null`. El valor se saca de la **salida** del pipeline (`... | Select-Object -First 1`), nunca asignando. Una guardia escrita con asignación pasa de largo siempre y parece que funciona. |
| El spooler se queda con el NOMBRE del puerto | Los nombres `COM1`, `COM4`… no son puertos: son **etiquetas con un solo dueño**. El spooler reparte etiquetas igual que el Bluetooth, y gana el que llegue primero. Una impresora de Windows con puerto `COM4:` hace que `COM4` apunte a `DeviceNamedPipeSpoolerCOM4`, y el puerto serie de verdad se queda **sin nombre**: RESTA pide COM4, Windows le da el tubo del spooler y .NET contesta «eso no es un puerto serie», con la impresora encendida y perfecta. Se mira con `QueryDosDevice`, NUNCA con el Administrador de dispositivos, donde todo se ve bien. Lo libera `v2/instalacion/6-LIBERAR-EL-PUERTO-COM4.ps1`. |
| Impresora dormida | Que el primer intento falle **no es una avería**: es la antena Bluetooth despertando. La cola reintenta a los 0,8 s (antes 5 s) y el foquito se queda **ámbar** los primeros 3 intentos. Pintar de rojo lo normal enseña a la caja a ignorar el foquito, y el día que de verdad falte papel nadie le hace caso. |
| Repetir un producto | Cada renglón de la cuenta trae **− y ＋** pegados a su cantidad. El ＋ anota otro igual **con el mismo detalle, sin volver a abrir el submenú**: «otra igual» ya trae contestado «puesto, con Coca». El − quita uno **sin preguntar «¿seguro?»** —el ＋ está al lado y lo devuelve—, y los toques se atienden en fila, uno tras otro, para que tocar ＋ tres veces seguidas no choque contra la versión de la cuenta. |
| Buscador de productos | Encima de las familias en la pantalla de la cuenta (8-oct-2026). Busca en **toda la carta**, sin acentos ni mayúsculas y con el guion como espacio («coca cola» encuentra Coca-Cola). Cada mosaico encontrado dice su familia. La búsqueda **se queda puesta al anotar** —tres cocas son tres toques— y se borra sola al abrir otra mesa. Al tocar un producto o una familia se esconde el teclado de la tablet. |
| − rojo y ＋ verde | Los pasos del renglón miden **46 px** y van sólidos: − rojo (`--peligro`), ＋ verde (`--exito`). Rosendo lo pidió así el 8-oct-2026 para distinguirlos sin leer el símbolo. El renglón creció a 64 px: caben seis a la vista en vez de siete. |
| Motivo al quitar | Se pide **sólo si lo que se quita alcanza a algo que ya salió a barra** (`cuantas > porComandar`), no por el mero hecho de que el renglón tenga algo mandado. El servidor descuenta primero lo que no ha salido, así que un renglón con «2 sin mandar» aguanta dos bajas sin estorbar a nadie. |
| Canchas: la renta es un renglón | Al empezar a jugar se abre una cuenta normal («Cancha 2 · Familia Ruiz») con un renglón 🏓 (`familia = 'canchas'`, sin producto). Así el cobro, el ticket, los pagos por partes, dividir y el corte la cobran sin saber que es cancha. Es el ÚNICO renglón cuyo precio cambia con la cuenta abierta: lo pone al día `sincronizar()` en `datos/repos/canchas.js` cada 30 s (`arrancarRelojDeCanchas`). No se puede quitar ni regalar desde Mesas: se hace desde Canchas. Nunca va a la comanda (nace con `comandada_cant = cant`). |
| Canchas: cómo se cobra | Tres formas (Canchas → ⚙️ Precios y reglas, sólo admin): **mixto** (de fábrica: lo reservado como mínimo y lo extra si pasan la gracia), sólo lo reservado, sólo lo jugado. Por hora o media hora, con tablas de precio aparte para cada una, por día y mañana/tarde. Cada fracción paga la tarifa del momento en que EMPIEZA. Tiempo libre siempre paga lo jugado. Todo en `nucleo/canchas.js`. |
| Canchas: el precio se congela al empezar | `config_usada` guarda precios y reglas al tocar «Empezar». Subir precios a media noche no le cambia el cobro a quien ya juega, igual que una cerveza anotada. |
| Canchas: el reloj | Si se acaba su tiempo y nadie sigue, **sigue contando** (se puede apagar) y avisa al cumplir la 1ª hora y luego cada media hora. Si llega el siguiente, aviso rojo para pasar a uno de los dos a otra cancha: el reloj NO se reinicia (`tramos_cancha`). No se cobra mientras juegan: primero «Terminaron de jugar». |
| Canchas: quién | Sólo caja (y admin) reserva, empieza, mueve, presta y aplica cortesías (`canchas.operar`). El mesero ve cómo van (`canchas.ver`) y anota en su cuenta. Precios: sólo admin. |
| Canchas: palas | Se prestan (renta opcional, apagada de fábrica). Se piden al terminar, con «se quedan a consumir / ya se van», y otra vez al cobrar si faltan. No deja prestar más de las que hay. El botón de arranque dice cuántas hay fuera. |
| Botón de arranque | Arriba de la barra lateral. Un toque va a Canchas, otro regresa a donde estabas. La clase es `boton-arranque`: `.arranque` ya era la pantalla de inicio en `base.css` (alto de pantalla completa) y lo estiraba como óvalo. |
| Retas | Pestaña 🏆 Retas dentro de Canchas, en 5 pasos: invitación → lista → llegadas → rondas → cierre. Los jugadores se anotan en el grupo de WhatsApp escribiendo sólo «yo», «yo + Ana» o «ya no voy»; caja **pega el chat** y `leerChat()` (`nucleo/retas.js`) arma la lista: entiende el «Exportar chat» de Android y de iPhone, lo copiado en la computadora y la lista numerada vieja, quita repetidos y bajas, y respeta el máximo (en parejas fijas una pareja ocupa 2 lugares). En una lista numerada, «1.- Ana y Beto» (o «e», «&», «/») son **dos personas**, y si al copiar se pegaron dos renglones («…Cordera19.- Begoña…») se vuelven a separar (30-nov-2026: entraban como un solo nombre que pagaba una entrada). RESTA **no manda mensajes**: escribe el texto y caja lo copia. Cada reta escoge: individual (pareja que rota) o parejas fijas; por tiempo o a puntos; precio fijo por persona o la renta repartida con `repartir()`. |
| Retas: el cobro | **Sin pagos anticipados.** «Llegó» abre la cuenta «Reta · Nombre» con un renglón 🏆 (`familia = 'retas'`) y, si incluye bebida, se escoge cuál y se anota **de cortesía** (sale a barra y el almacén se entera). La reta aparta sus canchas con reservas normales (`reservas_cancha.reta_id`): nadie reserva encima, no dan avisos de reloj y no se cobran como renta. |
| Retas: las rondas | `rondasIndividual()` prueba varias combinaciones por ronda (semilla fija: misma lista, mismas rondas) y se queda con la que menos repite pareja; juega primero quien lleva menos partidos y quien descansó la ronda pasada. Parejas fijas: todas contra todas por el método del círculo. Si llega alguien tarde, «rehacer» sólo toca las rondas sin marcador. |
| WhatsApp al lado | Botón «💬 WhatsApp al lado» en cada reta. **WhatsApp prohíbe meterse dentro de otra página** (sale en blanco), así que en la ventana de la caja se abre como panel de Electron (`WebContentsView` en `escritorio/principal.js`) a la derecha, con su sesión aparte (`persist:whatsapp`, el QR se escanea una vez) y presentándose como Chrome, porque con el nombre de Electron WhatsApp no deja entrar. RESTA se recorre con `--ancho-whatsapp`. En un navegador se abre en ventana aparte. Pegar el chat en el recuadro **ya lo lee**, sin otro botón. |
| Pantalla de la tele | `/tablero.html`, **sin PIN**, lee `GET /api/tablero` cada 5 s: ronda, cronómetro, marcadores, quién sigue, quién descansa y la tabla; sin reta, cómo van las canchas. **Nada de dinero, cuentas ni teléfonos** (lo comprueba una prueba). Se abre desde 🏆 Retas → «📺 Pantalla para la tele», con su QR. |
| Torneos | Pestaña 🏅 Torneos dentro de Canchas, junto a Retas. Modelo: el Excel del **Fall Brawl** de Rosendo (ya jugado): grupos todos-contra-todos el 1.er día, copas Oro/Plata/Bronce el 2.º. **Cuántas parejas hay decide cómo se arma**: `opcionesEstructura()` (`nucleo/torneos.js`) da todas las formas de 3 a 6 por grupo y recomienda la que deja ~4 partidos por pareja (con 20 → 4 grupos de 5, 40 partidos, 14 turnos, copas 8·8·4, como el Excel). Grupos por **serpentina de nivel** (1–5 ★), sorteo con semilla, o a mano. |
| Torneos: el cobro | **Cuota por pareja.** «Cobrar» abre la cuenta «Torneo · Ana y Beto» con un renglón 🏅 (`familia = 'torneos'`, nace comandado) y lo que consuman se suma ahí. Si cambia la cuota, se pone al día en las cuentas que no han pagado. El renglón **no se quita desde Mesas** (ni el de la reta): está atado a su pareja/jugador (`linea_id`, y la base no deja borrarlo); se quita dando de baja desde Torneos (`quitarLinea({ desdeCanchas: true })`). La que ya pagó no se da de baja: se devuelve en caja. |
| Torneos: premios y cuentas | Rosendo escribe **qué incluye** (con lo que le cuesta, por jugador o por pareja), los **premios en efectivo** por copa y lugar, y otros gastos. RESTA saca utilidad, lo que deja el bar (consumo promedio × margen, estimado), la renta que las canchas dejan de cobrar (opcional), el **punto de equilibrio** y la tabla «¿y si se inscriben más o menos?». Las cuentas grandes van con el **cupo lleno**, porque los premios no bajan si llegan menos. Atajo de premios por %: 35/20 Oro, 20/12 Plata, 13 Bronce, en pesos cerrados de $100; ningún lugar de una copa de abajo gana más que uno de arriba. |
| Torneos: el rol | «Rol B»: lo arma `armarRol()` (`nucleo/torneos.js`), probando 2000 órdenes con semilla fija y quedándose con el de menos turnos, luego menos parejas que juegan dos seguidos, luego menos espera. Con el Fall Brawl: 14 turnos como el Excel, espera máxima 3 turnos (el Excel llegaba a 5) y nadie juega dos seguidos. Generar el rol **aparta las canchas** los dos días (`reservas_cancha.torneo_id`, igual que una reta: nadie reserva encima, no dan avisos de reloj, no se cobran como renta). Antes de empezar, cualquier cambio de parejas, grupos, horario o canchas **tira el rol** y suelta las canchas: se vuelve a generar con un botón. |
| Torneos: en vivo | «▶ Empezar» y «Siguiente turno» apuntan la hora REAL de cada turno (`torneos.turnos_reales`) y los que siguen se recorren desde ahí, como la hora real del Excel. Un partido no puede quedar empatado. Para mover un partido se toca y luego se toca a dónde va: si ahí hay otro sin marcador, se intercambian; nunca deja a una pareja con dos partidos en el mismo turno. Si se descompone una cancha, «rehacer lo que falta» reacomoda los partidos sin marcador desde el siguiente turno con las canchas que queden. |
| Torneos: la tabla del grupo | Desempates de la hoja Clasificación: ganados → diferencia → puntos a favor → duelo directo (sólo si empatan dos) → a mano (`torneos_parejas.desempate`). Si siguen iguales salen marcadas «empate» para decidir antes de las copas. |
| Torneos: las copas | Al terminar los grupos (todos los marcadores, sin empates) se arman Oro / Plata / Bronce: `clasificar()` ordena por lugar en el grupo y luego ganados → diferencia → PF (por partido jugado si los grupos no son del mismo tamaño) (con 4 grupos de 5 sale como el Excel: 1.º-2.º Oro, 3.º-4.º Plata, 5.º Bronce). `armarLlave()` siembra 1 contra la última y **cambia cruces para que en la primera ronda no se repita un partido del sábado**; si una copa no es de 2, 4 u 8, las mejores pasan directo. El ganador **avanza solo** a la siguiente ronda; corregir un marcador lo cambia allá, salvo que ese partido ya se haya jugado. Con las copas armadas, los marcadores del sábado no se tocan: se «deshacen las copas» (sólo sin marcadores de copa). `rolDeCopas()` pone cada ronda después de la que la alimenta y las finales al final, la de Oro la última, **sin dejarla sola en su turno**: así el Fall Brawl da 6 turnos el domingo, como el Excel (sola eran 7). |
| Torneos: el horario de cada día | En «1 · Armar», cada día dice a qué hora empieza y acaba (turnos × minutos) y acepta una **hora meta** (`meta1`, `meta2`: «que el domingo acabe a la 1»). Si no da, ofrece con un toque **empezar antes** o **turnos más cortos** (`planDelDia()`, redondeado a 5 min hacia el lado seguro; nunca menos de 10 min por partido). En «4 · Rol», la tabla «El día de cada pareja»: a qué hora llega, en qué turnos juega, a qué hora se va y su espera más larga. Las copas el mismo día empiezan cuando acaban los grupos. |
| Torneos: la tele | `/torneo-tele.html?id=N&vista=rotar|rol|grupos|llaves`, **sin PIN**, lee `GET /api/tablero/torneo/:id` cada 5 s (sin id: el torneo que se esté jugando). **Nada de dinero, cuotas, premios ni cuentas** (lo comprueba una prueba). Las llaves van **una copa a la vez**, cambiando cada 12 s por la hora: las tres juntas no caben en una tele. |
| Ranking | Pestaña 📈 Ranking en Canchas. **Se calcula siempre** desde los marcadores de retas y torneos (`nucleo/ranking.js`, `datos/repos/ranking.js`): corregir un marcador viejo corrige el ranking solo. Dos números, como escogió Rosendo: **PUNTOS** visibles que nunca bajan (ganar 3, perder 1, ir a una reta 2, jugar un torneo 5, campeón Oro/Plata/Bronce 30/20/12, subcampeón 20/12/6) y **NIVEL** por dentro (Elo: 1000 = 3 ★, cada 100 una estrella; sube más si le ganas a alguien mejor; los primeros 10 partidos mueven más; con menos de 5 es «nuevo»). El periodo (este año, 3 meses) cambia los puntos, nunca el nivel. Lo único guardado es la tabla `jugadores`: el **nivel de inicio** que caja pone a alguien nuevo y las **uniones** («Carlos» = «Carlos Luna»), que se deshacen. |
| Ranking: para qué sirve | Las parejas del torneo entran con el nivel del ranking (promedio de los dos; quien no ha jugado cuenta 3 ★) y «Poner los niveles del ranking» los pone al día, para que la serpentina arme grupos parejos. En las retas individuales, `rondasIndividual()` recibe el nivel de cada quien y prefiere partidos parejos (cada 50 de diferencia pesa como un rival repetido), sin dejar de evitar parejas repetidas. |
| Ligas | Una liga es un torneo con `tipo = 'liga'`, en la misma pestaña 🏅. Se juega en **jornadas** (cada semana o cada 15 días, mismo día y hora), todos contra todos en su división (`rondasLiga()`, método del círculo: **un partido por pareja por jornada**; ida y vuelta opcional), con **liguilla** opcional de 2, 4 u 8 al final, que reusa las llaves de las copas, una jornada después de la última. Sin liguilla, al acabar las jornadas se cierra y gana la tabla. Los partidos se guardan como de grupos (`fase = 'grupos'`, turno global = (jornada − 1) × `liga_turnos` + turno de la jornada): tabla, marcadores, tele y ranking salen igual. La hora real de una jornada **no recorre la de la siguiente semana**, y un partido sólo se mueve dentro de su jornada. Generar el calendario aparta las canchas de cada fecha. |
| Precios y reglas | Ya no es pestaña de Canchas: es un botón dentro de 🏆 Retas (Rosendo, 29-nov-2026). Son los precios de la renta de las canchas, así que también los usan las reservas y la cuenta de los torneos. |
| Clientes | Botón 👥 Clientes en la barra lateral (`clientes.ver`: caja y admin). La lista **se llena sola** (`registrar()` en `datos/repos/clientes.js`): el chat pegado de una reta (quien escribió sin estar guardado llega con su número y se guarda), la inscripción a un torneo o liga, la reserva de cancha (con su teléfono) y la cuenta que se abre con un nombre en Mesas. Se busca primero por teléfono y luego por nombre: `clave` = nombre + distintivo sin acentos, **única**, así dos «Carlos» son el mismo hasta que se escribe «Carlos Luna» o «Carlos (el alto)». «Mesa 4» (hasta 3 cifras), «Barra» o «Para llevar» no son clientes. El alta **nunca detiene** una reta ni un cobro (`registrarSinFallar`). Nada se borra: se archiva o se une. |
| Clientes: lo que se sabe | Todo se **calcula** de sus cuentas cobradas (`clientes_cuentas`): visitas (días distintos), gasto (subtotal del ticket, sin propina), promedio por visita, días sin venir, día y hora en que suele venir, lo que más pide, sus retas/torneos/ligas/reservas y su ranking. La cuenta de una pareja de torneo cuenta **la mitad para cada uno** (estimado). Etiquetas: frecuente (4+ visitas en 3 meses), no ha vuelto (30+ días), nuevo, juega pickleball, gasta más (10 % de arriba). |
| Clientes: avisos | Se escoge a quién (uno, varios, la lista filtrada) y se escribe el aviso; trae plantillas con las retas, torneos y ligas que vienen. «{nombre}» se cambia por el nombre de cada quien. **RESTA no manda mensajes solo**: copia el texto para el grupo, copia los números (para una lista de difusión) o abre el chat de cada persona con el mensaje ya escrito y caja le da enviar. En la caja se abre **en el panel de WhatsApp de al lado** (`resta:whatsapp-chat`), nunca por el navegador. Quien no quiere avisos (🔕) no sale. Cada aviso queda apuntado en `eventos`. |
| Mesas: escoger al cliente | Al escribir en «Número de mesa o nombre» sale una lista que se filtra con cada letra (sin acentos) o con el teléfono (**desde 4 cifras**; de 1 a 3 es una mesa; un «+52» se ignora). Un número de 4 cifras o más con Enter **no abre mesa**: escoge al cliente de la lista o avisa que no hay; el mesero ve sólo los últimos 4 dígitos (`clientes.buscar`). Escogerlo abre la cuenta ligada a ese cliente; un nombre nuevo se da de alta solo. |
| Revisión del 29-nov-2026 | Antes de las pruebas de fuego se jugaron retas, torneos y ligas completos como en el bar. Quedó (con su prueba en `pruebas/revision.test.js`): en **parejas fijas** la pareja llega, juega y **paga junta** (renglón con cant 2, cuenta «Reta · Juan y Ana»); la **renta repartida** se divide entre los anotados (o los que llegaron, si son más) y **nunca** cambia una cuenta cobrada, con abonos o cancelada; una cuenta de reta cancelada en Mesas deja de contar; la bebida incluida sólo con precio fijo y de hasta el precio de la reta; cancelar una reta o un torneo quita el renglón sin pagar; lo que caja hace a mano en la lista (`a_mano`, `baja_manual`) pesa más que volver a pegar el chat; **la reta no marca sus canchas «jugando»** (las bloqueaba fuera de su horario); las palas sin regresar siguen fuera aunque la cuenta se cobre; en torneos, «cobrado» es **lo que de verdad entró** (sin cortesías, con descuento), no se cambia la cuota ni se da de baja a quien ya abonó, el cupo no baja de las inscritas, nada se pasa de medianoche, rehacer/mover **vuelve a apartar** las canchas, ya empezado no se mueve el primer día; en la liga, «siguiente turno» sólo apunta la hora real el día de esa jornada, y el ranking usa la fecha de cada jornada; un cliente unido apunta al bueno (`clientes.unido_a`). Las pantallas **conservan lo que se está escribiendo** al redibujarse (`pintarConservando()` en `ui.js`) y el reloj de 30 s de Canchas sólo pone al día los avisos. |
| Mejoras del 30-nov-2026 | Tras la revisión (`pruebas/prueba-de-fuego.test.js`), Rosendo pidió seis cosas, con su prueba en `pruebas/mejoras-sobre-la-marcha.test.js`: **(1)** la renta repartida, ya EMPEZADA la reta, es sólo entre los que llegaron, y lo que ya se pagó se descuenta de lo que falta (`repartoPendiente()`): la suma de las cuentas da la renta, ni más ni menos. **(2)** «Se fue» (`retas_jugadores.se_fue`): sale de las rondas que faltan, que se rehacen solas, sin tocar su cuenta; «↩ Regresó» lo deshace. **(3)** La bebida de cortesía de las retas sale de una lista (`config.bebidasReta`, en ⚙️ Precios y reglas → 7); vacía = cualquiera de hasta el precio de la reta. **(4)** Cada partido de torneo guarda **quién lo jugó** (`nombres_a`/`nombres_b`): «🔁 Suplente» cambia la pareja sin pasarle al nuevo lo que ganó el lesionado; corregir un nombre mal escrito sí se lleva todo. **(5)** Las canchas pueden **cerrar de madrugada** (`cierra` hasta 30 h): pasada la medianoche sigue siendo la noche anterior —misma fecha, minuto 1440+, tarifa de tarde de ese día— por `hoy()` y `minutoDelDia()` de `datos/repos/canchas.js`. **(6)** «🕑 Otro día u hora» mueve una reserva sin cancelarla (`reprogramar()`); «⏭ Posponer» recorre una jornada de liga y las que siguen (`torneos.liga_pausas`) y mueve sus canchas; «Se retiró» da por ganados 11–0 al rival los partidos que le faltaban a una pareja (`wo`: cuentan en la tabla, no en el ranking) y la saca de las copas. |
| Las tres que faltaban (30-nov-2026) | **Reserva cada semana**: «Repetir cada semana» crea de una vez las reservas de 4, 8, 12 o 26 semanas, atadas por `reservas_cancha.serie_id`; la semana que ya está ocupada **se salta y se avisa cuál**, nunca se encima. Al cancelar pregunta «sólo este día» o «ésta y las que siguen». **Pareja que entra tarde** (`altaTardia()`, Torneos → 2 · Inscripción, sólo durante los grupos): se le crean sus partidos contra todo su grupo; en torneo, en los turnos que faltan o en turnos nuevos al final; en liga, uno por jornada desde la primera sin jugar, agregando **un turno por jornada** antes que semanas extra, y jornadas al final sólo si no alcanza (la liguilla se recorre y las canchas se vuelven a apartar). El cupo crece con ella. **Torneo de madrugada**: el día de un torneo llega hasta donde cierran las canchas (`topeDelDia()`); con cierre a las 24:00 se sigue rechazando, y el mensaje dice dónde cambiarlo. |
| Retas libres (30-nov-2026) | Cada reta escoge **quién arma los partidos** (`retas.organiza`): `resta` = las rondas de siempre; `libre` = los jugadores se organizan solos y NO hay rondas (el paso 4 se llama «Juego»). En libre se escoge además si **se llevan marcadores** (`retas.marcadores`): con marcador, caja anota cada partido cuando se lo dictan (`anotarPartido()`, 1 contra 1 o 2 contra 2, sólo con gente de la lista) y sale la tabla y cuenta para el ranking; sin marcador no se anota nada. **Lo del bar no cambia en ningún caso**: lista, llegadas, cuenta de cada quien, bebida de cortesía y cobro. La tele dice «Juego libre» y enseña los últimos partidos. Rosendo lo pidió al probar la 2.1.3 en su computadora. |
| Retas: las canchas en vivo (30-nov-2026) | El paso 4 de TODA reta se lleva mirando las canchas (`htmlTablero()` en `vistas/retas.js`), como Rosendo lo aprobó en el boceto «RESTA Retas en Vivo»: cada jugador es una ficha (dice si debe o ya pagó); se toca una y luego a dónde va — un lugar libre, u otro jugador para **intercambiarlos**. Marcador con **− rojo y ＋ verde** por cancha. Todo viaja al servidor (`moverVivo()`, ruta `/api/retas/:id/vivo`): caja, tablets y tele ven lo mismo. **Reta libre**: el tablero se guarda en `retas.vivo` (JSON); «✔ Terminó el partido» anota el resultado (tabla y ranking) y pregunta **quién se queda** —los cuatro, los que ganaron o nadie—, porque no es torneo: por un pago juegan todo lo que alcancen y el orden lo deciden él o ellos. Los que esperan van por antigüedad; «⏫ Le toca primero» lo cambia y «🎲 Que RESTA los acomode» llena los lugares libres. **Reta con rondas**: el tablero sale de la ronda; se puede intercambiar a dos jugadores (o meter al que descansa) y llevar el marcador con ＋/−; lo demás lo sigue armando RESTA. La tele (`/tablero.html`) enseña en la libre las canchas como van, «Siguen» y la tabla. |
| Retas: que jueguen todos (30-nov-2026) | El tablero de la reta enseña **todas las canchas de la reta**, aunque la ronda no tenga partido en alguna, con el **mismo dibujo** de «Las canchas en vivo» (horizontal, red al centro; `svgPista()` en `vistas/retas.js`): equipo de la izquierda en su mitad, el de la derecha en la suya. Si sobran jugadores y canchas, `rondasIndividual()` arma **1 contra 1** en las que quedan (`retas.singles`, de fábrica encendido): con 7 y 3 canchas, un 2 contra 2 + un 1 contra 1 y descansa uno; con 2 o 3 ya se puede jugar. En una reta con rondas, caja puede **meter a uno que descansa en un lugar libre** o mandarlo a la banca (`moverVivo` → `poner`/`sacar`); un partido que se queda vacío se quita. **⚙️ Ajustes** dentro de la reta (`ajustarReta()`): canchas (aparta o suelta en la agenda), máximo, 1 contra 1 o marcador, y de ahí se llega a ⚙️ Precios y reglas (admin). Las rondas que faltan se rehacen solas; las que llevan marcador no se tocan. La migración 025 quita la raya de los nombres que ya habían entrado como «- Oscar González». |
| Retas sin rondas ni reloj (30-nov-2026) | Rosendo: «solo pagan su entrada y juegan todo lo que puedan durante ese tiempo… solo es ver las tres canchas, acomodarlos y que pasen el mayor tiempo jugando». Toda reta nueva es de **canchas en vivo** (`organiza = 'libre'`); la migración 026 pasa así a las que no han terminado y quita las rondas futuras que nadie jugó (los partidos con marcador se quedan). **No hay reloj ni botón de empezar**: al acomodar a alguien la reta queda en juego (`moverVivo`). El marcador es decisión de ellos, partido por partido: si al terminar no usaron ＋, el partido queda en su historial **sin resultado** (no cuenta en tabla ni ranking). El marcador de cada equipo va **debajo de su lado** de la cancha. «🎲 Que RESTA los acomode» llena cancha por cancha **parejo**: 2 contra 2 si alcanzan, si no 1 contra 1, nunca 2 contra 1. En el formulario sólo queda si llegan solos o en pareja, el cobro y la bebida. La invitación dice «pagas tu entrada y juegas todo lo que puedas de HH a HH». **La tele** (`pintarRetaLibre()` en `cliente/js/tablero.js`) turna cada 15 s dos pantallas: las canchas (quién juega, los puntos en cuanto hay alguno, y quién sigue esperando, con nombre) y la tabla de la reta (jugados, ganados, diferencia); sin marcadores se queda en las canchas. Arriba, el nombre y la **fecha** de la reta y su horario. **Qué reta enseña** (`tablero()`): la del botón «📺 Tele» de esa reta (`/tablero.html?reta=N`); si no, la de hoy que no ha cerrado; si hoy no hay, la que esté en juego aunque sea de otra fecha (±14 días, la más cercana); al final, la de hoy que acaba de cerrarse. Antes sólo buscaba la de hoy y, con una reta del domingo 6 jugándose el 29, enseñaba las canchas sueltas. Las rondas (`rondasIndividual()`, `vivoRondas()`, singles) siguen en el código y en sus pruebas, pero ya no se ofrecen en pantalla. |
| RESTA 3.0 va APARTE (24-dic-2026) | Rosendo: «esta versión quede como respaldo… no toques nada de ella». La 3.0 es **otro programa para Windows**, instalado junto a la RESTA anterior (la 2.0.x/2.1.x de la laptop), que se queda intacta: otro `appId` (`mx.oncesociallounge.resta3`; con el viejo el instalador la REEMPLAZARÍA), `C:\Program Files\RESTA-3\RESTA-3.exe`, icono naranja con un 3, datos en **`C:\RESTA-3`**, **puerto 8090** (la anterior usa el 8080: pueden estar abiertas las dos; a las tablets hay que darles la dirección nueva). Todo eso vive en `datos/instalacion.js`. ⚠️ **Instalada ignora `RESTA_DATOS`**: en la laptop esa variable vale `C:\RESTA-V2`, los datos de la anterior; obedecerla sería escribirle encima (su variable propia es `RESTA3_DATOS`). **La primera vez que se abre copia los datos** (`datos/traer-de-la-anterior.js`): busca en `RESTA_DATOS`, `C:\RESTA-V2` y `C:\RESTA`, escoge la del movimiento más reciente, enseña los números y pregunta. A la anterior sólo la LEE. Deja otra copia sin actualizar en `C:\RESTA-3\copia-de-la-anterior`, que no caduca. La copia es de UNA vez: lo que se cobre después en una no pasa a la otra; para volver a copiar se cierra la 3.0, se le cambia el nombre a `C:\RESTA-3` y se abre. En GitHub, `pruebas/instalar-junto-a-la-anterior.ps1` instala las dos en un Windows de verdad y comprueba que a la vieja no le cambió nada. |
| Las versiones se publican solas (23-dic-2026) | Lo pidió Rosendo: ya no crea etiquetas ni toca «Publish release». Al fusionar a `v2` con un número nuevo en `v2/package.json`, GitHub compila, corre las pruebas y el ensayo en Windows y, **sólo si todo pasó**, crea la etiqueta y publica el instalador; el botón «Buscar actualización» lo encuentra unos 10 min después. Si el número no cambió, no publica. **Por eso fusionar a `v2` con número nuevo ES publicar**: sólo se hace con la compilación del PR en verde y cuando Rosendo pidió la versión. |
| La laptop del bar es una pantalla CHICA (23-dic-2026, 3.0.1) | Windows va al 150 %: a RESTA le quedan unos **1280 × 620**. El menú completo pide 950 y se salía de su barra («Configurar» cortado; impresora, nombre y «Salir» ilegibles). Hasta 1160 px de alto la barra se acomoda (logo junto al botón de canchas, los tres botones de abajo en un renglón) y hasta 760 se aprieta más; en última instancia se recorre con el dedo. **Todo cambio de pantalla se mira a 1280 × 620**, además de tableta (800 × 1280) y teléfono (390 × 844), donde la navegación va en la barra fija de abajo (ver «El teléfono»). En esa altura el botón verde de «Cobrar» se ve completo. También: `arrancar()` ya no borra el pase de quien tecleó su PIN antes de que contestara la caja, y al **mesero** ya no le sale un aviso en inglés al entrar (se pintaba el corte que no puede ver): **todo recorrido se hace también como mesero y como caja**, no sólo como admin. ⚠️ **Norton puso en cuarentena el instalador (IDP.HELU.PSD11, «protección conductual») cuando lo bajó y abrió el comando de PowerShell** `7-PASARSE-A-RESTA-3.ps1`; bajado con Chrome y abierto con doble clic se instaló. No volver a proponer comandos que bajen y ejecuten un programa en esa laptop. |
| El teléfono (24-dic-2026, 3.0.2) | Rosendo, desde un **iPhone**: «no puedo ver la barra lateral ni cómo regresar». En pantallas de hasta 820 px (y teléfono acostado) el menú ya no va arriba: hay una **barra fija abajo** (`#barra-movil`: ← Atrás · Mesas · Canchas · Corte · ☰ Menú) y ☰ sube la barra lateral completa. Todo vive en `cliente/css/movil.css` (**siempre la última hoja**) y `cliente/js/navegacion.js`. **«Atrás» aprieta el «←» o «Cancelar» que ya tiene cada pantalla**, no lleva cuenta propia; el gesto de regresar del teléfono hace lo mismo (`popstate`) y no se sale de RESTA. Pantalla nueva = botón `id="volver-…"`. Cosas del iPhone: no tiene pantalla completa para páginas (el botón se esconde; se consigue con Compartir → «Agregar a inicio»), hay que respetar `safe-area` (cámara y raya de abajo), una casilla con letra de menos de 16 px **acerca la pantalla**, el icono tiene que ser PNG (`icono-iphone.png`), y si algo mide más que la pantalla **encoge la página entera**: rejillas con `minmax(min(380px, 100%), 1fr)`. **Dos cuentas abiertas no pueden llamarse igual:** al deshacer un cobro cuando ya hay otra «Mesa 4», la que regresa queda «Mesa 4 (cobro deshecho)»; todo cambio de nombre de una cuenta pasa por `renombrarCuenta()` (nombre y `nombre_clave` van juntos). |
| Sistema (30-nov-2026, 2.1.7) | **Respaldos cada 30 min** (`RESPALDO_CADA_MINUTOS`) y **ninguna copia pasa de 30 días** (`DIAS_MAXIMOS`), diga lo que diga `respaldo.dias_a_guardar`; se conserva el adelgazamiento (todo lo de 48 h y, más atrás, una automática por día). Lo vencido se tira al arrancar y cuando un respaldo falla. Configuración → El sistema dice «cada 30 min · se guardan 30 días · el último, hace N min». **La base nunca borra nada**: los 30 días son de las COPIAS, las cuentas (también las que deben) siguen en `resta.db` para siempre. **Pedir el PIN otra vez** (`sesion.pedir_pin_horas`, de fábrica 0 = nunca, como pidió Rosendo; 4/8/12/24 h; sólo admin, en Configuración → Quién entra): el servidor cierra las sesiones sin uso al arrancar y cada 10 min. Que la pantalla se refresque sola **no es uso**: sólo cuentan lo que cambia algo y las lecturas con `X-En-Uso: 1` (un toque en el último minuto, `cliente/js/api.js`). **Cambiar el PIN de alguien cierra sus sesiones en las otras tablets** (no en la de quien lo cambia); con el aviso `sesiones.cerradas` las tablets se van solas al PIN, también al dar de baja. **COM:** lo escrito es una pista: «COM 4», «com4» o vacío ya no impiden imprimir (`normalizarPuertoCom()`), manda la búsqueda por dirección Bluetooth. El modo windows borra sus `.bin`/`.ps1`. `red.js` deja al final VMware, VirtualBox, vEthernet, VPN y 169.254. **Apagado de Windows:** `session-end` → `cerrarAlApagarWindows()` (cierra la base al instante, sin el respaldo de al apagar; el último automático tiene a lo mucho media hora); `query-session-end` no frena el apagado. |
| Ligas: el campeón (30-nov-2026, 2.1.7) | «Es liga, no liguilla» (Rosendo): al cerrarse una liga sin liguilla, el 1.º de la tabla es campeón y el 2.º subcampeón, con los puntos de las copas. Con divisiones, cada una es «su copa» (`copaDeDivision()` en `nucleo/torneos.js`): la A como Oro (30/20), la B como Plata (20/12), la C y siguientes como Bronce (12/6). Igual con los premios en efectivo (`premiosPorDivision()`; el costo y el atajo por % los cuentan todos: antes los de la B no entraban en el costo). Se calcula desde los marcadores (`campeonesDeLiga()` en `datos/repos/ranking.js`). Una pareja retirada no es campeona, y el trofeo es de quien jugó con la pareja al menos un partido. «Terminó · los premios» y la tele salen del servidor (`premiosFinales`, `campeones`). Una liga con liguilla que por los retiros ya no deja a nadie fuera se cierra con la tabla (`sinLiguilla`). Además: los 5 puntos de «jugó el torneo» son de quien jugó al menos un partido con marcador; en el alta tardía la pareja nueva recibe su regalado 11–0 contra la retirada; «rehacer lo que falta» aparta la cancha que se quitó sólo hasta el turno siguiente a su último partido; «cobrado» descuenta el descuento de la cuenta aunque siga abierta; la tele no anuncia regalados ni turnos vacíos en «Sigue» y dice la fecha de la otra jornada. |
| Retas: dos con el mismo nombre (30-nov-2026, 2.1.7) | Rosendo: «fusionar los nombres, o poner apodo, o nombre y apellido». En Mesas sólo hay una cuenta abierta por nombre: si al marcar «Llegó» ya hay otra «Reta · Carlos» abierta, `llego()` no hace nada y contesta `mismoNombre` («Ya hay una cuenta abierta «Reta · Carlos» (de …). ¿Es la misma persona?»). **Sí, es él** (`juntarCon`) junta su reta en esa cuenta; **No, es otro** (`otroNombre`) le pone apellido o apodo en la lista y su cuenta es «Reta · Carlos Luna» (si también choca, vuelve a preguntar). En la misma reta sólo se distingue. El nombre del chat queda en `retas_jugadores.nombre_chat` (migración 028) para que volver a pegar el chat no lo duplique; en Clientes son dos hasta que se unan. `abrirCuenta` de Mesas no cambió. Además: la renta en parejas fijas cuadra al centavo (`repartirPorRenglon()`; si el centavo non sólo lo podrían pagar parejas, se queda sin cobrar, nunca se cobra de más); cancelar en Mesas la cuenta de una reta reparte su renta al momento (`despuesDeCancelarCuentaDeReta`); «Falta que paguen» (`faltanDePagar`) no incluye canceladas; la tele de una reta cerrada sólo enseña resultados; «Cobrado de la reta» descuenta cualquier descuento (sale del ticket); `crearReta` es `libre` de fábrica. |
| Lo vendido hoy (30-nov-2026, 2.1.7) | Botón 📊 en la barra lateral (`corte.ver`: caja y admin) y desde Corte de caja. TODO lo que salió, por familia y producto con su variante del submenú («Cerveza 12 · Sol 7 · Heineken 5»), en tres montones: **cobrado**, **en mesas abiertas** (anotado, sin cobrar) y **de cortesía** (aunque la mesa siga abierta). Lo cancelado no cuenta. Sale de los renglones de las cuentas, no del almacén (la michelada es michelada). «Hoy» es **la noche del bar**: el turno abierto; si no hay, el último que se abrió o se cerró hoy; si no, el último, dicho así. Se escoge otro turno o un día entero (que incluye lo cobrado sin caja y lo de la v1). La renta de cancha sale como «Renta de cancha», por cancha. Lo arma el servidor (`agruparVendido()` en `nucleo/corte.js`, `datos/repos/vendido.js`, `GET /api/vendido`); se imprime con la plantilla `vendido` (`POST /api/vendido/imprimir`). El viejo `vendidoHoy()` del almacén se quitó. **Canchas (2.1.7):** las palas fuera se cuentan de todos los días (`palasFueraDelBar()`), con aviso «Familia Ruiz no ha regresado 3 palas» y «Recibir palas»; un horario de más de 24 h o que cierra antes de abrir se rechaza (`problemaDeHorario()`); no se reservan días pasados (con cierre de madrugada, a las 0:40 todavía se aparta lo que falta de la noche); `sincronizar()` sólo sube la versión de la cuenta si cambia el precio de la renta (antes, en tiempo libre, cada minuto daba «esta cuenta cambió» al mesero). |
| Cuentas por cobrar (30-nov-2026, 2.1.7) | Rosendo: guardar las cuentas que no se pagaron «hasta que regresa el cliente o hasta finalizar la cuenta, ya sea por el cobro o incobrable, y apartarla por si algún día regresa poder revivirla». **📌 Apartar** (caja/admin, permiso `cuenta.apartar`; en la cuenta y en el cobro, «Apartar lo que falta»): la cuenta sigue `abierta` pero con `apartada` puesto; sale de Mesas, **no impide cerrar la caja**, no se le anota, cobra, descuenta ni deshace nada; una cancha en juego no se aparta. Se anota motivo y, si se quiere, quién debe y su teléfono (queda en Clientes). **Incobrable** = cancelada con «se lo tomaron» y algo por cobrar (`cuentas.incobrable`). Las dos salen en «📌 Por cobrar», abajo de Mesas, y se **reviven** (↩): vuelven a Mesas con fecha de HOY (el ticket y «Ventas de un día» no reescriben días pasados) y con «(debía del DD/MM)» si son de otro día o chocan con una abierta; el candado del nombre (migración 027) deja fuera a las apartadas. **El cajón sale de los PAGOS que entraron en el turno (`pagos.turno_id`), las ventas de los TICKETS**; el corte (pantalla y papel) explica la diferencia: «abonos de cuentas sin cerrar» y «ya cobrado en otro turno». Ejemplo: el sábado tres amigos pagan $100 c/u y Beto se va debiendo $100 → el sábado entran $300 y cuadra; el miércoles Beto paga $100 → vendido $400, menos $300 cobrados el sábado = entró $100, y cuadra. Un pago sin turno (todos los de antes de la 027) cuenta donde se cerró su cuenta: ningún corte viejo cambia. No se deshace un pago de un turno cerrado. Las canceladas del corte salen de `eventos`, entre la apertura y el cierre de la caja (una incobrable revivida sigue en el corte de su noche). Apartar y revivir no mueven el almacén; cobrar una incobrable revivida vuelve venta su merma. Una apartada con abonos no se puede dar por incobrable (sus abonos ya están en un corte): se revive y se le pone descuento por lo que falta. Retas, torneos y el reloj de canchas no tocan una apartada. |
| Cancelar no es deber (24-dic-2026, 3.0.2) | Rosendo, con captura: «ya no deben estar… aun cuando ya se cancelaron siguen saliendo». Lorena cancelaba «se cobró con nota» y «pago en efectivo» diciendo «sí, se lo tomaron», y RESTA las guardaba como deuda para siempre. Ahora al cancelar hay **tres respuestas**: no se sirvió nada · se lo tomaron y **no deben nada** (baja del almacén, no va a la lista) · se lo tomaron y se fueron sin pagar (va a 📌 Por cobrar). En el servidor son dos datos: `seConsumio` (almacén) y `quedaDebiendo` (lista; si no llega, vale lo de `seConsumio`). En la lista, **🗑 Quitar de la lista** una o todas las canceladas (`cuentas.quitada`, migración 029, `quitarDePorCobrar()`): no borra nada, siguen en el corte de su noche y se regresan desde Corte de caja → «🗑 Quitadas de Por cobrar». Se mandan los ids que la caja está viendo, nunca «todas». Una apartada primero se da por perdida (y ahí mismo se puede quitar), para que el almacén se entere. `estado.cerrandoAqui` evita el aviso falso «se canceló desde otra pantalla» en la tablet que la canceló. |
| Plantilla de la carta | Se baja **llena** (`GET /api/carta/plantilla`), se corrige en Excel y se sube. La columna **Clave** ata cada renglón a su producto: permite renombrar sin duplicar, y es lo que distingue «mi carta completa» de «la lista del proveedor». Sólo con ella se ofrece dar de baja lo que falte — y **dar de baja, nunca borrar**, con la lista enfrente y la casilla apagada. Sólo se reconoce la columna llamada «Clave» (no «Código» ni «ID»: la lista de un proveedor con códigos 1, 2, 3 renombraba los productos 1, 2, 3). La hoja lleva una **«Marca de la hoja»**: una existencia igual a la que había al bajarla no se toca, así subir en la noche la hoja de la tarde no regresa al almacén lo vendido entre medio. Si dos renglones traen la misma Clave (se copió uno en Excel), la Clave se la queda el que conserva el nombre. |
| Revisión del 30-nov-2026 (2.1.6) | Revisión completa antes de producción: recorrido en navegador y seis revisiones por área, cada falla con su prueba (`pruebas/revision-216-*.test.js` y `pruebas/recorrido-http.test.js`, que entra por HTTP con PIN y folio como la tablet). Lo que quedó decidido: **(1) Avisos:** un `new Error('mensaje')` simple de los repos sale como aviso (400) con su mensaje (`esAvisoParaLaPersona()` en `servidor/index.js`); antes la caja leía «Algo falló en el servidor» al cobrar con menos efectivo o cancelar sin motivo. Las fallas de programación (otra clase, o con `.code`) siguen siendo 500. **(2) Folio repetido:** devuelve lo guardado y **no vuelve a imprimir** ticket, comanda, cuenta ni corte; la versión de la cuenta se revisa dentro del folio. **(3) Cobro:** los billetes de atajo se **suman** ($500 + $100 = $600); «Dividir» **recuerda** entre cuántos («Entre 3 · ya pagaron 1») y a la última le toca justo lo que falta; un **pago parcial en efectivo abre el cajón** (pulso sin papel, `abrirCajonDePago()`); «cada quien lo suyo» cobra al último exactamente lo que falta (nada de mesas debiendo un centavo); lo tecleado en pesos se lee con `aCentavos()` también en las ventanas de descuento, propina, «una cantidad» y fondo. **(4) Lo pagado manda:** no se cancela una cuenta con pagos (se deshacen o se cobra lo que falta); una cortesía, descuento, propina o renglón quitado que dejaría el total **debajo de lo ya pagado** se rechaza; si deja la cuenta **justo pagada**, se cierra sola con su ticket; no se deshace un pago de un **turno ya cerrado**. **(5) Almacén:** anular un cobro **devuelve** lo descontado (`devolverVenta()`), así volver a cobrar no descuenta dos veces; lo que **nunca se ha contado** sale gris «sin contar todavía», no «se acabó», y no entra en la lista de compras; la proyección no toma dos copas de antier por «2 a la semana». **(6) Canchas:** con las canchas cerradas (antes de abrir o pasado el cierre) no se juega ni se empieza: el aviso dice dónde cambiar «Cierran»; empezar antes de su hora no puede ser encima de otra reserva; **la hora la pone siempre la laptop**, nunca la tablet; en el cobro mixto, quien empezó antes y se pasó paga cada fracción a la tarifa de cuando de verdad la jugó; la pantalla **sigue al día de hoy** (RESTA pasa días prendida) y no brinca a hoy cuando otra tablet reserva mientras se mira otro día. **(7) Impresión:** el guion del puerto COM tiene **70 s** (sus esperas suman ~55 s; con 45 s se mataba a media impresión y el ticket salía dos veces); quitar de la cola el papel que se imprime ya no se lleva el de atrás; folio y nombre largo van en renglones aparte; ä ë ö ç salen en el papel. **(8) Sistema:** máximo 10 personas activas; el freno a los PIN se duplica (30 s … 15 min); los folios de más de 3 días se limpian al arrancar y cada 6 h; respaldos: todos los de 48 h y, más atrás, uno automático por día (los de cierre, apagado y manuales, 30 días); un cliente que sólo tiene su número abre la cuenta como «…2222», no con el número entero. **(9) Retas:** el chat entiende «yo + Ana 🎾», «yo + Ana y Beto» (dos personas), «yo, pero no llego antes de las 3» (es un sí), «siempre no» y «ya no vamos» (bajas, con los que traía); en parejas fijas, «Ana: ya no voy» deja a Carlos pagando UNA entrada; al subir el máximo o bajarse una pareja, suben los de la espera; la renta repartida se vuelve a repartir al acomodar a alguien en una reta de canchas en vivo y al agregar una cancha; en la **tele**, un jugador cuyo nombre es un teléfono sale «Jugador ···2222»; el nombre de fábrica sigue al día escogido («Retas lunes»); dos pantallas a la vez: la pantalla manda lo que veía y si la cancha ya cambió el servidor se niega y la pantalla se recarga (un «Terminó» atrasado ya no termina el partido nuevo); «🎲 Que RESTA los acomode» nunca arma 2 contra 1; sólo se anotan partidos con gente que llegó; una reta no aparta una cancha donde están jugando en tiempo libre; quien llegó del chat con su número abre la cuenta «Reta · …2222» (Mesas la ven los meseros); la tarjeta de una mesa con una parte pagada dice cuánto falta. **(10) Torneos y ligas:** con grupos de distinto tamaño, `clasificar()` compara **por partido jugado** (multiplicando en cruz, sin decimales): un 2–2 de un grupo de 5 ya no le quita el lugar en Oro a un 2–1 de un grupo de 4; si se retira la pareja que esperaba en la final, el rival pasa solo (wo); el trofeo y sus puntos son de **quien jugó la final** (nombres guardados con el marcador), no del suplente de después; mover un partido a un turno nuevo vuelve a apartar el día y respeta el cierre; «rehacer lo que falta» ya no encima partidos tras un retiro o un «◀»; en liga sin liguilla, los premios por % se reparten en la tabla; «por cobrar» lo calcula el servidor renglón por renglón (una inscripción de cortesía no es deuda); con los mismos puntos va primero el de más nivel; el unido sale con su nombre bueno; la tele de torneos tapa teléfonos igual que la de retas (`taparTelefonos()` en `nucleo/clientes.js`, una sola regla para las dos). En torneos y ranking, como en canchas y retas, **la ruta quita `ahora`**: la hora siempre la pone la laptop. |

---

## Contexto de la instalación real

- Negocio: **ONCE Social Lounge**
- Impresora en producción (recomprobado el 2-sep-2026 en la laptop del bar):
  se llama **`POS-80`** en Windows —no `POSPrinter POS80`, que era el nombre
  viejo— y está en el puerto **`COM4`**.
- 🛑 **Clavar la impresora en COM4 la dejó MUDA, y el motivo no se ve por
  ningún lado.** El 18-sep-2026, después del script 5 y del reinicio: la
  impresora encendida, emparejada, su puerto bien puesto en el registro
  (`SERIALCOMM` decía `DeviceBthModem0 -> COM4`)… y RESTA seguía diciendo
  que COM4 «no se resuelve en un puerto serie válido». La causa: **el spooler
  tenía secuestrada la etiqueta COM4** por las dos impresoras de Windows
  duplicadas (`POS-80` y `POS 80`), las dos con puerto `COM4:`. Mientras la
  impresora estuvo en COM3 no se notaba, porque COM3 no chocaba con nadie.
  Se arregla con `6-LIBERAR-EL-PUERTO-COM4.ps1`. **Antes de culpar a la
  impresora, mirar a qué apunta la etiqueta:**
  `QueryDosDevice('COM4')` — si contesta `DeviceNamedPipeSpoolerCOM4`,
  el aparato no tiene nada que ver.
- ⚠️ **NO instalar el driver POS-80 de `C:POS Printer Driver V11.3.0.3`.**
  RESTA escribe **directo al puerto COM** y no usa driver de impresora para
  nada. Instalarlo crea otra impresora de Windows apuntando a COM4 y vuelve a
  provocar exactamente el secuestro de arriba. El «El controlador no está
  disponible» que enseña la pantalla de Bluetooth es del perfil de impresora
  Bluetooth y es **cosmético**: el camino que usa RESTA (SPP / puerto serie)
  no lo necesita.
- ✅ **El 18-sep-2026 se corrió por fin `5-IMPRESORA-CLAVADA-EN-COM4.ps1`** en
  la laptop del bar. Quedó: el «Inicio rápido» **apagado**
  (`HiberbootEnabled = 0`), la impresora clavada en **`COM4`** buscada por su
  dirección Bluetooth, y el puerto entrante desterrado a **`COM20`**. ⚠️ El
  puerto nuevo **no responde hasta reiniciar la laptop**: abre, pero la
  escritura se queda colgada («La escritura superó el tiempo de espera»).
  Mientras tanto el número viejo sigue sirviendo. No es una avería, es el
  reinicio que el script pide.
- 🔁 **Y volvió a cambiar: el 18-sep-2026 la impresora amaneció en `COM3`**, con
  el puerto entrante en `COM4` — otra vez al revés que el 2-sep. La impresora
  `POS-80` de Windows se quedó apuntando a `COM4` (`PrinterStatus = Error`) y
  RESTA estaba en modo `windows`: cinco tickets aceptados por el spooler, cinco
  tickets atorados, **cero avisos**. Se dejó en modo `com` con `COM3`, que es el
  único modo que se busca el puerto solo. **Eso significa que el «Inicio rápido»
  estaba encendido otra vez** (`HiberbootEnabled = 1`): lo vuelve a poner
  Windows Update, así que hay que revisarlo cada vez que la impresora falle sin
  motivo. El ahorro de energía de la antena sí seguía apagado.
- ⚠️ **El número de puerto COM NO es fijo: cambia al reemparejar.** El
  25-ago-2026 la impresora estaba en `COM3` y el entrante en `COM4`; el
  2-sep-2026, después de volver a emparejarla, quedó **al revés**. Nunca
  confiar en el número: hay que preguntarle a Windows cuál puerto está atado
  a la dirección de la impresora. El que sirve es el que trae
  `..._LOCALMFG&005D\..._6632419C81FD_...` en su `InstanceId`; el que trae
  `..._000000000000_...` es el puerto Bluetooth *entrante* y no lleva a
  ninguna parte. Se averigua con:
  `Get-PnpDevice -Class Ports | ForEach-Object { "$($_.FriendlyName) -> $($_.InstanceId)" }`
- ✅ **La impresora es Bluetooth CLÁSICO (SPP), no BLE.** Ya no es una duda:
  el puerto bueno es `Serie estándar sobre el vínculo Bluetooth`, atado al
  aparato `BTHENUM\DEV_6632419C81FD` («Bluetooth Printer»), dirección
  `66:32:41:9C:81:FD`. Windows sí puede imprimir en ella.
- ⚠️ **El emparejamiento se puede caer solo.** El 2-sep-2026 la impresora
  aparecía «sin emparejar» aunque su llave seguía en el registro, no existía
  ningún puerto COM, y la impresora `POS-80` de Windows estaba en
  `PendingDeletion` con una página de prueba de 6 MB atorada en la cola. Se
  arregló así, en este orden: (1) parar la cola de impresión, borrar
  `C:\Windows\System32\spool\PRINTERS\FP*.SHD` y `.SPL`, arrancarla otra vez;
  (2) volver a emparejar la impresora; (3) recrear la impresora de Windows
  apuntando al puerto COM nuevo. Síntoma para reconocerlo: `Get-Printer`
  dice `Error, PendingDeletion` y `Get-PnpDevice -Class Ports` no devuelve
  nada.
- ⚠️ **La causa de que el emparejamiento se caiga sola es el «Inicio rápido»
  de Windows** (`HiberbootEnabled`, encontrado encendido el 2-sep-2026). Con
  él, «Apagar» no apaga: Windows congela el estado del Bluetooth y lo
  descongela al prender. Pero la impresora sí se apagó de verdad, así que
  Windows despierta creyendo cosas que ya no son ciertas y la vinculación se
  rompe. Se apaga con `v2/instalacion/5-IMPRESORA-CLAVADA-EN-COM4.ps1`, que
  además **clava el puerto en COM4 buscando a la impresora por su dirección
  Bluetooth**, mueve a quien esté sentado ahí, y reserva el número para que
  ningún aparato nuevo lo pida. Se deshace con `-Deshacer`; se mira sin
  tocar nada con `-SoloVer`.
- ⚠️ **CADA actualización vuelve a poner el arranque automático.** El
  `customInstall` de `escritorio/instalador.nsh` escribe la clave
  `HKLMSoftwareMicrosoftWindowsCurrentVersionRunRESTA` y recrea el
  acceso directo «RESTA» del escritorio — **también al actualizar**, no sólo
  en la primera instalación. Comprobado el 2-sep-2026 al instalar la 2.0.15
  encima de la 2.0.14. Mientras la v1 siga siendo la caja hay que volver a
  correr `v2/instalacion/1-PREPARAR-V2-AISLADA.bat` como administrador
  **después de cada actualización**; si no, la v2 arranca sola al prender la
  laptop y compite por la impresora con la v1. Se comprueba con:
  `Get-ItemProperty 'HKLM:SoftwareMicrosoftWindowsCurrentVersionRun' -Name RESTA`
- ⚠️ **La v1 y la v2 se pelean por la impresora.** La v1 imprime por el
  **spooler** de Windows (`C:\RESTA\agente-impresion.ps1`, que escucha en el
  puerto HTTP 9100); la v2 escribe **directo al puerto COM**. Son dos caminos
  al mismo aparato: mientras el trabajo de uno está en vuelo, el puerto está
  ocupado para el otro. Además el agente de la v1 arranca **dos veces** —hay
  dos accesos directos, «ONCE Agente Impresion.lnk» y «RESTA Impresion.lnk»,
  al mismo `.vbs`— y el segundo siempre muere sin poder tomar el 9100. Nada
  de esto se tocó mientras la v1 fue la caja.
- ✅ **El 18-sep-2026 la v2 pasó a ser la caja y la v1 dejó de imprimir.** Se
  movieron sus dos accesos directos del arranque —«ONCE Agente Impresion.lnk»
  y «RESTA Impresion.lnk»— a `C:RESTAaccesos-directos-quitados` (movidos,
  no borrados: se devuelven en un minuto) y se paró el agente. El puerto 9100
  quedó libre y ya no hay dos programas peleando por la impresora. La v1 sigue
  instalada y se puede abrir en Chrome para consultar lo viejo; lo único que
  no hace es imprimir.
- ⚠️ **Las ventas de la v1 viven en el `localStorage` de Chrome, y**
  **`C:RESTARespaldos` está VACÍA** (comprobado el 18-sep-2026). Si algún día
  se desinstala la v1 o se borra el perfil de Chrome, ese historial se pierde
  y no hay copia en ningún archivo. Antes de tocar nada de eso, sacar el
  respaldo desde la propia v1.
- ⚠️ **En la laptop del bar los datos de la v2 NO están en `C:\RESTA`, sino en
  `C:\RESTA-V2`.** Los aparta ahí `1-PREPARAR-V2-AISLADA.bat`, con la variable
  de entorno `RESTA_DATOS` del usuario, para que la v2 no toque nada de la v1
  mientras la vieja siga siendo la caja. La base buena —42 cuentas y 34
  tickets reales al 2-sep-2026— es `C:\RESTA-V2\resta.db`. En `C:\RESTA` quedó
  una `resta.db` de 4 KB abandonada, de antes del aislamiento: **leer esa da
  respuestas falsas**. Antes de mirar ajustes de producción, comprobar primero
  `[Environment]::GetEnvironmentVariable('RESTA_DATOS','User')`.
- Ajustes reales de la impresora al 2-sep-2026 (en `C:\RESTA-V2\resta.db`):
  `impresora.modo = com`, `impresora.com = COM4`, `impresora.nombre = POS-80`,
  `impresora.activa = 1`, `impresora.comanda = 0` (la comanda de barra está
  apagada a propósito; el ticket y la cuenta sí salen).
- 🛑 **El modo `com` NUNCA había funcionado.** Comprobado en la laptop del bar
  el 2-sep-2026: cada ticket moría en 2 s con «El puerto de la impresora es
  COM4, pero no se deja abrir», mientras el puerto se abría perfecto en 64 ms
  desde Windows. La impresora estaba encendida, emparejada y lista. Eran dos
  fallos encadenados, y los dos culpaban a la impresora:

  1. **Node NO puede escribir en un puerto COM de Windows.** Un puerto serie
     exige abrirse en EXCLUSIVA y libuv siempre abre compartiendo, así que
     `writeFile('\\\\.\\COM4')` —y `open()` con cualquier bandera— falla con
     un `UNKNOWN: unknown error` que no dice nada. No es un permiso ni un
     ajuste: no se puede, y punto. **Se hace por PowerShell, con el
     `SerialPort` de .NET.** Cuesta ~1 s por ticket, y ése es el precio.
  2. **`mode COM4:` falla SIEMPRE en un puerto Bluetooth virtual** («El
     dispositivo COM4 no está disponible en este momento»), porque la
     velocidad de un enlace de radio no se puede fijar. Usarlo como prueba de
     que el puerto existe era lo que hacía que RESTA se rindiera sin llegar a
     tocarlo. Ya no se usa en la ruta Bluetooth.

  Tres detalles del arreglo que **no se deben quitar**:
  · Se espera a que `BytesToWrite` llegue a 0 antes de cerrar. Cerrar de golpe
    corta el ticket: .NET da por escrito lo que aún está en la cola de la
    radio, y lo último del papel es justo el comando de cortar.
  · Se reintenta **sólo `Open()`, nunca `Write()`**. Al cobrar salen comanda y
    ticket casi juntos y el segundo se encuentra el puerto todavía tomado
    («Se ha denegado el acceso al puerto»); reintentar la escritura sacaría el
    ticket dos veces y descuadraría la caja.
  · Si el puerto apuntado no contesta, se busca el verdadero por dirección
    Bluetooth y **se apunta el número nuevo** (`impresora.com`), para no pagar
    la búsqueda en cada ticket ni enseñar un puerto falso en Configuración.
- ⚠️ **La antena Bluetooth es USB y Windows tiene permiso para dormirla.**
  Es la causa de que el primer ticket después de un rato tranquilo marque
  error y salga al minuto. Se arregla corriendo, una vez y como
  administrador, `v2/instalacion/3-BLUETOOTH-SIEMPRE-DESPIERTO.ps1`
  (se deshace con `-Deshacer`). No toca la impresora ni el emparejamiento.
- ⚠️ **En la laptop del bar hay Norton 360**, y analiza entero el instalador de
  108 MB antes de soltarlo: por eso «Buscar actualización» parece quedarse
  colgado un buen rato y luego funciona. Se calla excluyendo
  `C:Program FilesRESTA` y `C:RESTA-V2` en **las dos** listas de Norton:
  la de exploraciones y la de «Auto-Protect, SONAR y Download Intelligence».
  La segunda es la que quita la espera al descargar.
- La v1.3.0 guarda todo en `localStorage` de Chrome + `C:\RESTA\Respaldos`.
  Esa fragilidad es el motivo principal de la v2.

---

## Entorno

- **Desarrollo:** Linux (la máquina de Rosendo)
- **Producción:** Windows 11 (la laptop del bar)
- La impresora y el instalador **no se pueden probar en Linux**. Para eso
  existe el modo de impresora `simulada`, que escribe el ticket a un archivo
  en vez de mandarlo a papel.

---

## Referencia de la versión vieja

El código bueno de la v1 está en **`github.com/endoferrari/RESTA`, v1.3.0**
(2759 líneas). El `RESTA.html` de la carpeta local es una versión anterior,
más corta, **desactualizada**. Al buscar cómo funcionaba algo en la v1,
usar siempre el de GitHub.

La v1.3.0 tiene: logo en ticket, descuentos, propinas, cortesías, familias
de productos, comanda a barra/cocina, cierre de turno, teclado en pantalla,
respaldo automático a carpeta y actualizador desde GitHub. **Todo eso debe
existir en la v2 antes de considerarla terminada.**
