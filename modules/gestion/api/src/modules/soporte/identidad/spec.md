# Módulo identidad

> **Clasificación estratégica:** soporte — le sirve al núcleo, pero no emite
> nada ante el SII. Se puede cambiar sin tocar lo que responde ante el Estado.

## Propósito

Gestionar los usuarios de cada tenant, sus permisos de acceso y la bitácora de auditoría (quién hizo qué, cuándo y sobre qué objeto). Es la fuente de verdad lógica para los usuarios, roles (`esAdmin`) y módulos permitidos.

**Nota sobre Autenticación:** el dominio nunca ve contraseñas en claro ni firma tokens; eso vive en infraestructura (bcrypt, JWT, cookies). Lo que sí decide este módulo es **quién puede entrar y quién no**, por cualquiera de las tres puertas: usuario y clave, enlace por correo (recuperar la clave) y cuenta de Google. Ver "Las puertas de entrada" más abajo.

## Lenguaje ubicuo

| Término | Definición |
|---|---|
| Usuario | Cuenta de una persona dentro del tenant. |
| Admin | Usuario con acceso total (`esAdmin`). |
| Módulos permitidos | Array de módulos a los que un usuario común tiene acceso. |
| Activar / desactivar | Habilitar o suspender la cuenta. **No se eliminan usuarios físicamente** para preservar la auditoría (Soft Delete). |
| Registro de auditoría | Fila inmutable en la bitácora. Es un sumidero de acciones (append-only). |
| Hash de contraseña | Valor opaco que representa la clave. El dominio nunca ve contraseñas en claro. |
| Token de correo | Enlace de un solo uso que viaja por mail. Sirve para verificar el correo o para poner una clave nueva. En la base vive su hash, no el token. |
| Correo verificado | El sistema comprobó que esa casilla es de esa persona: porque abrió el enlace que le mandamos, o porque se registró con Google. Cambiarle el correo lo deja sin verificar. |
| Cambio de credenciales | El momento en que se le cambió la clave por última vez. Toda sesión firmada antes deja de servir. |

## Agregados y entidades

```
Usuario (AggregateRoot)
├─ username: NombreUsuario
├─ email: Email | null
├─ nombre: string
├─ passwordHash: PasswordHash
├─ esAdmin: boolean
├─ activo: boolean
├─ emailVerificadoEl: Date | null
├─ credencialesCambiadasEl: Date | null   (último cambio de clave; corta las sesiones de antes)
└─ modulosPermitidos: ModuloSistema[]

TokenDeCorreo (AggregateRoot)
├─ usuarioId: string
├─ uso: 'verificar_correo' | 'recuperar_clave'
├─ tokenHash: string                  (SHA-256 del token; el token en claro solo va al mail)
├─ expiraEl: Date                     (2 h para recuperar, 48 h para verificar)
└─ usadoEl: Date | null

RegistroAuditoria (AggregateRoot, INMUTABLE append-only)
├─ usuarioId: UniqueEntityId | null
├─ usuarioNombre: string | null       (el nombre copiado AL ESCRIBIR, o "SII" para lo que no hizo una persona)
├─ accion: AccionAuditoria            (categoría gruesa, catálogo cerrado)
├─ que: string | null                 (clave fina: 'venta.anulada', 'caja.retiro'; por ella filtra la Bitácora)
├─ entidad: string                    (siempre en minúsculas: 'venta', 'nota-credito', 'cierre-caja')
├─ objetoId: string | null
├─ sucursalId: string | null          (el local donde pasó; vacío si no fue en ninguno)
├─ detalle: string
├─ datos: jsonb | null                (antes y después, o los números que importan)
├─ origen: 'evento' | 'accion' | null (suscriptor de eventos o `@Auditar` en el endpoint; cada acción usa uno solo)
├─ claveUnica: string | null          (índice único por negocio: el mismo hecho no se anota dos veces)
└─ occurredOn: Date
```

## Value objects

| VO | Reglas |
|---|---|
| `NombreUsuario` | 3–30 caracteres, `[a-z0-9._-]`. Normaliza a minúsculas. |
| `PasswordHash` | Opaco. Su `toString()` retorna `[password-hash]` para logs. |
| `ModuloSistema` | Catálogo cerrado: `ventas`, `remitos`, `notas_credito`, `notas_debito`, `cuenta_corriente`, `tesoreria`, `gastos`, `clientes`, `inventario`, `reportes`, `libro_iva`, `fiscal`, `config`, `auditoria`. |
| `AccionAuditoria` | `crear`, `editar`, `eliminar`, `anular`, `estado`, `cobro`, `ver`, `exportar`, `login`, `logout`, `fiscal`, `otro`. |

## Invariantes y reglas de negocio

- **RN-02** — Username único dentro del tenant. Lo revisan el alta y la corrección antes de guardar (`USERNAME_DUPLICADO`, 409), y desde el 29-11-2026 también la base, con el índice único `UQ_identidad_usuarios_tenant_username` (negocio + nombre): dos altas a la vez del mismo nombre dejan una sola persona, y la otra recibe el mismo 409.
- **RN-05** — No se puede desactivar al último admin activo del tenant. Evita que el sistema quede huérfano.
- **RN-07** — Transiciones de estado estrictas: `desactivar` un activo, `activar` un inactivo.
- **RN-09** — Un Admin tiene acceso a todos los módulos implícitamente.
  Salvo a lo que el negocio apagó: `ModuloGuard` mira en cada pedido que el módulo esté en el plan y encendido, también para el admin. Y `@ModuloDelNegocio(...)` (29-11-2026) exige que el negocio use ese módulo aunque la persona entre con otro permiso de la ruta: Traspasos (que abre también con Stock; solo lo que empieza un traspaso: crear, enviar y enviar-y-recibir, para que recibir, anular y las listas terminen lo que ya va en camino), las guías (`/fiscal/guias`, con Guías o Traspasos) y el casco en la venta (`@ModuloDelNegocioSi('envases_retornables', traeCascos)` en `POST /ventas` y `POST /ventas/:id/lineas`, y `POST /ventas/:id/lineas/envase`). Responde 403 `MODULO_APAGADO`.
- **RN-12** — **Auditoría inmutable**: `RegistroAuditoria` no tiene métodos de mutación ni su repositorio expone update/delete.
- **RN-36** — **La bitácora la escribe solo el servidor** y la entera (`GET /auditoria`) la ve solo el admin, filtrada por el local en que está parado; el historial de una ficha (`GET /auditoria/:entidad/:objetoId`) lo ve quien tenga el módulo `auditoria`. La entidad se guarda y se busca en minúsculas. Un hecho que llega dos veces con la misma `claveUnica` se anota una sola (`INSERT ... ON CONFLICT DO NOTHING`).
- **RN-15 (Nueva)** — **Borrado físico prohibido**: Nunca se eliminan usuarios. Se usa `desactivar()`.

### Las puertas de entrada

- **RN-16** — **Un usuario desactivado no entra por ninguna puerta.** Ni con clave, ni con enlace de correo, ni con Google. Desactivar es la forma de sacar a alguien del negocio; si una sola puerta lo dejara pasar, no serviría de nada.
- **RN-17** — **El token de correo se usa una vez y vence.** Recuperar clave dura 2 horas, verificar correo 48. Un correo se reenvía y queda en bandejas ajenas: que sirva dos veces es que sirva para siempre. En la base se guarda el SHA-256, nunca el token: si se filtra un respaldo, lo que hay adentro no abre nada.
- **RN-18** — **Pedir recuperar la clave siempre responde lo mismo**, exista o no ese correo. Contestar distinto sería una forma de averiguar quién trabaja en cada negocio.
- **RN-19** — **La búsqueda del token por hash es la única operación que cruza tenants**, porque quien la pide todavía no tiene sesión. Devuelve el `tenantId` y **quien la llama tiene la obligación de abrir ese contexto** (`ContextoDeNegocioPort`) antes de tocar cualquier otra cosa. Sin eso, el usuario "no existe" y el flujo falla entero.
- **RN-20** — **Entrar con Google NO CREA USUARIOS.** Solo pasa quien YA tiene un usuario en ESE negocio con ESE correo. Si creara la cuenta faltante, cualquiera con un Gmail escribiría el subdominio de un negocio ajeno y entraría. Google dice quién sos; el negocio decide si te conoce.
- **RN-21** — **El correo que Google no verificó no sirve.** Una cuenta de Google se puede crear declarando un correo ajeno; hasta que Google lo confirma, ese dato no prueba nada. El correo se compara normalizado (sin mayúsculas ni espacios).
- **RN-22** — **Google solo abre la puerta si el correo está confirmado EN HIGESTIO** (con el enlace, o porque se registró con Google). Google prueba que la casilla es de quien entra, no que el usuario lo sea: si al crearlo se escribió mal el correo, o un admin se lo cambió por otro, el dueño de esa casilla entraba como él. Si no está confirmado responde `CORREO_SIN_CONFIRMAR` (409) diciéndole que entre con su clave y lo confirme. Antes era al revés (entrar con Google confirmaba el correo de paso), así que todo el que ya entraba con Google quedó confirmado y no pierde nada.
- **RN-23** — **Toda falla al entrar responde igual**: el mismo "no pudimos entrar", sin decir si falló el usuario, la clave, el correo o el token. Distinguirlas convierte el login en un buscador de cuentas válidas.
- **RN-24** — **Con Google no hace falta escribir la empresa: el sistema la averigua.** Si Google ya dijo quién es, pedirle además el nombre de su negocio es pedirle un dato deducible. Se busca ese correo entre usuarios activos de **todos** los negocios. Es la única búsqueda de identidad que cruza negocios y no abre nada: la dispara un token firmado por Google que prueba que el correo es de quien lo presenta. Es la pregunta "¿dónde trabajo?" hecha por el dueño del correo. Aceptar un correo a secas, sin token, sí sería un agujero, y por eso esa puerta no existe.
- **RN-25** — **Cuando el correo trabaja en varios negocios, el sistema NO elige.** Devuelve la lista para que la persona elija y no emite ninguna sesión. Adentro de un negocio se vende, se cobra y se anula: meter a alguien en el equivocado por acertar de casualidad es peor que preguntarle. Antes de ofrecer o de entrar se confirma que el negocio siga existiendo, incluso cuando hay uno solo: un usuario puede sobrevivir a la empresa que lo tenía, y entrar ahí firma una sesión hacia un lugar sin nada coherente.
- **RN-26** — **El enlace para confirmar el correo se pide de nuevo desde adentro, y solo para uno mismo** (`POST /auth/reenviar-confirmacion`, con sesión, 204). El usuario sale de la sesión, así que nadie puede mandarle enlaces a la casilla de otro. El enlace nuevo apaga los anteriores sin usar. Si el correo ya está confirmado responde `CORREO_YA_CONFIRMADO` (409) y si el usuario no tiene correo, `USUARIO_SIN_CORREO` (422). Si el correo no sale, se dice: la persona está mirando la pantalla esperando el enlace. Por lo mismo, en una instalación que no manda correos responde `CORREO_NO_CONFIGURADO` (409) antes de tocar ningún enlace, en vez de fingir que lo mandó. Tope: **3 pedidos cada 10 minutos por usuario** (429), contados por cuenta y no por IP, porque en un local todos salen por la misma.
- **RN-27** — **La bienvenida dice cómo entrar.** Al registrarse, el dueño recibe la dirección (`https://{subdominio}.higestio.com`), su usuario, el recordatorio de que también entra con su correo y el botón para confirmarlo. Si se registró con Google llega el mismo correo sin el botón. Que falle no tumba el alta: queda en el log con el negocio.
- **RN-28** — **La sesión dice si el correo está confirmado** (`GET /auth/me` trae `correo` y `correoConfirmado`). Se lee de la base y no del token: el aviso de "confirma tu correo" tiene que irse apenas lo confirma, no cuando venza la sesión. Desde el 04-11-2026 trae también el `nombre` de la persona, para saludarla en el Resumen (`null` si no tiene uno cargado).
- **RN-29** — **Tope por cuenta al entrar con clave** (`CandadoDeEntrada`), además del de 10 por minuto por IP: 5 fallos de la misma cuenta desde el mismo lugar en 15 minutos bloquean esa pareja 1 minuto, y si se repite 5 y después 15. **No hay bloqueo de la cuenta entera** (desde el 29-11-2026): con él, un extraño dejaba al dueño afuera desde cualquier lado. Aparte, **30 fallos desde un mismo lugar contra cualquier cuenta** bloquean ese lugar 15 minutos; a ese tope se le anotan solo los fallos, y no lo borra entrar bien ni cambiar la clave. Responde 429 `DEMASIADOS_INTENTOS` con `reintentarEnSegundos`, y mientras dura ni se mira la clave. El intento de la pareja se cuenta antes de comparar (una ráfaga en paralelo no pasa entera). Entrar bien borra lo anotado de la pareja, y cambiar la clave también (por la aplicación o por un script: lo anotado antes del último cambio no cuenta). La cuenta es negocio canónico + usuario (`admin` existe en todos) o, en `/auth/login-correo`, el correo en cada negocio donde está (desde el 29-11-2026: entrar bien o cambiarse la clave en un negocio solo borra lo de ese negocio, y otro negocio registrado con el mismo correo no le deja el tope en cero al dueño); el lugar es la IP, o el /64 en IPv6. Cuando el usuario no existe se compara igual contra un hash de relleno, para que el tiempo de respuesta no diga qué usuarios hay. Los contadores viven en memoria (una réplica) detrás de `RegistroDeIntentosPort`.
- **RN-30** — **La clave de supervisor también tiene tope**: 5 claves malas en 15 minutos y ESE usuario de la sesión espera 15 minutos (429 `DEMASIADOS_INTENTOS_CON_LA_CLAVE`, nunca 401). La clave mala sigue siendo 409 `CLAVE_INCORRECTA`. Las rutas que la piden buscan primero el registro: un id inventado es 404 con cualquier clave.
- **RN-31** — **Cambiar la clave corta las sesiones abiertas**: la propia, la que pone el admin y la del enlace del correo dejan anotado `credencialesCambiadasEl`, y todo token (de acceso o de renovación) firmado antes de ese segundo es 401. Quien se cambia la suya recibe una sesión nueva en la respuesta (`{ accessToken, refreshToken }`, la misma del login). **La propia pide la actual por las dos rutas** (desde el 29-11-2026): `PATCH /usuarios/mi-password` y también `PATCH /usuarios/:id/password` cuando el id es el de la sesión, que sin `passwordActual` responde 409 `CLAVE_ACTUAL_REQUERIDA` y con una equivocada 409 `PASSWORD_ACTUAL_INCORRECTA`, con el mismo tope de cinco. A otro usuario no se le pide.
- **RN-32** — **Los tokens dicen para qué son** (`typ`: `acceso` o `renovacion`) y uno usado donde no va es 401. Los firmados antes no traen el campo y siguen sirviendo. **La sesión entera dura a lo más 90 días** desde que se escribió la clave (`inicio` en el token de renovación); después hay que volver a entrar.
- **RN-33** — **Clave nueva segura**: al registrar el negocio, crear un usuario, ponerle clave a otro, cambiarse la propia, reponerla con el enlace o desde soporte, se rechazan (400 `CLAVE_INSEGURA`) las más usadas y las que llevan el usuario o la dirección del negocio (con menos de 5 letras, solo si es idéntica) (`@shared/domain/politica-de-claves.ts`). Nunca al entrar. Toda clave que entra por HTTP tiene tope de 128 caracteres (400).
- **RN-35** — **Un negocio se escribe de una sola forma.** El `X-Tenant` se lleva a su uuid canónico (minúsculas, con guiones) y lo que no es un uuid no es ningún negocio. Sin esto, cada forma de escribir el mismo uuid era un contador nuevo del tope, y la sesión se firmaba con el id escrito como vino.
- **RN-34** — **El enlace de "olvidé mi clave" va siempre a la dirección guardada del negocio**, nunca a lo que se escribió en "empresa": eso permitía mandar un token de verdad a un sitio ajeno.
- **RN-35** — **Cada enlace del correo sabe a qué correo se mandó** (`identidad_tokens_correo.correo`, desde el 29-11-2026). El de confirmar el correo solo confirma ese correo, y la marca se pone en un solo paso que exige que la cuenta lo siga teniendo: si después le cambiaron el correo, el enlace viejo responde `ENLACE_YA_NO_SIRVE` y no confirma el nuevo. Los de confirmar emitidos antes, sin correo guardado, ya no sirven (se pide otro desde adentro). El de recuperar la clave tampoco abre nada si la cuenta ya tiene otro correo; uno de antes sigue sirviendo sus dos horas, pero no confirma ningún correo. **Pedir otro enlace de recuperar NO apaga los anteriores** (lo puede pedir cualquiera con el correo, y así se podían ir anulando los del dueño): se apagan todos al usar uno.

## Bitácora: quién escribe qué

Cada acción usa UNA sola de las dos formas, para no anotarla dos veces:

- **`@Auditar({ que, accion, entidad, ... })`** en el endpoint, escrito por el `AuditoriaInterceptor` global (`app.module.ts`) solo con respuesta 2xx; si escribir falla, la acción sigue y queda un error en el log. Del cuerpo se copian solo los campos que importan, nunca la clave de administrador. Hoy: abrir caja (`caja.abierta`), reabrir cierre (`caja.reabierta`), sacar plata (`caja.retiro`), anular retiro (`caja.retiro-anulado`), sacar a otra cuenta (`caja.a-otra-cuenta`), ajuste de stock (`stock.ajuste`) y merma (`stock.merma`, la salida con motivo merma y la baja de un vencido).
- **Suscriptor de eventos** (`infrastructure/events/auditar-eventos.handler.ts`) con la tabla `traduccion-de-eventos.ts`: nombre del evento → `que`, entidad, objeto y detalle en palabras, sin importar clases de otros módulos. Anota anular una venta (`venta.anulada`) o descartar un borrador (`venta.descartada`), notas de crédito y débito, el rechazo del SII (a nombre de "SII"), cambio de precio y de costo manual, cerrar la caja con su descuadre, gastos, compras y cobros anulados, guías anuladas, alta, baja y reactivación de usuarios y locales abiertos. La clave única es `evento:aggregateId:occurredOn` (fecha en ISO), así el camino rápido y el buzón chocan y queda una fila. Quién fue: `actorId` del payload (lo pone `encolarEnOutbox`) o la persona de la sesión. Todo evento del código tiene que estar en la tabla o en `EVENTOS_QUE_NO_SE_AUDITAN` con su porqué (lo exige un test).
- **Lo que hace la consola de la plataforma** (`BitacoraDeLaPlataforma`, 29-11-2026): queda en la bitácora del negocio TOCADO, no en la del negocio de la sesión, a nombre de "<nombre> (HiGestio)" y con `plataformaUsuarioId` en los datos. Hoy: reponer la clave del dueño (`plataforma.clave-del-dueno`, `POST /plataforma/negocios/:id/clave-del-dueno`, que le pone una clave al azar, le corta las sesiones, le libera el tope de intentos y la devuelve una sola vez; todavía no obliga a cambiarla al entrar).
- **Pendiente en usuarios** (otro cambio en vuelo toca `usuario.controller.ts`): `PATCH /usuarios/:id` → `usuario.corregido` (y `usuario.local-cambiado` si cambia el local, con antes y después), `:id/promover` → `usuario.admin-dado`, `:id/degradar` → `usuario.admin-quitado`, `:id/otorgar-modulos` → `usuario.modulos-dados`, `:id/revocar-modulos` → `usuario.modulos-quitados`, `:id/password` → `usuario.clave-cambiada` (sin la clave). Alta, activar y desactivar ya tienen evento.

## Eventos de dominio

| Evento | Payload | Consumidores |
|---|---|---|
| `usuario.creado` | `aggregateId`, `username`, `esAdmin` | Auditoría |
| `usuario.desactivado` | `aggregateId`, `username` | Auditoría, Sesiones (desloguear) |
| `usuario.activado` | `aggregateId`, `username` | Auditoría |

## Decisiones consolidadas (Antiguas PA resueltas)

- **Eliminación de usuarios**: Descartada. Se consolida el uso exclusivo de desactivación (soft delete).
- **Sobrevivencia de la Bitácora**: Se agrega `usuarioNombre` al `RegistroAuditoria` como snapshot para que los logs sigan siendo legibles.
- **Autorización (Auth):** resuelto. La seguridad perimetral vive en guards de NestJS (`JwtAuthGuard`, `AdminGuard`, permisos por módulo) que consultan la entidad `Usuario`.
- **Google como proveedor, no como registro:** descartado dejar que Google cree la cuenta. Es la RN-20 y no se negocia: en un sistema multi negocio, el que decide quién trabaja acá es el dueño, no el que tenga un Gmail.
- **Lo delicado del token de Google es el `aud`:** se verifica con `google-auth-library` (firma contra las claves públicas que rotan, `iss`, `aud` igual a nuestro client id, vencimiento). Sin la comprobación del `aud`, un token legítimo emitido para cualquier otra aplicación serviría para entrar acá, y eso no se nota nunca probando.
- **Sin `GOOGLE_CLIENT_ID` la puerta queda apagada y lo dice** (`GET /auth/metodos`): el front no dibuja el botón. Antes que ofrecer una puerta que no valida nada, no se ofrece.
- **`POST /auth/google` sin `X-Tenant` es el pedido de que el sistema averigüe el negocio** (RN-24). Ojo con el centinela: `SIN_TENANT` (`__sin_tenant__`) es lo que deja el contexto tanto cuando la petición no trae empresa como cuando no hay ningún scope abierto. No es un negocio, y como `tenant_id` es un `uuid`, tratarlo como si lo fuera no da "no encontrado" sino un error de formato.
