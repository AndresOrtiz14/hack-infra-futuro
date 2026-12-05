import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class SimpleApiConfig {
  private readonly logger = new Logger(SimpleApiConfig.name);

  get apiUrl(): string {
    return process.env.SIMPLEAPI_URL || 'https://api.simpleapi.cl/api/v1';
  }

  get serviciosUrl(): string {
    return process.env.SIMPLEAPI_SERVICIOS_URL || 'https://servicios.simpleapi.cl/api';
  }

  get apiKey(): string {
    const key = process.env.SIMPLEAPI_KEY;
    if (!key) {
      this.logger.error('Falta la variable de entorno SIMPLEAPI_KEY.');
      throw new Error('SIMPLEAPI_KEY no está configurada.');
    }
    return key;
  }

  get ambiente(): number {
    const env = process.env.SIMPLEAPI_AMBIENTE;
    if (env === undefined) {
      this.logger.error('Falta la variable de entorno SIMPLEAPI_AMBIENTE (0=certificacion, 1=produccion).');
      throw new Error('SIMPLEAPI_AMBIENTE no está configurada.');
    }
    return parseInt(env, 10);
  }
}
