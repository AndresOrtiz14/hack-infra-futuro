import { Injectable } from '@nestjs/common';

/**
 * Config de la Orders API de Mercado Pago Point. Igual que TUU: la URL es
 * una sola y la credencial (el token del comercio) vive cifrada del lado del
 * negocio, no acá.
 */
@Injectable()
export class MercadoPagoConfig {
  get apiUrl(): string {
    return process.env.MERCADOPAGO_API_URL || 'https://api.mercadopago.com';
  }

  get timeoutMs(): number {
    return parseInt(process.env.MERCADOPAGO_TIMEOUT_MS || '15000', 10);
  }

  /**
   * Mercado Pago avisa por webhook y pide no consultar a cada rato: la consulta
   * es el respaldo, así que se le pregunta como mucho cada tantos segundos.
   */
  get segundosEntreConsultas(): number {
    return parseInt(process.env.MERCADOPAGO_SEGUNDOS_ENTRE_CONSULTAS || '5', 10);
  }
}
