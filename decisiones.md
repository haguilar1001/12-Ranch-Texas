# decisiones.md — Parque Ranch Texas

Registro de decisiones tomadas y pendientes. Fecha de referencia inicial: 2026-08-02.

## Decisiones tomadas

### Despliegue e infraestructura
- **Nube en Railway.** Repo en GitHub, app Next.js + PostgreSQL administrado en Railway, deploy
  automático desde GitHub, `prisma migrate` en el pipeline. Docker Postgres solo para desarrollo.
  Cuentas de GitHub/Railway ya creadas por el responsable.
- Escaneo y consentimientos como **PWA con cola offline (IndexedDB)** para tolerar microcortes de
  internet (Starlink en instalación). Taquilla/impresión dependen de conexión con colas resilientes.
- **Trade-off aceptado:** con Railway, si se cae internet la taquilla se ve afectada; se mitiga con
  colas y con la PWA para lo más sensible (escaneo/consentimiento).

### Stack
- Next.js App Router + TypeScript + Tailwind; Prisma ORM; auth propia (JWT en cookie httpOnly),
  sesión corta en caja; pruebas con Vitest.

### Reglas de negocio
- **Tarifa todo incluido** (parque + todas las atracciones, sin cobro extra).
- **$60.000 solo adulto y niño.** **Bebé (≤2 años) = $0** y **adulto mayor (+70) = $0**; ambos
  generan manilla igual.
- Tipos `atencion` e `invitacion` no pagan pero exigen **motivo + autorización**.
- Tarifas con **vigencia por fechas**; nunca se sobrescriben (nueva fila con `vigente_desde`).
- **Acceso:** parque de **una sola entrada** con **reingreso el mismo día** (regla `entrada_salida`).
- **Aforo del parque: 3.000** personas. Sin aforo por atracción.
- Consentimiento **por atracción**.
- **Texto legal del consentimiento** ✅ *(2026-08-05):* el responsable entregó el texto OFICIAL
  (DIVERSIONES DEL OCCIDENTE S.A.S. — consentimiento informado, exoneración de responsabilidad,
  habeas data Ley 1581/2012, autorización de imagen y CCTV, contacto inforanchtexas@gmail.com).
  Reemplaza el BORRADOR; queda versionado (v2) en `scripts/consentimiento-texto.ts` + `seed.ts`.
  Nota: los "numerales" que referencia el texto asumen numeración de lista; validar con el abogado
  la numeración/formato final antes de producción.
- **Un turno por día** por caja.
- **~60 ventas/hora** en día pico (dimensionamiento).
- **Sin factura electrónica DIAN** y **sin IVA/impoconsumo** por ahora. Interface de facturación
  queda lista pero inactiva.
- Festivos oficiales de Colombia (con traslado Emiliani) + **temporada alta editable**.
- **Operación NO restringida por calendario:** el parque también abre **entre semana cuando hay
  eventos**. El día operativo se define porque se abre un turno de caja, cualquier día. `dim_fecha`
  solo lleva banderas informativas; no bloquea la operación. (Futuro: bandera/tabla `eventos` para
  analizar días de evento en Power BI.)

### Caja, cuadre e impresión de manilla
- **Cuadre diario consolidado por FECHA DE LA VENTA** ✅ *(2026-08-10):* el consolidado del día agrupa
  las ventas por su `creado_en` (día calendario, hora Bogotá), **no** por la fecha de apertura del turno.
  Así una venta aparece siempre en el día en que ocurrió, aunque el turno lleve días abierto (evita que
  se "pierda" del día si alguien no cerró caja). Ventana del día: 00:00:00 a 23:59:59.999 America/Bogota.
- **Arqueo del cajón por turno, no en el consolidado** ✅ *(2026-08-10):* base inicial, efectivo contado
  y diferencia son concepto de **cierre por turno** (el cajón se cuenta al cerrar) y viven en el cuadre por
  turno. El consolidado del día muestra solo **ventas + efectivo recaudado** (ventas efectivo + otros
  ingresos − egresos). Mezclar ambos daría números engañosos (p. ej. sumar la base de un turno multi-día
  en varios días). Ruta: `/admin/cuadre` (supervisor+) con CSV; lógica en `lib/caja/cuadreDiario.ts`.
- **Tipos de visitante y tarifas editables desde admin** ✅ *(2026-08-10):* `/admin/tarifas` (solo admin)
  crea/edita tipos y cambia tarifas con vigencia (nunca sobrescribe). Antes solo por `seed`.
- **Buscador de manillas** ✅ *(2026-08-10):* `/admin/manillas` (supervisor+) por consecutivo o n.° de
  venta; reimprimir/anular siguen a nivel venta (auditadas).
- **Impresión de manilla — hardware y driver** ✅ *(2026-08-10):* el QR único va impreso **en la manilla
  misma** (lo que se escanea en puerta). Compra definida: **Zebra ZD411d** (térmica directa, ZPL) +
  manilla **Z-Band Splash 1"** (el parque tiene piscinas/chorros → media acuática; soporta inmersión).
  El **tipo** de visitante va impreso **en texto** (no por color de manilla: un solo rollo blanco, sin
  cambios de rollo que frenen la caja). Driver ZPL en `lib/impresion/zpl.ts` (QR magnificación 4), envío
  por **Zebra Browser Print** desde el navegador del cajero (`lib/impresion/browserPrint.ts`); el SDK
  propietario se instala aparte (ver `public/vendor/README-zebra.md`). **Pendiente:** conectar el equipo
  físico cuando llegue.

### Marca
- Logo: **Ranch Texas Express** (tema western). Paleta:
  - Marrón oscuro `#3B2416`
  - Crema `#F4EAD7`
  - Dorado/mostaza `#C79A3C`
  - Verde hoja `#57A23C`
- Archivo del logo esperado en `public/logo.png` (lo sube el responsable; placeholder mientras tanto).

## Pendientes
- **(P1) Lista final de atracciones.** ✅ *Parcial (2026-08-05):* el responsable envió las **9 atracciones
  que EXIGEN consentimiento**: Mario Karts, Karts Fórmula 1, Karts Buggies, Karts Areneros, Karts Playeros,
  Motocross, Botes, Paseo Caballo, Paseo Pony (ya en `seed.ts`). **Falta** la lista de atracciones/zonas
  que NO exigen consentimiento (piscinas, etc.) para completar el catálogo.
- **(P2) Tabla de requisitos de edad/estatura por atracción.** La envía el responsable.
- **(P3) Medios de pago:** el responsable está verificando la lista propuesta (efectivo, débito,
  crédito, Nequi, Daviplata, transferencia, bono/convenio).
- **(P4) Logo definitivo.** El logo "Ranch Texas Express" enviado NO es el final; el responsable
  enviará el correcto. La paleta de marca actual es **provisional** y se ajusta en un solo lugar
  (`tailwind.config.ts` → colores `ranch`). Archivo esperado en `public/logo.png`.

### Venta histórica (Excel)
- Se cargó la venta histórica desde `D:\Datos\13 - Ventas No Salud\01 - Ranch Texas.xlsx`
  (hoja "Datos", columnas FECHA/PRODUCTO/VALOR/NEGOCIO) a la tabla **`ventas_historicas`**.
- Es data **agregada por fecha y línea de producto** (no transaccional), separada del modelo de
  ventas en vivo. Alimenta los comparativos año vs año en Power BI (F7/F8).
- Rango 2020-01 a 2026-07; **5.302 filas** válidas (se omiten 1.465 sin valor); total
  **$20.906.273.922**. 19 productos (ENTRADAS domina con ~$14.700M).
- Granularidad mixta: 2020–2021 mensual, 2023–2024 diaria. Se guarda por fecha; Power BI agrupa.
- **Solo se carga RANCH TEXAS** (decisión del responsable). Los demás negocios de la carpeta NO se
  cargan. Total cargado: **5.302 filas · $20.906.273.922** (2020-01 a 2026-07).
- Importador genérico e idempotente por `origen` (nombre de archivo); detecta encabezado por nombre de
  columna. Por defecto apunta solo a `01 - Ranch Texas.xlsx`. Soporta carpeta (multi-negocio) si en el
  futuro se decide consolidar varios: `npm run import:historico -- "<carpeta o xlsx>"`.
- Calidad de datos del origen (Ranch Texas): granularidad mixta (2020–2021 mensual, 2023–2024 diaria);
  1.465 filas sin valor omitidas. Revisar antes de usar en reportes oficiales.

### Inventario de animales (Excel + infografía)
- Fuente: `D:\Escritorio\INVENTARIO ANIMALES RANCH.xlsx` (hoja "LISTADO CABALLOS", que en realidad es
  el censo general) + infografía de consumo mensual de alimento.
- El censo viene **por grupo con cantidad** (no por individuo): PATOS 47, PECES KOY 300 (aprox.),
  GALLINAS PONEDORAS 96, etc. → se agregó `Animal.cantidad` (default 1 = individuo). **29 grupos,
  683 cabezas** (Mojarras sin cantidad, por confirmar).
- Categorías derivadas: Caninos, Bovinos, Caprinos, Ovinos, Aves de corral, Aves ornamentales,
  Lagomorfos, Peces, Reptiles, Fauna silvestre. Tigrilla y Ocelote marcados "pendiente entregar a
  Amigos de la Fauna" (fauna silvestre, no de exhibición permanente).
- Alimento (9 ítems con costo por bulto/kg, consumo mensual $5.357.000). **Por confirmar:**
  unidad/costo unitario de **Acuatilapia** (solo total $305.000/mes) y desglose de "Aves en general".
- Carga idempotente con `npm run import:animales` (reemplaza los animales inventados de `seed:boceto`).

### Alimentación y ubicación de animales (F11, 2026-08-24)
Decisiones del responsable en la entrevista previa:
- **Alcance:** dieta (parámetro) **+ bitácora diaria** de lo realmente entregado, con descuento de
  existencia del alimento.
- **Individual vs. grupal:** campo `modo` en cada ración. `individual` = la cantidad es **por cabeza**
  y se multiplica por el censo del grupo (800 g × 10 perros = 8 kg/día); `grupal` = la cantidad es el
  **total del lote**, sin importar cuántos sean. Era imprescindible: los datos reales mezclan las dos
  formas ("800 g/animal" vs. "5 kg diarios entre el lote").
- **Ubicación:** recinto actual en el animal **+ historial de traslados** (`traslados_animal`), con
  fecha, origen, destino, cabezas y motivo. La capacidad del recinto **avisa pero no bloquea**.
- **Captura:** formularios CRUD dentro de `/admin/animales` (antes era solo lectura).

Decisiones técnicas derivadas:
- **Nada de decimales.** Las cantidades de alimento se guardan como entero en **unidad base**
  (gramos, mililitros o unidades), igual que el dinero se guarda en pesos enteros. `Alimento.equivalencia_g`
  dice cuántos gramos trae una unidad de compra (bulto de 40 kg = 40000) y permite convertir entre
  "800 g por perro" y "8 bultos al mes". Si el usuario escribe 0,8 kg se guarda como 800 g.
- **Existencia recalculable.** `alimentos.existencia_base` nunca se escribe a mano: se recalcula desde
  `movimientos_alimento` (entrada suma, salida resta, **ajuste fija el saldo** por conteo físico).
  Misma regla que el total de venta frente a su detalle.
- **Anular no borra:** el registro de alimentación se marca anulado y el kardex recibe un movimiento
  de compensación. Anular es solo de administrador.
- **Frecuencia** pasó de texto libre a enum (`diaria`, `semanal`, `quincenal`, `mensual`). El mes se
  toma de **30 días**. La bitácora es diaria, así que una ración mensual se **prorratea al día**
  (8 bultos/mes → 10,67 kg/día) para comparar planeado vs. entregado.
- Verificado contra los datos reales: la suma de costos mensuales de las 11 raciones da
  **$5.357.000/mes**, idéntico al total de la infografía.

**Respuestas del responsable (2026-08-24), ya aplicadas:**
- **Melaza viene por 20 kg**, no 40 → `equivalencia_g = 20000`. Su costo mensual no cambia
  ($312.000: 6 × $52.000); lo que cambia es el consumo real (120 kg/mes, no 240).
- **Perros: 800 g por animal al día.** Esa es la regla buena, no el agregado mensual. La ración pasó a
  `modo = individual`, `800 g`, `frecuencia = diaria`. Consecuencia: su costo baja de $880.000 a
  **$660.000/mes** (800 g × 10 perros × 30 días = 240 kg = 6 bultos) y el total del parque queda en
  **$5.137.000/mes**. La diferencia de $220.000 contra la infografía es real y queda a la vista.
- **Rol operativo de granja: aprobado.** Ver abajo.

**Rol `granja` (nuevo, 2026-08-24)**
- Se agregó al enum `Rol` (migración `20260824160000_rol_granja`). Va **por debajo de `consulta`** en la
  jerarquía a propósito: el operario **no ve ventas, caja, gastos ni el resumen de facturación del
  inicio**. Su acceso al módulo de Animales se concede aparte con `puedeOperarGranja()`, no por nivel.
- **Puede:** alimentar (bitácora), trasladar animales, crear/editar grupos y registrar movimientos de
  alimento (recibir la compra).
- **No puede:** tocar los maestros (recintos, alimentos, dieta) — eso sigue siendo de supervisor — ni
  anular registros (administrador).

**Por confirmar con el responsable:**
- **El bulto se asumió de 40 kg** para los demás concentrados (estándar en Colombia). Melaza ya
  confirmada en 20 kg.
- **Lista real de recintos** — el responsable la va a anexar; hasta entonces los 29 grupos siguen
  "sin ubicar".

**Súper Ternera** ✅ *(confirmado 2026-08-24):* lo comen **Terneros (3) y Terneras (7)**, 1 kg por animal
al día. Se partió en **dos raciones `individual`** (una por grupo), porque una ración apunta a un grupo o a
una categoría, y "Bovinos" habría arrastrado vacas, toros y toretes. Resultado: 10 kg/día = $637.500/mes
(antes $680.000 documentados). Con esto el total del parque queda en **$5.094.500/mes**; los $262.500 de
diferencia contra la infografía son el efecto de reemplazar agregados por reglas por cabeza, y quedan a
la vista para revisarlos contra las compras reales.

### Alimentación actualizada (2026-09-13)

Seis cuadros nuevos del responsable reemplazan la infografía de agosto. Carga idempotente con
`npm run alimentacion:2026 -- --confirmar` (`scripts/alimentacion-2026-09.ts`).

- **Los precios se guardan CON IVA (5%).** El parque no es responsable de IVA: el impuesto que paga
  por el alimento es costo, no un saldo a favor. Guardar el valor sin IVA subestimaría el gasto.
- **Las presentaciones cambiaron y eso mueve el costo por kilo**, no solo el precio: el maíz pasó de
  40 a 50 kg por bulto, la melaza de 20 a 30, la sal de 40 a 20 y el Italcán de 40 a 30. El supuesto
  de agosto ("todo bulto es de 40 kg") queda cerrado con datos reales.
- **Acuatilapia** ✅ resuelto: es **1 bulto/mes a $320.250**, no 2 bultos estimados.
- **Aves en general** ✅ resuelto: 6 bultos de maíz + 2 de Prepico al mes.
- **60 EQUINOS cargados por primera vez** (36 caballos, 10 potros, 14 minis). No estaban en el censo
  de agosto pese a que el Excel se llamaba "LISTADO CABALLOS". El parque pasa de 683 a **743 cabezas**.
- **La alfalfa se guarda con la equivalencia HÚMEDA (50 kg)**, no la del bulto seco (25 kg): las dietas
  están escritas en alfalfa húmeda y el bulto rinde el doble al humedecerlo.
- **El heno se mide en pacas**, no en kilos (`unidad_medida = "paca"`, $14.500 c/u). Es la única forma
  de que el costo salga bien sin conocer el peso de la paca.
- **Los perros pasan a ración grupal** (8 kg/día al lote). En agosto se confirmó "800 g por perro × 10
  perros"; el cuadro nuevo dice 12 perros y los mismos 8 kg/día, así que manda el total del lote.
- **La ración de los caprinos cuelga de la categoría, no del grupo CABRAS.** El cuadro dice "24 cabras"
  y son los 24 caprinos completos (12 cabras + 5 cabros + 7 crías), no las 12 del grupo.

**Hallazgo:** el cuadro de equinos **no suma el heno**, que son 1.200 pacas al mes = **$17.400.000** —
más que todo el concentrado equino junto. Con heno, la alimentación del parque es **$38.261.002/mes**
y no los $20.866.480 que suman los dos cuadros.

**Confirmado por el responsable (2026-09-13):**
- **La libra de la conejina es la colombiana, de 500 g**, no los 0,4536 kg del cuadro (esa es la libra
  imperial). Son 30 libras al mes = **$53.550**, no $59.029. Es la única diferencia contra el cuadro
  de la granja ($4.967.551 en la app contra $4.973.029 en el papel).
- **"Talcán" es el mismo Italcán** escrito distinto. No se crea como alimento aparte.
- **Mandan los cuadros sobre el Excel de agosto**: perros 10 → **12**, vacas 9 → **15**. No cambia
  ningún costo (esas raciones son grupales), pero deja el censo al día.
- **La paca de heno pesa 15 kg en promedio** (no es exacta). No mueve el costo — la dieta se mide en
  pacas — pero sí la lectura de la bitácora: 40 pacas al día son 600 kg, 18 toneladas al mes.

### Reparto automático de la alimentación (2026-09-14)
- **Áreas creadas:** `PESEBRERAS` (los 60 equinos: caballos, potros, caballos mini) y `GRANJA` (el
  resto de las 29 especies). Asignación inicial hecha por script directo a producción, con el mismo
  historial de traslados que deja la app.
- **La dieta ya no se registra a mano todos los días:** un cron dispara
  `npm run alimentar:auto` a las 7:00 a.m., 12:00 m. y 4:00 p.m. hora Bogotá.
  - **Equinos (categoría EQUINOS): 3 franjas** (7 a.m., 12 m., 4 p.m.). El resto de categorías:
    **2 franjas** (7 a.m., 4 p.m.). La cantidad de la ración (ya prorrateada al día en
    `cantidadPorEntrega`) se reparte entre las franjas que le tocan a esa categoría.
  - **Las raciones de "consumo libre"** (sal mineralizada y melaza de las vacas) quedan **fuera** del
    reparto automático — es acceso todo el día, no una entrega puntual. Se siguen registrando a mano
    si hace falta.
  - Cada entrega automática queda marcada (`automatico=true`, `franja`) y es **idempotente**: si el
    cron se repite o se atrasa unos minutos, no duplica la entrega del día.
  - Implementación: `lib/animales/auto-alimentacion.ts` (reglas puras, con pruebas),
    `lib/animales/ejecutar-automatico.ts` (orquesta contra la BD), `scripts/alimentar-automatico.ts`
    (punto de entrada del cron). Migración `20260914155957_f_reparto_automatico_alimentacion`.
  - **Disparador: GitHub Actions**, no Railway Cron (el responsable maneja todos sus cron por
    GitHub). `.github/workflows/alimentar-automatico.yml` corre `0 12,17,21 * * *` (UTC = 7 a.m./
    12 m./4 p.m. Bogotá) más `workflow_dispatch` para correrlo a mano. Usa el secreto de repo
    `DATABASE_URL` (la URL pública de Postgres en Railway, para que el runner externo se conecte).
    *(Se intentó primero un Cron Job de Railway; se creó y se revirtió — el responsable no maneja
    esa parte de Railway.)*

### Compras de alimento (2026-09-28)
Pestaña **Compras** en `/admin/animales` (`compras_alimento` + `compras_alimento_detalle`). Decisiones
del responsable:
- **Crea el gasto:** cada compra nace como **gasto pendiente** en el rubro `ALIMENTO DE ANIMALES`
  (se crea solo la primera vez, dentro de "Insumos y suministros"). El pago se marca en Gastos.
  Base = total con IVA, IVA = 0: el parque no es responsable de IVA (ver arriba).
- **Un solo paso:** se registra al **recibir** el pedido; cada línea genera su `entrada` en el kardex
  (`movimientos_alimento.compra_id`). No hay pedido/recepción parcial.
- **Último precio:** el `costo_unitario` del alimento pasa a ser el de la compra. Una línea en $0
  (donación) no toca el costo. Anular la compra **no** devuelve el costo anterior.
- **Permisos:** granja y supervisor registran; **anular es de administrador**, y solo si el gasto
  no está pagado (si ya se pagó, se resuelve primero en Gastos). Anular deja una `salida` de
  compensación y anula el gasto; nada se borra.
- Las líneas se escriben en la **unidad de compra** del alimento (bulto, paca, kg) y admiten fracción
  (2,5 bultos); el total se recalcula desde el detalle.

### Novedades del inventario: animales y equipos (2026-11-12)
- **La cantidad nunca se escribe a mano.** `animales.cantidad` y `equipos.cantidad` se recalculan desde
  `movimientos_animal` / `movimientos_equipo`, igual que la existencia del alimento. Editar las cabezas en
  el inventario quedó bloqueado: hay que registrar la novedad.
- **Fecha del hecho ≠ fecha de registro.** Se puede registrar hoy una muerte del lunes; el kardex se ordena
  por la fecha en que ocurrió. Si es hoy, se usa la hora actual; si es otro día, el mediodía de ese día.
  No se aceptan fechas futuras.
- **Nunca negativo.** Se rechaza cualquier novedad (o anulación) que deje el saldo por debajo de cero en
  algún momento de la historia, no solo al final.
- **Ajuste = conteo físico** y fija el saldo. Motivo obligatorio.
- **Motivo obligatorio** en muerte (causa), sacrificio, pérdida, entrega, baja, robo y ajuste.
- **Traslado parcial** (animales y equipos): las unidades pasan a un registro hermano en el destino
  (mismo nombre y grupo; en equipos además misma marca y referencia). Se crea si no existe. Dos
  movimientos enlazados (`contraparte_id`); anular uno anula los dos.
- **Equipo en 0 unidades = "dado de baja"** automáticamente; ese estado no se elige a mano.
- **Mantenimiento en proceso** pone el equipo "en mantenimiento"; al cerrarlo como realizado vuelve a
  "operativo".
- **Por decidir:** si la compra/venta de animales o equipos debe crear el gasto/ingreso automáticamente.
  Por ahora solo se guarda el valor y el tercero en la novedad.

### Cliente maestro por celular, para agilizar taquilla (2026-09-14)
- **Llave = celular, NO cédula.** La cédula queda por fuera a propósito: niños no la
  tienen, extranjeros traen pasaporte, mucha gente no la trae encima, y hoy es un
  campo opcional en taquilla — obligarla frenaría la caja en vez de agilizarla.
- **El celular se recicla y la gente lo cambia seguido en Colombia.** Por eso un
  match **nunca se aplica solo**: la taquilla lo muestra como SUGERENCIA ("¿Es Fulano
  de Tal?") y el cajero —que tiene al cliente en frente— la confirma con un clic. Así
  un número reciclado no le hereda a un desconocido los datos de otra persona.
  - Tabla `clientes` (`prisma/schema.prisma`), llave única `celular` normalizado a
    solo dígitos. `Venta.cliente_id` enlaza cada venta a su cliente maestro; los
    campos `comprador_*` de la venta se conservan igual (son la foto de esa venta).
  - Se alimenta solo (upsert) al registrar cada venta con celular+nombre
    (`lib/ventas/registrar.ts`); la búsqueda es `buscarClientePorCelular`
    (`app/(caja)/taquilla/actions.ts`), disparada al salir del campo celular.
  - Migración `20260914225127_f_clientes_por_celular`.
- **Pendiente/a futuro:** no se migró el histórico de ventas viejas a `clientes` (solo
  alimenta hacia adelante); si se quiere un reporte de clientes frecuentes o dedup
  del histórico, tocaría un script aparte.

### Tarifas por día: semana vs. fin de semana y festivo (2026-09-24)
- **Primer intento (revertido el mismo día):** cada tipo con DOS tarifas vigentes a la
  vez (`Tarifa.dia_tipo`). Resultó ser el modelo equivocado — no era lo que se pedía.
- **Modelo correcto:** un tipo = un precio. Lo que cambia con el día es **cuáles tipos
  se ven en taquilla**, no cuánto cuesta cada uno. En producción ya existían catálogos
  paralelos ("SEMANAL ADULTO/NIÑO/..." para eventos entre semana vs. "ADULTO"/"NIÑO"
  para fin de semana/festivo) — el problema real era que taquilla los mostraba TODOS
  a la vez y el cajero no sabía cuál usar.
  - `TipoVisitante.disponible_dias` (`todos` | `semana` | `fin_semana_festivo`). Un
    festivo colombiano entre semana (con traslado Emiliani) cuenta como
    `fin_semana_festivo`, aunque no caiga sábado ni domingo.
  - Qué día es "hoy" lo decide `diaOperativoDe()` / `disponibleHoy()`
    (`lib/tarifas/disponibilidad.ts`), reutilizando `festivosColombia()`
    (`scripts/festivos-co.ts`).
  - **Taquilla EXCLUYE de la consulta** los tipos que no aplican hoy (ni siquiera
    llegan a la pantalla). El servidor valida lo mismo al registrar la venta
    (`lib/ventas/registrar.ts` → `LineaVenta.disponible_hoy`, `lib/ventas/calculo.ts`):
    no se confía en qué tenía abierto el cajero.
  - `/admin/tarifas`: el formulario de edición (ventana modal) tiene un selector
    "Disponible en taquilla" además de la tarifa única con su historial.
  - `ADULTO`/`NIÑO` → solo fin de semana/festivo; `SEMANAL *` → solo entre semana; el
    resto (bonos, adulto mayor, bebé, tarifa comercial…) queda en "todos los días" por
    ser el valor por defecto seguro (`scripts/_tmp-set-disponibilidad.ts`, uso único) —
    el administrador ajusta cualquier caso puntual desde la pantalla.

### Tarifas restringidas a administrador (2026-09-24)
- **"Eventos Varios" solo debe verse y venderse por un administrador** — el responsable
  no quiere que un cajero pueda aplicarle descuentos por su cuenta. Como el cajero ni
  siquiera ve el tipo, el problema queda resuelto de raíz (más fuerte que solo ocultar
  el botón de descuento).
  - `TipoVisitante.solo_administrador` (editable en `/admin/tarifas`, junto a las demás
    banderas del tipo). Taquilla excluye estos tipos de la consulta salvo que quien
    tenga la sesión sea administrador.
  - Validado también en el SERVIDOR: `ContextoVenta` ahora lleva `usuarioRol`, y
    `crearVenta` rechaza la línea si el rol no alcanza (`lib/ventas/calculo.ts` →
    `LineaVenta.permitido_rol`) — mismo criterio que `disponible_hoy`/`permite_descuento`.
  - Marcado en "EVENTOS VARIOS" con `scripts/_tmp-set-solo-admin.ts` (uso único).

### Tarifa Comercial Especial: descuento unitario solo en un tipo (2026-09-24)
- **El descuento unitario en taquilla ("% Aplicar descuento", precio libre por unidad +
  motivo + autorización) ya existía para CUALQUIER tipo que cobrara.** El responsable
  pidió restringirlo: solo un tipo dedicado a precios de evento/convenio ("Tarifa
  Comercial Especial", $55.000 de lista) debe poder descontarse — porque los eventos
  negocian valores distintos cada vez (47.000, 48.000, 43.000, 35.000…) y no quiere
  crear una tarifa nueva por cada uno.
  - `TipoVisitante.permite_descuento` (editable en `/admin/tarifas`, junto a "requiere
    carnet"/"requiere escaneo"); en taquilla el botón de descuento solo aparece si el
    tipo lo tiene en `true`.
  - **Se valida también en el SERVIDOR** (`lib/ventas/calculo.ts` → `validarVenta`,
    poblado desde la BD en `lib/ventas/registrar.ts`): quién puede descontarse lo decide
    la BD, no lo que mande el navegador — mismo criterio que ya se usaba para el
    escaneo de bonos.
  - Tipo creado con `scripts/_tmp-crear-tarifa-comercial.ts` (uso único), con la misma
    tarifa en las dos franjas (semana / fin de semana y festivo).

### Caja de Pruebas: probar taquilla sin ensuciar las cifras reales (2026-09-24)
- El responsable no tenía forma de entrar a revisar taquilla (tarifas nuevas, recibo,
  etc.) sin que la venta de prueba contara en el ingreso real. Nada se borra en este
  sistema, así que la salida no es "borrar la venta de prueba" sino que **nunca cuente**.
  - `Caja.es_prueba` (una sola caja, "🧪 Caja de Pruebas", creada con
    `scripts/_tmp-crear-caja-pruebas.ts`, uso único). Se abre turno y se vende ahí
    exactamente igual que en cualquier caja real.
  - Sus ventas quedan **excluidas por defecto** de los indicadores de ingreso
    (`lib/reportes/ventas.ts`: dashboard, reporte de ventas, ticket promedio, CSV) —
    salvo que alguien filtre esa caja a propósito desde el selector de caja del reporte.
  - A propósito **NO** se excluye de las pantallas operativas (estado de cajas, cuadre,
    cierre por caja): ahí la caja de prueba se ve igual que cualquier otra, pero
    claramente rotulada, porque esas pantallas son de arqueo/operación, no de ingreso.
  - **Pendiente/no cubierto:** si alguna manilla de una venta de prueba se llega a
    escanear en un punto de control real, sí sumaría al aforo del día (el aforo se mide
    por escaneo, no por caja) — evitar escanear manillas de prueba en control de acceso.

### Control Vehículo — nuevo módulo (2026-09-24)
- Hay un vehículo (varios, en general) y un chofer que lo maneja, pero ~200 "jefes"
  pueden pedirlo. El responsable quiere control de quién más lo pide, quién más maneja
  y cuánto se rueda, con aprobación de por medio (no cualquier solicitud sale sola).
  - **Nuevo rol `chofer`**: inicia sesión, ve SUS viajes aprobados y los cierra
    registrando kilometraje inicial y final **en un solo paso** (no dos), al volver.
    Va por debajo de `consulta` en la jerarquía (`lib/auth/sesion.ts`), como `granja`:
    su acceso se concede aparte con `puedeConducir`, no por nivel.
  - **Solicitantes sin login**: catálogo simple (nombre + cargo), igual que
    `AutorizadorCortesia` — alguien de oficina (supervisor/administrador) registra la
    solicitud a nombre del jefe que la pide.
  - **Flujo**: solicitar (día, horas, prioridad, descripción) → pendiente → un
    supervisor/administrador aprueba (asigna vehículo + chofer) o rechaza con motivo →
    el chofer cierra con el kilometraje → completada. Se puede cancelar antes de cerrar.
  - Modelos: `Vehiculo`, `SolicitanteVehiculo`, `SolicitudVehiculo` (con
    `PrioridadVehiculo`, `EstadoSolicitudVehiculo`).
  - Reporte (`/admin/reportes/vehiculos`): viajes y km por solicitante (quién pide
    más), por chofer y por vehículo, del período — solo cuenta lo ya cerrado.
  - Pendiente/a futuro: no hay pantalla para que el propio "jefe" vea el estado de su
    solicitud (tendría que preguntarle a quien la registró); no se contempló todavía.
  - **Ajustes del mismo día:**
    - La hora de fin **no se captura**, se calcula: hora de inicio + una duración
      aproximada de una lista (`DURACIONES`/`horaFinDe()` en
      `lib/vehiculos/calculo.ts`) — evita que quede una hora de fin antes que la de
      inicio y es más rápido de llenar.
    - Cada solicitud lleva **origen, destino y si es viaje redondo**
      (`SolicitudVehiculo.origen/destino/viaje_redondo`).
    - En "Aprobar", si solo hay UN vehículo activo y UN chofer activo, se preseleccionan
      solos — no tiene sentido elegir entre una sola opción.
    - **Calendario** (`/vehiculos/calendario`, supervisor+): vista de mes con las
      solicitudes pendientes y aprobadas del período (rechazadas/canceladas/completadas
      no salen ahí), navegable por mes.
    - **Resumen por día** en "Mis viajes": cuántos viajes y cuántos km cerró el chofer
      cada día (de sus últimos cerrados).
    - **Reporte del servicio** (`/vehiculos/reporte/[id]`): reemplaza el mini-formulario
      de "cerrar viaje" por una pantalla propia. El chofer llena, en un solo paso, los
      dos kilometrajes, la hora REAL de salida/llegada (contra `hora_inicio`/`hora_fin`,
      que es lo planeado al pedir el vehículo) y observaciones libres. Ya cerrado, la
      misma pantalla se vuelve de solo lectura para consultarlo después
      (`SolicitudVehiculo.hora_inicio_real/hora_fin_real/observaciones`).
- `roles`: enum fijo (5 roles) vs. tabla configurable de permisos. Arranca como enum.
- Consecutivo de venta/manilla: ¿por caja, por día, global? (afecta reimpresión y facturación futura).
- Hora de corte del "día operativo" para cuadre diario y export CSV (no medianoche UTC).
  ✅ *Resuelto para el consolidado (2026-08-10):* corte a medianoche **America/Bogota** por fecha de
  venta (`creado_en`). Pendiente definir si aplica el mismo criterio a otros reportes/exports.
- Vencimiento de manilla: fin del día operativo; definir hora de corte exacta.
- Almacenamiento de firmas de consentimiento e imágenes de soporte de gastos: volumen de Railway vs.
  almacenamiento externo (S3/UploadThing). Railway tiene filesystem efímero.
- Política ante **doble ingreso/aforo en modo offline**: reconciliación al sincronizar + alerta
  auditada (no se puede "des-ingresar").
- Verificación periódica de restauración de backups de Railway.

## Dietas nuevas (2026-11-12)
- Se reemplazaron todas las dietas por las de los cuadros "Alimento animales de granja — consumo mensual" y
  "Plan de alimentación — 60 animales" (`scripts/dietas-2026-11.ts`). Las 20 raciones anteriores quedan inactivas.
- **Solo aves y peces van por lote.** Todo lo demás va **por animal**, para que el consumo siga al censo del kardex.
  Repartos de cantidades que el cuadro daba para el lote: conejos 500 g / 7 ≈ 71 g; caprinos 5 kg / 24 ≈ 208 g;
  sal mineralizada 2 bultos / 15 vacas = 2.667 g al mes; melaza 6 bultos / 15 = 12 kg al mes.
- Equinos: se usa la imagen (con heno para todos: 1, ½ y ¼ de paca). El PDF anterior solo daba heno a los mini.
  Heno sin IVA; alfalfa, Podium, Briopotros y sal equina con 5%. Se creó el alimento SAL EQUINA (saco de 10 kg).
- Diferencias conocidas frente al cuadro de granja: **vacas** 2 kg × 15 × 30 = 900 kg = 22,5 bultos (el cuadro dice
  15 bultos); **perros** el censo tiene 12, el cuadro 10. Terneros y cabras: el cuadro redondea a bultos enteros.
  CONFIRMADO por el responsable: vacas 2 kg, perros 12, terneros como está.
- Toros y toretes comen igual que las vacas (Leche 16, sal y melaza por animal). Faisanes y pavos reales están dentro
  de "aves en general". Tortugas (desperdicio) y tigrilla (sobras) sin ración comprada. Ocelote y ovejo murieron:
  se registró la muerte en el kardex y quedaron fallecidos.

- Equinos en producción (definido por el responsable): dieta de caballo para CABALLOS, CABALLOS REPRODUCTORES y
  POTROS (los potros mayores); YEGUAS LACTANTES Y GESTANTES igual con 3 kg de alfalfa; POTROS MENORES con la dieta de
  potro del plan; MINIS con la de mini. En producción el grupo se llama MINIS (en local, CABALLOS MINI).

## Bitácora: planilla por turno en vez de reparto automático (2026-11-12)
- El cron `alimentar-automatico` daba por entregada la dieta aunque no hubiera alimento en bodega. **Queda apagado**
  (solo corre con `ALIMENTACION_AUTOMATICA=1`).
- En Bitácora hay una **planilla por día y turno** (7 a. m., 12 m., 4 p. m.; equinos 3 turnos, el resto 2): la app trae
  lo **teórico** de cada ración y el operario confirma con el chulito o escribe lo **real**. Cambiar el número ya marca
  la fila. Solo se guarda lo marcado y cada fila descuenta de bodega lo real (kardex del alimento).
- Real = teórico o más → realizada; menos → parcial; 0 → no se alimentó. La nota es opcional.
- El heno se escribe en pacas; lo demás en kg. Sal mineralizada, melaza y sal equina son **consumo libre**: una sola
  fila al día, en el turno de la mañana, con lo del día completo.
- Se puede llenar la planilla de un día pasado (queda a la hora del turno); nunca de un día futuro. Un turno ya
  registrado no se duplica; para corregirlo, el administrador anula el registro y se vuelve a llenar.

## Bonos empresariales — capa de datos (parte 1) (2026-12-21)
- **Qué es:** bonos de taquilla + restaurante que se venden prepagados a empresas (Comfamiliar, DIAN, Cajacopi,
  Fincomercio…). La app arranca con los lotes de **2027**; el Excel de 2026 no se importa.
- **Modelo:** `PaqueteBono` (catálogo) → `PaqueteBonoValor` (valor parque + restaurante con vigencia por fechas,
  nunca se sobrescribe) · `LoteBono` (empresa + año + número) → `EntregaBono` (fecha, vence, totales, estado,
  cierre) → `EntregaBonoDetalle` (paquete, cantidad y **valores unitarios fotografiados** del día de la entrega) →
  `RedencionBono` (parte 2, taquilla) y `VencimientoBono` (lo que venció sin redimirse).
- **Lote único por año** (`@@unique([anio, numero])`), no por empresa+año: en el Excel 2026 ningún número de lote
  aparece en dos empresas el mismo año, y el cajero identifica el bono por el lote impreso, así que un número no puede
  ser ambiguo. Un lote es de **una sola empresa** (se valida al registrar). Como en 2026 el mismo lote recibió
  **varias entregas** (lote 3 en abril y julio; lote 109 y 10 en mayo y julio), el lote es una tabla y las entregas
  cuelgan de él. Una entrega puede repetir paquete (CORTESIA ADULTOS / CORTESIA NIÑOS): la línea lleva `descripcion`.
- **Saldo de una línea** = cantidad − redenciones no anuladas − vencimiento. Totales del encabezado de la entrega se
  guardan y se recalculan del detalle.
- **Vigencia:** por defecto el 31-dic del año de la entrega; el día del vencimiento todavía se redime. Se puede poner
  otra fecha al registrar o cambiarla después (prórroga), siempre con motivo y **antes del cierre**.
- **Estados:** vigente, por vencer (30 días o menos), vencido, agotado (todo redimido), anulado.
- **Cartera:** la empresa paga al recibir. Al registrar la entrega, la pantalla ofrece (marcado por defecto) crear la
  `CuentaCobrar` con origen nuevo `bonos`, solo por la **parte de PARQUE** (el restaurante le cobra aparte a la empresa; confirmado por el responsable el 2026-12-21) y vencimiento el mismo día
  de la entrega; el pago se registra con los abonos de siempre, y si la empresa ya había pagado (anticipo) se cruza
  solo. Es opcional porque hay entregas en $ 0 (cortesías, eventos) o ya cobradas por fuera.
- **Vencidos = ingreso del parque.** `cerrarVencidos(hoy)` toma las entregas activas con `vence < hoy`, guarda por
  línea el saldo como `VencimientoBono` (cantidad, valor parque, valor restaurante, fecha = vence) y marca la entrega
  `cerrada_en/por`. Idempotente: reclama la entrega con un `updateMany … cerrada_en: null` y `VencimientoBono` es
  único por línea. Una entrega cerrada ya no se anula ni cambia de vencimiento.
- **Anulación** de una entrega: con motivo, sin redenciones activas y sin cierre. Anula también su cuenta por cobrar
  (lo abonado vuelve a quedar a favor de la empresa). Nada se borra.
- **Redención (parte 2):** el cajero escoge empresa + lote + paquete + cantidad; el servidor bloquea las líneas
  (`FOR UPDATE`), reparte contra la entrega más vieja con saldo y rechaza lote vencido o cantidad mayor al saldo.
  La fila queda ligada a `Venta`/`VentaDetalle`; al anular la venta se anulan sus redenciones. El restaurante se
  consume en su propia caja: esta app solo guarda su valor para los reportes.
- Migración `20261221120000_bonos_empresariales`: solo tablas nuevas, un valor de enum y una columna opcional en
  `cuentas_cobrar` (con índice único, tabla pequeña): sin bloqueos largos sobre producción.

## Bonos empresariales — pantallas de administración (parte 1) (2026-12-21)
- Menú: **Finanzas → Clientes → Bonos empresariales** (`/admin/bonos`), nivel supervisor como cartera.
- Rutas: `/admin/bonos` (KPI + líneas con filtros empresa/año/lote/estado), `/nueva` (entrega), `/lote/[anio]/[numero]`
  (detalle, anular, cambiar vencimiento), `/paquetes` (catálogo y valores), `/cierre` (vista previa + cierre + ingresos
  por vencimiento por rango), `/xlsx` (Excel de saldos con los mismos filtros: detalle, por empresa, por lote, por paquete).
- Permisos: ver y registrar/anular entregas/cambiar vencimiento = **supervisor**; cambiar valores de paquetes y
  **cerrar vencidos** = **administrador** (el cierre convierte saldo en ingreso y no se deshace).
- La vista previa del cierre usa `previsualizarCierre` (puro, `lib/bonos/reportes.ts`), mismo criterio que `cerrarVencidos`.
- Pendiente (parte 2): redención en taquilla.
- Menú: migración `20261221130000_menu_bonos` marca `/admin/bonos` en los perfiles que ya tenían `/admin/cxc`
  (sin ella, el administrador con perfil caía en /sin-acceso).
- Probado contra la base local el 2026-12-21: entrega con CxC solo parque, cruce de anticipo, cierre (dos veces y en
  paralelo, sin duplicar), anulación (devuelve el anticipo), rechazo de anular/prorrogar cerradas, Excel y pantallas.

## Bonos empresariales — correcciones de la revisión (2026-12-21)
- **Ingreso por vencidos = solo parque.** La empresa le paga al parque solo la parte de parque; el restaurante cobra
  aparte. `VencimientoBono` sigue guardando `valor_restaurante`, pero en pantallas y en `ingresosPorVencimiento` sale
  solo como columna informativa "restaurante (no es ingreso del parque)". Solo cuentan entregas activas.
- **Concurrencia.** Orden fijo de bloqueo: primero la entrega (o las entregas del lote), después sus líneas
  (`FOR UPDATE`). Lo siguen cierre, anulación, cambio de vencimiento y redención, así que un bono no puede quedar a la
  vez redimido y vencido, ni anularse una entrega mientras se redime. La redención relee estado, cierre y vencimiento
  después del bloqueo.
- **Cierre:** el `updateMany` que reclama la entrega exige también `vence < hoy` (una entrega recién prorrogada no se
  cierra en 0). Cada entrega va en su transacción y con su auditoría; si una falla, las demás siguen y la pantalla
  muestra cuáles no se cerraron (volver a correrlo no repite lo cerrado).
- **Anular / cambiar vencimiento** usan `updateMany` con `estado activa` y `cerrada_en null`; si la entrega cambió
  mientras tanto, se avisa. Al anular, lo abonado a su cuenta por cobrar se cruza con otras pendientes.
- Una cuenta por cobrar de origen `bonos` **no se anula desde Cartera**: se anula la entrega en Bonos empresariales.
- Límites: máximo 20.000 bonos por línea, valor unitario hasta $ 10.000.000 y totales por debajo de $ 2.147.483.647
  (columnas INTEGER).

## Bonos empresariales — parte 2: redención en taquilla (2026-12-21)
- **Dónde:** en la taquilla, botón **"Redimir bono"** (cualquier cajero, sin autorización). El cajero escoge la empresa,
  luego el lote/año + paquete (la lista muestra fecha(s) de entrega, vencimiento y saldo para cotejar con el lote y la
  fecha impresos) y la cantidad (≤ saldo, descontando lo que ya está en el tiquete). Un tiquete puede mezclar entradas
  normales y bonos. Los saldos se piden frescos al abrir el selector (`bonosRedimibles`, server action).
- **Una manilla por bono.** La línea de la venta usa el tipo nuevo `bono_empresarial` ("BONO EMPRESARIAL", prepagado,
  sin tarifa, sin escaneo), creado por la migración `20261221150000_bonos_taquilla` (un `INSERT … ON CONFLICT DO NOTHING`,
  sin bloqueos). No sale como botón (la taquilla lo filtra por código) y el servidor rechaza mandarlo como línea suelta.
- **Precio:** el valor de **parque** fotografiado en la línea de entrega (`EntregaBonoDetalle.valor_parque`), nunca el
  del cliente ni una tarifa. Cuenta como venta del día y se paga con **PREPAGADO** (no entra al recaudo); la pantalla lo
  sugiere solo, con el mismo mecanismo de los prepagados de siempre. El restaurante no entra a la venta. Paquetes en $ 0
  (cortesía, eventos) redimen en $ 0 y sí generan manilla. Si el reparto FIFO toma de dos entregas con valores distintos,
  salen **dos líneas** (una por valor): el encabezado sigue recalculándose del detalle.
- **Servidor (`crearVenta`):** la entrada trae `bonos` (empresa, año, lote, paquete, cantidad). Se juntan los repetidos y
  se ordenan (año, lote, paquete) para bloquear siempre en el mismo orden. Dentro de la MISMA transacción de la venta:
  `registrarRedencionTx` bloquea entregas y líneas del lote (`FOR UPDATE`), rechaza vencido / sin saldo / lote de otra
  empresa, y crea las redenciones; con eso se arman las líneas, se valida la venta completa (pagos incluidos) y se ligan
  las redenciones a `venta_id` / `venta_detalle_id`. Cualquier error deshace todo (no quedan redenciones huérfanas).
  El vencimiento se juzga con el día de Bogotá; el día del vencimiento todavía se redime. Sin excepciones.
- **Corrección:** la original se anula con un `updateMany … estado ≠ anulada` (si otro ya la anuló o corrigió, se rechaza;
  antes dos correcciones simultáneas podían crear dos ventas nuevas), sus redenciones se anulan (motivo
  "CORRECCIÓN: …") y la venta nueva vuelve a redimir, todo en la misma transacción: ni se pierden ni se cuentan dos veces.
  La pantalla de corrección trae los bonos de la original y el selector suma de vuelta lo que ella redimió.
- **Anulación** de la venta (`anularVenta`): anula sus redenciones en la misma transacción (el saldo vuelve al lote) y la
  auditoría guarda cuántas. También quedó condicionada a `estado ≠ anulada`.
- **Sin internet no hay redención.** La taquilla no tiene cola offline de ventas (la cola de `lib/offline` es solo de
  escaneos de acceso); el reintento con la misma `clave_idempotencia` devuelve la venta ya creada, así que tampoco se
  redime dos veces. El selector avisa que se necesita conexión.
- **Tipos viejos** (BONO COMFAMILIAR `bono_comfamiliar`, BONO COOMEVA `bono_coomeva`, REDENCIÓN BONO `redencion_bono` /
  `coomeva_qr` en producción): funcionan hasta el **2026-12-31** para los bonos 2026 del Excel. Desde el 2027-01-01
  (Bogotá) la taquilla no los muestra y el servidor los rechaza. Lo decide la constante `FIN_BONOS_VIEJOS` en
  `lib/bonos/taquilla.ts` (con prueba); no hay que correr nada. Su casilla "Escanear el bono" sigue igual hasta entonces;
  la redención nueva no la pide. PÁGINA WEB no cambia.
- **Auditoría:** cada venta con bonos deja `venta / redimir_bonos` con lo redimido; las filas de `RedencionBono` llevan
  `creado_por` y, al anularse, motivo/usuario/fecha.
- **Detalle del lote** (`/admin/bonos/lote/[anio]/[numero]`): cada redención enlaza a su venta (número y fecha).
- Pendiente: anular UNA manilla suelta (`/admin/manillas`) no devuelve el bono (se usa para reponer manillas); para
  devolver bonos se anula o corrige la venta.

### Parte 2 — correcciones de la revisión (2026-12-21)
- **Anular después del cierre.** `anularRedencionesVentaTx` ahora bloquea las entregas de esas redenciones y luego sus
  líneas (mismo orden que en todo lado) y lee después del bloqueo. Si la entrega **ya se cerró** por vencimiento, lo
  devuelto pasa a **vencido = ingreso del parque** en la misma transacción (`revencerLineasTx`: crea o suma el
  `VencimientoBono` de la línea, con fecha = vence de la entrega), así `ingresosPorVencimiento` lo toma y el saldo queda
  en 0. **Decisión distinta a lo pedido para "vencida pero sin cerrar":** ahí el saldo vuelve a la línea y el cierre de
  siempre se lo lleva. Si se creara ya el `VencimientoBono` con solo lo devuelto, `cerrarVencidos` vería la línea como
  "ya cerrada" y perdería el resto de su saldo. La carrera con `cerrarVencidos` queda cubierta por el bloqueo de la entrega.
- **Corregir después del vencimiento.** En una corrección, por lote y paquete la venta nueva **retoma** hasta lo que
  redimió la original, sobre las mismas líneas y con la **fecha de la redención original** (`retomarRedencionesTx`): no
  es redención nueva y no choca con "lote vencido" ni con entrega cerrada. Lo que pase de esa cantidad es redención nueva
  validada con hoy. Lo que la original tenía y la nueva no retoma: vuelve al saldo, o pasa a vencido si la entrega ya
  se cerró. El selector de la corrección (`saldosRedimibles` con `devolver`) muestra esos bonos aunque estén vencidos o
  cerrados, solo hasta la cantidad devuelta (`retoma`), y la vista previa los toma primero, igual que el servidor.
- **Flujo de caja (`lib/flujo/flujo-bd.ts`).** La plata de Página Web y de los bonos viejos NO se registra en ningún otro
  lado del flujo (no hay abono ni movimiento de tesorería para ella): su PREPAGADO de taquilla se sigue contando. Lo
  único que se aparta es el PREPAGADO de las líneas de **bono empresarial** (por venta, lo menor entre el PREPAGADO y el
  valor de esas líneas), porque esa plata ya entró como abono de la empresa a su cuenta por cobrar ("Pagos de clientes").
  Ojo: si una entrega se registró sin cuenta por cobrar ("ya cobrada por fuera"), ese dinero no aparece en el flujo por
  ningún lado; hay que registrarlo como abono o movimiento de tesorería.
- **Tope de PREPAGADO en el servidor.** La suma pagada con PREPAGADO no puede pasar del valor de las líneas prepagadas
  (bono empresarial + tipos con `es_prepagado`). Riesgo: si en caja se usaba PREPAGADO para cobrar otros tipos pagados
  por transferencia (p. ej. eventos), ahora se rechaza: hay que marcar esos tipos como prepagados o usar TRANSFERENCIA.
- **Bonos viejos en una corrección.** Desde el 2027-01-01, una venta que tenga BONO COMFAMILIAR / BONO COOMEVA /
  REDENCIÓN BONO no se puede corregir (se perderían esas personas, la taquilla ya no los ofrece): solo se anula. Se
  bloquea en la pantalla y en el servidor.
- **Nota (sin cambio):** el "recaudado" por turno del cierre (`lib/reportes/cierre.ts`, `total_cobrado`) y la capa
  `analitica` cuentan las líneas de bono empresarial como venta del día, PREPAGADO incluido. Es lo esperado ("venta del
  día que no entra al cajón"), pero quien lea "recaudado" por turno debe saber que incluye lo prepagado; el arqueo
  sí lo separa (`yaRecaudado`).
- Concurrencia: una corrección bloquea las entregas de la original y luego las de los lotes nuevos. Si dos operaciones
  cruzan lotes en orden contrario, PostgreSQL detecta el interbloqueo y una de las dos falla con "intenta de nuevo";
  no se corrompe nada.


## Bonos 2026: carga del saldo pendiente (2026-12-21)
- **Qué se carga:** solo el saldo pendiente del Excel del dueño (datos al **2026-12-20**), para redimirlo en taquilla con
  «Redimir bono» hasta el 31-dic-2026; lo que quede se cierra como ingreso del parque el 1-ene. No se cargan las
  entregas ni las redenciones históricas.
- **Cómo:** `npm run bonos:importar-2026 -- "<ruta.xlsx>"` (simulación) y luego con `--confirmar`. Lógica pura en
  `lib/bonos/importar-2026.ts`, pruebas en `tests/bonos-importar-2026.test.ts`.
- **Reglas:** por lote y paquete, saldo = entregado − redimido, nunca negativo (lote 109 niños: 11 entregados, 53
  redimidos → 0). Dueño del lote = EMPRESA de VentaBonos (CONFAMILIAR = COMFAMILIAR). La tabla LOTES / EMPRESA de la
  hoja Parametros **no** es un mapa lote → empresa (son dos listas sueltas: p. ej. pondría el lote 100 a COMFAMILIAR y
  sus redenciones son cortesías de RANCH), así que no se usa. Lote 5 (ITALCOL): lo redimido como OPCION 1 / OPCION 4
  cuenta contra REDENCIONES EVENTOS. Redenciones contra lotes o paquetes sin entrega en el Excel (1.341 bonos: lote 24
  con 908, lotes 12, 13, 100, 103, 104, 107, 110, 112, 114, 115, 117–119 y 22 niños del lote 1) se ignoran.
- **Cada lote** = una entrega (con `crearEntregaBono`: validación, bloqueos y auditoría de la app): lote 2026/N de la
  empresa, fecha = la primera entrega del lote, vence 2026-12-31, una línea por paquete con cantidad = saldo,
  **sin cuenta por cobrar** (ya está pagado), observación «SALDO PENDIENTE CARGADO DEL EXCEL AL 2026-12-20». El valor
  unitario debe coincidir con el catálogo vigente a esa fecha; si no, el script no carga nada y lo dice. El beneficiario
  del Excel (ITALCOL, RAMA JUDICIAL, BANCOLOMBIA) va en la descripción de la línea; el lote 121 (cortesías RAMA JUDICIAL)
  queda a nombre de COMFAMILIAR, que es quien lo entregó y lo redime.
- **Empresas:** se buscan por nombre (sin tildes, palabra completa); si no existen se crean sin NIT (cajas de
  compensación como `caja_compensacion`). Si un nombre coincide con varios clientes, no se carga nada.
- **Idempotente:** un lote 2026/N que ya existe no se toca. Los tipos viejos (Bono Comfamiliar, Bono Coomeva, Redención
  Bono / `coomeva_qr`) se desactivan en la misma corrida, solo si todos los lotes quedaron cargados; `FIN_BONOS_VIEJOS`
  sigue como respaldo.
- **Resultado (Excel al 20-dic):** 3.619 bonos en 42 lotes, parque $ 191.310.000 (restaurante $ 110.892.000, informativo):
  COMFAMILIAR 3.328, RANCH 115, DIAN 102, ECOFEST 35, FINCOMERCIO 24, CAJACOPI 15.
- **Riesgos:** (1) lo que se haya redimido con los tipos viejos después del 20-dic no está en el Excel; el script cuenta
  esas ventas y avisa, pero el descuento por lote es manual. (2) Las redenciones ignoradas (1.341) pueden ser bonos de
  lotes con saldo anotados con otro número (los lotes 14, 22 y 36 no tienen ninguna redención): el saldo podría estar
  de más. (3) Flujo de caja: estas entregas no tienen cuenta por cobrar, y el flujo aparta el PREPAGADO de las líneas
  de bono empresarial; las redenciones del 21 al 31-dic de estos lotes no aparecen como entrada en el flujo (antes, con
  los tipos viejos, sí). (4) El servidor de ventas no rechaza un tipo inactivo (solo la taquilla lo oculta al cargar la
  página): una taquilla abierta desde antes puede seguir vendiendo un tipo viejo hasta recargar.

## Descuento en la entrega de bonos (2026-12-22)
- **Decisión del responsable:** el descuento se escribe por línea, en % o en pesos por bono, y aplica **solo a la parte
  de parque**; el valor del restaurante no cambia.
- **Cómo:** `entregas_bono_detalle.valor_parque` guarda el unitario **neto** (lo que se cobra, se redime y vence), así
  que cuenta por cobrar, taquilla, cierre y reportes no cambian. `descuento_parque` guarda los pesos por bono (lista =
  neto + descuento) y `descuento_porcentaje` el % si se escribió así. El % se redondea al peso por bono.
- El servidor recalcula con el catálogo (`aplicarDescuento`); el formulario solo manda tipo y valor del descuento.

## Tarifas de taquilla vendidas en bonos (2026-12-22)
- **Decisión del responsable:** todas las tarifas de taquilla se pueden vender también en bonos.
- **Cómo:** salen solas en «Nueva entrega» (grupo «Tarifas de taquilla»), con la tarifa vigente el día de la entrega
  (`valoresDeTarifas`), restaurante $ 0. No se copian precios: el paquete (`paquetes_bono.tipo_visitante_id`) se crea
  con la primera entrega y no tiene filas en `paquetes_bono_valores`; el valor se cambia solo en Tarifas.
- Se excluyen «Bono empresarial» y los bonos viejos. Las tarifas «solo administrador» solo las vende en bonos un
  administrador, igual que en taquilla.

## Número de lote automático (2026-12-22)
- **Decisión del responsable:** el número de lote lo asigna la app: año de la entrega + consecutivo de 4 dígitos
  (20260001, 20260002…; en 2027 arranca en 20270001). Los lotes cargados del Excel (0 a 121) no cambian.
- El servidor lo asigna al guardar, con candado por año. Un número anulado no se reutiliza. Para otra entrega del
  mismo lote se escoge el lote de la empresa en la lista.

## QR por bono y envío por correo (2026-12-22)
- **Decisión del responsable:** cada bono tiene su QR de un solo uso; a la empresa le llega un correo con un PDF (un
  bono por página). Un lote con QR se redime **solo escaneando**; los entregados sin QR siguen por lote y fecha.
- **Modelo:** `bonos_qr` (uno por bono, consecutivo por lote: 20260001-0007). Usado = tiene una `redenciones_bono` sin
  anular con ese `bono_qr_id`; un índice único parcial impide dos. Al anular o corregir la venta el QR queda libre solo.
- **Código:** `RTB` + id + HMAC-SHA256 truncado a 128 bits con `QR_HMAC_SECRET` (`lib/bonos/qr.ts`); solo letras y
  números, por los lectores USB con teclado en otro idioma. No sirve como manilla. **Cambiar `QR_HMAC_SECRET` invalida
  los QR ya enviados.**
- **Generar QR** en una entrega ya registrada crea solo los que faltan según el saldo. El PDF y el correo llevan solo
  los que no se han usado.
- **Correo:** Brevo, con `BREVO_API_KEY` y `BREVO_SENDER_EMAIL` en el servicio de Railway (antes solo estaban en GitHub).
- Verificación: `npx tsx scripts/verificar-bonos-qr.ts` (solo base local).
- **Comprador (2026-12-22):** al agregar un bono, si el cajero no ha escrito nada, el nombre se llena con la empresa. En un
  tiquete de solo bonos el celular es opcional; con otra entrada o cortesía vuelve a ser obligatorio. Decisión del
  responsable: interesa la empresa, no quién vino.

## Bonos 2026: actualización con el Excel del 22-dic (2026-12-22)
- Con `scripts/actualizar-bonos-2026.ts` se descontaron **769** redenciones de 20 lotes (sin venta: esas entradas ya se
  vendieron con los tipos viejos; fecha = la del Excel, hasta el 20-dic) y se cargó el **lote 24** de COMFAMILIAR
  (1.579 entregados − 1.211 redimidos = 368), confirmado por el responsable. Saldo: 3.218 bonos, parque $ 169.585.000.
- Se ignoran 452 redenciones del Excel sin entrega. Lote 34 adulto: 48 redimidos de 47, queda en 0.
- **Desde aquí la app es la fuente:** si la taquilla ya redimió bonos de un lote en la app, el script se detiene,
  porque el mismo bono podría estar también en el Excel.
