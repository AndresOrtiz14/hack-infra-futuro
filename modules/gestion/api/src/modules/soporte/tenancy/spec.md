# Módulo tenancy

> **Clasificación estratégica:** soporte — le sirve al núcleo, pero no emite
> nada ante el SII. Se puede cambiar sin tocar lo que responde ante el Estado.

## Propósito

Modelar los tenants del SaaS Gestio: cada pyme cliente con su subdominio, plan, rubro y ciclo de vida (trial → activo / solo lectura / suspendido). También gobierna la configuración específica del tenant (colores, terminología, flags de módulos como `usaRemitos`) y el alta de negocios nuevos, que es pública y no pide invitación (RN-17).

Es la base de datos estructural del multi-tenancy. Sin embargo, en esta fase, la seguridad y el aislamiento (como Row-Level Security en Postgres o Auth real con JWT) están diferidos. El foco de este módulo es representar lógicamente al Tenant.

## Lenguaje ubicuo

| Término | Definición |
|---|---|
| Tenant | Empresa-cliente (pyme) que usa Gestio. |
| Subdominio | Identificador en la URL (`empresa.higestio.com`). Único. |
| Dominio | Hostname que enruta al tenant. Desde el 16-09-2026 es solo el principal, `subdominio.higestio.com`: no se agregan dominios propios. |
| Rubro | Tipo de negocio (botillería, bodega, verdulería). Carga un preset por defecto. |
| Plan | Nivel comercial contratado (inicio, pyme, pro). Se venden Inicio y Pyme; Pro ya no se ofrece desde el 15-09-2026. |
| Trial | Periodo de prueba con el que nace todo tenant (30 días, un mes desde el 02-11-2026; antes 14). |

## Agregados y entidades

```
Tenant (AggregateRoot)                   ConfiguracionTenant (AggregateRoot, 1:1 con Tenant)
├─ nombre: string                        ├─ tenantId: UniqueEntityId
├─ subdominio: Subdominio                ├─ rubro: Rubro
├─ rut: Rut | null                       ├─ terminologia: { terminoProducto, ... }
├─ rubro: Rubro                          ├─ colores: { primario, secundario }
├─ plan: Plan                            ├─ modulos: { usaRemitos, emiteConSii, preciosPorCliente }
├─ estado: EstadoTenant                  ├─ logo: string | null
├─ trialHasta: Date | null               └─ moneda: string ('CLP')
├─ pagadoHasta: Date | null
├─ ultimoUmbralAvisado: 7|3|1|0 | null
├─ estadoAntesDeSuspender: EstadoTenant | null
├─ dominios: Dominio[]
└─ terminos: { version, aceptadosEl } | null

PagoDelPlan (AggregateRoot, inmutable)
├─ tenantId, proveedor ('flow'|'simulada'|'transferencia'|'efectivo'|'otro')
├─ referenciaExterna (única por proveedor), plan, monto: Money
├─ periodoDesde, periodoHasta, pagadoEl
└─ estado ('aprobado'), registradoPor (usuario de plataforma | null), nota

CodigoInvitacion (AggregateRoot, de UN negocio: tenant_id)
├─ codigo: string (MAYÚSCULAS, único por negocio)
├─ usosMaximos: number
├─ usos: number
├─ venceEl: Date | null
└─ activo: boolean
```

- **EstadoTenant**: `trial \| activo \| suspendido \| solo_lectura`.

## Invariantes y reglas de negocio

- **RN-02** — **Subdominio**: 3-40 caracteres, solo minúsculas, dígitos y guiones.
- **RN-03** — **Subdominios Reservados**: Nombres técnicos (admin, api, www) prohibidos.
- **RN-05** — **Nacimiento en Trial**: Todo tenant nace en `trial` por 30 días (un mes; eran 14 hasta el 02-11-2026). Lanza el evento `tenant.creado`.
- **RN-10** — **Vencimiento (O2)**: el barrido diario pasa a `solo_lectura` al negocio en `trial` con `trialHasta + gracia` vencido (evento `tenant.trial-vencido`) y al `activo` con `pagadoHasta + gracia de lo pagado` vencido. La gracia de la prueba es `PLAN_DIAS_DE_GRACIA` (3, más `PLAN_DIAS_EXTRA_CON_REINTENTO` si la pasarela reintenta); la de lo pagado es `PLAN_DIAS_DE_GRACIA_PAGADO` (30, desde el 02-11-2026: con 3, un negocio que pagaba quedaba sin boleta antes de que Flow terminara de reintentar). No borra datos. La decisión se toma con la fila del negocio tomada.
- **RN-28** — **La pausa de lo pagado** (02-11-2026): un `activo` con `pagadoHasta + PLAN_DIAS_HASTA_LA_PAUSA` (15) vencido sigue `activo` y vende, emite y cobra hasta el día 30, pero toda escritura que no lleve `@PermitidoParaVender()` responde 402 `NEGOCIO_EN_PAUSA`. No es un estado guardado: sale de `pagadoHasta`, así que al pagar se levanta sola. La prueba no se pausa. "Mi plan" lo dice con `pausaDesde`, `soloVender` y el aviso `en_pausa`.
- **RN-22** — **Un activo sin `pagadoHasta` no vence nunca** (D6): es don Claudio y toda activación antigua, aunque tenga una fecha de prueba vieja. No recibe avisos de vencimiento.
- **RN-23** — **Modo consulta**: toda escritura HTTP (POST, PUT, PATCH, DELETE) de un negocio en `solo_lectura` responde 402 `NEGOCIO_SIN_PLAN_VIGENTE`, y de uno `suspendido`, 402 `NEGOCIO_SUSPENDIDO` (`PlanVigenteGuard`). Pasan las lecturas, las rutas `@Public()`, las que no tienen negocio en la sesión y las marcadas `@PermitidoSinPlan()` (todo `/auth`, la clave propia, notificaciones leídas, cerrar el turno de caja, la consola de la plataforma y lo que pague el plan). `PLAN_EXIGIR_VIGENCIA=false` lo apaga. El estado se recuerda 30 s. Es solo HTTP: el buzón y los crons fiscales siguen.
- **RN-24** — **Pagar**: un pago aprobado se registra una sola vez por (proveedor, referencia) y en la misma transacción corre `pagadoHasta` (nunca hacia atrás), deja el negocio `activo` en el plan pagado (también desde `solo_lectura`) y reinicia los avisos. Un suspendido sigue suspendido.
- **RN-25** — **Avisos de vencimiento**: a los 7, 3 y 1 días y el día que vence la prueba (o lo pagado sin suscripción activa), una notificación `trial_por_vencer` a cada admin y un correo al dueño. Cada umbral sale una vez. Al que pagó y no renueva, dos más (29-11-2026): el día que pasa a solo vender (`PLAN_DIAS_HASTA_LA_PAUSA`, el 15) y el día que pasa a modo consulta (`PLAN_DIAS_DE_GRACIA_PAGADO`, el 30; solo la primera semana en consulta).
- **RN-27** — **Planes en venta: Inicio y Pyme** (`PLANES_EN_VENTA`, desde el 15-09-2026). Pro sigue existiendo para el negocio que ya estaba ahí (el `Plan`, sus topes y su catálogo de módulos lo aceptan, y ese negocio opera igual), pero nadie lo elige: registrarse, probar otro plan, activarlo, pagarlo o cambiarlo desde la consola con `pro` responde 400 "Ese plan ya no se ofrece: elige Inicio o Pyme" (`PLAN_NO_SE_OFRECE` desde el caso de uso, `DATOS_INVALIDOS` desde el DTO). Solo los planes en venta tienen precio, y a Pyme ya no le sigue ningún plan.
- **RN-26** — **Plataforma**: solo los usuarios de `PLATAFORMA_USUARIOS` que además son el dueño de su negocio (`es_dueno`, desde el 29-11-2026) activan planes, registran pagos a mano, extienden pruebas y suspenden o reactivan negocios. Reactivar vuelve al estado de antes de suspender. A quien ya pagó no se le extiende la prueba: se le registra un pago.
- **RN-29** — **El CRM de HiGestio lee los negocios con su propia llave.** `GET /crm/negocios` es de solo lectura, sin sesión y con `CRM_LLAVE`: entrega nombre, rubro, estado, fechas, cuántos productos y ventas, la última venta y el correo del dueño. Nada de pagos ni tarjetas, y la llave no abre la consola. Sin `CRM_LLAVE` (32 caracteres o más) responde 503.
- **RN-13** — **Presets**: Al cambiar el rubro se aplica un preset de terminología y colores.
- **RN-17** — **El alta no pide invitación.** `POST /tenants` es público: el negocio se registra solo desde la pantalla `/registro`, con correo o con Google. Los códigos de invitación (`CodigoInvitacion`, rutas `/invitaciones`) existen, pero el alta no los consume y ninguna pantalla los usa. Son de cada negocio: se crean, canjean y desactivan solo dentro del negocio de la sesión, y el mismo texto puede existir en dos negocios (`CODIGO_INVITACION_DUPLICADO`, 409, solo si se repite en el mismo).
- **RN-18** — **Registrarse con Google SÍ crea la cuenta, y no contradice a identidad RN-20.** Aquella regla protege que nadie entre a un negocio **ajeno**; acá el negocio no existe todavía y lo está creando su dueño, así que no hay tercero a quien perjudicar. Lo que sigue prohibido es que Google cree una cuenta **dentro** de una empresa que ya existe.
- **RN-19** — **Con Google, el correo del negocio sale del token y no del que se tipeó**, y nace confirmado (se le ahorra el correo de verificación). Lo tipeado no prueba nada, y ese correo es la llave para recuperar el acceso y lo que después permite entrar con Google sin escribir la empresa.
- **RN-20** — **El token se verifica ANTES de crear nada.** Un token vencido, de otra aplicación o con el correo sin confirmar corta el alta con `CUENTA_DE_GOOGLE_INVALIDA`. Verificarlo después dejaría una empresa a medias: subdominio tomado y sin nadie que pueda entrar.
- **RN-21** — **La contraseña se sigue pidiendo aunque se registre con Google.** El local abre a las 7 de la mañana en una tablet sin sesión de Google, y a veces el que abre no es el dueño. Un negocio cuya única llave es el Gmail personal del dueño no abre si el dueño no está.
- **RN-17b** — **El alta pide el captcha si está encendido** (desde el 29-11-2026). Con `TURNSTILE_SECRET_KEY` puesta, `POST /tenants` exige `captcha` (la respuesta de la casilla de Cloudflare Turnstile) y se la pregunta a Cloudflare con la IP de quien se registra, antes de mirar nada más; sin ella, o con una que no vale, o si Cloudflare no contesta en 5 segundos, responde `VERIFICACION_HUMANA_FALLIDA` (409) y no crea nada. Sin la variable no se pide nada. Sigue el tope de 3 altas por minuto por IP.
- **RN-22** — **El alta deja constancia de los términos que se aceptaron.** `POST /tenants` recibe `aceptaTerminos` y `versionTerminos`, y el negocio guarda la versión y la fecha. En producción, sin `aceptaTerminos: true` responde `TERMINOS_NO_ACEPTADOS` (400) antes de crear nada, igual que la clave del admin; fuera de producción se permite sin ellos para que la demo y las suites sigan andando. Aceptarlos sin decir la versión se rechaza en todas partes: "aceptó algo, no sabemos qué" no es constancia. Los negocios de antes quedan con `terminos` en `null`, que es la verdad.
- **RN-23** — **Cada negocio nuevo nos avisa** (`AvisoDeNegocioNuevoPort`): nombre, subdominio, rubro, plan, correo del dueño y si entró con Google, a `PLATAFORMA_CORREO_AVISOS`. Sale al final, con el negocio ya creado, y el puerto no lanza: que el aviso no salga es problema nuestro y no puede verse como un alta fallida.
- **RN-24** — **Al registrarse se elige Inicio o Pyme.** Pro dejó de ofrecerse el 15-09-2026: `POST /tenants` con `plan: 'pro'` responde 400 "El plan Pro ya no se ofrece. Elige Inicio o Pyme." Sin plan, nace en Inicio como siempre. Se cierra solo la puerta de entrada: `Plan`, los límites y el catálogo siguen conociendo Pro, porque hay negocios que ya están en ese plan.

## Eventos de dominio

| Evento | Payload | Consumidores |
|---|---|---|
| `tenant.creado` | `aggregateId`, `nombre`, `subdominio` | Identidad (crear admin mock), Notificaciones |
| `tenant.trial-vencido` | `aggregateId` | Notificaciones, UI (modo lectura) |
| `tenant.plan-por-vencer` | `aggregateId`, `umbral`, `referenciaId`, `titulo`, `mensaje`, `destinatarios` | Notificaciones (una por administrador) |
| `tenant.rubro-cambiado`| `aggregateId`, `rubroNuevo` | Configuración (aplica preset) |
| `codigo.canjeado` | `codigo`, `usosRestantes` | Métricas |

## Casos de uso

- **Registrar tenant**: Crea Tenant, Configuración y casa matriz, guarda y publica `tenant.creado`. No canjea ningún código (RN-17).
- **Activar plan**: Quita el trial, cambia estado a `activo`. Solo plataforma.
- **Vencer trials**: Cronjob diario que vence la prueba y lo pagado después de la gracia, y después avisa lo que está por vencer.
- **Registrar pago del plan** (`RegistrarPagoDelPlanUseCase`): la única puerta para dejar un negocio pagado; la usan la consola y la pasarela.
- **Mi plan** (`GET /tenants/mi-plan`): vigencia, aviso, precios y pasarela, para todo usuario del negocio.
- **Consola de la plataforma** (`/plataforma/*`): listar negocios cruzando negocios, pagos a mano, extender prueba, suspender y reactivar, cambiar plan. La gracia y el aviso de cada negocio salen de la misma cuenta que "Mi plan" (`vigenciaDelNegocio`), con los días de reintento de la tarjeta (29-11-2026). Los adicionales se encienden a mano, sin cobrar (`PATCH /plataforma/negocios/:id/adicionales`, para quien no tiene suscripción con tarjeta), quedan en la bitácora del negocio y la lista trae los que tiene hoy (29-11-2026).
- **Personalizar**: Cambiar configuración (colores, términos, módulos). **La emisión no se enciende sin con qué emitir:** pasar `fiscal` de apagado a encendido (por `PUT` o `PATCH /configuracion/modulos`) le pregunta a fiscal por `PreparacionFiscalPort`; si falta el emisor, el certificado vigente o los folios responde 422 `FISCAL_NO_ESTA_LISTO` con `faltantes` y no guarda nada. Guardar la lista con `fiscal` ya encendido no se valida de nuevo: el negocio que ya emite no queda preso de la regla. **Traspasos no se apaga con mercadería en camino (01-12-2026):** pasar `traspasos` de encendido a apagado (por `PUT /configuracion/modulos`; el `PATCH` de los flags pregunta lo mismo, aunque hoy ningún flag lo apaga) le pregunta a inventario por `TraspasosDelLocalPort.enCaminoDelNegocio`, la misma consulta del cierre del local; si hay traspasos `enviado` responde 409 `TRASPASOS_EN_CAMINO_AL_APAGAR` con los números y no guarda nada. Con el módulo apagado las pantallas esconden lo que va en camino y nadie lo recibiría. Cambiar el rubro (`PATCH /tenants/:id/rubro`) pasa por el mismo control, porque ningún rubro trae Traspasos y reaplicar el preset (aunque sea el mismo) lo apaga: con algo en camino responde el mismo 409 y no guarda ni el rubro ni la configuración (hallazgo 4.2, 01-12-2026).

## Decisiones consolidadas

- **Auth Diferida:** La identidad y roles del usuario se inyectarán simulados en la capa web/infraestructura; el dominio no depende de esto.
- **Base de Datos Única:** Los datos de todos los tenants coexisten en el mismo esquema Postgres, separados lógicamente por la columna `tenant_id`. La capa TypeORM aplicará filtros globales (`@Entity()` interceptors) pero se descarta RLS a nivel BD por simplicidad en esta fase E2E.
