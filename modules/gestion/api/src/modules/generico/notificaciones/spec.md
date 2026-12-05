# Módulo notificaciones

> **Clasificación estratégica:** genérico — no es de este negocio en
> particular. Podría vivir igual en otro producto.

## Propósito

Infraestructura genérica para notificar a los usuarios de un tenant sobre eventos relevantes del sistema. Funciona como un **sumidero pasivo de eventos (Sink)**: escucha los eventos publicados por los demás módulos en el bus de dominio y los transforma en notificaciones in-app o correos electrónicos.

Al ser un subdominio genérico, carece de reglas de negocio intrínsecas complejas; su lógica consiste en mapear eventos (payloads estructurados) a plantillas de mensajes.

## Lenguaje ubicuo

| Término | Definición |
|---|---|
| Notificación | Mensaje informativo dirigido a los usuarios de un tenant. Agregado raíz. |
| Canal | Medio de entrega: `in_app` (campanita en la UI) o `email`. |
| Estado Notificación | `no_leida`, `leida`, `archivada`. |

## Agregados y entidades

```
Notificacion (AggregateRoot)
├─ tenantId: UniqueEntityId
├─ tipo: string ('caf_por_vencer', 'stock_critico', 'trial_vencido', etc.)
├─ titulo: string
├─ mensaje: string
├─ datosContexto: any (JSON con IDs para que la UI arme links)
├─ canal: Canal
├─ fechaCreacion: Date
└─ estado: EstadoNotificacion
```

## Invariantes y reglas de negocio

- **RN-01** — **Independencia**: Ningún otro módulo del sistema conoce a `notificaciones` ni le manda comandos directamente. Todo se canaliza a través del EventBus.
- **RN-02** — **Idempotencia**: Si el módulo recibe un evento duplicado (misma fecha, mismo tipo, misma entidad), no debe generar una notificación repetida en una ventana de tiempo corta.
  El mismo aviso (tipo y referencia) entra una vez por día de Chile (America/Santiago), no por día UTC (29-11-2026): antes, el de las 19:00 y el de las 22:30 salían los dos.
- **RN-05** — **Estado Leído**: Marcar como leída es irreversible.
- **RN-07** — **Cada uno ve y marca las suyas**: un usuario ve y marca como leídas solo las notificaciones dirigidas a él y las de todo el tenant (sin destinatario). El usuario sale del token de la sesión, nunca de la petición. Marcar la de otro responde igual que una que no existe (404). Crear una a mano (`POST /notificaciones`) es solo para administradores.

## Eventos de dominio

Este módulo **no emite eventos** que otros consuman. Solo expone una API para que la UI consulte y marque como leídas.

## Eventos escuchados (Outbox Handlers)

| Evento | Origen | Reacción (Notificación Generada) |
|---|---|---|
| `caf.por_vencer` | `fiscal` | "El CAF de facturas vence en X días". (Canal: in-app + email a Admins). |
| `certificado.por_vencer` | `fiscal` | "El certificado digital expira pronto". (Canal: in-app + email a Admins). |
| `stock.bajo-detectado`| `inventario` | "Producto [Nombre] por debajo del mínimo". (Canal: in-app). |
| `tenant.trial-vencido` | `tenancy` | "Tu periodo de prueba ha terminado". (Canal: in-app + email). |
| `dte.rechazado` | `fiscal` | "El SII no aceptó la boleta electrónica N° 123", con el motivo del SII y dónde se arregla (tipo `documento_rechazado`). Uno por envío: la referencia es el sobre, así que un sobre entero rechazado deja un solo aviso. (Canal: in-app para todo el negocio + correo al dueño desde el 29-11-2026, con un botón a la pantalla donde se arregla; el correo sale solo si la notificación se creó en esa entrega). |
| `pago-pos.cobro-sin-venta` | `pagos` | "Se cobraron $X con tarjeta y la venta no quedó hecha". Uno por cobro (tipo `cobro_sin_venta`). |
| `suscripcion.cobro_rechazado` | `suscripciones` | "No pudimos cobrar tu plan a la tarjeta terminada en 4242", con hasta cuándo está pagado y dónde cambiarla (tipo `cobro_rechazado`). Uno por rechazo: la suscripción registra el evento solo al ENTRAR en `con_problemas`, así que la sincronización diaria no lo repite. (Canal: in-app para cada administrador activo, como `tenant.plan-por-vencer`, porque la tarjeta del plan es de quien puede pagar; sin administradores activos, para todo el negocio + correo al dueño). |
| `comprobante.con-el-total-de-la-caja` | `ventas` | "Revisa una venta de la caja: se cobró $1.500 y con las promociones de hoy eran $2.000", con el porqué (tipo `venta_por_revisar`, solo administradores). Uno por venta. (Canal: in-app). |
| `caja.boleta-descartada` | `ventas` | "La boleta N° 1.203 de la caja no llegó al SII": se descartó con la clave de un administrador una venta de la caja instalada cuya boleta ya había salido impresa con ese folio; cuánto era, cuándo se hizo y que hay que anular el folio ante el SII (tipo `folio_sin_enviar`, solo administradores). Uno por venta descartada. (Canal: in-app + correo al dueño). |
| `folios.pedidos_solos` | `fiscal` | "Pedimos 300 folios de boleta al SII: del 1.201 al 1.500." (tipo `folios_pedidos_solos`). Uno por rango entregado. (Canal: in-app para todo el negocio). |
| `folios.pedido_automatico_fallo` | `fiscal` | "No pudimos pedir folios de boleta al SII: <motivo del SII>. Lo volvemos a intentar mañana.", o al tercer fallo seguido "Dejamos de pedir folios de boleta solos..." con cómo destrabarlo, o "El SII ya asignó los folios de boleta del 1.201 al 1.500, pero no quedaron cargados..." con cómo bajarlos del sitio del SII (tipo `pedido_de_folios_fallido`). Uno por intento. (Canal: in-app para todo el negocio + correo al dueño, igual que `folios.por_acabarse`: el correo sale solo si la notificación se creó en esa entrega). |
| `folios.por_acabarse` | `fiscal` | "Te quedan folios de boleta electrónica para unos N días" o "Se te acaban los folios de ...". (Canal: in-app para todo el negocio + correo al dueño, a la dirección de la ficha del negocio). El correo sale solo si la notificación se creó en esa entrega: la doble entrega del bus no lo repite. |

## Casos de uso

- **Procesar Evento de Dominio** (Interno/Handler): Toma un evento y genera la(s) notificación(es) correspondiente(s).
- **Listar Notificaciones In-App** (por Tenant/Usuario). Con tope desde el 29-11-2026: `GET /notificaciones` trae las 50 más nuevas, y `GET /notificaciones/pagina?limite=&saltar=` trae hasta 200 junto con el total sin leer. "Marcar todas" sigue marcando todas, no solo las que se vieron.
- **Marcar Notificación como Leída**.

## Decisiones consolidadas

- **Audiencia:** Una notificación va a un usuario puntual o, sin destinatario, a todo el tenant. De quién es la bandeja lo decide el token, no el cliente (ver RN-07).
