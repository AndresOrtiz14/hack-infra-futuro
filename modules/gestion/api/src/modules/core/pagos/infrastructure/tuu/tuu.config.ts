import { Injectable } from '@nestjs/common';

/**
 * Config del pago remoto de TUU (Haulmer). La URL es una sola para todos los
 * comercios: lo que cambia por tenant es la API Key, y esa vive cifrada del
 * lado del negocio, no acá — mismo criterio que la bóveda de firma.
 */
@Injectable()
export class TuuConfig {
  get apiUrl(): string {
    return process.env.TUU_API_URL || 'https://integrations.payment.haulmer.com';
  }

  get timeoutMs(): number {
    return parseInt(process.env.TUU_TIMEOUT_MS || '15000', 10);
  }

  /**
   * TUU documenta 1 solicitud por minuto. ⚠️ A confirmar con máquina real
   * (M0-RF8) si el límite cuenta las consultas: si no las cuenta, se baja.
   */
  get segundosEntreConsultas(): number {
    return parseInt(process.env.TUU_SEGUNDOS_ENTRE_CONSULTAS || '60', 10);
  }
}
