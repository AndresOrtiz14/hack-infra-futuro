import { SetMetadata } from '@nestjs/common';

export const PERMITIDO_PARA_VENDER_KEY = 'permitidoParaVender';

/**
 * UNA ESCRITURA QUE ES VENDER, Y QUE POR ESO SIGUE ANDANDO CON EL PLAN EN PAUSA.
 *
 * Un negocio que pagó y no renovó tiene 30 días de gracia (02-11-2026). Desde
 * el día 15 queda en pausa: `PlanVigenteGuard` le responde 402
 * `NEGOCIO_EN_PAUSA` a toda escritura, salvo a las que llevan esta marca.
 * Así el aviso se hace sentir sin dejarlo sin boleta: sin boleta queda
 * expuesto ante el SII.
 *
 * Qué lleva esta marca, y nada más: vender y emitir (la venta, sus líneas, la
 * emisión, anular y reenviar, las notas de crédito y débito, los encargos y el
 * mostrador), cobrar (cobros, las máquinas de tarjetas, el fiado que se paga,
 * las recargas), abrir y cerrar la caja, los folios de la caja instalada, y
 * crear el cliente al que se le está vendiendo.
 *
 * No la llevan los productos, el stock, las compras, la configuración ni los
 * usuarios: eso es lo que espera el pago. Una ruta nueva sin la marca nace
 * pausada, que es el lado seguro.
 *
 * NO deja escribir a un negocio en modo consulta ni suspendido: para eso está
 * `@PermitidoSinPlan()`.
 */
export const PermitidoParaVender = () => SetMetadata(PERMITIDO_PARA_VENDER_KEY, true);
