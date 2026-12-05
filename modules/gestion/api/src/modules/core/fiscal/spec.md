# Módulo fiscal

> **Clasificación estratégica:** core — es lo que responde ante el SII. Un
> error acá no se arregla con otro despliegue: el documento ya tomó folio.

## Propósito

La cara fiscal de Gestio ante el **SII de Chile**. Su responsabilidad es convertir un documento comercial emitido por el módulo `ventas` (comprobante, NC, ND) en un **DTE** (Documento Tributario Electrónico), gobernando su ciclo de vida burocrático: timbrar con un folio de un CAF vigente, firmar digitalmente, enviar, y resolver el veredicto del SII (aceptado/rechazado). Administra los insumos fiscales obligatorios: **CAF** (folios) y **Certificado Digital**.

Frontera: Fiscal NO calcula impuestos, no sabe de inmutabilidad comercial, ni resuelve precios. Recibe una foto (SnapshotFiscal) inmutable de `ventas`. Devuelve el veredicto (`dte.aceptado` con el `folio` o `dte.rechazado`), que el módulo de ventas usa para congelar el documento comercial.

La **integración real con el SII está abstraída** a través de puertos.

## Lenguaje ubicuo

| Término | Definición |
|---|---|
| DTE | Documento Tributario Electrónico. Entidad raíz de fiscal. |
| CAF | Código de Autorización de Folios. Lote de folios autorizado por SII. Vence a los 6 meses. |
| Certificado Digital | Credencial (`.pfx`) para firmar el XML del DTE. |
| Timbrar | Asignarle al DTE un folio sacado del CAF. |
| Sobre | Envelope del SII que agrupa N DTEs bajo un TrackId único (EnvioBOLETA ≤500 / EnvioDTE ≤2.000). Unidad real de envío y de veredicto. |
| Veredicto | Respuesta final del SII: aceptado (asigna folio oficial a la venta) o rechazado (quema folio). Llega POR SOBRE; solo un resultado mixto obliga a consultar documento por documento. |

## Ciclo de vida del DTE

`pendiente → timbrado → enviado → aceptado | rechazado`

1. **pendiente**: Creado desde `comprobante.emitido`.
2. **timbrado**: Recibió folio de un CAF vigente (queda `timbradoEn`: desde ahí corre el plazo legal de envío). El XML firmado se registra en esta etapa (fase de generación del cron de envío) para no re-generar en reintentos.
3. **enviado**: Despachado al SII dentro de un sobre (comparte `trackId`/`sobreId` con los demás DTEs del sobre).
4. **aceptado**: Veredicto positivo. Gatilla `dte.aceptado`.
5. **rechazado**: Veredicto negativo. El folio queda **muerto/quemado**. Gatilla `dte.rechazado`.

## Ciclo de vida del sobre (SobreEnvio)

`enviado → resuelto | sin_respuesta`

- **enviado**: el proveedor recibió el sobre y dio TrackId; `proximaConsultaEn` agenda el polling (primera consulta a los ~10 min, luego cada ~60 min).
- **resuelto**: el SII se pronunció y el veredicto ya se aplicó a todos los DTEs del sobre.
- **fallido**: el SII contestó que no al subirlo (un 4xx, un STATUS distinto de 0, un estado distinto de REC). Sus DTEs vuelven a la cola con su XML, pero cada uno suma un intento (`intentos_de_subida`) y espera 1, 5, 15 y luego 60 minutos; con el 405 espera 15 y no cuenta. El primer sobre de la corrida que lleva documentos ya rechazados viaja con la mitad de ellos, para aislar al malo. Al cuarto intento se publica `fiscal.envio-en-duda` con `rechazosSeguidos`, una vez (F4.5, 02-12-2026). El aviso sale al final de la corrida, uno solo aunque fallen varios sobres (F5.11). Un documento que no se puede firmar (sin CAF para su folio, o folios de otro RUT) espera igual, suma intento y no vuelve a la cola al instante, para no trabar a los que vienen detrás; al cuarto intento sale el mismo aviso con `noSeFirmo` y qué hacer (F5.4, 02-12-2026).
- **Rechazo del sobre entero** (RSC, RCT o RFR, sin aceptados ni reparos): el SII no registró ningún documento, así que vuelven a 'timbrado' con su MISMO folio y su XML, con la misma espera; el sobre queda 'resuelto' como rastro. Cada rechazo del sobre entero parte su sobre: un documento con `r` rechazos viaja en un sobre de a lo sumo `max / 2^r`. Al cuarto rechazo se rechaza como siempre, pero solo si viajaba solo: con más de uno no se sabe cuál es el malo y siguen partiéndose (F4.7, 02-12-2026; R2.2, 03-12-2026).
- **SII no disponible vs. rechazo** (R1.1 y R2.3): sin red, un corte por tiempo o un 5xx sin respuesta del SII al pedir el token son caída: no suman intento y se reintenta al minuto (a los 5 si se alarga). Pero un 5xx que trae `ESTADO` o `GLOSA`, un Fault SOAP (llega con 500), un 4xx en HTML y los errores de TLS o de dirección (`ENOTFOUND`) son rechazo: suman intento y el motivo dice qué revisar. Si la caída ya atrasa 2 horas al documento más viejo, el aviso de boletas atrasadas vuelve a salir con el detalle del error (03-12-2026).
- **sin_respuesta**: se agotó el tope de consultas (~48) sin veredicto; deja de pollearse solo y se reabre vía `POST /fiscal/procesos/sobres/:id/reconsultar` (solo administrador; si ya está `enviado` lo devuelve igual). Al pasar a este estado se publica `fiscal.envio-sin-veredicto` una vez, y la campana de los administradores avisa que hay que volver a consultarlo; `GET /fiscal/boletas/envios-sin-respuesta` lista los sobres así (01-12-2026).

**Cómo se lee la respuesta del SII** (02-12-2026, F4.2, F4.6, F4.8 y F4.10): los estados del envío y del documento están en una sola tabla (`infrastructure/sii/propio/estados-del-sii.ts`), con su significado. RPT (repetido), VOF, 106 y todo estado desconocido no son ni aceptado ni rechazado: el sobre pasa de una a `sin_respuesta` con lo que dijo el SII en su glosa, sus documentos sin veredicto siguen `enviado` y el aviso de `fiscal.envio-sin-veredicto` lleva ese `motivo`. Lo mismo cuando el SII rechaza boletas sin decir cuáles (sin tipo ni folio, o más rechazos en la estadística que en el detalle): las que el detalle nombra se resuelven y ninguna otra se da por aceptada. El veredicto de cada documento sale de la misma respuesta del sobre (`veredictoDe`): en boletas, del detalle; en facturas, del `RESP_BODY` de su tipo, uno por tipo, que antes se leía solo el primero. Un envío con reparos y sin rechazos no deja nada "aceptado" a secas si no se sabe de qué documento es el reparo. En facturas, el documento cuyo tipo no deja saber qué le pasó no va a revisión: se le pregunta al SII uno por uno con QueryEstDte, y el que aún no tiene respuesta se vuelve a preguntar (F5.1, 02-12).

**Un envío en revisión tiene salida** (F5.5, 03-12-2026): un sobre `sin_respuesta` CON glosa (el SII contestó 106, VOF u otro estado que no deja decidir) se resuelve con el mismo `POST /fiscal/procesos/sobres/:id/resolver-envio` del sobre en duda (solo administrador, queda en la bitácora). `{ llego: false, motivo? }`: el sobre queda `fallido` con el motivo y la glosa del SII, y sus documentos sin veredicto vuelven a la cola con su mismo folio y su XML, igual que un rechazo del sobre entero (misma espera y mismo tope: al cuarto se rechazan). `{ llego: true }`, sin número de seguimiento, lo vuelve a consultar. La respuesta suma `documentosALaCola` y `documentosRechazados`. Un `sin_respuesta` sin glosa (el SII nunca dijo nada) responde 409 `TRANSICION_SOBRE_INVALIDA`: ahí el SII puede tener el envío.

Cada corrida de veredictos **toma el sobre antes de consultarlo** (`reclamarParaConsulta`, un UPDATE condicionado que corre `proxima_consulta_en` un intervalo): con el cron y el botón a la vez, o con dos servidores, al SII se le pregunta una sola vez por sobre (01-12-2026).

## Agregados y entidades

```
DocumentoTributario (AggregateRoot)       Caf (AggregateRoot)                 CertificadoDigital (AggregateRoot)
├─ tipoDte: TipoDte                       ├─ tipoDte: TipoDte                 ├─ rutContribuyente: Rut
├─ documentoOrigenId: string              ├─ rango: RangoFolios               ├─ notValidAfter: Date
├─ estado: EstadoDte                      ├─ fechaAutorizacion: Date          ├─ serie: string
├─ folio: number | null                   ├─ ultimoFolioAsignado: number      └─ ultimoNivelNotificado: NivelAlerta
├─ timbradoEn: Date | null                └─ ultimoNivelNotificado: NivelAlerta
├─ trackId: string | null
├─ sobreId: string | null                 SobreEnvio (AggregateRoot)
├─ xmlFirmado: string | null              ├─ tipoSobre: 'boleta' | 'dte'      ├─ intentosConsulta: number
└─ snapshot: SnapshotFiscal               ├─ rutEmisor: string                ├─ proximaConsultaEn: Date
                                          ├─ trackId: TrackId                 ├─ veredicto: {aceptados, rechazados, reparos} | null
                                          ├─ estado: EstadoSobre              └─ glosa: string | null
                                          └─ cantidadDocumentos / enviadoEn
```

## Value objects

| VO | Valores / descripción |
|---|---|
| `TipoDte` | `33` (Factura), `39` (Boleta), `61` (NC), `56` (ND). |
| `EstadoDte` | `pendiente \| timbrado \| enviado \| aceptado \| aceptado_con_reparos \| rechazado`. |
| `RangoFolios` | Intervalo `[desde, hasta]`. |
| `NivelAlerta` | `60 \| 30 \| 15 \| 7` días para caducidad. |

## Invariantes y reglas de negocio

- **RN-05** — **Transiciones DTE**: Solo avanzan. No se envía sin timbrar (ni sin XML firmado registrado), no hay veredicto sin enviar.
- **RN-08** — **Vencimiento CAF**: Vence a los 6 meses de la `fechaAutorizacion`. Regla dura.
- **RN-10** — **Timbrado Atómico**: El folio proviene de `Caf.asignarSiguienteFolio()` dentro de la transacción.
- **RN-14** — **Límites de sobre**: máximo legal 500 boletas por EnvioBOLETA y 2.000 documentos por EnvioDTE (schemas del SII). Boletas y facturas jamás comparten sobre. La política operativa puede armar sobres más chicos (default 100 boletas, recomendación del proveedor), nunca más grandes.
- **RN-20** — **Emisor Único**: La plataforma asume **un único emisor por tenant**. No hay múltiples RUTs emisores configurables por tenant. Un sobre lleva UN solo RUT emisor y UNA sola firma (exigencia del SII) — por eso los crons arman sobres por tenant, jamás mezclados.
- **RN-21** — **Folio Quemado**: DTE rechazado = folio quemado, no reciclable.
- **RN-22** — **Plazo legal de envío de boletas**: máximo 1 hora desde su generación para llegar al SII (Res. Ex. SII N° 74/2020). La ventana de acumulación del sobre de boletas (default 30 min, `FISCAL_VENTANA_BOLETAS_MIN`) deja colchón para reintentos; superado el plazo sin enviar se loguea error y se sigue intentando (tarde es mejor que nunca). Facturas/NC/ND no acumulan (ventana 0): la regla general del SII es que el DTE llegue antes de entregar su representación al receptor. Si una boleta pasa la hora, o una factura, nota o guía pasa 1 día (plazo nuestro, no legal, `PLAZO_AVISO_OTROS_MIN`), se le avisa al dueño una vez por día, cada tipo con su aviso (R1.7 y R2.6 del repaso fiscal).
- **RN-23** — **Veredicto por sobre**: el estado se consulta por TrackId del sobre (1 llamada cubre a todos sus DTEs), con pacing propio (`proximaConsultaEn`) y tope de reintentos; nunca polling documento por documento, salvo para desambiguar un sobre con veredicto mixto.
- **RN-24** — **Preparación para emitir** (`GET /fiscal/preparacion`): el negocio está listo con los datos del emisor completos, un certificado vigente con su archivo en la bóveda y folios de un CAF que no venció. `faltantes` va en el orden en que se hace: `emisor`, `certificado`, `folios`. Es la misma respuesta con la que tenancy deja encender el módulo `fiscal` (`PreparacionFiscalPort`). Solo lee.
- **RN-25** — **Folios por acabarse**: por tipo de documento, con los folios de los CAF vigentes y los usados en los últimos 7 días, se avisa a los 7 días (o 50 folios) y a los 2 días (o 10). Una vez por nivel por juego de folios; cargar un CAF nuevo reinicia la cuenta. Lo avisado vive en `fiscal_avisos_de_folios` y nunca se escribe en `cafs`: el contador de folios tiene un solo camino de escritura. Corre con la revisión diaria de vencimientos.
- **RN-26** — **Pedido automático de folios**: el dueño elige por tipo de documento si el sistema le pide folios al SII solo, cuántos cada vez (1 a 5.000) y cada cuántos días revisar (1, 7, 15 o 30). Solo corre en emisión propia (`FISCAL_MODO=propio`, sin `FOLIOS_A_MANO`), con la emisión del negocio encendida y un certificado vigente. En cada vuelta (cada hora, `decidirPedidoAutomatico`), en este orden: apagado, nada; con 3 fallos seguidos queda **detenido** hasta que el dueño vuelva a guardar (guardar pone los fallos en 0); con un intento hace menos de 20 horas o el mismo día chileno, nada; si quedan folios para menos de 2 días al ritmo de la última semana (o menos de 10 sin consumo, o ninguno), se pide **ya**; si tocaba revisar y quedan menos que la cantidad elegida, se pide la cantidad, y si quedan más, la revisión se corre `cadaDias`. Cuentan los folios de los CAF vigentes del ambiente activo. Pedido bien: próxima revisión `cadaDias` después y fallos en 0; fallo: fallos + 1 y el motivo del SII guardado. **Rango quemado**: si el SII ya asignó el rango y no quedó cargado (después de "Obtener Folios" no entregó el archivo, se cortó la conexión, o no se pudo leer o guardar: `FOLIOS_ASIGNADOS_SIN_CARGAR`), se detiene al primer intento y el aviso dice cómo bajarlo del sitio del SII; los rechazos antes de asignar siguen con los 3 intentos. Un candado por fila (`pidiendo_desde`, abandonado a los 15 minutos) y una segunda lectura después de tomarlo impiden dos pedidos a la vez. Si el dueño guarda mientras la vuelta pide, sus fallos y su próxima revisión mandan (`actualizado_en` es cuándo guardó). **Parte encendido para la boleta** (29-11-2026): al cargar el certificado desde el archivo, el pedido de boletas (39) queda activo con 100 folios cada 7 días si el dueño nunca lo había decidido (no hay fila del tipo); si ya guardó su elección, encendida o apagada, no se toca. Vive en `fiscal_pedido_automatico_folios`.

- **RN-27** — **Guía de despacho electrónica** (DTE 52, 24-10-2026): `GuiaDeDespachoHandler` escucha `remito.emitido` (despacho) y `traspaso.enviado` (inventario) y llama a `EmitirGuiaDeDespachoUseCase`. Va al SII solo con la emisión del negocio encendida, folios de guía (52) vigentes y, en la de venta, un cliente con RUT y razón social y todo con precio; si falta algo la guía sigue interna y NO es un error (`GET /fiscal/guias/estado` dice por qué). La de venta lleva `IndTraslado` 1 y `TipoDespacho` 2, en neto (precio neto entero por unidad, monto = precio por cantidad). La del traspaso lleva `IndTraslado` 5, el propio negocio de receptor, el local que recibe en `Transporte` y sin montos. Folio, timbre, firma, sobre (`EnvioDTE`) y veredicto son los de la factura. `GET /fiscal/guias/:origenId` y `/pdf` la muestran desde Despachos y Traspasos.
- **RN-28** — **Archivo de folios que no sirve** (24-10-2026): además del tipo y el RUT, `CargarCafManualUseCase` rechaza el archivo del otro SII (`IDK` 100 pruebas, 300 producción), el que no firmó el SII (solo emitiendo de verdad; llaves públicas en `firma-del-sii-en-los-folios.ts`), el vencido, y el que pisa folios de otro archivo cargado o de documentos emitidos. El mismo archivo otra vez sigue siendo un no-op. Desde el 01-12-2026: todos los datos del archivo (rango, RUT, fecha, tipo, `IDK`) se leen del `<DA>`, lo único que firmó el SII, y un archivo con más de un `<DA>` no se lee (`autorizacionDelCaf`); emitiendo de verdad se exige la llave 100 o 300 con firma válida (`CAF_SIN_FIRMA_DEL_SII`) y la llave privada que calza con la pública del `<DA>` (`CAF_LLAVE_PRIVADA_NO_CALZA`); el RUT se compara con el del emisor (`DatosEmisorPort`, el que va en la boleta), no con la ficha del negocio, y sin emisor o sin `<RE>` no se carga. Tampoco se carga si OTRO negocio ya tiene un lote del mismo RUT del archivo, tipo y ambiente con un rango que se cruza (`CAF_CARGADO_EN_OTRO_NEGOCIO`, `CafRepository.loteDeOtroNegocio`): el SII numera por RUT. La fila guarda ese RUT en `cafs.rut_emisor` (migración 1788170000000, nullable); los lotes de antes quedan en NULL y se revisan abriendo su archivo. Desde el 02-12-2026 el folio de una venta y el bloque de la caja instalada salen solo de los lotes del RUT del emisor (`tomarCafVigenteConCandado`, con el RUT del documento o del emisor): un lote de otro RUT, aunque sea el más viejo, no se gasta; los de `rut_emisor` NULL se miran abriendo su archivo, y uno sin `<RE>` se usa como antes.
- **RN-29** — **Dirección del local** (24-10-2026): `EmisorConLocalAdapter` pone en `DirOrigen` y `CmnaOrigen` la dirección y la comuna del local que vende si las tiene las dos y no es la casa matriz; si no, las del negocio.
- **RN-30** — **Libro de guías de despacho** (24-10-2026): es el único libro que el SII le sigue exigiendo a quien emite todo electrónico (Res. Ex. 45/2003, resolutivo 8° letra c, que la Res. Ex. 61/2017 no derogó): por mes, cada guía con la factura que la cubre al cierre del mes, y se entrega solo si el SII lo pide. `GET /fiscal/libro-de-guias?periodo=AAAA-MM&folioNotificacion=N` (admin, módulo `libro_iva`) lo arma desde las guías electrónicas del mes (`GuiasDelPeriodoQuery`, que lee el despacho por SQL para saber si se anuló y con qué factura se cubrió) y lo firma con el certificado del negocio (`LibroGuia_v10.xsd`, `TipoLibro` ESPECIAL). En simulado sale sin firma. El de compras y ventas NO se arma: lo reemplazó el Registro de Compras y Ventas, que el SII arma solo.
- **RN-31** — **Folios de la caja instalada** (30-10-2026): la caja instalada vende sin internet e imprime la boleta con folio, sin timbre (opcional desde 2026, Res. Ex. 207). `POST /fiscal/folios/de-la-caja` (módulo `ventas`: lo pide el cajero) le aparta `cantidad` (1 a 200) folios SEGUIDOS de boleta (39, o 41) del primer lote vigente con saldo, avanzando `ultimo_folio_asignado` bajo el MISMO candado que la asignación de siempre (`tomarCafVigenteConCandado`): lo apartado ya no existe para las ventas en línea. Si el lote tiene menos, entrega lo que le queda de ESE lote; un bloque nunca mezcla dos lotes. Sin lote con folios: 409 `SIN_FOLIOS_PARA_LA_CAJA`. Con la emisión del negocio apagada no aparta. `claveIdempotencia` repetida devuelve el mismo bloque. `GET /fiscal/folios/de-la-caja?dispositivoId=` lista los bloques de esa caja con los folios usados y los que quedan. Vive en `fiscal_folios_de_la_caja`, una fila por folio: un folio está en un solo bloque y una venta lleva un solo folio (índices únicos). Al subir la venta, ventas anota el folio ANTES de emitir (`AnotarFolioDeLaCajaUseCase`): tiene que estar apartado para ESA caja, del tipo de la venta, en el ambiente activo, y sin otra venta; si no, 409 `FOLIO_DE_LA_CAJA_NO_VALE` y no se gasta correlativo. `EmitirDteParaVentaUseCase` usa ese folio y su lote (`timbrarConFolioDeLaCaja`, sin tocar el contador) en vez de asignar uno; la fecha del documento es la de la venta. **Lo apartado y nunca usado no vuelve al lote**: queda como folio sin documento. Si la caja se pierde o se reinstala, se anula (RN-32). **Tope de lo apartado sin usar** (01-12-2026): de un tipo y en el ambiente activo, una caja no junta más de 60 sin usar ni anular, y el negocio entero no más de 300 (lo de un lote vencido no cuenta). Se mira bajo el mismo candado: el pedido que cabe a medias se lleva lo que cabe, y si no cabe ninguno, 409 `DEMASIADOS_FOLIOS_SIN_USAR`, que dice que suban las ventas pendientes o se anulen los de una caja perdida. El reintento con una clave ya usada devuelve su bloque igual.
- **RN-32** — **Anular los folios de una caja perdida** (30-10-2026): `GET /fiscal/folios/de-la-caja/cajas` lista las cajas del negocio en el ambiente activo (una por dispositivo: local del último bloque, apartados, usados, sin usar y anulados en rangos, último apartado y último uso). `POST /fiscal/folios/de-la-caja/anular` con `{ dispositivoId, motivo?, clave }` anula TODOS los folios sin usar de esa caja. Los dos con el permiso de la configuración fiscal (`config` o `fiscal`), y anular además con la clave de un administrador activo SIEMPRE (409 `CLAVE_INCORRECTA` si no es; la caja se busca antes que la clave: 404 `CAJA_INSTALADA_NO_ENCONTRADA`). En una transacción: un UPDATE condicionado marca `anulado_en` solo en los que siguen sin venta y sin anular, y los mismos se inscriben en `fiscal_folios_anulados` con el motivo (por defecto "Apartado por una caja y no usado"), el día chileno de la anulación y sin documento. Repetirlo anula cero (el único del registro y la condición del UPDATE). Desde ahí `AnotarFolioDeLaCajaUseCase` rechaza ese folio con 409 `FOLIO_DE_LA_CAJA_NO_VALE` ("se anuló porque la caja se dio por perdida"), el GET de la caja los informa en `anulados` y los descuenta de `quedan`. La venta que ya había subido con su folio lo conserva. Como están en el registro de anulados, el resumen diario (RCOF, apagado por defecto) los declara en `FoliosAnulados` del día de la anulación, y el Excel de ventas los lista con su motivo. Anularlos acá NO los anula en el SII.
- **RN-33** — **Los folios anulados son de un ambiente** (01-12-2026): `fiscal_folios_anulados` guarda el `ambiente` en que se anuló cada folio, y su único es (negocio, ambiente, tipo, folio): los folios de certificación y los de producción son numeraciones distintas, y el mismo número puede quedar anulado una vez en cada uno. Se anota en el ambiente activo (reemisión, venta anulada tras el rechazo y caja perdida) y el resumen diario lee los del ambiente activo y los sin ambiente. Las filas de antes quedaron con el ambiente de su documento, de su caja o de su lote, y si nada lo decía, sin ambiente (NULL, 02-12-2026): los libros las cuentan en los dos, como al documento sin ambiente, en vez de suponerlas de certificación y perderlas si eran de producción. En el único, los NULL no chocan (migración `LosFoliosAnuladosSabenSuAmbiente`).
- **RN-34** — **Los libros cuentan solo el ambiente activo** (02-12-2026): el libro de ventas (`/reportes/libros` y la hoja del Excel), los folios anulados del Excel y el resumen diario (RCOF) dejan fuera lo timbrado o anulado en el otro SII (`documentos_tributarios.ambiente`, o `fiscal_folios_anulados.ambiente` por RN-33, distinto de `AmbienteDeEmisionPort.actual()`), igual que el libro de guías. El documento sin ambiente guardado (de antes de la columna) o la venta que todavía no tiene documento siguen entrando: sacarlo haría declarar IVA de menos. Lo mismo el folio anulado viejo sin ambiente (NULL, RN-33): entra en el Excel (02-12-2026).

- **RN-33** — **Intercambio: solo su RUT y sin aceptar solo** (F5.6, 03-12-2026): `POST /fiscal/procesos/intercambio` es solo de administradores. La casilla es una para toda la plataforma: el negocio contesta solo los envíos dirigidos a su RUT (carátula, o el primer documento si no trae); el correo que trae un envío de otro RUT no se contesta ni se marca atendido. A lo suyo le manda SOLO el acuse de recibo (`RecepcionEnvio`) y guarda el documento con el remitente y el código del acuse. La aceptación o el reclamo comercial (`ResultadoDTE`) quedan pendientes hasta que un administrador los decide: `GET /fiscal/intercambio/recibidos[?pendientes=true]`, `POST /fiscal/intercambio/:id/aceptar` y `POST /fiscal/intercambio/:id/reclamar` con `{ motivo }` (3 a 200 letras), los tres solo de administradores y las decisiones en la bitácora. La decisión se toma con un UPDATE condicionado (una sola respuesta por documento); si la respuesta no sale, se deshace. Solo se decide lo que llegó bien (`estado_recepcion` 0). **Pendiente:** validar de verdad la firma XMLDSig y el esquema del envío recibido; hoy el dictamen los sigue dando por buenos.

## Eventos de dominio

| Evento | Payload | Consumidores |
|---|---|---|
| `dte.aceptado` | `documentoOrigenId`, `tipoDte`, `folio` | **ventas** (congela) |
| `dte.rechazado` | `documentoOrigenId`, `tipoDte`, `folio`, `glosa` | **ventas** (rechaza) |
| `caf.por_vencer` / `certificado.por_vencer` | `tipo`, `nivel` | Notificaciones |
| `folios.por_acabarse` | `tipoDte`, `nivel` (7 o 2), `foliosDisponibles`, `consumoUltimos7Dias`, `diasRestantes`, `juego` | Notificaciones (campana y correo al dueño) |
| `folios.pedidos_solos` | `tipoDte`, `cantidad`, `desde`, `hasta` | Notificaciones (campana) |
| `folios.pedido_automatico_fallo` | `tipoDte`, `motivo`, `detenido`, `rangoAsignado`, `desde`, `hasta` | Notificaciones (campana y correo al dueño) |

## Puertos y Adaptadores

- **`EmisorDtePort`**: opera a nivel SOBRE (la unidad real del SII): `generarDte` firma UN documento (el XML queda persistido en el DTE para no re-generar en reintentos), `enviarSobre` manda N documentos en un envelope → un TrackId, `consultarEstadoSobre` trae el veredicto del sobre completo, `consultarEstadoDte` el detalle puntual (solo sobres mixtos; en el canal propio, las facturas se preguntan una por una al SII con QueryEstDte: lo que el SII tiene queda aceptado, DNK con reparos, FAU y FNA rechazado, y lo demás se vuelve a preguntar; F4.3, 02-12-2026), `obtenerPdf` la representación impresa. Adapters: SimpleAPI (real) y mock (demo/tests).
- **`ProveedorFoliosPort`**: Para consultar/descargar XML de CAFs.
- **`AlmacenFirmaPort`**: Retorna el `.pfx`.
- **`ConsumoDeFoliosPort`**: cuántos folios se usaron desde una fecha, por tipo, en el ambiente activo (para RN-25 y RN-26).
- **`FoliosDeLaCajaRepository`**: los folios que se aparta cada caja instalada y la venta que salió con cada uno (RN-31), y la anulación de los que no usó (RN-32). Apartar usa el mismo candado que la asignación de siempre.
- **`ClaveDeAdminPort`**: ¿esta clave es de un administrador activo? (RN-32). `IdentidadClaveDeAdminAdapter` → `VerificarClaveDeAdminUseCase`.
- **`PedidoAutomaticoDeFoliosRepository`**: la elección del dueño y el último intento por tipo (RN-26). Dos caminos de escritura que no se pisan (`guardarConfiguracion` y `registrarVuelta`) y el candado (`reclamar` / `soltar`).
- **`PreparacionFiscalPort`** (de tenancy, implementado acá por `TenancyPreparacionFiscalAdapter`): lo que le falta al negocio para emitir (RN-24).

## Decisiones consolidadas (Antiguas PA resueltas)

- **Un emisor por tenant**: Se confirma que el sistema operará bajo 1 Emisor por Tenant.
- **Snapshot Completo**: Fiscal recibe el `CodRef` y los datos obligatorios del receptor desde `ventas`. Fiscal no valida completitud comercial (ya lo hizo ventas), solo transforma al XSD/JSON destino.

## La certificación guiada de boleta

El SII no autoriza software: autoriza a cada negocio. Mientras HiGestio no sea
Proveedor Autorizado de Boleta (10 clientes habilitados y 6 meses), cada cliente
nuevo pasa por un set de pruebas. `CertificacionDeBoleta` (una por negocio,
tabla `fiscal_certificaciones`) guarda en qué va. El paso a paso para personas
está en `docs/CERTIFICAR-UN-CLIENTE.md`.

**Los pasos, en orden:** postular al ambiente de pruebas → pedir el set → cargar
los folios de prueba → emitir el set y su reporte de folios → pedir la revisión →
la aprobación del SII → la declaración de cumplimiento → desafiliarse del
sistema gratuito (solo si emitía ahí). Los que hace el dueño en el sitio del SII
se marcan a mano; los de HiGestio se cumplen haciéndolos.

**Reglas que no se negocian:**

- **Los folios de prueba nunca van a `cafs`.** Van cifrados en la certificación
  (`caf_cifrado`). Se aceptan solo si son de boleta (39), del ambiente de pruebas
  (`IDK 100`; el de producción es 300) y del RUT del negocio, leídos del `<DA>`.
  Emitiendo de verdad, además con la firma del SII revisada con la llave 100
  (01-12-2026).
- **Todo lo del set va a maullin, forzado en el adapter** (`SetDePruebasBoletaAdapter`),
  sin mirar `SII_AMBIENTE`. Su spec rompe si alguien lo apunta a palena.
- **El set viaja por el canal viejo (DTEUpload)**: es el que lee el revisor.
- Si el SII no recibe el sobre, no se anota nada y los folios no se queman. Si lo
  recibe, quedan quemados, y el reporte de folios los declara anulados.
- Un envío nuevo invalida el reporte y la revisión pedida del anterior.
- La desafiliación no se marca antes de la declaración: deja al negocio sin
  poder emitir en el hueco.
- El que ya tiene folios de boleta de producción está autorizado (`yaAutorizado`).

**Rutas.** El dueño, en `fiscal/certificacion` (clave `config`; marcar y subir,
solo administradores): `GET`, `POST pasos/:paso`, `DELETE pasos/:paso`,
`PUT sistema-gratuito`, `POST folios-de-prueba`. La plataforma, en
`plataforma/certificaciones` (detrás de `PlataformaGuard`, cada acción adentro
del negocio de la ruta): `GET`, `GET :negocioId`, `POST :negocioId/folios-de-prueba`,
`POST :negocioId/set`, `POST :negocioId/set/estado`, `POST :negocioId/reporte`,
`POST|DELETE :negocioId/pasos/:paso`.

Con `FISCAL_MODO` simulado, el set va a `SetDePruebasSimuladoAdapter`, que acepta
todo: sirve para recorrer las pantallas sin credenciales. Los casos del set viven
en `casos-del-set-de-boleta.ts`, compartidos con `scripts/set-de-pruebas-boleta.ts`,
que queda como respaldo.
