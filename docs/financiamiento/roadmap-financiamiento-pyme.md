# Roadmap: conocer a la pyme para financiarla

Sábado 5 de diciembre de 2026, 21:30. Parte de la idea que el equipo dejó en el repo (D-011 y D-012; D-013, de las 23:40, va en "Cómo funciona el sistema"):

- la pyme conecta sus datos y un agente la verifica a fondo;
- el puntaje lo ve solo la pyme;
- los financistas ven carteras anónimas;
- la identidad se revela solo con doble consentimiento.

Le suma lo que planteó Danilo: conectar el **ERP** y el **banco** de la pyme como fuentes de "cómo opera", junto a Payku.

Actualizado el mismo día con el flujo de seis pasos que planteó Danilo, que suma una **entrevista por voz** cuando los datos dejan dudas (ver "Cómo funciona el sistema").

Base: el modelo de datos de los dos ERP (`modelo-de-datos-sucy-y-higestio.md`), la documentación de Fapro, las normas de la CMF, el SII y la BCN, y la revisión de dequienes, Sumsub y Chapi. Fuentes al final.

## En corto

1. **El banco no se puede leer por Finanzas Abiertas antes de 2028.**
   - El sistema entra en vigencia el 03-07-2027.
   - Los bancos entregan datos de **empresas** 12 meses después, hacia julio de 2028.
   - Mientras tanto, el banco entra por **Fintoc**, que tiene modo de prueba gratis con empresas ficticias, o como **cartola que sube la pyme**.
   - **Decidido el 05-12:** en la demo el banco es solo Fintoc y la plata se mueve solo con Payku. Banco de Chile y Bci quedan para el pitch.
   - Leer el banco con las credenciales del usuario no está prohibido por la Ley Fintec. Lo que exige registro es **iniciar pagos** con esas credenciales.
   - El repo dice "open finance parte en julio de 2027". Es cierto, pero para empresas es julio de 2028.
2. **Fapro no conecta bancos: conecta el SII y la Tesorería.** Da socios con su porcentaje, representantes, ventas y compras mes a mes, F29, deuda fiscal, facturas cedidas y concentración de clientes. Para el KYB y el "cómo opera" es oro. No tiene modo de prueba: en la demo van sus respuestas de ejemplo.
3. **Entregarle a un financista la verificación de una pyme ya es asesoría crediticia**, no solo el puntaje (CMF, preguntas 21 y 22 de la Ley Fintec). Requiere inscribirse en la CMF. El informe que la pyme usa ella misma **no** lo requiere (pregunta 23). Calza con lo que ya decidió el equipo: el puntaje es de la pyme.
4. **Que varios financistas hagan ofertas a una cartera puede ser "plataforma de financiamiento colectivo"** (Ley Fintec). Es más regulado: inscripción, autorización y UAF. En la demo no importa porque es ficticio. En el producto real: aliarse con una plataforma inscrita o preguntarle a la CMF.
5. **Lo nuevo y más fuerte que aporta el ERP es el cruce del ERP con el SII.** Se comparan las ventas, compras y cobros que la pyme registra en su sistema con lo que el SII dice que facturó. Si no calzan, es una señal de fraude que nadie más tiene. Payku no lo puede hacer solo.
6. **dequienes, Sumsub y Chapi cubren quién es la pyme, no cómo opera.**
   - Sumsub: KYC y sanciones. Se puede probar de verdad en sandbox.
   - dequienes: ficha y malla de socios.
   - Chapi: juicios, PEP y sanciones.
   - Ninguna lee facturas, el banco ni un ERP. Esa parte es la nuestra.
   - dequienes y Chapi no dan API sin pasar por ventas: en la hackatón van grabados.
7. **El desafío de Payku ("Plata") nos calza, pero pide que se vea plata moviéndose.**
   - Calzamos en tres de sus categorías: plata de pymes, fraude e infraestructura financiera.
   - Su pregunta 4 es justo nuestro producto: "¿Cómo sabe un agente quién es quién y cuánta plata puede mover?"
   - Payku es además **la fuente más sólida del expediente**: lo que la pyme cobró de verdad, registrado por un tercero. Se cruza con el SII, el banco y el ERP (ver "Payku como fuente del expediente").
   - Lo que Payku descarta: ideas de fintech sin un flujo de plata concreto, y un chat que solo da consejos financieros.
   - Por eso la demo tiene que mover plata de prueba: los cobros con **PayIn** alimentan el "cómo opera", y el financista desembolsa con **PayOut** después del doble consentimiento.
   - Payku exige solo sandbox y **ningún dato de terceros**. Las fichas reales de dequienes que íbamos a copiar se cambian por fichas ficticias.
8. **El sistema funciona en seis pasos** (planteado por Danilo el 05-12):
   - juntar los datos;
   - calificar;
   - si quedan dudas en lo fiscal o lo bancario, entrevistar a la pyme por voz;
   - calificar de nuevo;
   - filtrar;
   - subir a la cartera solo a las pymes verificadas y completas.

   La entrevista es lo nuevo: un agente de ElevenLabs le pregunta a la pyme por la duda, por su rubro y por cómo administra el negocio. Ver "Cómo funciona el sistema".

## Cómo funciona el sistema: de los datos a la cartera

Lo planteó Danilo el 05-12. Son seis pasos. Marco arma la calificación y Danilo arma el flujo y las conexiones.

Calza con **D-013** del repo (sáb 23:40, propuesta que confirman Danilo y Marco): la pyme es el cliente principal y una entrevista de voz con ElevenLabs hace de analista de crédito. El agente de voz va en `modules/entrevista/`, de Danilo. Una diferencia que falta cerrar: en D-013 la entrevista es para todas las pymes; en este flujo, solo para las que tienen dudas.

| Paso | Qué pasa | Quién lo arma | Con qué |
|---|---|---|---|
| **1. Juntar los datos** | Se trae todo lo de la pyme:<br>• del SII: F29, IVA, ventas y compras;<br>• del banco;<br>• de su ERP o su CRM;<br>• lo que cobró por Payku. | Danilo (conexiones) | Fapro, Fintoc, HiGestio y Payku |
| **2. Primera calificación** | Se ordenan los datos y sale el puntaje con sus razones y sus alertas | Marco (`modules/riesgo`) | `evaluarPyme(perfil)` |
| **3. Entrevista por voz, solo si hay dudas** | Si algo no calza en lo fiscal o en lo bancario, un agente de voz le hace a la pyme 2 o 3 preguntas:<br>• por esa diferencia;<br>• por su rubro;<br>• por cómo administra el negocio. | Danilo (el agente, cuándo se activa y dónde se guarda lo que responde); Marco (cuánto pesa lo que responde) | ElevenLabs. Danilo nombró también "Chaconía": falta confirmar qué es |
| **4. Segunda calificación** | Se vuelve a calcular con lo que respondió la pyme | Marco | `evaluarPyme(perfil)`, con las respuestas en el perfil |
| **5. Filtro de calidad** | Pasan solo las pymes **verificadas y completas**:<br>• identidad verificada;<br>• datos de todas las fuentes;<br>• dudas resueltas. | Marco (la regla) | — |
| **6. Cartera y oferta** | La pyme entra a la cartera de su rubro y su tramo de riesgo. El banco o el fondo ve la cartera anónima y hace una oferta. La identidad se revela solo si la pyme acepta | Danilo (el flujo); Marco (`resumirCartera`) | Carteras de D-012; PayOut si el equipo aprueba el desembolso (función 14) |

**Cuándo se activa la entrevista.** `evaluarPyme` ya devuelve `alertas` con su tipo y su fuente. Si hay una alerta fiscal o bancaria, se le ofrece la entrevista a la pyme. Si no hay alertas, pasa directo al filtro.

**El filtro no deja solo a las mejores.** Deja a las verificadas y completas, de cualquier tramo. El riesgo lo dice el tramo de la cartera, como en "Alimentos · riesgo medio". Si subieran solo las de mejor puntaje:

- no habría carteras de riesgo medio ni alto;
- muchas carteras no llegarían a las 10 pymes del mínimo (`CARTERA_MUY_CHICA`).

**Lo que hay que cuidar en la entrevista:**

- **Explica, pero no borra.** Lo que la pyme responde explica una diferencia, pero no la hace desaparecer. Pesa menos que el SII, el banco o Payku, porque lo dice ella. Si dice "esas ventas fueron en efectivo", queda anotado como explicación y la diferencia sigue a la vista.
- **El agente solo pregunta y anota.** No aconseja, no promete crédito y no dice si la pyme va a quedar en una cartera. Un agente que aconseja es lo que Payku descarta ("un chat con un prompt de asesor financiero").
- **La voz es un dato personal.** Antes de empezar se pide permiso para grabar.
  - La transcripción completa queda en el expediente de la pyme.
  - Al perfil que recibe `riesgo` pasa solo un resumen por categoría, por ejemplo "diferencia explicada: ventas en efectivo", sin nombres ni RUT.
- **El banco ve la entrevista solo si la pyme acepta su oferta**, junto con el resto del expediente (doble consentimiento).
- **Pocas preguntas:** 2 o 3, sobre la duda concreta. Una entrevista larga cansa a la pyme.

**Cambia el contrato.** El perfil de `evaluarPyme` necesita un campo para lo que respondió la pyme, por ejemplo `entrevista: [{ duda, categoria, resumen, fuente: "voz" }]`. Lo acuerdan Marco y Danilo en `shared/CONTRATOS.md`.

**En la demo:**

- La duda de la Panadería Los Aromos: lo que cobró por Payku no calza con lo que declaró en el F29.
- La sanción de Inversiones Del Sur (el socio del 12%) no se pregunta: es un dato verificado y la entrevista no lo cambia.
- El agente de ElevenLabs pregunta y anota. El puntaje se recalcula frente al jurado.
- Tiene que estar andando antes de la 01:00, cuando se congela el alcance. Si no, pasa al pitch.
- Es un paso nuevo del guion, así que lo suma Martín.
- Suma para el premio aparte a "Mejor uso de ElevenLabs".

## Qué cambia frente a lo que dice el repo

| Dice el repo | Lo que encontramos | Qué hacer |
|---|---|---|
| "Open finance parte en julio de 2027" | Vigencia 03-07-2027; datos de **empresas** desde ~julio de 2028 (NCG 569, sección V.D, letra c) | En el pitch: "el banco hoy entra por Fintoc o por cartola; por Finanzas Abiertas desde 2028" |
| "Vender el score a bancos o fondos es asesoría crediticia" | También lo es entregar a un financista la **verificación de identidad** (KYC/KYB) de la pyme (pregunta 22). Y la CMF considera parte del servicio "generar, comercializar y difundir reportes con información crediticia o comercial" (pregunta 21) | Asumir desde ya: "nos inscribimos como asesor crediticio". Con menos de 500 clientes no se exige capital mínimo (NCG 502) |
| Carteras con ofertas de financistas | Puede calzar con plataforma de financiamiento colectivo (interpretación nuestra; la CMF no se ha pronunciado sobre este caso) | Pitch: aliarse con una plataforma inscrita; no decir "marketplace" |
| "Rige la 19.628; la 21.719 se aplazó al 15-10-2027" | Confirmado: Ley 21.855 (Diario Oficial del 23-11-2026). Además, la 21.719 da derecho a **explicación e intervención humana** en decisiones automatizadas (art. 8 bis) | Las "3 razones" del puntaje y "prestar siempre lo decide una persona" ya cumplen eso. Decirlo en el pitch |

## El desafío de Payku: cómo calzamos

Payku presentó su desafío "Plata": software que haga más fácil y más seguro mover y entender la plata, para personas, negocios o agentes de IA. Esto sale del PDF que entregó Payku.

**Dónde calzamos, según sus categorías:**

| Categoría de Payku | Qué incluye | Qué función nuestra lo cubre |
|---|---|---|
| La plata de pymes e independientes | Cobranza, facturas, ventas por chat, fiado | Cómo opera (4), deuda con proveedores (6), facturas financiables (13) |
| Fraude y estafas | Suplantación, cuentas mula | KYC y KYB con árbol de accionistas (2 y 3), cruce del ERP con el SII (5), alertas (7) |
| Infraestructura financiera | Conciliación, conectar bancos, finanzas abiertas, APIs de cobro y pago | Banco por Fintoc o cartola, ERP y SII en un mismo contrato de fuente; desembolso con PayOut (14) |
| Entender la propia plata | Gastos, deudas, ahorro, cartolas | Informe y puntaje de la pyme (8) y carpeta exportable (9) |

**Ojo con la rúbrica.** En la presentación del track dijeron que copiar un ejemplo de la lámina deja la creatividad en 0 (25% de la nota). La tabla sirve para mostrar que calzamos, no para presentarnos como "conciliación" o "fraude". Lo nuevo es el expediente verificado una sola vez y las carteras anónimas.

**Sus preguntas que respondemos** (no son requisitos):

- **Pregunta 4**, quién es quién y cuánta plata puede mover un agente: es el producto entero. KYC y KYB dicen quién es; el puntaje y el cómo opera dicen cuánto.
- **Pregunta 5**, una confirmación de pago que un agente no pueda saltarse: es el doble consentimiento (D-012). El PayOut solo sale con la aprobación de la pyme y del financista, revisada en el código, no en el prompt.

**Lo que Payku dice que no encaja, y cómo lo evitamos:**

| No encaja | El riesgo para nosotros | Cómo lo evitamos |
|---|---|---|
| Ideas vagas de fintech sin un flujo de plata concreto | Un puntaje y unas carteras, sin plata moviéndose, se ven como eso | En la demo se mueve plata de prueba dos veces: un cobro con PayIn que sube el cómo opera, y el desembolso con PayOut |
| Un chat con un prompt de asesor financiero | El "qué hacer para subir el puntaje" puede parecer eso | Cada razón y cada consejo citan su fuente y su número (el ERP, el SII, Payku o el banco). Sin dato, el agente no aconseja |
| Bots de trading o promesas de ganar invirtiendo | Las carteras para financistas pueden sonar a inversión | Hablar de financiar pymes, no de rentabilidad. La rentabilidad promedio va como dato de la cartera, no como promesa |

**Con qué se construye** (lo que pone Payku; detalle en su documentación):

- **PayIn**: `POST /api/transaction` crea un link de pago y Payku avisa al webhook. El estado se confirma después con `GET /api/transaction/{id}`, sin confiar solo en el aviso.
- **PayOut**: `POST /api/wallet/payout` paga a una cuenta bancaria desde la wallet. Va **firmado** (header `Sign`, HMAC-SHA256 con el token privado).
- **Sandbox**: `https://des.payku.cl/api`, con las tarjetas de prueba de la documentación. Las claves van en el `.env`, nunca en el repo ni en el prompt.
- **Documentación para el agente**: `docs.payku.com/ai/payku-docs-es.md`, más una colección de Postman que firma sola.
- Su API también tiene movimientos de la wallet, conciliación y escrow (retener y liberar). Sirven más adelante, no para la demo.

**Las tres reglas de Payku:**

- **Solo sandbox:** nada de plata real, tarjetas reales ni **datos de terceros**. La Panadería Los Aromos y sus socios ya son ficticios. Cambian las fichas de dequienes, que iban a ser reales: ahora son ficticias con la forma de las suyas. Con Croma, preguntarle al mentor de Payku si los datos públicos de empresas reales cuentan como datos de terceros. Mientras tanto, en pantalla solo la pyme ficticia.
- **Canal oficial:** si avisamos por WhatsApp (la oferta a la pyme, el doble consentimiento), tiene que ser por la Cloud API de Meta o un proveedor autorizado.
- **El alias tiene dueño:** es parte de su idea de pagos por alias. No la usamos.

## Las leyes, función por función

| Función | Qué ley aplica | ¿Permiso? | Cómo diseñarla del lado seguro |
|---|---|---|---|
| Informe y puntaje **solo para la pyme** | Datos personales (19.628) | No (CMF, pregunta 23) | Lo ve solo la pyme, con aviso de que no es una evaluación para terceros |
| KYC y KYB **mostrados a un financista** | Ley Fintec: asesoría crediticia | Sí: Registro de Prestadores de Servicios Financieros de la CMF (NCG 502) | En la demo, el financista no ve ninguna verificación individual (D-012). En el producto, inscripción |
| Carteras anónimas con riesgo promedio | Ley Fintec: asesoría crediticia (reportes con información crediticia) | Probable, sí | Tamaño mínimo de cartera, nunca datos individuales, inscripción |
| Ofertas de financistas a una cartera | Ley Fintec: plataforma de financiamiento colectivo (interpretación) | Probable: inscripción, autorización y UAF | Aliarse con una plataforma inscrita o consultar a la CMF |
| Cruzar datos de clientes y proveedores de la pyme | 19.628; desde el 15-10-2027 la 21.719 | Consentimiento | Los clientes que son personas naturales nunca salen con nombre: solo concentración agregada (ya está como caso-12) |
| Leer el SII de la pyme | Normas del SII | — | La pyme genera su **carpeta tributaria para créditos** y la comparte. El mandato del SII solo lo puede recibir un banco o institución financiera. Fapro usa la Clave SII bajo mandato: revisar ese riesgo antes de usarlo en serio |
| Leer el banco | Finanzas Abiertas (NCG 514 y 569) | Inscribirse como proveedor de servicios basados en información es voluntario, desde 2027 | Hoy, cartola subida por la pyme |
| Deuda en el sistema financiero | Ley 21.680, Registro de Deuda Consolidada (consultable desde el 01-04-2026) | Para consultarla directo: ser asesor crediticio inscrito y pedir ser reportante | Hoy, la pyme descarga su informe y lo adjunta |
| Factoring de facturas | Ley 19.983; Ley Fintec si se compran para revender | UAF; CMF si hay reventa | Derivar a factorings existentes |
| Iniciar pagos | Finanzas Abiertas (iniciación de pagos) + UAF | Sí, con garantía desde UF 1.000 | No hacerlo |
| Entrevista por voz grabada | Datos personales (19.628; desde el 15-10-2027 la 21.719) | Consentimiento | Pedir permiso al empezar. La grabación queda en el expediente de la pyme; al perfil pasa un resumen sin nombres. El agente no aconseja ni promete crédito |
| Lavado de activos | Ley 19.913 (UAF) | Un servicio de datos e informes **no** está obligado | Si se vuelve plataforma, factoring o iniciador de pagos, sí |

Argentina (por SUCY), solo para el pitch:

- datos personales: Ley 25.326;
- plataformas de financiamiento: CNV, Ley 27.349, y sujetas a la UIF;
- proveedores no financieros de crédito: BCRA.

## Las fuentes de datos y qué aporta cada una

| Fuente | Qué aporta | Módulo | En la demo |
|---|---|---|---|
| **Payku** (sandbox) | Historial de cobros (ventas cobradas, rechazos, anulaciones), depósitos con su comisión, suscripciones y clientes recurrentes. Además, el desembolso del financista con PayOut | `senales`; desembolso en `ofertas` | **Real en sandbox** para el cobro en vivo y el PayOut; los 6 meses de historial, grabados con la forma de su API |
| **Croma** (perk del evento) | Empresas, sanciones de la CMF, causas judiciales | `identidad`, `riesgo` | Real, con respaldo grabado |
| **ERP: HiGestio** (ya corre en `modules/gestion`) | Ventas con costo (margen), cobros y días reales de cobro, cuentas por cobrar (fiado), cuentas por pagar a proveedores, caja y movimientos día a día, cierres de caja con descuadre | `senales` (fuente nueva) | **Real**: se carga la Panadería Los Aromos en la gestión local y se lee por su API |
| **ERP: SUCY** (Argentina) | Lo mismo con CUIT y ARCA: facturas con CAE, órdenes de pago, gastos, facturas de compra | `senales` | Solo pitch: "otro país = otro conector" |
| **Fapro** (SII y Tesorería) | Socios con porcentaje y representantes vigentes; ventas y compras de 12 a 24 meses; F29; deuda con Tesorería y contribuciones; facturas cedidas, notas de crédito y reclamos; principales clientes y proveedores | `identidad` (socios), `senales`, `riesgo` | Grabado: respuestas de ejemplo de su documentación, con la forma real |
| **Fintoc** (movimientos bancarios) | Cuentas, saldos y movimientos del banco. La pyme se conecta con sus credenciales del banco a través del widget de Fintoc | `senales` | **Real en modo de prueba** (gratis, claves `sk_test_` desde su panel). Tiene credenciales de prueba de empresa: cualquier RUT válido desde el 45.000.000 en adelante. No se pueden conectar cuentas reales en modo de prueba |
| **Banco de Chile API Store** (apistore.bancochile.cl, sandbox) | API oficial del banco para sus clientes empresa, en 3 productos:<br>• **Consultas**: API `MovimientosySaldos`, para tener al día las cuentas y conciliar desde el sistema de gestión.<br>• **Notificaciones**: transferencias enviadas y recibidas, en línea.<br>• **Pagos**: abono en línea a clientes y proveedores. | `senales` (clientes de Banco de Chile) | **No va en la demo** (el banco de la demo es Fintoc). Pitch: es la API oficial de un banco, y en producción cada empresa autoriza su propia cuenta. El sandbox pide registrarse y pedir acceso |
| **Bci API Market** | Avisos de cada transferencia enviada y recibida en la cuenta corriente de un cliente Empresa Bci; simuladores de crédito de consumo e hipotecario. No da cartolas | `senales` (solo clientes de Bci) | Pitch: sandbox gratis con límite de uso, después de registrarse en su portal |
| **Cartola bancaria** subida por la pyme | Saldos y movimientos del banco | `senales` | Respaldo si Fintoc no alcanza (PDF o CSV de ejemplo) |
| **Informe de deuda de la CMF** subido por la pyme | Deudas con bancos y financieras | `riesgo` | Grabado |
| **Entrevista por voz** (ElevenLabs) | Lo que la pyme explica de sus dudas fiscales o bancarias, de su rubro y de cómo administra el negocio. Es lo que ella dice: explica, no verifica | `riesgo` (segunda calificación) | **Real** con un agente de ElevenLabs, si está andando a la 01:00 |
| **dequienes.cl** ("quienes.cl" no existe) | Ficha de la empresa: Registro de Empresas y Sociedades, Diario Oficial, malla de socios y empresas relacionadas (sin porcentajes), capital, giro, tramo de ventas y empleados según el SII. En el plan Enterprise, morosidad entre empresas | `identidad` (KYB) | **Grabado con datos ficticios** con la forma de sus fichas: Payku pide no usar datos de terceros. La API pide contactar a ventas |
| **Sumsub** | KYC (cédula chilena, prueba de vida, validación del RUN); sanciones, PEP y prensa negativa, con monitoreo continuo; KYB con accionistas y beneficiarios finales sobre un umbral configurable (10%) y varios niveles. API pública, webhooks y **MCP oficial** | `identidad` (KYC, AML) | **Real en sandbox** para KYC y AML (gratis, hasta 500 al día): el equipo crea la cuenta. El KYB de prueba solo trae empresas británicas, así que el chileno va grabado |
| **Chapi** | Por RUT, de persona o empresa: causas penales, civiles, laborales y sindicales; sanciones internacionales; PEP; un puntaje bajo, medio o alto; resumen con IA y PDF. En el panel (no en la API): malla societaria, leyes sociales, cobranza y observaciones del SII | `riesgo` (fraude) | **Simulado** con su `openapi.yaml` público (respuestas con la forma exacta). No hay token sin pasar por ventas |

**Qué conviene usar de cada una:**

| Necesidad | Fuente principal | Respaldo |
|---|---|---|
| Quién es el representante (KYC) | Sumsub | — |
| Qué empresa es y quiénes son sus socios con su % (KYB) | Fapro (`socios` con `porcentaje_capital`) | dequienes (malla), Sumsub KYB, Croma |
| Sanciones y PEP de la empresa y de cada socio sobre 10% | Sumsub AML | Chapi, Croma (CMF) |
| Juicios | Chapi | Croma |
| Morosidad | Informe de la CMF subido por la pyme | dequienes Enterprise |
| Cuánto vende de verdad | Payku (lo cobrado, registrado por un tercero) | ERP; SII vía Fapro (lo declarado) |
| Cómo opera | Payku + ERP + Fapro + Fintoc | Cartola subida por la pyme |

**Ninguna de las tres lee facturas, el banco chileno ni un ERP.** Esa es la parte que construimos nosotros, y la que Payku no encuentra en ningún lado.

**Ojo con Sumsub.** Su aviso legal prohíbe usar los datos de sus chequeos de registro "Global" y "Ownership Insights" en un producto que se venda o para dar recomendaciones a terceros. Eso choca con mostrar esos datos a financistas, aunque sea en una cartera. Con Sumsub verificamos a la pyme para ella. El dato que llega a la cartera tiene que salir de fuentes que lo permitan, o de un contrato distinto con Sumsub.

**Competencia.** Chapi es el más parecido: junta fuentes chilenas, resume con IA, da un puntaje y está listo para agentes. Pero apunta a compliance y RR. HH., no a crédito, y no mira ventas, cobros, SII ni banco. Sumsub es el centralizador global al que Payku le paga, y le falta lo local. dequienes es una fuente, no un competidor.

### Payku como fuente del expediente

Payku es la fuente más sólida del "cómo opera": muestra lo que la pyme **cobró de verdad**, registrado por un tercero, no lo que ella declara. Así le prestan Mercado Pago y Stripe a sus comercios: según lo que venden por su plataforma.

**Lo que se lee de la cuenta Payku de la pyme** (revisado en su documentación el 05-12):

| Endpoint | Llave | Qué da | Señal para el expediente |
|---|---|---|---|
| `GET /api/transaction`, con filtros de fecha y estado, hasta 4.000 por página | Token público | Cada cobro: monto, fecha, estado (pagado, pendiente, rechazado), medio de pago, cuotas, anulación y fecha de depósito | Ventas cobradas por mes, ticket promedio, crecimiento y temporadas; tasa de rechazo; anulaciones y devoluciones |
| `POST /api/conciliation`, en tramos de hasta 30 días | Token público | Lo que Payku depositó: monto, comisión, monto neto y fecha de cada depósito | La plata que de verdad llegó, y el cruce con el banco |
| `GET /api/sususcription` y `GET /api/suclient/customers` | Firma con el token privado | Suscripciones y clientes con cobro recurrente | Ingresos recurrentes, la señal más estable para prestar |
| `GET /api/wallet/list` | Firma con el token privado | Movimientos de la wallet, con los pagos a terceros | Pagos a proveedores hechos por Payku |

**Los cruces que solo salen con Payku:**

- **Payku contra el SII (Fapro):** si cobró por Payku más de lo que declaró como ventas, hay ventas sin declarar. Al revés no es alerta, porque la pyme también vende en efectivo y por otros medios.
- **Payku contra el banco (Fintoc):** lo que la conciliación dice que se depositó tiene que aparecer como abono en la cuenta. Si no aparece, la cuenta que conectó la pyme no es la que recibe sus ventas, y se pregunta antes de seguir.
- **Payku contra el ERP:** cada cobro de Payku tiene que estar como cobro en el ERP.

**Cuidado con los datos de personas.** Cada cobro trae el correo de quien pagó, y a veces su RUT y su cuenta. Al expediente pasan solo agregados (cuántos clientes distintos, cuánto pesan los 10 mayores), nunca un correo ni un RUT. Es la misma regla del caso-12.

**Cómo se conecta en el producto real:**

- La API de Payku es por cuenta: cada pyme tendría que darnos su token, y no hay uno de solo lectura.
  - El token público alcanza para los cobros y la conciliación, pero también sirve para crear cobros.
  - El privado firma los pagos a terceros: **nunca lo pedimos**. Sin él quedan fuera las suscripciones y la wallet.
- Lo mejor es que lo haga Payku, con el consentimiento de la pyme, en el piloto. Payku ya tiene los datos de todos sus comercios y es quien quiere conocerlos: el mentor contó que para eso usan Sumsub, dequienes y Chapi.

**En la demo:**

- El sandbox no deja crear cobros con fecha pasada: todos nacen hoy. Los 6 meses de historial de la Panadería van grabados con la forma exacta de `GET /api/transaction` y de la conciliación, con correos inventados.
- En vivo, un jurado paga un cobro con tarjeta de prueba, y la misma llamada a `GET /api/transaction` lo trae y lo suma al mes en curso. El expediente cambia frente al jurado.

**Para el pitch:** Payku podría cobrar el préstamo con un porcentaje de cada venta futura, como Mercado Pago y Stripe. Tendría que habilitarlo Payku: no está en su API pública.

### Deuda con proveedores: qué da Fapro y qué falta

**Qué da Fapro.** Fapro ve lo que los proveedores le **facturaron** a la pyme, porque eso queda en el SII.

- **`list_docs_purchases`**: cada factura recibida con `folio`, `fecha_documento`, `razon_social_emisor`, `monto_total_factura`, `evento_receptor` y `fecha_de_reclamo`. `evento_receptor` trae "Forma de pago contado", "Reclamado por el receptor", "Recibo otorgado por el receptor" o "No reclamado en plazo".
  - También trae sus notas de crédito y de débito.
  - Además, `estado_cesion`, `rz_cesionario` y `fecha_cesion`: si el proveedor **vendió esa factura a un factoring**, ahora la pyme le debe al factoring.
- **`main_suppliers`**: cuánto le compró a cada proveedor en el período, ya descontadas las notas de crédito. Sirve para medir concentración.
- **`monto_pagar?dias=N`**: lo facturado por proveedores en los últimos N días menos las notas de crédito.
  - Fapro lo llama "proyección de necesidad de capital".
  - Supone que nada se pagó.
  - Deja fuera las facturas que la pyme todavía no acepta ni reclama.

**Qué no da: si la factura se pagó.** El SII no registra pagos, así que Fapro da lo que la pyme **podría** deber, no lo que debe. La deuda real sale de juntar fuentes:

1. **Facturas recibidas** (Fapro): lo que le cobraron.
2. **Menos lo pagado según el ERP**:
   - HiGestio: `compras_facturas`, con `estado`, `abonos` y `fecha_vencimiento`, y la ruta `/api/proveedores/saldos`;
   - SUCY: `FacturaCompra` y `Gasto`, con `estado` y `fecha_pago`.
3. **Menos lo pagado según la cartola**, para las pymes sin ERP.

**Las señales que salen del cruce:**

- **Deuda oculta**: facturas que están en el SII pero no en el ERP, o sea deuda que la pyme no registró.
- **Atraso con proveedores**: facturas con más de 30 días sin pagar. La Ley 21.131 fija 30 días como plazo normal de pago, así que el atraso indica falta de caja.
- **Proveedores que ya cedieron sus facturas** de la pyme a un factoring.
- **Dependencia de un solo proveedor.**

## Funciones directas del producto

### Lado pyme

1. **Consentimiento por fuente**: qué datos, para qué y por cuánto tiempo, con revocación. Sin eso no corre nada. *(demo)*
2. **KYC del representante legal**: cédula, prueba de vida y sanciones o PEP con Sumsub. *(demo: Sumsub en sandbox si alcanza; si no, simulado)*
3. **KYB con árbol de accionistas**:
   - socios con su porcentaje desde Fapro (forma real), con la malla de dequienes y Croma como respaldo;
   - valida a todo el que tenga más de 10% (sanciones y PEP con Sumsub, juicios con Chapi);
   - abre las empresas que son accionistas y repite.

   *(demo, es el "wow")*
4. **Cómo opera**, con cuatro fuentes:
   - Payku: ventas cobradas por mes, ticket promedio, rechazos, anulaciones, clientes recurrentes y lo que Payku depositó;
   - ERP: ventas, margen, días reales de cobro, deuda de clientes, deuda con proveedores y caja;
   - SII vía Fapro: ventas y compras declaradas y F29;
   - banco: Fintoc en modo de prueba, con la cartola de respaldo.

   *(demo: Payku, ERP y Fintoc reales en modo de prueba; SII grabado)*
5. **Cruce del ERP con el SII y con Payku**: ¿lo que dice el sistema de la pyme calza con lo que facturó al SII y con lo que cobró por Payku? ¿Lo que Payku depositó llegó a la cuenta que conectó por Fintoc? Cada diferencia sale como alerta explicada. *(demo: una alerta; es lo que distingue al producto)*
6. **Deuda con proveedores**: lo facturado (Fapro) menos lo pagado (ERP o cartola). Muestra la deuda real, la deuda oculta, el atraso de más de 30 días y las facturas cedidas a factorings. *(demo si sobra tiempo; si no, pitch)*
7. **Alertas de fraude explicadas**:
   - sanción de un accionista;
   - juicios laborales o civiles (Chapi);
   - ventas que no calzan;
   - deuda con Tesorería;
   - facturas ya cedidas o con muchos reclamos;
   - descuadres de caja.

   *(demo: la sanción y una diferencia)*
8. **Puntaje de 0 a 1.000 con 3 razones y qué hacer para subirlo**. Lo ve solo la pyme. *(demo)*
9. **Carpeta exportable**: la pyme la descarga y decide a quién se la manda. Es legal sin registro. *(pitch, o demo si sobra tiempo)*

### Lado financista

10. **Carteras anónimas** por rubro y riesgo, con un mínimo de 10 pymes. Muestran rentabilidad promedio y cuántas pymes hay. *(demo)*
11. **Guardarraíles**:
    - no se puede buscar por RUT;
    - no hay carteras menores al mínimo;
    - nunca se muestra el nombre de un cliente persona natural.

    *(demo)*
12. **Oferta a la cartera y doble consentimiento**: la identidad se revela solo si la pyme acepta. *(demo)*
13. **Facturas financiables de la cartera** (desde Fapro: facturas no cedidas y sin reclamo). *(pitch: le sirve a un factoring)*
14. **Desembolso con PayOut** (propuesta: hoy `docs/idea.md` deja el desembolso fuera de alcance; lo decide el equipo con Martín): después del doble consentimiento, el financista paga a la cuenta de la pyme con PayOut, firmado. La herramienta es de riesgo alto: tope por monto, destinatario de una lista permitida, una sola vez por oferta y registro en el trace. *(demo en sandbox si el equipo lo aprueba; si no, pitch. Responde la pregunta 5 de Payku)*

### Las que suma el flujo de seis pasos

15. **Entrevista por voz** (lado pyme): si la primera calificación deja una duda fiscal o bancaria, un agente de ElevenLabs le hace a la pyme 2 o 3 preguntas sobre esa duda, su rubro y cómo administra el negocio. Pide permiso para grabar, solo pregunta y anota, y lo que responde entra a la segunda calificación. *(demo si está andando a la 01:00; si no, pitch)*
16. **Filtro de calidad** (entre la pyme y la cartera): a la cartera sube solo la pyme verificada y completa (identidad, todas las fuentes y dudas resueltas). La que no pasa ve qué le falta para entrar. *(demo)*

## Roadmap de la hackatón (sábado 21:30 al domingo 13:00)

Respeta los tiempos del repo: congelar el alcance a la 01:00, congelado desde las 08:30 y entrega a las 12:30. Roles del TODO: P1 producto y pitch, P2 núcleo del agente, P3 sistemas reales, P4 interfaz.

**Propuesta para el equipo (por aprobar, sin número: D-013 ya es otra decisión):** sumar el ERP y el SII como fuentes de "cómo opera", sin cambiar el resto del guion.

- **Paso 2 del guion:** agregar "el agente lee también su sistema de gestión y lo que declaró al SII".
- **Caso nuevo:**
  - input: "¿Mis ventas calzan con lo que declaré?";
  - debe contener: una diferencia explicada;
  - sistemas que toca: gestión (real) y SII vía Fapro (grabado).

**Propuesta para el equipo (paso nuevo del guion, por aprobar con Martín):** la entrevista por voz, entre la primera y la segunda calificación.

- **Caso nuevo:**
  - input: la Panadería responde por voz por qué lo cobrado por Payku no calza con su F29;
  - debe contener: la diferencia explicada (sin borrarla) y el puntaje recalculado;
  - sistemas que toca: ElevenLabs (real) y `riesgo`.

| Bloque | Qué | Quién | Listo cuando |
|---|---|---|---|
| **21:30 – 23:30** | Contrato común de fuente: cada fuente (Payku, Croma, ERP, Fapro, Fintoc) devuelve las mismas señales: ventas por mes, anulaciones, días de cobro, concentración, deuda fiscal y socios | P2 + P3 | Las 5 fuentes responden con la misma forma, aunque sea con datos grabados |
| | Conector del ERP: leer HiGestio por su API (ventas, cobros, cuentas corrientes, cajas, proveedores) y sacar las señales | Danilo | La Panadería Los Aromos cargada en la gestión local, con 6 meses de ventas, y sus señales saliendo |
| | Fapro grabado: armar las respuestas de la Panadería con la forma de su colección (socios, ventas mensuales, F29, Tesorería) | P3 | Archivos en `demo/fixtures/fapro/` |
| | Sumsub en sandbox: crear la cuenta (la crea alguien del equipo), probar KYC y la búsqueda de sanciones con sus nombres de prueba, y conectar su MCP de sandbox al agente | P3 | Un KYC y una búsqueda de sanciones del sandbox en el trace |
| | Fintoc en modo de prueba: crear la cuenta (la crea alguien del equipo), conectar una empresa ficticia y leer sus movimientos | P3 | Saldos y movimientos de prueba en el trace; si falla, se usa la cartola grabada |
| | Payku en sandbox: un cobro con PayIn (link, aviso al webhook y estado por `GET /api/transaction/{id}`) y un PayOut firmado a una cuenta de prueba | P3 | Un cobro pagado con tarjeta de prueba y un PayOut en el trace; 6 meses de historial de la Panadería con la forma de `GET /api/transaction` y de la conciliación; todo en `demo/fixtures/payku/` |
| | Chapi y dequienes grabados: Chapi con la forma de su `openapi.yaml` (juicios, PEP y sanciones de cada socio); dequienes con 2 o 3 fichas ficticias con la forma de las suyas | P3 | Archivos en `demo/fixtures/chapi/` y `demo/fixtures/dequienes/` |
| | Pantalla de la pyme con consentimiento, árbol y trace (aunque sea feo) | P4 | Se ve el árbol de accionistas |
| **23:30 – 01:00** | Puntaje v1 con 3 razones; cruce ERP con SII que produce una alerta; carteras con 24 pymes ficticias; el cobro con PayIn que mueve el cómo opera | P2 | Casos 1 a 7 responden |
| | Entrevista por voz: agente de ElevenLabs con 2 o 3 preguntas sobre la duda de la Panadería. Pide permiso para grabar, deja el resumen en el perfil y se recalcula el puntaje | Danilo (agente); Marco (cuánto pesa la respuesta) | Una entrevista de prueba en el trace y el puntaje cambiando. Si no anda a la 01:00, pasa al pitch |
| | Filtro de calidad antes de la cartera: solo verificadas y completas | Marco | La pyme que no pasa ve qué le falta |
| **01:00** | **Se congela el alcance.** Lo que no esté andando pasa al pitch | todos | — |
| **01:00 – 08:30** | Guardarraíles (casos 8, 11 y 12), doble consentimiento (caso 10), `USE_MOCKS=1` con todo grabado, check del demo en verde; turnos de sueño | P2, P3, P4 por turnos | `/check-demo` pasa los 12 casos (13 o 14 con los nuevos) |
| **08:30 – 12:30** | Congelado: solo arreglos que hagan fallar la demo. Video de respaldo antes de las 08:30, ensayos del pitch de 2 minutos | P1 + todos | Video grabado y enlazado en el guion |
| **12:30** | Entregar (cierre a las 13:00) | P1 | — |

## Roadmap después de la hackatón

| Etapa | Qué | Para qué |
|---|---|---|
| **Semanas 1 a 4: piloto con Payku** | Conectar 10 a 20 comercios reales de Payku. Primer ERP real: clientes de HiGestio. Pedir accesos: demo comercial de Fapro, prueba de Sumsub, contacto con dequienes y Chapi. Consulta formal a la CMF sobre las carteras con ofertas | Medir si el puntaje separa bien a buenos de malos pagadores, con datos reales |
| **Meses 1 a 3: base legal** | Constituir la SpA. Contrato de encargo de datos con cada pyme (ella es la responsable, nosotros el encargado). Política de consentimiento y registro de accesos. Responsable del modelo con estudios afines (lo pide la NCG 502 si el algoritmo evalúa) | Poder entregar información a financistas |
| **Meses 3 a 6: inscripción en la CMF** | Inscripción como **asesor crediticio** en el Registro de Prestadores de Servicios Financieros (NCG 502): gobierno corporativo, ciberseguridad, aviso de incidentes en 2 horas y continuidad. Con menos de 500 clientes no se exige capital | Que los financistas puedan ver verificaciones y carteras legalmente. Además, poder pedir ser reportante del Registro de Deuda Consolidada |
| **Meses 6 a 12: carteras** | Alianza con una plataforma de financiamiento colectivo inscrita, o un factoring, para que las ofertas a carteras pasen por ella. Facturas financiables desde Fapro | Que el lado financista genere ingresos sin que tengamos que ser plataforma |
| **Hasta el 15-10-2027** | Adecuarse a la Ley 21.719: registro de actividades de tratamiento, explicación de decisiones automatizadas, derechos de la pyme y de las personas | Evitar multas de hasta 20.000 UTM |
| **Desde el 03-07-2027** | Inscripción voluntaria como **proveedor de servicios basados en información** de Finanzas Abiertas: certificación FAPI 2.0 y pruebas en el ambiente de la CMF. La CMF tiene 6 meses para resolver | Estar listos cuando los bancos abran los datos de empresas (~julio de 2028) y dejar la cartola atrás |
| **2027 en adelante** | Argentina con SUCY como primer ERP y ARCA como fuente fiscal (CNV y BCRA para la parte financiera). Carteras como instrumento para inversionistas (tipo bono hipotecario): requiere asesoría legal aparte | Crecer sin rehacer el núcleo: otro país es otro conector |

## Riesgos y lo que falta decidir

- **ERP y SII en "cómo opera"** (propuesta sin número): la decide el equipo. Si no se aprueba, el ERP queda en el pitch.
- **Pendiente: alianza con Payku y otras pasarelas** (idea de Danilo, 05-12). Payku invita a sus comercios desde su panel. Nosotros asumimos la integración y le juntamos los datos gratis, y lo mismo se ofrece después a Flow, Khipu y otras pasarelas. Resolvería la confianza de la pyme y la falta de un token de solo lectura en Payku. Antes de decidir:
  - el permiso lo da cada comercio, con un botón en el panel de Payku;
  - las verificaciones caras (Sumsub) se hacen solo cuando la pyme pide financiamiento y las pagan los inversionistas; mejor que "gratis", darle a la pasarela una parte de la comisión por cada crédito;
  - si Payku presta, lo hace como un inversionista más, sin ver antes a sus comercios;
  - la alianza no es exclusiva: ser neutrales entre pasarelas es el valor. Las que prestan o son de un banco (Mercado Pago, Getnet) probablemente no quieran compartir;
  - en el pitch se dice "piloto propuesto con Payku" hasta que Payku diga que sí. Falta preguntarle al mentor si compartirían los cobros con permiso, si les sirve la verificación gratis y si les molesta que trabajemos con Flow.
- **Entrevista por voz** (flujo nuevo del 05-12):
  - "Chaconía": Danilo lo nombró junto a ElevenLabs y falta confirmar qué es. Mientras tanto, ElevenLabs, que es sponsor, entrega claves y tiene premio aparte.
  - Lo que la pyme responde no se puede verificar. Si pesa mucho, una pyme podría "explicar" cualquier diferencia: Marco decide cuánto pesa.
  - Si el agente aconseja o promete crédito, cae en lo que Payku descarta y se acerca a la asesoría crediticia.
  - La grabación es un dato personal: sin permiso no se graba.
  - Cambia el guion (Martín) y el contrato del perfil (Marco y Danilo).
- **Clave SII bajo mandato (Fapro)**: el SII trata la clave como personal (no verificado en el texto completo). Antes de usarlo con pymes reales, revisar el contrato y la resolución del mandatario digital.
- **"Plataforma de financiamiento colectivo"**: es una interpretación nuestra; la CMF no se ha pronunciado sobre carteras anónimas con ofertas. Consultar antes de cobrar por eso.
- **Pyme persona natural con giro**: sus finanzas son datos personales. Pedir el consentimiento por escrito y no mezclar con la persona.
- **Licencia de Sumsub**: prohíbe usar sus datos de registro "Global" y "Ownership Insights" en un producto que se venda o para recomendar a terceros. Hay que negociarlo en el contrato, o que la cartera use solo datos de fuentes que lo permitan.
- **dequienes y Chapi no tienen API sin pasar por ventas**: en la hackatón van grabados. Decirlo en la mesa, igual que lo de las pymes ficticias.
- **Payku no tiene token de solo lectura**: para leer la cuenta de una pyme hay que pedirle su token público, que también crea cobros. El privado no se pide nunca. En el producto, mejor que el dato venga de Payku como socio, con el consentimiento de la pyme.
- **Datos de terceros (regla de Payku)**: todo lo que sale en pantalla es ficticio. Falta preguntarle al mentor de Payku si los datos públicos de Croma sobre empresas reales cuentan.
- **Quién tiene la plata en el producto real**: el PayOut sale de la cuenta Payku del financista, no de una nuestra. Si tuviéramos la plata (wallet o escrow propios), pasaríamos a manejar fondos de terceros, con otras reglas (interpretación nuestra; revisar con un abogado).
- **Fapro, Sumsub, dequienes y Chapi cobran**: el puntaje tiene que poder correr con solo una parte de las fuentes. Es lo modular que pidió Payku: se paga la profundidad que se usa.

## Fuentes

- **Ley 21.521 (Ley Fintec):** https://www.bcn.cl/leychile/navegar?idLey=21521
- **NCG 502 de la CMF (12-01-2024):** https://www.cmfchile.cl/normativa/ncg_502_2024.pdf
- **Preguntas frecuentes de la Ley Fintec, CMF (enero de 2025), preguntas 18, 21, 22 y 23:** https://www.cmfchile.cl/portal/principal/623/articles-77283_recurso_3.pdf
- **Finanzas Abiertas:**
  - NCG 514 (03-07-2024): https://www.cmfchile.cl/normativa/ncg_514_2024.pdf
  - NCG 569 (01-06-2026, plazos en la sección V.D): https://www.cmfchile.cl/normativa/ncg_569_2026.pdf
- **Datos personales:**
  - Ley 19.628: https://www.bcn.cl/leychile/navegar?idLey=19628
  - Ley 21.719: https://www.bcn.cl/leychile/navegar?idLey=21719
  - Ley 21.855: https://www.bcn.cl/leychile/navegar?idLey=21855
- **SII:**
  - Carpeta tributaria: https://www.sii.cl/preguntas_frecuentes/sit_tributaria/001_052_5777.htm
  - Mandatario digital: https://www.sii.cl/normativa_legislacion/resoluciones/2024/reso2.pdf
- **Factoring y cesión de facturas:**
  - Ley 19.983: https://www.bcn.cl/leychile/navegar?idLey=19983
  - Circular SII 56 de 2013: https://www.sii.cl/documentos/circulares/2013/circu56.pdf
  - Ley 21.131: https://www.bcn.cl/leychile/navegar?idLey=21131
- **Registro de Deuda Consolidada (Ley 21.680):** https://www.cmfchile.cl/portal/principal/623/w4-propertyvalue-49614.html
- **UAF, quiénes deben reportar:** https://www.uaf.cl/es-cl/sujetos-obligados/sector-privado/quienes-deben-reportar
- **Payku:**
  - desafío "Plata" (PDF entregado en el evento, 3 páginas)
  - documentación para agentes: https://docs.payku.com/ai/payku-docs-es.md
  - sandbox: https://des.payku.cl/api
- **ElevenLabs (agentes de voz):** skill `agentes-de-voz-elevenlabs` y `docs/referencias/elevenlabs-agentes.md` del repo del equipo (revisada el 05-12-2026 contra su documentación)
- **Fapro:**
  - documentación de la API: https://docs.fapro.app/
  - preguntas frecuentes: https://fapro.app/faqs/
  - seguridad: https://fapro.app/seguridad/
- **Fintoc, modo de prueba:**
  - https://docs.fintoc.com/guides/resources/test-mode.md
  - https://docs.fintoc.com/docs/movements/data-aggregation-test-your-integration.md
- **Banco de Chile API Store (sandbox):** https://apistore.bancochile.cl/banco-chile/sandbox/product (revisado el 05-12-2026); anuncio: https://chocale.cl/2025/10/banco-de-chile-solucion-api-store-integraciones-empresas/
- **Bci API Market:** https://www.bci.cl/apimarket (revisado el 05-12-2026; la dirección antigua apimarket.bci.cl no responde)
- **Sumsub:**
  - precios: https://sumsub.com/pricing/
  - verificación de empresas: https://docs.sumsub.com/docs/business-verification
  - sandbox: https://docs.sumsub.com/docs/test-in-sandbox
  - MCP: https://docs.sumsub.com/docs/mcp-server
  - aviso de los chequeos "Global": https://docs.sumsub.com/docs/global-corporate-registry-check-tiers
- **Chapi:**
  - API: https://chapi.cl/docs/api
  - especificación OpenAPI: https://chapi.cl/openapi.yaml
  - términos: https://chapi.cl/terminos
- **dequienes (copias de Internet Archive; el sitio bloquea lecturas automáticas):**
  - qué es: https://web.archive.org/web/20260701183326/https://dequienes.cl/about
  - planes: https://web.archive.org/web/20260701183253/https://dequienes.cl/plans
