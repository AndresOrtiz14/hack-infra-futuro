import { Injectable } from '@nestjs/common';

/** Donde el dueño autoriza. Es la misma para Chile: lo que cambia es la cuenta con que entra. */
const URL_DE_AUTORIZACION = 'https://auth.mercadopago.com';

/**
 * LA APLICACIÓN DE HIGESTIO EN MERCADO PAGO: con qué nos presentamos para que
 * cada dueño conecte SU cuenta con un botón.
 *
 * Las tres variables son opcionales a propósito. Sin `MERCADOPAGO_CLIENT_ID` y
 * `MERCADOPAGO_CLIENT_SECRET`, Mercado Pago aparece "no disponible" y el resto
 * (TUU, el simulado, el cobro a mano) funciona igual. Sin
 * `MERCADOPAGO_WEBHOOK_SECRET`, los avisos se rechazan todos: sin la clave no
 * hay cómo saber que vienen de Mercado Pago, y se sigue cobrando por consulta.
 */
@Injectable()
export class MercadoPagoAplicacionConfig {
  get clientId(): string {
    return (process.env.MERCADOPAGO_CLIENT_ID ?? '').trim();
  }

  get clientSecret(): string {
    return (process.env.MERCADOPAGO_CLIENT_SECRET ?? '').trim();
  }

  get webhookSecret(): string {
    return (process.env.MERCADOPAGO_WEBHOOK_SECRET ?? '').trim();
  }

  get urlDeAutorizacion(): string {
    return URL_DE_AUTORIZACION;
  }

  tieneCredenciales(): boolean {
    return this.clientId !== '' && this.clientSecret !== '';
  }
}
