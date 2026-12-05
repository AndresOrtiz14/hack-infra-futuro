# HiGestio — backend

SaaS de gestión para pymes chilenas: ventas, caja, inventario, compras y **emisión de DTE ante el
SII**. NestJS 11 + TypeScript strict + Postgres/TypeORM. Multi-tenant y multi-sucursal. Las
pantallas viven en otro repo (`higestio-frontend`).

**Esto lo usan negocios de verdad para emitir documentos ante el Estado.** Un documento mal emitido
ya tomó folio y quedó en el registro del contribuyente. No hay despliegue que lo arregle.

## Comandos

```bash
npm run typecheck      # tsc --noEmit — hoy sale en 0; mantenelo así
npx jest               # 292 suites / ~2.470 tests unitarios
npm run test:e2e       # integración contra Postgres real (docker compose up -d postgres)
npm start              # API en http://localhost:3220
npm run migration:run  # las migraciones NO corren solas en local
```

**El gate antes de dar algo por terminado:** `npm run typecheck` en 0 **y** `npx jest` verde **y**
un test que falla sin el arreglo y pasa con él. Un cambio sin ese test vuelve para atrás.

## Zonas prohibidas

**No toques `src/modules/core/fiscal/`, `src/modules/core/ventas/`, ni nada que hable con el SII.**
Si una tarea te lleva ahí, dilo y detente: casi siempre hay otra forma de resolver lo mismo sin
entrar. Solo el dueño autoriza un cambio ahí (en el front, con la etiqueta `autorizado-por-el-dueno`).

Zonas delicadas, que se trabajan con más cuidado pero sin pedir permiso: pagos con terminal,
autenticación/tenants/planes, tesorería, migraciones, el núcleo compartido y la configuración del
deploy. Hasta el 18-10-2026 eran "conversables" y pedían la etiqueta `zona-sensible-ok`; se sacó
porque se ponía siempre y solo atrasaba.

## Arquitectura

Hexagonal por módulo, con una sola dirección de dependencia: `infrastructure → application → domain`.

```
src/
├── shared/            @shared — Entity · AggregateRoot · ValueObject · Money · Rut · TasaIva
│                      TenantContext / UsuarioContext / SucursalContext (AsyncLocalStorage)
│                      DomainEventBus · outbox transaccional · las 126 migraciones
└── modules/
    ├── core/          ventas · fiscal (PROHIBIDOS) · pagos · recetas
    ├── soporte/       tenancy · identidad · clientes · catalogo · inventario
    │                  despacho · tesoreria · compras
    └── generico/      notificaciones · codigos-barras
```

Reglas que se sostienen hoy y hay que seguir sosteniendo:

- **`domain/` no importa NestJS, TypeORM, express ni nada de framework.** Solo `@shared` y la
  stdlib. Verificable: `grep -rn "from '@nestjs" src/modules/*/*/domain` devuelve vacío.
- **Ningún módulo importa a otro desde `domain/` o `application/`.** El cruce entre bounded
  contexts va por `infrastructure/adapters/` o por eventos. Verificable:
  `grep -rn "@modules/" src/modules/*/*/domain src/modules/*/*/application` devuelve vacío.

## Puertos: `abstract class`, nunca `Symbol`

Un puerto se declara como `abstract class`, que es **el tipo y el token de DI a la vez**. No quedan
`Symbol` ni tokens string en el repo (`grep -rn "= Symbol(" src/` da cero).

```ts
// domain/repositories/gasto.repository.ts
export abstract class GastoRepository {
  abstract guardar(gasto: Gasto): Promise<void>;
}

// el consumidor: sin @Inject, sin token aparte
constructor(private readonly gastos: GastoRepository) {}

// el módulo Nest
{ provide: GastoRepository, useClass: TypeOrmGastoRepository }
```

`interface` sigue sirviendo, pero para **describir la forma de un dato** (lo que entra o sale de un
método), no para declarar un puerto.

## Excepciones: una base por módulo

```
CuentaNoEncontradaException → ErrorDeTesoreria → ErrorDeNegocio → Error
```

Cada módulo es dueño de las suyas en `<modulo>.exceptions.ts`, **en la raíz del módulo** (no dentro
de `domain/` ni de `application/`: el archivo mezcla las dos capas). En `shared` viven solo las que
lanza el propio `@shared` — value objects, cofre, contexto de sucursal, correo.

- El `code` es `SCREAMING_SNAKE` y **es contrato con el front**: no se cambia.
- `ErrorDeNegocioFilter` lo traduce a HTTP por el nombre del código (`*_NO_ENCONTRAD*` → 404,
  `CREDENCIALES_INVALIDAS` → 401, el resto → 409), con una tabla explícita para los pocos 5xx.
- No se usa `Result`/`Either`.

**Deuda conocida, para no prometer lo que el código no cumple:** ~50 excepciones siguen declaradas
inline dentro de entidades y use-cases. Heredan de la base correcta pero no viven en el archivo del
módulo. Está registrado como issue; no agregues más.

## Otras convenciones

- **Dominio en español.** Clases, métodos, variables y mensajes de excepción.
- **Fábricas**: `crear()` valida y registra eventos; `desdePersistencia()` rehidrata sin validar.
- **Plata siempre `Money`** (CLP entero).
- **Reloj por parámetro**: `metodo(..., ahora: Date)`. Nunca `new Date()` dentro de una regla — la
  hace imposible de testear en el tiempo, y ya nos costó un CI en rojo un mes (issue del CAF).
- **Eventos**: el agregado hace `record()`; la aplicación hace `publish()` **después** de persistir.
  Si el agregado se guarda con TypeORM, el repo además llama `encolarEnOutbox` en la misma
  transacción.
- **Un caso de uso por archivo**, `*.use-case.ts`.
- **Tests colocados** junto al código que ejercitan.
- Persistencia TypeORM **plana**: `<agregado>.orm-entity.ts`, `typeorm-<agregado>.repository.ts`.
  Una sola forma en todo el repositorio: no quedan carpetas anidadas por tipo ni
  nombres con `.typeorm-`.

## Multi-tenancy y sucursal

`AuthContextMiddleware` abre tres scopes de `AsyncLocalStorage` por request: tenant, usuario y
sucursal.

- **Con JWT válido, el tenant sale del token.** El header `X-Tenant` no puede pisarlo. Eso es lo que
  cierra el cross-tenant; no lo aflojes.
- **La cabecera `Authorization` se lee en un solo lugar:** `tokenDeLaSesion`. La usan el middleware
  (que decide el negocio) y `JwtStrategy` (que decide si la sesión vale). Cuando cada una la leía a
  su manera, `bearer` en minúscula dejaba la sesión de un negocio operando sobre otro (12-11-2026).
  Además `JwtStrategy` responde 401 si el negocio de la sesión no es el de la petición. No saques
  ninguna de las dos cosas.
- **Si el usuario tiene sucursal asignada, esa manda** y `X-Sucursal` se ignora. Un vendedor no
  puede mirar la caja del otro local cambiando un header.
- El aislamiento es **de aplicación**, no de base: los repos filtran por
  `TenantContext.currentTenantId()`. No hay RLS. Todo repo nuevo filtra por tenant, sin excepción.
- Si escribís desde un cron o un script, envolvé en `TenantContext.run(tenant, …)` o la fila sale
  sin `tenant_id`.

## Autorización

1. `JwtGuard` — global. Exige token salvo `@Public()`.
2. `ModuloGuard` — global pero **opt-in**: solo actúa si el controller declara
   `@RequiereModulo('caja')`. Sin el decorador la ruta queda abierta a cualquier usuario
   autenticado del tenant. **Todo controller nuevo declara su módulo.**
3. `AdminGuard` — por controller, con `@UseGuards`. Para lo que solo el dueño puede hacer.

## Fiscal (SII)

`FISCAL_MODO` elige el adapter detrás de `EmisorDtePort`:

- `simpleapi` → proveedor externo · `propio` → emisión directa contra el SII
- `simulado` → nada sale a la red; es lo que usan los tests y el desarrollo.
- **cualquier otro valor, incluido un typo, no arranca.** `modoFiscal()` (en `main-config.ts`) lo
  valida antes de levantar Nest. En producción tampoco arranca sin la variable, y `simulado` en
  producción hay que declararlo dos veces (`FISCAL_SIMULADO_EN_PRODUCCION=true`): vender sin emitir
  es una decisión con consecuencias legales, no algo que quede puesto de una demo.

Antes esa validación no existía y cualquier valor no reconocido caía al simulador en silencio: el
sistema respondía 200, la venta quedaba emitida y no llegaba nada al SII.

**Lo que sí queda del fallback silencioso:** `fiscal.module.ts` sigue leyendo `process.env.FISCAL_MODO`
crudo y todo lo que no sea `simpleapi` ni `propio` cae al simulador. Eso solo se puede dar si la app
se arma SIN pasar por `main.ts` (las suites e2e la construyen por su cuenta). Si estás depurando
"emití y no aparece", mirá esto primero.

En desarrollo va `FISCAL_MODO=simulado` y **no se toca**.

El circuito es asíncrono en tres pasos: `EmitirDteParaVentaUseCase` (reserva folio + timbra) →
`EnviarSobresPendientesUseCase` (cron, arma sobres) → `ConsultarVeredictosPendientesUseCase` (cron,
resuelve). Un DTE rechazado quema el folio: no se recicla.

## El camino ante el SII

**LA REGLA QUE ORDENA TODO: el SII no certifica software, autoriza contribuyentes.** No existe
"certificar HiGestio". La autorización para emitir se le da a cada empresa, con su RUT, su
certificado digital y sus folios. Nuestra certificación autoriza a GESTIO SPA y a nadie más.

De ahí salen las formas de incorporar un cliente, y **no son las mismas para la factura que para la
boleta**. El procedimiento paso a paso está en `docs/CERTIFICAR-UN-CLIENTE.md`:

- **Factura, notas y guía: el que ya está autorizado para esos documentos NO hace ningún trámite.**
  Cambiar de software no obliga a recertificar, y en Chile casi todo comercio establecido ya está
  autorizado. Carga su certificado, carga sus folios, emite. Se comprueba en un minuto en la consulta
  pública del SII, que lista los documentos autorizados de cada RUT.
- **Boleta: set de pruebas siempre, mientras HiGestio no sea Proveedor Autorizado**, aunque el
  cliente ya emita boletas con otro sistema. El set lo emitimos nosotros; los pasos que entran con su
  clave tributaria los hace él. Si figura en el sistema gratuito del SII (código 890), además se
  desafilia al final: mientras siga ahí, el SII no le entrega folios de boleta a ningún software.
- **La empresa recién constituida pasa por postulación y set de pruebas**, con su propio RUT.
  Nosotros ya recorrimos ese camino entero y sabemos cuánto tarda.

**Proveedor Autorizado de Boleta Electrónica** (postulación a `SII_BE_Certificacion@sii.cl`) exige
**10 contribuyentes habilitados y 6 meses de experiencia**. Con eso la certificación de los clientes
de boleta pasa a ser automática. Es el premio por tener diez clientes, no el permiso para tenerlos:
mientras tanto el set se hace con cada cliente de boleta, y cada uno cuenta para los diez.

### Dónde está GESTIO SPA (al 11-09-2026)

- **Boleta: habilitada en producción** desde el 01-09-2026. Certificación aprobada con software
  propio (`SOK`), declaración de cumplimiento firmada.
- **Factura: bloqueada por la Verificación de Actividades.** Al pedir folios de tipo 33 el SII
  responde que el contribuyente "no registra Verificación de Actividades". La boleta no la pide; la
  factura sí.

### Lo que falta, en orden

1. **Folios de producción** en `palena` (no `maullin`), cuando haya un cliente listo. Se los pide
   nuestro propio código con el certificado del contribuyente (`folios-sii.ts`), porque **el SII no
   tiene API de folios**: lo único que existe es su pantalla de timbraje, y eso es lo que raspan
   todos los proveedores que la venden. Pedirlos NO se deshace: el rango queda asignado aunque
   después falle la descarga.
2. **Prender el canal propio: `FISCAL_MODO=propio` Y `SII_AMBIENTE=1`, las dos juntas.**
   `SII_AMBIENTE` no existe hoy en producción y **cualquier valor distinto de `1` es certificación**:
   prender solo la primera emite contra maullin, responde 200 y produce documentos sin valor
   tributario. Es el error más caro que queda disponible.
3. **`FISCAL_MODO` es global del despliegue, no por negocio.** Mientras siga así no se puede migrar
   un cliente a la vez.
4. **El camino de factura nunca le habló al SII.** El adapter enruta `EnvioDTE` por el canal viejo,
   pero jamás se ejercitó. Esperar su propia ronda de rechazos: boleta costó siete.
5. **Los libros electrónicos existen, pero solo para la certificación.** `libro-xml.builder.ts` arma
   el de compras y ventas, `libro-guias-xml.builder.ts` el de guías, y `scripts/libros-de-pruebas.ts`
   emite los tres del set. **En la operación diaria no hay libro y no hace falta**: el Registro de
   Compras y Ventas lo reemplazó, y el SII lo arma solo con los documentos que ya recibió.
6. **Del intercambio faltan el correo y la firma ajena.** Los tres documentos que hay que contestar
   ya se arman y validan (`respuesta-dte-xml.builder.ts`, `recibo-xml.builder.ts`), pero el sistema
   **no lee ni manda correo**, así que hoy se hace a mano con lo que sale del script. Y **no se
   verifica la firma del envío recibido**: verificar un XML ajeno necesita una canonicalización
   completa, y la de este repo está acotada a lo que generamos nosotros. El dictamen recibe la
   firma como dato y no la da por buena en silencio.
7. **El CAF se guarda cifrado** desde la migración `ElCafSeGuardaCifrado` (`cafs.archivo_xml` lleva
   `cofre:v1:` + base64, con la misma llave maestra que el certificado), porque adentro va la llave
   RSA que timbra los folios. El mapper lee también las filas viejas en claro. Perder
   `FISCAL_LLAVE_MAESTRA` es perder los CAF además de los certificados.

### Trampas que ya costaron caro

- **`STATUS 0` no quiere decir que esté bien.** Solo dice que el archivo llegó entero. La revisión de
  fondo llega después, por correo, a la casilla de contacto SII.
- **Boleta y factura no llevan los mismos campos.** La boleta no lleva `TasaIVA`, ni `Acteco`, ni
  `FchRef`; su `CodRef` es alfanumérico y declara `IndMntNeto` cuando las líneas van netas. Cada
  diferencia se paga con un rechazo cuyo mensaje no dice qué campo fue.
- **El revisor del set de boleta lee el canal VIEJO (`DTEUpload`), no el REST.** Las boletas de
  producción sí van por el REST. Mandar el sobre del set por pangal da "El Documento no esta en el
  envio" sin explicar nada.
- **Ser representante legal no alcanza para firmar.** Hay que enrolarse en "Mantención de Usuarios"
  con los permisos de firmar y enviar.
- **Un folio es de una sola vez.** Reusarlo da error 101, y un documento rechazado igual lo quema.

**Para certificar a un CLIENTE** (no a nosotros), el procedimiento en orden está en
`docs/CERTIFICAR-UN-CLIENTE.md`: qué necesita certificación y qué no, y por qué el cliente no se
desvincula de su sistema actual hasta el último paso.

La bitácora técnica completa vive en el mono, en `docs/PLAN-SET-DE-PRUEBAS.md`. Las cosas que
cambian (fechas, estados de trámites) NO van acá: acá van las reglas.

## Antes de confiar en algo

- **Un check verde no dice que el e2e pasó.** El job de e2e es el único con
  `continue-on-error: true` (ver `ci.yml`): corre, y si falla no rompe el build. Ahí viven los tests
  de concurrencia (correlativo en paralelo, folio en paralelo, idempotencia bajo carrera), o sea que
  los invariantes más caros del sistema se verifican en el único lugar donde el rojo no bloquea.
  Verificá contra el código, no contra el último check verde.
- **La suite e2e venía contaminándose entre suites** (un mismo test pasaba o fallaba según con qué
  corriera). `jest-e2e.config.js` dice que eso se cerró dando una base por worker; no está
  reverificado. Si necesitás confiar en una, corrila sola
  (`npx jest --config test/jest-e2e.config.js test/<suite>.e2e-spec.ts`).
- **Hay ESLint y Prettier**, y el lint corre en CI con el tope de avisos clavado en el número de hoy
  (`eslint.config.js`): solo puede bajar. No hay regla de formato que te obligue nada al escribir, así
  que seguí copiando el estilo del archivo que estás tocando.
- El backlog conocido está en los issues del repositorio, priorizado. Antes de arreglar algo de
  paso, fijate si ya tiene issue.

## Commits y PRs

Mensajes en español, en minúscula, diciendo **qué efecto tiene el cambio**, no qué archivos tocaste:

```
fix(ventas): que el doble toque no duplique el producto
feat(caja): billetaje para que el arqueo lo calcule el servidor
```

Tipos: `feat` `fix` `docs` `test` `refactor` `chore` `ci` `perf`. El ámbito es el módulo.

Un PR arregla **una** cosa. Si encontrás algo roto que no es lo tuyo, no lo arregles de paso: abrí
un issue.

Las PRs deben ser pequenas y autoexplicativas, deben tambien tener un lenguaje sencillo. trata de no anadir complejidad innecesaria en la pr, hazla facil de leer.

Restricciones de formato: Rellena la información utilizando estrictamente la plantilla de Markdown provista arriba. No utilices emojis, sé directo, usa la voz activa y asegúrate de que un revisor humano pueda entender el impacto técnico en menos de 60 segundos.

Cambio que toca front y back = dos PRs, backend primero, y la API compatible hacia atrás (agregar
campo sí; renombrar o sacar, no — eso va en dos pasos).

## Documentación

`docs/arquitectura.md` es la referencia técnica transversal; el contrato de cada módulo vive en su
`spec.md` al lado del código. Si cambiás una regla de negocio, el `spec.md` se actualiza en el mismo
cambio.
