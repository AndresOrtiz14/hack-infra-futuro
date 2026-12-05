import { SetMetadata } from '@nestjs/common';

export const PERMITIDO_SIN_PLAN_KEY = 'permitidoSinPlan';

/**
 * UNA ESCRITURA QUE SE PUEDE HACER AUNQUE EL NEGOCIO NO TENGA PLAN VIGENTE.
 *
 * Un negocio en modo consulta (`solo_lectura`) o suspendido entra, mira y baja
 * todo, pero no escribe: `PlanVigenteGuard` le responde 402 a todo POST, PUT,
 * PATCH y DELETE (O2-RF3). Esta marca es la excepción, y va puesta en la ruta
 * (o en el controller entero) para que se lea al lado del código.
 *
 * Qué lleva esta marca, y nada más (O2-RF4):
 *  - entrar, salir, renovar la sesión, recuperar y cambiar la clave propia,
 *    confirmar y pedir de nuevo el correo (todo `AuthController`);
 *  - marcar notificaciones como leídas;
 *  - cerrar el turno de caja que quedó abierto (y subir la foto del voucher de
 *    ese cierre);
 *  - pagar el plan y los webhooks de la pasarela;
 *  - la consola de la plataforma, que actúa sobre OTROS negocios y no tiene
 *    por qué depender del plan del negocio donde vive el usuario.
 *
 * Una ruta nueva que se olvide de la marca nace cerrada para el negocio
 * vencido, que es el lado seguro: se nota al primer intento y no deja vender a
 * nadie sin plan. Antes de ponerla en una ruta que vende, cobra o emite,
 * piénsalo dos veces: eso es justo lo que el modo consulta no deja hacer.
 *
 * Las rutas `@Public()` no pasan por la regla, así que no la necesitan.
 */
export const PermitidoSinPlan = () => SetMetadata(PERMITIDO_SIN_PLAN_KEY, true);
