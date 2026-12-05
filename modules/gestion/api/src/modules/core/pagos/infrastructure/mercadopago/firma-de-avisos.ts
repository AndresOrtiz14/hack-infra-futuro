import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { MercadoPagoAplicacionConfig } from './mercado-pago-aplicacion.config';

/** Lo que trae un aviso para comprobar la firma. */
export interface AvisoFirmado {
  /** La cabecera `x-signature`: `ts=...,v1=...`. */
  firma: string | undefined;
  /** La cabecera `x-request-id`. */
  requestId: string | undefined;
  /** El `data.id` de la query del aviso. */
  dataId: string | undefined;
}

/**
 * LA FIRMA DE LOS AVISOS DE MERCADO PAGO (developers: mp-point/notifications).
 *
 * Mercado Pago firma con HMAC-SHA256, en hexadecimal, usando la clave secreta
 * de los webhooks, este texto:
 *
 *     id:{data.id en minúsculas};request-id:{x-request-id};ts:{ts};
 *
 * Si falta el `data.id` o el `x-request-id`, esa parte se saca del texto. La
 * firma solo cubre esos tres datos, no el cuerpo: por eso del aviso se usa
 * únicamente el `data.id` firmado, y con él se le PREGUNTA a Mercado Pago cómo
 * está la orden. Un aviso nunca aprueba nada por sí solo.
 *
 * Sin `MERCADOPAGO_WEBHOOK_SECRET` no hay forma de saber de quién viene: se
 * rechazan todos y el cobro se sigue por consulta.
 */
@Injectable()
export class FirmaDeAvisosDeMercadoPago {
  constructor(private readonly aplicacion: MercadoPagoAplicacionConfig) {}

  esValida(aviso: AvisoFirmado): boolean {
    const secreto = this.aplicacion.webhookSecret;
    if (secreto === '' || aviso.firma === undefined) {
      return false;
    }

    const partes = new Map<string, string>();
    for (const parte of aviso.firma.split(',')) {
      const igual = parte.indexOf('=');
      if (igual > 0) {
        partes.set(parte.slice(0, igual).trim(), parte.slice(igual + 1).trim());
      }
    }
    const ts = partes.get('ts');
    const v1 = partes.get('v1');
    if (ts === undefined || ts === '' || v1 === undefined || !/^[0-9a-f]+$/i.test(v1)) {
      return false;
    }

    const manifiesto = [
      aviso.dataId !== undefined && aviso.dataId !== '' ? `id:${aviso.dataId.toLowerCase()}` : null,
      aviso.requestId !== undefined && aviso.requestId !== '' ? `request-id:${aviso.requestId}` : null,
      `ts:${ts}`,
    ]
      .filter((parte): parte is string => parte !== null)
      .join(';');
    const esperada = createHmac('sha256', secreto).update(`${manifiesto};`).digest();
    const recibida = Buffer.from(v1, 'hex');
    return recibida.length === esperada.length && timingSafeEqual(recibida, esperada);
  }
}
